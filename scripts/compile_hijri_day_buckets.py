#!/usr/bin/env python3
"""Compile data/mafatih_full.json into a static sunset-bucketed lookup artifact (data/hijri_day_buckets.json)."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_OUTPUT = ROOT / "data" / "hijri_day_buckets.json"

CALENDAR_RECURRENCES = {"annual", "monthly", "weekly"}


def _new_bucket() -> dict[str, list[int]]:
    return {"eve_after_sunset": [], "daytime": []}


def _add_to_bucket(bucket: dict[str, list[int]], item_id: int, *, in_eve: bool, in_day: bool) -> None:
    if in_eve and item_id not in bucket["eve_after_sunset"]:
        bucket["eve_after_sunset"].append(item_id)
    if in_day and item_id not in bucket["daytime"]:
        bucket["daytime"].append(item_id)


def _sort_key_tuple(key: str) -> tuple[int, ...]:
    return tuple(int(part) for part in key.split("-"))


def _sort_bucket_map(mapping: dict[str, dict[str, list[int]]]) -> dict[str, dict[str, list[int]]]:
    return {k: mapping[k] for k in sorted(mapping, key=_sort_key_tuple)}


def compile_hijri_day_buckets(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Deterministically compile sunset-bucketed calendar lookup tables from mafatih_full.json items."""
    hijri: dict[str, dict[str, list[int]]] = {}
    hijri_month: dict[str, dict[str, list[int]]] = {}
    hijri_last_day: dict[str, dict[str, list[int]]] = {}
    monthly_day: dict[str, dict[str, list[int]]] = {}
    monthly_last_day: dict[str, list[int]] = _new_bucket()
    weekday: dict[str, dict[str, list[int]]] = {}
    hijri_month_weekday: dict[str, dict[str, list[int]]] = {}
    hijri_month_weekday_occ: dict[str, dict[str, list[int]]] = {}
    solar_date: dict[str, dict[str, list[int]]] = {}
    solar_month: dict[str, dict[str, list[int]]] = {}

    # Preserve catalog order with complete practices before pending_text practices
    indexed = [
        (0 if it.get("content_status") == "complete" else 1, idx, it)
        for idx, it in enumerate(items)
        if it.get("entry_kind") == "practice"
        and it.get("content_status") in ("complete", "pending_text")
    ]
    indexed.sort(key=lambda t: (t[0], t[1]))

    for _, _, item in indexed:
        ew = item.get("execution_window") or {}
        rules = item.get("calendar_rules") or []
        if ew.get("recurrence") not in CALENDAR_RECURRENCES and not rules:
            continue
        if not rules:
            continue

        item_id = int(item["id"])
        is_eve = ew.get("is_eve") is True
        include_eve = ew.get("include_eve") is True

        for rule in rules:
            rtype = rule.get("type")
            rule_is_eve = is_eve or (rule.get("is_eve") is True)
            rule_include_eve = include_eve or (rule.get("include_eve") is True)
            in_eve = rule_is_eve or rule_include_eve
            in_day = not rule_is_eve

            if rtype == "hijri_date":
                m = int(rule["month"])
                if isinstance(rule.get("days"), list):
                    days = [int(d) for d in rule["days"]]
                else:
                    days = list(range(int(rule["start_day"]), int(rule["end_day"]) + 1))
                for d in days:
                    key = f"{m}-{d}"
                    _add_to_bucket(hijri.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)

            elif rtype == "hijri_month":
                key = str(int(rule["month"]))
                _add_to_bucket(hijri_month.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)

            elif rtype == "hijri_last_day":
                key = str(int(rule["month"]))
                _add_to_bucket(hijri_last_day.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)

            elif rtype == "hijri_monthly":
                if isinstance(rule.get("days"), list):
                    for d in rule["days"]:
                        key = str(int(d))
                        _add_to_bucket(monthly_day.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)
                if rule.get("last_day") is True:
                    _add_to_bucket(monthly_last_day, item_id, in_eve=in_eve, in_day=in_day)

            elif rtype == "weekday":
                for dow in rule.get("days_of_week") or []:
                    key = str(int(dow))
                    _add_to_bucket(weekday.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)

            elif rtype == "hijri_month_weekday":
                m = int(rule["month"])
                dow = int(rule["day_of_week"])
                occ = rule.get("occurrence")
                if occ is not None:
                    key = f"{m}-{dow}-{int(occ)}"
                    _add_to_bucket(
                        hijri_month_weekday_occ.setdefault(key, _new_bucket()),
                        item_id,
                        in_eve=in_eve,
                        in_day=in_day,
                    )
                else:
                    key = f"{m}-{dow}"
                    _add_to_bucket(
                        hijri_month_weekday.setdefault(key, _new_bucket()),
                        item_id,
                        in_eve=in_eve,
                        in_day=in_day,
                    )

            elif rtype == "solar_date":
                sm = int(rule["month"])
                sd = rule.get("day")
                if sd is not None:
                    key = f"{sm}-{int(sd)}"
                    _add_to_bucket(solar_date.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)
                else:
                    key = str(sm)
                    _add_to_bucket(solar_month.setdefault(key, _new_bucket()), item_id, in_eve=in_eve, in_day=in_day)

            else:
                raise ValueError(f"Unsupported calendar_rule type {rtype!r} on item id={item_id}")

    return {
        "version": 1,
        "hijri": _sort_bucket_map(hijri),
        "hijri_month": _sort_bucket_map(hijri_month),
        "hijri_last_day": _sort_bucket_map(hijri_last_day),
        "monthly_day": _sort_bucket_map(monthly_day),
        "monthly_last_day": monthly_last_day,
        "weekday": _sort_bucket_map(weekday),
        "hijri_month_weekday": _sort_bucket_map(hijri_month_weekday),
        "hijri_month_weekday_occ": _sort_bucket_map(hijri_month_weekday_occ),
        "solar_date": _sort_bucket_map(solar_date),
        "solar_month": _sort_bucket_map(solar_month),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Compile data/hijri_day_buckets.json from data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT, help="Path to hijri_day_buckets.json")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))
    compiled = compile_hijri_day_buckets(items)
    payload = json.dumps(compiled, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    args.output.write_bytes(payload)
    print(f"Generated {args.output}: {len(payload):,} bytes raw")
    return 0


if __name__ == "__main__":
    sys.exit(main())
