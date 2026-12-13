#!/usr/bin/env python3
"""Deterministic wave-based Arabic text ingestion utility for data/mafatih_full.json."""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
SPLIT_SCRIPT = ROOT / "scripts" / "split_dataset.py"

ALLOWED_BATCH_FIELDS = {"id", "arabic_text", "citations", "verification_status"}
VALID_VERIFICATION_STATUSES = {"verified", "mafatih_only", "pending_review"}
REQUIRED_CITATION_FIELDS = ("primary_book", "author", "narrator", "volume_page")
ALLOWED_CITATION_FIELDS = set(REQUIRED_CITATION_FIELDS) | {"note"}

DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")
PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")

# Mirror of embedded Persian prose patterns from scripts/lint_localization.py
ARABIC_TEXT_PERSIAN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("persian_wa_niz", re.compile(r"(?:^|\s)و\s*نيز(?:\s|$)")),
    ("persian_bekhwan", re.compile(r"(?:^|\s)بخوان(?:\s|$)")),
    ("persian_har_duai", re.compile(r"(?:^|\s)هر\s+دعائى")),
    ("persian_ruz_sizdahom", re.compile(r"روز\s+سيزدهم")),
    ("persian_trailing_shab", re.compile(r"(?:^|\s)شب\s*$")),
    ("persian_farmudeh", re.compile(r"(?:^|\s)فرموده(?:\s|:|$)")),
    ("persian_beh_jay", re.compile(r"(?:به\s+جاى|به\s+جاي|بجاى|بجاي)")),
    ("persian_beh_akhar", re.compile(r"إلى\s+به\s+آخر")),
    ("persian_bar_ordinal", re.compile(r"(?:^|\s)و\s*بر\s*(?:دوّم|دوم|سوّم|سوم|چهارم)")),
    ("persian_be_jahat", re.compile(r"(?:^|\s)بجهت(?:\s|$)")),
    ("persian_keh", re.compile(r"(?:^|\s)كه(?:\s|$)")),
]


def strip_diacritics(text: str) -> str:
    return DIACRITICS_RE.sub("", text or "")


def _validate_citation_arabic_field(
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
        add_error("citation_persian_chars", item_id, f"Field {field_name!r} contains Persian characters")
    if LATIN_CHARS_RE.search(stripped):
        add_error("citation_latin_chars", item_id, f"Field {field_name!r} contains Latin characters")
    if not ARABIC_LETTER_RE.search(stripped):
        add_error("citation_non_arabic", item_id, f"Field {field_name!r} must contain Arabic letters")


def validate_and_apply_batch(
    items: list[dict[str, Any]],
    batch: Any,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    if not isinstance(batch, list) or len(batch) == 0:
        add_error("batch_invalid", None, "Batch payload must be a non-empty JSON array")
        return errors, {"batch_size": 0, "updated": 0, "flipped_to_complete": 0}

    by_id: dict[int, dict[str, Any]] = {
        it["id"]: it for it in items if isinstance(it, dict) and isinstance(it.get("id"), int)
    }
    seen_batch_ids: set[int] = set()
    validated_updates: list[tuple[dict[str, Any], dict[str, Any]]] = []

    for idx, entry in enumerate(batch):
        if not isinstance(entry, dict):
            add_error("batch_item_type", None, f"batch[{idx}] must be a JSON object")
            continue

        item_id = entry.get("id")
        if not isinstance(item_id, int) or isinstance(item_id, bool):
            add_error("invalid_id", item_id, f"batch[{idx}].id must be an integer, got {item_id!r}")
            continue

        unknown_keys = sorted(set(entry.keys()) - ALLOWED_BATCH_FIELDS)
        if unknown_keys:
            add_error("unapproved_fields", item_id, f"Unapproved batch fields: {unknown_keys}")

        if item_id in seen_batch_ids:
            add_error("duplicate_batch_id", item_id, f"Duplicate entry id={item_id} in batch")
            continue
        seen_batch_ids.add(item_id)

        target = by_id.get(item_id)
        if target is None:
            add_error("unknown_id", item_id, f"Entry id={item_id} does not exist in dataset")
            continue

        if target.get("entry_kind") != "practice":
            add_error(
                "non_practice_entry",
                item_id,
                f"Entry id={item_id} has entry_kind={target.get('entry_kind')!r}; only practices can be ingested",
            )

        arabic_text = entry.get("arabic_text")
        if not isinstance(arabic_text, str) or not arabic_text.strip():
            add_error("empty_arabic_text", item_id, "Field 'arabic_text' must be a non-empty string")
        else:
            cleaned_text = arabic_text.strip()
            if PERSIAN_CHARS_RE.search(cleaned_text):
                add_error("persian_char_arabic_text", item_id, "Persian character found in arabic_text")
            if not ARABIC_LETTER_RE.search(cleaned_text):
                add_error("non_arabic_text", item_id, "Field 'arabic_text' must contain Arabic letters")
            stripped_text = strip_diacritics(cleaned_text)
            for pat_name, pat in ARABIC_TEXT_PERSIAN_PATTERNS:
                if pat.search(stripped_text):
                    add_error("persian_arabic_text", item_id, f"Embedded Persian prose ({pat_name}) in arabic_text")

        # Optional verification_status and citations validation
        next_status = entry.get("verification_status", target.get("verification_status"))
        next_citations = entry.get("citations", target.get("citations", []))

        if "verification_status" in entry:
            if next_status not in VALID_VERIFICATION_STATUSES:
                add_error(
                    "invalid_verification_status",
                    item_id,
                    f"Invalid verification_status {next_status!r}; expected one of {sorted(VALID_VERIFICATION_STATUSES)}",
                )

        if "citations" in entry:
            if not isinstance(next_citations, list):
                add_error("invalid_citations_type", item_id, "Field 'citations' must be a JSON array")
            else:
                for c_idx, cit in enumerate(next_citations):
                    if not isinstance(cit, dict):
                        add_error("citation_item_type", item_id, f"citations[{c_idx}] must be an object")
                        continue
                    unknown_cit_keys = sorted(set(cit.keys()) - ALLOWED_CITATION_FIELDS)
                    if unknown_cit_keys:
                        add_error(
                            "citation_unknown_fields",
                            item_id,
                            f"citations[{c_idx}] has unexpected keys: {unknown_cit_keys}",
                        )
                    for req_field in REQUIRED_CITATION_FIELDS:
                        _validate_citation_arabic_field(
                            cit.get(req_field),
                            f"citations[{c_idx}].{req_field}",
                            item_id,
                            add_error,
                            required=True,
                        )
                    if "note" in cit:
                        _validate_citation_arabic_field(
                            cit.get("note"),
                            f"citations[{c_idx}].note",
                            item_id,
                            add_error,
                            required=False,
                        )

        if isinstance(next_citations, list) and next_status in VALID_VERIFICATION_STATUSES:
            if next_status == "verified" and len(next_citations) == 0:
                add_error(
                    "verified_without_citations",
                    item_id,
                    "Entries with verification_status='verified' must include at least one citation",
                )
            if next_status == "pending_review" and len(next_citations) > 0:
                add_error(
                    "pending_with_citations",
                    item_id,
                    "Entries with verification_status='pending_review' must not include citations",
                )

        validated_updates.append((target, entry))

    if errors:
        return errors, {"batch_size": len(batch), "updated": 0, "flipped_to_complete": 0}

    updated = 0
    flipped = 0
    updated_ids: list[int] = []
    for target, entry in validated_updates:
        was_pending = target.get("content_status") != "complete"
        target["arabic_text"] = entry["arabic_text"].strip()
        target["content_status"] = "complete"
        if "verification_status" in entry:
            target["verification_status"] = entry["verification_status"]
        if "citations" in entry:
            target["citations"] = entry["citations"]
        updated += 1
        updated_ids.append(int(target["id"]))
        if was_pending:
            flipped += 1

    summary = {
        "batch_size": len(batch),
        "updated": updated,
        "flipped_to_complete": flipped,
        "updated_ids": sorted(updated_ids),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Deterministically ingest a curated JSON batch of verified Arabic texts into data/mafatih_full.json."
    )
    parser.add_argument("--batch", type=Path, required=True, help="Path to curated JSON batch file")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--dry-run", action="store_true", help="Validate batch without writing changes")
    parser.add_argument("--split", action="store_true", help="Run scripts/split_dataset.py after successful ingestion")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    batch = json.loads(args.batch.read_text(encoding="utf-8"))

    errors, summary = validate_and_apply_batch(items, batch)

    if not errors and not args.dry_run:
        args.data.write_text(
            json.dumps(items, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        if args.split:
            subprocess.run([sys.executable, str(SPLIT_SCRIPT)], check=True, cwd=ROOT)

    if args.json:
        print(
            json.dumps(
                {
                    "ok": len(errors) == 0,
                    "dry_run": args.dry_run,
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
            mode = "DRY-RUN OK" if args.dry_run else "OK"
            print(
                f"{mode}: Ingested {summary['updated']} entries "
                f"(flipped_to_complete={summary['flipped_to_complete']})"
            )
        else:
            print(f"FAIL: {len(errors)} batch validation error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
