// Route-scoped ES module: Arabic search normalization, item classification, field indexing & token matching.
import { coreHooks, CANONICAL_SHELF_ORDER, normAr, getOrComputeItemNormField, normalizeUiDigits } from "./state.js";
import { getNowMs } from "./shell-dom.js";

const CANONICAL_SHELF_SET = new Set(CANONICAL_SHELF_ORDER);
const HAWAIJ_MAINS = new Set([
  "الفصل العاشر: أدعية لحوائج الدنيا والآخرة",
  "الفصل السابع: أدعية للهم والغم والخوف وغيرها",
  "الفصل الثالث: أدعية عند الخروج من المنزل",
  "الفصل الخامس: أدعية للرزق",
  "الفصل السادس: الدعاء لقضاء الدين",
  "أدعية الوسائل إلى المسائل"
]);

const SURAH_KISA_TITLE_RE = /^(?:سورة|(?:ذكر\s+خمس\s+|خمس\s+)?آيات\s+(?:من\s+)?الاسم\s+الأعظم|(?:فضيلة|خواص)\s+(?:قراءة\s+)?(?:سورة|سورتي|سور|بعض آيات|آية الكرسي))/;
const ILLNESS_DUA_TITLE_RE = /(?:الأمراض|الأسقام|لداء|(?:^|\s)لألم|للآلام|للمرض|لضيق النفس|لتيسير الولادة)/;
const PROTECTION_NEEDS_DUA_TITLE_RE = /(?:دفع\s+(?:الشياطين|وسوسة|الوسوسة|الهول|الوحشة|النسيان|البلاء|البليات)|للأمان\s+من|لل?خلاص من السجن|دعاء الفرج|سريع الإجابة|للخوف من الضرر|لقضاء الحوائج|قضاء\s+الد[\u064b-\u065f]*ين|رقعة الحاجة|المهموم والمبتلى|عند الخروج من المنزل|لمن يبيت وحيداً|عند الوقوع في شدة|في الأمر الشديد|عند الهم والغم|للفرج من الآفات|لحفظ الزراعة من الآفات|عَ?ظُ?مَ?\s+الْ?بَ?لاءُ?|المظلوم|لزيادة الفهم|لكل هول|قبل المطالعة)/;

const STATIC_SHELF_BY_TYPE = Object.freeze({
  "مناجاة": "المناجاة",
  "صلوات على المعصومين": "الصلوات على المعصومين",
  "زيارات وإذن دخول ووداع": "الزيارات",
  "صلوات ركعتية": "الصلوات المستحبة",
  "أحراز وعوذات": "الأحراز والعوذات",
  "تعقيبات": "التعقيبات والأذكار",
  "تسبيحات وتهليلات واستغفار": "التعقيبات والأذكار",
  "استخارة وتفاؤل": "الاستخارة والتفاؤل",
  "أعمال ومناسك": "أعمال ومناسك"
});

function getCanonicalShelf(it) {
  const category = typeof it?.category === "string" ? it.category.trim() : "";
  if (category && CANONICAL_SHELF_SET.has(category)) return category;
  const main = typeof it?.main === "string" ? it.main.trim() : "";
  const type = typeof it?.type === "string" ? it.type.trim() : "";
  const title = typeof it?.title === "string" ? it.title.trim() : "";
  if (Object.hasOwn(STATIC_SHELF_BY_TYPE, type)) return STATIC_SHELF_BY_TYPE[type];
  if (type === "صلاة") {
    if (SURAH_KISA_TITLE_RE.test(title)) return "خواص السور والآيات";
    if (title === "فضيلة صلاة الليل") return "أعمال ومناسك";
    if (/^صلاة\s+/.test(title)) return "الصلوات اليومية";
    if (/^(?:آداب|فضيلة)\s+/.test(title)) return "تعلم";
    if (HAWAIJ_MAINS.has(main)) return "أدعية الحوائج والفرج";
    return "الأدعية المأثورة";
  }
  if (type === "آداب وأحكام") {
    if (main === "في بعض آداب وأدعية الموت") return "آداب وأدعية الموت";
    return "تعلم";
  }
  if (type === "سور وآيات ومرويات ومقدمات" || type === "فضائل وثواب وخواص") {
    if (main === "في بعض آداب وأدعية الموت" || /للأموات|الأموات/.test(title)) return "آداب وأدعية الموت";
    if (SURAH_KISA_TITLE_RE.test(title)) return "خواص السور والآيات";
    return "تعلم";
  }
  if (main === "في بعض آداب وأدعية الموت") return "آداب وأدعية الموت";
  if (PROTECTION_NEEDS_DUA_TITLE_RE.test(title)) return "أدعية الحوائج والفرج";
  if (
    main === "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها" ||
    main === "الفصل الثامن: أدعية للعلل والأمراض" ||
    ILLNESS_DUA_TITLE_RE.test(title)
  ) {
    return "أدعية الآلام والأسقام";
  }
  if (HAWAIJ_MAINS.has(main)) return "أدعية الحوائج والفرج";
  return "الأدعية المأثورة";
}

function stripDefiniteArticle(s) {
  return s.replace(/(^|\s|و)ال/g, "$1");
}

function areDeedMetaPartsEquivalent(a, b) {
  const left = typeof a === "string" ? a.trim() : "";
  const right = typeof b === "string" ? b.trim() : "";
  return Boolean(left && right && stripDefiniteArticle(left) === stripDefiniteArticle(right));
}

function formatDeedMetaSubtitle(shelf, type, options = {}) {
  const shelfName = typeof shelf === "string" ? shelf.trim() : "";
  const itemType = typeof type === "string" ? type.trim() : "";
  const showShelf = options.showShelf !== false;
  const showType = options.showType !== false;
  const fallback = typeof options.fallback === "string" ? options.fallback : "";
  const isRedundantType = areDeedMetaPartsEquivalent(shelfName, itemType);
  if (showShelf && shelfName) {
    return showType && itemType && !isRedundantType ? `${shelfName} • ${itemType}` : shelfName;
  }
  return (showType ? itemType : "") || shelfName || fallback;
}

function isPublishablePractice(it) {
  return Boolean(
    it &&
    (!it.entry_kind || it.entry_kind === "practice") &&
    (!it.content_status || it.content_status === "complete") &&
    it.schedule_mode !== "excluded" &&
    it.canonical_id == null
  );
}

function isPendingTextPractice(it) {
  return Boolean(it && (!it.entry_kind || it.entry_kind === "practice") && it.content_status === "pending_text");
}

function isDiscoverableEntry(it) {
  return Boolean(
    isPublishablePractice(it) ||
    (it && it.entry_kind === "reference_note" && (!it.content_status || it.content_status === "complete") && it.canonical_id == null)
  );
}

function getItemRecurrence(it) {
  const rec = it && (it.recurrence || (it.execution_window && it.execution_window.recurrence));
  if (typeof rec === "string" && rec.trim()) return rec.trim().toLowerCase();
  return it ? "anytime" : "";
}

const RECURRENCE_AR = { daily: "يومي", weekly: "أسبوعي", monthly: "شهري", annual: "سنوي" };

function normArSearch(s) {
  if (!s) return "";
  let raw = String(s);
  if (raw.includes("آلام")) {
    raw = raw.replace(/(^|[\s،.:؛()«»\-/؟!])([وبلكف]?)آلام(?=$|[\s،.:؛()«»\-/؟!])/g, "$1$2الآلام");
  }
  return finalizeArSearch(normAr(raw));
}

function finalizeArSearch(normText) {
  if (!normText) return "";
  let out = normalizeUiDigits(normText).replace(/[؟،؛:.!()«»\-/]/g, " ").toLowerCase();
  if (out.includes("ابن")) {
    out = out.replace(/(^|\s)ابن(?=\s|$)/g, "$1بن");
  }
  if (out.includes("داوود")) {
    out = out.replace(/(^|\s)داوود(?=\s|$)/g, "$1داود");
  }
  if (out.includes("عبدالله")) {
    out = out.replace(/(^|\s)(اب[ويا])?عبدالله(?=\s|$)/g, (_, sp, prefix) => `${sp}${prefix ? `${prefix} ` : ""}عبد الله`);
  }
  if (out.includes("ابو") || out.includes("ابي") || out.includes("ابا")) {
    out = out.replace(/(^|\s)(اب[ويا])(ال[\u0621-\u064a]{2,}|حمزه|طالب|ذر|عبد الله)/g, "$1$2 $3");
  }
  if (out.includes("يا")) {
    out = out.replace(/(^|\s)يا(من(?=\s|$)|(?:ال)?(?:حسين|مهدي|علي|زهرا|فاطمه?|عباس|رضا|كاظم|جواد|هادي|عسكري|سجاد|باقر|صادق|حسن|محمد|نبي|رسول|امير|صاحب|اب[ايو]|الله|رب|رحم[ان]|رحيم|كريم)(?=\s|$))/g, "$1يا $2");
  }
  return out.replace(/\s+/g, " ").trim();
}

const mainSearchCache = new Map();

function createMemoizedNormalizer(compute, makeKey = v => v) {
  const cache = new Map();
  return (...args) => {
    const key = makeKey(...args);
    let cached = cache.get(key);
    if (cached === undefined) {
      cached = compute(...args);
      cache.set(key, cached);
    }
    return cached;
  };
}

const getNormalizedType = createMemoizedNormalizer(
  type => normArSearch(typeof type === "string" ? type : "")
);
const getNormalizedShelf = createMemoizedNormalizer(shelf => normArSearch(shelf));
const getNormalizedTemporal = createMemoizedNormalizer(
  (temporalLabel, rawTemporal) => normArSearch(`${temporalLabel} ${rawTemporal}`),
  (temporalLabel, rawTemporal) => `${temporalLabel}\0${rawTemporal}`
);
const getNormalizedTag = createMemoizedNormalizer(
  tag => normArSearch(typeof tag === "string" ? tag : String(tag ?? "")),
  tag => (typeof tag === "string" ? tag : String(tag ?? ""))
);

function getItemTemporalCategory(it) {
  const rawRec = it && (it.recurrence || (it.execution_window && it.execution_window.recurrence));
  const rec = typeof rawRec === "string" ? rawRec.trim().toLowerCase() : "";
  if (rec === "daily") return "daily";
  if (rec === "weekly") return "weekly";
  if (rec === "annual" || rec === "monthly") return "annual";
  if (rec === "anytime") return "anytime";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (t.includes("يومي")) return "daily";
  if (t.includes("أسبوعي") || t.includes("اسبوعي")) return "weekly";
  if (t.includes("سنوي") || t.includes("شهري")) return "annual";
  return "anytime";
}

function getItemTemporalLabel(it) {
  const rec = getItemRecurrence(it);
  const t = typeof it?.temporal === "string" ? it.temporal : "";
  if (rec === "monthly" || t.includes("شهري")) return "شهري";
  return RECURRENCE_AR[getItemTemporalCategory(it)] || "مطلق";
}

function joinNonEmptySearchParts(a, b, c) {
  let out = a || "";
  if (b) out = out ? `${out} ${b}` : b;
  if (c) out = out ? `${out} ${c}` : c;
  return out;
}

const COMPOSITE_BLEED_MAIN_PHRASES = Object.freeze([
  "والحمى",
  "مسجد السهلة وزيد وصعصعة",
  "ووقت النوم",
  "الاستيقاظ من النوم",
  "والعوذات المختصرة",
  "الأحراز والعوذات",
  "بعض الأحراز والأدعية الموجزة",
  "والخوف وغيرها",
  "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات",
  "سور العنكبوت والروم والدخان وحديث الكساء",
  "كيفية زيارة الإمام الحسين والعباس بن علي عليهما السلام",
  "في فضيلة وأعمال مسجد الكوفة وزيارة مسلم وهانئ",
  "مسجد براثا والنواب الأربعة في بغداد",
  "أعمال شهري جمادى الأولى وجمادى الآخرة",
  "الفصل الثاني: الدعاء عند النوم والاستيقاظ",
  "الفصل الرابع: أدعية قبل الصلاة وبعدها",
  "فضيلة وذكر التعقيبات المختصة بصلاة الصبح",
  "فضيلة وكيفية زيارة الإمام الرضا عليه السلام",
  "المطلب الثالث: زيارة قبور المؤمنين وإهداء الثواب لهم",
  "أدعية الصباح والمساء",
  "الفصل الأول: أعمال ما بين الطلوعين"
]);

function isCompositeBleedMain(rawMain) {
  return typeof rawMain === "string" && Boolean(rawMain) && COMPOSITE_BLEED_MAIN_PHRASES.some(p => rawMain.includes(p));
}

const ZIYARAH_MAIN_WORD_RE = /(?:^|\s)(?:ال)?زياره(?=\s|$)/g;
const COMPOUND_UMBRELLA_SHELVES = new Set([
  "التعقيبات والأذكار",
  "أدعية الحوائج والفرج",
  "أعمال ومناسك",
  "الأحراز والعوذات",
  "أدعية الآلام والأسقام",
  "الاستخارة والتفاؤل",
  "خواص السور والآيات",
  "آداب وأدعية الموت"
]);
const ATOMIC_ITEM_TYPES = new Set([
  "أدعية",
  "تعقيبات",
  "صلاة",
  "صلوات ركعتية",
  "صلوات على المعصومين",
  "مناجاة"
]);
const COMPOUND_ITEM_TYPES = new Set([
  "زيارات وإذن دخول ووداع",
  "تسبيحات وتهليلات واستغفار",
  "استخارة وتفاؤل",
  "سور وآيات ومرويات ومقدمات",
  "فضائل وثواب وخواص",
  "أعمال ومناسك",
  "آداب وأحكام",
  "أحراز وعوذات"
]);
const BROAD_COMPOUND_TAGS = new Set(["السور والآيات", "الفرج", "قضاء الحوائج"]);

function isCompoundItemType(rawType) {
  return Boolean(rawType && (COMPOUND_ITEM_TYPES.has(rawType) || !ATOMIC_ITEM_TYPES.has(rawType)));
}

function getMainSearchInfo(rawMainInput) {
  const rawKey = typeof rawMainInput === "string" ? rawMainInput : "";
  let cached = mainSearchCache.get(rawKey);
  if (cached === undefined) {
    const normMain = normAr(rawKey);
    const sMain = finalizeArSearch(normMain);
    const trimmedMain = rawKey.trim();
    const isBleed = isCompositeBleedMain(trimmedMain);
    const hasZiyarahWord = Boolean(!isBleed && sMain && /(?:^|\s)(?:ال)?زياره(?=\s|$)/.test(sMain));
    const sMainNoZiyarah = hasZiyarahWord
      ? sMain.replace(ZIYARAH_MAIN_WORD_RE, " ").replace(/\s+/g, " ").trim()
      : sMain;
    cached = { normMain, sMain, trimmedMain, isBleed, hasZiyarahWord, sMainNoZiyarah };
    mainSearchCache.set(rawKey, cached);
  }
  return cached;
}

function getSafeMainSearchText(it, sMain, isBleedOverride) {
  const isBleed = typeof isBleedOverride === "boolean" ? isBleedOverride : isCompositeBleedMain(it?.main);
  if (!sMain || isBleed) return "";
  const itemType = typeof it?.type === "string" ? it.type.trim() : "";
  if (itemType && itemType !== "زيارات وإذن دخول ووداع" && /(?:^|\s)(?:ال)?زياره(?=\s|$)/.test(sMain)) {
    return sMain.replace(ZIYARAH_MAIN_WORD_RE, " ").replace(/\s+/g, " ").trim();
  }
  return sMain;
}

const itemSearchFieldsCache = new WeakMap();

function getItemSearchFields(it) {
  if (!it || typeof it !== "object") return null;
  return itemSearchFieldsCache.get(it) || null;
}

function computeItemSearchFields(it) {
  if (!it || typeof it !== "object") return null;
  let entry = itemSearchFieldsCache.get(it);
  if (entry && typeof entry._sGlobal === "string" && typeof entry._sTitle === "string" && typeof entry._sSpecificGlobal === "string") {
    return entry;
  }
  const normTitle = entry && typeof entry._normTitle === "string"
    ? entry._normTitle
    : getOrComputeItemNormField(it, "_normTitle", "title");
  const mainInfo = getMainSearchInfo(it.main);
  const normMain = entry && typeof entry._normMain === "string"
    ? entry._normMain
    : mainInfo.normMain;

  const sTitle = finalizeArSearch(normTitle);
  const rawMain = mainInfo.trimmedMain;
  const rawAbout = typeof it.about === "string" ? it.about : "";
  const cleanedAbout = mainInfo.isBleed && rawMain && rawAbout.includes(rawMain)
    ? rawAbout.split(rawMain).join(" ")
    : rawAbout;
  let sAbout = cleanedAbout ? normArSearch(cleanedAbout) : "";
  if (sAbout && sAbout.includes("من مفاتيح الجنان")) {
    sAbout = sAbout.replace(/(?:^|\s)من مفاتيح الجنان(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  }
  if (sAbout && sAbout.includes("مجموعه اعمال واذكار ماثوره")) {
    sAbout = sAbout.replace(/(?:^|\s)مجموعه اعمال واذكار ماثوره(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
  }
  if (sAbout && sAbout.includes("بلا ")) {
    sAbout = sAbout.replace(/(?:^|\s)بلا\s+[\u0621-\u064a]+(?:\s+ولا\s+[\u0621-\u064a]+)*/g, " ").replace(/\s+/g, " ").trim();
  }
  const sMain = normMain === mainInfo.normMain ? mainInfo.sMain : finalizeArSearch(normMain);
  const rawType = typeof it.type === "string" ? it.type.trim() : "";
  const sType = rawType ? getNormalizedType(rawType) : "";
  const isCompoundType = isCompoundItemType(rawType);
  const sTypeGlobal = isCompoundType ? "" : sType;
  const shelf = getCanonicalShelf(it);
  const sShelf = getNormalizedShelf(shelf);
  const isCompoundShelf = COMPOUND_UMBRELLA_SHELVES.has(shelf);
  const sShelfGlobal = isCompoundShelf ? "" : sShelf;
  const rawTemporal = typeof it.temporal === "string" && it.temporal.trim() && !it.temporal.includes("بدون تاريخ أو وقت محدد") ? it.temporal : "";
  const sTemporal = getNormalizedTemporal(getItemTemporalLabel(it), rawTemporal);
  let sTags = "";
  let sTagsSpecific = "";
  if (Array.isArray(it.tags) && it.tags.length) {
    let hasBroadTag = false;
    for (let i = 0; i < it.tags.length; i++) {
      const rawTag = it.tags[i];
      const normTag = getNormalizedTag(rawTag);
      if (!normTag) continue;
      sTags = sTags ? `${sTags} ${normTag}` : normTag;
      if (BROAD_COMPOUND_TAGS.has(rawTag)) {
        hasBroadTag = true;
      } else {
        sTagsSpecific = sTagsSpecific ? `${sTagsSpecific} ${normTag}` : normTag;
      }
    }
    if (!hasBroadTag) sTagsSpecific = sTags;
  }

  let sSafeMain = "";
  if (sMain && !mainInfo.isBleed) {
    if (sMain === mainInfo.sMain) {
      if (mainInfo.hasZiyarahWord) {
        sSafeMain = rawType && rawType !== "زيارات وإذن دخول ووداع" ? mainInfo.sMainNoZiyarah : sMain;
      } else {
        sSafeMain = sMain;
      }
    } else {
      sSafeMain = getSafeMainSearchText(it, sMain, mainInfo.isBleed);
    }
  }
  const sCoreText = joinNonEmptySearchParts(sTitle, sAbout, sSafeMain);
  const sGlobal = joinNonEmptySearchParts(
    sCoreText,
    joinNonEmptySearchParts(sTypeGlobal, sShelfGlobal),
    joinNonEmptySearchParts(sTemporal, sTags)
  );
  const sSpecificGlobal = sTagsSpecific === sTags
    ? sGlobal
    : joinNonEmptySearchParts(
        sCoreText,
        joinNonEmptySearchParts(sTypeGlobal, sShelfGlobal),
        joinNonEmptySearchParts(sTemporal, sTagsSpecific)
      );

  entry = {
    _normTitle: normTitle,
    _normMain: normMain,
    _sTitle: sTitle,
    _sType: sType,
    _sTypeBase: sType ? stripDefiniteArticle(sType) : "",
    _isCompoundType: isCompoundType,
    _sShelf: sShelf,
    _sShelfBase: sShelf ? stripDefiniteArticle(sShelf) : "",
    _sTags: sTags,
    _sAbout: sAbout,
    _sSafeMain: sSafeMain,
    _sGlobal: sGlobal,
    _sSpecificGlobal: sSpecificGlobal
  };
  itemSearchFieldsCache.set(it, entry);
  return entry;
}

function precomputeSearchFields(items, startIndex = 0, endIndex) {
  if (!Array.isArray(items)) return;
  const end = typeof endIndex === "number" ? Math.min(items.length, endIndex) : items.length;
  for (let i = Math.max(0, startIndex); i < end; i++) {
    const it = items[i];
    if (!it || typeof it !== "object") continue;
    computeItemSearchFields(it);
  }
}

const SEARCH_SYNONYM_GROUPS = [
  [["اداء الدين", "قضاء الدين", "سداد الدين"], ["قضاء الدين", "اداء الدين"]],
  ["الديون", ["قضاء الدين", "اداء الدين", "الديون"]],
  ["الفقر", ["الرزق", "البركة", "المعيشة", "الفقر"]],
  ["الغني", ["الرزق", "البركة", "المعيشة", "الغني"]],
  ["توسيع الرزق", ["الرزق", "البركة", "المعيشة"]],
  ["الحزن", ["الهم والغم", "الهم", "الغم", "الحزين", "الحزن"]],
  ["الضيق", ["الضيق", "الهم والغم", "الكرب", "الكربة"]],
  ["الكرب", ["الكرب", "الكربة", "كربة"]],
  [["تفريج الكرب", "فك الكرب"], ["الكرب", "الكربة", "الهم والغم"]],
  ["بغداد", ["بغداد", "البغدادي", "براثا", "النواب الأربعة"]],
  [["الامتحان", "امتحان", "الامتحانات", "الاختبار"], ["الفهم", "الدراسة", "الحافظة", "النسيان", "العلم"]],
  ["الدراسه", ["الدراسة", "الفهم", "الحافظة", "النسيان", "العلم"]],
  ["المذاكره", ["الدراسة", "الفهم", "الحافظة", "النسيان"]],
  [["الوالدين", "الابوين", "بر الوالدين"], ["الوالدين", "لوالديه"]],
  [["الزواج", "زواج", "التزويج", "تسهيل الزواج", "تيسير الزواج"], ["الزواج", "الزفاف"]],
  [["الذريه", "ذريه"], ["الذرية", "تيسير الولادة", "تيسير عسر الولادة", "ولدها", "العقيقة"]],
  ["الانجاب", ["الذرية", "تيسير الولادة", "تيسير عسر الولادة", "العقيقة"]],
  [["الولد", "الاولاد"], ["الذرية", "ولدها", "العقيقة"]],
  ["دفع البلاء", ["دفع البلاء", "البلاء"]],
  [["ابطال السحر", "فك السحر", "للسحر", "وللسحر", "فللسحر"], ["إبطال السحر", "دفع السحر"]],
  [["ساحر", "سحرة"], ["ساحر", "سحرة", "إبطال السحر"]],
  ["دفع السحر", ["دفع السحر", "إبطال السحر"]],
  ["وقت السحر", ["وقت السحر", "أسحار رمضان"]],
  ["السحور", ["دعاء السحر", "وقت السحر", "أسحار رمضان"]],
  ["اسحار رمضان", ["أسحار رمضان", "وقت السحر"]],
  ["النوم", ["قبل النوم", "النوم", "المنام"]],
  ["الارق", ["قبل النوم", "النوم", "الأرق"]],
  [["ابو", "ابي", "ابا"], ["ابو", "ابي", "ابا"]],
  ["صلاه الوحشه", ["صلاة الوحشة", "ليلة الدفن"]],
  ["تسهيل الولاده", ["تسهيل الولادة", "تيسير الولادة", "تيسير عسر الولادة"]],
  ["الوسواس", ["الوسواس", "الوسوسة", "وسوسة"]],
  ["السجين", ["السجين", "السجن"]],
  ["المحبوس", ["المحبوس", "السجن"]],
  ["المسافر", ["المسافر", "السفر"]],
  ["المديون", ["المديون", "قضاء الدين", "اداء الدين", "الديون"]],
  ["الفقير", ["الفقير", "الفقر", "الرزق", "البركة", "المعيشة"]],
  [["الحامل", "دعاء للحمل"], ["الحامل", "تيسير الولادة", "تيسير عسر الولادة"]],
  ["الحمل", ["الحمل", "الحامل", "تيسير الولادة", "تيسير عسر الولادة"]],
  [["علقمه", "دعاء علقمه", "علقم"], ["دعاء بعد صلاة زيارة عاشوراء"]],
  [["البهاء", "دعاء البهاء"], ["دعاء السحر المعروف في شهر رمضان"]],
  [["المولد النبوي", "مولد النبي", "المولد"], ["ولادة رسول الله"]],
  ["زياره النبي", ["زيارة رسول الله", "زيارة النبي"]],
  ["سوره ياسين", ["سورة يس"]],
  ["ياسين", ["يس"]],
  [["سوره الفاتحه", "سوره الحمد", "الفاتحه"], ["سورة الفاتحة", "الفاتحة", "سورة الحمد", "سور الحمد"]],
  [["سوره الملك", "سوره تبارك"], ["سورة الملك", "سورة تبارك"]],
  [["الامام علي", "علي بن ابي طالب", "الامام علي بن ابي طالب"], ["أمير المؤمنين"]],
  [["الامام علي الرضا", "علي الرضا", "علي بن موسي", "الامام علي بن موسي"], ["الإمام الرضا"]],
  [["الامام علي الهادي", "علي الهادي", "الامام النقي", "علي النقي", "الامام علي النقي"], ["الإمام الهادي"]],
  [["الامام علي السجاد", "علي السجاد", "زين العابدين", "علي بن الحسين", "الامام علي بن الحسين"], ["الإمام السجاد"]],
  [["ابو عبد الله", "ابي عبد الله", "ابا عبد الله", "سيد الشهداء"], ["الإمام الحسين"]],
  [["صاحب الزمان", "امام العصر", "الامام الحجه"], ["الإمام المهدي"]],
  ["الامام المهدي", ["الإمام المهدي", "صاحب الزمان", "صاحب الأمر"]],
  ["الامام التقي", ["الإمام الجواد"]],
  ["صلاه الفجر", ["صلاة الصبح", "صلاة الفجر"]],
  [["تعقيب الفجر", "تعقيبات الفجر"], ["تعقيب صلاة الصبح", "التعقيبات المختصة بصلاة الصبح"]],
  ["نافله الفجر", ["نافلة صلاة الصبح"]],
  [["نافله", "نوافل"], ["نوافل", "نوافلها", "نافلة", "نافلتها"]],
  [["صلاه الرغايب", "صلاه ليله الرغايب"], ["ليلة الرغائب"]],
  [["صلاه الوتيره", "الوتيره"], ["الوتيرة", "صلاة العشاء"]],
  ["الصلوات الشعبانيه", ["صلوات كل يوم من شعبان"]],
  [["الذاكره", "تقويه الذاكره"], ["الحافظة", "النسيان"]],
  ["عاشورا", ["عاشوراء"]],
  [["زياره عاشوراء", "زياره عاشورا"], ["زيارة الإمام الحسين عليه السلام في يوم عاشوراء", "زيارة عاشوراء"]],
  ["دعاء ام داود", ["عمل أم داود"]],
  [["صلاه واجبه", "الصلوات الواجبه"], ["الصلوات اليومية"]],
  ["صلاه الايات", ["صلاة الآيات"]],
  ["الاحتضار", ["المحتضر", "الاحتضار"]],
  ["النوروز", ["النيروز", "النوروز"]],
  ["الموتي", ["الأموات", "الموتى"]],
  ["سوره", ["سورة", "سور", "سورتي"]],
  ["الاخلاص", ["الإخلاص", "التوحيد"]],
  ["التوحيد", ["التوحيد", "الإخلاص"]],
  [["وجع", "اوجاع", "الم", "الالام"], ["وجع", "أوجاع", "ألم", "الآلام"]],
  ["سلمان الفارسي", ["سلمان المحمدي"]],
  ["نافله الليل", ["صلاة الليل"]],
  ["المناجاه الخمس عشر", ["المناجاة الخمس عشرة"]],
  [["موسي بن جعفر", "الامام موسي بن جعفر"], ["الإمام الكاظم"]],
  ["سجود الشكر", ["سجدة الشكر"]],
  ["الخروج من البيت", ["الخروج من المنزل"]],
  [["دعاء الافطار", "عند الافطار"], ["الإفطار"]],
  ["المعوذتان", ["المعوذتين"]],
  [["استخاره بالسبحه", "استخاره بالمسبحه", "السبحه", "المسبحه"], ["الاستخارة بالتسبيح"]],
  ["البتول", ["فاطمة الزهراء"]],
  ["دعاء علي الظالم", ["المظلوم", "الظالم"]],
  ["الظالم", ["الظالم", "المظلوم"]],
  [["العدو", "الاعداء", "دعاء علي الاعداء", "علي الاعداء"], ["العدو", "الأعداء", "الظالم", "المظلوم"]],
  [["المجتبي", "الحسن المجتبي", "الامام الحسن المجتبي"], ["الإمام الحسن"]],
  [["الحاجه", "حاجه", "الحوايج", "حوايج"], ["الحاجة", "الحوائج"]],
  [["قضاء الحاجه", "قضاء الحوايج"], ["قضاء الحاجة", "قضاء الحوائج"]],
  [["الصلاه علي النبي", "الصلاه علي محمد"], ["صلوات على النبي", "الصلاة على النبي"]],
  ["الهي عظم البلاء", ["عظم البلاء"]],
  [["دعاء كميل بن زياد", "كميل بن زياد"], ["دعاء كميل"]],
  ["مقبره", ["القبور", "قبور المؤمنين", "أهل القبور"]],
  ["مولود", ["الولادة", "ولدها", "العقيقة", "الذرية"]],
  ["العسكريين", ["الإمام الهادي والإمام العسكري"]],
  ["زياره العسكريين", ["زيارة الإمام الهادي والإمام العسكري"]],
  ["يوم النوروز", ["عيد النيروز", "يوم النيروز"]],
  ["ليله 19", ["ليلة التاسع عشر"]],
  ["ليله 21", ["ليلة الحادي والعشرين"]],
  ["ليله 23", ["الليلة الثالثة والعشرين"]],
  ["صلاه ليله القدر", ["الأعمال المشتركة لليالي القدر", "أعمال ليلة التاسع عشر", "أعمال ليلة الحادي والعشرين", "أعمال الليلة الثالثة والعشرين"]],
  ["اللهم كن لوليك", ["دعاء لإمام الزمان عجّل الله تعالى فرجه", "بقية أعمال الليلة الثالثة والعشرين"]],
  ["دعاء صفوان", ["دعاء بعد صلاة زيارة عاشوراء", "خبر صفوان"]],
  [["دعاء الفرج", "ادعيه الفرج"], ["دعاء الفرج", "دعاء عظم البلاء", "أدعية الفرج"]],
  ["صلاه قضاء الحاجه", ["صلاة الحاجة"]],
  ["جمادي الثانيه", ["جمادى الآخرة"]],
  ["قبل الصلاه", ["قبل الصلاة"]],
  ["دعاء بعد الفجر", ["تعقيب صلاة الصبح", "التعقيبات المختصة بصلاة الصبح", "بعد صلاة الصبح"]],
  ["دعاء بعد الظهر", ["تعقيب صلاة الظهر", "صلاة الظهر وتعقيباتها"]],
  ["دعاء بعد العصر", ["تعقيب صلاة العصر", "صلاة العصر وتعقيباتها"]],
  ["دعاء بعد المغرب", ["تعقيب صلاة المغرب", "صلاة المغرب وتعقيباتها"]],
  ["دعاء بعد العشاء", ["تعقيب صلاة العشاء", "صلاة العشاء وتعقيباتها"]],
  ["زياره اهل القبور", ["زيارة قبور المؤمنين", "أهل القبور"]],
  ["صلاه الهديه للميت", ["صلاة الهدية", "صلاة ليلة الدفن"]],
  ["السور والايات", ["القرآن", "السور والآيات", "خواص السور"]],
  ["العافيه", ["العافية", "الشفاء", "المرض"]],
  ["التوبه", ["التوبة", "الاستغفار"]],
  ["البركه", ["البركة", "الرزق"]],
  ["التهجد", ["التهجد", "صلاة الليل"]],
  ["الطهاره", ["الطهارة", "الوضوء"]],
  ["الضرس", ["الأسنان", "الضرس"]],
  ["ما بين الطلوعين", ["بين الطلوعين", "طلوع الفجر"]],
  ["ما بين الغروب", ["غروب الشمس", "صلاة المغرب"]],
  ["الصوم", ["الصيام", "الصوم"]],
  [["القلق", "التوتر"], ["الاضطراب", "الهم والغم", "ضيق النفس", "القلق", "التوتر"]],
  [["الضيق النفسي", "ضيق الصدر"], ["ضيق النفس", "الهم والغم", "الكرب", "الاضطراب"]],
  [["الاكتئاب", "الكآبة"], ["الهم والغم", "الحزن", "ضيق النفس", "الاضطراب"]],
  [["الفزع", "الهلع"], ["الخوف", "الهول", "الاضطراب", "الفزع", "الهلع"]],
  ["فطور", ["الإفطار"]],
  ["الذكاء", ["الفهم", "الحافظة", "النسيان", "العلم"]],
  ["الانتباه من النوم", ["الاستيقاظ", "النوم"]],
  [["رقيه", "الرقيه", "رقيه شرعيه"], ["عوذة", "حرز"]],
  ["قيام الليل", ["صلاة الليل"]],
  ["الباقيات الصالحات", ["التسبيحات الأربع"]],
  ["توسعه الرزق", ["سعة الرزق", "الرزق"]],
  ["تسهيل الامور", ["التيسير", "قضاء الحوائج"]],
  ["الوقايه من البلاء", ["دفع البلاء"]]
];

const MORPHOLOGICAL_EQUIV_GROUPS = [
  ["الهم", "هموم"],
  ["غم", "غموم"],
  ["كرب", "كربة", "كروب"],
  ["ذنب", "ذنوب"],
  ["بلاء", "بلايا", "بليات"],
  ["ظالم", "ظالمين", "ظلمة", "مظلوم"],
  ["مؤمن", "مؤمنين", "مؤمنات"],
  ["صحة", "عافية", "شفاء"],
  ["مرض", "مريض", "مرضى", "أمراض"],
  ["ميت", "أموات"],
  ["تعقيب", "تعقيبات"],
  ["ركعة", "ركعات"],
  ["معصوم", "معصومين"],
  ["إمام", "أئمة"],
  ["قبر", "قبور"],
  ["سجود", "سجدة"],
  ["ولد", "أولاد"],
  ["مسجد", "مساجد"],
  ["شيطان", "شياطين"],
  ["ساحر", "سحرة"],
  ["حرز", "أحراز"],
  ["مناجاة", "مناجيات"],
  ["تعويذ", "تعويذة", "تعويذات", "عوذة", "عوذات"],
  ["تسبيح", "تسبيحة", "تسبيحات"],
  ["زيارة", "زيارات"],
  ["تهليل", "تهليلات"],
  ["آية", "آيات"],
  ["أدب", "آداب"],
  ["حكم", "أحكام"],
  ["فضيلة", "فضائل"],
  ["خاصية", "خواص"],
  ["منسك", "مناسك"]
];

const SEARCH_QUERY_SYNONYMS = Object.create(null);
const mergeSynonymTargets = (key, targets) => {
  const existing = SEARCH_QUERY_SYNONYMS[key];
  if (!existing) {
    SEARCH_QUERY_SYNONYMS[key] = Array.from(new Set(targets));
    return;
  }
  const merged = [...existing];
  for (const t of targets) {
    if (!merged.includes(t)) merged.push(t);
  }
  SEARCH_QUERY_SYNONYMS[key] = merged;
};
for (const [aliases, targets] of SEARCH_SYNONYM_GROUPS) {
  if (Array.isArray(aliases)) {
    for (const alias of aliases) mergeSynonymTargets(normAr(alias), targets);
  } else {
    mergeSynonymTargets(normAr(aliases), targets);
  }
}
for (const group of MORPHOLOGICAL_EQUIV_GROUPS) {
  for (const term of group) {
    const k = normAr(term);
    const defKey = k.startsWith("ال") ? k : `ال${k}`;
    if (Object.hasOwn(SEARCH_QUERY_SYNONYMS, defKey)) {
      mergeSynonymTargets(defKey, group);
    } else {
      mergeSynonymTargets(k, group);
    }
  }
}
for (const key of Object.keys(SEARCH_QUERY_SYNONYMS)) {
  SEARCH_QUERY_SYNONYMS[key] = Object.freeze(SEARCH_QUERY_SYNONYMS[key]);
}
Object.freeze(SEARCH_QUERY_SYNONYMS);

const MAX_SYNONYM_PHRASE_TOKENS = Object.keys(SEARCH_QUERY_SYNONYMS).reduce(
  (max, key) => Math.max(max, key.split(" ").length),
  1
);

const searchArWordRegexCache = new Map();
const ROOT_HAMZA_AL_LEXEMES = new Set(["اله", "الهي", "الم", "الي"]);
const PROTECTED_DEF_AL_LEXEMES = new Set(["الله", "اللهم", "الذي", "التي", "الذين", "الهم", "الان", "الام", "الالام", "الحسن", "العلي", "الاحد"]);
const PROCLITIC_CHARS = new Set(["و", "ف", "ب", "ل", "ك"]);
const SHORT_PROCLITIC_DEVOTIONAL_STEMS = new Set(["غم", "هم"]);
const PROTECTED_PROCLITIC_LEXEMES = new Set([
  "والد", "والده", "والدي", "والدين", "والديه",
  "واحد", "واحده", "بعيد", "بعيده", "كانت", "كانوا", "وداع", "بالغ",
  "فدا", "وحده", "وعيد", "لعنه"
]);

function isProtectedAlLexeme(term) {
  return PROTECTED_DEF_AL_LEXEMES.has(term) || PROTECTED_PROCLITIC_LEXEMES.has(term) || ROOT_HAMZA_AL_LEXEMES.has(term);
}

function stripDefiniteAl(term) {
  return term && term.startsWith("ال") && term.length > 2 ? term.slice(2) : null;
}

function normalizeArQueryProclitic(term) {
  if (!term || term.includes(" ")) return term;
  if (term.length === 3) {
    if ((term[0] === "و" || term[0] === "ف") && SHORT_PROCLITIC_DEVOTIONAL_STEMS.has(term.slice(1))) {
      return term.slice(1);
    }
    return term;
  }
  if (term.length < 4) return term;
  if (isProtectedAlLexeme(term)) return term;
  if (term.startsWith("لل")) return `ال${term.slice(2)}`;
  const first = term[0];
  if (!PROCLITIC_CHARS.has(first)) return term;
  if (first === "و" || first === "ف") {
    const rest = term.slice(1);
    if (PROTECTED_PROCLITIC_LEXEMES.has(rest)) {
      return rest;
    }
    if (term.startsWith("لل", 1) && term.length >= 5) {
      return `ال${term.slice(3)}`;
    }
    if (PROCLITIC_CHARS.has(term[1]) && term.startsWith("ال", 2)) {
      const tail = term.slice(2);
      if (term.length >= 6 || ROOT_HAMZA_AL_LEXEMES.has(tail)) {
        return tail;
      }
      return term;
    }
  }
  if (term.startsWith("ال", 1)) {
    const tail = term.slice(1);
    if (term.length >= 5 || ROOT_HAMZA_AL_LEXEMES.has(tail)) {
      return tail;
    }
    return term;
  }
  return term.slice(1);
}

function lookupSynonymDirectOrDefToggle(term) {
  if (!term) return null;
  if (Object.hasOwn(SEARCH_QUERY_SYNONYMS, term)) {
    return { key: term, syns: SEARCH_QUERY_SYNONYMS[term] };
  }
  if (!term.includes(" ")) {
    const bare = stripDefiniteAl(term);
    const alt = bare !== null ? bare : `ال${term}`;
    if (Object.hasOwn(SEARCH_QUERY_SYNONYMS, alt)) {
      return { key: alt, syns: SEARCH_QUERY_SYNONYMS[alt] };
    }
  }
  return null;
}

function getTokenSynonymCandidates(tok) {
  const cands = [tok];
  const push = v => {
    if (v && !cands.includes(v)) cands.push(v);
  };
  push(normalizeArQueryProclitic(tok));
  if (tok.length >= 3 && PROCLITIC_CHARS.has(tok[0]) && !isProtectedAlLexeme(tok)) {
    if (tok.length === 3 || tok.startsWith("لل")) {
      push(tok.slice(1));
    } else if ((tok[0] === "و" || tok[0] === "ف") && tok.startsWith("لل", 1) && tok.length >= 5) {
      push(tok.slice(2));
    }
  }
  const baseLen = cands.length;
  for (let i = 0; i < baseLen; i++) {
    const c = cands[i];
    const bare = stripDefiniteAl(c);
    if (bare !== null) push(bare);
    else if (c.length >= 2) push(`ال${c}`);
  }
  return cands;
}

const DEFINITE_ONLY_SYNONYM_KEYS = new Set(["الصلاه علي النبي", "الصلاه علي محمد"]);

function lookupMultiWordSynonyms(parts, idx, prefix) {
  const cands = getTokenSynonymCandidates(parts[idx]);
  const isLast = idx === parts.length - 1;
  for (let i = 0; i < cands.length; i++) {
    const phrase = prefix ? `${prefix} ${cands[i]}` : cands[i];
    if (isLast) {
      if (Object.hasOwn(SEARCH_QUERY_SYNONYMS, phrase)) {
        if (DEFINITE_ONLY_SYNONYM_KEYS.has(phrase) && !normalizeArQueryProclitic(parts[0]).startsWith("ال")) {
          continue;
        }
        return { key: phrase, syns: SEARCH_QUERY_SYNONYMS[phrase] };
      }
    } else {
      const hit = lookupMultiWordSynonyms(parts, idx + 1, phrase);
      if (hit) return hit;
    }
  }
  return null;
}

function lookupSearchSynonyms(normTerm) {
  if (!normTerm) return null;
  const direct = lookupSynonymDirectOrDefToggle(normTerm);
  if (direct) return direct;
  if (!normTerm.includes(" ")) {
    const lookupTerm = normalizeArQueryProclitic(normTerm);
    if (lookupTerm !== normTerm) {
      return lookupSynonymDirectOrDefToggle(lookupTerm);
    }
    return null;
  }
  const parts = normTerm.split(" ");
  if (parts.length < 2 || parts.length > MAX_SYNONYM_PHRASE_TOKENS) return null;
  return lookupMultiWordSynonyms(parts, 0, "");
}

function escapeSearchRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildArWordTokenPattern(rawToken) {
  const isDoubleLam = !isProtectedAlLexeme(rawToken) && (
    (rawToken.startsWith("لل") && rawToken.length >= 4) ||
    ((rawToken[0] === "و" || rawToken[0] === "ف") && rawToken.startsWith("لل", 1) && rawToken.length >= 5)
  );
  if (isDoubleLam) {
    const tail = rawToken.startsWith("لل") ? rawToken.slice(2) : rawToken.slice(3);
    if (!PROTECTED_DEF_AL_LEXEMES.has(`ال${tail}`)) {
      const tailEsc = escapeSearchRegex(tail);
      const pattern = tail.length >= 3
        ? `(?:و|ف|ب|ل|ك)?(?:ال|لل)?ل?${tailEsc}`
        : `(?:(?:و|ف|ب|ل|ك)?(?:ال|لل)?ل|(?:(?:و|ف|ب|ل|ك)?ال|لل)?)${tailEsc}`;
      return { pattern, stem: tail };
    }
  }
  const normalizedTerm = normalizeArQueryProclitic(rawToken);
  const escaped = escapeSearchRegex(normalizedTerm);
  const isIndefiniteProcliticStrip =
    normalizedTerm !== rawToken &&
    normalizedTerm === rawToken.slice(1) &&
    !rawToken.startsWith("ال", 1);
  if (isIndefiniteProcliticStrip) {
    const procliticEsc = escapeSearchRegex(rawToken[0]);
    if (normalizedTerm.length >= 4 || (normalizedTerm.length === 3 && normalizedTerm.endsWith("ا"))) {
      return {
        pattern: `(?:و|ف|ب|ل|ك)?(?:ال|لل)?(?:${procliticEsc})?${escaped}`,
        stem: normalizedTerm
      };
    }
    const rawEsc = escapeSearchRegex(rawToken);
    const stemPrefix = rawToken[0] === "و" ? "و" : `و|${procliticEsc}`;
    const defOpt = SHORT_PROCLITIC_DEVOTIONAL_STEMS.has(normalizedTerm) ? "(?:ال|لل)?" : "";
    return {
      pattern: `(?:(?:و|ف|ب|ل|ك)?(?:ال|لل)?${rawEsc}|(?:${stemPrefix})?${defOpt}${escaped})`,
      stem: normalizedTerm
    };
  }
  const bareDef = ROOT_HAMZA_AL_LEXEMES.has(normalizedTerm) ? null : stripDefiniteAl(normalizedTerm);
  const hasDefPrefix = bareDef !== null;
  const canStripDefinite =
    hasDefPrefix &&
    normalizedTerm.length >= 5 &&
    !PROTECTED_DEF_AL_LEXEMES.has(normalizedTerm);
  const canBareShortDefinite =
    hasDefPrefix &&
    normalizedTerm.length === 4 &&
    !PROTECTED_DEF_AL_LEXEMES.has(normalizedTerm);
  const stem = hasDefPrefix ? bareDef : normalizedTerm;
  const bareLamAlt = stem.startsWith("ل") ? "|ل" : "";
  const pattern = canStripDefinite
    ? `(?:و|ف|ب|ل|ك)?(?:ال|لل)?${escaped.slice(2)}`
    : canBareShortDefinite
      ? `(?:(?:و|ف|ب|ل|ك)?ال|لل${bareLamAlt})?${escaped.slice(2)}`
      : hasDefPrefix
        ? `(?:(?:و|ف|ب|ل|ك)?ال|لل${bareLamAlt})${escaped.slice(2)}`
        : `(?:و|ف|ب|ل|ك)?(?:ال|لل)?${escaped}`;
  return { pattern, stem };
}

function getArWordRegexEntry(term) {
  let entry = searchArWordRegexCache.get(term);
  if (!entry) {
    const rawTokens = term.split(/\s+/).filter(Boolean);
    const patterns = [];
    const parts = [];
    for (let i = 0; i < rawTokens.length; i++) {
      const { pattern, stem } = buildArWordTokenPattern(rawTokens[i]);
      patterns.push(pattern);
      if (stem) parts.push(stem);
    }
    const body = patterns.join("\\s+");
    entry = {
      re: new RegExp(`(?:^|[\\s،.:؛()«»\\-/])${body}(?=$|[\\s،.:؛()«»\\-/])`),
      prefixRe: new RegExp(`^${body}(?=$|[\\s،.:؛()«»\\-/])`),
      stem: parts.length === 1 ? parts[0] : "",
      parts
    };
    searchArWordRegexCache.set(term, entry);
  }
  return entry;
}

function matchesArRegexEntry(text, term, usePrefix) {
  if (!text || !term) return false;
  const entry = getArWordRegexEntry(term);
  if (entry.stem) {
    if (!text.includes(entry.stem)) return false;
  } else if (entry.parts.length > 1) {
    for (let i = 0; i < entry.parts.length; i++) {
      if (!text.includes(entry.parts[i])) return false;
    }
  }
  return usePrefix ? entry.prefixRe.test(text) : entry.re.test(text);
}

function matchesArWord(text, term) {
  return matchesArRegexEntry(text, term, false);
}

function matchesArPrefix(text, term) {
  return matchesArRegexEntry(text, term, true);
}

function matchesAllArWords(text, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!matchesArWord(text, tokens[i])) return false;
  }
  return true;
}

function isExpandedQuerySpec(querySpec) {
  return Boolean(querySpec && (querySpec.phraseStrings || querySpec.tokenGroups));
}

const NON_LITERAL_STANDALONE_SYNONYM_KEYS = new Set(["امتحان", "الامتحان", "الامام علي", "للسحر", "وللسحر", "فللسحر"]);
const OTHER_IMAM_ALI_FOLLOWERS = new Set(["رضا", "هادي", "نقي", "سجاد", "زين", "بن"]);

function isOtherImamAliFollower(nextTok) {
  if (!nextTok) return false;
  const nextNorm = normalizeArQueryProclitic(nextTok);
  return OTHER_IMAM_ALI_FOLLOWERS.has(stripDefiniteAl(nextNorm) ?? nextNorm);
}

function isImamAliFollowedByOtherImam(tokens, spanStart, spanLen) {
  if (spanLen !== 2) return false;
  const nextTok = tokens[spanStart + 2];
  if (!nextTok) return false;
  const firstNorm = normalizeArQueryProclitic(tokens[spanStart]);
  const secondNorm = normalizeArQueryProclitic(tokens[spanStart + 1]);
  if ((firstNorm !== "الامام" && firstNorm !== "امام") || secondNorm !== "علي") return false;
  return isOtherImamAliFollower(nextTok);
}
const GENERIC_DEVOTIONAL_FORM_WORDS = new Set([
  "دعا", "ادعيه", "صلاه", "صلوات", "عمل", "اعمال", "ذكر", "اذكار"
]);

function matchesProcliticTokenSet(tok, tokenSet) {
  if (!tok) return false;
  const norm = normalizeArQueryProclitic(tok);
  return tokenSet.has(norm) || tokenSet.has(stripDefiniteAl(norm));
}

function isGenericDevotionalFormWord(tok) {
  return matchesProcliticTokenSet(tok, GENERIC_DEVOTIONAL_FORM_WORDS);
}

function isNonLiteralSynonymKey(canonicalKey) {
  return NON_LITERAL_STANDALONE_SYNONYM_KEYS.has(canonicalKey);
}

function buildSynonymTokenAlts(syns, literalTerm = "") {
  const seen = new Set();
  const alts = [];
  for (let i = 0; i < syns.length; i++) {
    const normSyn = normArSearch(syns[i]);
    if (!normSyn || seen.has(normSyn)) continue;
    seen.add(normSyn);
    alts.push(normSyn.startsWith("سور ") ? normSyn.split(" ") : (normSyn.includes(" ") ? normSyn : [normSyn]));
  }
  if (literalTerm && !seen.has(literalTerm)) {
    seen.add(literalTerm);
    alts.push(literalTerm.includes(" ") ? literalTerm : [literalTerm]);
  }
  return alts;
}

const ARABIC_PREPOSITION_STOPWORDS = new Set(["من", "عن", "في"]);
const PROTECTION_AILMENT_IDAFA_TOPICS = new Set(["حمي", "صداع", "حسد", "عين", "شقيقه", "عقرب", "سباع"]);
const SOFT_DUA_OCCASION_OR_VEIL_TOKENS = new Set(["يوم", "ليله", "شهر", "عيد", "حجاب"]);

function isLeadingPurposeOrContextToken(tok, tokenCount, leadTok = "") {
  if (!tok) return false;
  if (tok === "عند") return true;
  if (tokenCount >= 3 && ARABIC_PREPOSITION_STOPWORDS.has(tok)) return true;
  if ((leadTok === "دعا" || leadTok === "الدعا") && SOFT_DUA_OCCASION_OR_VEIL_TOKENS.has(stripDefiniteAl(tok) ?? tok)) return true;
  if (tok.startsWith("ليل") || tok.startsWith("لليل")) return false;
  if (tok.startsWith("لل") && tok.length >= 4) return true;
  if (tokenCount >= 3 && tok.startsWith("ل") && tok.length >= 4 && !PROTECTED_PROCLITIC_LEXEMES.has(tok)) return true;
  if (tokenCount === 2 && (leadTok === "دعا" || leadTok === "الدعا") && PROTECTION_AILMENT_IDAFA_TOPICS.has(stripDefiniteAl(tok))) return true;
  return false;
}

function tokenizeRawArabicQuery(rawQuery) {
  if (typeof rawQuery !== "string" || !rawQuery) return [];
  const stripped = rawQuery.replace(/[\u064b-\u065f\u0670\u0640]/g, "");
  return finalizeArSearch(stripped).split(" ").filter(Boolean);
}

function deriveQuerySpecFlags(queryNorm, tokens) {
  const safeTokens = Array.isArray(tokens) ? tokens : [];
  const firstTok = safeTokens.length >= 2 ? safeTokens[0] : "";
  return {
    useSpecificGlobal: shouldUseSpecificGlobalHaystack({ tokens: safeTokens }),
    hasProcliticSorcery: Boolean(queryNorm && /(?:^|\s)(?:و|ف)?للسحر(?=$|\s)/.test(queryNorm)),
    excludeImamAskari: Boolean(queryNorm && /(?:^|\s)(?:الامام\s+)?(?:الحسن\s+)?المجتبي(?=$|\s)/.test(queryNorm)),
    excludeFuneralCarrying: Boolean(
      queryNorm &&
      /(?:^|\s)(?:[وفبلك]?ال|[وفبلك])?حمل(?=$|\s)/.test(queryNorm) &&
      !/(?:^|\s)(?:[وفبلك]?ال|[وفبلك])?(?:جنازه|ميت|موت|دفن)(?=$|\s)/.test(queryNorm)
    ),
    firstTok,
    hasLeadingType: Boolean(firstTok && isLeadingDevotionalTypeToken(firstTok))
  };
}

function buildExpandedQueryGroups(rawQuery) {
  const rawStr = typeof rawQuery === "string" ? rawQuery : "";
  const q = normArSearch(rawStr);
  if (!q) return null;
  const queryNormBase = stripDefiniteArticle(q);
  const tokens = q.split(" ").filter(Boolean);
  if (!tokens.length) return null;
  const rawTokens = tokenizeRawArabicQuery(rawStr);
  const specFlags = deriveQuerySpecFlags(q, tokens);

  const phraseMatch = lookupSearchSynonyms(q);
  if (phraseMatch && Array.isArray(phraseMatch.syns) && phraseMatch.syns.length) {
    const seen = new Set();
    const phraseStrings = [];
    const phraseAlts = [];
    for (let i = 0; i < phraseMatch.syns.length; i++) {
      const normSyn = normArSearch(phraseMatch.syns[i]);
      if (!normSyn || seen.has(normSyn)) continue;
      seen.add(normSyn);
      phraseStrings.push(normSyn);
      phraseAlts.push(normSyn.split(" ").filter(Boolean));
    }
    if (!isNonLiteralSynonymKey(phraseMatch.key) && !seen.has(q)) {
      seen.add(q);
      phraseStrings.push(q);
      phraseAlts.push(tokens);
    }
    return { queryNorm: q, queryNormBase, tokens, phraseStrings, phraseAlts, tokenGroups: null, ...specFlags };
  }

  const isStopwordAt = idx => {
    if (idx >= tokens.length - 1) return false;
    const tok = tokens[idx];
    if (ARABIC_PREPOSITION_STOPWORDS.has(tok)) return true;
    if (tok === "علي") {
      const rawTok = rawTokens.length === tokens.length ? rawTokens[idx] : "";
      return rawTok.endsWith("ى") && !isOtherImamAliFollower(tokens[idx + 1]);
    }
    return false;
  };

  const isLeadingVocative =
    tokens.length >= 2 &&
    tokens[0] === "يا" &&
    !ARABIC_PREPOSITION_STOPWORDS.has(tokens[1]);
  const isSoftLeadingForm =
    tokens.length >= 2 &&
    isGenericDevotionalFormWord(tokens[0]) &&
    isLeadingPurposeOrContextToken(tokens[1], tokens.length, tokens[0]);
  const startIdx = (isSoftLeadingForm || isLeadingVocative) ? 1 : 0;
  let hasNonStopwordContent = false;
  for (let j = startIdx; j < tokens.length; j++) {
    if (!isStopwordAt(j)) {
      hasNonStopwordContent = true;
      break;
    }
  }
  let hasExpansion = isSoftLeadingForm || isLeadingVocative;
  const tokenGroups = [];
  for (let i = startIdx; i < tokens.length; ) {
    let matchedSpan = 0;
    const maxSpan = Math.min(MAX_SYNONYM_PHRASE_TOKENS, tokens.length - i);
    for (let spanLen = maxSpan; spanLen >= 2; spanLen--) {
      if (isImamAliFollowedByOtherImam(tokens, i, spanLen)) continue;
      const subPhrase = tokens.slice(i, i + spanLen).join(" ");
      const subMatch = lookupSearchSynonyms(subPhrase);
      if (subMatch && Array.isArray(subMatch.syns) && subMatch.syns.length) {
        hasExpansion = true;
        tokenGroups.push(buildSynonymTokenAlts(subMatch.syns, isNonLiteralSynonymKey(subMatch.key) ? "" : subPhrase));
        matchedSpan = spanLen;
        break;
      }
    }
    if (matchedSpan > 0) {
      i += matchedSpan;
      continue;
    }
    const tok = tokens[i];
    if (hasNonStopwordContent && isStopwordAt(i)) {
      hasExpansion = true;
      i++;
      continue;
    }
    const tokMatch = lookupSearchSynonyms(tok);
    if (tokMatch && Array.isArray(tokMatch.syns) && tokMatch.syns.length) {
      hasExpansion = true;
      const suppressLiteral = isNonLiteralSynonymKey(tokMatch.key) &&
        tokens.every((other, idx) => idx === i || isGenericDevotionalFormWord(other));
      tokenGroups.push(buildSynonymTokenAlts(tokMatch.syns, suppressLiteral ? "" : tok));
    } else {
      tokenGroups.push([[tok]]);
    }
    i++;
  }
  return { queryNorm: q, queryNormBase, tokens, isSoftLeadingForm, phraseStrings: null, phraseAlts: null, tokenGroups: hasExpansion ? tokenGroups : null, ...specFlags };
}

function matchesTokenGroupAlt(text, alt) {
  return typeof alt === "string" ? matchesArWord(text, alt) : matchesAllArWords(text, alt);
}

function matchesExpandedQuery(text, querySpec) {
  if (!querySpec) return true;
  if (!text) return false;
  if (querySpec.phraseStrings) {
    for (let i = 0; i < querySpec.phraseStrings.length; i++) {
      if (matchesArWord(text, querySpec.phraseStrings[i])) return true;
    }
    if (querySpec.phraseAlts) {
      for (let i = 0; i < querySpec.phraseAlts.length; i++) {
        const alt = querySpec.phraseAlts[i];
        if (alt.length >= 2 && alt[0] === "سور" && matchesAllArWords(text, alt)) return true;
      }
    }
    return false;
  }
  if (!querySpec.tokenGroups) {
    return matchesAllArWords(text, querySpec.tokens);
  }
  for (let i = 0; i < querySpec.tokenGroups.length; i++) {
    const alts = querySpec.tokenGroups[i];
    let matched = false;
    for (let j = 0; j < alts.length; j++) {
      if (matchesTokenGroupAlt(text, alts[j])) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }
  return true;
}

const BROAD_SHELF_QUERY_TOKENS = new Set(["خواص", "السور", "سور", "الحوايج", "حوايج", "الحاجه", "حاجه", "الفرج", "فرج"]);
const LEADING_DEVOTIONAL_TYPES = new Set([
  "زياره", "صلاه", "دعا", "مناجاه", "حرز", "عوذه", "تسبيح", "تعقيب", "سوره", "اعمال", "صلوات"
]);

function isLeadingDevotionalTypeToken(tok) {
  return matchesProcliticTokenSet(tok, LEADING_DEVOTIONAL_TYPES);
}

function shouldUseSpecificGlobalHaystack(querySpec) {
  if (!querySpec || !Array.isArray(querySpec.tokens) || !querySpec.tokens.length) return false;
  for (let i = 0; i < querySpec.tokens.length; i++) {
    const norm = normalizeArQueryProclitic(querySpec.tokens[i]);
    if (BROAD_SHELF_QUERY_TOKENS.has(norm)) return false;
  }
  return true;
}

const SAHAR_DAWN_TAG_RE = /(?:^|[\s،.:؛()«»\-/])(?:وقت السحر|اسحار رمضان)(?=$|[\s،.:؛()«»\-/])/;
const IMAM_ASKARI_TAG_RE = /(?:الامام الحسن العسكري|الامام العسكري)/;
const FUNERAL_CARRYING_RE = /حمل الجنازه/;
const ARABIC_WEEKDAY_PREFIX_RE = /^يوم (?:الاحد|الاثنين|الثلاثا|الاربعا|الخميس|الجمعه|السبت)\s+/;

function isExactFacetMatch(sf, querySpec) {
  const qNorm = querySpec && typeof querySpec.queryNorm === "string" ? querySpec.queryNorm : "";
  if (!sf || !qNorm) return false;
  if (sf._sType === qNorm || sf._sShelf === qNorm) return true;
  const qBase = typeof querySpec.queryNormBase === "string" ? querySpec.queryNormBase : stripDefiniteArticle(qNorm);
  if (!qBase) return false;
  const typeBase = typeof sf._sTypeBase === "string" ? sf._sTypeBase : (sf._sType ? stripDefiniteArticle(sf._sType) : "");
  const shelfBase = typeof sf._sShelfBase === "string" ? sf._sShelfBase : (sf._sShelf ? stripDefiniteArticle(sf._sShelf) : "");
  return typeBase === qBase || shelfBase === qBase;
}

function matchesItemSearchQuery(searchFields, querySpec, extraGlobalText = "") {
  if (!querySpec) return true;
  if (!searchFields) return false;
  if (querySpec.hasProcliticSorcery || querySpec.excludeImamAskari || querySpec.excludeFuneralCarrying) {
    const fullHay = typeof searchFields._sGlobal === "string" ? searchFields._sGlobal : "";
    if (querySpec.hasProcliticSorcery && SAHAR_DAWN_TAG_RE.test(fullHay) && !/ابطال السحر/.test(fullHay)) return false;
    if (querySpec.excludeImamAskari && IMAM_ASKARI_TAG_RE.test(fullHay)) return false;
    if (querySpec.excludeFuneralCarrying && FUNERAL_CARRYING_RE.test(fullHay)) return false;
  }
  if (isExactFacetMatch(searchFields, querySpec)) {
    return true;
  }
  const wantSpecific = typeof querySpec.useSpecificGlobal === "boolean"
    ? querySpec.useSpecificGlobal
    : shouldUseSpecificGlobalHaystack(querySpec);
  const useSpecific = wantSpecific && typeof searchFields._sSpecificGlobal === "string";
  const baseGlobal = useSpecific
    ? searchFields._sSpecificGlobal
    : (typeof searchFields._sGlobal === "string" ? searchFields._sGlobal : "");
  const globalHay = extraGlobalText ? (baseGlobal ? `${baseGlobal} ${extraGlobalText}` : extraGlobalText) : baseGlobal;
  return matchesExpandedQuery(globalHay, querySpec);
}

function titleMatchRankExpanded(titleNorm, querySpec) {
  if (!querySpec || !titleNorm) return 0;
  let best = titleMatchRank(titleNorm, querySpec.tokens);
  if (best === 2) return 2;
  if (querySpec.phraseAlts) {
    for (let i = 0; i < querySpec.phraseAlts.length; i++) {
      const r = titleMatchRank(titleNorm, querySpec.phraseAlts[i]);
      if (r > best) best = r;
      if (best === 2) return 2;
    }
    return best;
  }
  if (!querySpec.tokenGroups) return best;
  let hits = 0;
  for (let i = 0; i < querySpec.tokenGroups.length; i++) {
    const alts = querySpec.tokenGroups[i];
    for (let j = 0; j < alts.length; j++) {
      if (matchesTokenGroupAlt(titleNorm, alts[j])) {
        hits++;
        break;
      }
    }
  }
  if (hits === querySpec.tokenGroups.length) return 2;
  if (hits > 0 && best < 1) return 1;
  return best;
}

function titleMatchTierExpanded(titleNorm, querySpec) {
  if (!querySpec || !titleNorm) return 0;
  const queryNorm = typeof querySpec.queryNorm === "string"
    ? querySpec.queryNorm
    : (Array.isArray(querySpec.tokens) ? querySpec.tokens.join(" ") : "");
  if (queryNorm && titleNorm === queryNorm) return 4;
  const fallbackFlags = (
    typeof querySpec.hasProcliticSorcery === "boolean" &&
    typeof querySpec.firstTok === "string" &&
    typeof querySpec.hasLeadingType === "boolean"
  ) ? null : deriveQuerySpecFlags(queryNorm, querySpec.tokens);
  const hasProcliticSorcery = typeof querySpec.hasProcliticSorcery === "boolean" ? querySpec.hasProcliticSorcery : fallbackFlags.hasProcliticSorcery;
  const firstTok = typeof querySpec.firstTok === "string" ? querySpec.firstTok : fallbackFlags.firstTok;
  const hasLeadingType = typeof querySpec.hasLeadingType === "boolean" ? querySpec.hasLeadingType : fallbackFlags.hasLeadingType;
  const isSaharDawnTitle = hasProcliticSorcery && /(?:^|\s)السحر(?=$|\s)/.test(titleNorm) && !/(?:ابطال|دفع)\s+السحر/.test(titleNorm);
  const titleWithoutWeekday = titleNorm.replace(ARABIC_WEEKDAY_PREFIX_RE, "");
  const hasWeekdayPrefix = titleWithoutWeekday !== titleNorm;
  const matchesPrefixWithWeekday = phrase => matchesArPrefix(titleNorm, phrase) || (hasWeekdayPrefix && matchesArPrefix(titleWithoutWeekday, phrase));
  const titleStartsWithLeadType = hasLeadingType && matchesArPrefix(titleNorm, firstTok);
  const literalRank = isSaharDawnTitle ? 0.5 : titleMatchRank(titleNorm, querySpec.tokens);
  const expandedRank = isSaharDawnTitle ? 0.5 : titleMatchRankExpanded(titleNorm, querySpec);

  // Interleaved literal > equivalent-synonym tiers (keeping exact self-title tier at 4)
  if (querySpec.phraseStrings) {
    for (let i = 0; i < querySpec.phraseStrings.length; i++) {
      if (titleNorm === querySpec.phraseStrings[i]) return 3.9;
    }
  }
  if (!isSaharDawnTitle && titleStartsWithLeadType && titleNorm.startsWith("الزياره المطلقه ")) {
    if (literalRank === 2) return 3.75;
    if (expandedRank === 2) return 3.65;
  }
  if (!isSaharDawnTitle && queryNorm && queryNorm.includes(" ") && matchesPrefixWithWeekday(queryNorm)) {
    return 3.5;
  }
  if (querySpec.phraseStrings) {
    for (let i = 0; i < querySpec.phraseStrings.length; i++) {
      const p = querySpec.phraseStrings[i];
      if (p.includes(" ") && matchesPrefixWithWeekday(p)) {
        return literalRank > 0 ? 3.45 : 3.4;
      }
    }
  }
  if (!isSaharDawnTitle && titleStartsWithLeadType && literalRank === 2) {
    return 3.25;
  }
  if (!isSaharDawnTitle && titleStartsWithLeadType && expandedRank === 2) {
    return 3.15;
  }
  if (!isSaharDawnTitle && queryNorm && matchesArWord(titleNorm, queryNorm)) {
    return hasLeadingType && !titleStartsWithLeadType ? 2.5 : 3;
  }
  if (querySpec.phraseStrings) {
    for (let i = 0; i < querySpec.phraseStrings.length; i++) {
      if (matchesArWord(titleNorm, querySpec.phraseStrings[i])) {
        return hasLeadingType && !titleStartsWithLeadType ? 2.3 : (literalRank > 0 ? 2.85 : 2.8);
      }
    }
  }
  if (!isSaharDawnTitle && literalRank === 2) {
    return 2;
  }
  if (!isSaharDawnTitle && expandedRank === 2) {
    return 1.75;
  }
  if (!isSaharDawnTitle && literalRank === 1) {
    return 1;
  }
  if (!isSaharDawnTitle && expandedRank === 1) {
    return 0.75;
  }
  return isSaharDawnTitle ? 0.5 : 0;
}

const SECONDARY_TITLE_VARIANT_RE = /(?:^|\s)(?:غير المعروفه|المختصره?|موجزه?)(?=$|\s)|^دعا في اعمال\s/;
const REFERENCE_INTENT_TOKENS = new Set(["اداب", "احكام", "فضيله", "فضايل", "ثواب", "خواص"]);

function metadataFieldMatchScore(fieldText, querySpec) {
  if (!fieldText) return 0;
  if (matchesExpandedQuery(fieldText, querySpec)) return 2;
  return titleMatchRankExpanded(fieldText, querySpec) > 0 ? 1 : 0;
}

function computeMetadataMatchTier(sf, querySpec) {
  if (!sf || !querySpec) return 0;
  if (isExactFacetMatch(sf, querySpec)) return 8;
  const typeScore = sf._isCompoundType ? 0 : metadataFieldMatchScore(sf._sType, querySpec);
  if (typeScore === 2) return 7;
  const tagsScore = metadataFieldMatchScore(sf._sTags, querySpec);
  const descScore = metadataFieldMatchScore(sf._sAbout, querySpec) || metadataFieldMatchScore(sf._sSafeMain, querySpec);
  const shelfScore = metadataFieldMatchScore(sf._sShelf, querySpec);
  if ((tagsScore === 2 || descScore === 2) && shelfScore === 2) return 6.5;
  if (tagsScore === 2 || descScore === 2) return 6;
  if (shelfScore === 2) return 4;
  if (typeScore === 1) return 3;
  if (tagsScore === 1 || descScore === 1) return 2;
  if (shelfScore === 1) return 1.5;
  return 0;
}

function sortSearchMatches(items, querySpec, getTitleNorm = null) {
  if (!Array.isArray(items) || items.length < 2 || !querySpec) return items;
  const resolveTitle = typeof getTitleNorm === "function"
    ? getTitleNorm
    : it => {
        const sf = computeItemSearchFields(it);
        return sf ? sf._sTitle : normArSearch(it?.title || "");
      };
  const isReferenceIntent = Array.isArray(querySpec.tokens) && querySpec.tokens.some(t => REFERENCE_INTENT_TOKENS.has(normalizeArQueryProclitic(t)));
  const scored = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const rawIt = it && it.rawItem && typeof it.rawItem === "object" ? it.rawItem : it;
    const sf = rawIt && typeof rawIt === "object" ? computeItemSearchFields(rawIt) : null;
    const titleNorm = resolveTitle(it) || "";
    const tier = titleMatchTierExpanded(titleNorm, querySpec);
    const kindRank = it && it.entry_kind === "reference_note" && !isReferenceIntent ? 1 : 0;
    const isUnmatchedSoftRef = Boolean(
      kindRank === 1 &&
      tier < 3 &&
      querySpec.isSoftLeadingForm &&
      Array.isArray(querySpec.tokens) &&
      querySpec.tokens.length > 0 &&
      !matchesArWord(titleNorm, querySpec.tokens[0])
    );
    const effectiveTier = isUnmatchedSoftRef
      ? tier * 0.25
      : (kindRank === 1 && tier < 4 ? Math.max(0, tier - 0.35) : tier);
    const isExactFacet = isExactFacetMatch(sf, querySpec);
    const exactRank = effectiveTier === 4 ? 2 : (isExactFacet ? 1 : 0);
    const metaTier = effectiveTier < 2 ? computeMetadataMatchTier(sf, querySpec) : 0;
    const variantRank = SECONDARY_TITLE_VARIANT_RE.test(titleNorm) ? 1 : 0;
    scored[i] = {
      item: it,
      exactRank,
      tier: effectiveTier,
      metaTier,
      kindRank,
      variantRank,
      titleLen: titleNorm.replace(ARABIC_WEEKDAY_PREFIX_RE, "").length,
      rawTitleLen: titleNorm.length,
      index: i
    };
  }
  scored.sort(
    (a, b) =>
      (b.exactRank - a.exactRank) ||
      (b.tier - a.tier) ||
      (b.metaTier - a.metaTier) ||
      (a.kindRank - b.kindRank) ||
      (a.variantRank - b.variantRank) ||
      (a.titleLen - b.titleLen) ||
      (a.rawTitleLen - b.rawTitleLen) ||
      (a.index - b.index)
  );
  const out = new Array(scored.length);
  for (let i = 0; i < scored.length; i++) {
    out[i] = scored[i].item;
  }
  return out;
}

function matchesAllTokens(text, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!matchesArWord(text, tokens[i]) && !text.includes(tokens[i])) return false;
  }
  return true;
}

function titleMatchRank(titleNorm, tokens) {
  let hits = 0;
  let scored = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (ARABIC_PREPOSITION_STOPWORDS.has(tokens[i])) continue;
    scored++;
    if (matchesArWord(titleNorm, tokens[i])) hits++;
  }
  if (!scored) {
    for (let i = 0; i < tokens.length; i++) {
      if (matchesArWord(titleNorm, tokens[i])) hits++;
    }
    if (hits === tokens.length) return 2;
    return hits > 0 ? 1 : 0;
  }
  if (hits === scored) return 2;
  if (hits > 0) return 1;
  return 0;
}

function createChunkedIdlePrecomputer(
  onChunk,
  {
    chunkSize = 100,
    microBatchSize = 6,
    maxSliceMs = 12,
    minTimeRemainingMs = 4,
    timeoutMs = 1500,
    scheduleFn = null
  } = {}
) {
  let cancelActive = null;
  let activeItems = null;
  let offset = 0;
  let paused = false;
  const maxChunk = Math.max(1, Math.floor(Number(chunkSize) || 100));
  const batchSize = Math.max(1, Math.min(maxChunk, Math.floor(Number(microBatchSize) || 6)));
  const sliceCapMs = Math.max(1, Number(maxSliceMs) || 12);
  const reserveMs = Math.max(0, Number(minTimeRemainingMs) || 0);
  const schedule = (fn, ms) => {
    const scheduler = typeof scheduleFn === "function" ? scheduleFn : coreHooks.scheduleIdleWork;
    return typeof scheduler === "function" ? scheduler(fn, ms) : null;
  };
  const clearScheduled = () => {
    if (typeof cancelActive === "function") {
      cancelActive();
      cancelActive = null;
    }
  };
  const step = deadline => {
    cancelActive = null;
    const items = activeItems;
    if (paused || !items || offset >= items.length) return;
    const startMs = getNowMs();
    const maxEnd = Math.min(items.length, offset + maxChunk);
    const hasIdleBudget = Boolean(
      deadline &&
      typeof deadline.timeRemaining === "function" &&
      !deadline.didTimeout &&
      deadline.timeRemaining() > 0
    );
    if (!hasIdleBudget) {
      const nextEnd = Math.min(maxEnd, offset + batchSize);
      onChunk(items, offset, nextEnd);
      offset = nextEnd;
    } else {
      do {
        const nextEnd = Math.min(maxEnd, offset + batchSize);
        onChunk(items, offset, nextEnd);
        offset = nextEnd;
      } while (
        !paused &&
        items === activeItems &&
        offset < maxEnd &&
        deadline.timeRemaining() > reserveMs &&
        (getNowMs() - startMs) < sliceCapMs
      );
    }
    if (!paused && items === activeItems && offset < items.length) {
      cancelActive = schedule(step, timeoutMs);
    }
  };
  const scheduleNext = () => {
    if (paused || cancelActive || !activeItems || offset >= activeItems.length) return;
    cancelActive = schedule(step, timeoutMs);
  };
  function schedulePrecomputation(items) {
    clearScheduled();
    activeItems = items;
    offset = 0;
    if (!Array.isArray(items) || !items.length || typeof onChunk !== "function") return;
    scheduleNext();
  }
  schedulePrecomputation.pause = () => {
    paused = true;
    clearScheduled();
  };
  schedulePrecomputation.resume = () => {
    if (!paused) return;
    paused = false;
    scheduleNext();
  };
  schedulePrecomputation.cancel = () => {
    paused = false;
    activeItems = null;
    offset = 0;
    clearScheduled();
  };
  return schedulePrecomputation;
}

function createFacetOrderCache(collectOrder, sortCounts = null) {
  let dataRef = null;
  let dataLen = -1;
  let baseOrder = null;
  const getCached = items => (dataRef === items && dataLen === items.length && baseOrder ? baseOrder : null);
  const store = (items, order) => {
    dataRef = items;
    dataLen = items.length;
    baseOrder = order;
    return order;
  };
  return {
    getOrderRef: () => baseOrder,
    get(items) {
      const list = Array.isArray(items) ? items : [];
      return getCached(list) || store(list, collectOrder(list));
    },
    getFromCounts(items, counts) {
      const list = Array.isArray(items) ? items : [];
      return getCached(list) || store(list, sortCounts ? sortCounts(counts) : collectOrder(list));
    }
  };
}

function runTimeSlicedItemLoop(items, {
  batchSize = 8,
  sliceMs = 12,
  onItem,
  onComplete,
  isActive = null,
  onCancel = null
} = {}) {
  let idx = 0;
  const step = () => {
    if (typeof isActive === "function" && !isActive()) return;
    const startMs = getNowMs();
    while (idx < items.length) {
      const batchEnd = Math.min(items.length, idx + batchSize);
      for (; idx < batchEnd; idx++) onItem(items[idx], idx);
      if ((getNowMs() - startMs) >= sliceMs) break;
    }
    if (idx < items.length) {
      const tid = setTimeout(() => {
        onCancel?.(null);
        step();
      }, 0);
      onCancel?.(() => clearTimeout(tid));
      return;
    }
    onCancel?.(null);
    onComplete?.();
  };
  step();
}

Object.assign(coreHooks, {
  getCanonicalShelf,
  isPublishablePractice,
  isPendingTextPractice,
  normArSearch,
  getItemTemporalLabel,
  getItemSearchFields,
  precomputeSearchFields,
  matchesAllTokens
});

export {
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  areDeedMetaPartsEquivalent,
  formatDeedMetaSubtitle,
  isDiscoverableEntry,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  isCompositeBleedMain,
  getSafeMainSearchText,
  precomputeSearchFields,
  createChunkedIdlePrecomputer,
  createFacetOrderCache,
  runTimeSlicedItemLoop,
  matchesAllTokens,
  SEARCH_QUERY_SYNONYMS,
  isExpandedQuerySpec,
  buildExpandedQueryGroups,
  buildExpandedQueryGroups as getSearchQuerySpec,
  matchesExpandedQuery,
  shouldUseSpecificGlobalHaystack,
  matchesItemSearchQuery,
  matchesArWord,
  titleMatchRankExpanded,
  titleMatchTierExpanded,
  sortSearchMatches
};
