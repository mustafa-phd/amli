// Domain module: Saved deed metadata cache for bookmarks & collections.
import {
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  readLocalStorageJson,
  state,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  registerStorageCacheResetListener
} from "./state.js";

const SAVED_DEED_META_KEY = "mafatih_saved_deed_meta_v1";
const DANGEROUS_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isSafeMetaKey(key) {
  return typeof key === "string" && key.length > 0 && !DANGEROUS_OBJECT_KEYS.has(key);
}

let _savedDeedMetaRaw = null;
let _savedDeedMetaParsed = null;

function resetSavedDeedMetaCache() {
  _savedDeedMetaRaw = null;
  _savedDeedMetaParsed = null;
}

registerStorageCacheResetListener(key => {
  if (key === null || key === SAVED_DEED_META_KEY) {
    resetSavedDeedMetaCache();
  }
});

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
        if (!isSafeMetaKey(key)) continue;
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
      if (!isSafeMetaKey(k)) continue;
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

export {
  readSavedDeedMetaCache,
  syncSavedDeedMetaCache
};
