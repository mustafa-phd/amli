import AstroEngine from "./astro-engine.js";
import TzDate from "./tz-date.js";
import { DEFAULT_CALC_SETTINGS, normalizeCalcSettings } from "./sunset-boundary.js";

function resolveEngine(engineLib) {
  const lib = engineLib || AstroEngine;
  if (!lib || typeof lib.buildParameters !== "function" || typeof lib.computeDaySchedule !== "function") {
    throw new Error("PrayerTiming requires AstroEngine (assets/js/astro-engine.js) to be loaded.");
  }
  return lib;
}

function shiftCalendarDate(date, deltaDays, timeZone = "") {
  const base = TzDate.isValidDateObj(date) ? date : new Date();
  return TzDate.shiftCalendarDate(base, deltaDays, timeZone);
}

function resolveCoordinates(coordsOrLatLng) {
  if (coordsOrLatLng && typeof coordsOrLatLng.latitude === "number" && typeof coordsOrLatLng.longitude === "number") {
    return { lat: coordsOrLatLng.latitude, lng: coordsOrLatLng.longitude, latitude: coordsOrLatLng.latitude, longitude: coordsOrLatLng.longitude };
  }
  if (coordsOrLatLng && typeof coordsOrLatLng.lat === "number" && typeof coordsOrLatLng.lng === "number") {
    return { lat: coordsOrLatLng.lat, lng: coordsOrLatLng.lng, latitude: coordsOrLatLng.lat, longitude: coordsOrLatLng.lng };
  }
  throw new Error("PrayerTiming requires valid coordinates ({ latitude, longitude } or { lat, lng }).");
}

function buildCalcParameters(coordsOrLatLng, settings, engineLib) {
  const engine = resolveEngine(engineLib);
  const coords = resolveCoordinates(coordsOrLatLng);
  const s = normalizeCalcSettings(settings);
  return engine.buildParameters(coords, s);
}

export function computeNightBoundaries(sunset, nextFajr) {
  if (!TzDate.isValidDateObj(sunset) || !TzDate.isValidDateObj(nextFajr)) {
    return {
      middleOfTheNight: new Date(NaN),
      lastThirdOfTheNight: new Date(NaN)
    };
  }
  return AstroEngine.computeNightBoundaries(sunset, nextFajr);
}

function computePrayerTimes(coordsOrLatLng, date, settings, options = {}) {
  const engine = resolveEngine(options.engine || options.astroEngine);
  const coords = resolveCoordinates(coordsOrLatLng);
  const params = options.params || buildCalcParameters(coords, settings, engine);
  const timeZone = options.timeZone || (settings && settings.timeZone) || "";
  const schedule = engine.computeDaySchedule(coords, date, params, timeZone ? { timeZone } : undefined);
  return {
    ...schedule,
    prevSunnah: schedule.ongoingNight
  };
}

function getPrayerPeriodBucket(now, baseTimes, options = {}) {
  const { pt, sunnah } = baseTimes;
  const showAsrFadila = Boolean(options.showAsrFadila);
  const showIshaOpt = Boolean(options.showIshaOpt);
  const ongoingSunnah = options.ongoingSunnah || (baseTimes && (baseTimes.ongoingSunnah || baseTimes.ongoingNight || baseTimes.prevSunnah)) || null;
  const prevSunset = options.prevSunset || (baseTimes && baseTimes.prevSunset) || null;
  if (TzDate.isValidDateObj(prevSunset) && now < prevSunset) {
    const prevGhuroobStart = new Date(prevSunset.getTime() - 15 * 60000);
    return now >= prevGhuroobStart ? 4.5 : 4;
  }
  const asrStart = showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = showIshaOpt ? pt.isha : pt.maghrib;
  const ghuroobStart = TzDate.isValidDateObj(pt.sunset) ? new Date(pt.sunset.getTime() - 15 * 60000) : null;

  if (now < pt.fajr) {
    if (ongoingSunnah && TzDate.isValidDateObj(ongoingSunnah.lastThirdOfTheNight) && now >= ongoingSunnah.lastThirdOfTheNight) {
      return -1;
    }
    if (ongoingSunnah && TzDate.isValidDateObj(ongoingSunnah.middleOfTheNight) && now >= ongoingSunnah.middleOfTheNight) {
      return -2;
    }
    return 0;
  }
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (TzDate.isValidDateObj(pt.asr) && now < pt.asr) return 3.5;
  if (ghuroobStart && now < ghuroobStart) return 4;
  if (now < pt.sunset) return 4.5;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (TzDate.isValidDateObj(pt.isha) && now < pt.isha) return 6.5;
  if (now < sunnah.middleOfTheNight) return 7;
  if (sunnah.lastThirdOfTheNight && now < sunnah.lastThirdOfTheNight) return 8;
  return 9;
}

const PrayerTiming = {
  DEFAULT_TIMING_SETTINGS: DEFAULT_CALC_SETTINGS,
  shiftCalendarDate,
  buildCalcParameters,
  computeNightBoundaries,
  computePrayerTimes,
  getPrayerPeriodBucket
};

export default PrayerTiming;
