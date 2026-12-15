/**
 * Lightweight shared sunset & Fajr boundary provider module.
 * Depends ONLY on astro-engine.js and tz-date.js (acyclic).
 * Provides a single cached source of truth for today's sunset, Fajr,
 * previous sunset, and next Fajr across all five static pages.
 */
import AstroEngine, {
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_METHOD_IDS,
  HIGH_LATITUDE_RULE_IDS,
  ASR_MADHAB_IDS
} from "./astro-engine.js";
import TzDate from "./tz-date.js";

export {
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_METHOD_IDS,
  HIGH_LATITUDE_RULE_IDS,
  ASR_MADHAB_IDS
};

const VALID_CALC_METHOD_IDS = new Set(CALC_METHOD_IDS);
const VALID_HIGH_LAT_RULES = new Set(HIGH_LATITUDE_RULE_IDS);
const VALID_ASR_MADHABS = new Set(ASR_MADHAB_IDS);

export const DEFAULT_CALC_SETTINGS = Object.freeze({
  version: CALC_SETTINGS_VERSION,
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 })
});

export function cloneDefaultCalcSettings() {
  return {
    version: CALC_SETTINGS_VERSION,
    method: DEFAULT_CALC_SETTINGS.method,
    customAngles: { ...DEFAULT_CALC_SETTINGS.customAngles },
    highLatitudeRule: DEFAULT_CALC_SETTINGS.highLatitudeRule,
    madhab: DEFAULT_CALC_SETTINGS.madhab,
    adjustments: { ...DEFAULT_CALC_SETTINGS.adjustments }
  };
}

const MAX_CACHE_ENTRIES = 16;
const boundaryCache = new Map();

function resolveCoords(coords) {
  if (!coords || typeof coords !== "object") return null;
  const lat = Number(coords.lat ?? coords.latitude);
  const lng = Number(coords.lng ?? coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function parseCalcNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
  if (typeof raw !== "string") return NaN;
  const cleaned = raw
    .trim()
    .replace(/[٠-٩]/g, ch => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, ch => String(ch.charCodeAt(0) - 0x06F0))
    .replace(/[−–—]/g, "-")
    .replace(/[٫،,]/g, ".");
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

export function clampAngle(raw, fallback) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(CALC_ANGLE_MAX, Math.max(CALC_ANGLE_MIN, num));
  return Math.round(clamped * 100) / 100;
}

export function clampOffset(raw) {
  const num = parseCalcNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  return rounded === 0 ? 0 : rounded;
}

export function normalizeCalcSettings(raw) {
  const def = cloneDefaultCalcSettings();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return def;

  const method = typeof raw.method === "string" && VALID_CALC_METHOD_IDS.has(raw.method)
    ? raw.method
    : def.method;
  const highLatitudeRule = typeof raw.highLatitudeRule === "string" && VALID_HIGH_LAT_RULES.has(raw.highLatitudeRule)
    ? raw.highLatitudeRule
    : def.highLatitudeRule;
  const madhab = typeof raw.madhab === "string" && VALID_ASR_MADHABS.has(raw.madhab)
    ? raw.madhab
    : def.madhab;

  const rawAngles = raw.customAngles && typeof raw.customAngles === "object" ? raw.customAngles : {};
  const customAngles = {
    fajr: clampAngle(rawAngles.fajr, def.customAngles.fajr),
    maghrib: clampAngle(rawAngles.maghrib, def.customAngles.maghrib),
    isha: clampAngle(rawAngles.isha, def.customAngles.isha)
  };

  const rawAdj = raw.adjustments && typeof raw.adjustments === "object" ? raw.adjustments : {};
  const adjustments = {
    fajr: clampOffset(rawAdj.fajr),
    sunrise: clampOffset(rawAdj.sunrise),
    dhuhr: clampOffset(rawAdj.dhuhr),
    asr: clampOffset(rawAdj.asr),
    maghrib: clampOffset(rawAdj.maghrib),
    isha: clampOffset(rawAdj.isha),
    nightPrayer: clampOffset(rawAdj.nightPrayer)
  };

  return {
    version: CALC_SETTINGS_VERSION,
    method,
    customAngles,
    highLatitudeRule,
    madhab,
    adjustments
  };
}

export function serializeCalcSettingsKey(settings) {
  const s = normalizeCalcSettings(settings);
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha},${a.nightPrayer}`;
}

export function pickValidSunset(baseOrPt) {
  const pt = baseOrPt && baseOrPt.pt ? baseOrPt.pt : baseOrPt;
  if (!pt || typeof pt !== "object") return null;
  if (TzDate.isValidDateObj(pt.sunset)) return pt.sunset;
  if (TzDate.isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = TzDate.isValidDateObj(now) ? now : new Date(now);
  const boundary = pickValidSunset(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const prevBoundary = pickValidSunset(prevPt);
  const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
  const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
  const hasFajr = Boolean(pt && TzDate.isValidDateObj(pt.fajr));
  const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
  const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
  const civilDate = TzDate.getCivilDate(ref, timeZone);
  const shiftedCivilDate = TzDate.shiftCivilDate(civilDate, rollover);
  const shiftedGreg = TzDate.civilDateToUtcNoon(shiftedCivilDate);
  const islamicDow = shiftedCivilDate.dow;

  let nightStart = null;
  let nightEnd = null;
  if (isPreFajr) {
    nightStart = prevBoundary || (boundary ? new Date(boundary.getTime() - 86400000) : null);
    nightEnd = hasFajr ? pt.fajr : null;
  } else if (isBeforePrevSunset) {
    nightStart = prevBoundary;
    nightEnd = hasFajr ? pt.fajr : null;
  } else {
    nightStart = boundary;
    nightEnd = (nextPt && TzDate.isValidDateObj(nextPt.fajr))
      ? nextPt.fajr
      : (hasFajr ? new Date(pt.fajr.getTime() + 86400000) : null);
  }

  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset: sunsetRolled,
    isPreFajr,
    rollover,
    shiftedGreg,
    civilDate,
    shiftedCivilDate
  };
}

export function getSunsetBoundaries(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
  const resolved = resolveCoords(coords);
  if (!resolved) return null;
  const ref = TzDate.toSafeDate(now);
  const tz = TzDate.normalizeTimeZone(timeZone);
  const normalizedSettings = normalizeCalcSettings(calcSettings);
  const dateKey = TzDate.getCivilDateKey(ref, tz);
  const calcKey = serializeCalcSettingsKey(normalizedSettings);
  const key = `${dateKey}|${tz}|${resolved.lat},${resolved.lng}|${calcKey}`;

  if (boundaryCache.has(key)) {
    return boundaryCache.get(key);
  }

  const params = AstroEngine.buildParameters(resolved, normalizedSettings);
  const schedule = AstroEngine.computeDaySchedule(
    resolved,
    ref,
    params,
    tz ? { timeZone: tz } : undefined
  );
  const pt = schedule && schedule.pt ? schedule.pt : null;
  const entry = {
    key,
    dateKey,
    timeZone: tz,
    coords: resolved,
    sunset: pickValidSunset(pt),
    fajr: pt && TzDate.isValidDateObj(pt.fajr) ? pt.fajr : null,
    prevSunset: schedule && TzDate.isValidDateObj(schedule.prevSunset) ? schedule.prevSunset : null,
    nextFajr: schedule && TzDate.isValidDateObj(schedule.nextFajr) ? schedule.nextFajr : null,
    pt,
    sunnah: schedule ? schedule.sunnah : null,
    ongoingNight: schedule ? schedule.ongoingNight : null,
    prevSunnah: schedule ? schedule.ongoingNight : null
  };

  if (boundaryCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = boundaryCache.keys().next().value;
    if (oldestKey !== undefined) boundaryCache.delete(oldestKey);
  }
  boundaryCache.set(key, entry);
  return entry;
}

export function getNextSunsetBoundary(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
  const ref = TzDate.toSafeDate(now);
  const today = getSunsetBoundaries(ref, coords, calcSettings, timeZone);
  if (!today) return null;
  if (TzDate.isValidDateObj(today.prevSunset) && today.prevSunset.getTime() > ref.getTime()) {
    return today.prevSunset;
  }
  if (TzDate.isValidDateObj(today.sunset) && today.sunset.getTime() > ref.getTime()) {
    return today.sunset;
  }
  const tz = TzDate.normalizeTimeZone(timeZone);
  const nextDate = TzDate.shiftCalendarDate(ref, 1, tz);
  const tomorrow = getSunsetBoundaries(nextDate, coords, calcSettings, tz);
  if (tomorrow && TzDate.isValidDateObj(tomorrow.sunset) && tomorrow.sunset.getTime() > ref.getTime()) {
    return tomorrow.sunset;
  }
  return null;
}

export function invalidateSunsetBoundaryCache() {
  boundaryCache.clear();
}

const SunsetBoundary = {
  CALC_SETTINGS_VERSION,
  CALC_ANGLE_MIN,
  CALC_ANGLE_MAX,
  CALC_METHOD_IDS,
  HIGH_LATITUDE_RULE_IDS,
  ASR_MADHAB_IDS,
  DEFAULT_CALC_SETTINGS,
  cloneDefaultCalcSettings,
  parseCalcNumber,
  clampAngle,
  clampOffset,
  normalizeCalcSettings,
  serializeCalcSettingsKey,
  pickValidSunset,
  resolveIslamicDayContext,
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache
};

export default SunsetBoundary;
