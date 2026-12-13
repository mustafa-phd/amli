#!/usr/bin/env python3
"""Unified schema, parity, and scheduling validator for worship timing windows."""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"
DEFAULT_TIMING = ROOT / "data" / "timing_windows.json"

VALID_RECURRENCES = {"daily", "weekly", "monthly", "annual", "anytime"}
VALID_PHASES = {"night", "day", "both"}
VALID_WINDOW_PHASES = {"night", "day"}
VALID_ANCHORS = {
    "fajr", "sunrise", "dhuhr", "asr", "sunset",
    "maghrib", "isha", "midnight", "last_third", "next_fajr", "day_hour",
}
VALID_PRAYER_TRIGGERS = {"fajr", "dhuhr", "asr", "maghrib", "isha"}
VALID_TRIGGER_POSITIONS = {"before", "after"}
VALID_EVE_START_ANCHORS = {"sunset", "last_third"}

PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")
LATIN_CHARS_RE = re.compile(r"[A-Za-z]")
ARABIC_LETTER_RE = re.compile(r"[\u0621-\u064A]")
PERSIAN_WORDS = {
    "نماز", "آب", "نزد", "بيمارى", "بيماري", "مريضى", "مريضي",
    "بجهت", "نيز", "فرموده", "بخوان", "سيزدهم", "دوّم", "سوّم", "خانه", "شب",
}


def validate_date_spec(
    spec: dict[str, Any],
    item_id: Any,
    prefix: str,
    add_error: Callable[[str, Any, str], None],
) -> bool:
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


def validate_window_record(
    ew: dict[str, Any],
    item_id: Any,
    add_error: Callable[[str, Any, str], None],
    *,
    date_prefix: str = "execution_window",
    field_prefix: str = "",
    unhandled_suffix: str = "",
) -> tuple[str | None, bool]:
    """Validate a single execution/timing window record.

    Returns ``(recurrence, has_prayer_triggers)`` where ``recurrence`` is ``None``
    when the record's recurrence is invalid (skipping further per-record checks).
    """
    # 1. Recurrence
    rec = ew.get("recurrence")
    if rec not in VALID_RECURRENCES:
        add_error(
            "invalid_recurrence",
            item_id,
            f"Invalid recurrence {rec!r}; expected one of {sorted(VALID_RECURRENCES)}",
        )
        return None, False

    # 2. Arabic label_ar
    label = ew.get("label_ar")
    if not isinstance(label, str) or not label.strip():
        add_error("invalid_label_ar", item_id, f"{field_prefix}label_ar must be a non-empty Arabic string")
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

    # 2b. Optional/weekly phase validation
    phase = ew.get("phase")
    if phase is not None and phase not in VALID_PHASES:
        add_error(
            "invalid_phase",
            item_id,
            f"Invalid {field_prefix}phase {phase!r}; expected one of {sorted(VALID_PHASES)}",
        )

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
            add_error("invalid_windows", item_id, f"{field_prefix}windows must be a non-empty array")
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
                w_phase = w.get("phase")
                if w_phase is not None and w_phase not in VALID_WINDOW_PHASES:
                    add_error(
                        "invalid_window_phase",
                        item_id,
                        f"Invalid windows[{w_idx}].phase {w_phase!r}; expected one of {sorted(VALID_WINDOW_PHASES)}",
                    )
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
        pos = ew.get("trigger_position", "after")
        if pos not in VALID_TRIGGER_POSITIONS:
            add_error("invalid_trigger_position", item_id, f"Invalid trigger_position {pos!r}")

    # 4b. Optional include_eve boolean check & nocturnal eve-anchor validation
    if "is_eve" in ew and not isinstance(ew.get("is_eve"), bool):
        add_error("invalid_is_eve", item_id, f"{field_prefix}is_eve must be a boolean")
    if "include_eve" in ew and not isinstance(ew.get("include_eve"), bool):
        add_error("invalid_include_eve", item_id, f"{field_prefix}include_eve must be a boolean")
    if ew.get("is_eve") is True and start_anchor not in VALID_EVE_START_ANCHORS:
        add_error(
            "invalid_eve_anchor",
            item_id,
            f"Eve entry (is_eve=true) must start at one of {sorted(VALID_EVE_START_ANCHORS)}, got {start_anchor!r}",
        )

    # 5. Recurrence-specific required fields
    if rec == "daily":
        if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
            add_error(
                "unhandled_daily_window",
                item_id,
                f"Daily entry must define start_anchor/end_anchor, windows, or prayer_triggers{unhandled_suffix}",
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
        if phase is None:
            add_error("missing_phase", item_id, "Weekly entry must define phase ('night', 'day', or 'both')")
        elif phase in VALID_PHASES:
            expected_phase = "night" if ew.get("is_eve") is True else ("both" if ew.get("include_eve") is True else "day")
            if phase != expected_phase:
                add_error(
                    "phase_mismatch",
                    item_id,
                    f"Weekly entry phase {phase!r} conflicts with is_eve={ew.get('is_eve')!r}, include_eve={ew.get('include_eve')!r} (expected {expected_phase!r})",
                )
            if phase == "both":
                win_phases = {
                    w.get("phase")
                    for w in (ew.get("windows") or [])
                    if isinstance(w, dict) and w.get("phase") in VALID_WINDOW_PHASES
                }
                if win_phases != {"night", "day"}:
                    add_error(
                        "missing_dual_phase_windows",
                        item_id,
                        "Weekly phase='both' entry must define both 'night' and 'day' entries in windows[]",
                    )
        if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
            add_error(
                "unhandled_weekly_window",
                item_id,
                f"Weekly entry must define start_anchor/end_anchor, windows, or prayer_triggers{unhandled_suffix}",
            )

    elif rec == "monthly":
        if not validate_date_spec(ew, item_id, date_prefix, add_error):
            add_error("missing_monthly_date", item_id, "Monthly entry must define hijri_day/hijri_days/hijri_last_day")
        if not isinstance(ew.get("is_eve"), bool):
            add_error("missing_is_eve", item_id, "Monthly entry must define boolean is_eve")
        if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
            add_error(
                "unhandled_monthly_window",
                item_id,
                f"Monthly entry must define start_anchor/end_anchor, windows, or prayer_triggers{unhandled_suffix}",
            )

    elif rec == "annual":
        if "dates" in ew:
            dates = ew["dates"]
            if not isinstance(dates, list) or len(dates) == 0:
                add_error("invalid_dates", item_id, "Annual dates must be a non-empty array")
            else:
                for idx, spec in enumerate(dates):
                    if not isinstance(spec, dict) or not validate_date_spec(
                        spec, item_id, f"{date_prefix}.dates[{idx}]", add_error
                    ):
                        add_error("invalid_dates", item_id, f"dates[{idx}] missing valid Hijri or solar date fields")
        else:
            if not validate_date_spec(ew, item_id, date_prefix, add_error):
                add_error("missing_annual_date", item_id, "Annual entry must define Hijri or solar date fields")
            if "weekdays" in ew:
                weekdays = ew["weekdays"]
                if not isinstance(weekdays, list) or len(weekdays) == 0:
                    add_error("invalid_weekdays", item_id, "Annual weekdays must be non-empty")
                else:
                    for dow in weekdays:
                        if not isinstance(dow, int) or isinstance(dow, bool) or not (0 <= dow <= 6):
                            add_error("invalid_weekdays", item_id, f"Invalid weekday {dow!r}")
        if not isinstance(ew.get("is_eve"), bool):
            add_error("missing_is_eve", item_id, "Annual entry must define boolean is_eve")
        if not has_prayer_triggers and not has_valid_windows and (start_anchor is None or end_anchor is None):
            add_error(
                "unhandled_annual_window",
                item_id,
                f"Annual entry must define start_anchor/end_anchor, windows, or prayer_triggers{unhandled_suffix}",
            )

    return rec, has_prayer_triggers


def validate_execution_windows(
    items: list[dict[str, Any]],
    index_items: list[dict[str, Any]] | None = None,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Validate inline `execution_window` objects across mafatih_full.json (with optional index sync)."""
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

    # Index sync check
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


def validate_timing_windows(
    items: list[dict[str, Any]],
    timing_map: Any,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Validate sidecar data/timing_windows.json parity, schema, and misfiled-entry overrides."""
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


def emit_validation_report(
    errors: list[dict[str, Any]],
    summary: dict[str, Any],
    *,
    as_json: bool,
    ok_header: str,
    fail_label: str,
    max_text_errors: int = 50,
) -> int:
    """Emit JSON or human-readable CLI validation output and return exit code (0/1)."""
    if as_json:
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
                f"{ok_header} "
                f"(daily={rc['daily']}, weekly={rc['weekly']}, monthly={rc['monthly']}, "
                f"annual={rc['annual']}, anytime={rc['anytime']}, prayer_triggered={summary['prayer_triggered_count']})"
            )
        else:
            print(f"FAIL: {len(errors)} {fail_label} error(s) found:")
            for err in errors[:max_text_errors]:
                prefix = f"id={err['id']}" if err["id"] is not None else "global"
                print(f"  [{err['category']}] {prefix}: {err['message']}")
            if len(errors) > max_text_errors:
                print(f"  ... and {len(errors) - max_text_errors} more")

    return 0 if not errors else 1


def _build_parser(fixed_mode: str | None = None) -> argparse.ArgumentParser:
    if fixed_mode == "execution":
        parser = argparse.ArgumentParser(
            description="Validate execution_window schema across data/mafatih_full.json."
        )
        parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
        parser.add_argument("--check-split", action="store_true", help="Also verify mafatih_index.json sync")
        parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
        parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
        return parser

    if fixed_mode == "timing":
        parser = argparse.ArgumentParser(
            description="Validate data/timing_windows.json parity and schema."
        )
        parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
        parser.add_argument("--timing", type=Path, default=DEFAULT_TIMING, help="Path to timing_windows.json")
        parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
        return parser

    parser = argparse.ArgumentParser(
        description="Unified validator for inline execution_window and sidecar timing_windows.json."
    )
    parser.add_argument(
        "--mode",
        choices=("execution", "timing"),
        required=True,
        help="Validation mode: 'execution' for inline execution_window, 'timing' for sidecar timing_windows.json",
    )
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument(
        "--check-split",
        action="store_true",
        help="Also verify mafatih_index.json sync (execution mode only)",
    )
    parser.add_argument(
        "--index",
        type=Path,
        default=None,
        help="Path to mafatih_index.json (execution mode only)",
    )
    parser.add_argument(
        "--timing",
        type=Path,
        default=None,
        help="Path to timing_windows.json (timing mode only)",
    )
    parser.add_argument("--json", action="store_true", help="Output machine-readable JSON report")
    return parser


def main(argv: list[str] | None = None, *, fixed_mode: str | None = None) -> int:
    parser = _build_parser(fixed_mode)
    args = parser.parse_args(argv)
    mode = fixed_mode if fixed_mode is not None else args.mode

    if fixed_mode is None:
        if mode == "execution" and args.timing is not None:
            parser.error("--timing is only valid with --mode timing")
        if mode == "timing":
            if args.check_split:
                parser.error("--check-split is only valid with --mode execution")
            if args.index is not None:
                parser.error("--index is only valid with --mode execution")

    items = json.loads(args.data.read_text(encoding="utf-8"))

    if mode == "execution":
        index_path = args.index if args.index is not None else DEFAULT_INDEX
        index_items = json.loads(index_path.read_text(encoding="utf-8")) if args.check_split else None
        errors, summary = validate_execution_windows(items, index_items=index_items)
        return emit_validation_report(
            errors,
            summary,
            as_json=args.json,
            ok_header=f"OK: execution_window validated across {summary['total']} entries",
            fail_label="execution_window",
        )

    timing_path = args.timing if args.timing is not None else DEFAULT_TIMING
    timing_map = json.loads(timing_path.read_text(encoding="utf-8"))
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
