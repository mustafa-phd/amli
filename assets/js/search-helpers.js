// Route-scoped ES module: Arabic search normalization, item classification, field indexing & token matching.
import { coreHooks, normAr, normalizeUiDigits } from "./state.js";

const CANONICAL_SHELF_ORDER = [
  "الزيارات",
  "أدعية الآلام والأسقام",
  "الأحراز والعوذات",
  "أدعية الحوائج والفرج",
  "الصلوات المستحبة",
  "المناجاة",
  "خواص السور والآيات",
  "الصلوات على المعصومين",
  "آداب وأدعية الموت",
  "الأدعية المأثورة"
];

function getCanonicalShelf(it) {
  const book = it && typeof it.book === "string" ? it.book.trim() : "";
  const main = it && typeof it.main === "string" ? it.main.trim() : "";
  const type = it && typeof it.type === "string" ? it.type.trim() : "";
  if (main === "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها") return "أدعية الآلام والأسقام";
  if (main === "في بعض آداب وأدعية الموت") return "آداب وأدعية الموت";
  if (type === "مناجاة" || main.includes("المناجاة") || main.includes("مناجاة")) return "المناجاة";
  if (type === "صلوات على المعصومين" || main === "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام") return "الصلوات على المعصومين";
  if (book === "الباب الثالث: الزيارات" || normalizeUiDigits(book) === "الخاتمة 1: زيارة الأنبياء والمؤمنين" || type === "زيارات وإذن دخول ووداع") return "الزيارات";
  if (main === "الصلوات المستحبة التي لم تُذكر في مفاتيح الجنان" || type === "صلوات ركعتية") return "الصلوات المستحبة";
  if (type === "أحراز وعوذات" || main === "بعض الأحراز والأدعية الموجزة" || main === "الفصل التاسع: في بعض الأحراز والعوذات" || main === "بعض الأدعية الموجزة والعوذات المختصرة") return "الأحراز والعوذات";
  if (main === "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات" || main === "فضائل بعض السور" || main === "سور العنكبوت والروم والدخان وحديث الكساء" || main === "آيات الاسم الأعظم" || type === "سور وآيات ومرويات ومقدمات" || type === "فضائل وثواب وخواص") return "خواص السور والآيات";
  if (main === "الفصل العاشر: أدعية لحوائج الدنيا والآخرة" || main === "الفصل السابع: أدعية للهم والغم والخوف وغيرها" || main === "الفصل الثالث: أدعية عند الخروج من المنزل" || main === "الفصل الخامس: أدعية للرزق" || main === "الفصل الثامن: أدعية للعلل والأمراض" || main === "الفصل السادس: الدعاء لقضاء الدين" || main === "أدعية الوسائل إلى المسائل") return "أدعية الحوائج والفرج";
  return "الأدعية المأثورة";
}

function isPublishablePractice(it) {
  return Boolean(
    it &&
    it.entry_kind === "practice" &&
    it.content_status === "complete" &&
    it.schedule_mode !== "excluded" &&
    it.canonical_id == null
  );
}

function isPendingTextPractice(it) {
  return Boolean(it && it.entry_kind === "practice" && it.content_status === "pending_text");
}

function comparePendingOrder(a, b) {
  return (isPendingTextPractice(a) ? 1 : 0) - (isPendingTextPractice(b) ? 1 : 0);
}

function isDiscoverableEntry(it) {
  return Boolean(
    isPublishablePractice(it) ||
    (it && it.entry_kind === "reference_note" && it.content_status === "complete" && it.canonical_id == null)
  );
}

function isOtherDeedsItem(it) {
  if (!isPublishablePractice(it)) return false;
  if (it.execution_window && it.execution_window.recurrence && it.execution_window.recurrence !== "anytime") {
    return false;
  }
  return it.temporal === "بدون تاريخ أو وقت محدد";
}

function getTemporalBadgeLabel(it) {
  if (!it || isOtherDeedsItem(it)) return "";
  const rec = it.execution_window && it.execution_window.recurrence;
  if (rec === "daily") return "يومي";
  if (rec === "weekly") return "أسبوعي";
  if (rec === "monthly") return "شهري";
  if (rec === "annual") return "سنوي";
  const t = typeof it.temporal === "string" ? it.temporal.trim() : "";
  if (t.startsWith("يومي")) return "يومي";
  if (t.startsWith("أسبوعي")) return "أسبوعي";
  if (t.startsWith("شهري")) return "شهري";
  if (t.startsWith("سنوي")) return "سنوي";
  return "";
}

function normArSearch(s) {
  return finalizeArSearch(normAr(s));
}

function finalizeArSearch(normText) {
  return normText ? normText.toLowerCase().replace(/\s+/g, " ").trim() : "";
}

const normalizedShelfCache = new Map();

function getNormalizedShelf(shelf) {
  let cached = normalizedShelfCache.get(shelf);
  if (cached === undefined) {
    cached = normArSearch(shelf);
    normalizedShelfCache.set(shelf, cached);
  }
  return cached;
}

function getItemTemporalCategory(it) {
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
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
  const rec = it && it.execution_window && typeof it.execution_window.recurrence === "string"
    ? it.execution_window.recurrence.trim().toLowerCase()
    : "";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (rec === "monthly" || t.includes("شهري")) return "شهري";
  const cat = getItemTemporalCategory(it);
  if (cat === "daily") return "يومي";
  if (cat === "weekly") return "أسبوعي";
  if (cat === "annual") return "سنوي";
  return "مطلق";
}

function joinNonEmptySearchParts(a, b, c) {
  let out = a || "";
  if (b) out = out ? `${out} ${b}` : b;
  if (c) out = out ? `${out} ${c}` : c;
  return out;
}

const itemSearchFieldsCache = new WeakMap();

function getItemSearchFields(it) {
  if (!it || typeof it !== "object") return null;
  return itemSearchFieldsCache.get(it) || null;
}

function computeItemSearchFields(it) {
  if (!it || typeof it !== "object") return null;
  let entry = itemSearchFieldsCache.get(it);
  if (entry && typeof entry._sGlobal === "string" && typeof entry._sTitle === "string") {
    return entry;
  }
  const normTitle = entry && typeof entry._normTitle === "string" ? entry._normTitle : normAr(it.title);
  const normMain = entry && typeof entry._normMain === "string" ? entry._normMain : normAr(it.main);

  const sTitle = finalizeArSearch(normTitle);
  const sAbout = it.about ? normArSearch(it.about) : "";
  const sMain = finalizeArSearch(normMain);
  const shelf = typeof coreHooks.getCanonicalShelf === "function" ? coreHooks.getCanonicalShelf(it) : "";
  const sShelf = getNormalizedShelf(shelf);
  const sTemporal = normArSearch(`${getItemTemporalLabel(it)} ${it.temporal || ""}`);

  const sCal = joinNonEmptySearchParts(sTitle, sAbout, sMain);
  const sOther = joinNonEmptySearchParts(sCal, sShelf);
  const sGlobal = joinNonEmptySearchParts(sOther, sTemporal);

  entry = {
    _normTitle: normTitle,
    _normMain: normMain,
    _sTitle: sTitle,
    _sCal: sCal,
    _sOther: sOther,
    _sGlobal: sGlobal
  };
  itemSearchFieldsCache.set(it, entry);
  return entry;
}

function precomputeNormFields(items) {
  if (!Array.isArray(items)) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it !== "object") continue;
    let entry = itemSearchFieldsCache.get(it);
    if (!entry) {
      entry = {};
      itemSearchFieldsCache.set(it, entry);
    }
    if (typeof entry._normTitle !== "string") entry._normTitle = normAr(it.title);
    if (typeof entry._normMain !== "string") entry._normMain = normAr(it.main);
  }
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

function matchesAllTokens(text, tokens) {
  for (let i = 0; i < tokens.length; i++) {
    if (!text.includes(tokens[i])) return false;
  }
  return true;
}

function titleMatchRank(titleNorm, tokens) {
  let hits = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (titleNorm.includes(tokens[i])) hits++;
  }
  if (hits === tokens.length) return 2;
  if (hits > 0) return 1;
  return 0;
}

Object.assign(coreHooks, {
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  isPublishablePractice,
  isPendingTextPractice,
  comparePendingOrder,
  isDiscoverableEntry,
  isOtherDeedsItem,
  getTemporalBadgeLabel,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  precomputeNormFields,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank
});

export {
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  isPublishablePractice,
  isPendingTextPractice,
  comparePendingOrder,
  isDiscoverableEntry,
  isOtherDeedsItem,
  getTemporalBadgeLabel,
  normArSearch,
  finalizeArSearch,
  getNormalizedShelf,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  precomputeNormFields,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank
};
