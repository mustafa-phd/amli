#!/usr/bin/env python3
"""Build-time integrity and schema validator for data/timing_windows.json sidecar registry."""

from __future__ import annotations

import argparse
import json
import re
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
DEFAULT_TIMING = ROOT / "data" / "timing_windows.json"


def validate_timing_windows(
    items: list[dict[str, Any]],
    timing_map: Any,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: Any, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    if not isinstance(items, list) or len(items) == 0:
        add_error("dataset_invalid", None, "Dataset must be a non-empty JSON array")
        return errors, {"total_entries": 0, "mapped_entries": 0}

    if not isinstance(timing_map, dict):
        add_error("registry_invalid", None, "timing_windows.json must be a JSON object keyed by entry ID")
        return errors, {"total_entries": len(items), "mapped_entries": 0}

    dataset_ids = {str(it["id"]) for it in items if isinstance(it, dict) and "id" in it}
    registry_keys = set(timing_map.keys())

    # 1. 1-to-1 ID parity checks
    for key in sorted(registry_keys):
        if not re.fullmatch(r"\d+", str(key)):
            add_error("invalid_id_key", key, f"Registry key {key!r} is not a numeric ID string")

    missing_ids = sorted(dataset_ids - registry_keys, key=lambda x: int(x) if x.isdigit() else -1)
    for mid in missing_ids:
        add_error("missing_id", int(mid) if mid.isdigit() else mid, f"Entry ID {mid} missing from timing_windows.json")

    orphan_ids = sorted(registry_keys - dataset_ids, key=lambda x: int(x) if x.isdigit() else -1)
    for oid in orphan_ids:
        add_error("orphan_id", int(oid) if oid.isdigit() else oid, f"Orphan ID {oid} in timing_windows.json not in mafatih_full.json")

    recurrence_counts = {r: 0 for r in sorted(VALID_RECURRENCES)}
    prayer_triggered_count = 0

    # 2. Per-record schema validation
    for key in sorted(registry_keys & dataset_ids, key=int):
        item_id = int(key)
        ew = timing_map[key]
        if not isinstance(ew, dict):
            add_error("invalid_record", item_id, "Timing record must be a JSON object")
            continue

        rec, has_prayer_triggers = validate_window_record(
            ew,
            item_id,
            add_error,
            date_prefix="timing_window",
            field_prefix="",
            unhandled_suffix="",
        )
        if rec is None:
            continue
        recurrence_counts[rec] += 1
        if has_prayer_triggers:
            prayer_triggered_count += 1

    # 3. Verify critical misfiled-entry overrides
    rec_238 = timing_map.get("238")
    if isinstance(rec_238, dict):
        if rec_238.get("recurrence") != "annual" or rec_238.get("hijri_month") != 7 or rec_238.get("hijri_day") != 27:
            add_error("override_mismatch", 238, "ID 238 must be overridden as annual 27 Rajab (hijri_month=7, hijri_day=27)")

    for rid in (387, 388, 389):
        rec_r = timing_map.get(str(rid))
        if isinstance(rec_r, dict):
            if rec_r.get("recurrence") != "annual" or rec_r.get("hijri_month") != 9 or rec_r.get("hijri_day") != 23:
                add_error("override_mismatch", rid, f"ID {rid} must be overridden as annual 23 Ramadan")

    for did in (391, 392, 393, 395, 396):
        rec_d = timing_map.get(str(did))
        if isinstance(rec_d, dict) and rec_d.get("recurrence") != "daily":
            add_error("override_mismatch", did, f"ID {did} must be overridden as daily")

    rec_394 = timing_map.get("394")
    if isinstance(rec_394, dict):
        win_phases_394 = {
            w.get("phase")
            for w in (rec_394.get("windows") or [])
            if isinstance(w, dict)
        }
        if (
            rec_394.get("recurrence") != "weekly"
            or 5 not in (rec_394.get("weekdays") or [])
            or rec_394.get("phase") != "both"
            or rec_394.get("include_eve") is not True
            or win_phases_394 != {"night", "day"}
        ):
            add_error(
                "override_mismatch",
                394,
                "ID 394 must be overridden as weekly Friday with phase='both', include_eve=true, and dual night/day windows",
            )

    for pid in (397, 398, 399, 400):
        rec_p = timing_map.get(str(pid))
        if isinstance(rec_p, dict):
            if rec_p.get("recurrence") != "daily" or not rec_p.get("prayer_triggers"):
                add_error("override_mismatch", pid, f"ID {pid} must be overridden as daily with prayer_triggers")

    summary = {
        "total_entries": len(items),
        "mapped_entries": len(registry_keys),
        "recurrence_counts": recurrence_counts,
        "prayer_triggered_count": prayer_triggered_count,
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate data/timing_windows.json parity and schema.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--timing", type=Path, default=DEFAULT_TIMING, help="Path to timing_windows.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    timing_map = json.loads(args.timing.read_text(encoding="utf-8"))
    errors, summary = validate_timing_windows(items, timing_map)

    return emit_validation_report(
        errors,
        summary,
        as_json=args.json,
        ok_header=f"OK: timing_windows.json validated with 1-to-1 parity across {summary['total_entries']} entries",
        fail_label="timing_windows",
    )


if __name__ == "__main__":
    sys.exit(main())
