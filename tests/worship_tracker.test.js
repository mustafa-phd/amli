import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { readAppJs, readSwJs } from "./helpers/app_sources.js";

const APP_JS = readAppJs();
const SW_JS = readSwJs();

function createHarness(options = {}) {
  const { disableIntlUmmAlQura = false } = options;
  const storage = new Map();
  const vibrateCalls = [];
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); }
  };

  const scriptSrc = APP_JS;
  const configStart = scriptSrc.indexOf("const HIJRI_CONFIG = {");
  const configEnd = scriptSrc.indexOf("const DOW_NAMES =");
  const utilStart = scriptSrc.indexOf("/* Hijri Date Utilities */");
  const utilEnd = scriptSrc.indexOf("/* Unified Progress & Completion Store */");
  const startDaily = scriptSrc.indexOf("/* Daily Worship Completion Log");
  const endDaily = scriptSrc.indexOf("/* Hijri Offset Control");
  const offsetStart = scriptSrc.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = scriptSrc.indexOf("function openHijriAdjustModal(");
  const setOffsetStart = scriptSrc.indexOf("function setHijriOffset(");
  const setOffsetEnd = scriptSrc.indexOf("function syncHijriRollover(");
  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(startDaily !== -1 && endDaily !== -1, "Could not locate Daily Worship Completion Log block");
  assert.ok(offsetStart !== -1 && offsetEnd > offsetStart, "Could not locate Hijri Offset Control block");
  assert.ok(setOffsetStart !== -1 && setOffsetEnd > setOffsetStart, "Could not locate setHijriOffset");

  const startTasbih = scriptSrc.indexOf("/* Contextual Tasbih Presets & Counter Engine */");
  const endTasbih = scriptSrc.indexOf("function buildAccordionHtml(");
  assert.ok(startTasbih !== -1 && endTasbih !== -1, "Could not locate Tasbih Engine block");

  const configBlock = scriptSrc.slice(configStart, configEnd);
  const utilBlock = scriptSrc.slice(utilStart, utilEnd);
  const dailyBlock = scriptSrc.slice(startDaily, endDaily);
  const offsetBlock = scriptSrc.slice(offsetStart, offsetEnd);
  const setOffsetBlock = scriptSrc.slice(setOffsetStart, setOffsetEnd);
  const tasbihBlock = scriptSrc.slice(startTasbih, endTasbih);

  const sandbox = {
    HIJRI_OFFSET_KEY: "mafatih_hijri_offset",
    LEGACY_HIJRI_OVERRIDE_KEY: "mafatih_hijri_override",
    HIJRI_OFFSET_MIN: -2,
    HIJRI_OFFSET_MAX: 2,
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    TASBIH_STATE_KEY: "mafatih_tasbih_state",
    localStorage: localStorageMock,
    navigator: { vibrate(p) { vibrateCalls.push(p); return true; } },
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 3 },
      viewHijri: { year: 1448, month: 7, day: 3 },
      selectedDay: { year: 1448, month: 7, day: 3 },
      progress: {},
      dailyLog: {},
      worshipHistory: {},
      renderedTabs: { times: true, calendar: false, other: false, tracker: false, library: false },
      dirtyTabs: { calendar: false, other: false, tracker: false, library: false },
      tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: true }
    },
    $: () => null,
    $$: () => [],
    ic: (name) => `<svg data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    setStepChecked: () => ({ done: false, steps: [], justCompleted: false }),
    toggleItemCompleteAll: () => ({ done: false, steps: [] }),
    saveProgressStore: () => {},
    announceStatus: () => {},
    toast: () => {}
  };

  if (disableIntlUmmAlQura) {
    sandbox.Intl = {
      DateTimeFormat: function MockDateTimeFormat() {
        return {
          resolvedOptions: () => ({ calendar: "gregory", numberingSystem: "latn", timeZone: "UTC" }),
          formatToParts: () => [],
        };
      },
    };
  }

  vm.createContext(sandbox);
  vm.runInContext(`${configBlock}\n${utilBlock}\n${dailyBlock}\n${offsetBlock}\n${setOffsetBlock}\n${tasbihBlock}`, sandbox);
  return { sandbox, storage, vibrateCalls };
}

const plain = v => JSON.parse(JSON.stringify(v));

function makeCompleteDay() {
  return {
    stations: {
      subh: { done: true, steps: [0] },
      dhuhr: { done: true, steps: [0] },
      asr: { done: true, steps: [0] },
      maghrib: { done: true, steps: [0] },
      isha: { done: true, steps: [0] }
    },
    dhikrTotal: 100,
    tasbihSessions: 1
  };
}

test("sw.js bumps CACHE_NAME to mafatih-m3-v18 or newer", () => {
  assert.match(SW_JS, /const CACHE_NAME = ['"]mafatih-m3-v(1[8-9]|[2-9]\d+)['"];/);
});

test("pruneWorshipHistory retains up to 90 Hijri calendar days and handles corrupted storage safely", () => {
  const { sandbox, storage } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 2026-12-12 -> 1448-07-03
  const todayHijri = sandbox.computeAutoHijriDate(now);
  const key90DaysAgo = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -90)); // 91st day -> pruned
  const key89DaysAgo = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -89)); // 90th day -> kept
  const todayKey = sandbox.getHijriDateKey(todayHijri);

  const raw = {
    [key90DaysAgo]: makeCompleteDay(),
    [key89DaysAgo]: makeCompleteDay(),
    [todayKey]: { stations: { subh: { done: true, steps: [0] } }, dhikrTotal: 34, tasbihSessions: 0 },
    "not-a-date": makeCompleteDay()
  };
  const pruned = plain(sandbox.pruneWorshipHistory(raw, now));
  assert.equal(pruned[key90DaysAgo], undefined);
  assert.equal(pruned["not-a-date"], undefined);
  assert.ok(pruned[key89DaysAgo], "Expected day 89 Hijri days ago to be kept within 90-day window");
  assert.equal(pruned[todayKey].dhikrTotal, 34);

  // Corrupted JSON in localStorage should fall back cleanly to {}
  storage.set("mafatih_worship_history", "{bad-json");
  sandbox.loadWorshipHistory(now);
  assert.deepEqual(plain(sandbox.state.worshipHistory), {});
});

test("computeWorshipStreaks computes current streak across Hijri month boundaries, increments when 5th prayer completes today, and tracks longest streak", () => {
  const { sandbox } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 1448-07-03 (crosses 29-day Jumada II 1448 boundary)
  const todayHijri = sandbox.computeAutoHijriDate(now);
  const d = offset => sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, offset));

  // Older 4-day streak (days -12 to -9) + active 2-day streak ending yesterday (-2, -1)
  const history = {
    [d(-12)]: makeCompleteDay(),
    [d(-11)]: makeCompleteDay(),
    [d(-10)]: makeCompleteDay(),
    [d(-9)]: makeCompleteDay(),
    [d(-2)]: makeCompleteDay(),
    [d(-1)]: makeCompleteDay(),
    [d(0)]: {
      stations: {
        subh: { done: true, steps: [0] },
        dhuhr: { done: true, steps: [0] },
        asr: { done: true, steps: [0] },
        maghrib: { done: true, steps: [0] }
      },
      dhikrTotal: 0,
      tasbihSessions: 0
    }
  };

  const before = plain(sandbox.computeWorshipStreaks(history, now));
  assert.equal(before.todayCompletedPrayers, 4);
  assert.equal(before.todayAllObligatory, false);
  assert.equal(before.currentStreak, 2);
  assert.equal(before.longestStreak, 4);

  // Complete 5th obligatory prayer (isha) today -> currentStreak increments from 2 to 3
  history[d(0)].stations.isha = { done: true, steps: [0] };
  const after = plain(sandbox.computeWorshipStreaks(history, now));
  assert.equal(after.todayCompletedPrayers, 5);
  assert.equal(after.todayAllObligatory, true);
  assert.equal(after.currentStreak, 3);
  assert.equal(after.longestStreak, 4);
});

test("completing Tasbih al-Zahra logs 100 dhikr and 1 completed session in today's Hijri mafatih_worship_history and respects haptic toggle", () => {
  const { sandbox, storage, vibrateCalls } = createHarness();
  sandbox.selectTasbihPreset("zahra", { forceReset: true });

  // Disable haptic feedback -> no vibrate calls
  sandbox.setTasbihHaptic(false);
  sandbox.tapTasbih();
  assert.equal(vibrateCalls.length, 0);

  // Re-enable haptic feedback and complete remaining 99 taps
  sandbox.setTasbihHaptic(true);
  for (let i = 0; i < 99; i++) sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.completed, true);
  assert.ok(vibrateCalls.length > 0);

  const savedHistory = JSON.parse(storage.get("mafatih_worship_history"));
  const todayKey = sandbox.getHijriDateKey(sandbox.state.hijri);
  assert.equal(todayKey, "1448-07-03");
  assert.equal(savedHistory[todayKey].dhikrTotal, 100);
  assert.equal(savedHistory[todayKey].tasbihSessions, 1);

  // Resetting worship history clears stored history and resets streaks to 0
  sandbox.resetWorshipHistory();
  assert.equal(storage.get("mafatih_worship_history"), undefined);
  assert.equal(sandbox.computeWorshipStreaks().currentStreak, 0);
});

test("worship tracker streaks and dhikr history anchor to pt.sunset with Hijri keys across T-10m, T+10m, post-Maghrib, and post-midnight", () => {
  const { sandbox, storage } = createHarness();
  sandbox.getBaseTimes = (now) => ({
    pt: {
      sunset: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 0, 0),
      maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 19, 0),
    },
  });

  const tMinus10 = new Date(2026, 11, 12, 16, 50, 0); // 1448-07-03
  const tPlus10 = new Date(2026, 11, 12, 17, 10, 0); // 1448-07-04
  const postMaghrib = new Date(2026, 11, 12, 17, 30, 0); // 1448-07-04
  const postMidnight = new Date(2026, 11, 13, 0, 30, 0); // 1448-07-04

  // Two complete prior Hijri days (1448-07-02, 1448-07-03)
  const history = {
    "1448-07-02": makeCompleteDay(),
    "1448-07-03": makeCompleteDay(),
  };

  // T-10m (still 1448-07-03): today is complete, streak = 2
  const beforeSunset = plain(sandbox.computeWorshipStreaks(history, tMinus10));
  assert.equal(beforeSunset.todayCompletedPrayers, 5);
  assert.equal(beforeSunset.currentStreak, 2);

  // T+10m (1448-07-04 started at sunset): 0 prayers done yet for the new Hijri day, streak stays 2 from yesterday
  const afterSunset = plain(sandbox.computeWorshipStreaks(history, tPlus10));
  assert.equal(afterSunset.todayCompletedPrayers, 0);
  assert.equal(afterSunset.currentStreak, 2);

  // Log Maghrib & dhikr after Maghrib on Dec 12 -> writes to 1448-07-04 and persists unchanged at 00:30 Dec 13
  const postMaghribKey = sandbox.getIslamicDayKey(postMaghrib);
  assert.equal(postMaghribKey, "1448-07-04");
  assert.equal(sandbox.getIslamicDayKey(tMinus10), "1448-07-03");
  assert.equal(sandbox.getIslamicDayKey(tPlus10), "1448-07-04");
  assert.equal(sandbox.getIslamicDayKey(postMidnight), "1448-07-04");

  sandbox.state.worshipHistory = JSON.parse(JSON.stringify(history));
  sandbox.syncStationToWorshipHistory(postMaghribKey, "maghrib", { done: true, steps: [0] }, postMaghrib);
  sandbox.recordWorshipDhikr(100, true, postMaghrib);

  const atPostMaghrib = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, postMaghrib));
  const atPostMidnight = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, postMidnight));
  assert.equal(atPostMaghrib.todayCompletedPrayers, 1);
  assert.equal(atPostMaghrib.todayDhikrTotal, 100);
  assert.deepEqual(atPostMidnight, atPostMaghrib);

  const persisted = JSON.parse(storage.get("mafatih_worship_history"));
  assert.equal(persisted["1448-07-04"].stations.maghrib.done, true);
});

test("loadWorshipHistory migrates 30-day legacy Gregorian history idempotently to Hijri keys without duplicating or dropping prayers", () => {
  for (const disableIntlUmmAlQura of [false, true]) {
    const { sandbox, storage } = createHarness({ disableIntlUmmAlQura });
    const now = new Date(2026, 11, 12, 10, 0, 0); // 2026-12-12
    sandbox.loadHijriDate(now);

    // Seed 30 consecutive legacy Gregorian days ending yesterday (2026-11-12 .. 2026-12-11)
    const legacy = {};
    for (let i = 1; i <= 30; i++) {
      const d = new Date(2026, 11, 12 - i);
      legacy[sandbox.getLocalDateKey(d)] = makeCompleteDay();
    }
    // Also seed a collision on today: legacy Gregorian key has subh, existing Hijri key has dhuhr
    const todayHijriKey = sandbox.getHijriDateKey(sandbox.state.hijri);
    legacy["2026-12-12"] = { stations: { subh: { done: true, steps: [0] } }, dhikrTotal: 34, tasbihSessions: 0 };
    legacy[todayHijriKey] = { stations: { dhuhr: { done: true, steps: [0] } }, dhikrTotal: 100, tasbihSessions: 1 };

    storage.set("mafatih_worship_history", JSON.stringify(legacy));
    sandbox.loadWorshipHistory(now);

    const firstLoad = JSON.parse(storage.get("mafatih_worship_history"));
    // Zero legacy Gregorian keys remain
    assert.ok(Object.keys(firstLoad).every(k => Number(k.slice(0, 4)) < 1900), "Expected all keys to be migrated to Hijri years");
    // Collision merged without dropping either obligatory prayer or duplicating dhikr
    assert.equal(firstLoad[todayHijriKey].stations.subh.done, true);
    assert.equal(firstLoad[todayHijriKey].stations.dhuhr.done, true);
    assert.equal(firstLoad[todayHijriKey].dhikrTotal, 100);
    assert.equal(firstLoad[todayHijriKey].tasbihSessions, 1);

    // All 30 prior days preserved -> streak = 30
    const stats = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, now));
    assert.equal(stats.currentStreak, 30);
    assert.equal(stats.todayCompletedPrayers, 2);

    // Second load is strictly idempotent
    sandbox.loadWorshipHistory(now);
    const secondLoad = JSON.parse(storage.get("mafatih_worship_history"));
    assert.deepEqual(secondLoad, firstLoad);
  }
});

test("setHijriOffset shifts Hijri completion store keys cleanly without corrupting active streaks", () => {
  const { sandbox, storage } = createHarness();
  // Anchor to current time so setHijriOffset's internal computeAutoHijriDate() aligns with state.hijri
  sandbox.loadHijriDate();
  const baseHijri = { ...sandbox.state.hijri };
  const k0 = sandbox.getHijriDateKey(baseHijri);
  const kMinus1 = sandbox.getHijriDateKey(sandbox.addHijriDays(baseHijri, -1));
  const kMinus2 = sandbox.getHijriDateKey(sandbox.addHijriDays(baseHijri, -2));

  sandbox.state.worshipHistory = {
    [kMinus2]: makeCompleteDay(),
    [kMinus1]: makeCompleteDay(),
    [k0]: makeCompleteDay(),
  };
  sandbox.state.dailyLog = { [k0]: { subh: { done: true, steps: [0] } } };
  sandbox.state.progress = { [k0]: { "m-1": { done: true, steps: [0] } } };
  sandbox.saveWorshipHistory();
  sandbox.saveDailyLog();

  assert.equal(sandbox.computeWorshipStreaks().currentStreak, 3);

  // Shift +2 days -> streak stays 3 and today's completions move to the shifted Hijri date
  sandbox.setHijriOffset(2);
  const shiftedToday = sandbox.getHijriDateKey(sandbox.state.hijri);
  assert.equal(shiftedToday, sandbox.getHijriDateKey(sandbox.addHijriDays(baseHijri, 2)));
  assert.equal(sandbox.computeWorshipStreaks().currentStreak, 3);
  assert.equal(sandbox.state.dailyLog[shiftedToday].subh.done, true);
  assert.equal(sandbox.state.progress[shiftedToday]["m-1"].done, true);

  // Shift back to 0 -> lossless round-trip
  sandbox.setHijriOffset(0);
  assert.equal(sandbox.getHijriDateKey(sandbox.state.hijri), k0);
  assert.equal(sandbox.computeWorshipStreaks().currentStreak, 3);
  assert.equal(sandbox.state.dailyLog[k0].subh.done, true);
  const savedHist = JSON.parse(storage.get("mafatih_worship_history"));
  assert.ok(savedHist[k0] && savedHist[kMinus1] && savedHist[kMinus2]);
});

function createSyncAndChecklistHarness() {
  const storage = new Map();
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); }
  };

  const scriptSrc = APP_JS;
  const configStart = scriptSrc.indexOf("const HIJRI_CONFIG = {");
  const configEnd = scriptSrc.indexOf("const DOW_NAMES =");
  const utilStart = scriptSrc.indexOf("/* Hijri Date Utilities */");
  const utilEnd = scriptSrc.indexOf("/* Unified Progress & Completion Store */");
  const progressStart = utilEnd;
  const progressEnd = scriptSrc.indexOf("/* Daily Worship Completion Log");
  const startDaily = progressEnd;
  const endDaily = scriptSrc.indexOf("/* Hijri Offset Control");
  const offsetStart = scriptSrc.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = scriptSrc.indexOf("function openHijriAdjustModal(");
  const trackerStart = scriptSrc.indexOf("/* Worship Tracker & Streak History Tab (#tab-tracker) */");
  const trackerEnd = scriptSrc.indexOf("function renderTrackerHistory(");

  assert.ok(progressStart !== -1 && progressEnd > progressStart, "Could not locate Unified Progress Store block");
  assert.ok(trackerStart !== -1 && trackerEnd > trackerStart, "Could not locate renderTrackerChecklist block");

  function makeEl(tag = "div") {
    const attrs = new Map();
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      children: [],
      dataset: {},
      textContent: "",
      _innerHTML: "",
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) {
        this._innerHTML = String(v);
        if (v === "") this.children = [];
      },
      className: "",
      classList: {
        toggle(cls, force) {
          if (force === undefined) {
            if (classes.has(cls)) { classes.delete(cls); return false; }
            classes.add(cls); return true;
          }
          if (force) classes.add(cls); else classes.delete(cls);
          return Boolean(force);
        },
        contains(cls) { return classes.has(cls); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(child) { this.children.push(child); return child; }
    };
  }

  const dom = {
    "#trackerObligatoryGrid": makeEl("div"),
    "#trackerNawafilList": makeEl("div"),
    "#trackerTodayObligatoryBadge": makeEl("span"),
    "#trackerNawafilSummaryLabel": makeEl("span")
  };

  const sandbox = {
    PROGRESS_KEY: "mafatih_progress_v1",
    LEGACY_COMPLETIONS_KEY: "mafatih_completions",
    PROGRESS_MAX_DAYS: 90,
    HIJRI_OFFSET_KEY: "mafatih_hijri_offset",
    LEGACY_HIJRI_OVERRIDE_KEY: "mafatih_hijri_override",
    HIJRI_OFFSET_MIN: -2,
    HIJRI_OFFSET_MAX: 2,
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    localStorage: localStorageMock,
    document: { createElement: (tag) => makeEl(tag) },
    $: (sel) => dom[sel] || null,
    $$: () => [],
    ic: (name) => `<svg data-ic="${name}"></svg>`,
    fmtTime: () => "05:00",
    getStationTotalSteps: () => 2,
    buildAccessibleButtonLabel: (parts, suffix) => [...parts, suffix].filter(Boolean).join(" - "),
    syncProgressViews: () => {},
    announceStatus: () => {},
    toast: () => {},
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 3 },
      viewHijri: { year: 1448, month: 7, day: 3 },
      selectedDay: { year: 1448, month: 7, day: 3 },
      progress: {},
      dailyLog: {},
      worshipHistory: {},
      stations: []
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(
    [
      scriptSrc.slice(configStart, configEnd),
      scriptSrc.slice(utilStart, utilEnd),
      scriptSrc.slice(progressStart, progressEnd),
      scriptSrc.slice(startDaily, endDaily),
      scriptSrc.slice(offsetStart, offsetEnd),
      scriptSrc.slice(trackerStart, trackerEnd)
    ].join("\n"),
    sandbox
  );
  return { sandbox, storage, dom };
}

test("renderTrackerChecklist filters nawafil to 12 core stations and excludes non-core Mafatih deeds", () => {
  const { sandbox, dom } = createSyncAndChecklistHarness();
  const coreObligatory = ["subh", "dhuhr", "asr", "maghrib", "isha"].map(id => ({
    id, name: id, isCore: true, time: new Date(2026, 11, 12, 5, 0, 0)
  }));
  const coreNawafil = Array.from({ length: 12 }, (_, i) => ({
    id: `core_nafila_${i + 1}`, name: `نافلة ${i + 1}`, isCore: true, time: new Date(2026, 11, 12, 6, i, 0)
  }));
  const mafatihDeeds = Array.from({ length: 107 }, (_, i) => ({
    id: `m-${i + 1}`, name: `عمل مفاتيح ${i + 1}`, isCore: false, rawItem: { id: i + 1 }
  }));
  sandbox.state.stations = [...coreObligatory, ...coreNawafil, ...mafatihDeeds];

  const todayKey = sandbox.getHijriDateKey(sandbox.state.hijri);
  sandbox.state.dailyLog[todayKey] = {
    subh: { done: true, steps: [0, 1] },
    core_nafila_1: { done: true, steps: [0, 1] },
    "m-1": { done: true, steps: [0] }
  };

  sandbox.renderTrackerChecklist(new Date(2026, 11, 12, 10, 0, 0));

  assert.equal(dom["#trackerObligatoryGrid"].children.length, 5);
  assert.equal(dom["#trackerTodayObligatoryBadge"].textContent, "1/5 فرائض");
  assert.equal(dom["#trackerNawafilList"].children.length, 12);
  assert.ok(
    dom["#trackerNawafilList"].children.every(btn => !String(btn.dataset.stationId).startsWith("m-")),
    "Expected zero m-* Mafatih deeds inside #trackerNawafilList"
  );
  assert.equal(dom["#trackerNawafilSummaryLabel"].textContent, "النوافل والأعمال اليومية (1/12)");
});

test("setStepChecked and toggleItemCompleteAll mirror today's Hijri updates to dailyLog and worshipHistory without recursive writes", () => {
  const { sandbox, storage } = createSyncAndChecklistHarness();
  const todayKey = sandbox.getHijriDateKey(sandbox.state.hijri);
  const otherDayKey = sandbox.getHijriDateKey(sandbox.addHijriDays(sandbox.state.hijri, 1));

  // 1. Completing a Mafatih deed for today mirrors to dailyLog and worshipHistory
  const r1 = plain(sandbox.toggleItemCompleteAll(todayKey, "m-42", 2));
  assert.equal(r1.done, true);
  assert.deepEqual(plain(sandbox.state.progress[todayKey]["m-42"]), { done: true, steps: [0, 1] });
  assert.deepEqual(plain(sandbox.state.dailyLog[todayKey]["m-42"]), { done: true, steps: [0, 1] });
  assert.deepEqual(plain(sandbox.state.worshipHistory[todayKey].stations["m-42"]), { done: true, steps: [0, 1] });

  // 2. Unchecking the Mafatih deed clears both stores cleanly
  const r2 = plain(sandbox.toggleItemCompleteAll(todayKey, "m-42", 2));
  assert.equal(r2.done, false);
  assert.equal(sandbox.state.progress[todayKey]?.["m-42"], undefined);
  assert.equal(sandbox.state.dailyLog[todayKey]?.["m-42"], undefined);
  assert.equal(sandbox.state.worshipHistory[todayKey]?.stations?.["m-42"], undefined);

  // 3. Step-level updates via setStepChecked mirror partial and cleared state for today
  sandbox.setStepChecked(todayKey, "m-99", 0, true, 2);
  assert.deepEqual(plain(sandbox.state.dailyLog[todayKey]["m-99"]), { done: false, steps: [0] });
  sandbox.setStepChecked(todayKey, "m-99", 1, true, 2);
  assert.deepEqual(plain(sandbox.state.dailyLog[todayKey]["m-99"]), { done: true, steps: [0, 1] });
  assert.equal(sandbox.state.worshipHistory[todayKey].stations["m-99"].done, true);
  sandbox.setStepChecked(todayKey, "m-99", 0, false, 2);
  sandbox.setStepChecked(todayKey, "m-99", 1, false, 2);
  assert.equal(sandbox.state.dailyLog[todayKey]?.["m-99"], undefined);
  assert.equal(sandbox.state.worshipHistory[todayKey]?.stations?.["m-99"], undefined);

  // 4. Non-today Hijri date mutations stay in state.progress only (do not pollute today's dailyLog)
  sandbox.toggleItemCompleteAll(otherDayKey, "m-77", 1);
  assert.equal(sandbox.state.progress[otherDayKey]["m-77"].done, true);
  assert.equal(sandbox.state.dailyLog[otherDayKey], undefined);
  assert.equal(sandbox.state.worshipHistory[otherDayKey], undefined);

  // 5. Daily station toggles mirror to state.progress via skipDailySync without recursion
  const d1 = plain(sandbox.toggleDailyStationCompleteAll(todayKey, "subh", 2));
  assert.equal(d1.done, true);
  assert.equal(sandbox.state.dailyLog[todayKey].subh.done, true);
  assert.equal(sandbox.state.worshipHistory[todayKey].stations.subh.done, true);
  assert.equal(sandbox.state.progress[todayKey].subh.done, true);

  const d2 = plain(sandbox.toggleDailyStationCompleteAll(todayKey, "subh", 2));
  assert.equal(d2.done, false);
  assert.equal(sandbox.state.dailyLog[todayKey]?.subh, undefined);
  assert.equal(sandbox.state.progress[todayKey]?.subh, undefined);

  const s1 = plain(sandbox.setDailyStationStepChecked(todayKey, "dhuhr", 0, true, 2));
  assert.equal(s1.done, false);
  assert.deepEqual(plain(sandbox.state.dailyLog[todayKey].dhuhr), { done: false, steps: [0] });
  assert.deepEqual(plain(sandbox.state.progress[todayKey].dhuhr), { done: false, steps: [0] });
  assert.ok(storage.get("mafatih_daily_log"));
  assert.ok(storage.get("mafatih_progress_v1"));
});

test("Qada ledger tracks all seven Twelver Shia categories, clamps values >= 0, and handles corrupted JSON safely", () => {
  const trackerHtml = fs.readFileSync(path.resolve("tracker.html"), "utf8");
  assert.match(trackerHtml, /id="trackerQadaCard"/, "Expected #trackerQadaCard in tracker.html");
  assert.match(trackerHtml, /id="trackerQadaCalcDetails"/, "Expected #trackerQadaCalcDetails in tracker.html");

  const { sandbox, storage } = createHarness();
  const categories = plain(sandbox.getQadaCategories());
  assert.deepEqual(
    categories.map(c => [c.id, c.label]),
    [
      ["subh", "الصبح"],
      ["dhuhr", "الظهر"],
      ["asr", "العصر"],
      ["maghrib", "المغرب"],
      ["isha", "العشاء"],
      ["ayat", "صلاة الآيات"],
      ["fasting", "الصيام"]
    ]
  );

  // Corrupted JSON in localStorage falls back safely to all zeros
  storage.set("mafatih_qada_ledger", "{not-valid-json");
  const loaded = plain(sandbox.loadQadaLedger());
  assert.deepEqual(loaded, { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 });

  // Negative, float, NaN, and non-numeric values normalize safely
  storage.set("mafatih_qada_ledger", JSON.stringify({
    subh: -5,
    dhuhr: 3.9,
    asr: "7",
    maghrib: "abc",
    isha: null,
    ayat: 2.2,
    fasting: -10
  }));
  assert.deepEqual(plain(sandbox.loadQadaLedger()), {
    subh: 0, dhuhr: 3, asr: 7, maghrib: 0, isha: 0, ayat: 2, fasting: 0
  });

  // +1, -1, and direct set clamp at 0 and persist
  sandbox.adjustQadaCount("subh", -1);
  assert.equal(sandbox.state.qadaLedger.subh, 0);
  sandbox.adjustQadaCount("subh", 1);
  assert.equal(sandbox.state.qadaLedger.subh, 1);
  sandbox.setQadaCount("fasting", 14.8);
  assert.equal(sandbox.state.qadaLedger.fasting, 14);
  sandbox.setQadaCount("fasting", -3);
  assert.equal(sandbox.state.qadaLedger.fasting, 0);

  const persisted = JSON.parse(storage.get("mafatih_qada_ledger"));
  assert.equal(persisted.subh, 1);
  assert.equal(persisted.fasting, 0);
});

test("Qada logQadaDay, bulk calculator (1y + 1m = 395), and Undo work accurately", () => {
  const { sandbox, storage } = createHarness();
  sandbox.loadQadaLedger();

  // Bulk calculator: 1 year (365) + 1 month (30) = 395 for each of the 5 obligatory prayers + 12 fasting days
  const calc = plain(sandbox.calculateBulkQada(1, 1, 0, 12));
  assert.equal(calc.prayerDays, 395);
  assert.equal(calc.totalPrayers, 1975);
  assert.equal(calc.fastingDays, 12);

  const applied = plain(sandbox.applyBulkQada(1, 1, 0, 12));
  assert.equal(applied.changed, true);
  assert.deepEqual(plain(sandbox.state.qadaLedger), {
    subh: 395, dhuhr: 395, asr: 395, maghrib: 395, isha: 395, ayat: 0, fasting: 12
  });

  // Undo reverts bulk edit cleanly
  const undoneBulk = plain(sandbox.undoQadaChange());
  assert.equal(undoneBulk.changed, true);
  assert.deepEqual(plain(sandbox.state.qadaLedger), {
    subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0
  });

  // Re-apply and log 1 Qada day -> decrements only the 5 obligatory prayers where > 0
  sandbox.applyBulkQada(1, 1, 0, 12);
  sandbox.setQadaCount("ayat", 4);
  sandbox.setQadaCount("isha", 0);
  const logged = plain(sandbox.logQadaDay());
  assert.equal(logged.changed, true);
  assert.equal(logged.decremented, 4);
  assert.deepEqual(plain(sandbox.state.qadaLedger), {
    subh: 394, dhuhr: 394, asr: 394, maghrib: 394, isha: 0, ayat: 4, fasting: 12
  });

  // Undo reverts logQadaDay
  sandbox.undoQadaChange();
  assert.deepEqual(plain(sandbox.state.qadaLedger), {
    subh: 395, dhuhr: 395, asr: 395, maghrib: 395, isha: 0, ayat: 4, fasting: 12
  });

  // Persisted values match after reload
  const persisted = JSON.parse(storage.get("mafatih_qada_ledger"));
  assert.equal(persisted.subh, 395);
  assert.equal(persisted.ayat, 4);
  assert.equal(persisted.fasting, 12);
});

test("pruneWorshipHistory and resetWorshipHistory never alter or delete mafatih_qada_ledger", () => {
  const { sandbox, storage } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0);
  sandbox.loadQadaLedger();
  sandbox.applyBulkQada(2, 0, 0, 30);
  const expectedQada = { subh: 730, dhuhr: 730, asr: 730, maghrib: 730, isha: 730, ayat: 0, fasting: 30 };
  assert.deepEqual(plain(sandbox.state.qadaLedger), expectedQada);

  // Run pruneWorshipHistory and resetWorshipHistory
  const todayHijri = sandbox.computeAutoHijriDate(now);
  const oldKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -120));
  sandbox.pruneWorshipHistory({ [oldKey]: makeCompleteDay() }, now);
  sandbox.resetWorshipHistory();

  assert.deepEqual(plain(sandbox.state.qadaLedger), expectedQada);
  assert.deepEqual(JSON.parse(storage.get("mafatih_qada_ledger")), expectedQada);

  // Separate resetQadaLedger clears Qada counts and supports Undo
  sandbox.resetQadaLedger();
  assert.deepEqual(plain(sandbox.state.qadaLedger), {
    subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0
  });
  sandbox.undoQadaChange();
  assert.deepEqual(plain(sandbox.state.qadaLedger), expectedQada);
});

