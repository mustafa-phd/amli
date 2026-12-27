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
  DAILY_REPLENISH_CRON,
  PRECOMPUTE_HORIZON_DAYS,
  DAILY_PUSH_STATION_COUNT,
  buildBucketScheduleStatements,
  computeBucketId,
  computeIncrementalStartDayOffset,
  createSubrequestBudget,
  defaultFetch,
  dispatchDueSchedules,
  executeD1Batches,
  getFcmAccessToken,
  hasUpcomingHijriOccasionInHorizon,
  isValidFcmTopic,
  normalizeBucketInput,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  parseServiceAccount,
  persistBucketSchedules,
  registerWebPushForFcmToken,
  replenishAndCleanupSchedules,
  resolveSubscribedTopics,
  signBucketProof,
  updateFcmTopicSubscriptions,
  verifyBucketProof,
  withD1SchemaRecovery
} from "./core.js";

const IMMEDIATE_SUBSCRIBE_HORIZON_DAYS = 2; // dayOffset -1..1 (3 civil days) written synchronously when ctx.waitUntil is available
const DEFERRED_SUBSCRIBE_TAIL_DAYS = 7; // bounded tail chunk (7 additional days) so subscribe + waitUntil stay under 10ms CPU; daily replenish extends to 21d
const SUBSCRIBE_MIN_HORIZON_DAYS = 5; // warm subscribes skip precompute when bucket already covers >= 5 days; daily replenish extends to 21d
const SUBSCRIBE_DAILY_WINDOW_SEC = 48 * 3600; // 48-hour window covers all 8 daily stations across any timezone and DST boundary

function settleAsync(fn) {
  return Promise.resolve().then(fn).then(
    value => ({ ok: true, value }),
    error => ({ ok: false, error })
  );
}

function jsonResponse(body, status = 200, extraHeaders = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(extraHeaders || {})
    }
  });
}

function getPushConfig(env) {
  const serviceAccount = parseServiceAccount(env?.FIREBASE_SERVICE_ACCOUNT_JSON);
  const vapidPublicKey = typeof env?.VAPID_PUBLIC_KEY === "string" ? env.VAPID_PUBLIC_KEY.trim() : "";
  const webApiKey = typeof env?.FIREBASE_WEB_API_KEY === "string" ? env.FIREBASE_WEB_API_KEY.trim() : "";
  const appId = typeof env?.FIREBASE_APP_ID === "string" ? env.FIREBASE_APP_ID.trim() : "";
  if (
    !serviceAccount ||
    !env?.DB ||
    vapidPublicKey.length <= 20 ||
    webApiKey.length <= 5 ||
    appId.length <= 5
  ) {
    return null;
  }
  return {
    db: env.DB,
    serviceAccount,
    vapidPublicKey,
    webApiKey,
    appId
  };
}

async function readJsonBody(request) {
  try {
    return { ok: true, body: await request.json() };
  } catch {
    return { ok: false, response: jsonResponse({ ok: false, error: "Invalid JSON body" }, 400) };
  }
}

function buildDecrementBucketSubscribersStatement(db, bucketId, nowSec) {
  return db.prepare(
    `UPDATE push_buckets SET subscriber_count = MAX(0, subscriber_count - 1), updated_at_utc = ? WHERE bucket_id = ?`
  ).bind(nowSec, bucketId);
}

function buildDeleteEmptyBucketPendingSchedulesStatement(db, bucketId, nowSec) {
  return db.prepare(
    `DELETE FROM push_schedules WHERE bucket_id = ? AND +status = 'pending' AND fire_at_utc >= ? AND EXISTS (SELECT 1 FROM push_buckets WHERE bucket_id = ? AND subscriber_count <= 0)`
  ).bind(bucketId, nowSec, bucketId);
}

async function syncFcmTopicsResult({
  fcmToken,
  addTopics,
  removeTopics,
  previousTopics = [],
  getAccessToken,
  fetchImpl,
  budget = null
}) {
  try {
    const accessToken = await getAccessToken();
    const outcome = await updateFcmTopicSubscriptions({
      fcmToken,
      addTopics,
      removeTopics,
      accessToken,
      fetchImpl,
      budget
    });
    const appliedSet = new Set(previousTopics);
    for (const t of outcome.removedTopics) appliedSet.delete(t);
    for (const t of outcome.addedTopics) appliedSet.add(t);
    const appliedTopics = Array.from(appliedSet);
    const hasFailures = outcome.failedAdds.length > 0 || outcome.failedRemoves.length > 0;
    if (!hasFailures) {
      return {
        ok: true,
        tokenInvalid: false,
        appliedTopics,
        failedAdds: [],
        failedRemoves: []
      };
    }
    const firstFailure = outcome.failedAdds[0] || outcome.failedRemoves[0];
    return {
      ok: false,
      error: new Error(firstFailure?.error || "Partial FCM topic sync failure"),
      tokenInvalid: Boolean(outcome.tokenInvalid),
      appliedTopics,
      failedAdds: outcome.failedAdds,
      failedRemoves: outcome.failedRemoves
    };
  } catch (err) {
    const tokenInvalid = Boolean(err?.isInvalidToken);
    const errMsg = err?.message || "Unknown error";
    return {
      ok: false,
      error: err,
      tokenInvalid,
      appliedTopics: [...previousTopics],
      failedAdds: addTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid })),
      failedRemoves: removeTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid }))
    };
  }
}

/**
 * Syncs warm FCM topic mutations with a single-topic probe before fanning out
 * whenever `addTopics.length + removeTopics.length > 1`. If the probe detects an
 * invalid/unregistered FCM token, remaining stale-token IID calls are skipped
 * so re-registration and full topic sync fit within the 45-subrequest ceiling.
 */
async function syncWarmFcmTopicsWithProbe({
  fcmToken,
  addTopics,
  removeTopics,
  previousTopics,
  getAccessToken,
  fetchImpl,
  budget
}) {
  if (addTopics.length + removeTopics.length <= 1) {
    return syncFcmTopicsResult({
      fcmToken,
      addTopics,
      removeTopics,
      previousTopics,
      getAccessToken,
      fetchImpl,
      budget
    });
  }

  let accessToken;
  try {
    accessToken = await getAccessToken();
  } catch (err) {
    const tokenInvalid = Boolean(err?.isInvalidToken);
    const errMsg = err?.message || "Unknown error";
    return {
      ok: false,
      error: err,
      tokenInvalid,
      appliedTopics: [...previousTopics],
      failedAdds: addTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid })),
      failedRemoves: removeTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid }))
    };
  }

  const probeAdd = addTopics.length > 0 ? [addTopics[0]] : [];
  const probeRemove = addTopics.length > 0 ? [] : [removeTopics[0]];
  const restAdd = addTopics.length > 0 ? addTopics.slice(1) : [];
  const restRemove = addTopics.length > 0 ? removeTopics : removeTopics.slice(1);

  const probeSync = await syncFcmTopicsResult({
    fcmToken,
    addTopics: probeAdd,
    removeTopics: probeRemove,
    previousTopics,
    getAccessToken: () => accessToken,
    fetchImpl,
    budget
  });

  if (probeSync.tokenInvalid) {
    return probeSync;
  }

  const restSync = await syncFcmTopicsResult({
    fcmToken,
    addTopics: restAdd,
    removeTopics: restRemove,
    previousTopics: probeSync.appliedTopics,
    getAccessToken: () => accessToken,
    fetchImpl,
    budget
  });

  const failedAdds = [...probeSync.failedAdds, ...restSync.failedAdds];
  const failedRemoves = [...probeSync.failedRemoves, ...restSync.failedRemoves];
  const tokenInvalid = Boolean(probeSync.tokenInvalid || restSync.tokenInvalid);
  const ok = failedAdds.length === 0 && failedRemoves.length === 0;
  return {
    ok,
    ...(ok ? {} : { error: probeSync.error || restSync.error }),
    tokenInvalid,
    appliedTopics: restSync.appliedTopics,
    failedAdds,
    failedRemoves
  };
}

function buildTopicSyncErrorResponse(topicSync, { fcmToken, bucketId, status }) {
  return jsonResponse(
    {
      ok: false,
      ...(topicSync.tokenInvalid ? { tokenInvalid: true } : {}),
      fcmToken,
      bucketId,
      appliedTopics: topicSync.appliedTopics,
      failedAdds: topicSync.failedAdds,
      failedRemoves: topicSync.failedRemoves,
      error: `FCM topic sync failed: ${topicSync.error?.message || "Unknown error"}`
    },
    status
  );
}

async function syncTopicsOrError({
  fcmToken,
  bucketId,
  addTopics,
  removeTopics,
  previousTopics,
  getAccessToken,
  fetchImpl,
  budget,
  useProbe = false,
  allow410 = false
}) {
  const syncFn = useProbe ? syncWarmFcmTopicsWithProbe : syncFcmTopicsResult;
  const topicSync = await syncFn({
    fcmToken,
    addTopics,
    removeTopics,
    previousTopics,
    getAccessToken,
    fetchImpl,
    budget
  });
  if (topicSync.ok) {
    return { ok: true, topicSync };
  }
  return {
    ok: false,
    topicSync,
    response: buildTopicSyncErrorResponse(topicSync, {
      fcmToken,
      bucketId,
      status: allow410 && topicSync.tokenInvalid ? 410 : 502
    })
  };
}

async function handlePushConfig(env) {
  const cfg = getPushConfig(env);
  return jsonResponse(
    {
      configured: Boolean(cfg),
      vapidPublicKey: cfg ? cfg.vapidPublicKey : null
    },
    200,
    {
      "cache-control": cfg
        ? "public, max-age=3600, stale-while-revalidate=86400"
        : "public, max-age=300"
    }
  );
}

async function handlePushSubscribe(request, env, {
  ctx = null,
  now = new Date(),
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto
} = {}) {
  const cfg = getPushConfig(env);
  if (!cfg) {
    return jsonResponse({ ok: false, configured: false, error: "Push backend not configured" }, 503);
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  let bucketInput;
  try {
    bucketInput = normalizeBucketInput({
      coords: body?.coords,
      timezone: body?.timezone,
      calcSettings: body?.calcSettings,
      cityLabel: body?.cityLabel,
      hijriOffset: body?.hijriOffset,
      showAsrFadila: body?.showAsrFadila === true,
      showIshaOpt: body?.showIshaOpt === true
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || "Invalid location payload" }, 400);
  }

  let bucketId;
  let topics;
  let preAlertMinutes;
  const excusedMuted = body?.excusedMuted === true;
  const fastRecommended = Boolean(body?.fastRecommended ?? body?.timerFilters?.fastRecommended);
  try {
    bucketId = await computeBucketId(bucketInput, cryptoImpl);
    ({ topics, preAlertMinutes } = resolveSubscribedTopics(bucketId, body?.alertPrefs, { excusedMuted, fastRecommended }));
  } catch (err) {
    return jsonResponse({ ok: false, error: `Bucket resolution failed: ${err?.message || "Unknown error"}` }, 500);
  }

  const forceReregister = body?.forceReregister === true;
  const incomingFcmToken = typeof body?.fcmToken === "string" && body.fcmToken.trim() ? body.fcmToken.trim() : "";
  let fcmToken = forceReregister ? "" : incomingFcmToken;
  if (!fcmToken && !body?.subscription?.endpoint) {
    return jsonResponse({ ok: false, error: "Missing PushSubscription or fcmToken" }, 400);
  }

  const prevTopics = Array.isArray(body?.previousTopics)
    ? body.previousTopics.filter(isValidFcmTopic)
    : [];
  const nextTopicSet = new Set(topics);
  const prevTopicSet = new Set(prevTopics);
  const isFreshToken = !fcmToken;
  const forceTopicSync = body?.forceTopicSync === true;
  const addTopics = (isFreshToken || forceTopicSync)
    ? [...topics]
    : topics.filter(t => !prevTopicSet.has(t));
  const removeTopics = isFreshToken
    ? []
    : prevTopics.filter(t => !nextTopicSet.has(t));
  const needsTopicSync = addTopics.length > 0 || removeTopics.length > 0;

  const budget = createSubrequestBudget();
  const budgetedFetch = budget.wrapFetch(fetchImpl);

  const db = cfg.db;
  const nowSec = Math.floor(now.getTime() / 1000);
  const dailyWindowEndSec = nowSec + SUBSCRIBE_DAILY_WINDOW_SEC;
  const existingBucketPromise = settleAsync(() =>
    withD1SchemaRecovery(db, () =>
      db.prepare(
        `SELECT bucket_id, pre_offsets_json, schedule_through_utc, (SELECT COUNT(DISTINCT station_id) FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND fire_at_utc < ? AND station_id NOT LIKE 'hijri_occ_%' AND station_id NOT LIKE 'deeds_slot_%') AS scheduled_station_count, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND station_id LIKE 'hijri_occ_%') AS scheduled_hijri_count, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND station_id LIKE 'deeds_slot_%') AS scheduled_deeds_count FROM push_buckets WHERE bucket_id = ?`
      ).bind(nowSec, dailyWindowEndSec, nowSec, nowSec, bucketId).first()
    )
  );

  const registerSubscription = () =>
    settleAsync(() =>
      registerWebPushForFcmToken({
        subscription: body.subscription,
        projectId: cfg.serviceAccount.projectId,
        webApiKey: cfg.webApiKey,
        appId: cfg.appId,
        vapidPublicKey: cfg.vapidPublicKey,
        fetchImpl: budgetedFetch,
        cryptoImpl
      })
    );

  const getBudgetedAccessToken = () => getFcmAccessToken(cfg.serviceAccount, { fetchImpl: budgetedFetch, cryptoImpl });

  let existingRes;
  if (isFreshToken) {
    // Cold Wave 1: overlap Firebase registration, OAuth2 access token, and read-only D1 bucket lookup.
    const [regRes, tokenRes, bucketRes] = await Promise.all([
      registerSubscription(),
      needsTopicSync
        ? settleAsync(getBudgetedAccessToken)
        : Promise.resolve({ ok: true, value: null }),
      existingBucketPromise
    ]);

    if (!regRes.ok) {
      return jsonResponse({ ok: false, error: `FCM registration failed: ${regRes.error.message}` }, 502);
    }
    fcmToken = regRes.value;

    if (needsTopicSync) {
      const syncOutcome = await syncTopicsOrError({
        fcmToken,
        bucketId,
        addTopics,
        removeTopics,
        previousTopics: [],
        getAccessToken: () => {
          if (!tokenRes.ok) throw tokenRes.error;
          return tokenRes.value;
        },
        fetchImpl: budgetedFetch,
        budget
      });
      if (!syncOutcome.ok) return syncOutcome.response;
    }
    existingRes = bucketRes;
  } else {
    // Warm Wave 1: overlap single-topic probed FCM topic sync (and OAuth2 if cold) with read-only D1 bucket lookup.
    const [syncOutcome, bucketRes] = await Promise.all([
      needsTopicSync
        ? syncTopicsOrError({
            fcmToken,
            bucketId,
            addTopics,
            removeTopics,
            previousTopics: prevTopics,
            getAccessToken: getBudgetedAccessToken,
            fetchImpl: budgetedFetch,
            budget,
            useProbe: true,
            allow410: true
          })
        : Promise.resolve({ ok: true }),
      existingBucketPromise
    ]);

    if (!syncOutcome.ok) {
      if (syncOutcome.topicSync.tokenInvalid && body?.subscription?.endpoint) {
        const reRegRes = await registerSubscription();
        if (!reRegRes.ok) {
          return jsonResponse({ ok: false, error: `FCM re-registration failed: ${reRegRes.error.message}` }, 502);
        }
        fcmToken = reRegRes.value;
        if (topics.length > 0) {
          const retryOutcome = await syncTopicsOrError({
            fcmToken,
            bucketId,
            addTopics: [...topics],
            removeTopics: [],
            previousTopics: [],
            getAccessToken: getBudgetedAccessToken,
            fetchImpl: budgetedFetch,
            budget
          });
          if (!retryOutcome.ok) return retryOutcome.response;
        }
      } else {
        return syncOutcome.response;
      }
    }
    existingRes = bucketRes;
  }

  const prevBucketId = typeof body?.previousBucketId === "string" ? body.previousBucketId.trim() : "";
  const prevBucketProof = typeof body?.previousBucketProof === "string" ? body.previousBucketProof.trim() : "";
  const hasVerifiedPrevBucket = Boolean(
    prevBucketId &&
    prevBucketId !== bucketId &&
    incomingFcmToken &&
    prevBucketProof &&
    await verifyBucketProof(cfg.serviceAccount.privateKey, prevBucketId, incomingFcmToken, prevBucketProof, cryptoImpl)
  );
  const hasWaitUntil = Boolean(ctx && typeof ctx.waitUntil === "function");

  let precomputedRows = 0;
  let deferredTailStartOffset = null;
  let mergedOffsets = [];
  let precomputeModulePromise = null;
  const loadPrecompute = () => precomputeModulePromise || (precomputeModulePromise = import("./precompute.js"));
  const computeBucketWindow = async (startDayOffset, horizonDays) => {
    const { precomputeBucketSchedules } = await loadPrecompute();
    return precomputeBucketSchedules({
      bucketId,
      lat: bucketInput.lat,
      lng: bucketInput.lng,
      timezone: bucketInput.timezone,
      calcSettings: bucketInput.calcSettings,
      hijriOffset: bucketInput.hijriOffset,
      showAsrFadila: bucketInput.showAsrFadila,
      showIshaOpt: bucketInput.showIshaOpt,
      preOffsets: mergedOffsets,
      startDate: now,
      startDayOffset,
      horizonDays
    });
  };
  try {
    if (!existingRes.ok) {
      throw existingRes.error;
    }
    const existing = existingRes.value;

    const existingOffsets = existing ? parsePreOffsetsJson(existing.pre_offsets_json) : [];
    mergedOffsets = normalizePreOffsetsList([
      ...existingOffsets,
      ...(preAlertMinutes > 0 ? [preAlertMinutes] : [])
    ]);
    const offsetsChanged = mergedOffsets.length !== existingOffsets.length;
    const missingDailyStations = Boolean(
      existing && (Number(existing.scheduled_station_count) || 0) < DAILY_PUSH_STATION_COUNT
    );
    const missingDeedSlots = Boolean(
      existing && (Number(existing.scheduled_deeds_count) || 0) === 0
    );
    const coveredHorizonDays = existing
      ? Math.min(PRECOMPUTE_HORIZON_DAYS, computeIncrementalStartDayOffset(existing.schedule_through_utc, now, bucketInput.timezone))
      : 0;
    const missingHijriOccasions = Boolean(
      existing &&
      (Number(existing.scheduled_hijri_count) || 0) === 0 &&
      coveredHorizonDays > 0 &&
      hasUpcomingHijriOccasionInHorizon(now, bucketInput.timezone, coveredHorizonDays, bucketInput.hijriOffset)
    );
    const missingStations = missingDailyStations || missingDeedSlots || missingHijriOccasions;
    const subscribeThresholdIso = new Date(now.getTime() + SUBSCRIBE_MIN_HORIZON_DAYS * 86_400_000).toISOString().slice(0, 10);
    const needsPrecompute = !existing || offsetsChanged || missingStations || !existing.schedule_through_utc || existing.schedule_through_utc < subscribeThresholdIso;

    const stmts = [];
    const increment = prevBucketId === bucketId ? 0 : 1;
    const persistedCalcSettings = (bucketInput.showAsrFadila || bucketInput.showIshaOpt)
      ? {
          ...bucketInput.calcSettings,
          ...(bucketInput.showAsrFadila ? { showAsrFadila: true } : {}),
          ...(bucketInput.showIshaOpt ? { showIshaOpt: true } : {})
        }
      : bucketInput.calcSettings;
    stmts.push(
      db.prepare(`
        INSERT INTO push_buckets (
          bucket_id, lat, lng, timezone, city_label, calc_settings_json,
          pre_offsets_json, subscriber_count, schedule_through_utc,
          created_at_utc, updated_at_utc, last_active_utc, hijri_offset
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?, ?)
        ON CONFLICT(bucket_id) DO UPDATE SET
          city_label = CASE WHEN excluded.city_label != '' THEN excluded.city_label ELSE push_buckets.city_label END,
          pre_offsets_json = COALESCE(
            (
              SELECT json_group_array(v)
              FROM (
                SELECT CAST(value AS INTEGER) AS v FROM json_each(push_buckets.pre_offsets_json)
                UNION
                SELECT CAST(value AS INTEGER) AS v FROM json_each(excluded.pre_offsets_json)
                ORDER BY v ASC
              )
            ),
            excluded.pre_offsets_json
          ),
          subscriber_count = MAX(1, push_buckets.subscriber_count + ?),
          updated_at_utc = excluded.updated_at_utc,
          last_active_utc = excluded.last_active_utc,
          hijri_offset = excluded.hijri_offset
      `).bind(
        bucketId,
        bucketInput.lat,
        bucketInput.lng,
        bucketInput.timezone,
        bucketInput.cityLabel,
        JSON.stringify(persistedCalcSettings),
        JSON.stringify(mergedOffsets),
        nowSec,
        nowSec,
        nowSec,
        bucketInput.hijriOffset,
        increment
      )
    );

    if (hasVerifiedPrevBucket) {
      stmts.push(
        buildDecrementBucketSubscribersStatement(db, prevBucketId, nowSec),
        buildDeleteEmptyBucketPendingSchedulesStatement(db, prevBucketId, nowSec)
      );
    }

    if (needsPrecompute && topics.length > 0) {
      const startDayOffset = (!existing || offsetsChanged || missingStations)
        ? 0
        : computeIncrementalStartDayOffset(existing.schedule_through_utc, now, bucketInput.timezone);

      if (startDayOffset < PRECOMPUTE_HORIZON_DAYS) {
        const horizonDays = hasWaitUntil ? IMMEDIATE_SUBSCRIBE_HORIZON_DAYS : PRECOMPUTE_HORIZON_DAYS;
        if (startDayOffset < horizonDays) {
          const computed = await computeBucketWindow(startDayOffset, horizonDays);
          stmts.push(
            ...buildBucketScheduleStatements(db, bucketId, computed.rows, computed.scheduleThroughUtc, nowSec)
          );
          precomputedRows = computed.rows.length;
        }
        if (hasWaitUntil) {
          deferredTailStartOffset = Math.max(startDayOffset, IMMEDIATE_SUBSCRIBE_HORIZON_DAYS);
        }
      }
    }

    await executeD1Batches(db, stmts);
  } catch (err) {
    console.error("[amli-worker] push subscribe persistence failed:", err);
    return jsonResponse({ ok: false, error: `Schedule persistence failed: ${err?.message || "Unknown error"}` }, 500);
  }

  if (hasWaitUntil && deferredTailStartOffset !== null && deferredTailStartOffset < PRECOMPUTE_HORIZON_DAYS) {
    const tailHorizonDays = Math.min(PRECOMPUTE_HORIZON_DAYS, deferredTailStartOffset + DEFERRED_SUBSCRIBE_TAIL_DAYS);
    ctx.waitUntil(
      Promise.resolve()
        .then(() => computeBucketWindow(deferredTailStartOffset, tailHorizonDays))
        .then(({ rows, scheduleThroughUtc }) =>
          persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec)
        )
        .catch(err => {
          console.error("[amli-worker] deferred tail schedule persistence failed:", err);
        })
    );
  }

  const bucketProof = await signBucketProof(cfg.serviceAccount.privateKey, bucketId, fcmToken, cryptoImpl);

  return jsonResponse({
    ok: true,
    bucketId,
    bucketProof,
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
  const cfg = getPushConfig(env);
  if (!cfg) {
    return jsonResponse({ ok: true, configured: false });
  }

  const parsedBody = await readJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;
  const body = parsedBody.body;

  const fcmToken = typeof body?.fcmToken === "string" ? body.fcmToken.trim() : "";
  const topics = Array.isArray(body?.topics) ? body.topics.filter(isValidFcmTopic) : [];
  const bucketId = typeof body?.bucketId === "string" ? body.bucketId.trim() : "";

  if (fcmToken && topics.length > 0) {
    try {
      const budget = createSubrequestBudget();
      const budgetedFetch = budget.wrapFetch(fetchImpl);
      const accessToken = await getFcmAccessToken(cfg.serviceAccount, { fetchImpl: budgetedFetch, cryptoImpl });
      await updateFcmTopicSubscriptions({
        fcmToken,
        addTopics: [],
        removeTopics: topics,
        accessToken,
        fetchImpl: budgetedFetch,
        budget
      });
    } catch {
      // Best-effort topic removal on opt-out.
    }
  }

  if (bucketId) {
    try {
      const nowSec = Math.floor(now.getTime() / 1000);
      await withD1SchemaRecovery(cfg.db, () =>
        buildDecrementBucketSubscribersStatement(cfg.db, bucketId, nowSec).run()
      );
    } catch (err) {
      console.error("[amli-worker] push unsubscribe D1 update failed:", err);
      return jsonResponse({ ok: false, error: `Unsubscribe persistence failed: ${err?.message || "Unknown error"}` }, 500);
    }
  }

  return jsonResponse({ ok: true });
}

const workerHandler = {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/push/config") {
        if (request.method !== "GET") return jsonResponse({ error: "Method not allowed" }, 405);
        return await handlePushConfig(env);
      }
      if (url.pathname === "/api/push/subscribe") {
        if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
        return await handlePushSubscribe(request, env, { ctx, ...(ctx?.now ? { now: ctx.now } : {}) });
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

export default workerHandler;
