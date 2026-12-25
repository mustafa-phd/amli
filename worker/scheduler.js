/**
 * Multi-city prayer schedule precomputation, second-level precision Cron scheduler,
 * and D1 schedule replenishment engine for Cloudflare Workers Free Tier + FCM Topics.
 *
 * Design notes for Cloudflare Workers Free Tier:
 * - Cron triggers run once per minute (`* * * * *`), firing near `:00`.
 * - `claimDueSchedules` runs a single `db.batch()` round-trip (90s `sending` lease reclaim
 *   + single atomic `UPDATE ... WHERE id IN (SELECT ... LIMIT 45) RETURNING ...`) using
 *   `idx_push_schedules_due`, staying within <= 46 external subrequests (1 cold OAuth2 + 45 FCM).
 * - Claimed rows are grouped by exact `fire_at_utc` second; expired groups (> 180s stale)
 *   are separated before OAuth2 token acquisition, and `getFcmAccessToken` is pre-warmed
 *   concurrently with the first `setTimeout` wait (0ms CPU time) up to `MAX_WAIT_MS = 58_000`.
 * - Outcomes are flushed per dispatched group via `markScheduleOutcomes`.
 */
import AstroEngine from "../assets/js/astro-engine.js";
import TzDate, {
  normalizeCalcSettings,
  serializeNormalizedCalcSettingsKey,
  normalizeAlertPrefs
} from "../assets/js/state.js";
import {
  PUSH_STATIONS,
  PUSH_STATION_BY_ID,
  VALID_PRE_ALERT_OFFSETS,
  buildStationNotificationCopy
} from "../assets/js/alert-prefs.js";
import {
  getFcmAccessToken,
  parseServiceAccount,
  sendFcmTopicMessage
} from "./fcm.js";

const DAILY_REPLENISH_CRON = "15 2 * * *";
const PRECOMPUTE_HORIZON_DAYS = 21;
const REPLENISH_THRESHOLD_DAYS = 14;
const CLEANUP_RETENTION_SEC = 3 * 24 * 3600;
const INACTIVE_BUCKET_RETENTION_SEC = 30 * 24 * 3600;

const MINUTE_WINDOW_SEC = 60;
const MAX_WAIT_MS = 58_000;
const MAX_STALE_SEC = 180;
const CATCHUP_GRACE_SEC = MAX_STALE_SEC;
const SENDING_LEASE_SEC = 90;
const MAX_DUE_ROWS_PER_RUN = 45;
const D1_MULTI_INSERT_ROWS = 11; // 11 rows * 9 bound params = 99 <= D1's 100-param limit
const D1_TEST_INSERT_BATCH_SIZE = 50;
const LOCAL_TIME_FMT_CACHE_MAX = 64;
const CIVIL_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// TEMPORARY: Fixed tag for the one-off background Web Push verification trigger.
const TEMP_TEST_PUSH_TAG = "temp-push-test-20261225-v3";

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaultFetch = (...args) => globalThis.fetch(...args);

const localTimeFormatterCache = new Map();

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
  const preMins = VALID_PRE_ALERT_OFFSETS.includes(Number(prefs.preAlertMinutes))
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

function formatUtcFallbackHHMM(date) {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function getLocalTimeFormatter(timeZone) {
  const tz = TzDate.normalizeTimeZone(timeZone);
  if (!tz) return null;
  let fmt = localTimeFormatterCache.get(tz);
  if (!fmt) {
    if (localTimeFormatterCache.size >= LOCAL_TIME_FMT_CACHE_MAX) {
      localTimeFormatterCache.clear();
    }
    fmt = new Intl.DateTimeFormat("ar-IQ-u-nu-latn", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
    localTimeFormatterCache.set(tz, fmt);
  }
  return fmt;
}

function formatLocalTimeArabic(date, timeZone) {
  try {
    const fmt = getLocalTimeFormatter(timeZone);
    if (!fmt) return formatUtcFallbackHHMM(date);
    return fmt.format(date);
  } catch {
    return formatUtcFallbackHHMM(date);
  }
}

function normalizePreOffsetsList(offsets) {
  const out = new Set();
  if (Array.isArray(offsets)) {
    for (const v of offsets) {
      const n = Number(v);
      if (VALID_PRE_ALERT_OFFSETS.includes(n)) out.add(n);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

function parsePreOffsetsJson(rawJson) {
  try {
    return normalizePreOffsetsList(JSON.parse(rawJson || "[]"));
  } catch {
    return [];
  }
}

function getReplenishThresholdIso(now = new Date()) {
  return new Date(now.getTime() + REPLENISH_THRESHOLD_DAYS * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Derives the first uncovered civil-day offset relative to `TzDate.getCivilDate(now, timezone)`.
 * Clamps to `0` when `scheduleThroughUtc` is null, malformed, or earlier than today's local civil date.
 */
function computeIncrementalStartDayOffset(scheduleThroughUtc, now = new Date(), timezone = "UTC") {
  const m = typeof scheduleThroughUtc === "string" ? CIVIL_DATE_KEY_RE.exec(scheduleThroughUtc.trim()) : null;
  if (!m) return 0;
  const throughUtcDay = Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86_400_000);
  const today = TzDate.getCivilDate(now, timezone);
  const todayUtcDay = Math.floor(Date.UTC(today.year, today.month - 1, today.day) / 86_400_000);
  const diffDays = throughUtcDay - todayUtcDay;
  if (!Number.isFinite(diffDays) || diffDays < 0) return 0;
  return diffDays + 1;
}

/**
 * Precomputes upcoming prayer and pre-alert notification rows in UTC (exact second precision)
 * for a single bucket over `horizonDays` days starting from `startDayOffset` (default `0`).
 * When `startDayOffset === 0`, starts at `dayOffset = -1` so post-midnight subscriptions
 * include remaining ongoing-night stations (`midnight`, `layl`, etc.) from the prior civil day.
 */
function precomputeBucketSchedules({
  bucketId,
  lat,
  lng,
  timezone,
  calcSettings,
  preOffsets = [],
  startDate = new Date(),
  startDayOffset = 0,
  horizonDays = PRECOMPUTE_HORIZON_DAYS
}) {
  const normalizedCalc = normalizeCalcSettings(calcSettings);
  const params = AstroEngine.buildCalcParameters({ lat, lng }, normalizedCalc);
  const activePreOffsets = normalizePreOffsetsList(preOffsets);
  const rows = [];
  const startMs = startDate.getTime();
  const minFireSec = Math.floor(startMs / 1000) - 60;
  const normalizedStartOffset = Math.max(0, Math.trunc(Number(startDayOffset) || 0));
  let lastCivilDateKey = startDate.toISOString().slice(0, 10);

  if (normalizedStartOffset < horizonDays) {
    const firstDayOffset = normalizedStartOffset === 0 ? -1 : normalizedStartOffset;
    for (let dayOffset = firstDayOffset; dayOffset < horizonDays; dayOffset++) {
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
  const { title, body, url } = buildStationNotificationCopy({
    stationId: row.station_id,
    stationName: row.station_name,
    formattedTime: row.formatted_time,
    isPreAlert,
    preAlertMinutes: preMins
  });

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

// TEMPORARY: Schedules a single one-off test push (~1 minute from first Cron run)
// for each active bucket. Relies on UNIQUE(topic, tag) via INSERT OR IGNORE so it
// fires strictly once and never duplicates on subsequent per-minute Cron runs.
async function scheduleOneOffTestPush(db, nowSec) {
  const activeRes = await db.prepare(
    `SELECT bucket_id FROM push_buckets WHERE subscriber_count > 0`
  ).all();
  const buckets = Array.isArray(activeRes?.results) ? activeRes.results : [];
  if (!buckets.length) return 0;

  const insertSql = `
    INSERT OR IGNORE INTO push_schedules (
      bucket_id, topic, station_id, station_name,
      is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `;
  const fireAtUtc = nowSec + 65;

  for (let i = 0; i < buckets.length; i += D1_TEST_INSERT_BATCH_SIZE) {
    const slice = buckets.slice(i, i + D1_TEST_INSERT_BATCH_SIZE);
    const stmts = slice.map(b =>
      db.prepare(insertSql).bind(
        b.bucket_id,
        buildTopicName(b.bucket_id, "subh", 0),
        "test",
        "اختبار الإشعارات",
        0,
        0,
        "",
        TEMP_TEST_PUSH_TAG,
        fireAtUtc
      )
    );
    await db.batch(stmts);
  }
  return buckets.length;
}

const SCHEDULE_INSERT_PREFIX =
  "INSERT OR IGNORE INTO push_schedules (bucket_id, topic, station_id, station_name, is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc, status) VALUES ";
const SCHEDULE_ROW_PLACEHOLDER = "(?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')";

/**
 * Upserts precomputed schedule rows and updates `push_buckets.schedule_through_utc`
 * in a single `db.batch()` call, packing up to 11 rows (99 bound params <= D1's 100-param limit)
 * per multi-row `INSERT OR IGNORE` statement.
 */
async function persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec = Math.floor(Date.now() / 1000)) {
  const stmts = [];
  for (let i = 0; i < rows.length; i += D1_MULTI_INSERT_ROWS) {
    const slice = rows.slice(i, i + D1_MULTI_INSERT_ROWS);
    const placeholders = new Array(slice.length).fill(SCHEDULE_ROW_PLACEHOLDER).join(", ");
    const params = [];
    for (const r of slice) {
      params.push(
        r.bucket_id,
        r.topic,
        r.station_id,
        r.station_name,
        r.is_pre_alert,
        r.pre_alert_minutes,
        r.formatted_time,
        r.tag,
        r.fire_at_utc
      );
    }
    stmts.push(db.prepare(SCHEDULE_INSERT_PREFIX + placeholders).bind(...params));
  }

  stmts.push(
    db.prepare(
      `UPDATE push_buckets SET schedule_through_utc = ?, updated_at_utc = ? WHERE bucket_id = ?`
    ).bind(scheduleThroughUtc, nowSec, bucketId)
  );

  await db.batch(stmts);
  return rows.length;
}

async function precomputeAndPersistBucket(db, {
  bucketId,
  lat,
  lng,
  timezone,
  calcSettings,
  preOffsets = [],
  startDate = new Date(),
  startDayOffset = 0,
  horizonDays = PRECOMPUTE_HORIZON_DAYS,
  nowSec = Math.floor(startDate.getTime() / 1000)
}) {
  const normalizedOffset = Math.max(0, Math.trunc(Number(startDayOffset) || 0));
  if (normalizedOffset >= horizonDays) return 0;
  const { rows, scheduleThroughUtc } = precomputeBucketSchedules({
    bucketId,
    lat,
    lng,
    timezone,
    calcSettings,
    preOffsets,
    startDate,
    startDayOffset: normalizedOffset,
    horizonDays
  });
  return persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec);
}

/**
 * Reclaims abandoned `sending` rows past `SENDING_LEASE_SEC` (90s) and atomically claims
 * up to `limit` due `pending` rows in a single `db.batch()` round-trip, ordered by
 * `fire_at_utc ASC, is_pre_alert ASC, id ASC`.
 */
async function claimDueSchedules(db, { windowStartSec, windowEndSec, nowSec, limit = MAX_DUE_ROWS_PER_RUN }) {
  const leaseCutoffSec = nowSec - SENDING_LEASE_SEC;
  const reclaimStmt = db.prepare(`
    UPDATE push_schedules
    SET status = 'pending', claimed_at_utc = NULL
    WHERE status = 'sending'
      AND fire_at_utc >= ?
      AND fire_at_utc < ?
      AND (claimed_at_utc IS NULL OR claimed_at_utc <= ?)
  `).bind(windowStartSec, windowEndSec, leaseCutoffSec);

  const claimStmt = db.prepare(`
    UPDATE push_schedules
    SET status = 'sending', claimed_at_utc = ?
    WHERE id IN (
      SELECT id FROM push_schedules
      WHERE status = 'pending'
        AND fire_at_utc >= ?
        AND fire_at_utc < ?
      ORDER BY fire_at_utc ASC, is_pre_alert ASC, id ASC
      LIMIT ?
    )
    RETURNING id, bucket_id, topic, station_id, station_name,
              is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc
  `).bind(nowSec, windowStartSec, windowEndSec, limit);

  const batchResults = await db.batch([reclaimStmt, claimStmt]);
  const claimed = Array.isArray(batchResults?.[1]?.results) ? batchResults[1].results : [];
  claimed.sort((a, b) =>
    (Number(a.fire_at_utc) - Number(b.fire_at_utc)) ||
    (Number(a.is_pre_alert) - Number(b.is_pre_alert)) ||
    (Number(a.id) - Number(b.id))
  );
  return claimed;
}

/**
 * Groups claimed schedule rows by exact `fire_at_utc` second (ascending).
 */
function groupSchedulesBySecond(rows) {
  const bySec = new Map();
  for (const row of rows) {
    const sec = Number(row.fire_at_utc);
    if (!Number.isFinite(sec)) continue;
    if (!bySec.has(sec)) bySec.set(sec, []);
    bySec.get(sec).push(row);
  }
  return Array.from(bySec.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([fireAtUtc, items]) => ({ fireAtUtc, items }));
}

async function markScheduleOutcomes(db, outcomes) {
  if (!outcomes.length) return;
  const stmts = outcomes.map(o =>
    db.prepare(`
      UPDATE push_schedules
      SET status = ?, sent_at_utc = ?, error_message = ?
      WHERE id = ?
    `).bind(o.status, o.sentAtUtc, o.errorMessage, o.id)
  );
  await db.batch(stmts);
}

/**
 * Per-minute Cron dispatcher (`* * * * *`).
 * Reclaims stale `sending` leases, atomically claims up to `MAX_DUE_ROWS_PER_RUN` (45) due rows,
 * separates expired groups before OAuth2 token acquisition, pre-warms `getFcmAccessToken`
 * during the first `sleepFn` wait, dispatches FCM HTTP v1 topic notifications, and flushes
 * outcomes per dispatched group.
 */
async function dispatchDueSchedules(env, {
  scheduledTimeMs = Date.now(),
  nowFn = () => Date.now(),
  sleepFn = defaultSleep,
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto
} = {}) {
  const db = env?.DB;
  const serviceAccount = parseServiceAccount(env?.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!db || !serviceAccount) {
    return { configured: false, queried: 0, sent: 0, failed: 0, expired: 0, waitsMs: [] };
  }

  const minuteStartSec = Math.floor(scheduledTimeMs / 60_000) * 60;
  const windowStartSec = minuteStartSec - CATCHUP_GRACE_SEC;
  const windowEndSec = minuteStartSec + MINUTE_WINDOW_SEC;
  const nowSec = Math.floor(nowFn() / 1000);

  // TEMPORARY: Seed one-off test push for active buckets (idempotent via UNIQUE(topic, tag)).
  await scheduleOneOffTestPush(db, nowSec);

  const claimed = await claimDueSchedules(db, { windowStartSec, windowEndSec, nowSec });
  if (!claimed.length) {
    return { configured: true, queried: 0, sent: 0, failed: 0, expired: 0, waitsMs: [] };
  }

  const groups = groupSchedulesBySecond(claimed);
  let sent = 0;
  let failed = 0;
  let expired = 0;
  const waitsMs = [];

  const preCheckMs = nowFn();
  const activeGroups = [];
  const expiredOutcomes = [];
  for (const group of groups) {
    if (group.fireAtUtc * 1000 - preCheckMs < -MAX_STALE_SEC * 1000) {
      for (const item of group.items) {
        expired++;
        expiredOutcomes.push({
          id: item.id,
          status: "failed",
          sentAtUtc: null,
          errorMessage: "Expired before dispatch"
        });
      }
    } else {
      activeGroups.push(group);
    }
  }

  if (expiredOutcomes.length) {
    await markScheduleOutcomes(db, expiredOutcomes);
  }
  if (!activeGroups.length) {
    return {
      configured: true,
      queried: claimed.length,
      sent: 0,
      failed: 0,
      expired,
      waitsMs
    };
  }

  // Pre-warm OAuth2 access token before sleeping so cold-start token latency overlaps the wait.
  const accessTokenPromise = getFcmAccessToken(serviceAccount, {
    fetchImpl,
    cryptoImpl,
    nowMs: nowFn()
  });
  accessTokenPromise.catch(() => {});

  for (const group of activeGroups) {
    const targetMs = group.fireAtUtc * 1000;
    const delayMs = targetMs - nowFn();

    if (delayMs < -MAX_STALE_SEC * 1000) {
      const staleOutcomes = group.items.map(item => {
        expired++;
        return {
          id: item.id,
          status: "failed",
          sentAtUtc: null,
          errorMessage: "Expired before dispatch"
        };
      });
      await markScheduleOutcomes(db, staleOutcomes);
      continue;
    }

    if (delayMs > 0) {
      const boundedWait = Math.min(delayMs, MAX_WAIT_MS);
      waitsMs.push(boundedWait);
      await sleepFn(boundedWait);
    }

    const accessToken = await accessTokenPromise;

    const dispatchResults = await Promise.allSettled(
      group.items.map(item =>
        sendFcmTopicMessage({
          projectId: serviceAccount.projectId,
          accessToken,
          topic: item.topic,
          payload: buildPushNotificationPayload(item),
          fetchImpl
        })
      )
    );

    const dispatchedAtSec = Math.floor(nowFn() / 1000);
    const groupOutcomes = [];
    for (let i = 0; i < group.items.length; i++) {
      const item = group.items[i];
      const res = dispatchResults[i];
      if (res.status === "fulfilled") {
        sent++;
        groupOutcomes.push({
          id: item.id,
          status: "sent",
          sentAtUtc: dispatchedAtSec,
          errorMessage: null
        });
      } else {
        failed++;
        groupOutcomes.push({
          id: item.id,
          status: "failed",
          sentAtUtc: null,
          errorMessage: String(res.reason?.message || res.reason || "FCM send failed").slice(0, 240)
        });
      }
    }
    await markScheduleOutcomes(db, groupOutcomes);
  }

  return {
    configured: true,
    queried: claimed.length,
    sent,
    failed,
    expired,
    waitsMs
  };
}

/**
 * Daily replenishment & cleanup Cron (`15 2 * * *`).
 * - Prunes old schedule rows (> 3 days past fire_at_utc).
 * - Prunes inactive zero-subscriber buckets (> 30 days stale) via `idx_push_buckets_inactive`.
 * - Incrementally computes uncovered civil days for active buckets whose `schedule_through_utc`
 *   is fewer than `REPLENISH_THRESHOLD_DAYS` (14) days ahead via `idx_push_buckets_active_due`.
 */
async function replenishAndCleanupSchedules(env, { now = new Date() } = {}) {
  const db = env?.DB;
  if (!db) {
    return { configured: false, replenishedBuckets: 0, insertedRows: 0, prunedRows: 0, prunedBuckets: 0 };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const cleanupCutoffSec = nowSec - CLEANUP_RETENTION_SEC;
  const inactiveBucketCutoffSec = nowSec - INACTIVE_BUCKET_RETENTION_SEC;
  const thresholdIso = getReplenishThresholdIso(now);

  const pruneRowsRes = await db.prepare(
    `DELETE FROM push_schedules WHERE fire_at_utc < ?`
  ).bind(cleanupCutoffSec).run();

  const pruneBucketsRes = await db.prepare(
    `DELETE FROM push_buckets WHERE subscriber_count <= 0 AND last_active_utc < ?`
  ).bind(inactiveBucketCutoffSec).run();

  const dueBucketsRes = await db.prepare(`
    SELECT bucket_id, lat, lng, timezone, calc_settings_json, pre_offsets_json, schedule_through_utc
    FROM push_buckets
    WHERE subscriber_count > 0
      AND COALESCE(schedule_through_utc, '') < ?
    LIMIT 200
  `).bind(thresholdIso).all();

  const buckets = Array.isArray(dueBucketsRes?.results) ? dueBucketsRes.results : [];
  let replenishedBuckets = 0;
  let insertedRows = 0;

  for (const b of buckets) {
    let calcSettings = {};
    try { calcSettings = JSON.parse(b.calc_settings_json || "{}"); } catch {}
    const preOffsets = parsePreOffsetsJson(b.pre_offsets_json);
    const startDayOffset = computeIncrementalStartDayOffset(b.schedule_through_utc, now, b.timezone);
    if (startDayOffset >= PRECOMPUTE_HORIZON_DAYS) continue;

    insertedRows += await precomputeAndPersistBucket(db, {
      bucketId: b.bucket_id,
      lat: Number(b.lat),
      lng: Number(b.lng),
      timezone: b.timezone,
      calcSettings,
      preOffsets,
      startDate: now,
      startDayOffset,
      horizonDays: PRECOMPUTE_HORIZON_DAYS,
      nowSec
    });
    replenishedBuckets++;
  }

  return {
    configured: true,
    replenishedBuckets,
    insertedRows,
    prunedRows: Number(pruneRowsRes?.meta?.changes || 0),
    prunedBuckets: Number(pruneBucketsRes?.meta?.changes || 0)
  };
}

export {
  DAILY_REPLENISH_CRON,
  PRECOMPUTE_HORIZON_DAYS,
  CATCHUP_GRACE_SEC,
  MAX_WAIT_MS,
  MAX_STALE_SEC,
  SENDING_LEASE_SEC,
  MAX_DUE_ROWS_PER_RUN,
  TEMP_TEST_PUSH_TAG,
  PUSH_STATIONS,
  PUSH_STATION_BY_ID,
  normalizeBucketInput,
  computeBucketId,
  resolveSubscribedTopics,
  formatLocalTimeArabic,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  getReplenishThresholdIso,
  computeIncrementalStartDayOffset,
  precomputeBucketSchedules,
  buildPushNotificationPayload,
  scheduleOneOffTestPush,
  persistBucketSchedules,
  precomputeAndPersistBucket,
  claimDueSchedules,
  dispatchDueSchedules,
  replenishAndCleanupSchedules
};
