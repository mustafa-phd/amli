// Lazy ES module: shared background prayer alert schedule sync (loaded on demand from non-times pages).
import TzDate from "./tz-date.js";
import WorshipSchedule from "./worship-schedule.js";
import { state, ALERT_CATCHUP_MS, formatArCount } from "./state.js";
import { getActiveTimeZone, getEffectiveAlertPrefs, fmtTime } from "./core-app.js";
import { worshipCache, getBaseTimes, getCachedBaseTimes, isWorshipCacheValid, buildWorshipStations } from "./worship-engine.js";

const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "layl", "sahar"
]);

let lastSwScheduleSig = null;
let lastSwSchedulePayload = null;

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

function getStationAlertPrefKey(stationId) {
  if (stationId === "subh") return "fajr";
  if (stationId === "shuruq") return "shuruq";
  if (stationId === "dhuhr") return "dhuhr";
  if (stationId === "asr") return "asr";
  if (stationId === "maghrib") return "maghrib";
  if (stationId === "isha") return "isha";
  if (stationId === "imsak") return "imsak";
  if (stationId === "midnight") return "midnight";
  if (EXTRA_ALERT_STATION_IDS.has(stationId)) return "extraStations";
  return null;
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
  const specials = getAlertSpecialStations(now);

  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

  if (prefs.shuruq && !byId.has("shuruq") && specials.shuruq && specials.shuruq.time) {
    byId.set("shuruq", specials.shuruq);
  }
  if (prefs.imsak && !byId.has("imsak") && specials.imsak && specials.imsak.time) {
    byId.set("imsak", specials.imsak);
  }
  if (prefs.midnight && !byId.has("midnight") && specials.midnight && specials.midnight.time) {
    byId.set("midnight", specials.midnight);
  }

  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id)) return;
      if (!st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time
      });
    });
  }

  result.sort((a, b) => a.time.getTime() - b.time.getTime());
  return result;
}

function buildCivilDayAlertStations(targetDate, prefs, tz) {
  if (!prefs || prefs.enabled === false) return [];
  const dayBase = getBaseTimes(targetDate, undefined, tz);
  if (!dayBase || !dayBase.pt || !dayBase.sunnah) return [];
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
    showIshaOpt: Boolean(state.showIshaOpt)
  });
  const daySpecials = WorshipSchedule.buildAlertSpecialStations(dayBase.pt, dayBase.sunnah, null, false);
  const byId = new Map();
  dayCore.forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });
  if (prefs.shuruq && !byId.has("shuruq") && daySpecials.shuruq && daySpecials.shuruq.time) {
    byId.set("shuruq", daySpecials.shuruq);
  }
  if (prefs.imsak && !byId.has("imsak") && daySpecials.imsak && daySpecials.imsak.time) {
    byId.set("imsak", daySpecials.imsak);
  }
  if (prefs.midnight && !byId.has("midnight") && daySpecials.midnight && daySpecials.midnight.time) {
    byId.set("midnight", daySpecials.midnight);
  }
  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id)) return;
      if (!st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time
      });
    });
  }
  return result;
}

function buildNextDayAlertStations(now, prefs) {
  if (!prefs || prefs.enabled === false) return [];
  const tz = getActiveTimeZone();
  const nextDay = TzDate.shiftCalendarDate(now, 1, tz);
  return buildCivilDayAlertStations(nextDay, prefs, tz);
}

function buildPreFajrSameDayAlertStations(now, prefs, tz) {
  if (!prefs || prefs.enabled === false) return [];
  const todayBase = getBaseTimes(now, undefined, tz);
  if (!todayBase || !todayBase.pt || !TzDate.isValidDateObj(todayBase.pt.fajr)) return [];
  const isBeforePrevSunset = TzDate.isValidDateObj(todayBase.prevSunset) && now < todayBase.prevSunset;
  if (isBeforePrevSunset || now >= todayBase.pt.fajr) return [];
  return buildCivilDayAlertStations(now, prefs, tz);
}

function buildSwSchedulePayload(now, stations, prebuiltAlertStations = null) {
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const validDayKeySet = new Set(getValidFiredAlertDayKeys(dayKey));
  const prefs = getEffectiveAlertPrefs();
  const currentAlerts = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const sameDayAlerts = (prefs.enabled !== false && currentAlerts.length > 0)
    ? buildPreFajrSameDayAlertStations(now, prefs, timezone)
    : [];
  const nextDayAlerts = (prefs.enabled !== false && currentAlerts.length > 0) ? buildNextDayAlertStations(now, prefs) : [];
  const combinedAlerts = (sameDayAlerts.length || nextDayAlerts.length)
    ? [...currentAlerts, ...sameDayAlerts, ...nextDayAlerts]
    : currentAlerts;
  const seenTags = new Set();
  const items = [];
  combinedAlerts.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const stationDayKey = TzDate.getCivilDateKey(st.time, timezone);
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
        body: `بعد ${formatArCount(st.preAlertMinutes, { one: "دقيقة واحدة", two: "دقيقتين", few: "دقائق", many: "دقيقة", other: "دقيقة" })} يحين وقت ${st.name} (${targetFmt})`,
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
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
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const preSig = `${dayKey}|${timezone}|${prefs.preAlertMinutes || 0}|${alertStations.map(st => {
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

export {
  getStationAlertPrefKey,
  getAlertSpecialStations,
  buildAlertStations,
  buildSwSchedulePayload,
  syncScheduleToServiceWorker,
  notifyServiceWorkerAlertFired,
  syncAlertScheduleFromState
};
