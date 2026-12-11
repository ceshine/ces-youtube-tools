# ces-youtube-tools

Browse a YouTube channel's latest videos, pick one or more, and generate a Markdown **watching guide** for each from
its transcript: an overview, then numbered segments with timestamped highlights that link back into the video.

Members-only videos work too, if you are a member of the channel.

> **About this project**
>
> This codebase was mostly created by **Claude Opus 5.5**, working under the guidelines in [AGENTS.md](AGENTS.md).
> This README was written by **Claude Sonnet 5.5**. Review the code before you rely on it.

## How it works

```
ces-youtube-tools browse
  1. pick a channel from your config
  2. list its videos, a page at a time (yt-dlp, no cookies)  ─► pick one or more
  3. for each: fetch subtitles  ─►  build a prompt  ─►  `claude` CLI (or `agy`, or `pi`)
               ─►  "Watching Guide - <YYYYMMDD> - <title>.md"
```

- **Listing** uses yt-dlp on the channel's upload playlists, without cookies.
- **Transcripts** come from the video's own subtitles (human-made first, then automatic captions). Cookies are read
  live from a dedicated Firefox profile, which is only needed for members-only videos.
- **Guides** are written by the [`claude` CLI](https://docs.claude.com/en/docs/claude-code), or by Antigravity CLI
  (`agy`) or the Pi coding agent (`pi`) if you choose one. All tools are disabled, so the model only writes text. The
  prompt template is a file you can edit, `guide_prompt.md`, which `config init` writes next to the config.

## Requirements

> **Platform:** Only Linux is targeted at the moment. Other systems (macOS, Windows) are untested, and the Firefox
> profile paths below are Linux paths.

- Python 3.13 or newer and [uv](https://docs.astral.sh/uv/)
- [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude`), signed in, for the default generator
- Antigravity CLI (`agy`), signed in, if you choose the `agy-cli` generator
- The Pi coding agent (`pi`, npm package `@earendil-works/pi-coding-agent`), with a provider set up, if you choose the
  `pi-cli` generator
- Firefox, with a profile signed in to YouTube (only for members-only videos)
- yt-dlp is run through `uvx` by default, so you do not need to install it. `ytdlp_command` in the config changes
  this.

## Install

```bash
uv sync --frozen
uv run ces-youtube-tools --help
```

Or install the command on your `PATH`:

```bash
uv tool install .
```

## Quick start

```bash
# 1. Create the config and pick the Firefox profile used for YouTube cookies
ces-youtube-tools config init

# 2. Add the channels you follow (--members also lists members-only videos)
ces-youtube-tools config add-channel @3blue1brown
ces-youtube-tools config add-channel @SomeChannel --members

# 3. Check that the profile is signed in (optional)
ces-youtube-tools config check

# 4. Pick a channel and some videos, and write their guides
ces-youtube-tools browse
```

## Commands

| Command | What it does |
| --- | --- |
| `browse [CHANNEL] [-n N] [-o DIR] [--refresh]` | Pick a channel and one or more videos (`-n` per page) from arrow-key menus, then write their guides |
| `list CHANNEL [-n N]` | List a configured channel's latest videos and livestream replays |
| `transcript VIDEO [--json] [--refresh]` | Print a video's transcript to stdout |
| `guide VIDEO [-o DIR] [--force] [--refresh]` | Write a guide for a video URL or ID |
| `backfill PATH... [--dry-run] [--refresh]` | Rewrite guides' front matter and rename them to the current naming rule |
| `site [DIR] [-o OUT] [--include-members-only]` | Build the guides into a static site, with the video embedded in each page |
| `config init` | Create the config file and choose a Firefox profile |
| `config profile` | Choose a different Firefox profile |
| `config add-channel CHANNEL [--members] [-y]` | Look up a channel and add it |
| `config remove-channel CHANNEL` | Remove a channel |
| `config show` | Print the config, check the guide generator, and say whether the profile has sign-in cookies |
| `config check` | Check with YouTube that the profile is signed in |
| `config template [--force]` | Write the built-in prompt template to the configured path, for editing |

Every command takes `--config PATH` to use a different config file. The Firefox profile menu in `config init` /
`config profile` takes a number, Enter for the default, or `q` to quit. `browse`'s menus use the arrow keys: Space
selects videos, Enter confirms, Ctrl+C quits. To reach older videos, tick "▸ Next page" (or "◂ Previous page") and
press Enter: videos ticked so far stay selected, on any page, and Enter with no page entry ticked writes the guides
for all of them, newest first. `a` (toggle all) and `i` (invert) tick the page entries too, so untick them before
confirming.

## The guides as a website

`site` turns a folder of guides into a static site for Cloudflare Pages: one page per guide, with the video's player
embedded so that clicking a timestamp moves the player, an index of all guides that can be sorted by publish or
generation date, grouped by channel or month, and filtered by title or channel, and a full-text search page
(`search.html`, powered by [Pagefind](https://pagefind.app/) and `search.mjs`) with highlighted excerpts, section links,
channel filtering, publish-date sorting, and `All | To do | Done` filtering. A page also says what wrote the guide
when its front matter records it, such as "Written by Claude Code with claude-sonnet-5-5 (high effort)." A guide can be
marked "Done" on its page, in the index, or in search results, and "Show: To do" leaves the done guides out of the
index. The marks stay in this browser only: another browser or device does not see them, and clearing the site's data
loses them. The index remembers the last sort, grouping and "Show" setting in the browser, and "Reset view" goes back
to the default. The index and search pages are rendered by scripts, so they need JavaScript.

```bash
ces-youtube-tools site -o ~/guides-site   # build from guide.output_dir
npx -y pagefind --site ~/guides-site      # build the full-text search index
./deploy.sh                               # check Access, build into _site, index with Pagefind, deploy
```

- The output folder is cleared and rebuilt on every run. `site` only clears a folder that is empty or that an earlier
  build wrote, and never one that holds a guide.
- Members-only guides, and guides without front matter, are left out unless you pass `--include-members-only`. Deploy
  such a build only to a Pages project behind Cloudflare Access: see "Access: the site is private" in
  [docs/design.md](docs/design.md).
- `deploy.sh` deploys to the project named in `wrangler.toml`. It stops unless the site redirects to the Cloudflare
  Access login, then builds with `--include-members-only`, indexes `_site` with `npx -y pagefind` (configured by
  `pagefind.yml`), and runs `npx -y wrangler pages deploy`.
- Read the site over HTTP: on Cloudflare Pages, or locally with `npx wrangler pages dev OUT` (`_site` after
  `./deploy.sh`; not yet verified). Opening the built files from disk is not supported; YouTube refuses to play the
  embedded video there (Error 153).
- **Members-only videos:** the player shows a "become a member" prompt unless your browser sends your YouTube sign-in
  to the embedded player. In Firefox, turn off Enhanced Tracking Protection for the site (the shield icon in the
  address bar). Pages for members-only videos say this under the player. Chrome may need third-party cookies allowed
  for the site (not yet verified). Without that, the timestamps still work as links to YouTube in a new tab
  (Ctrl+click).

## Configuration

The config lives at `~/.config/ces-youtube-tools/config.toml`:

```toml
ytdlp_command = ["uvx", "--from", "yt-dlp[default,curl-cffi]@latest", "yt-dlp"]
cache_dir = "~/.cache/ces-youtube-tools"

[auth]
firefox_profile = "/home/<user>/.mozilla/firefox/xxxxxxxx.Profile 1"

[[channels]]
name = "3Blue1Brown"
url = "https://www.youtube.com/@3blue1brown"
channel_id = "UCYO_jab_esuFRV4b17AJtAw"
members = false

[transcript]
languages = ["en-orig", "en"]

[guide]
prompt_template = "~/.config/ces-youtube-tools/guide_prompt.md"
# output_dir defaults to the directory you run the command from
file_name_timezone = "Asia/Taipei"   # optional; the day in guide file names. Default: the system's time zone

[guide.options.claude-cli]
model = "opus"       # optional; default claude-sonnet-5-5
effort = "high"      # optional; default high (low, medium, high, xhigh or max)

[site]
output_dir = "~/guides-site"   # where `site` writes the site; cleared on each build
```

Edit `guide_prompt.md` to change the structure and tone of the guides. Run `ces-youtube-tools config show` to see every
setting, including the optional ones such as `session_dir`.

Guide generation turns off Claude Code's prompt caching, because each run is a single request that is never repeated
and a cache write only adds cost. Set `prompt_caching = true` under `[guide.options.claude-cli]` to turn it back on.

The `model` and `effort` options are always passed to Claude Code, so they override Claude Code's own model and effort
settings (for the model: `/model`, `model` in its `settings.json`, `ANTHROPIC_MODEL`). If you use Claude Code through
Bedrock or Vertex, set `model` to a model ID that works there.

### Writing guides with Antigravity CLI

To write guides with Antigravity CLI (`agy`) instead of Claude Code, set `generator` in the `[guide]` table and,
optionally, add an `agy-cli` options table:

```toml
[guide]
generator = "agy-cli"   # default: "claude-cli"

[guide.options.agy-cli]
model = "gemini-3.8-flash-high"   # optional; default gemini-3.8-flash-medium
# timeout_seconds = 1800          # optional; how long one guide may take
# command = ["agy"]               # optional; the command that runs Antigravity CLI
# extra_args = []                 # optional; added last, but not --model or --effort
```

`model` must be a Gemini model ID that ends in its effort level, such as `gemini-3.8-flash-low`,
`gemini-3.8-flash-medium` or `gemini-3.8-flash-high` (`agy models` lists them). There is no `effort` option: the model
ID names the level, so a family name such as `gemini-3.8-flash` and non-Gemini models are refused. `guide` checks
the `agy-cli` options before it fetches anything, and `browse` before its menus; both stop with "Invalid settings in
[guide.options.agy-cli]" if one does not fit. `config show` checks them too: it prints the error, or "Guides are
written by Antigravity CLI with gemini-3.8-flash-high." The guide's front matter records the harness and model, and
its page says, for example, "Written by Antigravity CLI with gemini-3.8-flash-high."

Antigravity CLI keeps every conversation, including the full prompt with the transcript, under
`~/.gemini/antigravity-cli/`, and has no option to turn this off. If you do not want them kept, delete them yourself.

### Writing guides with the Pi coding agent

To write guides with the Pi coding agent (`pi`), set `generator` in the `[guide]` table and, optionally, add a
`pi-cli` options table:

```toml
[guide]
generator = "pi-cli"   # default: "claude-cli"

[guide.options.pi-cli]
model = "openrouter/openai/gpt-6.1-terra"   # optional; default openai/gpt-6.1-terra
effort = "medium"                           # optional; default high (off, minimal, low, medium, high, xhigh or max)
# session_dir = "~/.cache/ces-youtube-tools/pi-sessions"   # optional; unset keeps no session log
# timeout_seconds = 1800                    # optional; how long one guide may take
# command = ["pi"]                          # optional; the command that runs the Pi coding agent
# extra_args = []                           # optional; added last, but not --model, --provider, --models,
                                            # --thinking or --mode
```

`model` must be a provider and a model ID, exactly as `pi --list-models` lists them, such as `openai/gpt-6.1-terra`
or `openrouter/openai/gpt-6.1-terra`. `effort` is passed as `pi`'s thinking level. `pi` matches a model name loosely
and changes a thinking level the model does not support, both without a warning, so after each run the generator
checks that the model and thinking level that ran are the ones configured, and fails the run if not. A typo that `pi`
matches to another model therefore costs one run, and the error names the model that ran; a typo that matches
nothing fails at once with the provider's error. `config show`, `guide` and `browse` check the form of the options
before they start, as for `agy-cli`. The guide's front matter records the harness, model and effort, and
its page says, for example, "Written by Pi with openai/gpt-6.1-terra (high effort)."

`pi` runs with its tools, extensions, skills, context files (such as `AGENTS.md`), MCP servers and project settings
turned off. It also runs offline, so it does not refresh its model list at startup: run `pi update --models` before
you use a model that is newer than that list.

A run fails if `pi` compacts the conversation, that is, if it replaces part of the prompt (the transcript) with a
summary because the prompt does not fit the model's context window. If that happens, choose a model with a larger
context window.

By default `pi` keeps no session on disk (`--no-session`). Set `session_dir` to run `pi` in that folder with session
logging on (`--name <video id>`), so every session log lands in one folder under `~/.pi/agent/sessions/`. `pi`'s
prompt caching stays on: `pi` has no option to turn it off.

## Where files go

- **Guides:** `Watching Guide - <YYYYMMDD> - <title>.md`, named by the day the video was published, in
  `guide.file_name_timezone` (left out when unknown), in `--output-dir`, else `guide.output_dir`, else the current
  directory. If the folder already has a guide for the video, under any name, `guide` stops unless you pass
  `--force`, which replaces it; `browse` asks, for every selected video before it writes the first guide. Each
  guide's front matter records when the video was published and when the guide was written, in UTC, and the harness
  (such as Claude Code), model and effort level that wrote it. `backfill` brings older guides up to date: it rewrites
  their front matter, keeping keys it does not know and the text below, and renames them. A guide it cannot update is
  left as it is and listed; two guides for one video, or a new name already taken, stop it before it changes anything.
- **Site:** `<video id>.html` for each guide, plus `index.html`, `index.mjs`, `search.html`, `search.mjs`,
  `site_done.mjs`, `robots.txt` and `_headers`, in `-o OUT`, else `site.output_dir` (plus `pagefind/` after running
  `npx -y pagefind`).
- **Cache:** `~/.cache/ces-youtube-tools/<video id>/` holds the video metadata, subtitles, transcript, and the prompt
  and raw reply of the last generation. A rerun repeats only the failed step; `--refresh` ignores the cache.

## Development

```bash
uv run pytest                          # tests
uvx ruff check .                       # lint
uvx ruff format --line-length 120      # format
```

Tests mock yt-dlp, the network, the `claude`, `agy` and `pi` CLIs and Firefox profiles. The only subtitle fixture is a
short synthetic file.

The index script's tests are in `tests/js/` and use Node's test runner. `uv run pytest` runs them when Node 22 or
later is on `PATH` (twice, in time zones on both sides of UTC) and skips them otherwise. To run them directly:

```bash
TZ=Asia/Taipei node --test tests/js/*.test.mjs
```

## License

[MIT](LICENSE)

## Documentation

- [docs/design.md](docs/design.md): what was built, and why
- [docs/implementation_notes.md](docs/implementation_notes.md): observed behavior of YouTube, yt-dlp, Firefox and the
  `claude` CLI, with commands to recheck it
- [docs/asr_options.md](docs/asr_options.md): speech recognition options for videos without subtitles (planned)
- [AGENTS.md](AGENTS.md): guidelines for AI coding agents working on this repository
