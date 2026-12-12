#!/usr/bin/env python3
"""Split data/mafatih_full.json into a slim startup index and static detail chunks."""

from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SOURCE_FILE = DATA_DIR / "mafatih_full.json"
INDEX_FILE = DATA_DIR / "mafatih_index.json"
META_FILE = DATA_DIR / "mafatih_meta.json"
DETAILS_DIR = DATA_DIR / "details"

CHUNK_SIZE = 50
INDEX_FIELDS = (
    "id",
    "title",
    "type",
    "temporal",
    "subtemporal",
    "book",
    "main",
    "about",
    "calendar_rules",
    "execution_window",
    "schedule_mode",
    "schedule_anchor",
    "hero_eligible",
    "verification_status",
    "entry_kind",
    "content_status",
    "requires_wudu",
)
DETAIL_FIELDS = (
    "arabic_text",
    "guide",
    "fadila",
    "after_ziyarah",
    "book",
    "part",
    "citations",
    "primary_source_note",
)


def dump_compact(obj: object) -> bytes:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def main() -> None:
    items = json.loads(SOURCE_FILE.read_text(encoding="utf-8"))

    slim_index = [
        {field: item[field] for field in INDEX_FIELDS if field in item}
        for item in items
    ]

    chunks: dict[int, dict[str, dict[str, object]]] = {}
    for item in items:
        item_id = int(item["id"])
        bucket = item_id // CHUNK_SIZE
        chunks.setdefault(bucket, {})[str(item_id)] = {
            field: item[field] for field in DETAIL_FIELDS if field in item
        }

    index_bytes = dump_compact(slim_index)
    INDEX_FILE.write_bytes(index_bytes)

    index_etag = f'"{hashlib.sha256(index_bytes).hexdigest()[:32]}"'
    meta = {
        "index_etag": index_etag,
        "chunk_size": CHUNK_SIZE,
        "item_count": len(slim_index),
    }
    META_FILE.write_bytes(dump_compact(meta))

    DETAILS_DIR.mkdir(parents=True, exist_ok=True)
    for stale in DETAILS_DIR.glob("chunk_*.json"):
        stale.unlink()

    for bucket in sorted(chunks):
        chunk_file = DETAILS_DIR / f"chunk_{bucket}.json"
        chunk_file.write_bytes(dump_compact(chunks[bucket]))

    index_gz = len(gzip.compress(index_bytes, compresslevel=9))
    print(
        f"Generated {INDEX_FILE.relative_to(ROOT)}: "
        f"{len(slim_index)} items, {len(index_bytes):,} bytes raw, {index_gz:,} bytes gzip"
    )
    print(f"Generated {META_FILE.relative_to(ROOT)}: etag={index_etag}, chunk_size={CHUNK_SIZE}")
    print(
        f"Generated {len(chunks)} detail chunks in {DETAILS_DIR.relative_to(ROOT)}/ "
        f"(buckets {min(chunks)}..{max(chunks)})"
    )


if __name__ == "__main__":
    main()
