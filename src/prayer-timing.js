const DEFAULT_TIMING_SETTINGS = Object.freeze({
  method: "Jafari",
  customAngles: Object.freeze({ fajr: 16, maghrib: 4.5, isha: 14 }),
  highLatitudeRule: "recommended",
  madhab: "Shafi",
  adjustments: Object.freeze({ fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 })
});

function resolveAdhan(adhanLib) {
  const lib = adhanLib || (typeof globalThis !== "undefined" ? globalThis.adhan : null);
  if (!lib || typeof lib.PrayerTimes !== "function" || typeof lib.CalculationMethod !== "object") {
    throw new Error("PrayerTiming requires adhan library (adhan.umd.min.js) to be loaded.");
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

function resolveCoordinates(coordsOrLatLng, adhan) {
  if (coordsOrLatLng && typeof coordsOrLatLng.latitude === "number" && typeof coordsOrLatLng.longitude === "number") {
    return coordsOrLatLng;
  }
  if (coordsOrLatLng && typeof coordsOrLatLng.lat === "number" && typeof coordsOrLatLng.lng === "number") {
    return new adhan.Coordinates(coordsOrLatLng.lat, coordsOrLatLng.lng);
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

export function buildAdhanParameters(coordsOrLatLng, settings, adhanLib) {
  const adhan = resolveAdhan(adhanLib);
  const coords = resolveCoordinates(coordsOrLatLng, adhan);
  const s = normalizeTimingSettings(settings);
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
  } else if (adhan.HighLatitudeRule && adhan.HighLatitudeRule[s.highLatitudeRule]) {
    params.highLatitudeRule = adhan.HighLatitudeRule[s.highLatitudeRule];
  } else {
    params.highLatitudeRule = adhan.HighLatitudeRule.recommended(coords);
  }

  params.madhab = s.madhab === "Hanafi" ? adhan.Madhab.Hanafi : adhan.Madhab.Shafi;
  params.rounding = adhan.Rounding.None;
  params.adjustments = {
    fajr: s.adjustments.fajr,
    sunrise: s.adjustments.sunrise,
    dhuhr: s.adjustments.dhuhr,
    asr: s.adjustments.asr,
    maghrib: s.adjustments.maghrib,
    isha: s.adjustments.isha
  };
  return params;
}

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
  return {
    middleOfTheNight: new Date(sunsetMs + Math.round(nightDurationMs / 2)),
    lastThirdOfTheNight: new Date(sunsetMs + Math.round((nightDurationMs * 2) / 3))
  };
}

export function computePrayerTimes(coordsOrLatLng, date, settings, options = {}) {
  const adhan = resolveAdhan(options.adhan);
  const coords = resolveCoordinates(coordsOrLatLng, adhan);
  const params = options.params || buildAdhanParameters(coords, settings, adhan);
  const pt = new adhan.PrayerTimes(coords, date, params);
  const nextPt = options.nextPt || new adhan.PrayerTimes(coords, shiftCalendarDate(date, 1), params);
  const prevPt = options.prevPt || new adhan.PrayerTimes(coords, shiftCalendarDate(date, -1), params);
  const nightStart = isValidDate(pt.sunset) ? pt.sunset : pt.maghrib;
  const prevNightStart = isValidDate(prevPt.sunset) ? prevPt.sunset : prevPt.maghrib;
  const sunnah = computeNightBoundaries(nightStart, nextPt.fajr);
  const prevSunnah = computeNightBoundaries(prevNightStart, pt.fajr);
  return { pt, sunnah, prevSunnah, prevSunset: prevNightStart, nextFajr: nextPt.fajr };
}

export function computeOngoingNightTimes(coordsOrLatLng, date, settings, options = {}) {
  const adhan = resolveAdhan(options.adhan);
  const coords = resolveCoordinates(coordsOrLatLng, adhan);
  const params = options.params || buildAdhanParameters(coords, settings, adhan);
  const todayPt = options.todayPt || new adhan.PrayerTimes(coords, date, params);
  const prevPt = options.prevPt || new adhan.PrayerTimes(coords, shiftCalendarDate(date, -1), params);
  const prevNightStart = isValidDate(prevPt.sunset) ? prevPt.sunset : prevPt.maghrib;
  const boundaries = computeNightBoundaries(prevNightStart, todayPt.fajr);
  return {
    middleOfTheNight: boundaries.middleOfTheNight,
    lastThirdOfTheNight: boundaries.lastThirdOfTheNight,
    prevSunset: prevNightStart,
    fajr: todayPt.fajr
  };
}

export function getPrayerPeriodBucket(now, baseTimes, options = {}) {
  const { pt, sunnah } = baseTimes;
  const showAsrFadila = Boolean(options.showAsrFadila);
  const showIshaOpt = Boolean(options.showIshaOpt);
  const ongoingSunnah = options.ongoingSunnah || (baseTimes && (baseTimes.ongoingSunnah || baseTimes.prevSunnah)) || null;
  const asrStart = showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = showIshaOpt ? pt.isha : pt.maghrib;

  if (now < pt.fajr) {
    if (ongoingSunnah && isValidDate(ongoingSunnah.middleOfTheNight) && now < ongoingSunnah.middleOfTheNight) {
      return -1;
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
  return 8;
}

const PrayerTiming = {
  DEFAULT_TIMING_SETTINGS,
  shiftCalendarDate,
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
