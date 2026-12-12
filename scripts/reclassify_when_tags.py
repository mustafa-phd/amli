#!/usr/bin/env python3
"""Deterministically reclassify when_tag and clean auto-generated boilerplate in about.

Uses canonical metadata (book, part, main, title, type, temporal, entry_kind) rather than
body-text substring matching, adhering to data/when_tag_taxonomy.json.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT / "data" / "mafatih_full.json"
TAXONOMY_FILE = ROOT / "data" / "when_tag_taxonomy.json"

# Canonical tag constants (must match data/when_tag_taxonomy.json)
TAG_ILLNESS = "عند المرض والحمى والألم"
TAG_DISTRESS = "عند الضيق والهم والخوف"
TAG_SUSTENANCE = "لطلب الرزق وقضاء الدَّين"
TAG_NEEDS = "عند طلب الحاجة والتوسل"
TAG_PROTECTION = "للتحصين والحرز ودفع البلاء"
TAG_REPENTANCE = "عند التوبة والمناجاة"
TAG_SHRINE = "عند زيارة المشاهد والقبور"
TAG_LEAVING_HOME = "عند الخروج من المنزل"
TAG_TRAVEL = "عند السفر والركوب"
TAG_ISTIKHARA = "عند الاستخارة واتخاذ القرار"
TAG_QURAN = "تلاوة السور والآيات المباركة"
TAG_DEATH = "عند الاحتضار والموت والأموات"
TAG_FAMILY = "عند الزواج والولادة والأسرة"
TAG_CHARACTER = "للإيمان والعلم ومكارم الأخلاق"

UNDATED_TEMPORAL = "بدون تاريخ أو وقت محدد"

# Scheduled (dated) entries whose title/chapter explicitly targets 1-3 life occasions
DATED_OCCASION_OVERRIDES: dict[int, list[str]] = {
    423: [TAG_REPENTANCE],                           # دعاء لمغفرة الذنوب
    428: [TAG_ILLNESS],                              # تعقيبات للعافية وتأخير الأجل
    431: [TAG_SUSTENANCE],                           # دعاء لأداء الدَّين
    432: [TAG_ILLNESS, TAG_DISTRESS],                # دعاء لدفع الاضطراب والهم والمرض
    464: [TAG_REPENTANCE, TAG_PROTECTION],           # دعاء لمغفرة الذنوب ودفع البليات
    467: [TAG_SUSTENANCE, TAG_CHARACTER, TAG_REPENTANCE],  # الاستغفار لزيادة العلم والمال
    480: [TAG_ISTIKHARA, TAG_QURAN],                 # كيفية الاستخارة بالقرآن في ساعات أيام الأسبوع
    543: [TAG_PROTECTION],                           # تعويذ لإبطال السحر
    575: [TAG_PROTECTION, TAG_FAMILY],               # دعاء عند كل فريضة لحفظ النفس والأهل والمال
    578: [TAG_SUSTENANCE],                           # دعاء في سجدة صلاة الليل (الفصل الخامس: أدعية للرزق)
}

# Verified multi-occasion undated entries (2-3 tags; primary tag first)
MULTI_TAG_UNDATED_OVERRIDES: dict[int, list[str]] = {
    65:  [TAG_DISTRESS, TAG_NEEDS],                  # دعاء فرج
    72:  [TAG_DISTRESS, TAG_PROTECTION],             # دعاء للخوف من الضرر
    73:  [TAG_DISTRESS, TAG_NEEDS],                  # دعاء عَظُمَ الْبَلاَءُ
    87:  [TAG_REPENTANCE, TAG_NEEDS],                # العاشرة: مناجاة المتوسلين
    225: [TAG_SHRINE, TAG_DEATH],                    # زيارة قبور شهداء أُحد
    332: [TAG_DEATH, TAG_SHRINE],                    # التأكيد على إهداء الثواب للأموات (زيارة قبور المؤمنين)
    333: [TAG_DEATH, TAG_SHRINE],                    # أخذ العبرة من الأموات (زيارة قبور المؤمنين)
    358: [TAG_ILLNESS, TAG_PROTECTION],              # تعويذة لكل داء
    361: [TAG_DISTRESS, TAG_PROTECTION],             # دعاء المهموم والمبتلى
    363: [TAG_DISTRESS, TAG_NEEDS],                  # دعاء فرج
    368: [TAG_LEAVING_HOME, TAG_NEEDS],              # من الأدعية السرّية القدسية عند الخروج من المنزل لقضاء حاجة
    481: [TAG_SUSTENANCE, TAG_DISTRESS],             # صلاة لقضاء الدَّين وكفاية ظلم السلطان
    484: [TAG_DISTRESS, TAG_NEEDS],                  # صلاة لرفع العسرة والشدة
    500: [TAG_DISTRESS, TAG_PROTECTION],             # صلاة عند الخوف من الظالم
    584: [TAG_DISTRESS, TAG_ILLNESS, TAG_PROTECTION],  # دعاء للهم والغم والألم والبلاء
    605: [TAG_DISTRESS, TAG_PROTECTION],             # دعاء عند الوقوع في شدة أو بلية
    607: [TAG_CHARACTER, TAG_REPENTANCE],            # دعاء للحفظ من الذنوب
    643: [TAG_ISTIKHARA, TAG_REPENTANCE],            # مناجاة الاستخارة
    645: [TAG_TRAVEL, TAG_REPENTANCE],               # مناجاة السفر
    646: [TAG_SUSTENANCE, TAG_REPENTANCE],           # مناجاة طلب الرزق
    647: [TAG_PROTECTION, TAG_REPENTANCE],           # مناجاة الاستعاذة
    649: [TAG_NEEDS, TAG_REPENTANCE],                # مناجاة طلب الحج
    650: [TAG_DISTRESS, TAG_REPENTANCE],             # مناجاة كشف الظلم
    652: [TAG_NEEDS, TAG_REPENTANCE],                # مناجاة طلب الحوائج
    685: [TAG_ISTIKHARA, TAG_QURAN],                 # التفاؤل بالقرآن الكريم
    686: [TAG_ISTIKHARA, TAG_QURAN],                 # الاستخارة بالقرآن الكريم
    692: [TAG_DISTRESS, TAG_PROTECTION],             # دعاء للفرج من الآفات
}

# Explicit canonical overrides for undated entries (mixed chapters, general works, edge cases)
UNDATED_ID_OVERRIDES: dict[int, str] = {
    # General introductions, narratives, famous general supplications & Ziyarats (empty tag)
    2: "",    # المقدمة
    52: "",   # دعاء عشرات
    54: "",   # دعاء مشلول
    55: "",   # دعاء يستشير
    56: "",   # دعاء مجير
    57: TAG_DEATH,  # دعاء العديلة (عند الاحتضار والموت)
    58: "",   # دعاء جوشن كبير
    59: "",   # دعاء جوشن صغير
    60: "",   # دعاء السيفي الصغير (القاموس)
    61: TAG_QURAN,  # آيات الاسم الأعظم
    62: TAG_QURAN,  # ذكر خمس آيات من الاسم الأعظم
    63: TAG_NEEDS,  # دعاء التوسل بالأئمة
    64: TAG_NEEDS,  # دعاء توسل آخر
    65: TAG_DISTRESS,  # دعاء فرج
    66: TAG_DISTRESS,  # دعاء الخلاص من السجن
    67: "",   # دعاء نور
    68: TAG_PROTECTION,  # حرز الإمام السجاد
    69: TAG_NEEDS,  # دعاء مقاتل بن سليمان
    70: "",   # خبر جبرئيل للنبي
    71: TAG_NEEDS,  # دعاء سريع الإجابة
    72: TAG_DISTRESS,  # دعاء للخوف من الضرر
    73: TAG_DISTRESS,  # دعاء عظم البلاء
    74: TAG_NEEDS,  # دعاء الإمام صاحب الزمان
    75: TAG_NEEDS,  # دعاء إلهي بحق من ناجاك
    76: TAG_NEEDS,  # الاستغاثة بالإمام المهدي
    # Ziyarats chapter exceptions: travel, narratives, general Ziyarats, Salawat
    212: TAG_TRAVEL,  # آداب السفر
    216: "",  # structural note
    221: "",  # قصيدة الشيخ الأزري في مدح النبي وأهل البيت
    232: "",  # زيارة أمين الله (general Ziyarah)
    290: "",  # سفر الإمام الرضا إلى خراسان (historical narrative)
    299: "",  # زيارة آل يس (general Ziyarah)
    309: "",  # الزيارة الجامعة الكبيرة (general Ziyarah)
    331: "",  # structural note
    332: TAG_DEATH,  # زيارة قبور المؤمنين وإهداء الثواب لهم
    333: TAG_DEATH,  # زيارة قبور المؤمنين
    # Chapter: بعض الأدعية الموجزة والعوذات المختصرة (351..370)
    351: TAG_REPENTANCE,  # دعاء موجز في الحمد والاستغفار
    352: TAG_DISTRESS,    # دعاء لدفع الهول والغم
    353: TAG_ILLNESS,     # دعاء لرفع الأمراض والأسقام
    354: TAG_ILLNESS,     # دعاء لداء الجدري
    355: TAG_ILLNESS,     # دعاء لداء الخنازير
    356: TAG_ILLNESS,     # دعاء لألم الظهر
    357: TAG_ILLNESS,     # دعاء لألم السرة
    358: TAG_ILLNESS,     # تعويذة لكل داء
    359: TAG_ILLNESS,     # دعاء لألم الخاصرة
    360: TAG_ILLNESS,     # دعاء لألم البطن والقولنج
    361: TAG_DISTRESS,    # دعاء المهموم والمبتلى
    362: TAG_DISTRESS,    # دعاء الإمام الكاظم للخلاص من السجن
    363: TAG_DISTRESS,    # دعاء فرج
    366: TAG_CHARACTER,   # دعاء لزيادة الفهم
    367: "",              # دعاء الحديث القدسي
    368: TAG_LEAVING_HOME,  # من الأدعية السرية القدسية عند الخروج من المنزل لقضاء حاجة
    369: TAG_FAMILY,      # صلاة ودعاء في ليلة الزفاف
    370: TAG_DISTRESS,    # دعاء الرهبة
    371: TAG_REPENTANCE,  # دعاء الإمام السجاد في ذكر التوبة وطلبها
    # Appendices (374..402)
    374: TAG_SHRINE,      # الزيارة الجامعة لأئمة المؤمنين
    375: TAG_SHRINE,      # دعاء عالي المضامين بعد زيارة الأئمة
    376: TAG_SHRINE,      # زيارة وداع الأئمة
    377: TAG_NEEDS,       # رقعة الاستغاثة لقضاء الحوائج
    378: TAG_NEEDS,       # دعاء في زمن غيبة الإمام صاحب الزمان
    379: TAG_SHRINE,      # في آداب الزيارة بالنيابة
    380: TAG_SHRINE,      # دعاء بعد زيارة الإمام الحسين
    381: TAG_SHRINE,      # دعاء بعد صلاة زيارة الإمام الجواد
    382: TAG_SHRINE,      # زيارة أخرى
    383: TAG_SHRINE,      # زيارة لأبناء الأئمة
    384: TAG_SHRINE,      # زيارة أخرى
    386: TAG_CHARACTER,   # دعاء مكارم الأخلاق
    387: TAG_QURAN,       # سورة عنكبوت
    388: TAG_QURAN,       # سورة روم
    389: TAG_QURAN,       # سورة دخان
    390: "",              # حديث الكساء الشريف
    402: "",              # مقدمة
    # Chapter: الصلوات المستحبة التي لم تذكر في مفاتيح الجنان (469..504)
    469: "",              # صلاة الأعرابي
    470: "",              # صلاة الهدية
    471: TAG_DEATH,       # صلاة ليلة الدفن
    472: TAG_DEATH,       # صلاة للأموات
    473: TAG_FAMILY,      # صلاة الولد لوالديه
    474: TAG_SUSTENANCE,  # صلاة الجائع
    475: TAG_PROTECTION,  # صلاة لحديث النفس
    476: TAG_PROTECTION,  # دعاء لدفع الوسوسة
    477: TAG_ISTIKHARA,   # صلاة الاستخارة ذات الرقاع
    478: TAG_ISTIKHARA,   # معنى الاستخارة وكيفيتها
    479: TAG_ISTIKHARA,   # كيفية الاستخارة بالتسبيح
    481: TAG_SUSTENANCE,  # صلاة لقضاء الدين وكفاية ظلم السلطان
    482: TAG_NEEDS,       # صلاة الحاجة
    483: TAG_NEEDS,       # صلاة في المهمات
    484: TAG_DISTRESS,    # صلاة لرفع العسرة والشدة
    485: TAG_SUSTENANCE,  # صلاة لزيادة الرزق
    486: TAG_SUSTENANCE,  # صلاة أخرى لزيادة الرزق
    487: TAG_NEEDS,       # صلاة الحاجة
    488: TAG_NEEDS,       # صلاة حاجة أخرى
    489: TAG_NEEDS,       # رقعة الحاجة
    490: TAG_NEEDS,       # صلاة حاجة أخرى
    491: TAG_NEEDS,       # صلاة حاجة أيضاً
    492: TAG_NEEDS,       # صلاة حاجة أيضاً
    493: TAG_NEEDS,       # صلاة حاجة أيضاً
    494: TAG_NEEDS,       # وظيفة طالب الحاجة
    495: TAG_NEEDS,       # صلاة الاستغاثة
    496: TAG_NEEDS,       # صلاة الاستغاثة بالسيدة فاطمة الزهراء
    497: TAG_NEEDS,       # صلاة استغاثة
    498: TAG_SHRINE,      # صلاة الإمام الحجة في مسجد جمكران
    500: TAG_DISTRESS,    # صلاة عند الخوف من الظالم
    501: TAG_CHARACTER,   # صلاة لحدة الذهن وقوة الحافظة
    502: TAG_REPENTANCE,  # صلاة لمغفرة الذنوب
    503: TAG_DEATH,       # صلاة الوصية
    504: TAG_REPENTANCE,  # صلاة العفو والاستغفار
    # Exceptions inside illness chapter (506..548)
    524: TAG_FAMILY,      # دعاء لتيسير عسر الولادة
    544: TAG_PROTECTION,  # دعاء لدفع الشياطين والسحرة
    545: TAG_PROTECTION,  # حرز لدفع العين والحسد
    546: TAG_PROTECTION,  # دعاء لدفع وسوسة الشيطان
    547: TAG_PROTECTION,  # دعاء للأمان من اللصوص
    548: TAG_PROTECTION,  # عوذة لدفع العقرب
    # Exceptions inside chapters 583..627
    595: TAG_NEEDS,       # دعاء لقضاء الحاجة
    605: TAG_DISTRESS,    # دعاء عند الوقوع في شدة أو بلية
    607: TAG_CHARACTER,   # دعاء للحفظ من الذنوب
    # Chapter: بعض الأحراز والأدعية الموجزة (628..642)
    628: TAG_DISTRESS,    # دعاء في الأمر الشديد
    638: "",              # قنوت الإمام الحسين
    639: TAG_PROTECTION,  # دعاء رسول الله للأمان من الجن والإنس
    640: "",              # دعاء مجرب عن رسول الله
    641: "",              # دعاء رسول الله
    642: TAG_LEAVING_HOME,  # دعاء الإمام الباقر عند الخروج من المنزل
    # Chapter: أدعية الوسائل إلى المسائل (643..661)
    643: TAG_ISTIKHARA,   # مناجاة الاستخارة
    644: TAG_REPENTANCE,  # مناجاة الاستقالة
    645: TAG_TRAVEL,      # مناجاة السفر
    646: TAG_SUSTENANCE,  # مناجاة طلب الرزق
    647: TAG_PROTECTION,  # مناجاة الاستعاذة
    648: TAG_REPENTANCE,  # مناجاة طلب التوبة
    649: TAG_NEEDS,       # مناجاة طلب الحج
    650: TAG_DISTRESS,    # مناجاة كشف الظلم
    651: TAG_REPENTANCE,  # مناجاة شكر الله تعالى
    652: TAG_NEEDS,       # مناجاة طلب الحوائج
    653: TAG_PROTECTION,  # حجاب الإمام جعفر الصادق
    654: TAG_PROTECTION,  # حجاب الإمام موسى الكاظم
    655: TAG_PROTECTION,  # حجاب الإمام محمد التقي
    656: TAG_DISTRESS,    # دعاء في الشدة
    657: TAG_SUSTENANCE,  # دعاء الرزق
    658: TAG_PROTECTION,  # دعاء لدفع شر إبليس
    659: TAG_CHARACTER,   # دعاء لإحياء القلب
    660: TAG_NEEDS,       # دعاء لتأخير الأجل
    661: TAG_SUSTENANCE,  # دعاء لأداء الدين
    # Chapter: ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات (662..701)
    669: TAG_PROTECTION,  # دعاء للأمان من الحرق والغرق
    672: TAG_NEEDS,       # دعاء لرؤية الأنبياء والأئمة أو الوالدين في المنام
    673: TAG_DISTRESS,    # دعاء عند الهم والغم
    674: TAG_NEEDS,       # دعاء لرؤية المطلب في المنام
    676: TAG_CHARACTER,   # دعاء قبل المطالعة
    677: TAG_SUSTENANCE,  # دعاء لقضاء الدين
    678: TAG_ILLNESS,     # دعاء لضيق النفس
    679: "",              # منهج عمل نبي الله عيسى
    680: TAG_PROTECTION,  # دعاء عند رؤية أهل البلاء
    681: TAG_FAMILY,      # دعاء لتيسير الولادة
    682: TAG_FAMILY,      # دعاء العقيقة
    683: TAG_FAMILY,      # في بيان أحكام العقيقة
    684: TAG_FAMILY,      # آداب الختان
    685: TAG_ISTIKHARA,   # التفاؤل بالقرآن الكريم
    686: TAG_ISTIKHARA,   # الاستخارة بالقرآن الكريم
    687: TAG_ISTIKHARA,   # الاستخارة بالعدد
    688: TAG_ISTIKHARA,   # الاستخارة للغير
    689: TAG_PROTECTION,  # دعاء عند رؤية المشركين وأهل الكتاب
    690: "",              # ذم التشبه بالكفار والميل إليهم
    691: "",              # في ذم حلق اللحية
    692: TAG_DISTRESS,    # دعاء للفرج من الآفات
    693: TAG_PROTECTION,  # كتابة البسملة على باب الدار
    694: TAG_PROTECTION,  # دعاء للأمان من الحرق
    695: TAG_DISTRESS,    # دعاء في زمن الغيبة وامتحان الشيعة
    698: TAG_PROTECTION,  # دعاء لحفظ الزراعة من الآفات
    699: "",              # دعاء عند النظر إلى خاتم العقيق
    700: TAG_CHARACTER,   # دعاء لدفع النسيان
    701: "",              # دعاء التمجيد
}

# Canonical chapter-level mapping for undated entries
CHAPTER_TAG_MAP: dict[str, str] = {
    "المناجاة الخمس عشرة": TAG_REPENTANCE,
    "المناجاة المنظومة لأمير المؤمنين علي بن أبي طالب عليه السلام من الصحيفة العلوية": TAG_REPENTANCE,
    "مناجاة قصيرة (ثلاث جمل من مولانا علي عليه السلام في المناجاة)": TAG_REPENTANCE,
    "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام": "",
    "في بعض آداب وأدعية الموت": TAG_DEATH,
    "فضائل بعض السور": TAG_QURAN,
    "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها": TAG_ILLNESS,
    "الفصل الثالث: أدعية عند الخروج من المنزل": TAG_LEAVING_HOME,
    "الفصل الخامس: أدعية للرزق": TAG_SUSTENANCE,
    "الفصل السادس: الدعاء لقضاء الدين": TAG_SUSTENANCE,
    "الفصل السابع: أدعية للهم والغم والخوف وغيرها": TAG_DISTRESS,
    "الفصل الثامن: أدعية للعلل والأمراض": TAG_ILLNESS,
    "الفصل التاسع: في بعض الأحراز والعوذات": TAG_PROTECTION,
    "الفصل العاشر: أدعية لحوائج الدنيا والآخرة": TAG_NEEDS,
    "بعض الأحراز والأدعية الموجزة": TAG_PROTECTION,
}

# Known auto-generated boilerplate prefixes/templates in `about`
BOILERPLATE_PREFIXES = (
    "دعاء وعمل مأثور ",
    "عمل عبادي يتناول ",
    "حرز ودعاء مأثور يُقرأ بنية ",
    "زيارة مأثورة تتضمن طلب ",
)

TAG_ABOUT_DESCRIPTIONS: dict[str, str] = {
    TAG_ILLNESS: "طلب الشفاء والعافية ودفع الأسقام والآلام.",
    TAG_DISTRESS: "تفريج الكروب ودفع الهم والغم والخوف والشدائد.",
    TAG_SUSTENANCE: "طلب سعة الرزق الحلال وقضاء الدَّين.",
    TAG_NEEDS: "التوسل وطلب قضاء حوائج الدنيا والآخرة.",
    TAG_PROTECTION: "التحصين والحفظ والأمان ودفع البلاء والشرور.",
    TAG_REPENTANCE: "المناجاة والتوبة والاستغفار وطلب المغفرة.",
    TAG_SHRINE: "آداب زيارة المشاهد المشرفة ونصوص السلام والتوسل بالمعصومين عليهم السلام.",
    TAG_LEAVING_HOME: "أذكار وأدعية تُقرأ عند الخروج من المنزل للحفظ والتوفيق.",
    TAG_TRAVEL: "آداب السفر وأدعيته لطلب التوفيق والسلامة في الطريق.",
    TAG_ISTIKHARA: "الاستخارة وطلب الخيرة من الله تعالى عند اتخاذ القرار.",
    TAG_QURAN: "فضائل وخواص تلاوة السور والآيات القرآنية المباركة.",
    TAG_DEATH: "آداب وأدعية الاحتضار والموت وإهداء الثواب للأموات.",
    TAG_FAMILY: "أعمال وأدعية مأثورة للزواج والولادة والأسرة.",
    TAG_CHARACTER: "طلب مكارم الأخلاق وزيادة الفهم وقوة الحافظة وصلاح القلب.",
}


def classify_when_tags(item: dict[str, Any]) -> list[str]:
    item_id = int(item["id"])
    if item.get("entry_kind") == "structural_note":
        return []

    temporal = (item.get("temporal") or "").strip()
    if temporal != UNDATED_TEMPORAL:
        return list(DATED_OCCASION_OVERRIDES.get(item_id, []))

    if item_id in MULTI_TAG_UNDATED_OVERRIDES:
        return list(MULTI_TAG_UNDATED_OVERRIDES[item_id])

    if item_id in UNDATED_ID_OVERRIDES:
        tag = UNDATED_ID_OVERRIDES[item_id]
        return [tag] if tag else []

    main = (item.get("main") or "").strip()
    if main in CHAPTER_TAG_MAP:
        tag = CHAPTER_TAG_MAP[main]
        return [tag] if tag else []

    book = (item.get("book") or "").strip()
    if book in ("الباب الثالث: الزيارات", "الخاتمة ١: زيارة الأنبياء والمؤمنين"):
        return [TAG_SHRINE]

    if main == "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات":
        if item.get("type") == "فضائل وثواب وخواص":
            return [TAG_QURAN]
        return []

    return []


def classify_when_tag(item: dict[str, Any]) -> str:
    tags = classify_when_tags(item)
    return tags[0] if tags else ""


def is_auto_boilerplate_about(about: str, new_tags: list[str], illness_patterns: list[str]) -> bool:
    if not about:
        return False
    # Always rewrite if illness boilerplate appears on a non-illness entry
    if TAG_ILLNESS not in new_tags and any(pat in about for pat in illness_patterns):
        return True
    # Also rewrite auto-generated situational boilerplate that doesn't match the new tags
    if any(about.startswith(pref) for pref in BOILERPLATE_PREFIXES):
        if "يُقرأ عند " in about or "يُقرأ بنية " in about:
            return True
        if "تلاوة السور والآيات المباركة" in about and TAG_QURAN not in new_tags:
            return True
        if "طلب الرزق الحلال وقضاء الدين" in about and TAG_SUSTENANCE not in new_tags:
            return True
        if "التحصين والحفظ من الشرور والبلاء" in about and TAG_PROTECTION not in new_tags:
            return True
        if "تفريج الكروب وقضاء الحوائج" in about and not (TAG_DISTRESS in new_tags or TAG_NEEDS in new_tags):
            return True
        if "الاستغفار وطلب المغفرة والتوبة" in about and TAG_REPENTANCE not in new_tags:
            return True
    return False


def build_clean_about(item: dict[str, Any], new_tag: str) -> str:
    item_type = (item.get("type") or "").strip()
    temporal = (item.get("temporal") or "").strip()
    subtemporal = (item.get("subtemporal") or "").strip()
    main = (item.get("main") or "").strip()

    if new_tag and new_tag in TAG_ABOUT_DESCRIPTIONS:
        desc = TAG_ABOUT_DESCRIPTIONS[new_tag]
        if item_type == "زيارات وإذن دخول ووداع":
            return f"زيارة مأثورة تتضمن {desc}"
        if item_type == "صلوات ركعتية":
            return f"صلاة مستحبة مأثورة في {desc}"
        if item_type == "أحراز وعوذات":
            return f"حرز وعوذة مأثورة في {desc}"
        if item_type == "مناجاة":
            return f"مناجاة مأثورة تتضمن {desc}"
        if item_type == "فضائل وثواب وخواص":
            return f"بيان مأثور في {desc}"
        if item_type == "آداب وأحكام":
            return f"آداب وأحكام مأثورة في {desc}"
        return f"دعاء وعمل مأثور في {desc}"

    # No specific life-occasion tag: describe accurately by type and schedule/chapter
    if item_type == "زيارات وإذن دخول ووداع":
        return "زيارة مأثورة تتضمن نصوص السلام والزيارة والتوسل بالمعصوم عليه السلام."
    if item_type == "صلوات ركعتية":
        return "صلاة مستحبة مأثورة مع بيان ركعاتها وأذكارها."
    if item_type == "صلوات على المعصومين":
        return "صلوات مأثورة على النبي الأكرم وأهل بيته المعصومين عليهم السلام."
    if item_type == "تعقيبات":
        return "تعقيبات وأذكار مأثورة تُقرأ بعد الفريضة."
    if item_type == "تسبيحات وتهليلات واستغفار":
        return "أذكار وتسبيحات واستغفار مأثور عن أهل البيت عليهم السلام."
    if item_type == "فضائل وثواب وخواص":
        if temporal != UNDATED_TEMPORAL and subtemporal:
            return f"بيان مأثور في فضائل وثواب أعمال {subtemporal}."
        return "بيان مأثور في الفضائل والثواب عن أهل البيت عليهم السلام."
    if item_type == "آداب وأحكام":
        return "آداب وأحكام عبادية مأثورة من مفاتيح الجنان."
    if item_type == "سور وآيات ومرويات ومقدمات":
        return "نص ومروي مأثور من أبواب مفاتيح الجنان."
    if item_type == "أعمال ومناسك":
        if temporal != UNDATED_TEMPORAL and subtemporal:
            return f"أعمال ومناسك عبادية مأثورة في {subtemporal}."
        return "أعمال ومناسك عبادية مأثورة من مفاتيح الجنان."
    if item_type == "مناجاة":
        return "مناجاة قلبية خاشعة مأثورة عن أهل البيت عليهم السلام."
    if item_type == "أحراز وعوذات":
        return "حرز وعوذة مأثورة للحفظ والأمان ودفع المكروه."

    # Default for أدعية
    if temporal == "أسبوعي / أيام الأسبوع":
        return "دعاء مأثور مخصص لأيام الأسبوع عن أهل البيت عليهم السلام."
    if temporal == "يومي / أوقات اليوم":
        return "دعاء وذكر مأثور يُقرأ في أوقات اليوم والليلة."
    if temporal == "شهري (كل شهر)":
        return "دعاء وعمل مأثور يُقرأ في مطلع الشهر الهجري."
    if temporal == "سنوي / أشهر محددة":
        if main and main != "عام":
            return f"دعاء وعمل مأثور ضمن {main}."
        return "دعاء وعمل مأثور مخصص لمناسبات الأشهر الهجرية."
    return "دعاء مأثور من الأدعية المشهورة عن أهل البيت عليهم السلام."


def main() -> int:
    parser = argparse.ArgumentParser(description="Reclassify when_tag and clean about boilerplate.")
    parser.add_argument("--data", type=Path, default=DATA_FILE)
    parser.add_argument("--taxonomy", type=Path, default=TAXONOMY_FILE)
    parser.add_argument("--check", action="store_true", help="Exit non-zero if changes would be made")
    args = parser.parse_args()

    taxonomy = json.loads(args.taxonomy.read_text(encoding="utf-8"))
    allowed_tags = {t["tag"] for t in taxonomy["tags"]}
    max_tags = int(taxonomy.get("max_tags_per_entry", 3))
    illness_patterns = taxonomy["illness_boilerplate_patterns"]

    items = json.loads(args.data.read_text(encoding="utf-8"))
    tag_changes = 0
    about_changes = 0

    for item in items:
        new_tags = classify_when_tags(item)
        if len(new_tags) > max_tags:
            raise ValueError(f"id={item['id']} produced {len(new_tags)} tags (max {max_tags})")
        if len(set(new_tags)) != len(new_tags):
            raise ValueError(f"id={item['id']} produced duplicate tags: {new_tags!r}")
        for tag in new_tags:
            if tag not in allowed_tags:
                raise ValueError(f"id={item['id']} produced disallowed tag {tag!r}")

        new_primary = new_tags[0] if new_tags else ""
        if item.get("when_tags") != new_tags or item.get("when_tag") != new_primary:
            tag_changes += 1
            item["when_tags"] = new_tags
            item["when_tag"] = new_primary

        old_about = (item.get("about") or "").strip()
        if is_auto_boilerplate_about(old_about, new_tags, illness_patterns):
            new_about = build_clean_about(item, new_primary)
            if new_about != old_about:
                about_changes += 1
                item["about"] = new_about

    if args.check:
        if tag_changes or about_changes:
            print(f"NOT CLEAN: {tag_changes} when_tags changes and {about_changes} about changes needed.")
            return 1
        print("OK: Dataset when_tags, when_tag, and about fields are already normalized.")
        return 0

    args.data.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    counts: Counter[str] = Counter()
    multi_count = 0
    empty_count = 0
    for it in items:
        tags = it.get("when_tags") or []
        if not tags:
            empty_count += 1
        else:
            if len(tags) > 1:
                multi_count += 1
            for t in tags:
                counts[t] += 1
    print(
        f"Updated {args.data.relative_to(ROOT)}: {tag_changes} when_tags changes, "
        f"{about_changes} about changes (multi_tag={multi_count}, empty={empty_count})"
    )
    print("\nAll-entries when_tags distribution:")
    for tag, cnt in counts.most_common():
        print(f"  {cnt:4d}  {tag!r}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
