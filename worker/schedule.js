/**
 * Multi-city prayer schedule precomputation for Cloudflare D1 + FCM Topics.
 *
 * Reuses the repository's canonical Meeus/NOAA engine (`assets/js/astro-engine.js`)
 * and calculation settings normalization (`assets/js/state.js`) so push schedules
 * match the client UI to the exact second.
 */
import AstroEngine from "../assets/js/astro-engine.js";
import TzDate, {
  normalizeCalcSettings,
  serializeNormalizedCalcSettingsKey,
  normalizeAlertPrefs
} from "../assets/js/state.js";

const PRECOMPUTE_HORIZON_DAYS = 21;
const REPLENISH_THRESHOLD_DAYS = 14;
const CLEANUP_RETENTION_SEC = 3 * 24 * 3600;
const INACTIVE_BUCKET_RETENTION_SEC = 30 * 24 * 3600;
const MAX_PRE_OFFSETS = [5, 10, 15];

const PUSH_STATIONS = Object.freeze([
  { id: "subh", prefKey: "fajr", name: "صلاة الصبح", source: "pt", prop: "fajr", isAdhan: true },
  { id: "shuruq", prefKey: "shuruq", name: "الشروق", source: "pt", prop: "sunrise", isAdhan: false },
  { id: "dhuhr", prefKey: "dhuhr", name: "صلاة الظهر", source: "pt", prop: "dhuhr", isAdhan: true },
  { id: "asr", prefKey: "asr", name: "صلاة العصر", source: "pt", prop: "asr", isAdhan: true },
  { id: "maghrib", prefKey: "maghrib", name: "صلاة المغرب", source: "pt", prop: "maghrib", isAdhan: true },
  { id: "isha", prefKey: "isha", name: "صلاة العشاء", source: "pt", prop: "isha", isAdhan: true },
  { id: "midnight", prefKey: "midnight", name: "منتصف الليل الشرعي", source: "sunnah", prop: "middleOfTheNight", isAdhan: false },
  { id: "layl", prefKey: "nightPrayer", name: "صلاة الليل", source: "sunnah", prop: "lastThirdOfTheNight", isAdhan: false }
]);

const PUSH_STATION_BY_ID = new Map(PUSH_STATIONS.map(st => [st.id, st]));

function quantizeCoord(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100) / 100;
}

function normalizeBucketInput({ coords, timezone, calcSettings, cityLabel = "" }) {
  const rawLat = Number(coords?.lat ?? coords?.latitude);
  const rawLng = Number(coords?.lng ?? coords?.longitude);
  if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng) || Math.abs(rawLat) > 90 || Math.abs(rawLng) > 180) {
    throw new Error("Invalid coordinates");
  }
  const lat = quantizeCoord(rawLat);
  const lng = quantizeCoord(rawLng);
  const tz = TzDate.normalizeTimeZone(timezone) || "UTC";
  const normalizedCalc = normalizeCalcSettings(calcSettings);
  const calcKey = serializeNormalizedCalcSettingsKey(normalizedCalc);
  const cleanLabel = typeof cityLabel === "string" ? cityLabel.trim().slice(0, 80) : "";
  return {
    lat,
    lng,
    timezone: tz,
    calcSettings: normalizedCalc,
    calcKey,
    cityLabel: cleanLabel
  };
}

async function computeBucketId(bucketInput, cryptoImpl = globalThis.crypto) {
  const sig = `${bucketInput.lat.toFixed(2)},${bucketInput.lng.toFixed(2)}|${bucketInput.timezone}|${bucketInput.calcKey}`;
  const digest = await cryptoImpl.subtle.digest("SHA-256", new TextEncoder().encode(sig));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function buildTopicName(bucketId, stationId, preAlertMinutes = 0) {
  const pre = Number(preAlertMinutes) || 0;
  return pre > 0
    ? `amli_${bucketId}_${stationId}_pre${pre}`
    : `amli_${bucketId}_${stationId}`;
}

function resolveSubscribedTopics(bucketId, rawAlertPrefs) {
  const prefs = normalizeAlertPrefs(rawAlertPrefs);
  if (prefs.enabled === false) {
    return { topics: [], preAlertMinutes: 0 };
  }
  const preMins = MAX_PRE_OFFSETS.includes(Number(prefs.preAlertMinutes))
    ? Number(prefs.preAlertMinutes)
    : 0;
  const topics = [];
  for (const st of PUSH_STATIONS) {
    if (!prefs[st.prefKey]) continue;
    topics.push(buildTopicName(bucketId, st.id, 0));
    if (preMins > 0) {
      topics.push(buildTopicName(bucketId, st.id, preMins));
    }
  }
  return { topics, preAlertMinutes: preMins };
}

function formatLocalTimeArabic(date, timeZone) {
  try {
    return new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    }).format(date);
  } catch {
    const hh = String(date.getUTCHours()).padStart(2, "0");
    const mm = String(date.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }
}

function formatUtcIsoDate(date) {
  const y = String(date.getUTCFullYear()).padStart(4, "0");
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function normalizePreOffsetsList(offsets) {
  const out = new Set();
  if (Array.isArray(offsets)) {
    for (const v of offsets) {
      const n = Number(v);
      if (MAX_PRE_OFFSETS.includes(n)) out.add(n);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Precomputes upcoming prayer and pre-alert notification rows in UTC (exact second precision)
 * for a single bucket over `horizonDays` days starting from `startDate`.
 */
function precomputeBucketSchedules({
  bucketId,
  lat,
  lng,
  timezone,
  calcSettings,
  preOffsets = [],
  startDate = new Date(),
  horizonDays = PRECOMPUTE_HORIZON_DAYS
}) {
  const normalizedCalc = normalizeCalcSettings(calcSettings);
  const params = AstroEngine.buildCalcParameters({ lat, lng }, normalizedCalc);
  const activePreOffsets = normalizePreOffsetsList(preOffsets);
  const rows = [];
  const startMs = startDate.getTime();
  const minFireSec = Math.floor(startMs / 1000) - 60;
  let lastCivilDateKey = formatUtcIsoDate(startDate);

  for (let dayOffset = 0; dayOffset < horizonDays; dayOffset++) {
    const targetDate = TzDate.shiftCalendarDate(startDate, dayOffset, timezone);
    const civilDateKey = TzDate.getCivilDateKey(targetDate, timezone);
    lastCivilDateKey = civilDateKey;
    const schedule = AstroEngine.computePrayerTimes(
      { lat, lng },
      targetDate,
      normalizedCalc,
      { params, timeZone: timezone }
    );
    if (!schedule?.pt) continue;

    for (const st of PUSH_STATIONS) {
      const rawTime = st.source === "pt"
        ? schedule.pt?.[st.prop]
        : schedule.sunnah?.[st.prop];
      if (!TzDate.isValidDateObj(rawTime)) continue;

      const exactFireSec = Math.round(rawTime.getTime() / 1000);
      const formattedTime = formatLocalTimeArabic(rawTime, timezone);

      if (exactFireSec >= minFireSec) {
        rows.push({
          bucket_id: bucketId,
          topic: buildTopicName(bucketId, st.id, 0),
          station_id: st.id,
          station_name: st.name,
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: formattedTime,
          tag: `${civilDateKey}-${st.id}`,
          fire_at_utc: exactFireSec
        });
      }

      for (const preMins of activePreOffsets) {
        const preFireSec = exactFireSec - preMins * 60;
        if (preFireSec < minFireSec) continue;
        rows.push({
          bucket_id: bucketId,
          topic: buildTopicName(bucketId, st.id, preMins),
          station_id: st.id,
          station_name: st.name,
          is_pre_alert: 1,
          pre_alert_minutes: preMins,
          formatted_time: formattedTime,
          tag: `${civilDateKey}-${st.id}-pre-${preMins}`,
          fire_at_utc: preFireSec
        });
      }
    }
  }

  return {
    rows,
    scheduleThroughUtc: lastCivilDateKey
  };
}

function buildPushNotificationPayload(row) {
  // TEMPORARY: Custom notification copy for the one-off background push test.
  if (row.station_id === "test") {
    return {
      title: "مفاتيح الجنان — اختبار الإشعارات",
      body: "تم تفعيل إشعارات الخلفية السحابية بنجاح — تصلك التنبيهات حتى عند إغلاق التطبيق.",
      tag: row.tag,
      stationId: row.station_id,
      stationName: row.station_name,
      isPreAlert: "0",
      preAlertMinutes: "0",
      formattedTime: row.formatted_time || "",
      fireAtUtc: String(row.fire_at_utc),
      url: "/"
    };
  }

  const isPreAlert = Boolean(row.is_pre_alert);
  const preMins = Number(row.pre_alert_minutes) || 0;
  const stationMeta = PUSH_STATION_BY_ID.get(row.station_id);
  const isAdhan = Boolean(!isPreAlert && stationMeta?.isAdhan);
  const title = isPreAlert
    ? `مفاتيح الجنان — تذكير قبل ${row.station_name}`
    : `مفاتيح الجنان — ${row.station_name}`;
  const body = isPreAlert
    ? `بعد ${preMins} دقيقة يحين وقت ${row.station_name} (${row.formatted_time})`
    : `حان الآن وقت ${row.station_name} (${row.formatted_time})`;
  const url = isAdhan ? `/?playAdhan=${encodeURIComponent(row.station_id)}` : "/";

  return {
    title,
    body,
    tag: row.tag,
    stationId: row.station_id,
    stationName: row.station_name,
    isPreAlert: isPreAlert ? "1" : "0",
    preAlertMinutes: String(preMins),
    formattedTime: row.formatted_time,
    fireAtUtc: String(row.fire_at_utc),
    url
  };
}

export {
  PRECOMPUTE_HORIZON_DAYS,
  REPLENISH_THRESHOLD_DAYS,
  CLEANUP_RETENTION_SEC,
  INACTIVE_BUCKET_RETENTION_SEC,
  PUSH_STATIONS,
  PUSH_STATION_BY_ID,
  quantizeCoord,
  normalizeBucketInput,
  computeBucketId,
  buildTopicName,
  resolveSubscribedTopics,
  formatLocalTimeArabic,
  formatUtcIsoDate,
  normalizePreOffsetsList,
  precomputeBucketSchedules,
  buildPushNotificationPayload
};
