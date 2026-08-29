"""Static page generation: entity hubs, article pages, index, robots.

Templates implement the six shared organs from the autopsy (Part C):
parameterized URLs, unique per-page data, hub->leaf link mesh, refresh on
every build, a data-wired CTA slot, and graceful suppression of empty blocks.
"""
import html
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from . import config
from .models import Entity, NewsItem


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def _page(title: str, body: str, noindex: bool = False) -> str:
    robots = '<meta name="robots" content="noindex">' if noindex else ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
{robots}<title>{esc(title)} — {esc(config.SITE_NAME)}</title>
<style>body{{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;
padding:0 1rem;line-height:1.5;color:#1a1a1a}}a{{color:#0645ad}}
.card{{border:1px solid #ddd;border-radius:8px;padding:1rem;margin:.7rem 0}}
.meta{{color:#666;font-size:.85rem}}.stats td{{padding:.2rem .8rem .2rem 0}}
nav a{{margin-right:1rem}}</style></head>
<body><nav><a href="/">{esc(config.SITE_NAME)}</a><a href="/entities/">Entities</a></nav>
{body}
<footer class="meta"><p>Updated {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}.
All stories link to their original source.</p></footer></body></html>"""


def _article_card(item: NewsItem, link_entities: bool = True) -> str:
    ents = ""
    if link_entities and item.entities:
        links = " ".join(f'<a href="/entities/{esc(s)}/">{esc(config.ENTITY_INDEX[s].name)}</a>'
                         for s in item.entities if s in config.ENTITY_INDEX)
        ents = f'<div class="meta">Entities: {links}</div>'
    return f"""<div class="card"><a href="{esc(item.url)}" rel="noopener">{esc(item.title)}</a>
<div class="meta">{esc(item.source)} · {esc(item.published[:10])}</div>
<p>{esc(item.summary[:280])}</p>{ents}</div>"""


def render_entity_page(entity: Entity, items: list[NewsItem], noindex: bool) -> str:
    mine = sorted((i for i in items if entity.slug in i.entities),
                  key=lambda i: i.published, reverse=True)

    blocks: list[str] = [f"<h1>{esc(entity.name)}</h1><p>{esc(entity.summary)}</p>"]

    # Unique-data block: mention stats (organ #2) — suppressed when empty (organ #6)
    if mine:
        by_day = Counter(i.published[:10] for i in mine)
        by_source = Counter(i.source for i in mine)
        top_src = ", ".join(f"{esc(s)} ({n})" for s, n in by_source.most_common(3))
        blocks.append(f"""<h2>Coverage stats</h2><table class="stats">
<tr><td>Stories tracked</td><td><b>{len(mine)}</b></td></tr>
<tr><td>Most active day</td><td>{esc(max(by_day, key=by_day.get))} ({max(by_day.values())} stories)</td></tr>
<tr><td>Top sources</td><td>{top_src}</td></tr></table>""")
        blocks.append("<h2>Latest news</h2>" +
                      "".join(_article_card(i, link_entities=False) for i in mine[:15]))

    if entity.website:
        blocks.append(f'<p><a href="{esc(entity.website)}" rel="noopener">Official site</a></p>')

    related = [config.ENTITY_INDEX[s] for s in entity.related if s in config.ENTITY_INDEX]
    if related:  # link mesh (organ #3)
        blocks.append("<h2>Related</h2><p>" + " · ".join(
            f'<a href="/entities/{esc(r.slug)}/">{esc(r.name)}</a>' for r in related) + "</p>")

    # CTA slot wired to the page's own data (organ #5) — replace per product
    blocks.append(f'<div class="card"><b>Track {esc(entity.name)}</b> — get an alert '
                  f'when new coverage lands. <a href="/subscribe?entity={esc(entity.slug)}">Subscribe</a></div>')

    return _page(f"{entity.name} news & coverage stats", "\n".join(blocks), noindex=noindex)


def render_index(entities: list[Entity], items: list[NewsItem]) -> str:
    counts = Counter(s for i in items for s in i.entities)
    rows = "".join(
        f'<div class="card"><a href="/entities/{esc(e.slug)}/">{esc(e.name)}</a> '
        f'<span class="meta">{counts.get(e.slug, 0)} stories</span><br>{esc(e.summary)}</div>'
        for e in sorted(entities, key=lambda e: -counts.get(e.slug, 0)))
    latest = sorted(items, key=lambda i: i.published, reverse=True)[:10]
    body = (f"<h1>{esc(config.SITE_NAME)}</h1><h2>Entities</h2>{rows}"
            "<h2>Latest across all entities</h2>" + "".join(_article_card(i) for i in latest))
    return _page("AI news, tracked by entity", body)


def write_site(out_dir: Path, entities: list[Entity], items: list[NewsItem],
               pruned: set[str]) -> list[str]:
    """Render everything; returns the list of page paths written."""
    written: list[str] = []
    out_dir.mkdir(parents=True, exist_ok=True)

    (out_dir / "index.html").write_text(render_index(entities, items))
    written.append("/")

    ent_root = out_dir / "entities"
    ent_root.mkdir(exist_ok=True)
    (ent_root / "index.html").write_text(render_index(entities, items))
    written.append("/entities/")

    for e in entities:
        d = ent_root / e.slug
        d.mkdir(exist_ok=True)
        (d / "index.html").write_text(
            render_entity_page(e, items, noindex=e.slug in pruned))
        written.append(f"/entities/{e.slug}/")

    (out_dir / "robots.txt").write_text(
        f"User-agent: *\nAllow: /\nSitemap: {config.BASE_URL}/sitemap.xml\n")
    (out_dir / "state.json").write_text(json.dumps(
        {"generated": datetime.now(timezone.utc).isoformat(),
         "items": [i.to_dict() for i in items]}, indent=1))
    return written
