# Full-Text Search with Pagefind: Implementation Plan

Written on 2026-12-10. Adds full-text search across all published watching guides on the static site using
[Pagefind](https://pagefind.app/), adapting the workflow from the sibling `hnreader` project (`pagefind.yml`,
`npx -y pagefind` in `deploy.sh`, `data-pagefind-*` HTML annotations, and a dedicated `/search` page using Pagefind's
JavaScript API).

## Why Pagefind

Guides are added at 3–5 per day (~1,100–1,800/year). A single client-side JSON index would approach Cloudflare Pages'
25 MiB per-file limit within ~2 years, bust browser caches on every daily deploy, and incur growing mobile memory/CPU
cost. Pagefind crawls the generated HTML at build time and emits small chunked index files under `_site/pagefind/`, so
each query only downloads the fragments it needs (~30–100 KB), with stemming, CJK support, highlighted excerpts, and
per-heading sub-results built in.

## Decisions

1. **Dedicated `/search` page (`search.html` + `search.mjs`):** Matches `hnreader` and keeps `index.html` fast and
   uncluttered for browsing, sorting, grouping, and title/channel filtering. Linked as `search` (extensionless, for
   Cloudflare Pages) from `index.html` and from every guide page's `.site-nav` (`← All guides` · `Search` · `○ Done`).
2. **Build step outside the Python CLI:** `pagefind.yml` in the repository root configures Pagefind (`site: _site`,
   `output_subdir: pagefind`), and `deploy.sh` runs `npx -y pagefind` between `ces-youtube-tools site` and
   `npx -y wrangler pages deploy`. `ces-youtube-tools site` stays pure Python with no new runtime dependency, matching
   how `wrangler` is kept outside the CLI.
3. **Members-only privacy invariant:** Pagefind only indexes the HTML files written to `OUT`, so guides excluded by
   `site` (members-only or unknown availability without `--include-members-only`) are never indexed. `site` clears `OUT`
   on every run (including any previous `pagefind/` folder), so stale indexed pages cannot linger.
4. **Clean indexing boundaries and segment deep-links:**
   - `site_index.html` and `site_search.html` put `data-pagefind-ignore` on `<body>`, so only guide pages are indexed.
   - `guide_page.html` wraps `$body` in `<div class="guide-body" data-pagefind-body>` inside `<main>`, automatically
     excluding `.player-area`, `.site-nav`, `.members-hint`, `.written-by`, and `.done-end` from the search corpus.
   - `markdown_to_html` assigns deterministic `id="s-1"`, `id="s-2"`, … attributes to `<h2>` headings so Pagefind's
     `sub_results` deep-link directly to the matching segment of a guide (`<video_id>#s-3`).
   - Guide metadata for Pagefind uses element-content tags inside a hidden container (`<span data-pagefind-meta="title">`
     etc.) rather than `key:value` attribute syntax, avoiding Pagefind's comma/colon splitting on arbitrary YouTube
     titles and channel names.
5. **No `innerHTML` for excerpts:** Unlike `hnreader`'s `excerpt.innerHTML`, Pagefind's `<mark>…</mark>` excerpt string
   is parsed by a pure helper into `{ text, marked }` segments and rendered exclusively with `createElement("mark")` and
   `textContent`, preserving the project's XSS invariant ([design.md](design.md)).
6. **Scalable lazy `result.data()` loading:** Unlike `hnreader`'s `Promise.all` across all matches, `site_search.mjs`
   fetches `result.data()` only for the visible batch (15 results at a time, loading more on demand). Publish-date
   sorting is delegated to Pagefind's native `data-pagefind-sort="published"` so broad queries across thousands of
   guides do not fetch hundreds of fragment files.
7. **Done marks, URL hash, and extensionless links:**
   - `site_search.mjs` imports `./site_done.mjs` to show `○`/`✓` Done toggles on every result row, support a
     `Show: All | To do` filter, and sync across tabs (`storage` event) and bfcache (`pageshow`).
   - Search state (`#q=...&channel=...&sort=relevance|published&show=all|todo`) lives in the URL hash (not
     `localStorage`), so clicking Back from a guide restores the search.
   - Pagefind URLs (`/abcdefghijk.html#s-3`) are normalized to extensionless relative links (`abcdefghijk#s-3`).
8. **Dynamic Pagefind import and `node --test` support:** `site_search.mjs` dynamically calls
   `import("./pagefind/pagefind.js")` inside `main()` (never a top-level static import). Pure functions are exported
   with no DOM or Pagefind side effects so `tests/js/site_search.test.mjs` runs under `uv run pytest` without a built
   `pagefind/` folder, and opening `/search` without running Pagefind shows a clear non-fatal status message.

### Items to verify during implementation

Record the observed behavior (with date and recheck command) in [implementation_notes.md](implementation_notes.md):

- Pagefind reads element-content `data-pagefind-meta`, `data-pagefind-filter`, and `data-pagefind-sort` from a `hidden`
  container inside `<body>` (outside `data-pagefind-body`) without indexing those labels as body text, including titles
  and channels containing commas `,` and colons `:`.
- Pagefind's ordering of guides with no `data-pagefind-sort="published"` attribute when sorting `{ published: "desc" }`
  (confirm they sort last, or decide whether to emit a sentinel date).
- Pagefind `sub_results` URLs and anchors generated from `<h2 id="s-1">…</h2>`, and `npx wrangler pages dev _site`
  serving `/search` and `/pagefind/*`.

## Step 1: Guide HTML Annotations & `<h2>` Section Anchors

Prepare the generated guide HTML so Pagefind indexes clean guide text with structured metadata and segment anchors.

- **`src/ces_youtube_tools/guide_html.py`:**
  - In `markdown_to_html(markdown)`: parse tokens with `MarkdownIt` (keeping `"html": False`, `"typographer": True`,
    and `["table", "replacements", "smartquotes"]`), walk top-level `heading_open` tokens where `token.tag == "h2"`,
    and set `token.attrSet("id", f"s-{index}")` (`s-1`, `s-2`, …) before `parser.renderer.render(...)`. This uses
    markdown-it's token API cleanly without regexes on HTML or altering non-`<h2>` headings.
  - Add a frozen dataclass `GuideSearchMeta` (or optional keyword parameters on `render_guide_page`) carrying the
    metadata Pagefind needs when building site pages (`title`, `channel`, `published`, `upload_date`, `duration`,
    `members_only`).
  - Add a helper `_pagefind_meta(video_id, search_meta) -> str` that emits a `<div class="pagefind-meta" hidden>`
    block (only when `link_to_index=True` and `search_meta` is given) containing HTML-escaped element-content tags:
    - `<span data-pagefind-meta="video">{video_id}</span>` (uses key `video` rather than `video_id`, keeping raw YAML
      `video_id:` absent from rendered guide HTML)
    - `<span data-pagefind-meta="title">{escape(title)}</span>` (ensures search shows `SitePage.title` rather than a
      `Watching Guide: ` `<h1>` prefix)
    - `<span data-pagefind-meta="channel" data-pagefind-filter="channel">{escape(channel)}</span>` (when `channel` is
      set)
    - `<span data-pagefind-meta="published" data-pagefind-sort="published">{escape(published_or_date)}</span>`
      (when `published` or `upload_date` is set; `published` UTC ISO string preferred, else `upload_date` `YYYY-MM-DD`,
      using element-content syntax so colons in ISO timestamps are not parsed as `key:value`)
    - `<span data-pagefind-meta="duration">{duration}</span>` (when `duration` is not `None`)
    - `<span data-pagefind-meta="members_only">{value}</span>` (`"true"`, `"false"`, or `"unknown"`)
  - Update `_index_link(video_id)` to include the `Search` link right after `← All guides`:
    `<nav class="site-nav"><a href="./">&larr; All guides</a><a href="search">Search</a>{toggle}</nav>`.
- **`src/ces_youtube_tools/templates/guide_page.html`:**
  - Add `$pagefind_meta` and wrap `$body` in `<div class="guide-body" data-pagefind-body>` inside `<main>`:
    ```html
    <main>
    $pagefind_meta<div class="guide-body" data-pagefind-body>
    $body
    </div>
    $written_by$done_end</main>
    ```
  - Existing CSS selectors (`main table`, `main li`, `main p`, `.written-by + .done-end`) and inline JS style hints
    continue to work identically because none use direct-child `main >` selectors and `.written-by`/`.done-end` remain
    adjacent siblings.
  - Add a small `scroll-margin-top: 16px` rule on `h2[id]` so jumping to `<video_id>#s-3` leaves breathing room.
- **`src/ces_youtube_tools/static_site.py`:**
  - In `collect_pages`, compute `title = metadata.title or guide_title(markdown, path.stem)` before calling
    `render_guide_page`, and pass the search metadata (`title`, `channel`, `published`, `upload_date`, `duration`,
    `members_only`) into `render_guide_page`.
- **Tests:**
  - **`tests/test_guide_html.py`:**
    - Update `<h2>Opening</h2>` expectations to `<h2 id="s-1">Opening</h2>` and add a test with multiple `<h2>`
      headings verifying sequential `s-1`, `s-2`, … IDs (while `<h1>` and `<h3>` get no `id`).
    - Test `data-pagefind-body` wraps the guide body while `.written-by` and `.done-end` stay outside it.
    - Test `Search` link appears in `.site-nav` only when `link_to_index=True`.
    - Test `$pagefind_meta` renders escaped metadata/filter/sort tags (including titles/channels with `<`, `&`, `,`, `:`)
      and omits optional tags when fields are `None`.
  - **`tests/test_static_site.py`:**
    - Verify published guide pages carry `data-pagefind-body` and their Pagefind metadata (`channel`, `published`,
      `title`, `video`), and that `video_id:` YAML front matter still does not appear in `page.html`.

## Step 2: Pure Search Module (`site_search.mjs`) & Node Tests

Create the search page's ES module following the exact structure of `site_index.mjs` and `site_done.mjs`: pure exported
functions first (JSDoc-documented, zero DOM or Pagefind side effects on import), followed by browser wiring guarded by
`if (typeof document !== "undefined")`.

- **`src/ces_youtube_tools/templates/site_search.mjs`:**
  - Imports only from `./site_done.mjs` (`DONE_KEY`, `browserStorage`, `readDone`, `setDone`, `showToggle`). Must **not**
    import `./site_index.mjs` because importing `site_index.mjs` in a browser executes its top-level `main()`.
  - Keep `formatDuration` and `localDay` as small local pure helpers (or share via a side-effect-free helper if needed;
    keeping them self-contained avoids adding another file to the site).
  - **Pure exported functions:**
    - `DEFAULT_SEARCH = Object.freeze({ q: "", channel: "", sort: "relevance", show: "all" })` and `SEARCH_CHOICES`
      (`sort: { relevance: "Relevance", published: "Newest first" }`, `show: { all: "All", todo: "To do" }`).
    - `parseSearchState(hash)` / `formatSearchState(state)`: parse and serialize URL hash parameters (`q`, `channel`,
      `sort`, `show`), falling back to defaults for unknown values and omitting default/empty keys cleanly.
    - `normalizeGuideUrl(url)`: turn Pagefind URLs such as `"/abcdefghijk.html"`, `"/abcdefghijk.html#s-3"`, or
      `"abcdefghijk#s-3"` into extensionless relative links `"abcdefghijk"` or `"abcdefghijk#s-3"`.
    - `extractVideoId(url, meta)`: return `meta.video` if it matches `/^[A-Za-z0-9_-]{11}$/`, else extract the ID from
      the normalized URL path, else `null`.
    - `parseExcerptTokens(excerptHtml)`: strip any tag other than `<mark>`/`</mark>`, split into
      `Array<{ text: string, marked: boolean }>`, decode standard HTML entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`,
      `&#39;`, numeric `&#...;` / `&#x...;`), and collapse redundant whitespace. Guarantees zero `innerHTML` usage.
    - `pickSubResults(data, pageUrl, maxCount = 2)`: filter `data.sub_results` to anchored section matches (dropping
      the unanchored root entry that duplicates the page URL), returning up to `maxCount` entries with `{ title, url,
      excerptTokens }`.
    - `mapSearchResult(rawResult, data)`: convert a Pagefind result and its loaded `data()` payload into a display
      record (`videoId`, `url`, `title`, `channel`, `publishedDay` via `localDay`, `duration`, `membersOnly`,
      `excerptTokens`, `subResults`).
    - `collectPageBatch(results, startIndex, pageSize, { done, showTodo })`: async function that iterates through
      Pagefind's `results` slice starting at `startIndex` in small concurrent chunks (e.g., 5 at a time), calling
      `result.data()`, mapping each item, skipping done video IDs when `showTodo && done !== null`, and stopping as soon
      as `pageSize` visible items are collected or `results` is exhausted. Returns `{ items, nextIndex, hasMore }`.
    - `describeSearchStatus({ totalRaw, shownCount, hasMore, query, channel, showTodo })`: format clear status strings
      (e.g., `"Enter a query or choose a channel to search."`, `"42 matching guides."`,
      `"Showing 15 of 42 matching guides."`, `"No guides match “rust”."`, or `"No guides to do match “rust”."`). When
      `showTodo` is active, avoid mixing filtered `shownCount` with unfiltered `totalRaw`: show an open-ended count
      while `hasMore` is `true` (e.g., `"Showing 15 guides to do (more available)."`) and the exact filtered count once
      `hasMore` is `false` (e.g., `"15 guides to do match “rust”."`).
  - **Browser wiring (`main()`):**
    - Dynamically imports `./pagefind/pagefind.js`. If loading fails (for example, `site` was run without `pagefind`),
      shows `"Full-text search index is not available. Run npx -y pagefind after building the site."` and leaves the
      search controls disabled.
    - Configures Pagefind (`pagefind.options({ excerptLength: 35 })`), calls `pagefind.init()`, and populates the
      channel `<select>` from `await pagefind.filters()` using `Intl.Collator` sorting.
    - Debounces typing (200 ms) with `pagefind.preload(query)` for responsive queries; also runs immediately on form
      submit (`Enter`) or filter/sort/show change.
    - Guards against stale async responses with a monotonically increasing `requestId` counter so out-of-order responses
      from fast typing never overwrite newer results.
    - Builds `pagefind.search(query || null, { filters, sort })`:
      - `filters`: `{ channel: [state.channel] }` when a channel is selected, else `{}`.
      - `sort`: `{ published: "desc" }` when `state.sort === "published"`, else `{}`.
      - Allows channel-only browsing when `q` is empty and `channel` is selected (matching `hnreader`).
    - Renders each result item matching the index page's visual language:
      - Round `○`/`✓` Done toggle on the left (when `localStorage` is available), handled via delegated click listener
        updating the row in place (same UX as `site_index.mjs`).
      - Title link (`<video_id>`), `.meta` line (local publish day, channel, formatted duration, members-only/unknown
        badge).
      - Highlighted excerpt rendered via `document.createTextNode` and `element("mark", null, token.text)`.
      - Optional sub-result list (up to 2 matching `<h2>` segments) with direct anchor links (`<video_id>#s-3`) and
        their highlighted snippets.
    - "Load more" button calls `collectPageBatch` from `state.nextIndex` and appends the next 15 results.
    - Keeps `#q`, `#channel`, `#sort`, `#show` in sync with URL hash (`history.replaceState` + `hashchange`), and
      refreshes Done states on `pageshow` (bfcache) and cross-tab `storage` events.
- **Node tests in `tests/js/site_search.test.mjs`:**
  - Automatically picked up by `tests/test_js.py` and run in both `Asia/Taipei` and `America/Los_Angeles`.
  - Cover `parseSearchState` / `formatSearchState`, `normalizeGuideUrl`, `extractVideoId`, `parseExcerptTokens`
    (entities, nested/stripped non-`<mark>` tags, multiple `<mark>` spans, plain text), `pickSubResults`,
    `mapSearchResult` (timezone day conversion, unknown fields, members-only states), `collectPageBatch` (mock
    `results` verifying lazy `.data()` calls stop at `pageSize`, `showTodo` skipping done items, and `hasMore`
    boundaries), and `describeSearchStatus`.

## Step 3: Search Page Template, Navigation Links & `site` Output

Wire the search page into the generated static site and add navigation links across all pages.

- **`src/ces_youtube_tools/templates/site_search.html`:**
  - Includes `<meta name="generator" content="ces-youtube-tools">` and `<meta name="robots" content="noindex, nofollow">`
    in `<head>`, matching `site_index.html`.
  - Matches `site_index.html`'s design tokens, typography (`Literata`, `Inter`), light palette (`--bg`, `--accent`,
    `--field`, `--row-hover`), `.segmented` radio controls, `.done-toggle`, `.meta`, and `.badge` styles.
  - `<body data-pagefind-ignore>` so the search page itself is never indexed.
  - Top nav: `<nav class="site-nav"><a href="./">&larr; All guides</a></nav>` above `<h1>Search guides</h1>`.
  - Controls:
    - Search input (`<input type="search" id="q" placeholder="Search full text of guides" autocomplete="off">`).
    - Channel `<select id="channel"><option value="">All channels</option></select>`.
    - Segmented radio rows for `Sort` (`Relevance | Newest first`) and `Show` (`All | To do`, hidden without storage).
    - `Reset` button.
  - Status line (`<p class="count" id="status" aria-live="polite">`), `<ol class="guides" id="results">`, and
    `<button type="button" id="load-more" hidden>Load more</button>`.
  - Excerpt and sub-result styles: `<mark>` highlighted with soft accent/yellow (`var(--flash)` or tinted accent),
    compact indented `.sub-results` list under the main excerpt, and `@media (prefers-reduced-motion: reduce)`.
  - `<noscript><p class="empty">Full-text search needs JavaScript.</p></noscript>`.
  - `<script type="module" src="search.mjs"></script>`.
- **`src/ces_youtube_tools/templates/site_index.html`:**
  - Add `data-pagefind-ignore` to `<body>`.
  - Add a clean `Search` link (`<a href="search">Search full text</a>` or a header row pairing `<h1>Watching guides</h1>`
    with a `Search` link styled like the site's controls/nav) so full-text search is one click away from the index.
- **`src/ces_youtube_tools/static_site.py`:**
  - In `write_site`, add `"search.html": _read_template("site_search.html")` and
    `"search.mjs": _read_template("site_search.mjs")` to the written files.
  - Update `write_site`'s docstring file list.
- **`src/ces_youtube_tools/cli/site_cmd.py`:**
  - Update the command docstring and post-build output to mention building the search index before deploying (e.g.,
    `Index search with: npx -y pagefind --site OUT` alongside `Deploy with: npx wrangler pages deploy OUT`).
- **Tests in `tests/test_static_site.py`:**
  - Update `test_write_site_writes_every_file` to expect `search.html` and `search.mjs` matching their templates.
  - Update `test_write_site_writes_every_module_a_script_imports` to assert `("search.mjs", "./site_done.mjs") in imports`
    and verify `missing == []` (dynamic `import("./pagefind/pagefind.js")` is intentionally excluded from static imports
    because Pagefind runs after `write_site`).
  - Assert `data-pagefind-ignore` is present on `index.html` and `search.html`, and `href="search"` is present on both
    `index.html` and guide pages.
  - Confirm `test_write_site_clears_its_own_folder` removes an existing `pagefind/` subfolder on rebuild.

## Step 4: Build & Deploy Integration

Mirror `hnreader`'s Pagefind configuration and deploy script.

- **`pagefind.yml`** (new file in repository root):
  ```yaml
  site: _site
  output_subdir: pagefind
  ```
- **`deploy.sh`:**
  - Run `npx -y pagefind` immediately after `uv run ces-youtube-tools site -o _site --include-members-only` and before
    `npx -y wrangler pages deploy --branch=main --commit-dirty=true`.
  - Because `deploy.sh` uses `set -euo pipefail`, a Pagefind failure aborts the deploy before anything is uploaded.

## Step 5: Verification & Documentation

- **Automated checks:**
  - `uvx ruff check .` and `uvx ruff format --line-length 120`
  - `uvx prek run --files <changed-files>`
  - `uvx basedpyright`
  - `uv run pytest` (confirm Node JS tests in `tests/js/` run and pass in both time zones, not skipped)
- **End-to-end Pagefind + local server check:**
  - Build a local site into `_site` with `uv run ces-youtube-tools site -o _site` (and once with `--include-members-only`
    against a temp copy or test directory to verify members-only exclusion).
  - Run `npx -y pagefind` and verify `_site/pagefind/pagefind.js` and chunks are generated cleanly, only guide pages
    are indexed (`index.html` and `search.html` skipped), and excluded members-only guides do not appear in Pagefind's
    indexed page count.
  - Serve with `npx -y wrangler pages dev _site` and test in Firefox and Chrome:
    - Query words appearing only in guide bodies (not titles); confirm highlighted `<mark>` excerpts render cleanly.
    - Click a segment sub-result (`<video_id>#s-N`); confirm the guide opens scrolled to that `<h2>` heading and the
      embedded player and timestamp links still work.
    - Filter by channel (including a channel with special characters if available), toggle `Sort: Relevance | Newest`,
      toggle `Show: All | To do`, toggle Done on a search result, hit Back from a guide page to confirm hash state
      restores the query, and test "Load more" pagination.
    - Test `/search` after running `site` *without* `npx -y pagefind` to confirm the graceful error message appears.
- **Documentation updates:**
  - **`docs/design.md`:** Add a "Full-text search" subsection under "Guide metadata and a private site", add build order
    item 16, and update "`site` command" and "Guide pages" (`search.html`, `search.mjs`, `<h2>` anchors, Pagefind step
    in `deploy.sh`).
  - **`docs/implementation_notes.md`:** Record the verified Pagefind findings (version tested, element-content metadata
    with commas/colons, missing `published` sort behavior, `sub_results` anchors, and `wrangler pages dev _site`
    behavior) with dates and recheck commands.
  - **`README.md`:** Briefly note full-text search on the site (`search.html`, `search.mjs`, and `npx -y pagefind` in
    `deploy.sh`).
