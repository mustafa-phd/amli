#!/usr/bin/env python3
"""Split data/mafatih_full.json into a slim startup index and static detail chunks."""

from __future__ import annotations

import gzip
import hashlib
import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from compile_hijri_day_buckets import compile_hijri_day_buckets

ROOT = SCRIPT_DIR.parent
DATA_DIR = ROOT / "data"
SOURCE_FILE = DATA_DIR / "mafatih_full.json"
INDEX_FILE = DATA_DIR / "mafatih_index.json"
BUCKETS_FILE = DATA_DIR / "hijri_day_buckets.json"
MANIFEST_FILE = DATA_DIR / "catalog_manifest.json"
DETAILS_DIR = DATA_DIR / "details"

MANIFEST_CATALOG_FILES = (
    "mafatih_index.json",
    "calendar_schedule.json",
    "hijri_day_buckets.json",
    "sources_catalog.json",
    "citations_by_id.json",
    "cities.json",
    "hijri_months.json",
)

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


def compute_content_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()[:32]


def build_catalog_manifest(data_dir: Path = DATA_DIR) -> dict[str, object]:
    files: dict[str, str] = {}
    for filename in MANIFEST_CATALOG_FILES:
        file_path = data_dir / filename
        if not file_path.is_file():
            raise FileNotFoundError(f"Missing catalog file for manifest: {file_path}")
        files[filename] = compute_content_hash(file_path)
    return {
        "version": 1,
        "files": files,
    }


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

    hijri_buckets = compile_hijri_day_buckets(items)
    buckets_bytes = dump_compact(hijri_buckets)
    BUCKETS_FILE.write_bytes(buckets_bytes)

    DETAILS_DIR.mkdir(parents=True, exist_ok=True)
    for stale in DETAILS_DIR.glob("chunk_*.json"):
        stale.unlink()

    for bucket in sorted(chunks):
        chunk_file = DETAILS_DIR / f"chunk_{bucket}.json"
        chunk_file.write_bytes(dump_compact(chunks[bucket]))

    manifest = build_catalog_manifest(DATA_DIR)
    manifest_bytes = dump_compact(manifest)
    MANIFEST_FILE.write_bytes(manifest_bytes)

    index_gz = len(gzip.compress(index_bytes, compresslevel=9))
    buckets_gz = len(gzip.compress(buckets_bytes, compresslevel=9))
    print(
        f"Generated {INDEX_FILE.relative_to(ROOT)}: "
        f"{len(slim_index)} items, {len(index_bytes):,} bytes raw, {index_gz:,} bytes gzip"
    )
    print(
        f"Generated {BUCKETS_FILE.relative_to(ROOT)}: "
        f"{len(buckets_bytes):,} bytes raw, {buckets_gz:,} bytes gzip"
    )
    print(
        f"Generated {MANIFEST_FILE.relative_to(ROOT)}: "
        f"{len(manifest['files'])} files, {len(manifest_bytes):,} bytes raw"
    )
    print(
        f"Generated {len(chunks)} detail chunks in {DETAILS_DIR.relative_to(ROOT)}/ "
        f"(buckets {min(chunks)}..{max(chunks)})"
    )


if __name__ == "__main__":
    main()
