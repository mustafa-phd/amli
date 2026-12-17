/**
 * Pure calculation settings & Islamic day context helpers.
 * Depends ONLY on tz-date.js (zero astro-engine.js dependency).
 */
import TzDate from "./tz-date.js";

export const CALC_SETTINGS_VERSION = 1;
export const CALC_ANGLE_MIN = 0;
export const CALC_ANGLE_MAX = 30;
export const CALC_METHOD_IDS = Object.freeze([
  "Jafari",
  "Tehran",
  "MuslimWorldLeague",
  "Egyptian",
  "Karachi",
  "UmmAlQura",
  "Dubai",
  "MoonsightingCommittee",
  "NorthAmerica",
  "Kuwait",
  "Qatar",
  "Singapore",
  "Turkey",
  "Other"
]);
export const HIGH_LATITUDE_RULE_IDS = Object.freeze([
  "recommended",
  "MiddleOfTheNight",
  "SeventhOfTheNight",
  "TwilightAngle"
]);
export const ASR_MADHAB_IDS = Object.freeze(["Shafi", "Hanafi"]);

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

export function serializeNormalizedCalcSettingsKey(s) {
  const a = s.adjustments;
  const ang = s.customAngles;
  return `${s.method}|${ang.fajr},${ang.maghrib},${ang.isha}|${s.highLatitudeRule}|${s.madhab}|${a.fajr},${a.sunrise},${a.dhuhr},${a.asr},${a.maghrib},${a.isha},${a.nightPrayer}`;
}

export function serializeCalcSettingsKey(settings) {
  return serializeNormalizedCalcSettingsKey(normalizeCalcSettings(settings));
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
