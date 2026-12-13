import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");
const SW_JS = fs.readFileSync(path.join(REPO_ROOT, "sw.js"), "utf8");

function extractInlineAppScript(html) {
  const matches = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(matches.length >= 1, "Expected app inline script in index.html");
  return matches[matches.length - 1][1];
}

function createHarness() {
  const storage = new Map();
  const vibrateCalls = [];
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); }
  };

  const scriptSrc = extractInlineAppScript(INDEX_HTML);
  const startDaily = scriptSrc.indexOf("/* Daily Worship Completion Log");
  const endDaily = scriptSrc.indexOf("/* Hijri Offset Control");
  assert.ok(startDaily !== -1 && endDaily !== -1, "Could not locate Daily Worship Completion Log block");

  const startTasbih = scriptSrc.indexOf("/* Contextual Tasbih Presets & Counter Engine */");
  const endTasbih = scriptSrc.indexOf("function buildAccordionHtml(");
  assert.ok(startTasbih !== -1 && endTasbih !== -1, "Could not locate Tasbih Engine block");

  const dailyBlock = scriptSrc.slice(startDaily, endDaily);
  const tasbihBlock = scriptSrc.slice(startTasbih, endTasbih);

  const sandbox = {
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    TASBIH_STATE_KEY: "mafatih_tasbih_state",
    localStorage: localStorageMock,
    navigator: { vibrate(p) { vibrateCalls.push(p); return true; } },
    state: {
      hijri: { year: 1448, month: 7, day: 2 },
      progress: {},
      dailyLog: {},
      worshipHistory: {},
      renderedTabs: { times: true, calendar: false, other: false, tracker: false },
      tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: true }
    },
    $: () => null,
    $$: () => [],
    ic: (name) => `<svg data-ic="${name}"></svg>`,
    getHijriDateKey: () => "1448-07-02",
    getItemProgress: () => ({ done: false, steps: [] }),
    setStepChecked: () => ({ done: false, steps: [], justCompleted: false }),
    toggleItemCompleteAll: () => ({ done: false, steps: [] }),
    announceStatus: () => {},
    toast: () => {}
  };

  vm.createContext(sandbox);
  vm.runInContext(`${dailyBlock}\n${tasbihBlock}`, sandbox);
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

test("pruneWorshipHistory retains up to 90 local calendar days and handles corrupted storage safely", () => {
  const { sandbox, storage } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 2026-12-12
  const key90DaysAgo = sandbox.addLocalDateDays(now, -90); // 91st day -> pruned
  const key89DaysAgo = sandbox.addLocalDateDays(now, -89); // 90th day -> kept
  const todayKey = sandbox.getLocalDateKey(now);

  const raw = {
    [key90DaysAgo]: makeCompleteDay(),
    [key89DaysAgo]: makeCompleteDay(),
    [todayKey]: { stations: { subh: { done: true, steps: [0] } }, dhikrTotal: 34, tasbihSessions: 0 },
    "not-a-date": makeCompleteDay()
  };
  const pruned = plain(sandbox.pruneWorshipHistory(raw, now));
  assert.equal(pruned[key90DaysAgo], undefined);
  assert.equal(pruned["not-a-date"], undefined);
  assert.ok(pruned[key89DaysAgo], "Expected day 89 days ago to be kept within 90-day window");
  assert.equal(pruned[todayKey].dhikrTotal, 34);

  // Corrupted JSON in localStorage should fall back cleanly to {}
  storage.set("mafatih_worship_history", "{bad-json");
  sandbox.loadWorshipHistory(now);
  assert.deepEqual(plain(sandbox.state.worshipHistory), {});
});

test("computeWorshipStreaks computes current streak, increments when 5th prayer completes today, and tracks longest streak", () => {
  const { sandbox } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0);
  const d = offset => sandbox.addLocalDateDays(now, offset);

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

test("completing Tasbih al-Zahra logs 100 dhikr and 1 completed session in today's mafatih_worship_history and respects haptic toggle", () => {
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
  const todayKey = sandbox.getLocalDateKey();
  assert.equal(savedHistory[todayKey].dhikrTotal, 100);
  assert.equal(savedHistory[todayKey].tasbihSessions, 1);

  // Resetting worship history clears stored history and resets streaks to 0
  sandbox.resetWorshipHistory();
  assert.equal(storage.get("mafatih_worship_history"), undefined);
  assert.equal(sandbox.computeWorshipStreaks().currentStreak, 0);
});

test("worship tracker streaks and dhikr history anchor to pt.sunset across T-10m, T+10m, post-Maghrib, and post-midnight", () => {
  const { sandbox, storage } = createHarness();
  sandbox.getBaseTimes = (now) => ({
    pt: {
      sunset: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 0, 0),
      maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 19, 0),
    },
  });

  const tMinus10 = new Date(2026, 11, 12, 16, 50, 0);
  const tPlus10 = new Date(2026, 11, 12, 17, 10, 0);
  const postMaghrib = new Date(2026, 11, 12, 17, 30, 0);
  const postMidnight = new Date(2026, 11, 13, 0, 30, 0);

  // Two complete prior Islamic days (2026-12-11, 2026-12-12)
  const history = {
    "2026-12-11": makeCompleteDay(),
    "2026-12-12": makeCompleteDay(),
  };

  // T-10m (still 2026-12-12): today is complete, streak = 2
  const beforeSunset = plain(sandbox.computeWorshipStreaks(history, tMinus10));
  assert.equal(beforeSunset.todayCompletedPrayers, 5);
  assert.equal(beforeSunset.currentStreak, 2);

  // T+10m (2026-12-13 started at sunset): 0 prayers done yet for the new Islamic day, streak stays 2 from yesterday
  const afterSunset = plain(sandbox.computeWorshipStreaks(history, tPlus10));
  assert.equal(afterSunset.todayCompletedPrayers, 0);
  assert.equal(afterSunset.currentStreak, 2);

  // Log Maghrib & dhikr after Maghrib on Dec 12 -> writes to 2026-12-13 and persists unchanged at 00:30 Dec 13
  const postMaghribKey = sandbox.getIslamicDayKey(postMaghrib);
  assert.equal(postMaghribKey, "2026-12-13");
  sandbox.state.worshipHistory = JSON.parse(JSON.stringify(history));
  sandbox.syncStationToWorshipHistory(postMaghribKey, "maghrib", { done: true, steps: [0] }, postMaghrib);
  sandbox.recordWorshipDhikr(100, true, postMaghrib);

  const atPostMaghrib = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, postMaghrib));
  const atPostMidnight = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, postMidnight));
  assert.equal(atPostMaghrib.todayCompletedPrayers, 1);
  assert.equal(atPostMaghrib.todayDhikrTotal, 100);
  assert.deepEqual(atPostMidnight, atPostMaghrib);

  // Adjusting Hijri crescent offset does not alter sunset-anchored streak keys or history
  sandbox.state.hijriOffset = 1;
  const afterOffset = plain(sandbox.computeWorshipStreaks(sandbox.state.worshipHistory, postMidnight));
  assert.deepEqual(afterOffset, atPostMaghrib);
  const persisted = JSON.parse(storage.get("mafatih_worship_history"));
  assert.equal(persisted["2026-12-13"].stations.maghrib.done, true);
});
