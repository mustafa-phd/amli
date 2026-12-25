/**
 * Cloudflare Worker entrypoint for amli background Adhan Web Push notifications.
 *
 * Static assets (`index.html`, CSS, JS, JSON, fonts, icons, audio) are served directly
 * by Cloudflare Static Assets with ZERO Worker invocations via
 * `assets.run_worker_first: ["/api/push/*"]` in `wrangler.jsonc`.
 *
 * Worker HTTP routes:
 * - GET  /api/push/config       -> Public VAPID key & backend readiness status
 * - POST /api/push/subscribe    -> Register Web Push subscription, sync FCM topics, seed D1 schedule
 * - POST /api/push/unsubscribe  -> Remove FCM topic subscriptions & decrement bucket counter
 *
 * Worker Cron triggers:
 * - `* * * * *`  -> Fast indexed D1 lookup + second-level precision FCM topic dispatch
 * - `15 2 * * *` -> Daily 21-day schedule replenishment & expired row cleanup
 */
import {
  getFcmAccessToken,
  isValidFcmTopic,
  parseServiceAccount,
  registerWebPushForFcmToken,
  updateFcmTopicSubscriptions
} from "./fcm.js";
import {
  PRECOMPUTE_HORIZON_DAYS,
  REPLENISH_THRESHOLD_DAYS,
  computeBucketId,
  formatUtcIsoDate,
  normalizeBucketInput,
  normalizePreOffsetsList,
  precomputeBucketSchedules,
  resolveSubscribedTopics
} from "./schedule.js";
import {
  dispatchDueSchedules,
  persistBucketSchedules,
  replenishAndCleanupSchedules
} from "./scheduler.js";

const DAILY_REPLENISH_CRON = "15 2 * * *";
const defaultFetch = (...args) => globalThis.fetch(...args);

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}

function isPushBackendConfigured(env) {
  const sa = parseServiceAccount(env?.FIREBASE_SERVICE_ACCOUNT_JSON);
  return Boolean(
    sa &&
    env?.DB &&
    typeof env?.VAPID_PUBLIC_KEY === "string" &&
    env.VAPID_PUBLIC_KEY.trim().length > 20 &&
    typeof env?.FIREBASE_WEB_API_KEY === "string" &&
    env.FIREBASE_WEB_API_KEY.trim().length > 5 &&
    typeof env?.FIREBASE_APP_ID === "string" &&
    env.FIREBASE_APP_ID.trim().length > 5
  );
}

async function handlePushConfig(env) {
  const configured = isPushBackendConfigured(env);
  return jsonResponse({
    configured,
    vapidPublicKey: configured ? env.VAPID_PUBLIC_KEY.trim() : null
  });
}

async function handlePushSubscribe(request, env, {
  now = new Date(),
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto
} = {}) {
  if (!isPushBackendConfigured(env)) {
    return jsonResponse({ ok: false, configured: false, error: "Push backend not configured" }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  let bucketInput;
  try {
    bucketInput = normalizeBucketInput({
      coords: body?.coords,
      timezone: body?.timezone,
      calcSettings: body?.calcSettings,
      cityLabel: body?.cityLabel
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || "Invalid location payload" }, 400);
  }

  const serviceAccount = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  let bucketId;
  let topics;
  let preAlertMinutes;
  try {
    bucketId = await computeBucketId(bucketInput, cryptoImpl);
    ({ topics, preAlertMinutes } = resolveSubscribedTopics(bucketId, body?.alertPrefs));
  } catch (err) {
    return jsonResponse({ ok: false, error: `Bucket resolution failed: ${err?.message || "Unknown error"}` }, 500);
  }

  let fcmToken = typeof body?.fcmToken === "string" && body.fcmToken.trim() ? body.fcmToken.trim() : "";
  if (!fcmToken) {
    if (!body?.subscription?.endpoint) {
      return jsonResponse({ ok: false, error: "Missing PushSubscription or fcmToken" }, 400);
    }
    try {
      fcmToken = await registerWebPushForFcmToken({
        subscription: body.subscription,
        projectId: serviceAccount.projectId,
        webApiKey: env.FIREBASE_WEB_API_KEY.trim(),
        appId: env.FIREBASE_APP_ID.trim(),
        vapidPublicKey: env.VAPID_PUBLIC_KEY.trim(),
        fetchImpl,
        cryptoImpl
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: `FCM registration failed: ${err.message}` }, 502);
    }
  }

  const prevTopics = Array.isArray(body?.previousTopics)
    ? body.previousTopics.filter(isValidFcmTopic)
    : [];
  const nextTopicSet = new Set(topics);
  const prevTopicSet = new Set(prevTopics);
  const addTopics = topics.filter(t => !prevTopicSet.has(t));
  const removeTopics = prevTopics.filter(t => !nextTopicSet.has(t));

  if (addTopics.length > 0 || removeTopics.length > 0) {
    try {
      const accessToken = await getFcmAccessToken(serviceAccount, { fetchImpl, cryptoImpl });
      await updateFcmTopicSubscriptions({
        fcmToken,
        addTopics,
        removeTopics,
        accessToken,
        fetchImpl
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: `FCM topic sync failed: ${err.message}` }, 502);
    }
  }

  const db = env.DB;
  const nowSec = Math.floor(now.getTime() / 1000);
  const prevBucketId = typeof body?.previousBucketId === "string" ? body.previousBucketId.trim() : "";

  let precomputedRows = 0;
  try {
    if (prevBucketId && prevBucketId !== bucketId) {
      await db.prepare(
        `UPDATE push_buckets SET subscriber_count = MAX(0, subscriber_count - 1), updated_at_utc = ? WHERE bucket_id = ?`
      ).bind(nowSec, prevBucketId).run();
    }

    const existing = await db.prepare(
      `SELECT bucket_id, pre_offsets_json, schedule_through_utc FROM push_buckets WHERE bucket_id = ?`
    ).bind(bucketId).first();

    const existingOffsets = existing
      ? (() => { try { return normalizePreOffsetsList(JSON.parse(existing.pre_offsets_json || "[]")); } catch { return []; } })()
      : [];
    const mergedOffsets = normalizePreOffsetsList([
      ...existingOffsets,
      ...(preAlertMinutes > 0 ? [preAlertMinutes] : [])
    ]);
    const offsetsChanged = mergedOffsets.length !== existingOffsets.length;
    const thresholdIso = formatUtcIsoDate(new Date(now.getTime() + REPLENISH_THRESHOLD_DAYS * 86_400_000));
    const needsPrecompute = !existing || offsetsChanged || !existing.schedule_through_utc || existing.schedule_through_utc < thresholdIso;

    if (!existing) {
      await db.prepare(`
        INSERT INTO push_buckets (
          bucket_id, lat, lng, timezone, city_label, calc_settings_json,
          pre_offsets_json, subscriber_count, schedule_through_utc,
          created_at_utc, updated_at_utc, last_active_utc
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?)
      `).bind(
        bucketId,
        bucketInput.lat,
        bucketInput.lng,
        bucketInput.timezone,
        bucketInput.cityLabel,
        JSON.stringify(bucketInput.calcSettings),
        JSON.stringify(mergedOffsets),
        nowSec,
        nowSec,
        nowSec
      ).run();
    } else {
      const increment = prevBucketId === bucketId ? 0 : 1;
      await db.prepare(`
        UPDATE push_buckets
        SET city_label = CASE WHEN ? != '' THEN ? ELSE city_label END,
            pre_offsets_json = ?,
            subscriber_count = subscriber_count + ?,
            updated_at_utc = ?,
            last_active_utc = ?
        WHERE bucket_id = ?
      `).bind(
        bucketInput.cityLabel,
        bucketInput.cityLabel,
        JSON.stringify(mergedOffsets),
        increment,
        nowSec,
        nowSec,
        bucketId
      ).run();
    }

    if (needsPrecompute && topics.length > 0) {
      const { rows, scheduleThroughUtc } = precomputeBucketSchedules({
        bucketId,
        lat: bucketInput.lat,
        lng: bucketInput.lng,
        timezone: bucketInput.timezone,
        calcSettings: bucketInput.calcSettings,
        preOffsets: mergedOffsets,
        startDate: now,
        horizonDays: PRECOMPUTE_HORIZON_DAYS
      });
      precomputedRows = await persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec);
    }
  } catch (err) {
    console.error("[amli-worker] push subscribe persistence failed:", err);
    return jsonResponse({ ok: false, error: `Schedule persistence failed: ${err?.message || "Unknown error"}` }, 500);
  }

  return jsonResponse({
    ok: true,
    bucketId,
    fcmToken,
    topics,
    precomputedRows
  });
}

async function handlePushUnsubscribe(request, env, {
  now = new Date(),
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto
} = {}) {
  if (!isPushBackendConfigured(env)) {
    return jsonResponse({ ok: true, configured: false });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "Invalid JSON body" }, 400);
  }

  const fcmToken = typeof body?.fcmToken === "string" ? body.fcmToken.trim() : "";
  const topics = Array.isArray(body?.topics) ? body.topics.filter(isValidFcmTopic) : [];
  const bucketId = typeof body?.bucketId === "string" ? body.bucketId.trim() : "";

  if (fcmToken && topics.length > 0) {
    try {
      const serviceAccount = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON);
      const accessToken = await getFcmAccessToken(serviceAccount, { fetchImpl, cryptoImpl });
      await updateFcmTopicSubscriptions({
        fcmToken,
        addTopics: [],
        removeTopics: topics,
        accessToken,
        fetchImpl
      });
    } catch {
      // Best-effort topic removal on opt-out.
    }
  }

  if (bucketId && env.DB) {
    try {
      const nowSec = Math.floor(now.getTime() / 1000);
      await env.DB.prepare(
        `UPDATE push_buckets SET subscriber_count = MAX(0, subscriber_count - 1), updated_at_utc = ? WHERE bucket_id = ?`
      ).bind(nowSec, bucketId).run();
    } catch (err) {
      console.error("[amli-worker] push unsubscribe D1 update failed:", err);
      return jsonResponse({ ok: false, error: `Unsubscribe persistence failed: ${err?.message || "Unknown error"}` }, 500);
    }
  }

  return jsonResponse({ ok: true });
}

const workerHandler = {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/push/config") {
        if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
        return await handlePushConfig(env);
      }
      if (url.pathname === "/api/push/subscribe") {
        if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
        return await handlePushSubscribe(request, env);
      }
      if (url.pathname === "/api/push/unsubscribe") {
        if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
        return await handlePushUnsubscribe(request, env);
      }
      if (url.pathname.startsWith("/api/push/")) {
        return jsonResponse({ error: "Not found" }, 404);
      }
      if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
        return await env.ASSETS.fetch(request);
      }
      return new Response("Not Found", { status: 404 });
    } catch (err) {
      console.error("[amli-worker] unhandled fetch error:", err);
      return jsonResponse({ ok: false, error: err?.message || "Internal server error" }, 500);
    }
  },

  async scheduled(controller, env, ctx) {
    const isDailyReplenish = controller?.cron === DAILY_REPLENISH_CRON;
    const task = (async () => {
      try {
        return isDailyReplenish
          ? await replenishAndCleanupSchedules(env, { now: new Date(controller?.scheduledTime || Date.now()) })
          : await dispatchDueSchedules(env, { scheduledTimeMs: controller?.scheduledTime || Date.now() });
      } catch (err) {
        console.error("[amli-worker] scheduled error:", err);
        return { ok: false, error: err?.message || "Scheduled task failed" };
      }
    })();

    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
    }
    return task;
  }
};

export {
  DAILY_REPLENISH_CRON,
  isPushBackendConfigured,
  handlePushConfig,
  handlePushSubscribe,
  handlePushUnsubscribe
};
export default workerHandler;
