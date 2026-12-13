#!/usr/bin/env python3
"""Automated regression lint guard and routing-parity checker for data/mafatih_full.json."""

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

from orthography import (
    find_archaic_hamza_defects,
    find_dotless_ya_tokens,
    find_ocr_spacing_defects,
    find_surah_title_typos,
)

ROOT = SCRIPT_DIR.parent
DEFAULT_DATA = ROOT / "data" / "mafatih_full.json"
DEFAULT_INDEX = ROOT / "data" / "mafatih_index.json"
DEFAULT_BASELINE = ROOT / "data" / "routing_baseline.json"

DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")
PERSIAN_CHARS_RE = re.compile(r"[پچژگکی]")

NIYYAH_GENERAL_RE = re.compile(
    r"^استقبال القبلة والوقوف أو الجلوس بأدب، ثم استحضار نية الإتيان بـ «[^»]+» قربةً إلى الله تعالى\.$"
)
NIYYAH_TAQIB_RE = re.compile(
    r"^البقاء في مصلاك متجهاً للقبلة بعد التسليم مباشرة بنية تعقيب الصلاة بـ «[^»]+»\.$"
)

# Persian words that must not appear in Arabic titles
PERSIAN_TITLE_WORDS = {
    "نماز", "ذكرنماز", "آب", "نزد", "او", "ايشان", "بخدمت",
    "بيماريها", "ناخوشيها", "بيمارى", "بيماري", "آبله", "ريزى", "ريزي",
    "رسيده", "زيادى", "زيادي", "لزيادى", "لزيادي", "خداوند", "فرزند", "مادر", "سختى", "سختي",
    "تيزى", "تيزي", "خود", "كرى", "كري", "سرفه", "ورمهاى", "ورمهاي",
    "دشوار", "امردشوار", "زائيدن", "زنان", "قرقره", "شكم", "اندام",
    "زخم", "ايمنى", "ايمني", "دزد", "مريضى", "مريضي", "لمريضى", "لمريضي", "تنها", "بودن",
    "خانه", "حصرت", "كيك", "تراشيدن", "ريش", "نوشتن", "سوختن",
    "خواندن", "فراموشى", "فراموشي", "عاشوراى", "عاشوراي", "دعاى", "دعاي",
    "نسخه", "نفر", "سر", "بلائى", "آلهم", "ساير", "ورود",
}

# Persian open-taa spellings that must use Arabic taa marbuta (ة) or standard Arabic form
OPEN_TAA_WORDS = {
    "ولادت", "وفات", "حكايت", "بخدمت", "كيفيت", "مداومت", "تربت",
    "جلالت", "غيبت", "عبرت", "وصيت", "شهادت", "نيابت", "غفلت",
    "قرائت", "فراغت", "عافيت", "لعافيت", "آخرت", "عسرت", "حجت",
    "قوت", "كربت", "وحشت", "شدت", "مذمت", "زراعت", "مجعوليت",
    "مناجات", "كفايت", "حصرت",
}

# Broken Persian-to-Arabic calque patterns in titles
CALQUE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("calque_dhalik_al_imam", re.compile(r"(?:ذلك|لذلك)\s+الإمام")),
    ("calque_wa_amal_dhalik", re.compile(r"و\s*(?:أعمال|فضيلة|نوافل|نافله|طلب)\s+ذلك\b")),
    ("calque_fi_waqt_dhalik", re.compile(r"في\s+وقت\s+ذلك\b")),
    ("calque_maruf_ila", re.compile(r"معروف\s+إلى\b")),
    ("calque_qabl_min", re.compile(r"قبل\s+من\s+")),
    ("calque_mukhtassa_ila", re.compile(r"المختصة\s+إلى\b")),
    ("calque_tafaul_ila", re.compile(r"تفاءل\s+إلى\b")),
    ("calque_ziyara_ila_niyaba", re.compile(r"زيارة\s+إلى\s+نياب")),
    ("calque_al_ibn_imam", re.compile(r"الابن\s+امام\b")),
    ("calque_broken_li_al", re.compile(r"\bلال(?:أموات|أب|مغفرة)")),
    ("calque_dup_layla", re.compile(r"ليلة\s+ليلة\b")),
    ("calque_dup_faraj", re.compile(r"لفرج\s+و\s+الفرج\b")),
    ("calque_khams_aya", re.compile(r"خمس\s+آية\b")),
    ("calque_janab", re.compile(r"(?:^|\s)جناب\s+")),
    ("calque_hadrat", re.compile(r"(?:^|\s)حضرة\s+")),
    ("calque_li_ajl", re.compile(r"(?:^|\s)لأجل\s+")),
    ("calque_dastur_al_amal", re.compile(r"دستور\s+العمل")),
    ("calque_ayn_zakhm", re.compile(r"العين\s+زخم")),
    ("calque_ala_fi", re.compile(r"على\s+في\s+")),
    ("calque_bad_farigh_min", re.compile(r"بعد\s+فارغ\s+من\b")),
    ("calque_al_diq_nafs", re.compile(r"الضيق\s+نفس\b")),
    ("calque_broken_muminin", re.compile(r"مؤ\s+منين")),
    ("calque_broken_ruyat", re.compile(r"رؤ\s+يت")),
    ("calque_broken_taakid", re.compile(r"تاءكيد")),
    ("calque_nuskha_ay", re.compile(r"نسخه\s+اى\b")),
    ("calque_tawassul_ila", re.compile(r"توسل\s+إلى\s+ائمه")),
    ("calque_khabar_ila", re.compile(r"خبر\s+جبرئيل\s+إلى\b")),
    ("calque_tawidh_ila", re.compile(r"إلى\s+حسنين\b")),
    ("calque_talqin_ila", re.compile(r"تلقين\s+او\s+إلى\b")),
    ("calque_tawassul_ukhra", re.compile(r"دعاء\s+توسل\s+أخرى\b")),
    ("calque_fi_al_awwal", re.compile(r"(?:ليلة|يوم|في)\s+الأول\s+(?:رجب|رمضان|شهر|محرم)")),
    ("calque_al_maghfira_al_dhunub", re.compile(r"المغفرة\s+الذنوب")),
    ("calque_broken_hamza_alif", re.compile(r"(?:^|\s)اء(?:مير|دعيه|ئمة|ئمّه|داء|عددت)")),
    ("calque_missing_lam_ajjal", re.compile(r"عجّ\s+اللّه")),
]

# Doctrinal honorific errors: "الإمام" / "امام" applied to non-Imam figures
HONORIFIC_ERROR_RE = re.compile(
    r"(?:الإمام|الامام|امام)\s+"
    r"(?:زهراء|الزهراء|فاطمة|فاطمه|حمزة|حمزه|سلمان|معصومة|معصومه|المعصومة|"
    r"عبدالعظيم|عبد\s+العظيم|عيسى|نوح|إبراهيم|ابراهيم|يوسف|داود|سليمان)"
)

# Embedded Persian prose instructions in arabic_text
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

# Routing constants mirrored verbatim from index.html
HIJRI_MONTHS = [
    "محرم", "صفر", "ربيع الأول", "ربيع الثاني",
    "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان",
    "رمضان", "شوال", "ذو القعدة", "ذو الحجة",
]
DOW_NAMES = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"]
DAY_WORDS = [
    "", "الاول", "الثاني", "الثالث", "الرابع", "الخامس", "السادس", "السابع", "الثامن", "التاسع", "العاشر",
    "الحادي عشر", "الثاني عشر", "الثالث عشر", "الرابع عشر", "الخامس عشر", "السادس عشر", "السابع عشر", "الثامن عشر", "التاسع عشر", "العشرون",
    "الحادي والعشرين", "الثاني والعشرين", "الثالث والعشرين", "الرابع والعشرين", "الخامس والعشرين", "السادس والعشرين", "السابع والعشرين", "الثامن والعشرين", "التاسع والعشرين", "الثلاثون",
]
HOUR_NAMES = [
    "الأولى", "الثانية", "الثالثة", "الرابعة", "الخامسة", "السادسة",
    "السابعة", "الثامنة", "التاسعة", "العاشرة", "الحادية عشرة", "الثانية عشرة",
]


def strip_diacritics(s: str) -> str:
    return DIACRITICS_RE.sub("", s or "")


def norm_ar(s: str) -> str:
    s = DIACRITICS_RE.sub("", s or "")
    s = re.sub(r"[أإآٱ]", "ا", s)
    s = re.sub(r"[ىی]", "ي", s)
    s = s.replace("ک", "ك")
    s = s.replace("ة", "ه")
    s = s.replace("ذو القعده", "ذي القعده")
    s = s.replace("ذو الحجه", "ذي الحجه")
    return s


HIJRI_MONTHS_NORM = [norm_ar(m) for m in HIJRI_MONTHS]
DOW_NAMES_NORM = [norm_ar(d) for d in DOW_NAMES]


def compute_routing_snapshot(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute exact routing assignments for buildWorshipStations and getDayMatches."""
    # 1. buildWorshipStations across all 7 days of the week
    worship_by_dow: dict[str, list[dict[str, Any]]] = {}
    for dow in range(7):
        today_dow = DOW_NAMES[dow]
        tonight_dow = DOW_NAMES[(dow + 1) % 7]
        matched = []
        for it in items:
            temporal = it.get("temporal") or ""
            title_only = it.get("title") or ""
            include = False
            if temporal == "يومي / أوقات اليوم":
                include = True
            elif temporal == "أسبوعي / أيام الأسبوع":
                if f"ليلة {tonight_dow}" in title_only:
                    include = True
                elif "ليلة " not in title_only and today_dow in title_only:
                    include = True
            if not include:
                continue

            combined = f"{title_only} {it.get('main') or ''}"
            hr_idx = next((idx for idx, hn in enumerate(HOUR_NAMES) if f"الساعة {hn}" in combined), -1)
            if hr_idx != -1:
                slot = f"hour_{hr_idx}"
            elif "الاستيقاظ" in combined:
                slot = "wake"
            elif any(k in combined for k in ("الصبح", "صباح", "الطلوعين", "العهد")):
                slot = "morning"
            elif "طلوع الشمس" in combined:
                slot = "sunrise"
            elif "زوال" in combined:
                slot = "zawal"
            elif "الظهر" in combined:
                slot = "dhuhr"
            elif "السمات" in combined or "العصر" in combined:
                slot = "asr"
            elif "غروب" in combined:
                slot = "sunset"
            elif "المغرب" in combined:
                slot = "maghrib"
            elif "العشاء" in combined:
                slot = "isha"
            elif "كميل" in combined or "ليلة " in combined:
                slot = "night_early"
            elif "النوم" in combined:
                slot = "sleep"
            elif "السحر" in combined:
                slot = "sahar"
            elif "الليل" in combined or "الحزين" in combined:
                slot = "night_late"
            else:
                slot = "general"

            matched.append({"id": it["id"], "slot": slot})
        worship_by_dow[str(dow)] = sorted(matched, key=lambda x: x["id"])

    # 2. getDayMatches (calendar matching) across all 12 months x 30 days + all 7 weekdays
    precomputed = []
    for it in items:
        title = it.get("title") or ""
        main = it.get("main") or ""
        subtemporal = it.get("subtemporal") or ""
        precomputed.append({
            "id": it["id"],
            "temporal": it.get("temporal") or "",
            "tt": norm_ar(title),
            "main_norm": norm_ar(main),
            "tm": norm_ar(f"{title} {main}"),
            "t": norm_ar(f"{title} {main} {subtemporal}"),
        })

    calendar_by_md: dict[str, list[int]] = {}
    for m in range(1, 13):
        m_norm = HIJRI_MONTHS_NORM[m - 1]
        for d in range(1, 31):
            d_word = DAY_WORDS[d] if d < len(DAY_WORDS) else ""
            d_word_alt = re.sub(r"ين$", "ون", d_word) if d_word else ""
            ids = []
            for p in precomputed:
                if p["temporal"] not in ("سنوي / أشهر محددة", "شهري (كل شهر)"):
                    continue
                if d == 1 and p["temporal"] == "شهري (كل شهر)":
                    ids.append(p["id"])
                    continue
                tt = p["tt"]
                t = p["t"]
                if m_norm in t or (m == 7 and "رجبيه" in t):
                    if (
                        "المشتركه" in tt or "كل يوم" in tt
                        or f"ايام شهر {m_norm}" in tt or f"في ايام {m_norm}" in tt
                        or f"تمام {m_norm}" in tt or tt == "زياره رجبيه"
                        or "لكل خير" in tt
                    ):
                        ids.append(p["id"])
                        continue
                    if d == 1 and ("الاول" in tt or "اول " in tt or "غره" in tt):
                        ids.append(p["id"])
                        continue
                    if 13 <= d <= 15 and "البيض" in t:
                        ids.append(p["id"])
                        continue
                    if d == 10 and m == 1 and "عاشوراء" in t:
                        ids.append(p["id"])
                        continue
                    if d == 20 and m == 2 and "الاربعين" in t:
                        ids.append(p["id"])
                        continue
                    if d == 27 and m == 7 and "المبعث" in t:
                        ids.append(p["id"])
                        continue
                    if d == 15 and ("النصف" in t or "الخامس عشر" in t):
                        ids.append(p["id"])
                        continue
                    if d in (19, 21, 23) and m == 9 and "القدر" in t:
                        ids.append(p["id"])
                        continue
                    if d == 23 and m == 9 and (
                        "سوره العنكبوت" in tt or "سوره الروم" in tt or "سوره الدخان" in tt
                        or "سوره عنكبوت" in tt or "سوره روم" in tt or "سوره دخان" in tt
                    ):
                        ids.append(p["id"])
                        continue
                    if m == 9 and ("ليالي شهر رمضان" in tt or "اسحار شهر رمضان" in tt):
                        ids.append(p["id"])
                        continue
                    if d == 1 and m == 10 and "الفطر" in t:
                        ids.append(p["id"])
                        continue
                    if d == 25 and m == 11 and "دحو الارض" in t:
                        ids.append(p["id"])
                        continue
                    if d == 9 and m == 12 and "عرفه" in t:
                        ids.append(p["id"])
                        continue
                    if d == 10 and m == 12 and "الاضحي" in t:
                        ids.append(p["id"])
                        continue
                    if d <= 10 and m == 12 and "العشر الاوائل" in t:
                        ids.append(p["id"])
                        continue
                    if d == 18 and m == 12 and "الغدير" in t:
                        ids.append(p["id"])
                        continue
                    if d == 24 and m == 12 and "مباهله" in t:
                        ids.append(p["id"])
                        continue
                    if d_word and (
                        f"يوم {d_word}" in tt or f"ليله {d_word}" in tt
                        or f"اليوم {d_word}" in tt or f"الليله {d_word}" in tt
                        or (d_word_alt and (
                            f"يوم {d_word_alt}" in tt or f"ليله {d_word_alt}" in tt
                            or f"اليوم {d_word_alt}" in tt
                        ))
                    ):
                        ids.append(p["id"])
                        continue
            calendar_by_md[f"{m}-{d}"] = sorted(ids)

    weekly_by_dow: dict[str, list[int]] = {}
    for dow in range(7):
        dow_norm = DOW_NAMES_NORM[dow]
        ids = []
        for p in precomputed:
            if p["temporal"] != "أسبوعي / أيام الأسبوع":
                continue
            tm = p["tm"]
            if (
                f"ليله {dow_norm}" in tm or f"يوم {dow_norm}" in tm
                or f"عصر {dow_norm}" in tm or p["main_norm"] == dow_norm
            ):
                ids.append(p["id"])
        weekly_by_dow[str(dow)] = sorted(ids)

    return {
        "worship_by_dow": worship_by_dow,
        "calendar_by_md": calendar_by_md,
        "weekly_by_dow": weekly_by_dow,
    }


def lint_dataset(
    items: list[dict[str, Any]],
    baseline: dict[str, Any] | None = None,
    index_items: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    errors: list[dict[str, Any]] = []

    def add_error(category: str, item_id: int | None, message: str) -> None:
        errors.append({"category": category, "id": item_id, "message": message})

    # 1. Schema & ID check (696 retained entries: 2..701 minus 4 removed empty chapter divider stubs)
    removed_stub_ids = {202, 203, 206, 298}
    expected_ids = [i for i in range(2, 702) if i not in removed_stub_ids]
    if len(items) != len(expected_ids):
        add_error("schema", None, f"Expected {len(expected_ids)} items, found {len(items)}")
    actual_ids = [it.get("id") for it in items]
    if actual_ids != expected_ids:
        add_error("schema", None, "Entry IDs do not match expected retained sequence (2..701 minus removed stubs)")

    for it in items:
        item_id = it.get("id")
        title = it.get("title") or ""
        about = it.get("about") or ""
        item_type = it.get("type") or ""
        arabic_text = it.get("arabic_text") or ""
        guide = it.get("guide") if isinstance(it.get("guide"), dict) else {}

        # 2. (نماز) label check
        if "نماز" in item_type:
            add_error("namaz_type", item_id, f"Found 'نماز' in type: {item_type!r}")
        if "نماز" in title:
            add_error("persian_title", item_id, f"Found 'نماز' in title: {title!r}")

        # 3. Persian characters check in title and arabic_text
        if PERSIAN_CHARS_RE.search(title):
            add_error("persian_char_title", item_id, f"Persian character in title: {title!r}")
        if PERSIAN_CHARS_RE.search(arabic_text):
            add_error("persian_char_arabic_text", item_id, "Persian character in arabic_text")

        # 4. Persian words & open-taa words in title
        stripped_title = strip_diacritics(title)
        words = re.findall(r"[\u0621-\u064A]+", stripped_title)
        for w in words:
            if w in PERSIAN_TITLE_WORDS:
                add_error("persian_title", item_id, f"Persian word {w!r} in title: {title!r}")
            if w in OPEN_TAA_WORDS:
                add_error("open_taa", item_id, f"Open-taa spelling {w!r} in title: {title!r}")

        # 5. Broken calques in title
        for calque_name, pat in CALQUE_PATTERNS:
            if pat.search(stripped_title):
                add_error("calque", item_id, f"Broken calque ({calque_name}) in title: {title!r}")

        # 6. Doctrinal honorific errors in title
        if HONORIFIC_ERROR_RE.search(stripped_title):
            add_error("honorific", item_id, f"Doctrinal honorific error in title: {title!r}")

        # 7. Embedded Persian prose in arabic_text
        stripped_text = strip_diacritics(arabic_text)
        for pat_name, pat in ARABIC_TEXT_PERSIAN_PATTERNS:
            if pat.search(stripped_text):
                add_error("persian_arabic_text", item_id, f"Persian prose ({pat_name}) in arabic_text")

        # 7b. Unambiguous Persian dotless-ya (U+0649) orthography checks across title, about, arabic_text
        title_ya = find_dotless_ya_tokens(title)
        if title_ya:
            add_error(
                "dotless_ya_title",
                item_id,
                f"Unambiguous dotless-ya (U+0649) in title: {title_ya[:5]}",
            )
        about_ya = find_dotless_ya_tokens(about)
        if about_ya:
            add_error(
                "dotless_ya_about",
                item_id,
                f"Unambiguous dotless-ya (U+0649) in about: {about_ya[:5]}",
            )
        text_ya = find_dotless_ya_tokens(arabic_text)
        if text_ya:
            add_error(
                "dotless_ya_arabic_text",
                item_id,
                f"Unambiguous dotless-ya (U+0649) in arabic_text ({len(text_ya)} token(s)): {text_ya[:5]}",
            )

        # 7c. Known Quranic surah title typos in title and about
        for typo_name in find_surah_title_typos(title):
            add_error("surah_title_typo", item_id, f"Quranic surah title typo ({typo_name}) in title: {title!r}")
        for typo_name in find_surah_title_typos(about):
            add_error("surah_title_typo", item_id, f"Quranic surah title typo ({typo_name}) in about: {about!r}")

        # 7d. Deterministic OCR spacing defects in arabic_text
        for defect in find_ocr_spacing_defects(arabic_text):
            add_error("ocr_spacing", item_id, f"OCR spacing defect ({defect}) in arabic_text")

        # 7e. Archaic hamza (سْئَل / سَئَل) defects in arabic_text outside Quranic exemptions
        hamza_defects = find_archaic_hamza_defects(arabic_text)
        if hamza_defects:
            add_error(
                "archaic_hamza",
                item_id,
                f"Archaic hamza spelling in arabic_text ({len(hamza_defects)} hit(s)): {hamza_defects[:5]}",
            )

        # 8. guide.niyyah check (standard templates must be omitted; custom values are linted)
        if "niyyah" in guide:
            niyyah = guide.get("niyyah")
            if not isinstance(niyyah, str) or not niyyah.strip():
                add_error("niyyah_invalid", item_id, f"Invalid empty or non-string guide.niyyah: {niyyah!r}")
            else:
                stripped_niyyah = niyyah.strip()
                if NIYYAH_GENERAL_RE.match(stripped_niyyah) or NIYYAH_TAQIB_RE.match(stripped_niyyah):
                    add_error(
                        "niyyah_redundant",
                        item_id,
                        "Standard-template guide.niyyah must be omitted (rendered dynamically at runtime)",
                    )
                else:
                    # Lint custom guide.niyyah values for localization defects
                    if "نماز" in stripped_niyyah:
                        add_error("niyyah_custom_localization", item_id, f"Found 'نماز' in custom guide.niyyah: {niyyah!r}")
                    if PERSIAN_CHARS_RE.search(stripped_niyyah):
                        add_error("niyyah_custom_localization", item_id, f"Persian character in custom guide.niyyah: {niyyah!r}")
                    clean_niyyah = strip_diacritics(stripped_niyyah)
                    for w in re.findall(r"[\u0621-\u064A]+", clean_niyyah):
                        if w in PERSIAN_TITLE_WORDS:
                            add_error("niyyah_custom_localization", item_id, f"Persian word {w!r} in custom guide.niyyah: {niyyah!r}")
                        if w in OPEN_TAA_WORDS:
                            add_error("niyyah_custom_localization", item_id, f"Open-taa spelling {w!r} in custom guide.niyyah: {niyyah!r}")
                    for calque_name, pat in CALQUE_PATTERNS:
                        if pat.search(clean_niyyah):
                            add_error("niyyah_custom_localization", item_id, f"Broken calque ({calque_name}) in custom guide.niyyah: {niyyah!r}")
                    if HONORIFIC_ERROR_RE.search(clean_niyyah):
                        add_error("niyyah_custom_localization", item_id, f"Doctrinal honorific error in custom guide.niyyah: {niyyah!r}")

    # 9. Routing-parity check against baseline
    if baseline is not None:
        current = compute_routing_snapshot(items)
        for dow, expected_entries in baseline["worship_by_dow"].items():
            actual_entries = current["worship_by_dow"].get(dow, [])
            exp_map = {e["id"]: e["slot"] for e in expected_entries}
            act_map = {e["id"]: e["slot"] for e in actual_entries}
            for item_id, exp_slot in exp_map.items():
                if item_id not in act_map:
                    add_error("routing_worship", item_id, f"Lost buildWorshipStations assignment on dow={dow}")
                elif act_map[item_id] != exp_slot:
                    add_error(
                        "routing_worship",
                        item_id,
                        f"Slot changed on dow={dow}: {exp_slot} -> {act_map[item_id]}",
                    )
            for item_id in act_map:
                if item_id not in exp_map:
                    add_error("routing_worship", item_id, f"Unexpected new buildWorshipStations assignment on dow={dow}")

        for md, expected_ids_md in baseline["calendar_by_md"].items():
            actual_ids_md = current["calendar_by_md"].get(md, [])
            exp_set = set(expected_ids_md)
            act_set = set(actual_ids_md)
            for item_id in sorted(exp_set - act_set):
                add_error("routing_calendar", item_id, f"Lost getDayMatches assignment on Hijri {md}")

        for dow, expected_ids_w in baseline["weekly_by_dow"].items():
            actual_ids_w = current["weekly_by_dow"].get(dow, [])
            exp_set = set(expected_ids_w)
            act_set = set(actual_ids_w)
            for item_id in sorted(exp_set - act_set):
                add_error("routing_weekly", item_id, f"Lost weekly getDayMatches assignment on dow={dow}")

    # 10. Optional slim index sync check
    if index_items is not None:
        if len(index_items) != len(items):
            add_error("index_sync", None, f"Index length {len(index_items)} != full length {len(items)}")
        else:
            for full_it, idx_it in zip(items, index_items):
                for field in ("id", "title", "type", "about"):
                    if full_it.get(field) != idx_it.get(field):
                        add_error(
                            "index_sync",
                            full_it.get("id"),
                            f"data/mafatih_index.json out of sync on field {field!r}; run scripts/split_dataset.py",
                        )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Lint data/mafatih_full.json for localization and routing parity.")
    parser.add_argument("--data", type=Path, default=DEFAULT_DATA, help="Path to mafatih_full.json")
    parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE, help="Path to routing_baseline.json")
    parser.add_argument("--no-routing", action="store_true", help="Skip routing-parity check")
    parser.add_argument("--check-index", action="store_true", help="Also verify data/mafatih_index.json is in sync")
    parser.add_argument("--index", type=Path, default=DEFAULT_INDEX, help="Path to mafatih_index.json")
    parser.add_argument("--generate-baseline", action="store_true", help="Generate routing_baseline.json and exit")
    parser.add_argument("--json", action="store_true", help="Output results as JSON")
    args = parser.parse_args()

    items = json.loads(args.data.read_text(encoding="utf-8"))

    if args.generate_baseline:
        snapshot = compute_routing_snapshot(items)
        args.baseline.write_text(
            json.dumps(snapshot, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"Wrote routing baseline to {args.baseline}")
        return 0

    baseline = None
    if not args.no_routing and args.baseline.exists():
        baseline = json.loads(args.baseline.read_text(encoding="utf-8"))

    index_items = None
    if args.check_index:
        index_items = json.loads(args.index.read_text(encoding="utf-8"))

    errors = lint_dataset(items, baseline=baseline, index_items=index_items)

    if args.json:
        print(json.dumps({"ok": len(errors) == 0, "error_count": len(errors), "errors": errors}, ensure_ascii=False, indent=2))
    else:
        if not errors:
            print(f"OK: 0 localization or routing-parity errors across {len(items)} entries.")
        else:
            by_cat: dict[str, int] = {}
            for e in errors:
                by_cat[e["category"]] = by_cat.get(e["category"], 0) + 1
            print(f"FAIL: {len(errors)} error(s) found:")
            for cat, count in sorted(by_cat.items()):
                print(f"  - {cat}: {count}")
            for e in errors[:50]:
                prefix = f"id={e['id']}" if e["id"] is not None else "global"
                print(f"  [{e['category']}] {prefix}: {e['message']}")
            if len(errors) > 50:
                print(f"  ... and {len(errors) - 50} more")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
