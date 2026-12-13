#!/usr/bin/env python3
"""Referential-integrity and schema validator for normalized citation catalogs.

Validates:
- data/sources_catalog.json (canonical Arabic classical compilations)
- data/citations_by_id.json (practice id -> verification_status + normalized citation references)
- Cross-file referential integrity against data/mafatih_full.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_SOURCES = ROOT / "data" / "sources_catalog.json"
DEFAULT_CITATIONS = ROOT / "data" / "citations_by_id.json"

VALID_VERIFICATION_STATUSES = {"verified", "mafatih_only", "pending_review"}
REQUIRED_SOURCE_FIELDS = ("source_id", "book_title", "author", "edition")
ALLOWED_SOURCE_FIELDS = set(REQUIRED_SOURCE_FIELDS)
REQUIRED_CITATION_FIELDS = ("source_id", "narrator", "volume_page")
ALLOWED_CITATION_FIELDS = set(REQUIRED_CITATION_FIELDS) | {"note"}

SOURCE_ID_RE = re.compile(r"^[a-z0-9]+(?:_[a-z0-9]+)*$")
PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")


def validate_arabic_field(
    value: Any,
    field_name: str,
    entity_id: Any,
    add_error,
    required: bool = True,
) -> None:
    if value is None:
        if required:
            add_error("field_missing", entity_id, f"Missing required field {field_name!r}")
        return
    if not isinstance(value, str):
        add_error("field_type", entity_id, f"Field {field_name!r} must be a string")
        return
    stripped = value.strip()
    if not stripped:
        add_error("field_empty", entity_id, f"Field {field_name!r} must be a non-empty Arabic string")
        return
    if PERSIAN_CHARS_RE.search(stripped):
        add_error("persian_chars", entity_id, f"Field {field_name!r} contains Persian characters: {stripped!r}")
    if LATIN_CHARS_RE.search(stripped):
        add_error("latin_chars", entity_id, f"Field {field_name!r} contains Latin characters: {stripped!r}")
    if not ARABIC_LETTER_RE.search(stripped):
        add_error("non_arabic", entity_id, f"Field {field_name!r} must contain Arabic text: {stripped!r}")


def validate_catalog(
    dataset: Any,
    sources_catalog: Any,
    citations_by_id: Any,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, entity_id: Any, message: str) -> None:
        errors.append({"category": category, "id": entity_id, "message": message})

    if not isinstance(dataset, list) or len(dataset) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total_practices": 0}

    # 1. Validate sources_catalog.json
    source_ids: set[str] = set()
    sources_by_id: dict[str, dict[str, Any]] = {}
    if not isinstance(sources_catalog, list) or len(sources_catalog) == 0:
        add_error("sources_catalog_invalid", None, "sources_catalog.json must be a non-empty JSON array")
    else:
        for idx, src in enumerate(sources_catalog):
            if not isinstance(src, dict):
                add_error("source_entry_type", idx, f"sources_catalog[{idx}] must be an object")
                continue
            sid = src.get("source_id")
            if not isinstance(sid, str) or not SOURCE_ID_RE.match(sid):
                add_error(
                    "invalid_source_id",
                    sid if sid is not None else idx,
                    f"sources_catalog[{idx}].source_id must be a lowercase snake_case string, got {sid!r}",
                )
            elif sid in source_ids:
                add_error("duplicate_source_id", sid, f"Duplicate source_id {sid!r} in sources_catalog.json")
            else:
                source_ids.add(sid)
                sources_by_id[sid] = src

            unknown_keys = sorted(set(src.keys()) - ALLOWED_SOURCE_FIELDS)
            if unknown_keys:
                add_error("source_unknown_fields", sid or idx, f"Unexpected keys in source entry: {unknown_keys}")

            for field in ("book_title", "author", "edition"):
                validate_arabic_field(src.get(field), f"sources_catalog[{idx}].{field}", sid or idx, add_error, required=True)

    # 2. Collect practice IDs and items from mafatih_full.json
    practice_ids: set[str] = set()
    dataset_by_id: dict[str, dict[str, Any]] = {}
    for item in dataset:
        if isinstance(item, dict) and isinstance(item.get("id"), int):
            pid_key = str(item["id"])
            practice_ids.add(pid_key)
            dataset_by_id[pid_key] = item
        else:
            add_error("dataset_item_invalid", None, "Dataset item missing integer 'id'")

    # 3. Validate citations_by_id.json and cross-file referential integrity + parity
    status_counts = {s: 0 for s in sorted(VALID_VERIFICATION_STATUSES)}
    total_citations = 0
    referenced_source_ids: set[str] = set()

    if not isinstance(citations_by_id, dict):
        add_error("citations_map_invalid", None, "citations_by_id.json must be a JSON object keyed by practice ID")
    else:
        citation_keys = set(citations_by_id.keys())

        missing_ids = sorted(practice_ids - citation_keys, key=lambda k: int(k))
        for mid in missing_ids:
            add_error("missing_practice_id", int(mid), f"Practice id={mid} from mafatih_full.json is missing in citations_by_id.json")

        orphan_ids = sorted(citation_keys - practice_ids)
        for oid in orphan_ids:
            add_error("orphan_practice_id", oid, f"Orphan key {oid!r} in citations_by_id.json does not exist in mafatih_full.json")

        for pid_str, entry in citations_by_id.items():
            pid = int(pid_str) if pid_str.isdigit() else pid_str
            if not isinstance(entry, dict):
                add_error("citation_entry_type", pid, f"Entry for id={pid_str} must be an object")
                continue

            unknown_entry_keys = sorted(set(entry.keys()) - {"verification_status", "citations"})
            if unknown_entry_keys:
                add_error("citation_entry_unknown_fields", pid, f"Unexpected keys in entry id={pid_str}: {unknown_entry_keys}")

            status = entry.get("verification_status")
            if status not in VALID_VERIFICATION_STATUSES:
                add_error(
                    "invalid_verification_status",
                    pid,
                    f"Invalid verification_status {status!r}; expected one of {sorted(VALID_VERIFICATION_STATUSES)}",
                )
            else:
                status_counts[status] += 1

            cits = entry.get("citations")
            if not isinstance(cits, list):
                add_error("invalid_citations_type", pid, "Field 'citations' must be a JSON array")
                continue

            if status == "verified" and len(cits) == 0:
                add_error("verified_without_citations", pid, "Entries with verification_status='verified' must have at least one citation")
            if status == "pending_review" and len(cits) > 0:
                add_error("pending_with_citations", pid, "Entries with verification_status='pending_review' must not contain unverified citations")

            expected_denorm: list[dict[str, Any]] = []
            can_check_citation_parity = True

            for idx, cit in enumerate(cits):
                if not isinstance(cit, dict):
                    add_error("citation_item_type", pid, f"citations[{idx}] must be an object")
                    can_check_citation_parity = False
                    continue
                unknown_keys = sorted(set(cit.keys()) - ALLOWED_CITATION_FIELDS)
                if unknown_keys:
                    add_error("citation_unknown_fields", pid, f"citations[{idx}] has unexpected keys: {unknown_keys}")

                ref_sid = cit.get("source_id")
                if not isinstance(ref_sid, str) or not ref_sid.strip():
                    add_error("missing_source_id", pid, f"citations[{idx}].source_id must be a non-empty string")
                    can_check_citation_parity = False
                elif ref_sid not in source_ids:
                    add_error(
                        "dangling_source_id",
                        pid,
                        f"citations[{idx}].source_id={ref_sid!r} does not exist in sources_catalog.json",
                    )
                    can_check_citation_parity = False
                else:
                    referenced_source_ids.add(ref_sid)
                    src = sources_by_id[ref_sid]
                    denorm_cit: dict[str, Any] = {
                        "primary_book": src.get("book_title"),
                        "author": src.get("author"),
                        "narrator": cit.get("narrator"),
                        "volume_page": cit.get("volume_page"),
                    }
                    if "note" in cit and cit["note"] is not None:
                        denorm_cit["note"] = cit["note"]
                    expected_denorm.append(denorm_cit)

                for req_field in ("narrator", "volume_page"):
                    validate_arabic_field(cit.get(req_field), f"citations[{idx}].{req_field}", pid, add_error, required=True)
                if "note" in cit:
                    validate_arabic_field(cit.get("note"), f"citations[{idx}].note", pid, add_error, required=False)
                total_citations += 1

            # Cross-file parity check against mafatih_full.json
            dataset_item = dataset_by_id.get(pid_str)
            if dataset_item is not None:
                full_status = dataset_item.get("verification_status")
                if status in VALID_VERIFICATION_STATUSES and full_status != status:
                    add_error(
                        "status_parity_mismatch",
                        pid,
                        f"verification_status mismatch: citations_by_id={status!r} != mafatih_full={full_status!r}",
                    )
                if can_check_citation_parity and dataset_item.get("citations") != expected_denorm:
                    add_error(
                        "citation_parity_mismatch",
                        pid,
                        f"Denormalized citations in mafatih_full.json do not match citations_by_id.json for id={pid_str}",
                    )

    summary = {
        "total_practices": len(practice_ids),
        "mapped_practices": len(citations_by_id) if isinstance(citations_by_id, dict) else 0,
        "total_sources": len(source_ids),
        "referenced_sources": len(referenced_source_ids),
        "status_counts": status_counts,
        "total_citations": total_citations,
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate normalized citation catalogs and referential integrity.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--sources", type=Path, default=DEFAULT_SOURCES, help="Path to sources_catalog.json")
    parser.add_argument("--citations", type=Path, default=DEFAULT_CITATIONS, help="Path to citations_by_id.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    dataset = json.loads(args.data.read_text(encoding="utf-8"))
    sources_catalog = json.loads(args.sources.read_text(encoding="utf-8"))
    citations_by_id = json.loads(args.citations.read_text(encoding="utf-8"))

    errors, summary = validate_catalog(dataset, sources_catalog, citations_by_id)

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
                f"OK: 100% referential integrity across {summary['total_practices']} practices "
                f"and {summary['total_sources']} canonical sources | "
                f"verified={sc['verified']}, mafatih_only={sc['mafatih_only']}, pending_review={sc['pending_review']} | "
                f"citations={summary['total_citations']}"
            )
        else:
            print(f"FAIL: {len(errors)} referential-integrity error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
