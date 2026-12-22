/**
 * Zero-dependency client-side civil-date timezone utility module.
 * Uses native Intl.DateTimeFormat (formatToParts) with per-IANA-timezone
 * formatter caching and pure UTC civil-date arithmetic.
 */

const DATE_PARTS_CACHE = new Map();
const DATETIME_PARTS_CACHE = new Map();
const VALID_TZ_CACHE = new Map();
const CIVIL_DATE_MINUTE_CACHE = new Map();
const CIVIL_DATE_CACHE_MAX = 64;
let localDatePartsFmt = null;
let localDateTimePartsFmt = null;

export function isValidDateObj(d) {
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

function normalizeTimeZone(timeZone) {
  return typeof timeZone === "string" ? timeZone.trim() : "";
}

const DATE_FMT_OPTS = { year: "numeric", month: "2-digit", day: "2-digit" };
const DATETIME_FMT_OPTS = { ...DATE_FMT_OPTS, hour: "2-digit", minute: "2-digit", hourCycle: "h23" };

function getLocalPartsFormatter(withTime) {
  if (withTime) {
    return (localDateTimePartsFmt ||= new Intl.DateTimeFormat("en-US", DATETIME_FMT_OPTS));
  }
  return (localDatePartsFmt ||= new Intl.DateTimeFormat("en-US", DATE_FMT_OPTS));
}

function getPartsFormatter(timeZone, withTime = false) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalPartsFormatter(withTime);
  const cache = withTime ? DATETIME_PARTS_CACHE : DATE_PARTS_CACHE;
  if (cache.has(tz)) return cache.get(tz);
  const baseOpts = withTime ? DATETIME_FMT_OPTS : DATE_FMT_OPTS;
  try {
    const fmt = new Intl.DateTimeFormat("en-US", { ...baseOpts, timeZone: tz });
    cache.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalPartsFormatter(withTime);
    cache.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function isValidTimeZone(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return false;
  if (VALID_TZ_CACHE.has(tz)) return VALID_TZ_CACHE.get(tz);
  getPartsFormatter(tz, false);
  return Boolean(VALID_TZ_CACHE.get(tz));
}

function formatCivilDateKey(year, month, day) {
  const y = String(Math.trunc(Number(year) || 0)).padStart(4, "0");
  const m = String(Math.trunc(Number(month) || 0)).padStart(2, "0");
  const d = String(Math.trunc(Number(day) || 0)).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildCivilDate(year, month, day) {
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const y = utc.getUTCFullYear();
  const m = utc.getUTCMonth() + 1;
  const d = utc.getUTCDate();
  return {
    year: y,
    month: m,
    day: d,
    dow: utc.getUTCDay(),
    key: formatCivilDateKey(y, m, d)
  };
}

function isCivilDateTuple(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !(value instanceof Date) &&
    Number.isInteger(value.year) &&
    Number.isInteger(value.month) &&
    Number.isInteger(value.day)
  );
}

function getCivilDate(date = new Date(), timeZone = "") {
  if (isCivilDateTuple(date)) {
    return buildCivilDate(date.year, date.month, date.day);
  }
  const d = toSafeDate(date);
  const tz = normalizeTimeZone(timeZone);
  const minuteKey = `${Math.floor(d.getTime() / 60000)}|${tz}`;
  const cached = CIVIL_DATE_MINUTE_CACHE.get(minuteKey);
  if (cached) return cached;
  let result = null;
  try {
    const fmt = getPartsFormatter(tz, false);
    const parts = fmt.formatToParts(d);
    let year = NaN;
    let month = NaN;
    let day = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") year = Number(p.value);
      else if (p.type === "month") month = Number(p.value);
      else if (p.type === "day") day = Number(p.value);
    }
    if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
      result = buildCivilDate(year, month, day);
    }
  } catch {
    // Fall through to browser-local Date accessors.
  }
  if (!result) {
    result = buildCivilDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }
  if (CIVIL_DATE_MINUTE_CACHE.size >= CIVIL_DATE_CACHE_MAX) {
    CIVIL_DATE_MINUTE_CACHE.clear();
  }
  CIVIL_DATE_MINUTE_CACHE.set(minuteKey, result);
  return result;
}

function getCivilDateKey(date = new Date(), timeZone = "") {
  return getCivilDate(date, timeZone).key;
}

function shiftCivilDate(civilOrDate, deltaDays = 0, timeZone = "") {
  const base = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const delta = Math.trunc(Number(deltaDays) || 0);
  return buildCivilDate(base.year, base.month, base.day + delta);
}

function civilDateToUtcNoon(civilOrYear, month, day) {
  if (isCivilDateTuple(civilOrYear)) {
    return new Date(Date.UTC(civilOrYear.year, civilOrYear.month - 1, civilOrYear.day, 12, 0, 0));
  }
  return new Date(Date.UTC(Number(civilOrYear), Number(month) - 1, Number(day), 12, 0, 0));
}

function civilDateToZonedNoon(civilOrDate, timeZone = "") {
  const civil = isCivilDateTuple(civilOrDate)
    ? civilOrDate
    : getCivilDate(civilOrDate, timeZone);
  const guessMs = Date.UTC(civil.year, civil.month - 1, civil.day, 12, 0, 0);
  try {
    const parts = getPartsFormatter(timeZone, true).formatToParts(new Date(guessMs));
    let y = NaN, m = NaN, d = NaN, h = NaN, min = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") y = Number(p.value);
      else if (p.type === "month") m = Number(p.value);
      else if (p.type === "day") d = Number(p.value);
      else if (p.type === "hour") h = Number(p.value);
      else if (p.type === "minute") min = Number(p.value);
    }
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) && Number.isInteger(h) && Number.isInteger(min)) {
      const zonedAsUtcMs = Date.UTC(y, m - 1, d, h === 24 ? 0 : h, min, 0);
      return new Date(2 * guessMs - zonedAsUtcMs);
    }
  } catch {}
  return new Date(guessMs);
}

function shiftCalendarDate(date = new Date(), deltaDays = 0, timeZone = "") {
  const shifted = shiftCivilDate(date, deltaDays, timeZone);
  return civilDateToZonedNoon(shifted, timeZone);
}

const TzDate = {
  isValidDateObj,
  toSafeDate,
  normalizeTimeZone,
  isValidTimeZone,
  formatCivilDateKey,
  getCivilDate,
  getCivilDateKey,
  shiftCivilDate,
  civilDateToUtcNoon,
  civilDateToZonedNoon,
  shiftCalendarDate
};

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
  if (isValidDateObj(pt.sunset)) return pt.sunset;
  if (isValidDateObj(pt.maghrib)) return pt.maghrib;
  return null;
}

export function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const boundary = pickValidSunset(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const prevBoundary = pickValidSunset(prevPt);
  const isBeforePrevSunset = !sunsetRolled && Boolean(prevBoundary && ref < prevBoundary);
  const rollover = sunsetRolled ? 1 : (isBeforePrevSunset ? -1 : 0);
  const hasFajr = Boolean(pt && isValidDateObj(pt.fajr));
  const isPreFajr = !sunsetRolled && !isBeforePrevSunset && hasFajr && ref < pt.fajr;
  const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
  const civilDate = getCivilDate(ref, timeZone);
  const shiftedCivilDate = shiftCivilDate(civilDate, rollover);
  const shiftedGreg = civilDateToUtcNoon(shiftedCivilDate);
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
    nightEnd = (nextPt && isValidDateObj(nextPt.fajr))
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

export default TzDate;
