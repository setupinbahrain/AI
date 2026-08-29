"""Feed ingestion: RSS 2.0 and Atom, stdlib only.

Generation fires only on items from configured structured feeds (autopsy
Part D, rule 4) — the engine never scrapes arbitrary prose.
"""
import hashlib
import html
import re
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime

from .models import NewsItem

ATOM_NS = "{http://www.w3.org/2005/Atom}"
USER_AGENT = "NewsPageEngine/0.1 (+https://example.com)"
TAG_RE = re.compile(r"<[^>]+>")


def _clean(text: str | None) -> str:
    if not text:
        return ""
    return html.unescape(TAG_RE.sub("", text)).strip()


def _iso(date_str: str | None) -> str:
    if not date_str:
        return datetime.now(timezone.utc).isoformat()
    for parser in (parsedate_to_datetime, datetime.fromisoformat):
        try:
            dt = parser(date_str.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.isoformat()
        except (ValueError, TypeError):
            continue
    return datetime.now(timezone.utc).isoformat()


def fetch(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def parse_feed(xml_bytes: bytes, source_hint: str = "") -> list[NewsItem]:
    root = ET.fromstring(xml_bytes)
    items: list[NewsItem] = []

    channel = root.find("channel")
    if channel is not None:                      # RSS 2.0
        source = _clean(channel.findtext("title")) or source_hint
        for it in channel.findall("item"):
            items.append(_build_item(
                title=_clean(it.findtext("title")),
                url=(it.findtext("link") or "").strip(),
                summary=_clean(it.findtext("description")),
                published=_iso(it.findtext("pubDate")),
                source=_clean(it.findtext("source")) or source,
            ))
    elif root.tag == f"{ATOM_NS}feed":           # Atom
        source = _clean(root.findtext(f"{ATOM_NS}title")) or source_hint
        for it in root.findall(f"{ATOM_NS}entry"):
            link_el = it.find(f"{ATOM_NS}link")
            items.append(_build_item(
                title=_clean(it.findtext(f"{ATOM_NS}title")),
                url=link_el.get("href", "") if link_el is not None else "",
                summary=_clean(it.findtext(f"{ATOM_NS}summary")
                               or it.findtext(f"{ATOM_NS}content")),
                published=_iso(it.findtext(f"{ATOM_NS}updated")
                               or it.findtext(f"{ATOM_NS}published")),
                source=source,
            ))
    return [i for i in items if i.title and i.url]


def _build_item(title: str, url: str, summary: str, published: str, source: str) -> NewsItem:
    item_id = hashlib.sha256(f"{title}|{url}".encode()).hexdigest()[:16]
    return NewsItem(id=item_id, title=title, url=url, source=source,
                    published=published, summary=summary)


def ingest_feed(name: str, url: str, offline_path: str | None = None) -> list[NewsItem]:
    raw = open(offline_path, "rb").read() if offline_path else fetch(url)
    return parse_feed(raw, source_hint=name)
