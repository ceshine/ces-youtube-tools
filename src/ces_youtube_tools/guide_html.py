"""Convert a Markdown watching guide into HTML."""

import re
import logging
import datetime
from html import escape
from string import Template
from urllib.parse import parse_qs, urlparse
from pathlib import Path
from importlib import resources
from collections import Counter
from dataclasses import dataclass

from markdown_it import MarkdownIt

LOGGER = logging.getLogger(__name__)

_TITLE_PREFIX = "Watching Guide:"
_LINK_URL = re.compile(r"\]\((<[^>]*>|[^)\s]*)")
_YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
# The embedded player treats a viewer whose browser blocks YouTube's cookies in the iframe as a non-member.
_MEMBERS_HINT = (
    '  <p class="members-hint">This is a members-only video. If the player asks you to join, your browser is not '
    "sending your YouTube sign-in to it. In Firefox, turn off Enhanced Tracking Protection for this page (the shield "
    "icon in the address bar); other browsers may need third-party cookies allowed for this site. Until then, "
    "timestamps still open YouTube when you Ctrl+click them.</p>\n"
)
# Hidden until `site_done.mjs` finds storage to keep the mark in. Its name stays "Done"; the glyph shows the state.
_DONE_TOGGLE = (
    '<button type="button" class="done-toggle" data-video-id="{video_id}" aria-pressed="false" hidden>'
    '<span class="done-mark" aria-hidden="true">○</span> Done</button>'
)


class GuideHtmlError(Exception):
    """Raised when a guide cannot be turned into an HTML page."""


@dataclass(frozen=True)
class GuideSearchMeta:
    """Metadata emitted for Pagefind when rendering a guide page of the site.

    Attributes:
        title (str): The title to show in search results (matching `SitePage.title`).
        channel (str | None): Channel name, used for display and Pagefind's `channel` filter.
        published (datetime.datetime | None): When the video was published (timezone-aware), or None if unknown.
        upload_date (datetime.date | None): Upload date fallback when `published` is None.
        duration (int | None): Length in seconds, or None if unknown.
        members_only (bool | None): Whether only channel members can watch the video, or None if unknown.
    """

    title: str
    channel: str | None = None
    published: datetime.datetime | None = None
    upload_date: datetime.date | None = None
    duration: int | None = None
    members_only: bool | None = None

    def __post_init__(self) -> None:
        if self.published is not None and (self.published.tzinfo is None or self.published.utcoffset() is None):
            raise ValueError("GuideSearchMeta.published must be timezone-aware")


def markdown_to_html(markdown: str) -> str:
    """Convert Markdown to an HTML fragment.

    Raw HTML in the Markdown is not passed through: it is shown as text. Tables are supported, quotes and dashes are
    made typographic, and top-level `<h2>` headings get sequential `s-1`, `s-2`, ... IDs for section links.

    Args:
        markdown (str): The guide.

    Returns:
        str: The HTML body, without `<html>` or `<body>` elements.
    """
    parser = MarkdownIt("commonmark", {"html": False, "typographer": True}).enable(
        ["table", "replacements", "smartquotes"]
    )
    env: dict[str, object] = {}
    tokens = parser.parse(markdown, env)
    section = 0
    for token in tokens:
        if token.type == "heading_open" and token.tag == "h2" and token.level == 0:
            section += 1
            token.attrSet("id", f"s-{section}")
    return parser.renderer.render(tokens, parser.options, env)


def is_video_id(value: str) -> bool:
    """Check that a value is a YouTube video ID: 11 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`.

    Args:
        value (str): The value, such as a front matter `video_id`.

    Returns:
        bool: True if it is a video ID.
    """
    return _VIDEO_ID.fullmatch(value) is not None


def find_video_id(markdown: str) -> str | None:
    """Find the video a guide is about from its YouTube links.

    Args:
        markdown (str): The guide.

    Returns:
        str | None: The `v=` value (or `youtu.be` path) that appears in the most links, or None if no link has a
            valid video ID.
    """
    counts: Counter[str] = Counter()
    for raw_url in _LINK_URL.findall(markdown):
        try:
            url = urlparse(raw_url.strip("<>"))
        except ValueError:
            LOGGER.debug("Skipped a malformed link target: %r", raw_url)
            continue
        if url.hostname not in _YOUTUBE_HOSTS:
            continue
        if url.hostname == "youtu.be":
            candidate = url.path.lstrip("/")
        else:
            candidate = parse_qs(url.query).get("v", [""])[0]
        if is_video_id(candidate):
            counts[candidate] += 1
    if not counts:
        return None
    return counts.most_common(1)[0][0]


def guide_title(markdown: str, fallback: str) -> str:
    """Get the page title from the guide's first level-one heading.

    Args:
        markdown (str): The guide.
        fallback (str): The title to use when the guide has no such heading, such as the file name.

    Returns:
        str: The heading text without the "Watching Guide:" prefix.
    """
    tokens = MarkdownIt("commonmark").parse(markdown)
    for index, token in enumerate(tokens):
        if token.type == "heading_open" and token.tag == "h1":
            title = tokens[index + 1].content.strip()
            if title.startswith(_TITLE_PREFIX):
                title = title[len(_TITLE_PREFIX) :].strip()
            return title or fallback
    return fallback


def render_guide_page(
    markdown: str,
    video_id: str,
    fallback_title: str,
    members_only: bool = False,
    link_to_index: bool = False,
    harness: str | None = None,
    model: str | None = None,
    effort: str | None = None,
    search_meta: GuideSearchMeta | None = None,
) -> str:
    """Build the full HTML page for a guide, with the video's player embedded.

    Args:
        markdown (str): The guide, without front matter.
        video_id (str): The YouTube video ID. It is put into a URL, a JavaScript string and an HTML attribute
            without escaping, so it must be 11 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`.
        fallback_title (str): The page title to use when the guide has no level-one heading.
        members_only (bool): Add a hint under the player about letting the browser send the YouTube sign-in.
        link_to_index (bool): For pages of the site: add links to the index (`./`) and search (`search`) above the
            player, a "Done" toggle next to them and after the guide's text (run by the site's `site_done.mjs`), and
            Pagefind metadata when `search_meta` is given.
        harness (str | None): The tool that wrote the guide, from its front matter. With it, a "Written by" line
            follows the guide's text; without it, there is no line.
        model (str | None): The model that wrote the guide, named in the "Written by" line when set.
        effort (str | None): The effort level, named in the "Written by" line when set.
        search_meta (GuideSearchMeta | None): Metadata for Pagefind, emitted inside a hidden container when
            `link_to_index` is True.

    Returns:
        str: The complete page.

    Raises:
        GuideHtmlError: If `video_id` is not a valid video ID.
    """
    if not is_video_id(video_id):
        raise GuideHtmlError(f"Not a valid YouTube video ID: {video_id!r}")
    template = Template(resources.files("ces_youtube_tools").joinpath("templates/guide_page.html").read_text("utf-8"))
    return template.substitute(
        title=escape(guide_title(markdown, fallback_title)),
        video_id=video_id,
        body=markdown_to_html(markdown),
        members_hint=_MEMBERS_HINT if members_only else "",
        index_link=_index_link(video_id) if link_to_index else "",
        pagefind_meta=_pagefind_meta(video_id, search_meta) if link_to_index and search_meta is not None else "",
        written_by=_written_by(harness, model, effort),
        done_end=_done_end(video_id) if link_to_index else "",
    )


def _pagefind_meta(video_id: str, search_meta: GuideSearchMeta) -> str:
    """Build the hidden Pagefind metadata block for a guide page of the site.

    Element-content tags are used instead of `key:value` attributes so arbitrary titles, channel names, and ISO
    timestamps with commas or colons are read verbatim by Pagefind.

    Args:
        video_id (str): The page's video. It goes into HTML without escaping, so it must have passed `is_video_id`.
        search_meta (GuideSearchMeta): Metadata to expose to Pagefind.

    Returns:
        str: The hidden `<div class="pagefind-meta">` block, for `$pagefind_meta`.
    """
    tags = [
        f'  <span data-pagefind-meta="video">{video_id}</span>',
        f'  <span data-pagefind-meta="title">{escape(search_meta.title)}</span>',
    ]
    if search_meta.channel:
        tags.append(
            f'  <span data-pagefind-meta="channel" data-pagefind-filter="channel">{escape(search_meta.channel)}</span>'
        )
    published_or_date: str | None = None
    if search_meta.published is not None:
        published_or_date = search_meta.published.astimezone(datetime.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    elif search_meta.upload_date is not None:
        published_or_date = search_meta.upload_date.isoformat()
    if published_or_date is not None:
        tags.append(
            f'  <span data-pagefind-meta="published" data-pagefind-sort="published">{escape(published_or_date)}</span>'
        )
    if search_meta.duration is not None:
        tags.append(f'  <span data-pagefind-meta="duration">{search_meta.duration}</span>')
    members_value = "unknown" if search_meta.members_only is None else ("true" if search_meta.members_only else "false")
    tags.append(f'  <span data-pagefind-meta="members_only">{members_value}</span>')
    return '<div class="pagefind-meta" hidden>\n' + "\n".join(tags) + "\n</div>\n"


def _written_by(harness: str | None, model: str | None, effort: str | None) -> str:
    """Build the line that says what wrote the guide, such as "Written by Claude Code with opus (high effort)."

    The values come from the front matter, which a person can edit, so they are escaped, and an empty one counts as
    unset.

    Args:
        harness (str | None): The tool. Without it there is no line.
        model (str | None): The model; "with ..." is left out without it.
        effort (str | None): The effort level; "(... effort)" is left out without it.

    Returns:
        str: The paragraph, for `$written_by`, or an empty string.
    """
    if not harness:
        return ""
    text = f"Written by {escape(harness)}"
    if model:
        text += f" with {escape(model)}"
    if effort:
        text += f" ({escape(effort)} effort)"
    return f'<p class="written-by">{text}.</p>\n'


def _index_link(video_id: str) -> str:
    """Build the nav above the player of a page of the site: links to the index and search, and a "Done" toggle.

    Args:
        video_id (str): The page's video. It goes into an attribute without escaping, so it must have passed
            `is_video_id`.

    Returns:
        str: The nav, for `$index_link`.
    """
    toggle = _DONE_TOGGLE.format(video_id=video_id)
    return f'  <nav class="site-nav"><a href="./">&larr; All guides</a><a href="search">Search</a>{toggle}</nav>\n'


def _done_end(video_id: str) -> str:
    """Build the end of a page of the site: a second "Done" toggle, and the module script that runs both.

    Args:
        video_id (str): The page's video. It goes into an attribute without escaping, so it must have passed
            `is_video_id`.

    Returns:
        str: The toggle and the script, for `$done_end`.
    """
    toggle = _DONE_TOGGLE.format(video_id=video_id)
    script = 'import { browserStorage, initGuidePage } from "./site_done.mjs"; initGuidePage(browserStorage());'
    return f'<p class="done-end">{toggle}</p>\n<script type="module">{script}</script>\n'


def expand_paths(paths: list[str], cwd: Path) -> list[Path]:
    """Collect the Markdown guides named by files and folders.

    A folder stands for the `.md` files directly inside it (not in its subfolders). A file that is not a `.md` file
    is ignored.

    Args:
        paths (list[str]): Files and folders. Relative ones are taken from `cwd`; `~` is expanded.
        cwd (Path): The directory relative paths start from.

    Returns:
        list[Path]: The Markdown files, folders in name order, each file once.

    Raises:
        GuideHtmlError: If a path does not exist, a folder cannot be read or holds no Markdown file, or no Markdown
            file is left at all (for example, only non-Markdown files were given).
    """
    found: dict[Path, None] = {}
    for raw in paths:
        path = cwd / Path(raw).expanduser()
        if path.is_dir():
            try:
                files = sorted(child for child in path.iterdir() if is_markdown(child) and child.is_file())
            except OSError as exc:
                raise GuideHtmlError(f"Cannot read {raw!r} ({exc})") from exc
            if not files:
                raise GuideHtmlError(f"No Markdown files in {raw!r}")
            found.update(dict.fromkeys(files))
        elif path.is_file():
            if is_markdown(path):
                found[path] = None
        else:
            raise GuideHtmlError(f"No such file or folder: {raw!r}")
    if not found:
        raise GuideHtmlError("No Markdown files among the given paths")
    return list(found)


def is_markdown(path: Path) -> bool:
    """Check whether a path names a Markdown file, by its suffix.

    Args:
        path (Path): The path.

    Returns:
        bool: True for a `.md` suffix, in any case.
    """
    return path.suffix.lower() == ".md"
