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

const PUSH_STATE_STORAGE_KEY = "mafatih_web_push_v1";
const PUSH_CONFIG_ENDPOINT = "/api/push/config";
const PUSH_SUBSCRIBE_ENDPOINT = "/api/push/subscribe";
const PUSH_UNSUBSCRIBE_ENDPOINT = "/api/push/unsubscribe";

// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Safari/iOS and Firefox.
const defaultFetch = (...args) => globalThis.fetch(...args);

let sessionConfigPromise = null;
let sessionConfigResult = null;
let inflightSyncPromise = null;

function resetPushClientSessionCache() {
  sessionConfigPromise = null;
  sessionConfigResult = null;
  inflightSyncPromise = null;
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

function getStoredWebPushState() {
  const raw = readLocalStorageJson(PUSH_STATE_STORAGE_KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return {
    fcmToken: typeof raw.fcmToken === "string" ? raw.fcmToken : "",
    bucketId: typeof raw.bucketId === "string" ? raw.bucketId : "",
    topics: Array.isArray(raw.topics) ? raw.topics.filter(t => typeof t === "string" && t) : [],
    sig: typeof raw.sig === "string" ? raw.sig : "",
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
  return `${qLat},${qLng}|${timezone}|${calcKey}|${p.enabled !== false ? 1 : 0}|${p.preAlertMinutes}|${p.fajr ? 1 : 0}${p.shuruq ? 1 : 0}${p.dhuhr ? 1 : 0}${p.asr ? 1 : 0}${p.maghrib ? 1 : 0}${p.isha ? 1 : 0}${p.midnight ? 1 : 0}${p.nightPrayer ? 1 : 0}`;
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
        cache: "no-store",
        headers: { accept: "application/json" }
      });
      if (!res || !res.ok) {
        return { configured: false, vapidPublicKey: null };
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

async function ensureBrowserPushSubscription(vapidPublicKey) {
  const reg = await navigator.serviceWorker.ready;
  if (!reg?.pushManager) return null;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey)
    });
  }
  return sub ? sub.toJSON() : null;
}

async function syncWebPushSubscription({ force = false, fetchImpl = defaultFetch } = {}) {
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

  if (inflightSyncPromise && !force) return inflightSyncPromise;

  const task = (async () => {
    const config = await fetchPushConfig({ force, fetchImpl });
    if (!config.configured || !config.vapidPublicKey) {
      return { ok: false, configured: false, active: false, reason: "unconfigured" };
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

    let subscriptionJson = null;
    if (!stored?.fcmToken || force) {
      try {
        subscriptionJson = await ensureBrowserPushSubscription(config.vapidPublicKey);
      } catch {
        return { ok: false, configured: true, active: false, reason: "subscribe-failed" };
      }
      if (!subscriptionJson && !stored?.fcmToken) {
        return { ok: false, configured: true, active: false, reason: "no-subscription" };
      }
    }

    try {
      const res = await fetchImpl(PUSH_SUBSCRIBE_ENDPOINT, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          subscription: subscriptionJson,
          fcmToken: stored?.fcmToken || undefined,
          previousBucketId: stored?.bucketId || undefined,
          previousTopics: stored?.topics || [],
          coords: { lat: Number(coords.lat), lng: Number(coords.lng) },
          timezone,
          cityLabel: state.location?.label || state.location?.name || "",
          calcSettings,
          alertPrefs: prefs
        })
      });
      if (!res || !res.ok) {
        return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "api-error" };
      }
      const data = await res.json();
      if (!data?.ok || !data.fcmToken) {
        return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "invalid-response" };
      }
      const nextState = {
        fcmToken: data.fcmToken,
        bucketId: data.bucketId || "",
        topics: Array.isArray(data.topics) ? data.topics : [],
        sig,
        updatedAt: Date.now()
      };
      saveStoredWebPushState(nextState);
      return {
        ok: true,
        configured: true,
        active: nextState.topics.length > 0,
        bucketId: nextState.bucketId,
        topics: nextState.topics
      };
    } catch {
      return { ok: false, configured: true, active: Boolean(stored?.fcmToken), reason: "network-error" };
    }
  })();

  inflightSyncPromise = task;
  try {
    return await task;
  } finally {
    if (inflightSyncPromise === task) inflightSyncPromise = null;
  }
}

async function unsubscribeWebPush({ fetchImpl = defaultFetch } = {}) {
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

  try {
    await fetchImpl(PUSH_UNSUBSCRIBE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fcmToken: stored.fcmToken,
        topics: stored.topics,
        bucketId: stored.bucketId
      })
    });
  } catch {}
  return { ok: true };
}

export {
  PUSH_STATE_STORAGE_KEY,
  PUSH_CONFIG_ENDPOINT,
  PUSH_SUBSCRIBE_ENDPOINT,
  PUSH_UNSUBSCRIBE_ENDPOINT,
  resetPushClientSessionCache,
  isWebPushSupported,
  urlBase64ToUint8Array,
  getStoredWebPushState,
  fetchPushConfig,
  syncWebPushSubscription,
  unsubscribeWebPush
};
