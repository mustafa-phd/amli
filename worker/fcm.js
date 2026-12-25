/**
 * Zero-dependency Firebase Cloud Messaging (FCM) HTTP v1 + Web Crypto RS256 OAuth2 client
 * for Cloudflare Workers.
 *
 * Uses standard Web Crypto (`crypto.subtle`) to mint Google OAuth2 access tokens from a
 * Firebase Service Account JSON secret, exchanges standard Web Push subscriptions for FCM
 * registration tokens via Firebase Installations + FCM Registrations APIs, manages FCM
 * Topic subscriptions via the Instance ID batch API, and dispatches high-priority FCM
 * HTTP v1 messages.
 */

const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_MESSAGING_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const IID_BATCH_ADD_URL = "https://iid.googleapis.com/iid/v1:batchAdd";
const IID_BATCH_REMOVE_URL = "https://iid.googleapis.com/iid/v1:batchRemove";
const TOKEN_REFRESH_MARGIN_MS = 60_000;

// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Cloudflare Workers (workerd).
const defaultFetch = (...args) => globalThis.fetch(...args);

let cachedAccessToken = null;
let cachedTokenExpiresAtMs = 0;
let cachedServiceAccountEmail = "";
let cachedPrivateKeyPem = "";
let cachedPrivateKeyCryptoImpl = null;
let cachedPrivateKeyPromise = null;

function resetFcmTokenCache() {
  cachedAccessToken = null;
  cachedTokenExpiresAtMs = 0;
  cachedServiceAccountEmail = "";
  cachedPrivateKeyPem = "";
  cachedPrivateKeyCryptoImpl = null;
  cachedPrivateKeyPromise = null;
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
    cachedPrivateKeyPromise &&
    cachedPrivateKeyPem === pem &&
    cachedPrivateKeyCryptoImpl === cryptoImpl
  ) {
    return cachedPrivateKeyPromise;
  }
  const keyData = pemToArrayBuffer(pem);
  const promise = cryptoImpl.subtle.importKey(
    "pkcs8",
    keyData,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  cachedPrivateKeyPem = pem;
  cachedPrivateKeyCryptoImpl = cryptoImpl;
  cachedPrivateKeyPromise = promise;
  promise.catch(() => {
    if (cachedPrivateKeyPromise === promise) {
      cachedPrivateKeyPem = "";
      cachedPrivateKeyCryptoImpl = null;
      cachedPrivateKeyPromise = null;
    }
  });
  return promise;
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

const VALID_TOPIC_RE = /^[a-zA-Z0-9\-_.~%]{1,250}$/;

function isValidFcmTopic(topic) {
  return typeof topic === "string" && VALID_TOPIC_RE.test(topic);
}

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
  return fetchJsonOrThrow(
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
  const failures = results.filter(r => r.status === "rejected");
  if (failures.length > 0 && failures.length === results.length) {
    throw failures[0].reason;
  }
  return {
    added: uniqueAdd.length,
    removed: uniqueRemove.length,
    failed: failures.length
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

export {
  parseServiceAccount,
  signGoogleServiceAccountJwt,
  getFcmAccessToken,
  resetFcmTokenCache,
  registerWebPushForFcmToken,
  isValidFcmTopic,
  updateFcmTopicSubscriptions,
  buildFcmTopicMessageBody,
  sendFcmTopicMessage
};
