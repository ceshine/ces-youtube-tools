# Pre-Release Audit: Personal & Sensitive Information for Removal

> **IMPORTANT:** This audit report intentionally cites the sensitive identifiers, URLs, and commit metadata found in the
> repository so you can locate and scrub them. **Delete this file before releasing the repository publicly** (do not
> commit it to the public history).

- **Audit date:** 2026-12-12
- **Scope:** All tracked files in the working tree (HEAD `ee59136e`, plus unstaged changes in `deploy.sh`), all 117
  commits in Git history (`705584ea`..`ee59136e`), commit messages, author/committer metadata, and `.gitignore` coverage.

## Executive Summary

- **No hard credentials or secrets were found** anywhere in the current tree or Git history (no API keys, tokens,
  passwords, private keys, Firefox cookies, `.env` files, real transcripts, or generated watching guides).
- **Several high- and medium-sensitivity personal items ARE present** in both tracked files and Git history and should
  be removed or sanitized before making the repository public:
  1. **Live private Cloudflare Pages URLs and personal Cloudflare Access team domain** (`ceshine.cloudflareaccess.com`,
     `ces-youtube-watching-guides.pages.dev`, `77bf24d5.ces-youtube-watching-guides.pages.dev`).
  2. **An unlisted YouTube members-only perk video URL** (`ColFp8utld8`) that plays without cookies.
  3. **Personal Gmail address (`shuanck@gmail.com`)** in Author/Committer metadata across all 117 commits.
  4. **Personal paid YouTube memberships, viewing habits, members-only video IDs, and short auto-caption excerpts**
     (`@TheYoungTurks`, David Pakman, Luke Beasley, `3i2C3IB3PaA`, `aA8hOuWCJvQ`, `pHiM7g3u2A8`, etc.) across docs and
     tests.
  5. **Personal Firefox profile display name** (`"YouTube Turk"`) in docs and tests.
  6. **Minor environment, hardware, and unrelated-project references** (`hnreader`, `prescription_pb2.py`, RTX 4060 Ti
     specs, personal guide counts, `Asia/Taipei`).
- Because items 1–5 also appear in **previous commits**, editing the working tree in place is insufficient. The chosen
  strategy is to **keep this private repository frozen as a historical archive** and **create a brand-new public Git
  repository as the new active repo**, seeded from a clean, sanitized snapshot (see [Release & Migration Plan](#release--migration-plan)).

---

## High Priority (Strongly Recommended to Remove)

### 1. Personal Cloudflare Access Team Domain & Live Private Pages Deployment URLs

Your private static site (which hosts members-only watching guides behind Cloudflare Access) has its live project name,
production URL, a specific preview deployment URL, and your personal Cloudflare Access team domain hardcoded in the
repository.

- **Exposed values:**
  - Cloudflare Access tenant domain: `https://ceshine.cloudflareaccess.com/cdn-cgi/access/login/ces-youtube-watching-guides.pages.dev?...`
  - Production Pages URL: `https://ces-youtube-watching-guides.pages.dev/`
  - Preview deployment URL: `77bf24d5.ces-youtube-watching-guides.pages.dev`
  - Pages project name: `ces-youtube-watching-guides`
- **Current files:**
  - `deploy.sh`: L8 (`site_url="https://ces-youtube-watching-guides.pages.dev/"`)
  - `wrangler.toml`: L1 (`name = "ces-youtube-watching-guides"`)
  - `docs/implementation_notes.md`: L480, L482, L486 (`ceshine.cloudflareaccess.com`), L487 (`77bf24d5...`), L503–L505,
    L511, L517, L536
  - `docs/design.md`: L837–L838, L964–L965
- **Git history:**
  - Introduced in commits `c06d36e7` (2026-10-20; **commit message also names `ces-youtube-watching-guides`**),
    `7c1ddcba` (2026-10-20), `9b00660d`, `0924580f`, `e4200926`, `36723410`, and touched in later commits.
- **Why remove:** Exposes the exact URLs of a private site hosting members-only content and your Cloudflare Zero Trust
  team domain. If Access were ever misconfigured, these URLs would be immediately discoverable from the public repo.
- **Recommended action:**
  - Replace personal project/domain names in `docs/design.md` and `docs/implementation_notes.md` with placeholders
    (`<project>.pages.dev`, `<hash>.<project>.pages.dev`, `<team>.cloudflareaccess.com`).
  - Either replace `wrangler.toml` with a tracked `wrangler.toml.example` (and gitignore `wrangler.toml`), or replace
    `name` with a placeholder; update `deploy.sh` to read the site URL from an environment variable (e.g., `SITE_URL` or
    parsed from local `wrangler.toml`) rather than hardcoding your personal `.pages.dev` URL.
  - Note: `deploy.sh` currently has an uncommitted local change (`WRANGLER_HIDE_BANNER=true`); handle it alongside this
    cleanup.

### 2. Unlisted Members-Only Perk Video URL

A direct URL to an unlisted members-only perk livestream replay is documented, and the note itself explicitly records
that it plays **without** authentication cookies.

- **Exposed value:** `https://www.youtube.com/watch?v=ColFp8utld8` (`[MEMBERS] The Young Turks & Bonus Episode!`)
- **Current file:** `docs/implementation_notes.md`: L75–L80
- **Git history:** Introduced in commit `8566051e` (2026-10-09).
- **Why remove:** Publishing an unlisted member perk link publicly gives non-members direct playback access to paid
  creator content, contradicting the project's own privacy guidelines (`docs/design.md` L824–L827).
- **Recommended action:** Replace the video ID with a placeholder (`<unlisted video id>`) and generalize the description
  (remove the specific show title).

### 3. Personal Email Address in Git Commit Metadata

Every commit in the repository records your personal Gmail address as both Author and Committer.

- **Exposed value:** `Ceshine Lee <shuanck@gmail.com>`
- **Git history:** All 117 commits (`705584ea` through `ee59136e`).
- **Why consider removing:** Public GitHub commit metadata is heavily scraped for spam and correlates your personal
  email with your GitHub account. (Skip this only if `shuanck@gmail.com` is already intentionally public on your GitHub
  commits.)
- **Recommended action:** Rewrite author/committer email to your GitHub noreply email
  (`<id>+ceshine@users.noreply.github.com`) or squash into a fresh initial commit using that email, and configure local
  `git config user.email` accordingly.

---

## Medium Priority (Recommended to Sanitize)

### 4. Personal YouTube Subscriptions, Paid Memberships, Real Video IDs & Members-Only Caption Excerpts

Documentation and test fixtures reference channels you personally follow/pay for (revealing political viewing habits and
paid channel memberships), real members-only video IDs, real cached video IDs, and short auto-caption quotes from a
members-only video. (`docs/design.md` L827 itself notes that members-only video IDs "tie it to the owner's membership.")

- **Personal channels / paid memberships mentioned:**
  - `@TheYoungTurks` / `The Young Turks` / `TYT` (`UC1yBKRuGpC1tSM73A0ZjYjQ`) — explicitly described as *"a channel the
    user is a member of"* (`docs/implementation_notes.md` L14–L15)
  - David Pakman and Luke Beasley (`docs/implementation_notes.md` L236)
  - **Current files:**
    - `docs/implementation_notes.md`: L14–L15, L34, L42, L65, L75, L97, L180, L224, L236–L237
    - `docs/design.md`: L1049–L1050 (`@TheYoungTurks`, `UC1yBKRuGpC1tSM73A0ZjYjQ`)
    - `docs/asr_options.md`: L88 (`3-hour TYT stream`)
    - `tests/cli/test_browse_cmd.py`: L20–L21, L120, L162, L165–L166, L215, L220, L222, L404
    - `tests/test_listing.py`: L18, L51, L107
- **Real members-only video IDs & caption snippets:**
  - `3i2C3IB3PaA` (TYT members-only video):
    - `docs/implementation_notes.md`: L180, L210–L211, L441, L459
    - `docs/implementation_notes.md`: L187, L189, L453 (short caption/quote snippets from this members-only video:
      `"All right. Uh," / "this<00:00:05.920><c> will</c>..."`, `"could make sure that they served Israel" / "100%."`,
      and `"chill in grease"`)
    - `tests/cli/conftest.py`: L27, L29–L30
    - `tests/cli/test_browse_cmd.py`: L25, L171, L502, L511, L527, L530
    - `tests/cli/test_guide_cmd.py`: L24, L31, L43, L47, L54–L55, L60, L68, L78, L89–L90, L105, L118, L121, L131, L143,
      L146, L169
    - `tests/cli/test_transcript_cmd.py`: L38, L42, L44, L59
    - `tests/test_video.py`: L11–L22, L26, L30
  - `aA8hOuWCJvQ` (TYT members-only video):
    - `docs/implementation_notes.md`: L244, L260
- **Other real video IDs from personal viewing / local cache:**
  - `pHiM7g3u2A8` (referenced via `~/.cache/ces-youtube-tools/pHiM7g3u2A8/prompt.md`):
    - `docs/20261107_pi_generator_plan.md`: L16
  - `bg4f_7W_Rr0` (with political A/B-tested titles):
    - `docs/implementation_notes.md`: L117–L119
  - `VtuqHVL6dPk`, `7SF8GJT0pxo`, `REttiUk0ihw` (David Pakman / Luke Beasley videos):
    - `docs/implementation_notes.md`: L241–L243, L260
  - *(Benign public examples that are fine to keep: `@3blue1brown` / `UCYO_jab_esuFRV4b17AJtAw` and its public videos
    `aircAruvnKk`, `GlYgs6v2YfU`; plus `@AIEngineer` in `docs/implementation_notes.md` L123 as a handle-collision
    example.)*
- **Git history:** Present across numerous commits starting from `4ab918ea`, `8566051e`, `660f773e`, `71e570c2`,
  `b278f8d8`, `9b00660d`, `a080c982`, and the refactor commits (`7d9482e6`, `8741424b`, `8e0ef615`).
- **Recommended action:**
  - Replace `3i2C3IB3PaA` and `@TheYoungTurks` / `UC1yBKRuGpC1tSM73A0ZjYjQ` in tests with synthetic placeholders
    (`abcdefghijk` / `dQw4w9WgXcQ` / `ExampleChannel` / `UCxxxxxxxxxxxxxxxxxxxxxx`), matching the style already used in
    `tests/conftest.py` and `tests/fixtures/sample_guide.md`.
  - In `docs/implementation_notes.md`, `docs/design.md`, `docs/asr_options.md`, and `docs/20261107_pi_generator_plan.md`,
    anonymize channel names, replace personal/members-only video IDs with placeholders (`<members-only id>`,
    `<video id>`), and replace the caption snippets on L187–L189 and L453 with synthetic examples.

### 5. Personal Firefox Profile Display Name

The real display name of your dedicated Firefox profile (`"YouTube Turk"`) is hardcoded in docs and test fixtures.

- **Current files:**
  - `docs/implementation_notes.md`: L276, L278, L314
  - `tests/conftest.py`: L48, L64
  - `tests/test_firefox.py`: L28, L43
  - `tests/cli/test_config_cmd.py`: L29
- **Git history:** Present since `445f8482` and `4ab918ea` (2026-10-09).
- **Recommended action:** Rename `"YouTube Turk"` to a generic name such as `"YouTube"` or `"YouTube Member"` in both
  tests and docs.

---

## Low Priority / Informational (Owner Discretion)

### 6. References to Other Unrelated / Private Projects

- **`hnreader` sibling project:** `docs/20261210_site_pagefind_plan.md` (L4, L18, L37, L40, L175, L239) repeatedly
  references a sibling project named `hnreader` and its internal design details (`excerpt.innerHTML`, `Promise.all`). If
  `hnreader` is a private personal project, consider removing those references.
- **Unrelated filename in Ruff exclude list:** `.pre-commit-config.yaml` L22 contains
  `"jupyter_notebook_config.py,jupyter_server_config.py,prescription_pb2.py,**/notebooks/*.py"`. The
  `prescription_pb2.py` entry looks like a leftover copy-paste from another (possibly work or healthcare-related)
  repository.
- **Recommended action:** Remove `prescription_pb2.py` (and the unused notebook excludes if desired) from
  `.pre-commit-config.yaml`, and optionally remove `hnreader` mentions from `docs/20261210_site_pagefind_plan.md` (or
  drop historical `docs/2026*.md` implementation plans before release if they aren't needed publicly).

### 7. Personal Machine Hardware & Local Usage Statistics

- **GPU / driver fingerprint:** `docs/asr_options.md` L24–L29, L86 records your exact workstation GPU and driver
  (`NVIDIA GeForce RTX 4060 Ti, 16 GB VRAM, driver 580.178.04 (CUDA 13.0)`). Commit message `4a685de5` also mentions
  `RTX 4060 Ti 16 GB, CUDA 13.0`.
- **Personal guide library counts & usage cadence:**
  - `docs/implementation_notes.md` L560–L569 cites your actual guide counts (`106 public guides, 109 members-only/unknown
    guides`, `215 guides` total).
  - `docs/20261210_site_pagefind_plan.md` L10 notes your daily rate (`3–5 per day`).
- **Local CLI tooling details:**
  - `docs/20261107_pi_generator_plan.md` L64 mentions your installed Pi package (`pi-subagents`).
  - `docs/20261105_guide_provenance_plan.md` L27 notes your local Claude Code default model (`claude-opus-5-5 on this
    machine`).
- **Recommended action:** Optional. Low risk, but easy to generalize (e.g., "a 16 GB VRAM GPU", "~200 guides") if you
  want a cleaner public doc set.

### 8. Timezone / Geographic Hint (`Asia/Taipei`)

- **Locations:** `README.md` (L158, L276), `AGENTS.md` (L123, L167), `docs/design.md` (L80, L728, L1032),
  `docs/implementation_notes.md` (L239, L248), `docs/20261021_interactive_index_implementation.md` (L43, L75, L93, L205),
  `docs/20261210_site_pagefind_plan.md` (L188), `src/ces_youtube_tools/config.py` (L89, L103, L130), multiple test files
  (`tests/test_js.py`, `tests/test_guide.py`, `tests/test_backfill.py`, `tests/test_config.py`, `tests/test_pipeline.py`,
  `tests/conftest.py`, `tests/cli/test_backfill_cmd.py`, `tests/js/site_index.test.mjs`,
  `tests/js/site_search.test.mjs`), and commit messages (`9b00660d`, `b0807bbc`, `e4200926`, `4870299f`).
- **Assessment:** `Asia/Taipei` is a common UTC+8 test timezone paired with `America/Los_Angeles`, and is harmless if
  your public profile already associates you with Taiwan. Only change it if you prefer not to hint at your timezone.

### 9. Author Name & GitHub Handle (`Ceshine Lee`, `ceshine`)

- **Locations:** `LICENSE` L3 (`Copyright (c) 2026 Ceshine Lee`), `.pre-commit-config.yaml` L33
  (`https://github.com/ceshine/lort`), package/CLI name `ces-youtube-tools` (`ces_youtube_tools`), commit `e10f9bfd`.
- **Assessment:** Intentional, given the remote `git@github.com:ceshine/ces-youtube-tools.git`. Listed only for
  completeness.

---

## Verified Clean (No Issues Found)

The following categories were checked across both the current working tree and all 117 commits in Git history:

- **Secrets & credentials:** No API keys, OAuth tokens, Cloudflare API tokens/account IDs, JWTs, `CF_Authorization`
  values, YouTube session cookies (`SAPISID`, `LOGIN_INFO`), passwords, or private keys exist anywhere in the repo or
  history.
- **OS username & home directory paths:** `/home/ceshine` does not appear in any tracked file or commit (only generic
  placeholders `/home/<user>` and `/home/user`).
- **Real user data / fixtures:** No real YouTube transcripts, VTT files, or generated watching guides were ever
  committed. `tests/fixtures/` contains only short synthetic files (`sample_guide.md`, `manual_subtitles.vtt`). The
  largest non-lockfile blobs in Git history are solely source code and Markdown documentation.
- **Local runtime directories:** `outputs/`, `_site/`, `cache/`, `.wrangler/`, and `.venv/` are properly excluded in
  `.gitignore` and were never tracked.

### Optional `.gitignore` Hardening

Consider adding the following entries to `.gitignore` before going public to prevent accidental future commits:

```gitignore
.claude/
.env
.env.*
wrangler.toml
```

*(Note: an empty untracked `.claude/` directory currently exists in the repository root and is not ignored.)*

---

## Release & Migration Plan

**Chosen strategy:** Keep the current private repository intact and frozen as a historical archive (no history rewrite
needed), and create a **brand-new public Git repository as the new active repository**, seeded from a clean, sanitized
snapshot of the codebase. Personal deployment configuration and local runtime data stay local and gitignored in the new
working copy so there is no ongoing two-repo sync burden.

### Step 1: Export a Clean Copy into a New Repository

1. Create a fresh local directory (e.g., `ces-youtube-tools-public`) and export **only tracked files** from this repo
   (e.g., via `git archive HEAD | tar -x -C <new-dir>`), excluding `.git/`, `outputs/`, `_site/`, `cache/`, `.wrangler/`,
   `.venv/`, `.claude/`, and this audit file (`docs/20261212-sensitive-info-for-removal.md`).
2. Initialize a new Git repository in `<new-dir>` (`git init -b main`) and configure the desired public author email
   locally (`git config user.name "Ceshine Lee"`, `git config user.email "<id>+ceshine@users.noreply.github.com"`).
3. Update `.gitignore` in the new repo to ignore local personal/runtime files:
   ```gitignore
   .claude/
   .env
   .env.*
   wrangler.toml
   ```

### Step 2: Parameterize Personal Deployment Files

1. Replace the tracked `wrangler.toml` with a tracked `wrangler.toml.example` using a placeholder project name
   (`name = "your-pages-project"`), keeping `wrangler.toml` gitignored.
2. Update `deploy.sh` so it does not hardcode `https://ces-youtube-watching-guides.pages.dev/`:
   - Derive the production Pages URL from the local `wrangler.toml`'s `name` field (or allow overriding via a `SITE_URL`
     environment variable / gitignored `.env`), failing with a clear message if `wrangler.toml` is missing.
   - Keep `WRANGLER_HIDE_BANNER=true` from the current unstaged change in `deploy.sh`.
3. Update `README.md` and `docs/design.md` to explain copying `wrangler.toml.example` to `wrangler.toml` before running
   `./deploy.sh`.

### Step 3: Sanitize Documentation, Tests, and Config

1. **Documentation:**
   - Scrub personal Cloudflare URLs (`ces-youtube-watching-guides.pages.dev`, `77bf24d5...`,
     `ceshine.cloudflareaccess.com`), the unlisted perk URL (`ColFp8utld8`), personal channel memberships and video IDs
     (`@TheYoungTurks`, `UC1yBKRuGpC1tSM73A0ZjYjQ`, David Pakman, Luke Beasley, `3i2C3IB3PaA`, `aA8hOuWCJvQ`,
     `pHiM7g3u2A8`, `bg4f_7W_Rr0`, `VtuqHVL6dPk`, `7SF8GJT0pxo`, `REttiUk0ihw`), members-only caption excerpts
     (`docs/implementation_notes.md` L187–L189, L453), and `"YouTube Turk"` from `docs/implementation_notes.md`,
     `docs/design.md`, `docs/asr_options.md`, and `docs/20261107_pi_generator_plan.md`.
   - Clean up low-priority items as desired: remove `hnreader` mentions from `docs/20261210_site_pagefind_plan.md` (or
     drop internal `docs/2026*.md` plans), generalize GPU specs in `docs/asr_options.md` and personal guide counts in
     `docs/implementation_notes.md`, and decide whether to keep or change `Asia/Taipei`.
2. **Tests & pre-commit config:**
   - Replace `3i2C3IB3PaA`, `@TheYoungTurks` / `TYT` / `UC1yBKRuGpC1tSM73A0ZjYjQ`, and `"YouTube Turk"` in `tests/` with
     synthetic placeholders (`abcdefghijk`, `@ExampleChannel` / `UCxxxxxxxxxxxxxxxxxxxxxx`, `"YouTube Member"`).
   - Remove `prescription_pb2.py` from `.pre-commit-config.yaml`.

### Step 4: Verify Before the First Commit & Push

1. Run the full verification suite in the new repo:
   - `uv sync --frozen`
   - `uvx ruff check .` and `uvx ruff format --check --line-length 120`
   - `uvx prek run --all-files`
   - `uvx basedpyright`
   - `uv run pytest` (confirm JS tests also run and pass)
2. Run a final grep scan across the new repo to confirm zero matches for `cloudflareaccess`, `ces-youtube-watching-guides`,
   `77bf24d5`, `ColFp8utld8`, `3i2C3IB3PaA`, `aA8hOuWCJvQ`, `pHiM7g3u2A8`, `TheYoungTurks`, `YouTube Turk`, `Pakman`,
   `Beasley`, `hnreader`, `prescription_pb2`, `shuanck`, and `/home/ceshine`.
3. Confirm `docs/20261212-sensitive-info-for-removal.md` is **not** present in the new repo.
4. Make the initial commit (`git add . && git commit -m "Initial public release"`), verify `git log --format="%an <%ae>"`
   shows only the intended author email, and push to the **brand-new public GitHub repository**.

### Step 5: Cut Over Your Local Workflow & Archive the Old Private Repo

1. In the new active working copy, copy over your gitignored personal files from the old repo:
   - `wrangler.toml` (with `name = "ces-youtube-watching-guides"`)
   - `outputs/`, `cache/`, `_site/`, and `.wrangler/` (if you keep them in the repo root)
   - Verify `git status` stays completely clean (all copied personal files are ignored).
2. Test a local build (`uv run ces-youtube-tools site -o _site`) and a dry/production `./deploy.sh` run from the new
   repo to confirm personal deployment still works seamlessly (and reinstall `uv tool install .` if installed on `PATH`).
3. Leave the original private repository untouched on GitHub (optionally rename it e.g. `ces-youtube-tools-archive` and
   mark it **Archived** in GitHub Settings so you never accidentally push new commits there).
