import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import worker from "../src/worker.js";
import {
  base64UrlDecode,
  base64UrlEncode,
  createVapidAuthHeader,
  createVapidSigner,
  encryptWebPushPayload,
  generateVapidKeys,
} from "../src/webpush.js";
import {
  TIMEZONE_CACHE_LIMIT,
  computeSubscriberPrayers,
  findDuePrayers,
  formatArabicTime,
  getLocalDateKey,
  getTimezoneCacheStats,
  resetTimezoneCachesForTesting,
  safeTimeZone,
} from "../src/prayer-schedule.js";
import {
  coarsenCoordinate,
  dispatchScheduledPushes,
  hashEndpoint,
} from "../src/push-backend.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const BASE_URL = "https://amli.mustafa-phd.workers.dev";
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function createMockKV() {
  const store = new Map();
  return {
    store,
    async get(key) {
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
    async delete(key) {
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };
}

async function generateSubscriberKeys() {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    keyPair,
    pubRaw,
    auth,
    p256dh: base64UrlEncode(pubRaw),
    authB64: base64UrlEncode(auth),
  };
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

function concatBytes(...arrays) {
  let total = 0;
  for (const arr of arrays) total += arr.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

// Full RFC 8291 decryptor to verify our aes128gcm encryption byte-for-byte
async function decryptAes128Gcm(encrypted, subscriberPrivateKey, uaPublicBytes, authSecret) {
  const salt = encrypted.subarray(0, 16);
  const idlen = encrypted[20];
  const asPublicBytes = encrypted.subarray(21, 21 + idlen);
  const ciphertext = encrypted.subarray(21 + idlen);

  const asPublicKey = await crypto.subtle.importKey(
    "raw",
    asPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asPublicKey }, subscriberPrivateKey, 256)
  );
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
    new Uint8Array([0x01])
  );
  const ikm = await hmacSha256(prkKey, keyInfo);
  const prk = await hmacSha256(salt, ikm);
  const cek = (
    await hmacSha256(prk, concatBytes(textEncoder.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([0x01])))
  ).subarray(0, 16);
  const nonce = (
    await hmacSha256(prk, concatBytes(textEncoder.encode("Content-Encoding: nonce\0"), new Uint8Array([0x01])))
  ).subarray(0, 12);

  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, ciphertext)
  );
  assert.equal(decrypted[decrypted.length - 1], 0x02, "Expected RFC 8188 final record delimiter 0x02");
  return textDecoder.decode(decrypted.subarray(0, decrypted.length - 1));
}

test("RFC 8292 VAPID JWT signs with ES256 and verifies against the public key", async () => {
  const keys = await generateVapidKeys();
  const header = await createVapidAuthHeader({
    endpoint: "https://fcm.googleapis.com/fcm/send/example-token",
    subject: "mailto:test@amli.app",
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
  });

  const match = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(match, `Unexpected VAPID header format: ${header}`);
  const [, jwt, pubK] = match;
  assert.equal(pubK, keys.publicKey);

  const [hB64, pB64, sB64] = jwt.split(".");
  const parsedHeader = JSON.parse(textDecoder.decode(base64UrlDecode(hB64)));
  const parsedPayload = JSON.parse(textDecoder.decode(base64UrlDecode(pB64)));
  assert.equal(parsedHeader.alg, "ES256");
  assert.equal(parsedPayload.aud, "https://fcm.googleapis.com");
  assert.equal(parsedPayload.sub, "mailto:test@amli.app");

  const verifyKey = await crypto.subtle.importKey(
    "raw",
    base64UrlDecode(keys.publicKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"]
  );
  const valid = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    verifyKey,
    base64UrlDecode(sB64),
    textEncoder.encode(`${hB64}.${pB64}`)
  );
  assert.equal(valid, true, "VAPID JWT signature must verify cleanly");
});

test("RFC 8291 aes128gcm encryption round-trips Arabic prayer notification payload", async () => {
  const subKeys = await generateSubscriberKeys();
  const original = JSON.stringify({
    title: "مفاتيح الجنان — صلاة المغرب",
    body: "حان الآن وقت صلاة المغرب (٦:١٥ م)",
    tag: "mafatih-push-2026-06-15:maghrib",
    prayerId: "maghrib",
    url: "./index.html",
  });

  const encrypted = await encryptWebPushPayload(original, subKeys.p256dh, subKeys.authB64);
  const decrypted = await decryptAes128Gcm(
    encrypted,
    subKeys.keyPair.privateKey,
    subKeys.pubRaw,
    subKeys.auth
  );
  assert.equal(decrypted, original);
});

test("computeSubscriberPrayers respects showShuruq, showAsrFadila, and showIshaOpt toggles", () => {
  const date = new Date("2026-06-15T12:00:00Z");
  const base = {
    lat: 32.0,
    lng: 44.33,
    timezone: "Asia/Baghdad",
    prefs: { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    calcSettings: { method: "Jafari" },
  };
  const minimal = computeSubscriberPrayers(base, date);
  assert.deepEqual(
    minimal.map((s) => s.id),
    ["fajr", "dhuhr", "maghrib"]
  );

  const full = computeSubscriberPrayers(
    {
      ...base,
      prefs: { showShuruq: true, showAsrFadila: true, showIshaOpt: true },
    },
    date
  );
  assert.deepEqual(
    full.map((s) => s.id),
    ["fajr", "shuruq", "dhuhr", "asr", "maghrib", "isha"]
  );
});

test("Push API endpoints expose only public VAPID key, coarsen coords, and support subscribe/unsubscribe", async () => {
  const kv = createMockKV();
  const vapid = await generateVapidKeys();
  const subKeys = await generateSubscriberKeys();
  const env = {
    PUSH_SUBSCRIPTIONS: kv,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:test@amli.app",
  };

  // Unconfigured VAPID returns 503
  const unconfigured = await worker.fetch(
    new Request(`${BASE_URL}/api/push/vapid-public-key`),
    {}
  );
  assert.equal(unconfigured.status, 503);

  // Configured VAPID returns only publicKey (never privateKey)
  const keyRes = await worker.fetch(
    new Request(`${BASE_URL}/api/push/vapid-public-key`),
    env
  );
  assert.equal(keyRes.status, 200);
  const keyJson = await keyRes.json();
  assert.equal(keyJson.publicKey, vapid.publicKey);
  assert.equal(keyJson.privateKey, undefined);

  // Reject non-HTTPS endpoint
  const badRes = await worker.fetch(
    new Request(`${BASE_URL}/api/push/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscription: {
          endpoint: "http://insecure.example/push",
          keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 },
        },
        coords: { lat: 32.02591, lng: 44.31459 },
      }),
    }),
    env
  );
  assert.equal(badRes.status, 400);

  // Valid subscription coarsens coordinates to 2 decimal places and stores minimal record
  const endpoint = "https://push.example.com/sub/abc123";
  const subRes = await worker.fetch(
    new Request(`${BASE_URL}/api/push/subscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscription: {
          endpoint,
          keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 },
        },
        coords: { lat: 32.02591, lng: 44.31459 },
        timezone: "Asia/Baghdad",
        prefs: { showShuruq: true, showAsrFadila: false, showIshaOpt: true },
        email: "should-not-be-stored@example.com",
      }),
    }),
    env
  );
  assert.equal(subRes.status, 200);
  const kvKey = await hashEndpoint(endpoint);
  const stored = JSON.parse(await kv.get(kvKey));
  assert.equal(stored.lat, coarsenCoordinate(32.02591));
  assert.equal(stored.lng, coarsenCoordinate(44.31459));
  assert.equal(stored.lat, 32.03);
  assert.equal(stored.lng, 44.31);
  assert.equal(stored.prefs.showShuruq, true);
  assert.equal(stored.prefs.showAsrFadila, false);
  assert.equal(stored.prefs.showIshaOpt, true);
  assert.equal(stored.email, undefined, "PII fields must never be stored");

  // Unsubscribe removes record from KV
  const unsubRes = await worker.fetch(
    new Request(`${BASE_URL}/api/push/unsubscribe`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }),
    env
  );
  assert.equal(unsubRes.status, 200);
  assert.equal(await kv.get(kvKey), null);
});

test("dispatchScheduledPushes sends due Arabic prayer push, deduplicates repeat ticks, and auto-prunes 404/410 endpoints", async () => {
  const kv = createMockKV();
  const vapid = await generateVapidKeys();
  const activeKeys = await generateSubscriberKeys();
  const expired410Keys = await generateSubscriberKeys();
  const expired404Keys = await generateSubscriberKeys();

  const env = {
    PUSH_SUBSCRIPTIONS: kv,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:test@amli.app",
  };

  const baseRecord = {
    lat: 32.03,
    lng: 44.31,
    timezone: "Asia/Baghdad",
    prefs: { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    calcSettings: { method: "Jafari" },
    lastSent: {},
  };

  // Compute exact Fajr time for 2026-06-15 so we can trigger cron 30 seconds after Fajr
  const prayers = computeSubscriberPrayers(baseRecord, new Date("2026-06-15T12:00:00Z"));
  const fajr = prayers.find((p) => p.id === "fajr");
  assert.ok(fajr, "Expected Fajr prayer time");
  const triggerTime = new Date(fajr.time.getTime() + 30 * 1000);

  const activeEndpoint = "https://push.example.com/active";
  const expired410Endpoint = "https://push.example.com/gone-410";
  const expired404Endpoint = "https://push.example.com/missing-404";

  await kv.put(
    await hashEndpoint(activeEndpoint),
    JSON.stringify({
      ...baseRecord,
      subscription: { endpoint: activeEndpoint, keys: { p256dh: activeKeys.p256dh, auth: activeKeys.authB64 } },
    })
  );
  await kv.put(
    await hashEndpoint(expired410Endpoint),
    JSON.stringify({
      ...baseRecord,
      subscription: { endpoint: expired410Endpoint, keys: { p256dh: expired410Keys.p256dh, auth: expired410Keys.authB64 } },
    })
  );
  await kv.put(
    await hashEndpoint(expired404Endpoint),
    JSON.stringify({
      ...baseRecord,
      subscription: { endpoint: expired404Endpoint, keys: { p256dh: expired404Keys.p256dh, auth: expired404Keys.authB64 } },
    })
  );

  const delivered = [];
  const mockFetch = async (url, init) => {
    delivered.push({ url, headers: init.headers, body: init.body });
    if (url === expired410Endpoint) return new Response("Gone", { status: 410 });
    if (url === expired404Endpoint) return new Response("Not Found", { status: 404 });
    return new Response("", { status: 201 });
  };

  const firstStats = await dispatchScheduledPushes(env, triggerTime, { fetchImpl: mockFetch });
  assert.equal(firstStats.checked, 3);
  assert.equal(firstStats.sent, 1);
  assert.equal(firstStats.pruned, 2);
  assert.equal(firstStats.errors, 0);

  // Verify active push decrypted payload matches Arabic Fajr notification
  const activeDelivery = delivered.find((d) => d.url === activeEndpoint);
  assert.ok(activeDelivery, "Expected delivery to active endpoint");
  assert.match(activeDelivery.headers.Authorization, /^vapid t=.+, k=.+$/);
  assert.equal(activeDelivery.headers["Content-Encoding"], "aes128gcm");
  const decryptedJson = JSON.parse(
    await decryptAes128Gcm(
      activeDelivery.body,
      activeKeys.keyPair.privateKey,
      activeKeys.pubRaw,
      activeKeys.auth
    )
  );
  assert.match(decryptedJson.title, /صلاة الفجر/);
  assert.match(decryptedJson.body, /حان الآن وقت صلاة الفجر/);
  assert.equal(decryptedJson.prayerId, "fajr");

  // Expired 410 and 404 endpoints must be pruned from KV
  assert.equal(await kv.get(await hashEndpoint(expired410Endpoint)), null);
  assert.equal(await kv.get(await hashEndpoint(expired404Endpoint)), null);
  assert.ok(await kv.get(await hashEndpoint(activeEndpoint)), "Active subscription must remain in KV");

  // Running cron again 20s later must NOT send duplicate Fajr notification
  const secondStats = await dispatchScheduledPushes(
    env,
    new Date(triggerTime.getTime() + 20 * 1000),
    { fetchImpl: mockFetch }
  );
  assert.equal(secondStats.checked, 1);
  assert.equal(secondStats.sent, 0);
  assert.equal(secondStats.pruned, 0);
});

test("sw.js handles push and notificationclick events and never caches /api/push/*", async () => {
  assert.match(SW_JS, /url\.pathname\.startsWith\(['"]\/api\/push\/['"]\)/);
  assert.doesNotMatch(INDEX_HTML, /VAPID_PRIVATE_KEY/, "Private VAPID key must never appear in index.html");
  assert.doesNotMatch(SW_JS, /VAPID_PRIVATE_KEY/, "Private VAPID key must never appear in sw.js");

  const listeners = new Map();
  const shown = [];
  const openedUrls = [];
  let focusedExisting = false;

  const swCtx = {
    self: null,
    URL,
    Response,
    caches: {
      open: async () => ({ addAll: async () => {}, match: async () => null, put: async () => {} }),
      keys: async () => [],
      delete: async () => true,
    },
    location: { origin: BASE_URL, href: `${BASE_URL}/sw.js` },
    skipWaiting: () => {},
    clients: {
      claim: () => {},
      matchAll: async () => [],
      openWindow: async (u) => { openedUrls.push(u); },
    },
    registration: {
      showNotification: async (title, opts) => { shown.push({ title, opts }); },
    },
    addEventListener: (type, fn) => listeners.set(type, fn),
  };
  swCtx.self = swCtx;
  vm.runInNewContext(SW_JS, swCtx);

  assert.ok(listeners.has("push"), "sw.js must register a push event listener");
  assert.ok(listeners.has("notificationclick"), "sw.js must register a notificationclick event listener");

  // Simulate push event with JSON payload
  let waitPromise = null;
  listeners.get("push")({
    data: {
      json: () => ({
        title: "مفاتيح الجنان — صلاة الظهر",
        body: "حان الآن وقت صلاة الظهر",
        tag: "mafatih-push-2026-06-15:dhuhr",
        prayerId: "dhuhr",
        url: "./index.html",
      }),
    },
    waitUntil: (p) => { waitPromise = p; },
  });
  await waitPromise;
  assert.equal(shown.length, 1);
  assert.equal(shown[0].title, "مفاتيح الجنان — صلاة الظهر");
  assert.equal(shown[0].opts.dir, "rtl");
  assert.equal(shown[0].opts.lang, "ar");

  // Simulate notificationclick with no open tabs -> opens app window
  let closed = false;
  listeners.get("notificationclick")({
    notification: { close: () => { closed = true; }, data: { url: "./index.html" } },
    waitUntil: (p) => { waitPromise = p; },
  });
  await waitPromise;
  assert.equal(closed, true);
  assert.equal(openedUrls.length, 1);
  assert.equal(openedUrls[0], `${BASE_URL}/index.html`);

  // Simulate notificationclick with existing same-origin tab -> focuses it instead of opening new window
  swCtx.clients.matchAll = async () => [
    {
      url: `${BASE_URL}/index.html`,
      focus: async () => { focusedExisting = true; },
    },
  ];
  listeners.get("notificationclick")({
    notification: { close: () => {}, data: { url: "./index.html" } },
    waitUntil: (p) => { waitPromise = p; },
  });
  await waitPromise;
  assert.equal(focusedExisting, true);
  assert.equal(openedUrls.length, 1);
});

test("dispatchScheduledPushes bounds outgoing push concurrency, separates KV concurrency, prunes 404/410 and invalid JSON, and preserves lastSent deduplication", async () => {
  const store = new Map();
  let inFlightKv = 0;
  let peakKv = 0;
  const putKeys = [];
  const deletedKeys = [];

  const kv = {
    store,
    async get(key) {
      inFlightKv++;
      if (inFlightKv > peakKv) peakKv = inFlightKv;
      await new Promise((r) => setTimeout(r, 8));
      inFlightKv--;
      return store.has(key) ? store.get(key) : null;
    },
    async put(key, val) {
      putKeys.push(key);
      store.set(key, String(val));
    },
    async delete(key) {
      deletedKeys.push(key);
      store.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const keys = [];
      for (const k of store.keys()) {
        if (k.startsWith(prefix)) keys.push({ name: k });
      }
      return { keys, list_complete: true };
    },
  };

  const vapid = await generateVapidKeys();
  const env = {
    PUSH_SUBSCRIPTIONS: kv,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:test@amli.app",
  };

  const baseRecord = {
    lat: 32.03,
    lng: 44.31,
    timezone: "Asia/Baghdad",
    prefs: { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    calcSettings: { method: "Jafari" },
    lastSent: {},
  };

  const prayers = computeSubscriberPrayers(baseRecord, new Date("2026-06-15T12:00:00Z"));
  const fajr = prayers.find((p) => p.id === "fajr");
  const triggerTime = new Date(fajr.time.getTime() + 30 * 1000);
  const subKeys = await generateSubscriberKeys();

  // 10 active due subscribers + 1 expired 410 + 1 expired 404 + 1 server 500 + 1 invalid JSON + 6 non-due subscribers
  const activeEndpoints = [];
  for (let i = 0; i < 10; i++) {
    const endpoint = `https://fcm.googleapis.com/fcm/send/active-${i}`;
    activeEndpoints.push(endpoint);
    store.set(
      await hashEndpoint(endpoint),
      JSON.stringify({
        ...baseRecord,
        subscription: { endpoint, keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 } },
      })
    );
  }

  const expired410Endpoint = "https://fcm.googleapis.com/fcm/send/expired-410";
  const expired404Endpoint = "https://updates.push.services.mozilla.com/wpush/v2/expired-404";
  const error500Endpoint = "https://updates.push.services.mozilla.com/wpush/v2/error-500";
  const expired410Key = await hashEndpoint(expired410Endpoint);
  const expired404Key = await hashEndpoint(expired404Endpoint);

  for (const endpoint of [expired410Endpoint, expired404Endpoint, error500Endpoint]) {
    store.set(
      await hashEndpoint(endpoint),
      JSON.stringify({
        ...baseRecord,
        subscription: { endpoint, keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 } },
      })
    );
  }

  const invalidJsonKey = "sub:corrupted-json-entry";
  store.set(invalidJsonKey, "{not-valid-json");

  // 6 non-due subscribers (different longitude/timezone where Fajr is not due at triggerTime)
  for (let i = 0; i < 6; i++) {
    const endpoint = `https://fcm.googleapis.com/fcm/send/not-due-${i}`;
    store.set(
      await hashEndpoint(endpoint),
      JSON.stringify({
        ...baseRecord,
        lat: 34.05,
        lng: -118.24,
        timezone: "America/Los_Angeles",
        subscription: { endpoint, keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 } },
      })
    );
  }

  let inFlightPush = 0;
  let peakPush = 0;
  const mockFetch = async (url) => {
    inFlightPush++;
    if (inFlightPush > peakPush) peakPush = inFlightPush;
    await new Promise((r) => setTimeout(r, 25));
    inFlightPush--;
    if (url === expired410Endpoint) return new Response("Gone", { status: 410 });
    if (url === expired404Endpoint) return new Response("Not Found", { status: 404 });
    if (url === error500Endpoint) return new Response("Server Error", { status: 500 });
    return new Response("", { status: 201 });
  };

  const configuredLimit = 4;
  const firstStats = await dispatchScheduledPushes(env, triggerTime, {
    fetchImpl: mockFetch,
    concurrency: configuredLimit,
  });

  assert.equal(firstStats.checked, 20);
  assert.equal(firstStats.sent, 10);
  assert.equal(firstStats.pruned, 3, "Expected 410, 404, and invalid JSON entries to be pruned");
  assert.equal(firstStats.errors, 1);

  assert.ok(peakPush > 1, `Expected concurrent Web Push requests (peakPush=${peakPush})`);
  assert.ok(
    peakPush <= configuredLimit,
    `Expected peakPush (${peakPush}) <= configured concurrency (${configuredLimit})`
  );
  assert.ok(peakKv > configuredLimit, `Expected KV reads to run beyond push limit (peakKv=${peakKv})`);
  assert.ok(peakKv <= 16, `Expected peakKv (${peakKv}) <= 16`);

  assert.equal(store.has(expired410Key), false);
  assert.equal(store.has(expired404Key), false);
  assert.equal(store.has(invalidJsonKey), false);
  assert.equal(putKeys.includes(expired410Key), false, "Expired 410 endpoint must not receive follow-up KV.put");
  assert.equal(putKeys.includes(expired404Key), false, "Expired 404 endpoint must not receive follow-up KV.put");
  assert.equal(putKeys.length, 10);

  // Repeat tick 20 seconds later must deduplicate all 10 already-sent subscribers
  const secondStats = await dispatchScheduledPushes(
    env,
    new Date(triggerTime.getTime() + 20 * 1000),
    { fetchImpl: mockFetch, concurrency: configuredLimit }
  );
  assert.equal(secondStats.checked, 17);
  assert.equal(secondStats.sent, 0);
  assert.equal(secondStats.pruned, 0);
  assert.equal(secondStats.errors, 1, "Only the previously failing 500 endpoint should retry");
});

test("dispatchScheduledPushes default concurrency stays at or below 6 and caches VAPID key import + per-origin JWTs", async () => {
  const kv = createMockKV();
  const vapid = await generateVapidKeys();
  const subKeys = await generateSubscriberKeys();
  const env = {
    PUSH_SUBSCRIPTIONS: kv,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:test@amli.app",
  };

  const baseRecord = {
    lat: 32.03,
    lng: 44.31,
    timezone: "Asia/Baghdad",
    prefs: { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    calcSettings: { method: "Jafari" },
    lastSent: {},
  };

  const prayers = computeSubscriberPrayers(baseRecord, new Date("2026-06-15T12:00:00Z"));
  const fajr = prayers.find((p) => p.id === "fajr");
  const triggerTime = new Date(fajr.time.getTime() + 30 * 1000);

  // 12 due subscribers across 2 push gateway origins (6 FCM, 6 Mozilla)
  for (let i = 0; i < 6; i++) {
    const fcmUrl = `https://fcm.googleapis.com/fcm/send/sub-${i}`;
    const mozUrl = `https://updates.push.services.mozilla.com/wpush/v2/sub-${i}`;
    await kv.put(
      await hashEndpoint(fcmUrl),
      JSON.stringify({
        ...baseRecord,
        subscription: { endpoint: fcmUrl, keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 } },
      })
    );
    await kv.put(
      await hashEndpoint(mozUrl),
      JSON.stringify({
        ...baseRecord,
        subscription: { endpoint: mozUrl, keys: { p256dh: subKeys.p256dh, auth: subKeys.authB64 } },
      })
    );
  }

  let ecdsaImportCount = 0;
  let ecdsaSignCount = 0;
  const origImportKey = crypto.subtle.importKey.bind(crypto.subtle);
  const origSign = crypto.subtle.sign.bind(crypto.subtle);

  crypto.subtle.importKey = async (format, keyData, algorithm, extractable, usages) => {
    if (format === "jwk" && algorithm?.name === "ECDSA") {
      ecdsaImportCount++;
    }
    return origImportKey(format, keyData, algorithm, extractable, usages);
  };
  crypto.subtle.sign = async (algorithm, key, data) => {
    if (algorithm?.name === "ECDSA") {
      ecdsaSignCount++;
    }
    return origSign(algorithm, key, data);
  };

  let inFlightPush = 0;
  let peakPush = 0;
  const headersByOrigin = new Map();

  try {
    const stats = await dispatchScheduledPushes(env, triggerTime, {
      fetchImpl: async (url, init) => {
        inFlightPush++;
        if (inFlightPush > peakPush) peakPush = inFlightPush;
        const origin = new URL(url).origin;
        if (!headersByOrigin.has(origin)) headersByOrigin.set(origin, new Set());
        headersByOrigin.get(origin).add(init.headers.Authorization);
        await new Promise((r) => setTimeout(r, 20));
        inFlightPush--;
        return new Response("", { status: 201 });
      },
    });

    assert.equal(stats.checked, 12);
    assert.equal(stats.sent, 12);
    assert.equal(stats.pruned, 0);
    assert.equal(stats.errors, 0);
  } finally {
    crypto.subtle.importKey = origImportKey;
    crypto.subtle.sign = origSign;
  }

  assert.ok(peakPush > 1, `Expected default concurrent push delivery (peakPush=${peakPush})`);
  assert.ok(peakPush <= 6, `Expected default peakPush (${peakPush}) <= 6`);
  assert.equal(ecdsaImportCount, 1, "ECDSA P-256 VAPID JWK should be imported once per run");
  assert.equal(ecdsaSignCount, 2, "VAPID JWT should be signed once per unique push origin");
  assert.equal(headersByOrigin.get("https://fcm.googleapis.com").size, 1);
  assert.equal(headersByOrigin.get("https://updates.push.services.mozilla.com").size, 1);

  // Also verify direct createVapidAuthHeader with explicit signer reuses cached header
  const signer = createVapidSigner({
    subject: "mailto:test@amli.app",
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
    nowMs: triggerTime.getTime(),
  });
  const h1 = await createVapidAuthHeader({
    endpoint: "https://fcm.googleapis.com/fcm/send/a",
    signer,
  });
  const h2 = await createVapidAuthHeader({
    endpoint: "https://fcm.googleapis.com/fcm/send/b",
    signer,
  });
  assert.equal(h1, h2, "Same-origin endpoints must share cached VAPID Authorization header");
});

test("safeTimeZone, getLocalDateKey, and formatArabicTime match Intl outputs and keep formatter caches bounded", () => {
  resetTimezoneCachesForTesting();
  const sampleDate = new Date("2026-06-15T15:45:00Z");

  assert.equal(safeTimeZone("Asia/Baghdad"), "Asia/Baghdad");
  assert.equal(safeTimeZone("  Asia/Baghdad  "), "Asia/Baghdad");
  assert.equal(safeTimeZone("Invalid/Time_Zone"), "UTC");
  assert.equal(safeTimeZone(""), "UTC");
  assert.equal(safeTimeZone(null), "UTC");

  for (const tz of ["Asia/Baghdad", "America/Los_Angeles", "Europe/London", "UTC", "Invalid/Zone"]) {
    const expectedTz = tz === "Invalid/Zone" ? "UTC" : tz;
    const expectedDateKeyParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: expectedTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(sampleDate);
    const expectedDateKey = `${expectedDateKeyParts.find((p) => p.type === "year").value}-${expectedDateKeyParts.find((p) => p.type === "month").value}-${expectedDateKeyParts.find((p) => p.type === "day").value}`;
    const expectedArabic = new Intl.DateTimeFormat("ar", {
      timeZone: expectedTz,
      hour: "numeric",
      minute: "2-digit",
    }).format(sampleDate);

    assert.equal(getLocalDateKey(sampleDate, tz), expectedDateKey);
    assert.equal(formatArabicTime(sampleDate, tz), expectedArabic);
  }

  // Feed more than TIMEZONE_CACHE_LIMIT distinct valid timezones and verify LRU cap holds
  const allZones = Intl.supportedValuesOf("timeZone").slice(0, TIMEZONE_CACHE_LIMIT + 20);
  for (const tz of allZones) {
    assert.equal(safeTimeZone(tz), tz);
    getLocalDateKey(sampleDate, tz);
    formatArabicTime(sampleDate, tz);
  }

  const stats = getTimezoneCacheStats();
  assert.ok(stats.validatedTimeZones <= TIMEZONE_CACHE_LIMIT);
  assert.ok(stats.dateKeyFormatters <= TIMEZONE_CACHE_LIMIT);
  assert.ok(stats.arabicTimeFormatters <= TIMEZONE_CACHE_LIMIT);
  assert.equal(stats.validatedTimeZones, TIMEZONE_CACHE_LIMIT);
  assert.equal(stats.dateKeyFormatters, TIMEZONE_CACHE_LIMIT);
  assert.equal(stats.arabicTimeFormatters, TIMEZONE_CACHE_LIMIT);
});
