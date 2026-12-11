#!/usr/bin/env python3
"""Split data/mafatih_full.json into data/mafatih_index.json and data/items/<id>.json."""

import json
from pathlib import Path

INDEX_FIELDS = (
    "id",
    "title",
    "type",
    "temporal",
    "subtemporal",
    "main",
    "when_tag",
    "about",
)

DETAIL_FIELDS = (
    "arabic_text",
    "guide",
    "fadila",
    "after_ziyarah",
)


def split_catalog(root: Path) -> None:
    data_dir = root / "data"
    source_path = data_dir / "mafatih_full.json"
    index_path = data_dir / "mafatih_index.json"
    items_dir = data_dir / "items"

    with source_path.open("r", encoding="utf-8") as f:
        records = json.load(f)

    items_dir.mkdir(parents=True, exist_ok=True)
    for stale in items_dir.glob("*.json"):
        stale.unlink()

    index_records = []
    for rec in records:
        item_id = rec["id"]
        index_records.append({k: rec[k] for k in INDEX_FIELDS if k in rec})
        detail = {k: rec[k] for k in DETAIL_FIELDS if k in rec}
        item_path = items_dir / f"{item_id}.json"
        with item_path.open("w", encoding="utf-8") as f:
            json.dump(detail, f, ensure_ascii=False, separators=(",", ":"))

    with index_path.open("w", encoding="utf-8") as f:
        json.dump(index_records, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"Wrote {len(index_records)} records to {index_path} "
        f"({index_path.stat().st_size:,} bytes) and {len(records)} item files in {items_dir}"
    )


if __name__ == "__main__":
    split_catalog(Path(__file__).resolve().parent.parent)
