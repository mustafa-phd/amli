// Lazy ES module: shared background prayer alert schedule sync (loaded on demand from non-times pages).
import TzDate from "./state.js";
import { state, coreHooks, lazyHooks, HIJRI_MONTHS, FIRED_ALERTS_KEY, ALERT_CATCHUP_MS, invalidateStorageCacheKey, readLocalStorageJson, writeLocalStorageJson, normalizeAlertPrefs, normalizeCalcSettings, serializeNormalizedCalcSettingsKey, normalizeTimerFilters, normalizeHijriOffset, MAX_TIMEOUT_MS, clearTimer, HIJRI_OCCASION_TITLE, MAJOR_HIJRI_OCCASION_MAP, buildHijriOccasionFocusUrl, PUSH_STATIONS, getDeedSlotKey, resolveTimedDeedPhaseMatch, resolveTimedDeedFireTimesForItem, resolveTimedDeedInstancesForDay, PUSH_STATE_STORAGE_KEY, getStoredWebPushState, DIRECT_ALERT_PREF_MAP, buildStationNotificationCopy, isAdhanClipMode, resolveAlertKind, resolveStationSoundMode } from "./state.js";
import { isExcusedPauseActiveCached } from "./ui-helpers.js";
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
import WorshipSchedule, { worshipCache, getBaseTimes, getCachedBaseTimes, isWorshipCacheValid, buildWorshipStations } from "./worship-engine.js";

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * MIN_MS;
const SW_ALERT_SCHEDULE_CACHE = "amli-alerts-v2";
const SW_ALERT_FIRED_KEY = "./__prayer_fired__.json";

const EXTRA_ALERT_STATION_IDS = new Set([
  "nafila_fajr", "nafila_dhuhr", "nafila_asr",
  "nafila_maghrib", "ghufayla", "watira"
]);

const NOCTURNAL_ALERT_STATION_IDS = new Set([
  "maghrib", "nafila_maghrib", "ghufayla", "isha", "watira",
  "midnight", "layl", "sahar", "eve_deeds"
]);

const MORNING_ALERT_STATION_IDS = new Set([
  "subh", "imsak", "nafila_fajr", "morning_deeds"
]);

const OBLIGATORY_EXCUSED_MUTE_IDS = new Set([
  "subh", "dhuhr", "asr", "maghrib", "isha", "imsak", "iftar"
]);

const getHijriOffset = () => (Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0);
const isExcusedPause = () => Boolean(state.excusedPauseActive || isExcusedPauseActiveCached());

function isWorshipDayKeyExcused(dayKey) {
  if (!dayKey) return false;
  if (typeof coreHooks.isWorshipDayExcused === "function") {
    return Boolean(coreHooks.isWorshipDayExcused(state.worshipHistory, dayKey));
  }
  return state.worshipHistory?.[dayKey]?.excused === true;
}

function isExcusedModeActiveForToday(now) {
  if (isExcusedPause()) return true;
  const todayKey = typeof coreHooks.getIslamicDayKey === "function"
    ? coreHooks.getIslamicDayKey(now)
    : (state.hijri && coreHooks.getHijriDateKey?.(state.hijri)) || "";
  return isWorshipDayKeyExcused(todayKey);
}

function resolveAlertStationIslamicDayKey(st, fallbackNow = null) {
  if (!st || typeof st !== "object") return "";
  let refTime = (st.isPreAlert && TzDate.isValidDateObj(st.targetTime)) ? st.targetTime : st.time;
  if (!TzDate.isValidDateObj(refTime)) refTime = fallbackNow;
  if (!TzDate.isValidDateObj(refTime)) {
    return (state.hijri && coreHooks.getHijriDateKey?.(state.hijri)) || "";
  }
  if (isNocturnalAlertStation(st) && TzDate.isValidDateObj(st.nightStart) && refTime < st.nightStart) {
    refTime = st.nightStart;
  }
  if (typeof coreHooks.getIslamicDayKey === "function") {
    return coreHooks.getIslamicDayKey(refTime) || "";
  }
  return (state.hijri && coreHooks.getHijriDateKey?.(state.hijri)) || "";
}

function isAlertStationExcusedMuted(st, fallbackNow = null) {
  const baseId = getBaseAlertStationId(st);
  if (!baseId || !OBLIGATORY_EXCUSED_MUTE_IDS.has(baseId)) return false;
  if (isExcusedPause()) return true;
  return isWorshipDayKeyExcused(resolveAlertStationIslamicDayKey(st, fallbackNow));
}

function buildExcusedStateSignature(now) {
  const pause = isExcusedPause() ? 1 : 0;
  const baseKey = typeof coreHooks.getIslamicDayKey === "function"
    ? (coreHooks.getIslamicDayKey(now) || "")
    : ((state.hijri && coreHooks.getHijriDateKey?.(state.hijri)) || "");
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
  const hijriOffset = getHijriOffset();
  const baseDayHijri = computeAutoHijriDate(targetDate, 0, tz);
  if (!baseDayHijri) return [];
  const dayHijri = hijriOffset ? addHijriDays(baseDayHijri, hijriOffset) : baseDayHijri;
  const nextNightHijri = addHijriDays(dayHijri, 1);
  const out = [];

  const pushOccasion = (occ, hDate, fireTime, isEve) => {
    if (!TzDate.isValidDateObj(fireTime)) return;
    const monthName = HIJRI_MONTHS[(hDate.month || 1) - 1] || "";
    const dateLabel = `${hDate.day} ${monthName}`.trim();
    const occasionKey = `${occ.month}-${occ.day}`;
    const occasionPhase = occ.phase || (isEve ? "eve" : "day");
    out.push({
      id: `hijri_occ_${occ.month}_${occ.day}`,
      isHijriOccasion: true,
      occasionKey,
      occasionPhase,
      name: occ.name,
      title: HIJRI_OCCASION_TITLE,
      body: `${occ.name} (${dateLabel}) — اضغط لاستعراض الأعمال المستحبة`,
      url: buildHijriOccasionFocusUrl(occasionKey, occasionPhase),
      time: fireTime,
      dayAnchor: targetDate,
      ...(isEve && TzDate.isValidDateObj(pt.maghrib) ? { nightStart: pt.maghrib } : {})
    });
  };

  const dayOcc = MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") {
    const anchor = TzDate.isValidDateObj(pt.sunrise)
      ? new Date(pt.sunrise.getTime() + 30 * MIN_MS)
      : (TzDate.isValidDateObj(pt.fajr) ? new Date(pt.fajr.getTime() + HOUR_MS) : null);
    pushOccasion(dayOcc, dayHijri, anchor, false);
  }

  const eveOcc = MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  if (eveOcc && eveOcc.phase === "eve" && TzDate.isValidDateObj(pt.maghrib)) {
    pushOccasion(eveOcc, nextNightHijri, new Date(pt.maghrib.getTime() + 15 * MIN_MS), true);
  }

  return out;
}

function buildCarriedOverEveHijriOccasionAlerts(now, prefs, tz) {
  if (!prefs || prefs.enabled === false || prefs.hijriOccasions !== true) return [];
  if (!TzDate.isValidDateObj(now)) return [];
  const prevDate = TzDate.shiftCalendarDate(now, -1, tz);
  if (!TzDate.isValidDateObj(prevDate)) return [];
  const basePrevDayHijri = computeAutoHijriDate(prevDate, 0, tz);
  if (!basePrevDayHijri) return [];
  const hijriOffset = getHijriOffset();
  const prevDayHijri = hijriOffset ? addHijriDays(basePrevDayHijri, hijriOffset) : basePrevDayHijri;
  const prevEveHijri = addHijriDays(prevDayHijri, 1);
  const eveOcc = MAJOR_HIJRI_OCCASION_MAP.get(`${prevEveHijri.month}-${prevEveHijri.day}`);
  if (!eveOcc || eveOcc.phase !== "eve") return [];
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

function makeDeedAlertStation(rawId, title, fireTime, { triggerKey = "", multiTrigger = false, isNight = false, dayAnchor = null, nightStart = null } = {}) {
  const slotKey = getDeedSlotKey(fireTime);
  if (!rawId || !title || !slotKey) return null;
  const id = multiTrigger ? `deed_${rawId}_${triggerKey || slotKey}` : `deed_${rawId}`;
  return {
    id,
    deedId: rawId,
    slotKey,
    name: title,
    time: fireTime,
    alertKind: "dua",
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
  return `${prefs.enabled !== false ? 1 : 0}|${Number(prefs.preAlertMinutes) || 0}|${prefs.fajr ? 1 : 0}${prefs.shuruq ? 1 : 0}${prefs.dhuhr ? 1 : 0}${prefs.asr ? 1 : 0}${prefs.maghrib ? 1 : 0}${prefs.isha ? 1 : 0}${prefs.imsak ? 1 : 0}${prefs.iftar ? 1 : 0}${prefs.midnight ? 1 : 0}${prefs.nightPrayer ? 1 : 0}${prefs.extraStations ? 1 : 0}${prefs.hijriOccasions ? 1 : 0}|${fastFilterSig()}`;
}

function collectAlertStationsFromList(
  stations,
  specials,
  prefs,
  { excusedMuted = false, isStationExcused = null, baseTimes = null, civilDow = null, dayHijri = null, nextNightHijri = null, dayMonthLen = null, nightMonthLen = null } = {}
) {
  const checkExcused = st => {
    const baseId = getBaseAlertStationId(st);
    if (!baseId || !OBLIGATORY_EXCUSED_MUTE_IDS.has(baseId)) return false;
    if (typeof isStationExcused === "function") return Boolean(isStationExcused(st));
    return Boolean(excusedMuted);
  };
  const byId = new Map();
  let resolvedBaseTimes = baseTimes;
  let resolvedDayHijri = dayHijri;
  let resolvedNextNightHijri = nextNightHijri;
  let resolvedDayMLen = dayMonthLen;
  let resolvedNightMLen = nightMonthLen;
  for (const st of stations || []) {
    if (!st || !st.id || !TzDate.isValidDateObj(st.time)) continue;
    if (st.isDeedAlert) {
      if (prefs.extraStations && !byId.has(st.id)) byId.set(st.id, st);
      continue;
    }
    if (st.isCore === false && st.rawItem?.id) {
      if (!prefs.extraStations) continue;
      const rawItem = st.rawItem;
      const rawId = rawItem.id;
      const title = rawItem.title || st.name || "";
      if (!title) continue;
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
          const hijriOffset = getHijriOffset();
          if (!resolvedDayHijri) {
            const baseDay = computeAutoHijriDate(refDate, 0, tz);
            resolvedDayHijri = baseDay && hijriOffset ? addHijriDays(baseDay, hijriOffset) : baseDay;
          }
          if (!resolvedNextNightHijri) {
            const baseNight = computeAutoHijriDate(refDate, 1, tz);
            resolvedNextNightHijri = baseNight && hijriOffset ? addHijriDays(baseNight, hijriOffset) : baseNight;
          }
          if (!Number.isInteger(resolvedDayMLen)) {
            resolvedDayMLen = resolvedDayHijri ? monthLen(resolvedDayHijri.year, resolvedDayHijri.month) : 30;
          }
          if (!Number.isInteger(resolvedNightMLen)) {
            resolvedNightMLen = resolvedNextNightHijri ? monthLen(resolvedNextNightHijri.year, resolvedNextNightHijri.month) : 30;
          }
          const { matchDay, matchNight } = resolveTimedDeedPhaseMatch(ew, {
            dayHijri: resolvedDayHijri,
            nextNightHijri: resolvedNextNightHijri,
            civilDow: dow,
            nightDow,
            dayMonthLen: resolvedDayMLen,
            nightMonthLen: resolvedNightMLen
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
        const dayAnchor = resolvedBaseTimes?.pt?.dhuhr || null;
        const nightStart = resolvedBaseTimes?.pt?.sunset || null;
        const isMulti = expanded.length > 1;
        for (const ft of expanded) {
          const deedSt = makeDeedAlertStation(rawId, title, ft.time, {
            triggerKey: ft.triggerKey,
            multiTrigger: isMulti,
            isNight: ft.isNight,
            dayAnchor,
            nightStart
          });
          if (deedSt && !byId.has(deedSt.id)) byId.set(deedSt.id, deedSt);
        }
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
          nightStart: resolvedNightStart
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
  for (const key of ["shuruq", "imsak", "midnight"]) {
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
      if (!st.id || EXTRA_ALERT_STATION_IDS.has(st.id) || st.isHijriOccasion || st.isDeedAlert || !TzDate.isValidDateObj(st.time)) continue;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * MIN_MS),
        targetTime: st.time,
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
  return EXTRA_ALERT_STATION_IDS.has(stationId) ? "extraStations" : null;
}

function resolveAlertScheduleContext(now, { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah }) {
  return WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    ongoingSunnah,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
}

function getAlertSpecialStations(now) {
  if (worshipCache && worshipCache.alertSpecials && isWorshipCacheValid(now)) {
    return worshipCache.alertSpecials;
  }
  const cachedBase = getCachedBaseTimes(now);
  const { baseTimes } = cachedBase;
  if (!baseTimes) return null;
  const scheduleCtx = resolveAlertScheduleContext(now, cachedBase);
  const ongoingMidnight = scheduleCtx.ongoingNight?.middleOfTheNight;
  const activeMidnightSunnah = (
    scheduleCtx.isPreFajr &&
    TzDate.isValidDateObj(ongoingMidnight) &&
    now.getTime() <= ongoingMidnight.getTime() + ALERT_CATCHUP_MS
  ) ? scheduleCtx.ongoingNight : null;
  return WorshipSchedule.buildAlertSpecialStations(
    scheduleCtx.dayPt,
    (scheduleCtx.isBeforePrevSunset ? scheduleCtx.eveningSunnah : scheduleCtx.calendarDaySunnah) || baseTimes?.sunnah || null,
    activeMidnightSunnah,
    Boolean(activeMidnightSunnah)
  );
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

  const hijriOffset = getHijriOffset();
  const baseDayHijri = computeAutoHijriDate(now, 0, tz);
  const dayHijri = baseDayHijri && hijriOffset ? addHijriDays(baseDayHijri, hijriOffset) : baseDayHijri;
  const baseNightHijri = computeAutoHijriDate(now, 1, tz);
  const nextNightHijri = baseNightHijri && hijriOffset ? addHijriDays(baseNightHijri, hijriOffset) : baseNightHijri;
  const dayMonthLen = dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30;
  const nightMonthLen = nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30;

  const result = collectAlertStationsFromList(stations, specials, prefs, {
    isStationExcused: st => isAlertStationExcusedMuted(st, now),
    dayHijri,
    nextNightHijri,
    dayMonthLen,
    nightMonthLen
  });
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
  result.sort((a, b) => (a.time.getTime() - b.time.getTime()) || (getAlertStationPriorityRank(b) - getAlertStationPriorityRank(a)));
  alertStationsCache.key = cacheKey;
  alertStationsCache.stationsRef = stations;
  alertStationsCache.specialsRef = specials;
  alertStationsCache.validFromMs = Number.isFinite(nowMs) ? nowMs : Infinity;
  alertStationsCache.validUntilMs = validUntilMs;
  alertStationsCache.result = result;
  return result;
}

function buildCivilDayAlertStations(targetDate, prefs, tz, { excusedMuted = false, isStationExcused = null } = {}) {
  if (!prefs || prefs.enabled === false) return [];
  const dayBase = getBaseTimes(targetDate, undefined, tz);
  if (!dayBase?.pt || !dayBase.sunnah) return [];
  const hijriOffset = getHijriOffset();
  const baseNightHijri = computeAutoHijriDate(targetDate, 1, tz);
  const targetNightHijri = baseNightHijri && hijriOffset ? addHijriDays(baseNightHijri, hijriOffset) : baseNightHijri;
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
  const fastHijriBase = computeAutoHijriDate(targetDate, 0, tz);
  const fastHijri = fastHijriBase && hijriOffset ? addHijriDays(fastHijriBase, hijriOffset) : fastHijriBase;
  const civilDow = TzDate.getCivilDate(targetDate, tz).dow;
  if (fastHijri) {
    dayCore.push(...WorshipSchedule.buildFastingStations(dayBase.pt, fastHijri, civilDow, monthLen(fastHijri.year, fastHijri.month)));
  }
  const daySpecials = WorshipSchedule.buildAlertSpecialStations(dayBase.pt, dayBase.sunnah, null, false);
  const dayMLen = fastHijri ? monthLen(fastHijri.year, fastHijri.month) : 30;
  const nightMLen = targetNightHijri ? monthLen(targetNightHijri.year, targetNightHijri.month) : 30;
  const collected = collectAlertStationsFromList(dayCore, daySpecials, prefs, {
    excusedMuted,
    baseTimes: dayBase,
    civilDow,
    dayHijri: fastHijri,
    nextNightHijri: targetNightHijri,
    dayMonthLen: dayMLen,
    nightMonthLen: nightMLen,
    isStationExcused: typeof isStationExcused === "function"
      ? isStationExcused
      : (st => isAlertStationExcusedMuted(st, targetDate))
  });
  if (prefs.extraStations === true && Array.isArray(state.data) && state.data.length > 0) {
    const deedInstances = resolveTimedDeedInstancesForDay({
      items: state.data,
      schedule: dayBase,
      dayHijri: fastHijri,
      nextNightHijri: targetNightHijri,
      civilDow,
      dayMonthLen: dayMLen,
      nightMonthLen: nightMLen
    });
    const seenDeedIds = new Set();
    for (const inst of deedInstances) {
      const deedSt = makeDeedAlertStation(inst.id, inst.title, inst.time, {
        triggerKey: inst.triggerKey,
        multiTrigger: inst.multiTrigger,
        isNight: inst.isNight,
        dayAnchor: dayBase.pt?.dhuhr || null,
        nightStart: dayBase.pt?.sunset || null
      });
      if (deedSt && !seenDeedIds.has(deedSt.id)) {
        seenDeedIds.add(deedSt.id);
        collected.push(deedSt);
      }
    }
  }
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
  if (prefs.extraStations !== true || !Array.isArray(state.data) || state.data.length === 0) return [];
  const hijriOffset = getHijriOffset();
  const baseNightHijri = computeAutoHijriDate(now, 1, tz);
  const targetNightHijri = baseNightHijri && hijriOffset ? addHijriDays(baseNightHijri, hijriOffset) : baseNightHijri;
  if (!targetNightHijri) return [];
  const civilDow = TzDate.getCivilDate(now, tz).dow;
  const nightMLen = monthLen(targetNightHijri.year, targetNightHijri.month);
  const deedInstances = resolveTimedDeedInstancesForDay({
    items: state.data,
    schedule: todayBase,
    dayHijri: null,
    nextNightHijri: targetNightHijri,
    civilDow,
    dayMonthLen: 30,
    nightMonthLen: nightMLen
  });
  const out = [];
  const seenIds = new Set();
  for (const inst of deedInstances) {
    if (!inst.isNight || !TzDate.isValidDateObj(inst.time)) continue;
    const deedSt = makeDeedAlertStation(inst.id, inst.title, inst.time, {
      triggerKey: inst.triggerKey,
      multiTrigger: inst.multiTrigger,
      isNight: true,
      dayAnchor: todayBase.pt?.dhuhr || null,
      nightStart: todayBase.pt?.sunset || null
    });
    if (deedSt && !seenIds.has(deedSt.id)) {
      seenIds.add(deedSt.id);
      out.push(deedSt);
    }
  }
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
    const baseDayHijri = computeAutoHijriDate(civilDate, 0, timezone);
    if (!baseDayHijri) continue;
    const dayHijri = hijriOffset ? addHijriDays(baseDayHijri, hijriOffset) : baseDayHijri;
    const islamicKey = TzDate.formatCivilDateKey(dayHijri.year, dayHijri.month, dayHijri.day);
    if (!excusedKeys.has(islamicKey) && !isWorshipDayKeyExcused(islamicKey)) continue;
    const dayBase = getBaseTimes(civilDate, undefined, timezone);
    const endSunset = dayBase?.pt?.maghrib;
    const startSunset = dayBase?.prevSunset || getBaseTimes(TzDate.shiftCalendarDate(civilDate, -1, timezone), undefined, timezone)?.pt?.maghrib;
    if (!TzDate.isValidDateObj(startSunset) || !TzDate.isValidDateObj(endSunset)) continue;
    const startMs = Math.round(startSunset.getTime() / 1000) * 1000;
    const endMs = Math.round(endSunset.getTime() / 1000) * 1000;
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs < endMs) {
      windows.push([startMs, endMs]);
    }
    if (windows.length >= excusedKeys.size) break;
  }
  return windows;
}

function describeStationAlert(st, { includeCopy = false } = {}) {
  if (st.isPreAlert) {
    const baseStationId = st.baseStationId || st.id;
    const formattedTime = fmtTime(st.targetTime || st.time);
    const copy = buildStationNotificationCopy({
      stationId: baseStationId,
      stationName: st.name,
      formattedTime,
      isPreAlert: true,
      preAlertMinutes: st.preAlertMinutes
    });
    return {
      kind: "pre",
      baseStationId,
      formattedTime,
      alertKind: "prayer",
      title: copy.title,
      body: copy.body,
      url: copy.url
    };
  }
  if (st.isHijriOccasion) {
    const occasionKey = st.occasionKey || "";
    const occasionPhase = st.occasionPhase || "";
    return {
      kind: "occasion",
      occasionKey,
      occasionPhase,
      formattedTime: fmtTime(st.time),
      alertKind: "dua",
      title: st.title || HIJRI_OCCASION_TITLE,
      body: st.body || st.name,
      url: st.url || buildHijriOccasionFocusUrl(occasionKey, occasionPhase)
    };
  }
  if (st.isDeedAlert) {
    const formattedTime = fmtTime(st.time);
    const deedUrl = st.url || (st.deedId ? `/aml?id=${st.deedId}` : "/");
    return {
      kind: "deed",
      deedId: st.deedId,
      formattedTime,
      alertKind: "dua",
      title: `إعمالي — ${st.name}`,
      body: formattedTime ? `حان الآن وقت ${st.name} (${formattedTime})` : `حان الآن وقت ${st.name}`,
      url: deedUrl
    };
  }
  const fastingType = typeof st.fastingType === "string" ? st.fastingType : "";
  const formattedTime = fmtTime(st.time);
  if (!includeCopy) {
    return {
      kind: "standard",
      fastingType,
      formattedTime,
      alertKind: resolveAlertKind(st.id, { fastingType })
    };
  }
  const copy = buildStationNotificationCopy({
    stationId: st.id,
    stationName: st.name,
    formattedTime,
    isPreAlert: false,
    fastingType
  });
  return {
    kind: "standard",
    fastingType,
    formattedTime,
    alertKind: copy.alertKind,
    title: copy.title,
    body: copy.body,
    url: copy.url
  };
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
    if (desc.kind === "pre") {
      items.push({
        ...baseItem,
        baseStationId: desc.baseStationId,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        alertKind: desc.alertKind,
        title: desc.title,
        body: desc.body,
        formattedTime: desc.formattedTime
      });
    } else if (desc.kind === "occasion") {
      items.push({
        ...baseItem,
        isHijriOccasion: true,
        alertKind: desc.alertKind,
        occasionKey: desc.occasionKey,
        occasionPhase: desc.occasionPhase,
        title: desc.title,
        body: desc.body,
        url: desc.url,
        formattedTime: desc.formattedTime
      });
    } else if (desc.kind === "deed") {
      items.push({
        ...baseItem,
        isDeedAlert: true,
        deedId: desc.deedId,
        alertKind: desc.alertKind,
        url: desc.url,
        formattedTime: desc.formattedTime
      });
    } else {
      items.push({
        ...baseItem,
        ...(desc.fastingType ? { fastingType: desc.fastingType } : {}),
        alertKind: desc.alertKind,
        formattedTime: desc.formattedTime
      });
    }
  }
  items.sort((a, b) => a.timeMs - b.timeMs);
  const alertsEnabled = prefs.enabled !== false;
  const extraStationsEnabled = Boolean(alertsEnabled && prefs.extraStations === true);
  const includesTimedDeeds = Boolean(extraStationsEnabled && Array.isArray(state.data) && state.data.length > 0);
  const contextFingerprint = `${timezone}|${state.coords?.lat ?? ""},${state.coords?.lng ?? ""}|${getCalcSettingsKey(state.calcSettings)}|${getHijriOffset()}`;
  return {
    dayKey,
    validDayKeys: Array.from(validDayKeySet),
    timezone,
    enabled: alertsEnabled,
    extraStationsEnabled,
    includesTimedDeeds,
    contextFingerprint,
    preAlertMinutes: prefs.preAlertMinutes,
    excusedPauseActive,
    excusedWindows,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt: now.getTime(),
    stations: items
  };
}

function notifyServiceWorkerAlertFired(tagOrTags, dayKey, validDayKeys = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const tags = Array.isArray(tagOrTags)
    ? tagOrTags.filter(t => typeof t === "string" && t.length > 0)
    : (typeof tagOrTags === "string" && tagOrTags.length > 0 ? [tagOrTags] : []);
  if (!tags.length) return;
  const msg = {
    type: "MARK_PRAYER_FIRED",
    tag: tags[0],
    tags,
    dayKey,
    validDayKeys: Array.isArray(validDayKeys) && validDayKeys.length
      ? validDayKeys
      : getValidFiredAlertDayKeys(dayKey)
  };
  try {
    if (typeof navigator.serviceWorker.controller?.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(reg => {
        reg?.active?.postMessage?.(msg);
      }).catch(() => {});
    }
  } catch {}
}

function syncScheduleToServiceWorker(now, stations, force = false, prebuiltAlertStations = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (getNotifPermission(force) !== "granted") return null;
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const prefs = getEffectiveAlertPrefs();
  const excusedSig = buildExcusedStateSignature(now);
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const coordsSig = `${state.coords?.lat ?? ""},${state.coords?.lng ?? ""}`;
  const calcSig = getCalcSettingsKey(state.calcSettings);
  const displaySig = `${state.showShuruq ? 1 : 0}${state.showAsrFadila ? 1 : 0}${state.showIshaOpt ? 1 : 0}`;
  const preSig = `${dayKey}|${timezone}|${coordsSig}|${calcSig}|${displaySig}|${getHijriOffset()}|${excusedSig}|${serializeAlertPrefsForCache(prefs)}|${alertStations.map(st => {
    const t = typeof st?.time?.getTime === "function" ? st.time.getTime() : NaN;
    return `${st.id}:${t}:${st.name}:${st.isPreAlert ? 1 : 0}:${st.fastingType || ""}`;
  }).join(",")}`;
  if (!force && preSig === lastSwScheduleSig && lastSwSchedulePayload) {
    return lastSwSchedulePayload;
  }
  const payload = buildSwSchedulePayload(now, stations, alertStations);
  lastSwScheduleSig = preSig;
  lastSwSchedulePayload = payload;

  const postToReg = reg => {
    if (!reg) return;
    const target = reg.active || navigator.serviceWorker.controller;
    if (typeof target?.postMessage === "function") {
      try { target.postMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: payload }); } catch {}
    }
    if (typeof reg.periodicSync?.register === "function") {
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
  };

  try {
    const regPromise = typeof navigator.serviceWorker.ready?.then === "function"
      ? navigator.serviceWorker.ready
      : navigator.serviceWorker.getRegistration?.();
    regPromise?.then(postToReg).catch(() => {});
  } catch {}
  if (prefs.enabled !== false && typeof window !== "undefined" && ("PushManager" in window)) {
    syncWebPushSubscription({ force: false }).catch(() => {});
  }
  return payload;
}

function syncAlertScheduleFromState({ now = new Date(), force = false } = {}) {
  const ref = now instanceof Date ? now : new Date(now);
  if (getEffectiveAlertPrefs().enabled === false) {
    return syncScheduleToServiceWorker(ref, [], force, []);
  }
  let allStations = isWorshipCacheValid(ref) ? (worshipCache?.stations || state.stations || []) : [];
  if (!allStations.length) {
    const built = buildWorshipStations(ref);
    allStations = worshipCache?.stations?.length
      ? worshipCache.stations
      : (built || []);
  }
  return syncScheduleToServiceWorker(ref, allStations, force);
}

let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let nextStationScheduleMemo = null;
let foregroundCycleGuard = null;
let firedAlertsHydratedDayKey = null;
let hasCompletedForegroundHydration = false;
let activeCycleColdHydration = false;
let swFiredCacheHydrationPromise = null;
let swFiredCacheHydratedDayKey = null;

function resetForegroundHydrationState() {
  hasCompletedForegroundHydration = false;
  activeCycleColdHydration = false;
  swFiredCacheHydrationPromise = null;
  swFiredCacheHydratedDayKey = null;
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

if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hasCompletedForegroundHydration = false;
    } else {
      hydrateFiredAlertsFromSwCache(new Date()).catch(() => {});
    }
  });
}

const FOREGROUND_PUSH_DEFER_MS = 12_000;

function resolveStationPushTopic(st, bucketId) {
  if (!st || !bucketId) return "";
  const baseId = getBaseAlertStationId(st);
  if (!baseId) return "";
  let topicStationId = baseId;
  if (st.isHijriOccasion) topicStationId = "hijri_occasion";
  else if (st.isDeedAlert || EXTRA_ALERT_STATION_IDS.has(baseId)) topicStationId = "deeds";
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

function getAlertStationPriorityRank(station) {
  const id = String(getBaseAlertStationId(station)).trim().toLowerCase();
  if (PRIMARY_ALERT_STATION_IDS.has(id)) return 2;
  if (SECONDARY_ALERT_STATION_IDS.has(id) || (id === "imsak" && station?.fastingType === "obligatory")) return 1;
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
    const stationRank = getAlertStationPriorityRank(st);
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
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const prefs = getEffectiveAlertPrefs();
  const excusedSig = buildExcusedStateSignature(now);
  const coordsSig = `${state.coords?.lat ?? ""},${state.coords?.lng ?? ""}`;
  const calcSig = getCalcSettingsKey(state.calcSettings);
  const displaySig = `${state.showShuruq ? 1 : 0}${state.showAsrFadila ? 1 : 0}${state.showIshaOpt ? 1 : 0}`;
  const hasStations = !Array.isArray(stations) || stations.length > 0;
  const memoKey = `${dayKey}|${timezone}|${coordsSig}|${calcSig}|${displaySig}|${getHijriOffset()}|${excusedSig}|${serializeAlertPrefsForCache(prefs)}|${hasStations ? 1 : 0}`;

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
    coreHooks.tickWorshipClock?.();
  }, delay);
  saveNextStationScheduleMemo(memoKey, alertStations, nowMs, validUntilMs, stationInfo);
  return { id: nextStation.id, time: targetMs, delay };
}

const MAX_FOREGROUND_NOTIFICATIONS_PER_PASS = 4;

function getForegroundNotifPriorityRank(st) {
  if (!st) return 0;
  const id = String(getBaseAlertStationId(st)).trim().toLowerCase();
  if (!st.isPreAlert && !st.isDeedAlert && !st.isHijriOccasion) {
    if (PRIMARY_ALERT_STATION_IDS.has(id)) return 4;
    if (SECONDARY_ALERT_STATION_IDS.has(id)) return 3;
    if ((id === "imsak" || id === "iftar") && st.fastingType === "obligatory") return 3;
    return 2;
  }
  if (st.isPreAlert) return 2;
  return 1;
}

function checkStationNotifications(now, stations, prebuiltAlertStations = null, { isColdHydration = false, _swCacheHydrated = false } = {}) {
  const effectiveColdHydration = Boolean(isColdHydration || activeCycleColdHydration);
  activeCycleColdHydration = false;
  const alertStations = Array.isArray(prebuiltAlertStations)
    ? prebuiltAlertStations
    : buildAlertStations(now, stations);
  if (effectiveColdHydration && !_swCacheHydrated && typeof caches !== "undefined" && typeof caches.open === "function") {
    hydrateFiredAlertsFromSwCache(now)
      .catch(() => 0)
      .finally(() => {
        checkStationNotifications(now, stations, alertStations, { isColdHydration: true, _swCacheHydrated: true });
      });
    return;
  }
  ensureFiredAlertsLoaded(now);
  const timezone = getActiveTimeZone();
  const keyPrefix = TzDate.getCivilDateKey(now, timezone);
  const validDayKeys = getValidFiredAlertDayKeys(keyPrefix);
  const firedMainStations = [];
  const firedPreAlertStations = [];
  const firedTags = [];
  const silentlyMarkedTags = [];
  const dueCandidates = [];
  for (const st of alertStations) {
    if (!st || !TzDate.isValidDateObj(st.time)) continue;
    const elapsed = now.getTime() - st.time.getTime();
    if (elapsed < 0 || elapsed > ALERT_CATCHUP_MS) continue;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    if (!validDayKeys.includes(stationDayKey)) validDayKeys.push(stationDayKey);
    const fk = buildAlertStationTag(st, stationDayKey);
    if (state.firedToday[fk]) continue;
    if (effectiveColdHydration && st.isDeedAlert && elapsed > 0) {
      state.firedToday[fk] = true;
      silentlyMarkedTags.push(fk);
      continue;
    }
    if (elapsed < FOREGROUND_PUSH_DEFER_MS && isStationCoveredByActivePush(st)) {
      continue;
    }
    state.firedToday[fk] = true;
    firedTags.push(fk);
    const desc = describeStationAlert(st, { includeCopy: true });
    if (desc.kind === "pre") firedPreAlertStations.push(st);
    else firedMainStations.push(st);
    dueCandidates.push({ st, fk, desc });
  }
  const emitIndividualCandidate = ({ st, fk, desc }) => {
    const baseNotifOpts = {
      icon: "./assets/icons/icon-192.png",
      tag: fk,
      dir: "rtl",
      lang: "ar"
    };
    if (desc.kind === "pre") {
      showPrayerNotification(desc.title, {
        ...baseNotifOpts,
        body: desc.body,
        data: { url: desc.url, stationId: st.id, baseStationId: desc.baseStationId, stationName: st.name, isPreAlert: true, alertKind: desc.alertKind }
      });
    } else if (desc.kind === "occasion") {
      showPrayerNotification(desc.title, {
        ...baseNotifOpts,
        body: desc.body,
        data: {
          url: desc.url,
          stationId: st.id,
          stationName: st.name,
          isPreAlert: false,
          isHijriOccasion: true,
          alertKind: desc.alertKind,
          occasionKey: desc.occasionKey,
          occasionPhase: desc.occasionPhase
        }
      });
    } else if (desc.kind === "deed") {
      showPrayerNotification(desc.title, {
        ...baseNotifOpts,
        body: desc.body,
        data: {
          url: desc.url,
          stationId: st.id,
          stationName: st.name,
          isPreAlert: false,
          isDeedAlert: true,
          deedId: desc.deedId,
          alertKind: desc.alertKind
        }
      });
    } else {
      const isAdhan = desc.alertKind === "adhan";
      showPrayerNotification(desc.title, {
        ...baseNotifOpts,
        body: desc.body,
        ...(isAdhan ? { actions: [{ action: "play", title: "تشغيل الأذان" }, { action: "stop", title: "إيقاف الأذان" }] } : {}),
        data: { url: desc.url, stationId: st.id, stationName: st.name, isPreAlert: false, alertKind: desc.alertKind, ...(desc.fastingType ? { fastingType: desc.fastingType } : {}) }
      });
    }
  };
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
    const summaryTitle = isDeedOnly ? "إعمالي — تنبيهات أعمال متعددة" : "إعمالي — تنبيهات متعددة";
    const summaryBody = preview
      ? (rest > 0 ? `لديك ${overflow.length} تنبيهات: ${preview} و${rest} أخرى` : `لديك ${overflow.length} تنبيهات: ${preview}`)
      : `لديك ${overflow.length} تنبيهات`;
    showPrayerNotification(summaryTitle, {
      icon: "./assets/icons/icon-192.png",
      tag: `${keyPrefix}-alerts-summary-${Math.floor(now.getTime() / 60000)}`,
      dir: "rtl",
      lang: "ar",
      body: summaryBody,
      data: {
        url: "/",
        stationId: isDeedOnly ? "deeds_summary" : "alerts_summary",
        stationName: summaryTitle,
        isPreAlert: false,
        isOverflowSummary: true,
        count: overflow.length,
        alertKind: isDeedOnly ? "dua" : "prayer"
      }
    });
  }
  const allMarkedTags = silentlyMarkedTags.length ? [...silentlyMarkedTags, ...firedTags] : firedTags;
  if (!allMarkedTags.length) return;
  notifyServiceWorkerAlertFired(allMarkedTags, keyPrefix, validDayKeys);
  if (!firedTags.length) {
    saveFiredAlerts(state.firedToday, keyPrefix, validDayKeys);
    return;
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
  saveFiredAlerts(state.firedToday, keyPrefix, validDayKeys);
}

function computeNextCivilMidnightMs(now, nowMs, timezone) {
  const curKey = TzDate.getCivilDateKey(now, timezone);
  const tomorrowCivil = TzDate.shiftCivilDate(now, 1, timezone);
  const tomorrowNoon = TzDate.civilDateToZonedNoon(tomorrowCivil, timezone);
  if (!TzDate.isValidDateObj(tomorrowNoon)) return nowMs + 60 * 1000;
  const approxMs = tomorrowNoon.getTime() - 12 * HOUR_MS;
  for (const offset of [0, -HOUR_MS, HOUR_MS]) {
    const candidate = approxMs + offset;
    if (
      candidate > nowMs &&
      TzDate.getCivilDateKey(new Date(candidate - 1), timezone) === curKey &&
      TzDate.getCivilDateKey(new Date(candidate), timezone) !== curKey
    ) {
      return candidate;
    }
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

function runForegroundAlertCycle(now, coreStations, { syncSw = false } = {}) {
  const nowMs = TzDate.isValidDateObj(now) ? now.getTime() : NaN;
  const excusedSig = Number.isFinite(nowMs) ? buildExcusedStateSignature(now) : "";
  const guard = foregroundCycleGuard;
  if (guard && Number.isFinite(nowMs)) {
    if (nowMs < guard.lastNowMs) {
      foregroundCycleGuard = null;
    } else if (
      nowMs < guard.nextBoundaryMs &&
      guard.coreStationsRef === coreStations &&
      guard.worshipKey === worshipCache.key &&
      guard.worshipRevision === worshipCache.revision &&
      guard.alertPrefsRef === state.alertPrefs &&
      guard.timerFiltersRef === state.timerFilters &&
      guard.excusedSig === excusedSig &&
      guard.hijriOffset === getHijriOffset() &&
      guard.showShuruq === Boolean(state.showShuruq) &&
      guard.showAsrFadila === Boolean(state.showAsrFadila) &&
      guard.showIshaOpt === Boolean(state.showIshaOpt) &&
      guard.coordsRef === state.coords &&
      guard.calcSettingsRef === state.calcSettings &&
      guard.firedTodayRef === state.firedToday &&
      guard.firedDayKey === firedAlertsHydratedDayKey &&
      guard.timerId === nextStationAlertTimer &&
      guard.timerTargetMs === nextStationAlertTargetMs &&
      (!syncSw || getNotifPermission() !== "granted" || (guard.swSynced && lastSwScheduleSig !== null))
    ) {
      guard.lastNowMs = nowMs;
      return guard.alertStations;
    }
  }

  if (!hasCompletedForegroundHydration) {
    hasCompletedForegroundHydration = true;
    activeCycleColdHydration = true;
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
      timerTargetMs: nextStationAlertTargetMs,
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

function resetPushClientSessionCache() {
  sessionConfigPromise = null;
  sessionConfigResult = null;
  inflightSyncPromise = null;
  pendingSyncRequest = null;
  syncEpoch = 0;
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

function saveStoredWebPushState(next) {
  if (!next) {
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(PUSH_STATE_STORAGE_KEY);
    } catch {}
    return;
  }
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, next);
}

function postSwPushContextMessage(msg) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    if (typeof navigator.serviceWorker.controller?.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    const regPromise = typeof navigator.serviceWorker.ready?.then === "function"
      ? navigator.serviceWorker.ready
      : navigator.serviceWorker.getRegistration?.();
    regPromise?.then(reg => {
      const target = reg?.active || navigator.serviceWorker.controller;
      if (typeof target?.postMessage === "function") {
        try { target.postMessage(msg); } catch {}
      }
    }).catch(() => {});
  } catch {}
}

function syncPushContextToServiceWorker(context) {
  if (!context || typeof context !== "object") return;
  postSwPushContextMessage({ type: "SYNC_PUSH_CONTEXT", context });
}

function clearPushContextInServiceWorker() {
  postSwPushContextMessage({ type: "CLEAR_PUSH_CONTEXT" });
}

function buildPushSyncSignature(
  coords,
  timezone,
  calcSettings,
  prefs,
  hijriOffset = getHijriOffset(),
  excusedMuted = isExcusedModeActiveForToday(new Date())
) {
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  const qLat = Number.isFinite(lat) ? (Math.round(lat * 10) / 10).toFixed(1) : "";
  const qLng = Number.isFinite(lng) ? (Math.round(lng * 10) / 10).toFixed(1) : "";
  const calcKey = serializeNormalizedCalcSettingsKey(normalizeCalcSettings(calcSettings));
  const p = normalizeAlertPrefs(prefs);
  const hOffset = normalizeHijriOffset(hijriOffset);
  const stationBits = PUSH_STATIONS.map(st => (p[st.prefKey] ? "1" : "0")).join("");
  return `${qLat},${qLng}|${timezone}|${calcKey}|h${hOffset}|ex${excusedMuted ? 1 : 0}|${p.enabled !== false ? 1 : 0}|${p.preAlertMinutes}|${stationBits}`;
}

function reconcileRotatedPushSubscription(msg) {
  if (!msg || typeof msg !== "object" || typeof msg.fcmToken !== "string" || !msg.fcmToken) return false;
  const stored = getStoredWebPushState();
  const msgUpdatedAt = Number(msg.updatedAt) || Date.now();
  if (stored?.updatedAt && stored.updatedAt > msgUpdatedAt) return false;
  const coords = state.coords;
  const livePrefs = getEffectiveAlertPrefs();
  const liveSig = (coords && Number.isFinite(Number(coords.lat)) && Number.isFinite(Number(coords.lng)))
    ? buildPushSyncSignature(
        coords,
        getActiveTimeZone(),
        normalizeCalcSettings(state.calcSettings),
        livePrefs,
        getHijriOffset(),
        isExcusedModeActiveForToday(new Date())
      )
    : "";
  const sigMatches = Boolean(liveSig && typeof msg.sig === "string" && msg.sig === liveSig);
  const nextState = {
    fcmToken: msg.fcmToken,
    bucketId: typeof msg.bucketId === "string" ? msg.bucketId : (stored?.bucketId || ""),
    topics: Array.isArray(msg.topics) ? msg.topics.filter(t => typeof t === "string" && t) : [],
    sig: sigMatches ? liveSig : "",
    ...(typeof msg.endpoint === "string" && msg.endpoint ? { endpoint: msg.endpoint } : (stored?.endpoint ? { endpoint: stored.endpoint } : {})),
    ...(typeof msg.vapidPublicKey === "string" && msg.vapidPublicKey ? { vapidPublicKey: msg.vapidPublicKey } : (stored?.vapidPublicKey ? { vapidPublicKey: stored.vapidPublicKey } : {})),
    updatedAt: msgUpdatedAt
  };
  saveStoredWebPushState(nextState);
  return true;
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

async function ensureBrowserPushSubscription(vapidPublicKey, { forceRotate = false } = {}) {
  const reg = await navigator.serviceWorker.ready;
  if (!reg?.pushManager) return { subscription: null, rotated: false };
  const expectedKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  let rotated = false;
  if (sub) {
    let keyMismatch = forceRotate;
    if (!keyMismatch && sub.options?.applicationServerKey) {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, expectedKey)) keyMismatch = true;
    }
    if (keyMismatch) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
      rotated = true;
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey
    });
  }
  return { subscription: sub ? sub.toJSON() : null, rotated };
}

async function postPushUnsubscribe(fetchImpl, { fcmToken, topics = [], bucketId = "" }) {
  if (!fcmToken || typeof fetchImpl !== "function") return;
  try {
    await fetchImpl(PUSH_UNSUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fcmToken, topics, bucketId })
    });
  } catch {}
}

async function runSinglePushSyncPass({ force = false, fetchImpl = defaultFetch, _retryOn410 = true, _forceRotate = false } = {}) {
  if (!isWebPushSupported()) {
    return { ok: false, configured: false, active: false, reason: "unsupported" };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const stored = getStoredWebPushState();
    return { ok: false, configured: Boolean(stored?.fcmToken), active: Boolean(stored?.fcmToken), reason: "offline" };
  }

  const prefs = getEffectiveAlertPrefs();
  if (prefs.enabled === false || getNotifPermission(force) !== "granted") {
    return { ok: false, configured: Boolean(sessionConfigResult?.configured), active: false, reason: "disabled" };
  }

  const coords = state.coords;
  if (!coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng))) {
    return { ok: false, configured: Boolean(sessionConfigResult?.configured), active: false, reason: "no-coords" };
  }

  const timezone = getActiveTimeZone();
  const calcSettings = normalizeCalcSettings(state.calcSettings);
  const hijriOffset = getHijriOffset();
  const excusedMuted = isExcusedModeActiveForToday(new Date());
  const cityLabel = state.location?.cityAr || state.location?.countryAr || "";
  const sig = buildPushSyncSignature(coords, timezone, calcSettings, prefs, hijriOffset, excusedMuted);
  const stored = getStoredWebPushState();
  const isStaleSync = !stored?.updatedAt || (Date.now() - stored.updatedAt) > PUSH_RESYNC_TTL_MS;

  let browserSub = null;
  let browserEndpoint = "";
  try {
    const reg = await navigator.serviceWorker.ready;
    browserSub = await reg?.pushManager?.getSubscription?.();
    browserEndpoint = (typeof browserSub?.endpoint === "string" && browserSub.endpoint)
      ? browserSub.endpoint
      : (typeof browserSub?.toJSON === "function" ? (browserSub.toJSON()?.endpoint || "") : "");
  } catch {}

  const missingBrowserSub = !browserSub || !browserEndpoint;
  const missingStoredEndpoint = Boolean(stored?.fcmToken && !stored.endpoint);
  const endpointChanged = Boolean(stored?.endpoint && browserEndpoint && stored.endpoint !== browserEndpoint);
  const needsSubRecovery = missingBrowserSub || missingStoredEndpoint || endpointChanged;

  if (!force && !isStaleSync && !needsSubRecovery && stored?.fcmToken && stored.sig === sig && stored.topics.length > 0) {
    syncPushContextToServiceWorker({
      coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
      timezone,
      cityLabel,
      hijriOffset,
      calcSettings,
      alertPrefs: prefs,
      excusedMuted,
      vapidPublicKey: stored.vapidPublicKey || "",
      bucketId: stored.bucketId,
      topics: stored.topics,
      endpoint: stored.endpoint,
      fcmToken: stored.fcmToken,
      sig,
      updatedAt: stored.updatedAt
    });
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

  if (!stored?.fcmToken || force || isStaleSync || needsSubRecovery) {
    const config = await fetchPushConfig({ force, fetchImpl });
    if (!config.configured || !config.vapidPublicKey) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    resolvedVapidKey = config.vapidPublicKey;
    const vapidRotated = Boolean(force && stored?.vapidPublicKey && stored.vapidPublicKey !== resolvedVapidKey);
    try {
      const subRes = await ensureBrowserPushSubscription(resolvedVapidKey, { forceRotate: vapidRotated || _forceRotate });
      subscriptionJson = subRes.subscription;
      rotated = rotated || subRes.rotated || vapidRotated;
    } catch {
      return { ok: false, configured: true, active: false, reason: "subscribe-failed" };
    }
    if (!subscriptionJson && (!stored?.fcmToken || rotated)) {
      return { ok: false, configured: true, active: false, reason: "no-subscription" };
    }
    if (syncEpoch !== startEpoch || getEffectiveAlertPrefs().enabled === false) {
      return { ok: false, configured: true, active: false, reason: "disabled" };
    }
  }

  const useFreshRegistration = Boolean(rotated || !stored?.fcmToken);
  const shouldForceTopicSync = Boolean(force || isStaleSync || needsSubRecovery || useFreshRegistration);

  try {
    const res = await fetchImpl(PUSH_SUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        subscription: subscriptionJson,
        fcmToken: useFreshRegistration ? undefined : stored.fcmToken,
        previousBucketId: stored?.bucketId || undefined,
        previousTopics: useFreshRegistration ? [] : (stored?.topics || []),
        ...(shouldForceTopicSync ? { forceTopicSync: true } : {}),
        coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
        timezone,
        cityLabel,
        hijriOffset,
        calcSettings,
        alertPrefs: prefs,
        excusedMuted
      })
    });
    if (res?.status === 503) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    if (res?.status === 410) {
      const errData = await res.json().catch(() => null);
      if (_retryOn410 && (errData?.tokenInvalid === true || res.status === 410)) {
        saveStoredWebPushState(stored ? { ...stored, fcmToken: "", endpoint: "", sig: "" } : null);
        return runSinglePushSyncPass({ force: true, fetchImpl, _retryOn410: false, _forceRotate: true });
      }
      return { ok: false, configured: true, active: false, reason: "token-invalid" };
    }
    if (!res || !res.ok) {
      const errData = res ? await res.json().catch(() => null) : null;
      if (errData && Array.isArray(errData.appliedTopics)) {
        const partialEndpoint = subscriptionJson?.endpoint || browserEndpoint || stored?.endpoint || "";
        const partialToken = (typeof errData.fcmToken === "string" && errData.fcmToken) || (useFreshRegistration ? "" : (stored?.fcmToken || ""));
        const partialBucketId = (typeof errData.bucketId === "string" && errData.bucketId) || stored?.bucketId || "";
        saveStoredWebPushState({
          fcmToken: partialToken,
          bucketId: partialBucketId,
          topics: errData.appliedTopics.filter(t => typeof t === "string" && t),
          sig: "",
          ...(partialEndpoint ? { endpoint: partialEndpoint } : {}),
          ...(resolvedVapidKey ? { vapidPublicKey: resolvedVapidKey } : {}),
          updatedAt: 0
        });
      }
      return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "api-error" };
    }
    const data = await res.json();
    if (data?.configured === false) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    if (!data?.ok || !data.fcmToken) {
      return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "invalid-response" };
    }

    const livePrefs = getEffectiveAlertPrefs();
    const liveTopics = Array.isArray(data.topics) ? data.topics : [];
    const liveBucketId = data.bucketId || "";

    if (syncEpoch !== startEpoch || livePrefs.enabled === false) {
      await postPushUnsubscribe(fetchImpl, {
        fcmToken: data.fcmToken,
        topics: liveTopics,
        bucketId: liveBucketId
      });
      clearPushContextInServiceWorker();
      return { ok: false, configured: true, active: false, reason: "disabled" };
    }

    const liveCoords = state.coords;
    const liveExcusedMuted = isExcusedModeActiveForToday(new Date());
    const liveSig = (liveCoords && Number.isFinite(Number(liveCoords.lat)) && Number.isFinite(Number(liveCoords.lng)))
      ? buildPushSyncSignature(liveCoords, getActiveTimeZone(), normalizeCalcSettings(state.calcSettings), livePrefs, getHijriOffset(), liveExcusedMuted)
      : "";
    const sigChanged = liveSig !== sig;
    const resolvedEndpoint = subscriptionJson?.endpoint || browserEndpoint || stored?.endpoint || "";

    const nextState = {
      fcmToken: data.fcmToken,
      bucketId: liveBucketId,
      topics: liveTopics,
      sig: sigChanged ? "" : sig,
      ...(resolvedEndpoint ? { endpoint: resolvedEndpoint } : {}),
      ...(resolvedVapidKey ? { vapidPublicKey: resolvedVapidKey } : {}),
      updatedAt: Date.now()
    };
    saveStoredWebPushState(nextState);
    syncPushContextToServiceWorker({
      coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
      timezone,
      cityLabel,
      hijriOffset,
      calcSettings,
      alertPrefs: prefs,
      excusedMuted,
      vapidPublicKey: resolvedVapidKey,
      bucketId: nextState.bucketId,
      topics: nextState.topics,
      endpoint: resolvedEndpoint,
      fcmToken: nextState.fcmToken,
      sig: nextState.sig,
      updatedAt: nextState.updatedAt
    });
    return {
      ok: true,
      configured: true,
      active: nextState.topics.length > 0,
      bucketId: nextState.bucketId,
      topics: nextState.topics,
      ...(sigChanged ? { __needsFollowUp: true } : {})
    };
  } catch {
    return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "network-error" };
  }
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
        delete res.__needsFollowUp;
        nextReq = {
          force: Boolean(queued?.force),
          fetchImpl: queued?.fetchImpl || nextReq.fetchImpl
        };
        continue;
      }
      if (queued) {
        nextReq = queued;
        continue;
      }
      break;
    }
    if (lastResult && "__needsFollowUp" in lastResult) delete lastResult.__needsFollowUp;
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
    bucketId: stored.bucketId
  });
  return { ok: true };
}

Object.assign(lazyHooks, {
  checkStationNotifications,
  scheduleNextStationAlert,
  syncScheduleToServiceWorker,
  runForegroundAlertCycle,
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
  saveFiredAlerts,
  rehydrateFiredAlertsFromStorage,
  mergeFiredAlertTags,
  hydrateFiredAlertsFromSwCache,
  resetForegroundHydrationState,
  resetPushClientSessionCache,
  buildPushSyncSignature,
  reconcileRotatedPushSubscription,
  urlBase64ToUint8Array,
  fetchPushConfig,
  syncWebPushSubscription,
  unsubscribeWebPush
};
