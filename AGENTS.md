# Development Guidelines

## Project Overview & Architecture

`ces-youtube-tools` is a Linux-targeted Python 3.13+ CLI tool that browses YouTube channels via `yt-dlp`, fetches
subtitles (including members-only videos using cookies from a dedicated Firefox profile), generates Markdown watching
guides through pluggable CLI harnesses (`claude`, `agy`, `pi`), and builds a static site for Cloudflare Pages.

### Module Map (`src/ces_youtube_tools/`)

- **Core pipeline & media:** `pipeline.py`, `youtube.py`, `ytdlp.py`, `subtitles.py`, `vtt.py`, `transcript.py`,
  `video.py`, `cache.py`, `firefox.py`, `config.py`.
- **Guide authoring & maintenance:** `guide.py`, `front_matter.py`, `existing_guides.py`, `backfill.py`,
  `formatting.py`.
- **Guide generators (`generators/`):** Pluggable CLI backends (`claude_cli.py`, `agy_cli.py`, `pi_cli.py`), shared
  base/subprocess helpers (`base.py`, `_subprocess.py`), and registry (`generators/__init__.py`).
- **Static site & templates:** `guide_html.py`, `static_site.py`, and `templates/` (`guide_page.html`,
  `site_index.html`, `site_index.mjs`, `site_done.mjs`, `guide_prompt.md`).
- **CLI (`cli/`):** Typer app in `cli/app.py`, one `*_cmd.py` per subcommand, and `questionary`-based interactive
  menus (`menu.py`, `pickers.py`, `video_menu.py`).

### Project Conventions & Invariants

- **CLI registration:** Register commands in `cli/app.py` via its local `command()` helper rather than `@APP.command()`
  directly. `help_text()` strips Google-style docstring sections (`Args:`, `Returns:`, etc.) so they do not clutter
  `--help` output.
- **Adding a guide generator:** Implement `GuideGenerator` with a Pydantic options model, then add its `GeneratorSpec`
  to `GUIDE_GENERATORS` and its type to `AnyGeneratorSpec` in `generators/__init__.py`. Keep imports one-way (generator
  modules never import the registry), validate options before fetching/menus, and run external CLIs with tools,
  extensions, and skills disabled.
- **Templates & frontend JS:** `templates/*.mjs` are vanilla ES modules with no build step (targeting Node 22+ features
  such as `Map.groupBy`). Keep logic testable under Node's test runner without a browser DOM where possible.
- **Front matter & timezones:** Guide front matter stores timestamps in UTC along with provenance (`harness`, `model`,
  `effort`), and `backfill` must preserve unknown front-matter keys. Guide filenames use `guide.file_name_timezone`.
- **Static site safety:** `site` must only clear an output directory that is empty or was created by an earlier `site`
  build (never one containing guides), and must exclude members-only guides and guides whose availability is unknown
  (including those without front matter) unless `--include-members-only` is passed.
- **Local runtime directories:** `outputs/`, `_site/`, `cache/`, and `.wrangler/` are gitignored local data/build
  directories. Do not edit them as source or treat their contents as part of the codebase.

### Project Documentation

- **Design:** `docs/design.md` records what we decided to build and why. Read it before starting a feature, and update
  it when a design decision changes.
- **Implementation notes:** Record observed behavior of YouTube, `yt-dlp`, Firefox, and the CLI harnesses (`claude`,
  `agy`, `pi`) in `docs/implementation_notes.md`, with the date it was checked and a command to recheck it. Mark
  unconfirmed findings as "not yet verified". When a note turns out to be wrong or outdated, correct it rather than
  adding a contradicting entry.
- **Feature plans:** Check dated plan documents in `docs/` (e.g., `docs/YYYYMMDD_*_plan.md`) when modifying or
  extending those subsystems.

## Philosophy

### Core Beliefs

- **Incremental progress over big bangs** - Small changes that compile and pass tests
- **Learning from existing code** - Study and plan before implementing
- **Pragmatic over dogmatic** - Adapt to project reality
- **Clear intent over clever code** - Be boring and obvious

### Simplicity Means

- Single responsibility per function/class
- Avoid premature abstractions
- No clever tricks - choose the boring solution
- If you need to explain it, it's too complex

## Decision Framework

When multiple valid approaches exist, choose based on:

1. **Testability** - Can I easily test this?
2. **Readability** - Will someone understand this in 6 months?
3. **Consistency** - Does this match project patterns?
4. **Simplicity** - Is this the simplest solution that works?
5. **Reversibility** - How hard to change later?

## Technical Standards

### Architecture Principles

- **Composition over inheritance** - Use dependency injection
- **Interfaces over singletons** - Enable testing and flexibility
- **Explicit over implicit** - Clear data flow and dependencies
- **Test-driven when possible** - Never disable tests, fix them

### Error Handling

- Fail fast with descriptive messages
- Include context for debugging
- Handle errors at appropriate level
- Never silently swallow exceptions

### Type Hinting & Validation

- **Comprehensive Typing:** Use type hints for all function signatures and class members. Use modern Python 3.13+
  typing syntax (e.g., `list[str]` instead of `List[str]`, `str | None` instead of `Optional[str]`).
- **Data Validation:** For complex data structures, config, and generator options, prefer Pydantic for validation and
  serialization.
- **Strictness:** Aim for code that passes `basedpyright` with minimal ignores.
- **Unused call results:** basedpyright's `reportUnusedCallResult` applies everywhere, tests included. When a call
  that returns a value is made only for its side effect, assign the result to `_` (e.g. `_ = path.rename(dest)`,
  `_ = command(APP, "guide")(make_guide)`) rather than disabling the rule.

### Logging Standards

- **Standard Logger:** Initialize loggers as `LOGGER = logging.getLogger(__name__)` at module level (see module-level
  naming under Code Style Guidelines).
- **Contextual Info:** Use the logger to provide context during long-running operations or errors, but avoid excessive
  debug logging in production paths.

### CLI & User Interface

- **Typer:** Use `typer` for creating CLI applications. Organize commands logically using sub-commands if necessary.
- **Rich:** Use `rich` for formatting terminal output (tables, progress bars, colors) to provide a better user
  experience.
- **Interactive menus:** Use `questionary` for arrow-key selection menus (see `cli/menu.py` and `cli/pickers.py`).

### Testing Strategy

- **Pytest:** Use `pytest` for all Python testing. Organize tests in `tests/` mirroring `src/ces_youtube_tools/`.
- **JS tests:** Frontend scripts in `templates/*.mjs` are tested in `tests/js/*.test.mjs` using Node's test runner.
  `tests/test_js.py` runs them automatically during `uv run pytest` across two time zones (`Asia/Taipei` and
  `America/Los_Angeles`) when Node 22+ is on `PATH`, and skips them otherwise.
- **Fixtures:** Use pytest fixtures for setup/teardown of data, models, or temporary directories. Never commit real
  subtitles or transcripts of members-only videos as test fixtures; use short synthetic files with the same structure.
- **Mocking:** Mock `yt-dlp` subprocess calls, network requests, Firefox profiles/cookies, and external CLI harnesses
  (`claude`, `agy`, `pi`). Unit tests must never hit live YouTube or invoke real LLM CLIs.

### Code Style Guidelines

When writing or modifying Python code, you **MUST** adhere to the PEP-8 style guide. Pay particular attention to:

- Naming conventions and whitespace (see the module-level override below).
- **Module-level names (project convention, overrides PEP-8 defaults):**
  - Use `UPPER_SNAKE_CASE` for every module-level singleton instance, not only constants:
    e.g. `LOGGER = logging.getLogger(__name__)`, `APP = typer.Typer(...)`, `CONSOLE = Console()`.
    This is deliberate; do not rename them to lowercase.
  - Reference them by that name everywhere, including command registration (`command(APP, ...)`) and tests
    (`CliRunner().invoke(APP, ...)`).
  - Type aliases stay `CapWords` (e.g. `ConfigOption = Annotated[...]`, `PageLoader = Callable[...]`).
- **Pathlib:** Always use `pathlib.Path` for file and directory operations instead of `os.path` or string manipulations.
- **Import Grouping:** Imports should be grouped in the following order, with a blank line separating each group:
    1. Standard library imports (e.g., `os`, `sys`, `json`)
    2. Third-party imports (e.g., `pydantic`, `rich`, `typer`)
    3. Local application imports

    Within each group, the order is set by `lort`, which the pre-commit hook runs (`uvx prek run --files <files>`
    applies it before committing). Don't sort imports by hand or with ruff: ruff's `I001` rule orders imports
    differently from `lort` and is disabled in `pyproject.toml`.
- **Docstrings:** Follow Google's Python style guide for docstrings strictly. Even when the function signature contains
  type annotations, include the parameter and return type information in the docstring.

## Python Environment & Verification

This project uses `uv` for Python setup and dependency management.

- **Sync Environment:** `uv sync --frozen` (creates/updates virtualenv from lockfile).
- **Run Scripts/Tools:** Always prefix runtime commands with `uv run` (e.g., `uv run ces-youtube-tools --help`,
  `uv run pytest`).
- **Add Dependencies:** Use `uv add <package>` or `uv add --dev <package>`.
- **Linting & Formatting:**
  - `uvx ruff check .` (Linting)
  - `uvx ruff format --line-length 120` (Formatting)
  - `uvx prek run --files <files>` (Pre-commit hooks, including `lort-fix` import sorting; `.html` files are excluded)
- **Type Checking:** `uvx basedpyright`
- **Direct JS Tests:** `TZ=Asia/Taipei node --test tests/js/*.test.mjs`

### Pre-Submission Check

- Run `uvx ruff check .` and `uvx ruff format --line-length 120`.
- Run `uvx prek run --files <changed-files>` to apply `lort-fix` and pre-commit checks.
- Ensure type checks pass with `uvx basedpyright`.
- Ensure all tests pass with `uv run pytest` (and verify JS tests ran rather than skipped if you touched `templates/*.mjs`).

Guidelines for commands and CI:

- Always prefix runtime commands with `uv run`.
- Do not use `pip`, `poetry`, or `venv` directly.
