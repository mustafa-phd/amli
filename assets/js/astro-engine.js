/**
 * Zero-dependency Meeus / NOAA astronomical engine for prayer times,
 * Jafari nocturnal boundaries (sunset-to-next-Fajr), and Qibla bearing.
 */
import TzDate from "./tz-date.js";

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
const MS_MIN = 60000;
const MS_HR = 3600000;
const HORIZON_ALT = -50 / 60; // -0.833333... deg (34' refraction + 16' semi-diameter)
const KAABA_LAT = 21.4225241;
const KAABA_LNG = 39.8261818;

const HighLatitudeRule = Object.freeze({
  MiddleOfTheNight: "MiddleOfTheNight",
  SeventhOfTheNight: "SeventhOfTheNight",
  TwilightAngle: "TwilightAngle",
  recommended(coords) {
    // MiddleOfTheNight preserves all finite astronomical Fajr/Isha twilight while
    // transitioning continuously (0-min jump) when twilight ceases at high latitudes.
    void coords;
    return "MiddleOfTheNight";
  }
});

const Madhab = Object.freeze({ Shafi: "Shafi", Hanafi: "Hanafi" });

const mkPreset = (fajrAngle, maghribAngle, ishaAngle, ishaInterval = 0, ma = {}, extra = {}) =>
  Object.freeze({
    fajrAngle,
    maghribAngle,
    ishaAngle,
    ishaInterval,
    moonsighting: Boolean(extra.moonsighting),
    methodAdjustments: Object.freeze({
      fajr: ma.fajr || 0,
      sunrise: ma.sunrise || 0,
      dhuhr: ma.dhuhr || 0,
      asr: ma.asr || 0,
      maghrib: ma.maghrib || 0,
      isha: ma.isha || 0
    })
  });

const METHOD_PRESETS = Object.freeze({
  Jafari: mkPreset(16, 4.5, 14),
  Tehran: mkPreset(17.7, 4.5, 14),
  MuslimWorldLeague: mkPreset(18, 0, 17, 0, { dhuhr: 1 }),
  Egyptian: mkPreset(19.5, 0, 17.5, 0, { dhuhr: 1 }),
  Karachi: mkPreset(18, 0, 18, 0, { dhuhr: 1 }),
  UmmAlQura: mkPreset(18.5, 0, 0, 90),
  Dubai: mkPreset(18.2, 0, 18.2, 0, { sunrise: -3, dhuhr: 3, asr: 3, maghrib: 3 }),
  MoonsightingCommittee: mkPreset(18, 0, 18, 0, { dhuhr: 5, maghrib: 3 }, { moonsighting: true }),
  NorthAmerica: mkPreset(15, 0, 15, 0, { dhuhr: 1 }),
  Kuwait: mkPreset(18, 0, 17.5),
  Qatar: mkPreset(18, 0, 0, 90),
  Singapore: mkPreset(20, 0, 18, 0, { dhuhr: 1 }),
  Turkey: mkPreset(18, 0, 17, 0, { sunrise: -7, dhuhr: 5, asr: 4, maghrib: 7 }),
  Other: mkPreset(0, 0, 0)
});

function unwindAngle(deg) {
  return ((deg % 360) + 360) % 360;
}

function julianDay(year, month, day, utcHours = 0) {
  let Y = year;
  let M = month;
  if (M <= 2) { Y -= 1; M += 12; }
  const A = Math.floor(Y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + day + utcHours / 24 + B - 1524.5;
}

/**
 * Solar declination (deg), right ascension (deg), and exact Meeus Ch. 28
 * equation of time (minutes) at Julian Day jd.
 */
function solarCoordinates(jd) {
  const T = (jd - 2451545.0) / 36525.0;
  const T2 = T * T;

  const L0 = unwindAngle(280.4664567 + 36000.76982779 * T + 0.0003032028 * T2);
  const M = unwindAngle(357.5291092 + 35999.0502909 * T - 0.0001536 * T2);
  const Mr = M * D2R;

  const C =
    (1.914602 - 0.004817 * T - 0.000014 * T2) * Math.sin(Mr) +
    (0.019993 - 0.000101 * T) * Math.sin(2 * Mr) +
    0.000289 * Math.sin(3 * Mr);

  const omega = (125.04452 - 1934.136261 * T) * D2R;
  const deltaPsi = -0.00478 * Math.sin(omega);
  const lambda = unwindAngle(L0 + C - 0.00569 + deltaPsi);
  const lamR = lambda * D2R;

  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega);
  const epsR = eps * D2R;

  const declination = Math.asin(Math.max(-1, Math.min(1, Math.sin(epsR) * Math.sin(lamR)))) * R2D;
  const rightAscension = unwindAngle(Math.atan2(Math.cos(epsR) * Math.sin(lamR), Math.cos(lamR)) * R2D);

  // Meeus Ch. 28 Eq. 28.1 apparent Equation of Time: E = L0 - 0.0057183 - alpha + deltaPsi * cos(eps)
  let eDeg = L0 - 0.0057183 - rightAscension + deltaPsi * Math.cos(epsR);
  eDeg = ((eDeg + 180) % 360 + 360) % 360 - 180;
  const eqTimeMin = 4 * eDeg;

  return { declination, rightAscension, eqTimeMin, obliquity: eps, apparentLongitude: lambda };
}

function solveSolarTransitUtcHours(year, month, day, lng) {
  let t = 12 - lng / 15;
  for (let i = 0; i < 3; i++) {
    const { eqTimeMin } = solarCoordinates(julianDay(year, month, day, t));
    t = 12 - lng / 15 - eqTimeMin / 60;
  }
  return t;
}

function hourAngleHours(lat, dec, altitudeDeg) {
  const latR = lat * D2R;
  const decR = dec * D2R;
  const denom = Math.cos(latR) * Math.cos(decR);
  if (Math.abs(denom) < 1e-12) return NaN;
  const cosH = (Math.sin(altitudeDeg * D2R) - Math.sin(latR) * Math.sin(decR)) / denom;
  if (cosH < -1 || cosH > 1) return NaN;
  return (Math.acos(cosH) * R2D) / 15;
}

function solveAltitudeUtcHours(year, month, day, lat, lng, altitudeDeg, isMorning, transitHours) {
  const baseT = Number.isFinite(transitHours) ? transitHours : solveSolarTransitUtcHours(year, month, day, lng);
  const noonSc = solarCoordinates(julianDay(year, month, day, baseT));
  let H = hourAngleHours(lat, noonSc.declination, altitudeDeg);
  let t;
  if (Number.isFinite(H)) {
    t = isMorning ? baseT - H : baseT + H;
  } else {
    // Near high-latitude solstice boundaries, declination at solar noon can make cosH
    // slightly exceed [-1, 1] even though the sun reaches altitudeDeg near midnight.
    const probeT = isMorning ? baseT - 12 : baseT + 12;
    const probeSc = solarCoordinates(julianDay(year, month, day, probeT));
    H = hourAngleHours(lat, probeSc.declination, altitudeDeg);
    if (!Number.isFinite(H)) return NaN;
    const probeLocalT = 12 - lng / 15 - probeSc.eqTimeMin / 60;
    t = isMorning ? probeLocalT - H : probeLocalT + H;
  }

  for (let i = 0; i < 3; i++) {
    const sc = solarCoordinates(julianDay(year, month, day, t));
    const localT = 12 - lng / 15 - sc.eqTimeMin / 60;
    H = hourAngleHours(lat, sc.declination, altitudeDeg);
    if (!Number.isFinite(H)) return NaN;
    t = isMorning ? localT - H : localT + H;
  }
  return t;
}

function solveAsrUtcHours(year, month, day, lat, lng, shadowFactor, transitHours) {
  const baseT = Number.isFinite(transitHours) ? transitHours : solveSolarTransitUtcHours(year, month, day, lng);
  const noonDec = solarCoordinates(julianDay(year, month, day, baseT)).declination;
  const zenithDeg = Math.abs(lat - noonDec);
  // Guard against the 90-deg zenith tangent sign flip in polar winter (sun below geometric horizon at noon).
  if (zenithDeg >= 90) return NaN;
  // Physical Asr altitude: shadow = shadowFactor * height + noonShadow
  const asrAlt = Math.atan(1 / (shadowFactor + Math.tan(zenithDeg * D2R))) * R2D;
  return solveAltitudeUtcHours(year, month, day, lat, lng, asrAlt, false, baseT);
}

function moonsightingSeasonalMins(lat, year, month, day, isFajr) {
  const doy = Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000) + 1;
  const dyy = lat >= 0 ? (doy >= 355 ? doy - 355 : doy + 10) : (doy >= 172 ? doy - 172 : doy + 193);
  const absLat = Math.min(55, Math.abs(lat));
  const a = 75 + (28.65 / 55) * absLat;
  const b = isFajr ? 75 + (19.44 / 55) * absLat : 75 + (25.6 / 55) * absLat;
  const c = isFajr ? 75 + (32.74 / 55) * absLat : 75 + (2.05 / 55) * absLat;
  const d = isFajr ? 75 + (48.1 / 55) * absLat : 75 - (9.21 / 55) * absLat;

  if (dyy < 91) return a + ((b - a) / 91) * dyy;
  if (dyy < 137) return b + ((c - b) / 46) * (dyy - 91);
  if (dyy < 183) return c + ((d - c) / 46) * (dyy - 137);
  if (dyy < 229) return d + ((c - d) / 46) * (dyy - 183);
  if (dyy < 275) return c + ((b - c) / 46) * (dyy - 229);
  return b + ((a - b) / 91) * (dyy - 275);
}

function buildParameters(coords, options = {}) {
  const lat = typeof coords === "number" ? coords : (coords && (coords.latitude ?? coords.lat)) ?? 0;
  const methodId = options && typeof options.method === "string" && METHOD_PRESETS[options.method]
    ? options.method
    : "Jafari";
  const preset = METHOD_PRESETS[methodId];
  const custom = (options && options.customAngles) || {};

  let rule = options && options.highLatitudeRule;
  if (!rule || rule === "recommended" || !HighLatitudeRule[rule]) {
    rule = HighLatitudeRule.recommended(lat);
  }
  const adj = (options && options.adjustments) || {};

  return {
    method: methodId,
    fajrAngle: methodId === "Other" ? (Number.isFinite(custom.fajr) ? custom.fajr : 16) : preset.fajrAngle,
    maghribAngle: methodId === "Other" ? (Number.isFinite(custom.maghrib) ? custom.maghrib : 4.5) : preset.maghribAngle,
    ishaAngle: methodId === "Other" ? (Number.isFinite(custom.isha) ? custom.isha : 14) : preset.ishaAngle,
    ishaInterval: preset.ishaInterval || 0,
    moonsighting: preset.moonsighting,
    highLatitudeRule: rule,
    madhab: options && options.madhab === Madhab.Hanafi ? Madhab.Hanafi : Madhab.Shafi,
    methodAdjustments: { ...preset.methodAdjustments },
    adjustments: {
      fajr: Number.isFinite(adj.fajr) ? adj.fajr : 0,
      sunrise: Number.isFinite(adj.sunrise) ? adj.sunrise : 0,
      dhuhr: Number.isFinite(adj.dhuhr) ? adj.dhuhr : 0,
      asr: Number.isFinite(adj.asr) ? adj.asr : 0,
      maghrib: Number.isFinite(adj.maghrib) ? adj.maghrib : 0,
      isha: Number.isFinite(adj.isha) ? adj.isha : 0,
      nightPrayer: Number.isFinite(adj.nightPrayer) ? adj.nightPrayer : 0
    }
  };
}

function highLatPortion(rule, angle) {
  if (rule === HighLatitudeRule.SeventhOfTheNight) return 1 / 7;
  if (rule === HighLatitudeRule.TwilightAngle) return Math.max(0, angle) / 60;
  return 0.5;
}

function solveHorizonPair(year, month, day, lat, lng, transitH) {
  let effLat = lat;
  let sunriseH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, true, transitH);
  let sunsetH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, false, transitH);
  if (!Number.isFinite(sunriseH) || !Number.isFinite(sunsetH)) {
    const sign = lat >= 0 ? 1 : -1;
    const { declination } = solarCoordinates(julianDay(year, month, day, transitH));
    const isPolarSummer = lat * declination >= 0;
    const horizonMargin = isPolarSummer ? HORIZON_ALT : -HORIZON_ALT;
    const maxNonPolar = Math.max(0, 90 - Math.abs(declination) + horizonMargin - 0.25);
    effLat = sign * Math.min(Math.abs(lat), maxNonPolar);
    sunriseH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, true, transitH);
    sunsetH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, false, transitH);
    if (!Number.isFinite(sunriseH) || !Number.isFinite(sunsetH)) {
      const tighterLat = sign * Math.max(0, Math.abs(effLat) - 0.5);
      effLat = tighterLat;
      sunriseH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, true, transitH);
      sunsetH = solveAltitudeUtcHours(year, month, day, effLat, lng, HORIZON_ALT, false, transitH);
    }
    if (!Number.isFinite(sunriseH) || !Number.isFinite(sunsetH)) {
      sunriseH = transitH - 6;
      sunsetH = transitH + 6;
    }
  }
  return { effLat, sunriseH, sunsetH };
}

function computeSingleDay(lat, lng, year, month, day, params) {
  const dayStartMs = Date.UTC(year, month - 1, day);
  const transitH = solveSolarTransitUtcHours(year, month, day, lng);
  const { effLat, sunriseH, sunsetH } = solveHorizonPair(year, month, day, lat, lng, transitH);

  const prevCal = new Date(Date.UTC(year, month - 1, day - 1));
  const pY = prevCal.getUTCFullYear();
  const pM = prevCal.getUTCMonth() + 1;
  const pD = prevCal.getUTCDate();
  const prevTransitH = solveSolarTransitUtcHours(pY, pM, pD, lng);
  const { sunsetH: prevSunsetH } = solveHorizonPair(pY, pM, pD, lat, lng, prevTransitH);

  const nextCal = new Date(Date.UTC(year, month - 1, day + 1));
  const nY = nextCal.getUTCFullYear();
  const nM = nextCal.getUTCMonth() + 1;
  const nD = nextCal.getUTCDate();
  const nextTransitH = solveSolarTransitUtcHours(nY, nM, nD, lng);
  const { sunriseH: nextSunriseH } = solveHorizonPair(nY, nM, nD, lat, lng, nextTransitH);

  const sunriseMs = dayStartMs + sunriseH * MS_HR;
  const sunsetMs = dayStartMs + sunsetH * MS_HR;
  const prevSunsetMs = Date.UTC(pY, pM - 1, pD) + prevSunsetH * MS_HR;
  const nextSunriseMs = Date.UTC(nY, nM - 1, nD) + nextSunriseH * MS_HR;
  const prevNightMs = Math.max(MS_HR, sunriseMs - prevSunsetMs);
  const nightMs = Math.max(MS_HR, nextSunriseMs - sunsetMs);

  const dhuhrMs = dayStartMs + transitH * MS_HR;
  const shadowFactor = params.madhab === Madhab.Hanafi ? 2 : 1;
  const fallbackAsrH = transitH + (sunsetH - transitH) * (shadowFactor === 2 ? 0.65 : 0.5);
  let asrH = solveAsrUtcHours(year, month, day, effLat, lng, shadowFactor, transitH);
  if (!Number.isFinite(asrH)) {
    asrH = fallbackAsrH;
  } else {
    const noonDec = solarCoordinates(julianDay(year, month, day, transitH)).declination;
    const zenithDeg = Math.abs(effLat - noonDec);
    if (zenithDeg > 85) {
      // Smoothly blend geometric Asr into proportional polar fallback over zenith [85°, 90°]
      // to prevent abrupt jumps when the sun drops below the geometric horizon at noon.
      const blend = Math.min(1, (zenithDeg - 85) / 5);
      asrH = asrH * (1 - blend) + fallbackAsrH * blend;
    }
  }
  const asrMs = dayStartMs + asrH * MS_HR;

  const isSeventhRule = params.highLatitudeRule === HighLatitudeRule.SeventhOfTheNight;
  const isHighLatForSeventh = Math.abs(lat) > 48;

  let fajrMs;
  if (params.moonsighting) {
    const seasonalFajrMs = sunriseMs - moonsightingSeasonalMins(lat, year, month, day, true) * MS_MIN;
    fajrMs = Math.min(sunriseMs, Math.max(seasonalFajrMs, sunriseMs - prevNightMs * 0.5));
  } else {
    const fajrH = params.fajrAngle > 0
      ? solveAltitudeUtcHours(year, month, day, effLat, lng, -params.fajrAngle, true, transitH)
      : sunriseH;
    const safeFajrMs = sunriseMs - prevNightMs * highLatPortion(params.highLatitudeRule, params.fajrAngle);
    if (Number.isFinite(fajrH)) {
      const astroFajrMs = dayStartMs + fajrH * MS_HR;
      const shouldClampSeventh = !isSeventhRule || isHighLatForSeventh;
      fajrMs = shouldClampSeventh
        ? Math.min(sunriseMs, Math.max(astroFajrMs, safeFajrMs))
        : Math.min(sunriseMs, astroFajrMs);
    } else {
      fajrMs = safeFajrMs;
    }
  }

  let ishaMs;
  if (params.ishaInterval > 0) {
    ishaMs = sunsetMs + params.ishaInterval * MS_MIN;
  } else if (params.moonsighting) {
    const seasonalIshaMs = sunsetMs + moonsightingSeasonalMins(lat, year, month, day, false) * MS_MIN;
    ishaMs = Math.max(sunsetMs, Math.min(seasonalIshaMs, sunsetMs + nightMs * 0.5));
  } else {
    const ishaH = params.ishaAngle > 0
      ? solveAltitudeUtcHours(year, month, day, effLat, lng, -params.ishaAngle, false, transitH)
      : sunsetH;
    const safeIshaMs = sunsetMs + nightMs * highLatPortion(params.highLatitudeRule, params.ishaAngle);
    if (Number.isFinite(ishaH)) {
      const astroIshaMs = dayStartMs + ishaH * MS_HR;
      const shouldClampSeventh = !isSeventhRule || isHighLatForSeventh;
      ishaMs = shouldClampSeventh
        ? Math.max(sunsetMs, Math.min(astroIshaMs, safeIshaMs))
        : Math.max(sunsetMs, astroIshaMs);
    } else {
      ishaMs = safeIshaMs;
    }
  }

  let maghribMs;
  if (params.maghribAngle > 0) {
    const maghribH = solveAltitudeUtcHours(year, month, day, effLat, lng, -params.maghribAngle, false, transitH);
    const maxMaghribSpanMs = Math.max(0, ishaMs - sunsetMs);
    const maghribCapMs = maxMaghribSpanMs > MS_MIN ? ishaMs - MS_MIN : ishaMs;
    const fallbackMaghribMs = sunsetMs + Math.min(
      nightMs * highLatPortion(params.highLatitudeRule, params.maghribAngle),
      Math.max(0, maghribCapMs - sunsetMs)
    );
    const astroMaghribMs = Number.isFinite(maghribH) ? Math.max(dayStartMs + maghribH * MS_HR, sunsetMs) : NaN;
    if (Number.isFinite(astroMaghribMs)) {
      const cappedMaghribMs = Math.min(astroMaghribMs, maghribCapMs);
      // Smooth TwilightAngle Maghrib transitions when astronomical twilight resumes at high latitudes.
      maghribMs = (params.highLatitudeRule === HighLatitudeRule.TwilightAngle && Math.abs(lat) > 48)
        ? Math.min(cappedMaghribMs, fallbackMaghribMs)
        : cappedMaghribMs;
    } else {
      maghribMs = fallbackMaghribMs;
    }
    if (ishaMs < maghribMs) ishaMs = maghribMs;
  } else {
    maghribMs = sunsetMs;
  }

  const ma = params.methodAdjustments || {};
  const ua = params.adjustments || {};
  const shift = key => ((ma[key] || 0) + (ua[key] || 0)) * MS_MIN;

  const finalSunriseMs = Math.min(sunriseMs + shift("sunrise"), sunsetMs);
  const finalFajrMs = Math.min(fajrMs + shift("fajr"), finalSunriseMs);
  const finalDhuhrMs = Math.min(Math.max(dhuhrMs + shift("dhuhr"), finalSunriseMs), sunsetMs);
  const finalAsrMs = Math.min(Math.max(asrMs + shift("asr"), finalDhuhrMs), sunsetMs);
  const finalMaghribMs = Math.max(maghribMs + shift("maghrib"), sunsetMs);
  const rawFinalIshaMs = params.ishaInterval > 0
    ? finalMaghribMs + params.ishaInterval * MS_MIN + (ua.isha || 0) * MS_MIN
    : ishaMs + shift("isha");
  const finalIshaMs = Math.max(rawFinalIshaMs, finalMaghribMs);

  return {
    fajr: new Date(finalFajrMs),
    sunrise: new Date(finalSunriseMs),
    dhuhr: new Date(finalDhuhrMs),
    asr: new Date(finalAsrMs),
    sunset: new Date(sunsetMs),
    maghrib: new Date(finalMaghribMs),
    isha: new Date(finalIshaMs)
  };
}

function computeNightBoundaries(sunset, nextFajr) {
  const startMs = sunset.getTime();
  const rawEndMs = nextFajr.getTime();
  if (rawEndMs <= startMs) {
    return {
      start: new Date(startMs),
      end: new Date(startMs),
      middleOfTheNight: new Date(startMs),
      lastThirdOfTheNight: new Date(startMs)
    };
  }
  const spanMs = rawEndMs - startMs;
  return {
    start: new Date(startMs),
    end: new Date(rawEndMs),
    middleOfTheNight: new Date(startMs + spanMs / 2),
    lastThirdOfTheNight: new Date(rawEndMs - spanMs / 3)
  };
}

function floorDayAfterPrevSunset(dayPt, prevSunset) {
  if (!dayPt || !prevSunset) return;
  const prevSunsetMs = prevSunset.getTime();
  const daySunsetMs = dayPt.sunset.getTime();
  if (!Number.isFinite(prevSunsetMs) || !Number.isFinite(daySunsetMs)) return;
  const minFajrMs = prevSunsetMs < daySunsetMs ? Math.min(daySunsetMs, prevSunsetMs + 1000) : daySunsetMs;
  let fajrMs = dayPt.fajr.getTime();
  if (fajrMs < minFajrMs) {
    fajrMs = minFajrMs;
    dayPt.fajr = new Date(fajrMs);
  }
  let sunriseMs = dayPt.sunrise.getTime();
  if (sunriseMs < fajrMs) {
    sunriseMs = Math.min(daySunsetMs, fajrMs);
    dayPt.sunrise = new Date(sunriseMs);
  }
  let dhuhrMs = dayPt.dhuhr.getTime();
  if (dhuhrMs < sunriseMs) {
    dhuhrMs = Math.min(daySunsetMs, sunriseMs);
    dayPt.dhuhr = new Date(dhuhrMs);
  }
  let asrMs = dayPt.asr.getTime();
  if (asrMs < dhuhrMs) {
    asrMs = Math.min(daySunsetMs, dhuhrMs);
    dayPt.asr = new Date(asrMs);
  }
}

function computeDaySchedule(coords, date, options = {}, extraOptions = null) {
  const lat = Number(coords && (coords.latitude ?? coords.lat));
  const lng = Number(coords && (coords.longitude ?? coords.lng));
  const params = options && options.methodAdjustments ? options : buildParameters(coords, options);
  const timeZone = (extraOptions && typeof extraOptions === "object"
    ? extraOptions.timeZone
    : (typeof extraOptions === "string" ? extraOptions : "")) || (options && options.timeZone) || "";
  const civil = TzDate.getCivilDate(date, timeZone);
  const Y = civil.year;
  const M = civil.month;
  const D = civil.day;

  let dayOffset = 0;
  if (Number.isFinite(lng)) {
    const utcNoonMs = Date.UTC(Y, M - 1, D, 12, 0, 0);
    const zonedNoonMs = TzDate.civilDateToZonedNoon(civil, timeZone).getTime();
    const tzOffsetHours = (utcNoonMs - zonedNoonMs) / MS_HR;
    dayOffset = Math.round((tzOffsetHours - lng / 15) / 24);
  }

  const baseCal = new Date(Date.UTC(Y, M - 1, D - dayOffset));
  const nextCal = new Date(Date.UTC(Y, M - 1, D - dayOffset + 1));
  const prevCal = new Date(Date.UTC(Y, M - 1, D - dayOffset - 1));
  const pt = computeSingleDay(lat, lng, baseCal.getUTCFullYear(), baseCal.getUTCMonth() + 1, baseCal.getUTCDate(), params);
  const nextPt = computeSingleDay(lat, lng, nextCal.getUTCFullYear(), nextCal.getUTCMonth() + 1, nextCal.getUTCDate(), params);
  const prevPt = computeSingleDay(lat, lng, prevCal.getUTCFullYear(), prevCal.getUTCMonth() + 1, prevCal.getUTCDate(), params);

  floorDayAfterPrevSunset(pt, prevPt.sunset);
  floorDayAfterPrevSunset(nextPt, pt.sunset);

  const nightPrayerOffsetMs = ((params.adjustments && Number.isFinite(params.adjustments.nightPrayer)) ? params.adjustments.nightPrayer : 0) * MS_MIN;
  const sunnah = computeNightBoundaries(pt.sunset, nextPt.fajr);
  const sunsetMs = pt.sunset.getTime();
  const nextFajrMs = nextPt.fajr.getTime();
  const clampedNightPrayerMs = Math.min(nextFajrMs, Math.max(sunsetMs, sunnah.middleOfTheNight.getTime() + nightPrayerOffsetMs));
  sunnah.nightPrayer = new Date(clampedNightPrayerMs);
  pt.nightPrayer = sunnah.nightPrayer;
  const midMs = sunnah.middleOfTheNight.getTime();
  if (midMs > sunsetMs) {
    if (pt.isha.getTime() >= midMs) {
      const clampedIshaMs = midMs - sunsetMs > MS_MIN
        ? midMs - MS_MIN
        : Math.floor((sunsetMs + midMs) / 2);
      pt.isha = new Date(clampedIshaMs);
    }
    if (pt.maghrib.getTime() >= pt.isha.getTime() && pt.isha.getTime() > sunsetMs) {
      const clampedMaghribMs = pt.isha.getTime() - sunsetMs > MS_MIN
        ? pt.isha.getTime() - MS_MIN
        : Math.floor((sunsetMs + pt.isha.getTime()) / 2);
      pt.maghrib = new Date(clampedMaghribMs);
    } else if (pt.maghrib.getTime() > pt.isha.getTime()) {
      pt.maghrib = new Date(pt.isha.getTime());
    }
  } else {
    pt.maghrib = new Date(sunsetMs);
    pt.isha = new Date(sunsetMs);
  }

  const ongoingNight = computeNightBoundaries(prevPt.sunset, pt.fajr);
  const prevSunsetMs = prevPt.sunset.getTime();
  const fajrMs = pt.fajr.getTime();
  const clampedOngoingNightPrayerMs = Math.min(fajrMs, Math.max(prevSunsetMs, ongoingNight.middleOfTheNight.getTime() + nightPrayerOffsetMs));
  ongoingNight.nightPrayer = new Date(clampedOngoingNightPrayerMs);

  return {
    pt,
    sunnah,
    ongoingNight,
    nextFajr: nextPt.fajr,
    prevSunset: prevPt.sunset
  };
}

function finalizeDayScheduleFromTriplet(pt, nextPt, prevPt, params) {
  floorDayAfterPrevSunset(pt, prevPt.sunset);
  floorDayAfterPrevSunset(nextPt, pt.sunset);

  const nightPrayerOffsetMs = ((params.adjustments && Number.isFinite(params.adjustments.nightPrayer)) ? params.adjustments.nightPrayer : 0) * MS_MIN;
  const sunnah = computeNightBoundaries(pt.sunset, nextPt.fajr);
  const sunsetMs = pt.sunset.getTime();
  const nextFajrMs = nextPt.fajr.getTime();
  const clampedNightPrayerMs = Math.min(nextFajrMs, Math.max(sunsetMs, sunnah.middleOfTheNight.getTime() + nightPrayerOffsetMs));
  sunnah.nightPrayer = new Date(clampedNightPrayerMs);
  pt.nightPrayer = sunnah.nightPrayer;
  const midMs = sunnah.middleOfTheNight.getTime();
  if (midMs > sunsetMs) {
    if (pt.isha.getTime() >= midMs) {
      const clampedIshaMs = midMs - sunsetMs > MS_MIN
        ? midMs - MS_MIN
        : Math.floor((sunsetMs + midMs) / 2);
      pt.isha = new Date(clampedIshaMs);
    }
    if (pt.maghrib.getTime() >= pt.isha.getTime() && pt.isha.getTime() > sunsetMs) {
      const clampedMaghribMs = pt.isha.getTime() - sunsetMs > MS_MIN
        ? pt.isha.getTime() - MS_MIN
        : Math.floor((sunsetMs + pt.isha.getTime()) / 2);
      pt.maghrib = new Date(clampedMaghribMs);
    } else if (pt.maghrib.getTime() > pt.isha.getTime()) {
      pt.maghrib = new Date(pt.isha.getTime());
    }
  } else {
    pt.maghrib = new Date(sunsetMs);
    pt.isha = new Date(sunsetMs);
  }

  const ongoingNight = computeNightBoundaries(prevPt.sunset, pt.fajr);
  const prevSunsetMs = prevPt.sunset.getTime();
  const fajrMs = pt.fajr.getTime();
  const clampedOngoingNightPrayerMs = Math.min(fajrMs, Math.max(prevSunsetMs, ongoingNight.middleOfTheNight.getTime() + nightPrayerOffsetMs));
  ongoingNight.nightPrayer = new Date(clampedOngoingNightPrayerMs);

  return {
    pt,
    sunnah,
    ongoingNight,
    nextFajr: nextPt.fajr,
    prevSunset: prevPt.sunset
  };
}

function computeMonthSchedules(coords, dates, options = {}, extraOptions = null) {
  const lat = Number(coords && (coords.latitude ?? coords.lat));
  const lng = Number(coords && (coords.longitude ?? coords.lng));
  const params = options && options.methodAdjustments ? options : buildParameters(coords, options);
  const timeZone = (extraOptions && typeof extraOptions === "object"
    ? extraOptions.timeZone
    : (typeof extraOptions === "string" ? extraOptions : "")) || (options && options.timeZone) || "";

  const singleDayCache = new Map();
  const getSingleDayClone = (y, m, d) => {
    const key = `${y}-${m}-${d}`;
    let cached = singleDayCache.get(key);
    if (!cached) {
      cached = computeSingleDay(lat, lng, y, m, d, params);
      singleDayCache.set(key, cached);
    }
    return { ...cached };
  };

  const results = new Array(dates.length);
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const civil = TzDate.getCivilDate(date, timeZone);
    const Y = civil.year;
    const M = civil.month;
    const D = civil.day;

    let dayOffset = 0;
    if (Number.isFinite(lng)) {
      const utcNoonMs = Date.UTC(Y, M - 1, D, 12, 0, 0);
      const zonedNoonMs = TzDate.civilDateToZonedNoon(civil, timeZone).getTime();
      const tzOffsetHours = (utcNoonMs - zonedNoonMs) / MS_HR;
      dayOffset = Math.round((tzOffsetHours - lng / 15) / 24);
    }

    const baseCal = new Date(Date.UTC(Y, M - 1, D - dayOffset));
    const nextCal = new Date(Date.UTC(Y, M - 1, D - dayOffset + 1));
    const prevCal = new Date(Date.UTC(Y, M - 1, D - dayOffset - 1));
    const pt = getSingleDayClone(baseCal.getUTCFullYear(), baseCal.getUTCMonth() + 1, baseCal.getUTCDate());
    const nextPt = getSingleDayClone(nextCal.getUTCFullYear(), nextCal.getUTCMonth() + 1, nextCal.getUTCDate());
    const prevPt = getSingleDayClone(prevCal.getUTCFullYear(), prevCal.getUTCMonth() + 1, prevCal.getUTCDate());
    results[i] = finalizeDayScheduleFromTriplet(pt, nextPt, prevPt, params);
  }
  return results;
}

const EARTH_RADIUS_KM = 6371;

function computeBearing(lat1, lng1, lat2, lng2) {
  const la1 = Number(lat1);
  const lo1 = Number(lng1);
  const la2 = Number(lat2);
  const lo2 = Number(lng2);
  if (!Number.isFinite(la1) || !Number.isFinite(lo1) || !Number.isFinite(la2) || !Number.isFinite(lo2)) return 0;
  const phi1 = la1 * D2R;
  const phi2 = la2 * D2R;
  const dLambda = (lo2 - lo1) * D2R;
  return unwindAngle(Math.atan2(Math.sin(dLambda), Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dLambda)) * R2D);
}

function computeQibla(lat, lng) {
  const latNum = typeof lat === "object" && lat !== null ? Number(lat.latitude ?? lat.lat) : Number(lat);
  const lngNum = typeof lat === "object" && lat !== null ? Number(lat.longitude ?? lat.lng) : Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return 0;
  return computeBearing(latNum, lngNum, KAABA_LAT, KAABA_LNG);
}

const AstroEngine = {
  HighLatitudeRule,
  Madhab,
  METHOD_PRESETS,
  unwindAngle,
  julianDay,
  solarCoordinates,
  solveSolarTransitUtcHours,
  solveAltitudeUtcHours,
  solveAsrUtcHours,
  buildParameters,
  computeNightBoundaries,
  computeDaySchedule,
  computeMonthSchedules,
  computeBearing,
  computeQibla
};

export default AstroEngine;
