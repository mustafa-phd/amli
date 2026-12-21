/**
 * Lightweight shared sunset & Fajr boundary provider module.
 * Depends on astro-engine.js, tz-date.js, calc-config.js, and state.js (acyclic).
 * Provides a single cached source of truth for today's sunset, Fajr,
 * previous sunset, and next Fajr across shell pages.
 */
import AstroEngine from "./astro-engine.js";
import TzDate from "./tz-date.js";
import { coreHooks } from "./state.js";
import {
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
  serializeNormalizedCalcSettingsKey,
  serializeCalcSettingsKey,
  pickValidSunset,
  resolveIslamicDayContext
} from "./calc-config.js";

export {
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
  resolveIslamicDayContext
};

const MAX_CACHE_ENTRIES = 16;
const boundaryCache = new Map();

function resolveCoords(coords) {
  if (!coords || typeof coords !== "object") return null;
  const rawLat = coords.lat ?? coords.latitude;
  const rawLng = coords.lng ?? coords.longitude;
  if (rawLat === null || rawLat === undefined || rawLat === "" || rawLng === null || rawLng === undefined || rawLng === "") return null;
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

export function getSunsetBoundaries(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
  const resolved = resolveCoords(coords);
  if (!resolved) return null;
  const ref = TzDate.toSafeDate(now);
  const tz = TzDate.normalizeTimeZone(timeZone);
  const normalizedSettings = normalizeCalcSettings(calcSettings);
  const dateKey = TzDate.getCivilDateKey(ref, tz);
  const key = `${dateKey}|${tz}|${resolved.lat},${resolved.lng}|${serializeNormalizedCalcSettingsKey(normalizedSettings)}`;

  if (boundaryCache.has(key)) return boundaryCache.get(key);

  const params = AstroEngine.buildParameters(resolved, normalizedSettings);
  const schedule = AstroEngine.computeDaySchedule(resolved, ref, params, tz ? { timeZone: tz } : undefined);
  const { pt = null, sunnah = null, ongoingNight = null } = schedule || {};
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
    sunnah,
    ongoingNight,
    prevSunnah: ongoingNight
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
  const refMs = ref.getTime();
  if (TzDate.isValidDateObj(today.prevSunset) && today.prevSunset.getTime() > refMs) return today.prevSunset;
  if (TzDate.isValidDateObj(today.sunset) && today.sunset.getTime() > refMs) return today.sunset;
  const tz = TzDate.normalizeTimeZone(timeZone);
  const tomorrow = getSunsetBoundaries(TzDate.shiftCalendarDate(ref, 1, tz), coords, calcSettings, tz);
  if (tomorrow && TzDate.isValidDateObj(tomorrow.sunset) && tomorrow.sunset.getTime() > refMs) return tomorrow.sunset;
  return null;
}

export function invalidateSunsetBoundaryCache() {
  boundaryCache.clear();
}

Object.assign(coreHooks, {
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache
});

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
