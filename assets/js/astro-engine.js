/**
 * Zero-dependency Meeus / NOAA astronomical engine for prayer times,
 * Jafari nocturnal boundaries (sunset-to-next-Fajr), and Qibla bearing.
 */
import TzDate, { DEFAULT_CALC_SETTINGS, normalizeCalcSettings, serializeNormalizedCalcSettingsKey, pickValidSunset, resolveCombinedPrayerStarts, collectPassiveAlertTimestamps, resolveShiftedHijriCivilDate, addHijriDays, monthLen } from "./tz-calc.js";
import { DAY_MS, ALERT_CATCHUP_MS, DIRECT_ALERT_PREF_MAP, NAWAFIL_ALERT_STATION_IDS, isAlertPrefEnabled, coreHooks } from "./state.js";

const NAWAFIL_ALERT_STATION_SET = new Set(NAWAFIL_ALERT_STATION_IDS);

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
    const lat = typeof coords === "number" ? coords : Number(coords && (coords.latitude ?? coords.lat));
    // Above 48° latitude, TwilightAngle prevents summer white-night Fajr/Isha collapse
    // into legal midnight while preserving finite astronomical twilight.
    return Number.isFinite(lat) && Math.abs(lat) > 48 ? "TwilightAngle" : "MiddleOfTheNight";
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
  const doy = Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / DAY_MS) + 1;
  const dyy = lat >= 0 ? (doy >= 355 ? doy - 355 : doy + 10) : (doy >= 172 ? doy - 172 : doy + 193);
  const absLat = Math.min(55, Math.abs(lat));
  const a = isFajr ? 75 + (28.65 / 55) * absLat : 75 + (25.6 / 55) * absLat;
  const b = isFajr ? 75 + (19.44 / 55) * absLat : 75 + (2.05 / 55) * absLat;
  const c = isFajr ? 75 + (32.74 / 55) * absLat : 75 - (9.21 / 55) * absLat;
  const d = isFajr ? 75 + (48.1 / 55) * absLat : 75 + (6.14 / 55) * absLat;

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

function twilightBlendWeight(effLat, midDec, angle) {
  const marginDeg = (90 - Math.abs(effLat + midDec)) - angle;
  return marginDeg >= 2.5 ? 1 : (marginDeg <= 0 ? 0 : marginDeg / 2.5);
}

function solveHorizonPair(year, month, day, lat, lng, transitH) {
  const solvePair = targetLat => [
    solveAltitudeUtcHours(year, month, day, targetLat, lng, HORIZON_ALT, true, transitH),
    solveAltitudeUtcHours(year, month, day, targetLat, lng, HORIZON_ALT, false, transitH)
  ];
  let effLat = lat;
  let [sunriseH, sunsetH] = solvePair(effLat);
  if (!Number.isFinite(sunriseH) || !Number.isFinite(sunsetH)) {
    const sign = lat >= 0 ? 1 : -1;
    const { declination } = solarCoordinates(julianDay(year, month, day, transitH));
    const horizonMargin = lat * declination >= 0 ? HORIZON_ALT : -HORIZON_ALT;
    const maxNonPolar = Math.max(0, 90 - Math.abs(declination) + horizonMargin - 0.25);
    effLat = sign * Math.min(Math.abs(lat), maxNonPolar);
    [sunriseH, sunsetH] = solvePair(effLat);
    if (!Number.isFinite(sunriseH) || !Number.isFinite(sunsetH)) {
      effLat = sign * Math.max(0, Math.abs(effLat) - 0.5);
      [sunriseH, sunsetH] = solvePair(effLat);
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

  const solveAdjacentHorizon = offsetDays => {
    const cal = new Date(Date.UTC(year, month - 1, day + offsetDays));
    const y = cal.getUTCFullYear();
    const m = cal.getUTCMonth() + 1;
    const d = cal.getUTCDate();
    const tH = solveSolarTransitUtcHours(y, m, d, lng);
    const { sunriseH: srH, sunsetH: ssH } = solveHorizonPair(y, m, d, lat, lng, tH);
    return { dayStartMs: cal.getTime(), sunriseH: srH, sunsetH: ssH };
  };
  const prevAdj = solveAdjacentHorizon(-1);
  const nextAdj = solveAdjacentHorizon(1);

  const sunriseMs = dayStartMs + sunriseH * MS_HR;
  const sunsetMs = dayStartMs + sunsetH * MS_HR;
  const prevSunsetMs = prevAdj.dayStartMs + prevAdj.sunsetH * MS_HR;
  const nextSunriseMs = nextAdj.dayStartMs + nextAdj.sunriseH * MS_HR;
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

  const shouldClampSeventh = params.highLatitudeRule !== HighLatitudeRule.SeventhOfTheNight || Math.abs(lat) > 48;

  const solveTwilightMs = ({ isMorning, angle, anchorMs, anchorH, nightSpanMs, midHourOffset }) => {
    const dir = isMorning ? -1 : 1;
    const clamp = isMorning
      ? (val, limit) => Math.min(anchorMs, Math.max(val, limit))
      : (val, limit) => Math.max(anchorMs, Math.min(val, limit));
    if (params.moonsighting) {
      const seasonalMs = anchorMs + dir * moonsightingSeasonalMins(lat, year, month, day, isMorning) * MS_MIN;
      const astroH = angle > 0
        ? solveAltitudeUtcHours(year, month, day, effLat, lng, -angle, isMorning, transitH)
        : NaN;
      const rawMs = Number.isFinite(astroH)
        ? (isMorning ? Math.max(dayStartMs + astroH * MS_HR, seasonalMs) : Math.min(dayStartMs + astroH * MS_HR, seasonalMs))
        : seasonalMs;
      return clamp(rawMs, anchorMs + dir * nightSpanMs * 0.5);
    }
    const h = angle > 0
      ? solveAltitudeUtcHours(year, month, day, effLat, lng, -angle, isMorning, transitH)
      : anchorH;
    const safeMs = anchorMs + dir * nightSpanMs * highLatPortion(params.highLatitudeRule, angle);
    if (!Number.isFinite(h)) return safeMs;
    const astroMs = dayStartMs + h * MS_HR;
    if (params.highLatitudeRule === HighLatitudeRule.TwilightAngle && angle > 0) {
      const clampedMs = clamp(astroMs, safeMs);
      const midDec = solarCoordinates(julianDay(year, month, day, transitH + midHourOffset)).declination;
      const weight = twilightBlendWeight(effLat, midDec, angle);
      const blended = clampedMs + (astroMs - clampedMs) * weight;
      return isMorning ? Math.min(anchorMs, blended) : Math.max(anchorMs, blended);
    }
    return shouldClampSeventh
      ? clamp(astroMs, safeMs)
      : (isMorning ? Math.min(anchorMs, astroMs) : Math.max(anchorMs, astroMs));
  };

  const fajrMs = solveTwilightMs({
    isMorning: true,
    angle: params.fajrAngle,
    anchorMs: sunriseMs,
    anchorH: sunriseH,
    nightSpanMs: prevNightMs,
    midHourOffset: -12
  });

  let ishaMs = params.ishaInterval > 0
    ? sunsetMs + params.ishaInterval * MS_MIN
    : solveTwilightMs({
      isMorning: false,
      angle: params.ishaAngle,
      anchorMs: sunsetMs,
      anchorH: sunsetH,
      nightSpanMs: nightMs,
      midHourOffset: 12
    });

  let maghribMs;
  if (params.maghribAngle > 0) {
    const maghribH = solveAltitudeUtcHours(year, month, day, effLat, lng, -params.maghribAngle, false, transitH);
    const hasDistinctIshaTarget = params.ishaAngle > 0 || params.ishaInterval > 0 || params.moonsighting;
    const ishaCeilingMs = hasDistinctIshaTarget ? ishaMs : (sunsetMs + nightMs * 0.5);
    const maxMaghribSpanMs = Math.max(0, ishaCeilingMs - sunsetMs);
    const maghribCapMs = maxMaghribSpanMs > MS_MIN ? ishaCeilingMs - MS_MIN : ishaCeilingMs;
    const fallbackMaghribMs = sunsetMs + Math.min(
      nightMs * highLatPortion(params.highLatitudeRule, params.maghribAngle),
      Math.max(0, maghribCapMs - sunsetMs)
    );
    const astroMaghribMs = Number.isFinite(maghribH) ? Math.max(dayStartMs + maghribH * MS_HR, sunsetMs) : NaN;
    if (Number.isFinite(astroMaghribMs)) {
      const cappedMaghribMs = Math.min(astroMaghribMs, maghribCapMs);
      // Smooth TwilightAngle Maghrib transitions at polar latitudes (>62°) where -4.5° twilight ceases in summer.
      maghribMs = (params.highLatitudeRule === HighLatitudeRule.TwilightAngle && Math.abs(lat) > 62)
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
  const maghribFloorMs = (ua.maghrib || 0) < 0 ? finalAsrMs : sunsetMs;
  const finalMaghribMs = Math.max(maghribMs + shift("maghrib"), maghribFloorMs);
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
  if (!TzDate.isValidDateObj(sunset) || !TzDate.isValidDateObj(nextFajr)) {
    return { middleOfTheNight: new Date(NaN), lastThirdOfTheNight: new Date(NaN) };
  }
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
  let prevMs = dayPt.fajr.getTime();
  if (prevMs < minFajrMs) {
    prevMs = minFajrMs;
    dayPt.fajr = new Date(prevMs);
  }
  for (const key of ["sunrise", "dhuhr", "asr"]) {
    const ms = dayPt[key].getTime();
    if (ms < prevMs) {
      prevMs = Math.min(daySunsetMs, prevMs);
      dayPt[key] = new Date(prevMs);
    } else {
      prevMs = ms;
    }
  }
}

function normalizeScheduleInputs(coords, options = {}, extraOptions = null) {
  const lat = Number(coords && (coords.latitude ?? coords.lat));
  const lng = Number(coords && (coords.longitude ?? coords.lng));
  const params = options && options.methodAdjustments ? options : buildParameters(coords, options);
  const timeZone = (extraOptions && typeof extraOptions === "object"
    ? extraOptions.timeZone
    : (typeof extraOptions === "string" ? extraOptions : "")) || (options && options.timeZone) || "";
  return { lat, lng, params, timeZone };
}

function resolveDateTripletParts(date, lng, timeZone, precomputedCivil = null, isZonedNoon = false) {
  const civil = precomputedCivil || TzDate.getCivilDate(date, timeZone);
  const Y = civil.year;
  const M = civil.month;
  const D = civil.day;

  let dayOffset = 0;
  if (Number.isFinite(lng)) {
    const utcNoonMs = Date.UTC(Y, M - 1, D, 12, 0, 0);
    const zonedNoonMs = (isZonedNoon && date instanceof Date ? date : TzDate.civilDateToZonedNoon(civil, timeZone)).getTime();
    const tzOffsetHours = (utcNoonMs - zonedNoonMs) / MS_HR;
    dayOffset = Math.round((tzOffsetHours - lng / 15) / 24);
  }

  const utcTuple = dt => [dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()];
  return {
    base: utcTuple(new Date(Date.UTC(Y, M - 1, D - dayOffset))),
    next: utcTuple(new Date(Date.UTC(Y, M - 1, D - dayOffset + 1))),
    prev: utcTuple(new Date(Date.UTC(Y, M - 1, D - dayOffset - 1)))
  };
}

function finalizeDayScheduleFromTriplet(pt, nextPt, prevPt, params) {
  floorDayAfterPrevSunset(pt, prevPt.sunset);
  floorDayAfterPrevSunset(nextPt, pt.sunset);

  const nightPrayerOffsetMs = ((params.adjustments && Number.isFinite(params.adjustments.nightPrayer)) ? params.adjustments.nightPrayer : 0) * MS_MIN;
  const clampNightPrayer = (startMs, endMs, midDate) =>
    new Date(Math.min(endMs, Math.max(startMs, midDate.getTime() + nightPrayerOffsetMs)));
  const clampBeforeCeiling = (floorMs, ceilingMs) =>
    ceilingMs - floorMs > MS_MIN ? ceilingMs - MS_MIN : Math.floor((floorMs + ceilingMs) / 2);

  const sunnah = computeNightBoundaries(pt.sunset, nextPt.fajr);
  const sunsetMs = pt.sunset.getTime();
  const hasNegMaghribOffset = Boolean(params.adjustments && Number.isFinite(params.adjustments.maghrib) && params.adjustments.maghrib < 0);
  const maghribFloorMs = hasNegMaghribOffset ? pt.asr.getTime() : sunsetMs;
  if (pt.maghrib.getTime() < maghribFloorMs) {
    pt.maghrib = new Date(maghribFloorMs);
  }
  if (pt.isha.getTime() < pt.maghrib.getTime()) {
    pt.isha = new Date(pt.maghrib.getTime());
  }
  sunnah.nightPrayer = clampNightPrayer(sunsetMs, nextPt.fajr.getTime(), sunnah.middleOfTheNight);
  pt.nightPrayer = sunnah.nightPrayer;
  const midMs = sunnah.middleOfTheNight.getTime();
  if (midMs > sunsetMs) {
    if (pt.isha.getTime() >= midMs) {
      pt.isha = new Date(clampBeforeCeiling(maghribFloorMs, midMs));
    }
    const ishaMs = pt.isha.getTime();
    if (pt.maghrib.getTime() > ishaMs) {
      pt.maghrib = new Date(ishaMs > maghribFloorMs ? clampBeforeCeiling(maghribFloorMs, ishaMs) : ishaMs);
    }
  } else {
    const clampedMaghribMs = Math.min(sunsetMs, Math.max(maghribFloorMs, pt.maghrib.getTime()));
    pt.maghrib = new Date(clampedMaghribMs);
    pt.isha = new Date(Math.min(sunsetMs, Math.max(clampedMaghribMs, pt.isha.getTime())));
  }

  const ongoingNight = computeNightBoundaries(prevPt.sunset, pt.fajr);
  ongoingNight.nightPrayer = clampNightPrayer(prevPt.sunset.getTime(), pt.fajr.getTime(), ongoingNight.middleOfTheNight);

  return {
    pt,
    sunnah,
    ongoingNight,
    nextFajr: nextPt.fajr,
    prevSunset: prevPt.sunset
  };
}

function computeDaySchedule(coords, date, options = {}, extraOptions = null) {
  const { lat, lng, params, timeZone } = normalizeScheduleInputs(coords, options, extraOptions);
  const { base, next, prev } = resolveDateTripletParts(date, lng, timeZone);
  const pt = computeSingleDay(lat, lng, base[0], base[1], base[2], params);
  const nextPt = computeSingleDay(lat, lng, next[0], next[1], next[2], params);
  const prevPt = computeSingleDay(lat, lng, prev[0], prev[1], prev[2], params);
  return finalizeDayScheduleFromTriplet(pt, nextPt, prevPt, params);
}

function computeMonthSchedules(coords, dates, options = {}, extraOptions = null) {
  const { lat, lng, params, timeZone } = normalizeScheduleInputs(coords, options, extraOptions);
  const civilDates = extraOptions && typeof extraOptions === "object" && Array.isArray(extraOptions.civilDates)
    ? extraOptions.civilDates
    : null;
  const zonedNoonDates = Boolean(extraOptions && typeof extraOptions === "object" && extraOptions.zonedNoonDates);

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
    const { base, next, prev } = resolveDateTripletParts(dates[i], lng, timeZone, civilDates ? civilDates[i] : null, zonedNoonDates);
    const pt = getSingleDayClone(base[0], base[1], base[2]);
    const nextPt = getSingleDayClone(next[0], next[1], next[2]);
    const prevPt = getSingleDayClone(prev[0], prev[1], prev[2]);
    results[i] = finalizeDayScheduleFromTriplet(pt, nextPt, prevPt, params);
  }
  return results;
}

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
  return computeBearing(latNum, lngNum, KAABA_LAT, KAABA_LNG);
}

const MAX_BOUNDARY_CACHE_ENTRIES = 16;
const boundaryCache = new Map();

function resolveCoords(coords, { throwOnInvalid = false } = {}) {
  if (coords && typeof coords === "object") {
    const rawLat = coords.lat ?? coords.latitude;
    const rawLng = coords.lng ?? coords.longitude;
    if (
      rawLat !== null && rawLat !== undefined && rawLat !== "" &&
      rawLng !== null && rawLng !== undefined && rawLng !== ""
    ) {
      const lat = Number(rawLat);
      const lng = Number(rawLng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng, latitude: lat, longitude: lng };
      }
    }
  }
  if (throwOnInvalid) {
    throw new Error("PrayerTiming requires valid coordinates ({ latitude, longitude } or { lat, lng }).");
  }
  return null;
}

function getSunsetBoundaries(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
  const resolved = resolveCoords(coords);
  if (!resolved) return null;
  const ref = TzDate.toSafeDate(now);
  const tz = TzDate.normalizeTimeZone(timeZone);
  const normalizedSettings = normalizeCalcSettings(calcSettings);
  const dateKey = TzDate.getCivilDateKey(ref, tz);
  const key = `${dateKey}|${tz}|${resolved.lat},${resolved.lng}|${serializeNormalizedCalcSettingsKey(normalizedSettings)}`;

  if (boundaryCache.has(key)) return boundaryCache.get(key);

  const params = buildParameters(resolved, normalizedSettings);
  const schedule = computeDaySchedule(resolved, ref, params, tz ? { timeZone: tz } : undefined);
  const { pt = null, sunnah = null, ongoingNight = null } = schedule || {};
  const entry = {
    key,
    dateKey,
    timeZone: tz,
    coords: { lat: resolved.lat, lng: resolved.lng },
    sunset: pickValidSunset(pt),
    fajr: pt && TzDate.isValidDateObj(pt.fajr) ? pt.fajr : null,
    prevSunset: schedule && TzDate.isValidDateObj(schedule.prevSunset) ? schedule.prevSunset : null,
    nextFajr: schedule && TzDate.isValidDateObj(schedule.nextFajr) ? schedule.nextFajr : null,
    pt,
    sunnah,
    ongoingNight,
    prevSunnah: ongoingNight
  };

  if (boundaryCache.size >= MAX_BOUNDARY_CACHE_ENTRIES) {
    const oldestKey = boundaryCache.keys().next().value;
    if (oldestKey !== undefined) boundaryCache.delete(oldestKey);
  }
  boundaryCache.set(key, entry);
  return entry;
}

function getNextSunsetBoundary(now = new Date(), coords = null, calcSettings = null, timeZone = "") {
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

function invalidateSunsetBoundaryCache() {
  boundaryCache.clear();
}

function buildCalcParameters(coordsOrLatLng, settings) {
  const coords = resolveCoords(coordsOrLatLng, { throwOnInvalid: true });
  return buildParameters(coords, normalizeCalcSettings(settings));
}

function computePrayerTimes(coordsOrLatLng, date, settings, options = {}) {
  const coords = resolveCoords(coordsOrLatLng, { throwOnInvalid: true });
  const params = options.params || buildCalcParameters(coords, settings);
  const timeZone = options.timeZone || settings?.timeZone || "";
  const schedule = computeDaySchedule(coords, date, params, timeZone ? { timeZone } : undefined);
  return { ...schedule, prevSunnah: schedule.ongoingNight };
}

function getPrayerPeriodBucket(now, baseTimes, options = {}) {
  const { pt, sunnah } = baseTimes;
  const ongoingSunnah = options.ongoingSunnah || baseTimes.ongoingSunnah || baseTimes.ongoingNight || baseTimes.prevSunnah || null;
  const prevSunset = options.prevSunset || baseTimes.prevSunset || null;
  if (TzDate.isValidDateObj(prevSunset) && now < prevSunset) {
    return now >= prevSunset.getTime() - 900000 ? 4.5 : 4;
  }
  const { asrStart, ishaStart } = resolveCombinedPrayerStarts({
    dayPt: pt,
    eveningPt: pt,
    showAsrFadila: Boolean(options.showAsrFadila),
    showIshaOpt: Boolean(options.showIshaOpt)
  });
  const ghuroobStartMs = TzDate.isValidDateObj(pt.sunset) ? pt.sunset.getTime() - 900000 : NaN;

  if (now < pt.fajr) {
    if (ongoingSunnah) {
      if (TzDate.isValidDateObj(ongoingSunnah.lastThirdOfTheNight) && now >= ongoingSunnah.lastThirdOfTheNight) return -1;
      if (TzDate.isValidDateObj(ongoingSunnah.middleOfTheNight) && now >= ongoingSunnah.middleOfTheNight) return -2;
    }
    return 0;
  }
  if (now < pt.sunrise) return 1;
  if (now < pt.dhuhr) return 2;
  if (now < asrStart) return 3;
  if (TzDate.isValidDateObj(pt.asr) && now < pt.asr) return 3.5;
  if (Number.isFinite(ghuroobStartMs) && now < ghuroobStartMs) return 4;
  if (now < pt.sunset) return 4.5;
  if (now < pt.maghrib) return 5;
  if (now < ishaStart) return 6;
  if (TzDate.isValidDateObj(pt.isha) && now < pt.isha) return 6.5;
  if (now < sunnah.middleOfTheNight) return 7;
  if (sunnah.lastThirdOfTheNight && now < sunnah.lastThirdOfTheNight) return 8;
  return 9;
}

function computePassiveAlertBoundary(now, prefs, { src = null, coords = null, calcSettings = null, timeZone = "", hijriOffset = 0, showAsrFadila = false, showIshaOpt = false } = {}) {
  const nowMs = TzDate.isValidDateObj(now) ? now.getTime() : Date.now();
  if (!Number.isFinite(nowMs)) return { catchupDue: false, boundaryMs: Infinity };
  const preMs = Math.max(0, Number(prefs?.preAlertMinutes) || 0) * MS_MIN;
  let catchupDue = false;
  let boundaryMs = Infinity;
  const addMs = (ts, allowCatchup = true) => {
    if (!Number.isFinite(ts)) return;
    const elapsed = nowMs - ts;
    if (allowCatchup && elapsed >= 0 && elapsed <= ALERT_CATCHUP_MS) catchupDue = true;
    else if (ts > nowMs && ts < boundaryMs) boundaryMs = ts;
  };
  const addDt = (dt, includePre = true, allowCatchup = true) => {
    if (!TzDate.isValidDateObj(dt)) return;
    const ts = dt.getTime();
    addMs(ts, allowCatchup);
    if (includePre && preMs > 0) addMs(ts - preMs, allowCatchup);
  };
  const addCollected = (opts) => {
    for (const entry of collectPassiveAlertTimestamps({ ...opts, prefs, showAsrFadila, showIshaOpt })) {
      addMs(entry.ts, entry.allowCatchup);
      if (entry.includePre && preMs > 0) addMs(entry.ts - preMs, entry.allowCatchup);
    }
  };
  const buildDayTimingCtx = (refDate) => {
    const civil = TzDate.getCivilDate(refDate, timeZone);
    const dayHijri = resolveShiftedHijriCivilDate(civil.year, civil.month, civil.day, hijriOffset);
    const nextNightHijri = dayHijri ? addHijriDays(dayHijri, 1) : null;
    return {
      civilDow: civil.dow,
      dayHijri,
      nextNightHijri,
      dayMonthLen: dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30,
      nightMonthLen: nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30
    };
  };
  if (src) {
    for (const st of src.coreStations || []) {
      const sid = st?.id;
      if (!sid) continue;
      if (Object.hasOwn(DIRECT_ALERT_PREF_MAP, sid)) {
        if (isAlertPrefEnabled(DIRECT_ALERT_PREF_MAP[sid], prefs)) addDt(st.time, true);
      } else if (NAWAFIL_ALERT_STATION_SET.has(sid) && isAlertPrefEnabled("nawafil", prefs)) {
        addDt(st.time, false);
      }
    }
    if (prefs && (isAlertPrefEnabled("extraStations", prefs) || isAlertPrefEnabled("nawafil", prefs) || isAlertPrefEnabled("nightPrayer", prefs))) {
      for (const st of src.allStations || []) {
        if (st && !st.isCore) addDt(st.time, false, false);
      }
    }
    if (src.alertSpecials && typeof src.alertSpecials === "object") {
      for (const [key, st] of Object.entries(src.alertSpecials)) {
        const prefKey = Object.hasOwn(DIRECT_ALERT_PREF_MAP, key) ? DIRECT_ALERT_PREF_MAP[key] : null;
        if (prefKey && isAlertPrefEnabled(prefKey, prefs)) addDt(st?.time, true);
      }
    }
    if (src.nextBase) addCollected({ pt: src.nextBase.pt, sunnah: src.nextBase.sunnah, includeOccasions: true, ...buildDayTimingCtx(TzDate.shiftCalendarDate(now, 1, timeZone)) });
    if (src.prevPt) addCollected({ pt: src.prevPt, occasionsOnly: true, includeOccasions: true });
    if (src.basePt) addCollected({ pt: src.basePt, occasionsOnly: true, includeOccasions: true });
  } else if (coords) {
    const base = computeDaySchedule(coords, now, calcSettings, { timeZone });
    const nextDate = TzDate.shiftCalendarDate(now, 1, timeZone);
    const next = computeDaySchedule(coords, nextDate, calcSettings, { timeZone });
    const prevDate = TzDate.shiftCalendarDate(now, -1, timeZone);
    const prev = computeDaySchedule(coords, prevDate, calcSettings, { timeZone });
    if (base) addCollected({ pt: base.pt, sunnah: base.sunnah, ongoingNight: base.ongoingNight, nextFajr: base.nextFajr, includeOccasions: true, ...buildDayTimingCtx(now) });
    if (next) addCollected({ pt: next.pt, sunnah: next.sunnah, includeOccasions: true, ...buildDayTimingCtx(nextDate) });
    if (prev) addCollected({ pt: prev.pt, sunnah: prev.sunnah, includeOccasions: true, ...buildDayTimingCtx(prevDate) });
  }
  if (!Number.isFinite(boundaryMs) && src && Number.isFinite(src.nextTransitionMs) && src.nextTransitionMs > nowMs) {
    boundaryMs = src.nextTransitionMs;
  }
  return { catchupDue, boundaryMs };
}

Object.assign(coreHooks, {
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache,
  _pab: computePassiveAlertBoundary
});

const AstroEngine = {
  HighLatitudeRule,
  Madhab,
  METHOD_PRESETS,
  DEFAULT_TIMING_SETTINGS: DEFAULT_CALC_SETTINGS,
  shiftCalendarDate: TzDate.shiftCalendarDate,
  unwindAngle,
  julianDay,
  solarCoordinates,
  solveSolarTransitUtcHours,
  solveAltitudeUtcHours,
  solveAsrUtcHours,
  buildParameters,
  buildCalcParameters,
  computeNightBoundaries,
  computeDaySchedule,
  computeMonthSchedules,
  computePrayerTimes,
  getPrayerPeriodBucket,
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache,
  computeBearing,
  computeQibla
};

export {
  computeNightBoundaries,
  buildCalcParameters,
  computePrayerTimes,
  getPrayerPeriodBucket,
  getSunsetBoundaries,
  getNextSunsetBoundary,
  invalidateSunsetBoundaryCache
};

export default AstroEngine;
