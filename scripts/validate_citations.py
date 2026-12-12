#!/usr/bin/env python3
"""Offline schema and Arabic formatting validator for source citations in data/mafatih_full.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"
DEFAULT_DETAILS_DIR = ROOT / "data" / "details"

VALID_VERIFICATION_STATUSES = {"verified", "mafatih_only", "pending_review"}
REQUIRED_CITATION_FIELDS = ("primary_book", "author", "narrator", "volume_page")
ALLOWED_CITATION_FIELDS = set(REQUIRED_CITATION_FIELDS) | {"note"}

# Persian-specific characters (must not appear in idiomatic Arabic citations)
PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
# Latin letters (prevent mixed-language fragments in Arabic citation fields)
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
# Require at least one Arabic letter in every non-empty citation string
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")


def validate_arabic_field(
    value: Any,
    field_name: str,
    item_id: Any,
    add_error,
    required: bool = True,
) -> None:
    if value is None:
        if required:
            add_error("citation_field_missing", item_id, f"Missing required field {field_name!r}")
        return
    if not isinstance(value, str):
        add_error("citation_field_type", item_id, f"Field {field_name!r} must be a string")
        return
    stripped = value.strip()
    if not stripped:
        add_error("citation_field_empty", item_id, f"Field {field_name!r} must be a non-empty Arabic string")
        return
    if PERSIAN_CHARS_RE.search(stripped):
        add_error("citation_persian_chars", item_id, f"Field {field_name!r} contains Persian characters: {stripped!r}")
    if LATIN_CHARS_RE.search(stripped):
        add_error("citation_latin_chars", item_id, f"Field {field_name!r} contains Latin/mixed-language characters: {stripped!r}")
    if not ARABIC_LETTER_RE.search(stripped):
        add_error("citation_non_arabic", item_id, f"Field {field_name!r} must contain Arabic text: {stripped!r}")


def validate_dataset(
    items: list[dict[str, Any]],
    index_items: list[dict[str, Any]] | None = None,
    details_dir: Path | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    if not isinstance(items, list) or len(items) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total": 0}

    status_counts = {s: 0 for s in sorted(VALID_VERIFICATION_STATUSES)}
    temporal_counts: dict[str, int] = {}
    total_citations = 0

    for item in items:
        item_id = item.get("id")
        temporal = item.get("temporal") or ""
        temporal_counts[temporal] = temporal_counts.get(temporal, 0) + 1

        # Preserve secondary Mafatih al-Jinan chapter provenance
        for prov_field in ("book", "part", "main"):
            val = item.get(prov_field)
            if not isinstance(val, str) or not val.strip():
                add_error("mafatih_provenance_missing", item_id, f"Missing or empty Mafatih provenance field {prov_field!r}")

        # Validate verification_status
        status = item.get("verification_status")
        if status not in VALID_VERIFICATION_STATUSES:
            add_error(
                "invalid_verification_status",
                item_id,
                f"Invalid verification_status {status!r}; expected one of {sorted(VALID_VERIFICATION_STATUSES)}",
            )
        else:
            status_counts[status] += 1

        # Validate citations array
        citations = item.get("citations")
        if not isinstance(citations, list):
            add_error("invalid_citations_type", item_id, "Field 'citations' must be a JSON array")
            continue

        if status == "verified" and len(citations) == 0:
            add_error("verified_without_citations", item_id, "Entries with verification_status='verified' must have at least one citation")
        if status == "pending_review" and len(citations) > 0:
            add_error("pending_with_citations", item_id, "Entries with verification_status='pending_review' must not contain unverified citations")

        for idx, cit in enumerate(citations):
            if not isinstance(cit, dict):
                add_error("citation_item_type", item_id, f"citations[{idx}] must be an object")
                continue
            unknown_keys = sorted(set(cit.keys()) - ALLOWED_CITATION_FIELDS)
            if unknown_keys:
                add_error("citation_unknown_fields", item_id, f"citations[{idx}] has unexpected keys: {unknown_keys}")
            for req_field in REQUIRED_CITATION_FIELDS:
                validate_arabic_field(cit.get(req_field), f"citations[{idx}].{req_field}", item_id, add_error, required=True)
            if "note" in cit:
                validate_arabic_field(cit.get("note"), f"citations[{idx}].note", item_id, add_error, required=False)
            total_citations += 1

    # Optional split-dataset sync checks
    if index_items is not None:
        if len(index_items) != len(items):
            add_error("index_sync", None, f"Index length {len(index_items)} != full length {len(items)}")
        else:
            for full_it, idx_it in zip(items, index_items):
                if full_it.get("id") != idx_it.get("id"):
                    add_error("index_sync", full_it.get("id"), f"Index ID mismatch: {idx_it.get('id')}")
                if full_it.get("verification_status") != idx_it.get("verification_status"):
                    add_error(
                        "index_sync",
                        full_it.get("id"),
                        f"Index verification_status mismatch: {idx_it.get('verification_status')!r} != {full_it.get('verification_status')!r}",
                    )
                if full_it.get("main") != idx_it.get("main"):
                    add_error("index_sync", full_it.get("id"), "Index 'main' field out of sync")

    if details_dir is not None:
        chunk_cache: dict[int, dict[str, Any]] = {}
        for full_it in items:
            item_id = int(full_it["id"])
            bucket = item_id // 50
            if bucket not in chunk_cache:
                chunk_path = details_dir / f"chunk_{bucket}.json"
                if not chunk_path.exists():
                    add_error("details_sync", item_id, f"Missing detail chunk {chunk_path.name}")
                    chunk_cache[bucket] = {}
                else:
                    chunk_cache[bucket] = json.loads(chunk_path.read_text(encoding="utf-8"))
            detail = chunk_cache[bucket].get(str(item_id))
            if not isinstance(detail, dict):
                add_error("details_sync", item_id, f"Missing entry id={item_id} in chunk_{bucket}.json")
                continue
            for field in ("book", "part", "citations"):
                if detail.get(field) != full_it.get(field):
                    add_error(
                        "details_sync",
                        item_id,
                        f"Detail chunk_{bucket}.json out of sync on field {field!r}",
                    )

    summary = {
        "total": len(items),
        "other_deeds_count": temporal_counts.get("بدون تاريخ أو وقت محدد", 0),
        "calendar_occasions_count": (
            temporal_counts.get("سنوي / أشهر محددة", 0)
            + temporal_counts.get("شهري (كل شهر)", 0)
            + temporal_counts.get("أسبوعي / أيام الأسبوع", 0)
        ),
        "daily_count": temporal_counts.get("يومي / أوقات اليوم", 0),
        "status_counts": status_counts,
        "total_citations": total_citations,
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate structured source citations in data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--check-split", action="store_true", help="Also verify data/mafatih_index.json and data/details/chunk_*.json sync")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--details-dir", type=Path, default=DEFAULT_DETAILS_DIR, help="Path to data/details directory")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    index_items = json.loads(args.index.read_text(encoding="utf-8")) if args.check_split else None
    details_dir = args.details_dir if args.check_split else None

    errors, summary = validate_dataset(items, index_items=index_items, details_dir=details_dir)

    if args.json:
        print(
            json.dumps(
                {
                    "ok": len(errors) == 0,
                    "error_count": len(errors),
                    "summary": summary,
                    "errors": errors,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    else:
        if not errors:
            sc = summary["status_counts"]
            print(
                f"OK: 100% schema coverage across {summary['total']} entries "
                f"(أعمال أخرى: {summary['other_deeds_count']}, مناسبات اليوم: {summary['calendar_occasions_count']}, يومي: {summary['daily_count']}) | "
                f"verified={sc['verified']}, mafatih_only={sc['mafatih_only']}, pending_review={sc['pending_review']} | "
                f"citations={summary['total_citations']}"
            )
        else:
            print(f"FAIL: {len(errors)} citation validation error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
