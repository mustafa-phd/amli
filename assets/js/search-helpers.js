// Route-scoped ES module: Arabic search normalization, item classification, field indexing & token matching.
import { coreHooks, CANONICAL_SHELF_ORDER, normAr, normalizeUiDigits } from "./state.js";

const AHRAZ_MAINS = new Set([
  "بعض الأحراز والأدعية الموجزة",
  "الفصل التاسع: في بعض الأحراز والعوذات",
  "بعض الأدعية الموجزة والعوذات المختصرة"
]);
const SURAH_MAINS = new Set([
  "ذكر خواص بعض السور والآيات وبعض الأدعية والمتفرقات",
  "فضائل بعض السور",
  "سور العنكبوت والروم والدخان وحديث الكساء",
  "آيات الاسم الأعظم"
]);
const HAWAIJ_MAINS = new Set([
  "الفصل العاشر: أدعية لحوائج الدنيا والآخرة",
  "الفصل السابع: أدعية للهم والغم والخوف وغيرها",
  "الفصل الثالث: أدعية عند الخروج من المنزل",
  "الفصل الخامس: أدعية للرزق",
  "الفصل الثامن: أدعية للعلل والأمراض",
  "الفصل السادس: الدعاء لقضاء الدين",
  "أدعية الوسائل إلى المسائل"
]);

function getCanonicalShelf(it) {
  const book = typeof it?.book === "string" ? it.book.trim() : "";
  const main = typeof it?.main === "string" ? it.main.trim() : "";
  const type = typeof it?.type === "string" ? it.type.trim() : "";
  const title = typeof it?.title === "string" ? it.title.trim() : "";
  if (main === "أدعية وعوذات الآلام والأسقام وعلل الأعضاء والحمى وغيرها") return "أدعية الآلام والأسقام";
  if (main === "في بعض آداب وأدعية الموت") return "آداب وأدعية الموت";
  if (type === "مناجاة" || main.includes("المناجاة") || main.includes("مناجاة")) return "المناجاة";
  if (type === "صلوات على المعصومين" || main === "المقام الثالث: الصلوات على الحجج الطاهرة عليهم السلام") return "الصلوات على المعصومين";
  if (book === "الباب الثالث: الزيارات" || normalizeUiDigits(book) === "الخاتمة 1: زيارة الأنبياء والمؤمنين" || type === "زيارات وإذن دخول ووداع") return "الزيارات";
  if (main === "الصلوات المستحبة التي لم تُذكر في مفاتيح الجنان" || type === "صلوات ركعتية") return "الصلوات المستحبة";
  if (type === "أحراز وعوذات" || AHRAZ_MAINS.has(main)) return "الأحراز والعوذات";
  if (type === "تعقيبات" || type === "تسبيحات وتهليلات واستغفار") return "التعقيبات والأذكار";
  if (type === "استخارة وتفاؤل") return "الاستخارة والتفاؤل";
  if (type === "آداب وأحكام" || /^(المقدمة|مقدمة|تعليم)/.test(title)) return "تعلم";
  if (type === "أعمال ومناسك") return "أعمال ومناسك";
  if (SURAH_MAINS.has(main) || type === "سور وآيات ومرويات ومقدمات" || type === "فضائل وثواب وخواص") return "خواص السور والآيات";
  if (HAWAIJ_MAINS.has(main)) return "أدعية الحوائج والفرج";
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

function isDiscoverableEntry(it) {
  return Boolean(
    isPublishablePractice(it) ||
    (it && it.entry_kind === "reference_note" && it.content_status === "complete" && it.canonical_id == null)
  );
}

function getItemRecurrence(it) {
  const rec = it && (it.recurrence || (it.execution_window && it.execution_window.recurrence));
  return typeof rec === "string" ? rec.trim().toLowerCase() : "";
}

const RECURRENCE_AR = { daily: "يومي", weekly: "أسبوعي", monthly: "شهري", annual: "سنوي" };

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
  const rec = getItemRecurrence(it);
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

// وسوم الأعمال: إلى متى / كل كم يُقام العمل (مرتبة من الأضيق إلى الأوسع)
const TIME_TAG_DEFS = Object.freeze([
  { value: "daily", label: "يومي" },
  { value: "weekly", label: "أسبوعي" },
  { value: "monthly", label: "شهري" },
  { value: "annual", label: "سنوي" },
  { value: "anytime", label: "في أي وقت" }
]);

function getItemTimeTag(it) {
  const rec = getItemRecurrence(it);
  if (rec === "monthly") return "monthly";
  const t = it && typeof it.temporal === "string" ? it.temporal : "";
  if (!rec && t.includes("شهري")) return "monthly";
  return getItemTemporalCategory(it);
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
  const shelf = getCanonicalShelf(it);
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

function createChunkedIdlePrecomputer(onChunk, { chunkSize = 100, timeoutMs = 1500, scheduleFn = null } = {}) {
  let cancelActive = null;
  let activeItems = null;
  const schedule = (fn, ms) => {
    const scheduler = typeof scheduleFn === "function" ? scheduleFn : coreHooks.scheduleIdleWork;
    return typeof scheduler === "function" ? scheduler(fn, ms) : null;
  };
  return function schedulePrecomputation(items) {
    if (typeof cancelActive === "function") {
      cancelActive();
      cancelActive = null;
    }
    activeItems = items;
    if (!Array.isArray(items) || !items.length || typeof onChunk !== "function") return;
    let offset = 0;
    const step = () => {
      cancelActive = null;
      if (items !== activeItems || offset >= items.length) return;
      const nextEnd = Math.min(items.length, offset + chunkSize);
      onChunk(items, offset, nextEnd);
      offset = nextEnd;
      if (offset < items.length) {
        cancelActive = schedule(step, timeoutMs);
      }
    };
    cancelActive = schedule(step, timeoutMs);
  };
}

Object.assign(coreHooks, {
  getCanonicalShelf,
  isPublishablePractice,
  isPendingTextPractice,
  normArSearch,
  getItemTemporalLabel,
  getItemSearchFields,
  precomputeNormFields,
  precomputeSearchFields,
  matchesAllTokens
});

export {
  TIME_TAG_DEFS,
  getItemTimeTag,
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  isDiscoverableEntry,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  precomputeSearchFields,
  createChunkedIdlePrecomputer,
  matchesAllTokens,
  titleMatchRank
};
