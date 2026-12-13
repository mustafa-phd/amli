#!/usr/bin/env python3
"""Automated schema and scheduling validator for `execution_window` in data/mafatih_full.json."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from window_validation import (
    VALID_RECURRENCES,
    emit_validation_report,
    validate_window_record,
)

ROOT = SCRIPT_DIR.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"


def validate_execution_windows(
    items: list[dict[str, Any]],
    index_items: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    if not isinstance(items, list) or len(items) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total": 0}

    recurrence_counts = {r: 0 for r in sorted(VALID_RECURRENCES)}
    prayer_triggered_count = 0

    for item in items:
        item_id = item.get("id")
        ew = item.get("execution_window")
        if not isinstance(ew, dict):
            add_error("missing_execution_window", item_id, "Entry is missing required execution_window object")
            continue

        rec, has_prayer_triggers = validate_window_record(
            ew,
            item_id,
            add_error,
            date_prefix="execution_window",
            field_prefix="execution_window.",
            unhandled_suffix=" (no fallback allowed)",
        )
        if rec is None:
            continue
        recurrence_counts[rec] += 1
        if has_prayer_triggers:
            prayer_triggered_count += 1

    # 6. Index sync check
    if index_items is not None:
        if len(index_items) != len(items):
            add_error("index_sync", None, f"Index length {len(index_items)} != full length {len(items)}")
        else:
            for full_it, idx_it in zip(items, index_items):
                if full_it.get("id") != idx_it.get("id"):
                    add_error("index_sync", full_it.get("id"), f"Index ID mismatch: {idx_it.get('id')}")
                elif full_it.get("execution_window") != idx_it.get("execution_window"):
                    add_error(
                        "index_sync",
                        full_it.get("id"),
                        "Index execution_window out of sync with data/mafatih_full.json; run scripts/split_dataset.py",
                    )

    summary = {
        "total": len(items),
        "recurrence_counts": recurrence_counts,
        "prayer_triggered_count": prayer_triggered_count,
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate execution_window schema across data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--check-split", action="store_true", help="Also verify mafatih_index.json sync")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    index_items = json.loads(args.index.read_text(encoding="utf-8")) if args.check_split else None
    errors, summary = validate_execution_windows(items, index_items=index_items)

    return emit_validation_report(
        errors,
        summary,
        as_json=args.json,
        ok_header=f"OK: execution_window validated across {summary['total']} entries",
        fail_label="execution_window",
    )


if __name__ == "__main__":
    sys.exit(main())
