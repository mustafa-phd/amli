#!/usr/bin/env python3
"""Shared deterministic Arabic orthography rules for normalization and regression linting."""

from __future__ import annotations

import re

DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")
ARABIC_WORD_RE = re.compile(r"[\u0621-\u065F\u0670\u0640]+")

# Rule 1: Medial U+0649 (followed by another Arabic letter after optional diacritics/tatweel).
# Genuine alif maqsura can only appear word-finally.
MEDIAL_649_RE = re.compile(r"\u0649(?=[\u064B-\u065F\u0670\u0640]*[\u0621-\u064A])")

# Rule 2: Invalid diacritics directly on U+0649.
# Excludes U+064B (tanwin fath, e.g. هُدىً / مَوْلىً), U+064E (bare fatha, which appears
# misplaced after genuine alif maqsura in some digitized texts such as مُوسىَ / صَلّىَ),
# and U+0670 (dagger alif).
INVALID_DIAC_ON_649_RE = re.compile(r"\u0649(?=[\u064C\u064D\u064F\u0650\u0651\u0652])")

# Rule 3: Kasra (U+0650) immediately preceding U+0649 (allowing shadda/tatweel),
# excluding U+0649 followed by tanwin fath U+064B (preserves رِضِىً).
KASRA_BEFORE_649_RE = re.compile(
    r"(?:\u0650[\u0640\u0651]*|\u0651\u0650)\u0649(?!\u064B)"
)

# Rule 4: Hamza-on-yaa (ئ) or bare alif (ا) immediately preceding U+0649.
# Neither ئ nor ا can be followed by alif maqsura in standard Arabic orthography.
HAMZA_YA_OR_ALIF_BEFORE_649_RE = re.compile(
    r"(?:[\u0626\u0627][\u064B-\u065F\u0670\u0640]*)\u0649"
)

# Rule 5: Diacritized homographs that unambiguously indicate yaa (U+064A) rather than alif maqsura.
DIACRITIZED_HOMOGRAPH_RES: tuple[re.Pattern[str], ...] = (
    # اِنّى / فَاِنّى / وَاِنّى / لَاِنّى / إِنّى (kasra on alif + shadda on nun; excludes فَاَنّى "how")
    re.compile(r"^(?:[وفلبك][\u064B-\u065F\u0670\u0640]*)?[اإ]\u0650ن\u0651\u0649$"),
    # مِنّى (kasra on mim + shadda on nun; excludes مُنى / مُنَى "wishes")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?م\u0650ن\u0651\u0649$"),
    # عَنّى / عنّى (shadda on nun; excludes عَنى "meant")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?ع[\u064E]?ن\u0651\u0649$"),
    # كَفّى (shadda on fa; excludes كَفى "sufficed")
    re.compile(r"^(?:[وفبل][\u064B-\u065F\u0670\u0640]*)?ك[\u064E]?ف\u0651\u0649$"),
    # يُحْيى / يُحيى / وَيُحْيى / تُحْيى (damma on prefix; excludes يَحْيَى proper name)
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?[يت]\u064Fح[\u0652]?ي\u0649$"),
    # مَرَضى (fatha on ra, "my illness"; excludes مَرْضَى "the sick")
    re.compile(r"^(?:[وفبل][\u064B-\u065F\u0670\u0640]*)?م\u064Eر\u064Eض\u0649$"),
    # تَقْضى (fatha on ta, active "you decree"; excludes تُقضى passive)
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?ت\u064Eق\u0652ض\u0649$"),
    # عَدُوّى (shadda on waw, "my enemy"; excludes عَدْوى "contagion")
    re.compile(r"^(?:[وفبل][\u064B-\u065F\u0670\u0640]*)?ع\u064Eد\u064Fو\u0651\u0649$"),
    # اَعِنّى / وَاَعِنّى (shadda on nun, "help me")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?[اأ]\u064Eع\u0650ن\u0651\u0649$"),
    # قِنى / وَقِنى (kasra on qaf, "protect me")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?ق\u0650ن\u0649$"),
    # وَلِيّى / وَلِيى ("my guardian")
    re.compile(r"^(?:[وفبل][\u064B-\u065F\u0670\u0640]*)?و\u064Eل\u0650ي\u0651?\u0649$"),
)

# Rule 6: Curated lexicon of unambiguous Arabic words (diacritic-stripped) whose final
# U+0649 is ALWAYS standard Arabic yaa (U+064A), never alif maqsura.
UNAMBIGUOUS_YAA_WORDS: frozenset[str] = frozenset({
    # Core particles, prepositions, pronouns, and relatives
    "فى", "وفى", "ففى",
    "لى", "ولى", "فلى",
    "بى", "وبى", "فبى",
    "الذى", "والذى", "فالذى", "بالذى", "للذى", "ذاالذى",
    "التى", "والتى", "فالتى", "بالتى", "للتى",
    "ذى", "وذى",
    "بينى", "وبينى",
    "معى", "ومعى",
    "فوقى", "وفوقى",
    "تحتى", "وتحتى",
    "عندى", "وعندى",
    "ليتنى", "وليتنى",
    "حسبى", "وحسبى", "فحسبى",
    "بابى", "وبابى",
    "مالى", "ومالى",
    # Devotional nouns with 1st-person possessive -ī
    "نفسى", "ونفسى", "لنفسى", "بنفسى",
    "الهى", "إلهى", "والهى", "وإلهى",
    "ربى", "وربى", "لربى", "بربى",
    "قلبى", "وقلبى", "لقلبى", "بقلبى",
    "ذنوبى", "وذنوبى", "بذنوبى", "فبذنوبى", "لذنوبى",
    "ذنبى", "وذنبى", "بذنبى", "لذنبى",
    "حاجتى", "وحاجتى", "بحاجتى",
    "حوآئجى", "حوائجى", "وحوائجى", "وحوآئجى",
    "سيدى", "وسيدى",
    "دينى", "ودينى", "بدينى", "لدينى",
    "امرى", "أمرى", "وامرى", "وأمرى",
    "عملى", "وعملى", "بعملى",
    "رزقى", "ورزقى",
    "امامى", "إمامى", "وامامى", "وإمامى",
    "عمرى", "وعمرى",
    "وجهى", "ووجهى", "بوجهى",
    "ولدى", "وولدى",
    "امورى", "أمورى", "وامورى", "وأمورى",
    "كربتى", "وكربتى",
    "بصرى", "وبصرى",
    "رغبتى", "ورغبتى",
    "اهلى", "أهلى", "واهلى", "وأهلى",
    "نعمتى", "ونعمتى",
    "شدتى", "وشدتى",
    "صدرى", "وصدرى",
    "ظهرى", "وظهرى",
    "عثرتى", "وعثرتى",
    "عدتى", "وعدتى",
    "رقبتى", "ورقبتى",
    "ائمتى", "أئمتى", "وائمتى", "وأئمتى",
    "لسانى", "ولسانى",
    "فقرى", "وفقرى",
    "عينى", "وعينى",
    "عيالى", "وعيالى",
    "عقلى", "وعقلى",
    "طلبتى", "وطلبتى",
    "شانى", "شأنى", "وشانى", "وشأنى",
    "ذلى", "وذلى",
    "حظى", "وحظى",
    "ثقتى", "وثقتى",
    "توبتى", "وتوبتى",
    "مسئلتى", "مسألتى", "بمسئلتى", "بمسألتى", "ومسئلتى", "ومسألتى",
    "آخرتى", "وآخرتى",
    "مماتى", "ومماتى",
    "وزرى", "ووزرى",
    "وحشتى", "ووحشتى",
    "وحدتى", "ووحدتى",
    "وجعى", "ووجعى",
    "اخوانى", "إخوانى", "واخوانى", "وإخوانى",
    "منقلبى", "ومنقلبى",
    "مجهودى", "ومجهودى",
    "كهفى", "وكهفى",
    "كتابى", "وكتابى",
    "عولى", "وعولى",
    "عنقى", "وعنقى",
    "عذابى", "وعذابى",
    "عامى", "وعامى",
    "ظنى", "وظنى",
    "ضيافتى", "وضيافتى",
    "صاحبى", "وصاحبى",
    "شكرى", "وشكرى",
    "شقوتى", "وشقوتى",
    "سعيى", "وسعيى",
    "ساداتى", "وساداتى",
    "روحى", "وروحى",
    "حيوتى", "حياتى", "وحيوتى", "وحياتى",
    "بدنى", "وبدنى",
    "امى", "أمى", "وامى", "وأمى",
    "ابى", "أبى", "وابى", "وأبى",
    "مقامى", "ومقامى",
    "كلامى", "وكلامى",
    "همى", "وهمى",
    "غمى", "وغمى",
    "صيامى", "وصيامى",
    "تسليمى", "وتسليمى",
    "تضرعى", "وتضرعى",
    "مفزعى", "ومفزعى",
    "مرجعى", "ومرجعى",
    "طمعى", "وطمعى",
    "صباحى", "وصباحى",
    "جوارحى", "وجوارحى",
    "مخرجى", "ومخرجى",
    "فرجى", "وفرجى",
    "مونسى", "ومونسى",
    "خلاصى", "وخلاصى",
    "تفريطى", "وتفريطى",
    "نشاطى", "ونشاطى",
    "تخليطى", "وتخليطى",
    "ضعفى", "وضعفى",
    "اخى", "أخى", "واخى", "وأخى",
    "ملاذى", "وملاذى",
    "منقذى", "ومنقذى",
    "عجزى", "وعجزى",
    "عيشى", "وعيشى",
    "معاشى", "ومعاشى",
    "غوثى", "وغوثى",
    "شعثى", "وشعثى",
    "غياثى", "وغياثى",
    "بثى", "وبثى",
    "غيظى", "وغيظى",
    "حافظى", "وحافظى",
    "نبيى", "ونبيى",
    "رايى", "رأيى",
    "نوبى", "ونوبى",
    "خالقى", "وخالقى",
    "رازقى", "ورازقى",
    "ضرى", "وضرى",
    "هجوعى", "وهجوعى",
    "نسكى", "ونسكى",
    "صالحى", "وصالحى",
    "مدركى", "ومدركى",
    "توجهى", "وتوجهى",
    "ولهى", "وولهى",
    "خلقى", "وخلقى",
    "خالصى", "بخالصى",
    # Unambiguous nouns, participles, and defective verbs ending in -ī
    "ينبغى", "وينبغى",
    "شى", "شيى", "بكلشى",
    "الباقى", "والباقى",
    "الداعى", "والداعى",
    "الهادى", "والهادى",
    "قاضى", "وقاضى",
    "المعاصى", "والمعاصى", "بالمعاصى",
    "النواصى", "بالنواصى",
    "الكرسى", "والكرسى",
    "المعطى", "والمعطى",
    "كافى", "وكافى",
    "الشافى", "والشافى",
    "الوافى", "والوافى",
    "المجيى", "بالمجيى",
    # Unambiguous 1st-person object pronoun (-nī) verb forms
    "اجعلنى", "واجعلنى", "فاجعلنى",
    "تجعلنى", "وتجعلنى",
    "ارزقنى", "وارزقنى", "فارزقنى",
    "رزقنى", "ورزقنى",
    "امرتنى", "أمرتنى", "وامرتنى",
    "تحرمنى", "وتحرمنى",
    "تعذبنى", "وتعذبنى",
    "اكفنى", "واكفنى", "فاكفنى",
    "وعدتنى", "ووعدتنى",
    "ابقيتنى", "أبقيتنى", "وابقيتنى",
    "اعطنى", "أعطنى", "واعطنى", "فاعطنى",
    "ارحمنى", "وارحمنى", "فارحمنى",
    "عرفنى", "وعرفنى",
    "تعرفنى", "وتعرفنى",
    "ادركنى", "أدركنى", "وادركنى",
    "اغفرلى", "واغفرلى", "فاغفرلى",
    "اجرنى", "أجرنى", "واجرنى", "فاجرنى",
    "احفظنى", "واحفظنى", "فاحفظنى",
    "احشرنى", "واحشرنى", "فاحشرنى",
    "احرسنى", "واحرسنى",
    "توفيتنى", "وتوفيتنى",
    "اعنتنى", "أعنتنى", "واعنتنى",
    "وفقنى", "ووفقنى",
    "اهدنى", "واهدنى", "فاهدنى",
    "اعصمنى", "واعصمنى",
    "ارنى", "أرنى", "وارنى",
    "ادخلنى", "أدخلنى", "وادخلنى", "فادخلنى",
    "ابعثنى", "وابعثنى",
    "هديتنى", "وهديتنى",
    "نجنى", "ونجنى", "فنجنى",
    "كادنى", "وكادنى",
    "خلقتنى", "وخلقتنى",
    "ثبتنى", "وثبتنى",
    "تكتبنى", "وتكتبنى",
    "تعيننى", "وتعيننى",
    "تردنى", "وتردنى",
    "تخيبنى", "وتخيبنى",
    "ارادنى", "أرادنى", "وارادنى",
    "اذقنى", "أذقنى", "واذقنى",
    "اخرجنى", "أخرجنى", "واخرجنى",
    "احييتنى", "أحييتنى", "واحييتنى",
    "اضفنى", "أضفنى", "فاضفنى", "واضفنى",
})

# Known Quranic surah title typos (matched on title and about)
SURAH_TITLE_TYPO_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("surah_yasin_diacritics", re.compile(r"سورة\s+يس[\u064B-\u065F\u0670]+")),
    ("surah_naba_spelling", re.compile(r"سورة\s+الن[\u064B-\u065F\u0670]*ب[\u064B-\u065F\u0670]*اء")),
    ("surah_shams_extra_waw", re.compile(r"سورة\s+والش[\u064B-\u065F\u0670]*مس")),
)

# Deterministic OCR spacing defect patterns in arabic_text
DOUBLE_COLON_RE = re.compile(r":{2,}")
SPLIT_SHAY_RE = re.compile(r"(ش[\u064B-\u065F\u0670\u0640]*[ىي][\u064B-\u065F\u0670\u0640]*)\s+(ء)")
GLUED_KULL_SHAY_RE = re.compile(
    r"(ك[\u064B-\u065F\u0670\u0640]*ل[\u064B-\u065F\u0670\u0640]*)"
    r"(ش[\u064B-\u065F\u0670\u0640]*[ىي][\u064B-\u065F\u0670\u0640]*ء)"
)


def strip_diacritics(s: str) -> str:
    return DIACRITICS_RE.sub("", s or "")


def normalize_dotless_ya_word(word: str) -> str:
    """Convert unambiguous U+0649 dotless-ya characters inside a single Arabic word to U+064A."""
    if "\u0649" not in word:
        return word

    updated = word

    # Rules 1-4: Character-level unambiguous contexts
    updated = MEDIAL_649_RE.sub("\u064A", updated)
    updated = INVALID_DIAC_ON_649_RE.sub("\u064A", updated)
    updated = KASRA_BEFORE_649_RE.sub(lambda m: m.group(0)[:-1] + "\u064A", updated)
    updated = HAMZA_YA_OR_ALIF_BEFORE_649_RE.sub(lambda m: m.group(0)[:-1] + "\u064A", updated)

    if "\u0649" not in updated:
        return updated

    # Rule 5: Diacritized homographs
    for pat in DIACRITIZED_HOMOGRAPH_RES:
        if pat.match(updated):
            return updated[:-1] + "\u064A"

    # Rule 6: Curated lexicon of unambiguous Arabic words (final U+0649 -> U+064A)
    if updated.endswith("\u0649"):
        stripped = strip_diacritics(updated)
        if stripped in UNAMBIGUOUS_YAA_WORDS:
            return updated[:-1] + "\u064A"

    return updated


def normalize_dotless_ya(text: str) -> tuple[str, int]:
    """Normalize all unambiguous U+0649 tokens in text. Returns (new_text, tokens_changed)."""
    if not text or "\u0649" not in text:
        return text, 0

    changed_tokens = 0

    def _replace(match: re.Match[str]) -> str:
        nonlocal changed_tokens
        word = match.group(0)
        fixed = normalize_dotless_ya_word(word)
        if fixed != word:
            changed_tokens += 1
        return fixed

    new_text = ARABIC_WORD_RE.sub(_replace, text)
    return new_text, changed_tokens


def find_dotless_ya_tokens(text: str) -> list[str]:
    """Return all unambiguous U+0649 dotless-ya tokens found in text."""
    if not text or "\u0649" not in text:
        return []

    hits: list[str] = []
    for match in ARABIC_WORD_RE.finditer(text):
        word = match.group(0)
        if "\u0649" in word and normalize_dotless_ya_word(word) != word:
            hits.append(word)
    return hits


def normalize_ocr_spacing(text: str) -> tuple[str, dict[str, int]]:
    """Normalize deterministic OCR spacing defects in arabic_text. Idempotent."""
    counts = {"double_colon": 0, "split_shay": 0, "glued_kull_shay": 0}
    if not text:
        return text, counts

    text, counts["double_colon"] = DOUBLE_COLON_RE.subn(":", text)
    text, counts["split_shay"] = SPLIT_SHAY_RE.subn(r"\1\2", text)
    text, counts["glued_kull_shay"] = GLUED_KULL_SHAY_RE.subn(r"\1 \2", text)
    return text, counts


def find_ocr_spacing_defects(text: str) -> list[str]:
    """Return list of OCR spacing defect categories found in arabic_text."""
    if not text:
        return []
    defects: list[str] = []
    if DOUBLE_COLON_RE.search(text):
        defects.append("double_colon")
    if SPLIT_SHAY_RE.search(text):
        defects.append("split_shay")
    if GLUED_KULL_SHAY_RE.search(text):
        defects.append("glued_kull_shay")
    return defects


def find_surah_title_typos(text: str) -> list[str]:
    """Return list of known Quranic surah title typo rule names found in text."""
    if not text:
        return []
    return [name for name, pat in SURAH_TITLE_TYPO_PATTERNS if pat.search(text)]
