// Cloudflare Worker Web Push API endpoints and scheduled cron dispatcher.
// Stores only minimal subscription data (endpoint, keys, coarse coordinates,
// timezone, prayer toggles, and calculation settings) with no user accounts or PII.

import { base64UrlDecode, createVapidSigner, sendWebPush } from "./webpush.js";
import {
  DEFAULT_DISPATCH_WINDOW_MS,
  findDuePrayers,
  normalizeBackendCalcSettings,
  pruneLastSent,
  safeTimeZone,
} from "./prayer-schedule.js";

const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const SUB_KEY_PREFIX = "sub:";
const DEFAULT_PUSH_CONCURRENCY = 6;
const DEFAULT_KV_CONCURRENCY = 16;
const textEncoder = new TextEncoder();

function normalizeConcurrency(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 1) return fallback;
  return Math.floor(num);
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": JSON_CONTENT_TYPE,
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function hashEndpoint(endpoint) {
  const hashBuf = await crypto.subtle.digest("SHA-256", textEncoder.encode(endpoint));
  const bytes = new Uint8Array(hashBuf);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return `${SUB_KEY_PREFIX}${hex}`;
}

export function coarsenCoordinate(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  // Round to 2 decimal places (~1.1 km) to protect user location privacy
  return Math.round(num * 100) / 100;
}

export function validatePushSubscription(sub) {
  if (!sub || typeof sub !== "object") {
    return { valid: false, error: "Missing subscription object" };
  }
  if (typeof sub.endpoint !== "string" || sub.endpoint.length === 0 || sub.endpoint.length > 2048) {
    return { valid: false, error: "Invalid push endpoint" };
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(sub.endpoint);
  } catch {
    return { valid: false, error: "Malformed push endpoint URL" };
  }
  if (parsedUrl.protocol !== "https:") {
    return { valid: false, error: "Push endpoint must use HTTPS" };
  }
  if (!sub.keys || typeof sub.keys !== "object") {
    return { valid: false, error: "Missing subscription keys" };
  }
  try {
    const p256dh = base64UrlDecode(sub.keys.p256dh);
    const auth = base64UrlDecode(sub.keys.auth);
    if (p256dh.length !== 65 || p256dh[0] !== 0x04) {
      return { valid: false, error: "Invalid p256dh key" };
    }
    if (auth.length !== 16) {
      return { valid: false, error: "Invalid auth secret" };
    }
  } catch {
    return { valid: false, error: "Invalid base64url encoding in subscription keys" };
  }
  return {
    valid: true,
    subscription: {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
      },
    },
  };
}

export async function handlePushRequest(request, env = {}) {
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === "/api/push/vapid-public-key") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "GET, HEAD" });
    }
    if (!env || !env.VAPID_PUBLIC_KEY) {
      return jsonResponse({ error: "Web Push is not configured" }, 503);
    }
    const body = JSON.stringify({ publicKey: env.VAPID_PUBLIC_KEY });
    return new Response(request.method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "Content-Type": JSON_CONTENT_TYPE,
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  if (pathname === "/api/push/subscribe") {
    if (request.method === "DELETE") {
      return handleUnsubscribe(request, env);
    }
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, DELETE" });
    }
    if (!env || !env.PUSH_SUBSCRIPTIONS) {
      return jsonResponse({ error: "Push storage is not configured" }, 503);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body" }, 400);
    }

    const validated = validatePushSubscription(body?.subscription);
    if (!validated.valid) {
      return jsonResponse({ error: validated.error }, 400);
    }

    const lat = coarsenCoordinate(body?.coords?.lat ?? body?.lat);
    const lng = coarsenCoordinate(body?.coords?.lng ?? body?.lng);
    if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return jsonResponse({ error: "Valid latitude and longitude are required" }, 400);
    }

    const timezone = safeTimeZone(body?.timezone);
    const prefs = {
      showShuruq: Boolean(body?.prefs?.showShuruq),
      showAsrFadila: Boolean(body?.prefs?.showAsrFadila),
      showIshaOpt: Boolean(body?.prefs?.showIshaOpt),
    };
    const calcSettings = normalizeBackendCalcSettings(body?.calcSettings);

    const key = await hashEndpoint(validated.subscription.endpoint);
    let existingLastSent = {};
    try {
      const existingRaw = await env.PUSH_SUBSCRIPTIONS.get(key);
      if (existingRaw) {
        const existing = JSON.parse(existingRaw);
        if (existing && typeof existing.lastSent === "object") {
          existingLastSent = pruneLastSent(existing.lastSent, new Date(), timezone);
        }
      }
    } catch {
      existingLastSent = {};
    }

    const record = {
      subscription: validated.subscription,
      lat,
      lng,
      timezone,
      prefs,
      calcSettings,
      lastSent: existingLastSent,
      updatedAt: new Date().toISOString(),
    };

    await env.PUSH_SUBSCRIPTIONS.put(key, JSON.stringify(record));
    return jsonResponse({ ok: true, lat, lng, timezone, prefs }, 200);
  }

  if (pathname === "/api/push/unsubscribe") {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST" });
    }
    return handleUnsubscribe(request, env);
  }

  return jsonResponse({ error: "Not found" }, 404);
}

async function handleUnsubscribe(request, env) {
  if (!env || !env.PUSH_SUBSCRIPTIONS) {
    return jsonResponse({ error: "Push storage is not configured" }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }

  const endpoint = typeof body?.endpoint === "string"
    ? body.endpoint
    : typeof body?.subscription?.endpoint === "string"
      ? body.subscription.endpoint
      : "";

  if (!endpoint) {
    return jsonResponse({ error: "Missing endpoint" }, 400);
  }

  const key = await hashEndpoint(endpoint);
  await env.PUSH_SUBSCRIPTIONS.delete(key);
  return jsonResponse({ ok: true, removed: true }, 200);
}

/**
 * Scheduled cron handler: scans KV subscriptions, computes due prayers with `adhan`,
 * dispatches VAPID-signed encrypted Web Push messages, and prunes 404/410 endpoints.
 */
export async function dispatchScheduledPushes(
  env,
  now = new Date(),
  {
    fetchImpl = fetch,
    windowMs = DEFAULT_DISPATCH_WINDOW_MS,
    concurrency = DEFAULT_PUSH_CONCURRENCY,
    kvConcurrency = DEFAULT_KV_CONCURRENCY,
  } = {}
) {
  const stats = { checked: 0, sent: 0, pruned: 0, errors: 0 };
  if (!env || !env.PUSH_SUBSCRIPTIONS || !env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return stats;
  }

  const pushLimit = normalizeConcurrency(concurrency, DEFAULT_PUSH_CONCURRENCY);
  const kvLimit = normalizeConcurrency(kvConcurrency, DEFAULT_KV_CONCURRENCY);
  const subject = env.VAPID_SUBJECT || "mailto:admin@amli.app";
  const vapidSigner = createVapidSigner({
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject,
  });

  const vapidConfig = {
    publicKey: env.VAPID_PUBLIC_KEY,
    privateKey: env.VAPID_PRIVATE_KEY,
    subject,
    ttl: 300,
    signer: vapidSigner,
  };

  let cursor = undefined;
  let listComplete = false;

  while (!listComplete) {
    const page = await env.PUSH_SUBSCRIPTIONS.list({
      prefix: SUB_KEY_PREFIX,
      cursor,
    });
    const keys = Array.isArray(page?.keys) ? page.keys : [];

    if (keys.length > 0) {
      const dueQueue = [];
      const pushWaiters = [];
      let kvReadsDone = false;

      const enqueueDue = (task) => {
        if (pushWaiters.length > 0) {
          const resolve = pushWaiters.shift();
          resolve(task);
        } else {
          dueQueue.push(task);
        }
      };

      const dequeueDue = () => {
        if (dueQueue.length > 0) {
          return Promise.resolve(dueQueue.shift());
        }
        if (kvReadsDone) {
          return Promise.resolve(null);
        }
        return new Promise((resolve) => {
          pushWaiters.push(resolve);
        });
      };

      const finishKvReads = () => {
        kvReadsDone = true;
        while (pushWaiters.length > 0) {
          const resolve = pushWaiters.shift();
          resolve(null);
        }
      };

      let nextKeyIndex = 0;
      const runKvWorker = async () => {
        while (nextKeyIndex < keys.length) {
          const entry = keys[nextKeyIndex++];
          stats.checked++;
          let raw;
          try {
            raw = await env.PUSH_SUBSCRIPTIONS.get(entry.name);
            if (!raw) continue;
          } catch {
            stats.errors++;
            continue;
          }

          let record;
          try {
            record = JSON.parse(raw);
          } catch {
            await env.PUSH_SUBSCRIPTIONS.delete(entry.name);
            stats.pruned++;
            continue;
          }

          const due = findDuePrayers(record, now, windowMs);
          if (!due.length) continue;

          enqueueDue({ entryName: entry.name, record, due });
        }
      };

      const runPushWorker = async () => {
        while (true) {
          const task = await dequeueDue();
          if (!task) break;

          const { entryName, record, due } = task;
          let pruned = false;
          let updated = false;
          const nextLastSent = pruneLastSent(record.lastSent, now, record.timezone);

          for (const item of due) {
            try {
              const result = await sendWebPush(record.subscription, item.payload, vapidConfig, fetchImpl);
              if (result.expired) {
                await env.PUSH_SUBSCRIPTIONS.delete(entryName);
                stats.pruned++;
                pruned = true;
                break;
              }
              if (result.ok) {
                nextLastSent[item.dedupKey] = now.toISOString();
                stats.sent++;
                updated = true;
              } else {
                stats.errors++;
              }
            } catch {
              stats.errors++;
            }
          }

          if (!pruned && updated) {
            record.lastSent = nextLastSent;
            await env.PUSH_SUBSCRIPTIONS.put(entryName, JSON.stringify(record));
          }
        }
      };

      const kvWorkerCount = Math.min(kvLimit, keys.length);
      const pushWorkerCount = Math.min(pushLimit, keys.length);
      const pushWorkers = Array.from({ length: pushWorkerCount }, () => runPushWorker());
      const kvWorkers = Array.from({ length: kvWorkerCount }, () => runKvWorker());

      let kvError = null;
      try {
        await Promise.all(kvWorkers);
      } catch (err) {
        kvError = err;
      } finally {
        finishKvReads();
      }

      await Promise.all(pushWorkers);
      if (kvError) throw kvError;
    }

    listComplete = page?.list_complete !== false;
    cursor = page?.cursor;
  }

  return stats;
}
