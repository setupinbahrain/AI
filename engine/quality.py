"""Publish-blocking quality gates (autopsy Part D, rule 5).

Every gate exists because a documented failure mode killed sites without it:
thin/duplicated pages and unattached reworded news were the shared pathology
of the March 2024 deindexing wave.
"""
import re

from . import config
from .models import Entity, GateResult, NewsItem

WORD_RE = re.compile(r"[a-z0-9]+")
STOPWORDS = {"the", "a", "an", "and", "or", "of", "to", "in", "for", "on",
             "with", "at", "by", "is", "as", "its", "his", "her", "their"}


def _tokens(text: str) -> set[str]:
    return {w for w in WORD_RE.findall(text.lower()) if w not in STOPWORDS}


def _jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def attach_entities(item: NewsItem, entities: list[Entity]) -> None:
    text = f"{item.title} {item.summary}"
    item.entities = [e.slug for e in entities if e.matches(text)]


def run_gates(item: NewsItem, seen_items: list[NewsItem]) -> GateResult:
    reasons: list[str] = []

    if len(item.title.split()) < config.MIN_TITLE_WORDS:
        reasons.append("title-too-short")
    if len(item.summary) < config.MIN_SUMMARY_CHARS:
        reasons.append("thin-content")
    if not item.url.startswith(("http://", "https://")):
        reasons.append("missing-source-citation")
    if not item.entities:
        # News must fan out to at least one entity page (Part D, rule 3);
        # unattached reworded news is the deindexing-wave death profile.
        reasons.append("no-entity-match")

    title_tokens = _tokens(item.title)
    for prior in seen_items:
        if prior.id == item.id:
            reasons.append("exact-duplicate")
            break
        if _jaccard(title_tokens, _tokens(prior.title)) >= config.DUP_JACCARD_THRESHOLD:
            reasons.append(f"near-duplicate-of:{prior.id}")
            break

    return GateResult(accepted=not reasons, reasons=reasons)
