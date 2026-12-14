import vm from "node:vm";
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import {
  state,
  coreHooks,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  normalizeAlertPrefs,
  saveAlertPrefs
} from "../../assets/js/state.js";
import {
  buildWorshipStations,
  worshipCache
} from "../../assets/js/worship-engine.js";

function createMockElement(id = "") {
  const attrs = new Map();
  return {
    id,
    hidden: false,
    className: "",
    title: "",
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    dataset: {},
    style: { setProperty() {}, getPropertyValue() { return ""; } },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {}
  };
}

function createMockDom() {
  const byId = new Map();
  const make = id => {
    const el = createMockElement(id);
    byId.set(id, el);
    return el;
  };
  [
    "notifBtn", "notifIcon", "notifStateBadge", "notifStatusText",
    "notifRecoverySteps", "notifDefaultLocWarn", "notifEnableBtn",
    "adhanBanner", "adhanBannerText", "adhanBannerPlayBtn",
    "adhanStopBtn", "adhanBannerCloseBtn", "snack", "snackMsg"
  ].forEach(make);
  byId.get("adhanBanner").hidden = true;
  return {
    byId,
    doc: {
      readyState: "loading",
      addEventListener() {},
      removeEventListener() {},
      body: { dataset: { page: "times" }, appendChild() {} },
      getElementById(id) { return byId.get(id) || null; },
      querySelector(sel) {
        if (typeof sel === "string" && sel.startsWith("#")) return byId.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll() { return []; },
      createElement(tag) { return createMockElement(tag); }
    }
  };
}

function createMockStorage() {
  const map = new Map();
  return {
    map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function extractSwPruneHelpers() {
  const swSrc = readText("sw.js");
  const start = swSrc.indexOf("function formatUtcDateKey(");
  const end = swSrc.indexOf("\nasync function checkScheduledAlertsInSw(");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Could not locate pruneFiredMap helpers in sw.js");
  }
  const snippet = swSrc.slice(start, end) + "\n({ formatUtcDateKey, expandValidDayKeys, pruneFiredMap });";
  return vm.runInNewContext(snippet, Object.create(null));
}

export async function validateMidnightAlerts() {
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  const origWindow = globalThis.window;
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origNotification = globalThis.Notification;
  const origNavigator = globalThis.navigator;
  const origAudio = globalThis.Audio;
  const origAudioContext = globalThis.AudioContext;
  const origCaches = globalThis.caches;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;

  const origCoords = { ...state.coords };
  const origLocation = { ...state.location };
  const origCalcSettings = { ...state.calcSettings };
  const origAlertPrefs = state.alertPrefs ? { ...state.alertPrefs } : null;
  const origFiredToday = { ...(state.firedToday || {}) };
  const origPreviewDate = state.previewDate;
  const origHijri = state.hijri ? { ...state.hijri } : null;
  const origMafatih = state.mafatih;
  const origBuckets = state.hijriDayBuckets;

  const setNavigator = val => {
    Object.defineProperty(globalThis, "navigator", { value: val, configurable: true, writable: true });
  };

  try {
    const dom = createMockDom();
    const ls = createMockStorage();
    globalThis.document = dom.doc;
    globalThis.localStorage = ls;
    globalThis.setTimeout = () => 1;
    globalThis.clearTimeout = () => {};

    await import("../../assets/js/pages/times.js");
    const checkFn = coreHooks.checkStationNotifications;
    const swSyncFn = coreHooks.syncScheduleToServiceWorker;
    assert(typeof checkFn === "function", "coreHooks.checkStationNotifications must be registered");
    assert(typeof swSyncFn === "function", "coreHooks.syncScheduleToServiceWorker must be registered");

    let osNotifCalls = 0;
    let audioPlayCalls = 0;
    const swMessages = [];

    class MockAudio {
      play() { audioPlayCalls++; return Promise.resolve(); }
      pause() {}
    }
    class MockAudioContext {
      constructor() { this.currentTime = 0; this.destination = {}; }
      createOscillator() {
        return {
          type: "sine",
          frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {},
          start() {},
          stop() {}
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect() {}
        };
      }
      resume() { return Promise.resolve(); }
    }
    const MockNotification = function () {};
    MockNotification.permission = "granted";

    const swReg = {
      active: { postMessage(msg) { swMessages.push(msg); } },
      showNotification(title, opts) { osNotifCalls++; return Promise.resolve({ title, opts }); }
    };
    const mockWindow = {
      location: { href: "https://amli.local/index.html" },
      Notification: MockNotification,
      Audio: MockAudio,
      AudioContext: MockAudioContext
    };
    globalThis.window = mockWindow;
    globalThis.Notification = MockNotification;
    globalThis.Audio = MockAudio;
    globalThis.AudioContext = MockAudioContext;
    globalThis.caches = {
      async open() {
        return {
          async match() { return { ok: true, status: 200 }; },
          async put() {},
          async keys() { return []; },
          async delete() { return true; }
        };
      }
    };
    setNavigator({
      userAgent: "Mozilla/5.0 (Linux; Android 14)",
      serviceWorker: {
        controller: swReg.active,
        ready: Promise.resolve(swReg),
        getRegistration: () => Promise.resolve(swReg)
      }
    });

    // 1. Post-midnight legal midnight alert catch-up grace in America/New_York on 2026-03-09 (DST)
    state.previewDate = null;
    state.mafatih = [];
    state.hijriDayBuckets = null;
    state.coords = { lat: 40.7128, lng: -74.006 };
    state.location = { lat: 40.7128, lng: -74.006, cityAr: "نيويورك", countryAr: "الولايات المتحدة", tz: "America/New_York", source: "manual" };
    state.calcSettings = { ...PrayerTiming.DEFAULT_TIMING_SETTINGS };
    state.firedToday = {};
    ls.clear();
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      midnight: true,
      soundMode: "chime"
    });

    const nyRef = new Date("2026-03-09T04:00:00Z");
    const nyPrevDay = PrayerTiming.shiftCalendarDate(nyRef, -1, "America/New_York");
    const nyPrevTimes = PrayerTiming.computePrayerTimes(state.coords, nyPrevDay, state.calcSettings, { timeZone: "America/New_York" });
    const midDate = nyPrevTimes.sunnah.middleOfTheNight;
    const midMs = midDate.getTime();
    const midDayKey = TzDate.getCivilDateKey(midDate, "America/New_York");
    assert(midDayKey === "2026-03-09", `Expected NY DST legal midnight on 2026-03-09, got ${midDayKey}`);

    // At mid + 1s: activeMidnightSunnah must keep 2026-03-09 midnight and fire once
    const tMidPlus1s = new Date(midMs + 1000);
    worshipCache.key = "";
    const stations1 = buildWorshipStations(tMidPlus1s);
    const payload1 = swSyncFn(tMidPlus1s, stations1, true);
    const swMid1 = payload1 && payload1.stations.find(s => s.id === "midnight");
    assert(Boolean(swMid1), "NY DST mid+1s: SW payload must include midnight station");
    assert(swMid1 && swMid1.timeMs === midMs, `NY DST mid+1s: midnight time must remain ${midDate.toISOString()}, got ${swMid1 ? new Date(swMid1.timeMs).toISOString() : "null"}`);
    assert(swMid1 && swMid1.tag === "2026-03-09-midnight", `NY DST mid+1s: expected tag 2026-03-09-midnight, got ${swMid1?.tag}`);

    osNotifCalls = 0;
    checkFn(tMidPlus1s, stations1);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `NY DST mid+1s: expected 1 midnight notification, got ${osNotifCalls}`);
    assert(state.firedToday["2026-03-09-midnight"] === true, "NY DST mid+1s: firedToday must record 2026-03-09-midnight");

    // At mid + 4m59s: still inside grace window, must stay on 2026-03-09 and NOT double-fire
    const tMidPlus4m59s = new Date(midMs + ALERT_CATCHUP_MS - 1000);
    worshipCache.key = "";
    const stations2 = buildWorshipStations(tMidPlus4m59s);
    const payload2 = swSyncFn(tMidPlus4m59s, stations2, true);
    const swMid2 = payload2 && payload2.stations.find(s => s.id === "midnight");
    assert(swMid2 && swMid2.timeMs === midMs, `NY DST mid+4m59s: midnight must stay at ${midDate.toISOString()}`);
    checkFn(tMidPlus4m59s, stations2);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `NY DST mid+4m59s: midnight must not double-fire (got ${osNotifCalls})`);

    // At mid + 5m01s: past grace window, midnight advances to 2026-03-10
    const tMidPlus5m01s = new Date(midMs + ALERT_CATCHUP_MS + 1000);
    worshipCache.key = "";
    const stations3 = buildWorshipStations(tMidPlus5m01s);
    const payload3 = swSyncFn(tMidPlus5m01s, stations3, true);
    const swMid3 = payload3 && payload3.stations.find(s => s.id === "midnight");
    assert(swMid3 && swMid3.tag === "2026-03-10-midnight", `NY DST mid+5m01s: midnight must advance to 2026-03-10-midnight, got ${swMid3?.tag}`);

    // 2. Late-night 23:56 alert cross-midnight deduplication (no duplicate at 00:00:05)
    ls.clear();
    state.firedToday = {};
    state.coords = { lat: 59.9139, lng: 10.7522 };
    state.location = { lat: 59.9139, lng: 10.7522, cityAr: "أوسلو", countryAr: "النرويج", tz: "Europe/Oslo", source: "manual" };
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      isha: true,
      soundMode: "adhan_najaf"
    });
    const lateIshaTime = new Date("2026-06-21T21:56:00Z"); // 23:56 CEST in Europe/Oslo
    const fakeStations = [{
      id: "isha",
      name: "صلاة العشاء",
      time: lateIshaTime,
      endTime: new Date("2026-06-21T23:30:00Z")
    }];
    osNotifCalls = 0;
    audioPlayCalls = 0;
    const t2356 = new Date("2026-06-21T21:56:15Z"); // 23:56:15 CEST (2026-06-21)
    checkFn(t2356, fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `23:56 alert: expected 1 notification, got ${osNotifCalls}`);
    assert(audioPlayCalls === 1, `23:56 alert: expected 1 audio call, got ${audioPlayCalls}`);
    assert(state.firedToday["2026-06-21-isha"] === true, "23:56 alert: must record station civil date 2026-06-21-isha");

    const t000005 = new Date("2026-06-21T22:00:05Z"); // 00:00:05 CEST (2026-06-22, still within 5m catchup)
    checkFn(t000005, fakeStations);
    await new Promise(r => origSetTimeout(r, 10));
    assert(osNotifCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicate notifications (total=${osNotifCalls})`);
    assert(audioPlayCalls === 1, `00:00:05 cross-midnight check: expected 0 duplicate audio calls (total=${audioPlayCalls})`);
    const persistedAfterMidnight = JSON.parse(ls.getItem(FIRED_ALERTS_KEY) || "{}");
    assert(persistedAfterMidnight["2026-06-21-isha"] === true, "00:00:05 cross-midnight check: 3-day window must retain 2026-06-21-isha");

    // 3. Post-sunset SW payload tag parity (tomorrow's prayers carry tomorrow's civil date)
    state.coords = { lat: 33.3152, lng: 44.3661 };
    state.location = { lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
    state.alertPrefs = saveAlertPrefs({
      ...normalizeAlertPrefs({}),
      imsak: true,
      subh: true,
      dhuhr: true,
      asr: true,
      maghrib: true,
      isha: true,
      midnight: true
    });
    const baghdadEvening = new Date("2026-06-21T17:30:00Z"); // 20:30+03:00 (after sunset on 2026-06-21)
    worshipCache.key = "";
    const eveningStations = buildWorshipStations(baghdadEvening);
    const eveningPayload = swSyncFn(baghdadEvening, eveningStations, true);
    assert(eveningPayload && eveningPayload.dayKey === "2026-06-21", `Expected Baghdad evening dayKey=2026-06-21, got ${eveningPayload?.dayKey}`);
    for (const id of ["imsak", "subh", "dhuhr", "asr"]) {
      const item = eveningPayload && eveningPayload.stations.find(s => s.id === id && !s.isPreAlert);
      assert(Boolean(item), `Post-sunset SW payload missing station '${id}'`);
      if (item) {
        const expectedDay = TzDate.getCivilDateKey(new Date(item.timeMs), "Asia/Baghdad");
        assert(expectedDay === "2026-06-22", `Post-sunset station '${id}' should be on 2026-06-22, got ${expectedDay}`);
        assert(item.tag === `2026-06-22-${id}`, `Post-sunset station '${id}' tag should be 2026-06-22-${id}, got ${item.tag}`);
      }
    }

    // 4. sw.js pruneFiredMap 3-day civil-date window
    const { pruneFiredMap } = extractSwPruneHelpers();
    const pruned = pruneFiredMap({
      "2026-06-19-subh": true,
      "2026-06-20-isha": true,
      "2026-06-21-dhuhr": true,
      "2026-06-22-subh": true,
      "2026-06-23-subh": true
    }, "2026-06-21");
    assert(!pruned["2026-06-19-subh"], "sw.js pruneFiredMap should drop 2-day-old tag 2026-06-19-subh");
    assert(pruned["2026-06-20-isha"] === true, "sw.js pruneFiredMap must preserve yesterday tag 2026-06-20-isha");
    assert(pruned["2026-06-21-dhuhr"] === true, "sw.js pruneFiredMap must preserve today tag 2026-06-21-dhuhr");
    assert(pruned["2026-06-22-subh"] === true, "sw.js pruneFiredMap must preserve tomorrow tag 2026-06-22-subh");
    assert(!pruned["2026-06-23-subh"], "sw.js pruneFiredMap should drop +2-day tag 2026-06-23-subh");
  } finally {
    if (origWindow === undefined) delete globalThis.window; else globalThis.window = origWindow;
    if (origDoc === undefined) delete globalThis.document; else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = origLS;
    if (origNotification === undefined) delete globalThis.Notification; else globalThis.Notification = origNotification;
    if (origNavigator === undefined) delete globalThis.navigator; else setNavigator(origNavigator);
    if (origAudio === undefined) delete globalThis.Audio; else globalThis.Audio = origAudio;
    if (origAudioContext === undefined) delete globalThis.AudioContext; else globalThis.AudioContext = origAudioContext;
    if (origCaches === undefined) delete globalThis.caches; else globalThis.caches = origCaches;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;

    state.coords = origCoords;
    state.location = origLocation;
    state.calcSettings = origCalcSettings;
    if (origAlertPrefs) state.alertPrefs = origAlertPrefs;
    state.firedToday = origFiredToday;
    state.previewDate = origPreviewDate;
    if (origHijri) state.hijri = origHijri;
    state.mafatih = origMafatih;
    state.hijriDayBuckets = origBuckets;
    worshipCache.key = "";
  }

  return {
    name: "midnight-alerts",
    ok: errors.length === 0,
    errors,
    summary: "NY DST post-midnight catch-up grace, 23:56 cross-midnight dedup, post-sunset SW tag parity, and 3-day SW prune window verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateMidnightAlerts();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
