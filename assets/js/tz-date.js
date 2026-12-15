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

export function toSafeDate(date) {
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

function getLocalDatePartsFormatter() {
  if (!localDatePartsFmt) {
    localDatePartsFmt = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
  }
  return localDatePartsFmt;
}

function getLocalDateTimePartsFormatter() {
  if (!localDateTimePartsFmt) {
    localDateTimePartsFmt = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });
  }
  return localDateTimePartsFmt;
}

function getDatePartsFormatter(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalDatePartsFormatter();
  if (DATE_PARTS_CACHE.has(tz)) return DATE_PARTS_CACHE.get(tz);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: tz
    });
    DATE_PARTS_CACHE.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalDatePartsFormatter();
    DATE_PARTS_CACHE.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function getDateTimePartsFormatter(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return getLocalDateTimePartsFormatter();
  if (DATETIME_PARTS_CACHE.has(tz)) return DATETIME_PARTS_CACHE.get(tz);
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: tz
    });
    DATETIME_PARTS_CACHE.set(tz, fmt);
    VALID_TZ_CACHE.set(tz, true);
    return fmt;
  } catch {
    const fallback = getLocalDateTimePartsFormatter();
    DATETIME_PARTS_CACHE.set(tz, fallback);
    VALID_TZ_CACHE.set(tz, false);
    return fallback;
  }
}

function isValidTimeZone(timeZone) {
  const tz = normalizeTimeZone(timeZone);
  if (!tz) return false;
  if (VALID_TZ_CACHE.has(tz)) return VALID_TZ_CACHE.get(tz);
  getDatePartsFormatter(tz);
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
    const fmt = getDatePartsFormatter(tz);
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
    ? buildCivilDate(civilOrDate.year, civilOrDate.month, civilOrDate.day)
    : getCivilDate(civilOrDate, timeZone);
  const guessMs = Date.UTC(civil.year, civil.month - 1, civil.day, 12, 0, 0);
  try {
    const fmt = getDateTimePartsFormatter(timeZone);
    const parts = fmt.formatToParts(new Date(guessMs));
    let y = NaN;
    let m = NaN;
    let d = NaN;
    let h = NaN;
    let min = NaN;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === "year") y = Number(p.value);
      else if (p.type === "month") m = Number(p.value);
      else if (p.type === "day") d = Number(p.value);
      else if (p.type === "hour") h = Number(p.value);
      else if (p.type === "minute") min = Number(p.value);
    }
    if (
      Number.isInteger(y) &&
      Number.isInteger(m) &&
      Number.isInteger(d) &&
      Number.isInteger(h) &&
      Number.isInteger(min)
    ) {
      const hour24 = h === 24 ? 0 : h;
      const zonedAsUtcMs = Date.UTC(y, m - 1, d, hour24, min, 0);
      const offsetMs = zonedAsUtcMs - guessMs;
      return new Date(guessMs - offsetMs);
    }
  } catch {
    // Fall through to UTC noon.
  }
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

export default TzDate;
