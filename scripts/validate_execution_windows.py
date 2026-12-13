#!/usr/bin/env python3
"""Automated schema and scheduling validator for `execution_window` in data/mafatih_full.json."""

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

VALID_RECURRENCES = {"daily", "weekly", "monthly", "annual", "anytime"}
VALID_ANCHORS = {
    "fajr", "sunrise", "dhuhr", "asr", "sunset",
    "maghrib", "isha", "midnight", "last_third", "next_fajr", "day_hour",
}
VALID_PRAYER_TRIGGERS = {"fajr", "dhuhr", "asr", "maghrib", "isha"}
VALID_TRIGGER_POSITIONS = {"before", "after"}

PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")
PERSIAN_WORDS = {
    "نماز", "آب", "نزد", "بيمارى", "بيماري", "مريضى", "مريضي",
    "بجهت", "نيز", "فرموده", "بخوان", "سيزدهم", "دوّم", "سوّم", "خانه", "شب",
}


def validate_date_spec(spec: dict[str, Any], item_id: Any, prefix: str, add_error) -> bool:
    """Validate a single calendar date spec (Hijri or solar). Returns True if it specifies a date rule."""
    has_rule = False
    if "hijri_month" in spec:
        m = spec["hijri_month"]
        if not isinstance(m, int) or isinstance(m, bool) or not (1 <= m <= 12):
            add_error("invalid_hijri_month", item_id, f"{prefix}.hijri_month must be 1..12, got {m!r}")
        else:
            has_rule = True

    if "hijri_day" in spec:
        d = spec["hijri_day"]
        if not isinstance(d, int) or isinstance(d, bool) or not (1 <= d <= 30):
            add_error("invalid_hijri_day", item_id, f"{prefix}.hijri_day must be 1..30, got {d!r}")
        else:
            has_rule = True

    if "hijri_days" in spec:
        days = spec["hijri_days"]
        if not isinstance(days, list) or len(days) == 0:
            add_error("invalid_hijri_days", item_id, f"{prefix}.hijri_days must be a non-empty list")
        else:
            for d in days:
                if not isinstance(d, int) or isinstance(d, bool) or not (1 <= d <= 30):
                    add_error("invalid_hijri_day", item_id, f"{prefix}.hijri_days contains invalid day {d!r}")
            has_rule = True

    if "hijri_day_range" in spec:
        rng = spec["hijri_day_range"]
        if not isinstance(rng, dict):
            add_error("invalid_hijri_day_range", item_id, f"{prefix}.hijri_day_range must be an object")
        else:
            s, e = rng.get("start"), rng.get("end")
            if (
                not isinstance(s, int) or isinstance(s, bool)
                or not isinstance(e, int) or isinstance(e, bool)
                or not (1 <= s <= e <= 30)
            ):
                add_error("invalid_hijri_day_range", item_id, f"{prefix}.hijri_day_range invalid: {rng!r}")
            else:
                has_rule = True

    if "hijri_last_day" in spec:
        if spec["hijri_last_day"] is not True:
            add_error("invalid_hijri_last_day", item_id, f"{prefix}.hijri_last_day must be true")
        else:
            has_rule = True

    if "all_month" in spec:
        if spec["all_month"] is not True:
            add_error("invalid_all_month", item_id, f"{prefix}.all_month must be true")
        else:
            has_rule = True

    if "solar_month" in spec:
        sm = spec["solar_month"]
        if not isinstance(sm, int) or isinstance(sm, bool) or not (1 <= sm <= 12):
            add_error("invalid_solar_month", item_id, f"{prefix}.solar_month must be 1..12, got {sm!r}")
        else:
            has_rule = True

    if "solar_day" in spec:
        sd = spec["solar_day"]
        if not isinstance(sd, int) or isinstance(sd, bool) or not (1 <= sd <= 31):
            add_error("invalid_solar_day", item_id, f"{prefix}.solar_day must be 1..31, got {sd!r}")

    if "weekday_occurrence" in spec:
        occ = spec["weekday_occurrence"]
        if not isinstance(occ, int) or isinstance(occ, bool) or not (1 <= occ <= 5):
            add_error("invalid_weekday_occurrence", item_id, f"{prefix}.weekday_occurrence must be 1..5, got {occ!r}")

    return has_rule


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

        # 1. Recurrence
        rec = ew.get("recurrence")
        if rec not in VALID_RECURRENCES:
            add_error(
                "invalid_recurrence",
                item_id,
                f"Invalid recurrence {rec!r}; expected one of {sorted(VALID_RECURRENCES)}",
            )
            continue
        recurrence_counts[rec] += 1

        # 2. Arabic label_ar
        label = ew.get("label_ar")
        if not isinstance(label, str) or not label.strip():
            add_error("invalid_label_ar", item_id, "execution_window.label_ar must be a non-empty Arabic string")
        else:
            if PERSIAN_CHARS_RE.search(label):
                add_error("persian_label_ar", item_id, f"Persian character in label_ar: {label!r}")
            if LATIN_CHARS_RE.search(label):
                add_error("latin_label_ar", item_id, f"Latin character in label_ar: {label!r}")
            if not ARABIC_LETTER_RE.search(label):
                add_error("non_arabic_label_ar", item_id, f"label_ar must contain Arabic letters: {label!r}")
            for w in re.findall(r"[\u0621-\u064A]+", label):
                if w in PERSIAN_WORDS:
                    add_error("persian_label_ar", item_id, f"Persian word {w!r} in label_ar: {label!r}")

        # 3. Anchors & offsets (if present)
        start_anchor = ew.get("start_anchor")
        end_anchor = ew.get("end_anchor")
        if start_anchor is not None and start_anchor not in VALID_ANCHORS:
            add_error("invalid_anchor", item_id, f"Invalid start_anchor {start_anchor!r}")
        if end_anchor is not None and end_anchor not in VALID_ANCHORS:
            add_error("invalid_anchor", item_id, f"Invalid end_anchor {end_anchor!r}")
        if (start_anchor is None) != (end_anchor is None):
            add_error("incomplete_anchors", item_id, "start_anchor and end_anchor must be specified together")

        if start_anchor == "day_hour" or end_anchor == "day_hour":
            dh = ew.get("day_hour")
            if not isinstance(dh, int) or isinstance(dh, bool) or not (1 <= dh <= 12):
                add_error("invalid_day_hour", item_id, f"day_hour must be integer 1..12, got {dh!r}")

        for off_field in ("start_offset_mins", "end_offset_mins"):
            if off_field in ew:
                off = ew[off_field]
                if not isinstance(off, int) or isinstance(off, bool) or not (-720 <= off <= 720):
                    add_error("invalid_offset", item_id, f"{off_field} must be integer -720..720, got {off!r}")

        # 3b. Optional multi-window `windows` array
        has_valid_windows = False
        if "windows" in ew:
            wins = ew["windows"]
            if not isinstance(wins, list) or len(wins) == 0:
                add_error("invalid_windows", item_id, "execution_window.windows must be a non-empty array")
            else:
                all_wins_ok = True
                for w_idx, w in enumerate(wins):
                    if not isinstance(w, dict):
                        add_error("invalid_windows", item_id, f"windows[{w_idx}] must be an object")
                        all_wins_ok = False
                        continue
                    ws = w.get("start_anchor")
                    we = w.get("end_anchor")
                    if ws is None or we is None:
                        add_error("incomplete_anchors", item_id, f"windows[{w_idx}] must specify both start_anchor and end_anchor")
                        all_wins_ok = False
                    else:
                        if ws not in VALID_ANCHORS:
                            add_error("invalid_anchor", item_id, f"Invalid windows[{w_idx}].start_anchor {ws!r}")
                            all_wins_ok = False
                        if we not in VALID_ANCHORS:
                            add_error("invalid_anchor", item_id, f"Invalid windows[{w_idx}].end_anchor {we!r}")
                            all_wins_ok = False
                        if ws == "day_hour" or we == "day_hour":
                            dh = w.get("day_hour")
                            if not isinstance(dh, int) or isinstance(dh, bool) or not (1 <= dh <= 12):
                                add_error("invalid_day_hour", item_id, f"windows[{w_idx}].day_hour must be integer 1..12, got {dh!r}")
                                all_wins_ok = False
                    for off_field in ("start_offset_mins", "end_offset_mins"):
                        if off_field in w:
                            off = w[off_field]
                            if not isinstance(off, int) or isinstance(off, bool) or not (-720 <= off <= 720):
                                add_error("invalid_offset", item_id, f"windows[{w_idx}].{off_field} must be integer -720..720, got {off!r}")
                                all_wins_ok = False
                if all_wins_ok:
                    has_valid_windows = True

        # 4. prayer_triggers (if present)
        has_prayer_triggers = False
        if "prayer_triggers" in ew:
            triggers = ew["prayer_triggers"]
            if not isinstance(triggers, list) or len(triggers) == 0:
                add_error("invalid_prayer_triggers", item_id, "prayer_triggers must be a non-empty array")
            else:
                invalid_t = [t for t in triggers if t not in VALID_PRAYER_TRIGGERS]
                if invalid_t:
                    add_error("invalid_prayer_triggers", item_id, f"Unknown prayer_triggers: {invalid_t!r}")
                else:
                    has_prayer_triggers = True
                    prayer_triggered_count += 1
            pos = ew.get("trigger_position", "after")
            if pos not in VALID_TRIGGER_POSITIONS:
                add_error("invalid_trigger_position", item_id, f"Invalid trigger_position {pos!r}")

        # 5. Recurrence-specific required fields (zero unhandled fallback cases)
        if rec == "daily":
            if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
                add_error(
                    "unhandled_daily_window",
                    item_id,
                    "Daily entry must define start_anchor/end_anchor, windows, or prayer_triggers (no fallback allowed)",
                )

        elif rec == "weekly":
            weekdays = ew.get("weekdays")
            if not isinstance(weekdays, list) or len(weekdays) == 0:
                add_error("invalid_weekdays", item_id, "Weekly entry must define non-empty weekdays array (0..6)")
            else:
                for dow in weekdays:
                    if not isinstance(dow, int) or isinstance(dow, bool) or not (0 <= dow <= 6):
                        add_error("invalid_weekdays", item_id, f"Invalid weekday {dow!r}; expected 0..6")
            if not isinstance(ew.get("is_eve"), bool):
                add_error("missing_is_eve", item_id, "Weekly entry must define boolean is_eve")
            if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
                add_error(
                    "unhandled_weekly_window",
                    item_id,
                    "Weekly entry must define start_anchor/end_anchor, windows, or prayer_triggers (no fallback allowed)",
                )

        elif rec == "monthly":
            if not validate_date_spec(ew, item_id, "execution_window", add_error):
                add_error("missing_monthly_date", item_id, "Monthly entry must define hijri_day/hijri_days/hijri_last_day")

        elif rec == "annual":
            if "dates" in ew:
                dates = ew["dates"]
                if not isinstance(dates, list) or len(dates) == 0:
                    add_error("invalid_dates", item_id, "Annual dates must be a non-empty array")
                else:
                    for idx, spec in enumerate(dates):
                        if not isinstance(spec, dict) or not validate_date_spec(
                            spec, item_id, f"execution_window.dates[{idx}]", add_error
                        ):
                            add_error("invalid_dates", item_id, f"dates[{idx}] missing valid Hijri or solar date fields")
            else:
                if not validate_date_spec(ew, item_id, "execution_window", add_error):
                    add_error("missing_annual_date", item_id, "Annual entry must define Hijri or solar date fields")
                if "weekdays" in ew:
                    weekdays = ew["weekdays"]
                    if not isinstance(weekdays, list) or len(weekdays) == 0:
                        add_error("invalid_weekdays", item_id, "Annual weekdays must be non-empty")
                    else:
                        for dow in weekdays:
                            if not isinstance(dow, int) or isinstance(dow, bool) or not (0 <= dow <= 6):
                                add_error("invalid_weekdays", item_id, f"Invalid weekday {dow!r}")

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
            rc = summary["recurrence_counts"]
            print(
                f"OK: execution_window validated across {summary['total']} entries "
                f"(daily={rc['daily']}, weekly={rc['weekly']}, monthly={rc['monthly']}, "
                f"annual={rc['annual']}, anytime={rc['anytime']}, prayer_triggered={summary['prayer_triggered_count']})"
            )
        else:
            print(f"FAIL: {len(errors)} execution_window error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
