/**
 * Second-level precision Cron scheduler and D1 schedule replenishment engine.
 *
 * Design notes for Cloudflare Workers Free Tier:
 * - Cron triggers run once per minute (`* * * * *`), firing near `:00`.
 * - The per-minute handler runs ONLY a single indexed SQL query (`idx_push_schedules_due`)
 *   with zero heavy astronomical calculations.
 * - Rows are atomically claimed (`pending` -> `sending` via `UPDATE ... RETURNING id`) so
 *   overlapping or retried Cron invocations never duplicate a notification.
 * - Claimed rows are grouped by exact `fire_at_utc` second and awaited with `setTimeout`
 *   (which consumes 0ms CPU time in Cloudflare Workers) up to a hard wall-clock guard
 *   (`MAX_WAIT_MS = 58_000`) before dispatching high-priority FCM HTTP v1 topic requests.
 * - Late Cron starts within `CATCHUP_GRACE_SEC` (15s) are still dispatched immediately;
 *   severely stale rows (> `MAX_STALE_SEC` = 180s) are marked expired without sending.
 */
import {
  getFcmAccessToken,
  parseServiceAccount,
  sendFcmTopicMessage
} from "./fcm.js";
import {
  PRECOMPUTE_HORIZON_DAYS,
  REPLENISH_THRESHOLD_DAYS,
  CLEANUP_RETENTION_SEC,
  INACTIVE_BUCKET_RETENTION_SEC,
  formatUtcIsoDate,
  normalizePreOffsetsList,
  precomputeBucketSchedules,
  buildPushNotificationPayload,
  buildTopicName
} from "./schedule.js";

const CATCHUP_GRACE_SEC = 15;
const MINUTE_WINDOW_SEC = 60;
const MAX_WAIT_MS = 58_000;
const MAX_STALE_SEC = 180;
const MAX_DUE_ROWS_PER_RUN = 100;
const D1_INSERT_BATCH_SIZE = 50;
// TEMPORARY: Fixed tag for the one-off background Web Push verification trigger.
const TEMP_TEST_PUSH_TAG = "temp-push-test-20261225-v2";

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaultFetch = (...args) => globalThis.fetch(...args);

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

  for (let i = 0; i < buckets.length; i += D1_INSERT_BATCH_SIZE) {
    const slice = buckets.slice(i, i + D1_INSERT_BATCH_SIZE);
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

/**
 * Upserts precomputed schedule rows into D1 in bounded batches using INSERT OR IGNORE
 * so existing sent/pending rows for the same `(topic, tag)` are never duplicated.
 */
async function persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec = Math.floor(Date.now() / 1000)) {
  const insertSql = `
    INSERT OR IGNORE INTO push_schedules (
      bucket_id, topic, station_id, station_name,
      is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
  `;

  for (let i = 0; i < rows.length; i += D1_INSERT_BATCH_SIZE) {
    const slice = rows.slice(i, i + D1_INSERT_BATCH_SIZE);
    const stmts = slice.map(r =>
      db.prepare(insertSql).bind(
        r.bucket_id,
        r.topic,
        r.station_id,
        r.station_name,
        r.is_pre_alert,
        r.pre_alert_minutes,
        r.formatted_time,
        r.tag,
        r.fire_at_utc
      )
    );
    await db.batch(stmts);
  }

  await db.prepare(
    `UPDATE push_buckets SET schedule_through_utc = ?, updated_at_utc = ? WHERE bucket_id = ?`
  ).bind(scheduleThroughUtc, nowSec, bucketId).run();

  return rows.length;
}

/**
 * Atomically claims due `pending` rows by transitioning them to `sending`.
 * Only rows returned by `RETURNING` are dispatched, guaranteeing idempotency.
 */
async function claimDueSchedules(db, { windowStartSec, windowEndSec, nowSec, limit = MAX_DUE_ROWS_PER_RUN }) {
  const selectRes = await db.prepare(`
    SELECT id, bucket_id, topic, station_id, station_name,
           is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc
    FROM push_schedules
    WHERE status = 'pending'
      AND fire_at_utc >= ?
      AND fire_at_utc < ?
    ORDER BY fire_at_utc ASC, id ASC
    LIMIT ?
  `).bind(windowStartSec, windowEndSec, limit).all();

  const candidates = Array.isArray(selectRes?.results) ? selectRes.results : [];
  if (!candidates.length) return [];

  const claimed = [];
  for (const row of candidates) {
    const claimRes = await db.prepare(`
      UPDATE push_schedules
      SET status = 'sending', claimed_at_utc = ?
      WHERE id = ? AND status = 'pending'
      RETURNING id
    `).bind(nowSec, row.id).all();
    if (Array.isArray(claimRes?.results) && claimRes.results.length > 0) {
      claimed.push(row);
    }
  }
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
 * Queries D1 for due events in the current minute window, claims them idempotently,
 * waits until each exact target second (0ms CPU time via setTimeout), and dispatches
 * high-priority FCM HTTP v1 topic notifications.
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
  let accessToken = null;
  let sent = 0;
  let failed = 0;
  let expired = 0;
  const waitsMs = [];
  const outcomes = [];

  for (const group of groups) {
    const targetMs = group.fireAtUtc * 1000;
    const currentMs = nowFn();
    const delayMs = targetMs - currentMs;

    if (delayMs < -MAX_STALE_SEC * 1000) {
      for (const item of group.items) {
        expired++;
        outcomes.push({
          id: item.id,
          status: "failed",
          sentAtUtc: null,
          errorMessage: "Expired before dispatch"
        });
      }
      continue;
    }

    if (delayMs > 0) {
      const boundedWait = Math.min(delayMs, MAX_WAIT_MS);
      waitsMs.push(boundedWait);
      await sleepFn(boundedWait);
    }

    if (!accessToken) {
      accessToken = await getFcmAccessToken(serviceAccount, {
        fetchImpl,
        cryptoImpl,
        nowMs: nowFn()
      });
    }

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
    for (let i = 0; i < group.items.length; i++) {
      const item = group.items[i];
      const res = dispatchResults[i];
      if (res.status === "fulfilled") {
        sent++;
        outcomes.push({
          id: item.id,
          status: "sent",
          sentAtUtc: dispatchedAtSec,
          errorMessage: null
        });
      } else {
        failed++;
        outcomes.push({
          id: item.id,
          status: "failed",
          sentAtUtc: null,
          errorMessage: String(res.reason?.message || res.reason || "FCM send failed").slice(0, 240)
        });
      }
    }
  }

  await markScheduleOutcomes(db, outcomes);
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
 * - Prunes inactive zero-subscriber buckets (> 30 days stale).
 * - Recomputes 21-day schedules for active buckets whose `schedule_through_utc` is
 *   fewer than `REPLENISH_THRESHOLD_DAYS` (14) days ahead.
 */
async function replenishAndCleanupSchedules(env, { now = new Date() } = {}) {
  const db = env?.DB;
  if (!db) {
    return { configured: false, replenishedBuckets: 0, insertedRows: 0, prunedRows: 0, prunedBuckets: 0 };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const cleanupCutoffSec = nowSec - CLEANUP_RETENTION_SEC;
  const inactiveBucketCutoffSec = nowSec - INACTIVE_BUCKET_RETENTION_SEC;
  const thresholdDate = new Date(now.getTime() + REPLENISH_THRESHOLD_DAYS * 86_400_000);
  const thresholdIso = formatUtcIsoDate(thresholdDate);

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
      AND (schedule_through_utc IS NULL OR schedule_through_utc < ?)
    LIMIT 200
  `).bind(thresholdIso).all();

  const buckets = Array.isArray(dueBucketsRes?.results) ? dueBucketsRes.results : [];
  let replenishedBuckets = 0;
  let insertedRows = 0;

  for (const b of buckets) {
    let calcSettings = {};
    let preOffsets = [];
    try { calcSettings = JSON.parse(b.calc_settings_json || "{}"); } catch {}
    try { preOffsets = normalizePreOffsetsList(JSON.parse(b.pre_offsets_json || "[]")); } catch {}

    const { rows, scheduleThroughUtc } = precomputeBucketSchedules({
      bucketId: b.bucket_id,
      lat: Number(b.lat),
      lng: Number(b.lng),
      timezone: b.timezone,
      calcSettings,
      preOffsets,
      startDate: now,
      horizonDays: PRECOMPUTE_HORIZON_DAYS
    });

    insertedRows += await persistBucketSchedules(db, b.bucket_id, rows, scheduleThroughUtc, nowSec);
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
  CATCHUP_GRACE_SEC,
  MINUTE_WINDOW_SEC,
  MAX_WAIT_MS,
  MAX_STALE_SEC,
  TEMP_TEST_PUSH_TAG,
  scheduleOneOffTestPush,
  persistBucketSchedules,
  claimDueSchedules,
  groupSchedulesBySecond,
  dispatchDueSchedules,
  replenishAndCleanupSchedules
};
