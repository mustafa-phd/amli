/**
 * Lightweight shared sunset & Fajr boundary provider module.
 * Depends ONLY on astro-engine.js and tz-date.js (acyclic).
 * Provides a single cached source of truth for today's sunset, Fajr,
 * previous sunset, and next Fajr across all five static pages.
 */
import AstroEngine from "./astro-engine.js";
import TzDate from "./tz-date.js";

const DEFAULT_BOUNDARY_CALC_SETTINGS = Object.freeze({
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 })
});

const MAX_CACHE_ENTRIES = 16;
const boundaryCache = new Map();

function isValidDateObj(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function toSafeDate(date) {
  if (isValidDateObj(date)) return date;
  if (date !== undefined && date !== null) {
    const parsed = new Date(date);
    if (isValidDateObj(parsed)) return parsed;
  }
  return new Date();
}

function resolveCoords(coords) {
  if (!coords || typeof coords !== "object") return null;
  const lat = Number(coords.lat ?? coords.latitude);
  const lng = Number(coords.lng ?? coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function normalizeBoundaryCalcSettings(settings) {
  const src = settings && typeof settings === "object" ? settings : DEFAULT_BOUNDARY_CALC_SETTINGS;
  const rawAngles = src.customAngles && typeof src.customAngles === "object"
    ? src.customAngles
    : DEFAULT_BOUNDARY_CALC_SETTINGS.customAngles;
  const rawAdj = src.adjustments && typeof src.adjustments === "object"
    ? src.adjustments
    : DEFAULT_BOUNDARY_CALC_SETTINGS.adjustments;
  return {
    method: typeof src.method === "string" && src.method ? src.method : DEFAULT_BOUNDARY_CALC_SETTINGS.method,
    customAngles: {
      fajr: Number.isFinite(Number(rawAngles.fajr)) ? Number(rawAngles.fajr) : DEFAULT_BOUNDARY_CALC_SETTINGS.customAngles.fajr,
      maghrib: Number.isFinite(Number(rawAngles.maghrib)) ? Number(rawAngles.maghrib) : DEFAULT_BOUNDARY_CALC_SETTINGS.customAngles.maghrib,
      isha: Number.isFinite(Number(rawAngles.isha)) ? Number(rawAngles.isha) : DEFAULT_BOUNDARY_CALC_SETTINGS.customAngles.isha
    },
    highLatitudeRule: typeof src.highLatitudeRule === "string" && src.highLatitudeRule
      ? src.highLatitudeRule
      : DEFAULT_BOUNDARY_CALC_SETTINGS.highLatitudeRule,
    madhab: src.madhab === "Hanafi" ? "Hanafi" : "Shafi",
    adjustments: {
      fajr: Number.isFinite(Number(rawAdj.fajr)) ? Math.trunc(Number(rawAdj.fajr)) : 0,
      sunrise: Number.isFinite(Number(rawAdj.sunrise)) ? Math.trunc(Number(rawAdj.sunrise)) : 0,
      dhuhr: Number.isFinite(Number(rawAdj.dhuhr)) ? Math.trunc(Number(rawAdj.dhuhr)) : 0,
      asr: Number.isFinite(Number(rawAdj.asr)) ? Math.trunc(Number(rawAdj.asr)) : 0,
      maghrib: Number.isFinite(Number(rawAdj.maghrib)) ? Math.trunc(Number(rawAdj.maghrib)) : 0,
      isha: Number.isFinite(Number(rawAdj.isha)) ? Math.trunc(Number(rawAdj.isha)) : 0
    }
  };
}

function serializeCalcSettingsKey(settings) {
  const s = normalizeBoundaryCalcSettings(settings);
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha}`;
}

export function buildBoundaryCacheKey(now, coords, calcSettings, timeZone = "") {
  const resolved = resolveCoords(coords);
  if (!resolved) return null;
  const ref = toSafeDate(now);
  const tz = TzDate.normalizeTimeZone(timeZone);
  const dateKey = TzDate.getCivilDateKey(ref, tz);
  const calcKey = serializeCalcSettingsKey(calcSettings);
  return `${dateKey}|${tz}|${resolved.lat},${resolved.lng}|${calcKey}`;
}

function pickValidSunset(pt) {
  if (!pt || typeof pt !== "object") return null;
  if (isValidDateObj(pt.sunset)) return pt.sunset;
  if (isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function getSunsetBoundaries(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
  const resolved = resolveCoords(coords);
  if (!resolved) return null;
  const ref = toSafeDate(now);
  const tz = TzDate.normalizeTimeZone(timeZone);
  const normalizedSettings = normalizeBoundaryCalcSettings(calcSettings);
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
    fajr: pt && isValidDateObj(pt.fajr) ? pt.fajr : null,
    prevSunset: schedule && isValidDateObj(schedule.prevSunset) ? schedule.prevSunset : null,
    nextFajr: schedule && isValidDateObj(schedule.nextFajr) ? schedule.nextFajr : null,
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
  const ref = toSafeDate(now);
  const today = getSunsetBoundaries(ref, coords, calcSettings, timeZone);
  if (!today) return null;
  if (isValidDateObj(today.sunset) && today.sunset.getTime() > ref.getTime()) {
    return today.sunset;
  }
  const tz = TzDate.normalizeTimeZone(timeZone);
  const nextDate = TzDate.shiftCalendarDate(ref, 1, tz);
  const tomorrow = getSunsetBoundaries(nextDate, coords, calcSettings, tz);
  if (tomorrow && isValidDateObj(tomorrow.sunset) && tomorrow.sunset.getTime() > ref.getTime()) {
    return tomorrow.sunset;
  }
  return null;
}

export function invalidateSunsetBoundaryCache() {
  boundaryCache.clear();
}

const SunsetBoundary = {
  DEFAULT_BOUNDARY_CALC_SETTINGS,
  normalizeBoundaryCalcSettings,
  buildBoundaryCacheKey,
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache
};

if (typeof globalThis !== "undefined") {
  globalThis.SunsetBoundary = SunsetBoundary;
}

export default SunsetBoundary;
