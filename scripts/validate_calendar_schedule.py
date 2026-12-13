#!/usr/bin/env python3
"""Validate data/calendar_schedule.json parity, schema, and full-year simulation."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATASET = ROOT / "data" / "mafatih_full.json"
DEFAULT_SCHEDULE = ROOT / "data" / "calendar_schedule.json"

CALENDAR_TEMPORALS = {
    "سنوي / أشهر محددة",
    "شهري (كل شهر)",
    "أسبوعي / أيام الأسبوع",
}

TEMPORAL_TO_RECURRENCE = {
    "سنوي / أشهر محددة": "annual",
    "شهري (كل شهر)": "monthly",
    "أسبوعي / أيام الأسبوع": "weekly",
    "يومي / أوقات اليوم": "daily",
    "بدون تاريخ أو وقت محدد": "anytime",
}

VALID_RULE_TYPES = {
    "hijri_date",
    "hijri_month",
    "hijri_last_day",
    "hijri_monthly",
    "weekday",
    "hijri_month_weekday",
    "solar_date",
}


def is_int(val: object) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def validate_rule(rule: object, item_id: int) -> list[dict]:
    errors: list[dict] = []
    if not isinstance(rule, dict):
        return [{"category": "invalid_rule", "id": item_id, "message": "Rule must be a JSON object"}]

    rtype = rule.get("type")
    if rtype not in VALID_RULE_TYPES:
        return [{"category": "invalid_rule_type", "id": item_id, "message": f"Invalid rule type: {rtype!r}"}]

    if rtype == "hijri_date":
        month = rule.get("month")
        if not is_int(month) or not (1 <= month <= 12):
            errors.append({"category": "invalid_hijri_month", "id": item_id, "message": f"Invalid hijri_date.month: {month!r}"})
        days = rule.get("days")
        start_day = rule.get("start_day")
        end_day = rule.get("end_day")
        has_days = isinstance(days, list)
        has_range = is_int(start_day) and is_int(end_day)
        if not has_days and not has_range:
            errors.append({"category": "invalid_hijri_days", "id": item_id, "message": "hijri_date must specify days or start_day/end_day"})
        if has_days:
            if len(days) == 0:
                errors.append({"category": "invalid_hijri_days", "id": item_id, "message": "hijri_date.days must be non-empty"})
            for d in days:
                if not is_int(d) or not (1 <= d <= 30):
                    errors.append({"category": "invalid_hijri_days", "id": item_id, "message": f"Invalid hijri_date day: {d!r}"})
        if has_range:
            if not (1 <= start_day <= 30 and start_day <= end_day <= 30):
                errors.append({"category": "invalid_hijri_range", "id": item_id, "message": f"Invalid hijri_date range: {start_day}..{end_day}"})

    elif rtype in ("hijri_month", "hijri_last_day"):
        month = rule.get("month")
        if not is_int(month) or not (1 <= month <= 12):
            errors.append({"category": "invalid_hijri_month", "id": item_id, "message": f"Invalid {rtype}.month: {month!r}"})

    elif rtype == "hijri_monthly":
        days = rule.get("days")
        last_day = rule.get("last_day")
        has_days = isinstance(days, list)
        has_last = last_day is True
        if not has_days and not has_last:
            errors.append({"category": "invalid_monthly_rule", "id": item_id, "message": "hijri_monthly must specify days or last_day: true"})
        if has_days:
            if len(days) == 0:
                errors.append({"category": "invalid_monthly_rule", "id": item_id, "message": "hijri_monthly.days must be non-empty"})
            for d in days:
                if not is_int(d) or not (1 <= d <= 30):
                    errors.append({"category": "invalid_monthly_rule", "id": item_id, "message": f"Invalid hijri_monthly day: {d!r}"})

    elif rtype == "weekday":
        dows = rule.get("days_of_week")
        if not isinstance(dows, list) or len(dows) == 0:
            errors.append({"category": "invalid_weekday", "id": item_id, "message": "weekday.days_of_week must be a non-empty list"})
        else:
            for dow in dows:
                if not is_int(dow) or not (0 <= dow <= 6):
                    errors.append({"category": "invalid_weekday", "id": item_id, "message": f"Invalid day_of_week: {dow!r}"})
        if "is_eve" in rule and not isinstance(rule["is_eve"], bool):
            errors.append({"category": "invalid_eve_flag", "id": item_id, "message": f"Invalid {rtype}.is_eve: {rule['is_eve']!r}"})
        if "include_eve" in rule and not isinstance(rule["include_eve"], bool):
            errors.append({"category": "invalid_eve_flag", "id": item_id, "message": f"Invalid {rtype}.include_eve: {rule['include_eve']!r}"})

    elif rtype == "hijri_month_weekday":
        month = rule.get("month")
        dow = rule.get("day_of_week")
        occ = rule.get("occurrence")
        if not is_int(month) or not (1 <= month <= 12):
            errors.append({"category": "invalid_hijri_month", "id": item_id, "message": f"Invalid hijri_month_weekday.month: {month!r}"})
        if not is_int(dow) or not (0 <= dow <= 6):
            errors.append({"category": "invalid_weekday", "id": item_id, "message": f"Invalid hijri_month_weekday.day_of_week: {dow!r}"})
        if occ is not None and (not is_int(occ) or not (1 <= occ <= 5)):
            errors.append({"category": "invalid_occurrence", "id": item_id, "message": f"Invalid hijri_month_weekday.occurrence: {occ!r}"})

    elif rtype == "solar_date":
        month = rule.get("month")
        day = rule.get("day")
        if not is_int(month) or not (1 <= month <= 12):
            errors.append({"category": "invalid_solar_date", "id": item_id, "message": f"Invalid solar_date.month: {month!r}"})
        if day is not None and (not is_int(day) or not (1 <= day <= 31)):
            errors.append({"category": "invalid_solar_date", "id": item_id, "message": f"Invalid solar_date.day: {day!r}"})

    if rtype != "weekday":
        if "is_eve" in rule and not isinstance(rule["is_eve"], bool):
            errors.append({"category": "invalid_eve_flag", "id": item_id, "message": f"Invalid {rtype}.is_eve: {rule['is_eve']!r}"})
        if "include_eve" in rule and not isinstance(rule["include_eve"], bool):
            errors.append({"category": "invalid_eve_flag", "id": item_id, "message": f"Invalid {rtype}.include_eve: {rule['include_eve']!r}"})

    return errors


def matches_rule(rule: dict, m: int, d: int, m_len: int, dow: int, g_month: int, g_day: int) -> bool:
    rtype = rule.get("type")
    if rtype == "hijri_date":
        if m != rule.get("month"):
            return False
        if isinstance(rule.get("days"), list):
            return d in rule["days"]
        if is_int(rule.get("start_day")) and is_int(rule.get("end_day")):
            return rule["start_day"] <= d <= rule["end_day"]
        return False
    if rtype == "hijri_month":
        return m == rule.get("month")
    if rtype == "hijri_last_day":
        return m == rule.get("month") and d == m_len
    if rtype == "hijri_monthly":
        if isinstance(rule.get("days"), list) and d in rule["days"]:
            return True
        if rule.get("last_day") is True and d == m_len:
            return True
        return False
    if rtype == "weekday":
        dows = rule.get("days_of_week")
        if not isinstance(dows, list):
            return False
        tonight_dow = (dow + 1) % 7
        if rule.get("is_eve") is True:
            return tonight_dow in dows
        if rule.get("include_eve") is True:
            return dow in dows or tonight_dow in dows
        return dow in dows
    if rtype == "hijri_month_weekday":
        if m != rule.get("month") or dow != rule.get("day_of_week"):
            return False
        occ = rule.get("occurrence")
        if occ is not None:
            return ((d - 1) // 7) + 1 == occ
        return True
    if rtype == "solar_date":
        if g_month != rule.get("month"):
            return False
        day = rule.get("day")
        return day is None or g_day == day
    return False


def validate(dataset_path: Path, schedule_path: Path) -> dict:
    errors: list[dict] = []

    dataset = json.loads(dataset_path.read_text(encoding="utf-8"))
    schedule = json.loads(schedule_path.read_text(encoding="utf-8"))

    if not isinstance(schedule, dict):
        return {
            "ok": False,
            "error_count": 1,
            "errors": [{"category": "invalid_root", "message": "calendar_schedule.json must be a JSON object"}],
        }

    all_ids = {item["id"] for item in dataset}
    calendar_ids = {item["id"] for item in dataset if item.get("temporal") in CALENDAR_TEMPORALS}

    # Verify parity between temporal, execution_window.recurrence, and embedded calendar_rules
    for item in dataset:
        item_id = item["id"]
        temporal = item.get("temporal")
        ew = item.get("execution_window")
        ew_rec = ew.get("recurrence") if isinstance(ew, dict) else None
        expected_rec = TEMPORAL_TO_RECURRENCE.get(temporal)
        if expected_rec is not None and ew_rec is not None and ew_rec != expected_rec:
            errors.append({
                "category": "temporal_recurrence_mismatch",
                "id": item_id,
                "message": (
                    f"Entry ID {item_id} has temporal={temporal!r} (expected recurrence={expected_rec!r}) "
                    f"but execution_window.recurrence={ew_rec!r}"
                ),
            })
        embedded = item.get("calendar_rules")
        if item_id in calendar_ids:
            if not isinstance(embedded, list) or len(embedded) == 0:
                errors.append({
                    "category": "missing_embedded_calendar_rules",
                    "id": item_id,
                    "message": f"Calendar-scoped entry ID {item_id} is missing non-empty embedded calendar_rules",
                })
        elif embedded is not None:
            errors.append({
                "category": "unexpected_embedded_calendar_rules",
                "id": item_id,
                "message": f"Non-calendar entry ID {item_id} should not define embedded calendar_rules",
            })

    parsed_schedule: dict[int, list[dict]] = {}
    for raw_key, rules in schedule.items():
        if not isinstance(raw_key, str) or not raw_key.isdigit():
            errors.append({
                "category": "invalid_schedule_key",
                "key": raw_key,
                "message": f"Schedule key must be a numeric string, got {raw_key!r}",
            })
            continue
        item_id = int(raw_key)
        if item_id not in all_ids:
            errors.append({
                "category": "unknown_schedule_id",
                "id": item_id,
                "message": f"Schedule references non-existent entry ID {item_id}",
            })
            continue
        if item_id not in calendar_ids:
            errors.append({
                "category": "non_calendar_schedule_id",
                "id": item_id,
                "message": f"Schedule contains non-calendar entry ID {item_id}",
            })
            continue
        if not isinstance(rules, list) or len(rules) == 0:
            errors.append({
                "category": "empty_rules",
                "id": item_id,
                "message": f"Schedule entry ID {item_id} must map to a non-empty list of rules",
            })
            continue
        for rule in rules:
            errors.extend(validate_rule(rule, item_id))
        parsed_schedule[item_id] = rules

    missing_ids = sorted(calendar_ids - set(parsed_schedule.keys()))
    for item_id in missing_ids:
        errors.append({
            "category": "missing_calendar_id",
            "id": item_id,
            "message": f"Calendar-scoped entry ID {item_id} is missing from calendar_schedule.json",
        })

    # Full-year simulation: all 12 Hijri months x (29 and 30 day lengths) x 7 weekdays + solar dates
    matched_ids: set[int] = set()
    for m in range(1, 13):
        for m_len in (29, 30):
            for d in range(1, m_len + 1):
                for dow in range(7):
                    for item_id, rules in parsed_schedule.items():
                        if any(matches_rule(r, m, d, m_len, dow, 1, 1) for r in rules):
                            matched_ids.add(item_id)

    for g_month in range(1, 13):
        for g_day in range(1, 32):
            for item_id, rules in parsed_schedule.items():
                if any(matches_rule(r, 4, 10, 29, 2, g_month, g_day) for r in rules):
                    matched_ids.add(item_id)

    orphaned_ids = sorted(calendar_ids - matched_ids)
    for item_id in orphaned_ids:
        errors.append({
            "category": "orphaned_entry",
            "id": item_id,
            "message": f"Calendar entry ID {item_id} never matched any date in full-year simulation",
        })

    def _strip_propagated_eve(rule_list: list[dict]) -> list[dict]:
        out = []
        for r in rule_list:
            if isinstance(r, dict) and r.get("type") != "weekday":
                out.append({k: v for k, v in r.items() if k not in ("is_eve", "include_eve")})
            else:
                out.append(r)
        return out

    # Verify parity with embedded calendar_rules and execution_window eve flags when present in dataset
    misdated_ids: list[int] = []
    by_id = {item["id"]: item for item in dataset}
    for item_id, rules in parsed_schedule.items():
        embedded = by_id[item_id].get("calendar_rules")
        if embedded is not None and _strip_propagated_eve(embedded) != _strip_propagated_eve(rules):
            misdated_ids.append(item_id)
            errors.append({
                "category": "rule_mismatch",
                "id": item_id,
                "message": f"Schedule rules for ID {item_id} differ from dataset calendar_rules",
            })
        ew = by_id[item_id].get("execution_window")
        if isinstance(ew, dict) and ew.get("recurrence") in ("annual", "monthly"):
            ew_is_eve = ew.get("is_eve") is True
            ew_include_eve = ew.get("include_eve") is True
            for rule in rules:
                if ew_is_eve and rule.get("is_eve") is not True:
                    errors.append({
                        "category": "eve_flag_mismatch",
                        "id": item_id,
                        "message": f"Schedule rule for ID {item_id} must propagate is_eve=true from execution_window",
                    })
                    break
                if ew_include_eve and rule.get("include_eve") is not True:
                    errors.append({
                        "category": "eve_flag_mismatch",
                        "id": item_id,
                        "message": f"Schedule rule for ID {item_id} must propagate include_eve=true from execution_window",
                    })
                    break

    return {
        "ok": len(errors) == 0,
        "error_count": len(errors),
        "summary": {
            "total_dataset_entries": len(dataset),
            "calendar_scoped_entries": len(calendar_ids),
            "schedule_entries": len(schedule),
            "matched_entries": len(matched_ids),
            "orphaned_entries": len(orphaned_ids),
            "misdated_entries": len(misdated_ids),
            "missing_ids": len(missing_ids),
        },
        "errors": errors,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate data/calendar_schedule.json")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET, help="Path to mafatih_full.json")
    parser.add_argument("--schedule", type=Path, default=DEFAULT_SCHEDULE, help="Path to calendar_schedule.json")
    parser.add_argument("--json", action="store_true", help="Output JSON report")
    args = parser.parse_args()

    report = validate(args.dataset, args.schedule)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        s = report.get("summary", {})
        if report["ok"]:
            print(
                f"OK: {s['schedule_entries']}/{s['calendar_scoped_entries']} calendar entries validated "
                f"(orphaned={s['orphaned_entries']}, misdated={s['misdated_entries']}, missing={s['missing_ids']})."
            )
        else:
            print(f"FAIL: {report['error_count']} error(s) found:", file=sys.stderr)
            for err in report["errors"]:
                print(f"  - [{err['category']}] {err['message']}", file=sys.stderr)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
