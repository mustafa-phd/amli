#!/usr/bin/env python3
"""Shared deterministic Arabic orthography rules for normalization and regression linting."""

from __future__ import annotations

import re

DIACRITICS_RE = re.compile(r"[\u064B-\u065F\u0670\u0640]")
ARABIC_WORD_RE = re.compile(r"[\u0621-\u065F\u0670\u0640]+")
FINAL_649_RE = re.compile(r"^(.*)\u0649([\u064B-\u065F\u0670\u0640]*)$")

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
    # اِنّى / فَاِنّى / وَاِنّى / لَاِنّى / إِنّى / إنّى (excludes فَاَنّى "how")
    re.compile(r"^(?:[وفلبك][\u064B-\u065F\u0670\u0640]*)?(?:[اإ]\u0650|إ)ن\u0651\u0649$"),
    # بِاَنّى / كَاَنّى ("that I" / "as if I")
    re.compile(r"^[بك][\u064B-\u065F\u0670\u0640]*[اأ]\u064Eن\u0651\u0649$"),
    # مِنّى (kasra on mim + shadda on nun; excludes مُنى / مُنَى "wishes")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?م\u0650ن\u0651\u0649$"),
    # عَنّى / عنّى (shadda on nun; excludes عَنى "meant")
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?ع[\u064E]?ن\u0651\u0649$"),
    # كَفّى (shadda on fa; excludes كَفى "sufficed")
    re.compile(r"^(?:[وفبل][\u064B-\u065F\u0670\u0640]*)?ك[\u064E]?ف\u0651\u0649$"),
    # يُحْيى / يُحيى / وَيُحْيى / تُحْيى / اُحْيى (damma on prefix; excludes يَحْيَى proper name)
    re.compile(r"^(?:[وف][\u064B-\u065F\u0670\u0640]*)?[يتاأ]\u064Fح[\u0652]?ي\u0649$"),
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
    # اُنْسى / وَاُنْسى (damma on alif, "my intimacy"; excludes أَنْسَى "I forget")
    re.compile(r"^(?:و[\u064E]?)?[اأ]\u064Fن\u0652س\u0649$"),
    # اُوفى (damma on alif, "I fulfill"; excludes أَوْفَى "fulfilled / most faithful")
    re.compile(r"^(?:و[\u064E]?)?[اأ]\u064Fوف\u0649$"),
    # اُثْنى (damma on alif, "I praise"; excludes أَثْنَى "praised")
    re.compile(r"^(?:و[\u064E]?)?[اأ]\u064Fث\u0652ن\u0649$"),
)

# Rule 6: Curated lexicon of unambiguous Arabic words (diacritic-stripped) whose final
# U+0649 is ALWAYS standard Arabic yaa (U+064A), never alif maqsura.
UNAMBIGUOUS_YAA_WORDS: frozenset[str] = frozenset({
    # Core particles, prepositions, pronouns, and relatives
    "فى", "وفى", "ففى", "افى", "بمافى",
    "لى", "ولى", "فلى",
    "بى", "وبى", "فبى", "ابربى",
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
    "قبلى", "بعدى", "خلفى", "غيرى", "لغيرى", "مثلى", "شكلى",
    "سبحانكانى",
    # Devotional nouns with 1st-person possessive -ī
    "نفسى", "ونفسى", "لنفسى", "بنفسى",
    "الهى", "إلهى", "والهى", "وإلهى",
    "ربى", "وربى", "لربى", "بربى",
    "قلبى", "وقلبى", "لقلبى", "بقلبى",
    "ذنوبى", "وذنوبى", "بذنوبى", "فبذنوبى", "لذنوبى",
    "ذنبى", "وذنبى", "بذنبى", "لذنبى",
    "حاجتى", "وحاجتى", "بحاجتى",
    "حوآئجى", "حوائجى", "وحوائجى", "وحوآئجى", "بحوائجى",
    "سيدى", "وسيدى", "سادتى", "وقادتى", "مولاتى",
    "دينى", "ودينى", "بدينى", "لدينى",
    "امرى", "أمرى", "وامرى", "وأمرى",
    "عملى", "وعملى", "بعملى", "اعمالى",
    "رزقى", "ورزقى", "برزقى",
    "امامى", "إمامى", "وامامى", "وإمامى",
    "عمرى", "وعمرى",
    "وجهى", "ووجهى", "بوجهى",
    "ولدى", "وولدى", "اولادى", "ذريتى",
    "امورى", "أمورى", "وامورى", "وأمورى",
    "كربتى", "وكربتى", "وكربى",
    "بصرى", "وبصرى", "بصيرتى",
    "رغبتى", "ورغبتى",
    "اهلى", "أهلى", "واهلى", "وأهلى", "باهلى",
    "نعمتى", "ونعمتى", "نعيمى",
    "شدتى", "وشدتى",
    "صدرى", "وصدرى",
    "ظهرى", "وظهرى",
    "عثرتى", "وعثرتى", "عثراتى",
    "عدتى", "وعدتى",
    "رقبتى", "ورقبتى",
    "ائمتى", "أئمتى", "وائمتى", "وأئمتى",
    "لسانى", "ولسانى",
    "فقرى", "وفقرى", "فاقتى", "وفاقتى", "مسكنتى",
    "عينى", "وعينى",
    "عيالى", "وعيالى", "عيلتى",
    "عقلى", "وعقلى",
    "طلبتى", "وطلبتى", "لطلبتى", "طلبى", "مطلبى", "مطلوبى",
    "شانى", "شأنى", "وشانى", "وشأنى", "وبشؤنى",
    "ذلى", "وذلى",
    "حظى", "وحظى",
    "ثقتى", "وثقتى", "بثقتى",
    "توبتى", "وتوبتى",
    "مسئلتى", "مسألتى", "بمسئلتى", "بمسألتى", "ومسئلتى", "ومسألتى",
    "آخرتى", "وآخرتى",
    "مماتى", "ومماتى", "وفاتى", "وميتتى", "ميتى",
    "وزرى", "ووزرى",
    "وحشتى", "ووحشتى",
    "وحدتى", "ووحدتى",
    "وجعى", "ووجعى",
    "اخوانى", "إخوانى", "واخوانى", "وإخوانى", "ولاخوانى",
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
    "صاحبى", "وصاحبى", "اصحابى",
    "شكرى", "وشكرى",
    "شقوتى", "وشقوتى",
    "سعيى", "وسعيى",
    "ساداتى", "وساداتى",
    "روحى", "وروحى",
    "حيوتى", "حياتى", "وحيوتى", "وحياتى",
    "بدنى", "وبدنى", "جسدى", "جلدى",
    "امى", "أمى", "وامى", "وأمى",
    "ابى", "أبى", "وابى", "وأبى", "لابى",
    "مقامى", "ومقامى", "مكانى", "مقرى", "مرقدى", "قبرى", "دارى", "مآبى",
    "كلامى", "وكلامى", "قولى", "صوتى", "سلامى",
    "همى", "وهمى", "همتى",
    "غمى", "وغمى",
    "صيامى", "وصيامى", "قيامى",
    "تسليمى", "وتسليمى",
    "تضرعى", "وتضرعى",
    "مفزعى", "ومفزعى",
    "مرجعى", "ومرجعى", "رجعى",
    "طمعى", "وطمعى",
    "صباحى", "وصباحى", "ليلتى",
    "جوارحى", "وجوارحى", "عروقى", "بسمعى", "يدى", "بيدى", "يمينى", "بيمينى", "بيسارى", "شمالى", "بشمالى", "كعبى",
    "مخرجى", "ومخرجى", "خروجى",
    "فرجى", "وفرجى",
    "مونسى", "ومونسى", "انيسى",
    "خلاصى", "وخلاصى",
    "تفريطى", "وتفريطى",
    "نشاطى", "ونشاطى", "بنشطى",
    "تخليطى", "وتخليطى",
    "ضعفى", "وضعفى",
    "اخى", "أخى", "واخى", "وأخى",
    "ملاذى", "وملاذى", "ركنى", "عمادى", "معتمدى", "مفرى",
    "منقذى", "ومنقذى", "مجيرى", "مؤيدى", "ومقدرى", "ومصورى",
    "عجزى", "وعجزى",
    "عيشى", "وعيشى",
    "معاشى", "ومعاشى",
    "غوثى", "وغوثى",
    "شعثى", "وشعثى",
    "غياثى", "وغياثى",
    "بثى", "وبثى",
    "غيظى", "وغيظى", "حنقى",
    "حافظى", "وحافظى",
    "نبيى", "ونبيى", "رسلى",
    "رايى", "رأيى",
    "نوبى", "ونوبى",
    "خالقى", "وخالقى",
    "رازقى", "ورازقى",
    "ضرى", "وضرى",
    "هجوعى", "وهجوعى", "منامى", "يقظتى", "سهرى", "وسهادى",
    "نسكى", "ونسكى",
    "صالحى", "وصالحى",
    "مدركى", "ومدركى",
    "توجهى", "وتوجهى", "توسلى", "توكلى", "لانابتى", "واستكانتى",
    "ولهى", "وولهى", "شوقى", "صبابتى", "بغيتى", "غلتى", "لوعتى", "حبى", "مرادى", "املى", "سؤلى",
    "خلقى", "وخلقى", "خلتى",
    "خالصى", "بخالصى", "وخاصتى",
    "قوتى", "حيلتى", "حالى", "زيارتى", "بزيارتى", "وزيارتى", "جنتى", "وجنتى",
    "بخلى", "ناصيتى", "بناصيتى", "استعدادى", "اعدادى", "تهيئتى", "تعبيتى",
    "شعرى", "ويلى", "معصيتى", "اجابتى", "لاجابتى", "عيوبى", "وعيبى",
    "علتى", "دعوتى", "امانتى", "عورتى", "روعتى", "خطيئتى",
    "ضميرى", "سريرتى", "صلوتى", "صلواتى", "حجتى", "صبرى",
    "وزهدى", "بصدى", "اجلى", "معرفتى", "بتصديقى", "اجارتى", "استجارتى",
    "جنانى", "اماقى", "زللى", "زلتى", "طاعتى", "بطاعتى", "قراباتى", "جيرانى", "احبتى",
    "غربتى", "عبادى", "ظاهرى", "وسرى", "اسفارى", "وراحتى", "عصمتى", "جهلى",
    "شيبتى", "عذرى", "معاذيرى", "درجتى", "غايتى", "سبيلى", "وسيلتى",
    "بتعبى", "ونصبى", "غيبتى", "بشهوتى", "ونصرتى", "بمصابى", "مظهرى",
    "قبلتى", "تعديدى", "طالبى", "خطرى", "ومعادى", "رحمتى",
    "طعامى", "وشرابى", "كترددى", "حسناتى", "بفعالى", "يقينى", "خوفى",
    "ببليتى", "عافيتى", "مؤنتى", "شكايتى", "عبرتى", "ازرى", "حشرى", "نشرى",
    "اقلالى", "اختلالى", "حبلى", "لبى", "لدرنى", "نيتى", "طويتى", "طاقتى",
    "امنيتى", "ضالتى",
    # Unambiguous nouns, participles, and defective verbs ending in -ī
    "ينبغى", "وينبغى",
    "شى", "شيى", "بكلشى",
    "الباقى", "والباقى", "باقى",
    "الداعى", "والداعى",
    "الهادى", "والهادى", "هادى",
    "قاضى", "وقاضى",
    "المعاصى", "والمعاصى", "بالمعاصى",
    "النواصى", "بالنواصى",
    "الكرسى", "والكرسى",
    "المعطى", "والمعطى", "معطى",
    "كافى", "وكافى", "الكافى",
    "الشافى", "والشافى", "شافى",
    "الوافى", "والوافى", "وافى",
    "المجيى", "بالمجيى",
    "الفانى", "الثانى", "الفلانى", "المثانى",
    "البرارى", "الليالى", "بالايدى", "بمعانى",
    "الموالى", "والموالى", "والمعادى", "المواسى", "المعافى", "معافى",
    "الراقى", "الواقى", "بادى", "محيى", "راضى", "مغنى", "متعالى", "محصى", "صافى",
    # Unambiguous active defective verbs & feminine imperatives ending in -ī
    "تهدى", "يستغنى", "تكفى", "يكفى", "لايكفى", "ولايكفى", "تجرى", "ادرى",
    "ينجى", "يهتدى", "ينتهى", "فانتهى", "يبغى", "يعطى", "يعتدى", "يجزى",
    "يفتدى", "تغتدى", "ياتى", "اقضى", "ابتغى", "اقتدى", "اعادى", "واعادى",
    "اوالى", "وابكى", "لايبالى", "ينادى",
    "فاشهدى", "اشفعى", "وانتقلى", "كونى", "اخرجى",
    "ولاتفورى", "لاتاكلى", "لاتمصى", "ولاتنهكى", "ولاتثورى", "لاتهيجى",
    # Glued preposition -لى forms
    "اغفرلى", "واغفرلى", "فاغفرلى", "تغفرلى",
    "خرلى", "فخرلى", "واخترلى", "تمكرلى", "تكيدلى",
    "لاحمدلى", "حمدلى", "وامددلى",
    # Unambiguous 1st-person object pronoun (-nī) verb forms
    "اجعلنى", "واجعلنى", "فاجعلنى", "يجعلنى", "ويجعلنى", "وجعلنى", "جعلتنى",
    "تجعلنى", "وتجعلنى", "لاتجعلنى", "ولاتجعلنى", "اجعلونى",
    "ارزقنى", "وارزقنى", "فارزقنى", "رزقنى", "ورزقنى", "رزقتنى", "يرزقنى", "ترزقنى",
    "امرتنى", "أمرتنى", "وامرتنى", "امرنى",
    "تحرمنى", "وتحرمنى", "وحرمنى", "يحرمنى",
    "تعذبنى", "وتعذبنى",
    "اكفنى", "واكفنى", "فاكفنى", "كفيتنى", "وكفيتنى", "لكفيتنى", "تكفينى", "اكفيانى",
    "وعدتنى", "ووعدتنى",
    "ابقيتنى", "أبقيتنى", "وابقيتنى", "ماابقيتنى", "ابقنى", "ابقانى",
    "اعطنى", "أعطنى", "واعطنى", "فاعطنى", "اعطيتنى", "اعطانى", "تعطينى", "فتعطينى", "فيعطينى", "يعطينى", "تعطنى",
    "ارحمنى", "وارحمنى", "فارحمنى", "ترحمنى", "وترحمنى", "فترحمنى", "فيرحمنى", "يرحمنى", "رحمنى",
    "عرفنى", "وعرفنى", "فعرفنى", "وعرفتنى", "تعرفنى", "وتعرفنى",
    "ادركنى", "أدركنى", "وادركنى",
    "اجرنى", "أجرنى", "واجرنى", "فاجرنى", "اجيرونى", "فاجيرانى", "اجارنى",
    "احفظنى", "واحفظنى", "فاحفظنى", "تحفظنى", "احفظانى",
    "احشرنى", "واحشرنى", "فاحشرنى",
    "احرسنى", "واحرسنى",
    "توفيتنى", "وتوفيتنى", "توفنى", "وتوفنى", "تتوفانى",
    "اعنتنى", "أعنتنى", "واعنتنى", "اعاننى", "تعيننى", "تعيينى",
    "وفقنى", "ووفقنى", "وفقتنى", "توفقنى", "يوفقنى",
    "اهدنى", "واهدنى", "فاهدنى", "هديتنى", "هدانى",
    "اعصمنى", "واعصمنى", "تعصمنى", "وتعصمنى",
    "ارنى", "أرنى", "وارنى", "فارنى", "ترينى", "اترانى", "يرانى", "رانى",
    "ادخلنى", "أدخلنى", "وادخلنى", "فادخلنى", "وادخلونى",
    "ابعثنى", "وابعثنى", "بعثتنى",
    "نجنى", "ونجنى", "فنجنى", "تنجينى", "وانتنجينى",
    "كادنى", "وكادنى", "يكيدنى",
    "خلقتنى", "وخلقتنى", "خلقنى",
    "ثبتنى", "وثبتنى",
    "تكتبنى", "وتكتبنى",
    "تردنى", "وتردنى",
    "تخيبنى", "وتخيبنى",
    "ارادنى", "أرادنى", "وارادنى",
    "اذقنى", "أذقنى", "واذقنى",
    "اخرجنى", "أخرجنى", "واخرجنى", "تخرجنى",
    "احييتنى", "أحييتنى", "واحييتنى", "احيانى", "واحيانى", "احينى", "واحينى",
    "اضفنى", "أضفنى", "فاضفنى", "واضفنى", "فاضيفونى", "فاضيفانى",
    "اهمنى", "تكلنى", "لاتكلنى", "وكلنى", "وكلتنى",
    "عافنى", "عافانى", "وعافانى", "عافيتنى", "تعافينى", "وتعافينى",
    "فاعذنى", "اعذنى", "واعذنى", "اعاذنى",
    "يسعنى", "وتسعنى", "فلتسعنى",
    "يخذلنى", "تخذلنى", "ولاتخذلنى", "خذلنى",
    "والبسنى", "البستنى",
    "تؤيسنى", "تبلغنى", "وبلغنى", "بلغنى", "وبلغتنى", "يبلغنى",
    "ظلمنى", "تظلمنى", "واغنيتنى", "اغننى", "واغننى", "تغنينى",
    "يعنينى", "تعننى", "آمنى", "امنى", "تؤمنى", "لاتؤمنى",
    "بهظنى", "تبعدنى", "تباعدنى", "ولايباعدنى", "باعدتنى",
    "تسلمنى", "اسلمتنى", "سلمنى", "فسلمنى", "سلمتنى",
    "خصصتنى", "وخصصتنى", "وخصنى",
    "واحبنى", "واحببنى", "فحببنى",
    "تكرمنى", "يكرمنى", "اكرمنى", "واكرمنى",
    "تجيبنى", "فاجبنى", "فاغثنى", "اغاثنى",
    "وجنبنى", "واحملنى", "طهرنى", "وطهرنى", "فطهرنى",
    "اقلنى", "واقلنى", "تقيلنى", "اقلتنى",
    "غشنى", "وغشمنى", "واسقنى", "اسقنى",
    "وانفعنى", "ينفعنى", "تنفعنى", "واعدنى",
    "تقربنى", "وتقربنى", "يقربنى", "خلصنى",
    "اطعمنى", "فاطعمنى", "يطعمنى", "تولنى", "تولانى",
    "غاظنى", "ابتليتنى", "تبتلينى", "اشفنى", "واشفنى", "تشفينى", "تداوينى",
    "واحزننى", "احزننى", "امتنى", "اماتنى", "يميتنى",
    "يزيدنى", "تزيدنى", "زدنى", "وزدنى",
    "توزعنى", "تهلكنى", "اهلكتنى",
    "وضعتنى", "يضعنى", "رفعتنى", "يرفعنى", "ترفعنى",
    "انصرنى", "فانصرنى", "وانصرنى", "نصرنى", "انصرانى", "وانصرانى",
    "ترفضنى", "نهانى", "نهيتنى", "اوصيتنى",
    "الحقتنى", "والحقنى", "الحقنى",
    "ارقدنى", "ايقظنى", "منحنى", "فكنى",
    "وقونى", "يقوينى", "وتوجنى", "وآذانى", "لاتؤذينى",
    "وسررتنى", "تكاءدنى", "وانلنى", "تشغلنى", "لاتشغلنى",
    "ولدتنى", "وولدنى", "ربتنى", "ربيتنى", "ربيانى", "تلدنى", "تربنى",
    "تقطعنى", "تبلنى", "تتغمدنى", "يرجعنى", "تاخذنى", "يؤاخذنى", "تؤاخذنى",
    "تخزنى", "وانزلتنى", "انزلنى", "عظتنى", "زجرتنى", "افننى", "تبدلنى",
    "تخلنى", "تهنى", "يصيبنى", "ورضنى", "وارضنى",
    "تسترنى", "واسترنى", "ولاتضربنى", "وزحزحنى", "زينى", "وصبرنى",
    "وآونى", "نبهنى", "واسكنى", "اغسلنى", "وقنعنى", "اتيتنى",
    "ودعوتنى", "دعوتنى", "ادعونى", "اقمتنى",
    "يذلنى", "ويهيننى", "ويعيبنى", "ويبهتنى", "يسعدنى", "اسعدنى",
    "وادرجنى", "واجمعنى", "شرفتنى", "وشرفنى", "وفضلتنى", "وفضلنى", "فضلنى",
    "فتلافنى", "طوقنى", "امطرنى", "لاتقايسنى", "شملنى", "واشملنى",
    "واوردنى", "اوردنى", "ومكننى", "وملكنى", "واعزنى", "اعزنى", "فعززنى",
    "وصيرونى", "واذكرونى", "ذكرنى", "واخلفنى", "وتستعملنى", "واستعملنى",
    "استنقذتنى", "وهنانى", "لقنى", "وحاسبنى", "تسؤنى",
    "فاثبنى", "اغيثينى", "يفضحنى", "يعاقبنى",
    "اعفنى", "واعفنى", "ولاتنسنى", "فاتنى", "ولاتقنطنى", "اقلبنى",
    "تترفنى", "تلهينى", "تفتننى", "ابدلنى", "افقاعنى",
    "ولاتفعجنى", "ولاتفجعنى", "يؤنسنى", "ولاتشقنى", "متعنى", "زوجنى",
    "اجزنى", "ولاتبغضنى", "ولاتفرقنى", "ولاتفارقنى", "زهدنى", "دلنى",
    "ايدنى", "واكنفنى", "تقلبنى", "قادنى", "انطقنى", "شجعنى", "وادللنى",
    "ازلقنى", "وافقرنى", "وارمنى", "واتحفنى", "وامددنى", "فاجئنى",
    "وانعشنى", "صبحنى", "مسنى", "احجبنى", "واصحبنى", "وانقذنى", "واكسنى",
    "تطرحنى",
})

# Morphologically verified allowlist of genuine Arabic alif maqsura words (diacritic-stripped).
# Any U+0649 token outside this allowlist is rejected by the strict linter.
ALIF_MAQSURA_ALLOWLIST: frozenset[str] = frozenset({
    # Prepositions, particles, conjunctions, adverbs
    "على", "وعلى",
    "الى", "إلى", "والى", "وإلى",
    "حتى", "متى", "بلى", "سوى", "لدى", "عسى",
    "انى", "فانى",
    # Proper names & religious terms
    "موسى", "وموسى", "لموسى",
    "عيسى", "وعيسى",
    "يحيى", "بيحيى", "ويحيى",
    "تعالى", "وتعالى",
    "جمادى",
    "الأضحى",
    "المرتضى", "المصطفى", "مصطفى", "المجتبى",
    "الوثقى", "العزى", "والعزى",
    "لظى", "للشوى", "الضحى", "والضحى",
    "المعنى", "بمعنى", "معنى",
    "المولى", "مولى", "رضى",
    # Nouns & adjectives ending in alif maqsura
    "الهدى", "بالهدى", "وهدى", "هدى", "ائمةالهدى",
    "الأولى", "والأولى", "فالأولى", "الاولى", "والاولى", "أولى",
    "أخرى", "والأخرى", "اخرى",
    "إحدى",
    "منتهى", "ومنتهى", "بمنتهى", "المنتهى", "والمنتهى",
    "الحسنى",
    "التقوى", "والتقوى", "بتقوى", "بالتقوى", "وتقوى",
    "التقى", "والتقى", "للتقى", "تقى",
    "الاعلى", "الأعلى", "والأعلى", "اعلى", "واعلى",
    "الأدنى", "أدنى",
    "الأقصى", "الاقصى", "أقصى", "اقصى",
    "الارجى", "ارجى",
    "أقوى", "اقوى", "أسمى", "وأدهى", "ابهى", "وازكى", "اشقى", "اطغى", "ابقى", "وابقى",
    "الكبرى", "اليمنى", "السفلى", "باليسرى", "بالبشرى",
    "نجوى", "النجوى", "شكوى", "البلوى", "والبلوى", "العدوى", "عدوى",
    "الحمى", "الورى", "الدجى", "الثرى", "الأذى", "الاذى", "أذى",
    "هوى", "الهوى", "النوى", "والنوى", "الجوى", "والجوى", "الندى", "والندى",
    "الردى", "المدى", "مدى", "الأسى", "والأسى", "الحجى", "النهى", "الحصى", "والحصى",
    "عقبى", "العتبى", "زلفى", "والزلفى", "فطوبى", "القربى", "الرجعى", "والرجعى",
    "ذكرى", "وذكرى", "الذكرى",
    "العلى", "ذاالعلى",
    "ماوى", "ماءوى", "مثوى",
    "منى", "المنى", "قرى", "عمى",
    "غنى", "وغنى", "الغنى", "والغنى", "بالغنى",
    "القوى", "تترى", "مرضى", "الهلكى", "الغرقى", "الاسارى", "العدى", "العشى", "والعشى",
    "الموتى",
    # Passive participles (اسم مفعول) & place/time nouns ending in alif maqsura
    "مرتجى", "المرتجى", "المشتكى", "المبتلى", "والمبتلى",
    "المصفى", "المسمى", "مسمى", "المؤتى", "المنادى", "ومصلى",
    # Past tense verbs (3rd person masc. sing.) ending in alif maqsura
    "صلى", "وصلى", "فصلى",
    "اعطى", "أعطى", "وأعطى",
    "كفى", "وكفى", "لكفى",
    "مضى", "اتى", "أتى", "وأتى", "مااتى",
    "استوى", "نادى", "فنادى", "جرى", "وجرى",
    "روى", "اهتدى", "افترى", "تردى", "تجلى", "تخلى",
    "اوى", "نجى", "اهوى", "أهوى", "انطوى", "وانطوى",
    "قضى", "وقضى", "وسعى", "جزى", "فابتغى",
    "استغنى", "نوى", "وطوى", "اشترى", "جنى", "ورجى",
    "ألقى", "ارتضى", "ومشى", "وبكى", "اصطفى", "وحشى",
    "استعدى", "وثوى", "عادى", "وعادى", "أوصى", "وارتدى",
    "تزكى", "اوحى", "أدى", "ادى", "وتعاطى", "انتهى",
    "بغى", "واخفى", "انمى", "قوى", "عدى", "تعبى", "واوفى", "احصى", "أحصى",
    # Present tense active verbs ending in alif maqsura
    "يرى", "ويرى", "ترى", "وترى", "ارى", "أرى", "لايرى", "لاترى",
    "يبقى", "ويبقى", "لاتبقى",
    "يفنى", "ويفنى",
    "يبلى",
    "يخفى", "لاتخفى",
    "ينسى", "أنسى",
    "يغشى",
    "يرضى", "ترضى", "وترضى", "ارضى",
    "يخشى", "أخشى",
    "يقوى", "لايقوى", "يتقوى", "اتقوى",
    "يتولى", "اتولى", "تدانى", "اتوالى", "واتوالى",
    "نتمنى", "يتمنى", "يتحرى", "يلقى", "تنهى",
    "فاشقى", "فاطغى",
    "اسرى",
    # Present tense passive verbs (مبني للمجهول) ending in alif maqsura
    "يحصى", "تحصى", "ولاتحصى",
    "يدعى", "يؤتى", "يرجى", "ويرجى", "يرتجى",
    "تعصى", "يدرى", "يتلى", "تتلى", "يطفى", "يروى",
    "يتقى", "يرشى", "تجزى", "تجازى", "تقضى", "ولايقضى",
    "ويشفى", "اخزى", "وأناغى", "ويغطى", "تصلى", "وتصلى",
    "يكسى", "يوحى", "لايوارى", "يغنى",
})

# Known Quranic surah title typos (matched on title and about)
SURAH_TITLE_TYPO_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("surah_yasin_diacritics", re.compile(r"سورة\s+يس[\u064B-\u065F\u0670]+")),
    ("surah_naba_spelling", re.compile(r"سورة\s+الن[\u064B-\u065F\u0670]*ب[\u064B-\u065F\u0670]*اء")),
    ("surah_shams_extra_waw", re.compile(r"سورة\s+والش[\u064B-\u065F\u0670]*مس")),
)

# Verified Quranic verse quotations written in Uthmani / classical script that must not be altered
# by archaic hamza normalization.
QURANIC_EXEMPT_SNIPPETS: tuple[str, ...] = (
    "وَلَئِنْ سَئَلْتَهُمْ",          # Quran 29:61, 29:63
    "وَلَيُسْئَلُنَّ",               # Quran 29:13
    "يَسْئَلُونَكَ عَنِ الْجِبالِ",   # Quran 20:105
    "وَاسْئَلُوا اللَّهَ مِنْ فَضْلِهِ",  # Quran 4:32
    "اِذا سَئَلَكَ عِباد",           # Quran 2:186
)

# Deterministic OCR spacing defect patterns in arabic_text
DOUBLE_COLON_RE = re.compile(r":{2,}")
SPLIT_SHAY_RE = re.compile(r"(ش[\u064B-\u065F\u0670\u0640]*[ىي][\u064B-\u065F\u0670\u0640]*)\s+(ء)")
GLUED_KULL_SHAY_RE = re.compile(
    r"(ك[\u064B-\u065F\u0670\u0640]*ل[\u064B-\u065F\u0670\u0640]*)"
    r"(ش[\u064B-\u065F\u0670\u0640]*[ىي][\u064B-\u065F\u0670\u0640]*ء)"
)
SPACED_WAW_RE = re.compile(
    r"(?:^|(?<=[\s«»\"'()\[\]،؛:.؟!]))(و[\u064B-\u065F\u0670\u0640]*)\s+(?=[\u0621-\u064A])"
)

# Archaic hamza-on-yaa in active س-أ-ل forms (e.g., اَسْئَلُكَ -> اَسْأَلُكَ, مَسْئَلَة -> مَسْأَلَة).
# Deliberately excludes passive سُئِلَ (damma on sin + kasra on hamza).
ARCHAIC_HAMZA_SAALA_RE = re.compile(r"(س[\u064E\u0652\u0640]*)ئ([\u064E\u0652\u0640]*ل)")


def strip_diacritics(s: str) -> str:
    return DIACRITICS_RE.sub("", s or "")


def _quranic_exempt_spans(text: str) -> list[tuple[int, int]]:
    """Return character spans of verified Quranic quotations inside text."""
    spans: list[tuple[int, int]] = []
    for snippet in QURANIC_EXEMPT_SNIPPETS:
        start = 0
        while True:
            idx = text.find(snippet, start)
            if idx == -1:
                break
            spans.append((idx, idx + len(snippet)))
            start = idx + len(snippet)
    return spans


def _inside_spans(pos: int, spans: list[tuple[int, int]]) -> bool:
    return any(s <= pos < e for s, e in spans)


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

    # Rule 6: Curated lexicon of unambiguous Arabic words (final U+0649 -> U+064A,
    # allowing optional trailing diacritic such as رَبّىَ -> رَبّيَ and leading conjunction و)
    m_final = FINAL_649_RE.match(updated)
    if m_final:
        stripped = strip_diacritics(updated)
        if stripped in UNAMBIGUOUS_YAA_WORDS or (
            stripped.startswith("و")
            and stripped not in ALIF_MAQSURA_ALLOWLIST
            and stripped[1:] in UNAMBIGUOUS_YAA_WORDS
        ):
            return m_final.group(1) + "\u064A" + m_final.group(2)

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
    """Return all U+0649 tokens that are either unambiguous dotless-ya or outside ALIF_MAQSURA_ALLOWLIST."""
    if not text or "\u0649" not in text:
        return []

    hits: list[str] = []
    for match in ARABIC_WORD_RE.finditer(text):
        word = match.group(0)
        if "\u0649" not in word:
            continue
        if normalize_dotless_ya_word(word) != word:
            hits.append(word)
        else:
            stripped = strip_diacritics(word)
            if stripped not in ALIF_MAQSURA_ALLOWLIST and not (
                stripped.startswith("و") and stripped[1:] in ALIF_MAQSURA_ALLOWLIST
            ):
                hits.append(word)
    return hits


def _replace_spaced_waw(match: re.Match[str]) -> str:
    waw = match.group(1)
    if waw == "و\u0650":
        return "و\u064E"
    return waw


def normalize_ocr_spacing(text: str) -> tuple[str, dict[str, int]]:
    """Normalize deterministic OCR spacing defects in arabic_text. Idempotent."""
    counts = {"double_colon": 0, "split_shay": 0, "glued_kull_shay": 0, "spaced_waw": 0}
    if not text:
        return text, counts

    text, counts["double_colon"] = DOUBLE_COLON_RE.subn(":", text)
    text, counts["split_shay"] = SPLIT_SHAY_RE.subn(r"\1\2", text)
    text, counts["glued_kull_shay"] = GLUED_KULL_SHAY_RE.subn(r"\1 \2", text)
    text, counts["spaced_waw"] = SPACED_WAW_RE.subn(_replace_spaced_waw, text)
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
    if SPACED_WAW_RE.search(text):
        defects.append("spaced_waw")
    return defects


def normalize_archaic_hamza(text: str) -> tuple[str, int]:
    """Normalize archaic سْئَل / سَئَل spellings to سْأَل / سَأَل outside Quranic exemptions. Idempotent."""
    if not text or "ئ" not in text:
        return text, 0

    exempt_spans = _quranic_exempt_spans(text)
    changed = 0

    def _replace(match: re.Match[str]) -> str:
        nonlocal changed
        if _inside_spans(match.start(), exempt_spans):
            return match.group(0)
        changed += 1
        return f"{match.group(1)}أ{match.group(2)}"

    new_text = ARCHAIC_HAMZA_SAALA_RE.sub(_replace, text)
    return new_text, changed


def find_archaic_hamza_defects(text: str) -> list[str]:
    """Return non-exempt archaic سْئَل / سَئَل tokens found in arabic_text."""
    if not text or "ئ" not in text:
        return []

    exempt_spans = _quranic_exempt_spans(text)
    hits: list[str] = []
    for match in ARCHAIC_HAMZA_SAALA_RE.finditer(text):
        if not _inside_spans(match.start(), exempt_spans):
            hits.append(match.group(0))
    return hits


def find_surah_title_typos(text: str) -> list[str]:
    """Return list of known Quranic surah title typo rule names found in text."""
    if not text:
        return []
    return [name for name, pat in SURAH_TITLE_TYPO_PATTERNS if pat.search(text)]
