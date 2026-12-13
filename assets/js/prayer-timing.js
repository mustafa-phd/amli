import AstroEngine from "./astro-engine.js";

const DEFAULT_TIMING_SETTINGS = Object.freeze({
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 })
});

function resolveEngine(engineLib) {
  const lib = engineLib || AstroEngine || (typeof globalThis !== "undefined" ? globalThis.AstroEngine : null);
  if (!lib || typeof lib.buildParameters !== "function" || typeof lib.computeDaySchedule !== "function") {
    throw new Error("PrayerTiming requires AstroEngine (assets/js/astro-engine.js) to be loaded.");
  }
  return lib;
}

function isValidDate(d) {
  return d instanceof Date && !Number.isNaN(d.getTime());
}

export function shiftCalendarDate(date, deltaDays) {
  const base = isValidDate(date) ? date : new Date();
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + deltaDays, 12, 0, 0);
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

function normalizeTimingSettings(settings) {
  const src = settings && typeof settings === "object" ? settings : DEFAULT_TIMING_SETTINGS;
  const rawAngles = src.customAngles && typeof src.customAngles === "object" ? src.customAngles : DEFAULT_TIMING_SETTINGS.customAngles;
  const rawAdj = src.adjustments && typeof src.adjustments === "object" ? src.adjustments : DEFAULT_TIMING_SETTINGS.adjustments;
  return {
    method: typeof src.method === "string" && src.method ? src.method : DEFAULT_TIMING_SETTINGS.method,
    customAngles: {
      fajr: Number.isFinite(Number(rawAngles.fajr)) ? Number(rawAngles.fajr) : DEFAULT_TIMING_SETTINGS.customAngles.fajr,
      maghrib: Number.isFinite(Number(rawAngles.maghrib)) ? Number(rawAngles.maghrib) : DEFAULT_TIMING_SETTINGS.customAngles.maghrib,
      isha: Number.isFinite(Number(rawAngles.isha)) ? Number(rawAngles.isha) : DEFAULT_TIMING_SETTINGS.customAngles.isha
    },
    highLatitudeRule: typeof src.highLatitudeRule === "string" && src.highLatitudeRule ? src.highLatitudeRule : DEFAULT_TIMING_SETTINGS.highLatitudeRule,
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

export function buildCalcParameters(coordsOrLatLng, settings, engineLib) {
  const engine = resolveEngine(engineLib);
  const coords = resolveCoordinates(coordsOrLatLng);
  const s = normalizeTimingSettings(settings);
  return engine.buildParameters(coords, s);
}

export const buildAdhanParameters = buildCalcParameters;

export function computeNightBoundaries(sunset, nextFajr) {
  if (!isValidDate(sunset) || !isValidDate(nextFajr)) {
    return {
      middleOfTheNight: new Date(NaN),
      lastThirdOfTheNight: new Date(NaN)
    };
  }
  const sunsetMs = sunset.getTime();
  const nightDurationMs = nextFajr.getTime() - sunsetMs;
  if (nightDurationMs <= 0) {
    return {
      middleOfTheNight: new Date(NaN),
      lastThirdOfTheNight: new Date(NaN)
    };
  }
  return AstroEngine.computeNightBoundaries(sunset, nextFajr);
}

export function computePrayerTimes(coordsOrLatLng, date, settings, options = {}) {
  const engine = resolveEngine(options.engine || options.astroEngine);
  const coords = resolveCoordinates(coordsOrLatLng);
  const params = options.params || buildCalcParameters(coords, settings, engine);
  const schedule = engine.computeDaySchedule(coords, date, params);
  return {
    ...schedule,
    prevSunnah: schedule.ongoingNight
  };
}

export function computeOngoingNightTimes(coordsOrLatLng, date, settings, options = {}) {
  const engine = resolveEngine(options.engine || options.astroEngine);
  const coords = resolveCoordinates(coordsOrLatLng);
  const params = options.params || buildCalcParameters(coords, settings, engine);
  if (options.todayPt && options.prevPt) {
    const prevNightStart = isValidDate(options.prevPt.sunset) ? options.prevPt.sunset : options.prevPt.maghrib;
    const boundaries = computeNightBoundaries(prevNightStart, options.todayPt.fajr);
    return {
      middleOfTheNight: boundaries.middleOfTheNight,
      lastThirdOfTheNight: boundaries.lastThirdOfTheNight,
      prevSunset: prevNightStart,
      fajr: options.todayPt.fajr
    };
  }
  const schedule = engine.computeDaySchedule(coords, date, params);
  return {
    middleOfTheNight: schedule.ongoingNight.middleOfTheNight,
    lastThirdOfTheNight: schedule.ongoingNight.lastThirdOfTheNight,
    prevSunset: schedule.prevSunset,
    fajr: schedule.pt.fajr
  };
}

export function getPrayerPeriodBucket(now, baseTimes, options = {}) {
  const { pt, sunnah } = baseTimes;
  const showAsrFadila = Boolean(options.showAsrFadila);
  const showIshaOpt = Boolean(options.showIshaOpt);
  const ongoingSunnah = options.ongoingSunnah || (baseTimes && (baseTimes.ongoingSunnah || baseTimes.ongoingNight || baseTimes.prevSunnah)) || null;
  const asrStart = showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = showIshaOpt ? pt.isha : pt.maghrib;

  if (now < pt.fajr) {
    if (ongoingSunnah && isValidDate(ongoingSunnah.lastThirdOfTheNight) && now >= ongoingSunnah.lastThirdOfTheNight) {
      return -1;
    }
    if (ongoingSunnah && isValidDate(ongoingSunnah.middleOfTheNight) && now >= ongoingSunnah.middleOfTheNight) {
      return -2;
    }
    return 0;
  }
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (now < pt.sunset) return 4;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (now < sunnah.middleOfTheNight) return 7;
  if (sunnah.lastThirdOfTheNight && now < sunnah.lastThirdOfTheNight) return 8;
  return 9;
}

const PrayerTiming = {
  DEFAULT_TIMING_SETTINGS,
  shiftCalendarDate,
  buildCalcParameters,
  buildAdhanParameters,
  computeNightBoundaries,
  computePrayerTimes,
  computeOngoingNightTimes,
  getPrayerPeriodBucket
};

if (typeof globalThis !== "undefined") {
  globalThis.PrayerTiming = PrayerTiming;
}

export default PrayerTiming;
