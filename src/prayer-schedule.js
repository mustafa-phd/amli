// Prayer time calculation and due-reminder scheduling for Web Push backend.
// Reuses the repository's adhan.umd.min.js so backend and client calculations match.

import "../adhan.umd.min.js";

const adhan = globalThis.adhan;

export const DEFAULT_DISPATCH_WINDOW_MS = 2 * 60 * 1000; // 2-minute window for 1-minute cron

export function normalizeBackendCalcSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const custom = s.customAngles && typeof s.customAngles === "object" ? s.customAngles : {};
  const adj = s.adjustments && typeof s.adjustments === "object" ? s.adjustments : {};
  const clampNum = (v, min, max, fallback) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  };
  return {
    method: typeof s.method === "string" && s.method ? s.method : "Jafari",
    customAngles: {
      fajr: clampNum(custom.fajr, 10, 22, 16),
      maghrib: clampNum(custom.maghrib, 0, 10, 4.5),
      isha: clampNum(custom.isha, 10, 22, 14),
    },
    highLatitudeRule: typeof s.highLatitudeRule === "string" ? s.highLatitudeRule : "recommended",
    madhab: s.madhab === "Hanafi" ? "Hanafi" : "Shafi",
    adjustments: {
      fajr: clampNum(adj.fajr, -30, 30, 0),
      sunrise: clampNum(adj.sunrise, -30, 30, 0),
      dhuhr: clampNum(adj.dhuhr, -30, 30, 0),
      asr: clampNum(adj.asr, -30, 30, 0),
      maghrib: clampNum(adj.maghrib, -30, 30, 0),
      isha: clampNum(adj.isha, -30, 30, 0),
    },
  };
}

export function buildAdhanParams(coords, calcSettings) {
  const s = normalizeBackendCalcSettings(calcSettings);
  let params;
  if (s.method === "Jafari") {
    params = adhan.CalculationMethod.Tehran();
    params.fajrAngle = 16;
    params.maghribAngle = 4.5;
    params.ishaAngle = 14;
  } else if (s.method === "Other") {
    params = adhan.CalculationMethod.Other();
    params.fajrAngle = s.customAngles.fajr;
    params.maghribAngle = s.customAngles.maghrib;
    params.ishaAngle = s.customAngles.isha;
  } else if (typeof adhan.CalculationMethod[s.method] === "function") {
    params = adhan.CalculationMethod[s.method]();
  } else {
    params = adhan.CalculationMethod.Tehran();
    params.fajrAngle = 16;
    params.maghribAngle = 4.5;
    params.ishaAngle = 14;
  }

  if (s.highLatitudeRule === "recommended") {
    params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  } else if (adhan.HighLatitudeRule[s.highLatitudeRule]) {
    params.highLatitudeRule = adhan.HighLatitudeRule[s.highLatitudeRule];
  } else {
    params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  }

  params.madhab = s.madhab === "Hanafi" ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  params.adjustments = { ...s.adjustments };
  return params;
}

const EPOCH_DATE = new Date(0);
export const TIMEZONE_CACHE_LIMIT = 64;

const validatedTimeZoneCache = new Map();
const dateKeyFormatterCache = new Map();
const arabicTimeFormatterCache = new Map();

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet(cache, key, value, maxEntries = TIMEZONE_CACHE_LIMIT) {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

export function getTimezoneCacheStats() {
  return {
    validatedTimeZones: validatedTimeZoneCache.size,
    dateKeyFormatters: dateKeyFormatterCache.size,
    arabicTimeFormatters: arabicTimeFormatterCache.size,
  };
}

export function resetTimezoneCachesForTesting() {
  validatedTimeZoneCache.clear();
  dateKeyFormatterCache.clear();
  arabicTimeFormatterCache.clear();
}

export function safeTimeZone(tz) {
  if (typeof tz !== "string") return "UTC";
  const trimmed = tz.trim();
  if (!trimmed || trimmed === "UTC") return "UTC";

  const cached = lruGet(validatedTimeZoneCache, trimmed);
  if (cached !== undefined) return cached;

  let resolved = "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed }).format(EPOCH_DATE);
    resolved = trimmed;
  } catch {
    resolved = "UTC";
  }

  lruSet(validatedTimeZoneCache, trimmed, resolved);
  return resolved;
}

export function getLocalDateKey(date, timeZone) {
  const tz = safeTimeZone(timeZone);
  let formatter = lruGet(dateKeyFormatterCache, tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    lruSet(dateKeyFormatterCache, tz, formatter);
  }
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value || "1970";
  const month = parts.find((p) => p.type === "month")?.value || "01";
  const day = parts.find((p) => p.type === "day")?.value || "01";
  return `${year}-${month}-${day}`;
}

export function formatArabicTime(date, timeZone) {
  const tz = safeTimeZone(timeZone);
  try {
    let formatter = lruGet(arabicTimeFormatterCache, tz);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("ar", {
        timeZone: tz,
        hour: "numeric",
        minute: "2-digit",
      });
      lruSet(arabicTimeFormatterCache, tz, formatter);
    }
    return formatter.format(date);
  } catch {
    return date.toISOString().slice(11, 16);
  }
}

/**
 * Computes the list of enabled prayer stations for a given subscriber and date.
 */
export function computeSubscriberPrayers(record, date) {
  const coords = new adhan.Coordinates(record.lat, record.lng);
  const params = buildAdhanParams(coords, record.calcSettings);
  const pt = new adhan.PrayerTimes(coords, date, params);
  const prefs = record.prefs || {};

  const stations = [
    { id: "fajr", name: "صلاة الفجر", time: pt.fajr },
  ];

  if (prefs.showShuruq) {
    stations.push({ id: "shuruq", name: "الشروق", time: pt.sunrise });
  }

  stations.push({ id: "dhuhr", name: "صلاة الظهر", time: pt.dhuhr });

  if (prefs.showAsrFadila) {
    stations.push({ id: "asr", name: "صلاة العصر (فضيلة)", time: pt.asr });
  }

  stations.push({ id: "maghrib", name: "صلاة المغرب", time: pt.maghrib });

  if (prefs.showIshaOpt) {
    stations.push({ id: "isha", name: "صلاة العشاء", time: pt.isha });
  }

  return stations.filter((s) => s.time instanceof Date && !Number.isNaN(s.time.getTime()));
}

/**
 * Returns prayer notifications due within [0, windowMs) before `now` that have not yet been sent.
 * Checks both `now` and adjacent UTC days to safely handle timezone offsets near midnight.
 */
export function findDuePrayers(record, now = new Date(), windowMs = DEFAULT_DISPATCH_WINDOW_MS) {
  const tz = safeTimeZone(record.timezone);
  const nowMs = now.getTime();
  const lastSent = record.lastSent && typeof record.lastSent === "object" ? record.lastSent : {};

  // Check yesterday, today, and tomorrow in UTC to cover all UTC-12..UTC+14 offsets
  const candidateDates = [
    new Date(nowMs - 24 * 3600 * 1000),
    now,
    new Date(nowMs + 24 * 3600 * 1000),
  ];

  const seenKeys = new Set();
  const due = [];

  for (const d of candidateDates) {
    const stations = computeSubscriberPrayers(record, d);
    for (const st of stations) {
      const elapsed = nowMs - st.time.getTime();
      if (elapsed >= 0 && elapsed < windowMs) {
        const localDay = getLocalDateKey(st.time, tz);
        const dedupKey = `${localDay}:${st.id}`;
        if (seenKeys.has(dedupKey) || lastSent[dedupKey]) continue;
        seenKeys.add(dedupKey);
        const timeText = formatArabicTime(st.time, tz);
        due.push({
          dedupKey,
          prayerId: st.id,
          name: st.name,
          time: st.time,
          payload: {
            title: `مفاتيح الجنان — ${st.name}`,
            body: `حان الآن وقت ${st.name} (${timeText})`,
            tag: `mafatih-push-${dedupKey}`,
            prayerId: st.id,
            url: "./index.html",
          },
        });
      }
    }
  }

  return due;
}

/**
 * Prunes lastSent entries older than 2 days relative to `now` to keep KV records compact.
 */
export function pruneLastSent(lastSent, now = new Date(), timeZone = "UTC") {
  if (!lastSent || typeof lastSent !== "object") return {};
  const today = getLocalDateKey(now, timeZone);
  const yesterday = getLocalDateKey(new Date(now.getTime() - 24 * 3600 * 1000), timeZone);
  const tomorrow = getLocalDateKey(new Date(now.getTime() + 24 * 3600 * 1000), timeZone);
  const keepDays = new Set([yesterday, today, tomorrow]);
  const out = {};
  for (const [k, v] of Object.entries(lastSent)) {
    const dayPart = k.split(":")[0];
    if (keepDays.has(dayPart) && v) {
      out[k] = v;
    }
  }
  return out;
}
