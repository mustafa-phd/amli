// Route-scoped ES module: Worship history, progress persistence, excused days & streak calculations.
import * as StateMod from "./state.js";
import {
  coreHooks,
  bindHooks,
  state,
  PROGRESS_KEY,
  LEGACY_COMPLETIONS_KEY,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  EXCUSED_PAUSE_ACTIVE_KEY,
  OBLIGATORY_PRAYER_IDS,
  notifyBackupDataChanged,
  readExcusedPauseActive,
  saveExcusedPauseActive,
  isPlainRecord,
  safeGetStorageItem,
  safeSetStorageItem,
  safeRemoveStorageItem,
  isSafeObjectKey,
  toPlainObject,
  normalizeQadaLedger,
  getFastingDayRuling as stateGetFastingDayRuling
} from "./state.js";

function getFastingDayRuling(dateKeyOrObj) {
  return typeof coreHooks.getFastingDayRuling === "function"
    ? coreHooks.getFastingDayRuling(dateKeyOrObj)
    : stateGetFastingDayRuling(dateKeyOrObj);
}

const isObligatoryFastingHijriDate = dateKeyOrObj => {
  if (typeof StateMod.isObligatoryFastingHijriDate === "function") {
    return StateMod.isObligatoryFastingHijriDate(dateKeyOrObj);
  }
  if (!dateKeyOrObj) return false;
  if (typeof dateKeyOrObj === "string") {
    const m = /^\d{4}-(\d{2})-\d{2}$/.exec(dateKeyOrObj.trim());
    return Boolean(m && Number(m[1]) === 9);
  }
  return typeof dateKeyOrObj === "object" && Number(dateKeyOrObj.month) === 9;
};

const {
  addHijriDays,
  addHijriDateKeyDays,
  getHijriDateKey,
  isLegacyGregorianDateKey,
  isValidHijriDateKey,
  gregorianKeyToHijriKey,
  resolveHijriDate,
  getIslamicDayKey
} = bindHooks([
  "addHijriDays",
  "addHijriDateKeyDays",
  "getHijriDateKey",
  "isLegacyGregorianDateKey",
  "isValidHijriDateKey",
  "gregorianKeyToHijriKey",
  "resolveHijriDate",
  "getIslamicDayKey"
]);
const resolveCanonicalItemId = (...args) => (
  typeof coreHooks.resolveCanonicalItemId === "function" ? coreHooks.resolveCanonicalItemId(...args) : args[0]
);

function loadProgressStore(now) {
  loadWorshipHistory(now);
}

function getItemProgress(dateKey, itemId) {
  const canonId = resolveCanonicalItemId(itemId);
  const rec = getProgressRecord(dateKey, canonId);
  if (canonId !== itemId && !rec.done && rec.steps.length === 0) {
    const legacyRec = getProgressRecord(dateKey, itemId);
    if (legacyRec.done || legacyRec.steps.length > 0) {
      return legacyRec;
    }
  }
  return rec;
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  const canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [], justCompleted: false };
  const prev = getProgressRecord(key, canonId);
  const initialSteps = prev.done && prev.steps.length === 0
    ? Array.from({ length: totalSteps }, (_, i) => i)
    : prev.steps;
  const stepSet = new Set(initialSteps);
  if (checked) stepSet.add(stepIndex);
  else stepSet.delete(stepIndex);
  const steps = Array.from(stepSet).filter(n => n >= 0 && n < totalSteps).sort((a, b) => a - b);
  const done = totalSteps > 0 && steps.length >= totalSteps;
  const justCompleted = !prev.done && done;

  syncStationToWorshipHistory(key, canonId, (!done && steps.length === 0) ? null : { done, steps }, now);
  return { done, steps, justCompleted };
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  const canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return { done: false, steps: [] };
  const prev = getProgressRecord(key, canonId);
  if (prev.done) {
    syncStationToWorshipHistory(key, canonId, null, now);
    return { done: false, steps: [] };
  }
  const steps = Array.from({ length: totalSteps }, (_, i) => i);
  syncStationToWorshipHistory(key, canonId, { done: true, steps }, now);
  return { done: true, steps };
}

function normalizeStationRecord(rec) {
  if (rec === true) return { done: true, steps: [] };
  if (!rec || typeof rec !== "object") return null;
  const steps = Array.isArray(rec.steps)
    ? Array.from(new Set(rec.steps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
    : [];
  const done = Boolean(rec.done);
  return (done || steps.length > 0) ? { done, steps } : null;
}

function mergeStationRecord(existing, incoming) {
  const a = normalizeStationRecord(existing);
  const b = normalizeStationRecord(incoming);
  if (!a) return b;
  if (!b) return a;
  const steps = Array.from(new Set([...a.steps, ...b.steps])).sort((x, y) => x - y);
  return { done: a.done || b.done, steps };
}

const RESERVED_WORSHIP_DAY_KEYS = new Set(["stations", "dhikrTotal", "tasbihSessions", "prayers", "excused", "fasting"]);

function normalizeFastingStatus(raw) {
  if (raw === true) return "fasted";
  if (typeof raw === "string") {
    const clean = raw.trim().toLowerCase();
    if (clean === "fasted" || clean === "missed") return clean;
  }
  return "";
}
const LEGACY_PROGRESS_STORAGE_KEYS = [
  "mafatih_daily_log",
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
  const rec = state.worshipHistory?.[key]?.stations?.[itemId];
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function normalizeWorshipDayEntry(rawDay) {
  if (!isPlainRecord(rawDay)) return null;
  const stations = Object.create(null);
  const srcStations = isPlainRecord(rawDay.stations) ? rawDay.stations : rawDay;
  for (const stId of Object.keys(srcStations)) {
    if (!isSafeObjectKey(stId) || RESERVED_WORSHIP_DAY_KEYS.has(stId)) continue;
    const norm = normalizeStationRecord(srcStations[stId]);
    if (norm) stations[stId] = norm;
  }
  if (isPlainRecord(rawDay.prayers)) {
    for (const pid of Object.keys(rawDay.prayers)) {
      if (!isSafeObjectKey(pid)) continue;
      if (rawDay.prayers[pid] && !stations[pid]) {
        stations[pid] = { done: true, steps: [] };
      }
    }
  }
  const dhikrTotal = Number.isInteger(rawDay.dhikrTotal) && rawDay.dhikrTotal > 0 ? rawDay.dhikrTotal : 0;
  const tasbihSessions = Number.isInteger(rawDay.tasbihSessions) && rawDay.tasbihSessions > 0 ? rawDay.tasbihSessions : 0;
  const out = { stations: toPlainObject(stations), dhikrTotal, tasbihSessions };
  if (rawDay.excused === true) out.excused = true;
  const fasting = normalizeFastingStatus(rawDay.fasting);
  if (fasting) out.fasting = fasting;
  return isEmptyWorshipDay(out) ? null : out;
}

function updateWorshipDayEntry(map, dateKey, patch) {
  const existing = map[dateKey] || createEmptyWorshipDay();
  const next = {
    stations: existing.stations ? { ...existing.stations } : {},
    dhikrTotal: Number(existing.dhikrTotal) || 0,
    tasbihSessions: Number(existing.tasbihSessions) || 0
  };
  const excused = patch.excused !== undefined ? Boolean(patch.excused) : existing.excused === true;
  const fasting = patch.fasting !== undefined ? patch.fasting : existing.fasting;
  if (excused) next.excused = true;
  if (fasting) next.fasting = fasting;
  const normalized = normalizeWorshipDayEntry(next);
  if (normalized) map[dateKey] = normalized;
  else delete map[dateKey];
  return normalized;
}

function mergeWorshipDayEntries(existing, incoming) {
  const a = normalizeWorshipDayEntry(existing);
  const b = normalizeWorshipDayEntry(incoming);
  if (!a) return b;
  if (!b) return a;
  const stations = Object.create(null);
  const allIds = new Set([...Object.keys(a.stations), ...Object.keys(b.stations)]);
  for (const stId of allIds) {
    if (!isSafeObjectKey(stId)) continue;
    const prevRec = Object.hasOwn(a.stations, stId) ? a.stations[stId] : undefined;
    const nextRec = Object.hasOwn(b.stations, stId) ? b.stations[stId] : undefined;
    const merged = mergeStationRecord(prevRec, nextRec);
    if (merged) stations[stId] = merged;
  }
  const out = {
    stations: toPlainObject(stations),
    dhikrTotal: Math.max(a.dhikrTotal, b.dhikrTotal),
    tasbihSessions: Math.max(a.tasbihSessions, b.tasbihSessions)
  };
  if (a.excused || b.excused) out.excused = true;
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
  return normalizeQadaLedger({
    ...norm,
    lastReconciledDate: shiftKey(norm.lastReconciledDate),
    reconciledDates: norm.reconciledDates.map(shiftKey).filter(Boolean)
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
let worshipHistoryRevision = 0;
let worshipHistoryStreakRevision = 0;
const pendingWorshipDhikrDeltas = new Map();
const pendingWorshipExcusedOverrides = new Map();
const pendingWorshipStationOverrides = new Map();
const pendingWorshipFastingOverrides = new Map();

function hasPendingWorshipHistoryMutations() {
  return (
    pendingWorshipDhikrDeltas.size > 0 ||
    pendingWorshipExcusedOverrides.size > 0 ||
    pendingWorshipStationOverrides.size > 0 ||
    pendingWorshipFastingOverrides.size > 0
  );
}

function clearPendingWorshipHistoryMutations() {
  pendingWorshipDhikrDeltas.clear();
  pendingWorshipExcusedOverrides.clear();
  pendingWorshipStationOverrides.clear();
  pendingWorshipFastingOverrides.clear();
}

function bumpWorshipHistoryRevision() {
  worshipHistoryRevision += 1;
  return worshipHistoryRevision;
}

function getWorshipHistoryRevision() {
  return worshipHistoryRevision;
}

function bumpWorshipHistoryStreakRevision() {
  worshipHistoryStreakRevision += 1;
  return worshipHistoryStreakRevision;
}

function getWorshipHistoryStreakRevision() {
  return worshipHistoryStreakRevision;
}

function parseWorshipHistoryRaw(raw) {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return migrateLegacyWorshipHistoryKeys(isPlainRecord(parsed) ? parsed : {});
  } catch {
    return {};
  }
}

function ensureLatestWorshipHistoryForMutation() {
  const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
  const hist = ensureWorshipHistoryObject();
  if (currentRaw !== lastWrittenWorshipHistoryRaw) {
    const latest = parseWorshipHistoryRaw(currentRaw);
    applyPendingWorshipHistoryMutations(latest, { consume: true });
    syncObjectInPlace(hist, latest);
    lastWrittenWorshipHistoryRaw = currentRaw;
    bumpWorshipHistoryRevision();
    bumpWorshipHistoryStreakRevision();
  } else {
    clearPendingWorshipHistoryMutations();
  }
  return hist;
}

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

function applyPendingWorshipExcusedOverrides(targetHistory, { consume = false } = {}) {
  if (!pendingWorshipExcusedOverrides.size) return false;
  for (const [dateKey, excused] of pendingWorshipExcusedOverrides.entries()) {
    if (!dateKey || !isSafeObjectKey(dateKey)) continue;
    updateWorshipDayEntry(targetHistory, dateKey, { excused });
  }
  if (consume) pendingWorshipExcusedOverrides.clear();
  return true;
}

function applyStationMutation(targetHistory, dateKey, stationId, recordOrNull) {
  if (!dateKey || !stationId || !isSafeObjectKey(dateKey) || !isSafeObjectKey(stationId)) return;
  if (!recordOrNull) {
    if (targetHistory[dateKey]?.stations) {
      delete targetHistory[dateKey].stations[stationId];
      if (isEmptyWorshipDay(targetHistory[dateKey])) {
        delete targetHistory[dateKey];
      }
    }
    return;
  }
  if (!targetHistory[dateKey]) {
    targetHistory[dateKey] = createEmptyWorshipDay();
  }
  targetHistory[dateKey].stations[stationId] = {
    done: Boolean(recordOrNull.done),
    steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : []
  };
}

function applyPendingWorshipStationOverrides(targetHistory, { consume = false } = {}) {
  if (!pendingWorshipStationOverrides.size) return false;
  for (const [dateKey, stationMap] of pendingWorshipStationOverrides.entries()) {
    if (!dateKey || !stationMap) continue;
    for (const [stationId, recordOrNull] of stationMap.entries()) {
      applyStationMutation(targetHistory, dateKey, stationId, recordOrNull);
    }
  }
  if (consume) pendingWorshipStationOverrides.clear();
  return true;
}

function applyPendingWorshipFastingOverrides(targetHistory, { consume = false } = {}) {
  if (!pendingWorshipFastingOverrides.size) return false;
  for (const [dateKey, fasting] of pendingWorshipFastingOverrides.entries()) {
    if (!dateKey || !isSafeObjectKey(dateKey)) continue;
    updateWorshipDayEntry(targetHistory, dateKey, { fasting });
  }
  if (consume) pendingWorshipFastingOverrides.clear();
  return true;
}

function applyPendingWorshipHistoryMutations(targetHistory, { consume = false } = {}) {
  const appliedDhikr = applyPendingWorshipDhikrDeltas(targetHistory, { consume });
  const appliedExcused = applyPendingWorshipExcusedOverrides(targetHistory, { consume });
  const appliedStations = applyPendingWorshipStationOverrides(targetHistory, { consume });
  const appliedFasting = applyPendingWorshipFastingOverrides(targetHistory, { consume });
  return appliedDhikr || appliedExcused || appliedStations || appliedFasting;
}

function writeWorshipHistoryNow({ skipStorageReadCheck = false } = {}) {
  try {
    const serialized = JSON.stringify(state.worshipHistory);
    if (serialized === lastWrittenWorshipHistoryRaw) return;
    if (!skipStorageReadCheck && safeGetStorageItem(WORSHIP_HISTORY_KEY) === serialized) {
      lastWrittenWorshipHistoryRaw = serialized;
      return;
    }
    if (safeSetStorageItem(WORSHIP_HISTORY_KEY, serialized)) {
      lastWrittenWorshipHistoryRaw = serialized;
      notifyBackupDataChanged();
    }
  } catch {}
}

function saveWorshipHistory(now, { forcePrune = false, skipStorageReadCheck = false } = {}) {
  clearWorshipHistorySaveTimer();
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  clearPendingWorshipHistoryMutations();
  ensureWorshipHistoryObject();
  const todayKey = getIslamicDayKey(now);
  if (forcePrune || !lastWorshipHistoryPruneDayKey || (todayKey && todayKey !== lastWorshipHistoryPruneDayKey)) {
    state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
    if (todayKey) lastWorshipHistoryPruneDayKey = todayKey;
    bumpWorshipHistoryRevision();
    bumpWorshipHistoryStreakRevision();
  }
  writeWorshipHistoryNow({ skipStorageReadCheck });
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
  const hasPending = hasPendingWorshipHistoryMutations();
  if (!worshipHistoryDirty && !hasPending) return false;
  const targetNow = now !== undefined ? now : worshipHistoryPendingNow;
  worshipHistoryDirty = false;
  worshipHistoryPendingNow = undefined;
  let verifiedStorage = false;
  if (hasPending) {
    const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
    verifiedStorage = true;
    if (currentRaw !== lastWrittenWorshipHistoryRaw) {
      const latest = parseWorshipHistoryRaw(currentRaw);
      applyPendingWorshipHistoryMutations(latest, { consume: true });
      syncObjectInPlace(ensureWorshipHistoryObject(), latest);
      lastWrittenWorshipHistoryRaw = currentRaw;
      bumpWorshipHistoryRevision();
      bumpWorshipHistoryStreakRevision();
    } else {
      clearPendingWorshipHistoryMutations();
    }
  }
  saveWorshipHistory(targetNow, { skipStorageReadCheck: verifiedStorage });
  return true;
}

function flushPendingTasbihPersistence(now) {
  const flushedTasbih = Boolean(coreHooks.flushTasbihStateSave?.());
  const flushedHistory = flushWorshipHistorySave(now);
  return flushedTasbih || flushedHistory;
}

function importLegacyCompletionMapIntoHistory(targetHistory, rawStore) {
  if (!isPlainRecord(rawStore)) return;
  for (const rawKey of Object.keys(rawStore)) {
    const dayObj = rawStore[rawKey];
    if (!isPlainRecord(dayObj)) continue;
    const targetKey = resolveLegacyDateKey(rawKey);
    if (!targetKey) continue;
    const srcStations = isPlainRecord(dayObj.stations) ? dayObj.stations : dayObj;
    for (const stId of Object.keys(srcStations)) {
      if (!isSafeObjectKey(stId) || RESERVED_WORSHIP_DAY_KEYS.has(stId)) continue;
      const norm = normalizeStationRecord(srcStations[stId]);
      if (!norm) continue;
      const day = targetHistory[targetKey] || (targetHistory[targetKey] = createEmptyWorshipDay());
      if (!Object.hasOwn(day.stations, stId)) {
        day.stations[stId] = norm;
      }
    }
  }
}

function loadWorshipHistory(now) {
  let parsed = {};
  const initialRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
  try {
    parsed = initialRaw ? JSON.parse(initialRaw) : {};
    if (!isPlainRecord(parsed)) parsed = {};
  } catch {
    parsed = {};
  }
  const merged = pruneWorshipHistory(migrateLegacyWorshipHistoryKeys(parsed), now);

  const keysToRemove = [];
  for (const storageKey of LEGACY_PROGRESS_STORAGE_KEYS) {
    try {
      const raw = safeGetStorageItem(storageKey);
      if (raw == null) continue;
      keysToRemove.push(storageKey);
      importLegacyCompletionMapIntoHistory(merged, JSON.parse(raw));
    } catch {
      // Corrupted or partial legacy payload: skip safely without throwing
    }
  }

  state.worshipHistory = keysToRemove.length ? pruneWorshipHistory(merged, now) : merged;
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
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
            updateWorshipDayEntry(state.worshipHistory, curKey, { excused: true });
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

  for (const storageKey of keysToRemove) {
    safeRemoveStorageItem(storageKey);
  }
}

function syncStationToWorshipHistory(dateKey, stationId, recordOrNull, now) {
  if (!dateKey || !stationId || !isSafeObjectKey(dateKey) || !isSafeObjectKey(stationId)) return;
  const hist = ensureWorshipHistoryObject();
  const cloned = recordOrNull
    ? { done: Boolean(recordOrNull.done), steps: Array.isArray(recordOrNull.steps) ? recordOrNull.steps.slice() : [] }
    : null;
  applyStationMutation(hist, dateKey, stationId, cloned);
  let dayMap = pendingWorshipStationOverrides.get(dateKey);
  if (!dayMap) {
    dayMap = new Map();
    pendingWorshipStationOverrides.set(dateKey, dayMap);
  }
  dayMap.set(stationId, cloned);
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
  scheduleWorshipHistorySave(now);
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
  bumpWorshipHistoryRevision();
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
  const stations = history?.[dateKey]?.stations;
  if (!stations) return 0;
  return OBLIGATORY_PRAYER_IDS.reduce((acc, pid) => acc + (stations[pid]?.done ? 1 : 0), 0);
}

function isObligatoryFastingDayKey(dateKey) {
  return isObligatoryFastingHijriDate(dateKey);
}

function getWorshipDayFastingStatus(history, dateKey) {
  const day = history?.[dateKey];
  return day ? normalizeFastingStatus(day.fasting) : "";
}

function countFastedDays(history = state.worshipHistory) {
  const safeHist = history && typeof history === "object" ? history : {};
  let total = 0;
  for (const key of Object.keys(safeHist)) {
    if (
      isValidHijriDateKey(key) &&
      getFastingDayRuling(key) !== "prohibited" &&
      getWorshipDayFastingStatus(safeHist, key) === "fasted"
    ) {
      total++;
    }
  }
  return total;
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
  if (normStatus === "fasted" && getFastingDayRuling(dateKey) === "prohibited") {
    return "";
  }
  const hist = ensureWorshipHistoryObject();
  updateWorshipDayEntry(hist, dateKey, { fasting: normStatus });
  pendingWorshipFastingOverrides.set(dateKey, normStatus);
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
  scheduleWorshipHistorySave(now);
  return normStatus;
}

function isWorshipDayExcused(history, dateKey) {
  return history?.[dateKey]?.excused === true;
}

function setWorshipDayExcused(dateKey, excused, now) {
  if (!dateKey || !isSafeObjectKey(dateKey)) return null;
  const hist = ensureWorshipHistoryObject();
  const normalized = updateWorshipDayEntry(hist, dateKey, { excused });
  pendingWorshipExcusedOverrides.set(dateKey, Boolean(excused));
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
  scheduleWorshipHistorySave(now);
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
    fastedDays: countFastedDays(safeHist),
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
  clearPendingWorshipHistoryMutations();
  state.worshipHistory = {};
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
  state.trackerSelectedDateKey = null;
  state.excusedPauseActive = false;
  safeRemoveStorageItem(WORSHIP_HISTORY_KEY);
  safeRemoveStorageItem(EXCUSED_PAUSE_ACTIVE_KEY);
  for (const key of LEGACY_PROGRESS_STORAGE_KEYS) {
    safeRemoveStorageItem(key);
  }
}

function rehydrateWorshipHistoryInPlace() {
  const prevExcusedPauseActive = state.excusedPauseActive;
  const nextExcusedPauseActive = readExcusedPauseActive();
  state.excusedPauseActive = nextExcusedPauseActive;
  const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY);
  const fresh = parseWorshipHistoryRaw(currentRaw);
  const excusedPauseChangedRemotely = (
    typeof prevExcusedPauseActive === "boolean" &&
    nextExcusedPauseActive !== prevExcusedPauseActive
  );
  const storageCleared = currentRaw === null && lastWrittenWorshipHistoryRaw !== null;
  lastWrittenWorshipHistoryRaw = currentRaw;
  if (storageCleared) {
    clearPendingWorshipHistoryMutations();
    clearWorshipHistorySaveTimer();
    worshipHistoryDirty = false;
    worshipHistoryPendingNow = undefined;
  } else if (excusedPauseChangedRemotely) {
    pendingWorshipExcusedOverrides.clear();
    if (!hasPendingWorshipHistoryMutations()) {
      clearWorshipHistorySaveTimer();
      worshipHistoryDirty = false;
      worshipHistoryPendingNow = undefined;
    }
  }
  applyPendingWorshipHistoryMutations(fresh, { consume: false });
  syncObjectInPlace(ensureWorshipHistoryObject(), fresh);
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
}

Object.assign(coreHooks, {
  getWorshipHistoryRevision,
  getWorshipHistoryStreakRevision,
  loadProgressStore,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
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
  getWorshipHistoryRevision,
  getWorshipHistoryStreakRevision,
  loadProgressStore,
  getItemProgress,
  setStepChecked,
  toggleItemCompleteAll,
  shiftHijriWorshipHistoryKeys,
  shiftQadaLedgerDates,
  saveWorshipHistory,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  getWorshipDayObligatoryCount,
  isObligatoryFastingDayKey,
  getFastingDayRuling,
  getWorshipDayFastingStatus,
  countFastedDays,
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
