"""Статья для роботов целиком и защита от команд шаблона Caddy."""

from app import seo_markdown, seo_meta

BASE = "https://example.test"
IMAGE = "/uploads/articles/" + "a" * 32 + ".jpg"


def test_full_article_keeps_structure():
    body = "# Жара\n\nТекст [про турник](/playgrounds).\n\n" + "слово " * 1000 + "конец"
    html = seo_markdown.article_body_html(BASE, "Описание", body)

    assert "<h2>Жара</h2>" in html
    assert '<a href="/playgrounds">' in html
    assert "конец" in html
    assert "<p>Описание</p>" in html


def test_summary_is_not_repeated():
    body = "Первый **абзац** статьи.\n\nВторой."
    html = seo_markdown.article_body_html(BASE, "Первый абзац статьи.", body)

    assert html.count("Первый") == 1

    # Те же слова не в самом начале текста — тоже повтор.
    html = seo_markdown.article_body_html(
        BASE, "Первый абзац статьи.", "Вступление.\n" + body
    )

    assert html.count("Первый") == 1


def test_images_and_raw_html():
    body = (
        f"![турник]({IMAGE})\n\n![чужая](https://evil.test/a.png)\n\n"
        f"```carousel\n![брусья]({IMAGE})\n```\n\n<script>alert(1)</script>"
    )
    html = seo_markdown.article_body_html(BASE, "", body)

    assert html.count(f'src="{BASE}/api{IMAGE}"') == 2
    assert "evil.test" not in html
    assert "<script>" not in html


def test_template_commands_are_neutralized():
    attack = "{{printf `%c` 60}}"
    page = seo_meta.PageSeo(
        title=attack,
        description=attack,
        heading=attack,
        text=attack,
        links=[("/x", attack)],
        json_ld={"name": "{{{" + attack},
    )

    assert "{{" not in seo_meta.render_head(page, BASE, "/" + attack)
    assert "{{" not in seo_meta.render_body(page)

    page.body_html = seo_markdown.article_body_html(BASE, attack, f"`{attack}`")

    assert "{{" not in seo_meta.render_body(page)
