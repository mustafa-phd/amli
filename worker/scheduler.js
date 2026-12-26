/**
 * Multi-city prayer schedule precomputation, second-level precision Cron scheduler,
 * D1 schedule replenishment engine, and zero-dependency FCM HTTP v1 + Web Crypto RS256
 * OAuth2 client for Cloudflare Workers Free Tier + FCM Topics.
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
import timedDeedsManifest from "./timed-deeds-manifest.json" with { type: "json" };
import TzDate, {
  normalizeCalcSettings,
  serializeNormalizedCalcSettingsKey,
  normalizeAlertPrefs,
  HIJRI_OCCASION_TITLE,
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  tabularHijriMonthLen,
  resolveHijriCivilDate,
  PUSH_STATIONS,
  resolveTimedDeedInstancesForDay,
  VALID_PRE_ALERT_OFFSETS,
  buildStationNotificationCopy
} from "../assets/js/state.js";

const DAILY_PUSH_STATION_COUNT = PUSH_STATIONS.filter(st => st.source !== "hijri" && st.source !== "deeds").length;
const DEED_SLOT_MAX_JSON_BYTES = 2400;
const utf8Encoder = new TextEncoder();

const TIMED_DEEDS_CATALOG = Object.freeze(
  (Array.isArray(timedDeedsManifest) ? timedDeedsManifest : [])
    .filter(it => it && it.execution_window && it.id && it.title)
    .map(it => Object.freeze({
      id: it.id,
      title: it.title,
      schedule_mode: "timed",
      execution_window: it.execution_window
    }))
);

const DEED_ENTRY_BYTES_BY_KEY = new Map();
const TIMED_DEEDS_INDEX = (() => {
  const daily = [];
  const weeklyByDow = Array.from({ length: 7 }, () => []);
  const weeklyOther = [];
  const monthly = [];
  const annualByMonth = Array.from({ length: 13 }, () => []);
  const annualOther = [];
  const other = [];

  for (let i = 0; i < TIMED_DEEDS_CATALOG.length; i++) {
    const it = TIMED_DEEDS_CATALOG[i];
    DEED_ENTRY_BYTES_BY_KEY.set(
      `${it.id}\0${it.title}`,
      utf8Encoder.encode(JSON.stringify({ id: it.id, t: it.title })).length
    );
    const ew = it.execution_window;
    const rec = ew?.recurrence;
    if (rec === "daily") {
      daily.push(it);
    } else if (rec === "weekly") {
      let indexedByDow = false;
      if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) {
        for (let w = 0; w < ew.weekdays.length; w++) {
          const d = ew.weekdays[w];
          if (Number.isInteger(d) && d >= 0 && d <= 6) {
            weeklyByDow[d].push(it);
            indexedByDow = true;
          }
        }
      }
      if (!indexedByDow || (Array.isArray(ew.dates) && ew.dates.length > 0)) {
        weeklyOther.push(it);
      }
    } else if (rec === "monthly") {
      monthly.push(it);
    } else if (rec === "annual") {
      const months = new Set();
      let hasUnscopedDate = false;
      if (Number.isInteger(ew.month) && ew.month >= 1 && ew.month <= 12) {
        months.add(ew.month);
      }
      const collectDateMonths = list => {
        if (!Array.isArray(list)) return;
        for (let k = 0; k < list.length; k++) {
          const m = list[k]?.month;
          if (Number.isInteger(m) && m >= 1 && m <= 12) months.add(m);
          else hasUnscopedDate = true;
        }
      };
      collectDateMonths(ew.dates);
      collectDateMonths(ew.eve_dates);
      if (months.size > 0 && !hasUnscopedDate) {
        for (const m of months) annualByMonth[m].push(it);
      } else {
        annualOther.push(it);
      }
    } else {
      other.push(it);
    }
  }

  return { daily, weeklyByDow, weeklyOther, monthly, annualByMonth, annualOther, other };
})();

function selectCandidateTimedDeeds(dayHijri, nextNightHijri, civilDow) {
  const out = TIMED_DEEDS_INDEX.daily.slice();
  const seen = new Set();
  const pushUnique = list => {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!seen.has(it)) {
        seen.add(it);
        out.push(it);
      }
    }
  };
  if (Number.isInteger(civilDow) && civilDow >= 0 && civilDow <= 6) {
    pushUnique(TIMED_DEEDS_INDEX.weeklyByDow[civilDow]);
    pushUnique(TIMED_DEEDS_INDEX.weeklyByDow[(civilDow + 1) % 7]);
  }
  if (TIMED_DEEDS_INDEX.weeklyOther.length > 0) pushUnique(TIMED_DEEDS_INDEX.weeklyOther);
  if (TIMED_DEEDS_INDEX.monthly.length > 0) {
    for (let i = 0; i < TIMED_DEEDS_INDEX.monthly.length; i++) out.push(TIMED_DEEDS_INDEX.monthly[i]);
  }
  const dayM = dayHijri?.month;
  const nightM = nextNightHijri?.month;
  if (Number.isInteger(dayM) && dayM >= 1 && dayM <= 12) {
    pushUnique(TIMED_DEEDS_INDEX.annualByMonth[dayM]);
  }
  if (Number.isInteger(nightM) && nightM >= 1 && nightM <= 12 && nightM !== dayM) {
    pushUnique(TIMED_DEEDS_INDEX.annualByMonth[nightM]);
  }
  if (TIMED_DEEDS_INDEX.annualOther.length > 0) pushUnique(TIMED_DEEDS_INDEX.annualOther);
  if (TIMED_DEEDS_INDEX.other.length > 0) pushUnique(TIMED_DEEDS_INDEX.other);
  return out;
}

const DAILY_REPLENISH_CRON = "15 2 * * *";
const PRECOMPUTE_HORIZON_DAYS = 21;
const REPLENISH_THRESHOLD_DAYS = 14;
const CLEANUP_RETENTION_SEC = 3 * 24 * 3600;
const INACTIVE_BUCKET_RETENTION_SEC = 30 * 24 * 3600;

const MINUTE_WINDOW_SEC = 60;
const MAX_WAIT_MS = 58_000;
const MAX_STALE_SEC = 180;
const SENDING_LEASE_SEC = 90;
const MAX_DUE_ROWS_PER_RUN = 45;
const D1_MULTI_INSERT_ROWS = 11; // 11 rows * 9 bound params = 99 <= D1's 100-param limit
const REPLENISH_BUCKET_LIMIT = 200;
const D1_REPLENISH_BATCH_STMTS = 24;
const REPLENISH_CPU_BUDGET_MS = 5;
const LOCAL_TIME_FMT_CACHE_MAX = 64;
const CIVIL_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_MESSAGING_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const IID_BATCH_ADD_URL = "https://iid.googleapis.com/iid/v1:batchAdd";
const IID_BATCH_REMOVE_URL = "https://iid.googleapis.com/iid/v1:batchRemove";
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const VALID_TOPIC_RE = /^[a-zA-Z0-9\-_.~%]{1,250}$/;

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const defaultNowMs = () => (
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now()
);
// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Cloudflare Workers (workerd).
const defaultFetch = (...args) => globalThis.fetch(...args);

const localTimeFormatterCache = new Map();

let cachedAccessToken = null;
let cachedTokenExpiresAtMs = 0;
let cachedServiceAccountEmail = "";
let cachedPrivateKeyPem = "";
let cachedPrivateKeyCryptoImpl = null;
let cachedPrivateKey = null;

function resetFcmTokenCache() {
  cachedAccessToken = null;
  cachedTokenExpiresAtMs = 0;
  cachedServiceAccountEmail = "";
  cachedPrivateKeyPem = "";
  cachedPrivateKeyCryptoImpl = null;
  cachedPrivateKey = null;
}

function bytesToBase64Url(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function utf8ToBase64Url(str) {
  return bytesToBase64Url(new TextEncoder().encode(str));
}

function pemToArrayBuffer(pem) {
  const cleaned = String(pem || "")
    .replace(/\\r/g, "")
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z0-9 ]+-----/g, "")
    .replace(/-----END [A-Z0-9 ]+-----/g, "")
    .replace(/\s+/g, "");
  if (!cleaned) {
    throw new Error("Invalid PEM private key");
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function parseServiceAccount(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {
      return null;
    }
  }
  if (
    !obj ||
    typeof obj !== "object" ||
    typeof obj.project_id !== "string" ||
    typeof obj.client_email !== "string" ||
    typeof obj.private_key !== "string" ||
    !obj.project_id.trim() ||
    !obj.client_email.trim() ||
    !obj.private_key.includes("PRIVATE KEY")
  ) {
    return null;
  }
  return {
    projectId: obj.project_id.trim(),
    clientEmail: obj.client_email.trim(),
    privateKey: obj.private_key.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n")
  };
}

async function importRs256PrivateKey(pem, cryptoImpl = globalThis.crypto) {
  if (
    cachedPrivateKey &&
    cachedPrivateKeyPem === pem &&
    cachedPrivateKeyCryptoImpl === cryptoImpl
  ) {
    return cachedPrivateKey;
  }
  const keyData = pemToArrayBuffer(pem);
  const key = await cryptoImpl.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  cachedPrivateKeyPem = pem;
  cachedPrivateKeyCryptoImpl = cryptoImpl;
  cachedPrivateKey = key;
  return key;
}

async function signGoogleServiceAccountJwt(serviceAccount, {
  nowSec = Math.floor(Date.now() / 1000),
  scope = FCM_MESSAGING_SCOPE,
  cryptoImpl = globalThis.crypto
} = {}) {
  const header = utf8ToBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = utf8ToBase64Url(JSON.stringify({
    iss: serviceAccount.clientEmail,
    scope,
    aud: GOOGLE_OAUTH_TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600
  }));
  const signingInput = `${header}.${payload}`;
  const key = await importRs256PrivateKey(serviceAccount.privateKey, cryptoImpl);
  const signature = await cryptoImpl.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

async function fetchJsonOrThrow(url, init, { fetchImpl = defaultFetch, errorLabel, jsonFallback } = {}) {
  const res = await fetchImpl(url, init);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`${errorLabel} (${res.status}): ${errText.slice(0, 200)}`);
  }
  return jsonFallback !== undefined
    ? res.json().catch(() => jsonFallback)
    : res.json();
}

async function getFcmAccessToken(serviceAccount, {
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto,
  nowMs = Date.now(),
  forceRefresh = false
} = {}) {
  if (
    !forceRefresh &&
    cachedAccessToken &&
    cachedServiceAccountEmail === serviceAccount.clientEmail &&
    nowMs < cachedTokenExpiresAtMs - TOKEN_REFRESH_MARGIN_MS
  ) {
    return cachedAccessToken;
  }

  const assertion = await signGoogleServiceAccountJwt(serviceAccount, {
    nowSec: Math.floor(nowMs / 1000),
    cryptoImpl
  });

  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });

  const data = await fetchJsonOrThrow(
    GOOGLE_OAUTH_TOKEN_URL,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: body.toString()
    },
    { fetchImpl, errorLabel: "OAuth2 token exchange failed" }
  );

  if (!data || typeof data.access_token !== "string" || !data.access_token) {
    throw new Error("OAuth2 token response missing access_token");
  }

  const expiresInSec = Number(data.expires_in) > 0 ? Number(data.expires_in) : 3600;
  cachedAccessToken = data.access_token;
  cachedTokenExpiresAtMs = nowMs + expiresInSec * 1000;
  cachedServiceAccountEmail = serviceAccount.clientEmail;
  return cachedAccessToken;
}

/**
 * Generates a valid 22-character Firebase Installation ID (FID) per FIS spec:
 * 17 random bytes with top 4 bits of byte 0 set to 0b0111, base64url encoded, truncated to 22 chars.
 */
function generateFirebaseFid(cryptoImpl = globalThis.crypto) {
  const bytes = new Uint8Array(17);
  cryptoImpl.getRandomValues(bytes);
  bytes[0] = 0b01110000 | (bytes[0] & 0b00001111);
  return bytesToBase64Url(bytes).slice(0, 22);
}

/**
 * Exchanges a standard browser PushSubscription (`endpoint`, `keys.p256dh`, `keys.auth`)
 * for an FCM Registration Token via Firebase Installations + FCM Registrations APIs.
 * Performing this server-side keeps the client 100% free of external Firebase SDK scripts
 * and preserves strict CSP (`script-src 'self'`).
 */
async function registerWebPushForFcmToken({
  subscription,
  projectId,
  webApiKey,
  appId,
  vapidPublicKey,
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto
}) {
  const endpoint = subscription?.endpoint;
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    throw new Error("Invalid Web Push subscription payload");
  }
  if (!projectId || !webApiKey || !appId || !vapidPublicKey) {
    throw new Error("Missing Firebase Web registration configuration");
  }

  const fid = generateFirebaseFid(cryptoImpl);
  const installData = await fetchJsonOrThrow(
    `https://firebaseinstallations.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/installations`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-goog-api-key": webApiKey
      },
      body: JSON.stringify({
        fid,
        appId,
        authVersion: "FIS_v2",
        sdkVersion: "w:0.6.13"
      })
    },
    { fetchImpl, errorLabel: "Firebase Installations failed" }
  );

  const fisAuthToken = installData?.authToken?.token;
  if (!fisAuthToken) {
    throw new Error("Firebase Installations response missing authToken");
  }

  const regData = await fetchJsonOrThrow(
    `https://fcmregistrations.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/registrations`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "x-goog-api-key": webApiKey,
        "x-goog-firebase-installations-auth": fisAuthToken
      },
      body: JSON.stringify({
        web: {
          endpoint,
          p256dh,
          auth,
          applicationPubKey: vapidPublicKey
        }
      })
    },
    { fetchImpl, errorLabel: "FCM Registrations failed" }
  );

  if (!regData?.token || typeof regData.token !== "string") {
    throw new Error("FCM Registrations response missing token");
  }
  return regData.token;
}

function isValidFcmTopic(topic) {
  return typeof topic === "string" && VALID_TOPIC_RE.test(topic);
}

const INVALID_IID_TOKEN_ERRORS = new Set(["NOT_FOUND", "INVALID_ARGUMENT", "UNREGISTERED"]);

async function mutateFcmTopicMembership({
  url,
  topic,
  fcmToken,
  accessToken,
  fetchImpl = defaultFetch
}) {
  if (!isValidFcmTopic(topic)) {
    throw new Error(`Invalid FCM topic name: ${topic}`);
  }
  const data = await fetchJsonOrThrow(
    url,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`,
        access_token_auth: "true"
      },
      body: JSON.stringify({
        to: `/topics/${topic}`,
        registration_tokens: [fcmToken]
      })
    },
    { fetchImpl, errorLabel: "FCM topic update failed", jsonFallback: {} }
  );
  if (Array.isArray(data?.results)) {
    for (let i = 0; i < data.results.length; i++) {
      const rawErr = typeof data.results[i]?.error === "string" ? data.results[i].error.trim() : "";
      if (rawErr) {
        const err = new Error(`FCM topic update error (${rawErr}) for ${topic}`);
        err.iidError = rawErr;
        if (INVALID_IID_TOKEN_ERRORS.has(rawErr.toUpperCase())) {
          err.isInvalidToken = true;
        }
        throw err;
      }
    }
  }
  return data;
}

async function updateFcmTopicSubscriptions({
  fcmToken,
  addTopics = [],
  removeTopics = [],
  accessToken,
  fetchImpl = defaultFetch
}) {
  const uniqueAdd = Array.from(new Set(addTopics.filter(isValidFcmTopic)));
  const uniqueRemove = Array.from(new Set(removeTopics.filter(isValidFcmTopic)));

  const ops = [
    ...uniqueAdd.map(topic =>
      mutateFcmTopicMembership({
        url: IID_BATCH_ADD_URL,
        topic,
        fcmToken,
        accessToken,
        fetchImpl
      })
    ),
    ...uniqueRemove.map(topic =>
      mutateFcmTopicMembership({
        url: IID_BATCH_REMOVE_URL,
        topic,
        fcmToken,
        accessToken,
        fetchImpl
      })
    )
  ];

  const results = await Promise.allSettled(ops);
  const addResults = results.slice(0, uniqueAdd.length);
  const removeResults = results.slice(uniqueAdd.length);
  const addFailures = addResults.filter(r => r.status === "rejected");
  const removeFailures = removeResults.filter(r => r.status === "rejected");

  if (addFailures.length > 0) {
    const invalidAdd = addFailures.find(f => f.reason?.isInvalidToken);
    throw (invalidAdd || addFailures[0]).reason;
  }
  const invalidRemove = removeFailures.find(f => f.reason?.isInvalidToken);
  if (invalidRemove) {
    throw invalidRemove.reason;
  }

  return {
    added: uniqueAdd.length,
    removed: uniqueRemove.length - removeFailures.length,
    failed: removeFailures.length
  };
}

function buildFcmTopicMessageBody(topic, payload) {
  const data = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (v !== undefined && v !== null) {
      data[k] = String(v);
    }
  }
  const webpush = {
    headers: {
      Urgency: "high",
      TTL: "300"
    }
  };
  if (typeof data.url === "string" && /^https:\/\//i.test(data.url)) {
    webpush.fcm_options = { link: data.url };
  }
  return {
    message: {
      topic,
      data,
      webpush,
      android: {
        priority: "HIGH"
      },
      apns: {
        headers: {
          "apns-priority": "10"
        }
      }
    }
  };
}

async function sendFcmTopicMessage({
  projectId,
  accessToken,
  topic,
  payload,
  fetchImpl = defaultFetch
}) {
  if (!isValidFcmTopic(topic)) {
    throw new Error(`Invalid FCM topic: ${topic}`);
  }
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;
  const body = buildFcmTopicMessageBody(topic, payload);
  return fetchJsonOrThrow(
    url,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(body)
    },
    { fetchImpl, errorLabel: "FCM send failed", jsonFallback: { ok: true } }
  );
}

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
    if (preMins > 0 && st.source !== "hijri" && st.source !== "deeds") {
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
    const tz = TzDate.normalizeTimeZone(timeZone);
    if (!tz) return formatUtcFallbackHHMM(date);
    if (TzDate.isValidDateObj(date)) {
      const parts = TzDate.getZonedClockParts(date, tz);
      if (parts) {
        const h12 = (parts.hour % 12) || 12;
        const hh = h12 < 10 ? `0${h12}` : String(h12);
        const mm = parts.minute < 10 ? `0${parts.minute}` : String(parts.minute);
        return `${hh}:${mm} ${parts.hour >= 12 ? "م" : "ص"}`;
      }
    }
    const fmt = getLocalTimeFormatter(tz);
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

function hasUpcomingHijriOccasionInHorizon(now = new Date(), timezone = "UTC", horizonDays = PRECOMPUTE_HORIZON_DAYS) {
  for (let dayOffset = 1; dayOffset < horizonDays; dayOffset++) {
    const targetDate = TzDate.shiftCalendarDate(now, dayOffset, timezone);
    const civil = TzDate.getCivilDate(targetDate, timezone);
    const dayHijri = resolveHijriCivilDate(civil.year, civil.month, civil.day);
    const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
    if (dayOcc && dayOcc.phase === "day") return true;
    const nextCivil = TzDate.shiftCivilDate(civil, 1);
    const nextNightHijri = resolveHijriCivilDate(nextCivil.year, nextCivil.month, nextCivil.day);
    const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
    if (eveOcc && eveOcc.phase === "eve") return true;
  }
  return false;
}

function chunkDeedsForSlot(deeds, maxBytes = DEED_SLOT_MAX_JSON_BYTES) {
  if (!Array.isArray(deeds) || !deeds.length) return [];
  const chunks = [];
  let current = [];
  let currentBytes = 2; // "[]"
  for (let i = 0; i < deeds.length; i++) {
    const id = deeds[i].id;
    const title = deeds[i].title;
    const entry = { id, t: title };
    let entryBytes = DEED_ENTRY_BYTES_BY_KEY.get(`${id}\0${title}`);
    if (entryBytes === undefined) {
      entryBytes = utf8Encoder.encode(JSON.stringify(entry)).length;
    }
    const nextBytes = currentBytes + (current.length ? 1 : 0) + entryBytes;
    if (current.length > 0 && nextBytes > maxBytes) {
      chunks.push(current);
      current = [entry];
      currentBytes = 2 + entryBytes;
    } else {
      current.push(entry);
      currentBytes = nextBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/**
 * Precomputes upcoming prayer, deed, Hijri occasion, and pre-alert notification rows in UTC (exact second precision)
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
    const targetDates = [];
    const civilDates = [];
    const civilDateKeys = [];
    for (let dayOffset = firstDayOffset; dayOffset < horizonDays; dayOffset++) {
      const targetDate = TzDate.shiftCalendarDate(startDate, dayOffset, timezone);
      const civil = TzDate.getCivilDate(targetDate, timezone);
      targetDates.push(targetDate);
      civilDates.push(civil);
      civilDateKeys.push(civil.key);
    }

    if (civilDateKeys.length > 0) {
      lastCivilDateKey = civilDateKeys[civilDateKeys.length - 1];
      const schedules = AstroEngine.computeMonthSchedules(
        { lat, lng },
        targetDates,
        params,
        timezone ? { timeZone: timezone } : undefined
      );

      for (let i = 0; i < schedules.length; i++) {
        const schedule = schedules[i];
        if (!schedule?.pt) continue;
        const civil = civilDates[i];
        const civilDateKey = civilDateKeys[i];

        for (const st of PUSH_STATIONS) {
          if (st.source === "hijri" || st.source === "deeds") continue;
          const baseTime = st.source === "pt"
            ? schedule.pt?.[st.prop]
            : schedule.sunnah?.[st.prop];
          if (!TzDate.isValidDateObj(baseTime)) continue;
          const offsetMinutes = Number(st.offsetMinutes) || 0;
          const rawTime = offsetMinutes !== 0
            ? new Date(baseTime.getTime() + offsetMinutes * 60_000)
            : baseTime;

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

        const dayHijri = resolveHijriCivilDate(civil.year, civil.month, civil.day);
        const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
        if (dayOcc && dayOcc.phase === "day") {
          const anchor = TzDate.isValidDateObj(schedule.pt.sunrise)
            ? new Date(schedule.pt.sunrise.getTime() + 30 * 60_000)
            : (TzDate.isValidDateObj(schedule.pt.fajr) ? new Date(schedule.pt.fajr.getTime() + 60 * 60_000) : null);
          if (TzDate.isValidDateObj(anchor)) {
            const exactFireSec = Math.round(anchor.getTime() / 1000);
            if (exactFireSec >= minFireSec) {
              const occStationId = `hijri_occ_${dayOcc.month}_${dayOcc.day}`;
              rows.push({
                bucket_id: bucketId,
                topic: buildTopicName(bucketId, "hijri_occasion", 0),
                station_id: occStationId,
                station_name: dayOcc.name,
                is_pre_alert: 0,
                pre_alert_minutes: 0,
                formatted_time: formatLocalTimeArabic(anchor, timezone),
                tag: `${civilDateKey}-${occStationId}`,
                fire_at_utc: exactFireSec
              });
            }
          }
        }

        const nextCivil = TzDate.shiftCivilDate(civil, 1);
        const nextNightHijri = resolveHijriCivilDate(nextCivil.year, nextCivil.month, nextCivil.day);
        const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
        if (eveOcc && eveOcc.phase === "eve" && TzDate.isValidDateObj(schedule.pt.maghrib)) {
          const anchor = new Date(schedule.pt.maghrib.getTime() + 15 * 60_000);
          const exactFireSec = Math.round(anchor.getTime() / 1000);
          if (exactFireSec >= minFireSec) {
            const occStationId = `hijri_occ_${eveOcc.month}_${eveOcc.day}`;
            rows.push({
              bucket_id: bucketId,
              topic: buildTopicName(bucketId, "hijri_occasion", 0),
              station_id: occStationId,
              station_name: eveOcc.name,
              is_pre_alert: 0,
              pre_alert_minutes: 0,
              formatted_time: formatLocalTimeArabic(anchor, timezone),
              tag: `${civilDateKey}-${occStationId}`,
              fire_at_utc: exactFireSec
            });
          }
        }

        if (TIMED_DEEDS_CATALOG.length > 0) {
          const dayMonthLen = dayHijri ? tabularHijriMonthLen(dayHijri.year, dayHijri.month) : 30;
          const nightMonthLen = nextNightHijri ? tabularHijriMonthLen(nextNightHijri.year, nextNightHijri.month) : 30;
          const candidateDeeds = selectCandidateTimedDeeds(dayHijri, nextNightHijri, civil.dow);
          const deedInstances = resolveTimedDeedInstancesForDay({
            items: candidateDeeds,
            schedule,
            dayHijri,
            nextNightHijri,
            civilDow: civil.dow,
            dayMonthLen,
            nightMonthLen
          });
          if (deedInstances.length > 0) {
            const slots = new Map();
            for (let d = 0; d < deedInstances.length; d++) {
              const inst = deedInstances[d];
              const exactFireSec = Math.round(inst.time.getTime() / 1000);
              if (exactFireSec < minFireSec) continue;
              let slot = slots.get(inst.slotKey);
              if (!slot) {
                slot = { fireSec: exactFireSec, rawTime: inst.time, seenIds: new Set(), deeds: [] };
                slots.set(inst.slotKey, slot);
              } else if (exactFireSec < slot.fireSec) {
                slot.fireSec = exactFireSec;
                slot.rawTime = inst.time;
              }
              if (!slot.seenIds.has(inst.id)) {
                slot.seenIds.add(inst.id);
                slot.deeds.push({ id: inst.id, title: inst.title });
              }
            }
            const deedsTopic = buildTopicName(bucketId, "deeds", 0);
            for (const [slotKey, slot] of slots.entries()) {
              const chunks = chunkDeedsForSlot(slot.deeds);
              const formattedTime = formatLocalTimeArabic(slot.rawTime, timezone);
              for (let c = 0; c < chunks.length; c++) {
                const slotStationId = c === 0 ? `deeds_slot_${slotKey}` : `deeds_slot_${slotKey}_p${c + 1}`;
                rows.push({
                  bucket_id: bucketId,
                  topic: deedsTopic,
                  station_id: slotStationId,
                  station_name: JSON.stringify(chunks[c]),
                  is_pre_alert: 0,
                  pre_alert_minutes: 0,
                  formatted_time: formattedTime,
                  tag: `${civilDateKey}-${slotStationId}`,
                  fire_at_utc: slot.fireSec
                });
              }
            }
          }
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
  const stationId = typeof row.station_id === "string" ? row.station_id : "";
  if (stationId.startsWith("deeds_slot_")) {
    let parsedDeeds = [];
    try {
      const raw = JSON.parse(row.station_name || "[]");
      if (Array.isArray(raw)) parsedDeeds = raw;
    } catch {}
    const first = parsedDeeds[0] && typeof parsedDeeds[0] === "object" ? parsedDeeds[0] : null;
    const firstTitle = typeof first?.t === "string" && first.t.trim() ? first.t.trim() : "";
    const firstId = first?.id ? String(first.id) : "";
    const slotMatch = /^deeds_slot_(.+?)(?:_p\d+)?$/.exec(stationId);
    const slotKey = slotMatch ? slotMatch[1] : stationId;
    return {
      title: firstTitle ? `إعمالي — ${firstTitle}` : "إعمالي — الأعمال المستحبة",
      body: firstTitle
        ? (row.formatted_time ? `حان الآن وقت ${firstTitle} (${row.formatted_time})` : `حان الآن وقت ${firstTitle}`)
        : "حان الآن وقت الأعمال المستحبة",
      tag: row.tag,
      stationId,
      stationName: firstTitle || "الأعمال المستحبة",
      slotKey,
      deeds: row.station_name,
      isDeedBatch: "1",
      isPreAlert: "0",
      preAlertMinutes: "0",
      formattedTime: row.formatted_time,
      fireAtUtc: String(row.fire_at_utc),
      alertKind: "dua",
      url: firstId ? `/aml?id=${firstId}` : "/"
    };
  }
  if (stationId.startsWith("hijri_occ_")) {
    const occMatch = /^hijri_occ_(\d+)_(\d+)$/.exec(stationId);
    const occ = occMatch ? MAJOR_HIJRI_OCCASION_MAP.get(`${occMatch[1]}-${occMatch[2]}`) : null;
    const occKey = occ ? `${occ.month}-${occ.day}` : (occMatch ? `${occMatch[1]}-${occMatch[2]}` : "");
    const occPhase = occ?.phase || "day";
    return {
      title: HIJRI_OCCASION_TITLE,
      body: `${row.station_name} — اضغط لاستعراض الأعمال المستحبة`,
      tag: row.tag,
      stationId,
      stationName: row.station_name,
      isPreAlert: "0",
      preAlertMinutes: "0",
      isHijriOccasion: "1",
      formattedTime: row.formatted_time,
      fireAtUtc: String(row.fire_at_utc),
      alertKind: "dua",
      url: buildHijriOccasionFocusUrl(occKey, occPhase)
    };
  }
  const isPreAlert = Boolean(row.is_pre_alert);
  const preMins = Number(row.pre_alert_minutes) || 0;
  const fastingType = typeof row.fasting_type === "string" ? row.fasting_type : "";
  const { title, body, url, alertKind } = buildStationNotificationCopy({
    stationId,
    stationName: row.station_name,
    formattedTime: row.formatted_time,
    isPreAlert,
    preAlertMinutes: preMins,
    fastingType
  });

  return {
    title,
    body,
    tag: row.tag,
    stationId,
    stationName: row.station_name,
    isPreAlert: isPreAlert ? "1" : "0",
    preAlertMinutes: String(preMins),
    formattedTime: row.formatted_time,
    fireAtUtc: String(row.fire_at_utc),
    alertKind,
    ...(fastingType ? { fastingType } : {}),
    url
  };
}

const SCHEDULE_INSERT_PREFIX =
  "INSERT OR IGNORE INTO push_schedules (bucket_id, topic, station_id, station_name, is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc, status) VALUES ";
const SCHEDULE_ROW_PLACEHOLDER = "(?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')";

/**
 * Builds the D1 prepared statements to upsert precomputed schedule rows and update
 * `push_buckets.schedule_through_utc`, packing up to 11 rows (99 bound params <= D1's
 * 100-param limit) per multi-row `INSERT OR IGNORE` statement.
 */
function buildBucketScheduleStatements(db, bucketId, rows, scheduleThroughUtc, nowSec = Math.floor(Date.now() / 1000)) {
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

  return stmts;
}

/**
 * Upserts precomputed schedule rows and updates `push_buckets.schedule_through_utc`
 * in chunked `db.batch()` calls (`<= D1_REPLENISH_BATCH_STMTS` statements per batch),
 * packing up to 11 rows (99 bound params <= D1's 100-param limit) per multi-row `INSERT OR IGNORE`.
 */
async function persistBucketSchedules(db, bucketId, rows, scheduleThroughUtc, nowSec = Math.floor(Date.now() / 1000)) {
  const stmts = buildBucketScheduleStatements(db, bucketId, rows, scheduleThroughUtc, nowSec);
  for (let off = 0; off < stmts.length; off += D1_REPLENISH_BATCH_STMTS) {
    await db.batch(stmts.slice(off, off + D1_REPLENISH_BATCH_STMTS));
  }
  return rows.length;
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
  const windowStartSec = minuteStartSec - MAX_STALE_SEC;
  const windowEndSec = minuteStartSec + MINUTE_WINDOW_SEC;
  const nowSec = Math.floor(nowFn() / 1000);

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
  const pendingOutcomes = [];
  const markGroupExpired = group => {
    for (const item of group.items) {
      expired++;
      pendingOutcomes.push({
        id: item.id,
        status: "failed",
        sentAtUtc: null,
        errorMessage: "Expired before dispatch"
      });
    }
  };
  for (const group of groups) {
    if (group.fireAtUtc * 1000 - preCheckMs < -MAX_STALE_SEC * 1000) {
      markGroupExpired(group);
    } else {
      activeGroups.push(group);
    }
  }

  if (!activeGroups.length) {
    if (pendingOutcomes.length) {
      await markScheduleOutcomes(db, pendingOutcomes);
    }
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

  try {
    for (const group of activeGroups) {
      const targetMs = group.fireAtUtc * 1000;
      const delayMs = targetMs - nowFn();

      if (delayMs < -MAX_STALE_SEC * 1000) {
        markGroupExpired(group);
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
      for (let i = 0; i < group.items.length; i++) {
        const item = group.items[i];
        const res = dispatchResults[i];
        if (res.status === "fulfilled") {
          sent++;
          pendingOutcomes.push({
            id: item.id,
            status: "sent",
            sentAtUtc: dispatchedAtSec,
            errorMessage: null
          });
        } else {
          failed++;
          pendingOutcomes.push({
            id: item.id,
            status: "failed",
            sentAtUtc: null,
            errorMessage: String(res.reason?.message || res.reason || "FCM send failed").slice(0, 240)
          });
        }
      }
    }
  } finally {
    if (pendingOutcomes.length) {
      await markScheduleOutcomes(db, pendingOutcomes);
    }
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
async function replenishAndCleanupSchedules(env, {
  now = new Date(),
  cpuBudgetMs = REPLENISH_CPU_BUDGET_MS,
  nowMsFn = defaultNowMs
} = {}) {
  const db = env?.DB;
  if (!db) {
    return {
      configured: false,
      replenishedBuckets: 0,
      insertedRows: 0,
      prunedRows: 0,
      prunedBuckets: 0,
      stoppedEarly: false
    };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const cleanupCutoffSec = nowSec - CLEANUP_RETENTION_SEC;
  const inactiveBucketCutoffSec = nowSec - INACTIVE_BUCKET_RETENTION_SEC;
  const thresholdIso = getReplenishThresholdIso(now);

  const pruneRowsStmt = db.prepare(
    `DELETE FROM push_schedules WHERE fire_at_utc < ?`
  ).bind(cleanupCutoffSec);

  const pruneBucketsStmt = db.prepare(
    `DELETE FROM push_buckets WHERE subscriber_count <= 0 AND last_active_utc < ?`
  ).bind(inactiveBucketCutoffSec);

  const dueBucketsStmt = db.prepare(`
    SELECT bucket_id, lat, lng, timezone, calc_settings_json, pre_offsets_json, schedule_through_utc
    FROM push_buckets
    WHERE subscriber_count > 0
      AND COALESCE(schedule_through_utc, '') < ?
    ORDER BY COALESCE(schedule_through_utc, '') ASC
    LIMIT ?
  `).bind(thresholdIso, REPLENISH_BUCKET_LIMIT);

  const [pruneRowsRes, pruneBucketsRes, dueBucketsRes] = await db.batch([
    pruneRowsStmt,
    pruneBucketsStmt,
    dueBucketsStmt
  ]);

  const buckets = Array.isArray(dueBucketsRes?.results) ? dueBucketsRes.results : [];
  const budgetMs = Number.isFinite(cpuBudgetMs) ? Math.max(0, cpuBudgetMs) : Infinity;
  let replenishedBuckets = 0;
  let insertedRows = 0;
  let computeMs = 0;
  let stoppedEarly = false;
  let pendingStmts = [];

  for (const b of buckets) {
    if (replenishedBuckets > 0 && computeMs >= budgetMs) {
      stoppedEarly = true;
      break;
    }

    const computeStartMs = nowMsFn();
    let calcSettings = {};
    try { calcSettings = JSON.parse(b.calc_settings_json || "{}"); } catch {}
    const preOffsets = parsePreOffsetsJson(b.pre_offsets_json);
    const startDayOffset = computeIncrementalStartDayOffset(b.schedule_through_utc, now, b.timezone);
    if (startDayOffset >= PRECOMPUTE_HORIZON_DAYS) {
      computeMs += Math.max(0, nowMsFn() - computeStartMs);
      continue;
    }

    const { rows, scheduleThroughUtc } = precomputeBucketSchedules({
      bucketId: b.bucket_id,
      lat: Number(b.lat),
      lng: Number(b.lng),
      timezone: b.timezone,
      calcSettings,
      preOffsets,
      startDate: now,
      startDayOffset,
      horizonDays: PRECOMPUTE_HORIZON_DAYS
    });
    const bucketStmts = buildBucketScheduleStatements(db, b.bucket_id, rows, scheduleThroughUtc, nowSec);
    computeMs += Math.max(0, nowMsFn() - computeStartMs);

    if (bucketStmts.length > D1_REPLENISH_BATCH_STMTS) {
      if (pendingStmts.length > 0) {
        await db.batch(pendingStmts);
        pendingStmts = [];
      }
      for (let off = 0; off < bucketStmts.length; off += D1_REPLENISH_BATCH_STMTS) {
        await db.batch(bucketStmts.slice(off, off + D1_REPLENISH_BATCH_STMTS));
      }
    } else {
      if (pendingStmts.length > 0 && pendingStmts.length + bucketStmts.length > D1_REPLENISH_BATCH_STMTS) {
        await db.batch(pendingStmts);
        pendingStmts = [];
      }
      pendingStmts.push(...bucketStmts);
      if (pendingStmts.length >= D1_REPLENISH_BATCH_STMTS) {
        await db.batch(pendingStmts);
        pendingStmts = [];
      }
    }
    insertedRows += rows.length;
    replenishedBuckets++;
  }

  if (pendingStmts.length > 0) {
    await db.batch(pendingStmts);
  }

  return {
    configured: true,
    replenishedBuckets,
    insertedRows,
    prunedRows: Number(pruneRowsRes?.meta?.changes || 0),
    prunedBuckets: Number(pruneBucketsRes?.meta?.changes || 0),
    stoppedEarly
  };
}

export {
  DAILY_REPLENISH_CRON,
  PRECOMPUTE_HORIZON_DAYS,
  PUSH_STATIONS,
  DAILY_PUSH_STATION_COUNT,
  TIMED_DEEDS_CATALOG,
  chunkDeedsForSlot,
  MAX_WAIT_MS,
  MAX_STALE_SEC,
  SENDING_LEASE_SEC,
  MAX_DUE_ROWS_PER_RUN,
  REPLENISH_BUCKET_LIMIT,
  D1_REPLENISH_BATCH_STMTS,
  REPLENISH_CPU_BUDGET_MS,
  defaultFetch,
  parseServiceAccount,
  signGoogleServiceAccountJwt,
  getFcmAccessToken,
  resetFcmTokenCache,
  registerWebPushForFcmToken,
  isValidFcmTopic,
  updateFcmTopicSubscriptions,
  buildFcmTopicMessageBody,
  sendFcmTopicMessage,
  normalizeBucketInput,
  computeBucketId,
  resolveSubscribedTopics,
  formatLocalTimeArabic,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  getReplenishThresholdIso,
  computeIncrementalStartDayOffset,
  hasUpcomingHijriOccasionInHorizon,
  precomputeBucketSchedules,
  buildPushNotificationPayload,
  buildBucketScheduleStatements,
  persistBucketSchedules,
  claimDueSchedules,
  dispatchDueSchedules,
  replenishAndCleanupSchedules
};
