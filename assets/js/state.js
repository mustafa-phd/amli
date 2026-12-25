// Shared state, constants, core DOM/a11y helpers, and hook registries (leaf ES module).
export const coreHooks = Object.create(null);
export const lazyHooks = Object.create(null);
function bindHooks(required = [], optional = []) {
  const out = Object.create(null);
  for (const name of required) {
    out[name] = (...args) => coreHooks[name](...args);
  }
  for (const name of optional) {
    out[name] = (...args) => coreHooks[name]?.(...args);
  }
  return out;
}
export const sharedRefs = {
  activeCalcHubGuard: null,
  modalRequestToken: 0,
  modalAbortController: null,
};

const HIJRI_CONFIG = {
  calendarEngine: "tabular",
  tableVersion: 0,
  tableSource: "embedded",
  anchorGregorian: "2026-12-11",
  anchorHijri: { year: 1448, month: 7, day: 1 },
  monthLengths: {
    "1448-1": 30, "1448-2": 29, "1448-3": 30, "1448-4": 29,
    "1448-5": 30, "1448-6": 29, "1448-7": 30, "1448-8": 29,
    "1448-9": 30, "1448-10": 29, "1448-11": 30, "1448-12": 29
  }
};

const HIJRI_MONTHS = [
  "محرم","صفر","ربيع الأول","ربيع الثاني",
  "جمادى الأولى","جمادى الآخرة","رجب","شعبان",
  "رمضان","شوال","ذو القعدة","ذو الحجة"
];
const DOW_NAMES = ["الأحد","الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت"];
const GREGORIAN_MONTHS_AR = Object.freeze([
  "كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران",
  "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"
]);

function resolveGregorianParts(dateOrCivil, { utc = false } = {}) {
  if (!dateOrCivil) return null;
  if (dateOrCivil instanceof Date) {
    if (Number.isNaN(dateOrCivil.getTime())) return null;
    return utc
      ? {
          year: dateOrCivil.getUTCFullYear(),
          month: dateOrCivil.getUTCMonth() + 1,
          day: dateOrCivil.getUTCDate(),
          dow: dateOrCivil.getUTCDay()
        }
      : {
          year: dateOrCivil.getFullYear(),
          month: dateOrCivil.getMonth() + 1,
          day: dateOrCivil.getDate(),
          dow: dateOrCivil.getDay()
        };
  }
  if (typeof dateOrCivil === "object") {
    const year = Number(dateOrCivil.year);
    const month = Number(dateOrCivil.month);
    const day = Number(dateOrCivil.day);
    if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
    const dow = Number.isInteger(dateOrCivil.dow) ? dateOrCivil.dow : null;
    return { year, month, day, dow };
  }
  return null;
}

function resolveGregorianWithMonth(dateOrCivil, opts = {}) {
  const parts = resolveGregorianParts(dateOrCivil, opts);
  if (!parts) return null;
  return { ...parts, monthName: GREGORIAN_MONTHS_AR[parts.month - 1] || String(parts.month) };
}

function formatGregorianDateAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  if (!parts) return "";
  const base = `${parts.day} ${parts.monthName} ${parts.year}`;
  if (opts?.weekday && Number.isInteger(parts.dow) && DOW_NAMES[parts.dow]) {
    return `${DOW_NAMES[parts.dow]}، ${base}`;
  }
  return base;
}

function formatGregorianTimestampAr(dateOrIso) {
  if (!dateOrIso) return "غير محدد";
  const d = dateOrIso instanceof Date ? dateOrIso : new Date(dateOrIso);
  if (Number.isNaN(d.getTime())) return "غير محدد";
  const datePart = formatGregorianDateAr(d);
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? "م" : "ص";
  const hours12 = hours24 % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, "0");
  return `${datePart}، ${String(hours12).padStart(2, "0")}:${mins} ${period}`;
}
const WUDU_STEPS = [
  "النية: استحضار نية الوضوء قربةً إلى الله تعالى.",
  "غسل الوجه: غسل ما بين قصاص الشعر إلى الذقن طولاً، وما دارت عليه الإبهام والوسطى عرضاً من الأعلى إلى الأسفل.",
  "غسل اليد اليمنى: من المرفق إلى أطراف الأصابع مع إدخال المرفق.",
  "غسل اليد اليسرى: من المرفق إلى أطراف الأصابع كذلك.",
  "مسح الرأس: مسح مقدم الرأس ببلل الوضوء الباقي في اليد اليمنى من الأعلى إلى الأسفل.",
  "مسح القدم اليمنى: مسح ظاهر القدم اليمنى من أطراف الأصابع إلى الكعبين ببلل اليد.",
  "مسح القدم اليسرى: مسح ظاهر القدم اليسرى من أطراف الأصابع إلى الكعبين ببلل اليد."
];

const PROGRESS_KEY = "mafatih_progress_v1";
const LEGACY_COMPLETIONS_KEY = "mafatih_completions_v1";
const PROGRESS_MAX_DAYS = 60;
const WORSHIP_HISTORY_KEY = "mafatih_worship_history";
const WORSHIP_HISTORY_MAX_DAYS = 90;
const EXCUSED_PAUSE_ACTIVE_KEY = "mafatih_excused_pause_active";
const LINKED_BACKUP_ACTIVE_KEY = "mafatih_linked_backup_active";
const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";
const MAFATIH_CATALOG_IDB_WARM_KEY = "mafatih_catalog_idb_warm_v1";
const MAFATIH_CATALOG_IDB_WARM_HOME_KEY = "mafatih_catalog_idb_warm_home_v1";
const MAFATIH_CATALOG_IDB_WARM_FULL_KEY = "mafatih_catalog_idb_warm_full_v1";
const CANONICAL_SHELF_ORDER = [
  "التعقيبات والأذكار",
  "الأدعية المأثورة",
  "أدعية الحوائج والفرج",
  "المناجاة",
  "الصلوات المستحبة",
  "الصلوات على المعصومين",
  "الزيارات",
  "أعمال ومناسك",
  "الأحراز والعوذات",
  "أدعية الآلام والأسقام",
  "الاستخارة والتفاؤل",
  "خواص السور والآيات",
  "آداب وأدعية الموت",
  "تعلم"
];
const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];

function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

let storageCacheOwner = null;
const storageRawCache = new Map();
const storageJsonCache = new Map();

function getStorageOwner() {
  try {
    if (typeof localStorage === "undefined" || !localStorage) {
      if (storageCacheOwner !== null) {
        storageCacheOwner = null;
        clearStorageCache();
      }
      return null;
    }
    if (storageCacheOwner !== localStorage) {
      storageCacheOwner = localStorage;
      clearStorageCache();
    }
    return localStorage;
  } catch {
    return null;
  }
}

function cloneJsonValue(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    const len = val.length;
    const out = new Array(len);
    for (let i = 0; i < len; i++) out[i] = cloneJsonValue(val[i]);
    return out;
  }
  const out = {};
  for (const key in val) {
    if (!Object.hasOwn(val, key)) continue;
    const cloned = cloneJsonValue(val[key]);
    if (key === "__proto__") {
      Object.defineProperty(out, key, { value: cloned, enumerable: true, writable: true, configurable: true });
    } else {
      out[key] = cloned;
    }
  }
  return out;
}

function invalidateStorageCacheKey(key) {
  if (key === null || key === undefined) {
    clearStorageCache();
    return;
  }
  const k = String(key);
  storageRawCache.delete(k);
  storageJsonCache.delete(k);
  if (k === SAVED_DEED_META_KEY) {
    resetSavedDeedMetaCache();
  }
}

function clearStorageCache() {
  storageRawCache.clear();
  storageJsonCache.clear();
  resetSavedDeedMetaCache();
}

function safeGetStorageItem(key, { fresh = false } = {}) {
  const storage = getStorageOwner();
  if (!storage) return null;
  const k = String(key);
  if (!fresh && storageRawCache.has(k)) {
    return storageRawCache.get(k);
  }
  try {
    const val = storage.getItem(k);
    const normalized = val === undefined ? null : val;
    storageRawCache.set(k, normalized);
    const cachedJson = storageJsonCache.get(k);
    if (cachedJson && cachedJson.raw !== normalized) {
      storageJsonCache.delete(k);
    }
    return normalized;
  } catch {
    return null;
  }
}

function isLinkedBackupActiveCached() {
  return safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1";
}

function isExcusedPauseActiveCached() {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  return raw === "1" || raw === "true";
}

function safeSetStorageItem(key, value) {
  const storage = getStorageOwner();
  if (!storage) return false;
  const k = String(key);
  const str = String(value);
  try {
    storage.setItem(k, str);
    storageRawCache.set(k, str);
    const cachedJson = storageJsonCache.get(k);
    if (cachedJson && cachedJson.raw !== str) {
      storageJsonCache.delete(k);
    }
    if (k === SAVED_DEED_META_KEY && _savedDeedMetaRaw !== str) {
      resetSavedDeedMetaCache();
    }
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorageItem(key) {
  const storage = getStorageOwner();
  if (!storage) return false;
  const k = String(key);
  try {
    storage.removeItem(k);
    storageRawCache.set(k, null);
    storageJsonCache.delete(k);
    if (k === SAVED_DEED_META_KEY) {
      resetSavedDeedMetaCache();
    }
    return true;
  } catch {
    return false;
  }
}

function isOfflineNow() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

const ISO_DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const RAMADAN_DATE_KEY_RE = /^\d{4}-(\d{2})-\d{2}$/;

function getFastingDayRuling(dateKeyOrObj) {
  let m = 0;
  let d = 0;
  if (typeof dateKeyOrObj === "string") {
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(dateKeyOrObj.trim());
    if (match) {
      m = Number(match[1]);
      d = Number(match[2]);
    }
  } else if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    m = Math.trunc(Number(dateKeyOrObj.month) || 0);
    d = Math.trunc(Number(dateKeyOrObj.day) || 0);
  }
  if (m < 1 || m > 12 || d < 1 || d > 30) return "allowed";
  if ((m === 10 && d === 1) || (m === 12 && d === 10)) return "prohibited";
  if (m === 1 && d === 10) return "discouraged";
  if (m === 9) return "obligatory";
  return "allowed";
}

/**
 * تصنيف يوم الصيام (واجب/مستحب) بحسب التاريخ الهجري ويوم الأسبوع.
 * مصدر واحد تستخدمه الصفحة الرئيسية والتنبيهات والإمساكية.
 */
function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
  const m = Math.trunc(Number(month) || 0);
  const d = Math.trunc(Number(day) || 0);
  if (m < 1 || m > 12 || d < 1 || d > 30) return null;

  // أيام لا يُعدّ صيامها: 1 شوال (عيد الفطر)، 10 ذي الحجة (عيد الأضحى)، 10 محرم (عاشوراء).
  const ruling = getFastingDayRuling({ month: m, day: d });
  if (ruling === "prohibited" || ruling === "discouraged") return null;

  if (ruling === "obligatory") {
    return { type: "obligatory", occasion: "", reason: "شهر رمضان", reasons: ["شهر رمضان"] };
  }

  const distinctiveReasons = [];
  const addReason = txt => {
    if (txt && !distinctiveReasons.includes(txt)) distinctiveReasons.push(txt);
  };

  if (m === 1 && d >= 1 && d <= 9) {
    addReason("أول تسعة من محرم");
  } else if (m === 3) {
    if (d === 1) addReason("أول ربيع الأول");
    else if (d === 17) addReason("المولد النبوي");
  } else if (m === 7) {
    if (d === 1) addReason("أول رجب");
    else if (d === 27) addReason("يوم المبعث");
    else if (daysInMonth >= 29 && d === daysInMonth) addReason("آخر يوم من رجب");
  } else if (m === 8) {
    if (d === 1) addReason("أول شعبان");
    else if (daysInMonth >= 29 && d >= daysInMonth - 2) addReason("أواخر شعبان");
  } else if (m === 11 && d === 25) {
    addReason("دحو الأرض");
  } else if (m === 12) {
    if (d === 9) addReason("يوم عرفة");
    else if (d >= 1 && d <= 8) addReason("العشر من ذي الحجة");
    else if (d === 18) addReason("عيد الغدير");
    else if (d === 24) addReason("يوم المباهلة");
  }

  if (d === 13 || d === 14 || d === 15) addReason("الأيام البيض");

  const isWeekly = dow === 1 || dow === 4;
  if (!distinctiveReasons.length && !isWeekly) return null;

  return {
    type: "recommended",
    occasion: distinctiveReasons[0] || "",
    reason: distinctiveReasons[0] || "",
    reasons: distinctiveReasons,
    isWeekly
  };
}

function isObligatoryFastingHijriDate(dateKeyOrObj) {
  if (!dateKeyOrObj) return false;
  if (typeof dateKeyOrObj === "string") {
    const m = RAMADAN_DATE_KEY_RE.exec(dateKeyOrObj.trim());
    return Boolean(m && Number(m[1]) === 9);
  }
  return typeof dateKeyOrObj === "object" && Number(dateKeyOrObj.month) === 9;
}

function notifyBackupDataChanged() {
  try {
    if (typeof lazyHooks.scheduleLinkedBackupAutoSync === "function") {
      lazyHooks.scheduleLinkedBackupAutoSync();
      return;
    }
    const hasActiveFlag = state.linkedBackupHandle || isLinkedBackupActiveCached();
    if (hasActiveFlag) coreHooks.scheduleLinkedBackupAutoSync?.();
  } catch {}
}

function readExcusedPauseActive() {
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, { fresh: true });
  return raw === "1" || raw === "true";
}

function saveExcusedPauseActive(active) {
  const on = Boolean(active);
  if (on) {
    safeSetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY, "1");
  } else {
    safeRemoveStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  }
  notifyBackupDataChanged();
  return on;
}
const QADA_LEDGER_KEY = "mafatih_qada_ledger";
const RECENT_SEARCHES_KEY = "mafatih_recent_searches_v1";
const RECENT_SEARCHES_MAX_ITEMS = 8;
const THEME_KEY = "mafatih_theme";
const CONTRAST_KEY = "mafatih_contrast";
const CALC_SETTINGS_KEY = "mafatih_calc_settings";
const LEGACY_COORDS_KEY = "mafatih_coords";
const LEGACY_COORDS_SOURCE_KEY = "mafatih_coords_source";
const SHURUQ_TOGGLE_KEY = "mafatih_shuruq";
const ASR_FADILA_TOGGLE_KEY = "mafatih_asr_fadila";
const ISHA_OPT_TOGGLE_KEY = "mafatih_isha_opt";

function normalizeRecentSearchesList(rawArr, normFn = null) {
  if (!Array.isArray(rawArr)) return [];
  const normalize = typeof normFn === "function"
    ? normFn
    : (typeof coreHooks.normArSearch === "function"
        ? coreHooks.normArSearch
        : s => String(s || "").trim().toLowerCase());
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawArr.length; i++) {
    const q = typeof rawArr[i] === "string" ? rawArr[i].trim() : "";
    const norm = normalize(q);
    if (!q || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(q);
    if (out.length >= RECENT_SEARCHES_MAX_ITEMS) break;
  }
  return out;
}

const TASBIH_STATE_KEY = "mafatih_tasbih_state";
const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
const HIJRI_OFFSET_MIN = -36500;
const HIJRI_OFFSET_MAX = 36500;
const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";
const READER_PREFS_KEY = "mafatih_reader_prefs";
const BOOKMARKS_KEY = "mafatih_bookmarks";
const COLLECTIONS_KEY = "mafatih_collections";
const SAVED_DEED_META_KEY = "mafatih_saved_deed_meta_v1";
const READING_PROGRESS_KEY = "mafatih_reading_progress";

let _savedDeedMetaRaw = null;
let _savedDeedMetaParsed = null;

function resetSavedDeedMetaCache() {
  _savedDeedMetaRaw = null;
  _savedDeedMetaParsed = null;
}

function commitSavedDeedMetaCache(raw, clean) {
  _savedDeedMetaRaw = raw;
  const nextCache = Object.create(null);
  if (clean) Object.assign(nextCache, clean);
  _savedDeedMetaParsed = nextCache;
}

const SAVED_DEED_META_FIELDS = Object.freeze([
  { key: "id", kind: "positiveInt", required: true },
  { key: "title", kind: "trimString", required: true },
  { key: "type", kind: "rawString" },
  { key: "book", kind: "rawString" },
  { key: "main", kind: "rawString" },
  { key: "category", kind: "trimString" },
  { key: "about", kind: "trimString" },
  { key: "recurrence", kind: "trimString" },
  { key: "temporal", kind: "trimString" },
  { key: "tags", kind: "stringArray" },
  { key: "entry_kind", kind: "rawString" },
  { key: "requires_wudu", kind: "boolean" },
  { key: "canonical_id", kind: "positiveInt" }
]);

function normalizeSavedDeedMetaField(kind, raw) {
  switch (kind) {
    case "positiveInt": {
      const n = Number(raw);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    }
    case "rawString":
      return typeof raw === "string" && raw ? raw : undefined;
    case "trimString": {
      if (typeof raw !== "string") return undefined;
      const trimmed = raw.trim();
      return trimmed || undefined;
    }
    case "stringArray": {
      if (!Array.isArray(raw)) return undefined;
      const out = [];
      for (let i = 0; i < raw.length; i++) {
        const val = typeof raw[i] === "string" ? raw[i].trim() : "";
        if (val) out.push(val);
      }
      return out.length ? out : undefined;
    }
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    default:
      return undefined;
  }
}

function pickSavedDeedMeta(item) {
  if (!item || typeof item !== "object") return null;
  const out = {};
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    const val = normalizeSavedDeedMetaField(kind, item[key]);
    if (val === undefined) {
      if (required) return null;
      continue;
    }
    out[key] = val;
  }
  return out;
}

function readSavedDeedMetaCache() {
  const raw = safeGetStorageItem(SAVED_DEED_META_KEY);
  if (raw === _savedDeedMetaRaw && _savedDeedMetaParsed) return _savedDeedMetaParsed;
  _savedDeedMetaRaw = raw;
  const out = Object.create(null);
  if (!raw) {
    _savedDeedMetaParsed = out;
    return out;
  }
  try {
    const parsed = JSON.parse(raw);
    if (isPlainRecord(parsed)) {
      for (const [key, val] of Object.entries(parsed)) {
        if (!isSafeObjectKey(key)) continue;
        const picked = pickSavedDeedMeta(val);
        if (picked && String(picked.id) === String(key)) {
          out[String(picked.id)] = picked;
        }
      }
    }
  } catch {}
  _savedDeedMetaParsed = out;
  return out;
}

function writeSavedDeedMetaCache(mapObj) {
  const clean = {};
  if (mapObj && typeof mapObj === "object") {
    const keys = Object.keys(mapObj).sort((a, b) => Number(a) - Number(b));
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!isSafeObjectKey(k)) continue;
      const picked = pickSavedDeedMeta(mapObj[k]);
      if (picked) clean[String(picked.id)] = picked;
    }
  }
  const serialized = Object.keys(clean).length ? JSON.stringify(clean) : "";
  if (!serialized) {
    if (safeGetStorageItem(SAVED_DEED_META_KEY) !== null) {
      safeRemoveStorageItem(SAVED_DEED_META_KEY);
    }
    commitSavedDeedMetaCache(null, null);
    return true;
  }
  if (safeGetStorageItem(SAVED_DEED_META_KEY) === serialized) {
    commitSavedDeedMetaCache(serialized, clean);
    return false;
  }
  const ok = safeSetStorageItem(SAVED_DEED_META_KEY, serialized);
  if (ok) {
    commitSavedDeedMetaCache(serialized, clean);
  }
  return ok;
}

function mergeSavedDeedMeta(picked, prev) {
  if (!picked || !prev || picked === prev) return picked;
  const merged = { ...picked };
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind, required } = SAVED_DEED_META_FIELDS[i];
    if (required) continue;
    if (kind === "stringArray") {
      if ((!Array.isArray(merged[key]) || !merged[key].length) && Array.isArray(prev[key]) && prev[key].length) {
        merged[key] = prev[key].slice();
      }
    } else if (kind === "boolean") {
      if (typeof merged[key] !== "boolean" && typeof prev[key] === "boolean") {
        merged[key] = prev[key];
      }
    } else if (!merged[key] && prev[key]) {
      merged[key] = prev[key];
    }
  }
  return pickSavedDeedMeta(merged);
}

function isSavedDeedMetaEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  for (let i = 0; i < SAVED_DEED_META_FIELDS.length; i++) {
    const { key, kind } = SAVED_DEED_META_FIELDS[i];
    if (kind === "stringArray") {
      const arrA = Array.isArray(a[key]) ? a[key] : null;
      const arrB = Array.isArray(b[key]) ? b[key] : null;
      if (Boolean(arrA) !== Boolean(arrB)) return false;
      if (arrA && arrB) {
        if (arrA.length !== arrB.length) return false;
        for (let j = 0; j < arrA.length; j++) {
          if (arrA[j] !== arrB[j]) return false;
        }
      }
    } else if (a[key] !== b[key]) {
      return false;
    }
  }
  return true;
}

function syncSavedDeedMetaCache({ savedIds = null, items = null } = {}) {
  const idSet = new Set();
  const addId = val => {
    const n = Number(val);
    if (Number.isInteger(n) && n > 0) idSet.add(n);
  };
  if (savedIds) {
    for (const id of savedIds) addId(id);
  } else {
    if (Array.isArray(state.bookmarks)) {
      for (let i = 0; i < state.bookmarks.length; i++) addId(state.bookmarks[i]);
    }
    if (Array.isArray(state.collections)) {
      for (let i = 0; i < state.collections.length; i++) {
        const col = state.collections[i];
        if (col && Array.isArray(col.items)) {
          for (let j = 0; j < col.items.length; j++) addId(col.items[j]);
        }
      }
    }
    if (!idSet.size) {
      const rawCols = readLocalStorageJson(COLLECTIONS_KEY, null);
      if (Array.isArray(rawCols)) {
        for (let i = 0; i < rawCols.length; i++) {
          const col = rawCols[i];
          if (col && Array.isArray(col.items)) {
            for (let j = 0; j < col.items.length; j++) addId(col.items[j]);
          }
        }
      }
      const rawBm = readLocalStorageJson(BOOKMARKS_KEY, null);
      if (Array.isArray(rawBm)) {
        for (let i = 0; i < rawBm.length; i++) addId(rawBm[i]);
      }
    }
  }
  if (!idSet.size) {
    return writeSavedDeedMetaCache(null);
  }
  const existing = readSavedDeedMetaCache();
  const extraById = new Map();
  if (Array.isArray(items)) {
    for (let i = 0; i < items.length; i++) {
      const picked = pickSavedDeedMeta(items[i]);
      if (picked) extraById.set(picked.id, picked);
    }
  }
  const next = Object.create(null);
  let nextCount = 0;
  let allUnchanged = true;
  for (const id of idSet) {
    const key = String(id);
    const prev = existing[key] || null;
    const source = extraById.get(id)
      || (state.dataById instanceof Map ? state.dataById.get(id) : null)
      || prev
      || null;
    const rawPicked = pickSavedDeedMeta(source);
    if (rawPicked) {
      const picked = prev && source !== prev ? mergeSavedDeedMeta(rawPicked, prev) : rawPicked;
      next[key] = picked;
      nextCount++;
      if (allUnchanged && !isSavedDeedMetaEqual(prev, picked)) {
        allUnchanged = false;
      }
    }
  }
  if (allUnchanged && Object.keys(existing).length === nextCount) {
    return false;
  }
  return writeSavedDeedMetaCache(next);
}
const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";
const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";
const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const DETAIL_CACHE_NAME = "amli-details-v9";
let detailCachePromise = null;
let detailCacheOwner = null;

function hasDetailCachesApi() {
  return typeof caches !== "undefined" && Boolean(caches) && typeof caches.open === "function";
}

function isSwControlledPage() {
  try {
    return typeof navigator !== "undefined" && Boolean(navigator.serviceWorker && navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

function getDetailCacheHandle() {
  if (!hasDetailCachesApi()) return Promise.resolve(null);
  if (detailCacheOwner !== caches) {
    detailCacheOwner = caches;
    detailCachePromise = null;
  }
  if (!detailCachePromise) {
    detailCachePromise = caches.open(DETAIL_CACHE_NAME).catch(() => {
      if (detailCacheOwner === caches) detailCachePromise = null;
      return null;
    });
  }
  return detailCachePromise;
}

function resetDetailCacheHandle() {
  detailCachePromise = null;
  detailCacheOwner = null;
}

async function matchInDetailCache(relUrl) {
  if (!hasDetailCachesApi()) return null;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return null;
    const res = await cache.match(relUrl);
    return res && res.ok ? res : null;
  } catch {
    return null;
  }
}

async function putInDetailCache(relUrl, res) {
  if (!res || !res.ok || !hasDetailCachesApi()) return false;
  try {
    const cache = await getDetailCacheHandle();
    if (!cache) return false;
    await cache.put(relUrl, res.clone());
    return true;
  } catch {
    return false;
  }
}

function fetchCachedDetailChunk(bucket, {
  cache,
  inflight,
  forceRefresh: forceRefreshOpt = false,
  cacheOnly = false,
  skipCacheMatch = false,
  signal = null,
  dedupeWithSignal = true,
  throwOnError = true,
  parseChunk = parsed => parsed,
  onCachePutFailed = null
} = {}) {
  const chunkKey = `details/chunk_${bucket}.json`;
  const stale = typeof coreHooks.isManifestFileStale === "function" && coreHooks.isManifestFileStale(chunkKey);
  const forceRefresh = Boolean(forceRefreshOpt || stale);
  const swControlled = isSwControlledPage();
  if (!forceRefresh && !cacheOnly && cache && cache.has(bucket)) {
    return Promise.resolve(cache.get(bucket));
  }
  const canDedupe = Boolean(!cacheOnly && inflight && (dedupeWithSignal || !signal));
  const existing = canDedupe ? inflight.get(bucket) : null;
  if (existing && (!forceRefresh || existing.forceRefresh)) {
    return existing.promise;
  }
  const relUrl = `./data/${chunkKey}`;
  const fetchOpts = {};
  if (forceRefresh) fetchOpts.cache = "reload";
  if (signal) fetchOpts.signal = signal;
  const readCached = async (isCacheOnly = false, recordHash = true) => {
    const cachedRes = await matchInDetailCache(relUrl);
    if (!cachedRes) return null;
    if (isCacheOnly) {
      if (recordHash) coreHooks.recordManifestFileHash?.(chunkKey);
      return true;
    }
    try {
      const val = parseChunk(await cachedRes.json(), chunkKey, { fromCache: true, recordHash });
      if (val !== null && val !== undefined) {
        if (cache) cache.set(bucket, val);
        if (recordHash) coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
    } catch {}
    return null;
  };
  const tryFallback = () => (forceRefresh && !cacheOnly && !swControlled)
    ? readCached(false, !throwOnError)
    : Promise.resolve(null);
  const promise = (async () => {
    if (!forceRefresh && !swControlled && !skipCacheMatch) {
      const cached = await readCached(cacheOnly, true);
      if (cached !== null) return cached;
    }
    try {
      const res = Object.keys(fetchOpts).length > 0
        ? await fetch(relUrl, fetchOpts)
        : await fetch(relUrl);
      if (!res || !res.ok) {
        if (throwOnError) throw new Error(`HTTP ${res ? res.status : 0}`);
        return tryFallback();
      }
      if (swControlled) {
        if (cacheOnly) {
          try {
            if (res.body && typeof res.body.cancel === "function") {
              await res.body.cancel().catch(() => {});
            }
          } catch {}
          coreHooks.recordManifestFileHash?.(chunkKey);
          return true;
        }
        const val = parseChunk(await res.json(), chunkKey, { fromCache: false });
        if (val !== null && val !== undefined && cache) cache.set(bucket, val);
        coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
      const cachePutPromise = putInDetailCache(relUrl, res);
      if (cacheOnly) {
        const storedInCache = await cachePutPromise;
        if (storedInCache) {
          coreHooks.recordManifestFileHash?.(chunkKey);
          return true;
        }
        if (typeof onCachePutFailed === "function") {
          const parsed = await res.json();
          await onCachePutFailed(parsed, chunkKey, { cacheOnly: true });
          return true;
        }
        const val = parseChunk(await res.json(), chunkKey, { fromCache: false });
        if (val !== null && val !== undefined && cache) cache.set(bucket, val);
        coreHooks.recordManifestFileHash?.(chunkKey);
        return val;
      }
      const raw = await res.json();
      const val = parseChunk(raw, chunkKey, { fromCache: false });
      if (val !== null && val !== undefined && cache) cache.set(bucket, val);
      const storedInCache = await cachePutPromise;
      if (storedInCache) {
        coreHooks.recordManifestFileHash?.(chunkKey);
      } else if (typeof onCachePutFailed === "function") {
        await onCachePutFailed(raw, chunkKey, { cacheOnly: false });
      } else if (!throwOnError) {
        coreHooks.recordManifestFileHash?.(chunkKey);
      }
      return val;
    } catch (err) {
      if (isAbortErr(err, signal)) throw err;
      const fallback = await tryFallback();
      if (fallback !== null) return fallback;
      if (throwOnError) throw err;
      return null;
    }
  })().finally(() => {
    if (canDedupe && inflight.get(bucket)?.promise === promise) {
      inflight.delete(bucket);
    }
  });
  if (canDedupe) inflight.set(bucket, { promise, forceRefresh });
  return promise;
}

const STATION_TASBIH_PRESETS = Object.freeze({
  subh: Object.freeze(["zahra"]),
  dhuhr: Object.freeze(["zahra"]),
  asr: Object.freeze(["zahra"]),
  maghrib: Object.freeze(["zahra"]),
  isha: Object.freeze(["zahra"]),
  nafila_asr: Object.freeze(["istighfar70"]),
  layl: Object.freeze(["istighfar70", "afw300", "zahra"])
});

const DAY_MS = 86400000;
const MAX_TIMEOUT_MS = 2147483647;
const SHELF_FILTER_KEY = "__anytime_shelf__";
const AR_DAY_FORMS = Object.freeze({
  oblique: Object.freeze({ one: "يوم واحد", two: "يومين", few: "أيام", many: "يوماً", other: "يوم" }),
  nominative: Object.freeze({ one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" })
});

function isViewportMinWidth(minPx = 1024) {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${minPx}px)`).matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= minPx;
}

const isDesktopViewport = () => isViewportMinWidth(1024);

const STATION_TASBIH_LAUNCH_LABELS = Object.freeze({
  zahra: "بدء تسبيح الزهراء",
  istighfar70: "بدء الاستغفار 70 مرة",
  afw300: "بدء «العفو» 300 مرة"
});

function defaultTasbihLaunchResolver(pid) {
  const label = typeof pid === "string" && Object.hasOwn(STATION_TASBIH_LAUNCH_LABELS, pid)
    ? STATION_TASBIH_LAUNCH_LABELS[pid]
    : "";
  return label ? { id: pid, label } : null;
}

function buildTasbihLaunchButtonsHtml(stationId, presetsMapOrResolver, resolveItem) {
  const isDefaultMap = typeof presetsMapOrResolver === "function" || presetsMapOrResolver == null;
  const presetsMap = isDefaultMap ? STATION_TASBIH_PRESETS : presetsMapOrResolver;
  const resolver = typeof presetsMapOrResolver === "function"
    ? presetsMapOrResolver
    : (typeof resolveItem === "function" ? resolveItem : defaultTasbihLaunchResolver);
  const presetIds = typeof stationId === "string" && presetsMap && Object.hasOwn(presetsMap, stationId)
    ? presetsMap[stationId]
    : null;
  if (!presetIds || !presetIds.length) return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const item = resolver(pid);
    if (!item || !item.label) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${item.id}" aria-label="${item.label}">${ic("tasbih", "s16")}<span>${item.label}</span></button>`;
  }).join("") + `</div>`;
}

function cancelRaf(id) {
  if (id != null && typeof cancelAnimationFrame === "function") {
    try { cancelAnimationFrame(id); } catch {}
  }
  return null;
}

function clearTimer(id) {
  if (id != null && typeof clearTimeout === "function") {
    try { clearTimeout(id); } catch {}
  }
  return null;
}

function runSafe(fn) {
  try { fn(); } catch {}
}

function createCachedIdbOpener({ name, version = 1, stores = [] } = {}) {
  let dbPromise = null;
  const storeNames = Array.isArray(stores) ? stores.slice() : [];
  const reset = () => {
    dbPromise = null;
  };
  const hasCached = () => Boolean(dbPromise);
  const open = () => {
    if (dbPromise) return dbPromise;
    if (typeof indexedDB === "undefined" || !indexedDB || typeof indexedDB.open !== "function") {
      return Promise.resolve(null);
    }
    let failedSync = false;
    let currentPromise = null;
    currentPromise = new Promise(resolve => {
      const clearIfCurrent = () => {
        if (currentPromise && dbPromise === currentPromise) {
          dbPromise = null;
        }
      };
      const fail = () => {
        failedSync = true;
        clearIfCurrent();
        resolve(null);
      };
      try {
        const req = indexedDB.open(name, version);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (let i = 0; i < storeNames.length; i++) {
            const storeName = storeNames[i];
            if (!db.objectStoreNames.contains(storeName)) {
              db.createObjectStore(storeName);
            }
          }
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            try { db.close(); } catch {}
            clearIfCurrent();
          };
          db.onclose = clearIfCurrent;
          resolve(db);
        };
        req.onerror = req.onblocked = fail;
      } catch {
        fail();
      }
    });
    if (!failedSync) {
      dbPromise = currentPromise;
    }
    return currentPromise;
  };
  return { open, reset, hasCached };
}
const ALERT_CATCHUP_MS = 5 * 60 * 1000;
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});
const OBLIGATORY_ALERT_SOUND_KEYS = Object.freeze(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const LOCKED_OBLIGATORY_ALERT_KEYS = Object.freeze(["fajr", "dhuhr", "maghrib"]);
const ALERT_PREFS_DEFAULTS_VERSION = 3;
const DEFAULT_ALERT_PREFS = Object.freeze({
  defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
  enabled: true,
  fajr: true,
  shuruq: false,
  dhuhr: true,
  asr: false,
  maghrib: true,
  isha: false,
  imsak: true,
  iftar: true,
  midnight: false,
  nightPrayer: false,
  extraStations: false,
  hijriOccasions: false,
  preAlertMinutes: 0,
  soundMode: "soft",
  stationSoundModes: Object.freeze({}),
  userMutedAlerts: Object.freeze({})
});
const VALID_PRE_ALERT_MINUTES = new Set([0, 5, 10, 15]);
const VALID_ALERT_SOUND_MODES = new Set(["off", "soft", "tonal", "adhan_najaf", "adhan_hijaz", "adhan_mashhad"]);

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.hasOwn(ADHAN_CLIPS, mode));
}

function normalizeStationSoundModes(raw) {
  const out = {};
  if (!isPlainRecord(raw)) return out;
  for (const key of OBLIGATORY_ALERT_SOUND_KEYS) {
    const val = raw[key];
    if (typeof val === "string" && VALID_ALERT_SOUND_MODES.has(val)) {
      out[key] = val;
    }
  }
  return out;
}

function resolveStationSoundMode(stationId, prefs, { isPreAlert = false } = {}) {
  const effective = normalizeAlertPrefs(prefs);
  if (!isPreAlert) {
    const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
    const canonicalId = rawId === "subh" ? "fajr" : rawId;
    if (OBLIGATORY_ALERT_SOUND_SET.has(canonicalId)) {
      return effective.stationSoundModes[canonicalId] || effective.soundMode;
    }
  }
  // Pre-alerts and non-prayer stations (shuruq, imsak, midnight, extra stations): clamp Adhan clips to soft chime
  if (effective.soundMode === "off") return "off";
  return isAdhanClipMode(effective.soundMode) ? "soft" : effective.soundMode;
}

function getReferencedAdhanClipIds(prefs) {
  const effective = normalizeAlertPrefs(prefs);
  const ids = new Set();
  if (isAdhanClipMode(effective.soundMode)) ids.add(effective.soundMode);
  for (const mode of Object.values(effective.stationSoundModes)) {
    if (isAdhanClipMode(mode)) ids.add(mode);
  }
  return ids;
}

const ALERT_BOOL_KEYS = ["enabled", "fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar", "midnight", "nightPrayer", "extraStations", "hijriOccasions"];
const AUTO_SYNC_ALERT_KEYS = Object.freeze(["shuruq", "asr", "isha", "nightPrayer", "extraStations"]);

function normalizeUserMutedAlerts(raw) {
  const out = {};
  if (!isPlainRecord(raw)) return out;
  for (const key of AUTO_SYNC_ALERT_KEYS) {
    if (raw[key] === true) out[key] = true;
  }
  return out;
}

function normalizeAlertPrefs(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const rawPreMins = Number(src.preAlertMinutes);
  const out = {
    defaultsVersion: (Number.isInteger(rawVer) && rawVer > 0) ? rawVer : ALERT_PREFS_DEFAULTS_VERSION
  };
  for (const key of ALERT_BOOL_KEYS) {
    out[key] = LOCKED_OBLIGATORY_ALERT_KEYS.includes(key)
      ? true
      : (typeof src[key] === "boolean" ? src[key] : DEFAULT_ALERT_PREFS[key]);
  }
  out.preAlertMinutes = VALID_PRE_ALERT_MINUTES.has(rawPreMins) ? rawPreMins : DEFAULT_ALERT_PREFS.preAlertMinutes;
  out.soundMode = VALID_ALERT_SOUND_MODES.has(src.soundMode) ? src.soundMode : DEFAULT_ALERT_PREFS.soundMode;
  out.stationSoundModes = normalizeStationSoundModes(src.stationSoundModes);
  out.userMutedAlerts = normalizeUserMutedAlerts(src.userMutedAlerts);
  return out;
}

function readPersistedWorshipToggle(storageKey) {
  return safeGetStorageItem(storageKey) === "1";
}

function migrateLegacyAlertPrefs(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const rawVer = Number(src.defaultsVersion);
  const base = normalizeAlertPrefs(src);
  if (rawVer === 2) {
    return { ...base, defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION, imsak: true };
  }
  const canAutoEnable = base.enabled !== false;
  const muted = base.userMutedAlerts;
  const homeShuruq = readPersistedWorshipToggle(SHURUQ_TOGGLE_KEY);
  const homeAsr = readPersistedWorshipToggle(ASR_FADILA_TOGGLE_KEY);
  const homeIsha = readPersistedWorshipToggle(ISHA_OPT_TOGGLE_KEY);
  const homeTimers = loadTimerFilters();
  return normalizeAlertPrefs({
    ...base,
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION,
    imsak: true,
    midnight: false,
    shuruq: Boolean(canAutoEnable && homeShuruq && !muted.shuruq),
    asr: Boolean(canAutoEnable && homeAsr && !muted.asr),
    isha: Boolean(canAutoEnable && homeIsha && !muted.isha),
    extraStations: Boolean(canAutoEnable && homeTimers.nawafil && !muted.extraStations),
    nightPrayer: Boolean(canAutoEnable && (homeTimers.nightPrayer || homeTimers.nawafil) && !muted.nightPrayer)
  });
}

function loadAlertPrefs({ persistMigration = true } = {}) {
  const raw = readLocalStorageJson(ALERT_PREFS_KEY, null, { plainObject: true });
  if (!raw) return normalizeAlertPrefs(null);
  const rawVer = Number(raw.defaultsVersion);
  if (!Number.isInteger(rawVer) || rawVer < ALERT_PREFS_DEFAULTS_VERSION) {
    const migrated = migrateLegacyAlertPrefs(raw);
    if (persistMigration) writeLocalStorageJson(ALERT_PREFS_KEY, migrated);
    return migrated;
  }
  return normalizeAlertPrefs(raw);
}

function setAutoSyncedOptionalAlerts(alertKeys, enable) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  if (enable && curAlerts.enabled !== true) return false;
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_KEYS.includes(key)) continue;
    if (enable && curAlerts.userMutedAlerts[key] === true) continue;
    if (Boolean(next[key]) !== enable) {
      next[key] = enable;
      changed = true;
    }
  }
  if (!changed) return false;
  const normalized = normalizeAlertPrefs({ ...next, defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION });
  writeLocalStorageJson(ALERT_PREFS_KEY, normalized);
  notifyBackupDataChanged();
  state.alertPrefs = normalized;
  lazyHooks.syncAlertPrefsUI?.();
  return true;
}

function autoEnableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, true);
}

function autoDisableAlertsForOptionalOptions(alertKeys) {
  return setAutoSyncedOptionalAlerts(alertKeys, false);
}
const DEFAULT_COLLECTION_ID = "favorites";
const READER_FONT_MIN = 14;
const READER_FONT_MAX = 30;
const READER_FONT_DEFAULT = 17;
const READER_FONT_STEP = 1;
const READER_LINE_HEIGHTS = [1.8, 2.15, 2.5];
const READER_LINE_HEIGHT_DEFAULT = 2.15;
const READER_KEEP_AWAKE_DEFAULT = true;
const READER_AUTO_SCROLL_SPEEDS = [16, 28, 44, 64, 90];
const READER_AUTO_SCROLL_SPEED_DEFAULT = 28;
const READING_PROGRESS_MIN_CHARS = 1000;
const READING_PROGRESS_MAX_ITEMS = 50;
const READING_PROGRESS_DEBOUNCE_MS = 450;
const FAVORITES_TAG = "المفضلة";

const UNSET_LOCATION = Object.freeze({
  lat: null,
  lng: null,
  cityAr: "",
  countryAr: "",
  tz: "",
  source: "unset"
});
const LOCATION_STORAGE_KEY = "mafatih_location";
const LOCATION_SETTINGS_KEY = "mafatih_location_settings";
const VALID_LOCATION_SOURCES = new Set(["unset", "catalog", "nominatim", "gps", "ip", "manual"]);
const IP_GEOLOCATION_ENDPOINT = "https://get.geojs.io/v1/ip/geo.json";
const IP_GEOLOCATION_TIMEOUT_MS = 4000;
const IP_GEOLOCATION_NEAREST_KM = 120;

function readLocalStorageJson(key, fallback = null, { plainObject = false, fresh = false } = {}) {
  const raw = safeGetStorageItem(key, { fresh });
  if (!raw) return fallback;
  const k = String(key);
  let entry = storageJsonCache.get(k);
  if (!entry || entry.raw !== raw) {
    try {
      const parsed = JSON.parse(raw);
      entry = { raw, value: parsed, invalid: false };
    } catch {
      entry = { raw, value: null, invalid: true };
    }
    storageJsonCache.set(k, entry);
  }
  if (entry.invalid) return fallback;
  if (plainObject && !isPlainRecord(entry.value)) return fallback;
  return cloneJsonValue(entry.value);
}

function writeLocalStorageJson(key, value) {
  try {
    return safeSetStorageItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}

function readUnifiedLocationSettingsRaw() {
  return readLocalStorageJson(LOCATION_SETTINGS_KEY, null, { plainObject: true });
}

function readOnlineGeocodingEnabled() {
  const unified = readUnifiedLocationSettingsRaw();
  return typeof unified?.onlineGeocodingEnabled === "boolean" ? unified.onlineGeocodingEnabled : true;
}

function isValidCoords(lat, lng) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function hasResolvedLocation(loc = state.location, coords = state.coords) {
  if (loc && (loc.source === "unset" || loc.source === "default")) return false;
  if (loc && isValidCoords(loc.lat, loc.lng)) return true;
  return Boolean(coords && isValidCoords(coords.lat, coords.lng));
}

function parseSavedLocationRecord(parsed, fallbackSource) {
  if (!parsed || typeof parsed !== "object") return null;
  const rawLat = parsed.lat ?? parsed.latitude;
  const rawLng = parsed.lng ?? parsed.longitude;
  if (rawLat === null || rawLat === undefined || rawLat === "" || rawLng === null || rawLng === undefined || rawLng === "") return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!isValidCoords(lat, lng)) return null;
  const rawSource = typeof parsed.source === "string" ? parsed.source : fallbackSource;
  if (rawSource === "default" || rawSource === "unset") return null;
  const hasLabel = typeof parsed.cityAr === "string" && parsed.cityAr.trim().length > 0;
  const source = VALID_LOCATION_SOURCES.has(rawSource) ? rawSource : "gps";
  const tz = typeof parsed.tz === "string" ? parsed.tz.trim() : "";
  return {
    lat,
    lng,
    cityAr: hasLabel ? parsed.cityAr.trim() : "",
    countryAr: typeof parsed.countryAr === "string" ? parsed.countryAr.trim() : "",
    tz,
    source,
    needsMigration: !hasLabel
  };
}

function readSavedLocationRecord({ migrateLegacy = false } = {}) {
  const recUnified = parseSavedLocationRecord(readUnifiedLocationSettingsRaw(), "gps");
  if (recUnified) return recUnified;
  const recNew = parseSavedLocationRecord(readLocalStorageJson(LOCATION_STORAGE_KEY, null), "gps");
  if (recNew) return recNew;
  const parsedLegacy = readLocalStorageJson(LEGACY_COORDS_KEY, null);
  if (!parsedLegacy) return null;
  const legacySource = safeGetStorageItem(LEGACY_COORDS_SOURCE_KEY) || "gps";
  const recLegacy = parseSavedLocationRecord(parsedLegacy, legacySource);
  if (recLegacy && migrateLegacy) {
    const { needsMigration: _, ...clean } = recLegacy;
    writeLocalStorageJson(LOCATION_STORAGE_KEY, clean);
  }
  return recLegacy;
}

function readSavedLocation() {
  return readSavedLocationRecord({ migrateLegacy: true }) || { ...UNSET_LOCATION, needsMigration: false };
}

function hydrateSavedLocationState(loc = readSavedLocation(), { unresolvedStatus = "failed" } = {}) {
  const next = loc || readSavedLocation();
  const resolved = hasResolvedLocation(next, null);
  state.location = resolved
    ? {
        lat: next.lat,
        lng: next.lng,
        cityAr: next.cityAr,
        countryAr: next.countryAr,
        tz: next.tz || "",
        source: next.source
      }
    : { ...UNSET_LOCATION };
  state.coords = resolved ? { lat: next.lat, lng: next.lng } : null;
  state.locationStatus = resolved ? "resolved" : unresolvedStatus;
  state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
  return state.location;
}

const INITIAL_LOCATION = readSavedLocation();
const TIMER_FILTERS_STORAGE_KEY = "mafatih_timer_filters_v1";

function normalizeTimerFilters(raw) {
  const src = isPlainRecord(raw) ? raw : {};
  const nawafil = typeof src.nawafil === "boolean" ? src.nawafil : false;
  const nightPrayerRaw = typeof src.nightPrayer === "boolean" ? src.nightPrayer : false;
  return {
    obligatory: true,
    nightPrayer: nawafil ? true : nightPrayerRaw,
    nawafil,
    taqibat: typeof src.taqibat === "boolean" ? src.taqibat : true,
    adhkar: typeof src.adhkar === "boolean" ? src.adhkar : true,
    fastObligatory: true,
    fastRecommended: typeof src.fastRecommended === "boolean" ? src.fastRecommended : false,
    nightPrayerBeforeNawafil: typeof src.nightPrayerBeforeNawafil === "boolean" ? src.nightPrayerBeforeNawafil : (nawafil ? true : nightPrayerRaw)
  };
}

function loadTimerFilters() {
  return normalizeTimerFilters(readLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, null));
}

const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: SHURUQ_TOGGLE_KEY, alertKey: "shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: ASR_FADILA_TOGGLE_KEY, alertKey: "asr" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: ISHA_OPT_TOGGLE_KEY, alertKey: "isha" }
];
function createDefaultTasbihState() {
  return {
    presetId: "custom",
    stage: 0,
    count: 0,
    completed: false,
    customTarget: null,
    haptic: true,
    sound: false,
    fullAreaTap: false,
    customLabel: "",
    customPresets: [],
    presetProgress: {}
  };
}

const state = {
  data: [],
  dataById: new Map(),
  dailyItems: [],
  cities: [],
  citiesLoaded: false,
  citiesPromise: null,
  calendarSchedule: null,
  hijriDayBuckets: null,
  timingWindows: null,
  sourcesCatalog: [],
  sourcesById: new Map(),
  citationsById: null,
  citationsLoaded: false,
  dataMode: "static",
  dataLoaded: false,
  dataError: null,
  dataPromise: null,
  catalogManifest: null,
  manifestHashes: {},
  offlinePack: {
    totalBuckets: 0,
    cachedBuckets: new Set(),
    downloading: false,
    error: false,
    probed: false,
    abortController: null
  },
  renderedTabs: { times: false, calendar: false, library: false, tracker: false },
  dirtyTabs: { calendar: true, library: true, tracker: true },
  location: {
    lat: INITIAL_LOCATION.lat,
    lng: INITIAL_LOCATION.lng,
    cityAr: INITIAL_LOCATION.cityAr,
    countryAr: INITIAL_LOCATION.countryAr,
    tz: INITIAL_LOCATION.tz || "",
    source: INITIAL_LOCATION.source
  },
  locationStatus: hasResolvedLocation(INITIAL_LOCATION, null) ? "resolved" : "resolving",
  locationNeedsMigration: Boolean(INITIAL_LOCATION.needsMigration),
  onlineGeocodingEnabled: readOnlineGeocodingEnabled(),
  locationDialogOpen: false,
  calcDialogOpen: false,
  qiblaDialogOpen: false,
  backupDialogOpen: false,
  linkedBackupHandle: null,
  linkedBackupUpdatedAt: null,
  calcSettings: null,
  calcSettingsDraft: null,
  coords: hasResolvedLocation(INITIAL_LOCATION, null) ? { lat: INITIAL_LOCATION.lat, lng: INITIAL_LOCATION.lng } : null,
  gpsLoading: false,
  hijriOffset: 0,
  hijri: null,
  viewHijri: null,
  selectedDay: null,
  ...Object.fromEntries(WORSHIP_TOGGLES.map(({ stateKey, storageKey }) => [
    stateKey,
    safeGetStorageItem(storageKey) === "1"
  ])),
  timerFilters: loadTimerFilters(),
  firedToday: {},
  alertPrefs: loadAlertPrefs(),
  globalSearch: "",
  globalSearchTemporal: "all",
  globalSearchType: "all",
  globalSearchCategory: "all",
  globalSearchLimit: 25,
  recentSearches: [],
  readerFontSize: READER_FONT_DEFAULT,
  readerLineHeight: READER_LINE_HEIGHT_DEFAULT,
  readerSepia: false,
  readerShowTashkeel: true,
  readerKeepAwake: READER_KEEP_AWAKE_DEFAULT,
  readerAutoScrollSpeed: READER_AUTO_SCROLL_SPEED_DEFAULT,
  bookmarks: [],
  collections: [],
  activeLibraryCollectionId: "all",
  readingProgress: {},
  activeReader: null,
  activeTab: "times",
  worshipHistory: {},
  qadaLedger: {
    counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  },
  historyRangeDays: 7,
  trackerSelectedDateKey: null,
  tasbih: createDefaultTasbihState(),
  stations: [],
  stationsDayKey: "",
  activeModal: null
};

const SVG_SPRITE_HREF = "./assets/icons/sprite.svg?v=66";
const $ = (s, r = typeof document !== "undefined" ? document : null) => (r ? r.querySelector(s) : null);
const $$ = (s, r = typeof document !== "undefined" ? document : null) => (r ? Array.from(r.querySelectorAll(s)) : []);
function setTextIfChanged(node, text) {
  if (!node) return;
  const next = String(text ?? "");
  const first = node.firstChild;
  if (first && first.nodeType === 3 && !first.nextSibling) {
    if (first.nodeValue !== next) first.nodeValue = next;
    return;
  }
  if (node.textContent !== next) node.textContent = next;
}
function setHiddenIfChanged(node, hidden) {
  if (!node) return;
  const next = Boolean(hidden);
  if (node.hidden !== next) node.hidden = next;
}
function toggleClassIfChanged(node, cls, force) {
  if (!node || !node.classList) return;
  const next = Boolean(force);
  if (node.classList.contains(cls) !== next) node.classList.toggle(cls, next);
}
function setAttrIfChanged(node, name, value) {
  if (!node) return;
  if (value === null || value === undefined) {
    if (node.getAttribute(name) !== null) node.removeAttribute(name);
    return;
  }
  const str = String(value);
  if (node.getAttribute(name) !== str) node.setAttribute(name, str);
}
const _EL_DIRECT_PROPS = new Set(["id", "type", "name", "value", "placeholder", "title", "tabIndex", "htmlFor", "min", "max", "step", "maxLength", "rows", "cols"]);
function _collectElChildren(items, out) {
  for (let i = 0; i < items.length; i++) {
    const c = items[i];
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) _collectElChildren(c, out);
    else out.push(c);
  }
}
function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  let kidArgs = children;
  if (attrs != null && typeof attrs === "object" && !Array.isArray(attrs) && attrs.nodeType == null) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null) continue;
      if (k === "class" || k === "className") {
        const cls = Array.isArray(v) ? v.filter(Boolean).join(" ") : String(v);
        if (cls) node.className = cls;
      } else if (k === "dataset" && typeof v === "object") {
        for (const [dk, dv] of Object.entries(v)) {
          if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
        }
      } else if (k === "style" && typeof v === "object") {
        for (const [sk, sv] of Object.entries(v)) {
          if (sv !== undefined && sv !== null) {
            if (sk.startsWith("--")) node.style.setProperty(sk, String(sv));
            else node.style[sk] = String(sv);
          }
        }
      } else if (k === "on" && typeof v === "object") {
        for (const [evt, fn] of Object.entries(v)) {
          if (typeof fn === "function") node.addEventListener(evt, fn);
        }
      } else if (k.startsWith("on") && typeof v === "function") {
        node[k] = v;
      } else if (k === "text" || k === "textContent") {
        node.textContent = String(v);
      } else if (typeof v === "boolean") {
        if (k.startsWith("aria-") || k.startsWith("data-")) node.setAttribute(k, v ? "true" : "false");
        else if (k in node) node[k] = v;
        else if (v) node.setAttribute(k, "");
      } else if (_EL_DIRECT_PROPS.has(k)) {
        node[k] = v;
      } else {
        node.setAttribute(k, String(v));
      }
    }
  } else if (attrs !== undefined) {
    kidArgs = [attrs, ...children];
  }
  if (kidArgs.length) {
    const flat = [];
    _collectElChildren(kidArgs, flat);
    if (flat.length && flat.every(c => typeof c === "string" || typeof c === "number")) {
      node.textContent = flat.length === 1 ? String(flat[0]) : flat.join("");
    } else {
      for (let i = 0; i < flat.length; i++) {
        const c = flat[i];
        node.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
      }
    }
  }
  return node;
}
const ic = (name, cls = "") => `<svg class="ms${cls ? " " + cls : ""}" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-${name}"/></svg>`;
function setSvgIcon(svgEl, name) {
  if (!svgEl) return;
  const useEl = svgEl.querySelector("use");
  if (useEl) useEl.setAttribute("href", `${SVG_SPRITE_HREF}#ic-${name}`);
}

function announceStatus(text, options = {}) {
  const msg = typeof text === "string" ? text.trim() : "";
  if (!msg) return;
  const assertive = Boolean(options && options.politeness === "assertive");
  const el = assertive ? ($("#a11yAlert") || $("#a11yStatus")) : $("#a11yStatus");
  if (!el) return;
  announceStatus._t = clearTimer(announceStatus._t);
  el.textContent = "";
  announceStatus._t = setTimeout(() => { el.textContent = msg; }, 20);
}

function resolveRelocationFocusTarget(target) {
  const isFocusable = node => Boolean(node && typeof node.focus === "function" && !isElementHiddenOrDisabled(node));
  const raw = typeof target === "function" ? target() : target;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const candidate = typeof item === "function" ? item() : item;
      if (isFocusable(candidate)) return candidate;
    }
    return null;
  }
  return isFocusable(raw) ? raw : null;
}

function relocateFocusBeforeStateChange(control, target, options = {}) {
  if (!control) return false;
  const force = typeof options === "boolean" ? options : Boolean(options?.force);
  const preventScroll = typeof options === "object" && options !== null && "preventScroll" in options
    ? Boolean(options.preventScroll)
    : true;
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const hasFocus = Boolean(active) && (active === control || (typeof control.contains === "function" && control.contains(active)));
  if (!hasFocus && !force) return false;
  const next = resolveRelocationFocusTarget(target);
  if (!next) return false;
  return focusElementSafely(next, { preventScroll });
}

function normalizeFieldInputs(inputs) {
  if (!inputs) return [];
  return (Array.isArray(inputs) ? inputs : [inputs]).filter(Boolean);
}

function updateDescribedByToken(el, token, add) {
  if (!el || !token || typeof el.getAttribute !== "function" || typeof el.setAttribute !== "function") return;
  const raw = el.getAttribute("aria-describedby");
  if (!add && !raw) return;
  const tokens = String(raw || "").split(/\s+/).filter(t => t && (add || t !== token));
  if (add && !tokens.includes(token)) tokens.push(token);
  if (tokens.length) {
    el.setAttribute("aria-describedby", tokens.join(" "));
  } else if (typeof el.removeAttribute === "function") {
    el.removeAttribute("aria-describedby");
  }
}

function setFieldError(inputs, errorEl, message, options = {}) {
  const msg = message == null ? "" : String(message);
  if (!msg) {
    clearFieldError(inputs, errorEl);
    return;
  }
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  let firstFocusable = null;
  for (const input of list) {
    if (typeof input.setAttribute === "function") {
      input.setAttribute("aria-invalid", "true");
    }
    if (errorId) updateDescribedByToken(input, errorId, true);
    if (!firstFocusable && isElementFocusableForRelocation(input)) {
      firstFocusable = input;
    }
  }
  if (options?.focus && firstFocusable) {
    focusWithPreventScroll(firstFocusable, Boolean(options.preventScroll));
  }
  if (options?.announce) {
    announceStatus(msg);
  }
}

function clearFieldError(inputs, errorEl) {
  const list = normalizeFieldInputs(inputs);
  const errorId = errorEl?.id ? String(errorEl.id) : "";
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  for (const input of list) {
    if (typeof input.removeAttribute === "function") {
      input.removeAttribute("aria-invalid");
    }
    if (errorId) updateDescribedByToken(input, errorId, false);
  }
}

function hideAndMoveFocus(control, target, forceOrOptions = false) {
  if (!control) return;
  const opts = typeof forceOrOptions === "boolean"
    ? { force: forceOrOptions, preventScroll: true }
    : (forceOrOptions || {});
  relocateFocusBeforeStateChange(control, target, opts);
  control.hidden = true;
}

function bindTablistKeyboard(tablistEl, tabsOrGetter, onActivate) {
  if (!tablistEl || typeof onActivate !== "function") return;
  const handler = e => {
    const key = e?.key;
    if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "Home" && key !== "End") return;
    const rawTabs = typeof tabsOrGetter === "function" ? tabsOrGetter() : tabsOrGetter;
    const tabs = Array.isArray(rawTabs) ? rawTabs.filter(Boolean) : [];
    if (tabs.length < 2) return;
    const currentIdx = Math.max(
      0,
      tabs.findIndex(t => t === document.activeElement || t.getAttribute?.("aria-selected") === "true")
    );
    const isRtl =
      (typeof document !== "undefined" && document.documentElement?.dir === "rtl") ||
      tablistEl.dir === "rtl";
    let nextIdx;
    if (key === "Home") {
      nextIdx = 0;
    } else if (key === "End") {
      nextIdx = tabs.length - 1;
    } else {
      const step = key === "ArrowLeft" ? (isRtl ? 1 : -1) : (isRtl ? -1 : 1);
      nextIdx = (currentIdx + step + tabs.length) % tabs.length;
    }
    if (typeof e.preventDefault === "function") e.preventDefault();
    const nextTab = tabs[nextIdx];
    if (nextTab) onActivate(nextTab, nextIdx);
  };
  if (typeof tablistEl.addEventListener === "function") {
    tablistEl.addEventListener("keydown", handler);
  } else {
    tablistEl.onkeydown = handler;
  }
}

const appBar = $("#appBar");
if (appBar && typeof addEventListener === "function") {
  addEventListener("scroll", () => appBar.classList.toggle("scrolled", scrollY > 4), { passive: true });
}

const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeObjectKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

function toPlainObject(map) {
  const out = {};
  if (!map || typeof map !== "object") return out;
  for (const key of Object.keys(map)) {
    if (!isSafeObjectKey(key)) continue;
    out[key] = map[key];
  }
  return out;
}

function formatArCount(count, forms = {}) {
  const raw = Number(count);
  const n = Number.isFinite(raw) ? Math.max(0, Math.trunc(raw)) : 0;
  const other = forms.other || forms.singular || forms.one || "";
  const many = forms.many || other;
  const few = forms.few || other;
  const one = forms.one || (other ? `1 ${other}` : "1");
  const two = forms.two || (other ? `2 ${other}` : "2");
  if (n === 0) return forms.zero || (other ? `0 ${other}` : "0");
  if (n === 1) return one;
  if (n === 2) return two;
  const mod100 = n % 100;
  if (mod100 >= 3 && mod100 <= 10) return few ? `${n} ${few}` : String(n);
  if (mod100 >= 11 && mod100 <= 99) return many ? `${n} ${many}` : String(n);
  return other ? `${n} ${other}` : String(n);
}

function isArabicDiacriticCode(code) {
  return (code >= 0x064B && code <= 0x065F) || code === 0x0670 || code === 0x0640;
}

function stripArabicTashkeel(text) {
  return String(text || "").replace(/[\u064B-\u065F\u0670]/g, "");
}

function foldArabicCharCode(code, ch) {
  if (code === 0x0623 || code === 0x0625 || code === 0x0622 || code === 0x0671) return "ا";
  if (code === 0x0649 || code === 0x0626 || code === 0x06CC) return "ي";
  if (code === 0x0624) return "و";
  if (code === 0x06A9) return "ك";
  if (code === 0x0629) return "ه";
  return ch;
}

function normAr(s) {
  if (!s) return "";
  const str = String(s);
  const len = str.length;
  let out = "";
  let chunkStart = 0;
  for (let i = 0; i < len; i++) {
    const code = str.charCodeAt(i);
    if (isArabicDiacriticCode(code)) {
      if (i > chunkStart) out += str.slice(chunkStart, i);
      chunkStart = i + 1;
      continue;
    }
    const ch = str[i];
    const folded = foldArabicCharCode(code, ch);
    if (folded !== ch) {
      if (i > chunkStart) out += str.slice(chunkStart, i);
      out += folded;
      chunkStart = i + 1;
    }
  }
  if (chunkStart === 0) {
    out = str;
  } else if (chunkStart < len) {
    out += str.slice(chunkStart);
  }
  if (out.includes("ذو ")) {
    out = out.replace(/ذو القعده/g, "ذي القعده").replace(/ذو الحجه/g, "ذي الحجه");
  }
  return out;
}

const itemNormFieldCache = new WeakMap();

function getOrComputeItemNormField(it, cacheProp, rawProp) {
  if (!it || typeof it !== "object") return "";
  const raw = it[rawProp];
  if (raw == null || raw === "") return "";
  let entry = itemNormFieldCache.get(it);
  if (!entry) {
    entry = Object.create(null);
    itemNormFieldCache.set(it, entry);
  }
  const cached = entry[cacheProp];
  if (cached && cached.raw === raw) return cached.norm;
  const norm = normAr(raw);
  entry[cacheProp] = { raw, norm };
  return norm;
}

const FIRST_INTERACT_EVENTS = ["pointerdown", "keydown", "click"];
const interactedDocuments = new WeakSet();

function hasUserActivated() {
  if (typeof document !== "undefined" && document !== null && interactedDocuments.has(document)) {
    return true;
  }
  try {
    return Boolean(
      typeof navigator !== "undefined" &&
      navigator &&
      navigator.userActivation &&
      navigator.userActivation.hasBeenActive
    );
  } catch {
    return false;
  }
}

function onFirstUserInteraction(callback, options = {}) {
  if (typeof callback !== "function") return () => {};
  if (typeof document === "undefined" || typeof document.addEventListener !== "function") {
    return () => {};
  }
  const doc = document;
  const includeVisibilityHidden = Boolean(options && options.includeVisibilityHidden);
  let fired = false;

  const cleanup = () => {
    for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
      try { doc.removeEventListener(FIRST_INTERACT_EVENTS[i], onInteract, true); } catch {}
    }
    if (includeVisibilityHidden) {
      try { doc.removeEventListener("visibilitychange", onVisChange, true); } catch {}
    }
  };

  const trigger = ev => {
    if (fired) return;
    fired = true;
    cleanup();
    callback(ev);
  };

  const onInteract = ev => {
    try { interactedDocuments.add(doc); } catch {}
    trigger(ev);
  };

  const onVisChange = ev => {
    if (doc.visibilityState === "hidden") {
      trigger(ev);
    }
  };

  for (let i = 0; i < FIRST_INTERACT_EVENTS.length; i++) {
    try { doc.addEventListener(FIRST_INTERACT_EVENTS[i], onInteract, { capture: true, passive: true, once: true }); } catch {}
  }
  if (includeVisibilityHidden) {
    try { doc.addEventListener("visibilitychange", onVisChange, { capture: true, passive: true }); } catch {}
  }
  return cleanup;
}

function normalizeUiDigits(text) {
  if (text == null) return "";
  return String(text).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, ch => {
    const code = ch.charCodeAt(0);
    return String(code >= 0x06F0 ? code - 0x06F0 : code - 0x0660);
  });
}

function isolateLtr(text) {
  if (text == null) return "";
  const str = String(text);
  if (!str) return "";
  if (str.startsWith("\u2066") && str.endsWith("\u2069")) return str;
  return `\u2066${str}\u2069`;
}

async function copyTextFallback(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(text);
    return true;
  }
  return false;
}

function resolveUserAgent(uaOverride) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  const ua = typeof uaOverride === "string"
    ? uaOverride
    : (nav && typeof nav.userAgent === "string" ? nav.userAgent : "");
  return { nav, ua };
}

function isIosDevice(uaOverride) {
  const { nav, ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return /iPhone|iPad|iPod/i.test(ua)
    || Boolean(/Macintosh/i.test(ua) && nav && Number(nav.maxTouchPoints) > 1);
}

function isIosSafariBrowser(uaOverride) {
  const { ua } = resolveUserAgent(uaOverride);
  if (!ua) return false;
  return Boolean(isIosDevice(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua));
}

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
let cachedMatchMediaFn = null;
let cachedReducedMotionMql = null;
let cachedReducedMotion = false;
let cachedReducedMotionChangeHandler = null;

function detachReducedMotionListener() {
  if (!cachedReducedMotionMql || !cachedReducedMotionChangeHandler) return;
  try {
    if (typeof cachedReducedMotionMql.removeEventListener === "function") {
      cachedReducedMotionMql.removeEventListener("change", cachedReducedMotionChangeHandler);
    }
  } catch {}
  cachedReducedMotionChangeHandler = null;
}

function prefersReducedMotion() {
  try {
    const hasWindowMatchMedia = typeof window !== "undefined" && typeof window.matchMedia === "function";
    const matchMediaFn = hasWindowMatchMedia
      ? window.matchMedia
      : (typeof matchMedia === "function" ? matchMedia : null);
    if (!matchMediaFn) {
      detachReducedMotionListener();
      cachedMatchMediaFn = null;
      cachedReducedMotionMql = null;
      cachedReducedMotion = false;
      return false;
    }
    if (matchMediaFn !== cachedMatchMediaFn || !cachedReducedMotionMql) {
      detachReducedMotionListener();
      cachedMatchMediaFn = matchMediaFn;
      const mql = hasWindowMatchMedia
        ? window.matchMedia(REDUCED_MOTION_QUERY)
        : matchMediaFn(REDUCED_MOTION_QUERY);
      cachedReducedMotionMql = mql || null;
      cachedReducedMotion = Boolean(mql && mql.matches);
      if (mql) {
        const onChange = e => {
          cachedReducedMotion = Boolean(e && typeof e.matches === "boolean" ? e.matches : mql.matches);
        };
        cachedReducedMotionChangeHandler = onChange;
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", onChange);
        }
      }
    }
    return cachedReducedMotion;
  } catch {
    return false;
  }
}

const DETAIL_CHUNK_STEP = 50;
const DETAIL_CHUNK_COUNT = 15;

function getRequiredDetailBuckets(items = state.data) {
  if (!Array.isArray(items) || !items.length) return [];
  const buckets = new Set();
  for (const it of items) {
    if (!it || typeof it !== "object") continue;
    const id = Number(it.id);
    if (Number.isFinite(id) && id >= 0) {
      buckets.add(Math.floor(id / DETAIL_CHUNK_STEP));
    }
  }
  return Array.from(buckets).sort((a, b) => a - b);
}

function indexSourcesCatalog(catalog) {
  const map = new Map();
  if (Array.isArray(catalog)) {
    for (const src of catalog) {
      if (src && typeof src === "object" && typeof src.source_id === "string" && src.source_id.trim()) {
        map.set(src.source_id.trim(), src);
      }
    }
  } else if (catalog && typeof catalog === "object") {
    for (const [key, src] of Object.entries(catalog)) {
      if (src && typeof src === "object") {
        const sid = typeof src.source_id === "string" && src.source_id.trim() ? src.source_id.trim() : key;
        if (sid) map.set(sid, { source_id: sid, ...src });
      }
    }
  }
  return map;
}

function getFreshCoreStations(now = new Date()) {
  const hasValidator = typeof coreHooks.isWorshipCacheValid === "function";
  let stations = hasValidator && coreHooks.isWorshipCacheValid(now) ? (state.stations || []) : [];
  if (!stations.length && typeof coreHooks.buildWorshipStations === "function") {
    stations = coreHooks.buildWorshipStations(now) || [];
  }
  if (!stations.length && !hasValidator) {
    stations = state.stations || [];
  }
  return stations.filter(s => s && s.isCore);
}

function isAbortErr(err, signal) {
  return Boolean(signal?.aborted || err?.name === "AbortError");
}

async function runAbortablePool(items, workerFn, { concurrency = 3, signal, isAborted } = {}) {
  let aborted = Boolean(signal?.aborted || isAborted?.());
  if (!Array.isArray(items) || !items.length || aborted) {
    return { aborted };
  }
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < items.length) {
      if (aborted || signal?.aborted || isAborted?.()) {
        aborted = true;
        return;
      }
      const item = items[nextIdx++];
      try {
        await workerFn(item);
      } catch (err) {
        if (isAbortErr(err, signal)) {
          aborted = true;
          return;
        }
        throw err;
      }
    }
  };
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return { aborted };
}

export {
  getFreshCoreStations,
  HIJRI_CONFIG,
  HIJRI_MONTHS,
  DOW_NAMES,
  GREGORIAN_MONTHS_AR,
  formatGregorianDateAr,
  formatGregorianTimestampAr,
  WUDU_STEPS,
  PROGRESS_KEY,
  PROGRESS_MAX_DAYS,
  LEGACY_COMPLETIONS_KEY,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  THEME_KEY,
  CONTRAST_KEY,
  CALC_SETTINGS_KEY,
  LEGACY_COORDS_KEY,
  LEGACY_COORDS_SOURCE_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
  TASBIH_STATE_KEY,
  HIJRI_OFFSET_KEY,
  LEGACY_HIJRI_OVERRIDE_KEY,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  readSavedDeedMetaCache,
  syncSavedDeedMetaCache,
  READING_PROGRESS_KEY,
  FIRED_ALERTS_KEY,
  ALERT_PREFS_KEY,
  ADHAN_AUDIO_CACHE,
  DETAIL_CACHE_NAME,
  hasDetailCachesApi,
  isSwControlledPage,
  getDetailCacheHandle,
  resetDetailCacheHandle,
  putInDetailCache,
  fetchCachedDetailChunk,
  DAY_MS,
  MAX_TIMEOUT_MS,
  SHELF_FILTER_KEY,
  AR_DAY_FORMS,
  isViewportMinWidth,
  isDesktopViewport,
  buildTasbihLaunchButtonsHtml,
  cancelRaf,
  clearTimer,
  runSafe,
  createCachedIdbOpener,
  ALERT_CATCHUP_MS,
  ADHAN_CLIPS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  ALERT_PREFS_DEFAULTS_VERSION,
  LOCKED_OBLIGATORY_ALERT_KEYS,
  AUTO_SYNC_ALERT_KEYS,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  normalizeAlertPrefs,
  loadAlertPrefs,
  autoEnableAlertsForOptionalOptions,
  autoDisableAlertsForOptionalOptions,
  EXCUSED_PAUSE_ACTIVE_KEY,
  isExcusedPauseActiveCached,
  LINKED_BACKUP_ACTIVE_KEY,
  isLinkedBackupActiveCached,
  invalidateStorageCacheKey,
  clearStorageCache,
  MAFATIH_MANIFEST_HASHES_KEY,
  MAFATIH_CATALOG_IDB_WARM_KEY,
  MAFATIH_CATALOG_IDB_WARM_HOME_KEY,
  MAFATIH_CATALOG_IDB_WARM_FULL_KEY,
  CANONICAL_SHELF_ORDER,
  getFastingDayRuling,
  getFastingDayInfo,
  isObligatoryFastingHijriDate,
  notifyBackupDataChanged,
  readExcusedPauseActive,
  saveExcusedPauseActive,
  DEFAULT_COLLECTION_ID,
  READER_FONT_MIN,
  READER_FONT_MAX,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHTS,
  READER_LINE_HEIGHT_DEFAULT,
  READER_KEEP_AWAKE_DEFAULT,
  READER_AUTO_SCROLL_SPEEDS,
  READER_AUTO_SCROLL_SPEED_DEFAULT,
  READING_PROGRESS_MIN_CHARS,
  READING_PROGRESS_MAX_ITEMS,
  READING_PROGRESS_DEBOUNCE_MS,
  FAVORITES_TAG,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  IP_GEOLOCATION_ENDPOINT,
  IP_GEOLOCATION_TIMEOUT_MS,
  IP_GEOLOCATION_NEAREST_KM,
  VALID_LOCATION_SOURCES,
  readLocalStorageJson,
  isValidCoords,
  hasResolvedLocation,
  parseSavedLocationRecord,
  readSavedLocationRecord,
  readSavedLocation,
  hydrateSavedLocationState,
  WORSHIP_TOGGLES,
  TIMER_FILTERS_STORAGE_KEY,
  normalizeTimerFilters,
  loadTimerFilters,
  createDefaultTasbihState,
  state,
  SVG_SPRITE_HREF,
  $,
  $$,
  el,
  bindHooks,
  setTextIfChanged,
  setHiddenIfChanged,
  toggleClassIfChanged,
  setAttrIfChanged,
  ic,
  setSvgIcon,
  announceStatus,
  setFieldError,
  clearFieldError,
  hideAndMoveFocus,
  bindTablistKeyboard,
  isSafeObjectKey,
  toPlainObject,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  writeLocalStorageJson,
  isOfflineNow,
  isAbortErr,
  runAbortablePool,
  DETAIL_CHUNK_STEP,
  DETAIL_CHUNK_COUNT,
  formatArCount,
  stripArabicTashkeel,
  normAr,
  getOrComputeItemNormField,
  hasUserActivated,
  onFirstUserInteraction,
  normalizeUiDigits,
  isolateLtr,
  copyTextFallback,
  isIosDevice,
  isIosSafariBrowser,
  prefersReducedMotion,
  getRequiredDetailBuckets,
  indexSourcesCatalog,
  QADA_CATEGORY_IDS,
  QADA_CATEGORY_SET,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  QADA_MAX_COUNT,
  QADA_AUTO_ACCRUAL_MAX_DAYS,
  isSafeQadaInt,
  isValidQadaPace,
  clampQadaInt,
  cloneQadaMap,
  isQadaValidHijriKey,
  sanitizeQadaLogEntry,
  normalizeQadaLedger,
  getQadaTotals,
  getQadaTotalCount
};

const QADA_CATEGORY_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"];
const QADA_CATEGORY_SET = new Set(QADA_CATEGORY_IDS);
const QADA_RECENT_LOG_MAX = 20;
const QADA_MAX_RECONCILED_DATES = 120;
const QADA_DAILY_PACE_MIN = 1;
const QADA_DAILY_PACE_MAX = 5;
const QADA_MAX_COUNT = 1000000;
const QADA_AUTO_ACCRUAL_MAX_DAYS = 7;

function isSafeQadaInt(val) {
  return Number.isInteger(val) && val >= 0 && val <= QADA_MAX_COUNT;
}

function isValidQadaPace(val) {
  return Number.isInteger(val) && val >= QADA_DAILY_PACE_MIN && val <= QADA_DAILY_PACE_MAX;
}

function clampQadaInt(val, max = QADA_MAX_COUNT) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") return 0;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(max, Math.floor(num));
}

function cloneQadaMap(src) {
  const out = {};
  for (const cat of QADA_CATEGORY_IDS) {
    const v = src?.[cat];
    out[cat] = Number.isInteger(v) && v >= 0 ? Math.min(QADA_MAX_COUNT, v) : 0;
  }
  return out;
}

function createDefaultQadaLedger() {
  const counts = {};
  const baselines = {};
  for (const id of QADA_CATEGORY_IDS) {
    counts[id] = 0;
    baselines[id] = 0;
  }
  return {
    counts,
    baselines,
    dailyPace: 1,
    recentLog: [],
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: []
  };
}

function isQadaValidHijriKey(key) {
  if (typeof coreHooks.isValidHijriDateKey === "function") return coreHooks.isValidHijriDateKey(key);
  const str = String(key || "");
  return ISO_DATE_KEY_RE.test(str) && Number(str.slice(0, 4)) < 1900;
}

function sanitizeQadaLogEntry(entry) {
  if (!isPlainRecord(entry)) return null;
  const out = {
    type: typeof entry.type === "string" ? entry.type : "step",
    at: typeof entry.at === "string" ? entry.at : new Date().toISOString(),
    prevCounts: cloneQadaMap(entry.prevCounts),
    prevBaselines: cloneQadaMap(entry.prevBaselines),
    prevDailyPace: isValidQadaPace(entry.prevDailyPace) ? entry.prevDailyPace : 1
  };
  if (typeof entry.category === "string" && QADA_CATEGORY_SET.has(entry.category)) {
    out.category = entry.category;
  }
  if (Number.isInteger(entry.delta)) {
    out.delta = entry.delta;
  }
  if (Number.isInteger(entry.prayerDays) && entry.prayerDays >= 0) {
    out.prayerDays = entry.prayerDays;
  }
  if (Number.isInteger(entry.fastingDays) && entry.fastingDays >= 0) {
    out.fastingDays = entry.fastingDays;
  }
  return out;
}

function normalizeQadaLedger(raw) {
  const base = createDefaultQadaLedger();
  if (!isPlainRecord(raw)) return base;
  const srcCounts = isPlainRecord(raw.counts) ? raw.counts : raw;
  const srcBaselines = isPlainRecord(raw.baselines) ? raw.baselines : null;
  for (const id of QADA_CATEGORY_IDS) {
    base.counts[id] = clampQadaInt(srcCounts[id]);
    base.baselines[id] = srcBaselines ? clampQadaInt(srcBaselines[id]) : 0;
  }
  if (isValidQadaPace(raw.dailyPace)) {
    base.dailyPace = raw.dailyPace;
  }
  if (Array.isArray(raw.recentLog)) {
    base.recentLog = raw.recentLog.map(sanitizeQadaLogEntry).filter(Boolean).slice(-QADA_RECENT_LOG_MAX);
  }
  base.autoAccrualEnabled = raw.autoAccrualEnabled === true;
  base.lastReconciledDate = isQadaValidHijriKey(raw.lastReconciledDate) ? String(raw.lastReconciledDate) : "";
  const recSet = new Set();
  if (Array.isArray(raw.reconciledDates)) {
    for (const k of raw.reconciledDates) {
      if (isQadaValidHijriKey(k)) recSet.add(String(k));
    }
  }
  if (base.lastReconciledDate) recSet.add(base.lastReconciledDate);
  base.reconciledDates = Array.from(recSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  if (base.reconciledDates.length) {
    const latestRec = base.reconciledDates[base.reconciledDates.length - 1];
    if (!base.lastReconciledDate || latestRec > base.lastReconciledDate) {
      base.lastReconciledDate = latestRec;
    }
  }
  return base;
}

function getQadaTotals(ledger = state.qadaLedger) {
  const norm = normalizeQadaLedger(ledger);
  const dailyPrayersTotal = OBLIGATORY_PRAYER_IDS.reduce((sum, id) => sum + (norm.counts[id] || 0), 0);
  const ayatTotal = norm.counts.ayat || 0;
  const prayersTotal = dailyPrayersTotal + ayatTotal;
  const fastingTotal = norm.counts.fasting || 0;
  return {
    dailyPrayersTotal,
    ayatTotal,
    prayersTotal,
    fastingTotal,
    grandTotal: prayersTotal + fastingTotal
  };
}

function getQadaTotalCount(ledger = state.qadaLedger) {
  return getQadaTotals(ledger).grandTotal;
}

coreHooks.normalizeQadaLedger = normalizeQadaLedger;

// --- Civil-date timezone & prayer calculation settings utilities ---
/**
 * Zero-dependency client-side civil-date timezone utility module.
 * Uses native Intl.DateTimeFormat (formatToParts) with per-IANA-timezone
 * formatter caching and pure UTC civil-date arithmetic.
 */

const DATE_PARTS_CACHE = new Map();
const DATETIME_PARTS_CACHE = new Map();
const VALID_TZ_CACHE = new Map();
const CIVIL_DATE_MINUTE_CACHE = new Map();
const CIVIL_DATE_CACHE_MAX = 64;
let localDatePartsFmt = null;
let localDateTimePartsFmt = null;

export function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function toSafeDate(date) {
  if (isValidDateObj(date)) return date;
  if (date !== undefined && date !== null) {
    const parsed = new Date(date);
    if (isValidDateObj(parsed)) return parsed;
  }
  return new Date();
}

function normalizeTimeZone(timeZone) {
  return typeof timeZone === "string" ? timeZone.trim() : "";
}

const DATE_FMT_OPTS = { year: "numeric", month: "2-digit", day: "2-digit" };
const DATETIME_FMT_OPTS = { ...DATE_FMT_OPTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

function getLocalPartsFormatter(withTime) {
  if (withTime) {
    return (localDateTimePartsFmt ||= new Intl.DateTimeFormat("en-US", DATETIME_FMT_OPTS));
  }
  return (localDatePartsFmt ||= new Intl.DateTimeFormat("en-US", DATE_FMT_OPTS));
}

function getPartsFormatter(timeZone, withTime = false) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalPartsFormatter(withTime);
  const cache = withTime ? DATETIME_PARTS_CACHE : DATE_PARTS_CACHE;
  if (cache.has(tz)) return cache.get(tz);
  const baseOpts = withTime ? DATETIME_FMT_OPTS : DATE_FMT_OPTS;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", { ...baseOpts, timeZone: tz });
    cache.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalPartsFormatter(withTime);
    cache.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function isValidTimeZone(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return false;
  if (VALID_TZ_CACHE.has(tz)) return VALID_TZ_CACHE.get(tz);
  getPartsFormatter(tz, false);
  return Boolean(VALID_TZ_CACHE.get(tz));
}

function formatCivilDateKey(year, month, day) {
  const y = String(Math.trunc(Number(year) || 0)).padStart(4, "0");
  const m = String(Math.trunc(Number(month) || 0)).padStart(2, "0");
  const d = String(Math.trunc(Number(day) || 0)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildCivilDate(year, month, day) {
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth() + 1;
  const d = utc.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    dow: utc.getUTCDay(),
    key: formatCivilDateKey(y, m, d)
  };
}

function isCivilDateTuple(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    Number.isInteger(value.year) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.day)
  );
}

function getCivilDate(date = new Date(), timeZone = "") {
  if (isCivilDateTuple(date)) {
    return buildCivilDate(date.year, date.month, date.day);
  }
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  const minuteKey = `${Math.floor(d.getTime() / 60000)}|${tz}`;
  const cached = CIVIL_DATE_MINUTE_CACHE.get(minuteKey);
  if (cached) return cached;
  let result = null;
  try {
    const fmt = getPartsFormatter(tz, false);
    const parts = fmt.formatToParts(d);
    let year = NaN;
    let month = NaN;
    let day = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") year = Number(p.value);
      else if (p.type === "month") month = Number(p.value);
      else if (p.type === "day") day = Number(p.value);
    }
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
      result = buildCivilDate(year, month, day);
    }
  } catch {
    // Fall through to browser-local Date accessors.
  }
  if (!result) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (CIVIL_DATE_MINUTE_CACHE.size >= CIVIL_DATE_CACHE_MAX) {
    CIVIL_DATE_MINUTE_CACHE.clear();
  }
  CIVIL_DATE_MINUTE_CACHE.set(minuteKey, result);
  return result;
}

function getCivilDateKey(date = new Date(), timeZone = "") {
  return getCivilDate(date, timeZone).key;
}

function shiftCivilDate(civilOrDate, deltaDays = 0, timeZone = "") {
  const base = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const delta = Math.trunc(Number(deltaDays) || 0);
  return buildCivilDate(base.year, base.month, base.day + delta);
}

function civilDateToUtcNoon(civilOrYear, month, day) {
  if (isCivilDateTuple(civilOrYear)) {
    return new Date(Date.UTC(civilOrYear.year, civilOrYear.month - 1, civilOrYear.day, 12, 0, 0));
  }
  return new Date(Date.UTC(Number(civilOrYear), Number(month) - 1, Number(day), 12, 0, 0));
}

function civilDateToZonedNoon(civilOrDate, timeZone = "") {
  const civil = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const guessMs = Date.UTC(civil.year, civil.month - 1, civil.day, 12, 0, 0);
  try {
    const parts = getPartsFormatter(timeZone, true).formatToParts(new Date(guessMs));
    let y = NaN, m = NaN, d = NaN, h = NaN, min = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") y = Number(p.value);
      else if (p.type === "month") m = Number(p.value);
      else if (p.type === "day") d = Number(p.value);
      else if (p.type === "hour") h = Number(p.value);
      else if (p.type === "minute") min = Number(p.value);
    }
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && Number.isInteger(h) && Number.isInteger(min)) {
      const zonedAsUtcMs = Date.UTC(y, m - 1, d, h === 24 ? 0 : h, min, 0);
      return new Date(2 * guessMs - zonedAsUtcMs);
    }
  } catch {}
  return new Date(guessMs);
}

function shiftCalendarDate(date = new Date(), deltaDays = 0, timeZone = "") {
  const shifted = shiftCivilDate(date, deltaDays, timeZone);
  return civilDateToZonedNoon(shifted, timeZone);
}

const TzDate = {
  isValidDateObj,
  toSafeDate,
  normalizeTimeZone,
  isValidTimeZone,
  formatCivilDateKey,
  getCivilDate,
  getCivilDateKey,
  shiftCivilDate,
  civilDateToUtcNoon,
  civilDateToZonedNoon,
  shiftCalendarDate
};

export const CALC_SETTINGS_VERSION = 1;
export const CALC_ANGLE_MIN = 0;
export const CALC_ANGLE_MAX = 30;
export const CALC_METHOD_IDS = Object.freeze([
  "Jafari",
  "Tehran",
  "MuslimWorldLeague",
  "Egyptian",
  "Karachi",
  "UmmAlQura",
  "Dubai",
  "MoonsightingCommittee",
  "NorthAmerica",
  "Kuwait",
  "Qatar",
  "Singapore",
  "Turkey",
  "Other"
]);
export const HIGH_LATITUDE_RULE_IDS = Object.freeze([
  "recommended",
  "MiddleOfTheNight",
  "SeventhOfTheNight",
  "TwilightAngle"
]);
export const ASR_MADHAB_IDS = Object.freeze(["Shafi", "Hanafi"]);

const VALID_CALC_METHOD_IDS = new Set(CALC_METHOD_IDS);
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULE_IDS);
const VALID_ASR_MADHABS = new Set(ASR_MADHAB_IDS);

export const DEFAULT_CALC_SETTINGS = Object.freeze({
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 })
});

export function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

export function parseCalcNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const cleaned = raw
    .trim()
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0))
    .replace(/[−–—]/g, "-")
    .replace(/[٫،,]/g, ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

export function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return rounded === 0 ? 0 : rounded;
}

export function normalizeCalcSettings(raw) {
  const def = cloneDefaultCalcSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

  const method = typeof raw.method === "string" && VALID_CALC_METHOD_IDS.has(raw.method)
    ? raw.method
    : def.method;
  const highLatitudeRule = typeof raw.highLatitudeRule === "string" && VALID_HIGH_LAT_RULES.has(raw.highLatitudeRule)
    ? raw.highLatitudeRule
    : def.highLatitudeRule;
  const madhab = typeof raw.madhab === "string" && VALID_ASR_MADHABS.has(raw.madhab)
    ? raw.madhab
    : def.madhab;

  const rawAngles = raw.customAngles && typeof raw.customAngles === "object" ? raw.customAngles : {};
  const customAngles = {
    fajr: clampAngle(rawAngles.fajr, def.customAngles.fajr),
    maghrib: clampAngle(rawAngles.maghrib, def.customAngles.maghrib),
    isha: clampAngle(rawAngles.isha, def.customAngles.isha)
  };

  const rawAdj = raw.adjustments && typeof raw.adjustments === "object" ? raw.adjustments : {};
  const adjustments = {
    fajr: clampOffset(rawAdj.fajr),
    sunrise: clampOffset(rawAdj.sunrise),
    dhuhr: clampOffset(rawAdj.dhuhr),
    asr: clampOffset(rawAdj.asr),
    maghrib: clampOffset(rawAdj.maghrib),
    isha: clampOffset(rawAdj.isha),
    nightPrayer: clampOffset(rawAdj.nightPrayer)
  };

  return {
    version: CALC_SETTINGS_VERSION,
    method,
    customAngles,
    highLatitudeRule,
    madhab,
    adjustments
  };
}

export function serializeNormalizedCalcSettingsKey(s) {
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha},${a.nightPrayer}`;
}

export function serializeCalcSettingsKey(settings) {
  return serializeNormalizedCalcSettingsKey(normalizeCalcSettings(settings));
}

export function pickValidSunset(baseOrPt) {
  const pt = baseOrPt && baseOrPt.pt ? baseOrPt.pt : baseOrPt;
  if (!pt || typeof pt !== "object") return null;
  if (isValidDateObj(pt.sunset)) return pt.sunset;
  if (isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const boundary = pickValidSunset(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const prevBoundary = pickValidSunset(prevPt);
  const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
  const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
  const hasFajr = Boolean(pt && isValidDateObj(pt.fajr));
  const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
  const civilDate = getCivilDate(ref, timeZone);
  const shiftedCivilDate = shiftCivilDate(civilDate, rollover);
  const shiftedGreg = civilDateToUtcNoon(shiftedCivilDate);
  const islamicDow = shiftedCivilDate.dow;

  let nightStart = null;
  let nightEnd = null;
  if (isPreFajr) {
    nightStart = prevBoundary || (boundary ? new Date(boundary.getTime() - DAY_MS) : null);
    nightEnd = hasFajr ? pt.fajr : null;
  } else if (isBeforePrevSunset) {
    nightStart = prevBoundary;
    nightEnd = hasFajr ? pt.fajr : null;
  } else {
    nightStart = boundary;
    nightEnd = (nextPt && isValidDateObj(nextPt.fajr))
      ? nextPt.fajr
      : (hasFajr ? new Date(pt.fajr.getTime() + DAY_MS) : null);
  }

  const solarPhase = (isPreFajr || (sunsetRolled && (!nightEnd || ref < nightEnd))) ? "night" : "day";

  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset: sunsetRolled,
    isPreFajr,
    rollover,
    shiftedGreg,
    civilDate,
    shiftedCivilDate
  };
}

export { TzDate };
export default TzDate;

// --- Shared shell overlay, dialog, chrome & focus helpers ---
const NOTIF_POPOVER_HTML = `<div class="menu status-popover notif-popover" id="notifPopover" role="region" aria-label="حالة الإشعارات" hidden><div class="pop-head"><div class="pop-head-main"><span class="pop-title">إشعارات الأوقات</span><span class="pop-badge" id="notifStateBadge">غير مفعّلة</span></div><button type="button" class="icon-btn sl pop-close-btn focus-inset" id="notifCloseBtn" aria-label="إغلاق نافذة الإشعارات" title="إغلاق">${ic("close", "s20")}</button></div><p class="pop-note" id="notifStatusText" hidden></p><div class="notif-actions-row"><a class="btn tonal sl pop-action notif-manage-link" id="notifManageSettingsLink" href="/settings#settingsAlertsCard">${ic("tune", "s16")}<span>إدارة الإشعارات</span></a><button type="button" class="btn outlined sl pop-action" id="notifDisableBtn" aria-pressed="false">${ic("notifications_off", "s16")}<span>تعطيل الإشعار</span></button></div><ol class="pop-steps" id="notifRecoverySteps" hidden></ol></div>`;

const MODAL_ROOT_HTML = `<dialog class="modal-root" id="modalRoot" aria-labelledby="dlgTitle" hidden>
  <div class="dialog" id="modalDialog" tabindex="-1">
    <div class="dlg-head">
      <h3 class="dlg-title" id="dlgTitle"></h3>
      <div class="dlg-actions">
        <button type="button" class="icon-btn sl source-info-btn" id="dlgSourceBtn" aria-expanded="false" aria-controls="dlgSourcePopover" aria-label="مصدر العمل" title="مصدر العمل" hidden>${ic("info", "s20")}</button>
        <button type="button" class="icon-btn sl" id="dlgCloseBtn" aria-label="إغلاق" title="إغلاق">${ic("close", "s20")}</button>
      </div>
    </div>
    <div class="source-popover dlg-source-popover" id="dlgSourcePopover" role="region" aria-label="مصدر العمل" tabindex="0" hidden></div>
    <div class="dlg-body" id="dlgBody"></div>
  </div>
</dialog>`;

export function renderDataPending(box) {
  if (!box) return;
  box.innerHTML = "";
  const wrap = document.createElement("div");
  wrap.className = "data-status-card" + (state.dataError ? " is-error" : "");
  wrap.setAttribute("role", state.dataError ? "alert" : "status");
  const p = document.createElement("p");
  p.className = "data-status-text";
  if (state.dataError) {
    p.innerHTML = `${ic("refresh", "s18")}<span>تعذر تحميل بيانات مفاتيح الجنان. تحقق من الاتصال ثم أعد المحاولة.</span>`;
    wrap.appendChild(p);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn tonal sl";
    btn.textContent = "إعادة المحاولة";
    btn.onclick = () => coreHooks.retryLoadCatalog?.();
    wrap.appendChild(btn);
  } else {
    p.innerHTML = `${ic("schedule", "s18")}<span>جارٍ تحميل الأعمال والمناسبات...</span>`;
    wrap.appendChild(p);
  }
  box.appendChild(wrap);
}

export function insertBeforeAnchorOrBody(html, anchorIds = []) {
  if (typeof document === "undefined" || !document.body) return;
  for (const id of anchorIds) {
    const anchor = document.getElementById(id);
    if (anchor && anchor.parentNode === document.body) {
      anchor.insertAdjacentHTML("beforebegin", html);
      return;
    }
  }
  document.body.insertAdjacentHTML("beforeend", html);
}

function ensureNotifPopover() {
  if (typeof document === "undefined") return null;
  const existing = document.getElementById("notifPopover");
  if (existing) return existing;
  const wrap = document.getElementById("notifMenuWrap");
  if (!wrap) return null;
  wrap.insertAdjacentHTML("beforeend", NOTIF_POPOVER_HTML);
  return document.getElementById("notifPopover");
}

export function ensureModalRoot() {
  if (typeof document === "undefined" || !document.body) return null;
  const existing = document.getElementById("modalRoot");
  if (existing) return existing;
  insertBeforeAnchorOrBody(MODAL_ROOT_HTML, ["bottomNav"]);
  return document.getElementById("modalRoot");
}

const HOSTED_LIVE_REGION_IDS = ["a11yStatus", "a11yAlert"];
const HOSTED_POPOVER_IDS = ["adhanBanner", "snack"];
const openModalDialogStack = [];
const boundDialogCloseSafeguard = new WeakSet();

function pruneModalDialogStack() {
  for (let i = openModalDialogStack.length - 1; i >= 0; i--) {
    const dlg = openModalDialogStack[i];
    if (!dlg || dlg.isConnected === false || dlg.open === false || dlg.hidden) {
      openModalDialogStack.splice(i, 1);
    }
  }
}

function getTopModalDialog() {
  pruneModalDialogStack();
  return openModalDialogStack.length ? openModalDialogStack[openModalDialogStack.length - 1] : null;
}

function getOverlayHost() {
  return getTopModalDialog() || (typeof document !== "undefined" ? document.body : null);
}

function removeDialogFromStack(dlg) {
  const idx = openModalDialogStack.lastIndexOf(dlg);
  if (idx === -1) return false;
  openModalDialogStack.splice(idx, 1);
  return true;
}

function syncModalScrollLock() {
  if (typeof document === "undefined" || !document.documentElement) return;
  pruneModalDialogStack();
  if (openModalDialogStack.length > 0) {
    document.documentElement.dataset.modalOpen = "true";
  } else {
    delete document.documentElement.dataset.modalOpen;
  }
}

function syncHostedOverlays(targetHost = getOverlayHost()) {
  if (typeof document === "undefined" || !targetHost || typeof targetHost.appendChild !== "function") return;
  for (const id of HOSTED_LIVE_REGION_IDS) {
    const el = document.getElementById(id);
    if (el && el.parentNode !== targetHost) targetHost.appendChild(el);
  }
  for (const id of HOSTED_POPOVER_IDS) {
    const pop = document.getElementById(id);
    if (!pop) continue;
    if (pop.parentNode !== targetHost) targetHost.appendChild(pop);
    if (!pop.hidden) showTopLayerPopover(pop, { forcePromote: true });
  }
}

export function showTopLayerPopover(el, { forcePromote = false } = {}) {
  if (!el) return;
  const host = getOverlayHost();
  let hostChanged = false;
  if (host && el.parentNode !== host && typeof host.appendChild === "function") {
    host.appendChild(el);
    hostChanged = true;
  }
  if (el.id === "adhanBanner" && chromeSyncState.lastBottomNavH !== null && el.style) {
    const defaults = getCssDefaultChromeHeights();
    if (chromeSyncState.lastBottomNavH !== defaults.bottomNavH || el.style.getPropertyValue("--bottom-nav-h")) {
      el.style.setProperty("--bottom-nav-h", `${chromeSyncState.lastBottomNavH}px`);
    }
  }
  el.hidden = false;
  if (typeof el.showPopover === "function") {
    try {
      const isOpen = typeof el.matches === "function" && el.matches(":popover-open");
      if (isOpen && !hostChanged && !forcePromote) return;
      if (isOpen) el.hidePopover?.();
      el.showPopover();
    } catch {}
  }
}

export function hideTopLayerPopover(el) {
  if (!el) return;
  if (typeof el.hidePopover === "function") {
    try { el.hidePopover(); } catch {}
  }
  el.hidden = true;
  if (typeof document !== "undefined" && document.body && el.parentNode !== document.body && typeof document.body.appendChild === "function") {
    document.body.appendChild(el);
  }
}

export function openNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  openModalDialogStack.push(dlg);
  if (typeof dlg.addEventListener === "function" && !boundDialogCloseSafeguard.has(dlg)) {
    boundDialogCloseSafeguard.add(dlg);
    dlg.addEventListener("close", () => {
      if (removeDialogFromStack(dlg)) syncHostedOverlays();
      syncModalScrollLock();
    });
  }
  dlg.hidden = false;
  syncHostedOverlays(dlg);
  if (typeof dlg.showModal === "function" && !dlg.open) {
    try { dlg.showModal(); } catch {}
  }
  syncModalScrollLock();
}

export function closeNativeDialog(dlg) {
  if (!dlg) return;
  removeDialogFromStack(dlg);
  dlg.hidden = true;
  if (typeof dlg.close === "function" && dlg.open) {
    try { dlg.close(); } catch {}
  }
  syncHostedOverlays();
  syncModalScrollLock();
}

export function bindDialogBackdropDismiss(dialog, onClose) {
  if (!dialog || typeof dialog.addEventListener !== "function" || typeof onClose !== "function") return;
  let pointerDownOnBackdrop = false;
  dialog.addEventListener("pointerdown", e => {
    pointerDownOnBackdrop = e.target === dialog;
  });
  dialog.addEventListener("pointercancel", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("close", () => {
    pointerDownOnBackdrop = false;
  });
  dialog.addEventListener("click", e => {
    const shouldClose = pointerDownOnBackdrop && e.target === dialog && e.detail !== 0;
    pointerDownOnBackdrop = false;
    if (shouldClose) onClose(e);
  });
}

const BOTTOM_NAV_DOCK_MAX_WIDTH = 839;
const RAPID_KEYBOARD_NAV_MS = 250;
const POINTER_SUPPRESS_MS = 500;
const FLOATING_OBSTACLE_IDS = ["tasbihFab", "readerTasbihFab", "readerScrollTopBtn", "adhanBanner"];
const FOCUS_NAV_KEYS = new Set([
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);
const IGNORED_FOCUS_CONTAINERS = "#appBar, #bottomNav, #stickyClockBar, #modalRoot, #readerHeader, #readerGuideSheet, #readerCollectionSheet, #tasbihModalRoot, #tasbihResetModalRoot, #tasbihCustomModalRoot, #tasbihDeleteModalRoot, #adhanBanner";

const chromeSyncState = {
  initialized: false,
  resizeObserver: null,
  mutationObserver: null,
  rafId: null,
  resizeRafId: null,
  pendingResize: null,
  lastAppBarH: null,
  lastStickyClockH: null,
  lastBottomNavH: null
};

const focusGuardState = {
  initialized: false,
  lastInputWasKeyboard: false,
  lastKeyboardEventAt: 0,
  lastPointerEventAt: 0,
  isRapidKeyboardNav: false
};

function getNowMs() {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

function getComputedStyleSafe(el) {
  return el && typeof window !== "undefined" && typeof window.getComputedStyle === "function"
    ? window.getComputedStyle(el)
    : null;
}

function isElementRendered(el) {
  const style = getComputedStyleSafe(el);
  return Boolean(style && style.display !== "none" && style.visibility !== "hidden");
}

function isBottomNavDocked(bottomNav) {
  if (!bottomNav || typeof window === "undefined") return false;
  if (window.innerWidth > BOTTOM_NAV_DOCK_MAX_WIDTH) return false;
  return isElementRendered(bottomNav);
}

function measureRenderedHeight(el, fallback) {
  if (!el) return 0;
  const rectH = typeof el.getBoundingClientRect === "function" ? (el.getBoundingClientRect().height || 0) : 0;
  const h = Math.round(rectH || el.offsetHeight || 0);
  if (h > 0) return h;
  return isElementRendered(el) ? fallback : 0;
}

const chromeHeightSubscribers = new Set();

export function onChromeHeightChange(cb) {
  if (typeof cb !== "function") return () => {};
  chromeHeightSubscribers.add(cb);
  return () => chromeHeightSubscribers.delete(cb);
}

function notifyChromeHeightSubscribers() {
  if (!chromeHeightSubscribers.size) return;
  const payload = {
    appBarH: chromeSyncState.lastAppBarH ?? getCssDefaultChromeHeights().appBarH,
    stickyClockH: chromeSyncState.lastStickyClockH || 0,
    bottomNavH: chromeSyncState.lastBottomNavH || 0
  };
  for (const cb of chromeHeightSubscribers) {
    try { cb(payload); } catch {}
  }
}

const DESKTOP_LAYOUT_MQ = "(min-width: 1024px)";

export function subscribeDesktopViewport(onChange) {
  if (typeof onChange !== "function" || typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return null;
  }
  const mq = window.matchMedia(DESKTOP_LAYOUT_MQ);
  if (!mq || typeof mq.addEventListener !== "function") return null;
  const handler = e => onChange(Boolean(e.matches));
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener?.("change", handler);
}

function getCssDefaultChromeHeights() {
  const isDesktop = isDesktopViewport();
  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const isTiny = !isDesktop && window.matchMedia("(max-width: 400px)").matches;
    const isCompact = !isDesktop && !isTiny && window.matchMedia("(max-width: 639px)").matches;
    const appBarH = isDesktop ? 67 : (isTiny ? 59 : (isCompact ? 58 : 60));
    const hasBottomNav = window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches;
    const bottomNavH = hasBottomNav ? (isTiny ? 57 : 64) : 0;
    return { appBarH, stickyClockH: 0, bottomNavH };
  }
  const w = typeof window !== "undefined" ? (window.innerWidth || 0) : 0;
  let appBarH = 60;
  if (isDesktop) {
    appBarH = 67;
  } else if (w > 0 && w <= 400) {
    appBarH = 59;
  } else if (w > 0 && w <= 639) {
    appBarH = 58;
  }
  const bottomNavH = w > BOTTOM_NAV_DOCK_MAX_WIDTH ? 0 : (w > 0 && w <= 400 ? 57 : 64);
  return { appBarH, stickyClockH: 0, bottomNavH };
}

function setScopedChromeVar(targets, varName, pxValue, isDefault) {
  for (let i = 0; i < targets.length; i++) {
    const el = targets[i];
    if (!el || !el.style) continue;
    if (isDefault && !el.style.getPropertyValue(varName)) continue;
    el.style.setProperty(varName, pxValue);
  }
}

function getAppBarConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar) list.push(stickyClockBar);
  if (typeof document.querySelectorAll === "function") {
    const cards = document.querySelectorAll(".offline-pack-card, .settings-alerts-card, .search-page-section");
    for (let i = 0; i < cards.length; i++) list.push(cards[i]);
  }
  return list;
}

function getBottomNavConsumers() {
  if (typeof document === "undefined") return [];
  const list = [];
  const wrap = typeof document.querySelector === "function" ? document.querySelector(".wrap") : null;
  if (wrap) list.push(wrap);
  const snack = document.getElementById("snack");
  if (snack) list.push(snack);
  const adhanBanner = document.getElementById("adhanBanner");
  if (adhanBanner) list.push(adhanBanner);
  return list;
}

function applyRootScrollPadding(root, appBarH, stickyClockH, bottomNavH, defaults, topChanged, bottomChanged) {
  if (!root || !root.style) return;
  if (topChanged) {
    const isTopDefault = appBarH === defaults.appBarH && stickyClockH === defaults.stickyClockH;
    if (!isTopDefault || root.style.scrollPaddingTop) {
      root.style.scrollPaddingTop = `calc(${appBarH}px + ${stickyClockH}px + var(--focus-safe-gap))`;
    }
  }
  if (bottomChanged) {
    const isBottomDefault = bottomNavH === defaults.bottomNavH;
    if (!isBottomDefault || root.style.scrollPaddingBottom) {
      root.style.scrollPaddingBottom = `calc(${bottomNavH}px + var(--fab-clearance) + var(--adhan-banner-clearance) + var(--focus-safe-gap) + env(safe-area-inset-bottom, 0px))`;
    }
  }
}

function commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults) {
  const appBarChanged = appBarH !== undefined && chromeSyncState.lastAppBarH !== appBarH;
  const stickyChanged = stickyClockH !== undefined && chromeSyncState.lastStickyClockH !== stickyClockH;
  const bottomChanged = bottomNavH !== undefined && chromeSyncState.lastBottomNavH !== bottomNavH;

  if (appBarChanged) {
    chromeSyncState.lastAppBarH = appBarH;
    setScopedChromeVar(getAppBarConsumers(), "--app-bar-h", `${appBarH}px`, appBarH === defaults.appBarH);
  }
  if (stickyChanged) {
    chromeSyncState.lastStickyClockH = stickyClockH;
    const searchSection = typeof document !== "undefined" && typeof document.querySelector === "function"
      ? document.querySelector(".search-page-section")
      : null;
    if (searchSection) {
      setScopedChromeVar([searchSection], "--sticky-clock-h", `${stickyClockH}px`, stickyClockH === defaults.stickyClockH);
    }
  }
  if (bottomChanged) {
    chromeSyncState.lastBottomNavH = bottomNavH;
    setScopedChromeVar(getBottomNavConsumers(), "--bottom-nav-h", `${bottomNavH}px`, bottomNavH === defaults.bottomNavH);
  }

  if (appBarChanged || stickyChanged || bottomChanged) {
    applyRootScrollPadding(
      root,
      chromeSyncState.lastAppBarH ?? defaults.appBarH,
      chromeSyncState.lastStickyClockH ?? defaults.stickyClockH,
      chromeSyncState.lastBottomNavH ?? defaults.bottomNavH,
      defaults,
      appBarChanged || stickyChanged,
      bottomChanged
    );
  }
  if (appBarChanged) notifyChromeHeightSubscribers();
  return appBarChanged;
}

function readEntryBorderBoxHeight(entry) {
  if (!entry) return 0;
  if (entry.borderBoxSize) {
    const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
    if (box && typeof box.blockSize === "number" && box.blockSize > 0) {
      return Math.round(box.blockSize);
    }
  }
  if (entry.contentRect && typeof entry.contentRect.height === "number" && entry.contentRect.height > 0) {
    return Math.round(entry.contentRect.height);
  }
  return 0;
}

export function getCachedChromeHeights() {
  if (chromeSyncState.lastAppBarH !== null) {
    return {
      appBarH: chromeSyncState.lastAppBarH,
      stickyClockH: chromeSyncState.lastStickyClockH || 0,
      bottomNavH: chromeSyncState.lastBottomNavH || 0
    };
  }
  return getCssDefaultChromeHeights();
}

export function syncChromeHeights() {
  if (typeof document === "undefined" || !document.documentElement) {
    return { appBarH: 56, stickyClockH: 0, bottomNavH: 0 };
  }
  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");
  const defaults = getCssDefaultChromeHeights();

  // Batch all DOM geometry reads before style writes to prevent forced reflow thrashing.
  let appBarH = defaults.appBarH;
  if (appBar) {
    const measuredAppBarH = measureRenderedHeight(appBar, defaults.appBarH);
    if (measuredAppBarH > 0) appBarH = Math.max(48, measuredAppBarH);
  }

  let stickyClockH = 0;
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible")) {
    stickyClockH = Math.max(0, measureRenderedHeight(stickyClockBar, 0));
  }

  let bottomNavH = 0;
  if (bottomNav && typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH) {
    bottomNavH = Math.max(0, measureRenderedHeight(bottomNav, defaults.bottomNavH));
  }

  commitChromeHeightValues(root, { appBarH, stickyClockH, bottomNavH }, defaults);

  return { appBarH, stickyClockH, bottomNavH };
}

export function scheduleChromeHeightSync() {
  if (typeof requestAnimationFrame !== "function") {
    syncChromeHeights();
    return;
  }
  if (chromeSyncState.rafId !== null) return;
  chromeSyncState.rafId = requestAnimationFrame(() => {
    chromeSyncState.rafId = null;
    syncChromeHeights();
  });
}

function initChromeHeightSync() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (chromeSyncState.initialized) return;
  chromeSyncState.initialized = true;

  window.addEventListener("resize", scheduleChromeHeightSync, { passive: true });

  const root = document.documentElement;
  const appBar = document.getElementById("appBar");
  const stickyClockBar = document.getElementById("stickyClockBar");
  const bottomNav = document.getElementById("bottomNav");

  if (typeof ResizeObserver === "function") {
    const flushPendingResize = () => {
      chromeSyncState.resizeRafId = null;
      const pending = chromeSyncState.pendingResize;
      chromeSyncState.pendingResize = null;
      if (!pending || !root) return;
      const defaults = getCssDefaultChromeHeights();
      if (!appBar) chromeSyncState.lastAppBarH ??= defaults.appBarH;
      if (!stickyClockBar) chromeSyncState.lastStickyClockH ??= 0;
      if (!bottomNav) chromeSyncState.lastBottomNavH ??= 0;
      commitChromeHeightValues(root, pending, defaults);
    };
    chromeSyncState.resizeObserver = new ResizeObserver(entries => {
      if (!root) return;
      const defaults = getCssDefaultChromeHeights();
      const isNarrow = typeof window.matchMedia === "function"
        ? window.matchMedia(`(max-width: ${BOTTOM_NAV_DOCK_MAX_WIDTH}px)`).matches
        : window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
      const pending = chromeSyncState.pendingResize || (chromeSyncState.pendingResize = {});
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const target = entry && entry.target;
        if (!target) continue;
        const h = readEntryBorderBoxHeight(entry);
        if (target === appBar) {
          pending.appBarH = h > 0 ? Math.max(48, h) : defaults.appBarH;
        } else if (target === stickyClockBar) {
          pending.stickyClockH = stickyClockBar.classList.contains("is-visible") ? Math.max(0, h) : 0;
        } else if (target === bottomNav) {
          pending.bottomNavH = isNarrow ? Math.max(0, h) : 0;
        }
      }
      if (typeof requestAnimationFrame === "function") {
        if (chromeSyncState.resizeRafId === null) {
          chromeSyncState.resizeRafId = requestAnimationFrame(flushPendingResize);
        }
      } else {
        flushPendingResize();
      }
    });
    const observeTarget = el => {
      if (!el) return;
      try {
        chromeSyncState.resizeObserver.observe(el, { box: "border-box" });
      } catch {
        chromeSyncState.resizeObserver.observe(el);
      }
    };
    observeTarget(appBar);
    observeTarget(stickyClockBar);
    observeTarget(bottomNav);
  } else {
    scheduleChromeHeightSync();
  }

  if (stickyClockBar && typeof MutationObserver === "function") {
    chromeSyncState.mutationObserver = new MutationObserver(() => {
      scheduleChromeHeightSync();
    });
    chromeSyncState.mutationObserver.observe(stickyClockBar, {
      attributes: true,
      attributeFilter: ["class"]
    });
  }

  const bindFontsReady = () => {
    document.fonts?.ready?.then?.(() => scheduleChromeHeightSync()).catch(() => {});
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(bindFontsReady);
  } else {
    bindFontsReady();
  }
}

function matchesFocusVisible(el) {
  if (!el || typeof el.matches !== "function") return false;
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function readFocusSafeGap() {
  const style = typeof document !== "undefined" ? getComputedStyleSafe(document.documentElement) : null;
  if (!style) return 16;
  const parsed = Number.parseFloat(style.getPropertyValue("--focus-safe-gap"));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 16;
}

function getFocusedTargetBounds(target) {
  const rect = target.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  let top = rect.top;
  let bottom = rect.bottom;
  let left = rect.left;
  let right = rect.right;
  const swWrap = typeof target.closest === "function" ? target.closest(".sw") : null;
  if (swWrap) {
    const swRect = swWrap.getBoundingClientRect();
    if (swRect.width > 0 || swRect.height > 0) {
      top = Math.min(top, swRect.top);
      bottom = Math.max(bottom, swRect.bottom);
      left = Math.min(left, swRect.left);
      right = Math.max(right, swRect.right);
    }
  }
  return { top, bottom, left, right, height: bottom - top };
}

function isFloatingObstacleVisible(el) {
  if (!el || el.hidden) return false;
  const style = getComputedStyleSafe(el);
  if (!style || style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none") return false;
  const opacity = Number.parseFloat(style.opacity);
  return !(Number.isFinite(opacity) && opacity <= 0.01);
}

function getObstacleBounds(targetBounds = null, targetEl = null) {
  const viewportHeight = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 0;
  let topBound = 0;

  const appBar = document.getElementById("appBar") || document.getElementById("readerHeader");
  let appBarBottom = 0;
  if (appBar && isElementRendered(appBar)) {
    const r = appBar.getBoundingClientRect();
    if (r.height > 0) {
      appBarBottom = Math.max(0, r.bottom);
      topBound = Math.max(topBound, appBarBottom);
    }
  }

  const stickyClockBar = document.getElementById("stickyClockBar");
  if (stickyClockBar && stickyClockBar.classList.contains("is-visible") && isElementRendered(stickyClockBar)) {
    const r = stickyClockBar.getBoundingClientRect();
    const h = stickyClockBar.offsetHeight || r.height || 0;
    if (h > 0) {
      topBound = Math.max(topBound, r.bottom, appBarBottom + h);
    }
  }

  let bottomBound = viewportHeight;
  const bottomNav = document.getElementById("bottomNav");
  if (isBottomNavDocked(bottomNav)) {
    const r = bottomNav.getBoundingClientRect();
    if (r.height > 0 && r.top > 0 && r.top < viewportHeight) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  const isNarrowViewport = typeof window !== "undefined" && window.innerWidth <= BOTTOM_NAV_DOCK_MAX_WIDTH;
  for (const id of FLOATING_OBSTACLE_IDS) {
    const fab = document.getElementById(id);
    if (!fab || fab === targetEl || (targetEl && isNodeInsideContainer(fab, targetEl))) continue;
    if (!isFloatingObstacleVisible(fab)) continue;
    const r = fab.getBoundingClientRect();
    if (r.height <= 0 || r.width <= 0 || r.top <= 0 || r.top >= viewportHeight) continue;
    const overlapsHorizontally = !targetBounds || (targetBounds.left < r.right + 8 && targetBounds.right > r.left - 8);
    if (isNarrowViewport || overlapsHorizontally) {
      bottomBound = Math.min(bottomBound, r.top);
    }
  }

  return { topBound, bottomBound };
}

function scrollWindowVertical(deltaY, useInstant) {
  if (typeof window === "undefined" || typeof window.scrollBy !== "function") return;
  if (useInstant) {
    const root = document.documentElement;
    const prevScrollBehavior = root ? root.style.scrollBehavior : "";
    if (root) root.style.scrollBehavior = "auto";
    try {
      window.scrollBy({ top: deltaY, behavior: "auto" });
    } finally {
      if (root) root.style.scrollBehavior = prevScrollBehavior;
    }
    return;
  }
  window.scrollBy({ top: deltaY, behavior: "smooth" });
}

function ensureFocusedElementClear(target) {
  if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
  if (target.closest(IGNORED_FOCUS_CONTAINERS)) return;
  if (!target.closest("main.wrap, main.reader-scroll")) return;

  const bounds = getFocusedTargetBounds(target);
  if (!bounds) return;

  const { topBound, bottomBound } = getObstacleBounds(bounds, target);
  const safeGap = readFocusSafeGap();
  const safeTop = topBound + safeGap;
  const safeBottom = bottomBound - safeGap;
  if (safeBottom <= safeTop) return;

  let deltaY = 0;
  if (bounds.top < safeTop) {
    deltaY = bounds.top - safeTop;
  } else if (bounds.bottom > safeBottom) {
    deltaY = bounds.bottom - safeBottom;
  }

  if (Math.abs(deltaY) <= 1) return;

  const useInstant = prefersReducedMotion() || focusGuardState.isRapidKeyboardNav;
  scrollWindowVertical(deltaY, useInstant);
}

function initFocusScrollGuard() {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  if (focusGuardState.initialized) return;
  focusGuardState.initialized = true;

  const markPointerInput = () => {
    focusGuardState.lastInputWasKeyboard = false;
    focusGuardState.isRapidKeyboardNav = false;
    focusGuardState.lastPointerEventAt = getNowMs();
  };

  for (const evt of ["pointerdown", "mousedown", "touchstart"]) {
    document.addEventListener(evt, markPointerInput, { capture: true, passive: true });
  }

  document.addEventListener("keydown", e => {
    if (!e || !FOCUS_NAV_KEYS.has(e.key)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const now = getNowMs();
    focusGuardState.isRapidKeyboardNav =
      focusGuardState.lastKeyboardEventAt > 0 && now - focusGuardState.lastKeyboardEventAt < RAPID_KEYBOARD_NAV_MS;
    focusGuardState.lastKeyboardEventAt = now;
    focusGuardState.lastInputWasKeyboard = true;
  }, true);

  document.addEventListener("focusin", e => {
    const target = e && e.target;
    if (!target || typeof Element === "undefined" || !(target instanceof Element)) return;
    const now = getNowMs();
    const isRecentPointer =
      !focusGuardState.lastInputWasKeyboard &&
      focusGuardState.lastPointerEventAt > 0 &&
      now - focusGuardState.lastPointerEventAt < POINTER_SUPPRESS_MS;
    if (isRecentPointer) return;
    if (!focusGuardState.lastInputWasKeyboard && !matchesFocusVisible(target)) return;
    ensureFocusedElementClear(target);
  }, true);
}

function isNodeInsideContainer(container, node) {
  if (!container || !node) return false;
  if (container === node) return true;
  if (typeof container.contains === "function") {
    try {
      return Boolean(container.contains(node));
    } catch {}
  }
  let cur = node.parentNode;
  while (cur) {
    if (cur === container) return true;
    cur = cur.parentNode;
  }
  return false;
}

function isElementHiddenOrDisabled(el) {
  if (!el) return true;
  if (typeof Node !== "undefined" && el instanceof Node && !el.isConnected) return true;
  if (el.hidden === true || el.disabled === true || el.inert === true) return true;
  if (typeof el.hasAttribute === "function" && el.hasAttribute("inert")) return true;
  if (typeof el.closest === "function") {
    try {
      if (el.closest("[hidden], [inert]")) return true;
    } catch {
      if (el.closest("[hidden]")) return true;
    }
  }
  return false;
}

export function focusElementSafely(el, { preventScroll = true } = {}) {
  if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") return false;
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
  return true;
}

export function scheduleElementFocus(getTarget, isStillOpen = null) {
  const run = () => {
    if (typeof isStillOpen === "function" && !isStillOpen()) return false;
    const el = typeof getTarget === "function" ? getTarget() : getTarget;
    return focusElementSafely(el);
  };
  if (typeof requestAnimationFrame !== "function") {
    run();
    return () => {};
  }
  let cancelled = false;
  let rafId2 = null;
  const rafId1 = requestAnimationFrame(() => {
    if (cancelled) return;
    rafId2 = requestAnimationFrame(() => {
      rafId2 = null;
      if (!cancelled) run();
    });
  });
  return () => {
    cancelled = true;
    cancelRaf(rafId1);
    cancelRaf(rafId2);
  };
}

export function preserveFocusAcrossRender(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  if (!container || typeof document === "undefined") {
    renderFn();
    return;
  }

  const prevActive = document.activeElement;
  const wasInside =
    Boolean(prevActive) &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive);

  if (!wasInside) {
    renderFn();
    return;
  }

  const { getFocusKey, resolveTarget, getFallbackTarget } = options || {};
  const focusKey = typeof getFocusKey === "function"
    ? getFocusKey(prevActive)
    : (prevActive.id || null);

  renderFn();

  const curActive = document.activeElement;
  const isDisconnected = prevActive.isConnected === false;
  const prevUnusable = isElementHiddenOrDisabled(prevActive);
  const focusDropped =
    !curActive ||
    curActive === document.body ||
    curActive === document.documentElement ||
    !isNodeInsideContainer(container, curActive) ||
    isElementHiddenOrDisabled(curActive);

  if (!isDisconnected && !prevUnusable && !focusDropped) return;

  let nextTarget = null;
  if (focusKey != null && focusKey !== "") {
    if (typeof resolveTarget === "function") {
      nextTarget = resolveTarget(focusKey, container);
    } else if (typeof document.getElementById === "function") {
      const byId = document.getElementById(focusKey);
      if (byId && isNodeInsideContainer(container, byId)) {
        nextTarget = byId;
      }
    }
    if (!nextTarget && typeof container.querySelector === "function") {
      try {
        nextTarget = container.querySelector(`#${escapeIdSelector(focusKey)}`);
      } catch {}
    }
  }

  if (nextTarget && isElementHiddenOrDisabled(nextTarget)) {
    nextTarget = null;
  }

  if (!nextTarget && typeof getFallbackTarget === "function") {
    const fallback = getFallbackTarget(container, { focusKey, prevActive });
    if (fallback && !isElementHiddenOrDisabled(fallback)) {
      nextTarget = fallback;
    }
  }

  focusElementSafely(nextTarget);
}

function resolveFocusCandidate(candidate) {
  if (!candidate) return null;
  if (typeof candidate === "function") {
    try { return candidate() || null; } catch { return null; }
  }
  if (typeof candidate === "string") {
    return typeof document !== "undefined" ? document.querySelector(candidate) : null;
  }
  return candidate;
}

function pickFirstFocusableCandidate(candidates, { excludeContainer = null } = {}) {
  const list = Array.isArray(candidates) ? candidates : (candidates ? [candidates] : []);
  for (const item of list) {
    const el = resolveFocusCandidate(item);
    if (!el || isElementHiddenOrDisabled(el) || typeof el.focus !== "function") continue;
    if (excludeContainer && isNodeInsideContainer(excludeContainer, el)) continue;
    return el;
  }
  return null;
}

export function transitionContainerSafely(container, renderFn, options = {}) {
  if (typeof renderFn !== "function") return;
  const {
    fallbackTargets = [],
    getFallbackTarget = null,
    preferPostRenderFallback = false,
    statusMessage = "",
    statusOptions = null
  } = options || {};

  const candidates = [
    ...(Array.isArray(fallbackTargets) ? fallbackTargets : (fallbackTargets ? [fallbackTargets] : [])),
    ...(typeof getFallbackTarget === "function" ? [() => getFallbackTarget(container)] : [])
  ];

  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasInside = Boolean(
    container &&
    prevActive &&
    prevActive !== document.body &&
    prevActive !== document.documentElement &&
    isNodeInsideContainer(container, prevActive)
  );

  let relocatedBefore = false;
  if (wasInside) {
    const preTarget = pickFirstFocusableCandidate(candidates, { excludeContainer: container });
    if (preTarget) {
      relocatedBefore = focusElementSafely(preTarget);
    }
  }

  renderFn();

  if (wasInside && (preferPostRenderFallback || !relocatedBefore)) {
    const postTarget = pickFirstFocusableCandidate(candidates);
    if (postTarget) {
      focusElementSafely(postTarget);
    }
  } else if (wasInside && typeof document !== "undefined") {
    const curActive = document.activeElement;
    const dropped =
      !curActive ||
      curActive === document.body ||
      curActive === document.documentElement ||
      isElementHiddenOrDisabled(curActive);
    if (dropped) {
      const recoveryTarget = pickFirstFocusableCandidate(candidates);
      if (recoveryTarget) focusElementSafely(recoveryTarget);
    }
  }

  if (statusMessage) {
    announceStatus(statusMessage, statusOptions || {});
  }
}

export function buildEmptyStateNode(options = {}) {
  const {
    tag = "div",
    className = "",
    message = "",
    messageTag = "span",
    actionLabel = "",
    actionClassName = "btn tonal sl btn-sm w-drawer-reset-btn",
    onAction = null
  } = options || {};

  const wrap = document.createElement(tag);
  if (className) wrap.className = className;

  const msgEl = document.createElement(messageTag);
  msgEl.textContent = message;
  wrap.appendChild(msgEl);

  if (actionLabel && typeof onAction === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    if (actionClassName) actionBtn.className = actionClassName;
    actionBtn.textContent = actionLabel;
    actionBtn.onclick = onAction;
    wrap.appendChild(actionBtn);
  }

  return wrap;
}

export function escapeAttrVal(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/["\\]/g, "\\$&");
}

export function escapeIdSelector(val) {
  const s = String(val);
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(s)
    : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

export function syncBoundStepperFocus(container, options = {}) {
  const { decBtn = null, incBtn = null, decDisabled = false, incDisabled = false, fallbackEl = null, onUpdate = null } = options || {};
  const apply = () => {
    if (decBtn) decBtn.disabled = Boolean(decDisabled);
    if (incBtn) incBtn.disabled = Boolean(incDisabled);
    if (typeof onUpdate === "function") onUpdate();
  };
  const pickFallback = () => {
    if (decBtn && !isElementHiddenOrDisabled(decBtn)) return decBtn;
    if (incBtn && !isElementHiddenOrDisabled(incBtn)) return incBtn;
    if (fallbackEl && !isElementHiddenOrDisabled(fallbackEl)) return fallbackEl;
    return null;
  };
  if (container && typeof document !== "undefined") {
    preserveFocusAcrossRender(container, apply, { getFallbackTarget: pickFallback });
    return;
  }
  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const wasOnStepper = Boolean(prevActive && (prevActive === decBtn || prevActive === incBtn));
  apply();
  if (wasOnStepper && isElementHiddenOrDisabled(prevActive)) {
    focusElementSafely(pickFallback());
  }
}

export function syncDisclosureTrigger(el, options = {}) {
  if (!el) return false;
  const { targetId = "", expanded = false, canExpand = true, haspopup } = options || {};
  const targetExists = Boolean(targetId && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById(targetId));
  const active = Boolean(canExpand && targetExists);
  if (active) {
    el.setAttribute("aria-controls", targetId);
    el.setAttribute("aria-expanded", String(Boolean(expanded)));
  } else {
    el.removeAttribute("aria-controls");
    el.removeAttribute("aria-expanded");
  }
  if (haspopup !== undefined) {
    if (haspopup) el.setAttribute("aria-haspopup", String(haspopup));
    else el.removeAttribute("aria-haspopup");
  }
  return active;
}

export function syncChecklistAccordionSteps(container, isStepChecked) {
  if (!container || typeof isStepChecked !== "function") return;
  $$(".acc-item[data-step-index]", container).forEach(item => {
    const idx = parseInt(item.dataset.stepIndex, 10);
    const checked = Boolean(isStepChecked(idx));
    item.classList.toggle("step-done", checked);
    const chk = $(".acc-check", item);
    if (chk) {
      chk.setAttribute("aria-checked", String(checked));
      const box = $(".step-box", chk);
      if (box) box.innerHTML = checked ? ic("check", "s16") : "";
    }
  });
}

export function bindChecklistAccordionToggles(container) {
  if (!container) return;
  $$(".acc-toggle", container).forEach(btn => {
    btn.onclick = () => {
      const item = btn.closest(".acc-item");
      if (!item) return;
      const isOpen = item.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };
  });
}

export function syncDeedCompletionStatus(btn, isDone) {
  if (!btn) return;
  btn.removeAttribute("aria-label");
  let sr = btn.querySelector?.(".deed-done-sr") || null;
  if (isDone) {
    if (!sr) {
      sr = document.createElement("span");
      sr.className = "sr-only deed-done-sr";
      sr.textContent = " — مكتمل";
      btn.appendChild(sr);
    } else if (sr.textContent !== " — مكتمل") {
      sr.textContent = " — مكتمل";
    }
  } else if (sr) {
    sr.remove();
  }
}

export function syncShelfDeedButtonsCompletion(root, dateKey, getProgressFn) {
  if (!root || typeof getProgressFn !== "function") return;
  root.querySelectorAll(".shelf-deed-btn[data-item-id]").forEach(btn => {
    const dId = btn.dataset.itemId;
    const dDone = Boolean(dId && getProgressFn(dateKey, dId).done);
    btn.classList.toggle("is-done", dDone);
    syncDeedCompletionStatus(btn, dDone);
  });
}

export function appendNodesInFrames(container, items, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    renderNode = null,
    onChunk = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(items) ? items : [];
  const total = list.length;
  if (!container || !total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  const syncCount = Math.max(0, Math.min(total, Number.isFinite(initialCount) ? Math.floor(initialCount) : 10));
  const stepSize = Math.max(1, Number.isFinite(chunkSize) ? Math.floor(chunkSize) : 10);
  const budgetMs = Number.isFinite(frameBudgetMs) && frameBudgetMs > 0 ? frameBudgetMs : 0;
  const getNow = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
  const appendSlice = (start, maxEnd, useBudget = false) => {
    const canFrag = typeof document !== "undefined" && typeof document.createDocumentFragment === "function";
    const target = canFrag ? document.createDocumentFragment() : container;
    const mounted = [];
    const startMs = useBudget && budgetMs > 0 ? getNow() : 0;
    let end = start;
    for (let i = start; i < maxEnd; i++) {
      const node = typeof renderNode === "function" ? renderNode(list[i], i) : list[i];
      end = i + 1;
      if (node) {
        target.appendChild(node);
        mounted.push(node);
      }
      if (useBudget && budgetMs > 0 && end < maxEnd && (getNow() - startMs) >= budgetMs) {
        break;
      }
    }
    if (canFrag && mounted.length) {
      container.appendChild(target);
    }
    if (typeof onChunk === "function") {
      onChunk(mounted, start, end);
    }
    return end;
  };

  if (typeof requestAnimationFrame !== "function") {
    appendSlice(0, total);
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let nextIdx = 0;
  if (syncCount > 0) {
    nextIdx = appendSlice(0, syncCount);
  }
  if (nextIdx >= total) {
    if (typeof onComplete === "function") onComplete();
    return () => {};
  }

  let cancelled = false;
  let rafId = null;
  const runNextChunk = () => {
    rafId = null;
    if (cancelled || container.isConnected === false) return;
    const maxEnd = Math.min(nextIdx + stepSize, total);
    nextIdx = appendSlice(nextIdx, maxEnd, true);
    if (nextIdx < total) {
      rafId = requestAnimationFrame(runNextChunk);
    } else if (typeof onComplete === "function") {
      onComplete();
    }
  };

  rafId = requestAnimationFrame(runNextChunk);

  return () => {
    cancelled = true;
    cancelRaf(rafId);
    rafId = null;
  };
}

export function cancelNodeBatch(target, prop = "_cancelBatch") {
  if (!target || typeof target[prop] !== "function") return false;
  const cancel = target[prop];
  target[prop] = null;
  cancel();
  return true;
}

export function reconcileNodesInFrames(container, specs, options = {}) {
  const {
    initialCount = 10,
    chunkSize = 10,
    frameBudgetMs = 0,
    renderNode = null,
    reconcile = null,
    cancelTarget = container,
    cancelProp = "_cancelBatch",
    useFragmentWhenEmpty = false,
    onCancel = null,
    onComplete = null
  } = options || {};
  const list = Array.isArray(specs) ? specs : [];
  const materialize = typeof renderNode === "function" ? renderNode : (node => node);
  if (!container) return;

  if (list.length > initialCount) {
    let batchDone = false;
    let stopFrames = null;
    const clearHandle = () => {
      if (cancelTarget && cancelTarget[cancelProp] === cancelCurrentBatch) {
        cancelTarget[cancelProp] = null;
      }
    };
    const handleComplete = () => {
      batchDone = true;
      clearHandle();
      if (typeof onComplete === "function") onComplete();
    };
    const cancelCurrentBatch = () => {
      if (stopFrames) stopFrames();
      if (!batchDone && typeof onCancel === "function") onCancel();
    };
    if (cancelTarget) cancelTarget[cancelProp] = cancelCurrentBatch;
    if (container.children.length === 0) {
      stopFrames = appendNodesInFrames(container, list, {
        initialCount,
        chunkSize,
        frameBudgetMs,
        renderNode: materialize,
        onComplete: handleComplete
      });
    } else {
      const initialNodes = list.slice(0, initialCount).map(materialize);
      if (typeof reconcile === "function") reconcile(container, initialNodes);
      stopFrames = appendNodesInFrames(container, list.slice(initialCount), {
        initialCount: 0,
        chunkSize,
        frameBudgetMs,
        renderNode: materialize,
        onComplete: handleComplete
      });
    }
    if (batchDone) clearHandle();
    return;
  }

  if (
    useFragmentWhenEmpty &&
    container.children.length === 0 &&
    typeof document !== "undefined" &&
    typeof document.createDocumentFragment === "function"
  ) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < list.length; i++) {
      const node = materialize(list[i], i);
      if (node) frag.appendChild(node);
    }
    container.appendChild(frag);
    if (typeof onComplete === "function") onComplete();
    return;
  }

  if (typeof reconcile === "function") {
    reconcile(container, list.map(materialize));
  }
  if (typeof onComplete === "function") onComplete();
}

export function createDeedFilterToolbarShell({ extraClass = "", placeholder = "", ariaLabel = "" } = {}) {
  const bar = document.createElement("div");
  bar.className = extraClass ? `w-drawer-toolbar ${extraClass}` : "w-drawer-toolbar";
  bar.innerHTML = `
      <div class="sbar w-drawer-search">
        ${ic("search", "s16")}
        <input type="search" class="w-drawer-search-input" placeholder="${placeholder}" aria-label="${ariaLabel}">
        <button type="button" class="icon-btn sl w-drawer-clear-btn" aria-label="مسح البحث" title="مسح" hidden>${ic("close", "s16")}</button>
      </div>
      <button type="button" class="chip sl w-drawer-filter-chip" aria-pressed="false">المتبقي فقط</button>
    `;
  return bar;
}

export function ensureSharedShell() {
  ensureNotifPopover();
  if (typeof document === "undefined" || document.body?.dataset?.page !== "aml") {
    ensureModalRoot();
  }
  initChromeHeightSync();
  initFocusScrollGuard();
}

Object.assign(coreHooks, {
  isDesktopViewport,
  subscribeDesktopViewport,
  ensureModalRoot
});

const SOLAR_RANGE_KEY_RE = /^(\d{1,2})-(\d{1,2})(?:\.\.|_|to)(\d{1,2})-(\d{1,2})$/;
const solarRangeCache = new WeakMap();

export function hasSolarRangeBounds(obj) {
  return Boolean(
    obj &&
    typeof obj.start_month === "number" &&
    typeof obj.start_day === "number" &&
    typeof obj.end_month === "number" &&
    typeof obj.end_day === "number"
  );
}

function getSolarRangeEntries(solarRange) {
  if (!solarRange || typeof solarRange !== "object") return [];
  const cached = solarRangeCache.get(solarRange);
  if (cached) return cached;
  const out = [];
  if (Array.isArray(solarRange)) {
    for (let i = 0; i < solarRange.length; i++) {
      const r = solarRange[i];
      if (hasSolarRangeBounds(r)) {
        out.push({ startMonth: r.start_month, startDay: r.start_day, endMonth: r.end_month, endDay: r.end_day, bucket: r });
      }
    }
  } else {
    for (const [key, val] of Object.entries(solarRange)) {
      if (!val || typeof val !== "object") continue;
      if (hasSolarRangeBounds(val)) {
        out.push({ startMonth: val.start_month, startDay: val.start_day, endMonth: val.end_month, endDay: val.end_day, bucket: val });
      } else {
        const mRange = SOLAR_RANGE_KEY_RE.exec(key);
        if (mRange) {
          out.push({
            startMonth: Number(mRange[1]),
            startDay: Number(mRange[2]),
            endMonth: Number(mRange[3]),
            endDay: Number(mRange[4]),
            bucket: val
          });
        }
      }
    }
  }
  solarRangeCache.set(solarRange, out);
  return out;
}

export function isInSolarRange(gMonth, gDay, startMonth, startDay, endMonth, endDay) {
  if (
    !Number.isInteger(gMonth) || !Number.isInteger(gDay) ||
    typeof startMonth !== "number" || typeof startDay !== "number" ||
    typeof endMonth !== "number" || typeof endDay !== "number"
  ) {
    return false;
  }
  const cur = gMonth * 100 + gDay;
  const start = startMonth * 100 + startDay;
  const end = endMonth * 100 + endDay;
  return start <= end ? (cur >= start && cur <= end) : (cur >= start || cur <= end);
}

function appendUniqueIds(target, seen, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

export function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  const occasionEveIds = [];
  const occasionDayIds = [];
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds, occasionEveIds, occasionDayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const occEveSeen = new Set();
  const occDaySeen = new Set();
  const eveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : dow;

  const hasHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const isLastDay = hasHijri && Number.isInteger(mLen) && d === mLen;
  const occ = hasHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay, isOccasion = true) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) {
      appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
      if (isOccasion) appendUniqueIds(occasionEveIds, occEveSeen, bucketObj.eve_after_sunset);
    }
    if (intoDay) {
      appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
      if (isOccasion) appendUniqueIds(occasionDayIds, occDaySeen, bucketObj.daytime);
    }
  };

  if (hasHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], true, true, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], true, true, true);
    if (isLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], true, true, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], true, true, true);
    if (isLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, true, true);
  }

  if (buckets.weekday) {
    if (Number.isInteger(eveDow)) collect(buckets.weekday[String(eveDow)], true, false, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true, false);
  }

  if (hasHijri) {
    if (buckets.hijri_month_weekday) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday[`${m}-${eveDow}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true, true);
    }
    if (buckets.hijri_month_weekday_occ && occ != null) {
      if (Number.isInteger(eveDow)) collect(buckets.hijri_month_weekday_occ[`${m}-${eveDow}-${occ}`], true, false, true);
      if (Number.isInteger(dow)) collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${occ}`], false, true, true);
    }
  }

  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], true, true, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], true, true, true);
    if (buckets.solar_range) {
      const ranges = getSolarRangeEntries(buckets.solar_range);
      for (let i = 0; i < ranges.length; i++) {
        const r = ranges[i];
        if (isInSolarRange(gMonth, gDay, r.startMonth, r.startDay, r.endMonth, r.endDay)) {
          collect(r.bucket, true, true, true);
        }
      }
    }
  }

  return { eveIds, dayIds, occasionEveIds, occasionDayIds };
}
