// Lazy ES module: shared background prayer alert schedule sync (loaded on demand from non-times pages).
import TzDate from "./tz-date.js";
import WorshipSchedule from "./worship-schedule.js";
import {
  state,
  coreHooks,
  lazyHooks,
  HIJRI_MONTHS,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  formatArCount,
  isAdhanClipMode,
  resolveStationSoundMode,
  readExcusedPauseActive,
  OBLIGATORY_ALERT_SOUND_KEYS
} from "./state.js";
import {
  getActiveTimeZone,
  getEffectiveAlertPrefs,
  fmtTime,
  showPrayerNotification,
  playAlertChime,
  playAdhanClip,
  computeAutoHijriDate,
  addHijriDays
} from "./core-app.js";
import { worshipCache, getBaseTimes, getCachedBaseTimes, isWorshipCacheValid, buildWorshipStations } from "./worship-engine.js";

const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "sahar"
]);

const NOCTURNAL_ALERT_STATION_IDS = new Set([
  "maghrib", "nafila_maghrib", "ghufayla", "isha", "watira",
  "midnight", "layl", "sahar", "eve_deeds"
]);

const MORNING_ALERT_STATION_IDS = new Set([
  "fajr", "subh", "imsak", "nafila_fajr", "bayn"
]);

const OBLIGATORY_EXCUSED_MUTE_IDS = new Set([
  "subh", "fajr", "dhuhr", "asr", "maghrib", "isha"
]);

const MAJOR_HIJRI_OCCASIONS = Object.freeze([
  Object.freeze({ month: 1, day: 1, phase: "day", name: "رأس السنة الهجرية" }),
  Object.freeze({ month: 1, day: 10, phase: "day", name: "يوم عاشوراء — شهادة الإمام الحسين عليه السلام" }),
  Object.freeze({ month: 2, day: 20, phase: "day", name: "أربعينية الإمام الحسين عليه السلام" }),
  Object.freeze({ month: 3, day: 17, phase: "day", name: "المولد النبوي الشريف ومولد الإمام الصادق عليه السلام" }),
  Object.freeze({ month: 6, day: 20, phase: "day", name: "ولادة السيدة فاطمة الزهراء عليها السلام" }),
  Object.freeze({ month: 7, day: 13, phase: "day", name: "ولادة الإمام علي بن أبي طالب عليه السلام" }),
  Object.freeze({ month: 7, day: 27, phase: "day", name: "يوم المبعث النبوي الشريف" }),
  Object.freeze({ month: 8, day: 15, phase: "eve", name: "ليلة النصف من شعبان — ولادة الإمام المهدي عجل الله فرجه" }),
  Object.freeze({ month: 9, day: 1, phase: "eve", name: "حلول شهر رمضان المبارك" }),
  Object.freeze({ month: 9, day: 19, phase: "eve", name: "ليلة القدر الأولى (ليلة 19 رمضان)" }),
  Object.freeze({ month: 9, day: 21, phase: "eve", name: "ليلة القدر الثانية وشهادة الإمام علي عليه السلام" }),
  Object.freeze({ month: 9, day: 23, phase: "eve", name: "ليلة القدر الثالثة (ليلة 23 رمضان)" }),
  Object.freeze({ month: 10, day: 1, phase: "day", name: "عيد الفطر المبارك" }),
  Object.freeze({ month: 11, day: 25, phase: "day", name: "يوم دحو الأرض" }),
  Object.freeze({ month: 12, day: 9, phase: "day", name: "يوم عرفة" }),
  Object.freeze({ month: 12, day: 10, phase: "day", name: "عيد الأضحى المبارك" }),
  Object.freeze({ month: 12, day: 18, phase: "day", name: "عيد الغدير الأغر" }),
  Object.freeze({ month: 12, day: 24, phase: "day", name: "يوم المباهلة" })
]);

const MAJOR_HIJRI_OCCASION_MAP = new Map(
  MAJOR_HIJRI_OCCASIONS.map(occ => [`${occ.month}-${occ.day}`, occ])
);

function isExcusedModeActiveForToday(now) {
  if (state.excusedPauseActive || readExcusedPauseActive()) return true;
  const todayKey = typeof coreHooks.getIslamicDayKey === "function"
    ? coreHooks.getIslamicDayKey(now)
    : (state.hijri && typeof coreHooks.getHijriDateKey === "function" ? coreHooks.getHijriDateKey(state.hijri) : "");
  if (!todayKey) return false;
  if (typeof coreHooks.isWorshipDayExcused === "function") {
    return Boolean(coreHooks.isWorshipDayExcused(state.worshipHistory, todayKey));
  }
  return Boolean(state.worshipHistory && state.worshipHistory[todayKey]?.excused === true);
}

function buildHijriOccasionAlertsForDate(targetDate, prefs, tz, dayPtOverride = null) {
  if (!prefs || prefs.enabled === false || prefs.hijriOccasions !== true) return [];
  if (!TzDate.isValidDateObj(targetDate)) return [];
  const pt = dayPtOverride || getBaseTimes(targetDate, undefined, tz)?.pt;
  if (!pt) return [];
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const baseDayHijri = computeAutoHijriDate(targetDate, 0, tz);
  if (!baseDayHijri) return [];
  const dayHijri = hijriOffset ? addHijriDays(baseDayHijri, hijriOffset) : baseDayHijri;
  const nextNightHijri = addHijriDays(dayHijri, 1);
  const out = [];

  const pushOccasion = (occ, hDate, fireTime, isEve) => {
    if (!occ || !TzDate.isValidDateObj(fireTime)) return;
    const monthName = HIJRI_MONTHS[(hDate.month || 1) - 1] || "";
    const dateLabel = `${hDate.day} ${monthName}`.trim();
    out.push({
      id: `hijri_occ_${occ.month}_${occ.day}`,
      isHijriOccasion: true,
      name: occ.name,
      title: "مفاتيح الجنان — تذكير بمناسبة هجرية",
      body: `${occ.name} (${dateLabel}) — اضغط لاستعراض الأعمال المستحبة`,
      url: "./calendar.html",
      time: fireTime,
      dayAnchor: targetDate,
      ...(isEve && TzDate.isValidDateObj(pt.maghrib) ? { nightStart: pt.maghrib } : {})
    });
  };

  const dayOcc = MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") {
    const anchor = TzDate.isValidDateObj(pt.sunrise)
      ? new Date(pt.sunrise.getTime() + 30 * 60 * 1000)
      : (TzDate.isValidDateObj(pt.fajr) ? new Date(pt.fajr.getTime() + 60 * 60 * 1000) : null);
    pushOccasion(dayOcc, dayHijri, anchor, false);
  }

  const eveOcc = MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  if (eveOcc && eveOcc.phase === "eve" && TzDate.isValidDateObj(pt.maghrib)) {
    const eveTime = new Date(pt.maghrib.getTime() + 15 * 60 * 1000);
    pushOccasion(eveOcc, nextNightHijri, eveTime, true);
  }

  return out;
}

function getBaseAlertStationId(st) {
  if (!st || typeof st !== "object") return "";
  return (st.isPreAlert && st.baseStationId) ? st.baseStationId : (st.id || "");
}

function isNocturnalAlertStation(st) {
  return NOCTURNAL_ALERT_STATION_IDS.has(getBaseAlertStationId(st));
}

function resolveAlertStationTagDayKey(st, timezone) {
  const refTime = (st && st.isPreAlert && TzDate.isValidDateObj(st.targetTime)) ? st.targetTime : st.time;
  if (!isNocturnalAlertStation(st)) {
    if (st && TzDate.isValidDateObj(st.dayAnchor)) {
      return TzDate.getCivilDateKey(st.dayAnchor, timezone);
    }
    const baseId = getBaseAlertStationId(st);
    const fallbackRef = (MORNING_ALERT_STATION_IDS.has(baseId) && TzDate.isValidDateObj(refTime))
      ? new Date(refTime.getTime() + 6 * 3600000)
      : refTime;
    return TzDate.getCivilDateKey(fallbackRef, timezone);
  }
  if (TzDate.isValidDateObj(st.nightStart)) {
    // Shift sunset back by 6h so even post-midnight high-latitude sunsets map uniquely to their starting solar day
    const anchorDate = new Date(st.nightStart.getTime() - 6 * 3600000);
    return TzDate.getCivilDateKey(anchorDate, timezone);
  }
  const dayBase = getBaseTimes(refTime, undefined, timezone);
  const pt = dayBase && dayBase.pt;
  if (pt && TzDate.isValidDateObj(pt.fajr) && refTime < pt.fajr) {
    const civil = TzDate.getCivilDate(refTime, timezone);
    return TzDate.shiftCivilDate(civil, -1).key;
  }
  return TzDate.getCivilDateKey(refTime, timezone);
}

let lastSwScheduleSig = null;
let lastSwSchedulePayload = null;
const alertStationsCache = {
  key: null,
  stationsRef: null,
  specialsRef: null,
  result: []
};

function serializeAlertPrefsForCache(prefs) {
  if (!prefs || typeof prefs !== "object") return "none";
  return `${prefs.enabled !== false ? 1 : 0}|${Number(prefs.preAlertMinutes) || 0}|${prefs.fajr ? 1 : 0}${prefs.shuruq ? 1 : 0}${prefs.dhuhr ? 1 : 0}${prefs.asr ? 1 : 0}${prefs.maghrib ? 1 : 0}${prefs.isha ? 1 : 0}${prefs.imsak ? 1 : 0}${prefs.midnight ? 1 : 0}${prefs.nightPrayer ? 1 : 0}${prefs.extraStations ? 1 : 0}${prefs.hijriOccasions ? 1 : 0}`;
}

function formatPreAlertBody(st, targetFmt) {
  return `بعد ${formatArCount(st.preAlertMinutes, { one: "دقيقة واحدة", two: "دقيقتين", few: "دقائق", many: "دقيقة", other: "دقيقة" })} يحين وقت ${st.name} (${targetFmt})`;
}

function collectAlertStationsFromList(stations, specials, prefs, { excusedMuted = false } = {}) {
  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !TzDate.isValidDateObj(st.time)) return;
    if (excusedMuted && OBLIGATORY_EXCUSED_MUTE_IDS.has(st.id)) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

  for (const key of ["shuruq", "imsak", "midnight"]) {
    if (prefs[key] && !byId.has(key) && specials[key]?.time) {
      byId.set(key, specials[key]);
    }
  }

  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id) || st.isHijriOccasion) return;
      if (!TzDate.isValidDateObj(st.time)) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time,
        ...(TzDate.isValidDateObj(st.nightStart) ? { nightStart: st.nightStart } : {}),
        ...(TzDate.isValidDateObj(st.dayAnchor) ? { dayAnchor: st.dayAnchor } : {})
      });
    });
  }
  return result;
}

function getValidFiredAlertDayKeys(todayKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayKey || ""));
  if (!m) return todayKey ? [String(todayKey)] : [];
  const baseCivil = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return [
    TzDate.shiftCivilDate(baseCivil, -1).key,
    TzDate.shiftCivilDate(baseCivil, 0).key,
    TzDate.shiftCivilDate(baseCivil, 1).key
  ];
}

const DIRECT_ALERT_PREF_MAP = {
  subh: "fajr",
  shuruq: "shuruq",
  dhuhr: "dhuhr",
  asr: "asr",
  maghrib: "maghrib",
  isha: "isha",
  imsak: "imsak",
  midnight: "midnight",
  layl: "nightPrayer"
};

function getStationAlertPrefKey(stationId) {
  if (Object.hasOwn(DIRECT_ALERT_PREF_MAP, stationId)) return DIRECT_ALERT_PREF_MAP[stationId];
  return EXTRA_ALERT_STATION_IDS.has(stationId) ? "extraStations" : null;
}

function getAlertSpecialStations(now) {
  if (worshipCache && worshipCache.alertSpecials && isWorshipCacheValid(now)) {
    return worshipCache.alertSpecials;
  }
  const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah } = getCachedBaseTimes(now);
  const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
    now,
    baseTimes,
    prevBaseTimes,
    nextBaseTimes,
    ongoingSunnah,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
  const activeMidnightSunnah = (
    scheduleCtx.isPreFajr &&
    scheduleCtx.ongoingNight &&
    scheduleCtx.ongoingNight.middleOfTheNight &&
    !Number.isNaN(scheduleCtx.ongoingNight.middleOfTheNight.getTime()) &&
    now.getTime() <= scheduleCtx.ongoingNight.middleOfTheNight.getTime() + ALERT_CATCHUP_MS
  ) ? scheduleCtx.ongoingNight : null;
  return WorshipSchedule.buildAlertSpecialStations(
    scheduleCtx.dayPt,
    scheduleCtx.calendarDaySunnah || baseTimes.sunnah,
    activeMidnightSunnah,
    Boolean(activeMidnightSunnah)
  );
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  if (prefs.enabled === false) return [];
  const excusedMuted = isExcusedModeActiveForToday(now);
  const specials = getAlertSpecialStations(now);
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const cacheKey = `${worshipCache.key || ""}|${worshipCache.revision || 0}|${hijriOffset}|${excusedMuted ? 1 : 0}|${serializeAlertPrefsForCache(prefs)}`;
  if (
    alertStationsCache.key === cacheKey &&
    alertStationsCache.stationsRef === stations &&
    alertStationsCache.specialsRef === specials
  ) {
    return alertStationsCache.result;
  }

  const result = collectAlertStationsFromList(stations, specials, prefs, { excusedMuted });
  if (prefs.hijriOccasions === true) {
    const tz = getActiveTimeZone();
    const occAlerts = buildHijriOccasionAlertsForDate(now, prefs, tz);
    if (occAlerts.length) result.push(...occAlerts);
  }
  result.sort((a, b) => a.time.getTime() - b.time.getTime());
  alertStationsCache.key = cacheKey;
  alertStationsCache.stationsRef = stations;
  alertStationsCache.specialsRef = specials;
  alertStationsCache.result = result;
  return result;
}

function buildCivilDayAlertStations(targetDate, prefs, tz, { excusedMuted = false } = {}) {
  if (!prefs || prefs.enabled === false) return [];
  const dayBase = getBaseTimes(targetDate, undefined, tz);
  if (!dayBase || !dayBase.pt || !dayBase.sunnah) return [];
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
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
  const daySpecials = WorshipSchedule.buildAlertSpecialStations(dayBase.pt, dayBase.sunnah, null, false);
  const collected = collectAlertStationsFromList(dayCore, daySpecials, prefs, { excusedMuted });
  if (prefs.hijriOccasions === true) {
    const occAlerts = buildHijriOccasionAlertsForDate(targetDate, prefs, tz, dayBase.pt);
    if (occAlerts.length) collected.push(...occAlerts);
  }
  return collected;
}

function buildNextDayAlertStations(now, prefs) {
  if (!prefs || prefs.enabled === false) return [];
  const tz = getActiveTimeZone();
  const nextDay = TzDate.shiftCalendarDate(now, 1, tz);
  const excusedPause = Boolean(state.excusedPauseActive || readExcusedPauseActive());
  return buildCivilDayAlertStations(nextDay, prefs, tz, { excusedMuted: excusedPause });
}

function buildPreFajrSameDayAlertStations(now, prefs, tz) {
  if (!prefs || prefs.enabled === false) return [];
  const todayBase = getBaseTimes(now, undefined, tz);
  if (!todayBase || !todayBase.pt || !TzDate.isValidDateObj(todayBase.pt.fajr)) return [];
  const isBeforePrevSunset = TzDate.isValidDateObj(todayBase.prevSunset) && now < todayBase.prevSunset;
  if (isBeforePrevSunset || now >= todayBase.pt.fajr) return [];
  return buildCivilDayAlertStations(now, prefs, tz, { excusedMuted: isExcusedModeActiveForToday(now) });
}

function buildSwSchedulePayload(now, stations, prebuiltAlertStations = null) {
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const validDayKeySet = new Set(getValidFiredAlertDayKeys(dayKey));
  const prefs = getEffectiveAlertPrefs();
  const excusedMuted = isExcusedModeActiveForToday(now);
  const currentAlerts = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const shouldIncludeUpcoming = prefs.enabled !== false && (currentAlerts.length > 0 || excusedMuted || prefs.hijriOccasions === true);
  const sameDayAlerts = shouldIncludeUpcoming
    ? buildPreFajrSameDayAlertStations(now, prefs, timezone)
    : [];
  const nextDayAlerts = shouldIncludeUpcoming ? buildNextDayAlertStations(now, prefs) : [];
  const combinedAlerts = (sameDayAlerts.length || nextDayAlerts.length)
    ? [...currentAlerts, ...sameDayAlerts, ...nextDayAlerts]
    : currentAlerts;
  const seenTags = new Set();
  const items = [];
  combinedAlerts.forEach(st => {
    if (!st || !TzDate.isValidDateObj(st.time)) return;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    const tag = `${stationDayKey}-${st.id}`;
    if (seenTags.has(tag)) return;
    seenTags.add(tag);
    validDayKeySet.add(stationDayKey);
    if (st.isPreAlert) {
      const targetFmt = fmtTime(st.targetTime || st.time);
      items.push({
        id: st.id,
        baseStationId: st.baseStationId || st.id,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        name: st.name,
        title: `مفاتيح الجنان — تذكير قبل ${st.name}`,
        body: formatPreAlertBody(st, targetFmt),
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
        tag
      });
    } else if (st.isHijriOccasion) {
      items.push({
        id: st.id,
        isHijriOccasion: true,
        name: st.name,
        title: st.title || "مفاتيح الجنان — تذكير بمناسبة هجرية",
        body: st.body || st.name,
        url: st.url || "./calendar.html",
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag
      });
    } else {
      items.push({
        id: st.id,
        name: st.name,
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag
      });
    }
  });
  items.sort((a, b) => a.timeMs - b.timeMs);
  return {
    dayKey,
    validDayKeys: Array.from(validDayKeySet),
    timezone,
    preAlertMinutes: prefs.preAlertMinutes,
    excusedMuted,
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
  const resolvedValidDayKeys = Array.isArray(validDayKeys) && validDayKeys.length
    ? validDayKeys
    : getValidFiredAlertDayKeys(dayKey);
  const msg = {
    type: "MARK_PRAYER_FIRED",
    tag: tags[0],
    tags,
    dayKey,
    validDayKeys: resolvedValidDayKeys
  };
  try {
    if (navigator.serviceWorker.controller && typeof navigator.serviceWorker.controller.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(reg => {
        if (reg && reg.active && typeof reg.active.postMessage === "function") {
          reg.active.postMessage(msg);
        }
      }).catch(() => {});
    }
  } catch {}
}

function syncScheduleToServiceWorker(now, stations, force = false, prebuiltAlertStations = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return null;
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const prefs = getEffectiveAlertPrefs();
  const hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  const excusedMuted = isExcusedModeActiveForToday(now);
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const preSig = `${dayKey}|${timezone}|${hijriOffset}|${excusedMuted ? 1 : 0}|${prefs.hijriOccasions ? 1 : 0}|${prefs.preAlertMinutes || 0}|${alertStations.map(st => {
    const t = st && st.time && typeof st.time.getTime === "function" ? st.time.getTime() : NaN;
    return `${st.id}:${t}:${st.name}:${st.isPreAlert ? 1 : 0}`;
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
    if (target && typeof target.postMessage === "function") {
      try { target.postMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: payload }); } catch {}
    }
    if (reg.periodicSync && typeof reg.periodicSync.register === "function") {
      const registerPeriodic = () => {
        try {
          reg.periodicSync.register(SW_PERIODIC_SYNC_TAG, { minInterval: SW_PERIODIC_SYNC_MIN_INTERVAL_MS }).catch(() => {});
        } catch {}
      };
      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        navigator.permissions.query({ name: "periodic-background-sync" }).then(status => {
          if (status && status.state === "granted") registerPeriodic();
        }).catch(() => {});
      } else {
        registerPeriodic();
      }
    }
  };

  try {
    if (navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === "function") {
      navigator.serviceWorker.ready.then(postToReg).catch(() => {});
    } else if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(postToReg).catch(() => {});
    }
  } catch {}
  return payload;
}

function syncAlertScheduleFromState({ now = new Date(), force = false } = {}) {
  const ref = now instanceof Date ? now : new Date(now);
  const prefs = getEffectiveAlertPrefs();
  if (prefs.enabled === false) {
    return syncScheduleToServiceWorker(ref, [], force, []);
  }
  const cacheFresh = isWorshipCacheValid(ref);
  let coreStations = cacheFresh ? (state.stations || []).filter(s => s && s.isCore) : [];
  if (!coreStations.length) {
    const built = buildWorshipStations(ref);
    coreStations = (worshipCache && Array.isArray(worshipCache.coreStations) && worshipCache.coreStations.length)
      ? worshipCache.coreStations
      : (built || []).filter(s => s && s.isCore);
  }
  return syncScheduleToServiceWorker(ref, coreStations, force);
}

const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const MAX_STATION_TIMEOUT_MS = 2147483647;
let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let firedAlertsHydratedDayKey = null;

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
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    return pruneFiredAlertsMap(raw, getValidFiredAlertDayKeys(todayKey));
  } catch {
    return {};
  }
}

function saveFiredAlerts(firedMap, todayKey, extraValidDayKeys = null) {
  const validSet = new Set(getValidFiredAlertDayKeys(todayKey));
  if (Array.isArray(extraValidDayKeys)) {
    extraValidDayKeys.forEach(k => { if (typeof k === "string" && k) validSet.add(k); });
  }
  try {
    localStorage.setItem(FIRED_ALERTS_KEY, JSON.stringify(pruneFiredAlertsMap(firedMap, validSet)));
  } catch {}
}

function ensureFiredAlertsLoaded(now = new Date()) {
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  if (firedAlertsHydratedDayKey !== keyPrefix) {
    state.firedToday = loadFiredAlerts(keyPrefix);
    firedAlertsHydratedDayKey = keyPrefix;
  }
}

const PRIMARY_ALERT_STATION_IDS = new Set(["subh", "fajr", "dhuhr", "maghrib"]);
const SECONDARY_ALERT_STATION_IDS = new Set(["asr", "isha"]);

function getAlertSoundPriorityRank(mode) {
  if (!mode || mode === "off") return 0;
  return isAdhanClipMode(mode) ? 3 : 2;
}

function getAlertStationPriorityRank(station) {
  const rawId = getBaseAlertStationId(station);
  const id = typeof rawId === "string" ? rawId.trim().toLowerCase() : "";
  if (PRIMARY_ALERT_STATION_IDS.has(id)) return 2;
  if (SECONDARY_ALERT_STATION_IDS.has(id)) return 1;
  return 0;
}

function pickWinningAlertStation(candidates, prefs, { isPreAlert = false } = {}) {
  let best = null;
  let bestSoundRank = -1;
  let bestStationRank = -1;
  let bestMode = "off";
  for (let i = 0; i < candidates.length; i++) {
    const st = candidates[i];
    if (!st) continue;
    const mode = resolveStationSoundMode(st.id, prefs, { isPreAlert });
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
  let nextStation = null;
  const considerStation = st => {
    if (!st || !TzDate.isValidDateObj(st.time)) return;
    const t = st.time.getTime();
    if (t > nowMs && (!nextStation || t < nextStation.time.getTime())) {
      nextStation = st;
    }
  };
  alertStations.forEach(considerStation);

  if (!nextStation && alertStations.length > 0 && (!Array.isArray(stations) || stations.length > 0)) {
    const prefs = getEffectiveAlertPrefs();
    if (prefs.enabled !== false) {
      const tz = getActiveTimeZone();
      buildPreFajrSameDayAlertStations(now, prefs, tz).forEach(considerStation);
      buildNextDayAlertStations(now, prefs).forEach(considerStation);
    }
  }

  if (!nextStation) {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }

  const targetMs = nextStation.time.getTime();
  const delay = Math.min(Math.max(0, targetMs - nowMs), MAX_STATION_TIMEOUT_MS);
  if (nextStationAlertTimer !== null && nextStationAlertTargetMs === targetMs) {
    return { id: nextStation.id, time: targetMs, delay };
  }
  if (nextStationAlertTimer !== null) {
    clearTimeout(nextStationAlertTimer);
  }
  nextStationAlertTargetMs = targetMs;
  nextStationAlertTimer = setTimeout(() => {
    nextStationAlertTimer = null;
    nextStationAlertTargetMs = null;
    coreHooks.tickWorshipClock?.();
  }, delay);
  return { id: nextStation.id, time: targetMs, delay };
}

function checkStationNotifications(now, stations, prebuiltAlertStations = null) {
  ensureFiredAlertsLoaded(now);
  const timezone = getActiveTimeZone();
  const keyPrefix = TzDate.getCivilDateKey(now, timezone);
  const validDayKeys = getValidFiredAlertDayKeys(keyPrefix);
  const alertStations = Array.isArray(prebuiltAlertStations)
    ? prebuiltAlertStations
    : buildAlertStations(now, stations);
  let changed = false;
  const firedMainStations = [];
  const firedPreAlertStations = [];
  const firedTags = [];
  alertStations.forEach(st => {
    if (!st || !TzDate.isValidDateObj(st.time)) return;
    const elapsed = now.getTime() - st.time.getTime();
    if (elapsed < 0 || elapsed > ALERT_CATCHUP_MS) return;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    if (!validDayKeys.includes(stationDayKey)) validDayKeys.push(stationDayKey);
    const fk = `${stationDayKey}-${st.id}`;
    if (!state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      firedTags.push(fk);
      const baseNotifOpts = {
        icon: "./assets/icons/icon-192.png",
        tag: fk,
        dir: "rtl",
        lang: "ar"
      };
      if (st.isPreAlert) {
        firedPreAlertStations.push(st);
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          ...baseNotifOpts,
          body: formatPreAlertBody(st, targetFmt),
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else if (st.isHijriOccasion) {
        firedMainStations.push(st);
        showPrayerNotification(st.title || "مفاتيح الجنان — تذكير بمناسبة هجرية", {
          ...baseNotifOpts,
          body: st.body || st.name,
          data: { url: st.url || "./calendar.html", stationId: st.id, stationName: st.name, isPreAlert: false, isHijriOccasion: true }
        });
      } else {
        firedMainStations.push(st);
        const clickUrl = OBLIGATORY_CLICK_ADHAN_SET.has(st.id)
          ? `./index.html?playAdhan=${encodeURIComponent(st.id)}`
          : "./index.html";
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          ...baseNotifOpts,
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          data: { url: clickUrl, stationId: st.id, stationName: st.name, isPreAlert: false }
        });
      }
    }
  });
  if (firedTags.length > 0) {
    notifyServiceWorkerAlertFired(firedTags, keyPrefix, validDayKeys);
  }
  if (changed) {
    const prefs = getEffectiveAlertPrefs();
    const hasMain = firedMainStations.length > 0;
    const picked = hasMain
      ? pickWinningAlertStation(firedMainStations, prefs, { isPreAlert: false })
      : pickWinningAlertStation(firedPreAlertStations, prefs, { isPreAlert: true });
    const targetStation = picked.station;
    const resolvedMode = picked.mode;
    if (resolvedMode !== "off") {
      const isAdhan = Boolean(isAdhanClipMode(resolvedMode));
      if (hasMain && targetStation && isAdhan) {
        Promise.resolve(
          playAdhanClip(resolvedMode, {
            fromUserGesture: false,
            stationId: targetStation.id,
            stationName: targetStation.name
          })
        ).catch(() => {});
      } else {
        playAlertChime(resolvedMode, {
          fromUserGesture: false,
          stationName: targetStation ? targetStation.name : ""
        });
      }
    }
    saveFiredAlerts(state.firedToday, keyPrefix, validDayKeys);
  }
}

function runForegroundAlertCycle(now, coreStations, { syncSw = false } = {}) {
  const alertStations = buildAlertStations(now, coreStations);
  checkStationNotifications(now, coreStations, alertStations);
  scheduleNextStationAlert(now, coreStations, alertStations);
  if (syncSw) {
    syncScheduleToServiceWorker(now, coreStations, false, alertStations);
  }
  return alertStations;
}

Object.assign(lazyHooks, {
  checkStationNotifications,
  scheduleNextStationAlert,
  syncScheduleToServiceWorker,
  runForegroundAlertCycle
});

export {
  MAJOR_HIJRI_OCCASIONS,
  isExcusedModeActiveForToday,
  buildHijriOccasionAlertsForDate,
  scheduleNextStationAlert,
  checkStationNotifications,
  runForegroundAlertCycle,
  getAlertSpecialStations,
  buildAlertStations,
  buildSwSchedulePayload,
  syncScheduleToServiceWorker,
  syncAlertScheduleFromState
};
