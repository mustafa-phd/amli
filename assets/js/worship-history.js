// Route-scoped ES module: Worship history, progress persistence, excused days & streak calculations.
import { addHijriDays, addHijriDateKeyDays, getHijriDateKey, isLegacyGregorianDateKey, isValidHijriDateKey, gregorianKeyToHijriKey } from "./tz-calc.js";
import { coreHooks, state, PROGRESS_KEY, LEGACY_COMPLETIONS_KEY, WORSHIP_HISTORY_KEY, WORSHIP_HISTORY_MAX_DAYS, EXCUSED_PAUSE_ACTIVE_KEY, OBLIGATORY_PRAYER_IDS, readExcusedPauseActive, isPlainRecord, safeGetStorageItem, safeRemoveStorageItem, getFastingDayRuling, computeNextStepProgress, computeToggleCompleteAllProgress, createDebouncedStorageWriter } from "./state.js";
import { bindHooks, saveExcusedPauseActive, isSafeObjectKey, normalizeQadaLedger } from "./ui-helpers.js";

const {
  resolveCivilHijriDate,
  getCivilWorshipDayKey
} = bindHooks([
  "resolveCivilHijriDate",
  "getCivilWorshipDayKey"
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

function updateItemProgressAndSync(dateKey, itemId, now, fallback, computeNext) {
  const key = resolveCanonicalProgressDateKey(dateKey, now);
  const canonId = resolveCanonicalItemId(itemId);
  if (!key || !canonId) return fallback;
  const { value, ...result } = computeNext(getProgressRecord(key, canonId));
  syncStationToWorshipHistory(key, canonId, value, now);
  return result;
}

function setStepChecked(dateKey, itemId, stepIndex, checked, totalSteps, now) {
  return updateItemProgressAndSync(dateKey, itemId, now, { done: false, steps: [], justCompleted: false }, rec =>
    computeNextStepProgress(rec, stepIndex, checked, totalSteps)
  );
}

function toggleItemCompleteAll(dateKey, itemId, totalSteps, now) {
  return updateItemProgressAndSync(dateKey, itemId, now, { done: false, steps: [] }, rec =>
    computeToggleCompleteAllProgress(rec, totalSteps)
  );
}

function normalizeStationRecord(rec, flags = null) {
  if (rec === true) {
    if (flags) flags.dirty = true;
    return { done: true, steps: [] };
  }
  if (!rec || typeof rec !== "object") {
    if (flags) flags.dirty = true;
    return null;
  }
  let steps;
  const rawSteps = rec.steps;
  if (Array.isArray(rawSteps)) {
    const len = rawSteps.length;
    if (len === 0) {
      steps = [];
    } else {
      let canonical = true;
      let prev = -1;
      for (let i = 0; i < len; i++) {
        const n = rawSteps[i];
        if (!Number.isInteger(n) || n < 0 || n <= prev) {
          canonical = false;
          break;
        }
        prev = n;
      }
      if (canonical) {
        steps = rawSteps.slice();
      } else {
        if (flags) flags.dirty = true;
        steps = Array.from(new Set(rawSteps.filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b);
      }
    }
  } else {
    steps = [];
    if (flags) flags.dirty = true;
  }
  const done = Boolean(rec.done);
  if (flags && typeof rec.done !== "boolean") flags.dirty = true;
  if (!done && steps.length === 0) {
    if (flags) flags.dirty = true;
    return null;
  }
  if (flags && !flags.dirty) {
    const keys = Object.keys(rec);
    if (keys.length !== 2 || !Object.hasOwn(rec, "done") || !Object.hasOwn(rec, "steps")) {
      flags.dirty = true;
    }
  }
  return { done, steps };
}

function mergeNormalizedStationRecords(a, b) {
  if (!a) return b;
  if (!b) return a;
  const steps = a.steps.length === 0
    ? b.steps.slice()
    : (b.steps.length === 0 ? a.steps.slice() : Array.from(new Set([...a.steps, ...b.steps])).sort((x, y) => x - y));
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
  const targetKey = isLegacyGregorianDateKey(rawKey) ? gregorianKeyToHijriKey(rawKey, state.hijriOffset) : rawKey;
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
    if (isLegacyGregorianDateKey(trimmed)) return gregorianKeyToHijriKey(trimmed, state.hijriOffset) || "";
    return "";
  }
  if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    if (dateKeyOrObj instanceof Date) {
      return getCivilWorshipDayKey(dateKeyOrObj);
    }
    if (dateKeyOrObj.year && dateKeyOrObj.month && dateKeyOrObj.day) {
      return getHijriDateKey(dateKeyOrObj);
    }
  }
  return getCivilWorshipDayKey(now);
}

function getProgressRecord(dateKey, itemId) {
  const key = resolveCanonicalProgressDateKey(dateKey);
  if (!key || !itemId) return { done: false, steps: [] };
  const rec = state.worshipHistory?.[key]?.stations?.[itemId];
  if (!rec) return { done: false, steps: [] };
  if (rec === true) return { done: true, steps: [] };
  return { done: Boolean(rec.done), steps: Array.isArray(rec.steps) ? rec.steps.slice() : [] };
}

function normalizeWorshipDayEntry(rawDay, flags = null) {
  if (!isPlainRecord(rawDay)) {
    if (flags) flags.dirty = true;
    return null;
  }
  const hasStationsObj = isPlainRecord(rawDay.stations);
  if (flags && !hasStationsObj) flags.dirty = true;
  const stations = {};
  const srcStations = hasStationsObj ? rawDay.stations : rawDay;
  const srcKeys = Object.keys(srcStations);
  for (let i = 0; i < srcKeys.length; i++) {
    const stId = srcKeys[i];
    if (!isSafeObjectKey(stId) || RESERVED_WORSHIP_DAY_KEYS.has(stId)) {
      if (flags && hasStationsObj) flags.dirty = true;
      continue;
    }
    const norm = normalizeStationRecord(srcStations[stId], flags);
    if (norm) stations[stId] = norm;
  }
  if (isPlainRecord(rawDay.prayers)) {
    if (flags) flags.dirty = true;
    const prayerKeys = Object.keys(rawDay.prayers);
    for (let i = 0; i < prayerKeys.length; i++) {
      const pid = prayerKeys[i];
      if (!isSafeObjectKey(pid)) continue;
      if (rawDay.prayers[pid] && !Object.hasOwn(stations, pid)) {
        stations[pid] = { done: true, steps: [] };
      }
    }
  }
  const rawDhikr = rawDay.dhikrTotal;
  const dhikrTotal = Number.isInteger(rawDhikr) && rawDhikr > 0 ? rawDhikr : 0;
  if (flags && rawDhikr !== dhikrTotal) flags.dirty = true;
  const rawTasbih = rawDay.tasbihSessions;
  const tasbihSessions = Number.isInteger(rawTasbih) && rawTasbih > 0 ? rawTasbih : 0;
  if (flags && rawTasbih !== tasbihSessions) flags.dirty = true;
  const out = { stations, dhikrTotal, tasbihSessions };
  if (rawDay.excused === true) out.excused = true;
  else if (flags && Object.hasOwn(rawDay, "excused")) flags.dirty = true;
  const fasting = normalizeFastingStatus(rawDay.fasting);
  if (fasting) {
    out.fasting = fasting;
    if (flags && rawDay.fasting !== fasting) flags.dirty = true;
  } else if (flags && Object.hasOwn(rawDay, "fasting")) {
    flags.dirty = true;
  }
  if (flags && !flags.dirty) {
    const expectedKeys = 3 + (out.excused ? 1 : 0) + (out.fasting ? 1 : 0);
    if (Object.keys(rawDay).length !== expectedKeys) flags.dirty = true;
  }
  if (isEmptyWorshipDay(out)) {
    if (flags) flags.dirty = true;
    return null;
  }
  return out;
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

function mergeNormalizedWorshipDayEntries(a, b) {
  if (!a) return b;
  if (!b) return a;
  const stations = {};
  const addStations = src => {
    const keys = Object.keys(src);
    for (let i = 0; i < keys.length; i++) {
      const stId = keys[i];
      if (!isSafeObjectKey(stId)) continue;
      const rec = src[stId];
      stations[stId] = Object.hasOwn(stations, stId)
        ? mergeNormalizedStationRecords(stations[stId], rec)
        : { done: rec.done, steps: rec.steps.slice() };
    }
  };
  addStations(a.stations);
  addStations(b.stations);
  const out = {
    stations,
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

function mergeWorshipDayEntries(existing, incoming) {
  return mergeNormalizedWorshipDayEntries(normalizeWorshipDayEntry(existing), normalizeWorshipDayEntry(incoming));
}

function normalizeAndPruneWorshipHistory(rawHistory, { now, prune = false, shiftDelta = 0 } = {}) {
  if (!isPlainRecord(rawHistory)) return { history: {}, dirty: Boolean(rawHistory && typeof rawHistory === "object") };
  let cutoffKey = "";
  if (prune) {
    const todayHijri = resolveCivilHijriDate(now);
    if (todayHijri) {
      cutoffKey = getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)));
    }
  }
  const out = {};
  const flags = { dirty: false };
  let prevKey = "";
  let needsSort = false;
  const rawKeys = Object.keys(rawHistory);
  for (let i = 0; i < rawKeys.length; i++) {
    const rawKey = rawKeys[i];
    const targetKey = shiftDelta
      ? ((isSafeObjectKey(rawKey) && isValidHijriDateKey(rawKey)) ? (addHijriDateKeyDays(rawKey, shiftDelta) || "") : "")
      : resolveLegacyDateKey(rawKey);
    if (!targetKey || !isSafeObjectKey(targetKey)) {
      flags.dirty = true;
      continue;
    }
    if (targetKey !== rawKey) flags.dirty = true;
    if (prune && cutoffKey && targetKey < cutoffKey) {
      flags.dirty = true;
      continue;
    }
    const norm = normalizeWorshipDayEntry(rawHistory[rawKey], flags);
    if (!norm) {
      flags.dirty = true;
      continue;
    }
    if (Object.hasOwn(out, targetKey)) {
      flags.dirty = true;
      out[targetKey] = mergeNormalizedWorshipDayEntries(out[targetKey], norm);
    } else {
      if (prevKey && targetKey < prevKey) {
        flags.dirty = true;
        needsSort = true;
      }
      prevKey = targetKey;
      out[targetKey] = norm;
    }
  }
  if (prune && needsSort) {
    const sorted = {};
    const keys = Object.keys(out).sort();
    for (let i = 0; i < keys.length; i++) {
      sorted[keys[i]] = out[keys[i]];
    }
    return { history: sorted, dirty: true };
  }
  return { history: out, dirty: flags.dirty };
}

function shiftHijriWorshipHistoryKeys(history, delta) {
  if (!delta || !history || typeof history !== "object") return history || {};
  return normalizeAndPruneWorshipHistory(history, { shiftDelta: delta }).history;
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

function mergeAndPruneWorshipHistories(existing, incoming, now = new Date()) {
  const todayHijri = resolveCivilHijriDate(now);
  const cutoffKey = todayHijri
    ? getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)))
    : "";
  const out = {};
  let prevKey = "";
  let needsSort = false;
  const sources = [existing, incoming];
  for (let s = 0; s < sources.length; s++) {
    const src = sources[s];
    if (!isPlainRecord(src)) continue;
    const rawKeys = Object.keys(src);
    for (let i = 0; i < rawKeys.length; i++) {
      const rawKey = rawKeys[i];
      const targetKey = resolveLegacyDateKey(rawKey);
      if (!targetKey || !isSafeObjectKey(targetKey)) continue;
      if (cutoffKey && targetKey < cutoffKey) continue;
      const norm = normalizeWorshipDayEntry(src[rawKey]);
      if (!norm) continue;
      if (Object.hasOwn(out, targetKey)) {
        out[targetKey] = mergeNormalizedWorshipDayEntries(out[targetKey], norm);
      } else {
        if (prevKey && targetKey < prevKey) needsSort = true;
        prevKey = targetKey;
        out[targetKey] = norm;
      }
    }
  }
  if (!needsSort) return out;
  const sorted = {};
  const keys = Object.keys(out).sort();
  for (let i = 0; i < keys.length; i++) sorted[keys[i]] = out[keys[i]];
  return sorted;
}

function pruneWorshipHistory(history, now) {
  return normalizeAndPruneWorshipHistory(history, { now, prune: true }).history;
}

const WORSHIP_HISTORY_SAVE_DEBOUNCE_MS = 1200;
let worshipHistoryPendingNow = undefined;
let lastWorshipHistoryPruneDayKey = "";
let worshipHistoryRevision = 0;
let worshipHistoryStreakRevision = 0;
const worshipHistoryWriter = createDebouncedStorageWriter({
  key: WORSHIP_HISTORY_KEY,
  delayMs: WORSHIP_HISTORY_SAVE_DEBOUNCE_MS,
  onFlush: () => flushWorshipHistorySave(),
  notifyBackup: true
});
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
    return normalizeAndPruneWorshipHistory(parsed).history;
  } catch {
    return {};
  }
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

function applyPendingWorshipDayFieldOverrides(pendingMap, field, targetHistory, { consume = false } = {}) {
  if (!pendingMap.size) return false;
  for (const [dateKey, value] of pendingMap.entries()) {
    if (!dateKey || !isSafeObjectKey(dateKey)) continue;
    updateWorshipDayEntry(targetHistory, dateKey, { [field]: value });
  }
  if (consume) pendingMap.clear();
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

function applyPendingWorshipHistoryMutations(targetHistory, { consume = false } = {}) {
  const appliedDhikr = applyPendingWorshipDhikrDeltas(targetHistory, { consume });
  const appliedExcused = applyPendingWorshipDayFieldOverrides(pendingWorshipExcusedOverrides, "excused", targetHistory, { consume });
  const appliedStations = applyPendingWorshipStationOverrides(targetHistory, { consume });
  const appliedFasting = applyPendingWorshipDayFieldOverrides(pendingWorshipFastingOverrides, "fasting", targetHistory, { consume });
  return appliedDhikr || appliedExcused || appliedStations || appliedFasting;
}

function resetWorshipHistoryWriteState() {
  worshipHistoryWriter.clear();
  worshipHistoryWriter.setDirty(false);
  worshipHistoryPendingNow = undefined;
}

function writeWorshipHistoryNow({ skipStorageReadCheck = false } = {}) {
  try {
    worshipHistoryWriter.writeRaw(JSON.stringify(state.worshipHistory), { skipStorageReadCheck });
  } catch {}
}

function saveWorshipHistory(now, { forcePrune = false, skipStorageReadCheck = false } = {}) {
  resetWorshipHistoryWriteState();
  clearPendingWorshipHistoryMutations();
  ensureWorshipHistoryObject();
  const todayKey = getCivilWorshipDayKey(now);
  if (forcePrune || !lastWorshipHistoryPruneDayKey || (todayKey && todayKey !== lastWorshipHistoryPruneDayKey)) {
    state.worshipHistory = pruneWorshipHistory(state.worshipHistory, now);
    if (todayKey) lastWorshipHistoryPruneDayKey = todayKey;
    bumpWorshipHistoryRevision();
    bumpWorshipHistoryStreakRevision();
  }
  writeWorshipHistoryNow({ skipStorageReadCheck });
}

function scheduleWorshipHistorySave(now) {
  worshipHistoryPendingNow = now;
  worshipHistoryWriter.schedule();
}

function flushWorshipHistorySave(now) {
  worshipHistoryWriter.clear();
  const hasPending = hasPendingWorshipHistoryMutations();
  if (!worshipHistoryWriter.isDirty() && !hasPending) return false;
  const targetNow = now !== undefined ? now : worshipHistoryPendingNow;
  worshipHistoryWriter.setDirty(false);
  worshipHistoryPendingNow = undefined;
  let verifiedStorage = false;
  if (hasPending) {
    const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY, { fresh: true });
    verifiedStorage = true;
    if (currentRaw !== worshipHistoryWriter.getLastWrittenRaw()) {
      const latest = parseWorshipHistoryRaw(currentRaw);
      applyPendingWorshipHistoryMutations(latest, { consume: true });
      syncObjectInPlace(ensureWorshipHistoryObject(), latest);
      worshipHistoryWriter.setLastWrittenRaw(currentRaw);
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
  flushWorshipHistorySave(now);
  let parsed = {};
  let rawInvalid = false;
  const initialRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY, { fresh: true });
  try {
    parsed = initialRaw ? JSON.parse(initialRaw) : {};
    if (!isPlainRecord(parsed)) {
      parsed = {};
      if (initialRaw) rawInvalid = true;
    }
  } catch {
    parsed = {};
    if (initialRaw) rawInvalid = true;
  }
  const { history: merged, dirty } = normalizeAndPruneWorshipHistory(parsed, { now, prune: true });

  const keysToRemove = [];
  for (const storageKey of LEGACY_PROGRESS_STORAGE_KEYS) {
    try {
      const raw = safeGetStorageItem(storageKey, { fresh: true });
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
  const loadedDayKey = getCivilWorshipDayKey(now);
  let excusedMutated = false;
  if (state.excusedPauseActive && loadedDayKey && !isWorshipDayExcused(state.worshipHistory, loadedDayKey)) {
    excusedMutated = true;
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
  if (initialRaw !== null && !rawInvalid && !dirty && keysToRemove.length === 0 && !excusedMutated) {
    worshipHistoryWriter.setLastWrittenRaw(initialRaw);
  } else {
    const nextRaw = JSON.stringify(state.worshipHistory);
    if (initialRaw === nextRaw) {
      worshipHistoryWriter.setLastWrittenRaw(initialRaw);
    } else if (initialRaw !== null || keysToRemove.length > 0 || Object.keys(state.worshipHistory).length > 0) {
      saveWorshipHistory(now);
    }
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
  const todayKey = getCivilWorshipDayKey(now);
  const todayEntry = (todayKey && safeHist[todayKey]) || null;
  return {
    todayKey,
    todayDhikrTotal: Number(todayEntry?.dhikrTotal) || 0,
    todayTasbihSessions: Number(todayEntry?.tasbihSessions) || 0
  };
}

function recordWorshipDhikr(delta = 1, completedSession = false, now, { flush = false } = {}) {
  const dateKey = getCivilWorshipDayKey(now);
  if (!dateKey) return createEmptyWorshipDay();
  const sessionDelta = typeof completedSession === "number"
    ? Math.trunc(completedSession)
    : (completedSession ? 1 : 0);
  const hist = ensureWorshipHistoryObject();
  if (!hist[dateKey]) {
    hist[dateKey] = createEmptyWorshipDay();
  }
  const day = hist[dateKey];
  day.dhikrTotal = Math.max(0, (Number(day.dhikrTotal) || 0) + delta);
  if (sessionDelta !== 0) {
    day.tasbihSessions = Math.max(0, (Number(day.tasbihSessions) || 0) + sessionDelta);
  }
  if (isEmptyWorshipDay(day)) {
    delete hist[dateKey];
  }
  bumpWorshipHistoryRevision();
  const pending = pendingWorshipDhikrDeltas.get(dateKey) || { dhikrDelta: 0, sessionDelta: 0 };
  pending.dhikrDelta += delta;
  if (sessionDelta !== 0) pending.sessionDelta += sessionDelta;
  pendingWorshipDhikrDeltas.set(dateKey, pending);

  if (sessionDelta !== 0 || flush) {
    worshipHistoryWriter.setDirty(true);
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
  return getFastingDayRuling(dateKey) === "obligatory";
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

function resolveCivilTodayInfo(now) {
  const todayHijri = resolveCivilHijriDate(now);
  return { todayHijri, todayKey: todayHijri ? getHijriDateKey(todayHijri) : getCivilWorshipDayKey(now) };
}

function setWorshipDayExcused(dateKey, excused, now, options = null) {
  if (!dateKey || !isSafeObjectKey(dateKey)) return null;
  const hist = ensureWorshipHistoryObject();
  const prevExcused = isWorshipDayExcused(hist, dateKey);
  const normalized = updateWorshipDayEntry(hist, dateKey, { excused });
  const nextExcused = Boolean(normalized?.excused);
  pendingWorshipExcusedOverrides.set(dateKey, nextExcused);
  bumpWorshipHistoryRevision();
  bumpWorshipHistoryStreakRevision();
  scheduleWorshipHistorySave(now);
  if (prevExcused !== nextExcused && options?.skipAlertSync !== true) {
    const syncNow = now instanceof Date ? now : new Date();
    const { todayKey } = resolveCivilTodayInfo(syncNow);
    if (!todayKey || dateKey === todayKey) {
      coreHooks.triggerBackgroundAlertSync?.({ now: syncNow, force: false });
    }
  }
  return normalized;
}

function setExcusedPauseActive(active, now, options = null) {
  const prevOn = Boolean(state.excusedPauseActive);
  const on = saveExcusedPauseActive(active);
  state.excusedPauseActive = on;
  const syncNow = now instanceof Date ? now : new Date();
  const { todayKey } = resolveCivilTodayInfo(syncNow);
  let dayChanged = false;
  if (todayKey) {
    const prevDayExcused = isWorshipDayExcused(state.worshipHistory, todayKey);
    if (on) {
      setWorshipDayExcused(todayKey, true, syncNow, { skipAlertSync: true });
      dayChanged = !prevDayExcused;
    } else if (prevDayExcused) {
      setWorshipDayExcused(todayKey, false, syncNow, { skipAlertSync: true });
      dayChanged = true;
    }
  }
  if ((on !== prevOn || dayChanged) && options?.skipAlertSync !== true) {
    coreHooks.triggerBackgroundAlertSync?.({ now: syncNow, force: false });
  }
  return on;
}

function computeWorshipStreaks(history = state.worshipHistory, now) {
  const safeHist = history && typeof history === "object" ? history : {};
  const { todayHijri, todayKey } = resolveCivilTodayInfo(now);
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
  resetWorshipHistoryWriteState();
  lastWorshipHistoryPruneDayKey = "";
  worshipHistoryWriter.setLastWrittenRaw(null);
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
  const currentRaw = safeGetStorageItem(WORSHIP_HISTORY_KEY, { fresh: true });
  const fresh = parseWorshipHistoryRaw(currentRaw);
  const excusedPauseChangedRemotely = (
    typeof prevExcusedPauseActive === "boolean" &&
    nextExcusedPauseActive !== prevExcusedPauseActive
  );
  const storageCleared = currentRaw === null && worshipHistoryWriter.getLastWrittenRaw() !== null;
  worshipHistoryWriter.setLastWrittenRaw(currentRaw);
  if (storageCleared) {
    clearPendingWorshipHistoryMutations();
    resetWorshipHistoryWriteState();
  } else if (excusedPauseChangedRemotely) {
    pendingWorshipExcusedOverrides.clear();
    if (!hasPendingWorshipHistoryMutations()) {
      resetWorshipHistoryWriteState();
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
  mergeAndPruneWorshipHistories,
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
  mergeAndPruneWorshipHistories,
  shiftHijriWorshipHistoryKeys,
  shiftQadaLedgerDates,
  saveWorshipHistory,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  loadWorshipHistory,
  syncStationToWorshipHistory,
  getTodayWorshipDhikrStats,
  recordWorshipDhikr,
  getFastingDayRuling,
  getWorshipDayFastingStatus,
  countFastedDays,
  setWorshipDayFastingStatus,
  isWorshipDayExcused,
  setWorshipDayExcused,
  setExcusedPauseActive,
  computeWorshipStreaks,
  resetWorshipHistory,
  rehydrateWorshipHistoryInPlace
};
