"""Core data models for the news-driven page engine."""
import re
from dataclasses import dataclass, field, asdict


@dataclass
class Entity:
    """A durable subject that owns a hub page (the TradingView/Flashscore unit)."""
    slug: str
    name: str
    kind: str                      # e.g. "company", "topic"
    aliases: list[str]             # matching strings for news attachment
    summary: str                   # one-line static profile
    website: str = ""
    related: list[str] = field(default_factory=list)  # slugs, the link mesh

    def matches(self, text: str) -> bool:
        # Word-boundary matching: "AWS" must not match inside "lawsuits".
        return any(re.search(rf"\b{re.escape(a)}\b", text, re.IGNORECASE)
                   for a in [self.name, *self.aliases])


@dataclass
class NewsItem:
    """One ingested story. Fans out to entity pages; never lands alone."""
    id: str                        # content hash
    title: str
    url: str                       # canonical source link (citation)
    source: str                    # feed/publisher name
    published: str                 # ISO 8601
    summary: str
    entities: list[str] = field(default_factory=list)  # entity slugs

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class GateResult:
    """Outcome of the publish-blocking quality gates."""
    accepted: bool
    reasons: list[str] = field(default_factory=list)
