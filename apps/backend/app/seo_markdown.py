"""
Текст статьи целиком в виде HTML — для роботов без JavaScript.

Читатель видит другую разметку: её строит фронтенд
(components/MarkdownContent). Здесь повторяются те же ограничения:
сырой HTML не выполняется, картинки — только загруженные через
редактор, блок ```carousel — это набор картинок.
"""

from __future__ import annotations

import re
from html import escape

from markdown_it import MarkdownIt

from app import seo_meta
from app.models_article import ARTICLE_IMAGE_URL_RE

_CAROUSEL_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]+)[^)]*\)")


def _image_html(base_url: str, src: str, alt: str) -> str:
    if not ARTICLE_IMAGE_URL_RE.fullmatch(src):
        return escape(alt)

    url = seo_meta.absolute_url(base_url, src) or ""

    # Стиль — чтобы до запуска скриптов большая картинка не растягивала
    # страницу.
    return (
        f'<img src="{escape(url)}" alt="{escape(alt)}" loading="lazy" '
        'style="max-width:100%;height:auto" />'
    )


def _renderer(base_url: str) -> MarkdownIt:
    md = MarkdownIt("commonmark", {"html": False}).enable(
        ["table", "strikethrough"]
    )
    default_fence = md.renderer.rules["fence"]

    def image(tokens, idx, options, env):
        token = tokens[idx]

        return _image_html(base_url, token.attrGet("src") or "", token.content)

    def fence(tokens, idx, options, env):
        token = tokens[idx]

        if token.info.strip() != "carousel":
            return default_fence(tokens, idx, options, env)

        return "".join(
            f"<p>{_image_html(base_url, src, alt)}</p>"
            for alt, src in _CAROUSEL_IMAGE_RE.findall(token.content)
        )

    md.renderer.rules["image"] = image
    md.renderer.rules["fence"] = fence

    return md


def _plain(text: str) -> str:
    return seo_meta.make_description(text, limit=10**9)


def article_body_html(base_url: str, summary: str, body: str) -> str:
    """
    Краткое описание и текст статьи. Описание пропускается, если статья
    начинается теми же словами, — иначе абзац повторялся бы дважды.
    """

    md = _renderer(base_url)
    tokens = md.parse(body or "")

    # h1 на странице один — название статьи, заголовки текста ниже него.
    for token in tokens:
        if token.type in ("heading_open", "heading_close") and token.tag == "h1":
            token.tag = "h2"

    html = md.renderer.render(tokens, md.options, {})

    intro = _plain(summary).rstrip("… .")

    if intro and not _plain(body).startswith(intro):
        html = f"<p>{escape(summary.strip())}</p>\n{html}"

    return html
