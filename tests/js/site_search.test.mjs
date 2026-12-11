// Tests for the search page's pure functions. tests/test_js.py runs this file with TZ set to Asia/Taipei and to
// America/Los_Angeles, so local publish days are checked on both sides of UTC.
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_SEARCH,
  SEARCH_CHOICES,
  parseSearchState,
  formatSearchState,
  normalizeGuideUrl,
  extractVideoId,
  parseExcerptTokens,
  pickSubResults,
  mapSearchResult,
  collectPageBatch,
  describeSearchStatus,
} from "../../src/ces_youtube_tools/templates/site_search.mjs";

const EVENING_UTC = "2026-10-08T16:30:00Z";
const DAY_OF_EVENING_UTC = { "Asia/Taipei": "2026-10-09", "America/Los_Angeles": "2026-10-08" }[process.env.TZ];
const NEEDS_ZONE = { skip: DAY_OF_EVENING_UTC === undefined && "TZ is not one of the zones tests/test_js.py sets" };

function mockPagefindResult(videoId, dataFields = {}, onLoad = null) {
  const { meta: extraMeta, ...rest } = dataFields;
  return {
    id: videoId,
    async data() {
      if (onLoad !== null) {
        onLoad(videoId);
      }
      return {
        url: `/${videoId}.html`,
        excerpt: `Notes about <mark>${videoId}</mark>.`,
        sub_results: [],
        ...rest,
        meta: {
          video: videoId,
          title: `Guide ${videoId}`,
          channel: "Systems Talk",
          published: "2026-10-08T12:00:00Z",
          duration: "600",
          members_only: "false",
          ...(extraMeta ?? {}),
        },
      };
    },
  };
}

test("parseSearchState reads each setting and falls back to defaults for unknown values", () => {
  assert.deepEqual(parseSearchState(""), DEFAULT_SEARCH);
  assert.deepEqual(parseSearchState("#"), DEFAULT_SEARCH);
  assert.deepEqual(parseSearchState("#q=rust+async&channel=Talks%2C+Inc%3A+Live&sort=published&show=todo"), {
    q: "rust async",
    channel: "Talks, Inc: Live",
    sort: "published",
    show: "todo",
  });
  assert.deepEqual(parseSearchState("q=zig&sort=bogus&show=done"), {
    q: "zig",
    channel: "",
    sort: "relevance",
    show: "done",
  });
  assert.deepEqual(parseSearchState("q=zig&sort=bogus&show=bogus"), {
    q: "zig",
    channel: "",
    sort: "relevance",
    show: "all",
  });
});

test("formatSearchState omits empty and default keys and round-trips through parseSearchState", () => {
  assert.equal(formatSearchState(DEFAULT_SEARCH), "");
  assert.equal(formatSearchState({ q: "rust", channel: "", sort: "relevance", show: "all" }), "q=rust");
  assert.equal(
    formatSearchState({ q: "", channel: "Talks", sort: "published", show: "todo" }),
    "channel=Talks&sort=published&show=todo",
  );
  for (const sort of Object.keys(SEARCH_CHOICES.sort)) {
    for (const show of Object.keys(SEARCH_CHOICES.show)) {
      const state = { q: "a & b #1", channel: "A, B: C", sort, show };
      assert.deepEqual(parseSearchState(`#${formatSearchState(state)}`), state);
    }
  }
  assert.equal(formatSearchState({ sort: "invalid", show: "invalid" }), "");
});

test("normalizeGuideUrl strips leading slashes and .html while keeping anchors", () => {
  assert.equal(normalizeGuideUrl("/abcdefghijk.html"), "abcdefghijk");
  assert.equal(normalizeGuideUrl("/abcdefghijk.html#s-3"), "abcdefghijk#s-3");
  assert.equal(normalizeGuideUrl("./abcdefghijk.html#s-2"), "abcdefghijk#s-2");
  assert.equal(normalizeGuideUrl("abcdefghijk#s-3"), "abcdefghijk#s-3");
  assert.equal(normalizeGuideUrl("abcdefghijk"), "abcdefghijk");
  assert.equal(normalizeGuideUrl("/abcdefghijk.html#"), "abcdefghijk");
  assert.equal(normalizeGuideUrl(""), "");
  assert.equal(normalizeGuideUrl(null), "");
});

test("extractVideoId prefers valid meta.video, falls back to URL, and rejects invalid IDs", () => {
  assert.equal(extractVideoId("/other000000.html", { video: "dQw4w9WgXcQ" }), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("/dQw4w9WgXcQ.html#s-2", {}), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("ab_cd-12345#s-1", null), "ab_cd-12345");
  assert.equal(extractVideoId("/dQw4w9WgXcQ.html", { video: "too-short" }), "dQw4w9WgXcQ");
  assert.equal(extractVideoId("/not-a-video-id.html", { video: "also-bad" }), null);
  assert.equal(extractVideoId("/short.html", { video: "bad!char123" }), null);
  assert.equal(extractVideoId("", {}), null);
});

test("parseExcerptTokens extracts marks, strips other tags, decodes entities once, and collapses whitespace", () => {
  assert.deepEqual(parseExcerptTokens(""), []);
  assert.deepEqual(parseExcerptTokens(null), []);
  assert.deepEqual(parseExcerptTokens("plain   text\n\there"), [{ text: "plain text here", marked: false }]);
  assert.deepEqual(parseExcerptTokens("  hello   <mark>  world </mark>  test  "), [
    { text: "hello ", marked: false },
    { text: "world", marked: true },
    { text: " test", marked: false },
  ]);
  assert.deepEqual(parseExcerptTokens("<MARK class=\"hit\">Rust</MARK> &amp; <mark>WASM</mark>"), [
    { text: "Rust", marked: true },
    { text: " & ", marked: false },
    { text: "WASM", marked: true },
  ]);
  assert.deepEqual(parseExcerptTokens("<b>alpha</b> <script>alert(1)</script> <em><mark>beta</mark></em>"), [
    { text: "alpha alert(1) ", marked: false },
    { text: "beta", marked: true },
  ]);
  assert.deepEqual(
    parseExcerptTokens("a &lt;mark&gt;literal&lt;/mark&gt; &amp;lt; &quot;q&quot; &#39;s&#39; &#x41; &#66;"),
    [{ text: "a <mark>literal</mark> &lt; \"q\" 's' A B", marked: false }],
  );
  assert.deepEqual(parseExcerptTokens("<mark>outer <mark>inner</mark> tail</mark>"), [
    { text: "outer inner tail", marked: true },
  ]);
  assert.deepEqual(parseExcerptTokens("</mark>stray <mark>   </mark> text"), [{ text: "stray text", marked: false }]);
  assert.deepEqual(parseExcerptTokens("bad &#9999999999; &#x110000; &unknown;"), [
    { text: "bad &#9999999999; &#x110000; &unknown;", marked: false },
  ]);
});

test("pickSubResults keeps up to maxCount anchored section matches and drops the root entry", () => {
  const data = {
    sub_results: [
      { title: "Watching Guide: Full Title", url: "/abcdefghijk.html", excerpt: "root <mark>hit</mark>" },
      { title: "Opening", url: "/abcdefghijk.html#s-1", excerpt: "first <mark>hit</mark>" },
      { title: "Opening duplicate", url: "/abcdefghijk.html#s-1", excerpt: "dup" },
      { title: "Deep Dive", url: "/abcdefghijk.html#s-2", excerpt: "second <mark>hit</mark>" },
      { title: "Conclusion", url: "/abcdefghijk.html#s-3", excerpt: "third <mark>hit</mark>" },
    ],
  };
  assert.deepEqual(pickSubResults(data, "abcdefghijk"), [
    {
      title: "Opening",
      url: "abcdefghijk#s-1",
      excerptTokens: [
        { text: "first ", marked: false },
        { text: "hit", marked: true },
      ],
    },
    {
      title: "Deep Dive",
      url: "abcdefghijk#s-2",
      excerptTokens: [
        { text: "second ", marked: false },
        { text: "hit", marked: true },
      ],
    },
  ]);
  assert.equal(pickSubResults(data, "abcdefghijk", 1).length, 1);
  assert.deepEqual(pickSubResults(data, "abcdefghijk", 0), []);
  assert.deepEqual(pickSubResults({}, "abcdefghijk"), []);
});

test("pickSubResults resolves bare hash anchors and falls back to anchor.text", () => {
  const data = {
    sub_results: [
      { title: "", anchor: { text: "Section Two" }, url: "#s-2", excerpt: "<mark>match</mark>" },
      { title: "   ", url: "/abcdefghijk.html#s-3", excerpt: "ignored because blank title" },
    ],
  };
  assert.deepEqual(pickSubResults(data, "/abcdefghijk.html"), [
    { title: "Section Two", url: "abcdefghijk#s-2", excerptTokens: [{ text: "match", marked: true }] },
  ]);
});

test("mapSearchResult normalizes metadata, duration, members_only, and sub-results", () => {
  const result = mapSearchResult(
    { url: "/fallback000.html" },
    {
      url: "/dQw4w9WgXcQ.html",
      excerpt: "Inside <mark>guide</mark> body",
      meta: {
        video: "dQw4w9WgXcQ",
        title: "Rust, Async: Deep Dive",
        channel: "Systems, Inc: Talks",
        published: "2026-10-08",
        duration: "3725",
        members_only: "true",
      },
      sub_results: [
        { title: "Root", url: "/dQw4w9WgXcQ.html", excerpt: "root" },
        { title: "Async Model", url: "/dQw4w9WgXcQ.html#s-2", excerpt: "<mark>async</mark> runtime" },
      ],
    },
  );
  assert.deepEqual(result, {
    videoId: "dQw4w9WgXcQ",
    url: "dQw4w9WgXcQ",
    title: "Rust, Async: Deep Dive",
    channel: "Systems, Inc: Talks",
    publishedDay: "2026-10-08",
    duration: 3725,
    membersOnly: true,
    excerptTokens: [
      { text: "Inside ", marked: false },
      { text: "guide", marked: true },
      { text: " body", marked: false },
    ],
    subResults: [
      {
        title: "Async Model",
        url: "dQw4w9WgXcQ#s-2",
        excerptTokens: [
          { text: "async", marked: true },
          { text: " runtime", marked: false },
        ],
      },
    ],
  });
});

test("mapSearchResult handles zero duration, missing fields, and members_only states", () => {
  const zero = mapSearchResult(null, {
    url: "/aaaaaaaaaaa.html",
    meta: { duration: "0", members_only: "false" },
  });
  assert.equal(zero.videoId, "aaaaaaaaaaa");
  assert.equal(zero.title, "aaaaaaaaaaa");
  assert.equal(zero.channel, null);
  assert.equal(zero.publishedDay, null);
  assert.equal(zero.duration, 0);
  assert.equal(zero.membersOnly, false);

  const unknown = mapSearchResult(null, {
    url: "/bbbbbbbbbbb.html",
    meta: { duration: "-5", members_only: "unknown", published: "not a time T" },
  });
  assert.equal(unknown.duration, null);
  assert.equal(unknown.membersOnly, null);
  assert.equal(unknown.publishedDay, null);
});

test("mapSearchResult converts UTC published timestamps to the local day", NEEDS_ZONE, () => {
  const mapped = mapSearchResult(null, {
    url: "/ccccccccccc.html",
    meta: { video: "ccccccccccc", title: "Evening", published: EVENING_UTC },
  });
  assert.equal(mapped.publishedDay, DAY_OF_EVENING_UTC);
});

test("collectPageBatch lazily calls data() only up to pageSize and supports pagination", async () => {
  const loaded = [];
  const raw = Array.from({ length: 12 }, (_, idx) => {
    const id = `vid000000${String(idx).padStart(2, "0")}`;
    return mockPagefindResult(id, {}, (vid) => loaded.push(vid));
  });

  const first = await collectPageBatch(raw, 0, 7);
  assert.equal(first.items.length, 7);
  assert.equal(first.nextIndex, 7);
  assert.equal(first.hasMore, true);
  assert.equal(loaded.length, 7, "stops calling data() as soon as pageSize is reached");
  assert.equal(first.items[0].videoId, "vid00000000");
  assert.equal(first.items[6].videoId, "vid00000006");

  const second = await collectPageBatch(raw, first.nextIndex, 7);
  assert.equal(second.items.length, 5);
  assert.equal(second.nextIndex, 12);
  assert.equal(second.hasMore, false);
  assert.equal(loaded.length, 12);
  assert.equal(second.items[0].videoId, "vid00000007");
  assert.equal(second.items[4].videoId, "vid00000011");
});

test("collectPageBatch skips done guides under show='todo' without losing uninspected results", async () => {
  const loaded = [];
  const raw = [
    "vid00000000", // done
    "vid00000001", // todo -> batch 1 item 1
    "vid00000002", // done
    "vid00000003", // todo -> batch 1 item 2
    "vid00000004", // todo -> batch 2 item 1
    "vid00000005", // done
  ].map((id) => mockPagefindResult(id, {}, (vid) => loaded.push(vid)));
  const done = new Set(["vid00000000", "vid00000002", "vid00000005"]);

  const first = await collectPageBatch(raw, 0, 2, { done, show: "todo" });
  assert.deepEqual(
    first.items.map((item) => item.videoId),
    ["vid00000001", "vid00000003"],
  );
  assert.equal(first.nextIndex, 4);
  assert.equal(first.hasMore, true);
  assert.equal(loaded.length, 4, "did not load trailing results beyond what was needed");

  const second = await collectPageBatch(raw, first.nextIndex, 2, { done, show: "todo" });
  assert.deepEqual(
    second.items.map((item) => item.videoId),
    ["vid00000004"],
  );
  assert.equal(second.nextIndex, 6);
  assert.equal(second.hasMore, false);

  // When done is null, show='todo' does not filter anything out.
  const withoutStorage = await collectPageBatch(raw, 0, 2, { done: null, show: "todo" });
  assert.deepEqual(
    withoutStorage.items.map((item) => item.videoId),
    ["vid00000000", "vid00000001"],
  );
});

test("collectPageBatch keeps only done guides under show='done' and short-circuits empty done sets", async () => {
  const loaded = [];
  const raw = [
    "vid00000000", // done -> batch 1 item 1
    "vid00000001", // todo
    "vid00000002", // done -> batch 1 item 2
    "vid00000003", // todo
    "vid00000004", // todo
    "vid00000005", // done -> batch 2 item 1
  ].map((id) => mockPagefindResult(id, {}, (vid) => loaded.push(vid)));
  const done = new Set(["vid00000000", "vid00000002", "vid00000005"]);

  const first = await collectPageBatch(raw, 0, 2, { done, show: "done" });
  assert.deepEqual(
    first.items.map((item) => item.videoId),
    ["vid00000000", "vid00000002"],
  );
  assert.equal(first.nextIndex, 3);
  assert.equal(first.hasMore, true);
  assert.equal(loaded.length, 4, "loaded only the two 2-item chunks needed to fill pageSize");

  const second = await collectPageBatch(raw, first.nextIndex, 2, { done, show: "done" });
  assert.deepEqual(
    second.items.map((item) => item.videoId),
    ["vid00000005"],
  );
  assert.equal(second.nextIndex, 6);
  assert.equal(second.hasMore, false);

  // An empty done set skips calling data() entirely.
  const emptyLoaded = [];
  const emptyRaw = ["vid00000000", "vid00000001"].map((id) =>
    mockPagefindResult(id, {}, (vid) => emptyLoaded.push(vid)),
  );
  const emptyBatch = await collectPageBatch(emptyRaw, 0, 15, { done: new Set(), show: "done" });
  assert.deepEqual(emptyBatch, { items: [], nextIndex: 2, hasMore: false });
  assert.equal(emptyLoaded.length, 0);

  // When done is null, show='done' does not filter anything out.
  const withoutStorage = await collectPageBatch(raw, 0, 2, { done: null, show: "done" });
  assert.deepEqual(
    withoutStorage.items.map((item) => item.videoId),
    ["vid00000000", "vid00000001"],
  );
});

test("collectPageBatch handles all-done lists cleanly", async () => {
  const raw = ["vid00000000", "vid00000001"].map((id) => mockPagefindResult(id));
  const done = new Set(["vid00000000", "vid00000001"]);
  const batch = await collectPageBatch(raw, 0, 15, { done, show: "todo" });
  assert.deepEqual(batch, { items: [], nextIndex: 2, hasMore: false });
});

test("describeSearchStatus formats empty, paginated, exact, channel, todo, and done states", () => {
  assert.equal(
    describeSearchStatus({ totalRaw: 0, shownCount: 0, hasMore: false, query: "", channel: "", show: "all" }),
    "Enter a query or choose a channel to search.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 42, hasMore: false, query: "rust", channel: "", show: "all" }),
    "42 matching guides.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 1, shownCount: 1, hasMore: false, query: "rust", channel: "", show: "all" }),
    "1 matching guide.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 15, hasMore: true, query: "rust", channel: "", show: "all" }),
    "Showing 15 of 42 matching guides.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 0, shownCount: 0, hasMore: false, query: "rust", channel: "", show: "all" }),
    "No guides match “rust”.",
  );
  assert.equal(
    describeSearchStatus({
      totalRaw: 0,
      shownCount: 0,
      hasMore: false,
      query: "rust",
      channel: "Talks",
      show: "all",
    }),
    "No guides match “rust” in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 0, shownCount: 0, hasMore: false, query: "", channel: "Talks", show: "all" }),
    "No guides in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 15, hasMore: true, query: "rust", channel: "", show: "todo" }),
    "Showing 15 guides to do (more available).",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 0, hasMore: true, query: "rust", channel: "", show: "todo" }),
    "Showing 0 guides to do (more available).",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 15, hasMore: false, query: "rust", channel: "", show: "todo" }),
    "15 guides to do match “rust”.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 1, hasMore: false, query: "rust", channel: "", show: "todo" }),
    "1 guide to do matches “rust”.",
  );
  assert.equal(
    describeSearchStatus({
      totalRaw: 42,
      shownCount: 2,
      hasMore: false,
      query: "rust",
      channel: "Talks",
      show: "todo",
    }),
    "2 guides to do match “rust” in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 3, hasMore: false, query: "", channel: "Talks", show: "todo" }),
    "3 guides to do in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 5, shownCount: 0, hasMore: false, query: "rust", channel: "", show: "todo" }),
    "No guides to do match “rust”.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 5, shownCount: 0, hasMore: false, query: "", channel: "Talks", show: "todo" }),
    "No guides to do in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 15, hasMore: true, query: "rust", channel: "", show: "done" }),
    "Showing 15 done guides (more available).",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 1, hasMore: true, query: "rust", channel: "", show: "done" }),
    "Showing 1 done guide (more available).",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 0, hasMore: true, query: "rust", channel: "", show: "done" }),
    "Showing 0 done guides (more available).",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 1, hasMore: false, query: "rust", channel: "", show: "done" }),
    "1 done guide matches “rust”.",
  );
  assert.equal(
    describeSearchStatus({
      totalRaw: 42,
      shownCount: 2,
      hasMore: false,
      query: "rust",
      channel: "Talks",
      show: "done",
    }),
    "2 done guides match “rust” in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 42, shownCount: 3, hasMore: false, query: "", channel: "Talks", show: "done" }),
    "3 done guides in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 5, shownCount: 0, hasMore: false, query: "rust", channel: "", show: "done" }),
    "No done guides match “rust”.",
  );
  assert.equal(
    describeSearchStatus({
      totalRaw: 5,
      shownCount: 0,
      hasMore: false,
      query: "rust",
      channel: "Talks",
      show: "done",
    }),
    "No done guides match “rust” in Talks.",
  );
  assert.equal(
    describeSearchStatus({ totalRaw: 5, shownCount: 0, hasMore: false, query: "", channel: "Talks", show: "done" }),
    "No done guides in Talks.",
  );
});
