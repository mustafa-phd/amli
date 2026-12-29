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
  D1_REPLENISH_BATCH_STMTS,
  MAX_SUBREQUESTS_PER_INVOCATION,
  buildBudgetedBucketScheduleStatements,
  computeBucketId,
  computeIncrementalStartDayOffset,
  createD1QueryBudget,
  createSubrequestBudget,
  defaultFetch,
  dispatchDueSchedules,
  executeD1Batches,
  fetchFcmTokenTopics,
  getFcmAccessToken,
  hashSubscriberToken,
  hasUpcomingHijriOccasionInHorizon,
  normalizeBucketInput,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  parseServiceAccount,
  registerWebPushForFcmToken,
  replenishAndCleanupSchedules,
  resolveStaleDisabledTopics,
  resolveSubscribedTopics,
  signBucketProof,
  sliceTopicBatch,
  uniqueValidTopics,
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

function errorResponse(error, status, extra = null) {
  return jsonResponse({ ok: false, ...(extra || {}), error }, status);
}

function trimStr(value) {
  return typeof value === "string" ? value.trim() : "";
}

function getPushConfig(env) {
  const serviceAccount = parseServiceAccount(env?.FIREBASE_SERVICE_ACCOUNT_JSON);
  const vapidPublicKey = trimStr(env?.VAPID_PUBLIC_KEY);
  const webApiKey = trimStr(env?.FIREBASE_WEB_API_KEY);
  const appId = trimStr(env?.FIREBASE_APP_ID);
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
    return { ok: false, response: errorResponse("Invalid JSON body", 400) };
  }
}

function buildUpsertBucketSubscriberStatement(db, bucketId, subscriberHash, nowSec) {
  return db.prepare(
    `INSERT INTO push_bucket_subscribers (bucket_id, subscriber_hash, updated_at_utc) VALUES (?, ?, ?) ON CONFLICT(bucket_id, subscriber_hash) DO UPDATE SET updated_at_utc = excluded.updated_at_utc`
  ).bind(bucketId, subscriberHash, nowSec);
}

function buildDecrementBucketSubscribersStatement(db, bucketId, subscriberHash, nowSec) {
  return db.prepare(
    `UPDATE push_buckets SET subscriber_count = MAX(0, subscriber_count - 1), updated_at_utc = ? WHERE bucket_id = ? AND EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = push_buckets.bucket_id AND subscriber_hash = ?)`
  ).bind(nowSec, bucketId, subscriberHash);
}

function buildDeleteBucketSubscriberStatement(db, bucketId, subscriberHash) {
  return db.prepare(
    `DELETE FROM push_bucket_subscribers WHERE bucket_id = ? AND subscriber_hash = ?`
  ).bind(bucketId, subscriberHash);
}

function buildDeleteEmptyBucketPendingSchedulesStatement(db, bucketId, nowSec) {
  return db.prepare(
    `DELETE FROM push_schedules WHERE bucket_id = ? AND +status = 'pending' AND fire_at_utc >= ? AND EXISTS (SELECT 1 FROM push_buckets WHERE bucket_id = ? AND subscriber_count <= 0)`
  ).bind(bucketId, nowSec, bucketId);
}

function buildReleaseBucketStatements(db, bucketId, subscriberHash, nowSec) {
  return [
    buildDecrementBucketSubscribersStatement(db, bucketId, subscriberHash, nowSec),
    buildDeleteBucketSubscriberStatement(db, bucketId, subscriberHash),
    buildDeleteEmptyBucketPendingSchedulesStatement(db, bucketId, nowSec)
  ];
}

async function isVerifiedBucketProof(privateKeyPem, bucketId, fcmToken, proof, cryptoImpl = globalThis.crypto) {
  return Boolean(
    bucketId &&
    fcmToken &&
    proof &&
    await verifyBucketProof(privateKeyPem, bucketId, fcmToken, proof, cryptoImpl)
  );
}

function buildTopicSyncResult({
  ok,
  error = null,
  tokenInvalid = false,
  syncComplete = false,
  appliedTopics = [],
  pendingAddTopics = [],
  pendingRemoveTopics = [],
  pendingBestEffortRemoveTopics = [],
  failedAdds = [],
  failedRemoves = []
}) {
  return {
    ok,
    ...(error ? { error } : {}),
    tokenInvalid: Boolean(tokenInvalid),
    syncComplete: Boolean(syncComplete),
    appliedTopics,
    pendingAddTopics,
    pendingRemoveTopics,
    pendingBestEffortRemoveTopics,
    failedAdds,
    failedRemoves
  };
}

/**
 * Syncs FCM topic memberships in bounded chunks within `budget.remaining()` (with an
 * optional single-topic probe on warm paths and single-shot HTTP 401 OAuth2 refresh
 * recovery), returning `{ ok: true, topicSync }` (with `syncComplete`, `pendingAddTopics`,
 * and `pendingRemoveTopics` for resumable continuation) or `{ ok: false, topicSync, response }`.
 */
async function syncTopicsOrError({
  fcmToken,
  bucketId,
  addTopics,
  removeTopics,
  bestEffortRemoveTopics = [],
  previousTopics = [],
  getAccessToken,
  fetchImpl,
  budget = null,
  useProbe = false,
  allow410 = false
}) {
  const buildFailure = (err, baseTopics, failedAddTopics, failedRemoveTopics) => {
    const tokenInvalid = Boolean(err?.isInvalidToken);
    const errMsg = err?.message || "Unknown error";
    return buildTopicSyncResult({
      ok: false,
      error: err,
      tokenInvalid,
      syncComplete: false,
      appliedTopics: [...baseTopics],
      pendingAddTopics: [...failedAddTopics],
      pendingRemoveTopics: [...failedRemoveTopics],
      failedAdds: failedAddTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid })),
      failedRemoves: failedRemoveTopics.map(topic => ({ topic, error: errMsg, isInvalidToken: tokenInvalid }))
    });
  };

  const uniqueAdd = uniqueValidTopics(addTopics);
  const uniqueRemove = uniqueValidTopics(removeTopics);
  const reqRemoveSet = new Set(uniqueRemove);
  const uniqueBestEffort = uniqueValidTopics(bestEffortRemoveTopics).filter(t => !reqRemoveSet.has(t));
  const bestEffortSet = new Set(uniqueBestEffort);
  const allRemoves = [...uniqueRemove, ...uniqueBestEffort];

  let accessToken;
  let tokenRefreshed = false;
  let topicSync = null;
  try {
    accessToken = await getAccessToken();
  } catch (err) {
    topicSync = buildFailure(err, previousTopics, uniqueAdd, uniqueRemove);
  }

  const executeTopicBatch = async (batchAdd, batchRemove, appliedSet) => {
    const outcome = await updateFcmTopicSubscriptions({
      fcmToken,
      addTopics: batchAdd,
      removeTopics: batchRemove,
      accessToken,
      fetchImpl,
      budget
    });
    for (const t of outcome.removedTopics) appliedSet.delete(t);
    for (const t of outcome.addedTopics) appliedSet.add(t);
    return outcome;
  };

  const runBoundedBatch = async (batchAdd, batchRemove, baseTopics, { reserveRefresh = false } = {}) => {
    try {
      const available = budget ? budget.remaining() : Infinity;
      const totalWanted = batchAdd.length + batchRemove.length;
      const refreshReserve = (reserveRefresh && !tokenRefreshed && available !== Infinity && totalWanted > 1 && available > 1)
        ? 1
        : 0;
      const batchCap = available === Infinity ? Infinity : Math.max(0, available - refreshReserve);
      const { addsToRun, pendingAdds, removesToRun, pendingRemoves } = sliceTopicBatch(batchAdd, batchRemove, batchCap);

      const partitionPendingRemoves = list => {
        const required = [];
        const bestEffort = [];
        for (const t of list) {
          if (bestEffortSet.has(t)) bestEffort.push(t);
          else required.push(t);
        }
        return { required, bestEffort };
      };

      if (addsToRun.length === 0 && removesToRun.length === 0) {
        const { required, bestEffort } = partitionPendingRemoves(pendingRemoves);
        return buildTopicSyncResult({
          ok: true,
          syncComplete: pendingAdds.length === 0 && required.length === 0 && bestEffort.length === 0,
          appliedTopics: [...baseTopics],
          pendingAddTopics: pendingAdds,
          pendingRemoveTopics: required,
          pendingBestEffortRemoveTopics: bestEffort
        });
      }

      const appliedSet = new Set(baseTopics);
      const outcome = await executeTopicBatch(addsToRun, removesToRun, appliedSet);

      let failedAdds = outcome.failedAdds;
      let failedRemoves = outcome.failedRemoves;
      let tokenInvalid = Boolean(outcome.tokenInvalid);

      const unauthAdds = failedAdds.filter(f => f.status === 401).map(f => f.topic);
      const unauthRemoves = failedRemoves.filter(f => f.status === 401).map(f => f.topic);

      if ((unauthAdds.length > 0 || unauthRemoves.length > 0) && !tokenRefreshed) {
        tokenRefreshed = true;
        let retryAdds = [];
        let retryRemoves = [];
        let deferAdds = unauthAdds;
        let deferRemoves = unauthRemoves;
        if (!budget || budget.canConsume(1)) {
          accessToken = await getAccessToken({ forceRefresh: true });
          const sliced = sliceTopicBatch(unauthAdds, unauthRemoves, budget ? budget.remaining() : Infinity);
          retryAdds = sliced.addsToRun;
          retryRemoves = sliced.removesToRun;
          deferAdds = sliced.pendingAdds;
          deferRemoves = sliced.pendingRemoves;
        }
        pendingAdds.unshift(...deferAdds);
        pendingRemoves.unshift(...deferRemoves);
        failedAdds = failedAdds.filter(f => f.status !== 401);
        failedRemoves = failedRemoves.filter(f => f.status !== 401);
        if (retryAdds.length > 0 || retryRemoves.length > 0) {
          const retryOutcome = await executeTopicBatch(retryAdds, retryRemoves, appliedSet);
          if (retryOutcome.tokenInvalid) tokenInvalid = true;
          failedAdds = [...failedAdds, ...retryOutcome.failedAdds];
          failedRemoves = [...failedRemoves, ...retryOutcome.failedRemoves];
        }
      }

      const appliedTopics = Array.from(appliedSet);
      const { required: pendingRequiredRemoves, bestEffort: pendingBestEffortRemoves } = partitionPendingRemoves(pendingRemoves);
      const hardFailedRemoves = failedRemoves.filter(f => !bestEffortSet.has(f.topic) || f.isInvalidToken);
      const firstFailure = failedAdds[0] || hardFailedRemoves[0];
      if (!firstFailure) {
        return buildTopicSyncResult({
          ok: true,
          syncComplete: pendingAdds.length === 0 && pendingRequiredRemoves.length === 0 && pendingBestEffortRemoves.length === 0,
          appliedTopics,
          pendingAddTopics: pendingAdds,
          pendingRemoveTopics: pendingRequiredRemoves,
          pendingBestEffortRemoveTopics: pendingBestEffortRemoves
        });
      }
      return buildTopicSyncResult({
        ok: false,
        error: new Error(firstFailure?.error || "Partial FCM topic sync failure"),
        tokenInvalid,
        syncComplete: false,
        appliedTopics,
        pendingAddTopics: pendingAdds,
        pendingRemoveTopics: pendingRequiredRemoves,
        pendingBestEffortRemoveTopics: pendingBestEffortRemoves,
        failedAdds,
        failedRemoves: hardFailedRemoves
      });
    } catch (err) {
      const hardRemoves = batchRemove.filter(t => !bestEffortSet.has(t));
      return buildFailure(err, baseTopics, batchAdd, hardRemoves);
    }
  };

  if (!topicSync) {
    const totalOps = uniqueAdd.length + allRemoves.length;
    if (useProbe && totalOps > 1) {
      const probeAdd = uniqueAdd.length > 0 ? [uniqueAdd[0]] : [];
      const probeRemove = uniqueAdd.length === 0 && allRemoves.length > 0 ? [allRemoves[0]] : [];
      const restAdd = uniqueAdd.length > 0 ? uniqueAdd.slice(1) : [];
      const restRemove = probeRemove.length > 0 ? allRemoves.slice(1) : allRemoves;
      const probeSync = await runBoundedBatch(probeAdd, probeRemove, previousTopics, { reserveRefresh: false });
      if (probeSync.tokenInvalid) {
        topicSync = probeSync;
      } else {
        const restSync = await runBoundedBatch(restAdd, restRemove, probeSync.appliedTopics, { reserveRefresh: true });
        const failedAdds = [...probeSync.failedAdds, ...restSync.failedAdds];
        const failedRemoves = [...probeSync.failedRemoves, ...restSync.failedRemoves];
        const pendingAddTopics = [...probeSync.pendingAddTopics, ...restSync.pendingAddTopics];
        const pendingRemoveTopics = [...probeSync.pendingRemoveTopics, ...restSync.pendingRemoveTopics];
        const pendingBestEffortRemoveTopics = [
          ...(probeSync.pendingBestEffortRemoveTopics || []),
          ...(restSync.pendingBestEffortRemoveTopics || [])
        ];
        const ok = failedAdds.length === 0 && failedRemoves.length === 0;
        topicSync = buildTopicSyncResult({
          ok,
          error: ok ? null : (probeSync.error || restSync.error),
          tokenInvalid: Boolean(probeSync.tokenInvalid || restSync.tokenInvalid),
          syncComplete: ok && pendingAddTopics.length === 0 && pendingRemoveTopics.length === 0 && pendingBestEffortRemoveTopics.length === 0,
          appliedTopics: restSync.appliedTopics,
          pendingAddTopics,
          pendingRemoveTopics,
          pendingBestEffortRemoveTopics,
          failedAdds,
          failedRemoves
        });
      }
    } else {
      topicSync = await runBoundedBatch(uniqueAdd, allRemoves, previousTopics, { reserveRefresh: true });
    }
  }

  if (topicSync.ok) {
    return { ok: true, topicSync };
  }
  return {
    ok: false,
    topicSync,
    response: errorResponse(
      `FCM topic sync failed: ${topicSync.error?.message || "Unknown error"}`,
      allow410 && topicSync.tokenInvalid ? 410 : 502,
      {
        ...(topicSync.tokenInvalid ? { tokenInvalid: true } : {}),
        fcmToken,
        bucketId,
        appliedTopics: topicSync.appliedTopics,
        failedAdds: topicSync.failedAdds,
        failedRemoves: topicSync.failedRemoves
      }
    )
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
    return errorResponse("Push backend not configured", 503, { configured: false });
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
    return errorResponse(err.message || "Invalid location payload", 400);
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
    return errorResponse(`Bucket resolution failed: ${err?.message || "Unknown error"}`, 500);
  }

  const forceReregister = body?.forceReregister === true;
  const incomingFcmToken = trimStr(body?.fcmToken);
  let fcmToken = forceReregister ? "" : incomingFcmToken;
  if (!fcmToken && !body?.subscription?.endpoint) {
    return errorResponse("Missing PushSubscription or fcmToken", 400);
  }

  const prevTopics = uniqueValidTopics(body?.previousTopics);
  const nextTopicSet = new Set(topics);
  const prevTopicSet = new Set(prevTopics);
  const isFreshToken = !fcmToken;
  const forceTopicSync = body?.forceTopicSync === true;
  const sweepStaleTopics = body?.sweepStaleTopics !== false;
  const useLiveTopicLookup = !isFreshToken && forceTopicSync && sweepStaleTopics;
  const incomingBestEffortRemoves = uniqueValidTopics(body?.bestEffortRemoveTopics);

  const buildStandardTopicPlan = ({ includeStaleSweep = false } = {}) => {
    const add = (isFreshToken || forceTopicSync)
      ? [...topics]
      : topics.filter(t => !prevTopicSet.has(t));
    const remove = isFreshToken ? [] : prevTopics.filter(t => !nextTopicSet.has(t));
    const reqRemoveSet = new Set(remove);
    const bestEffort = isFreshToken
      ? []
      : Array.from(new Set([
          ...(includeStaleSweep ? resolveStaleDisabledTopics(bucketId, nextTopicSet) : []),
          ...incomingBestEffortRemoves
        ])).filter(t => !reqRemoveSet.has(t) && !nextTopicSet.has(t));
    return { addTopics: add, removeTopics: remove, bestEffortRemoveTopics: bestEffort };
  };

  let addTopics = [];
  let removeTopics = [];
  let bestEffortRemoveTopics = [];
  let needsTopicSync = false;
  let skipInitialD1Read = false;
  if (!useLiveTopicLookup) {
    ({ addTopics, removeTopics, bestEffortRemoveTopics } = buildStandardTopicPlan({ includeStaleSweep: false }));
    const plannedTopicOps = addTopics.length + removeTopics.length + bestEffortRemoveTopics.length;
    needsTopicSync = plannedTopicOps > 0;
    skipInitialD1Read = plannedTopicOps > (MAX_SUBREQUESTS_PER_INVOCATION - 1);
  }

  const budget = createSubrequestBudget();
  const budgetedFetch = budget.wrapFetch(fetchImpl);
  const d1Budget = createD1QueryBudget();

  const db = cfg.db;
  const nowSec = Math.floor(now.getTime() / 1000);
  const dailyWindowEndSec = nowSec + SUBSCRIBE_DAILY_WINDOW_SEC;
  const readExistingBucket = () => settleAsync(() =>
    withD1SchemaRecovery(db, () => {
      d1Budget.record(1);
      return db.prepare(
        `SELECT bucket_id, pre_offsets_json, schedule_through_utc, (SELECT COUNT(DISTINCT station_id) FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND fire_at_utc < ? AND station_id NOT LIKE 'hijri_occ_%' AND station_id NOT LIKE 'deeds_slot_%' AND station_id NOT IN ('midnight', 'ghufayla')) AS scheduled_station_count, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND station_id LIKE 'hijri_occ_%') AS scheduled_hijri_count, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND station_id LIKE 'deeds_slot_%') AS scheduled_deeds_count, EXISTS (SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND fire_at_utc >= ? AND topic LIKE '%_nawafil') AS scheduled_nawafil_count FROM push_buckets WHERE bucket_id = ?`
      ).bind(nowSec, dailyWindowEndSec, nowSec, nowSec, nowSec, bucketId).first();
    }, { d1Budget })
  );
  const existingBucketPromise = skipInitialD1Read ? Promise.resolve(null) : readExistingBucket();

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

  const getBudgetedAccessToken = (opts = {}) => getFcmAccessToken(cfg.serviceAccount, { fetchImpl: budgetedFetch, cryptoImpl, ...opts });
  const syncTopics = opts => syncTopicsOrError({
    bucketId,
    fetchImpl: budgetedFetch,
    budget,
    getAccessToken: getBudgetedAccessToken,
    ...opts
  });

  let existingRes;
  let finalSyncOutcome = null;
  if (isFreshToken) {
    // Cold Wave 1: overlap Firebase registration, OAuth2 access token, and read-only D1 bucket lookup.
    const [regRes, tokenRes, bucketRes] = await Promise.all([
      registerSubscription(),
      needsTopicSync
        ? settleAsync(() => getBudgetedAccessToken())
        : Promise.resolve({ ok: true, value: null }),
      existingBucketPromise
    ]);

    if (!regRes.ok) {
      return errorResponse(`FCM registration failed: ${regRes.error.message}`, 502);
    }
    fcmToken = regRes.value;

    if (needsTopicSync) {
      const syncOutcome = await syncTopics({
        fcmToken,
        addTopics,
        removeTopics,
        previousTopics: [],
        useProbe: true,
        getAccessToken: (opts = {}) => {
          if (opts?.forceRefresh) return getBudgetedAccessToken(opts);
          if (!tokenRes.ok) throw tokenRes.error;
          return tokenRes.value;
        }
      });
      if (!syncOutcome.ok) return syncOutcome.response;
      finalSyncOutcome = syncOutcome;
    }
    existingRes = bucketRes;
  } else {
    const runWarmTopicSync = async () => {
      if (!useLiveTopicLookup) {
        return needsTopicSync
          ? syncTopics({
              fcmToken,
              addTopics,
              removeTopics,
              bestEffortRemoveTopics,
              previousTopics: prevTopics,
              useProbe: true,
              allow410: true
            })
          : { ok: true };
      }

      let liveTopicSet = null;
      let lookupTokenInvalidErr = null;
      try {
        let accessToken = await getBudgetedAccessToken();
        try {
          liveTopicSet = await fetchFcmTokenTopics(fcmToken, accessToken, budgetedFetch);
        } catch (err) {
          if (Number(err?.status) === 401 && budget.canConsume(1)) {
            accessToken = await getBudgetedAccessToken({ forceRefresh: true });
            liveTopicSet = await fetchFcmTokenTopics(fcmToken, accessToken, budgetedFetch);
          } else {
            throw err;
          }
        }
      } catch (err) {
        if (err?.isInvalidToken) {
          lookupTokenInvalidErr = err;
        }
      }

      if (lookupTokenInvalidErr) {
        return {
          ok: false,
          topicSync: buildTopicSyncResult({
            ok: false,
            error: lookupTokenInvalidErr,
            tokenInvalid: true,
            syncComplete: false,
            appliedTopics: [...prevTopics]
          }),
          response: errorResponse(
            `FCM topic sync failed: ${lookupTokenInvalidErr.message || "Invalid FCM token"}`,
            410,
            {
              tokenInvalid: true,
              fcmToken,
              bucketId,
              appliedTopics: prevTopics,
              failedAdds: [],
              failedRemoves: []
            }
          )
        };
      }

      if (liveTopicSet instanceof Set) {
        const liveAddTopics = topics.filter(t => !liveTopicSet.has(t));
        const liveRemoveTopics = prevTopics.filter(t => !nextTopicSet.has(t) && liveTopicSet.has(t));
        const liveRequiredRemoveSet = new Set(liveRemoveTopics);
        const liveBestEffortRemoveTopics = [];
        for (const t of liveTopicSet) {
          if (t.startsWith("amli_") && !nextTopicSet.has(t) && !liveRequiredRemoveSet.has(t)) {
            liveBestEffortRemoveTopics.push(t);
          }
        }
        if (liveAddTopics.length === 0 && liveRemoveTopics.length === 0 && liveBestEffortRemoveTopics.length === 0) {
          return { ok: true };
        }
        const liveAmliPrevious = [];
        for (const t of liveTopicSet) {
          if (t.startsWith("amli_")) liveAmliPrevious.push(t);
        }
        return syncTopics({
          fcmToken,
          addTopics: liveAddTopics,
          removeTopics: liveRemoveTopics,
          bestEffortRemoveTopics: liveBestEffortRemoveTopics,
          previousTopics: liveAmliPrevious,
          useProbe: false,
          allow410: true
        });
      }

      // Fallback when iid/info fails (non-auth, non-invalid-token) or omits `rel`.
      const fallbackPlan = buildStandardTopicPlan({ includeStaleSweep: true });
      const fallbackOps =
        fallbackPlan.addTopics.length +
        fallbackPlan.removeTopics.length +
        fallbackPlan.bestEffortRemoveTopics.length;
      if (fallbackOps === 0) return { ok: true };
      return syncTopics({
        fcmToken,
        addTopics: fallbackPlan.addTopics,
        removeTopics: fallbackPlan.removeTopics,
        bestEffortRemoveTopics: fallbackPlan.bestEffortRemoveTopics,
        previousTopics: prevTopics,
        useProbe: true,
        allow410: true
      });
    };

    // Warm Wave 1: overlap FCM topic lookup/sync (and OAuth2 if cold) with read-only D1 bucket lookup.
    const [syncOutcome, bucketRes] = await Promise.all([
      runWarmTopicSync(),
      existingBucketPromise
    ]);

    if (!syncOutcome.ok) {
      if (syncOutcome.topicSync.tokenInvalid && body?.subscription?.endpoint) {
        const reRegRes = await registerSubscription();
        if (!reRegRes.ok) {
          return errorResponse(`FCM re-registration failed: ${reRegRes.error.message}`, 502);
        }
        fcmToken = reRegRes.value;
        if (topics.length > 0) {
          const retryOutcome = await syncTopics({
            fcmToken,
            addTopics: [...topics],
            removeTopics: [],
            previousTopics: []
          });
          if (!retryOutcome.ok) return retryOutcome.response;
          finalSyncOutcome = retryOutcome;
        }
      } else {
        return syncOutcome.response;
      }
    } else {
      finalSyncOutcome = syncOutcome;
    }
    existingRes = bucketRes;
  }

  if (finalSyncOutcome?.topicSync && !finalSyncOutcome.topicSync.syncComplete) {
    return jsonResponse({
      ok: true,
      syncComplete: false,
      fcmToken,
      appliedTopics: finalSyncOutcome.topicSync.appliedTopics,
      pendingAddTopics: finalSyncOutcome.topicSync.pendingAddTopics,
      pendingRemoveTopics: finalSyncOutcome.topicSync.pendingRemoveTopics,
      pendingBestEffortRemoveTopics: finalSyncOutcome.topicSync.pendingBestEffortRemoveTopics || []
    });
  }
  if (!existingRes) {
    existingRes = await readExistingBucket();
  }

  const prevBucketId = trimStr(body?.previousBucketId);
  const prevBucketProof = trimStr(body?.previousBucketProof);
  const explicitPreviousFcmToken = trimStr(body?.previousFcmToken);
  const proofToken = explicitPreviousFcmToken || incomingFcmToken;
  const needsPrevProofCheck = Boolean(
    prevBucketId &&
    prevBucketProof &&
    proofToken &&
    (prevBucketId !== bucketId || proofToken !== fcmToken)
  );
  const hasVerifiedPrevProof = needsPrevProofCheck && await isVerifiedBucketProof(
    cfg.serviceAccount.privateKey,
    prevBucketId,
    proofToken,
    prevBucketProof,
    cryptoImpl
  );
  const hasVerifiedPrevBucket = hasVerifiedPrevProof && prevBucketId !== bucketId;
  const hasVerifiedSameBucketRotation = hasVerifiedPrevProof && prevBucketId === bucketId && proofToken !== fcmToken;
  const subscriberHash = await hashSubscriberToken(cfg.serviceAccount.privateKey, fcmToken, cryptoImpl);
  const prevSubscriberHash = (hasVerifiedPrevBucket || hasVerifiedSameBucketRotation)
    ? (proofToken === fcmToken
        ? subscriberHash
        : await hashSubscriberToken(cfg.serviceAccount.privateKey, proofToken, cryptoImpl))
    : "";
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
    const missingNawafilTopics = Boolean(
      existing && (Number(existing.scheduled_nawafil_count) || 0) === 0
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
    const missingStations = missingDailyStations || missingDeedSlots || missingNawafilTopics || missingHijriOccasions;
    const subscribeThresholdIso = new Date(now.getTime() + SUBSCRIBE_MIN_HORIZON_DAYS * 86_400_000).toISOString().slice(0, 10);
    const needsPrecompute = !existing || offsetsChanged || missingStations || !existing.schedule_through_utc || existing.schedule_through_utc < subscribeThresholdIso;

    const stmts = [];
    const incrementAllowed = prevBucketId === bucketId ? 0 : 1;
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
          subscriber_count = MAX(
            1,
            push_buckets.subscriber_count + CASE
              WHEN ? = 1 AND NOT EXISTS (
                SELECT 1 FROM push_bucket_subscribers
                WHERE bucket_id = push_buckets.bucket_id AND subscriber_hash = ?
              ) THEN 1
              ELSE 0
            END
          ),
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
        incrementAllowed,
        subscriberHash
      ),
      buildUpsertBucketSubscriberStatement(db, bucketId, subscriberHash, nowSec)
    );

    if (hasVerifiedPrevBucket) {
      stmts.push(...buildReleaseBucketStatements(db, prevBucketId, prevSubscriberHash, nowSec));
    } else if (hasVerifiedSameBucketRotation) {
      stmts.push(buildDeleteBucketSubscriberStatement(db, bucketId, prevSubscriberHash));
    }

    if (needsPrecompute && topics.length > 0) {
      const startDayOffset = (!existing || offsetsChanged || missingStations)
        ? 0
        : computeIncrementalStartDayOffset(existing.schedule_through_utc, now, bucketInput.timezone);

      if (startDayOffset < PRECOMPUTE_HORIZON_DAYS) {
        const horizonDays = hasWaitUntil ? IMMEDIATE_SUBSCRIBE_HORIZON_DAYS : PRECOMPUTE_HORIZON_DAYS;
        if (startDayOffset < horizonDays) {
          const computed = await computeBucketWindow(startDayOffset, horizonDays);
          const budgeted = buildBudgetedBucketScheduleStatements(db, bucketId, computed.rows, computed.scheduleThroughUtc, d1Budget.remaining() - stmts.length, nowSec);
          stmts.push(...budgeted.stmts);
          precomputedRows = budgeted.rows.length;
        }
        if (hasWaitUntil) {
          deferredTailStartOffset = Math.max(startDayOffset, IMMEDIATE_SUBSCRIBE_HORIZON_DAYS);
        }
      }
    }

    await executeD1Batches(db, stmts, D1_REPLENISH_BATCH_STMTS, { d1Budget });
  } catch (err) {
    console.error("[amli-worker] push subscribe persistence failed:", err);
    return errorResponse(`Schedule persistence failed: ${err?.message || "Unknown error"}`, 500);
  }

  if (
    hasWaitUntil &&
    deferredTailStartOffset !== null &&
    deferredTailStartOffset < PRECOMPUTE_HORIZON_DAYS &&
    d1Budget.remaining() >= 2
  ) {
    const tailHorizonDays = Math.min(PRECOMPUTE_HORIZON_DAYS, deferredTailStartOffset + DEFERRED_SUBSCRIBE_TAIL_DAYS);
    ctx.waitUntil(
      Promise.resolve()
        .then(() => computeBucketWindow(deferredTailStartOffset, tailHorizonDays))
        .then(({ rows, scheduleThroughUtc }) => {
          if (d1Budget.remaining() < 2) return;
          const budgeted = buildBudgetedBucketScheduleStatements(db, bucketId, rows, scheduleThroughUtc, d1Budget.remaining(), nowSec);
          if (!budgeted.stmts.length) return;
          return executeD1Batches(db, budgeted.stmts, D1_REPLENISH_BATCH_STMTS, { d1Budget });
        })
        .catch(err => {
          console.error("[amli-worker] deferred tail schedule persistence failed:", err);
        })
    );
  }

  const bucketProof = await signBucketProof(cfg.serviceAccount.privateKey, bucketId, fcmToken, cryptoImpl);

  return jsonResponse({
    ok: true,
    syncComplete: true,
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

  const fcmToken = trimStr(body?.fcmToken);
  const topics = uniqueValidTopics(body?.topics);
  const bucketId = trimStr(body?.bucketId);
  const bucketProof = trimStr(body?.bucketProof);

  if (fcmToken && topics.length > 0) {
    try {
      const budget = createSubrequestBudget();
      const budgetedFetch = budget.wrapFetch(fetchImpl);
      await syncTopicsOrError({
        fcmToken,
        bucketId,
        addTopics: [],
        removeTopics: topics,
        previousTopics: topics,
        getAccessToken: (opts = {}) => getFcmAccessToken(cfg.serviceAccount, { fetchImpl: budgetedFetch, cryptoImpl, ...opts }),
        fetchImpl: budgetedFetch,
        budget,
        useProbe: topics.length > 1
      });
    } catch {
      // Best-effort topic removal on opt-out.
    }
  }

  const hasVerifiedBucket = await isVerifiedBucketProof(
    cfg.serviceAccount.privateKey,
    bucketId,
    fcmToken,
    bucketProof,
    cryptoImpl
  );
  if (hasVerifiedBucket) {
    try {
      const nowSec = Math.floor(now.getTime() / 1000);
      const subscriberHash = await hashSubscriberToken(cfg.serviceAccount.privateKey, fcmToken, cryptoImpl);
      await executeD1Batches(cfg.db, buildReleaseBucketStatements(cfg.db, bucketId, subscriberHash, nowSec));
    } catch (err) {
      console.error("[amli-worker] push unsubscribe D1 update failed:", err);
      return errorResponse(`Unsubscribe persistence failed: ${err?.message || "Unknown error"}`, 500);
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
      return errorResponse(err?.message || "Internal server error", 500);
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
