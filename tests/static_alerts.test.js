import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import WorshipSchedule, { buildCoreWorshipStations } from "../src/worship-schedule.js";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML = loadAppSources().combined;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const WRANGLER_JSONC = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
const ADHAN_SRC = fs.readFileSync(path.join(ROOT, "adhan.umd.min.js"), "utf8");

function extractFunctionSource(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start !== -1, `Could not find function ${name}`);
  let idx = source.indexOf("{", start);
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === "{") depth++;
    else if (source[idx] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, idx + 1);
    }
  }
  throw new Error(`Unbalanced braces for function ${name}`);
}

function loadPrayerAndAlertHarness(initialState = {}) {
  const fmtStart = INDEX_HTML.indexOf("const TIME_FMT = ");
  const fmtEnd = INDEX_HTML.indexOf("function getPrayerPeriodBucket(");
  assert.ok(fmtStart !== -1 && fmtEnd > fmtStart, "Could not locate prayer formatting/calc helpers");

  const stationsSrc = [
    extractFunctionSource(INDEX_HTML, "getWorshipCacheKey"),
    extractFunctionSource(INDEX_HTML, "buildWorshipStations"),
  ].join("\n\n");

  const prefsStart = INDEX_HTML.indexOf('const ALERT_PREFS_KEY = ');
  const prefsEnd = INDEX_HTML.indexOf('const DEFAULT_COLLECTION_ID = ');
  assert.ok(prefsStart !== -1 && prefsEnd > prefsStart, "Could not locate alert prefs helpers");

  const alertStart = INDEX_HTML.indexOf("function showPrayerNotification(");
  const alertEnd = INDEX_HTML.indexOf("function renderWorshipTimes(");
  assert.ok(alertStart !== -1 && alertEnd > alertStart, "Could not locate alert scheduler helpers");

  const storageMap = new Map();
  const swNotifs = [];
  const swMessages = [];
  const periodicSyncRegs = [];
  const scheduledTimeouts = [];
  const clearedTimeouts = [];
  let nextTimeoutId = 1;

  class FakeNotification {
    static permission = "granted";
    constructor(title, opts) {
      swNotifs.push({ via: "window", title, opts });
    }
  }

  const state = {
    coords: { lat: 32.0259, lng: 44.3462 },
    location: { tz: "Asia/Baghdad" },
    calcSettings: null,
    showShuruq: true,
    showAsrFadila: false,
    showIshaOpt: true,
    firedToday: {},
    data: [],
    dataLoaded: true,
    ...initialState,
  };

  const sandbox = {
    window: {},
    self: {},
    PrayerTiming,
    WorshipSchedule,
    Date,
    Math,
    Array,
    Number,
    String,
    Boolean,
    Object,
    Set,
    Map,
    JSON,
    Intl,
    Promise,
    FIRED_ALERTS_KEY: "mafatih_fired_alerts_v1",
    ALERT_CATCHUP_MS: 5 * 60 * 1000,
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    Notification: FakeNotification,
    navigator: {
      serviceWorker: {
        controller: {
          postMessage: (msg) => swMessages.push(msg),
        },
        getRegistration: async () => ({
          active: {
            postMessage: (msg) => swMessages.push(msg),
          },
          showNotification: async (title, opts) => {
            swNotifs.push({ via: "sw", title, opts });
          },
          periodicSync: {
            register: async (tag, opts) => {
              periodicSyncRegs.push({ tag, opts });
            },
          },
        }),
        ready: Promise.resolve({
          active: {
            postMessage: (msg) => swMessages.push(msg),
          },
          showNotification: async (title, opts) => {
            swNotifs.push({ via: "sw", title, opts });
          },
          periodicSync: {
            register: async (tag, opts) => {
              periodicSyncRegs.push({ tag, opts });
            },
          },
        }),
      },
    },
    setTimeout: (fn, delay) => {
      const id = nextTimeoutId++;
      scheduledTimeouts.push({ id, fn, delay });
      return id;
    },
    clearTimeout: (id) => {
      clearedTimeouts.push(id);
    },
    state,
    groupMafatihByStation: () => ({ grouped: new Map(), anytime: [] }),
    saveFiredAlerts: (map, dayKey) => {
      const pruned = {};
      const prefix = `${dayKey}-`;
      for (const [k, v] of Object.entries(map || {})) {
        if (v && k.startsWith(prefix)) pruned[k] = true;
      }
      storageMap.set("mafatih_fired_alerts_v1", JSON.stringify(pruned));
    },
    tickWorshipClockCalls: 0,
    tickWorshipClock: () => {
      sandbox.tickWorshipClockCalls++;
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;

  const code = `
    ${ADHAN_SRC}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    function getPrayerPeriodBucket() { return 0; }
    ${INDEX_HTML.slice(prefsStart, prefsEnd)}
    ${INDEX_HTML.slice(fmtStart, fmtEnd)}
    ${stationsSrc}
    ${INDEX_HTML.slice(alertStart, alertEnd)}
    moduleExports = {
      adhan,
      state,
      fmtTime,
      buildAdhanParameters,
      getBaseTimes,
      getCachedBaseTimes,
      invalidateWorshipCache,
      buildWorshipStations,
      ALERT_PREFS_KEY,
      ADHAN_AUDIO_CACHE,
      ADHAN_CLIPS,
      DEFAULT_ALERT_PREFS,
      isAdhanClipMode,
      normalizeAlertPrefs,
      loadAlertPrefs,
      saveAlertPrefs,
      getStationAlertPrefKey,
      buildAlertStations,
      unlockAlertAudio,
      playAlertChime,
      isAdhanClipCached,
      pruneUnusedAdhanCache,
      cacheAdhanClip,
      playAdhanClip,
      stopAdhanPlayback,
      handlePlayAdhanTrigger,
      buildSwSchedulePayload,
      syncScheduleToServiceWorker,
      scheduleNextStationAlert,
      checkStationNotifications,
      worshipCache,
    };
  `;
  vm.runInNewContext(code, sandbox);

  return {
    ...sandbox.moduleExports,
    storageMap,
    sandbox,
    swNotifs,
    swMessages,
    periodicSyncRegs,
    scheduledTimeouts,
    clearedTimeouts,
    getTickCalls: () => sandbox.tickWorshipClockCalls,
  };
}

test("no Worker push backend files, /api/push/ routes, or cron/KV bindings remain", () => {
  for (const rel of [
    "src/prayer-schedule.js",
    "src/push-backend.js",
    "src/webpush.js",
    "src/worker.js",
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} must be removed`);
  }

  for (const [label, content] of [
    ["index.html", INDEX_HTML],
    ["sw.js", SW_JS],
    ["wrangler.jsonc", WRANGLER_JSONC],
  ]) {
    assert.doesNotMatch(content, /\/api\/push\//, `${label} must not reference /api/push/`);
    assert.doesNotMatch(content, /PUSH_API_BASE/, `${label} must not reference PUSH_API_BASE`);
    assert.doesNotMatch(content, /src\/prayer-schedule\.js/, `${label} must not reference src/prayer-schedule.js`);
    assert.doesNotMatch(content, /src\/push-backend\.js/, `${label} must not reference src/push-backend.js`);
    assert.doesNotMatch(content, /src\/webpush\.js/, `${label} must not reference src/webpush.js`);
  }

  assert.doesNotMatch(INDEX_HTML, /notifSubscribeBtn|notifUnsubscribeBtn/, "index.html must not contain Web Push subscribe/unsubscribe buttons");
  assert.doesNotMatch(SW_JS, /addEventListener\(\s*['"]push['"]/, "sw.js must not listen for server push events");
  assert.doesNotMatch(WRANGLER_JSONC, /triggers|crons|kv_namespaces|VAPID/, "wrangler.jsonc must not define cron triggers or KV/VAPID push bindings");
});

test("buildAdhanParameters sets adhan.Rounding.None with zero rounding error across Najaf, Baghdad, Qom, and London", () => {
  const cities = [
    { name: "Najaf", lat: 32.0259, lng: 44.3462, tz: "Asia/Baghdad" },
    { name: "Baghdad", lat: 33.3152, lng: 44.3661, tz: "Asia/Baghdad" },
    { name: "Qom", lat: 34.6416, lng: 50.8746, tz: "Asia/Tehran" },
    { name: "London", lat: 51.5074, lng: -0.1278, tz: "Europe/London" },
  ];
  const probeDates = [
    new Date(2026, 2, 20, 12, 0, 0),
    new Date(2026, 5, 21, 12, 0, 0),
    new Date(2026, 11, 21, 12, 0, 0),
  ];

  let nonZeroSecondsObserved = 0;

  for (const city of cities) {
    const h = loadPrayerAndAlertHarness({
      coords: { lat: city.lat, lng: city.lng },
      location: { tz: city.tz },
    });
    const coords = new h.adhan.Coordinates(city.lat, city.lng);
    const params = h.buildAdhanParameters(coords, null);
    assert.equal(params.rounding, h.adhan.Rounding.None, `${city.name}: params.rounding must be adhan.Rounding.None`);

    for (const probe of probeDates) {
      const refParams = h.adhan.CalculationMethod.Tehran();
      refParams.fajrAngle = 16;
      refParams.maghribAngle = 4.5;
      refParams.ishaAngle = 14;
      refParams.highLatitudeRule = h.adhan.HighLatitudeRule.recommended(coords);
      refParams.madhab = h.adhan.Madhab.Shafi;
      refParams.rounding = h.adhan.Rounding.None;

      const refPt = new h.adhan.PrayerTimes(coords, probe, refParams);
      const { pt } = h.getBaseTimes(probe);

      for (const key of ["fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha"]) {
        assert.equal(
          pt[key].getTime(),
          refPt[key].getTime(),
          `${city.name} ${probe.toISOString()} ${key}: expected 0ms rounding diff`
        );
        if (pt[key].getSeconds() !== 0) nonZeroSecondsObserved++;
      }
    }
  }

  assert.ok(
    nonZeroSecondsObserved > 0,
    "Expected unrounded adhan outputs to preserve non-zero seconds across the 4-city probe matrix"
  );
});

test("buildWorshipStations offsets, labels, ar-IQ Eastern Arabic formatting, and checkStationNotifications match identically", async () => {
  const probe = new Date(2026, 4, 15, 12, 0, 0);
  const h = loadPrayerAndAlertHarness({
    coords: { lat: 33.3152, lng: 44.3661 },
    location: { tz: "Asia/Baghdad" },
    showShuruq: true,
    showAsrFadila: true,
    showIshaOpt: true,
  });

  const { pt } = h.getCachedBaseTimes(probe).baseTimes;
  const stations = h.buildWorshipStations(probe);
  const byId = new Map(stations.map((s) => [s.id, s]));

  // Verify exact offsets and labels match shared WorshipSchedule module
  const cachedBase = h.getCachedBaseTimes(probe);
  const directCore = buildCoreWorshipStations({
    pt,
    sunnah: cachedBase.baseTimes.sunnah,
    nextFajr: cachedBase.nextBaseTimes ? cachedBase.nextBaseTimes.pt.fajr : h.getBaseTimes(new Date(probe.getFullYear(), probe.getMonth(), probe.getDate() + 1, 12, 0, 0)).pt.fajr,
    now: probe,
    showShuruq: true,
    showAsrFadila: true,
    showIshaOpt: true,
  });
  const directById = new Map(directCore.map((s) => [s.id, s]));
  for (const id of ["subh", "shuruq", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.equal(byId.get(id).time.getTime(), directById.get(id).time.getTime(), `${id}: alert station must match shared WorshipSchedule start time`);
  }

  assert.equal(byId.get("subh").time.getTime() - pt.fajr.getTime(), 0, "subh must start at pt.fajr with 0 min offset");
  assert.equal(byId.get("subh").name, "صلاة الصبح");

  assert.equal(byId.get("shuruq").time.getTime() - pt.sunrise.getTime(), 15 * 60 * 1000, "shuruq must be pt.sunrise + 15 min");
  assert.equal(byId.get("shuruq").name, "صلاة الشروق");

  assert.equal(byId.get("dhuhr").time.getTime(), pt.dhuhr.getTime());
  assert.equal(byId.get("asr").time.getTime(), pt.asr.getTime());
  assert.equal(byId.get("maghrib").time.getTime(), pt.maghrib.getTime());

  assert.equal(byId.get("isha").time.getTime(), pt.isha.getTime(), "optional isha must start at pt.isha");
  assert.equal(byId.get("isha").name, "صلاة العشاء (منفصلة)");

  // Verify ar-IQ-u-nu-latn Western Arabic digits (no Eastern ٠-٩ digits)
  for (const id of ["subh", "shuruq", "dhuhr", "maghrib", "isha"]) {
    const formatted = h.fmtTime(byId.get(id).time, "Asia/Baghdad");
    assert.match(formatted, /[0-9]/, `${id}: expected Western Arabic digits in '${formatted}'`);
    assert.doesNotMatch(formatted, /[٠-٩]/, `${id}: must not contain Eastern digits in '${formatted}'`);
  }

  // Fire checkStationNotifications at exact start of subh, shuruq, and isha
  const coreStations = h.worshipCache.coreStations;
  for (const id of ["subh", "shuruq", "isha"]) {
    const st = byId.get(id);
    h.checkStationNotifications(new Date(st.time.getTime()), coreStations);
  }
  await new Promise((r) => setTimeout(r, 15));

  const swFired = h.swNotifs.filter((n) => n.via === "sw");
  const swByTag = new Map(swFired.map((n) => [n.opts.tag, n]));
  assert.ok(swFired.length >= 3, "Expected at least 3 notifications dispatched through SW showNotification");

  for (const id of ["subh", "shuruq", "isha"]) {
    const st = byId.get(id);
    const expectedTag = `${st.time.toDateString()}-${id}`;
    const notif = swByTag.get(expectedTag);
    assert.ok(notif, `Expected SW notification for ${id}`);
    const expectedTime = h.fmtTime(st.time, "Asia/Baghdad");
    assert.equal(notif.title, `مفاتيح الجنان — ${st.name}`);
    assert.equal(notif.opts.body, `حان الآن وقت ${st.name} (${expectedTime})`);
    assert.equal(notif.opts.tag, expectedTag);
    assert.equal(notif.opts.dir, "rtl");
    assert.equal(notif.opts.lang, "ar");
  }
});

test("scheduleNextStationAlert schedules exact millisecond setTimeout and syncScheduleToServiceWorker posts schedule without coordinates", async () => {
  const probe = new Date(2026, 4, 15, 3, 0, 0);
  const h = loadPrayerAndAlertHarness({
    coords: { lat: 32.0259, lng: 44.3462 },
    location: { tz: "Asia/Baghdad" },
    showShuruq: true,
    showIshaOpt: true,
  });

  const stations = h.buildWorshipStations(probe);
  const coreStations = h.worshipCache.coreStations;
  const subh = coreStations.find((s) => s.id === "subh");
  const nowBeforeSubh = new Date(subh.time.getTime() - 12345);

  const scheduled1 = h.scheduleNextStationAlert(nowBeforeSubh, coreStations);
  assert.ok(["fajr", "subh"].includes(scheduled1.id), `Expected fajr/subh at pt.fajr, got ${scheduled1.id}`);
  assert.equal(scheduled1.time, subh.time.getTime(), "Expected target time to match pt.fajr/subh");
  assert.equal(scheduled1.delay, 12345, "Expected exact millisecond delay to next core station");
  assert.equal(h.scheduledTimeouts.length, 1);

  // Calling again with same next target should not churn setTimeout
  const scheduled2 = h.scheduleNextStationAlert(new Date(subh.time.getTime() - 11345), coreStations);
  assert.equal(scheduled2.id, scheduled1.id);
  assert.equal(h.scheduledTimeouts.length, 1, "Redundant schedule calls for same target must not recreate setTimeout");

  // Triggering the timeout invokes tickWorshipClock
  h.scheduledTimeouts[0].fn();
  assert.equal(h.getTickCalls(), 1, "Precision timeout callback must invoke tickWorshipClock()");

  // Sync schedule to SW and verify zero coordinates leak in payload
  const payload = h.syncScheduleToServiceWorker(nowBeforeSubh, coreStations, true);
  await new Promise((r) => setTimeout(r, 15));

  assert.ok(payload && payload.stations.length >= 6);
  const serialized = JSON.stringify(payload);
  assert.doesNotMatch(serialized, /32\.0259|44\.3462|coords|lat|lng/, "SW schedule payload must never contain user coordinates");
  assert.ok(
    h.swMessages.some((m) => m.type === "SYNC_PRAYER_SCHEDULE" && m.schedule.dayKey === nowBeforeSubh.toDateString()),
    "Expected SYNC_PRAYER_SCHEDULE message posted to service worker"
  );
  assert.ok(
    h.periodicSyncRegs.some((r) => r.tag === "prayer-alerts-sync"),
    "Expected optional periodicSync registration for prayer-alerts-sync"
  );
});

test("sw.js bumps CACHE_NAME to v41+, caches synced schedule, and dispatches due periodicsync alerts without duplicates or network calls", async () => {
  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 41, `Expected CACHE_NAME >= v41, got ${cacheMatch && cacheMatch[0]}`);

  const listeners = new Map();
  const cacheStores = new Map();
  const shownNotifications = [];
  let fetchCalls = 0;

  const mockCaches = {
    open: async (name) => {
      if (!cacheStores.has(name)) cacheStores.set(name, new Map());
      const store = cacheStores.get(name);
      return {
        put: async (key, res) => store.set(String(key), res),
        match: async (key) => store.get(String(key)) || undefined,
      };
    },
    keys: async () => [...cacheStores.keys()],
    delete: async (name) => cacheStores.delete(name),
  };

  class MockResponse {
    constructor(body, init = {}) {
      this._body = String(body);
      this.headers = init.headers || {};
    }
    async json() {
      return JSON.parse(this._body);
    }
  }

  const swSandbox = {
    URL,
    Date,
    Number,
    Array,
    Object,
    JSON,
    Promise,
    Response: MockResponse,
    caches: mockCaches,
    fetch: () => {
      fetchCalls++;
      throw new Error("periodicsync must not make network requests");
    },
    self: null,
  };
  swSandbox.self = {
    location: { href: "https://amli.example/sw.js", origin: "https://amli.example" },
    addEventListener: (type, fn) => listeners.set(type, fn),
    skipWaiting: () => {},
    clients: { claim: () => {}, matchAll: async () => [] },
    registration: {
      showNotification: async (title, opts) => {
        shownNotifications.push({ title, opts });
      },
    },
  };

  vm.runInNewContext(SW_JS, swSandbox);

  assert.ok(listeners.has("message"), "sw.js must register a message listener");
  assert.ok(listeners.has("periodicsync"), "sw.js must register a periodicsync listener");

  const baseNow = new Date(2026, 4, 15, 5, 0, 0).getTime();
  const dayKey = new Date(baseNow).toDateString();

  // 1. Send SYNC_PRAYER_SCHEDULE message
  let msgPromise = null;
  listeners.get("message")({
    data: {
      type: "SYNC_PRAYER_SCHEDULE",
      schedule: {
        dayKey,
        catchupMs: 5 * 60 * 1000,
        updatedAt: baseNow,
        stations: [
          { id: "subh", name: "صلاة الصبح", timeMs: baseNow - 60_000, formattedTime: "٠٤:٥٩ ص", tag: `${dayKey}-subh` },
          { id: "shuruq", name: "صلاة الشروق", timeMs: baseNow - 120_000, formattedTime: "٠٤:٥٨ ص", tag: `${dayKey}-shuruq` },
          { id: "dhuhr", name: "صلاة الظهر", timeMs: baseNow + 3600_000, formattedTime: "١٢:٠٠ م", tag: `${dayKey}-dhuhr` },
        ],
      },
    },
    waitUntil: (p) => { msgPromise = p; },
  });
  await msgPromise;

  // 2. Mark subh as already fired by the foreground page
  let markPromise = null;
  listeners.get("message")({
    data: { type: "MARK_PRAYER_FIRED", tag: `${dayKey}-subh`, dayKey },
    waitUntil: (p) => { markPromise = p; },
  });
  await markPromise;

  // 3. Fire periodicsync at baseNow: only shuruq should dispatch (subh already fired, dhuhr in future)
  const RealDateNow = Date.now;
  swSandbox.Date = { ...Date, now: () => baseNow };
  try {
    let syncPromise = null;
    listeners.get("periodicsync")({
      tag: "prayer-alerts-sync",
      waitUntil: (p) => { syncPromise = p; },
    });
    await syncPromise;

    assert.equal(shownNotifications.length, 1, "Only unfired due station (shuruq) should notify");
    assert.equal(shownNotifications[0].title, "مفاتيح الجنان — صلاة الشروق");
    assert.equal(shownNotifications[0].opts.body, "حان الآن وقت صلاة الشروق (٠٤:٥٨ ص)");
    assert.equal(shownNotifications[0].opts.tag, `${dayKey}-shuruq`);
    assert.equal(fetchCalls, 0, "periodicsync must perform zero network fetches");

    // 4. Re-running periodicsync must not duplicate shuruq
    let syncPromise2 = null;
    listeners.get("periodicsync")({
      tag: "prayer-alerts-sync",
      waitUntil: (p) => { syncPromise2 = p; },
    });
    await syncPromise2;
    assert.equal(shownNotifications.length, 1, "Second periodicsync must not duplicate already-fired notification");
  } finally {
    swSandbox.Date.now = RealDateNow;
  }
});

test("buildSwSchedulePayload carries city timezone and syncScheduleToServiceWorker resyncs when timezone changes", async () => {
  const probe = new Date(2026, 4, 15, 3, 0, 0);
  const h = loadPrayerAndAlertHarness({
    coords: { lat: 31.8356, lng: 47.1449 },
    location: { tz: "Asia/Baghdad", source: "default" },
    showShuruq: true,
    showIshaOpt: true,
  });

  h.buildWorshipStations(probe);
  const coreStations = h.worshipCache.coreStations;

  const p1 = h.syncScheduleToServiceWorker(probe, coreStations, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(p1.timezone, "Asia/Baghdad");
  const subh1 = p1.stations.find((s) => s.id === "subh");
  assert.equal(subh1.formattedTime, h.fmtTime(coreStations.find((s) => s.id === "subh").time, "Asia/Baghdad"));
  const countAfterFirst = h.swMessages.filter((m) => m.type === "SYNC_PRAYER_SCHEDULE").length;
  assert.equal(countAfterFirst, 1);

  // Calling again with identical timezone and stations does not re-post
  h.syncScheduleToServiceWorker(probe, coreStations, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(h.swMessages.filter((m) => m.type === "SYNC_PRAYER_SCHEDULE").length, 1);

  // Changing timezone (e.g., to Asia/Tehran) must trigger a resync even with force=false
  h.state.location.tz = "Asia/Tehran";
  const p2 = h.syncScheduleToServiceWorker(probe, coreStations, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(p2.timezone, "Asia/Tehran");
  const subh2 = p2.stations.find((s) => s.id === "subh");
  assert.equal(subh2.formattedTime, h.fmtTime(coreStations.find((s) => s.id === "subh").time, "Asia/Tehran"));
  assert.notEqual(subh2.formattedTime, subh1.formattedTime);
  assert.equal(h.swMessages.filter((m) => m.type === "SYNC_PRAYER_SCHEDULE").length, 2);
});

test("syncNotifBtn shows default-location warning only when granted under default source and hides it after city confirmation", () => {
  const syncNotifBtnSrc = extractFunctionSource(INDEX_HTML, "syncNotifBtn");
  const elements = {
    "#notifBtn": { hidden: false, title: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    "#notifIcon": {},
    "#notifStateBadge": { textContent: "", className: "" },
    "#notifStatusText": { textContent: "" },
    "#notifRecoverySteps": { innerHTML: "", hidden: true },
    "#notifDefaultLocWarn": { hidden: true },
  };
  const sandbox = {
    $: (sel) => elements[sel] || null,
    setSvgIcon: () => {},
    Notification: { permission: "granted" },
    state: { location: { source: "default", tz: "Asia/Baghdad" } },
    window: {},
    moduleExports: null,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(`${syncNotifBtnSrc}\nmoduleExports = { syncNotifBtn };`, sandbox);

  // Granted + default location -> inline warning visible
  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifDefaultLocWarn"].hidden, false);

  // Confirmed city -> inline warning hidden
  sandbox.state.location.source = "city";
  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifDefaultLocWarn"].hidden, true);

  // Default permission + default location -> inline warning hidden
  sandbox.state.location.source = "default";
  sandbox.Notification.permission = "default";
  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifDefaultLocWarn"].hidden, true);
});

test("migrateLegacyLocationIfNeeded re-renders worship times and resyncs alerts when filling timezone", () => {
  const migrateSrc = extractFunctionSource(INDEX_HTML, "migrateLegacyLocationIfNeeded");
  let invalidated = 0;
  let rendered = 0;
  let syncedUI = 0;
  const sandbox = {
    state: {
      locationNeedsMigration: true,
      cities: [{ cityAr: "مكة المكرمة", countryAr: "السعودية", tz: "Asia/Riyadh", lat: 21.4225, lng: 39.8262 }],
      location: { lat: 21.4225, lng: 39.8262, cityAr: "", countryAr: "", tz: "", source: "gps" },
    },
    findNearestCity: () => ({ city: { cityAr: "مكة المكرمة", countryAr: "السعودية", tz: "Asia/Riyadh" } }),
    persistLocation: () => {},
    syncLocationUI: () => { syncedUI++; },
    invalidateWorshipCache: () => { invalidated++; },
    renderWorshipTimes: () => { rendered++; },
    moduleExports: null,
  };
  vm.runInNewContext(`${migrateSrc}\nmoduleExports = { migrateLegacyLocationIfNeeded };`, sandbox);

  const migrated = sandbox.moduleExports.migrateLegacyLocationIfNeeded();
  assert.equal(migrated, true);
  assert.equal(sandbox.state.location.tz, "Asia/Riyadh");
  assert.equal(syncedUI, 1);
  assert.equal(invalidated, 1);
  assert.equal(rendered, 1);
});

test("toast switches #snackIcon by variant and dismissToast clears timeout and hides #snack", () => {
  assert.match(INDEX_HTML, /<symbol id="ic-error" viewBox="0 -960 960 960">/, "inline SVG sprite must define #ic-error");
  assert.match(INDEX_HTML, /<svg class="ms s18" id="snackIcon" aria-hidden="true">/, "#snack must include #snackIcon");

  const setSvgIconSrc = extractFunctionSource(INDEX_HTML, "setSvgIcon");
  const dismissToastSrc = extractFunctionSource(INDEX_HTML, "dismissToast");
  const toastSrc = extractFunctionSource(INDEX_HTML, "toast");

  const useEl = {
    href: "#ic-check_circle",
    setAttribute(k, v) {
      if (k === "href") this.href = v;
    },
  };
  const snackEl = { hidden: true };
  const snackMsgEl = { textContent: "" };
  const snackIconEl = { querySelector: (sel) => (sel === "use" ? useEl : null) };
  const cleared = [];
  let nextId = 10;

  const sandbox = {
    $: (sel) => ({ "#snack": snackEl, "#snackMsg": snackMsgEl, "#snackIcon": snackIconEl }[sel] || null),
    setTimeout: (fn) => {
      const id = nextId++;
      sandbox._lastFn = fn;
      return id;
    },
    clearTimeout: (id) => {
      if (id != null) cleared.push(id);
    },
    moduleExports: null,
  };

  vm.runInNewContext(
    `${setSvgIconSrc}\n${dismissToastSrc}\n${toastSrc}\nmoduleExports = { toast, dismissToast };`,
    sandbox
  );

  // Default variant -> check_circle
  sandbox.moduleExports.toast("تم الحفظ");
  assert.equal(snackEl.hidden, false);
  assert.equal(snackMsgEl.textContent, "تم الحفظ");
  assert.equal(useEl.href, "#ic-check_circle");

  // Error variant -> #ic-error
  sandbox.moduleExports.toast("تم حظر الإشعارات", "error");
  assert.equal(useEl.href, "#ic-error");

  // Warn variant -> #ic-error
  sandbox.moduleExports.toast("تنبيه الموقع الافتراضي", "warn");
  assert.equal(useEl.href, "#ic-error");

  // Info variant -> #ic-info
  sandbox.moduleExports.toast("معلومة", "info");
  assert.equal(useEl.href, "#ic-info");

  // Explicit success variant -> #ic-check_circle
  sandbox.moduleExports.toast("تم بنجاح", "success");
  assert.equal(useEl.href, "#ic-check_circle");

  // dismissToast clears timeout and hides #snack
  const clearedBefore = cleared.length;
  sandbox.moduleExports.dismissToast();
  assert.equal(snackEl.hidden, true);
  assert.ok(cleared.length > clearedBefore, "dismissToast must clear active toast timer");
});

test("alertPrefs persist in dedicated localStorage key, decouple from display toggles, and handle Imsak, Midnight, extraStations, and legacy records", async () => {
  const probe = new Date(2026, 4, 15, 3, 0, 0);
  const h = loadPrayerAndAlertHarness({
    coords: { lat: 33.3152, lng: 44.3661 },
    location: { tz: "Asia/Baghdad" },
    showShuruq: false,
    showAsrFadila: false,
    showIshaOpt: false,
  });

  // 1. Default prefs load cleanly when localStorage is empty (legacy fallback)
  const defaults = h.loadAlertPrefs();
  assert.equal(defaults.fajr, true);
  assert.equal(defaults.shuruq, true);
  assert.equal(defaults.dhuhr, true);
  assert.equal(defaults.asr, true);
  assert.equal(defaults.maghrib, true);
  assert.equal(defaults.isha, true);
  assert.equal(defaults.imsak, false);
  assert.equal(defaults.midnight, false);
  assert.equal(defaults.extraStations, false);
  assert.equal(defaults.soundMode, "soft");

  // Corrupted storage degrades safely
  h.storageMap.set(h.ALERT_PREFS_KEY, "{not-valid-json");
  assert.deepEqual(h.loadAlertPrefs(), defaults);

  // 2. Build stations with showShuruq=false; default alertPrefs still schedules shuruq (decoupled from display toggle) and excludes extraStations
  h.buildWorshipStations(probe);
  const coreStations = h.worshipCache.coreStations;
  assert.equal(coreStations.some((s) => s.id === "shuruq"), false, "Display coreStations omit shuruq when showShuruq=false");

  const defaultAlertStations = h.buildAlertStations(probe, coreStations);
  const defaultIds = defaultAlertStations.map((s) => s.id);
  assert.deepEqual(new Set(defaultIds), new Set(["subh", "shuruq", "dhuhr", "asr", "maghrib", "isha"]));
  assert.equal(defaultIds.includes("nafila_fajr"), false, "Extra stations must be off by default");
  assert.equal(defaultIds.includes("imsak"), false, "Imsak must be off by default");
  assert.equal(defaultIds.includes("midnight"), false, "Midnight must be off by default");

  // 3. Persist custom prefs: mute dhuhr & shuruq, enable imsak & midnight
  const saved = h.saveAlertPrefs({
    ...defaults,
    shuruq: false,
    dhuhr: false,
    imsak: true,
    midnight: true,
    soundMode: "tonal",
  });
  h.state.alertPrefs = saved;
  assert.equal(h.storageMap.has(h.ALERT_PREFS_KEY), true);
  assert.deepEqual(h.loadAlertPrefs(), saved);

  const { pt, sunnah, nextFajr } = h.getCachedBaseTimes(probe).baseTimes;
  const expectedImsakMs = pt.fajr.getTime() - 10 * 60 * 1000;
  const expectedMidnightMs = pt.sunset.getTime() + Math.round((nextFajr.getTime() - pt.sunset.getTime()) / 2);
  assert.equal(sunnah.middleOfTheNight.getTime(), expectedMidnightMs, "sunnah.middleOfTheNight must match exact sunset-to-next-Fajr midpoint");

  const swPayload = h.buildSwSchedulePayload(probe, coreStations);
  const swById = new Map(swPayload.stations.map((s) => [s.id, s]));
  assert.equal(swById.has("dhuhr"), false, "Muted dhuhr must be omitted from SW schedule");
  assert.equal(swById.has("shuruq"), false, "Muted shuruq must be omitted from SW schedule");
  assert.ok(swById.has("imsak"), "Enabled imsak must be present in SW schedule");
  assert.ok(swById.has("midnight"), "Enabled midnight must be present in SW schedule");
  assert.equal(swById.get("imsak").timeMs, expectedImsakMs, "Imsak must be exactly 10 minutes before Fajr");
  assert.equal(swById.get("midnight").timeMs, expectedMidnightMs, "Midnight must match exact Jafari sunset-to-next-Fajr middleOfTheNight");

  // Foreground checkStationNotifications must NOT fire muted dhuhr, and MUST fire imsak & midnight at exact timestamps
  h.checkStationNotifications(new Date(pt.dhuhr.getTime()), coreStations);
  h.checkStationNotifications(new Date(expectedImsakMs), coreStations);
  h.checkStationNotifications(new Date(expectedMidnightMs), coreStations);
  await new Promise((r) => setTimeout(r, 15));

  const firedIds = h.swNotifs.map((n) => n.opts.data && n.opts.data.stationId);
  assert.equal(firedIds.includes("dhuhr"), false, "Muted dhuhr must not fire in foreground");
  assert.equal(firedIds.includes("imsak"), true, "Enabled imsak must fire in foreground");
  assert.equal(firedIds.includes("midnight"), true, "Enabled midnight must fire in foreground");

  // 4. Enabling extraStations includes non-prayer foreground stations
  h.state.alertPrefs = h.saveAlertPrefs({ ...saved, extraStations: true });
  const withExtras = h.buildAlertStations(probe, coreStations).map((s) => s.id);
  assert.ok(withExtras.includes("nafila_fajr") && withExtras.includes("layl") && withExtras.includes("sahar"));
});

test("playAlertChime and unlockAlertAudio synthesize Web Audio chimes safely without binary assets", () => {
  assert.doesNotMatch(SW_JS, /\.(mp3|wav|ogg|m4a)/i, "sw.js must not bundle binary audio assets");
  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 46, `Expected CACHE_NAME >= v46, got ${cacheMatch && cacheMatch[0]}`);

  const h = loadPrayerAndAlertHarness();
  const createdOscs = [];
  let resumeCalls = 0;
  let mockState = "suspended";

  class FakeAudioContext {
    constructor() {
      this.currentTime = 1.0;
      this.destination = {};
    }
    get state() {
      return mockState;
    }
    resume() {
      resumeCalls++;
      mockState = "running";
      return Promise.resolve();
    }
    createOscillator() {
      const osc = {
        type: "sine",
        frequency: { setValueAtTime() {} },
        connect() {},
        start(t) { this.startedAt = t; },
        stop(t) { this.stoppedAt = t; },
      };
      createdOscs.push(osc);
      return osc;
    }
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
      };
    }
  }

  // Without AudioContext -> safe no-op
  assert.equal(h.playAlertChime("soft"), false);

  h.sandbox.window.AudioContext = FakeAudioContext;
  h.sandbox.AudioContext = FakeAudioContext;

  // Suspended context on background auto-trigger -> does not throw, returns false
  assert.equal(h.playAlertChime("soft", { fromUserGesture: false }), false);
  assert.equal(createdOscs.length, 0);

  // User gesture preview unlocks and plays soft chime (3 notes)
  assert.equal(h.playAlertChime("soft", { fromUserGesture: true }), true);
  assert.equal(resumeCalls, 1);
  assert.equal(createdOscs.length, 3);

  // Tonal call plays 5 notes
  createdOscs.length = 0;
  assert.equal(h.playAlertChime("tonal"), true);
  assert.equal(createdOscs.length, 5);

  // Off mode plays zero notes
  createdOscs.length = 0;
  assert.equal(h.playAlertChime("off"), false);
  assert.equal(createdOscs.length, 0);
});

test("syncNotifBtn shows #notifEnableBtn only when Notification.permission is default", () => {
  const syncNotifBtnSrc = extractFunctionSource(INDEX_HTML, "syncNotifBtn");
  const elements = {
    "#notifBtn": { hidden: false, title: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
    "#notifIcon": {},
    "#notifStateBadge": { textContent: "", className: "" },
    "#notifStatusText": { textContent: "" },
    "#notifRecoverySteps": { innerHTML: "", hidden: true },
    "#notifDefaultLocWarn": { hidden: true },
    "#notifEnableBtn": { hidden: true },
  };
  const sandbox = {
    $: (sel) => elements[sel] || null,
    setSvgIcon: () => {},
    Notification: { permission: "default" },
    state: { location: { source: "catalog", tz: "Asia/Baghdad" } },
    window: {},
    moduleExports: null,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(`${syncNotifBtnSrc}\nmoduleExports = { syncNotifBtn };`, sandbox);

  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifEnableBtn"].hidden, false, "Enable button must be visible in default state");

  sandbox.Notification.permission = "granted";
  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifEnableBtn"].hidden, true, "Enable button must be hidden once granted");

  sandbox.Notification.permission = "denied";
  sandbox.moduleExports.syncNotifBtn();
  assert.equal(elements["#notifEnableBtn"].hidden, true, "Enable button must be hidden when denied");
});

test("preAlertMinutes normalizes safely, schedules distinct pre-prayer alerts, and deduplicates separately from main prayers", async () => {
  const probe = new Date(2026, 4, 15, 3, 0, 0);
  const h = loadPrayerAndAlertHarness({
    coords: { lat: 33.3152, lng: 44.3661 },
    location: { tz: "Asia/Baghdad" },
    showShuruq: true,
    showAsrFadila: false,
    showIshaOpt: true,
  });

  // Legacy record lacking preAlertMinutes defaults to 0; invalid values default to 0
  assert.equal(h.normalizeAlertPrefs({ fajr: true, soundMode: "soft" }).preAlertMinutes, 0);
  assert.equal(h.normalizeAlertPrefs({ preAlertMinutes: 7 }).preAlertMinutes, 0);
  assert.equal(h.normalizeAlertPrefs({ preAlertMinutes: 10 }).preAlertMinutes, 10);
  assert.equal(h.normalizeAlertPrefs({ preAlertMinutes: 15 }).preAlertMinutes, 15);

  const prefs10 = h.saveAlertPrefs({
    ...h.DEFAULT_ALERT_PREFS,
    imsak: true,
    midnight: true,
    extraStations: true,
    preAlertMinutes: 10,
  });
  h.state.alertPrefs = prefs10;

  h.buildWorshipStations(probe);
  const coreStations = h.worshipCache.coreStations;
  const alertStations = h.buildAlertStations(probe, coreStations);
  const byId = new Map(alertStations.map((s) => [s.id, s]));

  // Main subh + pre-10 subh both exist, 10 minutes apart; extra stations do not spawn pre-alerts
  assert.ok(byId.has("subh"));
  assert.ok(byId.has("subh-pre-10"));
  assert.ok(byId.has("imsak-pre-10"));
  assert.ok(byId.has("midnight-pre-10"));
  assert.equal(byId.has("nafila_fajr-pre-10"), false, "Extra stations must not generate pre-prayer offset alerts");
  assert.equal(
    byId.get("subh").time.getTime() - byId.get("subh-pre-10").time.getTime(),
    10 * 60 * 1000,
    "Pre-prayer alert must fire exactly 10 minutes before main prayer"
  );

  // Fire pre-prayer alert first, then main prayer alert: separate dedup keys must not suppress each other
  const subhPre = byId.get("subh-pre-10");
  const subhMain = byId.get("subh");
  h.checkStationNotifications(new Date(subhPre.time.getTime()), coreStations);
  h.checkStationNotifications(new Date(subhPre.time.getTime() + 5000), coreStations); // duplicate check
  h.checkStationNotifications(new Date(subhMain.time.getTime()), coreStations);
  h.checkStationNotifications(new Date(subhMain.time.getTime() + 5000), coreStations); // duplicate check
  await new Promise((r) => setTimeout(r, 15));

  const firedTags = h.swNotifs.map((n) => n.opts.tag);
  const dayKey = subhPre.time.toDateString();
  assert.equal(firedTags.filter((t) => t === `${dayKey}-subh-pre-10`).length, 1, "Pre-prayer alert must fire once");
  assert.equal(firedTags.filter((t) => t === `${dayKey}-subh`).length, 1, "Main prayer alert must still fire once");

  const preNotif = h.swNotifs.find((n) => n.opts.tag === `${dayKey}-subh-pre-10`);
  const mainNotif = h.swNotifs.find((n) => n.opts.tag === `${dayKey}-subh`);
  assert.match(preNotif.title, /تذكير قبل/);
  assert.match(preNotif.opts.body, /بعد 10 دقائق/);
  assert.equal(preNotif.opts.data.isPreAlert, true);
  assert.equal(mainNotif.opts.data.url, "./index.html?playAdhan=subh");
  assert.equal(mainNotif.opts.data.isPreAlert, false);

  // SW schedule payload carries preAlertMinutes and resyncs when offset changes
  const p1 = h.syncScheduleToServiceWorker(probe, coreStations, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(p1.preAlertMinutes, 10);
  assert.ok(p1.stations.some((s) => s.id === "subh-pre-10" && s.isPreAlert === true));
  const msgCount1 = h.swMessages.filter((m) => m.type === "SYNC_PRAYER_SCHEDULE").length;

  h.state.alertPrefs = h.saveAlertPrefs({ ...prefs10, preAlertMinutes: 5 });
  const p2 = h.syncScheduleToServiceWorker(probe, coreStations, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(p2.preAlertMinutes, 5);
  assert.equal(h.swMessages.filter((m) => m.type === "SYNC_PRAYER_SCHEDULE").length, msgCount1 + 1);
});

test("bundled Adhan MP3 clips exist under 300 KB, stay out of CORE_ASSETS, and cache/prune cleanly in mafatih-audio-v1", async () => {
  for (const rel of [
    "audio/adhan-najaf.mp3",
    "audio/adhan-hijaz.mp3",
    "audio/adhan-mashhad.mp3",
  ]) {
    const fullPath = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fullPath), `${rel} must exist`);
    const size = fs.statSync(fullPath).size;
    assert.ok(size > 1024 && size < 300 * 1024, `${rel} must be between 1 KB and 300 KB (got ${size} bytes)`);
  }

  // CORE_ASSETS must NOT include audio files
  const coreAssetsMatch = SW_JS.match(/const\s+CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(coreAssetsMatch, "Expected CORE_ASSETS array in sw.js");
  assert.doesNotMatch(coreAssetsMatch[1], /audio/i, "CORE_ASSETS must not precache audio clips");
  assert.match(SW_JS, /const\s+AUDIO_CACHE_NAME\s*=\s*['"]mafatih-audio-v1['"]/);

  const h = loadPrayerAndAlertHarness();
  const audioStore = new Map();
  let fetchCount = 0;
  let networkOnline = true;
  let blockAutoplay = false;
  let pausedCount = 0;
  let revokedUrls = [];

  const bannerEls = {
    "#adhanBanner": { hidden: true },
    "#adhanBannerText": { textContent: "" },
    "#adhanBannerPlayBtn": { hidden: true, dataset: {} },
    "#adhanStopBtn": { hidden: false },
  };
  h.sandbox.$ = (sel) => bannerEls[sel] || null;
  h.sandbox.window.location = { href: "https://amli.example/index.html" };
  h.sandbox.URL = class FakeURL extends URL {
    static createObjectURL() { return "blob:https://amli.example/fake-adhan"; }
    static revokeObjectURL(u) { revokedUrls.push(u); }
  };
  h.sandbox.caches = {
    open: async (name) => {
      assert.equal(name, "mafatih-audio-v1");
      return {
        match: async (url) => audioStore.get(String(url)) || undefined,
        put: async (url, res) => audioStore.set(String(url), res),
        keys: async () => [...audioStore.keys()].map((url) => ({ url })),
        delete: async (req) => audioStore.delete(typeof req === "string" ? req : req.url),
      };
    },
  };
  h.sandbox.fetch = async (url) => {
    fetchCount++;
    if (!networkOnline) throw new Error("offline");
    return {
      ok: true,
      status: 200,
      clone() { return this; },
      blob: async () => ({ size: 1234, type: "audio/mpeg", url }),
    };
  };
  h.sandbox.window.Audio = class FakeAudio {
    constructor(src) {
      this.src = src;
      this.currentTime = 0;
    }
    play() {
      if (blockAutoplay) return Promise.reject(new Error("NotAllowedError"));
      return Promise.resolve();
    }
    pause() {
      pausedCount++;
    }
  };

  // 1. Caching adhan_najaf fetches once and stores in mafatih-audio-v1
  assert.equal(await h.cacheAdhanClip("adhan_najaf"), true);
  assert.equal(fetchCount, 1);
  assert.equal(audioStore.size, 1);
  assert.equal(await h.isAdhanClipCached("adhan_najaf"), true);

  // 2. Switching to adhan_hijaz caches adhan_hijaz and deletes unused adhan_najaf
  assert.equal(await h.cacheAdhanClip("adhan_hijaz"), true);
  assert.equal(fetchCount, 2);
  assert.equal(audioStore.size, 1, "Unused clip must be deleted when switching voices");
  assert.equal(await h.isAdhanClipCached("adhan_hijaz"), true);
  assert.equal(await h.isAdhanClipCached("adhan_najaf"), false);

  // 3. Offline playback succeeds for cached adhan_hijaz with zero network requests and shows banner
  networkOnline = false;
  const playOk = await h.playAdhanClip("adhan_hijaz", { stationName: "صلاة الصبح" });
  assert.equal(playOk.played, true);
  assert.equal(playOk.cached, true);
  assert.equal(fetchCount, 2, "Offline cached playback must not hit network");
  assert.equal(bannerEls["#adhanBanner"].hidden, false);
  assert.equal(bannerEls["#adhanStopBtn"].hidden, false);

  // Stop button pauses audio, revokes blob URL, and hides banner
  h.stopAdhanPlayback();
  assert.equal(pausedCount, 1);
  assert.equal(bannerEls["#adhanBanner"].hidden, true);
  assert.equal(revokedUrls.length, 1);

  // 4. Offline playback for uncached adhan_mashhad fails gracefully without throwing
  const playMiss = await h.playAdhanClip("adhan_mashhad", { stationName: "صلاة المغرب" });
  assert.equal(playMiss.played, false);
  assert.equal(playMiss.cached, false);
  assert.equal(playMiss.reason, "unavailable");
  assert.equal(bannerEls["#adhanBanner"].hidden, true);

  // 5. Autoplay rejection falls back cleanly and reveals tap-to-play button
  blockAutoplay = true;
  const playBlocked = await h.playAdhanClip("adhan_hijaz", { stationName: "صلاة الظهر" });
  assert.equal(playBlocked.played, false);
  assert.equal(playBlocked.cached, true);
  assert.equal(playBlocked.reason, "autoplay-blocked");
  assert.equal(bannerEls["#adhanBanner"].hidden, false);
  assert.equal(bannerEls["#adhanBannerPlayBtn"].hidden, false);
});

test("sw.js preserves mafatih-audio-v1 on activate and routes notificationclick with ?playAdhan and PLAY_ADHAN message", async () => {
  const listeners = new Map();
  const cacheStores = new Map([
    ["mafatih-m3-v40", new Map()],
    ["mafatih-audio-v1", new Map([["https://amli.example/audio/adhan-najaf.mp3", { ok: true }]])],
  ]);
  const openedUrls = [];
  const postedMessages = [];
  let focusedCount = 0;
  let mockClients = [];

  const swSandbox = {
    URL,
    Date,
    Number,
    Array,
    Object,
    JSON,
    Promise,
    Response: class { constructor(b) { this._b = b; } },
    caches: {
      open: async (name) => {
        if (!cacheStores.has(name)) cacheStores.set(name, new Map());
        const store = cacheStores.get(name);
        return {
          addAll: async () => {},
          match: async (k) => store.get(String(k)),
          put: async (k, v) => store.set(String(k), v),
        };
      },
      keys: async () => [...cacheStores.keys()],
      delete: async (name) => cacheStores.delete(name),
    },
    fetch: async () => ({ ok: true, status: 200, clone() { return this; } }),
    self: null,
  };
  swSandbox.self = {
    location: { href: "https://amli.example/sw.js", origin: "https://amli.example" },
    addEventListener: (type, fn) => listeners.set(type, fn),
    skipWaiting: () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => mockClients,
      openWindow: async (url) => { openedUrls.push(url); },
    },
    registration: { showNotification: async () => {} },
  };
  vm.runInNewContext(SW_JS, swSandbox);

  // 1. activate deletes obsolete shell cache but preserves mafatih-audio-v1
  let actPromise = null;
  listeners.get("activate")({ waitUntil: (p) => { actPromise = p; } });
  await actPromise;
  assert.equal(cacheStores.has("mafatih-m3-v40"), false, "Obsolete cache must be deleted");
  assert.equal(cacheStores.has("mafatih-audio-v1"), true, "mafatih-audio-v1 must be preserved across SW upgrades");

  // 2. notificationclick with no open clients opens ?playAdhan=subh
  let clickP1 = null;
  listeners.get("notificationclick")({
    notification: {
      close() {},
      data: { stationId: "subh", stationName: "صلاة الصبح", isPreAlert: false },
    },
    waitUntil: (p) => { clickP1 = p; },
  });
  await clickP1;
  assert.equal(openedUrls[0], "https://amli.example/index.html?playAdhan=subh");

  // 3. notificationclick with an open window client focuses it and posts PLAY_ADHAN
  mockClients = [{
    url: "https://amli.example/index.html",
    focus: async () => { focusedCount++; return mockClients[0]; },
    postMessage: (msg) => postedMessages.push(msg),
  }];
  let clickP2 = null;
  listeners.get("notificationclick")({
    notification: {
      close() {},
      data: { stationId: "maghrib", stationName: "صلاة المغرب", isPreAlert: false },
    },
    waitUntil: (p) => { clickP2 = p; },
  });
  await clickP2;
  assert.equal(focusedCount, 1);
  assert.deepEqual({ ...postedMessages[0] }, { type: "PLAY_ADHAN", prayerId: "maghrib", stationName: "صلاة المغرب" });

  // 4. Pre-prayer notificationclick does NOT post PLAY_ADHAN
  let clickP3 = null;
  listeners.get("notificationclick")({
    notification: {
      close() {},
      data: { stationId: "maghrib-pre-10", stationName: "صلاة المغرب", isPreAlert: true },
    },
    waitUntil: (p) => { clickP3 = p; },
  });
  await clickP3;
  assert.equal(postedMessages.length, 1, "Pre-prayer notification click must not trigger Adhan playback");
});
