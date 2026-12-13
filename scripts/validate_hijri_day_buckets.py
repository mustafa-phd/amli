#!/usr/bin/env python3
"""Build-time validator for precompiled sunset-bucketed calendar index (data/hijri_day_buckets.json)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from compile_hijri_day_buckets import CALENDAR_RECURRENCES, compile_hijri_day_buckets

ROOT = SCRIPT_DIR.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_BUCKETS = ROOT / "data" / "hijri_day_buckets.json"

REQUIRED_MAP_PARTITIONS = (
    "hijri",
    "hijri_month",
    "hijri_last_day",
    "monthly_day",
    "weekday",
    "hijri_month_weekday",
    "hijri_month_weekday_occ",
    "solar_date",
    "solar_month",
)
VALID_NOCTURNAL_ANCHORS = {"sunset", "last_third"}


def _is_int(val: object) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def _validate_bucket_obj(
    bucket: object,
    path_label: str,
    known_ids: set[int],
    structural_ids: set[int],
    eve_seen: set[int],
    day_seen: set[int],
    errors: list[dict[str, Any]],
) -> None:
    if not isinstance(bucket, dict):
        errors.append({"category": "invalid_bucket", "path": path_label, "message": f"{path_label} must be an object"})
        return
    for phase, seen_set in (("eve_after_sunset", eve_seen), ("daytime", day_seen)):
        arr = bucket.get(phase)
        if not isinstance(arr, list):
            errors.append({"category": "invalid_bucket_phase", "path": f"{path_label}.{phase}", "message": f"{path_label}.{phase} must be an array"})
            continue
        local_seen: set[int] = set()
        for val in arr:
            if not _is_int(val):
                errors.append({"category": "invalid_bucket_id", "path": f"{path_label}.{phase}", "message": f"Non-integer ID {val!r} in {path_label}.{phase}"})
                continue
            if val in local_seen:
                errors.append({"category": "duplicate_bucket_id", "id": val, "path": f"{path_label}.{phase}", "message": f"Duplicate ID {val} in {path_label}.{phase}"})
            local_seen.add(val)
            if val not in known_ids:
                errors.append({"category": "unknown_bucket_id", "id": val, "path": f"{path_label}.{phase}", "message": f"Unknown ID {val} in {path_label}.{phase}"})
            if val in structural_ids:
                errors.append({"category": "structural_note_in_bucket", "id": val, "path": f"{path_label}.{phase}", "message": f"Structural note ID {val} must not appear in {path_label}.{phase}"})
            seen_set.add(val)


def validate_hijri_day_buckets(
    items: list[dict[str, Any]],
    buckets: Any,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    if not isinstance(items, list) or not items:
        errors.append({"category": "dataset_invalid", "message": "Dataset must be a non-empty JSON array"})
        return errors, {}

    if not isinstance(buckets, dict):
        errors.append({"category": "invalid_root", "message": "hijri_day_buckets.json must be a JSON object"})
        return errors, {}

    if buckets.get("version") != 1:
        errors.append({"category": "invalid_version", "message": f"Expected version=1, got {buckets.get('version')!r}"})

    known_ids = {int(it["id"]) for it in items}
    structural_ids = {int(it["id"]) for it in items if it.get("entry_kind") == "structural_note"}
    eve_seen: set[int] = set()
    day_seen: set[int] = set()

    for part_name in REQUIRED_MAP_PARTITIONS:
        part = buckets.get(part_name)
        if not isinstance(part, dict):
            errors.append({"category": "missing_partition", "partition": part_name, "message": f"Missing or invalid partition '{part_name}'"})
            continue
        for key, bucket in part.items():
            _validate_bucket_obj(bucket, f"{part_name}.{key}", known_ids, structural_ids, eve_seen, day_seen, errors)

    _validate_bucket_obj(
        buckets.get("monthly_last_day"),
        "monthly_last_day",
        known_ids,
        structural_ids,
        eve_seen,
        day_seen,
        errors,
    )

    # Check publishable timed practices anchors & nocturnal exclusivity
    publishable_timed = [
        it for it in items
        if it.get("entry_kind") == "practice"
        and it.get("content_status") == "complete"
        and (it.get("execution_window") or {}).get("recurrence") != "anytime"
    ]
    missing_anchors = 0
    nocturnal_calendar_ids: set[int] = set()
    sunset_anchored_nocturnal_ids: set[int] = set()

    for it in publishable_timed:
        item_id = int(it["id"])
        ew = it.get("execution_window") or {}
        start_anchor = ew.get("start_anchor")
        end_anchor = ew.get("end_anchor")
        if not start_anchor or not end_anchor:
            missing_anchors += 1
            errors.append({
                "category": "missing_anchor",
                "id": item_id,
                "message": f"Publishable timed practice id={item_id} lacks start_anchor/end_anchor",
            })
        if ew.get("recurrence") in CALENDAR_RECURRENCES and ew.get("is_eve") is True:
            nocturnal_calendar_ids.add(item_id)
            if start_anchor not in VALID_NOCTURNAL_ANCHORS:
                errors.append({
                    "category": "invalid_nocturnal_anchor",
                    "id": item_id,
                    "message": f"Nocturnal practice id={item_id} must anchor at sunset or last_third, got {start_anchor!r}",
                })
            if start_anchor == "sunset":
                sunset_anchored_nocturnal_ids.add(item_id)
            if item_id not in eve_seen:
                errors.append({
                    "category": "missing_nocturnal_bucket",
                    "id": item_id,
                    "message": f"Nocturnal practice id={item_id} missing from eve_after_sunset buckets",
                })
            if item_id in day_seen:
                errors.append({
                    "category": "nocturnal_in_daytime_bucket",
                    "id": item_id,
                    "message": f"Nocturnal practice id={item_id} must not appear in daytime buckets",
                })

    # Verify exact deterministic parity with compiler output
    expected = compile_hijri_day_buckets(items)
    if buckets != expected:
        errors.append({
            "category": "buckets_out_of_sync",
            "message": "data/hijri_day_buckets.json is out of sync with data/mafatih_full.json; run python3 scripts/split_dataset.py",
        })

    all_bucketed_ids = eve_seen | day_seen
    expected_calendar_practice_ids = {
        int(it["id"])
        for it in items
        if it.get("entry_kind") == "practice"
        and it.get("content_status") in ("complete", "pending_text")
        and (it.get("execution_window") or {}).get("recurrence") in CALENDAR_RECURRENCES
    }
    missing_from_buckets = sorted(expected_calendar_practice_ids - all_bucketed_ids)
    for mid in missing_from_buckets:
        errors.append({
            "category": "missing_calendar_practice",
            "id": mid,
            "message": f"Calendar practice id={mid} missing from hijri_day_buckets.json",
        })

    summary = {
        "publishable_timed_practices": len(publishable_timed),
        "missing_anchors": missing_anchors,
        "nocturnal_calendar_practices": len(nocturnal_calendar_ids),
        "sunset_anchored_nocturnal_practices": len(sunset_anchored_nocturnal_ids),
        "bucketed_calendar_practices": len(all_bucketed_ids),
        "eve_bucketed_ids": len(eve_seen),
        "daytime_bucketed_ids": len(day_seen),
        "hijri_date_keys": len(buckets.get("hijri") or {}),
    }
    return errors, summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate data/hijri_day_buckets.json against data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--buckets", type=Path, default=DEFAULT_BUCKETS, help="Path to hijri_day_buckets.json")
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    buckets = json.loads(args.buckets.read_text(encoding="utf-8"))
    errors, summary = validate_hijri_day_buckets(items, buckets)

    if args.json:
        print(json.dumps({
            "ok": len(errors) == 0,
            "error_count": len(errors),
            "summary": summary,
            "errors": errors,
        }, ensure_ascii=False, indent=2))
    else:
        if not errors:
            print(
                f"OK: hijri_day_buckets.json validated "
                f"(timed={summary['publishable_timed_practices']}, "
                f"nocturnal={summary['nocturnal_calendar_practices']}, "
                f"sunset_anchored={summary['sunset_anchored_nocturnal_practices']}, "
                f"bucketed={summary['bucketed_calendar_practices']})."
            )
        else:
            print(f"FAIL: {len(errors)} hijri_day_buckets error(s) found:", file=sys.stderr)
            for err in errors[:50]:
                print(f"  - [{err['category']}] {err['message']}", file=sys.stderr)
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
