// The search page's script, written to the site as `search.mjs`. It loads Pagefind's client bundle dynamically, queries
// the prebuilt full-text index under `./pagefind/`, keeps search controls in the URL hash, and shares the browser's
// done marks via `site_done.mjs`.
//
// The pure functions are exported for the Node tests in `tests/js/`. Only `main()` touches the page or imports
// Pagefind, and it runs only when there is a `document`, so importing this file in Node has no side effects.

import { DONE_KEY, browserStorage, readDone, setDone, showToggle } from "./site_done.mjs";

export const DEFAULT_SEARCH = Object.freeze({ q: "", channel: "", sort: "relevance", show: "all" });

// Each radio control's choices with their labels, in the order the controls list them. `parseSearchState` accepts only
// these, and the controls are filled from them.
export const SEARCH_CHOICES = Object.freeze({
  sort: Object.freeze({ relevance: "Relevance", published: "Newest first" }),
  show: Object.freeze({ all: "All", todo: "To do", done: "Done" }),
});

const PAGE_SIZE = 15;
const FETCH_CHUNK_SIZE = 5;
const DEBOUNCE_MS = 200;
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const NAMED_ENTITIES = Object.freeze({
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
});

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) {
    return "";
  }
  const total = Math.trunc(seconds);
  const hours = Math.trunc(total / 3600);
  const minutes = Math.trunc(total / 60) % 60;
  const secs = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${secs}` : `${minutes}:${secs}`;
}

function localDay(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (!value.includes("T")) {
    return value;
  }
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) {
    return null;
  }
  const month = String(time.getMonth() + 1).padStart(2, "0");
  const day = String(time.getDate()).padStart(2, "0");
  return `${time.getFullYear()}-${month}-${day}`;
}

function pick(value, choices, fallback) {
  return value !== null && Object.hasOwn(choices, value) ? value : fallback;
}

/**
 * Read search controls from the URL hash.
 *
 * Unknown or missing choice values fall back to `DEFAULT_SEARCH`, keeping valid settings intact.
 *
 * @param {string} hash The hash, such as `#q=rust&sort=published`, with or without the `#`.
 * @returns {{q: string, channel: string, sort: string, show: string}} The parsed search state.
 */
export function parseSearchState(hash) {
  const params = new URLSearchParams(String(hash ?? "").replace(/^#/, ""));
  return {
    q: params.get("q") ?? "",
    channel: params.get("channel") ?? "",
    sort: pick(params.get("sort"), SEARCH_CHOICES.sort, DEFAULT_SEARCH.sort),
    show: pick(params.get("show"), SEARCH_CHOICES.show, DEFAULT_SEARCH.show),
  };
}

/**
 * Write a search state as `parseSearchState` reads it, without the `#`, omitting empty or default keys.
 *
 * @param {{q?: string, channel?: string, sort?: string, show?: string}} state The search state.
 * @returns {string} Such as `q=rust&sort=published`, or an empty string for the default state.
 */
export function formatSearchState(state) {
  const params = new URLSearchParams();
  const q = state?.q ?? "";
  const channel = state?.channel ?? "";
  const sort = pick(state?.sort ?? null, SEARCH_CHOICES.sort, DEFAULT_SEARCH.sort);
  const show = pick(state?.show ?? null, SEARCH_CHOICES.show, DEFAULT_SEARCH.show);
  if (q !== "") {
    params.set("q", q);
  }
  if (channel !== "") {
    params.set("channel", channel);
  }
  if (sort !== DEFAULT_SEARCH.sort) {
    params.set("sort", sort);
  }
  if (show !== DEFAULT_SEARCH.show) {
    params.set("show", show);
  }
  return params.toString();
}

/**
 * Turn a Pagefind result URL into an extensionless relative guide link.
 *
 * @param {string | null | undefined} url Such as `"/abcdefghijk.html"`, `"/abcdefghijk.html#s-3"`, or
 *     `"abcdefghijk#s-3"`.
 * @returns {string} Such as `"abcdefghijk"` or `"abcdefghijk#s-3"`.
 */
export function normalizeGuideUrl(url) {
  if (typeof url !== "string" || url.trim() === "") {
    return "";
  }
  const trimmed = url.trim();
  const hashIndex = trimmed.indexOf("#");
  const rawPath = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const rawFragment = hashIndex === -1 ? "" : trimmed.slice(hashIndex);
  const cleanPath = rawPath.replace(/^(?:\.\/|\/)+/, "").replace(/\.html$/i, "");
  const cleanFragment = rawFragment.length > 1 ? rawFragment : "";
  return `${cleanPath}${cleanFragment}`;
}

/**
 * Extract the 11-character YouTube video ID from Pagefind metadata or a guide URL.
 *
 * @param {string | null | undefined} url The raw or normalized result URL.
 * @param {Record<string, string> | null | undefined} meta Pagefind's `data.meta` object.
 * @returns {string | null} The video ID, or null if neither source has a valid one.
 */
export function extractVideoId(url, meta) {
  const fromMeta = typeof meta?.video === "string" ? meta.video.trim() : "";
  if (VIDEO_ID_RE.test(fromMeta)) {
    return fromMeta;
  }
  const normalized = normalizeGuideUrl(url);
  const pathOnly = normalized.split("#")[0].split("?")[0];
  const segment = pathOnly.split("/").pop() ?? "";
  return VIDEO_ID_RE.test(segment) ? segment : null;
}

function decodeHtmlEntities(text) {
  return text.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g, (match, hex, dec, name) => {
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (dec !== undefined) {
      const code = Number.parseInt(dec, 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match;
  });
}

function pushToken(tokens, text, marked) {
  if (text === "") {
    return;
  }
  const last = tokens[tokens.length - 1];
  if (last && last.marked === marked) {
    last.text += text;
  } else {
    tokens.push({ text, marked });
  }
}

/**
 * Parse a Pagefind HTML excerpt into plain-text and `<mark>` segments without touching `innerHTML`.
 *
 * Non-`<mark>` tags are stripped, standard and numeric HTML entities are decoded once, and redundant whitespace is
 * collapsed across segment boundaries.
 *
 * @param {string | null | undefined} excerptHtml Pagefind's `excerpt` string.
 * @returns {{text: string, marked: boolean}[]} Ordered text segments for DOM construction via `textContent`.
 */
export function parseExcerptTokens(excerptHtml) {
  if (typeof excerptHtml !== "string" || excerptHtml === "") {
    return [];
  }
  const tagPattern = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?>|<!--[\s\S]*?-->|<[^>]*>/g;
  const raw = [];
  let markDepth = 0;
  let lastIndex = 0;
  for (const match of excerptHtml.matchAll(tagPattern)) {
    const index = match.index;
    if (index > lastIndex) {
      const decoded = decodeHtmlEntities(excerptHtml.slice(lastIndex, index));
      pushToken(raw, decoded, markDepth > 0);
    }
    const closing = match[1] === "/";
    const tagName = match[2]?.toLowerCase();
    if (tagName === "mark") {
      markDepth = closing ? Math.max(0, markDepth - 1) : markDepth + 1;
    }
    lastIndex = index + match[0].length;
  }
  if (lastIndex < excerptHtml.length) {
    pushToken(raw, decodeHtmlEntities(excerptHtml.slice(lastIndex)), markDepth > 0);
  }

  // Collapse internal whitespace in each segment, then trim outer edges and duplicate spaces at boundaries.
  const collapsed = raw.map((token) => ({
    text: token.text.replace(/\s+/g, " "),
    marked: token.marked,
  }));
  for (let i = 0; i < collapsed.length - 1; i += 1) {
    const left = collapsed[i];
    const right = collapsed[i + 1];
    if (left.text.endsWith(" ") && right.text.startsWith(" ")) {
      if (right.marked) {
        right.text = right.text.slice(1);
      } else {
        left.text = left.text.slice(0, -1);
      }
    }
  }
  // Drop segments emptied by boundary trimming and re-merge adjacent same-state runs.
  const merged = [];
  for (const token of collapsed) {
    pushToken(merged, token.text, token.marked);
  }
  for (const token of merged) {
    token.text = token.text.replace(/\s+/g, " ");
  }
  if (merged.length > 0) {
    merged[0].text = merged[0].text.replace(/^ /, "");
    if (merged[0].text === "") {
      merged.shift();
    }
  }
  if (merged.length > 0) {
    const last = merged[merged.length - 1];
    last.text = last.text.replace(/ $/, "");
    if (last.text === "") {
      merged.pop();
    }
  }
  return merged;
}

/**
 * Select up to `maxCount` anchored section sub-results from a Pagefind result payload.
 *
 * Drops the unanchored root entry that duplicates the page URL.
 *
 * @param {object | null | undefined} data The loaded Pagefind `result.data()` payload.
 * @param {string} pageUrl The normalized page URL (e.g., `"abcdefghijk"`).
 * @param {number} [maxCount=2] Maximum number of section matches to return.
 * @returns {{title: string, url: string, excerptTokens: {text: string, marked: boolean}[]}[]} Anchored sub-results.
 */
export function pickSubResults(data, pageUrl, maxCount = 2) {
  if (!Array.isArray(data?.sub_results) || maxCount <= 0) {
    return [];
  }
  const baseUrl = normalizeGuideUrl(pageUrl).split("#")[0];
  const seenUrls = new Set();
  const picked = [];
  for (const sub of data.sub_results) {
    if (picked.length >= maxCount) {
      break;
    }
    let url = normalizeGuideUrl(sub?.url ?? "");
    if (url.startsWith("#") && baseUrl !== "") {
      url = `${baseUrl}${url}`;
    }
    const hashIndex = url.indexOf("#");
    if (hashIndex <= 0 || url === baseUrl || seenUrls.has(url)) {
      continue;
    }
    const title =
      (typeof sub?.title === "string" ? sub.title.trim() : "") ||
      (typeof sub?.anchor?.text === "string" ? sub.anchor.text.trim() : "");
    if (title === "") {
      continue;
    }
    seenUrls.add(url);
    picked.push({
      title,
      url,
      excerptTokens: parseExcerptTokens(sub?.excerpt ?? ""),
    });
  }
  return picked;
}

function parseDuration(raw) {
  if (raw === null || raw === undefined) {
    return null;
  }
  const text = String(raw).trim();
  if (text === "") {
    return null;
  }
  const seconds = Number(text);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  return Math.trunc(seconds);
}

function parseMembersOnly(raw) {
  if (raw === true || raw === "true") {
    return true;
  }
  if (raw === false || raw === "false") {
    return false;
  }
  return null;
}

/**
 * Convert a Pagefind result and its loaded `data()` payload into a display record.
 *
 * @param {object | null | undefined} rawResult The raw entry from `pagefind.search().results`.
 * @param {object | null | undefined} data The resolved payload from `rawResult.data()`.
 * @returns {{
 *   videoId: string | null,
 *   url: string,
 *   title: string,
 *   channel: string | null,
 *   publishedDay: string | null,
 *   duration: number | null,
 *   membersOnly: boolean | null,
 *   excerptTokens: {text: string, marked: boolean}[],
 *   subResults: {title: string, url: string, excerptTokens: {text: string, marked: boolean}[]}[]
 * }} The normalized search result.
 */
export function mapSearchResult(rawResult, data) {
  const meta = data?.meta ?? {};
  const url = normalizeGuideUrl(data?.url ?? rawResult?.url ?? "");
  const videoId = extractVideoId(url, meta);
  const title = (typeof meta.title === "string" && meta.title.trim()) || videoId || url || "Untitled guide";
  const channel = typeof meta.channel === "string" && meta.channel.trim() !== "" ? meta.channel.trim() : null;
  const publishedRaw =
    typeof meta.published === "string" && meta.published.trim() !== "" ? meta.published.trim() : null;
  const publishedDay = localDay(publishedRaw);
  const duration = parseDuration(meta.duration);
  const membersOnly = parseMembersOnly(meta.members_only);
  const excerptTokens = parseExcerptTokens(data?.excerpt ?? "");
  const subResults = pickSubResults(data, url);
  return { videoId, url, title, channel, publishedDay, duration, membersOnly, excerptTokens, subResults };
}

/**
 * Lazily load and map up to `pageSize` visible search results starting at `startIndex`.
 *
 * Fetches `result.data()` in small concurrent chunks so broad queries do not download every matching fragment up front.
 * When `show` is `"todo"` or `"done"` and `done` is available, non-matching guides are skipped while advancing
 * `nextIndex` accurately so no uninspected results are lost between batches.
 *
 * @param {{data: () => Promise<object>}[]} results The raw `results` array returned by `pagefind.search`.
 * @param {number} startIndex Index in `results` to resume from.
 * @param {number} pageSize Maximum number of visible results to collect.
 * @param {{done?: Set<string> | null, show?: string}} [options] Done-mark filtering options.
 * @returns {Promise<{items: object[], nextIndex: number, hasMore: boolean}>} The collected batch and cursor state.
 */
export async function collectPageBatch(results, startIndex, pageSize, { done = null, show = "all" } = {}) {
  const list = Array.isArray(results) ? results : [];
  let cursor = Math.min(Math.max(0, startIndex), list.length);
  const limit = Math.max(0, pageSize);
  const filtering = (show === "todo" || show === "done") && done !== null;
  if (show === "done" && done !== null && done.size === 0) {
    return { items: [], nextIndex: list.length, hasMore: false };
  }
  const items = [];
  while (cursor < list.length && items.length < limit) {
    const chunkStart = cursor;
    const batchSize = Math.min(FETCH_CHUNK_SIZE, filtering ? limit : limit - items.length, list.length - cursor);
    const slice = list.slice(chunkStart, chunkStart + batchSize);
    const loaded = await Promise.all(slice.map((entry) => entry.data()));
    for (let offset = 0; offset < loaded.length && items.length < limit; offset += 1) {
      cursor = chunkStart + offset + 1;
      const item = mapSearchResult(slice[offset], loaded[offset]);
      const isDone = item.videoId !== null && done !== null && done.has(item.videoId);
      if (show === "todo" && done !== null && isDone) {
        continue;
      }
      if (show === "done" && done !== null && !isDone) {
        continue;
      }
      items.push(item);
    }
  }
  return { items, nextIndex: cursor, hasMore: cursor < list.length };
}

function guideCount(count) {
  return count === 1 ? "1 guide" : `${count} guides`;
}

function filteredGuidePhrase(count, show) {
  if (show === "done") {
    if (count === 0) {
      return "No done guides";
    }
    return count === 1 ? "1 done guide" : `${count} done guides`;
  }
  if (count === 0) {
    return "No guides to do";
  }
  return `${guideCount(count)} to do`;
}

function matchingGuideCount(count) {
  return count === 1 ? "1 matching guide" : `${count} matching guides`;
}

/**
 * Describe the current search results for the status line above the list.
 *
 * When `show` is `"todo"` or `"done"`, avoids mixing filtered `shownCount` with unfiltered `totalRaw`: shows an
 * open-ended count while `hasMore` is true and the exact filtered count once all matches have been scanned.
 *
 * @param {{
 *   totalRaw: number,
 *   shownCount: number,
 *   hasMore: boolean,
 *   query: string,
 *   channel: string,
 *   show?: string
 * }} params Current result counts and filter context.
 * @returns {string} A human-readable status sentence.
 */
export function describeSearchStatus({ totalRaw, shownCount, hasMore, query, channel, show = "all" }) {
  const trimmedQuery = String(query ?? "").trim();
  const trimmedChannel = String(channel ?? "").trim();
  if (trimmedQuery === "" && trimmedChannel === "") {
    return "Enter a query or choose a channel to search.";
  }
  if (show === "todo" || show === "done") {
    const noun = filteredGuidePhrase(shownCount, show);
    if (hasMore) {
      return `Showing ${noun} (more available).`;
    }
    if (shownCount === 0) {
      if (trimmedQuery !== "" && trimmedChannel !== "") {
        return `${noun} match “${trimmedQuery}” in ${trimmedChannel}.`;
      }
      return trimmedQuery !== "" ? `${noun} match “${trimmedQuery}”.` : `${noun} in ${trimmedChannel}.`;
    }
    const verb = shownCount === 1 ? "matches" : "match";
    if (trimmedQuery !== "" && trimmedChannel !== "") {
      return `${noun} ${verb} “${trimmedQuery}” in ${trimmedChannel}.`;
    }
    return trimmedQuery !== "" ? `${noun} ${verb} “${trimmedQuery}”.` : `${noun} in ${trimmedChannel}.`;
  }
  if (totalRaw === 0 || (shownCount === 0 && !hasMore)) {
    if (trimmedQuery !== "" && trimmedChannel !== "") {
      return `No guides match “${trimmedQuery}” in ${trimmedChannel}.`;
    }
    return trimmedQuery !== "" ? `No guides match “${trimmedQuery}”.` : `No guides in ${trimmedChannel}.`;
  }
  if (hasMore || shownCount < totalRaw) {
    return `Showing ${shownCount} of ${matchingGuideCount(totalRaw)}.`;
  }
  return `${matchingGuideCount(totalRaw)}.`;
}

// The code below touches the page and imports Pagefind dynamically.
// Text from Pagefind metadata and excerpts goes in with `textContent` / `createTextNode` only, never `innerHTML`.

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function timeElement(day) {
  const node = element("time", null, day);
  node.dateTime = day;
  return node;
}

function appendExcerptTokens(parent, tokens) {
  for (const token of tokens) {
    if (token.marked) {
      parent.append(element("mark", null, token.text));
    } else {
      parent.append(document.createTextNode(token.text));
    }
  }
}

function titleId(videoId) {
  return `title-${videoId}`;
}

function doneToggle(videoId, isDone) {
  const button = element("button", "done-toggle");
  button.type = "button";
  button.setAttribute("aria-label", "Done");
  button.setAttribute("aria-describedby", titleId(videoId));
  button.dataset.videoId = videoId;
  const mark = element("span", "done-mark");
  mark.setAttribute("aria-hidden", "true");
  button.append(mark);
  showToggle(button, isDone);
  return button;
}

function resultItem(item, done) {
  const link = element("a", null, item.title);
  link.setAttribute("href", item.url);
  if (item.videoId !== null) {
    link.id = titleId(item.videoId);
  }
  const meta = element("p", "meta");
  if (item.publishedDay !== null) {
    meta.append(timeElement(item.publishedDay));
  }
  if (item.channel !== null) {
    meta.append(element("span", "channel", item.channel));
  }
  if (item.duration !== null) {
    meta.append(element("span", "length", formatDuration(item.duration)));
  }
  if (item.membersOnly === true) {
    meta.append(element("span", "badge", "Members only"));
  } else if (item.membersOnly === null) {
    meta.append(element("span", "badge", "Availability unknown"));
  }

  const entry = element("div", "entry");
  entry.append(link, meta);

  if (item.excerptTokens.length > 0) {
    const excerpt = element("p", "excerpt");
    appendExcerptTokens(excerpt, item.excerptTokens);
    entry.append(excerpt);
  }

  if (item.subResults.length > 0) {
    const subList = element("ul", "sub-results");
    for (const sub of item.subResults) {
      const subItem = element("li");
      const subLink = element("a", "sub-link", sub.title);
      subLink.setAttribute("href", sub.url);
      subItem.append(subLink);
      if (sub.excerptTokens.length > 0) {
        const subExcerpt = element("p", "sub-excerpt");
        appendExcerptTokens(subExcerpt, sub.excerptTokens);
        subItem.append(subExcerpt);
      }
      subList.append(subItem);
    }
    entry.append(subList);
  }

  const row = element("li");
  if (done !== null && item.videoId !== null) {
    const isDone = done.has(item.videoId);
    row.classList.toggle("done", isDone);
    row.append(doneToggle(item.videoId, isDone));
  }
  row.append(entry);
  return row;
}

function choiceId(name, value) {
  return `choice-${name}-${value}`;
}

function fillChoices(row, name, choices) {
  const buttons = Object.entries(choices).flatMap(([value, label]) => {
    const radio = element("input");
    radio.type = "radio";
    radio.name = name;
    radio.value = value;
    radio.id = choiceId(name, value);
    const button = element("label", null, label);
    button.htmlFor = radio.id;
    return [radio, button];
  });
  row.replaceChildren(...buttons);
}

function setControlsDisabled(controlsEl, disabled) {
  for (const field of controlsEl.querySelectorAll("input, select, button")) {
    field.disabled = disabled;
  }
}

function ensureChannelOption(selectEl, channel) {
  if (channel === "") {
    return;
  }
  const hasOption = [...selectEl.options].some((option) => option.value === channel);
  if (!hasOption) {
    const option = element("option", null, channel);
    option.value = channel;
    selectEl.append(option);
  }
}

function populateChannels(selectEl, channelCounts) {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  const names = Object.keys(channelCounts ?? {}).toSorted((a, b) => collator.compare(a, b));
  const options = [element("option", null, "All channels")];
  options[0].value = "";
  for (const name of names) {
    const option = element("option", null, `${name} (${channelCounts[name]})`);
    option.value = name;
    options.push(option);
  }
  selectEl.replaceChildren(...options);
}

function setControls(state) {
  document.getElementById("q").value = state.q;
  const channelSelect = document.getElementById("channel");
  ensureChannelOption(channelSelect, state.channel);
  channelSelect.value = state.channel;
  for (const name of Object.keys(SEARCH_CHOICES)) {
    document.getElementById(choiceId(name, state[name])).checked = true;
  }
}

function readControls() {
  const state = {
    q: document.getElementById("q").value,
    channel: document.getElementById("channel").value,
  };
  for (const name of Object.keys(SEARCH_CHOICES)) {
    state[name] = document.querySelector(`input[name="${name}"]:checked`).value;
  }
  return state;
}

function writeHash(state) {
  const formatted = formatSearchState(state);
  const target = formatted === "" ? `${location.pathname}${location.search}` : `#${formatted}`;
  try {
    history.replaceState(null, "", target);
  } catch (error) {
    console.warn("The search state could not be written to the URL.", error);
  }
}

function markRow(storage, event) {
  const button = event.target.closest(".done-toggle");
  if (button === null) {
    return;
  }
  const done = button.getAttribute("aria-pressed") !== "true";
  if (setDone(storage, button.dataset.videoId, done)) {
    showToggle(button, done);
    button.closest("li").classList.toggle("done", done);
  }
}

function refreshDoneRows(resultsEl, showRowEl, storage) {
  const done = readDone(storage);
  showRowEl.hidden = done === null;
  if (done === null) {
    return;
  }
  for (const button of resultsEl.querySelectorAll(".done-toggle")) {
    const isDone = done.has(button.dataset.videoId);
    showToggle(button, isDone);
    button.closest("li").classList.toggle("done", isDone);
  }
}

async function main() {
  const controlsEl = document.getElementById("controls");
  const queryEl = document.getElementById("q");
  const channelEl = document.getElementById("channel");
  const showRowEl = document.getElementById("show-row");
  const statusEl = document.getElementById("status");
  const resultsEl = document.getElementById("results");
  const loadMoreEl = document.getElementById("load-more");
  const resetEl = document.getElementById("reset");

  for (const [name, choices] of Object.entries(SEARCH_CHOICES)) {
    fillChoices(document.getElementById(`${name}-choices`), name, choices);
  }

  const storage = browserStorage();
  let currentState = parseSearchState(location.hash);
  setControls(currentState);
  showRowEl.hidden = readDone(storage) === null;
  setControlsDisabled(controlsEl, true);
  controlsEl.hidden = false;

  let pagefind;
  try {
    pagefind = await import("./pagefind/pagefind.js");
    await pagefind.options({ excerptLength: 35 });
    await pagefind.init();
  } catch (error) {
    console.warn("Full-text search index could not be loaded.", error);
    statusEl.textContent = "Full-text search index is not available. Run npx -y pagefind after building the site.";
    return;
  }

  try {
    const filters = await pagefind.filters();
    populateChannels(channelEl, filters?.channel ?? {});
  } catch (error) {
    console.warn("Search channel filters could not be loaded.", error);
  }

  currentState = parseSearchState(location.hash);
  setControls(currentState);
  setControlsDisabled(controlsEl, false);

  let requestId = 0;
  let debounceTimer = null;
  let rawResults = [];
  let nextIndex = 0;
  let shownCount = 0;

  const cancelDebounce = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const runSearch = async (state) => {
    cancelDebounce();
    const myRequestId = ++requestId;
    currentState = state;
    const trimmedQuery = state.q.trim();
    const trimmedChannel = state.channel.trim();
    const done = readDone(storage);
    const showFilter = done !== null ? state.show : "all";
    showRowEl.hidden = done === null;

    if (trimmedQuery === "" && trimmedChannel === "") {
      rawResults = [];
      nextIndex = 0;
      shownCount = 0;
      resultsEl.replaceChildren();
      loadMoreEl.hidden = true;
      statusEl.textContent = describeSearchStatus({
        totalRaw: 0,
        shownCount: 0,
        hasMore: false,
        query: "",
        channel: "",
        show: showFilter,
      });
      return;
    }

    statusEl.textContent = "Searching…";
    loadMoreEl.hidden = true;

    try {
      const filters = trimmedChannel !== "" ? { channel: [trimmedChannel] } : {};
      const sort = state.sort === "published" ? { published: "desc" } : {};
      const searchResponse = await pagefind.search(trimmedQuery !== "" ? trimmedQuery : null, { filters, sort });
      if (myRequestId !== requestId) {
        return;
      }
      rawResults = searchResponse?.results ?? [];
      const batch = await collectPageBatch(rawResults, 0, PAGE_SIZE, { done, show: showFilter });
      if (myRequestId !== requestId) {
        return;
      }
      nextIndex = batch.nextIndex;
      shownCount = batch.items.length;
      resultsEl.replaceChildren(...batch.items.map((item) => resultItem(item, done)));
      loadMoreEl.hidden = !batch.hasMore;
      loadMoreEl.disabled = false;
      statusEl.textContent = describeSearchStatus({
        totalRaw: rawResults.length,
        shownCount,
        hasMore: batch.hasMore,
        query: trimmedQuery,
        channel: trimmedChannel,
        show: showFilter,
      });
    } catch (error) {
      if (myRequestId !== requestId) {
        return;
      }
      console.warn("Search could not be completed.", error);
      resultsEl.replaceChildren();
      loadMoreEl.hidden = true;
      statusEl.textContent = "Search could not be completed; the browser console has the error.";
    }
  };

  const loadMore = async () => {
    const myRequestId = requestId;
    loadMoreEl.disabled = true;
    const done = readDone(storage);
    const showFilter = done !== null ? currentState.show : "all";
    try {
      const batch = await collectPageBatch(rawResults, nextIndex, PAGE_SIZE, { done, show: showFilter });
      if (myRequestId !== requestId) {
        return;
      }
      nextIndex = batch.nextIndex;
      shownCount += batch.items.length;
      resultsEl.append(...batch.items.map((item) => resultItem(item, done)));
      loadMoreEl.hidden = !batch.hasMore;
      loadMoreEl.disabled = false;
      statusEl.textContent = describeSearchStatus({
        totalRaw: rawResults.length,
        shownCount,
        hasMore: batch.hasMore,
        query: currentState.q.trim(),
        channel: currentState.channel.trim(),
        show: showFilter,
      });
    } catch (error) {
      if (myRequestId !== requestId) {
        return;
      }
      console.warn("More search results could not be loaded.", error);
      loadMoreEl.disabled = false;
      statusEl.textContent = "More results could not be loaded; the browser console has the error.";
    }
  };

  const triggerImmediate = () => {
    const state = readControls();
    writeHash(state);
    void runSearch(state);
  };

  queryEl.addEventListener("input", () => {
    const state = readControls();
    writeHash(state);
    const trimmed = state.q.trim();
    if (trimmed !== "" && typeof pagefind.preload === "function") {
      Promise.resolve()
        .then(() => pagefind.preload(trimmed))
        .catch(() => {});
    }
    cancelDebounce();
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runSearch(state);
    }, DEBOUNCE_MS);
  });

  controlsEl.addEventListener("submit", (event) => {
    event.preventDefault();
    triggerImmediate();
  });

  channelEl.addEventListener("change", triggerImmediate);
  document.getElementById("sort-choices").addEventListener("change", triggerImmediate);
  document.getElementById("show-choices").addEventListener("change", triggerImmediate);

  resetEl.addEventListener("click", () => {
    setControls(DEFAULT_SEARCH);
    writeHash(DEFAULT_SEARCH);
    void runSearch(DEFAULT_SEARCH);
  });

  loadMoreEl.addEventListener("click", () => {
    void loadMore();
  });

  resultsEl.addEventListener("click", (event) => markRow(storage, event));

  window.addEventListener("hashchange", () => {
    const state = parseSearchState(location.hash);
    setControls(state);
    void runSearch(state);
  });

  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      refreshDoneRows(resultsEl, showRowEl, storage);
    }
  });

  window.addEventListener("storage", (event) => {
    if (event.key === DONE_KEY || event.key === null) {
      refreshDoneRows(resultsEl, showRowEl, storage);
    }
  });

  void runSearch(currentState);
}

if (typeof document !== "undefined") {
  void main();
}
