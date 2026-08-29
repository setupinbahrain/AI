"""Domain-level circuit breaker (autopsy Part D, rule 6).

Reads data/metrics.json — a map of entity slug -> search impressions over the
last review window (populate it from Search Console once live). Entity cohorts
below the floor are rendered with <meta name="robots" content="noindex"> until
they recover, so dead weight can't poison the domain-wide quality signal
(the Causal.app failure mode).
"""
import json
from pathlib import Path

from . import config


def pruned_entities(metrics_path: Path, known_slugs: set[str]) -> set[str]:
    if not metrics_path.exists():
        return set()          # no data yet: give every cohort its first chance
    metrics: dict[str, int] = json.loads(metrics_path.read_text())
    return {slug for slug in known_slugs
            if metrics.get(slug, 0) < config.PRUNE_MIN_IMPRESSIONS
            and slug in metrics}   # only prune cohorts we have data for
