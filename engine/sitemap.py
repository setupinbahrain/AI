"""Sitemaps: standard sitemap for the entity namespace plus a Google News
sitemap restricted to the 48-hour freshness window."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from xml.sax.saxutils import escape

from . import config
from .models import NewsItem

SM_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
NEWS_NS = "http://www.google.com/schemas/sitemap-news/0.9"


def write_sitemaps(out_dir: Path, page_paths: list[str], items: list[NewsItem]) -> None:
    now = datetime.now(timezone.utc)
    urls = "\n".join(
        f"<url><loc>{escape(config.BASE_URL + p)}</loc>"
        f"<lastmod>{now.date().isoformat()}</lastmod></url>"
        for p in page_paths)
    (out_dir / "sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="{SM_NS}">\n{urls}\n</urlset>\n')

    cutoff = now - timedelta(hours=config.NEWS_SITEMAP_WINDOW_HOURS)
    fresh = [i for i in items
             if datetime.fromisoformat(i.published) >= cutoff and i.entities]
    news_urls = "\n".join(
        f"<url><loc>{escape(config.BASE_URL + '/entities/' + i.entities[0] + '/')}</loc>"
        f"<news:news><news:publication><news:name>{escape(config.SITE_NAME)}</news:name>"
        f"<news:language>en</news:language></news:publication>"
        f"<news:publication_date>{escape(i.published)}</news:publication_date>"
        f"<news:title>{escape(i.title)}</news:title></news:news></url>"
        for i in fresh)
    (out_dir / "news-sitemap.xml").write_text(
        f'<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<urlset xmlns="{SM_NS}" xmlns:news="{NEWS_NS}">\n{news_urls}\n</urlset>\n')
