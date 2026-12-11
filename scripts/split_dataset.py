#!/usr/bin/env python3
"""Split data/mafatih_full.json into a slim startup index and on-demand detail chunks.

Generates:
  - data/mafatih_index.json: 8 metadata fields used for startup filtering, tabs, search, and cards.
  - data/details/chunk_<bucket>.json: modal-only fields grouped by id // 50.
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE_PATH = ROOT / "data" / "mafatih_full.json"
INDEX_PATH = ROOT / "data" / "mafatih_index.json"
DETAILS_DIR = ROOT / "data" / "details"

CHUNK_SIZE = 50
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


def dump_compact(obj: object) -> bytes:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def main() -> None:
    items = json.loads(SOURCE_PATH.read_text(encoding="utf-8"))

    slim_index = [
        {field: item[field] for field in INDEX_FIELDS if field in item}
        for item in items
    ]

    chunks: dict[int, dict[str, dict[str, object]]] = {}
    for item in items:
        item_id = int(item["id"])
        bucket = item_id // CHUNK_SIZE
        detail = {field: item[field] for field in DETAIL_FIELDS if field in item}
        chunks.setdefault(bucket, {})[str(item_id)] = detail

    index_bytes = dump_compact(slim_index)
    INDEX_PATH.write_bytes(index_bytes)

    DETAILS_DIR.mkdir(parents=True, exist_ok=True)
    for stale in DETAILS_DIR.glob("chunk_*.json"):
        stale.unlink()

    chunk_gz_sizes = []
    for bucket in sorted(chunks):
        chunk_bytes = dump_compact(chunks[bucket])
        chunk_path = DETAILS_DIR / f"chunk_{bucket}.json"
        chunk_path.write_bytes(chunk_bytes)
        chunk_gz_sizes.append(len(gzip.compress(chunk_bytes, compresslevel=9)))

    index_gz = len(gzip.compress(index_bytes, compresslevel=9))
    print(f"Generated {INDEX_PATH.relative_to(ROOT)}: {len(slim_index)} items, {len(index_bytes)} bytes raw, {index_gz} bytes gzip")
    print(f"Generated {len(chunks)} chunks in {DETAILS_DIR.relative_to(ROOT)}/ (buckets {min(chunks)}..{max(chunks)})")
    print(f"Chunk gzip sizes: min={min(chunk_gz_sizes)}, max={max(chunk_gz_sizes)} bytes")


if __name__ == "__main__":
    main()
