/**
 * Web Push & Cloudflare Worker Scheduler Validator.
 *
 * Verifies:
 * 1. Multi-city prayer schedule precomputation (reusing AstroEngine) with exact UTC second precision.
 * 2. Second-level Cron dispatcher precision, wall-clock guard, late-Cron catch-up, and atomic D1 idempotent claim.
 * 3. Daily D1 replenishment & expired row cleanup.
 * 4. Zero-dependency Web Crypto RS256 JWT signing, OAuth2 token caching, and high-priority FCM HTTP v1 payload structure.
 * 5. Worker HTTP endpoints (`/api/push/config`, `/api/push/subscribe`, `/api/push/unsubscribe`) including graceful unconfigured degradation.
 * 6. Service Worker `push` event handler (display, duplicate suppression, excused-day mute, `/api/` fetch bypass).
 * 7. Client `push-client.js` graceful degradation when backend is unconfigured/404.
 */
import { createAssert, readText, runCli } from "./lib/load-data.mjs";
import { createMockServiceWorker, createMockStorage, loadSwSandbox, withMockEnv, withWorshipEnv } from "./lib/mocks.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import { buildStationNotificationCopy } from "../../assets/js/state.js";
import {
  buildFcmTopicMessageBody,
  getFcmAccessToken,
  resetFcmTokenCache,
  signGoogleServiceAccountJwt
} from "../../worker/fcm.js";
import {
  CATCHUP_GRACE_SEC,
  D1_REPLENISH_BATCH_STMTS,
  DAILY_REPLENISH_CRON,
  MAX_DUE_ROWS_PER_RUN,
  MAX_STALE_SEC,
  MAX_WAIT_MS,
  PRECOMPUTE_HORIZON_DAYS,
  REPLENISH_BUCKET_LIMIT,
  SENDING_LEASE_SEC,
  buildBucketScheduleStatements,
  buildPushNotificationPayload,
  claimDueSchedules,
  computeBucketId,
  computeIncrementalStartDayOffset,
  dispatchDueSchedules,
  formatLocalTimeArabic,
  normalizeBucketInput,
  persistBucketSchedules,
  precomputeBucketSchedules,
  replenishAndCleanupSchedules,
  resolveSubscribedTopics
} from "../../worker/scheduler.js";
import * as workerEntryModule from "../../worker/index.js";
const workerHandler = workerEntryModule.default;
import {
  fetchPushConfig,
  getStoredWebPushState,
  resetPushClientSessionCache,
  syncWebPushSubscription,
  unsubscribeWebPush,
  urlBase64ToUint8Array
} from "../../assets/js/push-client.js";
import { state } from "../../assets/js/state.js";
import { triggerBackgroundAlertSync } from "../../assets/js/core-app.js";

/**
 * Minimal in-memory Cloudflare D1 mock supporting `prepare().bind().all()/first()/run()`
 * and `batch()` for `push_buckets` and `push_schedules`.
 */
function createMockD1() {
  const buckets = new Map();
  let nextScheduleId = 1;
  const schedules = new Map();
  const stats = {
    batchCalls: 0,
    directCalls: 0,
    maxParamsPerStmt: 0,
    lastBatchSize: 0,
    batchSizes: [],
    batchSqls: []
  };

  function execStatement(sql, params) {
    if (params.length > 100) {
      throw new Error(`MockD1 exceeded 100 bound parameters (${params.length}): ${sql.slice(0, 80)}`);
    }
    if (params.length > stats.maxParamsPerStmt) {
      stats.maxParamsPerStmt = params.length;
    }
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("INSERT OR IGNORE INTO push_schedules")) {
      if (params.length % 9 !== 0) {
        throw new Error(`MockD1 invalid push_schedules insert param count: ${params.length}`);
      }
      let inserted = 0;
      for (let i = 0; i < params.length; i += 9) {
        const [bucket_id, topic, station_id, station_name, is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc] = params.slice(i, i + 9);
        let dup = false;
        for (const existing of schedules.values()) {
          if (existing.topic === topic && existing.tag === tag) {
            dup = true;
            break;
          }
        }
        if (dup) continue;
        const id = nextScheduleId++;
        schedules.set(id, {
          id,
          bucket_id,
          topic,
          station_id,
          station_name,
          is_pre_alert,
          pre_alert_minutes,
          formatted_time,
          tag,
          fire_at_utc,
          status: "pending",
          claimed_at_utc: null,
          sent_at_utc: null,
          error_message: null
        });
        inserted++;
      }
      return { results: [], meta: { changes: inserted } };
    }

    if (q.startsWith("UPDATE push_schedules SET status = 'pending', claimed_at_utc = NULL")) {
      const [windowStartSec, windowEndSec, leaseCutoffSec] = params;
      let reclaimed = 0;
      for (const row of schedules.values()) {
        if (
          row.status === "sending" &&
          row.fire_at_utc >= windowStartSec &&
          row.fire_at_utc < windowEndSec &&
          (row.claimed_at_utc == null || row.claimed_at_utc <= leaseCutoffSec)
        ) {
          row.status = "pending";
          row.claimed_at_utc = null;
          reclaimed++;
        }
      }
      return { results: [], meta: { changes: reclaimed } };
    }

    if (q.startsWith("UPDATE push_schedules SET status = 'sending', claimed_at_utc = ? WHERE id IN")) {
      const [claimedAt, windowStartSec, windowEndSec, limit] = params;
      const candidates = Array.from(schedules.values())
        .filter(r => r.status === "pending" && r.fire_at_utc >= windowStartSec && r.fire_at_utc < windowEndSec)
        .sort((a, b) => (a.fire_at_utc - b.fire_at_utc) || (a.is_pre_alert - b.is_pre_alert) || (a.id - b.id))
        .slice(0, limit);
      const claimed = [];
      for (const row of candidates) {
        row.status = "sending";
        row.claimed_at_utc = claimedAt;
        claimed.push({
          id: row.id,
          bucket_id: row.bucket_id,
          topic: row.topic,
          station_id: row.station_id,
          station_name: row.station_name,
          is_pre_alert: row.is_pre_alert,
          pre_alert_minutes: row.pre_alert_minutes,
          formatted_time: row.formatted_time,
          tag: row.tag,
          fire_at_utc: row.fire_at_utc
        });
      }
      return { results: claimed, meta: { changes: claimed.length } };
    }

    if (q.startsWith("UPDATE push_schedules SET status = ?, sent_at_utc = ?")) {
      const [status, sentAt, errMsg, id] = params;
      const row = schedules.get(id);
      if (row) {
        row.status = status;
        row.sent_at_utc = sentAt;
        row.error_message = errMsg;
        return { results: [], meta: { changes: 1 } };
      }
      return { results: [], meta: { changes: 0 } };
    }

    if (q.startsWith("DELETE FROM push_schedules WHERE fire_at_utc < ?")) {
      const [cutoff] = params;
      let removed = 0;
      for (const [id, row] of schedules.entries()) {
        if (row.fire_at_utc < cutoff) {
          schedules.delete(id);
          removed++;
        }
      }
      return { results: [], meta: { changes: removed } };
    }

    if (q.startsWith("DELETE FROM push_buckets WHERE subscriber_count <= 0")) {
      const [cutoff] = params;
      let removed = 0;
      for (const [bid, b] of buckets.entries()) {
        if (b.subscriber_count <= 0 && b.last_active_utc < cutoff) {
          buckets.delete(bid);
          removed++;
        }
      }
      return { results: [], meta: { changes: removed } };
    }

    if (q.startsWith("SELECT bucket_id, lat, lng, timezone, calc_settings_json")) {
      const [thresholdIso, rawLimit] = params;
      const limit = rawLimit !== undefined ? Number(rawLimit) : 200;
      let matched = Array.from(buckets.values())
        .filter(b => b.subscriber_count > 0 && ((b.schedule_through_utc || "") < thresholdIso));
      if (q.includes("ORDER BY COALESCE(schedule_through_utc, '') ASC")) {
        matched.sort((a, b) => {
          const av = a.schedule_through_utc || "";
          const bv = b.schedule_through_utc || "";
          return av < bv ? -1 : av > bv ? 1 : 0;
        });
      }
      matched = matched.slice(0, limit).map(b => ({ ...b }));
      return { results: matched, meta: { changes: 0 } };
    }

    if (q.startsWith("SELECT bucket_id, pre_offsets_json, schedule_through_utc FROM push_buckets")) {
      const [bucketId] = params;
      const b = buckets.get(bucketId);
      return { results: b ? [{ ...b }] : [], meta: { changes: 0 } };
    }

    if (q.startsWith("INSERT INTO push_buckets")) {
      const hasUpsert = q.includes("ON CONFLICT(bucket_id) DO UPDATE");
      const [bucket_id, lat, lng, timezone, city_label, calc_settings_json, pre_offsets_json, created_at_utc, updated_at_utc, last_active_utc, inc] = params;
      const existing = buckets.get(bucket_id);
      if (existing && hasUpsert) {
        if (city_label) existing.city_label = city_label;
        existing.pre_offsets_json = pre_offsets_json;
        existing.subscriber_count += Number(inc || 0);
        existing.updated_at_utc = updated_at_utc;
        existing.last_active_utc = last_active_utc;
        return { results: [], meta: { changes: 1 } };
      }
      if (existing && !hasUpsert) {
        throw new Error(`UNIQUE constraint failed: push_buckets.bucket_id (${bucket_id})`);
      }
      buckets.set(bucket_id, {
        bucket_id,
        lat,
        lng,
        timezone,
        city_label,
        calc_settings_json,
        pre_offsets_json,
        subscriber_count: 1,
        schedule_through_utc: null,
        created_at_utc,
        updated_at_utc,
        last_active_utc
      });
      return { results: [], meta: { changes: 1 } };
    }

    if (q.startsWith("UPDATE push_buckets SET schedule_through_utc = ?")) {
      const [through, updated, bucketId] = params;
      const b = buckets.get(bucketId);
      if (b) {
        b.schedule_through_utc = through;
        b.updated_at_utc = updated;
        return { results: [], meta: { changes: 1 } };
      }
      return { results: [], meta: { changes: 0 } };
    }

    if (q.startsWith("UPDATE push_buckets SET subscriber_count = MAX(0")) {
      const [updated, bucketId] = params;
      const b = buckets.get(bucketId);
      if (b) {
        b.subscriber_count = Math.max(0, b.subscriber_count - 1);
        b.updated_at_utc = updated;
        return { results: [], meta: { changes: 1 } };
      }
      return { results: [], meta: { changes: 0 } };
    }

    if (q.startsWith("UPDATE push_buckets SET city_label = CASE")) {
      const [label1, label2, preOffsetsJson, inc, updated, lastActive, bucketId] = params;
      const b = buckets.get(bucketId);
      if (b) {
        if (label1) b.city_label = label2;
        b.pre_offsets_json = preOffsetsJson;
        b.subscriber_count += inc;
        b.updated_at_utc = updated;
        b.last_active_utc = lastActive;
        return { results: [], meta: { changes: 1 } };
      }
      return { results: [], meta: { changes: 0 } };
    }

    throw new Error(`MockD1 unsupported SQL: ${q}`);
  }

  return {
    buckets,
    schedules,
    stats,
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async all() {
          stats.directCalls++;
          return execStatement(sql, bound);
        },
        async first() {
          stats.directCalls++;
          const res = execStatement(sql, bound);
          return res.results[0] || null;
        },
        async run() {
          stats.directCalls++;
          return execStatement(sql, bound);
        },
        _sql: sql.replace(/\s+/g, " ").trim(),
        _execInBatch() {
          return execStatement(sql, bound);
        }
      };
      return stmt;
    },
    async batch(stmts) {
      stats.batchCalls++;
      stats.lastBatchSize = stmts.length;
      stats.batchSizes.push(stmts.length);
      stats.batchSqls.push(stmts.map(s => s._sql));
      const out = [];
      for (const s of stmts) out.push(s._execInBatch());
      return out;
    }
  };
}

async function generateTestServiceAccount() {
  const kp = await globalThis.crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256"
    },
    true,
    ["sign", "verify"]
  );
  const pkcs8 = await globalThis.crypto.subtle.exportKey("pkcs8", kp.privateKey);
  const b64 = Buffer.from(pkcs8).toString("base64").match(/.{1,64}/g).join("\n");
  const privateKeyPem = `-----BEGIN PRIVATE KEY-----\n${b64}\n-----END PRIVATE KEY-----`;
  return {
    publicKey: kp.publicKey,
    serviceAccountObj: {
      project_id: "amli-test-project",
      client_email: "firebase-adminsdk@amli-test-project.iam.gserviceaccount.com",
      private_key: privateKeyPem
    },
    serviceAccountJson: JSON.stringify({
      project_id: "amli-test-project",
      client_email: "firebase-adminsdk@amli-test-project.iam.gserviceaccount.com",
      private_key: privateKeyPem
    })
  };
}

export async function validateWebPush() {
  const { errors, assert } = createAssert();

  // 1. Multi-city precomputation & deterministic bucket IDs
  const startDate = new Date("2026-12-25T00:00:00Z");
  const baghdadIn = normalizeBucketInput({
    coords: { lat: 33.3152, lng: 44.3661 },
    timezone: "Asia/Baghdad",
    calcSettings: { method: "Jafari" },
    cityLabel: "بغداد"
  });
  const londonIn = normalizeBucketInput({
    coords: { lat: 51.5074, lng: -0.1278 },
    timezone: "Europe/London",
    calcSettings: { method: "MuslimWorldLeague" },
    cityLabel: "لندن"
  });
  const baghdadBucketId = await computeBucketId(baghdadIn);
  const londonBucketId = await computeBucketId(londonIn);
  assert(baghdadBucketId.length === 16 && /^[0-9a-f]{16}$/.test(baghdadBucketId), `Expected 16-char hex bucketId, got ${baghdadBucketId}`);
  assert(baghdadBucketId !== londonBucketId, "Distinct cities/methods must produce distinct bucket IDs");

  const baghdadPre = precomputeBucketSchedules({
    bucketId: baghdadBucketId,
    ...baghdadIn,
    preOffsets: [10],
    startDate,
    horizonDays: 14
  });
  assert(baghdadPre.rows.length >= 14 * 8, `Expected >=112 schedule rows for 14 days, got ${baghdadPre.rows.length}`);
  assert(
    baghdadPre.rows.some(r => r.is_pre_alert === 1 && r.pre_alert_minutes === 10),
    "Precomputed rows must include 10-minute pre-alert entries"
  );
  assert(
    baghdadPre.rows.every(r => Number.isInteger(r.fire_at_utc) && r.fire_at_utc > 1700000000),
    "All precomputed rows must store exact integer UTC seconds in fire_at_utc"
  );

  const resolvedTopics = resolveSubscribedTopics(baghdadBucketId, {
    enabled: true,
    fajr: true,
    dhuhr: true,
    maghrib: true,
    asr: false,
    isha: false,
    shuruq: false,
    midnight: false,
    nightPrayer: false,
    preAlertMinutes: 10
  });
  assert(
    resolvedTopics.topics.length === 6 &&
      resolvedTopics.topics.includes(`amli_${baghdadBucketId}_subh`) &&
      resolvedTopics.topics.includes(`amli_${baghdadBucketId}_subh_pre10`),
    `Expected 6 subscribed topics (3 prayers + 3 pre-alerts), got ${resolvedTopics.topics.join(", ")}`
  );

  // 1b. layl station parity with AstroEngine sunnah.nightPrayer (default & non-zero adjustment)
  for (const adj of [0, -15]) {
    const calcAdj = { method: "Jafari", adjustments: adj ? { nightPrayer: adj } : {} };
    const preAdj = precomputeBucketSchedules({
      bucketId: baghdadBucketId,
      lat: baghdadIn.lat,
      lng: baghdadIn.lng,
      timezone: baghdadIn.timezone,
      calcSettings: calcAdj,
      preOffsets: [10],
      startDate: new Date("2026-12-25T06:00:00+03:00"),
      horizonDays: 1
    });
    const astroSched = AstroEngine.computePrayerTimes(
      { lat: baghdadIn.lat, lng: baghdadIn.lng },
      new Date("2026-12-25T12:00:00+03:00"),
      calcAdj,
      { timeZone: baghdadIn.timezone }
    );
    const expectedSec = Math.round(astroSched.sunnah.nightPrayer.getTime() / 1000);
    const laylRow = preAdj.rows.find(r => r.tag === "2026-12-25-layl");
    const laylPreRow = preAdj.rows.find(r => r.tag === "2026-12-25-layl-pre-10");
    assert(
      laylRow && laylRow.fire_at_utc === expectedSec,
      `layl fire_at_utc must match sunnah.nightPrayer for adj=${adj} (got ${laylRow?.fire_at_utc}, expected ${expectedSec})`
    );
    assert(
      laylPreRow && laylPreRow.fire_at_utc === expectedSec - 600,
      `layl pre-alert must match sunnah.nightPrayer - 10m for adj=${adj}`
    );
  }

  // 1c. Arabic pre-alert pluralization (5/10 -> دقائق, 15 -> دقيقة) & copy parity with alert-prefs.js
  for (const [mins, expectedFragment] of [[5, "بعد 5 دقائق"], [10, "بعد 10 دقائق"], [15, "بعد 15 دقيقة"]]) {
    const payload = buildPushNotificationPayload({
      station_id: "maghrib",
      station_name: "صلاة المغرب",
      is_pre_alert: 1,
      pre_alert_minutes: mins,
      formatted_time: "05:05 م",
      tag: `2026-12-25-maghrib-pre-${mins}`,
      fire_at_utc: 1766670000
    });
    const canonicalCopy = buildStationNotificationCopy({
      stationId: "maghrib",
      stationName: "صلاة المغرب",
      formattedTime: "05:05 م",
      isPreAlert: true,
      preAlertMinutes: mins
    });
    assert(
      payload.body.includes(expectedFragment) && payload.body === canonicalCopy.body && payload.title === canonicalCopy.title && payload.title.startsWith("إعمالي — ") && payload.url === "/",
      `Pre-alert (${mins}m) payload mismatch: ${JSON.stringify(payload)}`
    );
  }

  // 1d. Cached Intl.DateTimeFormat per timezone + UTC fallback on invalid timezone
  {
    const sampleDate = new Date("2026-12-25T15:05:00Z");
    const baghdadFmt1 = formatLocalTimeArabic(sampleDate, "Asia/Baghdad");
    const londonFmt = formatLocalTimeArabic(sampleDate, "Europe/London");
    const utcFmt = formatLocalTimeArabic(sampleDate, "UTC");
    const invalidFmt = formatLocalTimeArabic(sampleDate, "Invalid/Zone");
    assert(
      typeof baghdadFmt1 === "string" && baghdadFmt1.length > 0 && londonFmt.length > 0 && utcFmt.length > 0,
      "formatLocalTimeArabic must format valid timezones"
    );
    assert(invalidFmt === "15:05", `Invalid timezone must fall back to UTC HH:MM (got ${invalidFmt})`);

    const OrigDTF = Intl.DateTimeFormat;
    let dtfConstructs = 0;
    Intl.DateTimeFormat = function SpyDTF(...args) {
      dtfConstructs++;
      return new OrigDTF(...args);
    };
    try {
      const baghdadFmt2 = formatLocalTimeArabic(sampleDate, "Asia/Baghdad");
      const baghdadFmt3 = formatLocalTimeArabic(new Date("2026-12-25T16:10:00Z"), "Asia/Baghdad");
      assert(baghdadFmt2 === baghdadFmt1 && baghdadFmt3.length > 0, "Cached formatter must return identical output");
      assert(dtfConstructs === 0, `Warm formatLocalTimeArabic calls must reuse cached Intl.DateTimeFormat (got ${dtfConstructs} constructions)`);
    } finally {
      Intl.DateTimeFormat = OrigDTF;
    }
  }

  // 1e. Post-midnight ongoing-night alerts (Baghdad with nightPrayer offset & Stockholm summer)
  {
    const baghdadPostMidnight = precomputeBucketSchedules({
      bucketId: baghdadBucketId,
      lat: baghdadIn.lat,
      lng: baghdadIn.lng,
      timezone: "Asia/Baghdad",
      calcSettings: { method: "Jafari", adjustments: { nightPrayer: 120 } },
      preOffsets: [10],
      startDate: new Date("2026-12-26T00:05:00+03:00"),
      horizonDays: 2
    });
    const baghdadPrevTags = baghdadPostMidnight.rows.filter(r => r.tag.startsWith("2026-12-25-")).map(r => r.tag);
    assert(
      baghdadPrevTags.includes("2026-12-25-layl") && baghdadPrevTags.includes("2026-12-25-layl-pre-10") && !baghdadPrevTags.includes("2026-12-25-dhuhr"),
      `Baghdad post-midnight must include ongoing-night layl + pre-alert and omit past daytime rows (got ${baghdadPrevTags.join(", ")})`
    );

    const stockholmPostMidnight = precomputeBucketSchedules({
      bucketId: londonBucketId,
      lat: 59.33,
      lng: 18.07,
      timezone: "Europe/Stockholm",
      calcSettings: { method: "Jafari" },
      preOffsets: [10],
      startDate: new Date("2026-06-21T00:05:00+02:00"),
      horizonDays: 2
    });
    const stockholmPrevTags = stockholmPostMidnight.rows.filter(r => r.tag.startsWith("2026-06-20-")).map(r => r.tag);
    assert(
      stockholmPrevTags.includes("2026-06-20-midnight") && stockholmPrevTags.includes("2026-06-20-layl") && !stockholmPrevTags.includes("2026-06-20-dhuhr"),
      `Stockholm post-midnight must include 2026-06-20-midnight and 2026-06-20-layl and omit past daytime rows (got ${stockholmPrevTags.join(", ")})`
    );
  }

  // 1f. computeMonthSchedules single-call reuse & exact parity across DST, high-latitude/polar, date-line & adjustments
  {
    const origComputeMonth = AstroEngine.computeMonthSchedules;
    const origComputeDay = AstroEngine.computePrayerTimes;
    let monthCalls = 0;
    let singleDayCalls = 0;
    AstroEngine.computeMonthSchedules = function spyMonth(...args) {
      monthCalls++;
      return origComputeMonth.apply(this, args);
    };
    AstroEngine.computePrayerTimes = function spyDay(...args) {
      singleDayCalls++;
      return origComputeDay.apply(this, args);
    };
    try {
      const spyRes = precomputeBucketSchedules({
        bucketId: baghdadBucketId,
        ...baghdadIn,
        preOffsets: [5, 10],
        startDate,
        horizonDays: 21
      });
      assert(
        monthCalls === 1 && singleDayCalls === 0 && spyRes.rows.length > 0,
        `precomputeBucketSchedules must call computeMonthSchedules once and never loop computePrayerTimes (monthCalls=${monthCalls}, dayCalls=${singleDayCalls})`
      );

      const emptyRes = precomputeBucketSchedules({
        bucketId: baghdadBucketId,
        ...baghdadIn,
        preOffsets: [5],
        startDate,
        startDayOffset: 21,
        horizonDays: 21
      });
      assert(
        monthCalls === 1 && emptyRes.rows.length === 0,
        `Empty horizon range must skip computeMonthSchedules and return 0 rows (monthCalls=${monthCalls}, rows=${emptyRes.rows.length})`
      );
    } finally {
      AstroEngine.computeMonthSchedules = origComputeMonth;
      AstroEngine.computePrayerTimes = origComputeDay;
    }

    // Exact row parity vs single-day computePrayerTimes across DST, high-lat/polar, date-line & custom adjustments
    const parityCases = [
      { name: "New York DST spring", lat: 40.71, lng: -74.01, timezone: "America/New_York", calcSettings: { method: "Jafari" }, startDate: new Date("2026-03-07T05:00:00Z"), horizonDays: 4 },
      { name: "London DST autumn", lat: 51.51, lng: -0.13, timezone: "Europe/London", calcSettings: { method: "MuslimWorldLeague", adjustments: { maghrib: 3 } }, startDate: new Date("2026-10-24T05:00:00Z"), horizonDays: 4 },
      { name: "Stockholm polar summer", lat: 59.33, lng: 18.07, timezone: "Europe/Stockholm", calcSettings: { method: "Jafari", adjustments: { nightPrayer: -10 } }, startDate: new Date("2026-06-20T00:05:00+02:00"), horizonDays: 4 },
      { name: "Auckland date-line", lat: -36.85, lng: 174.76, timezone: "Pacific/Auckland", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 },
      { name: "Honolulu date-line", lat: 21.31, lng: -157.86, timezone: "Pacific/Honolulu", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 },
      { name: "Kiritimati UTC+14", lat: 1.87, lng: -157.4, timezone: "Pacific/Kiritimati", calcSettings: { method: "Jafari" }, startDate: new Date("2026-12-25T00:00:00Z"), horizonDays: 3 }
    ];
    for (const tc of parityCases) {
      const res = precomputeBucketSchedules({
        bucketId: "00000000000000bb",
        lat: tc.lat,
        lng: tc.lng,
        timezone: tc.timezone,
        calcSettings: tc.calcSettings,
        preOffsets: [10],
        startDate: tc.startDate,
        horizonDays: tc.horizonDays
      });
      const byTag = new Map(res.rows.map(r => [r.tag, r]));
      let mismatches = 0;
      const minFireSec = Math.floor(tc.startDate.getTime() / 1000) - 60;
      for (let off = -1; off < tc.horizonDays; off++) {
        const dayDate = new Date(tc.startDate.getTime() + off * 86_400_000);
        const single = AstroEngine.computePrayerTimes(
          { lat: tc.lat, lng: tc.lng },
          dayDate,
          tc.calcSettings,
          { timeZone: tc.timezone }
        );
        if (!single?.pt) continue;
        const exactDhuhr = Math.round(single.pt.dhuhr.getTime() / 1000);
        const exactLayl = Math.round(single.sunnah.nightPrayer.getTime() / 1000);
        if (exactDhuhr >= minFireSec && !res.rows.some(r => r.station_id === "dhuhr" && r.is_pre_alert === 0 && r.fire_at_utc === exactDhuhr)) {
          mismatches++;
        }
        if (exactLayl >= minFireSec && !res.rows.some(r => r.station_id === "layl" && r.is_pre_alert === 0 && r.fire_at_utc === exactLayl)) {
          mismatches++;
        }
      }
      assert(
        mismatches === 0 && byTag.size === res.rows.length && res.rows.length > 0,
        `computeMonthSchedules parity mismatch for ${tc.name} (mismatches=${mismatches}, rows=${res.rows.length})`
      );
    }
  }

  // 2. Web Crypto RS256 JWT signing, verification & OAuth2 token caching
  resetFcmTokenCache();
  const { publicKey, serviceAccountObj, serviceAccountJson } = await generateTestServiceAccount();
  const jwt = await signGoogleServiceAccountJwt(
    {
      projectId: serviceAccountObj.project_id,
      clientEmail: serviceAccountObj.client_email,
      privateKey: serviceAccountObj.private_key
    },
    { nowSec: 1766620800 }
  );
  const jwtParts = jwt.split(".");
  assert(jwtParts.length === 3, "Signed Google Service Account JWT must have 3 dot-separated parts");
  const sigBytes = Buffer.from(jwtParts[2].replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const sigValid = await globalThis.crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    publicKey,
    sigBytes,
    new TextEncoder().encode(`${jwtParts[0]}.${jwtParts[1]}`)
  );
  assert(sigValid, "RS256 JWT signature must verify cleanly against the RSA public key");

  let oauthFetchCalls = 0;
  const mockOAuthFetch = async (url) => {
    if (String(url).includes("oauth2.googleapis.com")) {
      oauthFetchCalls++;
      return new Response(JSON.stringify({ access_token: "ya29.test-token", expires_in: 3600 }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ name: "projects/amli-test-project/messages/1" }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  const saParsed = {
    projectId: serviceAccountObj.project_id,
    clientEmail: serviceAccountObj.client_email,
    privateKey: serviceAccountObj.private_key
  };
  const t1 = await getFcmAccessToken(saParsed, { fetchImpl: mockOAuthFetch, nowMs: 1_000_000 });
  const t2 = await getFcmAccessToken(saParsed, { fetchImpl: mockOAuthFetch, nowMs: 1_030_000 });
  assert(t1 === "ya29.test-token" && t2 === "ya29.test-token" && oauthFetchCalls === 1, "OAuth2 access token must be cached across warm invocations");

  // 2b. RS256 CryptoKey caching across JWT signings + resetFcmTokenCache invalidation
  {
    resetFcmTokenCache();
    let importKeyCalls = 0;
    const spyCrypto = {
      subtle: {
        importKey: (...args) => {
          importKeyCalls++;
          return globalThis.crypto.subtle.importKey(...args);
        },
        sign: (...args) => globalThis.crypto.subtle.sign(...args)
      }
    };
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766620800, cryptoImpl: spyCrypto });
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766624400, cryptoImpl: spyCrypto });
    assert(
      importKeyCalls === 1,
      `Repeated signGoogleServiceAccountJwt with same PEM must invoke crypto.subtle.importKey only once (got ${importKeyCalls})`
    );
    resetFcmTokenCache();
    await signGoogleServiceAccountJwt(saParsed, { nowSec: 1766628000, cryptoImpl: spyCrypto });
    assert(
      importKeyCalls === 2,
      `resetFcmTokenCache() must clear cached RS256 CryptoKey (expected 2 importKey calls, got ${importKeyCalls})`
    );
    resetFcmTokenCache();
  }

  // 3. FCM HTTP v1 high-priority payload structure & fcm_options.link https:// guard
  const fcmBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_maghrib`, {
    title: "إعمالي — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    url: "/?playAdhan=maghrib",
    stationId: "maghrib"
  });
  assert(fcmBody.message.webpush.headers.Urgency === "high", "FCM webpush Urgency header must be 'high'");
  assert(fcmBody.message.android.priority === "HIGH", "FCM android.priority must be 'HIGH'");
  assert(fcmBody.message.apns.headers["apns-priority"] === "10", "FCM apns-priority header must be '10'");
  assert(
    fcmBody.message.webpush.fcm_options === undefined && fcmBody.message.data.url === "/?playAdhan=maghrib",
    "FCM webpush.fcm_options must be omitted for relative URL '/?playAdhan=maghrib' while preserving data.url"
  );

  const fcmRootBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "اختبار",
    body: "نص",
    url: "/"
  });
  assert(
    fcmRootBody.message.webpush.fcm_options === undefined && fcmRootBody.message.data.url === "/",
    "FCM webpush.fcm_options must be omitted for relative URL '/'"
  );

  const fcmSubhRelBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح",
    url: "/?playAdhan=subh"
  });
  assert(
    fcmSubhRelBody.message.webpush.fcm_options === undefined && fcmSubhRelBody.message.data.url === "/?playAdhan=subh",
    "FCM webpush.fcm_options must be omitted for relative URL '/?playAdhan=subh'"
  );

  const fcmHttpsBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_subh`, {
    title: "صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح",
    url: "https://amli.example/?playAdhan=subh"
  });
  assert(
    fcmHttpsBody.message.webpush.fcm_options?.link === "https://amli.example/?playAdhan=subh",
    "FCM webpush.fcm_options.link must be included for valid https:// URLs"
  );

  // 4. Second-level precision Cron scheduler + late catch-up + idempotent claim
  const db = createMockD1();
  const baseMinSec = 1766664000; // exact :00 boundary
  await persistBucketSchedules(
    db,
    baghdadBucketId,
    [
      {
        bucket_id: baghdadBucketId,
        topic: `amli_${baghdadBucketId}_dhuhr`,
        station_id: "dhuhr",
        station_name: "صلاة الظهر",
        is_pre_alert: 0,
        pre_alert_minutes: 0,
        formatted_time: "12:00 م",
        tag: "2026-12-25-dhuhr",
        fire_at_utc: baseMinSec - 5 // 5s late catch-up (within CATCHUP_GRACE_SEC)
      },
      {
        bucket_id: baghdadBucketId,
        topic: `amli_${baghdadBucketId}_asr`,
        station_id: "asr",
        station_name: "صلاة العصر",
        is_pre_alert: 0,
        pre_alert_minutes: 0,
        formatted_time: "12:00 م",
        tag: "2026-12-25-asr",
        fire_at_utc: baseMinSec + 17
      },
      {
        bucket_id: londonBucketId,
        topic: `amli_${londonBucketId}_maghrib`,
        station_id: "maghrib",
        station_name: "صلاة المغرب",
        is_pre_alert: 0,
        pre_alert_minutes: 0,
        formatted_time: "03:54 م",
        tag: "2026-12-25-maghrib",
        fire_at_utc: baseMinSec + 43
      }
    ],
    "2027-01-15",
    baseMinSec
  );

  let fakeNowMs = baseMinSec * 1000;
  const sentEvents = [];
  const recordedWaits = [];
  const fakeSleep = async ms => {
    recordedWaits.push(ms);
    fakeNowMs += ms;
  };
  const mockDispatchFetch = async (url, opts) => {
    if (String(url).includes("messages:send")) {
      const parsed = JSON.parse(opts.body);
      sentEvents.push({ topic: parsed.message.topic, sentAtSec: Math.floor(fakeNowMs / 1000) });
      return new Response(JSON.stringify({ name: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return mockOAuthFetch(url, opts);
  };

  const dispatchEnv = { DB: db, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson };
  const dispatchRes = await dispatchDueSchedules(dispatchEnv, {
    scheduledTimeMs: baseMinSec * 1000,
    nowFn: () => fakeNowMs,
    sleepFn: fakeSleep,
    fetchImpl: mockDispatchFetch
  });

  assert(dispatchRes.sent === 3 && dispatchRes.failed === 0, `Expected 3 sent pushes, got ${JSON.stringify(dispatchRes)}`);
  assert(
    sentEvents.length === 3 &&
      sentEvents[0].sentAtSec === baseMinSec &&
      sentEvents[1].sentAtSec === baseMinSec + 17 &&
      sentEvents[2].sentAtSec === baseMinSec + 43,
    `Second-level precision dispatch mismatch: ${JSON.stringify(sentEvents)}`
  );
  assert(
    recordedWaits.length === 2 && recordedWaits[0] === 17000 && recordedWaits[1] === 26000 && recordedWaits.every(w => w <= MAX_WAIT_MS),
    `Expected exact second sleeps [17000, 26000], got ${JSON.stringify(recordedWaits)}`
  );
  assert(CATCHUP_GRACE_SEC === MAX_STALE_SEC && CATCHUP_GRACE_SEC === 180, "CATCHUP_GRACE_SEC must equal MAX_STALE_SEC (180s)");
  assert(SENDING_LEASE_SEC === 90, "SENDING_LEASE_SEC must be 90s");
  assert(MAX_DUE_ROWS_PER_RUN === 45, "MAX_DUE_ROWS_PER_RUN must be capped at 45 for <= 46 external fetches");

  // Re-running the same minute must send 0 duplicates (idempotent D1 claim/mark-sent)
  const rerunRes = await dispatchDueSchedules(dispatchEnv, {
    scheduledTimeMs: baseMinSec * 1000,
    nowFn: () => baseMinSec * 1000,
    sleepFn: fakeSleep,
    fetchImpl: mockDispatchFetch
  });
  assert(rerunRes.queried === 0 && rerunRes.sent === 0, `Duplicate Cron run must send 0 rows, got ${JSON.stringify(rerunRes)}`);

  // 4a. Subrequest cap (<= 46 fetches), priority ordering (is_pre_alert=0 ahead of 1), overflow drain,
  //     OAuth2 pre-warm during sleep, expired-only 0-fetch, 180s catch-up, 90s lease recovery, 1-batch claim.
  {
    const burstDb = createMockD1();
    const burstMinSec = baseMinSec + 3600;
    const burstRows = [];
    // 25 primary + 30 pre-alert rows at exact same second -> 55 total (> 45 cap)
    for (let i = 0; i < 30; i++) {
      burstRows.push({
        bucket_id: baghdadBucketId,
        topic: `amli_${baghdadBucketId}_subh_pre5`,
        station_id: "subh",
        station_name: "صلاة الصبح",
        is_pre_alert: 1,
        pre_alert_minutes: 5,
        formatted_time: "05:30 ص",
        tag: `burst-pre-${i}`,
        fire_at_utc: burstMinSec + 10
      });
    }
    for (let i = 0; i < 25; i++) {
      burstRows.push({
        bucket_id: baghdadBucketId,
        topic: `amli_${baghdadBucketId}_subh`,
        station_id: "subh",
        station_name: "صلاة الصبح",
        is_pre_alert: 0,
        pre_alert_minutes: 0,
        formatted_time: "05:30 ص",
        tag: `burst-main-${i}`,
        fire_at_utc: burstMinSec + 10
      });
    }
    await persistBucketSchedules(burstDb, baghdadBucketId, burstRows, "2027-01-15", burstMinSec);

    resetFcmTokenCache();
    let burstFetchCount = 0;
    const burstSentTags = [];
    let oauthResolvedDuringSleep = false;
    let sleepFinished = false;
    const burstFetch = async (url, opts) => {
      burstFetchCount++;
      if (String(url).includes("oauth2.googleapis.com")) {
        if (!sleepFinished) oauthResolvedDuringSleep = true;
        return new Response(JSON.stringify({ access_token: "ya29.burst-token", expires_in: 3600 }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      const parsed = JSON.parse(opts.body);
      burstSentTags.push(parsed.message.data.tag);
      return new Response(JSON.stringify({ name: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const prevBatchCalls = burstDb.stats.batchCalls;
    let burstNowMs = burstMinSec * 1000;
    const burstRes1 = await dispatchDueSchedules(
      { DB: burstDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson },
      {
        scheduledTimeMs: burstMinSec * 1000,
        nowFn: () => burstNowMs,
        sleepFn: async ms => {
          await new Promise(resolve => setTimeout(resolve, 25));
          sleepFinished = true;
          burstNowMs += ms;
        },
        fetchImpl: burstFetch
      }
    );
    assert(
      burstRes1.queried === 45 && burstRes1.sent === 45 && burstFetchCount <= 46,
      `Cold burst run must claim 45 rows and issue <= 46 external fetches (got queried=${burstRes1.queried}, sent=${burstRes1.sent}, fetches=${burstFetchCount})`
    );
    assert(oauthResolvedDuringSleep, "OAuth2 token acquisition must run in parallel and complete before sleepFn wakes");
    const mainSentCount = burstSentTags.filter(t => t.startsWith("burst-main-")).length;
    assert(mainSentCount === 25, `All 25 primary Adhan rows must be prioritized ahead of pre-alerts (got ${mainSentCount})`);
    const remainingPending = Array.from(burstDb.schedules.values()).filter(r => r.status === "pending").length;
    assert(remainingPending === 10, `Expected 10 overflow rows remaining pending, got ${remainingPending}`);
    assert(
      burstDb.stats.batchCalls - prevBatchCalls === 2,
      `Single-second burst dispatch must use 1 batch for claim + 1 batch for outcomes (got ${burstDb.stats.batchCalls - prevBatchCalls})`
    );

    // Next Cron tick 60s later drains remaining 10 overflow rows via 180s catch-up window
    const burstRes2 = await dispatchDueSchedules(
      { DB: burstDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson },
      {
        scheduledTimeMs: (burstMinSec + 60) * 1000,
        nowFn: () => (burstMinSec + 60) * 1000,
        sleepFn: async () => {},
        fetchImpl: burstFetch
      }
    );
    assert(burstRes2.queried === 10 && burstRes2.sent === 10, `Next Cron tick must drain 10 overflow rows (got ${JSON.stringify(burstRes2)})`);

    // Expired-only batch consumes 0 external fetches
    resetFcmTokenCache();
    let expiredFetches = 0;
    const expDb = createMockD1();
    await persistBucketSchedules(
      expDb,
      baghdadBucketId,
      [{
        bucket_id: baghdadBucketId,
        topic: `amli_${baghdadBucketId}_dhuhr`,
        station_id: "dhuhr",
        station_name: "صلاة الظهر",
        is_pre_alert: 0,
        pre_alert_minutes: 0,
        formatted_time: "12:00 م",
        tag: "expired-only-1",
        fire_at_utc: burstMinSec - 175
      }],
      "2027-01-15",
      burstMinSec
    );
    const expRes = await dispatchDueSchedules(
      { DB: expDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson },
      {
        scheduledTimeMs: burstMinSec * 1000,
        nowFn: () => (burstMinSec + 20) * 1000, // 195s past fire_at_utc (> 180s)
        sleepFn: async () => {},
        fetchImpl: async () => { expiredFetches++; return new Response("{}"); }
      }
    );
    assert(expRes.expired === 1 && expRes.sent === 0 && expiredFetches === 0, `Expired-only batch must issue 0 fetches (got ${JSON.stringify(expRes)}, fetches=${expiredFetches})`);

    // 90s lease recovery + 180s catch-up + 1-batch claim check
    const leaseDb = createMockD1();
    await persistBucketSchedules(
      leaseDb,
      baghdadBucketId,
      [
        {
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_dhuhr`,
          station_id: "dhuhr",
          station_name: "صلاة الظهر",
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: "12:00 م",
          tag: "lease-abandoned",
          fire_at_utc: burstMinSec - 120
        },
        {
          bucket_id: baghdadBucketId,
          topic: `amli_${baghdadBucketId}_asr`,
          station_id: "asr",
          station_name: "صلاة العصر",
          is_pre_alert: 0,
          pre_alert_minutes: 0,
          formatted_time: "03:00 م",
          tag: "lease-live",
          fire_at_utc: burstMinSec - 20
        }
      ],
      "2027-01-15",
      burstMinSec
    );
    const [abandonedRow, liveRow] = Array.from(leaseDb.schedules.values());
    abandonedRow.status = "sending";
    abandonedRow.claimed_at_utc = burstMinSec - 95; // > 90s lease -> must reclaim
    liveRow.status = "sending";
    liveRow.claimed_at_utc = burstMinSec - 30; // < 90s lease -> must NOT reclaim

    const claimBatchesBefore = leaseDb.stats.batchCalls;
    const claimDirectBefore = leaseDb.stats.directCalls;
    const reclaimedClaim = await claimDueSchedules(leaseDb, {
      windowStartSec: burstMinSec - CATCHUP_GRACE_SEC,
      windowEndSec: burstMinSec + 60,
      nowSec: burstMinSec
    });
    assert(
      reclaimedClaim.length === 1 && reclaimedClaim[0].tag === "lease-abandoned" && liveRow.status === "sending",
      `claimDueSchedules must reclaim >90s abandoned sending row and preserve active sending row (got ${JSON.stringify(reclaimedClaim)})`
    );
    assert(
      leaseDb.stats.batchCalls - claimBatchesBefore === 1 && leaseDb.stats.directCalls === claimDirectBefore,
      "claimDueSchedules must execute in exactly 1 D1 batch round-trip"
    );

    // 4b. Coalesced post-loop D1 outcome batching across multiple distinct second-groups + try/finally flush
    {
      const coalDb = createMockD1();
      const coalMinSec = burstMinSec + 7200;
      await persistBucketSchedules(
        coalDb,
        baghdadBucketId,
        [
          {
            bucket_id: baghdadBucketId,
            topic: `amli_${baghdadBucketId}_subh`,
            station_id: "subh",
            station_name: "صلاة الصبح",
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: "05:00 ص",
            tag: "coal-exp",
            fire_at_utc: coalMinSec - 175
          },
          ...Array.from({ length: 5 }, (_, idx) => ({
            bucket_id: baghdadBucketId,
            topic: `amli_${baghdadBucketId}_dhuhr`,
            station_id: "dhuhr",
            station_name: "صلاة الظهر",
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: "12:00 م",
            tag: `coal-sec-${idx}`,
            fire_at_utc: coalMinSec + 10 + idx * 5
          }))
        ],
        "2027-01-15",
        coalMinSec
      );

      let coalNowMs = (coalMinSec + 10) * 1000; // coal-exp is 185s stale (>180s), coal-sec-0..4 are active
      const batchesBeforeCoal = coalDb.stats.batchCalls;
      const batchesObservedBetweenGroups = [];
      let fcmCallsSeen = 0;
      const coalRes = await dispatchDueSchedules(
        { DB: coalDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson },
        {
          scheduledTimeMs: coalMinSec * 1000,
          nowFn: () => coalNowMs,
          sleepFn: async ms => {
            batchesObservedBetweenGroups.push(coalDb.stats.batchCalls - batchesBeforeCoal);
            coalNowMs += ms;
          },
          fetchImpl: async (url) => {
            if (String(url).includes("oauth2.googleapis.com")) {
              return new Response(JSON.stringify({ access_token: "ya29.coal", expires_in: 3600 }), {
                status: 200,
                headers: { "content-type": "application/json" }
              });
            }
            fcmCallsSeen++;
            return new Response(JSON.stringify({ name: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
          }
        }
      );
      assert(
        coalRes.sent === 5 && coalRes.expired === 1 && fcmCallsSeen === 5,
        `Multi-second coalesced dispatch must send 5 active and expire 1 stale (got ${JSON.stringify(coalRes)})`
      );
      assert(
        coalDb.stats.batchCalls - batchesBeforeCoal === 2,
        `Multi-second dispatch must execute exactly 2 D1 db.batch() calls (1 claim + 1 coalesced outcomes), got ${coalDb.stats.batchCalls - batchesBeforeCoal}`
      );
      assert(
        batchesObservedBetweenGroups.every(n => n === 1),
        `Zero outcome D1 batches may run between second-groups (observed batch deltas during loop: ${JSON.stringify(batchesObservedBetweenGroups)})`
      );

      // Mid-loop exception must still flush prior outcomes via try/finally
      const errDb = createMockD1();
      const errMinSec = coalMinSec + 3600;
      await persistBucketSchedules(
        errDb,
        baghdadBucketId,
        [
          {
            bucket_id: baghdadBucketId,
            topic: `amli_${baghdadBucketId}_dhuhr`,
            station_id: "dhuhr",
            station_name: "صلاة الظهر",
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: "12:00 م",
            tag: "err-g1",
            fire_at_utc: errMinSec + 5
          },
          {
            bucket_id: baghdadBucketId,
            topic: `amli_${baghdadBucketId}_asr`,
            station_id: "asr",
            station_name: "صلاة العصر",
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: "03:00 م",
            tag: "err-g2",
            fire_at_utc: errMinSec + 20
          }
        ],
        "2027-01-15",
        errMinSec
      );
      let errNowMs = (errMinSec + 5) * 1000;
      let errCaught = false;
      try {
        await dispatchDueSchedules(
          { DB: errDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson },
          {
            scheduledTimeMs: errMinSec * 1000,
            nowFn: () => errNowMs,
            sleepFn: async () => { throw new Error("Simulated mid-loop abort"); },
            fetchImpl: async (url) => {
              if (String(url).includes("oauth2.googleapis.com")) {
                return new Response(JSON.stringify({ access_token: "ya29.coal", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } });
              }
              return new Response(JSON.stringify({ name: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
            }
          }
        );
      } catch (e) {
        errCaught = String(e.message).includes("Simulated mid-loop abort");
      }
      const g1Row = Array.from(errDb.schedules.values()).find(r => r.tag === "err-g1");
      assert(
        errCaught && g1Row?.status === "sent",
        `Mid-loop dispatch error must still flush prior group outcomes in finally (caught=${errCaught}, g1Status=${g1Row?.status})`
      );
    }
  }

  // 5. Daily replenishment & cleanup Cron (incremental delta + single-batch 11-row persistence + tz parity)
  {
    const incDb = createMockD1();
    const seedNow = new Date("2026-12-25T02:15:00Z");
    const seedSec = Math.floor(seedNow.getTime() / 1000);
    incDb.buckets.set(baghdadBucketId, {
      bucket_id: baghdadBucketId,
      lat: baghdadIn.lat,
      lng: baghdadIn.lng,
      timezone: baghdadIn.timezone,
      city_label: "بغداد",
      calc_settings_json: JSON.stringify(baghdadIn.calcSettings),
      pre_offsets_json: "[5,10,15]",
      subscriber_count: 3,
      schedule_through_utc: null,
      created_at_utc: seedSec - 86400,
      updated_at_utc: seedSec - 86400,
      last_active_utc: seedSec
    });

    // Initial full 21-day seed with all preOffsets [5, 10, 15] -> 2 batch calls (1 preamble + 1 write), 0 direct calls, <= 99 params/stmt
    const initBatchesBefore = incDb.stats.batchCalls;
    const initDirectBefore = incDb.stats.directCalls;
    const initRes = await replenishAndCleanupSchedules({ DB: incDb }, { now: seedNow });
    assert(
      initRes.replenishedBuckets === 1 && initRes.insertedRows >= 21 * 8 * 4 - 8,
      `Initial replenishment must seed 21 days (got ${JSON.stringify(initRes)})`
    );
    assert(
      incDb.stats.batchCalls - initBatchesBefore === 2 &&
        incDb.stats.directCalls === initDirectBefore &&
        incDb.stats.maxParamsPerStmt <= 99,
      `Initial 21-day replenishment must use 2 db.batch() calls (1 preamble + 1 write) and 0 direct calls with <= 99 params/stmt (got batches=${incDb.stats.batchCalls - initBatchesBefore}, direct=${incDb.stats.directCalls - initDirectBefore}, maxParams=${incDb.stats.maxParamsPerStmt})`
    );

    // 7 days later (2027-01-01): schedule_through_utc is 2027-01-14 -> startDayOffset = 14 -> 7 uncovered days = 224 rows in 2 batches (1 preamble + 1 write of 22 stmts)
    const rolloverNow = new Date("2027-01-01T02:15:00Z");
    const expectedOffset = computeIncrementalStartDayOffset(incDb.buckets.get(baghdadBucketId).schedule_through_utc, rolloverNow, baghdadIn.timezone);
    assert(expectedOffset === 14, `Expected incremental startDayOffset=14 after 7-day rollover, got ${expectedOffset}`);
    const rolloverBatchesBefore = incDb.stats.batchCalls;
    const rolloverDirectBefore = incDb.stats.directCalls;
    const sizeBeforeRollover = incDb.schedules.size;
    const rolloverRes = await replenishAndCleanupSchedules({ DB: incDb }, { now: rolloverNow });
    const netInserted = (incDb.schedules.size - sizeBeforeRollover) + rolloverRes.prunedRows;
    assert(
      rolloverRes.replenishedBuckets === 1 && rolloverRes.insertedRows === 224 && netInserted === 224,
      `7-day rollover must insert exactly 224 new rows with 0 duplicates (got ${JSON.stringify(rolloverRes)}, netInserted=${netInserted})`
    );
    assert(
      incDb.stats.batchCalls - rolloverBatchesBefore === 2 &&
        incDb.stats.directCalls === rolloverDirectBefore &&
        incDb.stats.lastBatchSize === 22,
      `7-day rollover must commit in 2 db.batch() calls (1 preamble + 1 write of 22 stmts) and 0 direct calls, got batches=${incDb.stats.batchCalls - rolloverBatchesBefore}, direct=${incDb.stats.directCalls - rolloverDirectBefore}, stmts=${incDb.stats.lastBatchSize}`
    );

    // 5b. Stalest-first ordering (>200 due buckets) + chunked multi-bucket D1 batching (no split buckets, <= 99 params/stmt)
    {
      assert(REPLENISH_BUCKET_LIMIT === 200, `REPLENISH_BUCKET_LIMIT must be 200 (got ${REPLENISH_BUCKET_LIMIT})`);
      assert(
        D1_REPLENISH_BATCH_STMTS >= 50 && D1_REPLENISH_BATCH_STMTS <= 100,
        `D1_REPLENISH_BATCH_STMTS must be between 50 and 100 (got ${D1_REPLENISH_BATCH_STMTS})`
      );
      const scaleDb = createMockD1();
      const scaleNow = new Date("2027-01-01T02:15:00Z");
      const scaleSec = Math.floor(scaleNow.getTime() / 1000);
      // Seed 210 due buckets: first 10 have fresher schedule_through_utc (2027-01-14),
      // next 200 have older dates (2027-01-05..2027-01-13) or null -> those 200 stalest MUST replenish first.
      for (let i = 0; i < 210; i++) {
        const bid = i.toString(16).padStart(16, "0");
        const isFresherTen = i < 10;
        const through = isFresherTen
          ? "2027-01-14"
          : (i === 209 ? null : "2027-01-13");
        scaleDb.buckets.set(bid, {
          bucket_id: bid,
          lat: 33.32,
          lng: 44.37,
          timezone: "Asia/Baghdad",
          city_label: `City-${i}`,
          calc_settings_json: JSON.stringify(baghdadIn.calcSettings),
          pre_offsets_json: "[]",
          subscriber_count: 1,
          schedule_through_utc: through,
          created_at_utc: scaleSec - 86400,
          updated_at_utc: scaleSec - 86400,
          last_active_utc: scaleSec
        });
      }
      const scaleRes = await replenishAndCleanupSchedules({ DB: scaleDb }, { now: scaleNow });
      assert(
        scaleRes.replenishedBuckets === 200 &&
          scaleDb.stats.directCalls === 0 &&
          scaleDb.stats.batchCalls <= 29 &&
          scaleDb.stats.maxParamsPerStmt <= 99,
        `200-bucket replenishment must use 0 direct calls, <= 29 chunked batches, and <= 99 params/stmt (got res=${JSON.stringify(scaleRes)}, batches=${scaleDb.stats.batchCalls}, direct=${scaleDb.stats.directCalls}, maxParams=${scaleDb.stats.maxParamsPerStmt})`
      );
      // Verify the 10 fresher buckets were skipped in favor of the 200 stalest (including the null bucket)
      const nullBucketUpdated = scaleDb.buckets.get((209).toString(16).padStart(16, "0"))?.schedule_through_utc;
      const fresherStillOld = Array.from({ length: 10 }, (_, idx) => scaleDb.buckets.get(idx.toString(16).padStart(16, "0"))?.schedule_through_utc)
        .every(v => v === "2027-01-14");
      assert(
        nullBucketUpdated && nullBucketUpdated >= "2027-01-21" && fresherStillOld,
        `Due-bucket replenishment must prioritize stalest/null schedule_through_utc first (nullBucket=${nullBucketUpdated}, fresherStillOld=${fresherStillOld})`
      );
      // Verify no bucket's inserts and trailing UPDATE were split across two write batches
      const writeBatches = scaleDb.stats.batchSqls.slice(1);
      const atomicBucketsOk = writeBatches.every(sqlList =>
        sqlList.length > 0 && sqlList[sqlList.length - 1].startsWith("UPDATE push_buckets SET schedule_through_utc = ?")
      );
      assert(atomicBucketsOk, "Every replenishment write batch must end with a bucket's schedule_through_utc UPDATE (never splitting a bucket across batches)");
      assert(typeof buildBucketScheduleStatements === "function", "buildBucketScheduleStatements must be exported from worker/scheduler.js");
    }

    // Timezone boundary parity: incremental replenishment matches full 21-day recomputation with 0 dropped subh/shuruq
    for (const [tz, lat, lng] of [
      ["America/Los_Angeles", 34.05, -118.24],
      ["UTC", 51.51, -0.13],
      ["Asia/Baghdad", 33.32, 44.37],
      ["Asia/Tokyo", 35.68, 139.65],
      ["Pacific/Kiritimati", 1.87, -157.4]
    ]) {
      const full1 = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: seedNow,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      });
      const deltaOffset = computeIncrementalStartDayOffset(full1.scheduleThroughUtc, rolloverNow, tz);
      const incRows = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: rolloverNow,
        startDayOffset: deltaOffset,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      }).rows;
      const fullRollover = precomputeBucketSchedules({
        bucketId: "00000000000000aa",
        lat,
        lng,
        timezone: tz,
        calcSettings: { method: "Jafari" },
        preOffsets: [5],
        startDate: rolloverNow,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      }).rows;
      const combinedTags = new Set([...full1.rows.map(r => r.tag), ...incRows.map(r => r.tag)]);
      const missingTags = fullRollover.filter(r => !combinedTags.has(r.tag)).map(r => r.tag);
      assert(
        missingTags.length === 0,
        `Incremental replenishment in ${tz} dropped rows vs full 21-day recompute: ${missingTags.slice(0, 5).join(", ")}`
      );
    }
  }
  assert(DAILY_REPLENISH_CRON === "15 2 * * *", "DAILY_REPLENISH_CRON must match wrangler.jsonc");
  const invalidWorkerExports = Object.entries(workerEntryModule).filter(([key, val]) => {
    if (key === "default") return !val || typeof val !== "object";
    return typeof val !== "function" && (typeof val !== "object" || val === null);
  });
  assert(
    invalidWorkerExports.length === 0,
    `worker/index.js must only export default handler or function/ExportedHandler named exports for workerd (found: ${invalidWorkerExports.map(([k]) => k).join(", ")})`
  );

  // 6. Worker HTTP API graceful degradation when unconfigured
  const unconfRes = await workerHandler.fetch(new Request("https://amli.example/api/push/config"), {});
  const unconfJson = await unconfRes.json();
  assert(unconfRes.status === 200 && unconfJson.configured === false && unconfJson.vapidPublicKey === null, "Unconfigured /api/push/config must degrade gracefully");
  assert(
    unconfRes.headers.get("cache-control") === "public, max-age=300",
    `Unconfigured /api/push/config must send public max-age=300 cache-control (got ${unconfRes.headers.get("cache-control")})`
  );

  const unconfSubRes = await workerHandler.fetch(
    new Request("https://amli.example/api/push/subscribe", { method: "POST", body: "{}" }),
    {}
  );
  assert(unconfSubRes.status === 503, "Unconfigured /api/push/subscribe must return 503 cleanly");
  assert(
    unconfSubRes.headers.get("cache-control") === "no-store",
    `POST /api/push/subscribe 503 must keep cache-control: no-store (got ${unconfSubRes.headers.get("cache-control")})`
  );

  // 6b. Cloudflare Workers (workerd) strictness: detached fetch must never throw Illegal invocation,
  // end-to-end POST /api/push/subscribe & /api/push/unsubscribe, double-escaped PEM, and 500 JSON guard.
  assert(
    typeof window === "undefined" && typeof document === "undefined" && typeof localStorage === "undefined",
    "Worker execution path must run cleanly with window/document/localStorage absent"
  );
  resetFcmTokenCache();
  const workerdDb = createMockD1();
  const doubleEscapedServiceAccountJson = JSON.stringify({
    project_id: serviceAccountObj.project_id,
    client_email: serviceAccountObj.client_email,
    private_key: serviceAccountObj.private_key.replace(/\n/g, "\\n")
  });
  const workerdEnv = {
    DB: workerdDb,
    FIREBASE_SERVICE_ACCOUNT_JSON: doubleEscapedServiceAccountJson,
    VAPID_PUBLIC_KEY: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk",
    FIREBASE_WEB_API_KEY: "AIzaSyTestWebApiKey12345",
    FIREBASE_APP_ID: "1:1234567890:web:abcdef123456"
  };

  const workerdAddedTopics = [];
  const workerdRemovedTopics = [];
  const origGlobalFetch = globalThis.fetch;
  globalThis.fetch = function strictWorkerdFetch(url, opts) {
    if (this !== globalThis) {
      throw new TypeError("Illegal invocation");
    }
    const u = String(url);
    if (u.includes("firebaseinstallations.googleapis.com")) {
      return Promise.resolve(new Response(JSON.stringify({ authToken: { token: "fis-auth-workerd" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      }));
    }
    if (u.includes("fcmregistrations.googleapis.com")) {
      return Promise.resolve(new Response(JSON.stringify({ token: "fcm-token-workerd-001" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      }));
    }
    if (u.includes("oauth2.googleapis.com")) {
      return Promise.resolve(new Response(JSON.stringify({ access_token: "ya29.workerd-token", expires_in: 3600 }), {
        status: 200,
        headers: { "content-type": "application/json" }
      }));
    }
    if (u.includes("iid.googleapis.com/iid/v1:batchAdd")) {
      const parsed = JSON.parse(opts.body);
      workerdAddedTopics.push(parsed.to);
      return Promise.resolve(new Response(JSON.stringify({ results: [{}] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      }));
    }
    if (u.includes("iid.googleapis.com/iid/v1:batchRemove")) {
      const parsed = JSON.parse(opts.body);
      workerdRemovedTopics.push(parsed.to);
      return Promise.resolve(new Response(JSON.stringify({ results: [{}] }), {
        status: 200,
        headers: { "content-type": "application/json" }
      }));
    }
    return Promise.resolve(new Response("Not Found", { status: 404 }));
  };

  try {
    const confRes = await workerHandler.fetch(
      new Request("https://amli.mustafa-phd.workers.dev/api/push/config", { method: "GET" }),
      workerdEnv
    );
    const confJson = await confRes.json();
    assert(
      confRes.status === 200 &&
        confJson.configured === true &&
        confJson.vapidPublicKey === workerdEnv.VAPID_PUBLIC_KEY &&
        confRes.headers.get("cache-control") === "public, max-age=3600, stale-while-revalidate=86400",
      `Configured /api/push/config must return public cache-control header (got status=${confRes.status}, cc=${confRes.headers.get("cache-control")})`
    );

    const subRes = await workerHandler.fetch(
      new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          coords: { lat: 32.0, lng: 44.3 },
          timezone: "Asia/Baghdad",
          subscription: {
            endpoint: "https://fcm.googleapis.com/fcm/send/dummy-check",
            keys: {
              p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk=",
              auth: "tBHItJI5svbpez7KI4CCXg=="
            }
          }
        })
      }),
      workerdEnv
    );
    const subJson = await subRes.json();
    assert(
      subRes.status === 200 &&
        subRes.headers.get("cache-control") === "no-store" &&
        subJson.ok === true &&
        subJson.fcmToken === "fcm-token-workerd-001" &&
        Array.isArray(subJson.topics) &&
        subJson.topics.length === 3 &&
        subJson.precomputedRows >= 20 * 8 &&
        workerdDb.buckets.size === 1 &&
        workerdDb.schedules.size >= 20 * 8 &&
        workerdAddedTopics.length === 3,
      `End-to-end workerd POST /api/push/subscribe failed: status=${subRes.status}, body=${JSON.stringify(subJson)}`
    );

    const unsubRes = await workerHandler.fetch(
      new Request("https://amli.mustafa-phd.workers.dev/api/push/unsubscribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fcmToken: subJson.fcmToken,
          topics: subJson.topics,
          bucketId: subJson.bucketId
        })
      }),
      workerdEnv
    );
    const unsubJson = await unsubRes.json();
    assert(
      unsubRes.status === 200 &&
        unsubRes.headers.get("cache-control") === "no-store" &&
        unsubJson.ok === true &&
        workerdRemovedTopics.length === 3 &&
        workerdDb.buckets.get(subJson.bucketId)?.subscriber_count === 0,
      `End-to-end workerd POST /api/push/unsubscribe failed: status=${unsubRes.status}, body=${JSON.stringify(unsubJson)}`
    );

    // Top-level & D1 error handling must return structured JSON 500 instead of throwing (Cloudflare 1101)
    const origConsoleError = console.error;
    console.error = () => {};
    try {
      const brokenDbEnv = {
        ...workerdEnv,
        DB: {
          prepare() {
            throw new Error("D1_ERROR: no such table: push_buckets");
          }
        }
      };
      const dbErrRes = await workerHandler.fetch(
        new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            coords: { lat: 32.0, lng: 44.3 },
            timezone: "Asia/Baghdad",
            fcmToken: "fcm-token-workerd-001"
          })
        }),
        brokenDbEnv
      );
      const dbErrJson = await dbErrRes.json();
      assert(
        dbErrRes.status === 500 && dbErrJson.ok === false && typeof dbErrJson.error === "string" && dbErrJson.error.includes("no such table"),
        `D1 failure must return structured JSON 500 instead of crashing (got ${dbErrRes.status}: ${JSON.stringify(dbErrJson)})`
      );

      const topErrRes = await workerHandler.fetch(
        { get url() { throw new Error("Simulated unexpected fetch error"); } },
        workerdEnv
      );
      const topErrJson = await topErrRes.json();
      assert(
        topErrRes.status === 500 && topErrJson.ok === false && topErrJson.error === "Simulated unexpected fetch error",
        `Top-level workerHandler.fetch catch must return JSON 500 (got ${topErrRes.status}: ${JSON.stringify(topErrJson)})`
      );

      let waitUntilPromise = null;
      const schedErrRes = await workerHandler.scheduled(
        { cron: "* * * * *", scheduledTime: baseMinSec * 1000 },
        brokenDbEnv,
        { waitUntil(p) { waitUntilPromise = p; } }
      );
      if (waitUntilPromise) await waitUntilPromise;
      assert(
        schedErrRes && schedErrRes.ok === false && String(schedErrRes.error).includes("no such table"),
        `workerHandler.scheduled must catch and report errors cleanly without rejecting (got ${JSON.stringify(schedErrRes)})`
      );
    } finally {
      console.error = origConsoleError;
    }
  } finally {
    globalThis.fetch = origGlobalFetch;
    resetFcmTokenCache();
  }

  // 6c. Subscribe Wave 1 I/O overlap, ctx.waitUntil immediate-3d + tail deferral, 502 0-write guard, and concurrent upsert safety
  {
    const subEvents = [];
    const waitUntilDb = createMockD1();
    const origPrepare = waitUntilDb.prepare.bind(waitUntilDb);
    waitUntilDb.prepare = function trackedPrepare(sql) {
      const stmt = origPrepare(sql);
      const origFirst = stmt.first.bind(stmt);
      stmt.first = async () => {
        subEvents.push("d1:select:start");
        await new Promise(r => setTimeout(r, 15));
        subEvents.push("d1:select:end");
        return origFirst();
      };
      return stmt;
    };
    const origBatch = waitUntilDb.batch.bind(waitUntilDb);
    waitUntilDb.batch = async stmts => {
      subEvents.push(`d1:batch:${stmts.length}`);
      return origBatch(stmts);
    };

    const waitUntilEnv = { ...workerdEnv, DB: waitUntilDb };
    const prevFetch = globalThis.fetch;
    globalThis.fetch = async function trackedSubFetch(url) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      const u = String(url);
      if (u.includes("firebaseinstallations.googleapis.com")) {
        subEvents.push("fis:start");
        await new Promise(r => setTimeout(r, 15));
        subEvents.push("fis:end");
        return new Response(JSON.stringify({ authToken: { token: "fis-overlap" } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("fcmregistrations.googleapis.com")) {
        subEvents.push("fcmreg:start");
        await new Promise(r => setTimeout(r, 5));
        subEvents.push("fcmreg:end");
        return new Response(JSON.stringify({ token: "fcm-token-overlap" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("oauth2.googleapis.com")) {
        subEvents.push("oauth:start");
        await new Promise(r => setTimeout(r, 15));
        subEvents.push("oauth:end");
        return new Response(JSON.stringify({ access_token: "ya29.overlap", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (u.includes("iid.googleapis.com/iid/v1:batchAdd")) {
        subEvents.push("iid:add");
        return new Response(JSON.stringify({ results: [{}] }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response("Not Found", { status: 404 });
    };

    try {
      resetFcmTokenCache();
      const tailPromises = [];
      let syncSnapshot = null;
      const mockCtx = {
        waitUntil(p) {
          if (!syncSnapshot) {
            syncSnapshot = {
              batchCalls: waitUntilDb.stats.batchCalls,
              lastBatchSize: waitUntilDb.stats.lastBatchSize,
              schedulesSize: waitUntilDb.schedules.size,
              throughs: Array.from(waitUntilDb.buckets.values()).map(b => b.schedule_through_utc)
            };
          }
          tailPromises.push(p);
        }
      };
      const coldRes = await workerHandler.fetch(
        new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            coords: { lat: 33.32, lng: 44.37 },
            timezone: "Asia/Baghdad",
            subscription: {
              endpoint: "https://fcm.googleapis.com/fcm/send/overlap-check",
              keys: {
                p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk=",
                auth: "tBHItJI5svbpez7KI4CCXg=="
              }
            }
          })
        }),
        waitUntilEnv,
        mockCtx
      );
      const coldJson = await coldRes.json();
      const fisStartIdx = subEvents.indexOf("fis:start");
      const oauthStartIdx = subEvents.indexOf("oauth:start");
      const d1SelStartIdx = subEvents.indexOf("d1:select:start");
      const firstEndIdx = Math.min(subEvents.indexOf("fis:end"), subEvents.indexOf("oauth:end"), subEvents.indexOf("d1:select:end"));
      assert(
        coldRes.status === 200 &&
          coldJson.ok === true &&
          fisStartIdx >= 0 && oauthStartIdx >= 0 && d1SelStartIdx >= 0 &&
          Math.max(fisStartIdx, oauthStartIdx, d1SelStartIdx) < firstEndIdx,
        `Cold subscribe Wave 1 must start FIS, OAuth2, and D1 SELECT concurrently (events=${JSON.stringify(subEvents)})`
      );
      const syncScheduleCount = syncSnapshot?.schedulesSize ?? 0;
      const syncThrough = syncSnapshot?.throughs?.[0] ?? null;
      assert(
        tailPromises.length === 1 &&
          syncSnapshot?.batchCalls === 1 &&
          syncSnapshot?.lastBatchSize <= 5 &&
          syncScheduleCount >= 12 && syncScheduleCount <= 24 &&
          coldJson.precomputedRows === syncScheduleCount,
        `Cold subscribe with ctx.waitUntil must commit immediate 3-day window in 1 small batch before HTTP 200 (snapshot=${JSON.stringify(syncSnapshot)}, precomputedRows=${coldJson.precomputedRows}, tails=${tailPromises.length})`
      );
      await Promise.all(tailPromises);
      const fullScheduleCount = waitUntilDb.schedules.size;
      const fullThrough = waitUntilDb.buckets.get(coldJson.bucketId)?.schedule_through_utc;
      assert(
        waitUntilDb.stats.batchCalls === 2 &&
          fullScheduleCount >= 20 * 8 &&
          fullThrough > syncThrough,
        `Deferred ctx.waitUntil tail must populate full 21-day horizon (batches=${waitUntilDb.stats.batchCalls}, sync=${syncScheduleCount}/${syncThrough}, full=${fullScheduleCount}/${fullThrough})`
      );

      // Warm existing-bucket subscribe must overlap IID topic sync with D1 SELECT and finish in 1 write batch
      subEvents.length = 0;
      const batchesBeforeWarm = waitUntilDb.stats.batchCalls;
      const warmRes = await workerHandler.fetch(
        new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            coords: { lat: 33.32, lng: 44.37 },
            timezone: "Asia/Baghdad",
            fcmToken: "fcm-token-overlap",
            previousTopics: []
          })
        }),
        waitUntilEnv,
        mockCtx
      );
      const warmJson = await warmRes.json();
      assert(
        warmRes.status === 200 &&
          warmJson.ok === true &&
          subEvents.indexOf("iid:add") < subEvents.indexOf("d1:select:end") &&
          waitUntilDb.stats.batchCalls - batchesBeforeWarm === 1 &&
          waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count === 2,
        `Warm existing-bucket subscribe must overlap topic sync with D1 SELECT and commit in 1 batch (events=${JSON.stringify(subEvents)}, count=${waitUntilDb.buckets.get(coldJson.bucketId)?.subscriber_count})`
      );

      // Concurrent cold subscribes for the same new bucket must both succeed via ON CONFLICT(bucket_id) DO UPDATE
      const concDb = createMockD1();
      const concEnv = { ...workerdEnv, DB: concDb };
      const concBody = JSON.stringify({
        coords: { lat: 35.68, lng: 139.65 },
        timezone: "Asia/Tokyo",
        fcmToken: "fcm-token-conc"
      });
      const [c1, c2] = await Promise.all([
        workerHandler.fetch(new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: concBody }), concEnv),
        workerHandler.fetch(new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: concBody }), concEnv)
      ]);
      const cj1 = await c1.json();
      const cj2 = await c2.json();
      assert(
        c1.status === 200 && c2.status === 200 && cj1.bucketId === cj2.bucketId && concDb.buckets.get(cj1.bucketId)?.subscriber_count === 2,
        `Concurrent cold subscribes must both succeed with subscriber_count=2 (s1=${c1.status}, s2=${c2.status}, count=${concDb.buckets.get(cj1.bucketId)?.subscriber_count})`
      );

      // Failed FCM registration must return 502 and execute 0 D1 writes
      const failDb = createMockD1();
      globalThis.fetch = async function failingFcmFetch(url) {
        if (this !== globalThis) throw new TypeError("Illegal invocation");
        if (String(url).includes("firebaseinstallations.googleapis.com")) {
          return new Response("upstream error", { status: 500 });
        }
        return new Response(JSON.stringify({ access_token: "ya29.fail", expires_in: 3600 }), { status: 200, headers: { "content-type": "application/json" } });
      };
      const failRes = await workerHandler.fetch(
        new Request("https://amli.mustafa-phd.workers.dev/api/push/subscribe", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            coords: { lat: 33.32, lng: 44.37 },
            timezone: "Asia/Baghdad",
            subscription: {
              endpoint: "https://fcm.googleapis.com/fcm/send/fail-check",
              keys: { p256dh: "k1", auth: "a1" }
            }
          })
        }),
        { ...workerdEnv, DB: failDb },
        mockCtx
      );
      assert(
        failRes.status === 502 && failDb.stats.batchCalls === 0 && failDb.buckets.size === 0 && failDb.schedules.size === 0,
        `Failed FCM registration must return 502 and execute 0 D1 writes (status=${failRes.status}, batches=${failDb.stats.batchCalls}, buckets=${failDb.buckets.size})`
      );
    } finally {
      globalThis.fetch = prevFetch;
      resetFcmTokenCache();
    }
  }

  // 7. Service Worker push handler (display, dedup, excused mute, /api/ fetch bypass)
  const shownNotifs = [];
  const swSandbox = loadSwSandbox(readText("sw.js"), {
    origin: "https://example.com",
    onShowNotification: (title, opts) => {
      shownNotifs.push({ title, opts });
    }
  });
  const pushHandler = swSandbox.listeners.get("push")?.[0];
  assert(typeof pushHandler === "function", "sw.js must register a 'push' event listener");

  let waitPromise = null;
  const dispatchPush = payload => {
    waitPromise = null;
    pushHandler({
      data: { json: () => payload, text: () => JSON.stringify(payload) },
      waitUntil: p => { waitPromise = p; }
    });
    return waitPromise;
  };

  await dispatchPush({
    title: "إعمالي — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    tag: "2026-12-25-maghrib",
    stationId: "maghrib",
    stationName: "صلاة المغرب",
    alertKind: "adhan",
    url: "/?playAdhan=maghrib"
  });
  assert(
    shownNotifs.length === 1 &&
      shownNotifs[0].opts.tag === "2026-12-25-maghrib" &&
      shownNotifs[0].opts.data?.alertKind === "adhan" &&
      Array.isArray(shownNotifs[0].opts.actions) &&
      shownNotifs[0].opts.actions.some(a => a.action === "play") &&
      shownNotifs[0].opts.actions.some(a => a.action === "stop"),
    "SW push handler must show Adhan notification with alertKind='adhan' and play/stop actions"
  );

  // Worker push payload must emit alertKind='adhan' for obligatory prayers and 'prayer' for pre-alerts/non-obligatory stations
  const maghribPushPayload = buildPushNotificationPayload({
    station_id: "maghrib",
    station_name: "صلاة المغرب",
    is_pre_alert: 0,
    pre_alert_minutes: 0,
    formatted_time: "05:05 م",
    tag: "2026-12-25-maghrib",
    fire_at_utc: 1766671500
  });
  const prePushPayload = buildPushNotificationPayload({
    station_id: "maghrib",
    station_name: "صلاة المغرب",
    is_pre_alert: 1,
    pre_alert_minutes: 10,
    formatted_time: "05:05 م",
    tag: "2026-12-25-maghrib-pre-10",
    fire_at_utc: 1766670900
  });
  const obligImsakPushPayload = buildPushNotificationPayload({
    station_id: "imsak",
    station_name: "الإمساك",
    is_pre_alert: 0,
    pre_alert_minutes: 0,
    fasting_type: "obligatory",
    formatted_time: "04:40 ص",
    tag: "2026-03-01-imsak",
    fire_at_utc: 1772329200
  });
  assert(
    maghribPushPayload.alertKind === "adhan" &&
      prePushPayload.alertKind === "prayer" &&
      obligImsakPushPayload.alertKind === "adhan" &&
      obligImsakPushPayload.url === "/?playAdhan=imsak&fastingType=obligatory",
    `Worker buildPushNotificationPayload must classify alertKind properly (maghrib=${maghribPushPayload.alertKind}, pre=${prePushPayload.alertKind}, obligImsak=${obligImsakPushPayload.alertKind})`
  );

  // SW notificationclick 'stop' action must post STOP_ADHAN to open clients without opening a new window
  const stopPosted = [];
  let stopOpenedWindows = 0;
  const clickSandbox = loadSwSandbox(readText("sw.js"), {
    origin: "https://example.com",
    clients: [{ url: "https://example.com/", postMessage: m => stopPosted.push(m), focus: async () => {} }],
    onOpenWindow: () => { stopOpenedWindows++; }
  });
  const clickHandler = clickSandbox.listeners.get("notificationclick")?.[0];
  assert(typeof clickHandler === "function", "sw.js must register a 'notificationclick' event listener");
  let clickWait = null;
  clickHandler({
    action: "stop",
    notification: { close() {}, data: { stationId: "maghrib", stationName: "صلاة المغرب", alertKind: "adhan" } },
    waitUntil: p => { clickWait = p; }
  });
  if (clickWait) await clickWait;
  assert(
    stopPosted.length === 1 && stopPosted[0]?.type === "STOP_ADHAN" && stopOpenedWindows === 0,
    `SW notificationclick action='stop' must post STOP_ADHAN without opening a window (posted=${JSON.stringify(stopPosted)}, opened=${stopOpenedWindows})`
  );

  // Duplicate tag must be suppressed
  await dispatchPush({
    title: "إعمالي — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    tag: "2026-12-25-maghrib",
    stationId: "maghrib",
    stationName: "صلاة المغرب"
  });
  assert(shownNotifs.length === 1, "SW push handler must suppress duplicate tag already in ALERT_FIRED_KEY");

  // Excused pause must mute obligatory prayer push
  const msgHandler = swSandbox.listeners.get("message")?.[0];
  let msgWait = null;
  msgHandler({
    data: {
      type: "SYNC_PRAYER_SCHEDULE",
      schedule: { dayKey: "2026-12-25", excusedPauseActive: true, stations: [] }
    },
    waitUntil: p => { msgWait = p; }
  });
  if (msgWait) await msgWait;

  await dispatchPush({
    title: "إعمالي — صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح (05:30 ص)",
    tag: "2026-12-25-subh",
    stationId: "subh",
    stationName: "صلاة الصبح"
  });
  assert(shownNotifs.length === 1, "SW push handler must respect excusedPauseActive for obligatory prayers");

  // Per-day sunset-anchored excusedWindows muting (including pre-alerts across sunset, non-obligatory passthrough, and legacy fallback)
  const winStartSec = 1766674800; // e.g. Dec 25 sunset
  const winEndSec = winStartSec + 86400; // Dec 26 sunset
  msgWait = null;
  msgHandler({
    data: {
      type: "SYNC_PRAYER_SCHEDULE",
      schedule: {
        dayKey: "2026-12-26",
        excusedPauseActive: false,
        excusedWindows: [[winStartSec * 1000, winEndSec * 1000]],
        stations: []
      }
    },
    waitUntil: p => { msgWait = p; }
  });
  if (msgWait) await msgWait;

  const beforeWinCount = shownNotifs.length;
  // Obligatory prayer inside excused window -> muted
  await dispatchPush({
    title: "إعمالي — صلاة الظهر",
    body: "حان الآن وقت صلاة الظهر",
    tag: "2026-12-26-dhuhr",
    stationId: "dhuhr",
    stationName: "صلاة الظهر",
    fireAtUtc: String(winStartSec + 43200)
  });
  assert(shownNotifs.length === beforeWinCount, "SW push handler must mute obligatory prayer inside schedule.excusedWindows");

  // Pre-alert for obligatory prayer whose target time is inside excused window -> muted
  await dispatchPush({
    title: "إعمالي — تذكير قبل صلاة المغرب",
    body: "اقترب وقت صلاة المغرب",
    tag: "2026-12-25-maghrib-pre-10",
    stationId: "maghrib",
    stationName: "صلاة المغرب",
    isPreAlert: "1",
    preAlertMinutes: "10",
    fireAtUtc: String(winStartSec - 600)
  });
  assert(shownNotifs.length === beforeWinCount, "SW push handler must mute pre-alert whose target time (+preAlertMinutes) lands inside excusedWindows");

  // Pre-alert for next Islamic day's Maghrib firing 10m before winEndSec (target === winEndSec, outside [start, end)) -> allowed
  await dispatchPush({
    title: "إعمالي — تذكير قبل صلاة المغرب",
    body: "اقترب وقت صلاة المغرب",
    tag: "2026-12-26-maghrib-pre-10",
    stationId: "maghrib",
    stationName: "صلاة المغرب",
    isPreAlert: "1",
    preAlertMinutes: "10",
    fireAtUtc: String(winEndSec - 600)
  });
  assert(
    shownNotifs.length === beforeWinCount + 1 && shownNotifs[shownNotifs.length - 1].opts.tag === "2026-12-26-maghrib-pre-10",
    "SW push handler must allow Maghrib pre-alert whose target time crosses sunset out of excusedWindows"
  );

  // Non-obligatory station inside excused window -> allowed
  await dispatchPush({
    title: "إعمالي — منتصف الليل الشرعي",
    body: "حان وقت منتصف الليل",
    tag: "2026-12-26-midnight",
    stationId: "midnight",
    stationName: "منتصف الليل الشرعي",
    fireAtUtc: String(winStartSec + 18000)
  });
  assert(
    shownNotifs.length === beforeWinCount + 2 && shownNotifs[shownNotifs.length - 1].opts.tag === "2026-12-26-midnight",
    "SW push handler must allow non-obligatory stations during excusedWindows"
  );

  // Legacy schedule without excusedWindows -> allowed
  msgWait = null;
  msgHandler({
    data: {
      type: "SYNC_PRAYER_SCHEDULE",
      schedule: { dayKey: "2026-12-26", excusedPauseActive: false, stations: [] }
    },
    waitUntil: p => { msgWait = p; }
  });
  if (msgWait) await msgWait;
  await dispatchPush({
    title: "إعمالي — صلاة العصر",
    body: "حان الآن وقت صلاة العصر",
    tag: "2026-12-26-asr",
    stationId: "asr",
    stationName: "صلاة العصر",
    fireAtUtc: String(winStartSec + 54000)
  });
  assert(
    shownNotifs.length === beforeWinCount + 3 && shownNotifs[shownNotifs.length - 1].opts.tag === "2026-12-26-asr",
    "SW push handler must allow obligatory prayer when legacy schedule omits excusedWindows"
  );

  // /api/push/config must NOT be intercepted by SW fetch handler
  const fetchHandler = swSandbox.listeners.get("fetch")?.[0];
  let apiIntercepted = false;
  fetchHandler({
    request: new Request("https://example.com/api/push/config", { method: "GET" }),
    respondWith: () => { apiIntercepted = true; },
    waitUntil: () => {}
  });
  assert(!apiIntercepted, "sw.js fetch handler must bypass /api/* requests");

  // 8. Client push-client.js graceful degradation, base64url helper & strict Window.fetch binding
  await withMockEnv({}, async () => {
    resetPushClientSessionCache();
    const cfg404 = await fetchPushConfig({
      force: true,
      fetchImpl: async () => new Response("Not Found", { status: 404 })
    });
    assert(cfg404.configured === false && cfg404.vapidPublicKey === null, "push-client fetchPushConfig must gracefully degrade on 404");

    const seenCacheModes = [];
    const cfg503 = await fetchPushConfig({
      force: true,
      fetchImpl: async (_url, opts) => {
        seenCacheModes.push(opts?.cache);
        return new Response(JSON.stringify({ configured: false }), { status: 503, headers: { "content-type": "application/json" } });
      }
    });
    assert(
      cfg503.configured === false && cfg503.vapidPublicKey === null && cfg503.reason === "unconfigured" && seenCacheModes[0] === "no-store",
      `push-client fetchPushConfig must handle 503 cleanly and use cache:'no-store' on force:true (got ${JSON.stringify(cfg503)}, caches=${JSON.stringify(seenCacheModes)})`
    );

    resetPushClientSessionCache();
    await fetchPushConfig({
      force: false,
      fetchImpl: async (_url, opts) => {
        seenCacheModes.push(opts?.cache);
        return new Response(JSON.stringify({ configured: false, vapidPublicKey: null }), { status: 200, headers: { "content-type": "application/json" } });
      }
    });
    assert(seenCacheModes[1] === "default", `push-client fetchPushConfig must use cache:'default' when force:false (got ${seenCacheModes[1]})`);

    const decoded = urlBase64ToUint8Array("SGVsbG8");
    assert(decoded instanceof Uint8Array && decoded.length === 5, "urlBase64ToUint8Array must decode VAPID base64url strings");
  });

  // 8b. push-client.js defaultFetch must preserve `this === globalThis` (Safari/iOS & Firefox strict Window.fetch binding)
  const fakePushSub = {
    toJSON: () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/strict-client-check",
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk=",
        auth: "tBHItJI5svbpez7KI4CCXg=="
      }
    }),
    unsubscribe: async () => true
  };
  const mockReg = {
    active: { postMessage() {} },
    pushManager: {
      getSubscription: async () => fakePushSub,
      subscribe: async () => fakePushSub
    }
  };
  const strictClientUrls = [];
  await withWorshipEnv(
    {
      globals: {
        window: { PushManager: function PushManager() {}, Notification: { permission: "granted" } },
        Notification: { permission: "granted" },
        localStorage: createMockStorage(),
        navigator: { onLine: true, serviceWorker: createMockServiceWorker({ reg: mockReg, includeGetRegistration: true }) },
        fetch: function strictBrowserFetch(url) {
          if (this !== globalThis) {
            throw new TypeError("Illegal invocation");
          }
          const u = String(url);
          strictClientUrls.push(u);
          if (u === "/api/push/config") {
            return Promise.resolve(new Response(JSON.stringify({
              configured: true,
              vapidPublicKey: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk"
            }), { status: 200, headers: { "content-type": "application/json" } }));
          }
          if (u === "/api/push/subscribe") {
            return Promise.resolve(new Response(JSON.stringify({
              ok: true,
              fcmToken: "fcm-strict-client-token",
              bucketId: baghdadBucketId,
              topics: [`amli_${baghdadBucketId}_subh`]
            }), { status: 200, headers: { "content-type": "application/json" } }));
          }
          if (u === "/api/push/unsubscribe") {
            return Promise.resolve(new Response(JSON.stringify({ ok: true }), {
              status: 200,
              headers: { "content-type": "application/json" }
            }));
          }
          return Promise.resolve(new Response("Not Found", { status: 404 }));
        }
      }
    },
    async () => {
      resetPushClientSessionCache();
      const strictCfg = await fetchPushConfig({ force: true });
      assert(
        strictCfg.configured === true && Boolean(strictCfg.vapidPublicKey),
        `push-client fetchPushConfig must work under strict globalThis.fetch binding (got ${JSON.stringify(strictCfg)})`
      );

      const strictSync = await syncWebPushSubscription({ force: true });
      assert(
        strictSync.ok === true && strictSync.active === true && strictSync.topics.length === 1,
        `push-client syncWebPushSubscription must work under strict globalThis.fetch binding (got ${JSON.stringify(strictSync)})`
      );

      const strictUnsub = await unsubscribeWebPush();
      assert(
        strictUnsub.ok === true &&
          strictClientUrls.includes("/api/push/config") &&
          strictClientUrls.includes("/api/push/subscribe") &&
          strictClientUrls.includes("/api/push/unsubscribe"),
        `push-client unsubscribeWebPush must work under strict globalThis.fetch binding (urls=${JSON.stringify(strictClientUrls)})`
      );
    }
  );

  // 8c. Deferred /api/push/config fetch, 0-fetch cached sync, 503 subscribe degradation,
  //     VAPID key rotation, serialized concurrent sync + stale-write guard, and disabled-alert unsubscribe.
  {
    let activeSubUnsubCount = 0;
    let activeSubSubscribeCount = 0;
    let currentSub = {
      options: { applicationServerKey: urlBase64ToUint8Array("BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk") },
      toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/v1", keys: { p256dh: "k1", auth: "a1" } }),
      unsubscribe: async () => { activeSubUnsubCount++; currentSub = null; return true; }
    };
    const rotReg = {
      active: { postMessage() {} },
      pushManager: {
        getSubscription: async () => currentSub,
        subscribe: async ({ applicationServerKey }) => {
          activeSubSubscribeCount++;
          currentSub = {
            options: { applicationServerKey },
            toJSON: () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/v${activeSubSubscribeCount + 1}`, keys: { p256dh: "k2", auth: "a2" } }),
            unsubscribe: async () => { activeSubUnsubCount++; currentSub = null; return true; }
          };
          return currentSub;
        }
      }
    };

    await withWorshipEnv(
      {
        globals: {
          window: { PushManager: function PushManager() {}, Notification: { permission: "granted" } },
          Notification: { permission: "granted" },
          localStorage: createMockStorage(),
          navigator: { onLine: true, serviceWorker: createMockServiceWorker({ reg: rotReg, includeGetRegistration: true }) },
          fetch: async () => new Response("Unexpected global fetch", { status: 500 })
        }
      },
      async () => {
        resetPushClientSessionCache();
        const vapidV1 = "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7Dk";
        const vapidV2 = "BOrRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7AA";

        // Initial sync populates localStorage
        const initCalls = [];
        const initRes = await syncWebPushSubscription({
          force: false,
          fetchImpl: async (url, opts) => {
            initCalls.push({ url: String(url), cache: opts?.cache, body: opts?.body ? JSON.parse(opts.body) : null });
            if (String(url) === "/api/push/config") {
              return new Response(JSON.stringify({ configured: true, vapidPublicKey: vapidV1 }), { status: 200, headers: { "content-type": "application/json" } });
            }
            return new Response(JSON.stringify({ ok: true, fcmToken: "tok-1", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] }), { status: 200, headers: { "content-type": "application/json" } });
          }
        });
        assert(initRes.ok === true && initCalls.length === 2, `Initial sync must call config+subscribe (got ${initCalls.length})`);

        // Repeat sync with unchanged signature (even after session cache reset, simulating MPA reload) -> 0 fetch calls!
        resetPushClientSessionCache();
        let repeatFetchCount = 0;
        const cachedRes = await syncWebPushSubscription({
          force: false,
          fetchImpl: async () => { repeatFetchCount++; return new Response("Should not fetch", { status: 500 }); }
        });
        assert(
          cachedRes.ok === true && cachedRes.cached === true && repeatFetchCount === 0,
          `Matching stored signature must return cached:true with 0 fetch calls (got fetches=${repeatFetchCount}, res=${JSON.stringify(cachedRes)})`
        );

        // Changed signature with existing fcmToken -> 0 /api/push/config calls, direct /api/push/subscribe; 503 degrades cleanly
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 15 };
        const changedCalls = [];
        const unconf503Res = await syncWebPushSubscription({
          force: false,
          fetchImpl: async (url) => {
            changedCalls.push(String(url));
            return new Response(JSON.stringify({ ok: false, configured: false }), { status: 503, headers: { "content-type": "application/json" } });
          }
        });
        assert(
          changedCalls.length === 1 && changedCalls[0] === "/api/push/subscribe" && unconf503Res.ok === false && unconf503Res.configured === false && unconf503Res.reason === "unconfigured",
          `Changed signature with existing fcmToken must skip /api/push/config and handle 503 as unconfigured (calls=${JSON.stringify(changedCalls)}, res=${JSON.stringify(unconf503Res)})`
        );

        // force: true fetches /api/push/config with cache:'no-store' and rotates subscription on VAPID key change
        const rotCalls = [];
        const rotRes = await syncWebPushSubscription({
          force: true,
          fetchImpl: async (url, opts) => {
            rotCalls.push({ url: String(url), cache: opts?.cache, body: opts?.body ? JSON.parse(opts.body) : null });
            if (String(url) === "/api/push/config") {
              return new Response(JSON.stringify({ configured: true, vapidPublicKey: vapidV2 }), { status: 200, headers: { "content-type": "application/json" } });
            }
            return new Response(JSON.stringify({ ok: true, fcmToken: "tok-2", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh_pre15`] }), { status: 200, headers: { "content-type": "application/json" } });
          }
        });
        assert(
          rotRes.ok === true &&
            rotCalls[0]?.url === "/api/push/config" &&
            rotCalls[0]?.cache === "no-store" &&
            rotCalls[1]?.url === "/api/push/subscribe" &&
            rotCalls[1]?.body?.fcmToken === undefined &&
            activeSubUnsubCount === 1 &&
            activeSubSubscribeCount === 1 &&
            getStoredWebPushState()?.fcmToken === "tok-2",
          `force:true VAPID rotation must bypass cache, unsubscribe stale sub, and omit old fcmToken (calls=${JSON.stringify(rotCalls)})`
        );

        // Serialized concurrent sync with mid-flight preference edit must run follow-up pass & persist newer signature
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 5 };
        let resolveFirstSub;
        const firstSubStarted = new Promise(r => { resolveFirstSub = r; });
        let releaseFirstSub;
        const firstSubGate = new Promise(r => { releaseFirstSub = r; });
        const serialSubBodies = [];
        const serialFetch = async (url, opts) => {
          const body = JSON.parse(opts.body);
          serialSubBodies.push(body);
          if (serialSubBodies.length === 1) {
            resolveFirstSub();
            await firstSubGate;
          }
          return new Response(JSON.stringify({
            ok: true,
            fcmToken: "tok-2",
            bucketId: baghdadBucketId,
            topics: [`amli_${baghdadBucketId}_subh_pre${body.alertPrefs.preAlertMinutes}`]
          }), { status: 200, headers: { "content-type": "application/json" } });
        };

        const p1 = syncWebPushSubscription({ force: false, fetchImpl: serialFetch });
        await firstSubStarted;
        // Mutate state mid-flight and fire overlapping sync
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 10 };
        const p2 = syncWebPushSubscription({ force: false, fetchImpl: serialFetch });
        releaseFirstSub();
        const [r1, r2] = await Promise.all([p1, p2]);
        assert(
          serialSubBodies.length === 2 &&
            serialSubBodies[0].alertPrefs.preAlertMinutes === 5 &&
            serialSubBodies[1].alertPrefs.preAlertMinutes === 10 &&
            r1.ok === true &&
            r2.ok === true &&
            r2.topics[0].endsWith("_pre10") &&
            getStoredWebPushState()?.topics?.[0]?.endsWith("_pre10"),
          `Concurrent sync with mid-flight edit must serialize follow-up pass (bodies=${JSON.stringify(serialSubBodies.map(b => b.alertPrefs.preAlertMinutes))}, stored=${JSON.stringify(getStoredWebPushState())})`
        );

        // In-flight sync racing with unsubscribeWebPush must NOT overwrite cleared storage and must unsubscribe returned token
        state.alertPrefs = { ...state.alertPrefs, preAlertMinutes: 15 };
        let raceStartedResolve;
        const raceStarted = new Promise(r => { raceStartedResolve = r; });
        let raceRelease;
        const raceGate = new Promise(r => { raceRelease = r; });
        const raceUnsubTokens = [];
        const raceFetch = async (url, opts) => {
          const u = String(url);
          if (u === "/api/push/subscribe") {
            raceStartedResolve();
            await raceGate;
            return new Response(JSON.stringify({ ok: true, fcmToken: "tok-race", bucketId: baghdadBucketId, topics: [`amli_${baghdadBucketId}_subh`] }), { status: 200, headers: { "content-type": "application/json" } });
          }
          if (u === "/api/push/unsubscribe") {
            raceUnsubTokens.push(JSON.parse(opts.body).fcmToken);
            return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("Not Found", { status: 404 });
        };
        const raceSyncP = syncWebPushSubscription({ force: false, fetchImpl: raceFetch });
        await raceStarted;
        await unsubscribeWebPush({ fetchImpl: raceFetch });
        raceRelease();
        const raceRes = await raceSyncP;
        assert(
          raceRes.ok === false &&
            raceRes.reason === "disabled" &&
            getStoredWebPushState() === null &&
            raceUnsubTokens.includes("tok-race"),
          `In-flight sync racing with unsubscribeWebPush must not save stale state and must unsubscribe returned token (res=${JSON.stringify(raceRes)}, unsubs=${JSON.stringify(raceUnsubTokens)})`
        );

        // triggerBackgroundAlertSync when alerts are disabled must clear local SW schedule AND unsubscribe Web Push
        globalThis.localStorage.setItem("mafatih_web_push_v1", JSON.stringify({
          fcmToken: "tok-bg-unsub",
          bucketId: baghdadBucketId,
          topics: [`amli_${baghdadBucketId}_subh`],
          sig: "old-sig",
          updatedAt: Date.now()
        }));
        const bgUnsubCalls = [];
        globalThis.fetch = async (url, opts) => {
          if (String(url) === "/api/push/unsubscribe") {
            bgUnsubCalls.push(JSON.parse(opts.body));
            return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
          }
          return new Response("Not Found", { status: 404 });
        };
        state.alertPrefs = { ...state.alertPrefs, enabled: false };
        const bgSchedule = triggerBackgroundAlertSync({ now: new Date("2026-12-25T10:00:00Z"), force: true });
        await new Promise(r => setTimeout(r, 30));
        assert(
          bgSchedule &&
            Array.isArray(bgSchedule.stations) &&
            bgSchedule.stations.length === 0 &&
            getStoredWebPushState() === null &&
            bgUnsubCalls.length === 1 &&
            bgUnsubCalls[0].fcmToken === "tok-bg-unsub",
          `triggerBackgroundAlertSync with disabled alerts must unsubscribe Web Push (stored=${JSON.stringify(getStoredWebPushState())}, calls=${JSON.stringify(bgUnsubCalls)})`
        );
      }
    );
  }

  return {
    name: "web-push",
    ok: errors.length === 0,
    errors,
    summary: `Multi-city precompute (${baghdadPre.rows.length} rows), RS256 JWT + OAuth2 cache, 2nd-level Cron precision (0 duplicates), D1 replenish, Worker API & SW push/dedup/excused verified`
  };
}

runCli(import.meta.url, validateWebPush, { exitOnPass: true });
