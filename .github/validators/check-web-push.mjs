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
import {
  buildFcmTopicMessageBody,
  getFcmAccessToken,
  resetFcmTokenCache,
  signGoogleServiceAccountJwt
} from "../../worker/fcm.js";
import {
  computeBucketId,
  normalizeBucketInput,
  precomputeBucketSchedules,
  resolveSubscribedTopics
} from "../../worker/schedule.js";
import {
  CATCHUP_GRACE_SEC,
  MAX_WAIT_MS,
  TEMP_TEST_PUSH_TAG,
  dispatchDueSchedules,
  persistBucketSchedules,
  replenishAndCleanupSchedules
} from "../../worker/scheduler.js";
import workerHandler, {
  DAILY_REPLENISH_CRON
} from "../../worker/index.js";
import {
  fetchPushConfig,
  resetPushClientSessionCache,
  syncWebPushSubscription,
  unsubscribeWebPush,
  urlBase64ToUint8Array
} from "../../assets/js/push-client.js";

/**
 * Minimal in-memory Cloudflare D1 mock supporting `prepare().bind().all()/first()/run()`
 * and `batch()` for `push_buckets` and `push_schedules`.
 */
function createMockD1() {
  const buckets = new Map();
  let nextScheduleId = 1;
  const schedules = new Map();

  function execStatement(sql, params) {
    const q = sql.replace(/\s+/g, " ").trim();

    if (q.startsWith("INSERT OR IGNORE INTO push_schedules")) {
      const [bucket_id, topic, station_id, station_name, is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc] = params;
      for (const existing of schedules.values()) {
        if (existing.topic === topic && existing.tag === tag) {
          return { results: [], meta: { changes: 0 } };
        }
      }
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
      return { results: [], meta: { changes: 1 } };
    }

    if (q.startsWith("SELECT id, bucket_id, topic") && q.includes("FROM push_schedules")) {
      const [windowStartSec, windowEndSec, limit] = params;
      const matched = Array.from(schedules.values())
        .filter(r => r.status === "pending" && r.fire_at_utc >= windowStartSec && r.fire_at_utc < windowEndSec)
        .sort((a, b) => (a.fire_at_utc - b.fire_at_utc) || (a.id - b.id))
        .slice(0, limit)
        .map(r => ({ ...r }));
      return { results: matched, meta: { changes: 0 } };
    }

    if (q.startsWith("UPDATE push_schedules SET status = 'sending'")) {
      const [claimedAt, id] = params;
      const row = schedules.get(id);
      if (row && row.status === "pending") {
        row.status = "sending";
        row.claimed_at_utc = claimedAt;
        return { results: [{ id: row.id }], meta: { changes: 1 } };
      }
      return { results: [], meta: { changes: 0 } };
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
      const [thresholdIso] = params;
      const matched = Array.from(buckets.values())
        .filter(b => b.subscriber_count > 0 && (!b.schedule_through_utc || b.schedule_through_utc < thresholdIso))
        .map(b => ({ ...b }));
      return { results: matched, meta: { changes: 0 } };
    }

    if (q.startsWith("SELECT bucket_id, pre_offsets_json, schedule_through_utc FROM push_buckets")) {
      const [bucketId] = params;
      const b = buckets.get(bucketId);
      return { results: b ? [{ ...b }] : [], meta: { changes: 0 } };
    }

    // TEMPORARY: Supports one-off test push active bucket lookup.
    if (q.startsWith("SELECT bucket_id FROM push_buckets WHERE subscriber_count > 0")) {
      const matched = Array.from(buckets.values())
        .filter(b => b.subscriber_count > 0)
        .map(b => ({ bucket_id: b.bucket_id }));
      return { results: matched, meta: { changes: 0 } };
    }

    if (q.startsWith("INSERT INTO push_buckets")) {
      const [bucket_id, lat, lng, timezone, city_label, calc_settings_json, pre_offsets_json, created_at_utc, updated_at_utc, last_active_utc] = params;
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
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...args) {
          bound = args;
          return stmt;
        },
        async all() {
          return execStatement(sql, bound);
        },
        async first() {
          const res = execStatement(sql, bound);
          return res.results[0] || null;
        },
        async run() {
          return execStatement(sql, bound);
        }
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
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

  // 3. FCM HTTP v1 high-priority payload structure & fcm_options.link https:// guard
  const fcmBody = buildFcmTopicMessageBody(`amli_${baghdadBucketId}_maghrib`, {
    title: "مفاتيح الجنان — صلاة المغرب",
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
  assert(CATCHUP_GRACE_SEC >= 10, "CATCHUP_GRACE_SEC must allow short late Cron starts");

  // Re-running the same minute must send 0 duplicates (idempotent D1 claim/mark-sent)
  const rerunRes = await dispatchDueSchedules(dispatchEnv, {
    scheduledTimeMs: baseMinSec * 1000,
    nowFn: () => baseMinSec * 1000,
    sleepFn: fakeSleep,
    fetchImpl: mockDispatchFetch
  });
  assert(rerunRes.queried === 0 && rerunRes.sent === 0, `Duplicate Cron run must send 0 rows, got ${JSON.stringify(rerunRes)}`);

  // 4b. TEMPORARY: One-off background test push schedules once, fires on target minute, never duplicates
  const testPushDb = createMockD1();
  testPushDb.buckets.set(baghdadBucketId, {
    bucket_id: baghdadBucketId,
    lat: baghdadIn.lat,
    lng: baghdadIn.lng,
    timezone: baghdadIn.timezone,
    city_label: "بغداد",
    calc_settings_json: JSON.stringify(baghdadIn.calcSettings),
    pre_offsets_json: "[]",
    subscriber_count: 1,
    schedule_through_utc: "2027-01-15",
    created_at_utc: baseMinSec - 3600,
    updated_at_utc: baseMinSec - 3600,
    last_active_utc: baseMinSec
  });
  testPushDb.buckets.set(londonBucketId, {
    bucket_id: londonBucketId,
    lat: londonIn.lat,
    lng: londonIn.lng,
    timezone: londonIn.timezone,
    city_label: "لندن",
    calc_settings_json: JSON.stringify(londonIn.calcSettings),
    pre_offsets_json: "[]",
    subscriber_count: 0,
    schedule_through_utc: "2027-01-15",
    created_at_utc: baseMinSec - 3600,
    updated_at_utc: baseMinSec - 3600,
    last_active_utc: baseMinSec
  });

  const testPushSent = [];
  const testPushFetch = async (url, opts) => {
    if (String(url).includes("messages:send")) {
      testPushSent.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ name: "ok" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return mockOAuthFetch(url, opts);
  };
  const testPushEnv = { DB: testPushDb, FIREBASE_SERVICE_ACCOUNT_JSON: serviceAccountJson };

  assert(
    TEMP_TEST_PUSH_TAG === "temp-push-test-20261225-v2",
    `Expected TEMP_TEST_PUSH_TAG to be 'temp-push-test-20261225-v2', got '${TEMP_TEST_PUSH_TAG}'`
  );

  // Minute T: seeds one row for active bucket (not inactive), fires 0 immediately (scheduled at T+65s)
  const testRun0 = await dispatchDueSchedules(testPushEnv, {
    scheduledTimeMs: baseMinSec * 1000,
    nowFn: () => baseMinSec * 1000,
    sleepFn: async () => {},
    fetchImpl: testPushFetch
  });
  assert(
    testRun0.sent === 0 && testPushDb.schedules.size === 1,
    `Temporary test push must seed exactly 1 row for active bucket on first Cron run (got size=${testPushDb.schedules.size}, sent=${testRun0.sent})`
  );
  const seededTestRow = Array.from(testPushDb.schedules.values())[0];
  assert(
    seededTestRow.topic === `amli_${baghdadBucketId}_subh` &&
      seededTestRow.station_id === "test" &&
      seededTestRow.tag === TEMP_TEST_PUSH_TAG &&
      seededTestRow.fire_at_utc === baseMinSec + 65,
    `Unexpected seeded temporary test push row: ${JSON.stringify(seededTestRow)}`
  );

  // Minute T+1: fires strictly once with custom Arabic payload, url "/", and no webpush.fcm_options
  const testRun1 = await dispatchDueSchedules(testPushEnv, {
    scheduledTimeMs: (baseMinSec + 60) * 1000,
    nowFn: () => (baseMinSec + 60) * 1000,
    sleepFn: async () => {},
    fetchImpl: testPushFetch
  });
  assert(
    testRun1.sent === 1 && testPushSent.length === 1 && testPushDb.schedules.size === 1,
    `Temporary test push must fire once at T+1m (got ${JSON.stringify(testRun1)}, sentCount=${testPushSent.length})`
  );
  const testPushData = testPushSent[0]?.message?.data || {};
  assert(
    testPushSent[0]?.message?.topic === `amli_${baghdadBucketId}_subh` &&
      testPushSent[0]?.message?.webpush?.fcm_options === undefined &&
      testPushData.title === "مفاتيح الجنان — اختبار الإشعارات" &&
      testPushData.body === "تم تفعيل إشعارات الخلفية السحابية بنجاح — تصلك التنبيهات حتى عند إغلاق التطبيق." &&
      testPushData.url === "/" &&
      testPushData.stationId === "test" &&
      testPushData.tag === TEMP_TEST_PUSH_TAG,
    `Unexpected temporary test push FCM payload: ${JSON.stringify(testPushSent[0])}`
  );

  // Minute T+2: UNIQUE(topic, tag) prevents re-insertion and sends 0 duplicates
  const testRun2 = await dispatchDueSchedules(testPushEnv, {
    scheduledTimeMs: (baseMinSec + 120) * 1000,
    nowFn: () => (baseMinSec + 120) * 1000,
    sleepFn: async () => {},
    fetchImpl: testPushFetch
  });
  assert(
    testRun2.queried === 0 && testRun2.sent === 0 && testPushDb.schedules.size === 1,
    `Subsequent Cron runs must not duplicate temporary test push (got ${JSON.stringify(testRun2)}, size=${testPushDb.schedules.size})`
  );

  // 5. Daily replenishment & cleanup Cron
  db.buckets.set(baghdadBucketId, {
    bucket_id: baghdadBucketId,
    lat: baghdadIn.lat,
    lng: baghdadIn.lng,
    timezone: baghdadIn.timezone,
    city_label: "بغداد",
    calc_settings_json: JSON.stringify(baghdadIn.calcSettings),
    pre_offsets_json: "[5]",
    subscriber_count: 3,
    schedule_through_utc: "2026-12-28",
    created_at_utc: baseMinSec - 86400,
    updated_at_utc: baseMinSec - 86400,
    last_active_utc: baseMinSec
  });
  const replenishRes = await replenishAndCleanupSchedules(dispatchEnv, { now: new Date("2026-12-25T02:15:00Z") });
  assert(
    replenishRes.replenishedBuckets === 1 && replenishRes.insertedRows >= 21 * 8,
    `Daily replenishment must refill active buckets (got ${JSON.stringify(replenishRes)})`
  );
  assert(DAILY_REPLENISH_CRON === "15 2 * * *", "DAILY_REPLENISH_CRON must match wrangler.jsonc");

  // 6. Worker HTTP API graceful degradation when unconfigured
  const unconfRes = await workerHandler.fetch(new Request("https://amli.example/api/push/config"), {});
  const unconfJson = await unconfRes.json();
  assert(unconfRes.status === 200 && unconfJson.configured === false && unconfJson.vapidPublicKey === null, "Unconfigured /api/push/config must degrade gracefully");

  const unconfSubRes = await workerHandler.fetch(
    new Request("https://amli.example/api/push/subscribe", { method: "POST", body: "{}" }),
    {}
  );
  assert(unconfSubRes.status === 503, "Unconfigured /api/push/subscribe must return 503 cleanly");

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
    title: "مفاتيح الجنان — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (05:05 م)",
    tag: "2026-12-25-maghrib",
    stationId: "maghrib",
    stationName: "صلاة المغرب",
    url: "/?playAdhan=maghrib"
  });
  assert(shownNotifs.length === 1 && shownNotifs[0].opts.tag === "2026-12-25-maghrib", "SW push handler must show notification for incoming push");

  // Duplicate tag must be suppressed
  await dispatchPush({
    title: "مفاتيح الجنان — صلاة المغرب",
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
    title: "مفاتيح الجنان — صلاة الصبح",
    body: "حان الآن وقت صلاة الصبح (05:30 ص)",
    tag: "2026-12-25-subh",
    stationId: "subh",
    stationName: "صلاة الصبح"
  });
  assert(shownNotifs.length === 1, "SW push handler must respect excusedPauseActive for obligatory prayers");

  // TEMPORARY: Test push (stationId === "test") must display cleanly even during excusedPauseActive
  await dispatchPush(testPushData);
  assert(
    shownNotifs.length === 2 &&
      shownNotifs[1].title === "مفاتيح الجنان — اختبار الإشعارات" &&
      shownNotifs[1].opts.tag === TEMP_TEST_PUSH_TAG &&
      shownNotifs[1].opts.data.url === "/",
    `SW push handler must display temporary test push cleanly (got ${JSON.stringify(shownNotifs[1])})`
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

  return {
    name: "web-push",
    ok: errors.length === 0,
    errors,
    summary: `Multi-city precompute (${baghdadPre.rows.length} rows), RS256 JWT + OAuth2 cache, 2nd-level Cron precision (0 duplicates), D1 replenish, Worker API & SW push/dedup/excused verified`
  };
}

runCli(import.meta.url, validateWebPush, { exitOnPass: true });
