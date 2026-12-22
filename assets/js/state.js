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

function formatGregorianShortAr(dateOrCivil, opts = {}) {
  const parts = resolveGregorianWithMonth(dateOrCivil, opts);
  return parts ? `${parts.day} ${parts.monthName}` : "";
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
const MAFATIH_DETAIL_IDB_WARM_KEY = "mafatih_detail_idb_warm_v1";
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

function safeGetStorageItem(key) {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

let linkedBackupActiveCache = null;

function isLinkedBackupActiveCached() {
  if (linkedBackupActiveCache === null) {
    linkedBackupActiveCache = safeGetStorageItem(LINKED_BACKUP_ACTIVE_KEY) === "1";
  }
  return linkedBackupActiveCache;
}

function invalidateLinkedBackupActiveCache() {
  linkedBackupActiveCache = null;
}

let excusedPauseActiveCache = null;

function isExcusedPauseActiveCached() {
  if (excusedPauseActiveCache === null) {
    const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
    excusedPauseActiveCache = raw === "1" || raw === "true";
  }
  return excusedPauseActiveCache;
}

function invalidateExcusedPauseActiveCache() {
  excusedPauseActiveCache = null;
}

function safeSetStorageItem(key, value) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.setItem(key, value);
    if (key === LINKED_BACKUP_ACTIVE_KEY) linkedBackupActiveCache = String(value) === "1";
    else if (key === EXCUSED_PAUSE_ACTIVE_KEY) {
      const s = String(value);
      excusedPauseActiveCache = s === "1" || s === "true";
    }
    return true;
  } catch {
    return false;
  }
}

function safeRemoveStorageItem(key) {
  try {
    if (typeof localStorage === "undefined") return false;
    localStorage.removeItem(key);
    if (key === LINKED_BACKUP_ACTIVE_KEY) linkedBackupActiveCache = false;
    else if (key === EXCUSED_PAUSE_ACTIVE_KEY) excusedPauseActiveCache = false;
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
  const raw = safeGetStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  excusedPauseActiveCache = raw === "1" || raw === "true";
  return excusedPauseActiveCache;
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

function pickSavedDeedMeta(item) {
  if (!item || typeof item !== "object") return null;
  const id = Number(item.id);
  if (!Number.isInteger(id) || id <= 0) return null;
  const title = typeof item.title === "string" ? item.title.trim() : "";
  if (!title) return null;
  const out = { id, title };
  if (typeof item.type === "string" && item.type) out.type = item.type;
  if (typeof item.book === "string" && item.book) out.book = item.book;
  if (typeof item.main === "string" && item.main) out.main = item.main;
  if (typeof item.category === "string") {
    const category = item.category.trim();
    if (category) out.category = category;
  }
  if (typeof item.about === "string") {
    const about = item.about.trim();
    if (about) out.about = about;
  }
  if (typeof item.temporal === "string") {
    const temporal = item.temporal.trim();
    if (temporal) out.temporal = temporal;
  }
  if (Array.isArray(item.tags)) {
    const tags = [];
    for (let i = 0; i < item.tags.length; i++) {
      const tag = typeof item.tags[i] === "string" ? item.tags[i].trim() : "";
      if (tag) tags.push(tag);
    }
    if (tags.length) out.tags = tags;
  }
  if (typeof item.entry_kind === "string" && item.entry_kind) out.entry_kind = item.entry_kind;
  if (typeof item.requires_wudu === "boolean") out.requires_wudu = item.requires_wudu;
  const canonicalId = Number(item.canonical_id);
  if (Number.isInteger(canonicalId) && canonicalId > 0) out.canonical_id = canonicalId;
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
    _savedDeedMetaRaw = null;
    _savedDeedMetaParsed = Object.create(null);
    return true;
  }
  if (safeGetStorageItem(SAVED_DEED_META_KEY) === serialized) {
    _savedDeedMetaRaw = serialized;
    const nextCache = Object.create(null);
    Object.assign(nextCache, clean);
    _savedDeedMetaParsed = nextCache;
    return false;
  }
  const ok = safeSetStorageItem(SAVED_DEED_META_KEY, serialized);
  if (ok) {
    _savedDeedMetaRaw = serialized;
    const nextCache = Object.create(null);
    Object.assign(nextCache, clean);
    _savedDeedMetaParsed = nextCache;
  }
  return ok;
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
  for (const id of idSet) {
    const prev = existing[String(id)] || null;
    const source = extraById.get(id)
      || (state.dataById instanceof Map ? state.dataById.get(id) : null)
      || prev
      || null;
    const picked = pickSavedDeedMeta(source);
    if (picked) {
      if (prev && source !== prev) {
        if (!picked.category && prev.category) picked.category = prev.category;
        if (!picked.about && prev.about) picked.about = prev.about;
        if (!picked.temporal && prev.temporal) picked.temporal = prev.temporal;
        if ((!Array.isArray(picked.tags) || !picked.tags.length) && Array.isArray(prev.tags) && prev.tags.length) {
          picked.tags = prev.tags.slice();
        }
      }
      next[String(id)] = picked;
    }
  }
  return writeSavedDeedMetaCache(next);
}
const FIRED_ALERTS_KEY = "mafatih_fired_alerts_v1";
const ALERT_PREFS_KEY = "mafatih_alert_prefs_v1";
const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const DETAIL_CACHE_NAME = "amli-details-v3";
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

function isViewportMinWidth(minPx = 1024) {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${minPx}px)`).matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= minPx;
}

function buildTasbihLaunchButtonsHtml(stationId, presetsMapOrResolver, resolveItem) {
  const isDefaultMap = typeof presetsMapOrResolver === "function";
  const presetsMap = isDefaultMap ? STATION_TASBIH_PRESETS : (presetsMapOrResolver || STATION_TASBIH_PRESETS);
  const resolver = isDefaultMap ? presetsMapOrResolver : resolveItem;
  const presetIds = typeof stationId === "string" && presetsMap && Object.hasOwn(presetsMap, stationId)
    ? presetsMap[stationId]
    : null;
  if (!presetIds || !presetIds.length || typeof resolver !== "function") return "";
  return `<div class="tasbih-launch-group">` + presetIds.map(pid => {
    const item = resolver(pid);
    if (!item || !item.label) return "";
    return `<button type="button" class="tasbih-launch-btn sl" data-tasbih-preset="${item.id}" aria-label="${item.label}">${ic("tasbih", "s16")}<span>${item.label}</span></button>`;
  }).join("") + `</div>`;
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
const LOCKED_OBLIGATORY_ALERT_SET = new Set(LOCKED_OBLIGATORY_ALERT_KEYS);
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
const AUTO_SYNC_ALERT_SET = new Set(AUTO_SYNC_ALERT_KEYS);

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
    out[key] = LOCKED_OBLIGATORY_ALERT_SET.has(key)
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

function saveAlertPrefs(prefs) {
  const normalized = normalizeAlertPrefs({
    ...(isPlainRecord(prefs) ? prefs : {}),
    defaultsVersion: ALERT_PREFS_DEFAULTS_VERSION
  });
  writeLocalStorageJson(ALERT_PREFS_KEY, normalized);
  notifyBackupDataChanged();
  return normalized;
}

function setAutoSyncedOptionalAlerts(alertKeys, enable) {
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const curAlerts = normalizeAlertPrefs(state.alertPrefs);
  if (enable && curAlerts.enabled !== true) return false;
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !AUTO_SYNC_ALERT_SET.has(key)) continue;
    if (enable && curAlerts.userMutedAlerts[key] === true) continue;
    if (Boolean(next[key]) !== enable) {
      next[key] = enable;
      changed = true;
    }
  }
  if (!changed) return false;
  state.alertPrefs = saveAlertPrefs(next);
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

function readLocalStorageJson(key, fallback = null, { plainObject = false } = {}) {
  const raw = safeGetStorageItem(key);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return plainObject && !isPlainRecord(parsed) ? fallback : parsed;
  } catch {
    return fallback;
  }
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
const TIMER_FILTER_DEFS = [
  { key: "obligatory", label: "صلوات الفريضة", lockedAlways: true },
  { key: "fastObligatory", label: "الصيام الواجب", lockedAlways: true },
  { key: "nightPrayer", label: "صلاة الليل", lockedAlways: false },
  { key: "nawafil", label: "نوافل", lockedAlways: false },
  { key: "taqibat", label: "تعقيبات", lockedAlways: false },
  { key: "adhkar", label: "أذكار وأدعية", lockedAlways: false },
  { key: "fastRecommended", label: "الصيام المستحب", lockedAlways: false }
];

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

function saveTimerFilters(filters) {
  writeLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, {
    nightPrayer: Boolean(filters.nightPrayer),
    nawafil: Boolean(filters.nawafil),
    taqibat: Boolean(filters.taqibat),
    adhkar: Boolean(filters.adhkar),
    fastObligatory: Boolean(filters.fastObligatory),
    fastRecommended: Boolean(filters.fastRecommended),
    nightPrayerBeforeNawafil: Boolean(filters.nightPrayerBeforeNawafil)
  });
  notifyBackupDataChanged();
}

const WORSHIP_TOGGLES = [
  { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: SHURUQ_TOGGLE_KEY, alertKey: "shuruq" },
  { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: ASR_FADILA_TOGGLE_KEY, alertKey: "asr" },
  { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: ISHA_OPT_TOGGLE_KEY, alertKey: "isha" }
];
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
  tasbih: {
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
  },
  stations: [],
  stationsDayKey: "",
  activeModal: null
};

const SVG_SPRITE_HREF = "./assets/icons/sprite.svg?v=25";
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
  clearTimeout(announceStatus._t);
  el.textContent = "";
  announceStatus._t = setTimeout(() => { el.textContent = msg; }, 20);
}

function isElementFocusableForRelocation(el) {
  if (!el || typeof el.focus !== "function") return false;
  if (el.isConnected === false) return false;
  if (el.disabled === true || el.hidden === true) return false;
  if (typeof el.closest === "function" && el.closest("[hidden]")) return false;
  return true;
}

function resolveRelocationFocusTarget(target) {
  const raw = typeof target === "function" ? target() : target;
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const candidate = typeof item === "function" ? item() : item;
      if (isElementFocusableForRelocation(candidate)) return candidate;
    }
    return null;
  }
  return isElementFocusableForRelocation(raw) ? raw : null;
}

function focusWithPreventScroll(el, preventScroll = true) {
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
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
  focusWithPreventScroll(next, preventScroll);
  return true;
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

/* Ripple feedback */
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("pointerdown", e => {
    if (prefersReducedMotion() || e.button !== 0 || !e.isPrimary) return;
    const target = e.target && typeof e.target.closest === "function" ? e.target.closest(".sl") : null;
    if (!target || target.disabled || target.getAttribute?.("aria-disabled") === "true") return;
    const rect = target.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const d = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y)) * 2;
    const ink = document.createElement("span");
    ink.className = "md-ink";
    ink.setAttribute("aria-hidden", "true");
    ink.style.setProperty("--d", `${d}px`);
    ink.style.setProperty("--x", `${x}px`);
    ink.style.setProperty("--y", `${y}px`);
    const cs = typeof getComputedStyle === "function" ? getComputedStyle(target) : null;
    if (cs && (cs.overflowX === "visible" || cs.overflowY === "visible")) {
      const host = document.createElement("span");
      host.className = "rp-host";
      host.setAttribute("aria-hidden", "true");
      const removeHost = () => host.remove();
      ink.addEventListener("animationend", removeHost, { once: true });
      ink.addEventListener("animationcancel", removeHost, { once: true });
      host.appendChild(ink);
      target.appendChild(host);
    } else {
      const removeInk = () => ink.remove();
      ink.addEventListener("animationend", removeInk, { once: true });
      ink.addEventListener("animationcancel", removeInk, { once: true });
      target.appendChild(ink);
    }
  }, { passive: true });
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
    } else if (typeof cachedReducedMotionMql.removeListener === "function") {
      cachedReducedMotionMql.removeListener(cachedReducedMotionChangeHandler);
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
        } else if (typeof mql.addListener === "function") {
          mql.addListener(onChange);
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
  formatGregorianShortAr,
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
  matchInDetailCache,
  putInDetailCache,
  fetchCachedDetailChunk,
  STATION_TASBIH_PRESETS,
  isViewportMinWidth,
  buildTasbihLaunchButtonsHtml,
  runSafe,
  createCachedIdbOpener,
  ALERT_CATCHUP_MS,
  ADHAN_CLIPS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  LOCKED_OBLIGATORY_ALERT_SET,
  AUTO_SYNC_ALERT_SET,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds,
  normalizeAlertPrefs,
  loadAlertPrefs,
  saveAlertPrefs,
  autoEnableAlertsForOptionalOptions,
  autoDisableAlertsForOptionalOptions,
  EXCUSED_PAUSE_ACTIVE_KEY,
  isExcusedPauseActiveCached,
  invalidateExcusedPauseActiveCache,
  LINKED_BACKUP_ACTIVE_KEY,
  isLinkedBackupActiveCached,
  invalidateLinkedBackupActiveCache,
  MAFATIH_MANIFEST_HASHES_KEY,
  MAFATIH_CATALOG_IDB_WARM_KEY,
  MAFATIH_CATALOG_IDB_WARM_HOME_KEY,
  MAFATIH_CATALOG_IDB_WARM_FULL_KEY,
  MAFATIH_DETAIL_IDB_WARM_KEY,
  CANONICAL_SHELF_ORDER,
  getFastingDayRuling,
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
  TIMER_FILTER_DEFS,
  normalizeTimerFilters,
  loadTimerFilters,
  saveTimerFilters,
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
