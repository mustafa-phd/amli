// Lazy ES module: shared background prayer alert schedule sync (loaded on demand from non-times pages).
import TzDate from "./tz-date.js";
import WorshipSchedule from "./worship-schedule.js";
import {
  state,
  coreHooks,
  lazyHooks,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  formatArCount,
  isAdhanClipMode,
  resolveStationSoundMode,
  OBLIGATORY_ALERT_SOUND_KEYS
} from "./state.js";
import {
  getActiveTimeZone,
  getEffectiveAlertPrefs,
  fmtTime,
  showPrayerNotification,
  playAlertChime,
  playAdhanClip
} from "./core-app.js";
import { worshipCache, getBaseTimes, getCachedBaseTimes, isWorshipCacheValid, buildWorshipStations } from "./worship-engine.js";

const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "layl", "sahar"
]);

const NOCTURNAL_ALERT_STATION_IDS = new Set([
  "maghrib", "nafila_maghrib", "ghufayla", "isha", "watira",
  "midnight", "layl", "sahar", "eve_deeds"
]);

const MORNING_ALERT_STATION_IDS = new Set([
  "fajr", "subh", "imsak", "nafila_fajr", "bayn"
]);

function isNocturnalAlertStation(st) {
  if (!st || typeof st !== "object") return false;
  const baseId = st.isPreAlert && st.baseStationId ? st.baseStationId : st.id;
  return NOCTURNAL_ALERT_STATION_IDS.has(baseId);
}

function resolveAlertStationTagDayKey(st, timezone) {
  const refTime = (st && st.isPreAlert && TzDate.isValidDateObj(st.targetTime)) ? st.targetTime : st.time;
  if (!isNocturnalAlertStation(st)) {
    if (st && TzDate.isValidDateObj(st.dayAnchor)) {
      return TzDate.getCivilDateKey(st.dayAnchor, timezone);
    }
    const baseId = st && st.isPreAlert && st.baseStationId ? st.baseStationId : (st && st.id);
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
  return `${prefs.enabled !== false ? 1 : 0}|${Number(prefs.preAlertMinutes) || 0}|${prefs.fajr ? 1 : 0}${prefs.shuruq ? 1 : 0}${prefs.dhuhr ? 1 : 0}${prefs.asr ? 1 : 0}${prefs.maghrib ? 1 : 0}${prefs.isha ? 1 : 0}${prefs.imsak ? 1 : 0}${prefs.midnight ? 1 : 0}${prefs.extraStations ? 1 : 0}`;
}

function collectAlertStationsFromList(stations, specials, prefs) {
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
  const cacheKey = `${worshipCache.key || ""}|${worshipCache.revision || 0}|${serializeAlertPrefsForCache(prefs)}`;
  if (
    alertStationsCache.key === cacheKey &&
    alertStationsCache.stationsRef === stations &&
    alertStationsCache.specialsRef === specials
  ) {
    return alertStationsCache.result;
  }

  const result = collectAlertStationsFromList(stations, specials, prefs);
  result.sort((a, b) => a.time.getTime() - b.time.getTime());
  alertStationsCache.key = cacheKey;
  alertStationsCache.stationsRef = stations;
  alertStationsCache.specialsRef = specials;
  alertStationsCache.result = result;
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
  return collectAlertStationsFromList(dayCore, daySpecials, prefs);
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

const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const MAX_STATION_TIMEOUT_MS = 2147483647;
let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let firedAlertsHydratedDayKey = null;

function loadFiredAlerts(todayKey) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const prefixes = getValidFiredAlertDayKeys(todayKey).map(k => `${k}-`);
      Object.keys(raw).forEach(k => {
        if (raw[k] && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) out[k] = true;
      });
    }
  } catch {}
  return out;
}

function saveFiredAlerts(firedMap, todayKey, extraValidDayKeys = null) {
  const pruned = {};
  const validSet = new Set(getValidFiredAlertDayKeys(todayKey));
  if (Array.isArray(extraValidDayKeys)) {
    extraValidDayKeys.forEach(k => { if (typeof k === "string" && k) validSet.add(k); });
  }
  const prefixes = Array.from(validSet).map(k => `${k}-`);
  Object.keys(firedMap || {}).forEach(k => {
    if (firedMap[k] && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) pruned[k] = true;
  });
  try {
    localStorage.setItem(FIRED_ALERTS_KEY, JSON.stringify(pruned));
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
  const rawId = station && typeof station.id === "string"
    ? (station.isPreAlert && station.baseStationId ? station.baseStationId : station.id)
    : "";
  const id = rawId.trim().toLowerCase();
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
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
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
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const elapsed = now.getTime() - st.time.getTime();
    if (elapsed < 0 || elapsed > ALERT_CATCHUP_MS) return;
    const stationDayKey = resolveAlertStationTagDayKey(st, timezone);
    if (!validDayKeys.includes(stationDayKey)) validDayKeys.push(stationDayKey);
    const fk = `${stationDayKey}-${st.id}`;
    if (!state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      firedTags.push(fk);
      if (st.isPreAlert) {
        firedPreAlertStations.push(st);
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          body: `بعد ${formatArCount(st.preAlertMinutes, { one: "دقيقة واحدة", two: "دقيقتين", few: "دقائق", many: "دقيقة", other: "دقيقة" })} يحين وقت ${st.name} (${targetFmt})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else {
        firedMainStations.push(st);
        const clickUrl = OBLIGATORY_CLICK_ADHAN_SET.has(st.id)
          ? `./index.html?playAdhan=${encodeURIComponent(st.id)}`
          : "./index.html";
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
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
  scheduleNextStationAlert,
  checkStationNotifications,
  runForegroundAlertCycle,
  getAlertSpecialStations,
  buildAlertStations,
  buildSwSchedulePayload,
  syncScheduleToServiceWorker,
  syncAlertScheduleFromState
};
