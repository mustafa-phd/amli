// Lazy ES module: shared background prayer alert schedule sync (loaded on demand from non-times pages).
import TzDate, { normalizeCalcSettings, serializeNormalizedCalcSettingsKey, normalizeHijriOffset } from "./tz-calc.js";
import { ALERT_CATCHUP_MS, normalizeAlertPrefs, buildSwAlertScheduleBase, getStoredWebPushState, saveStoredWebPushState, buildWebPushStateRecord, reconcileRotatedWebPushState } from "./alert-prefs.js";
import { state, coreHooks, lazyHooks, FIRED_ALERTS_KEY, invalidateStorageCacheKey, readLocalStorageJson, writeLocalStorageJson, normalizeTimerFilters, MAX_TIMEOUT_MS, clearTimer, isExcusedPauseActiveCached } from "./state.js";
import { HIJRI_OCCASION_TITLE, formatNotificationTitle, isClockStandaloneTimedDeed, MAJOR_HIJRI_OCCASION_MAP, buildHijriOccasionFocusUrl, hasHijriOccasionForPair, resolveHijriOccasionsForDay, buildHijriOccasionNotificationPayload, NAWAFIL_ALERT_STATION_IDS, resolveTimedDeedAlertTarget, PUSH_STATIONS, getDeedSlotKey, resolveTimedDeedPhaseMatch, resolveTimedDeedFireTimesForItem, resolveTimedDeedInstancesForDay, PUSH_SYNC_SCHEMA_VERSION, PUSH_SYNC_SIG_PREFIX, DIRECT_ALERT_PREF_MAP, EXCUSED_MUTE_STATION_IDS, buildStationNotificationCopy, buildTimedDeedNotificationCopy, isAdhanClipMode, resolveAlertKind, resolveStationSoundMode } from "./alert-rules.js";
import {
  getActiveTimeZone,
  getEffectiveAlertPrefs,
  getCalcSettingsKey,
  fmtTime,
  showPrayerNotification,
  playAlertChime,
  playAdhanClip,
  computeAutoHijriDate,
  addHijriDays,
  monthLen,
  getNotifPermission
} from "./core-app.js";
import WorshipSchedule, { worshipCache, getBaseTimes, getCachedBaseTimes, isWorshipCacheValid, resolveCurrentScheduleTimeContext, buildWorshipStations } from "./worship-engine.js";
import STANDALONE_TIMED_DEEDS from "./timed-deeds-manifest.js";

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * MIN_MS;
const SW_ALERT_SCHEDULE_CACHE = "amli-alerts-v2";
const SW_ALERT_FIRED_KEY = "./__prayer_fired__.json";

const NAWAFIL_ALERT_STATION_SET = new Set(NAWAFIL_ALERT_STATION_IDS);

const NOCTURNAL_ALERT_STATION_IDS = new Set([
  "maghrib", "nafila_maghrib", "isha", "watira",
  "layl", "sahar", "eve_deeds"
]);

const MORNING_ALERT_STATION_IDS = new Set([
  "subh", "imsak", "nafila_fajr", "morning_deeds"
]);

const getHijriOffset = () => (Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0);
const isExcusedPause = () => Boolean(state.excusedPauseActive || isExcusedPauseActiveCached());

function computeShiftedHijriDate(date, dayShift, tz, hijriOffset = getHijriOffset()) {
  const base = computeAutoHijriDate(date, dayShift, tz);
  return base && hijriOffset ? addHijriDays(base, hijriOffset) : base;
}

function getFallbackIslamicDayKey(refTime = null) {
  if (typeof coreHooks.getCivilWorshipDayKey === "function") {
    return coreHooks.getCivilWorshipDayKey(TzDate.isValidDateObj(refTime) ? refTime : undefined) || "";
  }
  if (TzDate.isValidDateObj(refTime) && typeof coreHooks.getIslamicDayKey === "function") {
    return coreHooks.getIslamicDayKey(refTime) || "";
  }
  return (state.hijri && coreHooks.getHijriDateKey?.(state.hijri)) || "";
}

function isWorshipDayKeyExcused(dayKey) {
  if (!dayKey) return false;
  if (typeof coreHooks.isWorshipDayExcused === "function") {
    return Boolean(coreHooks.isWorshipDayExcused(state.worshipHistory, dayKey));
  }
  return state.worshipHistory?.[dayKey]?.excused === true;
}

function isExcusedModeActiveForToday(now) {
  if (isExcusedPause()) return true;
  return isWorshipDayKeyExcused(getFallbackIslamicDayKey(now));
}

function resolveAlertStationIslamicDayKey(st, fallbackNow = null) {
  if (!st || typeof st !== "object") return "";
  let refTime = (st.isPreAlert && TzDate.isValidDateObj(st.targetTime)) ? st.targetTime : st.time;
  if (!TzDate.isValidDateObj(refTime)) refTime = fallbackNow;
  if (TzDate.isValidDateObj(refTime) && isNocturnalAlertStation(st) && TzDate.isValidDateObj(st.nightStart) && refTime < st.nightStart) {
    refTime = st.nightStart;
  }
  return getFallbackIslamicDayKey(refTime);
}

function isAlertStationExcusedMuted(st, fallbackNow = null) {
  const baseId = getBaseAlertStationId(st);
  if (!baseId || !EXCUSED_MUTE_STATION_IDS.has(baseId)) return false;
  if (isExcusedPause()) return true;
  return isWorshipDayKeyExcused(resolveAlertStationIslamicDayKey(st, fallbackNow));
}

function buildExcusedStateSignature(now) {
  const pause = isExcusedPause() ? 1 : 0;
  const baseKey = getFallbackIslamicDayKey(now);
  if (!baseKey) return `${pause}|`;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(baseKey);
  if (!m) return `${pause}|${isWorshipDayKeyExcused(baseKey) ? 1 : 0}`;
  const baseH = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  const flags = [-1, 0, 1, 2].map(d => {
    const h = d === 0 ? baseH : addHijriDays(baseH, d);
    const k = TzDate.formatCivilDateKey(h.year, h.month, h.day);
    return isWorshipDayKeyExcused(k) ? "1" : "0";
  }).join("");
  return `${pause}|${baseKey}:${flags}`;
}

function shouldIncludeUpcomingAlerts(prefs, alertStations, excusedMuted) {
  return Boolean(
    prefs &&
    prefs.enabled !== false &&
    ((Array.isArray(alertStations) && alertStations.length > 0) || excusedMuted || prefs.hijriOccasions === true)
  );
}

function buildHijriOccasionAlertsForDate(targetDate, prefs, tz, dayPtOverride = null) {
  if (!prefs || prefs.enabled === false || prefs.hijriOccasions !== true) return [];
  if (!TzDate.isValidDateObj(targetDate)) return [];
  const pt = dayPtOverride || getBaseTimes(targetDate, undefined, tz)?.pt;
  if (!pt) return [];
  const dayHijri = computeShiftedHijriDate(targetDate, 0, tz);
  if (!dayHijri) return [];
  const nextNightHijri = addHijriDays(dayHijri, 1);
  return resolveHijriOccasionsForDay({ dayHijri, nextNightHijri, pt }).map(occ => {
    const payload = buildHijriOccasionNotificationPayload({
      month: occ.month,
      day: occ.day,
      stationName: occ.name,
      occasionKey: occ.occasionKey,
      occasionPhase: occ.occasionPhase
    });
    return {
      id: occ.id,
      isHijriOccasion: true,
      occasionKey: payload.occasionKey,
      occasionPhase: payload.occasionPhase,
      name: occ.name,
      title: payload.title,
      body: payload.body,
      url: payload.url,
      time: occ.time,
      dayAnchor: targetDate,
      ...(occ.isEve && TzDate.isValidDateObj(occ.nightStart) ? { nightStart: occ.nightStart } : {})
    };
  });
}

function buildCarriedOverEveHijriOccasionAlerts(now, prefs, tz) {
  if (!prefs || prefs.enabled === false || prefs.hijriOccasions !== true) return [];
  if (!TzDate.isValidDateObj(now)) return [];
  const prevDate = TzDate.shiftCalendarDate(now, -1, tz);
  if (!TzDate.isValidDateObj(prevDate)) return [];
  const prevDayHijri = computeShiftedHijriDate(prevDate, 0, tz);
  if (!prevDayHijri) return [];
  const prevEveHijri = addHijriDays(prevDayHijri, 1);
  if (!hasHijriOccasionForPair(null, prevEveHijri)) return [];
  const expectedBaseKey = state.coords
    ? `${TzDate.getCivilDateKey(now, tz)}|${tz}|${state.coords.lat},${state.coords.lng}|${getCalcSettingsKey(state.calcSettings)}`
    : "";
  const cachedPrevPt = (
    expectedBaseKey &&
    worshipCache.baseKey === expectedBaseKey &&
    TzDate.isValidDateObj(worshipCache.prevBaseTimes?.pt?.maghrib)
  ) ? worshipCache.prevBaseTimes.pt : null;
  const nowMs = now.getTime();
  return buildHijriOccasionAlertsForDate(prevDate, prefs, tz, cachedPrevPt).filter(
    st => st && st.occasionPhase === "eve" && TzDate.isValidDateObj(st.time) && st.time.getTime() + ALERT_CATCHUP_MS >= nowMs
  );
}

function getBaseAlertStationId(st) {
  if (!st || typeof st !== "object") return "";
  return (st.isPreAlert && st.baseStationId) || st.id || "";
}

function isNocturnalAlertStation(st) {
  return NOCTURNAL_ALERT_STATION_IDS.has(getBaseAlertStationId(st)) || Boolean(st?.isDeedAlert && TzDate.isValidDateObj(st.nightStart));
}

function buildAlertStationTag(st, stationDayKey) {
  if (st?.isDeedAlert && st.deedId && st.slotKey) {
    return `${stationDayKey}-deed-${st.deedId}-${st.slotKey}`;
  }
  return `${stationDayKey}-${st.id}`;
}

function makeDeedAlertStation(rawId, title, fireTime, { triggerKey = "", multiTrigger = false, isNight = false, dayAnchor = null, nightStart = null, alertPrefKey = "" } = {}) {
  const slotKey = getDeedSlotKey(fireTime);
  if (!rawId || !title || !slotKey) return null;
  const id = multiTrigger ? `deed_${rawId}_${triggerKey || slotKey}` : `deed_${rawId}`;
  const resolvedPrefKey = alertPrefKey || resolveTimedDeedAlertTarget({ id: rawId, title }).prefKey;
  return {
    id,
    deedId: rawId,
    slotKey,
    name: title,
    time: fireTime,
    alertKind: "dua",
    alertPrefKey: resolvedPrefKey,
    url: `/aml?id=${rawId}`,
    isDeedAlert: true,
    ...(isNight && TzDate.isValidDateObj(nightStart) ? { nightStart } : {}),
    ...(!isNight && TzDate.isValidDateObj(dayAnchor) ? { dayAnchor } : {})
  };
}

function resolveAlertStationTagDayKey(st, timezone) {
  const refTime = (st.isPreAlert && TzDate.isValidDateObj(st.targetTime)) ? st.targetTime : st.time;
  if (!isNocturnalAlertStation(st)) {
    if (TzDate.isValidDateObj(st.dayAnchor)) {
      return TzDate.getCivilDateKey(st.dayAnchor, timezone);
    }
    const fallbackRef = (MORNING_ALERT_STATION_IDS.has(getBaseAlertStationId(st)) && TzDate.isValidDateObj(refTime))
      ? new Date(refTime.getTime() + 6 * HOUR_MS)
      : refTime;
    return TzDate.getCivilDateKey(fallbackRef, timezone);
  }
  if (TzDate.isValidDateObj(st.nightStart)) {
    // Shift sunset back by 6h so post-midnight high-latitude sunsets map to their starting solar day
    return TzDate.getCivilDateKey(new Date(st.nightStart.getTime() - 6 * HOUR_MS), timezone);
  }
  const pt = getBaseTimes(refTime, undefined, timezone)?.pt;
  if (pt && TzDate.isValidDateObj(pt.fajr) && refTime < pt.fajr) {
    return TzDate.shiftCivilDate(TzDate.getCivilDate(refTime, timezone), -1).key;
  }
  return TzDate.getCivilDateKey(refTime, timezone);
}

let lastSwScheduleSig = null;
let lastSwSchedulePayload = null;
const alertStationsCache = {
  key: null,
  stationsRef: null,
  specialsRef: null,
  validFromMs: -Infinity,
  validUntilMs: Infinity,
  result: []
};

function isFastingFilterEnabled(type) {
  const f = normalizeTimerFilters(state.timerFilters);
  return type === "obligatory" ? Boolean(f.fastObligatory) : Boolean(f.fastRecommended);
}

function fastFilterSig() {
  const f = normalizeTimerFilters(state.timerFilters);
  return `${f.fastObligatory ? 1 : 0}${f.fastRecommended ? 1 : 0}`;
}

function serializeAlertPrefsForCache(prefs) {
  if (!prefs || typeof prefs !== "object") return "none";
  return `${prefs.enabled !== false ? 1 : 0}|${Number(prefs.preAlertMinutes) || 0}|${prefs.fajr ? 1 : 0}${prefs.shuruq ? 1 : 0}${prefs.dhuhr ? 1 : 0}${prefs.asr ? 1 : 0}${prefs.maghrib ? 1 : 0}${prefs.isha ? 1 : 0}${prefs.imsak ? 1 : 0}${prefs.iftar ? 1 : 0}${prefs.nightPrayer ? 1 : 0}${prefs.nawafil ? 1 : 0}${prefs.extraStations ? 1 : 0}${prefs.hijriOccasions ? 1 : 0}|${fastFilterSig()}`;
}

function hasAnyTimedDeedAlertPref(prefs) {
  return Boolean(prefs && (prefs.extraStations === true || prefs.nawafil === true || prefs.nightPrayer === true));
}

function appendTimedDeedAlertStations(
  target,
  seenIds,
  instances,
  { dayAnchor = null, nightStart = null, nightOnly = false, fixedId = null, fixedTitle = "", multiTriggerOverride = null, alertPrefKey = "", prefs = null } = {}
) {
  for (let i = 0; i < instances.length; i++) {
    const inst = instances[i];
    if (nightOnly && (!inst.isNight || !TzDate.isValidDateObj(inst.time))) continue;
    const resolvedId = fixedId !== null ? fixedId : inst.id;
    const title = fixedTitle || inst.title;
    const resolvedPrefKey = alertPrefKey || resolveTimedDeedAlertTarget({ id: resolvedId, title }).prefKey;
    if (prefs && !prefs[resolvedPrefKey]) continue;
    const deedSt = makeDeedAlertStation(
      resolvedId,
      title,
      inst.time,
      {
        triggerKey: inst.triggerKey,
        multiTrigger: multiTriggerOverride !== null ? multiTriggerOverride : inst.multiTrigger,
        isNight: nightOnly ? true : inst.isNight,
        dayAnchor,
        nightStart,
        alertPrefKey: resolvedPrefKey
      }
    );
    if (deedSt && !seenIds.has(deedSt.id)) {
      if (Array.isArray(target)) {
        seenIds.add(deedSt.id);
        target.push(deedSt);
      } else {
        target.set(deedSt.id, deedSt);
      }
    }
  }
}

function buildScheduleContextSignature(now, { timezone = getActiveTimeZone(), prefs = getEffectiveAlertPrefs(), excusedSig = buildExcusedStateSignature(now) } = {}) {
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const coordsSig = `${state.coords?.lat ?? ""},${state.coords?.lng ?? ""}`;
  const calcSig = getCalcSettingsKey(state.calcSettings);
  const displaySig = `${state.showShuruq ? 1 : 0}${state.showAsrFadila ? 1 : 0}${state.showIshaOpt ? 1 : 0}`;
  return `${dayKey}|${timezone}|${coordsSig}|${calcSig}|${displaySig}|${getHijriOffset()}|${excusedSig}|${serializeAlertPrefsForCache(prefs)}`;
}

function resolveHijriDayNightContext(refDate, tz, { dayHijri = null, nextNightHijri = null, dayMonthLen = null, nightMonthLen = null } = {}) {
  const hijriOffset = getHijriOffset();
  const resolvedDay = dayHijri || computeShiftedHijriDate(refDate, 0, tz, hijriOffset);
  const resolvedNextNight = nextNightHijri || computeShiftedHijriDate(refDate, 1, tz, hijriOffset);
  return {
    dayHijri: resolvedDay,
    nextNightHijri: resolvedNextNight,
    dayMonthLen: Number.isInteger(dayMonthLen) ? dayMonthLen : (resolvedDay ? monthLen(resolvedDay.year, resolvedDay.month) : 30),
    nightMonthLen: Number.isInteger(nightMonthLen) ? nightMonthLen : (resolvedNextNight ? monthLen(resolvedNextNight.year, resolvedNextNight.month) : 30)
  };
}

function collectAlertStationsFromList(
  stations,
  specials,
  prefs,
  { excusedMuted = false, isStationExcused = null, baseTimes = null, civilDow = null, dayHijri = null, nextNightHijri = null, dayMonthLen = null, nightMonthLen = null } = {}
) {
  const checkExcused = st => {
    const baseId = getBaseAlertStationId(st);
    if (!baseId || !EXCUSED_MUTE_STATION_IDS.has(baseId)) return false;
    if (typeof isStationExcused === "function") return Boolean(isStationExcused(st));
    return Boolean(excusedMuted);
  };
  const byId = new Map();
  let resolvedBaseTimes = baseTimes;
  let resolvedHijriCtx = (dayHijri && nextNightHijri && Number.isInteger(dayMonthLen) && Number.isInteger(nightMonthLen))
    ? { dayHijri, nextNightHijri, dayMonthLen, nightMonthLen }
    : null;
  for (const st of stations || []) {
    if (!st || !st.id || !TzDate.isValidDateObj(st.time)) continue;
    if (st.isDeedAlert) {
      const deedPrefKey = st.alertPrefKey || resolveTimedDeedAlertTarget(st).prefKey;
      if (prefs[deedPrefKey] && !byId.has(st.id)) byId.set(st.id, st);
      continue;
    }
    if (st.isCore === false && st.rawItem?.id) {
      const rawItem = st.rawItem;
      if (st.isStandaloneTimed !== true && !isClockStandaloneTimedDeed(rawItem)) continue;
      const rawId = rawItem.id;
      const title = rawItem.title || st.name || "";
      if (!title) continue;
      const deedPrefKey = resolveTimedDeedAlertTarget(rawItem.title ? rawItem : { id: rawId, title }).prefKey;
      if (!prefs[deedPrefKey]) continue;
      const ew = rawItem.execution_window;
      const hasMulti = Boolean(
        ew && ((Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 1) || (Array.isArray(ew.windows) && ew.windows.length > 1))
      );
      let expanded = null;
      if (hasMulti) {
        if (!resolvedBaseTimes) {
          resolvedBaseTimes = worshipCache?.baseTimes || getBaseTimes(st.time, undefined, getActiveTimeZone()) || null;
        }
        if (resolvedBaseTimes?.pt) {
          const tz = getActiveTimeZone();
          const refDate = TzDate.isValidDateObj(resolvedBaseTimes.pt.dhuhr) ? resolvedBaseTimes.pt.dhuhr : st.time;
          const dow = Number.isInteger(civilDow) ? civilDow : TzDate.getCivilDate(refDate, tz).dow;
          const nightDow = (dow + 1) % 7;
          if (!resolvedHijriCtx) {
            resolvedHijriCtx = resolveHijriDayNightContext(refDate, tz, { dayHijri, nextNightHijri, dayMonthLen, nightMonthLen });
          }
          const { matchDay, matchNight } = resolveTimedDeedPhaseMatch(ew, {
            ...resolvedHijriCtx,
            civilDow: dow,
            nightDow
          });
          if (!matchDay && !matchNight) continue;
          const fireTimes = resolveTimedDeedFireTimesForItem(rawItem, resolvedBaseTimes.pt, resolvedBaseTimes.sunnah, {
            matchDay,
            matchNight,
            civilDow: dow,
            nightDow
          });
          if (fireTimes.length === 0) continue;
          expanded = fireTimes;
        }
      }
      if (expanded) {
        appendTimedDeedAlertStations(byId, byId, expanded, {
          dayAnchor: resolvedBaseTimes?.pt?.dhuhr || null,
          nightStart: resolvedBaseTimes?.pt?.sunset || null,
          fixedId: rawId,
          fixedTitle: title,
          multiTriggerOverride: expanded.length > 1,
          alertPrefKey: deedPrefKey
        });
      } else {
        const isNightDeed = Boolean(
          st.parentStationId === "eve_deeds" ||
          st.parentStationId === "maghrib" ||
          st.parentStationId === "isha" ||
          st.parentStationId === "layl" ||
          st.parentStationId === "sahar" ||
          ew?.is_eve === true ||
          ew?.phase === "night"
        );
        const ptRef = resolvedBaseTimes?.pt || worshipCache?.baseTimes?.pt || null;
        let resolvedNightStart = TzDate.isValidDateObj(st.nightStart) ? st.nightStart : (ptRef?.sunset || null);
        if (isNightDeed && TzDate.isValidDateObj(resolvedNightStart) && st.time < resolvedNightStart) {
          const prevSunset = worshipCache?.prevBaseTimes?.pt?.sunset;
          resolvedNightStart = TzDate.isValidDateObj(prevSunset)
            ? prevSunset
            : new Date(resolvedNightStart.getTime() - 86400000);
        }
        const deedSt = makeDeedAlertStation(rawId, title, st.time, {
          multiTrigger: false,
          isNight: isNightDeed,
          dayAnchor: ptRef?.dhuhr || null,
          nightStart: resolvedNightStart,
          alertPrefKey: deedPrefKey
        });
        if (deedSt && !byId.has(deedSt.id)) byId.set(deedSt.id, deedSt);
      }
      continue;
    }
    if (checkExcused(st)) continue;
    if (st.fastingType && !isFastingFilterEnabled(st.fastingType)) continue;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) continue;
    if (!byId.has(st.id)) byId.set(st.id, st);
  }

  // الإمساك والإفطار يأتيان من محطات يوم الصيام نفسها (buildFastingStations) لا من منبّه يومي ثابت
  for (const key of ["shuruq", "imsak"]) {
    const specialSt = specials?.[key];
    if (!specialSt?.time) continue;
    if (checkExcused(specialSt)) continue;
    if (prefs[key] && !byId.has(key)) {
      byId.set(key, specialSt);
    }
  }

  const result = [...byId.values()];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    const baseLen = result.length;
    for (let i = 0; i < baseLen; i++) {
      const st = result[i];
      if (!st.id || NAWAFIL_ALERT_STATION_SET.has(st.id) || st.isHijriOccasion || st.isDeedAlert || !TzDate.isValidDateObj(st.time)) continue;
      const fastingType = typeof st.fastingType === "string" && st.fastingType ? st.fastingType : "";
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * MIN_MS),
        targetTime: st.time,
        ...(fastingType ? { fastingType } : {}),
        ...(TzDate.isValidDateObj(st.nightStart) ? { nightStart: st.nightStart } : {}),
        ...(TzDate.isValidDateObj(st.dayAnchor) ? { dayAnchor: st.dayAnchor } : {})
      });
    }
  }
  return result;
}

function getValidFiredAlertDayKeys(todayKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayKey || ""));
  if (!m) return todayKey ? [String(todayKey)] : [];
  const baseCivil = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return [-1, 0, 1].map(d => TzDate.shiftCivilDate(baseCivil, d).key);
}

function getStationAlertPrefKey(stationId) {
  if (Object.hasOwn(DIRECT_ALERT_PREF_MAP, stationId)) return DIRECT_ALERT_PREF_MAP[stationId];
  return NAWAFIL_ALERT_STATION_SET.has(stationId) ? "nawafil" : null;
}

function getAlertSpecialStations(now) {
  if (worshipCache && worshipCache.alertSpecials && isWorshipCacheValid(now)) {
    return worshipCache.alertSpecials;
  }
  const cachedBase = getCachedBaseTimes(now);
  const { baseTimes } = cachedBase;
  if (!baseTimes) return null;
  const scheduleCtx = resolveCurrentScheduleTimeContext(now, cachedBase);
  return WorshipSchedule.buildAlertSpecialStations(scheduleCtx.dayPt);
}

function getStandaloneTimedDeedItems() {
  return Array.isArray(state.data) && state.data.length > 0
    ? state.data.filter(isClockStandaloneTimedDeed)
    : STANDALONE_TIMED_DEEDS;
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  if (prefs.enabled === false) return [];
  const excusedSig = buildExcusedStateSignature(now);
  const specials = getAlertSpecialStations(now);
  if (!specials && (!Array.isArray(stations) || stations.length === 0)) return [];
  const tz = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, tz);
  const nowMs = TzDate.isValidDateObj(now) ? now.getTime() : NaN;
  const cacheKey = `${dayKey}|${tz}|${worshipCache.key || ""}|${worshipCache.revision || 0}|${getHijriOffset()}|${excusedSig}|${serializeAlertPrefsForCache(prefs)}`;
  if (
    alertStationsCache.key === cacheKey &&
    alertStationsCache.stationsRef === stations &&
    alertStationsCache.specialsRef === specials &&
    nowMs >= alertStationsCache.validFromMs &&
    nowMs < alertStationsCache.validUntilMs
  ) {
    return alertStationsCache.result;
  }

  const hijriCtx = resolveHijriDayNightContext(now, tz);

  const result = collectAlertStationsFromList(stations, specials, prefs, {
    isStationExcused: st => isAlertStationExcusedMuted(st, now),
    ...hijriCtx
  });
  if (hasAnyTimedDeedAlertPref(prefs) && (!Array.isArray(state.data) || state.data.length === 0)) {
    const baseTimes = getCachedBaseTimes(now)?.baseTimes || getBaseTimes(now, undefined, tz);
    if (baseTimes?.pt && baseTimes.sunnah) {
      const seenKeys = new Set(result.filter(st => st?.isDeedAlert && st.id).map(st => st.id));
      appendClockTimedDeedsForDay(result, {
        baseTimes,
        ...hijriCtx,
        civilDow: TzDate.getCivilDate(now, tz).dow,
        prefs,
        seenKeys
      });
    }
  }
  let validUntilMs = Infinity;
  if (prefs.hijriOccasions === true) {
    const prevEveAlerts = buildCarriedOverEveHijriOccasionAlerts(now, prefs, tz);
    if (prevEveAlerts.length) {
      result.push(...prevEveAlerts);
      for (const st of prevEveAlerts) {
        const expiryMs = st.time.getTime() + ALERT_CATCHUP_MS + 1;
        if (expiryMs < validUntilMs) validUntilMs = expiryMs;
      }
    }
    const occAlerts = buildHijriOccasionAlertsForDate(now, prefs, tz);
    if (occAlerts.length) result.push(...occAlerts);
  }
  // عند تساوي الوقت تتقدم الصلوات المفروضة على بقية التنبيهات (مثل الإفطار عند المغرب)
  result.sort((a, b) => (a.time.getTime() - b.time.getTime()) || (getStationCorePriorityTier(b) - getStationCorePriorityTier(a)));
  alertStationsCache.key = cacheKey;
  alertStationsCache.stationsRef = stations;
  alertStationsCache.specialsRef = specials;
  alertStationsCache.validFromMs = Number.isFinite(nowMs) ? nowMs : Infinity;
  alertStationsCache.validUntilMs = validUntilMs;
  alertStationsCache.result = result;
  return result;
}

function appendClockTimedDeedsForDay(target, { baseTimes, dayHijri, nextNightHijri, civilDow, dayMonthLen, nightMonthLen, nightOnly = false, prefs, seenKeys = null }) {
  if (!hasAnyTimedDeedAlertPref(prefs)) return;
  const items = getStandaloneTimedDeedItems();
  if (!items.length) return;
  const deedInstances = resolveTimedDeedInstancesForDay({
    items,
    schedule: baseTimes,
    dayHijri,
    nextNightHijri,
    civilDow,
    dayMonthLen,
    nightMonthLen
  });
  appendTimedDeedAlertStations(target, seenKeys instanceof Set ? seenKeys : new Set(), deedInstances, {
    dayAnchor: baseTimes.pt?.dhuhr || null,
    nightStart: baseTimes.pt?.sunset || null,
    nightOnly,
    prefs
  });
}

function buildCivilDayAlertStations(targetDate, prefs, tz, { excusedMuted = false, isStationExcused = null } = {}) {
  if (!prefs || prefs.enabled === false) return [];
  const dayBase = getBaseTimes(targetDate, undefined, tz);
  if (!dayBase?.pt || !dayBase.sunnah) return [];
  const hijriCtx = resolveHijriDayNightContext(targetDate, tz);
  const { dayHijri: fastHijri, nextNightHijri: targetNightHijri, dayMonthLen } = hijriCtx;
  const dayCore = WorshipSchedule.buildCoreWorshipStations({
    dayPt: dayBase.pt,
    eveningPt: dayBase.pt,
    eveningSunnah: dayBase.sunnah,
    ongoingSunnah: dayBase.ongoingNight || dayBase.prevSunnah || null,
    prevSunset: dayBase.prevSunset || null,
    nextFajr: dayBase.nextFajr || null,
    now: targetDate,
    isAfterSunset: false,
    isPreFajr: false,
    showShuruq: Boolean(state.showShuruq),
    showAsrFadila: Boolean(state.showAsrFadila),
    showIshaOpt: Boolean(state.showIshaOpt),
    isRamadan: Boolean(targetNightHijri && targetNightHijri.month === 9)
  });
  const civilDow = TzDate.getCivilDate(targetDate, tz).dow;
  if (fastHijri) {
    dayCore.push(...WorshipSchedule.buildFastingStations(dayBase.pt, fastHijri, civilDow, dayMonthLen));
  }
  const daySpecials = WorshipSchedule.buildAlertSpecialStations(dayBase.pt);
  const collected = collectAlertStationsFromList(dayCore, daySpecials, prefs, {
    excusedMuted,
    baseTimes: dayBase,
    civilDow,
    ...hijriCtx,
    isStationExcused: typeof isStationExcused === "function"
      ? isStationExcused
      : (st => isAlertStationExcusedMuted(st, targetDate))
  });
  appendClockTimedDeedsForDay(collected, {
    baseTimes: dayBase,
    ...hijriCtx,
    civilDow,
    prefs
  });
  if (prefs.hijriOccasions === true) {
    const occAlerts = buildHijriOccasionAlertsForDate(targetDate, prefs, tz, dayBase.pt);
    if (occAlerts.length) collected.push(...occAlerts);
  }
  return collected;
}

function buildNextDayAlertStations(now, prefs) {
  if (!prefs || prefs.enabled === false) return [];
  const tz = getActiveTimeZone();
  const nextDate = TzDate.shiftCalendarDate(now, 1, tz);
  return buildCivilDayAlertStations(nextDate, prefs, tz, {
    isStationExcused: st => isAlertStationExcusedMuted(st, nextDate)
  });
}

function buildPreFajrSameDayAlertStations(now, prefs, tz) {
  if (!prefs || prefs.enabled === false) return [];
  const todayBase = getBaseTimes(now, undefined, tz);
  if (!todayBase?.pt || !TzDate.isValidDateObj(todayBase.pt.fajr)) return [];
  if (now < todayBase.pt.fajr) {
    return buildCivilDayAlertStations(now, prefs, tz, {
      isStationExcused: st => isAlertStationExcusedMuted(st, now)
    });
  }
  if (!hasAnyTimedDeedAlertPref(prefs)) return [];
  const targetNightHijri = computeShiftedHijriDate(now, 1, tz);
  if (!targetNightHijri) return [];
  const out = [];
  appendClockTimedDeedsForDay(out, {
    baseTimes: todayBase,
    dayHijri: null,
    nextNightHijri: targetNightHijri,
    civilDow: TzDate.getCivilDate(now, tz).dow,
    dayMonthLen: 30,
    nightMonthLen: monthLen(targetNightHijri.year, targetNightHijri.month),
    nightOnly: true,
    prefs
  });
  return out;
}

function collectUpcomingAlertStations(
  now,
  prefs,
  timezone,
  currentAlerts,
  { includeNextDay = false, excusedMuted = isExcusedModeActiveForToday(now) } = {}
) {
  const included = shouldIncludeUpcomingAlerts(prefs, currentAlerts, excusedMuted);
  if (!included) return { included: false, sameDayAlerts: [], nextDayAlerts: [] };
  const sameDayAlerts = buildPreFajrSameDayAlertStations(now, prefs, timezone);
  const nextDayAlerts = includeNextDay ? buildNextDayAlertStations(now, prefs) : [];
  return { included: true, sameDayAlerts, nextDayAlerts };
}

const EXCUSED_WINDOW_MAX_FUTURE_DAYS = 30;

function buildExcusedWindows(now, timezone) {
  if (!TzDate.isValidDateObj(now)) return [];
  const excusedKeys = new Set();
  if (state.worshipHistory && typeof state.worshipHistory === "object") {
    for (const [k, v] of Object.entries(state.worshipHistory)) {
      if (v && v.excused === true) excusedKeys.add(k);
    }
  }
  if (!excusedKeys.size) return [];
  const hijriOffset = getHijriOffset();
  const windows = [];
  for (let offset = -1; offset <= EXCUSED_WINDOW_MAX_FUTURE_DAYS; offset++) {
    const civilDate = offset === 0 ? now : TzDate.shiftCalendarDate(now, offset, timezone);
    if (!TzDate.isValidDateObj(civilDate)) continue;
    const dayHijri = computeShiftedHijriDate(civilDate, 0, timezone, hijriOffset);
    if (!dayHijri) continue;
    const islamicKey = TzDate.formatCivilDateKey(dayHijri.year, dayHijri.month, dayHijri.day);
    if (!excusedKeys.has(islamicKey) && !isWorshipDayKeyExcused(islamicKey)) continue;
    const civil = TzDate.getCivilDate(civilDate, timezone);
    const nextCivil = TzDate.shiftCivilDate(civil, 1);
    const startMidnight = TzDate.civilDateToZonedMidnight(civil, timezone);
    const endMidnight = TzDate.civilDateToZonedMidnight(nextCivil, timezone);
    if (!TzDate.isValidDateObj(startMidnight) || !TzDate.isValidDateObj(endMidnight)) continue;
    const startMs = Math.round(startMidnight.getTime() / 1000) * 1000;
    const endMs = Math.round(endMidnight.getTime() / 1000) * 1000;
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs < endMs) {
      windows.push([startMs, endMs]);
    }
    if (windows.length >= excusedKeys.size) break;
  }
  return windows;
}

const ADHAN_NOTIFICATION_ACTIONS = Object.freeze([
  Object.freeze({ action: "play", title: "تشغيل الأذان" }),
  Object.freeze({ action: "stop", title: "إيقاف الأذان" })
]);

function describeStationAlert(st, { includeCopy = false } = {}) {
  const formattedTime = fmtTime((st.isPreAlert && st.targetTime) || st.time);
  const buildDesc = ({ kind, alertKind, copy = null, url = copy?.url, meta = null, swExtra = null, notifExtra = swExtra, notifActions }) => {
    const base = {
      kind,
      ...meta,
      formattedTime,
      alertKind,
      swFields: { ...swExtra, alertKind, formattedTime }
    };
    if (!copy) return base;
    return {
      ...base,
      title: copy.title,
      body: copy.body,
      url,
      ...(notifActions !== undefined ? { notifActions } : {}),
      notifData: {
        url,
        stationId: st.id,
        stationName: st.name,
        isPreAlert: Boolean(st.isPreAlert),
        alertKind,
        ...notifExtra
      }
    };
  };

  const fastingType = typeof st.fastingType === "string" ? st.fastingType : "";
  const fastingExtra = fastingType ? { fastingType } : null;

  if (st.isPreAlert) {
    const baseStationId = st.baseStationId || st.id;
    const copy = buildStationNotificationCopy({ stationId: baseStationId, stationName: st.name, formattedTime, isPreAlert: true, preAlertMinutes: st.preAlertMinutes, fastingType });
    return buildDesc({
      kind: "pre",
      alertKind: "prayer",
      copy,
      meta: { baseStationId, ...(fastingExtra || {}) },
      swExtra: { baseStationId, isPreAlert: true, preAlertMinutes: st.preAlertMinutes, ...(fastingExtra || {}), title: copy.title, body: copy.body },
      notifExtra: { baseStationId, ...(fastingExtra || {}) }
    });
  }
  if (st.isHijriOccasion) {
    const occasionKey = st.occasionKey || "";
    const occasionPhase = st.occasionPhase || "";
    const title = st.title || HIJRI_OCCASION_TITLE;
    const body = st.body || st.name;
    const url = st.url || buildHijriOccasionFocusUrl(occasionKey, occasionPhase);
    const occasionFields = { isHijriOccasion: true, occasionKey, occasionPhase };
    return buildDesc({
      kind: "occasion",
      alertKind: "dua",
      copy: { title, body, url },
      meta: { occasionKey, occasionPhase },
      swExtra: { ...occasionFields, title, body, url },
      notifExtra: occasionFields
    });
  }
  if (st.isDeedAlert) {
    const copy = buildTimedDeedNotificationCopy({ deedId: st.deedId, deedTitle: st.name, formattedTime });
    const url = st.url || copy.url;
    const alertPrefKey = st.alertPrefKey || resolveTimedDeedAlertTarget(st).prefKey;
    const deedFields = { isDeedAlert: true, deedId: st.deedId, alertPrefKey };
    return buildDesc({
      kind: "deed",
      alertKind: copy.alertKind,
      copy,
      url,
      meta: { deedId: st.deedId },
      swExtra: { ...deedFields, url },
      notifExtra: deedFields
    });
  }
  const copy = includeCopy
    ? buildStationNotificationCopy({ stationId: st.id, stationName: st.name, formattedTime, isPreAlert: false, fastingType })
    : null;
  const alertKind = copy ? copy.alertKind : resolveAlertKind(st.id, { fastingType });
  return buildDesc({
    kind: "standard",
    alertKind,
    copy,
    meta: { fastingType },
    swExtra: fastingExtra,
    notifActions: alertKind === "adhan" ? ADHAN_NOTIFICATION_ACTIONS : null
  });
}

function buildSwSchedulePayload(now, stations, prebuiltAlertStations = null) {
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const validDayKeySet = new Set(getValidFiredAlertDayKeys(dayKey));
  const prefs = getEffectiveAlertPrefs();
  const excusedPauseActive = isExcusedPause();
  const excusedMuted = isExcusedModeActiveForToday(now);
  const excusedWindows = buildExcusedWindows(now, timezone);
  const currentAlerts = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const { sameDayAlerts, nextDayAlerts } = collectUpcomingAlertStations(now, prefs, timezone, currentAlerts, {
    includeNextDay: true,
    excusedMuted
  });
  const combinedAlerts = (sameDayAlerts.length || nextDayAlerts.length)
    ? [...currentAlerts, ...sameDayAlerts, ...nextDayAlerts]
    : currentAlerts;
  const seenTags = new Set();
  const items = [];
  for (const st of combinedAlerts) {
    if (!st || !TzDate.isValidDateObj(st.time)) continue;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    const tag = buildAlertStationTag(st, stationDayKey);
    if (seenTags.has(tag)) continue;
    seenTags.add(tag);
    validDayKeySet.add(stationDayKey);
    const stationExcusedMuted = Boolean(st.excusedMuted || isAlertStationExcusedMuted(st, now));
    const baseItem = {
      id: st.id,
      name: st.name,
      timeMs: st.time.getTime(),
      tag,
      ...(stationExcusedMuted ? { excusedMuted: true } : {})
    };
    const desc = describeStationAlert(st);
    items.push({ ...baseItem, ...desc.swFields });
  }
  items.sort((a, b) => a.timeMs - b.timeMs);
  const baseSchedule = buildSwAlertScheduleBase(prefs, {
    dayKey,
    validDayKeys: Array.from(validDayKeySet),
    timezone,
    updatedAt: now.getTime(),
    stations: items
  });
  const includesTimedDeeds = Boolean(
    baseSchedule.extraStationsEnabled || baseSchedule.nawafilEnabled || baseSchedule.nightPrayerEnabled
  );
  const contextFingerprint = `${timezone}|${state.coords?.lat ?? ""},${state.coords?.lng ?? ""}|${getCalcSettingsKey(state.calcSettings)}|${getHijriOffset()}`;
  return {
    ...baseSchedule,
    includesTimedDeeds,
    contextFingerprint,
    excusedPauseActive,
    excusedWindows
  };
}

function postMessageToServiceWorker(msg, { preferController = true, onRegistration = null } = {}) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  try {
    if (preferController && !onRegistration && typeof sw.controller?.postMessage === "function") {
      sw.controller.postMessage(msg);
      return;
    }
    const regPromise = typeof sw.ready?.then === "function"
      ? sw.ready
      : sw.getRegistration?.();
    regPromise?.then(reg => {
      if (!reg) return;
      const target = reg.active || sw.controller;
      if (typeof target?.postMessage === "function") {
        try { target.postMessage(msg); } catch {}
      }
      onRegistration?.(reg);
    }).catch(() => {});
  } catch {}
}

function notifyServiceWorkerAlertFired(tagOrTags, dayKey, validDayKeys = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const tags = Array.isArray(tagOrTags)
    ? tagOrTags.filter(t => typeof t === "string" && t.length > 0)
    : (typeof tagOrTags === "string" && tagOrTags.length > 0 ? [tagOrTags] : []);
  if (!tags.length) return;
  postMessageToServiceWorker({
    type: "MARK_PRAYER_FIRED",
    tag: tags[0],
    tags,
    dayKey,
    validDayKeys: Array.isArray(validDayKeys) && validDayKeys.length
      ? validDayKeys
      : getValidFiredAlertDayKeys(dayKey)
  });
}

function syncScheduleToServiceWorker(now, stations, force = false, prebuiltAlertStations = null, { skipWebPush = false } = {}) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (getNotifPermission(force) !== "granted") return null;
  const timezone = getActiveTimeZone();
  const prefs = getEffectiveAlertPrefs();
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const preSig = `${buildScheduleContextSignature(now, { timezone, prefs })}|${alertStations.map(st => {
    const t = typeof st?.time?.getTime === "function" ? st.time.getTime() : NaN;
    return `${st.id}:${t}:${st.name}:${st.isPreAlert ? 1 : 0}:${st.fastingType || ""}`;
  }).join(",")}`;
  if (!force && preSig === lastSwScheduleSig && lastSwSchedulePayload) {
    return lastSwSchedulePayload;
  }
  const payload = buildSwSchedulePayload(now, stations, alertStations);
  lastSwScheduleSig = preSig;
  lastSwSchedulePayload = payload;

  postMessageToServiceWorker(
    { type: "SYNC_PRAYER_SCHEDULE", schedule: payload },
    {
      preferController: false,
      onRegistration: reg => {
        if (typeof reg.periodicSync?.register !== "function") return;
        const registerPeriodic = () => {
          try {
            reg.periodicSync.register(SW_PERIODIC_SYNC_TAG, { minInterval: SW_PERIODIC_SYNC_MIN_INTERVAL_MS }).catch(() => {});
          } catch {}
        };
        if (typeof navigator.permissions?.query === "function") {
          navigator.permissions.query({ name: "periodic-background-sync" }).then(status => {
            if (status?.state === "granted") registerPeriodic();
          }).catch(() => {});
        } else {
          registerPeriodic();
        }
      }
    }
  );
  if (!skipWebPush && prefs.enabled !== false && typeof window !== "undefined" && ("PushManager" in window)) {
    syncWebPushSubscription({ force: false }).catch(() => {});
  }
  return payload;
}

function resolveStationsForAlertSync(ref) {
  let allStations = isWorshipCacheValid(ref) ? (worshipCache?.stations || state.stations || []) : [];
  if (!allStations.length) {
    const built = buildWorshipStations(ref);
    allStations = worshipCache?.stations?.length
      ? worshipCache.stations
      : (built || []);
  }
  return allStations;
}

function syncAlertScheduleFromState({ now = new Date(), force = false, skipWebPush = false } = {}) {
  const ref = now instanceof Date ? now : new Date(now);
  if (getEffectiveAlertPrefs().enabled === false) {
    return syncScheduleToServiceWorker(ref, [], force, [], { skipWebPush });
  }
  return syncScheduleToServiceWorker(ref, resolveStationsForAlertSync(ref), force, null, { skipWebPush });
}

function runForegroundAlertCycleFromState({ now = new Date(), syncSw = false } = {}) {
  const ref = now instanceof Date ? now : new Date(now);
  if (getEffectiveAlertPrefs().enabled === false) {
    scheduleNextStationAlert(ref, []);
    return [];
  }
  const allStations = resolveStationsForAlertSync(ref);
  if (!allStations.length) return [];
  return runForegroundAlertCycle(ref, allStations, { syncSw });
}

let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let nextStationScheduleMemo = null;
let foregroundCycleGuard = null;
let firedAlertsHydratedDayKey = null;
let foregroundHydrationState = "idle";
let foregroundHydrationGen = 0;
let pendingColdHydration = false;
let swFiredCacheHydrationPromise = null;
let swFiredCacheHydratedDayKey = null;
let swCacheStale = false;
let swResumeHydrationGen = 0;
let swResumeHydrationPromise = null;
let pendingResumeCycle = null;

function resetForegroundHydrationState() {
  foregroundHydrationGen++;
  foregroundHydrationState = "idle";
  pendingColdHydration = false;
  swFiredCacheHydrationPromise = null;
  swFiredCacheHydratedDayKey = null;
  swCacheStale = false;
  swResumeHydrationGen++;
  swResumeHydrationPromise = null;
  pendingResumeCycle = null;
  foregroundCycleGuard = null;
}

function clearNextStationScheduleMemo() {
  nextStationScheduleMemo = null;
  foregroundCycleGuard = null;
}

function saveNextStationScheduleMemo(key, alertStationsRef, computedAtMs, validUntilMs, station) {
  nextStationScheduleMemo = { key, alertStationsRef, computedAtMs, validUntilMs, station };
}

function pruneFiredAlertsMap(rawMap, validDayKeys) {
  const out = {};
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return out;
  const prefixes = Array.from(validDayKeys, k => `${k}-`);
  for (const k of Object.keys(rawMap)) {
    if (rawMap[k] && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) out[k] = true;
  }
  return out;
}

function loadFiredAlerts(todayKey) {
  const raw = readLocalStorageJson(FIRED_ALERTS_KEY, null);
  return pruneFiredAlertsMap(raw, getValidFiredAlertDayKeys(todayKey));
}

function saveFiredAlerts(firedMap, todayKey, extraValidDayKeys = null) {
  const validSet = new Set(getValidFiredAlertDayKeys(todayKey));
  if (Array.isArray(extraValidDayKeys)) {
    for (const k of extraValidDayKeys) {
      if (typeof k === "string" && k) validSet.add(k);
    }
  }
  invalidateStorageCacheKey(FIRED_ALERTS_KEY);
  const existingRaw = readLocalStorageJson(FIRED_ALERTS_KEY, null);
  const merged = Object.create(null);
  if (existingRaw && typeof existingRaw === "object" && !Array.isArray(existingRaw)) {
    for (const [k, v] of Object.entries(existingRaw)) {
      if (v) merged[k] = true;
    }
  }
  if (firedMap && typeof firedMap === "object" && !Array.isArray(firedMap)) {
    for (const [k, v] of Object.entries(firedMap)) {
      if (v) merged[k] = true;
    }
  }
  const pruned = pruneFiredAlertsMap(merged, validSet);
  writeLocalStorageJson(FIRED_ALERTS_KEY, pruned);
  return pruned;
}

function rehydrateFiredAlertsFromStorage(now = new Date(), { replace = false } = {}) {
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  invalidateStorageCacheKey(FIRED_ALERTS_KEY);
  const fromStorage = loadFiredAlerts(keyPrefix);
  if (replace) {
    state.firedToday = fromStorage;
  } else {
    const validSet = new Set(getValidFiredAlertDayKeys(keyPrefix));
    state.firedToday = { ...pruneFiredAlertsMap(state.firedToday, validSet), ...fromStorage };
  }
  firedAlertsHydratedDayKey = keyPrefix;
  return state.firedToday;
}

function ensureFiredAlertsLoaded(now = new Date()) {
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  if (firedAlertsHydratedDayKey !== keyPrefix) {
    state.firedToday = loadFiredAlerts(keyPrefix);
    firedAlertsHydratedDayKey = keyPrefix;
  }
}

function mergeFiredAlertTags(tags, now = new Date()) {
  if (!Array.isArray(tags) || !tags.length) return 0;
  ensureFiredAlertsLoaded(now);
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  const validDayKeys = getValidFiredAlertDayKeys(keyPrefix);
  const validSet = new Set(validDayKeys);
  let merged = 0;
  for (let i = 0; i < tags.length; i++) {
    const tag = typeof tags[i] === "string" ? tags[i].trim() : "";
    if (!tag || state.firedToday[tag]) continue;
    const m = /^(\d{4}-\d{2}-\d{2})-/.exec(tag);
    if (m) validSet.add(m[1]);
    state.firedToday[tag] = true;
    merged++;
  }
  if (merged > 0) {
    saveFiredAlerts(state.firedToday, keyPrefix, Array.from(validSet));
  }
  return merged;
}

async function hydrateFiredAlertsFromSwCache(now = new Date()) {
  if (typeof caches === "undefined" || typeof caches.open !== "function") return 0;
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  if (swFiredCacheHydrationPromise && swFiredCacheHydratedDayKey === keyPrefix) {
    return swFiredCacheHydrationPromise;
  }
  swFiredCacheHydratedDayKey = keyPrefix;
  const task = (async () => {
    try {
      const cache = await caches.open(SW_ALERT_SCHEDULE_CACHE);
      if (!cache || typeof cache.match !== "function") return 0;
      let res = null;
      if (typeof location !== "undefined" && typeof location?.href === "string") {
        try {
          res = await cache.match(new URL(SW_ALERT_FIRED_KEY, location.href).href);
        } catch {}
      }
      if (!res) {
        res = await cache.match(SW_ALERT_FIRED_KEY);
      }
      if (!res || typeof res.json !== "function") return 0;
      const raw = await res.json();
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
      const tags = Object.keys(raw).filter(k => Boolean(raw[k]));
      return mergeFiredAlertTags(tags, now);
    } catch {
      return 0;
    }
  })();
  swFiredCacheHydrationPromise = task;
  try {
    return await task;
  } finally {
    if (swFiredCacheHydrationPromise === task) swFiredCacheHydrationPromise = null;
  }
}

function startResumeSwCacheHydration(now = new Date()) {
  if (typeof caches === "undefined" || typeof caches.open !== "function") {
    swCacheStale = false;
    swResumeHydrationPromise = null;
    return null;
  }
  const gen = ++swResumeHydrationGen;
  swCacheStale = true;
  const p = hydrateFiredAlertsFromSwCache(now)
    .catch(() => 0)
    .finally(() => {
      if (gen !== swResumeHydrationGen) return;
      swCacheStale = false;
      if (swResumeHydrationPromise === p) swResumeHydrationPromise = null;
      const queued = pendingResumeCycle;
      pendingResumeCycle = null;
      if (!queued) return;
      const { now: qNow, coreStations, alertStations, syncSw } = queued;
      checkStationNotifications(qNow, coreStations, alertStations, { isColdHydration: false, _swCacheHydrated: true });
      scheduleNextStationAlert(qNow, coreStations, alertStations);
      let swSynced = false;
      if (syncSw) {
        swSynced = syncScheduleToServiceWorker(qNow, coreStations, false, alertStations) !== null;
      }
      const qNowMs = TzDate.isValidDateObj(qNow) ? qNow.getTime() : NaN;
      if (Number.isFinite(qNowMs)) {
        const tz = getActiveTimeZone();
        foregroundCycleGuard = {
          ...captureForegroundCycleSnapshot(coreStations, buildExcusedStateSignature(qNow)),
          lastNowMs: qNowMs,
          nextBoundaryMs: computeNextForegroundBoundaryMs(qNow, qNowMs, alertStations, tz),
          swSynced,
          alertStations
        };
      }
    });
  swResumeHydrationPromise = p;
  return p;
}

function onForegroundLifecycle(phase, now = new Date()) {
  foregroundCycleGuard = null;
  if (phase === "hidden") {
    swCacheStale = true;
    swResumeHydrationGen++;
    swResumeHydrationPromise = null;
    pendingResumeCycle = null;
    return;
  }
  if (phase === "visible" || phase === "bfcache") {
    pendingResumeCycle = null;
    startResumeSwCacheHydration(now);
  }
}

function handleForegroundVisibilityChange(now = new Date()) {
  if (typeof document !== "undefined" && document.hidden) {
    onForegroundLifecycle("hidden", now);
  } else {
    onForegroundLifecycle("visible", now);
  }
}

const FOREGROUND_PUSH_DEFER_MS = 12_000;
const ALERT_CLAIM_LOCK_NAME = "amli-alert-claim-v1";

function resolveStationPushTopic(st, bucketId) {
  if (!st || !bucketId) return "";
  const baseId = getBaseAlertStationId(st);
  if (!baseId) return "";
  let topicStationId = baseId;
  if (st.isHijriOccasion) topicStationId = "hijri_occasion";
  else if (st.isDeedAlert) topicStationId = resolveTimedDeedAlertTarget(st).topicStationId;
  else if (NAWAFIL_ALERT_STATION_SET.has(baseId)) topicStationId = "nawafil";
  else if ((baseId === "imsak" || baseId === "iftar") && st.fastingType === "recommended") topicStationId = `${baseId}_rec`;
  const preMins = st.isPreAlert ? (Number(st.preAlertMinutes) || 0) : 0;
  return preMins > 0
    ? `amli_${bucketId}_${topicStationId}_pre${preMins}`
    : `amli_${bucketId}_${topicStationId}`;
}

function isStationCoveredByActivePush(st) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  const stored = getStoredWebPushState();
  if (!stored?.fcmToken || !stored.bucketId || !Array.isArray(stored.topics) || !stored.topics.length) {
    return false;
  }
  const topic = resolveStationPushTopic(st, stored.bucketId);
  return Boolean(topic && stored.topics.includes(topic));
}

const PRIMARY_ALERT_STATION_IDS = new Set(["subh", "dhuhr", "maghrib"]);
const SECONDARY_ALERT_STATION_IDS = new Set(["asr", "isha"]);

function getAlertSoundPriorityRank(mode) {
  if (!mode || mode === "off") return 0;
  return isAdhanClipMode(mode) ? 3 : 2;
}

function getStationCorePriorityTier(station, { includeObligatoryIftar = false } = {}) {
  if (!station) return 0;
  const id = String(getBaseAlertStationId(station)).trim().toLowerCase();
  if (PRIMARY_ALERT_STATION_IDS.has(id)) return 2;
  if (
    SECONDARY_ALERT_STATION_IDS.has(id) ||
    ((id === "imsak" || (includeObligatoryIftar && id === "iftar")) && station.fastingType === "obligatory")
  ) {
    return 1;
  }
  return 0;
}

function pickWinningAlertStation(candidates, prefs, { isPreAlert = false } = {}) {
  let best = null;
  let bestSoundRank = -1;
  let bestStationRank = -1;
  let bestMode = "off";
  for (const st of candidates) {
    if (!st) continue;
    const mode = resolveStationSoundMode(st.id, prefs, {
      isPreAlert,
      isHijriOccasion: Boolean(st.isHijriOccasion),
      isDeedAlert: Boolean(st.isDeedAlert),
      fastingType: st.fastingType || ""
    });
    const soundRank = getAlertSoundPriorityRank(mode);
    const stationRank = getStationCorePriorityTier(st);
    if (
      !best ||
      soundRank > bestSoundRank ||
      (soundRank === bestSoundRank && stationRank > bestStationRank)
    ) {
      best = st;
      bestSoundRank = soundRank;
      bestStationRank = stationRank;
      bestMode = mode;
    }
  }
  return { station: best, mode: bestMode };
}

function scheduleNextStationAlert(now, stations, prebuiltAlertStations = null) {
  const nowMs = now.getTime();
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const timezone = getActiveTimeZone();
  const prefs = getEffectiveAlertPrefs();
  const hasStations = !Array.isArray(stations) || stations.length > 0;
  const memoKey = `${buildScheduleContextSignature(now, { timezone, prefs })}|${hasStations ? 1 : 0}`;

  const memo = nextStationScheduleMemo;
  if (
    memo &&
    memo.key === memoKey &&
    memo.alertStationsRef === alertStations &&
    nowMs >= memo.computedAtMs &&
    nowMs < memo.validUntilMs
  ) {
    if (!memo.station) {
      if (nextStationAlertTimer === null) return null;
    } else if (nextStationAlertTimer !== null && nextStationAlertTargetMs === memo.station.time) {
      const delay = Math.min(Math.max(0, memo.station.time - nowMs), MAX_TIMEOUT_MS);
      return { id: memo.station.id, time: memo.station.time, delay };
    }
  }

  let nextStation = null;
  const considerList = list => {
    for (const st of list) {
      if (!st || !TzDate.isValidDateObj(st.time)) continue;
      const t = st.time.getTime();
      if (t > nowMs && (!nextStation || t < nextStation.time.getTime())) {
        nextStation = st;
      } else if (t <= nowMs && (nowMs - t) < FOREGROUND_PUSH_DEFER_MS && isStationCoveredByActivePush(st)) {
        const deferEnd = t + FOREGROUND_PUSH_DEFER_MS;
        if (!nextStation || deferEnd < nextStation.time.getTime()) {
          nextStation = { ...st, time: new Date(deferEnd) };
        }
      }
    }
  };
  considerList(alertStations);

  if (hasStations) {
    const { included, sameDayAlerts } = collectUpcomingAlertStations(now, prefs, timezone, alertStations, {
      includeNextDay: false
    });
    if (included) {
      considerList(sameDayAlerts);
      if (!nextStation) {
        considerList(buildNextDayAlertStations(now, prefs));
      }
    }
  }

  const fajrDate = hasStations && prefs.enabled !== false ? getBaseTimes(now, undefined, timezone)?.pt?.fajr : null;
  const fajrMs = TzDate.isValidDateObj(fajrDate) ? fajrDate.getTime() : null;
  const preFajrCapMs = (fajrMs !== null && nowMs < fajrMs) ? fajrMs : Infinity;

  if (!nextStation) {
    if (nextStationAlertTimer !== null) {
      nextStationAlertTimer = clearTimer(nextStationAlertTimer);
      nextStationAlertTargetMs = null;
      clearNextStationScheduleMemo();
    }
    if (hasStations && prefs.enabled !== false && Number.isFinite(nowMs)) {
      nextStationScheduleMemo = {
        key: memoKey,
        alertStationsRef: alertStations,
        computedAtMs: nowMs,
        validUntilMs: preFajrCapMs,
        station: null
      };
    } else {
      clearNextStationScheduleMemo();
    }
    return null;
  }

  const targetMs = nextStation.time.getTime();
  const validUntilMs = Math.min(targetMs, preFajrCapMs);
  const delay = Math.min(Math.max(0, targetMs - nowMs), MAX_TIMEOUT_MS);
  const stationInfo = { id: nextStation.id, time: targetMs };
  if (nextStationAlertTimer !== null && nextStationAlertTargetMs === targetMs) {
    saveNextStationScheduleMemo(memoKey, alertStations, nowMs, validUntilMs, stationInfo);
    return { id: nextStation.id, time: targetMs, delay };
  }
  if (nextStationAlertTimer !== null) {
    nextStationAlertTimer = clearTimer(nextStationAlertTimer);
    clearNextStationScheduleMemo();
  }
  nextStationAlertTargetMs = targetMs;
  nextStationAlertTimer = setTimeout(() => {
    nextStationAlertTimer = null;
    nextStationAlertTargetMs = null;
    clearNextStationScheduleMemo();
    if (typeof coreHooks.tickWorshipClock === "function") coreHooks.tickWorshipClock();
    else runForegroundAlertCycleFromState({ now: new Date(), syncSw: false });
  }, delay);
  saveNextStationScheduleMemo(memoKey, alertStations, nowMs, validUntilMs, stationInfo);
  return { id: nextStation.id, time: targetMs, delay };
}

const MAX_FOREGROUND_NOTIFICATIONS_PER_PASS = 4;

function getForegroundNotifPriorityRank(st) {
  if (!st) return 0;
  if (!st.isPreAlert && !st.isDeedAlert && !st.isHijriOccasion) {
    return 2 + getStationCorePriorityTier(st, { includeObligatoryIftar: true });
  }
  return st.isPreAlert ? 2 : 1;
}

function withAlertClaimLock(fn) {
  if (typeof navigator !== "undefined" && typeof navigator.locks?.request === "function") {
    return navigator.locks.request(ALERT_CLAIM_LOCK_NAME, async () => fn());
  }
  return fn();
}

function checkStationNotifications(now, stations, prebuiltAlertStations = null, { isColdHydration = false, _swCacheHydrated = false } = {}) {
  const effectiveColdHydration = Boolean(isColdHydration || pendingColdHydration);
  pendingColdHydration = false;
  const baseAlertStations = Array.isArray(prebuiltAlertStations)
    ? prebuiltAlertStations
    : buildAlertStations(now, stations);
  const nextFajr = worshipCache.nextBaseTimes?.pt?.fajr;
  const prefsForNext = nextFajr ? getEffectiveAlertPrefs() : null;
  const maxPreMs = (10 + Math.max(0, Number(prefsForNext?.preAlertMinutes) || 0)) * MIN_MS;
  let alertStations = baseAlertStations;
  if (TzDate.isValidDateObj(nextFajr) && nextFajr.getTime() - maxPreMs <= now.getTime() + ALERT_CATCHUP_MS) {
    const nextOnly = collectUpcomingAlertStations(now, prefsForNext, getActiveTimeZone(), baseAlertStations, {
      includeNextDay: true,
      excusedMuted: isExcusedModeActiveForToday(now)
    }).nextDayAlerts;
    if (nextOnly.length) alertStations = [...baseAlertStations, ...nextOnly];
  }
  const needsResumeBarrier = !effectiveColdHydration && (swCacheStale || swResumeHydrationPromise !== null);
  if ((effectiveColdHydration || needsResumeBarrier) && !_swCacheHydrated && typeof caches !== "undefined" && typeof caches.open === "function") {
    const gen = swResumeHydrationGen;
    const barrier = swResumeHydrationPromise || hydrateFiredAlertsFromSwCache(now);
    barrier
      .catch(() => 0)
      .finally(() => {
        if (!effectiveColdHydration && gen !== swResumeHydrationGen) return;
        swCacheStale = false;
        checkStationNotifications(now, stations, alertStations, { isColdHydration: effectiveColdHydration, _swCacheHydrated: true });
      });
    return;
  }
  ensureFiredAlertsLoaded(now);
  const timezone = getActiveTimeZone();
  const keyPrefix = TzDate.getCivilDateKey(now, timezone);
  const validDayKeys = getValidFiredAlertDayKeys(keyPrefix);
  const pendingSilentTags = [];
  const pendingCandidates = [];
  const seenPending = new Set();
  for (const st of alertStations) {
    if (!st || !TzDate.isValidDateObj(st.time)) continue;
    const elapsed = now.getTime() - st.time.getTime();
    if (elapsed < 0 || elapsed > ALERT_CATCHUP_MS) continue;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    if (!validDayKeys.includes(stationDayKey)) validDayKeys.push(stationDayKey);
    const fk = buildAlertStationTag(st, stationDayKey);
    if (state.firedToday[fk] || seenPending.has(fk)) continue;
    if (elapsed < FOREGROUND_PUSH_DEFER_MS && isStationCoveredByActivePush(st)) {
      continue;
    }
    if (effectiveColdHydration && st.isDeedAlert && elapsed > 0) {
      seenPending.add(fk);
      pendingSilentTags.push(fk);
      continue;
    }
    seenPending.add(fk);
    pendingCandidates.push({ st, fk });
  }
  if (!pendingSilentTags.length && !pendingCandidates.length) return;

  return withAlertClaimLock(() => {
    invalidateStorageCacheKey(FIRED_ALERTS_KEY);
    const freshFired = loadFiredAlerts(keyPrefix);
    for (const [k, v] of Object.entries(freshFired)) {
      if (v) state.firedToday[k] = true;
    }

    const silentlyMarkedTags = [];
    for (const fk of pendingSilentTags) {
      if (state.firedToday[fk]) continue;
      state.firedToday[fk] = true;
      silentlyMarkedTags.push(fk);
    }

    const firedMainStations = [];
    const firedPreAlertStations = [];
    const firedTags = [];
    const dueCandidates = [];
    for (const { st, fk } of pendingCandidates) {
      if (state.firedToday[fk]) continue;
      state.firedToday[fk] = true;
      firedTags.push(fk);
      const desc = describeStationAlert(st, { includeCopy: true });
      if (desc.kind === "pre") firedPreAlertStations.push(st);
      else firedMainStations.push(st);
      dueCandidates.push({ st, fk, desc });
    }

    if (!silentlyMarkedTags.length && !firedTags.length) return;

    saveFiredAlerts(state.firedToday, keyPrefix, validDayKeys);
    if (!firedTags.length) return;
    notifyServiceWorkerAlertFired(firedTags, keyPrefix, validDayKeys);

    const showFgNotif = (title, body, tag, data, actions = null) => {
      const isAdhan = data?.alertKind === "adhan";
      return showPrayerNotification(title, {
        icon: "./assets/icons/icon-192.png",
        tag,
        dir: "rtl",
        lang: "ar",
        body,
        ...(isAdhan ? { silent: false, renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 400] } : {}),
        ...(actions ? { actions } : {}),
        data
      });
    };
    const emitIndividualCandidate = ({ fk, desc }) => showFgNotif(desc.title, desc.body, fk, desc.notifData, desc.notifActions);
    if (dueCandidates.length <= MAX_FOREGROUND_NOTIFICATIONS_PER_PASS) {
      for (const candidate of dueCandidates) emitIndividualCandidate(candidate);
    } else {
      const ranked = [...dueCandidates].sort((a, b) =>
        (getForegroundNotifPriorityRank(b.st) - getForegroundNotifPriorityRank(a.st)) ||
        (a.st.time.getTime() - b.st.time.getTime())
      );
      const individual = ranked.slice(0, MAX_FOREGROUND_NOTIFICATIONS_PER_PASS - 1);
      const overflow = ranked.slice(MAX_FOREGROUND_NOTIFICATIONS_PER_PASS - 1);
      for (const candidate of individual) emitIndividualCandidate(candidate);
      const isDeedOnly = overflow.every(c => Boolean(c.st?.isDeedAlert));
      const names = overflow.map(c => (c.st?.name || "").trim()).filter(Boolean);
      const preview = names.slice(0, 2).join("، ");
      const rest = overflow.length - Math.min(names.length, 2);
      const summaryTitle = formatNotificationTitle(isDeedOnly ? "تنبيهات أعمال متعددة" : "تنبيهات متعددة");
      const summaryBody = preview
        ? (rest > 0 ? `لديك ${overflow.length} تنبيهات: ${preview} و${rest} أخرى` : `لديك ${overflow.length} تنبيهات: ${preview}`)
        : `لديك ${overflow.length} تنبيهات`;
      showFgNotif(summaryTitle, summaryBody, `${keyPrefix}-alerts-summary-${Math.floor(now.getTime() / 60000)}`, {
        url: "/",
        stationId: isDeedOnly ? "deeds_summary" : "alerts_summary",
        stationName: summaryTitle,
        isPreAlert: false,
        isOverflowSummary: true,
        count: overflow.length,
        alertKind: isDeedOnly ? "dua" : "prayer"
      });
    }

    const prefs = getEffectiveAlertPrefs();
    const hasMain = firedMainStations.length > 0;
    const { station: targetStation, mode: resolvedMode } = hasMain
      ? pickWinningAlertStation(firedMainStations, prefs, { isPreAlert: false })
      : pickWinningAlertStation(firedPreAlertStations, prefs, { isPreAlert: true });
    if (resolvedMode !== "off") {
      const targetKind = targetStation
        ? resolveAlertKind(targetStation.id, {
            isPreAlert: !hasMain,
            isHijriOccasion: Boolean(targetStation.isHijriOccasion),
            isDeedAlert: Boolean(targetStation.isDeedAlert),
            fastingType: targetStation.fastingType || ""
          })
        : "prayer";
      if (hasMain && targetStation && isAdhanClipMode(resolvedMode)) {
        const stationLabel = targetStation.id === "imsak" && targetStation.fastingType === "obligatory"
          ? "إمساك الصيام الواجب"
          : targetStation.name;
        Promise.resolve(
          playAdhanClip(resolvedMode, {
            fromUserGesture: false,
            stationId: targetStation.id,
            stationName: stationLabel
          })
        ).catch(() => {});
      } else {
        playAlertChime(resolvedMode, {
          fromUserGesture: false,
          stationName: targetStation ? targetStation.name : "",
          alertKind: targetKind
        });
      }
    }
  });
}

function computeNextCivilMidnightMs(now, nowMs, timezone) {
  const tomorrowCivil = TzDate.shiftCivilDate(now, 1, timezone);
  const midnight = TzDate.civilDateToZonedMidnight(tomorrowCivil, timezone);
  if (TzDate.isValidDateObj(midnight)) {
    const ms = midnight.getTime();
    if (ms > nowMs) return ms;
  }
  return nowMs + 60 * 1000;
}

function computeNextForegroundBoundaryMs(now, nowMs, alertStations, timezone) {
  let nextBoundaryMs = computeNextCivilMidnightMs(now, nowMs, timezone);
  if (nextStationScheduleMemo && Number.isFinite(nextStationScheduleMemo.validUntilMs) && nextStationScheduleMemo.validUntilMs > nowMs) {
    nextBoundaryMs = Math.min(nextBoundaryMs, nextStationScheduleMemo.validUntilMs);
  }
  const basePt = getBaseTimes(now, undefined, timezone)?.pt || null;
  for (const d of [basePt?.fajr, basePt?.sunset, basePt?.maghrib]) {
    if (TzDate.isValidDateObj(d)) {
      const ms = d.getTime();
      if (ms > nowMs && ms < nextBoundaryMs) nextBoundaryMs = ms;
    }
  }
  if (Array.isArray(alertStations)) {
    for (let i = 0; i < alertStations.length; i++) {
      const st = alertStations[i];
      if (!st || !TzDate.isValidDateObj(st.time)) continue;
      const t = st.time.getTime();
      if (t > nowMs) {
        if (t < nextBoundaryMs) nextBoundaryMs = t;
      } else {
        const deferEnd = t + FOREGROUND_PUSH_DEFER_MS;
        if (deferEnd > nowMs && deferEnd < nextBoundaryMs && isStationCoveredByActivePush(st)) {
          nextBoundaryMs = deferEnd;
        }
        const catchupEnd = t + ALERT_CATCHUP_MS + 1;
        if (catchupEnd > nowMs && catchupEnd < nextBoundaryMs) nextBoundaryMs = catchupEnd;
      }
    }
  }
  return nextBoundaryMs;
}

function captureForegroundCycleSnapshot(coreStations, excusedSig) {
  return {
    coreStationsRef: coreStations,
    worshipKey: worshipCache.key,
    worshipRevision: worshipCache.revision,
    alertPrefsRef: state.alertPrefs,
    timerFiltersRef: state.timerFilters,
    excusedSig,
    hijriOffset: getHijriOffset(),
    showShuruq: Boolean(state.showShuruq),
    showAsrFadila: Boolean(state.showAsrFadila),
    showIshaOpt: Boolean(state.showIshaOpt),
    coordsRef: state.coords,
    calcSettingsRef: state.calcSettings,
    firedTodayRef: state.firedToday,
    firedDayKey: firedAlertsHydratedDayKey,
    timerId: nextStationAlertTimer,
    timerTargetMs: nextStationAlertTargetMs
  };
}

function isForegroundCycleGuardValid(guard, snap, nowMs, syncSw) {
  if (nowMs >= guard.nextBoundaryMs) return false;
  for (const key of Object.keys(snap)) {
    if (guard[key] !== snap[key]) return false;
  }
  return !syncSw || getNotifPermission() !== "granted" || (guard.swSynced && lastSwScheduleSig !== null);
}

function runForegroundAlertCycle(now, coreStations, { syncSw = false } = {}) {
  if (foregroundHydrationState === "hydrating") {
    return buildAlertStations(now, coreStations);
  }
  const nowMs = TzDate.isValidDateObj(now) ? now.getTime() : NaN;
  const excusedSig = Number.isFinite(nowMs) ? buildExcusedStateSignature(now) : "";
  const guard = foregroundCycleGuard;
  if (guard && Number.isFinite(nowMs)) {
    if (nowMs < guard.lastNowMs) {
      foregroundCycleGuard = null;
    } else if (isForegroundCycleGuardValid(guard, captureForegroundCycleSnapshot(coreStations, excusedSig), nowMs, syncSw)) {
      guard.lastNowMs = nowMs;
      return guard.alertStations;
    }
  }

  if (foregroundHydrationState === "idle") {
    if (typeof caches !== "undefined" && typeof caches.open === "function") {
      foregroundHydrationState = "hydrating";
      foregroundCycleGuard = null;
      const gen = foregroundHydrationGen;
      const coldAlertStations = buildAlertStations(now, coreStations);
      if (syncSw) {
        syncScheduleToServiceWorker(now, coreStations, false, coldAlertStations);
      }
      hydrateFiredAlertsFromSwCache(now)
        .catch(() => 0)
        .finally(() => {
          if (gen !== foregroundHydrationGen) return;
          foregroundHydrationState = "done";
          swCacheStale = false;
          checkStationNotifications(now, coreStations, coldAlertStations, { isColdHydration: true, _swCacheHydrated: true });
          scheduleNextStationAlert(now, coreStations, coldAlertStations);
        });
      return coldAlertStations;
    }
    foregroundHydrationState = "done";
    pendingColdHydration = true;
  }
  if ((swCacheStale || swResumeHydrationPromise !== null) && typeof caches !== "undefined" && typeof caches.open === "function") {
    foregroundCycleGuard = null;
    const resumeAlertStations = buildAlertStations(now, coreStations);
    pendingResumeCycle = { now, coreStations, alertStations: resumeAlertStations, syncSw };
    if (!swResumeHydrationPromise) {
      startResumeSwCacheHydration(now);
    }
    return resumeAlertStations;
  }
  const alertStations = buildAlertStations(now, coreStations);
  checkStationNotifications(now, coreStations, alertStations);
  scheduleNextStationAlert(now, coreStations, alertStations);
  let swSynced = false;
  if (syncSw) {
    swSynced = syncScheduleToServiceWorker(now, coreStations, false, alertStations) !== null;
  }
  if (Number.isFinite(nowMs)) {
    const timezone = getActiveTimeZone();
    foregroundCycleGuard = {
      ...captureForegroundCycleSnapshot(coreStations, excusedSig),
      lastNowMs: nowMs,
      nextBoundaryMs: computeNextForegroundBoundaryMs(now, nowMs, alertStations, timezone),
      swSynced,
      alertStations
    };
  }
  return alertStations;
}

// --- Background Web Push Subscription & FCM Topic Sync (same-origin `/api/push/*`) ---
const PUSH_CONFIG_ENDPOINT = "/api/push/config";
const PUSH_SUBSCRIBE_ENDPOINT = "/api/push/subscribe";
const PUSH_UNSUBSCRIBE_ENDPOINT = "/api/push/unsubscribe";

// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Safari/iOS and Firefox.
const defaultFetch = (...args) => globalThis.fetch(...args);

const MAX_SERIALIZED_SYNC_PASSES = 3;
const PUSH_RESYNC_TTL_MS = 7 * 24 * 60 * 60 * 1000;

let sessionConfigPromise = null;
let sessionConfigResult = null;
let inflightSyncPromise = null;
let pendingSyncRequest = null;
let syncEpoch = 0;
let lastPostedPushContextJson = null;

function resetPushClientSessionCache() {
  sessionConfigPromise = null;
  sessionConfigResult = null;
  inflightSyncPromise = null;
  pendingSyncRequest = null;
  syncEpoch = 0;
  lastPostedPushContextJson = null;
}

function isWebPushSupported() {
  return Boolean(
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    typeof fetch === "function"
  );
}

function urlBase64ToUint8Array(base64String) {
  const clean = String(base64String || "").trim();
  const padding = "=".repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function syncPushContextToServiceWorker(context) {
  if (!context || typeof context !== "object") return;
  let serialized = null;
  try {
    serialized = JSON.stringify(context);
  } catch {}
  if (serialized !== null && serialized === lastPostedPushContextJson) return;
  lastPostedPushContextJson = serialized;
  postMessageToServiceWorker({ type: "SYNC_PUSH_CONTEXT", context });
}

function clearPushContextInServiceWorker() {
  lastPostedPushContextJson = null;
  postMessageToServiceWorker({ type: "CLEAR_PUSH_CONTEXT" });
}

function buildPushSyncSignatureFromInputs({
  coords,
  timezone,
  calcSettings,
  prefs,
  hijriOffset = getHijriOffset(),
  excusedMuted = isExcusedPause(),
  fastRecommended = Boolean(normalizeTimerFilters(state.timerFilters).fastRecommended),
  showAsrFadila = Boolean(state.showAsrFadila),
  showIshaOpt = Boolean(state.showIshaOpt)
} = {}) {
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  const qLat = Number.isFinite(lat) ? (Math.round(lat * 10) / 10).toFixed(1) : "";
  const qLng = Number.isFinite(lng) ? (Math.round(lng * 10) / 10).toFixed(1) : "";
  const calcKey = serializeNormalizedCalcSettingsKey(normalizeCalcSettings(calcSettings));
  const p = normalizeAlertPrefs(prefs);
  const hOffset = normalizeHijriOffset(hijriOffset);
  const stationBits = PUSH_STATIONS.map(st => (p[st.prefKey] ? "1" : "0")).join("");
  return `${PUSH_SYNC_SIG_PREFIX}${qLat},${qLng}|${timezone}|${calcKey}|h${hOffset}|ex${excusedMuted ? 1 : 0}|fr${fastRecommended ? 1 : 0}|af${showAsrFadila ? 1 : 0}|io${showIshaOpt ? 1 : 0}|${p.enabled !== false ? 1 : 0}|${p.preAlertMinutes}|${stationBits}`;
}

function buildPushSyncSignature(
  coords,
  timezone,
  calcSettings,
  prefs,
  hijriOffset,
  excusedMuted,
  fastRecommended,
  showAsrFadila,
  showIshaOpt
) {
  return buildPushSyncSignatureFromInputs({
    coords,
    timezone,
    calcSettings,
    prefs,
    hijriOffset,
    excusedMuted,
    fastRecommended,
    showAsrFadila,
    showIshaOpt
  });
}

function readLivePushSyncInputs(prefs = getEffectiveAlertPrefs()) {
  const coords = state.coords;
  if (!coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng))) return null;
  return {
    coords,
    timezone: getActiveTimeZone(),
    calcSettings: normalizeCalcSettings(state.calcSettings),
    prefs,
    hijriOffset: getHijriOffset(),
    excusedMuted: isExcusedPause(),
    fastRecommended: Boolean(normalizeTimerFilters(state.timerFilters).fastRecommended),
    showAsrFadila: Boolean(state.showAsrFadila),
    showIshaOpt: Boolean(state.showIshaOpt),
    cityLabel: state.location?.cityAr || state.location?.countryAr || ""
  };
}

function buildLivePushSyncSignature(prefs = getEffectiveAlertPrefs()) {
  const inputs = readLivePushSyncInputs(prefs);
  return inputs ? buildPushSyncSignatureFromInputs(inputs) : "";
}

function buildPushSwContext(scheduleCtx, { vapidPublicKey = "", bucketId = "", bucketProof = "", topics = [], endpoint = "", fcmToken = "", sig = "", updatedAt = 0 }) {
  return {
    ...scheduleCtx,
    vapidPublicKey,
    bucketId,
    ...(bucketProof ? { bucketProof } : {}),
    topics,
    endpoint,
    fcmToken,
    sig,
    updatedAt
  };
}

function reconcileRotatedPushSubscription(msg) {
  const accepted = reconcileRotatedWebPushState(msg, {
    onAccepted: () => { lastPostedPushContextJson = null; },
    resolveSig: m => {
      const liveSig = buildLivePushSyncSignature();
      return (liveSig && typeof m.sig === "string" && m.sig === liveSig) ? liveSig : "";
    }
  });
  if (accepted && msg?.syncComplete === false) {
    syncWebPushSubscription({ force: false }).catch(() => {});
  }
  return accepted;
}

async function fetchPushConfig({ force = false, fetchImpl = defaultFetch } = {}) {
  if (!force && sessionConfigResult) return sessionConfigResult;
  if (!force && sessionConfigPromise) return sessionConfigPromise;
  if (typeof fetchImpl !== "function" || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return { configured: false, vapidPublicKey: null };
  }

  const req = (async () => {
    try {
      const res = await fetchImpl(PUSH_CONFIG_ENDPOINT, {
        method: "GET",
        credentials: "same-origin",
        cache: force ? "no-store" : "default",
        headers: { accept: "application/json" }
      });
      if (!res || !res.ok) {
        return res?.status === 503
          ? { configured: false, vapidPublicKey: null, reason: "unconfigured" }
          : { configured: false, vapidPublicKey: null };
      }
      const ct = res.headers?.get?.("content-type") || "";
      if (ct && !ct.includes("application/json")) {
        return { configured: false, vapidPublicKey: null };
      }
      const data = await res.json();
      const configured = Boolean(data?.configured && typeof data.vapidPublicKey === "string" && data.vapidPublicKey.trim());
      return {
        configured,
        vapidPublicKey: configured ? data.vapidPublicKey.trim() : null
      };
    } catch {
      return { configured: false, vapidPublicKey: null };
    }
  })();

  sessionConfigPromise = req;
  const result = await req;
  sessionConfigResult = result;
  sessionConfigPromise = null;
  return result;
}

async function ensureBrowserPushSubscription(vapidPublicKey, { forceRotate = false, reg = null, existingSub = undefined } = {}) {
  const resolvedReg = reg || await navigator.serviceWorker.ready;
  if (!resolvedReg?.pushManager) return { subscription: null, rotated: false };
  const expectedKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = existingSub !== undefined ? existingSub : await resolvedReg.pushManager.getSubscription();
  let rotated = false;
  if (sub) {
    let keyMismatch = forceRotate;
    if (!keyMismatch && sub.options?.applicationServerKey) {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, expectedKey)) keyMismatch = true;
    }
    if (keyMismatch) {
      if (typeof sub.unsubscribe === "function") {
        await sub.unsubscribe().catch(() => {});
      }
      sub = null;
      rotated = true;
    }
  }
  if (!sub) {
    sub = await resolvedReg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey
    });
  }
  return { subscription: sub ? sub.toJSON() : null, rotated };
}

async function postPushUnsubscribe(fetchImpl, { fcmToken, topics = [], bucketId = "", bucketProof = "" }) {
  if (!fcmToken || typeof fetchImpl !== "function") return;
  try {
    await fetchImpl(PUSH_UNSUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fcmToken,
        topics,
        bucketId,
        ...(bucketProof ? { bucketProof } : {})
      })
    });
  } catch {}
}

async function abortIfPushSyncDisabled(fetchImpl, startEpoch, livePrefs, unsubPayload) {
  if (syncEpoch === startEpoch && livePrefs.enabled !== false) return null;
  await postPushUnsubscribe(fetchImpl, unsubPayload);
  clearPushContextInServiceWorker();
  return { ok: false, configured: true, active: false, reason: "disabled" };
}

async function runSinglePushSyncPass({
  force = false,
  fetchImpl = defaultFetch,
  _retryOn410 = true,
  _forceRotate = false,
  _isContinuation = false,
  _continuationRemoveTopics = [],
  _continuationBestEffortRemoveTopics = [],
  _previousFcmToken = ""
} = {}) {
  const filterNonEmptyStrings = arr => (Array.isArray(arr) ? arr.filter(t => typeof t === "string" && t) : []);
  const pushSyncFailure = (reason, { configured = true, active = false, ...extra } = {}) => ({
    ok: false,
    configured,
    active,
    reason,
    ...extra
  });

  if (!isWebPushSupported()) return pushSyncFailure("unsupported", { configured: false });
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const hasToken = Boolean(getStoredWebPushState()?.fcmToken);
    return pushSyncFailure("offline", { configured: hasToken, active: hasToken });
  }

  const prefs = getEffectiveAlertPrefs();
  if (prefs.enabled === false || getNotifPermission(force) !== "granted") {
    return pushSyncFailure("disabled", { configured: Boolean(sessionConfigResult?.configured) });
  }

  const liveInputs = readLivePushSyncInputs(prefs);
  if (!liveInputs) {
    return pushSyncFailure("no-coords", { configured: Boolean(sessionConfigResult?.configured) });
  }

  const { coords, timezone, calcSettings, hijriOffset, excusedMuted, fastRecommended, showAsrFadila, showIshaOpt, cityLabel } = liveInputs;
  const sig = buildPushSyncSignatureFromInputs(liveInputs);
  const stored = getStoredWebPushState();
  const storedBucket = { bucketId: stored?.bucketId || "", bucketProof: stored?.bucketProof || "" };
  const isStaleSync = !stored?.updatedAt || (Date.now() - stored.updatedAt) > PUSH_RESYNC_TTL_MS;
  const isOutdatedSigSchema = Boolean(
    stored?.fcmToken && (typeof stored.sig !== "string" || !stored.sig.startsWith(PUSH_SYNC_SIG_PREFIX))
  );
  const missingStoredEndpoint = Boolean(stored?.fcmToken && !stored.endpoint);
  const shouldPrefetchConfig = Boolean(!stored?.fcmToken || force || (!_isContinuation && (isStaleSync || isOutdatedSigSchema)) || missingStoredEndpoint);
  const prefetchedConfigPromise = shouldPrefetchConfig ? fetchPushConfig({ force, fetchImpl }) : null;

  let swReg = null;
  let swLookupSucceeded = false;
  let browserSub = null;
  let browserEndpoint = "";
  try {
    swReg = await navigator.serviceWorker.ready;
    browserSub = await swReg?.pushManager?.getSubscription?.();
    swLookupSucceeded = true;
    browserEndpoint = (typeof browserSub?.endpoint === "string" && browserSub.endpoint)
      ? browserSub.endpoint
      : (typeof browserSub?.toJSON === "function" ? (browserSub.toJSON()?.endpoint || "") : "");
  } catch {}

  const missingBrowserSub = !browserSub || !browserEndpoint;
  const endpointChanged = Boolean(stored?.endpoint && browserEndpoint && stored.endpoint !== browserEndpoint);
  const needsSubRecovery = missingBrowserSub || missingStoredEndpoint || endpointChanged;

  const scheduleCtx = {
    coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
    timezone,
    cityLabel,
    hijriOffset,
    calcSettings,
    alertPrefs: prefs,
    excusedMuted,
    fastRecommended,
    showAsrFadila,
    showIshaOpt
  };
  const syncStateToSw = stateFields => syncPushContextToServiceWorker(buildPushSwContext(scheduleCtx, stateFields));

  if (!force && !isStaleSync && !isOutdatedSigSchema && !needsSubRecovery && stored?.fcmToken && stored.sig === sig && stored.topics.length > 0) {
    syncStateToSw(stored);
    return {
      ok: true,
      configured: true,
      active: true,
      cached: true,
      bucketId: stored.bucketId,
      topics: stored.topics
    };
  }

  const startEpoch = syncEpoch;
  let subscriptionJson = null;
  let rotated = Boolean(_forceRotate || missingBrowserSub || endpointChanged);
  let resolvedVapidKey = stored?.vapidPublicKey || "";
  const getResolvedEndpoint = () => subscriptionJson?.endpoint || browserEndpoint || stored?.endpoint || "";
  const persistWebPushState = fields => {
    const record = buildWebPushStateRecord({
      vapidPublicKey: resolvedVapidKey,
      endpoint: getResolvedEndpoint(),
      sig: "",
      updatedAt: 0,
      ...storedBucket,
      ...fields
    });
    saveStoredWebPushState(record);
    return record;
  };

  if (!stored?.fcmToken || force || (!_isContinuation && (isStaleSync || isOutdatedSigSchema)) || needsSubRecovery) {
    const config = await (prefetchedConfigPromise || fetchPushConfig({ force, fetchImpl }));
    if (!config.configured || !config.vapidPublicKey) {
      return pushSyncFailure("unconfigured", { configured: false });
    }
    resolvedVapidKey = config.vapidPublicKey;
    const vapidRotated = Boolean(force && stored?.vapidPublicKey && stored.vapidPublicKey !== resolvedVapidKey);
    const missingTokenWithExistingSub = Boolean(!stored?.fcmToken && browserSub);
    try {
      const subRes = await ensureBrowserPushSubscription(resolvedVapidKey, {
        forceRotate: vapidRotated || _forceRotate || missingTokenWithExistingSub,
        reg: swReg,
        existingSub: swLookupSucceeded ? browserSub : undefined
      });
      subscriptionJson = subRes.subscription;
      rotated = rotated || subRes.rotated || vapidRotated;
    } catch {
      return pushSyncFailure("subscribe-failed");
    }
    if (!subscriptionJson && (!stored?.fcmToken || rotated)) {
      return pushSyncFailure("no-subscription");
    }
    if (syncEpoch !== startEpoch || getEffectiveAlertPrefs().enabled === false) {
      return pushSyncFailure("disabled");
    }
  }

  const useFreshRegistration = Boolean(rotated || !stored?.fcmToken);
  const effectivePreviousFcmToken = (typeof _previousFcmToken === "string" && _previousFcmToken)
    || (useFreshRegistration && stored?.fcmToken ? stored.fcmToken : "");
  const shouldForceTopicSync = Boolean(
    useFreshRegistration ||
    (!_isContinuation && (force || isStaleSync || isOutdatedSigSchema || needsSubRecovery))
  );
  const isRoutineWeeklyRefresh = Boolean(
    !useFreshRegistration && !_isContinuation && isStaleSync && !force && !isOutdatedSigSchema && !needsSubRecovery
  );
  const shouldSweepStaleTopics = Boolean(!useFreshRegistration && shouldForceTopicSync && !isRoutineWeeklyRefresh);
  const continuationRemoves = filterNonEmptyStrings(_continuationRemoveTopics);
  const continuationBestEffortRemoves = filterNonEmptyStrings(_continuationBestEffortRemoveTopics);
  const previousTopicsToSend = useFreshRegistration
    ? []
    : Array.from(new Set([...(stored?.topics || []), ...continuationRemoves]));

  try {
    const res = await fetchImpl(PUSH_SUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        subscription: subscriptionJson,
        fcmToken: useFreshRegistration ? undefined : stored.fcmToken,
        ...(effectivePreviousFcmToken ? { previousFcmToken: effectivePreviousFcmToken } : {}),
        previousBucketId: stored?.bucketId || undefined,
        previousBucketProof: stored?.bucketProof || undefined,
        previousTopics: previousTopicsToSend,
        ...(shouldForceTopicSync ? { forceTopicSync: true, sweepStaleTopics: shouldSweepStaleTopics } : {}),
        ...(continuationBestEffortRemoves.length ? { bestEffortRemoveTopics: continuationBestEffortRemoves } : {}),
        ...scheduleCtx
      })
    });
    if (res?.status === 503) return pushSyncFailure("unconfigured", { configured: false });
    if (res?.status === 410) {
      if (_retryOn410) {
        const priorToken = effectivePreviousFcmToken || stored?.fcmToken || "";
        saveStoredWebPushState(stored ? { ...stored, fcmToken: "", endpoint: "", sig: "" } : null);
        return runSinglePushSyncPass({ force: true, fetchImpl, _retryOn410: false, _forceRotate: true, _previousFcmToken: priorToken });
      }
      return pushSyncFailure("token-invalid");
    }
    if (!res || !res.ok) {
      const errData = res ? await res.json().catch(() => null) : null;
      if (errData && Array.isArray(errData.appliedTopics)) {
        const partialToken = (typeof errData.fcmToken === "string" && errData.fcmToken) || (useFreshRegistration ? "" : (stored?.fcmToken || ""));
        persistWebPushState({ fcmToken: partialToken, topics: errData.appliedTopics });
      }
      return pushSyncFailure("api-error", { active: Boolean(stored?.fcmToken) });
    }
    const data = await res.json();
    if (data?.configured === false) return pushSyncFailure("unconfigured", { configured: false });
    if (!data?.ok || !data.fcmToken) {
      return pushSyncFailure("invalid-response", { active: Boolean(stored?.fcmToken) });
    }

    const livePrefs = getEffectiveAlertPrefs();

    if (data.syncComplete === false) {
      const appliedTopics = filterNonEmptyStrings(data.appliedTopics);
      const pendingRemoveTopics = filterNonEmptyStrings(data.pendingRemoveTopics);
      const pendingBestEffortRemoveTopics = filterNonEmptyStrings(data.pendingBestEffortRemoveTopics);

      const aborted = await abortIfPushSyncDisabled(fetchImpl, startEpoch, livePrefs, {
        fcmToken: data.fcmToken,
        topics: Array.from(new Set([...appliedTopics, ...pendingRemoveTopics])),
        ...storedBucket
      });
      if (aborted) return aborted;

      persistWebPushState({ fcmToken: data.fcmToken, topics: appliedTopics });
      const preservedPrevToken = effectivePreviousFcmToken
        || (stored?.fcmToken && stored.fcmToken !== data.fcmToken ? stored.fcmToken : "");
      return pushSyncFailure("sync-incomplete", {
        active: appliedTopics.length > 0,
        bucketId: storedBucket.bucketId,
        topics: appliedTopics,
        __needsFollowUp: true,
        __continuationRemoveTopics: pendingRemoveTopics,
        __continuationBestEffortRemoveTopics: pendingBestEffortRemoveTopics,
        __continuationPreviousFcmToken: preservedPrevToken
      });
    }

    const liveTopics = Array.isArray(data.topics) ? data.topics : [];
    const liveBucketId = data.bucketId || "";
    const resolvedBucketProof = typeof data.bucketProof === "string" && data.bucketProof ? data.bucketProof : "";

    const aborted = await abortIfPushSyncDisabled(fetchImpl, startEpoch, livePrefs, {
      fcmToken: data.fcmToken,
      topics: liveTopics,
      bucketId: liveBucketId,
      bucketProof: resolvedBucketProof || storedBucket.bucketProof
    });
    if (aborted) return aborted;

    const liveSig = buildLivePushSyncSignature(livePrefs);
    const sigChanged = liveSig !== sig;

    const nextState = persistWebPushState({
      fcmToken: data.fcmToken,
      bucketId: liveBucketId,
      bucketProof: resolvedBucketProof,
      topics: liveTopics,
      sig: sigChanged ? "" : sig,
      updatedAt: Date.now()
    });
    syncStateToSw(nextState);
    return {
      ok: true,
      configured: true,
      active: nextState.topics.length > 0,
      bucketId: nextState.bucketId,
      topics: nextState.topics,
      ...(sigChanged ? { __needsFollowUp: true } : {})
    };
  } catch {
    return pushSyncFailure("network-error", { active: Boolean(stored?.fcmToken) });
  }
}

function stripContinuationMeta(obj) {
  if (!obj || typeof obj !== "object") return;
  delete obj.__needsFollowUp;
  delete obj.__continuationRemoveTopics;
  delete obj.__continuationBestEffortRemoveTopics;
  delete obj.__continuationPreviousFcmToken;
}

async function syncWebPushSubscription({ force = false, fetchImpl = defaultFetch } = {}) {
  if (inflightSyncPromise) {
    pendingSyncRequest = {
      force: Boolean(pendingSyncRequest?.force || force),
      fetchImpl: fetchImpl || pendingSyncRequest?.fetchImpl || defaultFetch
    };
    return inflightSyncPromise;
  }

  const task = (async () => {
    let nextReq = { force: Boolean(force), fetchImpl };
    let lastResult = null;
    for (let pass = 0; pass < MAX_SERIALIZED_SYNC_PASSES; pass++) {
      pendingSyncRequest = null;
      const res = await runSinglePushSyncPass(nextReq);
      lastResult = res;
      const queued = pendingSyncRequest;
      pendingSyncRequest = null;
      if (res?.__needsFollowUp) {
        const isContinuation = res.reason === "sync-incomplete";
        const continuationRemoveTopics = Array.isArray(res.__continuationRemoveTopics)
          ? res.__continuationRemoveTopics
          : [];
        const continuationBestEffortRemoveTopics = Array.isArray(res.__continuationBestEffortRemoveTopics)
          ? res.__continuationBestEffortRemoveTopics
          : [];
        const continuationPreviousFcmToken = typeof res.__continuationPreviousFcmToken === "string"
          ? res.__continuationPreviousFcmToken
          : "";
        stripContinuationMeta(res);
        nextReq = {
          force: Boolean(queued?.force),
          fetchImpl: queued?.fetchImpl || nextReq.fetchImpl,
          _isContinuation: isContinuation && !queued?.force,
          _continuationRemoveTopics: isContinuation ? continuationRemoveTopics : [],
          _continuationBestEffortRemoveTopics: isContinuation ? continuationBestEffortRemoveTopics : [],
          _previousFcmToken: isContinuation ? continuationPreviousFcmToken : ""
        };
        continue;
      }
      if (queued) {
        nextReq = queued;
        continue;
      }
      break;
    }
    stripContinuationMeta(lastResult);
    return lastResult;
  })();

  inflightSyncPromise = task;
  try {
    return await task;
  } finally {
    if (inflightSyncPromise === task) inflightSyncPromise = null;
  }
}

async function unsubscribeWebPush({ fetchImpl = defaultFetch } = {}) {
  syncEpoch++;
  pendingSyncRequest = null;
  const stored = getStoredWebPushState();
  saveStoredWebPushState(null);
  clearPushContextInServiceWorker();

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription?.();
      if (sub) await sub.unsubscribe().catch(() => {});
    } catch {}
  }

  if (!stored?.fcmToken || typeof fetchImpl !== "function") {
    return { ok: true };
  }

  await postPushUnsubscribe(fetchImpl, {
    fcmToken: stored.fcmToken,
    topics: stored.topics,
    bucketId: stored.bucketId,
    bucketProof: stored.bucketProof || ""
  });
  return { ok: true };
}

Object.assign(lazyHooks, {
  checkStationNotifications,
  scheduleNextStationAlert,
  syncScheduleToServiceWorker,
  runForegroundAlertCycle,
  runForegroundAlertCycleFromState,
  onForegroundLifecycle,
  mergeFiredAlertTags,
  rehydrateFiredAlertsFromStorage,
  reconcileRotatedPushSubscription
});

export {
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  scheduleNextStationAlert,
  checkStationNotifications,
  getAlertSpecialStations,
  buildAlertStations,
  collectAlertStationsFromList,
  buildHijriOccasionAlertsForDate,
  buildExcusedWindows,
  buildSwSchedulePayload,
  syncScheduleToServiceWorker,
  syncAlertScheduleFromState,
  runForegroundAlertCycle,
  runForegroundAlertCycleFromState,
  saveFiredAlerts,
  rehydrateFiredAlertsFromStorage,
  mergeFiredAlertTags,
  hydrateFiredAlertsFromSwCache,
  onForegroundLifecycle,
  handleForegroundVisibilityChange,
  resetForegroundHydrationState,
  resetPushClientSessionCache,
  PUSH_SYNC_SCHEMA_VERSION,
  buildPushSyncSignature,
  reconcileRotatedPushSubscription,
  urlBase64ToUint8Array,
  fetchPushConfig,
  syncWebPushSubscription,
  unsubscribeWebPush
};
