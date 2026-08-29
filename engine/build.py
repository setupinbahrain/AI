"""Build orchestrator.

    python -m engine.build                 # live: fetch configured feeds
    python -m engine.build --offline       # use fixtures/sample_feed.xml
    python -m engine.build --out site      # output directory (default: site)

Pipeline per the autopsy's minimal-viable-engine spec:
ingest -> attach entities (fan-out) -> quality gates (publish blocker)
-> render entity hubs + index -> sitemaps -> report (review queue included).
"""
import argparse
import json
import sys
from pathlib import Path

from . import config, generate, ingest, prune, quality
from .models import NewsItem

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "fixtures" / "sample_feed.xml"
DATA_DIR = ROOT / "data"


def load_state() -> list[NewsItem]:
    state_file = DATA_DIR / "items.json"
    if not state_file.exists():
        return []
    return [NewsItem(**d) for d in json.loads(state_file.read_text())]


def save_state(items: list[NewsItem]) -> None:
    DATA_DIR.mkdir(exist_ok=True)
    (DATA_DIR / "items.json").write_text(
        json.dumps([i.to_dict() for i in items], indent=1))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="News-driven page engine build")
    ap.add_argument("--offline", action="store_true",
                    help="ingest fixtures/sample_feed.xml instead of live feeds")
    ap.add_argument("--out", default="site", help="output directory")
    args = ap.parse_args(argv)

    accepted = load_state()
    review_queue: list[dict] = []
    fetched = 0

    lanes = ({"fixture": str(FIXTURE)} if args.offline else config.FEEDS)
    for name, src in lanes.items():
        try:
            items = (ingest.ingest_feed(name, "", offline_path=src)
                     if args.offline else ingest.ingest_feed(name, src))
        except Exception as exc:   # a dead lane must not kill the build
            print(f"[warn] lane '{name}' failed: {exc}", file=sys.stderr)
            continue
        fetched += len(items)
        for item in items:
            quality.attach_entities(item, config.ENTITIES)
            gate = quality.run_gates(item, accepted)
            if gate.accepted:
                accepted.append(item)
            else:
                review_queue.append({"title": item.title, "url": item.url,
                                     "rejected_for": gate.reasons})

    save_state(accepted)
    DATA_DIR.mkdir(exist_ok=True)
    (DATA_DIR / "review_queue.json").write_text(json.dumps(review_queue, indent=1))

    pruned = prune.pruned_entities(DATA_DIR / "metrics.json",
                                   set(config.ENTITY_INDEX))
    out_dir = ROOT / args.out
    pages = generate.write_site(out_dir, config.ENTITIES, accepted, pruned)
    from .sitemap import write_sitemaps
    write_sitemaps(out_dir, pages, accepted)

    print(f"fetched={fetched} accepted_total={len(accepted)} "
          f"rejected_this_run={len(review_queue)} pages={len(pages)} "
          f"pruned={sorted(pruned) or 'none'} out={out_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
