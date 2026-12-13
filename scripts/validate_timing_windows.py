#!/usr/bin/env python3
"""Build-time integrity and schema validator for data/timing_windows.json sidecar registry."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_TIMING = ROOT / "data" / "timing_windows.json"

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

        rec = ew.get("recurrence")
        if rec not in VALID_RECURRENCES:
            add_error(
                "invalid_recurrence",
                item_id,
                f"Invalid recurrence {rec!r}; expected one of {sorted(VALID_RECURRENCES)}",
            )
            continue
        recurrence_counts[rec] += 1

        # Idiomatic Arabic label_ar
        label = ew.get("label_ar")
        if not isinstance(label, str) or not label.strip():
            add_error("invalid_label_ar", item_id, "label_ar must be a non-empty Arabic string")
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

        # Anchors & offsets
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

        # Optional multi-window `windows` array
        has_valid_windows = False
        if "windows" in ew:
            wins = ew["windows"]
            if not isinstance(wins, list) or len(wins) == 0:
                add_error("invalid_windows", item_id, "windows must be a non-empty array")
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

        # prayer_triggers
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

        # Recurrence-specific required fields
        if rec == "daily":
            if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
                add_error(
                    "unhandled_daily_window",
                    item_id,
                    "Daily entry must define start_anchor/end_anchor, windows, or prayer_triggers",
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
                    "Weekly entry must define start_anchor/end_anchor, windows, or prayer_triggers",
                )

        elif rec == "monthly":
            if not validate_date_spec(ew, item_id, "timing_window", add_error):
                add_error("missing_monthly_date", item_id, "Monthly entry must define hijri_day/hijri_days/hijri_last_day")

        elif rec == "annual":
            if "dates" in ew:
                dates = ew["dates"]
                if not isinstance(dates, list) or len(dates) == 0:
                    add_error("invalid_dates", item_id, "Annual dates must be a non-empty array")
                else:
                    for idx, spec in enumerate(dates):
                        if not isinstance(spec, dict) or not validate_date_spec(
                            spec, item_id, f"timing_window.dates[{idx}]", add_error
                        ):
                            add_error("invalid_dates", item_id, f"dates[{idx}] missing valid Hijri or solar date fields")
            else:
                if not validate_date_spec(ew, item_id, "timing_window", add_error):
                    add_error("missing_annual_date", item_id, "Annual entry must define Hijri or solar date fields")
                if "weekdays" in ew:
                    weekdays = ew["weekdays"]
                    if not isinstance(weekdays, list) or len(weekdays) == 0:
                        add_error("invalid_weekdays", item_id, "Annual weekdays must be non-empty")
                    else:
                        for dow in weekdays:
                            if not isinstance(dow, int) or isinstance(dow, bool) or not (0 <= dow <= 6):
                                add_error("invalid_weekdays", item_id, f"Invalid weekday {dow!r}")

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
        if rec_394.get("recurrence") != "weekly" or 5 not in (rec_394.get("weekdays") or []):
            add_error("override_mismatch", 394, "ID 394 must be overridden as weekly Friday (weekdays includes 5)")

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
                f"OK: timing_windows.json validated with 1-to-1 parity across {summary['total_entries']} entries "
                f"(daily={rc['daily']}, weekly={rc['weekly']}, monthly={rc['monthly']}, "
                f"annual={rc['annual']}, anytime={rc['anytime']}, prayer_triggered={summary['prayer_triggered_count']})"
            )
        else:
            print(f"FAIL: {len(errors)} timing_windows error(s) found:")
            for err in errors[:50]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
