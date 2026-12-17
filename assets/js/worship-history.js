// Route-scoped ES module: Worship history, progress persistence, excused days & streak calculations.
import {
  coreHooks,
  state,
  PROGRESS_KEY,
  LEGACY_COMPLETIONS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  OBLIGATORY_PRAYER_IDS,
  isObligatoryFastingHijriDate,
  normalizeQadaLedger,
  notifyBackupDataChanged,
  readExcusedPauseActive,
  saveExcusedPauseActive,
  readLocalStorageJson,
  flushTasbihStateSave,
  isSafeObjectKey,
  toPlainObject
} from "./state.js";

function isPlainRecord(val) {
  return Boolean(val && typeof val === "object" && !Array.isArray(val));
}

const addHijriDays = (...args) => coreHooks.addHijriDays(...args);
const addHijriDateKeyDays = (...args) => coreHooks.addHijriDateKeyDays(...args);
const getHijriDateKey = (...args) => coreHooks.getHijriDateKey(...args);
const isLegacyGregorianDateKey = (...args) => coreHooks.isLegacyGregorianDateKey(...args);
const isValidHijriDateKey = (...args) => coreHooks.isValidHijriDateKey(...args);
const gregorianKeyToHijriKey = (...args) => coreHooks.gregorianKeyToHijriKey(...args);
const resolveHijriDate = (...args) => coreHooks.resolveHijriDate(...args);
const getIslamicDayKey = (...args) => coreHooks.getIslamicDayKey(...args);
const resolveCanonicalItemId = (...args) => (
  typeof coreHooks.resolveCanonicalItemId === "function" ? coreHooks.resolveCanonicalItemId(...args) : args[0]
);
const safeGetStorageItem = key => {
  if (typeof coreHooks.safeGetStorageItem === "function") return coreHooks.safeGetStorageItem(key);
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
};

function loadProgressStore(now) {
  loadWorshipHistory(now);
}

function getItemProgress(dateKey, itemId) {
  const canonId = resolveCanonicalItemId(itemId);
  const rec = getProgressRecord(dateKey, canonId);
  if (canonId !== itemId && !rec.done && (!Array.isArray(rec.steps) || rec.steps.length === 0)) {
    const legacyRec = getProgressRecord(dateKey, itemId);
    if (legacyRec.done || (Array.isArray(legacyRec.steps) && legacyRec.steps.length > 0)) {
      return legacyRec;
    }
  }
  return rec;
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const canonId = resolveCanonicalItemId(itemId);
  return setProgressStepChecked(dateKey, canonId, stepIndex, checked, totalSteps, now);
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  const canonId = resolveCanonicalItemId(itemId);
  return toggleProgressCompleteAll(dateKey, canonId, totalSteps, now);
}

function mergeStationRecord(existing, incoming) {
  const normOne = rec => {
    if (rec === true) return { done: true, steps: [] };
    if (!rec || typeof rec !== "object") return null;
    const steps = Array.isArray(rec.steps)
      ? Array.from(new Set(rec.steps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
      : [];
    const done = Boolean(rec.done);
    return (done || steps.length > 0) ? { done, steps } : null;
  };
  const a = normOne(existing);
  const b = normOne(incoming);
  if (!a) return b;
  if (!b) return a;
  const steps = Array.from(new Set([...a.steps, ...b.steps])).sort((x, y) => x - y);
  return { done: Boolean(a.done || b.done), steps };
}

const RESERVED_WORSHIP_DAY_KEYS = new Set(["stations", "dhikrTotal", "tasbihSessions", "prayers", "excused", "fasting"]);
const VALID_FASTING_STATUSES = new Set(["fasted", "missed"]);

function normalizeFastingStatus(raw) {
  if (raw === true) return "fasted";
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase();
    if (VALID_FASTING_STATUSES.has(clean)) return clean;
  }
  return "";
}
const LEGACY_PROGRESS_STORAGE_KEYS = [
  DAILY_LOG_KEY,
  PROGRESS_KEY,
  "mafatih_progress",
  LEGACY_COMPLETIONS_KEY
];

function resolveLegacyDateKey(rawKey) {
  if (!isSafeObjectKey(rawKey)) return "";
  const targetKey = isLegacyGregorianDateKey(rawKey) ? gregorianKeyToHijriKey(rawKey) : rawKey;
  return (targetKey && isSafeObjectKey(targetKey) && isValidHijriDateKey(targetKey)) ? targetKey : "";
}

function createEmptyWorshipDay() {
  return { stations: {}, dhikrTotal: 0, tasbihSessions: 0 };
}

function isEmptyWorshipDay(day) {
  return Object.keys(day.stations).length === 0 && !day.dhikrTotal && !day.tasbihSessions && !day.excused && !day.fasting;
}

function ensureWorshipHistoryObject() {
  if (!state.worshipHistory || typeof state.worshipHistory !== "object") state.worshipHistory = {};
  return state.worshipHistory;
}

function resolveCanonicalProgressDateKey(dateKeyOrObj, now) {
  if (typeof dateKeyOrObj === "string" && dateKeyOrObj.trim()) {
    const trimmed = dateKeyOrObj.trim();
    if (isValidHijriDateKey(trimmed)) return trimmed;
    if (isLegacyGregorianDateKey(trimmed)) return gregorianKeyToHijriKey(trimmed) || "";
    return "";
  }
  if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    if (dateKeyOrObj instanceof Date) {
      return getIslamicDayKey(dateKeyOrObj);
    }
    if (dateKeyOrObj.year && dateKeyOrObj.month && dateKeyOrObj.day) {
      return getHijriDateKey(dateKeyOrObj);
    }
  }
  return getIslamicDayKey(now);
}

function getProgressRecord(dateKey, itemId) {
  const key = resolveCanonicalProgressDateKey(dateKey);
  if (!key || !itemId) return { done: false, steps: [] };
  const rec = state.worshipHistory && state.worshipHistory[key]?.stations?.[itemId];
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function setProgressStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [], justCompleted: false };
  const prev = getProgressRecord(key, itemId);
  const initialSteps = prev.done && prev.steps.length === 0
    ? Array.from({ length: totalSteps }, (_, i) => i)
    : prev.steps;
  const stepSet = new Set(initialSteps);
  if (checked) stepSet.add(stepIndex);
  else stepSet.delete(stepIndex);
  const steps = Array.from(stepSet).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  const justCompleted = !prev.done && done;

  if (!done && steps.length === 0) {
    syncStationToWorshipHistory(key, itemId, null, now);
  } else {
    syncStationToWorshipHistory(key, itemId, { done, steps }, now);
  }
  return { done, steps, justCompleted };
}

function toggleProgressCompleteAll(dateKey, itemId, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  if (!key || !itemId) return { done: false, steps: [] };
  const prev = getProgressRecord(key, itemId);
  if (prev.done) {
    syncStationToWorshipHistory(key, itemId, null, now);
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  syncStationToWorshipHistory(key, itemId, { done: true, steps }, now);
  return { done: true, steps };
}

function normalizeWorshipDayEntry(rawDay) {
  if (!isPlainRecord(rawDay)) return null;
  const stations = Object.create(null);
  const srcStations = isPlainRecord(rawDay.stations) ? rawDay.stations : rawDay;
  Object.keys(srcStations).forEach(stId => {
    if (!isSafeObjectKey(stId) || RESERVED_WORSHIP_DAY_KEYS.has(stId)) return;
    const norm = mergeStationRecord(null, srcStations[stId]);
    if (norm) stations[stId] = norm;
  });
  if (isPlainRecord(rawDay.prayers)) {
    Object.keys(rawDay.prayers).forEach(pid => {
      if (!isSafeObjectKey(pid)) return;
      if (rawDay.prayers[pid] && !stations[pid]) {
        stations[pid] = { done: true, steps: [] };
      }
    });
  }
  const dhikrTotal = Number.isInteger(rawDay.dhikrTotal) && rawDay.dhikrTotal > 0 ? rawDay.dhikrTotal : 0;
  const tasbihSessions = Number.isInteger(rawDay.tasbihSessions) && rawDay.tasbihSessions > 0 ? rawDay.tasbihSessions : 0;
  const excused = rawDay.excused === true;
  const fasting = normalizeFastingStatus(rawDay.fasting);
  const out = { stations: toPlainObject(stations), dhikrTotal, tasbihSessions };
  if (excused) out.excused = true;
  if (fasting) out.fasting = fasting;
  return isEmptyWorshipDay(out) ? null : out;
}

function mergeWorshipDayEntries(existing, incoming) {
  const a = normalizeWorshipDayEntry(existing);
  const b = normalizeWorshipDayEntry(incoming);
  if (!a) return b;
  if (!b) return a;
  const stations = Object.create(null);
  const allIds = new Set([...Object.keys(a.stations), ...Object.keys(b.stations)]);
  allIds.forEach(stId => {
    if (!isSafeObjectKey(stId)) return;
    const prevRec = Object.hasOwn(a.stations, stId) ? a.stations[stId] : undefined;
    const nextRec = Object.hasOwn(b.stations, stId) ? b.stations[stId] : undefined;
    const merged = mergeStationRecord(prevRec, nextRec);
    if (merged) stations[stId] = merged;
  });
  const out = {
    stations: toPlainObject(stations),
    dhikrTotal: Math.max(a.dhikrTotal, b.dhikrTotal),
    tasbihSessions: Math.max(a.tasbihSessions, b.tasbihSessions)
  };
  if (a.excused === true || b.excused === true) out.excused = true;
  const mergedFasting = a.fasting === "fasted" || b.fasting === "fasted"
    ? "fasted"
    : (b.fasting || a.fasting || "");
  if (mergedFasting) out.fasting = mergedFasting;
  return out;
}

function migrateLegacyWorshipHistoryKeys(rawHistory) {
  if (!isPlainRecord(rawHistory)) return {};
  const out = Object.create(null);
  Object.keys(rawHistory).forEach(rawKey => {
    const targetKey = resolveLegacyDateKey(rawKey);
    if (!targetKey) return;
    const norm = normalizeWorshipDayEntry(rawHistory[rawKey]);
    if (!norm) return;
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return toPlainObject(out);
}

function shiftHijriWorshipHistoryKeys(history, delta) {
  if (!delta || !history || typeof history !== "object") return history || {};
  const out = {};
  Object.keys(history).forEach(key => {
    const norm = normalizeWorshipDayEntry(history[key]);
    if (!norm) return;
    const targetKey = isValidHijriDateKey(key)
      ? addHijriDateKeyDays(key, delta)
      : "";
    if (!targetKey) return;
    const merged = mergeWorshipDayEntries(out[targetKey], norm);
    if (merged) out[targetKey] = merged;
  });
  return out;
}

function shiftQadaLedgerDates(ledger, delta) {
  const norm = normalizeQadaLedger(ledger);
  if (!delta) return norm;
  const shiftKey = key => (key && isValidHijriDateKey(key)) ? (addHijriDateKeyDays(key, delta) || "") : "";
  const shiftedLast = shiftKey(norm.lastReconciledDate);
  const shiftedDates = (Array.isArray(norm.reconciledDates) ? norm.reconciledDates : [])
    .map(shiftKey)
    .filter(Boolean);
  return normalizeQadaLedger({
    ...norm,
    lastReconciledDate: shiftedLast,
    reconciledDates: shiftedDates
  });
}

function pruneWorshipHistory(history, now) {
  if (!isPlainRecord(history)) return {};
  const todayHijri = resolveHijriDate(now);
  const cutoffKey = todayHijri
    ? getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)))
    : "";
  const cleaned = Object.create(null);
  Object.keys(history)
    .filter(k => isSafeObjectKey(k) && isValidHijriDateKey(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const norm = normalizeWorshipDayEntry(history[dateKey]);
      if (norm) cleaned[dateKey] = norm;
    });
  return toPlainObject(cleaned);
}

const WORSHIP_HISTORY_SAVE_DEBOUNCE_MS = 1200;
let worshipHistorySaveTimerId = null;
let worshipHistoryDirty = false;
let worshipHistoryPendingNow = undefined;
let lastWorshipHistoryPruneDayKey = "";
let lastWrittenWorshipHistoryRaw = null;
const pendingWorshipDhikrDeltas = new Map();

function syncObjectInPlace(target, source) {
  for (const key of Object.keys(target)) {
    if (!Object.hasOwn(source, key)) {
      delete target[key];
    }
  }
  for (const key of Object.keys(source)) {
    if (isSafeObjectKey(key)) {
      target[key] = source[key];
    }
  }
  return target;
}

function readWorshipHistoryFromStorage() {
  const parsed = readLocalStorageJson(WORSHIP_HISTORY_KEY, {}, { plainObject: true });
  return migrateLegacyWorshipHistoryKeys(parsed);
}

function clearWorshipHistorySaveTimer() {
  if (worshipHistorySaveTimerId !== null) {
    clearTimeout(worshipHistorySaveTimerId);
    worshipHistorySaveTimerId = null;
  }
}

function applyPendingWorshipDhikrDeltas(targetHistory, { consume = false } = {}) {
  if (!pendingWorshipDhikrDeltas.size) return false;
  let applied = false;
  for (const [dateKey, pending] of pendingWorshipDhikrDeltas.entries()) {
    if (!dateKey || !pending) continue;
    const dhikrDelta = Number(pending.dhikrDelta) || 0;
    const sessionDelta = Number(pending.sessionDelta) || 0;
    if (dhikrDelta === 0 && sessionDelta === 0) continue;
    if (!targetHistory[dateKey]) {
      targetHistory[dateKey] = createEmptyWorshipDay();
    }
    const day = targetHistory[dateKey];
    day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + dhikrDelta);
    day.tasbihSessions = Math.max(0, (Number(day.tasbihSessions) || 0) + sessionDelta);
    if (isEmptyWorshipDay(day)) {
      delete targetHistory[dateKey];
    }
    applied = true;
  }
  if (consume) pendingWorshipDhikrDeltas.clear();
  return applied;
}

function writeWorshipHistoryNow() {
  try {
    const serialized = JSON.stringify(state.worshipHistory);
    if (serialized === lastWrittenWorshipHistoryRaw) return;
    if (localStorage.getItem(WORSHIP_HISTORY_KEY) === serialized) {
      lastWrittenWorshipHistoryRaw = serialized;
      return;
    }
    localStorage.setItem(WORSHIP_HISTORY_KEY, serialized);
    lastWrittenWorshipHistoryRaw = serialized;
    notifyBackupDataChanged();
  } catch {}
}

function saveWorshipHistory(now, { forcePrune = false } = {}) {
  clearWorshipHistorySaveTimer();
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  ensureWorshipHistoryObject();
  const todayKey = getIslamicDayKey(now);
  if (forcePrune || !lastWorshipHistoryPruneDayKey || (todayKey && todayKey !== lastWorshipHistoryPruneDayKey)) {
    state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
    if (todayKey) lastWorshipHistoryPruneDayKey = todayKey;
  }
  writeWorshipHistoryNow();
}

function scheduleWorshipHistorySave(now) {
  worshipHistoryDirty = true;
  worshipHistoryPendingNow = now;
  clearWorshipHistorySaveTimer();
  worshipHistorySaveTimerId = setTimeout(() => {
    worshipHistorySaveTimerId = null;
    flushWorshipHistorySave();
  }, WORSHIP_HISTORY_SAVE_DEBOUNCE_MS);
}

function flushWorshipHistorySave(now) {
  clearWorshipHistorySaveTimer();
  if (!worshipHistoryDirty && pendingWorshipDhikrDeltas.size === 0) return false;
  const targetNow = now !== undefined ? now : worshipHistoryPendingNow;
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  if (pendingWorshipDhikrDeltas.size > 0) {
    const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
    if (currentRaw !== lastWrittenWorshipHistoryRaw) {
      const latest = readWorshipHistoryFromStorage();
      applyPendingWorshipDhikrDeltas(latest, { consume: true });
      syncObjectInPlace(ensureWorshipHistoryObject(), latest);
    } else {
      pendingWorshipDhikrDeltas.clear();
    }
  }
  saveWorshipHistory(targetNow);
  return true;
}

function flushPendingTasbihPersistence(now) {
  const flushedTasbih = flushTasbihStateSave();
  const flushedHistory = flushWorshipHistorySave(now);
  return flushedTasbih || flushedHistory;
}

function importLegacyCompletionMapIntoHistory(targetHistory, rawStore) {
  if (!isPlainRecord(rawStore)) return;
  Object.keys(rawStore).forEach(rawKey => {
    const dayObj = rawStore[rawKey];
    if (!isPlainRecord(dayObj)) return;
    const targetKey = resolveLegacyDateKey(rawKey);
    if (!targetKey) return;
    const srcStations = isPlainRecord(dayObj.stations) ? dayObj.stations : dayObj;
    Object.keys(srcStations).forEach(stId => {
      if (!isSafeObjectKey(stId) || RESERVED_WORSHIP_DAY_KEYS.has(stId)) return;
      const norm = mergeStationRecord(null, srcStations[stId]);
      if (!norm) return;
      if (!targetHistory[targetKey]) {
        targetHistory[targetKey] = createEmptyWorshipDay();
      }
      if (!Object.hasOwn(targetHistory[targetKey].stations, stId)) {
        targetHistory[targetKey].stations[stId] = norm;
      }
    });
  });
}

function loadWorshipHistory(now) {
  let parsed = {};
  let initialRaw = null;
  try {
    initialRaw = localStorage.getItem(WORSHIP_HISTORY_KEY);
    parsed = initialRaw ? JSON.parse(initialRaw) : {};
    if (!isPlainRecord(parsed)) parsed = {};
  } catch {
    parsed = {};
  }
  const migrated = migrateLegacyWorshipHistoryKeys(parsed);
  const merged = pruneWorshipHistory(migrated, now);

  const keysToRemove = [];
  LEGACY_PROGRESS_STORAGE_KEYS.forEach(storageKey => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw == null) return;
      keysToRemove.push(storageKey);
      const legacyParsed = JSON.parse(raw);
      importLegacyCompletionMapIntoHistory(merged, legacyParsed);
    } catch {
      // Corrupted or partial legacy payload: skip safely without throwing
    }
  });

  state.worshipHistory = pruneWorshipHistory(merged, now);
  state.excusedPauseActive = readExcusedPauseActive();
  const loadedDayKey = getIslamicDayKey(now);
  if (state.excusedPauseActive && loadedDayKey && !isWorshipDayExcused(state.worshipHistory, loadedDayKey)) {
    if (isValidHijriDateKey(loadedDayKey)) {
      const priorExcusedKeys = Object.keys(state.worshipHistory)
        .filter(k => isValidHijriDateKey(k) && k < loadedDayKey && isWorshipDayExcused(state.worshipHistory, k))
        .sort();
      const lastExcusedKey = priorExcusedKeys.length ? priorExcusedKeys[priorExcusedKeys.length - 1] : "";
      if (lastExcusedKey) {
        let curKey = addHijriDateKeyDays(lastExcusedKey, 1);
        for (let step = 0; curKey && curKey < loadedDayKey && step < WORSHIP_HISTORY_MAX_DAYS; step++) {
          if (!isWorshipDayExcused(state.worshipHistory, curKey)) {
            const existing = state.worshipHistory[curKey] || createEmptyWorshipDay();
            const normalized = normalizeWorshipDayEntry({
              stations: existing.stations ? { ...existing.stations } : {},
              dhikrTotal: Number(existing.dhikrTotal) || 0,
              tasbihSessions: Number(existing.tasbihSessions) || 0,
              excused: true
            });
            if (normalized) state.worshipHistory[curKey] = normalized;
          }
          curKey = addHijriDateKeyDays(curKey, 1);
        }
      }
    }
    setWorshipDayExcused(loadedDayKey, true, now);
  }
  if (loadedDayKey) lastWorshipHistoryPruneDayKey = loadedDayKey;
  const nextRaw = JSON.stringify(state.worshipHistory);
  if (initialRaw === nextRaw) {
    lastWrittenWorshipHistoryRaw = initialRaw;
  } else if (initialRaw !== null || keysToRemove.length > 0 || Object.keys(state.worshipHistory).length > 0) {
    saveWorshipHistory(now);
  }

  keysToRemove.forEach(storageKey => {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
  });
}

function syncStationToWorshipHistory(dateKey, stationId, recordOrNull, now) {
  if (!dateKey || !stationId) return;
  const latest = readWorshipHistoryFromStorage();
  applyPendingWorshipDhikrDeltas(latest, { consume: true });
  if (!recordOrNull) {
    if (latest[dateKey]?.stations) {
      delete latest[dateKey].stations[stationId];
      if (isEmptyWorshipDay(latest[dateKey])) {
        delete latest[dateKey];
      }
    }
  } else {
    if (!latest[dateKey]) {
      latest[dateKey] = createEmptyWorshipDay();
    }
    latest[dateKey].stations[stationId] = {
      done: Boolean(recordOrNull.done),
      steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : []
    };
  }
  syncObjectInPlace(ensureWorshipHistoryObject(), latest);
  saveWorshipHistory(now);
}

function getTodayWorshipDhikrStats(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const todayKey = getIslamicDayKey(now);
  const todayEntry = (todayKey && safeHist[todayKey]) || null;
  return {
    todayKey,
    todayDhikrTotal: Number(todayEntry?.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry?.tasbihSessions) || 0
  };
}

function recordWorshipDhikr(delta = 1, completedSession = false, now, { flush = false } = {}) {
  const dateKey = getIslamicDayKey(now);
  if (!dateKey) return createEmptyWorshipDay();
  const hist = ensureWorshipHistoryObject();
  if (!hist[dateKey]) {
    hist[dateKey] = createEmptyWorshipDay();
  }
  const day = hist[dateKey];
  day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + delta);
  if (completedSession) {
    day.tasbihSessions = (Number(day.tasbihSessions) || 0) + 1;
  }
  if (isEmptyWorshipDay(day)) {
    delete hist[dateKey];
  }
  const pending = pendingWorshipDhikrDeltas.get(dateKey) || { dhikrDelta: 0, sessionDelta: 0 };
  pending.dhikrDelta += delta;
  if (completedSession) pending.sessionDelta += 1;
  pendingWorshipDhikrDeltas.set(dateKey, pending);

  if (completedSession || flush) {
    worshipHistoryDirty = true;
    flushWorshipHistorySave(now);
    return hist[dateKey] || createEmptyWorshipDay();
  }
  scheduleWorshipHistorySave(now);
  return day;
}

function getWorshipDayObligatoryCount(history, dateKey) {
  const day = history && history[dateKey];
  if (!day || !day.stations) return 0;
  return OBLIGATORY_PRAYER_IDS.reduce((acc, pid) => acc + (day.stations[pid]?.done ? 1 : 0), 0);
}

function isObligatoryFastingDayKey(dateKey) {
  return isObligatoryFastingHijriDate(dateKey);
}

function getWorshipDayFastingStatus(history, dateKey) {
  const day = history && history[dateKey];
  return day ? normalizeFastingStatus(day.fasting) : "";
}

function getWorshipDayObligatoryTarget(dateKey) {
  return OBLIGATORY_PRAYER_IDS.length + (isObligatoryFastingDayKey(dateKey) ? 1 : 0);
}

function getWorshipDayObligatoryTotalDone(history, dateKey) {
  const prayers = getWorshipDayObligatoryCount(history, dateKey);
  const fastDone = isObligatoryFastingDayKey(dateKey) && getWorshipDayFastingStatus(history, dateKey) === "fasted" ? 1 : 0;
  return prayers + fastDone;
}

function setWorshipDayFastingStatus(dateKey, status, now) {
  if (!dateKey || !isSafeObjectKey(dateKey)) return "";
  const normStatus = normalizeFastingStatus(status);
  const latest = readWorshipHistoryFromStorage();
  applyPendingWorshipDhikrDeltas(latest, { consume: true });
  const existing = latest[dateKey] || createEmptyWorshipDay();
  const next = {
    stations: existing.stations ? { ...existing.stations } : {},
    dhikrTotal: Number(existing.dhikrTotal) || 0,
    tasbihSessions: Number(existing.tasbihSessions) || 0
  };
  if (existing.excused === true) next.excused = true;
  if (normStatus) next.fasting = normStatus;
  const normalized = normalizeWorshipDayEntry(next);
  if (normalized) latest[dateKey] = normalized;
  else delete latest[dateKey];
  syncObjectInPlace(ensureWorshipHistoryObject(), latest);
  saveWorshipHistory(now);
  return normStatus;
}

function isWorshipDayExcused(history, dateKey) {
  const day = history && history[dateKey];
  return Boolean(day && day.excused === true);
}

function setWorshipDayExcused(dateKey, excused, now) {
  if (!dateKey || !isSafeObjectKey(dateKey)) return null;
  const hist = ensureWorshipHistoryObject();
  const existing = hist[dateKey] || createEmptyWorshipDay();
  const next = {
    stations: existing.stations ? { ...existing.stations } : {},
    dhikrTotal: Number(existing.dhikrTotal) || 0,
    tasbihSessions: Number(existing.tasbihSessions) || 0
  };
  if (existing.fasting) next.fasting = existing.fasting;
  if (excused) next.excused = true;
  const normalized = normalizeWorshipDayEntry(next);
  if (normalized) hist[dateKey] = normalized;
  else delete hist[dateKey];
  saveWorshipHistory(now);
  return normalized;
}

function setExcusedPauseActive(active, now) {
  const on = saveExcusedPauseActive(active);
  state.excusedPauseActive = on;
  const todayHijri = resolveHijriDate(now);
  const todayKey = todayHijri ? getHijriDateKey(todayHijri) : getIslamicDayKey(now);
  if (todayKey) {
    if (on) {
      setWorshipDayExcused(todayKey, true, now);
    } else if (isWorshipDayExcused(state.worshipHistory, todayKey)) {
      setWorshipDayExcused(todayKey, false, now);
    }
  }
  return on;
}

function computeWorshipStreaks(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const todayHijri = resolveHijriDate(now);
  const todayKey = todayHijri ? getHijriDateKey(todayHijri) : getIslamicDayKey(now);
  const isDayComplete = key => getWorshipDayObligatoryTotalDone(safeHist, key) >= getWorshipDayObligatoryTarget(key);
  const todayCompletedPrayers = getWorshipDayObligatoryCount(safeHist, todayKey);
  const todayAllObligatory = isDayComplete(todayKey);
  const todayExcused = isWorshipDayExcused(safeHist, todayKey);

  let currentStreak = 0;
  let offset = (todayAllObligatory || todayExcused) ? 0 : 1;
  while (todayHijri && offset <= WORSHIP_HISTORY_MAX_DAYS) {
    const key = getHijriDateKey(addHijriDays(todayHijri, -offset));
    if (isDayComplete(key)) {
      currentStreak++;
      offset++;
    } else if (isWorshipDayExcused(safeHist, key)) {
      offset++;
    } else {
      break;
    }
  }

  const relevantKeys = Object.keys(safeHist)
    .filter(k => isValidHijriDateKey(k) && (isDayComplete(k) || isWorshipDayExcused(safeHist, k)))
    .sort();
  let longestStreak = currentStreak;
  let run = 0;
  let prevKey = "";
  let commitmentDays = 0;
  for (const key of relevantKeys) {
    const isComplete = isDayComplete(key);
    if (isComplete) commitmentDays++;
    if (prevKey && addHijriDateKeyDays(prevKey, 1) === key) {
      if (isComplete) run++;
    } else {
      run = isComplete ? 1 : 0;
    }
    if (run > longestStreak) longestStreak = run;
    prevKey = key;
  }

  const todayEntry = safeHist[todayKey] || { dhikrTotal: 0, tasbihSessions: 0 };
  return {
    currentStreak,
    commitmentDays,
    longestStreak,
    todayCompletedPrayers,
    todayAllObligatory,
    todayExcused,
    todayDhikrTotal: Number(todayEntry.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry.tasbihSessions) || 0
  };
}

function resetWorshipHistory() {
  clearWorshipHistorySaveTimer();
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  lastWorshipHistoryPruneDayKey = "";
  lastWrittenWorshipHistoryRaw = null;
  pendingWorshipDhikrDeltas.clear();
  state.worshipHistory = {};
  state.dailyLog = {};
  state.trackerSelectedDateKey = null;
  state.excusedPauseActive = false;
  try {
    localStorage.removeItem(WORSHIP_HISTORY_KEY);
    localStorage.removeItem(EXCUSED_PAUSE_ACTIVE_KEY);
    for (const key of LEGACY_PROGRESS_STORAGE_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {}
}

function rehydrateWorshipHistoryInPlace() {
  state.excusedPauseActive = readExcusedPauseActive();
  const fresh = readWorshipHistoryFromStorage();
  lastWrittenWorshipHistoryRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
  applyPendingWorshipDhikrDeltas(fresh, { consume: false });
  syncObjectInPlace(ensureWorshipHistoryObject(), fresh);
}

Object.assign(coreHooks, {
  loadProgressStore,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
  mergeStationRecord,
  resolveLegacyDateKey,
  mergeWorshipDayEntries,
  migrateLegacyWorshipHistoryKeys,
  shiftHijriWorshipHistoryKeys,
  shiftQadaLedgerDates,
  pruneWorshipHistory,
  saveWorshipHistory,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  isObligatoryFastingDayKey,
  getWorshipDayFastingStatus,
  getWorshipDayObligatoryTarget,
  getWorshipDayObligatoryTotalDone,
  setWorshipDayFastingStatus,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  computeWorshipStreaks,
  resetWorshipHistory,
  rehydrateWorshipHistoryInPlace
});

export {
  loadProgressStore,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
  mergeStationRecord,
  resolveLegacyDateKey,
  mergeWorshipDayEntries,
  migrateLegacyWorshipHistoryKeys,
  shiftHijriWorshipHistoryKeys,
  shiftQadaLedgerDates,
  pruneWorshipHistory,
  saveWorshipHistory,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  isObligatoryFastingDayKey,
  getWorshipDayFastingStatus,
  getWorshipDayObligatoryTarget,
  getWorshipDayObligatoryTotalDone,
  setWorshipDayFastingStatus,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  computeWorshipStreaks,
  resetWorshipHistory,
  rehydrateWorshipHistoryInPlace
};
