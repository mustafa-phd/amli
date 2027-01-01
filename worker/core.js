/**
 * Lean hot-path runtime for amli Cloudflare Worker push API & Cron triggers:
 * - Subrequest budget enforcement (<= 45 external fetches per Worker invocation)
 * - Lazy D1 schema recovery (`withD1SchemaRecovery` / `ensureD1Schema`)
 * - Zero-dependency FCM HTTP v1 + Web Crypto RS256 OAuth2 client & IID topic sync
 * - Second-level precision per-minute Cron dispatcher (`dispatchDueSchedules`)
 * - Daily schedule replenishment & cleanup (`replenishAndCleanupSchedules`, dynamically importing `./precompute.js` only when due buckets need rows)
 */
import TzDate, { normalizeCalcSettings, serializeNormalizedCalcSettingsKey } from "../assets/js/tz-calc.js";
import { normalizeAlertPrefs } from "../assets/js/state.js";
import {
  buildTopicName,
  resolveTopicStationId,
  buildHijriOccasionNotificationPayload,
  NAWAFIL_ALERT_STATION_IDS,
  REMOVED_PUSH_STATION_IDS,
  PUSH_STATIONS,
  VALID_PRE_ALERT_OFFSETS,
  normalizePushHijriOffset,
  EXCUSED_MUTE_STATION_IDS,
  buildStationNotificationCopy,
  buildTimedDeedNotificationCopy
} from "../assets/js/alert-rules.js";

const trimStr = val => (typeof val === "string" ? val.trim() : "");

function toSqlStringList(ids) {
  return Array.from(ids, id => `'${id}'`).join(", ");
}

const OBLIGATORY_PRIORITY_STATIONS = new Set(["subh", "dhuhr", "asr", "maghrib", "isha"]);
const NAFILAH_STATION_SET = new Set(NAWAFIL_ALERT_STATION_IDS);
const REMOVED_PUSH_STATION_IDS_SQL = toSqlStringList(REMOVED_PUSH_STATION_IDS);
const NAWAFIL_ALERT_STATION_IDS_SQL = toSqlStringList(NAWAFIL_ALERT_STATION_IDS);
const OBLIGATORY_PRIORITY_STATIONS_SQL = toSqlStringList(OBLIGATORY_PRIORITY_STATIONS);
const CLOCK_STANDALONE_DEED_IDS = new Set([
  304,
  449, 450, 451, 452, 453, 454, 455, 456, 457, 458, 459, 460,
  503
]);
const CLOCK_STANDALONE_DEED_IDS_SQL = Array.from(CLOCK_STANDALONE_DEED_IDS).join(", ");
const CLOCK_STANDALONE_DEEDS_MATCH_SQL = `json_valid(station_name) AND json_type(station_name) = 'array' AND EXISTS (SELECT 1 FROM json_each(station_name) WHERE json_type(value) = 'object' AND CAST(json_extract(value, '$.id') AS INTEGER) IN (${CLOCK_STANDALONE_DEED_IDS_SQL}) AND json_extract(value, '$.id') + 0 = CAST(json_extract(value, '$.id') AS INTEGER))`;
const utf8Encoder = new TextEncoder();

const DAILY_REPLENISH_CRON = "15 2,6,10,14,18,22 * * *";
const CURRENT_SCHEDULE_SCHEMA_VERSION = 1;
const PRECOMPUTE_HORIZON_DAYS = 21;
const REPLENISH_THRESHOLD_DAYS = 14;
const CLEANUP_RETENTION_SEC = 3 * 24 * 3600;
const INACTIVE_BUCKET_RETENTION_SEC = 30 * 24 * 3600;
const STALE_BUCKET_RETENTION_SEC = 60 * 24 * 3600;

const MINUTE_WINDOW_SEC = 60;
const MAX_WAIT_MS = 58_000;
const MAX_STALE_SEC = 180;
const SENDING_LEASE_SEC = 90;
const MAX_SUBREQUESTS_PER_INVOCATION = 45;
const MAX_DUE_ROWS_PER_RUN = Math.max(1, MAX_SUBREQUESTS_PER_INVOCATION - 2); // reserves 2 subrequests for cold OAuth2 + 1 forced 401 refresh (43 at 45)
const MAX_D1_QUERIES_PER_INVOCATION = 45; // safely below Cloudflare D1 Free Tier's 50-query limit per invocation
const D1_BULK_INSERT_MAX_ROWS = 200; // set-based json_each bulk statements stay well under D1 100KB SQL & 1MB param limits
const D1_BULK_INSERT_MAX_BYTES = 64 * 1024;
const REPLENISH_BUCKET_LIMIT = 200;
const D1_REPLENISH_BATCH_STMTS = 24;
const REPLENISH_MAX_BUCKET_DAYS_PER_RUN = 18; // keeps daily replenish under 10ms Free Tier CPU
const REPLENISH_MAX_ROWS_PER_RUN = 1000;
const CLEANUP_MAX_EXPIRED_ROWS_PER_RUN = 1000;
const CLEANUP_MAX_STALE_SUBSCRIBERS_PER_RUN = 500;
const CLEANUP_MAX_INACTIVE_BUCKETS_PER_RUN = 2;
const CLEANUP_MAX_EMPTY_SCHEDULE_ROWS_PER_RUN = 1000;
const CIVIL_DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FCM_MESSAGING_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const IID_BATCH_ADD_URL = "https://iid.googleapis.com/iid/v1:batchAdd";
const IID_BATCH_REMOVE_URL = "https://iid.googleapis.com/iid/v1:batchRemove";
const IID_INFO_URL_PREFIX = "https://iid.googleapis.com/iid/info/";
const TOKEN_REFRESH_MARGIN_MS = 60_000;
const VALID_TOPIC_RE = /^[a-zA-Z0-9\-_.~%]{1,250}$/;

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));
// Always invoke globalThis.fetch with globalThis as receiver to avoid
// `TypeError: Illegal invocation` in Cloudflare Workers (workerd).
const defaultFetch = (...args) => globalThis.fetch(...args);

function createBudgetExhaustedError(message = "Worker subrequest budget exhausted") {
  const err = new Error(message);
  err.code = "SUBREQUEST_BUDGET_EXHAUSTED";
  err.isBudgetExhausted = true;
  err.isRetryable = true;
  return err;
}

function createInvocationBudget(limit, defaultLimit, { allowInfinity = false, includeRecord = false } = {}) {
  const hardLimit = allowInfinity && limit === Infinity
    ? Infinity
    : (Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : defaultLimit);
  let used = 0;
  const toCount = count => Math.max(0, Math.trunc(Number(count) || 0));

  const budget = {
    get limit() { return hardLimit; },
    get used() { return used; },
    remaining() { return hardLimit === Infinity ? Infinity : Math.max(0, hardLimit - used); },
    canConsume(count = 1) { return used + toCount(count) <= hardLimit; },
    consume(count = 1) {
      const n = toCount(count);
      if (used + n > hardLimit) return false;
      used += n;
      return true;
    }
  };
  if (includeRecord) {
    budget.record = (count = 1) => (used += toCount(count));
  }
  return budget;
}

/**
 * Tracks external fetch subrequests within a single Worker invocation to stay
 * safely below Cloudflare Workers Free Tier's 50-subrequest hard ceiling.
 */
function createSubrequestBudget(limit = MAX_SUBREQUESTS_PER_INVOCATION) {
  const budget = createInvocationBudget(limit, MAX_SUBREQUESTS_PER_INVOCATION);
  budget.wrapFetch = (fetchImpl = defaultFetch) => {
    if (fetchImpl && fetchImpl._subrequestBudget === budget) return fetchImpl;
    const wrapped = (...args) => (
      budget.consume(1) ? fetchImpl(...args) : Promise.reject(createBudgetExhaustedError())
    );
    wrapped._subrequestBudget = budget;
    return wrapped;
  };
  return budget;
}

/**
 * Tracks D1 SQL statements executed within a single Worker invocation to stay
 * safely below Cloudflare D1 Free Tier's 50-query hard ceiling.
 */
function createD1QueryBudget(limit = MAX_D1_QUERIES_PER_INVOCATION) {
  return createInvocationBudget(limit, MAX_D1_QUERIES_PER_INVOCATION, { allowInfinity: true, includeRecord: true });
}

const ensuredD1Schemas = new WeakMap();

const D1_POST_ALTER_INDEX_SQL = Object.freeze([
  `CREATE INDEX IF NOT EXISTS idx_push_buckets_active_schema ON push_buckets (schedule_schema_version, COALESCE(schedule_through_utc, '')) WHERE subscriber_count > 0`
]);

const D1_SCHEMA_INIT_BASE_SQL = Object.freeze([
  `CREATE TABLE IF NOT EXISTS push_buckets (
    bucket_id TEXT PRIMARY KEY,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    timezone TEXT NOT NULL,
    city_label TEXT NOT NULL DEFAULT '',
    calc_settings_json TEXT NOT NULL,
    pre_offsets_json TEXT NOT NULL DEFAULT '[]',
    subscriber_count INTEGER NOT NULL DEFAULT 1,
    schedule_through_utc TEXT,
    created_at_utc INTEGER NOT NULL,
    updated_at_utc INTEGER NOT NULL,
    last_active_utc INTEGER NOT NULL,
    hijri_offset INTEGER NOT NULL DEFAULT 0,
    schedule_schema_version INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS push_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    station_id TEXT NOT NULL,
    station_name TEXT NOT NULL,
    is_pre_alert INTEGER NOT NULL DEFAULT 0,
    pre_alert_minutes INTEGER NOT NULL DEFAULT 0,
    formatted_time TEXT NOT NULL,
    tag TEXT NOT NULL,
    fire_at_utc INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    claimed_at_utc INTEGER,
    sent_at_utc INTEGER,
    error_message TEXT,
    fasting_type TEXT NOT NULL DEFAULT '',
    UNIQUE(topic, tag),
    FOREIGN KEY (bucket_id) REFERENCES push_buckets(bucket_id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS push_bucket_subscribers (
    bucket_id TEXT NOT NULL,
    subscriber_hash TEXT NOT NULL,
    updated_at_utc INTEGER NOT NULL,
    PRIMARY KEY (bucket_id, subscriber_hash),
    FOREIGN KEY (bucket_id) REFERENCES push_buckets(bucket_id) ON DELETE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS idx_push_schedules_due ON push_schedules (status, fire_at_utc)`,
  `CREATE INDEX IF NOT EXISTS idx_push_schedules_fire_at ON push_schedules (fire_at_utc)`,
  `CREATE INDEX IF NOT EXISTS idx_push_schedules_bucket_station ON push_schedules (bucket_id, fire_at_utc, station_id)`,
  `DROP INDEX IF EXISTS idx_push_schedules_bucket`,
  `CREATE INDEX IF NOT EXISTS idx_push_buckets_last_active ON push_buckets (last_active_utc, subscriber_count)`,
  `DROP INDEX IF EXISTS idx_push_buckets_inactive`,
  `CREATE INDEX IF NOT EXISTS idx_push_buckets_active_due ON push_buckets (COALESCE(schedule_through_utc, '')) WHERE subscriber_count > 0`,
  `CREATE INDEX IF NOT EXISTS idx_push_buckets_empty_scheduled ON push_buckets (bucket_id) WHERE subscriber_count <= 0 AND schedule_through_utc IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_updated_at ON push_bucket_subscribers (updated_at_utc, bucket_id)`,
  `CREATE INDEX IF NOT EXISTS idx_push_bucket_subscribers_bucket_updated_at ON push_bucket_subscribers (bucket_id, updated_at_utc)`,
  `PRAGMA table_info(push_buckets)`,
  `PRAGMA table_info(push_schedules)`
]);

const D1_SCHEMA_INIT_SQL = Object.freeze([
  D1_SCHEMA_INIT_BASE_SQL[0],
  ...D1_POST_ALTER_INDEX_SQL,
  ...D1_SCHEMA_INIT_BASE_SQL.slice(1)
]);

const D1_REQUIRED_COLUMNS = Object.freeze([
  Object.freeze({
    table: "push_buckets",
    pragmaOffsetFromEnd: 2,
    columns: Object.freeze([
      {
        name: "hijri_offset",
        alterSql: "ALTER TABLE push_buckets ADD COLUMN hijri_offset INTEGER NOT NULL DEFAULT 0"
      },
      {
        name: "schedule_schema_version",
        alterSql: "ALTER TABLE push_buckets ADD COLUMN schedule_schema_version INTEGER NOT NULL DEFAULT 0"
      }
    ])
  }),
  Object.freeze({
    table: "push_schedules",
    pragmaOffsetFromEnd: 1,
    columns: Object.freeze([
      {
        name: "fasting_type",
        alterSql: "ALTER TABLE push_schedules ADD COLUMN fasting_type TEXT NOT NULL DEFAULT ''"
      }
    ])
  })
]);

function extractPragmaColumnNames(result) {
  const rows = Array.isArray(result?.results) ? result.results : (Array.isArray(result) ? result : []);
  const names = new Set();
  for (let i = 0; i < rows.length; i++) {
    const colName = rows[i]?.name;
    if (typeof colName === "string" && colName) {
      names.add(colName.toLowerCase());
    }
  }
  return names;
}

function isD1SchemaError(err) {
  return /(?:no such (?:table|column)|has no column named)/i.test(String(err?.message || err || ""));
}

const runD1SqlStatement = (db, sql, d1Budget) => {
  if (d1Budget) d1Budget.record(1);
  return db.prepare(sql).run();
};
const prepareBoundSqlChunks = (db, sql, jsonChunks) => jsonChunks.map(payload => db.prepare(sql).bind(payload));

async function execD1SchemaStatements(db, sqlList, d1Budget) {
  const stmts = sqlList.map(sql => db.prepare(sql));
  if (d1Budget) d1Budget.record(stmts.length);
  if (typeof db.batch === "function") {
    return db.batch(stmts);
  }
  const results = [];
  for (let i = 0; i < stmts.length; i++) {
    const stmt = stmts[i];
    results.push(typeof stmt.all === "function" ? await stmt.all() : await stmt.run());
  }
  return results;
}

async function runD1SchemaMigration(db, { d1Budget = null } = {}) {
  let initResults;
  let deferredPostAlterIndexes = false;
  try {
    initResults = await execD1SchemaStatements(db, D1_SCHEMA_INIT_SQL, d1Budget);
  } catch (err) {
    if (!isD1SchemaError(err)) throw err;
    deferredPostAlterIndexes = true;
    initResults = await execD1SchemaStatements(db, D1_SCHEMA_INIT_BASE_SQL.slice(1), d1Budget);
  }

  const alterSqls = [];
  for (const spec of D1_REQUIRED_COLUMNS) {
    const existingCols = extractPragmaColumnNames(initResults?.[initResults.length - spec.pragmaOffsetFromEnd]);
    if (existingCols.size === 0) continue;
    for (const col of spec.columns) {
      if (!existingCols.has(col.name)) alterSqls.push(col.alterSql);
    }
  }

  for (let i = 0; i < alterSqls.length; i++) {
    try {
      await runD1SqlStatement(db, alterSqls[i], d1Budget);
    } catch (err) {
      if (!/duplicate column name/i.test(String(err?.message || err || ""))) throw err;
    }
  }

  if (deferredPostAlterIndexes) {
    for (let i = 0; i < D1_POST_ALTER_INDEX_SQL.length; i++) {
      await runD1SqlStatement(db, D1_POST_ALTER_INDEX_SQL[i], d1Budget);
    }
  }
}

/**
 * Ensures the D1 database has all required tables, columns, and indexes across
 * migrations 0001..0011. Cached per `db` instance in a module-level `WeakMap`
 * so warm requests short-circuit at 0ms; transient errors clear the entry to retry.
 */
function ensureD1Schema(db, options = {}) {
  if (!db || (typeof db !== "object" && typeof db !== "function") || typeof db.prepare !== "function") {
    return Promise.resolve();
  }
  const cached = ensuredD1Schemas.get(db);
  if (cached) return cached;

  const runPromise = (async () => {
    try {
      await runD1SchemaMigration(db, options);
    } catch (err) {
      if (ensuredD1Schemas.get(db) === runPromise) {
        ensuredD1Schemas.delete(db);
      }
      throw err;
    }
  })();

  ensuredD1Schemas.set(db, runPromise);
  return runPromise;
}

/**
 * Runs a D1 operation directly without eager DDL round-trips on cold isolates.
 * Only if D1 throws a missing-table or missing-column error does it run
 * `ensureD1Schema(db)` and retry `operation()` once.
 */
async function withD1SchemaRecovery(db, operation, { d1Budget = null } = {}) {
  try {
    return await operation();
  } catch (err) {
    if (!isD1SchemaError(err)) throw err;
    await ensureD1Schema(db, { d1Budget });
    return await operation();
  }
}

let cachedAccessToken = null;
let cachedTokenExpiresAtMs = 0;
let cachedServiceAccountEmail = "";

function createCryptoKeyCache(importFn) {
  let cachedPem = "";
  let cachedCryptoImpl = null;
  let cachedKey = null;
  return {
    async get(pem, cryptoImpl = globalThis.crypto) {
      if (cachedKey && cachedPem === pem && cachedCryptoImpl === cryptoImpl) {
        return cachedKey;
      }
      const key = await importFn(pem, cryptoImpl);
      cachedPem = pem;
      cachedCryptoImpl = cryptoImpl;
      cachedKey = key;
      return key;
    },
    clear() {
      cachedPem = "";
      cachedCryptoImpl = null;
      cachedKey = null;
    }
  };
}

const hmacKeyCache = createCryptoKeyCache((privateKeyPem, cryptoImpl) =>
  cryptoImpl.subtle.importKey(
    "raw",
    utf8Encoder.encode(String(privateKeyPem || "")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  )
);

const rs256KeyCache = createCryptoKeyCache((pem, cryptoImpl) =>
  cryptoImpl.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(pem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  )
);

function invalidateFcmAccessToken(staleToken = null) {
  if (staleToken && cachedAccessToken !== staleToken) return false;
  const hadToken = Boolean(cachedAccessToken || cachedTokenExpiresAtMs || cachedServiceAccountEmail);
  cachedAccessToken = null;
  cachedTokenExpiresAtMs = 0;
  cachedServiceAccountEmail = "";
  return hadToken;
}

function resetFcmTokenCache() {
  invalidateFcmAccessToken();
  rs256KeyCache.clear();
  hmacKeyCache.clear();
}

async function signHmacPayload(privateKeyPem, payload, cryptoImpl = globalThis.crypto) {
  const key = await hmacKeyCache.get(privateKeyPem, cryptoImpl);
  const sig = await cryptoImpl.subtle.sign("HMAC", key, utf8Encoder.encode(payload));
  return bytesToBase64Url(new Uint8Array(sig));
}

async function signBucketProof(privateKeyPem, bucketId, fcmToken, cryptoImpl = globalThis.crypto) {
  if (!privateKeyPem || !bucketId || !fcmToken) return "";
  return signHmacPayload(privateKeyPem, `amli-bucket-proof-v1:${bucketId}:${fcmToken}`, cryptoImpl);
}

async function hashSubscriberToken(privateKeyPem, fcmToken, cryptoImpl = globalThis.crypto) {
  if (!privateKeyPem || !fcmToken) return "";
  return signHmacPayload(privateKeyPem, `amli-subscriber-hash-v1:${fcmToken}`, cryptoImpl);
}

async function verifyBucketProof(privateKeyPem, bucketId, fcmToken, proof, cryptoImpl = globalThis.crypto) {
  const cleanProof = trimStr(proof);
  if (!cleanProof || !privateKeyPem || !bucketId || !fcmToken) {
    return false;
  }
  try {
    const expected = await signBucketProof(privateKeyPem, bucketId, fcmToken, cryptoImpl);
    const a = utf8Encoder.encode(expected);
    const b = utf8Encoder.encode(cleanProof);
    if (a.length === 0 || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  } catch {
    return false;
  }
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
  return bytesToBase64Url(utf8Encoder.encode(str));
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
  const projectId = trimStr(obj?.project_id);
  const clientEmail = trimStr(obj?.client_email);
  if (
    !obj ||
    typeof obj !== "object" ||
    !projectId ||
    !clientEmail ||
    typeof obj.private_key !== "string" ||
    !obj.private_key.includes("PRIVATE KEY")
  ) {
    return null;
  }
  return {
    projectId,
    clientEmail,
    privateKey: obj.private_key.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n")
  };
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
  const key = await rs256KeyCache.get(serviceAccount.privateKey, cryptoImpl);
  const signature = await cryptoImpl.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    utf8Encoder.encode(signingInput)
  );
  return `${signingInput}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

async function fetchJsonOrThrow(url, init, { fetchImpl = defaultFetch, errorLabel, jsonFallback } = {}) {
  const res = await fetchImpl(url, init);
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    const err = new Error(`${errorLabel} (${res.status}): ${errText.slice(0, 200)}`);
    err.status = res.status;
    throw err;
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

  if (forceRefresh && cachedServiceAccountEmail === serviceAccount.clientEmail) {
    invalidateFcmAccessToken();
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

function assertValidFcmTopic(topic, label = "Invalid FCM topic") {
  if (!isValidFcmTopic(topic)) {
    const err = new Error(`${label}: ${topic}`);
    err.isValidationError = true;
    throw err;
  }
}

function uniqueValidTopics(topics) {
  return Array.isArray(topics) ? Array.from(new Set(topics.filter(isValidFcmTopic))) : [];
}

const INVALID_IID_TOKEN_ERRORS = new Set(["NOT_FOUND", "INVALID_ARGUMENT", "UNREGISTERED"]);

function createIidError(message, { status = 0, rawErr = "" } = {}) {
  const err = new Error(message);
  if (status) err.status = status;
  if (rawErr) {
    err.iidError = rawErr;
    err.code = rawErr;
  }
  if (status === 404 || (rawErr && INVALID_IID_TOKEN_ERRORS.has(rawErr.toUpperCase()))) {
    err.isInvalidToken = true;
  }
  return err;
}

function buildIidHeaders(accessToken, extraHeaders = null) {
  return {
    ...(extraHeaders || {}),
    authorization: `Bearer ${accessToken}`,
    access_token_auth: "true"
  };
}

function extractIidError(obj) {
  return trimStr(obj?.error);
}

async function refreshFcmAccessTokenIfBudgeted(getTokenFn, budget = null, minBudget = 2, { staleToken = null } = {}) {
  invalidateFcmAccessToken(staleToken);
  const required = Math.max(1, Math.trunc(Number(minBudget) || 2));
  if (budget && !budget.canConsume(required)) return null;
  return getTokenFn({ forceRefresh: true });
}

async function runWithFcm401Retry(getTokenFn, runFn, { budget = null } = {}) {
  const token = await getTokenFn();
  try {
    return await runFn(token);
  } catch (err) {
    if (Number(err?.status) !== 401) throw err;
    const refreshedToken = await refreshFcmAccessTokenIfBudgeted(getTokenFn, budget, 2, { staleToken: token });
    if (!refreshedToken) throw err;
    return runFn(refreshedToken);
  }
}

async function runBudgetedFcmBatch401Retry({
  tokenRefreshed,
  currentToken,
  getTokenFn,
  budget = null,
  minBudget = 2,
  onRetry,
  onNoRefreshBudget = null,
  onAlreadyRefreshed = null,
  onRefreshError = null
}) {
  if (tokenRefreshed) {
    invalidateFcmAccessToken(currentToken);
    return {
      tokenRefreshed: true,
      accessToken: currentToken,
      result: onAlreadyRefreshed ? onAlreadyRefreshed() : undefined
    };
  }
  try {
    const refreshedToken = await refreshFcmAccessTokenIfBudgeted(getTokenFn, budget, minBudget, { staleToken: currentToken });
    if (!refreshedToken) {
      return {
        tokenRefreshed: true,
        accessToken: currentToken,
        result: onNoRefreshBudget ? onNoRefreshBudget() : undefined
      };
    }
    const retryRes = await onRetry(refreshedToken, budget ? budget.remaining() : Infinity);
    if (retryRes?.hasUnauthorized) {
      invalidateFcmAccessToken(refreshedToken);
    }
    return {
      tokenRefreshed: true,
      accessToken: refreshedToken,
      result: retryRes?.result
    };
  } catch (refreshErr) {
    if (onRefreshError) {
      return {
        tokenRefreshed: true,
        accessToken: currentToken,
        errorResult: onRefreshError(refreshErr)
      };
    }
    throw refreshErr;
  }
}

/**
 * Queries live FCM topic memberships for `fcmToken` via the IID info endpoint
 * (`GET /iid/info/{token}?details=true`).
 * Returns a validated `Set<string>` of subscribed topics when `rel` is present,
 * or `null` when `rel` is omitted (signaling caller to fall back).
 * Throws typed errors with `status === 401` on OAuth2 expiration and
 * `isInvalidToken === true` on HTTP 404 or `INVALID_IID_TOKEN_ERRORS`.
 */
async function fetchFcmTokenTopics(fcmToken, accessToken, fetchFn = defaultFetch) {
  const url = `${IID_INFO_URL_PREFIX}${encodeURIComponent(fcmToken)}?details=true`;
  const res = await fetchFn(url, {
    method: "GET",
    headers: buildIidHeaders(accessToken)
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let rawErr = "";
    try {
      rawErr = extractIidError(JSON.parse(errText));
    } catch {}
    throw createIidError(`FCM IID info failed (${res.status}): ${errText.slice(0, 200)}`, {
      status: res.status,
      rawErr
    });
  }
  const data = await res.json();
  const rawErr = extractIidError(data);
  if (rawErr) {
    throw createIidError(`FCM IID info error (${rawErr})`, { rawErr });
  }
  if (!data || typeof data !== "object" || !data.rel || typeof data.rel !== "object") {
    return null;
  }
  const topicsObj = data.rel.topics;
  if (!topicsObj || typeof topicsObj !== "object" || Array.isArray(topicsObj)) {
    return null;
  }
  const liveTopics = new Set();
  for (const topic of Object.keys(topicsObj)) {
    if (isValidFcmTopic(topic)) liveTopics.add(topic);
  }
  return liveTopics;
}

async function mutateFcmTopicMembership({
  url,
  topic,
  fcmToken,
  accessToken,
  fetchImpl = defaultFetch
}) {
  assertValidFcmTopic(topic, "Invalid FCM topic name");
  const data = await fetchJsonOrThrow(
    url,
    {
      method: "POST",
      headers: buildIidHeaders(accessToken, { "content-type": "application/json" }),
      body: JSON.stringify({
        to: `/topics/${topic}`,
        registration_tokens: [fcmToken]
      })
    },
    { fetchImpl, errorLabel: "FCM topic update failed", jsonFallback: {} }
  );
  if (Array.isArray(data?.results)) {
    for (let i = 0; i < data.results.length; i++) {
      const rawErr = extractIidError(data.results[i]);
      if (rawErr) {
        throw createIidError(`FCM topic update error (${rawErr}) for ${topic}`, { rawErr });
      }
    }
  }
  return data;
}

function sliceTopicBatch(addList, removeList, cap) {
  const addsToRun = addList.slice(0, cap);
  const pendingAdds = addList.slice(addsToRun.length);
  const remCap = cap === Infinity ? Infinity : Math.max(0, cap - addsToRun.length);
  const removesToRun = removeList.slice(0, remCap);
  const pendingRemoves = removeList.slice(removesToRun.length);
  return { addsToRun, pendingAdds, removesToRun, pendingRemoves };
}

async function updateFcmTopicSubscriptions({
  fcmToken,
  addTopics = [],
  removeTopics = [],
  accessToken,
  fetchImpl = defaultFetch,
  budget = null
}) {
  const uniqueAdd = uniqueValidTopics(addTopics);
  const uniqueRemove = uniqueValidTopics(removeTopics);
  const effectiveFetch = budget ? budget.wrapFetch(fetchImpl) : fetchImpl;

  const available = budget ? budget.remaining() : Infinity;
  const { addsToRun, pendingAdds: skippedAdds, removesToRun, pendingRemoves: skippedRemoves } = sliceTopicBatch(uniqueAdd, uniqueRemove, available);

  const ops = [
    ...addsToRun.map(topic =>
      mutateFcmTopicMembership({
        url: IID_BATCH_ADD_URL,
        topic,
        fcmToken,
        accessToken,
        fetchImpl: effectiveFetch
      })
    ),
    ...removesToRun.map(topic =>
      mutateFcmTopicMembership({
        url: IID_BATCH_REMOVE_URL,
        topic,
        fcmToken,
        accessToken,
        fetchImpl: effectiveFetch
      })
    )
  ];

  const results = await Promise.allSettled(ops);
  const addedTopics = [];
  const removedTopics = [];
  const failedAdds = [];
  const failedRemoves = [];
  let tokenInvalid = false;

  const collectOutcomes = (topics, settledList, skippedTopics, succeededOut, failedOut) => {
    for (let i = 0; i < topics.length; i++) {
      const r = settledList[i];
      if (r.status === "fulfilled") {
        succeededOut.push(topics[i]);
      } else {
        const reason = r.reason;
        const iidError = typeof reason?.iidError === "string"
          ? reason.iidError
          : (typeof reason?.code === "string" ? reason.code : "");
        const isInvalidToken = Boolean(reason?.isInvalidToken);
        const status = Number(reason?.status) || 0;
        if (isInvalidToken) tokenInvalid = true;
        failedOut.push({
          topic: topics[i],
          error: reason?.message || String(reason || "Unknown error"),
          ...(iidError ? { iidError } : {}),
          ...(status > 0 ? { status } : {}),
          isInvalidToken
        });
      }
    }
    for (let i = 0; i < skippedTopics.length; i++) {
      failedOut.push({
        topic: skippedTopics[i],
        error: "Worker subrequest budget exhausted",
        iidError: "SUBREQUEST_BUDGET_EXHAUSTED",
        isInvalidToken: false
      });
    }
  };

  collectOutcomes(addsToRun, results.slice(0, addsToRun.length), skippedAdds, addedTopics, failedAdds);
  collectOutcomes(removesToRun, results.slice(addsToRun.length), skippedRemoves, removedTopics, failedRemoves);

  return {
    addedTopics,
    removedTopics,
    failedAdds,
    failedRemoves,
    tokenInvalid,
    added: addedTopics.length,
    removed: removedTopics.length,
    failed: failedAdds.length + failedRemoves.length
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
  assertValidFcmTopic(topic);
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
  return Math.round(n * 10) / 10;
}

function normalizeBucketInput({
  coords,
  timezone,
  calcSettings,
  cityLabel = "",
  hijriOffset = 0,
  showAsrFadila = false,
  showIshaOpt = false
}) {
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
  const cleanLabel = trimStr(cityLabel).slice(0, 80);
  const normalizedHijriOffset = normalizePushHijriOffset(hijriOffset);
  return {
    lat,
    lng,
    timezone: tz,
    calcSettings: normalizedCalc,
    calcKey,
    cityLabel: cleanLabel,
    hijriOffset: normalizedHijriOffset,
    showAsrFadila: Boolean(showAsrFadila),
    showIshaOpt: Boolean(showIshaOpt)
  };
}

async function computeBucketId(bucketInput, cryptoImpl = globalThis.crypto) {
  const hOffset = normalizePushHijriOffset(bucketInput.hijriOffset);
  const hijriSuffix = hOffset !== 0 ? `|h${hOffset}` : "";
  const asrSuffix = bucketInput.showAsrFadila ? "|af1" : "";
  const ishaSuffix = bucketInput.showIshaOpt ? "|io1" : "";
  const sig = `${bucketInput.lat.toFixed(1)},${bucketInput.lng.toFixed(1)}|${bucketInput.timezone}|${bucketInput.calcKey}${hijriSuffix}${asrSuffix}${ishaSuffix}`;
  const digest = await cryptoImpl.subtle.digest("SHA-256", utf8Encoder.encode(sig));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < 8; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function stationSupportsPreAlert(st) {
  return st.supportsPreAlert !== false && st.source !== "hijri" && st.source !== "deeds" && st.source !== "nafila";
}

function resolveSubscribedTopics(bucketId, rawAlertPrefs, options = null) {
  const prefs = normalizeAlertPrefs(rawAlertPrefs);
  if (prefs.enabled === false) {
    return { topics: [], preAlertMinutes: 0 };
  }
  const excusedMuted = typeof options === "boolean"
    ? options
    : Boolean(options?.excusedMuted ?? rawAlertPrefs?.excusedMuted);
  const fastRecommended = typeof options === "object" && options !== null
    ? Boolean(options.fastRecommended ?? options.timerFilters?.fastRecommended ?? rawAlertPrefs?.fastRecommended)
    : Boolean(rawAlertPrefs?.fastRecommended);
  const preMins = VALID_PRE_ALERT_OFFSETS.includes(Number(prefs.preAlertMinutes))
    ? Number(prefs.preAlertMinutes)
    : 0;
  const topicSet = new Set();
  for (const st of PUSH_STATIONS) {
    if (!prefs[st.prefKey]) continue;
    if (excusedMuted && EXCUSED_MUTE_STATION_IDS.has(st.id)) continue;
    const allowPre = preMins > 0 && stationSupportsPreAlert(st);
    const topicStationId = resolveTopicStationId(st);
    topicSet.add(buildTopicName(bucketId, topicStationId, 0));
    if (allowPre) {
      topicSet.add(buildTopicName(bucketId, topicStationId, preMins));
    }
    if (st.recTopicStationId && fastRecommended) {
      topicSet.add(buildTopicName(bucketId, st.recTopicStationId, 0));
      if (allowPre) {
        topicSet.add(buildTopicName(bucketId, st.recTopicStationId, preMins));
      }
    }
  }
  return { topics: Array.from(topicSet), preAlertMinutes: preMins };
}

/**
 * Computes all disabled or removed legacy topics for `bucketId` not present in `activeTopicSet`.
 * Used during `forceTopicSync` so stale FCM subscriptions (e.g. disabled `layl`, removed `midnight`,
 * or newly separated `nawafil`) are actively unsubscribed even when omitted from client `previousTopics`.
 */
function resolveStaleDisabledTopics(bucketId, activeTopicSet) {
  if (!bucketId) return [];
  const active = activeTopicSet instanceof Set ? activeTopicSet : new Set(activeTopicSet || []);
  const baseTopics = [];
  const removedTopics = [];
  const primaryPreTopics = [];
  const recPreTopics = [];
  const pushIfInactive = (list, topic) => {
    if (topic && !active.has(topic)) list.push(topic);
  };

  for (const st of PUSH_STATIONS) {
    const topicStationId = resolveTopicStationId(st);
    pushIfInactive(baseTopics, buildTopicName(bucketId, topicStationId, 0));
    if (st.recTopicStationId) {
      pushIfInactive(baseTopics, buildTopicName(bucketId, st.recTopicStationId, 0));
    }
    if (stationSupportsPreAlert(st)) {
      for (const offset of VALID_PRE_ALERT_OFFSETS) {
        pushIfInactive(primaryPreTopics, buildTopicName(bucketId, topicStationId, offset));
        if (st.recTopicStationId) {
          pushIfInactive(recPreTopics, buildTopicName(bucketId, st.recTopicStationId, offset));
        }
      }
    }
  }

  for (const removedId of REMOVED_PUSH_STATION_IDS) {
    pushIfInactive(removedTopics, buildTopicName(bucketId, removedId, 0));
    if (removedId === "midnight") {
      for (const offset of VALID_PRE_ALERT_OFFSETS) {
        pushIfInactive(removedTopics, buildTopicName(bucketId, removedId, offset));
      }
    }
  }

  return Array.from(new Set([...baseTopics, ...removedTopics, ...primaryPreTopics, ...recPreTopics]));
}

function formatUtcFallbackHHMM(date) {
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatLocalTimeArabic(date, timeZone) {
  try {
    const tz = TzDate.normalizeTimeZone(timeZone);
    if (!tz || !TzDate.isValidTimeZone(tz) || !TzDate.isValidDateObj(date)) {
      return formatUtcFallbackHHMM(date);
    }
    return TzDate.formatArabicClockTime(date, tz, false);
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

function filterClockStandaloneDeeds(stationNameJson) {
  let raw;
  if (typeof stationNameJson === "string") {
    try {
      raw = JSON.parse(stationNameJson || "[]");
    } catch {
      return [];
    }
  } else if (Array.isArray(stationNameJson)) {
    raw = stationNameJson;
  } else {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const filtered = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const id = Number(entry.id);
    if (Number.isInteger(id) && CLOCK_STANDALONE_DEED_IDS.has(id)) {
      filtered.push(entry);
    }
  }
  return filtered;
}

function buildPushNotificationPayload(row) {
  const stationId = typeof row.station_id === "string" ? row.station_id : "";
  const base = {
    tag: row.tag,
    stationId,
    isPreAlert: "0",
    preAlertMinutes: "0",
    formattedTime: row.formatted_time,
    fireAtUtc: String(row.fire_at_utc)
  };
  if (stationId.startsWith("deeds_slot_")) {
    const parsedDeeds = filterClockStandaloneDeeds(row.station_name);
    const filteredDeedsJson = JSON.stringify(parsedDeeds);
    const first = parsedDeeds[0] || null;
    const copy = buildTimedDeedNotificationCopy({
      deedId: first?.id ?? "",
      deedTitle: typeof first?.t === "string" ? first.t : "",
      formattedTime: row.formatted_time || ""
    });
    const slotMatch = /^deeds_slot_(?:(?:layl|nawafil)_)?(.+?)(?:_p\d+)?$/.exec(stationId);
    const slotKey = slotMatch ? slotMatch[1] : stationId;
    return {
      ...base,
      title: copy.title,
      body: copy.body,
      stationName: copy.stationName,
      slotKey,
      deeds: filteredDeedsJson,
      alertKind: copy.alertKind,
      url: copy.url
    };
  }
  if (stationId.startsWith("hijri_occ_")) {
    const occPayload = buildHijriOccasionNotificationPayload({
      stationId,
      stationName: row.station_name
    });
    return {
      ...base,
      title: occPayload.title,
      body: occPayload.body,
      stationName: row.station_name,
      occasionKey: occPayload.occasionKey,
      occasionPhase: occPayload.occasionPhase,
      isHijriOccasion: "1",
      alertKind: occPayload.alertKind,
      url: occPayload.url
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

  const isAdhan = alertKind === "adhan";
  const isObligatory = isAdhan && (OBLIGATORY_PRIORITY_STATIONS.has(stationId) || (stationId === "imsak" && fastingType === "obligatory"));

  return {
    ...base,
    title,
    body,
    stationName: row.station_name,
    isPreAlert: isPreAlert ? "1" : "0",
    preAlertMinutes: String(preMins),
    alertKind,
    ...(isAdhan ? { playAdhan: "1" } : {}),
    ...(isObligatory ? { isObligatory: "1" } : {}),
    ...(fastingType ? { fastingType } : {}),
    url
  };
}

const SCHEDULE_BULK_UPSERT_SQL = `INSERT INTO push_schedules (
  bucket_id, topic, station_id, station_name, is_pre_alert,
  pre_alert_minutes, formatted_time, tag, fire_at_utc, fasting_type, status
)
SELECT
  json_extract(value, '$[0]'),
  json_extract(value, '$[1]'),
  json_extract(value, '$[2]'),
  json_extract(value, '$[3]'),
  CAST(json_extract(value, '$[4]') AS INTEGER),
  CAST(json_extract(value, '$[5]') AS INTEGER),
  json_extract(value, '$[6]'),
  json_extract(value, '$[7]'),
  CAST(json_extract(value, '$[8]') AS INTEGER),
  COALESCE(json_extract(value, '$[9]'), ''),
  'pending'
FROM json_each(?)
WHERE true
ON CONFLICT(topic, tag) DO UPDATE SET
  station_name = excluded.station_name,
  is_pre_alert = excluded.is_pre_alert,
  pre_alert_minutes = excluded.pre_alert_minutes,
  formatted_time = excluded.formatted_time,
  fire_at_utc = excluded.fire_at_utc,
  fasting_type = excluded.fasting_type
WHERE push_schedules.status = 'pending'`;

const OUTCOME_BULK_UPDATE_SQL = `UPDATE push_schedules
SET status = o.status,
    claimed_at_utc = NULL,
    sent_at_utc = o.sent_at_utc,
    error_message = o.error_message
FROM (
  SELECT
    CAST(json_extract(value, '$[0]') AS INTEGER) AS id,
    json_extract(value, '$[1]') AS status,
    CASE WHEN json_extract(value, '$[2]') IS NULL THEN NULL ELSE CAST(json_extract(value, '$[2]') AS INTEGER) END AS sent_at_utc,
    json_extract(value, '$[3]') AS error_message
  FROM json_each(?)
) AS o
WHERE push_schedules.id = o.id`;

const BUCKET_SCHEDULE_BULK_UPDATE_SQL = `UPDATE push_buckets
SET schedule_through_utc = u.schedule_through_utc,
    schedule_schema_version = COALESCE(u.schedule_schema_version, push_buckets.schedule_schema_version),
    updated_at_utc = u.updated_at_utc
FROM (
  SELECT
    json_extract(value, '$[0]') AS bucket_id,
    json_extract(value, '$[1]') AS schedule_through_utc,
    CASE WHEN json_extract(value, '$[2]') IS NULL THEN NULL ELSE CAST(json_extract(value, '$[2]') AS INTEGER) END AS schedule_schema_version,
    CAST(json_extract(value, '$[3]') AS INTEGER) AS updated_at_utc
  FROM json_each(?)
) AS u
WHERE push_buckets.bucket_id = u.bucket_id`;

function toScheduleBulkRowTuple(r) {
  return [
    r.bucket_id,
    r.topic,
    r.station_id,
    r.station_name,
    r.is_pre_alert,
    r.pre_alert_minutes,
    r.formatted_time,
    r.tag,
    r.fire_at_utc,
    typeof r.fasting_type === "string" ? r.fasting_type : ""
  ];
}

function estimateTupleUpperBytes(t) {
  return 64 + (
    String(t[0] ?? "").length +
    String(t[1] ?? "").length +
    String(t[2] ?? "").length +
    String(t[3] ?? "").length +
    String(t[6] ?? "").length +
    String(t[7] ?? "").length +
    String(t[9] ?? "").length
  ) * 6;
}

function utf8ByteLength(str) {
  let bytes = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      if (i + 1 < str.length) {
        const next = str.charCodeAt(i + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          bytes += 4;
          i++;
          continue;
        }
      }
      bytes += 3;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function extractCivilDateKeyFromTag(tag) {
  if (typeof tag !== "string" || tag.length < 10) return "";
  const prefix = tag.slice(0, 10);
  return CIVIL_DATE_KEY_RE.test(prefix) ? prefix : "";
}

function normalizeStatementLimit(val) {
  return Number.isFinite(val)
    ? Math.max(0, Math.trunc(val))
    : (val === -Infinity ? 0 : Infinity);
}

function accumulateJsonArrayChunks(items, serializeItem, {
  startIndex = 0,
  maxRows = D1_BULK_INSERT_MAX_ROWS,
  maxBytes = D1_BULK_INSERT_MAX_BYTES,
  measureItemBytes = null,
  closeLast = true
} = {}) {
  const chunks = [];
  let current = [];
  let currentBytes = 2; // "[]"
  let tailStart = startIndex;
  for (let i = startIndex; i < items.length; i++) {
    const item = items[i];
    const encoded = serializeItem(item);
    const measured = measureItemBytes ? measureItemBytes(item, encoded) : null;
    const itemBytes = Number.isInteger(measured) ? measured : utf8ByteLength(encoded);
    const sepBytes = current.length > 0 ? 1 : 0;
    if (current.length > 0 && (current.length >= maxRows || currentBytes + sepBytes + itemBytes > maxBytes)) {
      chunks.push(`[${current.join(",")}]`);
      current = [encoded];
      currentBytes = 2 + itemBytes;
      tailStart = i;
    } else {
      current.push(encoded);
      currentBytes += sepBytes + itemBytes;
    }
  }
  if (closeLast && current.length > 0) {
    chunks.push(`[${current.join(",")}]`);
    current = [];
    currentBytes = 2;
    tailStart = items.length;
  }
  return { chunks, tailStart, tailBytes: current.length > 0 ? currentBytes : 2 };
}

function chunkJsonArrayRows(items, serializeItem, opts = {}) {
  if (!Array.isArray(items) || !items.length) return [];
  return accumulateJsonArrayChunks(items, serializeItem, { ...opts, closeLast: true }).chunks;
}

/**
 * Trims precomputed schedule rows at complete civil-date boundaries so that their
 * `json_each` bulk INSERT statements fit within `availableInsertStmts`.
 * Scans contiguous civil-date runs in a single pass (falling back to Map regrouping
 * only if an out-of-order day key reappears), serializes each row at most once in O(R)
 * time with per-day rollback, and returns `{ rows, jsonChunks, scheduleThroughUtc, committedDays, trimmed }`.
 */
function trimRowsToCivilDayBudget(rows, availableInsertStmts, { seedRows = null, seedBytes = 2 } = {}) {
  const hasSeed = Array.isArray(seedRows);
  const emptyRes = trimmed => ({
    rows: [],
    jsonChunks: [],
    scheduleThroughUtc: null,
    committedDays: 0,
    trimmed,
    ...(hasSeed ? { closedJsonChunks: [], openTuples: seedRows, openBytes: seedBytes } : {})
  });
  if (!Array.isArray(rows) || !rows.length) return emptyRes(false);
  const limit = normalizeStatementLimit(availableInsertStmts);
  if (limit <= 0) return emptyRes(true);

  let groups = [];
  const seenDays = new Set();
  let outOfOrder = false;
  let currentDayKey = extractCivilDateKeyFromTag(rows[0]?.tag);
  let runStart = 0;
  seenDays.add(currentDayKey);
  for (let i = 1; i < rows.length; i++) {
    const tag = rows[i]?.tag;
    if (currentDayKey.length === 10 && typeof tag === "string" && tag.startsWith(currentDayKey)) continue;
    const dayKey = extractCivilDateKeyFromTag(tag);
    if (dayKey === currentDayKey) continue;
    if (seenDays.has(dayKey)) {
      outOfOrder = true;
      break;
    }
    groups.push({ dayKey: currentDayKey, srcRows: rows, start: runStart, end: i });
    seenDays.add(dayKey);
    currentDayKey = dayKey;
    runStart = i;
  }

  if (outOfOrder) {
    groups = [];
    const dayIndex = new Map();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const dayKey = extractCivilDateKeyFromTag(r?.tag);
      let idx = dayIndex.get(dayKey);
      if (idx === undefined) {
        idx = groups.length;
        dayIndex.set(dayKey, idx);
        groups.push({ dayKey, srcRows: [], start: 0, end: 0 });
      }
      groups[idx].srcRows.push(r);
      groups[idx].end++;
    }
  } else {
    groups.push({ dayKey: currentDayKey, srcRows: rows, start: runStart, end: rows.length });
  }

  const keptRows = outOfOrder ? [] : null;
  let keptCount = 0;
  const tuples = hasSeed ? [...seedRows] : [];
  const closedJsonChunks = [];
  let openStart = 0;
  let openUpperBytes = hasSeed && tuples.length > 0 ? seedBytes : 2; // "[]"
  let lastDayKey = null;
  let committedDays = 0;
  let trimmed = false;

  // Splits tuples[openStart..tuples.length) at exact UTF-8 byte boundaries when a chunk exceeds 64 KB.
  // Pushes completed chunks to closedJsonChunks and leaves the remaining tail open.
  const splitOversizedOpenTuples = () => {
    const { chunks, tailStart, tailBytes } = accumulateJsonArrayChunks(tuples, JSON.stringify, {
      startIndex: openStart,
      maxRows: Infinity,
      maxBytes: D1_BULK_INSERT_MAX_BYTES,
      closeLast: false
    });
    if (chunks.length) closedJsonChunks.push(...chunks);
    openStart = tailStart;
    openUpperBytes = tailBytes;
  };

  // Verifies the current open chunk with one JSON.stringify + TextEncoder check;
  // when closeIfFits is true (e.g. open chunk reached D1_BULK_INSERT_MAX_ROWS), closes it directly.
  const checkOrFlushOpenChunk = (closeIfFits) => {
    const openCount = tuples.length - openStart;
    if (openCount === 0) return null;
    const chunkJson = JSON.stringify(tuples.slice(openStart));
    const chunkBytes = utf8Encoder.encode(chunkJson).length;
    if (chunkBytes <= D1_BULK_INSERT_MAX_BYTES) {
      if (closeIfFits) {
        closedJsonChunks.push(chunkJson);
        openStart = tuples.length;
        openUpperBytes = 2;
        return null;
      }
      openUpperBytes = chunkBytes;
      return chunkJson;
    }
    splitOversizedOpenTuples();
    return null;
  };

  for (const { dayKey, srcRows, start, end } of groups) {
    const savedTuplesLen = tuples.length;
    const savedClosedLen = closedJsonChunks.length;
    const savedOpenStart = openStart;
    const savedOpenUpperBytes = openUpperBytes;
    let exceeded = false;

    for (let j = start; j < end; j++) {
      const tuple = toScheduleBulkRowTuple(srcRows[j]);
      tuples.push(tuple);
      openUpperBytes += estimateTupleUpperBytes(tuple);
      const openCount = tuples.length - openStart;
      if (openCount >= D1_BULK_INSERT_MAX_ROWS) {
        checkOrFlushOpenChunk(true);
      }
      const pendingOpen = tuples.length > openStart ? 1 : 0;
      if (closedJsonChunks.length + pendingOpen > limit) {
        exceeded = true;
        break;
      }
    }

    if (!exceeded) {
      const openCount = tuples.length - openStart;
      if (openCount > 0 && openUpperBytes > D1_BULK_INSERT_MAX_BYTES && closedJsonChunks.length + openCount > limit) {
        checkOrFlushOpenChunk(false);
        if (closedJsonChunks.length + (tuples.length > openStart ? 1 : 0) > limit) {
          exceeded = true;
        }
      }
    }

    if (exceeded) {
      tuples.length = savedTuplesLen;
      closedJsonChunks.length = savedClosedLen;
      openStart = savedOpenStart;
      openUpperBytes = savedOpenUpperBytes;
      trimmed = true;
      break;
    }
    if (outOfOrder) keptRows.push(...srcRows);
    else keptCount = end;
    if (dayKey) lastDayKey = dayKey;
    committedDays++;
  }

  let finalOpenChunkJson = null;
  if (tuples.length > openStart) {
    if (!hasSeed || openUpperBytes > D1_BULK_INSERT_MAX_BYTES) {
      finalOpenChunkJson = checkOrFlushOpenChunk(false);
    }
  }

  const base = {
    rows: outOfOrder ? keptRows : rows.slice(0, keptCount),
    scheduleThroughUtc: lastDayKey,
    committedDays,
    trimmed
  };
  if (hasSeed) {
    const openTuples = tuples.length > openStart ? tuples.slice(openStart) : [];
    return {
      ...base,
      closedJsonChunks,
      openTuples,
      openBytes: openTuples.length > 0 ? openUpperBytes : 2
    };
  }
  if (tuples.length > openStart) {
    const tailJson = finalOpenChunkJson !== null ? finalOpenChunkJson : JSON.stringify(tuples.slice(openStart));
    closedJsonChunks.push(tailJson);
  }
  return { ...base, jsonChunks: closedJsonChunks };
}

/**
 * Builds D1 prepared statements to atomically prune future pending `push_schedules` rows
 * and clear `push_buckets.schedule_through_utc` for bucket(s) with 0 active subscribers
 * (`subscriber_count <= 0` and no remaining rows in `push_bucket_subscribers`).
 * Supports single-bucket pruning (`{ bucketId }`) and set-based pruning (`bucketId` omitted).
 */
function buildPruneEmptyBucketsStatements(
  db,
  nowSec = Math.floor(Date.now() / 1000),
  { bucketId = null, maxRows = CLEANUP_MAX_EMPTY_SCHEDULE_ROWS_PER_RUN } = {}
) {
  const targetBucketId = trimStr(bucketId);
  const rowLimit = Number.isFinite(maxRows) ? Math.max(1, Math.trunc(maxRows)) : CLEANUP_MAX_EMPTY_SCHEDULE_ROWS_PER_RUN;
  const pendingFuturePred = "+status = 'pending' AND fire_at_utc >= ?";
  const noSubCorrelatedPred = "NOT EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = push_buckets.bucket_id)";
  const clearBucketTail = `subscriber_count <= 0 AND schedule_through_utc IS NOT NULL AND ${noSubCorrelatedPred}`;
  if (targetBucketId) {
    return [
      db.prepare(
        `DELETE FROM push_schedules WHERE bucket_id = ? AND ${pendingFuturePred} AND EXISTS (SELECT 1 FROM push_buckets WHERE bucket_id = ? AND subscriber_count <= 0) AND NOT EXISTS (SELECT 1 FROM push_bucket_subscribers WHERE bucket_id = ?)`
      ).bind(targetBucketId, nowSec, targetBucketId, targetBucketId),
      db.prepare(
        `UPDATE push_buckets SET schedule_through_utc = NULL, updated_at_utc = ? WHERE bucket_id = ? AND ${clearBucketTail}`
      ).bind(nowSec, targetBucketId)
    ];
  }
  const pendingBucketSubquery = `SELECT 1 FROM push_schedules WHERE bucket_id = push_buckets.bucket_id AND ${pendingFuturePred}`;
  return [
    db.prepare(
      `DELETE FROM push_schedules WHERE id IN (SELECT id FROM push_schedules WHERE bucket_id IN (SELECT bucket_id FROM push_buckets WHERE ${clearBucketTail}) AND ${pendingFuturePred} ORDER BY bucket_id DESC, fire_at_utc DESC, id DESC LIMIT ?)`
    ).bind(nowSec, rowLimit),
    db.prepare(
      `UPDATE push_buckets SET schedule_through_utc = CASE WHEN EXISTS (${pendingBucketSubquery}) THEN '' ELSE NULL END, updated_at_utc = ? WHERE ${clearBucketTail} AND (schedule_through_utc != '' OR NOT EXISTS (${pendingBucketSubquery}))`
    ).bind(nowSec, nowSec, nowSec)
  ];
}

function buildBucketScheduleStatementsFromChunks(
  db,
  bucketId,
  jsonChunks,
  scheduleThroughUtc,
  nowSec = Math.floor(Date.now() / 1000),
  { scheduleSchemaVersion = null } = {}
) {
  const stmts = prepareBoundSqlChunks(db, SCHEDULE_BULK_UPSERT_SQL, jsonChunks);

  const hasSchemaVersion = Number.isInteger(scheduleSchemaVersion);
  stmts.push(
    db.prepare(
      `UPDATE push_buckets SET schedule_through_utc = ?, ${hasSchemaVersion ? "schedule_schema_version = ?, " : ""}updated_at_utc = ? WHERE bucket_id = ?`
    ).bind(...(hasSchemaVersion ? [scheduleThroughUtc, scheduleSchemaVersion, nowSec, bucketId] : [scheduleThroughUtc, nowSec, bucketId]))
  );

  return stmts;
}

function buildBudgetedBucketScheduleStatements(
  db,
  bucketId,
  rows,
  scheduleThroughUtc,
  availableStmts,
  nowSec = Math.floor(Date.now() / 1000),
  { scheduleSchemaVersion = null } = {}
) {
  const limit = normalizeStatementLimit(availableStmts);
  const emptyRes = () => ({ stmts: [], rows: [], scheduleThroughUtc: null, committedDays: 0, trimmed: true });
  const buildResult = (jsonChunks, keptRows, throughUtc, committedDays, trimmed) => ({
    stmts: buildBucketScheduleStatementsFromChunks(
      db,
      bucketId,
      jsonChunks,
      throughUtc,
      nowSec,
      { scheduleSchemaVersion: trimmed ? null : scheduleSchemaVersion }
    ),
    rows: keptRows,
    scheduleThroughUtc: throughUtc,
    committedDays,
    trimmed
  });
  if (!Array.isArray(rows) || !rows.length) {
    return limit >= 1
      ? buildResult([], Array.isArray(rows) ? rows : [], scheduleThroughUtc, null, false)
      : emptyRes();
  }
  if (limit < 2) return emptyRes();
  const budgeted = trimRowsToCivilDayBudget(rows, limit - 1);
  if (!budgeted.trimmed) {
    return buildResult(budgeted.jsonChunks, rows, scheduleThroughUtc, null, false);
  }
  if (!budgeted.rows.length || !budgeted.scheduleThroughUtc) {
    return emptyRes();
  }
  return buildResult(budgeted.jsonChunks, budgeted.rows, budgeted.scheduleThroughUtc, budgeted.committedDays, true);
}

async function executeD1Batches(db, stmts, batchSize = D1_REPLENISH_BATCH_STMTS, { d1Budget = null } = {}) {
  if (!Array.isArray(stmts) || !stmts.length) return;
  const step = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : D1_REPLENISH_BATCH_STMTS;
  for (let off = 0; off < stmts.length; off += step) {
    const chunk = stmts.slice(off, off + step);
    await withD1SchemaRecovery(db, () => {
      if (d1Budget) d1Budget.record(chunk.length);
      return db.batch(chunk);
    }, { d1Budget });
  }
}

function getSchedulePriorityRank(row) {
  const sid = typeof row?.station_id === "string" ? row.station_id : "";
  if (OBLIGATORY_PRIORITY_STATIONS.has(sid) || (sid === "imsak" && row?.fasting_type === "obligatory")) {
    return 0;
  }
  if (sid.startsWith("deeds_slot_") || NAFILAH_STATION_SET.has(sid)) {
    return 2;
  }
  return 1;
}

/**
 * Reclaims abandoned `sending` rows past `SENDING_LEASE_SEC` (90s) and atomically claims
 * up to `limit` due `pending` rows in a single `db.batch()` round-trip, ordered by
 * `is_pre_alert ASC, obligatory priority ASC, fire_at_utc ASC, id ASC`, then sorted
 * chronologically for exact second-level dispatch.
 */
async function claimDueSchedules(db, { windowStartSec, windowEndSec, nowSec, limit = MAX_DUE_ROWS_PER_RUN, d1Budget = null }) {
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
        AND station_id NOT IN (${REMOVED_PUSH_STATION_IDS_SQL})
        AND NOT (station_id IN (${NAWAFIL_ALERT_STATION_IDS_SQL}) AND topic LIKE '%_deeds')
        AND (station_id NOT LIKE 'deeds_slot_%' OR (${CLOCK_STANDALONE_DEEDS_MATCH_SQL}))
        AND fire_at_utc >= ?
        AND fire_at_utc < ?
      ORDER BY is_pre_alert ASC,
        CASE
          WHEN station_id IN (${OBLIGATORY_PRIORITY_STATIONS_SQL}) OR (station_id = 'imsak' AND fasting_type = 'obligatory') THEN 0
          WHEN station_id LIKE 'deeds_slot_%' OR station_id IN (${NAWAFIL_ALERT_STATION_IDS_SQL}) THEN 2
          ELSE 1
        END ASC,
        fire_at_utc ASC,
        id ASC
      LIMIT ?
    )
    RETURNING id, bucket_id, topic, station_id, station_name,
              is_pre_alert, pre_alert_minutes, formatted_time, tag, fire_at_utc, fasting_type
  `).bind(nowSec, windowStartSec, windowEndSec, limit);

  if (d1Budget) d1Budget.record(2);
  const batchResults = await db.batch([reclaimStmt, claimStmt]);
  const claimed = Array.isArray(batchResults?.[1]?.results) ? batchResults[1].results : [];
  claimed.sort((a, b) =>
    (Number(a.fire_at_utc) - Number(b.fire_at_utc)) ||
    (Number(a.is_pre_alert) - Number(b.is_pre_alert)) ||
    (getSchedulePriorityRank(a) - getSchedulePriorityRank(b)) ||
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

async function markScheduleOutcomes(db, outcomes, { d1Budget = null } = {}) {
  if (!outcomes.length) return;
  const jsonChunks = chunkJsonArrayRows(outcomes, o => JSON.stringify([
    o.id,
    o.status,
    o.sentAtUtc ?? null,
    o.errorMessage ?? null
  ]));
  const stmts = prepareBoundSqlChunks(db, OUTCOME_BULK_UPDATE_SQL, jsonChunks);
  if (d1Budget) d1Budget.record(stmts.length);
  await db.batch(stmts);
}

function wrapRetryableError(err, fallbackMessage, statusOverride = 0) {
  const wrapped = new Error(err?.message || String(err || fallbackMessage));
  const status = statusOverride > 0 ? statusOverride : (Number(err?.status) || 0);
  if (status > 0) wrapped.status = status;
  wrapped.isRetryable = true;
  return wrapped;
}

/**
 * Per-minute Cron dispatcher (`* * * * *`).
 * Reclaims stale `sending` leases, atomically claims up to `MAX_DUE_ROWS_PER_RUN` (43) due rows,
 * filters expired/skipped rows before OAuth2/sleeping, pre-warms `getFcmAccessToken` during the
 * first `sleepFn` wait, refreshes OAuth2 token once on FCM HTTP 401 within the 45-subrequest
 * budget, releases transient HTTP 429/5xx, `status === 0` network errors, budget exhaustion, or
 * token acquisition failures back to `pending` while fresh, and coalesces all outcomes into a
 * single bulk D1 flush in a `try/finally` block at the end of the run.
 */
async function dispatchDueSchedules(env, {
  scheduledTimeMs = Date.now(),
  nowFn = () => Date.now(),
  sleepFn = defaultSleep,
  fetchImpl = defaultFetch,
  cryptoImpl = globalThis.crypto,
  maxSubrequests = MAX_SUBREQUESTS_PER_INVOCATION,
  maxD1Queries = MAX_D1_QUERIES_PER_INVOCATION
} = {}) {
  const createSummary = (configured, queried = 0) => ({
    configured,
    queried,
    sent: 0,
    skipped: 0,
    failed: 0,
    retried: 0,
    expired: 0,
    waitsMs: []
  });
  const makeOutcome = (id, status, errorMessage = null, sentAtUtc = null) => ({
    id,
    status,
    sentAtUtc,
    errorMessage
  });

  const db = env?.DB;
  const serviceAccount = parseServiceAccount(env?.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!db || !serviceAccount) {
    return createSummary(false);
  }

  const minuteStartSec = Math.floor(scheduledTimeMs / 60_000) * 60;
  const windowStartSec = minuteStartSec - MAX_STALE_SEC;
  const windowEndSec = minuteStartSec + MINUTE_WINDOW_SEC;
  const nowSec = Math.floor(nowFn() / 1000);

  const effectiveMaxSubrequests = Number.isFinite(maxSubrequests)
    ? Math.max(0, Math.trunc(maxSubrequests))
    : MAX_SUBREQUESTS_PER_INVOCATION;
  const claimLimit = Math.max(1, effectiveMaxSubrequests - 2);
  const d1Budget = createD1QueryBudget(maxD1Queries);

  const claimed = await withD1SchemaRecovery(db, () =>
    claimDueSchedules(db, { windowStartSec, windowEndSec, nowSec, limit: claimLimit, d1Budget }),
    { d1Budget }
  );
  if (!claimed.length) {
    return createSummary(true);
  }

  const groups = groupSchedulesBySecond(claimed);
  const summary = createSummary(true, claimed.length);
  const pendingOutcomes = [];

  try {
    const preCheckMs = nowFn();
    const preCheckSec = Math.floor(preCheckMs / 1000);
    const activeGroups = [];
    const makeExpiredOutcome = item => {
      summary.expired++;
      return makeOutcome(item.id, "failed", "Expired before dispatch");
    };
    const buildExpiredOutcomes = group => group.items.map(makeExpiredOutcome);
    for (const group of groups) {
      if (group.fireAtUtc * 1000 - preCheckMs < -MAX_STALE_SEC * 1000) {
        pendingOutcomes.push(...buildExpiredOutcomes(group));
      } else {
        const dispatchableItems = [];
        for (const item of group.items) {
          if (typeof item.station_id === "string" && item.station_id.startsWith("deeds_slot_")) {
            const filteredDeeds = filterClockStandaloneDeeds(item.station_name);
            if (filteredDeeds.length === 0) {
              summary.skipped++;
              pendingOutcomes.push(makeOutcome(item.id, "sent", "Skipped non-Clock legacy deeds_slot", preCheckSec));
              continue;
            }
            dispatchableItems.push({ ...item, station_name: JSON.stringify(filteredDeeds) });
          } else {
            dispatchableItems.push(item);
          }
        }
        if (dispatchableItems.length > 0) {
          activeGroups.push({ fireAtUtc: group.fireAtUtc, items: dispatchableItems });
        }
      }
    }

    if (!activeGroups.length) {
      return summary;
    }

    const budget = createSubrequestBudget(maxSubrequests);
    const budgetedFetch = budget.wrapFetch(fetchImpl);

    // Pre-warm OAuth2 access token before sleeping so cold-start token latency overlaps the wait.
    const accessTokenPromise = getFcmAccessToken(serviceAccount, {
      fetchImpl: budgetedFetch,
      cryptoImpl,
      nowMs: nowFn()
    });
    accessTokenPromise.catch(() => {});

    let currentAccessToken = null;
    let tokenRefreshed = false;
    const enqueueRemainingGroups = (startIdx, mapItem) => {
      for (let remIdx = startIdx; remIdx < activeGroups.length; remIdx++) {
        for (const item of activeGroups[remIdx].items) {
          pendingOutcomes.push(mapItem(item));
        }
      }
    };

    const sendItem = (item, token) => sendFcmTopicMessage({
      projectId: serviceAccount.projectId,
      accessToken: token,
      topic: item.topic,
      payload: buildPushNotificationPayload(item),
      fetchImpl: budgetedFetch
    });

    let groupIdx = 0;
    const consumeExpiredGroup = (group, delayMs) => {
      if (delayMs >= -MAX_STALE_SEC * 1000) return false;
      pendingOutcomes.push(...buildExpiredOutcomes(group));
      groupIdx++;
      return true;
    };
    while (groupIdx < activeGroups.length) {
      if (budget.remaining() <= 0) {
        const checkMs = nowFn();
        enqueueRemainingGroups(groupIdx, item => {
          if (checkMs - item.fire_at_utc * 1000 >= MAX_STALE_SEC * 1000) return makeExpiredOutcome(item);
          summary.retried++;
          return makeOutcome(item.id, "pending", "Worker subrequest budget exhausted");
        });
        break;
      }

      const group = activeGroups[groupIdx];
      const targetMs = group.fireAtUtc * 1000;
      const delayMs = targetMs - nowFn();

      if (consumeExpiredGroup(group, delayMs)) continue;

      if (delayMs > 0) {
        const boundedWait = Math.min(delayMs, MAX_WAIT_MS);
        summary.waitsMs.push(boundedWait);
        await sleepFn(boundedWait);
      }

      if (!currentAccessToken) {
        try {
          currentAccessToken = await accessTokenPromise;
        } catch (tokenErr) {
          const errMsg = String(tokenErr?.message || tokenErr || "OAuth2 token acquisition failed").slice(0, 240);
          enqueueRemainingGroups(groupIdx, item => {
            summary.retried++;
            return makeOutcome(item.id, "pending", errMsg);
          });
          break;
        }
      }

      const waveLeadIdx = groupIdx;
      const waveNowMs = nowFn();
      const waveItems = [];
      while (groupIdx < activeGroups.length) {
        const g = activeGroups[groupIdx];
        const gDelayMs = g.fireAtUtc * 1000 - waveNowMs;
        if (consumeExpiredGroup(g, gDelayMs)) continue;
        if (gDelayMs > 0) {
          if (groupIdx === waveLeadIdx) {
            waveItems.push(...g.items);
            groupIdx++;
          }
          break;
        }
        waveItems.push(...g.items);
        groupIdx++;
      }

      if (!waveItems.length) {
        continue;
      }

      const dispatchResults = await Promise.allSettled(
        waveItems.map(item => sendItem(item, currentAccessToken))
      );

      const unauthorizedIndices = [];
      for (let i = 0; i < dispatchResults.length; i++) {
        if (dispatchResults[i].status === "rejected" && Number(dispatchResults[i].reason?.status) === 401) {
          unauthorizedIndices.push(i);
        }
      }

      if (unauthorizedIndices.length > 0) {
        const rejectIndices = (indices, reasonOrFn) => {
          for (const idx of indices) {
            const reason = typeof reasonOrFn === "function" ? reasonOrFn(dispatchResults[idx].reason) : reasonOrFn;
            dispatchResults[idx] = { status: "rejected", reason };
          }
        };
        const retryState = await runBudgetedFcmBatch401Retry({
          tokenRefreshed,
          currentToken: currentAccessToken,
          getTokenFn: opts => getFcmAccessToken(serviceAccount, { fetchImpl: budgetedFetch, cryptoImpl, nowMs: nowFn(), ...opts }),
          budget,
          onAlreadyRefreshed: () => {
            rejectIndices(unauthorizedIndices, r => wrapRetryableError(r, "FCM send failed (401)", 401));
          },
          onNoRefreshBudget: () => {
            rejectIndices(unauthorizedIndices, createBudgetExhaustedError("Subrequest budget exhausted before OAuth2 401 refresh"));
          },
          onRetry: async (refreshedToken, retryableSlots) => {
            const indicesToRetry = unauthorizedIndices.slice(0, retryableSlots);
            const skippedIndices = unauthorizedIndices.slice(retryableSlots);
            let retryUnauthorized = false;
            if (indicesToRetry.length > 0) {
              const retryResults = await Promise.allSettled(
                indicesToRetry.map(idx => sendItem(waveItems[idx], refreshedToken))
              );
              for (let r = 0; r < indicesToRetry.length; r++) {
                dispatchResults[indicesToRetry[r]] = retryResults[r];
                if (retryResults[r].status === "rejected" && Number(retryResults[r].reason?.status) === 401) {
                  retryUnauthorized = true;
                }
              }
            }
            if (skippedIndices.length > 0) {
              rejectIndices(skippedIndices, createBudgetExhaustedError("Subrequest budget exhausted before 401 retry"));
            }
            return { hasUnauthorized: retryUnauthorized };
          },
          onRefreshError: refreshErr => {
            rejectIndices(unauthorizedIndices, wrapRetryableError(refreshErr, "OAuth2 401 refresh failed"));
          }
        });
        tokenRefreshed = retryState.tokenRefreshed;
        currentAccessToken = retryState.accessToken;
      }

      const nowAfterDispatchMs = nowFn();
      const dispatchedAtSec = Math.floor(nowAfterDispatchMs / 1000);
      for (let i = 0; i < waveItems.length; i++) {
        const item = waveItems[i];
        const res = dispatchResults[i];
        if (res.status === "fulfilled") {
          summary.sent++;
          pendingOutcomes.push(makeOutcome(item.id, "sent", null, dispatchedAtSec));
        } else {
          const status = Number(res.reason?.status) || 0;
          const isLocalValidationError = Boolean(res.reason?.isValidationError);
          const isRetryable =
            Boolean(res.reason?.isRetryable) ||
            status === 429 ||
            (status >= 500 && status < 600) ||
            (status === 0 && !isLocalValidationError);
          const stillFresh = (nowAfterDispatchMs - item.fire_at_utc * 1000) < MAX_STALE_SEC * 1000;
          const errMsg = String(res.reason?.message || res.reason || "FCM send failed").slice(0, 240);
          if (isRetryable && stillFresh) {
            summary.retried++;
            pendingOutcomes.push(makeOutcome(item.id, "pending", errMsg));
          } else {
            summary.failed++;
            pendingOutcomes.push(makeOutcome(item.id, "failed", errMsg));
          }
        }
      }
    }

    return summary;
  } finally {
    if (pendingOutcomes.length > 0) {
      await markScheduleOutcomes(db, pendingOutcomes, { d1Budget });
    }
  }
}

/**
 * 4-hour schedule replenishment & daily cleanup Cron (`15 2,6,10,14,18,22 * * *`).
 * - When `runCleanup` is true (default; invoked during the `02:15 UTC` window):
 *   - Prunes old schedule rows (> 3 days past fire_at_utc) via covering index `idx_push_schedules_fire_at`.
 *   - Prunes stale per-subscriber membership rows (> 60 days) via `idx_push_bucket_subscribers_updated_at`
 *     and decrements affected `push_buckets.subscriber_count` accurately.
 *   - Prunes inactive zero-subscriber buckets (> 30 days) and stale active buckets (> 60 days)
 *     via covering index `idx_push_buckets_last_active`.
 * - Incrementally computes uncovered civil days for active buckets whose `schedule_through_utc`
 *   is fewer than `REPLENISH_THRESHOLD_DAYS` (14) days ahead (or whose `schedule_schema_version`
 *   is below `CURRENT_SCHEDULE_SCHEMA_VERSION`, starting from day offset `0`), bounded deterministically
 *   by bucket-days (`REPLENISH_MAX_BUCKET_DAYS_PER_RUN = 18`), row (`REPLENISH_MAX_ROWS_PER_RUN = 1000`),
 *   and invocation-level D1 query (`MAX_D1_QUERIES_PER_INVOCATION = 45`) caps per run, coalescing
 *   multi-bucket schedule rows into shared `SCHEDULE_BULK_UPSERT_SQL` chunks and a trailing bulk
 *   `BUCKET_SCHEDULE_BULK_UPDATE_SQL` per atomic `db.batch()` flush.
 */
async function replenishAndCleanupSchedules(env, {
  now = new Date(),
  maxBucketDays = REPLENISH_MAX_BUCKET_DAYS_PER_RUN,
  maxRows = REPLENISH_MAX_ROWS_PER_RUN,
  maxD1Queries = MAX_D1_QUERIES_PER_INVOCATION,
  runCleanup = true
} = {}) {
  const db = env?.DB;
  if (!db) {
    return {
      configured: false,
      replenishedBuckets: 0,
      computedBucketDays: 0,
      insertedRows: 0,
      prunedRows: 0,
      prunedBuckets: 0,
      stoppedEarly: false
    };
  }

  const nowSec = Math.floor(now.getTime() / 1000);
  const cleanupCutoffSec = nowSec - CLEANUP_RETENTION_SEC;
  const inactiveBucketCutoffSec = nowSec - INACTIVE_BUCKET_RETENTION_SEC;
  const staleBucketCutoffSec = nowSec - STALE_BUCKET_RETENTION_SEC;
  const thresholdIso = new Date(now.getTime() + REPLENISH_THRESHOLD_DAYS * 86_400_000).toISOString().slice(0, 10);
  const d1Budget = createD1QueryBudget(maxD1Queries);

  let pruneRowsRes = null;
  let pruneBucketsRes = null;
  if (runCleanup) {
    try {
      const cleanupResults = await withD1SchemaRecovery(db, () => {
        const cleanupBatch = [
          db.prepare(
            `DELETE FROM push_schedules WHERE id IN (SELECT id FROM push_schedules WHERE fire_at_utc < ? LIMIT ?)`
          ).bind(cleanupCutoffSec, CLEANUP_MAX_EXPIRED_ROWS_PER_RUN),
          db.prepare(`
            UPDATE push_buckets
            SET subscriber_count = CASE
                  WHEN subscriber_count - stale.stale_count > 0 THEN subscriber_count - stale.stale_count
                  WHEN EXISTS (
                    SELECT 1
                    FROM push_bucket_subscribers
                    WHERE bucket_id = push_buckets.bucket_id
                      AND updated_at_utc >= ?
                  ) THEN 1
                  ELSE 0
                END,
                updated_at_utc = ?
            FROM (
              SELECT bucket_id, COUNT(*) AS stale_count
              FROM (
                SELECT bucket_id
                FROM push_bucket_subscribers
                WHERE updated_at_utc < ?
                ORDER BY updated_at_utc ASC, bucket_id ASC, rowid ASC
                LIMIT ?
              )
              GROUP BY +bucket_id
            ) AS stale
            WHERE push_buckets.bucket_id = stale.bucket_id
          `).bind(staleBucketCutoffSec, nowSec, staleBucketCutoffSec, CLEANUP_MAX_STALE_SUBSCRIBERS_PER_RUN),
          db.prepare(
            `DELETE FROM push_bucket_subscribers WHERE rowid IN (SELECT rowid FROM push_bucket_subscribers WHERE updated_at_utc < ? ORDER BY updated_at_utc ASC, bucket_id ASC, rowid ASC LIMIT ?)`
          ).bind(staleBucketCutoffSec, CLEANUP_MAX_STALE_SUBSCRIBERS_PER_RUN),
          db.prepare(
            `DELETE FROM push_buckets WHERE rowid IN (SELECT rowid FROM push_buckets WHERE last_active_utc < ? AND (subscriber_count <= 0 OR last_active_utc < ?) LIMIT ?)`
          ).bind(inactiveBucketCutoffSec, staleBucketCutoffSec, CLEANUP_MAX_INACTIVE_BUCKETS_PER_RUN),
          ...buildPruneEmptyBucketsStatements(db, nowSec)
        ];
        d1Budget.record(cleanupBatch.length);
        return db.batch(cleanupBatch);
      }, { d1Budget });
      pruneRowsRes = cleanupResults?.[0] || null;
      pruneBucketsRes = cleanupResults?.[3] || null;
    } catch (cleanupErr) {
      console.error("[amli-push] Daily D1 cleanup batch failed; continuing replenishment:", cleanupErr);
      pruneRowsRes = null;
      pruneBucketsRes = null;
    }
  }

  const [dueBucketsRes] = await withD1SchemaRecovery(db, () => {
    const dueBucketsStmt = db.prepare(`
      SELECT bucket_id, lat, lng, timezone, calc_settings_json, pre_offsets_json, schedule_through_utc, hijri_offset, schedule_schema_version
      FROM (
        SELECT * FROM (
          SELECT bucket_id, lat, lng, timezone, calc_settings_json, pre_offsets_json, schedule_through_utc, hijri_offset, schedule_schema_version
          FROM push_buckets
          WHERE subscriber_count > 0
            AND COALESCE(schedule_through_utc, '') < ?
          ORDER BY COALESCE(schedule_through_utc, '') ASC
          LIMIT ?
        )
        UNION
        SELECT * FROM (
          SELECT bucket_id, lat, lng, timezone, calc_settings_json, pre_offsets_json, schedule_through_utc, hijri_offset, schedule_schema_version
          FROM push_buckets
          WHERE subscriber_count > 0
            AND schedule_schema_version < ?
          ORDER BY schedule_schema_version ASC, COALESCE(schedule_through_utc, '') ASC
          LIMIT ?
        )
      )
      ORDER BY COALESCE(schedule_through_utc, '') ASC
      LIMIT ?
    `).bind(
      thresholdIso,
      REPLENISH_BUCKET_LIMIT,
      CURRENT_SCHEDULE_SCHEMA_VERSION,
      REPLENISH_BUCKET_LIMIT,
      REPLENISH_BUCKET_LIMIT
    );
    d1Budget.record(1);
    return db.batch([dueBucketsStmt]);
  }, { d1Budget });

  const buckets = Array.isArray(dueBucketsRes?.results) ? dueBucketsRes.results : [];
  const bucketDayCap = Number.isFinite(maxBucketDays) ? Math.max(0, maxBucketDays) : Infinity;
  const rowCap = Number.isFinite(maxRows) ? Math.max(0, maxRows) : Infinity;
  let replenishedBuckets = 0;
  let computedBucketDays = 0;
  let insertedRows = 0;
  let stoppedEarly = false;
  let precomputeFn = null;

  const pendingChunks = [];
  let openRows = [];
  let openBytes = 2;
  let pendingBucketUpdates = [];

  const pendingTotalStmtCount = () =>
    pendingChunks.length + (openRows.length > 0 ? 1 : 0) + (pendingBucketUpdates.length > 0 ? 1 : 0);

  const flushPending = async () => {
    if (openRows.length > 0) {
      pendingChunks.push(JSON.stringify(openRows));
      openRows = [];
      openBytes = 2;
    }
    if (!pendingChunks.length && !pendingBucketUpdates.length) return;
    const stmts = prepareBoundSqlChunks(db, SCHEDULE_BULK_UPSERT_SQL, pendingChunks);
    if (pendingBucketUpdates.length > 0) {
      const updateChunks = chunkJsonArrayRows(pendingBucketUpdates, item => JSON.stringify(item));
      stmts.push(...prepareBoundSqlChunks(db, BUCKET_SCHEDULE_BULK_UPDATE_SQL, updateChunks));
    }
    pendingChunks.length = 0;
    pendingBucketUpdates = [];
    await executeD1Batches(db, stmts, D1_REPLENISH_BATCH_STMTS, { d1Budget });
  };
  const flushPendingIfFull = () => (
    pendingBucketUpdates.length >= D1_BULK_INSERT_MAX_ROWS || pendingTotalStmtCount() >= D1_REPLENISH_BATCH_STMTS
      ? flushPending()
      : null
  );

  for (const b of buckets) {
    await flushPendingIfFull();

    const availableForInsertChunks = d1Budget.remaining() === Infinity
      ? Infinity
      : d1Budget.remaining() - pendingChunks.length - 1;
    if (
      computedBucketDays >= bucketDayCap ||
      (replenishedBuckets > 0 && insertedRows >= rowCap) ||
      (pendingBucketUpdates.length === 0 ? d1Budget.remaining() < 2 : availableForInsertChunks < (openRows.length > 0 ? 1 : 0))
    ) {
      stoppedEarly = true;
      break;
    }

    let calcSettings = {};
    try { calcSettings = JSON.parse(b.calc_settings_json || "{}"); } catch {}
    const preOffsets = parsePreOffsetsJson(b.pre_offsets_json);
    const needsSchemaUpgrade = (Number(b.schedule_schema_version) || 0) < CURRENT_SCHEDULE_SCHEMA_VERSION;
    const startDayOffset = needsSchemaUpgrade
      ? 0
      : computeIncrementalStartDayOffset(b.schedule_through_utc, now, b.timezone);
    if (startDayOffset >= PRECOMPUTE_HORIZON_DAYS) {
      continue;
    }

    const fullDaysToCompute = PRECOMPUTE_HORIZON_DAYS - startDayOffset;
    const remainingBucketDays = bucketDayCap === Infinity
      ? fullDaysToCompute
      : Math.max(0, bucketDayCap - computedBucketDays);
    if (remainingBucketDays <= 0) {
      stoppedEarly = true;
      break;
    }

    const effectiveDays = Math.min(fullDaysToCompute, remainingBucketDays);
    const effectiveHorizonDays = startDayOffset + effectiveDays;

    if (!precomputeFn) {
      ({ precomputeBucketSchedules: precomputeFn } = await import("./precompute.js"));
    }

    const computed = precomputeFn({
      bucketId: b.bucket_id,
      lat: Number(b.lat),
      lng: Number(b.lng),
      timezone: b.timezone,
      calcSettings,
      hijriOffset: normalizePushHijriOffset(b.hijri_offset),
      showAsrFadila: Boolean(calcSettings?.showAsrFadila),
      showIshaOpt: Boolean(calcSettings?.showIshaOpt),
      preOffsets,
      startDate: now,
      startDayOffset,
      horizonDays: effectiveHorizonDays
    });

    let keptRows = computed.rows;
    let throughUtc = computed.scheduleThroughUtc;
    let committedDays = effectiveDays;
    let trimmed = false;

    if (computed.rows.length > 0) {
      if (availableForInsertChunks < 1) {
        stoppedEarly = true;
        break;
      }
      const budgeted = trimRowsToCivilDayBudget(computed.rows, availableForInsertChunks, {
        seedRows: openRows,
        seedBytes: openBytes
      });
      if (budgeted.trimmed && (!budgeted.rows.length || !budgeted.scheduleThroughUtc)) {
        stoppedEarly = true;
        break;
      }
      if (budgeted.closedJsonChunks.length > 0) {
        pendingChunks.push(...budgeted.closedJsonChunks);
      }
      openRows = budgeted.openTuples;
      openBytes = budgeted.openBytes;
      keptRows = budgeted.rows;
      if (budgeted.trimmed) {
        throughUtc = budgeted.scheduleThroughUtc;
        committedDays = Math.min(effectiveDays, budgeted.committedDays);
        trimmed = true;
      }
    } else if (d1Budget.remaining() - pendingChunks.length - (openRows.length > 0 ? 1 : 0) < 1) {
      stoppedEarly = true;
      break;
    }

    const stampVersion = (!trimmed && (startDayOffset === 0 || !needsSchemaUpgrade))
      ? CURRENT_SCHEDULE_SCHEMA_VERSION
      : null;
    pendingBucketUpdates.push([b.bucket_id, throughUtc, stampVersion, nowSec]);

    computedBucketDays += committedDays;
    insertedRows += keptRows.length;
    replenishedBuckets++;

    await flushPendingIfFull();

    if (effectiveHorizonDays < PRECOMPUTE_HORIZON_DAYS || trimmed) {
      stoppedEarly = true;
      break;
    }
  }

  await flushPending();

  return {
    configured: true,
    replenishedBuckets,
    computedBucketDays,
    insertedRows,
    prunedRows: Number(pruneRowsRes?.meta?.changes || 0),
    prunedBuckets: Number(pruneBucketsRes?.meta?.changes || 0),
    stoppedEarly
  };
}

export {
  DAILY_REPLENISH_CRON,
  CURRENT_SCHEDULE_SCHEMA_VERSION,
  PRECOMPUTE_HORIZON_DAYS,
  CLOCK_STANDALONE_DEED_IDS,
  MAX_WAIT_MS,
  MAX_STALE_SEC,
  SENDING_LEASE_SEC,
  INACTIVE_BUCKET_RETENTION_SEC,
  STALE_BUCKET_RETENTION_SEC,
  D1_SCHEMA_INIT_SQL,
  MAX_SUBREQUESTS_PER_INVOCATION,
  MAX_DUE_ROWS_PER_RUN,
  MAX_D1_QUERIES_PER_INVOCATION,
  D1_BULK_INSERT_MAX_ROWS,
  D1_BULK_INSERT_MAX_BYTES,
  REPLENISH_BUCKET_LIMIT,
  D1_REPLENISH_BATCH_STMTS,
  REPLENISH_MAX_BUCKET_DAYS_PER_RUN,
  REPLENISH_MAX_ROWS_PER_RUN,
  CLEANUP_MAX_EXPIRED_ROWS_PER_RUN,
  CLEANUP_MAX_STALE_SUBSCRIBERS_PER_RUN,
  CLEANUP_MAX_INACTIVE_BUCKETS_PER_RUN,
  CLEANUP_MAX_EMPTY_SCHEDULE_ROWS_PER_RUN,
  defaultFetch,
  createSubrequestBudget,
  createD1QueryBudget,
  parseServiceAccount,
  signBucketProof,
  hashSubscriberToken,
  verifyBucketProof,
  signGoogleServiceAccountJwt,
  getFcmAccessToken,
  invalidateFcmAccessToken,
  refreshFcmAccessTokenIfBudgeted,
  runWithFcm401Retry,
  runBudgetedFcmBatch401Retry,
  resetFcmTokenCache,
  registerWebPushForFcmToken,
  uniqueValidTopics,
  fetchFcmTokenTopics,
  mutateFcmTopicMembership,
  sliceTopicBatch,
  updateFcmTopicSubscriptions,
  buildFcmTopicMessageBody,
  quantizeCoord,
  normalizePushHijriOffset,
  normalizeBucketInput,
  computeBucketId,
  buildTopicName,
  resolveSubscribedTopics,
  resolveStaleDisabledTopics,
  formatLocalTimeArabic,
  normalizePreOffsetsList,
  parsePreOffsetsJson,
  computeIncrementalStartDayOffset,
  filterClockStandaloneDeeds,
  buildPushNotificationPayload,
  utf8ByteLength,
  chunkJsonArrayRows,
  trimRowsToCivilDayBudget,
  buildBudgetedBucketScheduleStatements,
  buildPruneEmptyBucketsStatements,
  isD1SchemaError,
  ensureD1Schema,
  withD1SchemaRecovery,
  executeD1Batches,
  claimDueSchedules,
  dispatchDueSchedules,
  replenishAndCleanupSchedules
};
