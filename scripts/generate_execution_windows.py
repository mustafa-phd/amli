#!/usr/bin/env python3
"""Deterministically populate structured `execution_window` metadata on all entries in data/mafatih_full.json."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_TIMING = ROOT / "data" / "timing_windows.json"
DEFAULT_SCHEDULE = ROOT / "data" / "calendar_schedule.json"
ANNUAL_AFTER_PRAYER_IDS = {131, 132, 133}

HIJRI_MONTHS = [
    "محرم", "صفر", "ربيع الأول", "ربيع الثاني",
    "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان",
    "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
]
DOW_NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
HOUR_NAMES = [
    "الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة",
    "السابعة", "الثامنة", "التاسعة", "العاشرة", "الحادية عشرة", "الثانية عشرة",
]
SOLAR_MONTHS = {
    3: "آذار",
    4: "نيسان",
}
ALL_PRAYERS = ["fajr", "dhuhr", "asr", "maghrib", "isha"]


def to_arabic_digits(n: int) -> str:
    return str(n).translate(str.maketrans("0123456789", "٠١٢٣٤٥٦٧٨٩"))


# Explicit overrides for the 14 misfiled undated entries (Requirement 2)
RECLASSIFIED_UNDATED: dict[int, dict[str, Any]] = {
    238: {
        "recurrence": "annual",
        "hijri_month": 7,
        "hijri_day": 27,
        "is_eve": False,
        "include_eve": True,
        "start_anchor": "fajr",
        "end_anchor": "sunset",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "label_ar": "سنوي • ليلة ويوم المبعث النبوي (٢٧ رجب)",
    },
    387: {
        "recurrence": "annual",
        "hijri_month": 9,
        "hijri_day": 23,
        "is_eve": True,
        "start_anchor": "sunset",
        "end_anchor": "next_fajr",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "label_ar": "سنوي • ليلة ٢٣ من شهر رمضان المبارك (ليلة القدر)",
    },
    388: {
        "recurrence": "annual",
        "hijri_month": 9,
        "hijri_day": 23,
        "is_eve": True,
        "start_anchor": "sunset",
        "end_anchor": "next_fajr",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "label_ar": "سنوي • ليلة ٢٣ من شهر رمضان المبارك (ليلة القدر)",
    },
    389: {
        "recurrence": "annual",
        "hijri_month": 9,
        "hijri_day": 23,
        "is_eve": True,
        "start_anchor": "sunset",
        "end_anchor": "next_fajr",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "label_ar": "سنوي • ليلة ٢٣ من شهر رمضان المبارك (ليلة القدر)",
    },
    391: {
        "recurrence": "daily",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "windows": [
            {"start_anchor": "fajr", "end_anchor": "sunrise", "start_offset_mins": 15, "end_offset_mins": 0},
            {"start_anchor": "sunset", "end_anchor": "maghrib", "start_offset_mins": -12, "end_offset_mins": 0},
        ],
        "label_ar": "يومي • في الصباح والمساء (ما بين الطلوعين وعند الغروب)",
    },
    392: {
        "recurrence": "daily",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "windows": [
            {"start_anchor": "fajr", "end_anchor": "sunrise", "start_offset_mins": 15, "end_offset_mins": 0},
            {"start_anchor": "sunset", "end_anchor": "maghrib", "start_offset_mins": -12, "end_offset_mins": 0},
        ],
        "label_ar": "يومي • في الصباح والمساء (ما بين الطلوعين وعند الغروب)",
    },
    393: {
        "recurrence": "daily",
        "start_anchor": "isha",
        "end_anchor": "midnight",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "label_ar": "يومي • كل ليلة بعد صلاة العشاء وقبل النوم",
    },
    394: {
        "recurrence": "weekly",
        "weekdays": [5],
        "phase": "both",
        "is_eve": False,
        "include_eve": True,
        "start_anchor": "fajr",
        "end_anchor": "sunset",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "windows": [
            {
                "phase": "night",
                "start_anchor": "sunset",
                "end_anchor": "next_fajr",
                "start_offset_mins": 0,
                "end_offset_mins": 0,
            },
            {
                "phase": "day",
                "start_anchor": "fajr",
                "end_anchor": "sunset",
                "start_offset_mins": 0,
                "end_offset_mins": 0,
            },
        ],
        "label_ar": "أسبوعي • ليلة الجمعة ويومها",
    },
    395: {
        "recurrence": "daily",
        "start_anchor": "isha",
        "end_anchor": "midnight",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "label_ar": "يومي • كل ليلة بعد صلاة العشاء وقبل النوم",
    },
    396: {
        "recurrence": "daily",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "windows": [
            {"start_anchor": "fajr", "end_anchor": "sunrise", "start_offset_mins": 15, "end_offset_mins": 0},
            {"start_anchor": "sunset", "end_anchor": "maghrib", "start_offset_mins": -12, "end_offset_mins": 0},
        ],
        "label_ar": "يومي • في الصباح والمساء (ما بين الطلوعين وعند الغروب)",
    },
    397: {
        "recurrence": "daily",
        "prayer_triggers": ALL_PRAYERS,
        "trigger_position": "after",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 10,
        "end_offset_mins": 0,
        "label_ar": "يومي • في الصلوات اليومية الفرائض والنوافل",
    },
    398: {
        "recurrence": "daily",
        "prayer_triggers": ALL_PRAYERS,
        "trigger_position": "after",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 10,
        "end_offset_mins": 0,
        "label_ar": "يومي • في الصلوات اليومية الفرائض والنوافل",
    },
    399: {
        "recurrence": "daily",
        "prayer_triggers": ALL_PRAYERS,
        "trigger_position": "after",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 10,
        "end_offset_mins": 0,
        "label_ar": "يومي • في الصلوات اليومية الفرائض والنوافل",
    },
    400: {
        "recurrence": "daily",
        "prayer_triggers": ALL_PRAYERS,
        "trigger_position": "after",
        "start_anchor": "fajr",
        "end_anchor": "sunrise",
        "start_offset_mins": 10,
        "end_offset_mins": 0,
        "label_ar": "يومي • في الصلوات اليومية الفرائض والنوافل",
    },
}

# Explicit daily entry classification
SHARED_AFTER_PRAYER_IDS = {3, 412, *range(413, 425), 574, 575}
SHARED_BEFORE_PRAYER_IDS = {408, 409, 410, 411, 571, 572}
FAJR_TAQIB_IDS = {8, 305, *range(425, 439)} - {427}
DAY_AND_NIGHT_IDS = {427}
DHUHR_TAQIB_IDS = {4, 439, 573}
ASR_TAQIB_IDS = {5, 440}
MAGHRIB_TAQIB_IDS = {6, 442}
ISHA_TAQIB_IDS = {7, 443}
PRE_FAJR_PREP_IDS = {405, 406, 407}
DAWN_START_IDS = {404, 446, 555}
MORNING_ONLY_IDS = {50, 306, 403, 549, 551, 553}
MORNING_EVENING_IDS = {447, 448, 552, 554, 556, 557}
SUNRISE_SUNSET_IDS = {9}
SUNSET_EVENING_IDS = {441, 550}
SLEEP_IDS = {444, 558, 559, 560, 675, 696}
NIGHT_TAHAJJUD_IDS = {364, 365, 445, 561, 562, 578}
DAY_HOUR_IDS = {449 + idx: idx + 1 for idx in range(12)}  # 449..460 -> hours 1..12 (includes 459 -> 11)
GENERAL_DAILY_IDS = {461, 462, 463, 464, 465, 466, 467, 468, 543}

# Weekly special-window IDs
FRIDAY_EVE_ONLY_IDS = {18, 51, 499}
FRIDAY_EVE_AND_DAY_IDS = {17}
FRIDAY_ZAWAL_IDS = {36}
FRIDAY_ASR_IDS = {37, 38, 53}
FRIDAY_MORNING_IDS = {304}


def build_daily_window(item: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])

    if item_id in DAY_HOUR_IDS:
        h = DAY_HOUR_IDS[item_id]
        return {
            "recurrence": "daily",
            "start_anchor": "day_hour",
            "end_anchor": "day_hour",
            "day_hour": h,
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": f"يومي • الساعة {HOUR_NAMES[h - 1]} من ساعات النهار",
        }

    if item_id in SHARED_AFTER_PRAYER_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ALL_PRAYERS,
            "trigger_position": "after",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": 10,
            "end_offset_mins": 0,
            "label_ar": "يومي • تعقيب يُؤتى به عقب كل صلاة مفروضة",
        }

    if item_id in SHARED_BEFORE_PRAYER_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ALL_PRAYERS,
            "trigger_position": "before",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": -5,
            "end_offset_mins": 0,
            "label_ar": "يومي • قبل كل صلاة مفروضة وعند القيام لها",
        }

    if item_id in FAJR_TAQIB_IDS:
        label = "يومي • بعد صلاة الصبح حتى طلوع الشمس"
        if item_id in (435, 436, 437, 438):
            label = "يومي • عقب صلاة الصبح وعقب كل صلاة مفروضة (سجدة الشكر)"
        return {
            "recurrence": "daily",
            "prayer_triggers": ["fajr"],
            "trigger_position": "after",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": 14,
            "end_offset_mins": 0,
            "label_ar": label,
        }

    if item_id in DHUHR_TAQIB_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ["dhuhr"],
            "trigger_position": "after",
            "start_anchor": "dhuhr",
            "end_anchor": "asr",
            "start_offset_mins": 12 if item_id != 573 else 0,
            "end_offset_mins": 0,
            "label_ar": "يومي • عند الزوال وبعد صلاة الظهر حتى وقت العصر",
        }

    if item_id in ASR_TAQIB_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ["asr"],
            "trigger_position": "after",
            "start_anchor": "asr",
            "end_anchor": "sunset",
            "start_offset_mins": 10,
            "end_offset_mins": 0,
            "label_ar": "يومي • بعد صلاة العصر حتى غروب الشمس",
        }

    if item_id in MAGHRIB_TAQIB_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ["maghrib"],
            "trigger_position": "after",
            "start_anchor": "maghrib",
            "end_anchor": "isha",
            "start_offset_mins": 10,
            "end_offset_mins": 0,
            "label_ar": "يومي • بعد صلاة المغرب حتى وقت العشاء",
        }

    if item_id in ISHA_TAQIB_IDS:
        return {
            "recurrence": "daily",
            "prayer_triggers": ["isha"],
            "trigger_position": "after",
            "start_anchor": "isha",
            "end_anchor": "midnight",
            "start_offset_mins": 10,
            "end_offset_mins": 0,
            "label_ar": "يومي • بعد صلاة العشاء حتى منتصف الليل",
        }

    if item_id in PRE_FAJR_PREP_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": -10,
            "end_offset_mins": 0,
            "label_ar": "يومي • عند الاستيقاظ والتهيؤ لصلاة الفجر وما بين الطلوعين",
        }

    if item_id in DAWN_START_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": "يومي • عند طلوع الفجر الصادق حتى شروق الشمس",
        }

    if item_id in MORNING_ONLY_IDS:
        label = (
            "يومي • بعد صلاة الصبح حتى طلوع الشمس (ما بين الطلوعين)"
            if item_id == 306
            else "يومي • في الصباح ما بين الفجر وطلوع الشمس"
        )
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": 14,
            "end_offset_mins": 0,
            "label_ar": label,
        }

    if item_id in DAY_AND_NIGHT_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunset",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "windows": [
                {"start_anchor": "fajr", "end_anchor": "sunset", "start_offset_mins": 0, "end_offset_mins": 0},
                {"start_anchor": "maghrib", "end_anchor": "next_fajr", "start_offset_mins": 0, "end_offset_mins": 0},
            ],
            "label_ar": "يومي • يُوزّع في الليل والنهار (من الفجر حتى الغروب ومن المغرب حتى الفجر)",
        }

    if item_id in MORNING_EVENING_IDS:
        if item_id == 552:
            return {
                "recurrence": "daily",
                "start_anchor": "fajr",
                "end_anchor": "sunrise",
                "start_offset_mins": 14,
                "end_offset_mins": 0,
                "windows": [
                    {"start_anchor": "fajr", "end_anchor": "sunrise", "start_offset_mins": 14, "end_offset_mins": 0},
                    {"start_anchor": "maghrib", "end_anchor": "isha", "start_offset_mins": 0, "end_offset_mins": 0},
                ],
                "label_ar": "يومي • في الصباح (ما بين الطلوعين) وعند صلاة المغرب",
            }
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunrise",
            "start_offset_mins": 14,
            "end_offset_mins": 0,
            "windows": [
                {"start_anchor": "fajr", "end_anchor": "sunrise", "start_offset_mins": 14, "end_offset_mins": 0},
                {"start_anchor": "sunset", "end_anchor": "maghrib", "start_offset_mins": -12, "end_offset_mins": 0},
            ],
            "label_ar": "يومي • في الصباح (ما بين الطلوعين) والمساء (عند الغروب)",
        }

    if item_id in SUNRISE_SUNSET_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "sunrise",
            "end_anchor": "sunrise",
            "start_offset_mins": 0,
            "end_offset_mins": 35,
            "label_ar": "يومي • عند طلوع الشمس وعند غروبها",
        }

    if item_id in SUNSET_EVENING_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "sunset",
            "end_anchor": "maghrib",
            "start_offset_mins": -12,
            "end_offset_mins": 0,
            "label_ar": "يومي • عند غروب الشمس ودخول المساء",
        }

    if item_id in SLEEP_IDS:
        return {
            "recurrence": "daily",
            "start_anchor": "midnight",
            "end_anchor": "midnight",
            "start_offset_mins": -25,
            "end_offset_mins": 0,
            "label_ar": "يومي • عند النوم قبل منتصف الليل",
        }

    if item_id in NIGHT_TAHAJJUD_IDS:
        label = (
            "يومي • في وقت صلاة الوتر وصلاة الليل (من منتصف الليل حتى الفجر)"
            if item_id == 364
            else "يومي • في جوف الليل ووقت صلاة الليل حتى طلوع الفجر"
        )
        return {
            "recurrence": "daily",
            "start_anchor": "midnight",
            "end_anchor": "next_fajr",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": label,
        }

    if item_id in GENERAL_DAILY_IDS:
        if item_id == 461:
            return {
                "recurrence": "daily",
                "start_anchor": "sunrise",
                "end_anchor": "sunset",
                "start_offset_mins": 0,
                "end_offset_mins": 0,
                "windows": [
                    {"start_anchor": "sunrise", "end_anchor": "sunset", "start_offset_mins": 0, "end_offset_mins": 0},
                    {"start_anchor": "maghrib", "end_anchor": "next_fajr", "start_offset_mins": 0, "end_offset_mins": 0},
                ],
                "label_ar": "يومي • في ثلاث ساعات من الليل وثلاث ساعات من النهار",
            }
        return {
            "recurrence": "daily",
            "start_anchor": "fajr",
            "end_anchor": "sunset",
            "start_offset_mins": 20,
            "end_offset_mins": 0,
            "label_ar": "يومي • يُقرأ في أي وقت من اليوم (من الفجر حتى الغروب)",
        }

    raise ValueError(f"Unhandled daily entry id={item_id}: {item.get('title')!r}")


def build_weekly_window(item: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])
    rules = item.get("calendar_rules") or []
    weekdays: list[int] = []
    for r in rules:
        if r.get("type") == "weekday":
            for d in r.get("days_of_week", []):
                if d not in weekdays:
                    weekdays.append(d)
    if not weekdays:
        raise ValueError(f"Weekly item id={item_id} has no weekdays in calendar_rules")

    if item_id in FRIDAY_EVE_ONLY_IDS:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "night",
            "is_eve": True,
            "start_anchor": "sunset",
            "end_anchor": "next_fajr",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": "أسبوعي • ليلة الجمعة (من غروب شمس الخميس حتى الفجر)",
        }

    if item_id in FRIDAY_EVE_AND_DAY_IDS:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "both",
            "is_eve": False,
            "include_eve": True,
            "start_anchor": "fajr",
            "end_anchor": "sunset",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "windows": [
                {
                    "phase": "night",
                    "start_anchor": "sunset",
                    "end_anchor": "next_fajr",
                    "start_offset_mins": 0,
                    "end_offset_mins": 0,
                },
                {
                    "phase": "day",
                    "start_anchor": "fajr",
                    "end_anchor": "sunset",
                    "start_offset_mins": 0,
                    "end_offset_mins": 0,
                },
            ],
            "label_ar": "أسبوعي • ليلة الجمعة ويومها",
        }

    if item_id in FRIDAY_ZAWAL_IDS:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "day",
            "is_eve": False,
            "start_anchor": "dhuhr",
            "end_anchor": "dhuhr",
            "start_offset_mins": -5,
            "end_offset_mins": 20,
            "label_ar": "أسبوعي • يوم الجمعة عند زوال الشمس",
        }

    if item_id in FRIDAY_ASR_IDS:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "day",
            "is_eve": False,
            "start_anchor": "asr",
            "end_anchor": "sunset",
            "start_offset_mins": 10,
            "end_offset_mins": 0,
            "label_ar": "أسبوعي • عصر يوم الجمعة حتى غروب الشمس",
        }

    if item_id in FRIDAY_MORNING_IDS:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "day",
            "is_eve": False,
            "start_anchor": "sunrise",
            "end_anchor": "dhuhr",
            "start_offset_mins": 15,
            "end_offset_mins": 0,
            "label_ar": "أسبوعي • صباح يوم الجمعة بعد طلوع الشمس حتى الظهر",
        }

    if len(weekdays) == 7:
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "day",
            "is_eve": False,
            "start_anchor": "sunrise",
            "end_anchor": "sunset",
            "start_offset_mins": 15,
            "end_offset_mins": 0,
            "label_ar": "أسبوعي • لكل يوم من أيام الأسبوع السبعة (من طلوع الشمس حتى الغروب)",
        }

    if len(weekdays) == 1:
        day_name = DOW_NAMES[weekdays[0]]
        return {
            "recurrence": "weekly",
            "weekdays": weekdays,
            "phase": "day",
            "is_eve": False,
            "start_anchor": "sunrise",
            "end_anchor": "sunset",
            "start_offset_mins": 15,
            "end_offset_mins": 0,
            "label_ar": f"أسبوعي • يوم {day_name} (من طلوع الشمس حتى الغروب)",
        }

    day_names = " و".join(DOW_NAMES[d] for d in weekdays)
    return {
        "recurrence": "weekly",
        "weekdays": weekdays,
        "phase": "day",
        "is_eve": False,
        "start_anchor": "sunrise",
        "end_anchor": "sunset",
        "start_offset_mins": 15,
        "end_offset_mins": 0,
        "label_ar": f"أسبوعي • أيام {day_names} (من طلوع الشمس حتى الغروب)",
    }


def build_monthly_window(item: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])
    if item_id == 208:
        return {
            "recurrence": "monthly",
            "hijri_day": 1,
            "is_eve": True,
            "start_anchor": "sunset",
            "end_anchor": "next_fajr",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": "شهري • الليلة الأولى من كل شهر هجري",
        }
    if item_id == 209:
        return {
            "recurrence": "monthly",
            "hijri_day": 1,
            "is_eve": False,
            "start_anchor": "sunrise",
            "end_anchor": "sunset",
            "start_offset_mins": 0,
            "end_offset_mins": 0,
            "label_ar": "شهري • نهار اليوم الأول من كل شهر هجري",
        }
    return {
        "recurrence": "monthly",
        "hijri_day": 1,
        "is_eve": False,
        "start_anchor": "sunrise",
        "end_anchor": "sunset",
        "start_offset_mins": 0,
        "end_offset_mins": 0,
        "label_ar": "شهري • اليوم الأول من كل شهر هجري",
    }


def convert_single_calendar_rule(rule: dict[str, Any], is_night: bool = False) -> tuple[dict[str, Any], str]:
    rtype = rule["type"]
    if rtype == "hijri_date":
        m = int(rule["month"])
        m_name = HIJRI_MONTHS[m - 1]
        if "days" in rule:
            days = [int(x) for x in rule["days"]]
            if len(days) == 1:
                d = days[0]
                return {"hijri_month": m, "hijri_day": d}, f"{to_arabic_digits(d)} {m_name}"
            days_str = "، ".join(to_arabic_digits(d) for d in days)
            prefix = "ليالي" if is_night else "أيام"
            return {"hijri_month": m, "hijri_days": days}, f"{prefix} {days_str} من شهر {m_name}"
        start_d = int(rule["start_day"])
        end_d = int(rule["end_day"])
        return (
            {"hijri_month": m, "hijri_day_range": {"start": start_d, "end": end_d}},
            f"من {to_arabic_digits(start_d)} إلى {to_arabic_digits(end_d)} {m_name}",
        )

    if rtype == "hijri_month":
        m = int(rule["month"])
        m_name = HIJRI_MONTHS[m - 1]
        desc = f"طوال ليالي شهر {m_name}" if is_night else f"طوال أيام وليالي شهر {m_name}"
        return {"hijri_month": m, "all_month": True}, desc

    if rtype == "hijri_last_day":
        m = int(rule["month"])
        m_name = HIJRI_MONTHS[m - 1]
        return {"hijri_month": m, "hijri_last_day": True}, f"آخر يوم وليلة من شهر {m_name}"

    if rtype == "hijri_month_weekday":
        m = int(rule["month"])
        m_name = HIJRI_MONTHS[m - 1]
        dow = int(rule["day_of_week"])
        dow_name = DOW_NAMES[dow]
        out: dict[str, Any] = {"hijri_month": m, "weekdays": [dow]}
        if "occurrence" in rule:
            occ = int(rule["occurrence"])
            out["weekday_occurrence"] = occ
            if occ == 1 and m == 7 and dow == 5:
                return out, f"أول ليلة جمعة من شهر {m_name} (ليلة الرغائب)"
            return out, f"{dow_name} رقم {to_arabic_digits(occ)} من شهر {m_name}"
        return out, f"كل يوم {dow_name} من شهر {m_name}"

    if rtype == "solar_date":
        sm = int(rule["month"])
        sm_name = SOLAR_MONTHS.get(sm, f"الشهر الشمسي {to_arabic_digits(sm)}")
        if "day" in rule:
            sd = int(rule["day"])
            return {"solar_month": sm, "solar_day": sd}, f"{to_arabic_digits(sd)} {sm_name} (التقويم الشمسي)"
        return {"solar_month": sm}, f"شهر {sm_name} (التقويم الشمسي)"

    raise ValueError(f"Unsupported annual calendar_rule type: {rtype!r}")


def build_annual_window(item: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])
    rules = item.get("calendar_rules") or []
    if not rules:
        raise ValueError(f"Annual item id={item['id']} missing calendar_rules")

    title = item.get("title") or ""
    has_night_kw = "ليلة" in title or "ليالي" in title or "لليالي" in title
    has_day_kw = "يوم" in title or "نهار" in title or "أيام" in title
    is_night = has_night_kw and not has_day_kw
    is_night_and_day = has_night_kw and has_day_kw
    is_sahar = "سحر" in title or "أسحار" in title

    if len(rules) == 1:
        fields, desc = convert_single_calendar_rule(rules[0], is_night=is_night)
        ew: dict[str, Any] = {"recurrence": "annual", **fields}
    else:
        # Multiple calendar rules (e.g., id 128, id 261)
        dates: list[dict[str, Any]] = []
        descs: list[str] = []
        for r in rules:
            fields, desc = convert_single_calendar_rule(r, is_night=is_night)
            dates.append(fields)
            descs.append(desc)
        ew = {
            "recurrence": "annual",
            "dates": dates,
        }
        desc = " و".join(descs)

    if is_sahar:
        ew["is_eve"] = True
        ew["start_anchor"] = "last_third"
        ew["end_anchor"] = "next_fajr"
        ew["start_offset_mins"] = 0
        ew["end_offset_mins"] = 0
    elif is_night:
        ew["is_eve"] = True
        ew["start_anchor"] = "sunset"
        ew["end_anchor"] = "next_fajr"
        ew["start_offset_mins"] = 0
        ew["end_offset_mins"] = 0
    elif is_night_and_day:
        ew["is_eve"] = False
        ew["include_eve"] = True
        ew["start_anchor"] = "fajr"
        ew["end_anchor"] = "sunset"
        ew["start_offset_mins"] = 0
        ew["end_offset_mins"] = 0
    else:
        ew["is_eve"] = False
        ew["start_anchor"] = "sunrise"
        ew["end_anchor"] = "sunset"
        ew["start_offset_mins"] = 0
        ew["end_offset_mins"] = 0

    ew["label_ar"] = f"سنوي • {desc}"
    return ew


def build_anytime_window(item: dict[str, Any]) -> dict[str, Any]:
    when_tags = item.get("when_tags")
    if isinstance(when_tags, list) and when_tags:
        when_tag = (when_tags[0] or "").strip()
    else:
        when_tag = (item.get("when_tag") or "").strip()
    if when_tag and when_tag not in ("في كل وقت", "في أي وقت"):
        label = f"في أي وقت • {when_tag}"
    else:
        label = "في أي وقت دون تقيد بزمان محدد"
    return {
        "recurrence": "anytime",
        "label_ar": label,
    }


def build_execution_window(item: dict[str, Any]) -> dict[str, Any]:
    item_id = int(item["id"])
    if item_id in RECLASSIFIED_UNDATED:
        return dict(RECLASSIFIED_UNDATED[item_id])

    temporal = item.get("temporal") or ""
    if temporal == "يومي / أوقات اليوم":
        return build_daily_window(item)
    if temporal == "أسبوعي / أيام الأسبوع":
        return build_weekly_window(item)
    if temporal == "شهري (كل شهر)":
        return build_monthly_window(item)
    if temporal == "سنوي / أشهر محددة":
        return build_annual_window(item)
    return build_anytime_window(item)


def build_schedule_rules_with_eve_flags(item: dict[str, Any], ew: dict[str, Any]) -> list[dict[str, Any]]:
    rules = item.get("calendar_rules")
    if not isinstance(rules, list) or not rules:
        return []
    is_eve = ew.get("is_eve") is True
    include_eve = ew.get("include_eve") is True
    out: list[dict[str, Any]] = []
    for rule in rules:
        if not isinstance(rule, dict):
            continue
        r = dict(rule)
        if r.get("type") != "weekday":
            if is_eve:
                r["is_eve"] = True
                r.pop("include_eve", None)
            elif include_eve:
                r["is_eve"] = False
                r["include_eve"] = True
            else:
                r.pop("is_eve", None)
                r.pop("include_eve", None)
        out.append(r)
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="Populate execution_window on all entries in data/mafatih_full.json.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--timing", type=Path, default=DEFAULT_TIMING, help="Path to timing_windows.json")
    parser.add_argument("--schedule", type=Path, default=DEFAULT_SCHEDULE, help="Path to calendar_schedule.json")
    parser.add_argument("--check", action="store_true", help="Exit non-zero if changes would be made")
    args = parser.parse_args()

    original = args.data.read_text(encoding="utf-8")
    items = json.loads(original)

    counts: dict[str, int] = {}
    timing_map: dict[str, dict[str, Any]] = {}
    schedule_map: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        ew = build_execution_window(item)
        item["execution_window"] = ew
        timing_map[str(item["id"])] = ew
        if isinstance(item.get("calendar_rules"), list) and item["calendar_rules"]:
            schedule_map[str(item["id"])] = build_schedule_rules_with_eve_flags(item, ew)
        rec = ew["recurrence"]
        counts[rec] = counts.get(rec, 0) + 1

    rendered = json.dumps(items, ensure_ascii=False, indent=2) + "\n"
    rendered_timing = json.dumps(timing_map, ensure_ascii=False, indent=2) + "\n"
    rendered_schedule = json.dumps(schedule_map, ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if rendered != original:
            print("FAIL: data/mafatih_full.json execution_window is out of date.")
            return 1
        if args.timing.is_file() and args.timing.read_text(encoding="utf-8") != rendered_timing:
            print("FAIL: data/timing_windows.json is out of date.")
            return 1
        if args.schedule.is_file() and args.schedule.read_text(encoding="utf-8") != rendered_schedule:
            print("FAIL: data/calendar_schedule.json is out of date.")
            return 1
        print(f"OK: execution_window up to date across {len(items)} entries ({counts}).")
        return 0

    args.data.write_text(rendered, encoding="utf-8")
    args.timing.write_text(rendered_timing, encoding="utf-8")
    args.schedule.write_text(rendered_schedule, encoding="utf-8")
    print(f"Updated {args.data}, {args.timing}, and {args.schedule} across {len(items)} entries: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
