// Lazy ES module: background Web Push subscription & FCM topic sync client.
// Talks exclusively to same-origin `/api/push/*` Worker endpoints so zero external
// Firebase SDK scripts are loaded and `_headers` strict CSP remains untouched.
import {
  state,
  readLocalStorageJson,
  writeLocalStorageJson,
  normalizeAlertPrefs,
  normalizeCalcSettings,
  serializeNormalizedCalcSettingsKey
} from "./state.js";
import {
  getActiveTimeZone,
  getEffectiveAlertPrefs,
  getNotifPermission
} from "./core-app.js";
import { PUSH_STATIONS } from "./alert-prefs.js";

const PUSH_STATE_STORAGE_KEY = "mafatih_web_push_v1";
const PUSH_CONFIG_ENDPOINT = "/api/push/config";
const PUSH_SUBSCRIBE_ENDPOINT = "/api/push/subscribe";
const PUSH_UNSUBSCRIBE_ENDPOINT = "/api/push/unsubscribe";

// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Safari/iOS and Firefox.
const defaultFetch = (...args) => globalThis.fetch(...args);

const MAX_SERIALIZED_SYNC_PASSES = 3;

let sessionConfigPromise = null;
let sessionConfigResult = null;
let inflightSyncPromise = null;
let pendingSyncRequest = null;
let syncEpoch = 0;

function resetPushClientSessionCache() {
  sessionConfigPromise = null;
  sessionConfigResult = null;
  inflightSyncPromise = null;
  pendingSyncRequest = null;
  syncEpoch = 0;
}

function isWebPushSupported() {
  return Boolean(
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    typeof fetch === "function"
  );
}

function urlBase64ToUint8Array(base64String) {
  const clean = String(base64String || "").trim();
  const padding = "=".repeat((4 - (clean.length % 4)) % 4);
  const base64 = (clean + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function uint8ArraysEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function getStoredWebPushState() {
  const raw = readLocalStorageJson(PUSH_STATE_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    fcmToken: typeof raw.fcmToken === "string" ? raw.fcmToken : "",
    bucketId: typeof raw.bucketId === "string" ? raw.bucketId : "",
    topics: Array.isArray(raw.topics) ? raw.topics.filter(t => typeof t === "string" && t) : [],
    sig: typeof raw.sig === "string" ? raw.sig : "",
    vapidPublicKey: typeof raw.vapidPublicKey === "string" ? raw.vapidPublicKey : "",
    updatedAt: Number(raw.updatedAt) || 0
  };
}

function saveStoredWebPushState(next) {
  if (!next) {
    try {
      if (typeof localStorage !== "undefined") localStorage.removeItem(PUSH_STATE_STORAGE_KEY);
    } catch {}
    return;
  }
  writeLocalStorageJson(PUSH_STATE_STORAGE_KEY, next);
}

function buildPushSyncSignature(coords, timezone, calcSettings, prefs) {
  const lat = Number(coords?.lat);
  const lng = Number(coords?.lng);
  const qLat = Number.isFinite(lat) ? (Math.round(lat * 100) / 100).toFixed(2) : "";
  const qLng = Number.isFinite(lng) ? (Math.round(lng * 100) / 100).toFixed(2) : "";
  const calcKey = serializeNormalizedCalcSettingsKey(normalizeCalcSettings(calcSettings));
  const p = normalizeAlertPrefs(prefs);
  const stationBits = PUSH_STATIONS.map(st => (p[st.prefKey] ? "1" : "0")).join("");
  return `${qLat},${qLng}|${timezone}|${calcKey}|${p.enabled !== false ? 1 : 0}|${p.preAlertMinutes}|${stationBits}`;
}

async function fetchPushConfig({ force = false, fetchImpl = defaultFetch } = {}) {
  if (!force && sessionConfigResult) return sessionConfigResult;
  if (!force && sessionConfigPromise) return sessionConfigPromise;
  if (typeof fetchImpl !== "function" || (typeof navigator !== "undefined" && navigator.onLine === false)) {
    return { configured: false, vapidPublicKey: null };
  }

  const req = (async () => {
    try {
      const res = await fetchImpl(PUSH_CONFIG_ENDPOINT, {
        method: "GET",
        credentials: "same-origin",
        cache: force ? "no-store" : "default",
        headers: { accept: "application/json" }
      });
      if (!res || !res.ok) {
        return res?.status === 503
          ? { configured: false, vapidPublicKey: null, reason: "unconfigured" }
          : { configured: false, vapidPublicKey: null };
      }
      const ct = res.headers?.get?.("content-type") || "";
      if (ct && !ct.includes("application/json")) {
        return { configured: false, vapidPublicKey: null };
      }
      const data = await res.json();
      const configured = Boolean(data?.configured && typeof data.vapidPublicKey === "string" && data.vapidPublicKey.trim());
      return {
        configured,
        vapidPublicKey: configured ? data.vapidPublicKey.trim() : null
      };
    } catch {
      return { configured: false, vapidPublicKey: null };
    }
  })();

  sessionConfigPromise = req;
  const result = await req;
  sessionConfigResult = result;
  sessionConfigPromise = null;
  return result;
}

async function ensureBrowserPushSubscription(vapidPublicKey, { forceRotate = false } = {}) {
  const reg = await navigator.serviceWorker.ready;
  if (!reg?.pushManager) return { subscription: null, rotated: false };
  const expectedKey = urlBase64ToUint8Array(vapidPublicKey);
  let sub = await reg.pushManager.getSubscription();
  let rotated = false;
  if (sub) {
    let keyMismatch = forceRotate;
    if (!keyMismatch && sub.options?.applicationServerKey) {
      const existingKey = new Uint8Array(sub.options.applicationServerKey);
      if (!uint8ArraysEqual(existingKey, expectedKey)) keyMismatch = true;
    }
    if (keyMismatch) {
      await sub.unsubscribe().catch(() => {});
      sub = null;
      rotated = true;
    }
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: expectedKey
    });
  }
  return { subscription: sub ? sub.toJSON() : null, rotated };
}

async function postPushUnsubscribe(fetchImpl, { fcmToken, topics = [], bucketId = "" }) {
  if (!fcmToken || typeof fetchImpl !== "function") return;
  try {
    await fetchImpl(PUSH_UNSUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fcmToken, topics, bucketId })
    });
  } catch {}
}

async function runSinglePushSyncPass({ force = false, fetchImpl = defaultFetch } = {}) {
  if (!isWebPushSupported()) {
    return { ok: false, configured: false, active: false, reason: "unsupported" };
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const stored = getStoredWebPushState();
    return { ok: false, configured: Boolean(stored?.fcmToken), active: Boolean(stored?.fcmToken), reason: "offline" };
  }

  const prefs = getEffectiveAlertPrefs();
  if (prefs.enabled === false || getNotifPermission(force) !== "granted") {
    return { ok: false, configured: Boolean(sessionConfigResult?.configured), active: false, reason: "disabled" };
  }

  const coords = state.coords;
  if (!coords || !Number.isFinite(Number(coords.lat)) || !Number.isFinite(Number(coords.lng))) {
    return { ok: false, configured: Boolean(sessionConfigResult?.configured), active: false, reason: "no-coords" };
  }

  const timezone = getActiveTimeZone();
  const calcSettings = normalizeCalcSettings(state.calcSettings);
  const sig = buildPushSyncSignature(coords, timezone, calcSettings, prefs);
  const stored = getStoredWebPushState();

  if (!force && stored?.fcmToken && stored.sig === sig && stored.topics.length > 0) {
    return {
      ok: true,
      configured: true,
      active: true,
      cached: true,
      bucketId: stored.bucketId,
      topics: stored.topics
    };
  }

  const startEpoch = syncEpoch;
  let subscriptionJson = null;
  let rotated = false;
  let resolvedVapidKey = stored?.vapidPublicKey || "";

  if (!stored?.fcmToken || force) {
    const config = await fetchPushConfig({ force, fetchImpl });
    if (!config.configured || !config.vapidPublicKey) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    resolvedVapidKey = config.vapidPublicKey;
    const vapidRotated = Boolean(force && stored?.vapidPublicKey && stored.vapidPublicKey !== resolvedVapidKey);
    try {
      const subRes = await ensureBrowserPushSubscription(resolvedVapidKey, { forceRotate: vapidRotated });
      subscriptionJson = subRes.subscription;
      rotated = subRes.rotated || vapidRotated;
    } catch {
      return { ok: false, configured: true, active: false, reason: "subscribe-failed" };
    }
    if (!subscriptionJson && (!stored?.fcmToken || rotated)) {
      return { ok: false, configured: true, active: false, reason: "no-subscription" };
    }
    if (syncEpoch !== startEpoch || getEffectiveAlertPrefs().enabled === false) {
      return { ok: false, configured: true, active: false, reason: "disabled" };
    }
  }

  try {
    const res = await fetchImpl(PUSH_SUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        subscription: subscriptionJson,
        fcmToken: rotated ? undefined : (stored?.fcmToken || undefined),
        previousBucketId: stored?.bucketId || undefined,
        previousTopics: stored?.topics || [],
        coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
        timezone,
        cityLabel: state.location?.label || state.location?.name || "",
        calcSettings,
        alertPrefs: prefs
      })
    });
    if (res?.status === 503) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    if (!res || !res.ok) {
      return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "api-error" };
    }
    const data = await res.json();
    if (data?.configured === false) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
    }
    if (!data?.ok || !data.fcmToken) {
      return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "invalid-response" };
    }

    const livePrefs = getEffectiveAlertPrefs();
    const liveTopics = Array.isArray(data.topics) ? data.topics : [];
    const liveBucketId = data.bucketId || "";

    if (syncEpoch !== startEpoch || livePrefs.enabled === false) {
      await postPushUnsubscribe(fetchImpl, {
        fcmToken: data.fcmToken,
        topics: liveTopics,
        bucketId: liveBucketId
      });
      return { ok: false, configured: true, active: false, reason: "disabled" };
    }

    const liveCoords = state.coords;
    const liveSig = (liveCoords && Number.isFinite(Number(liveCoords.lat)) && Number.isFinite(Number(liveCoords.lng)))
      ? buildPushSyncSignature(liveCoords, getActiveTimeZone(), normalizeCalcSettings(state.calcSettings), livePrefs)
      : "";
    const sigChanged = liveSig !== sig;

    const nextState = {
      fcmToken: data.fcmToken,
      bucketId: liveBucketId,
      topics: liveTopics,
      sig: sigChanged ? "" : sig,
      ...(resolvedVapidKey ? { vapidPublicKey: resolvedVapidKey } : {}),
      updatedAt: Date.now()
    };
    saveStoredWebPushState(nextState);
    return {
      ok: true,
      configured: true,
      active: nextState.topics.length > 0,
      bucketId: nextState.bucketId,
      topics: nextState.topics,
      ...(sigChanged ? { __needsFollowUp: true } : {})
    };
  } catch {
    return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "network-error" };
  }
}

async function syncWebPushSubscription({ force = false, fetchImpl = defaultFetch } = {}) {
  if (inflightSyncPromise) {
    pendingSyncRequest = {
      force: Boolean(pendingSyncRequest?.force || force),
      fetchImpl: fetchImpl || pendingSyncRequest?.fetchImpl || defaultFetch
    };
    return inflightSyncPromise;
  }

  const task = (async () => {
    let nextReq = { force: Boolean(force), fetchImpl };
    let lastResult = null;
    for (let pass = 0; pass < MAX_SERIALIZED_SYNC_PASSES; pass++) {
      pendingSyncRequest = null;
      const res = await runSinglePushSyncPass(nextReq);
      lastResult = res;
      const queued = pendingSyncRequest;
      pendingSyncRequest = null;
      if (res?.__needsFollowUp) {
        delete res.__needsFollowUp;
        nextReq = {
          force: Boolean(queued?.force),
          fetchImpl: queued?.fetchImpl || nextReq.fetchImpl
        };
        continue;
      }
      if (queued) {
        nextReq = queued;
        continue;
      }
      break;
    }
    if (lastResult && "__needsFollowUp" in lastResult) delete lastResult.__needsFollowUp;
    return lastResult;
  })();

  inflightSyncPromise = task;
  try {
    return await task;
  } finally {
    if (inflightSyncPromise === task) inflightSyncPromise = null;
  }
}

async function unsubscribeWebPush({ fetchImpl = defaultFetch } = {}) {
  syncEpoch++;
  pendingSyncRequest = null;
  const stored = getStoredWebPushState();
  saveStoredWebPushState(null);

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription?.();
      if (sub) await sub.unsubscribe().catch(() => {});
    } catch {}
  }

  if (!stored?.fcmToken || typeof fetchImpl !== "function") {
    return { ok: true };
  }

  await postPushUnsubscribe(fetchImpl, {
    fcmToken: stored.fcmToken,
    topics: stored.topics,
    bucketId: stored.bucketId
  });
  return { ok: true };
}

export {
  resetPushClientSessionCache,
  urlBase64ToUint8Array,
  getStoredWebPushState,
  fetchPushConfig,
  syncWebPushSubscription,
  unsubscribeWebPush
};
