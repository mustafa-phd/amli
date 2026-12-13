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
  const configStart = scriptSrc.indexOf("const HIJRI_CONFIG = {");
  const configEnd = scriptSrc.indexOf("const DOW_NAMES =");
  const utilStart = scriptSrc.indexOf("/* Hijri Date Utilities */");
  const utilEnd = scriptSrc.indexOf("/* Unified Progress & Completion Store */");
  const startDaily = scriptSrc.indexOf("/* Daily Worship Completion Log");
  const endDaily = scriptSrc.indexOf("/* Hijri Offset Control");
  const offsetStart = scriptSrc.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = scriptSrc.indexOf("function openHijriAdjustModal(");
  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(startDaily !== -1 && endDaily !== -1, "Could not locate Daily Worship Completion Log block");
  assert.ok(offsetStart !== -1 && offsetEnd > offsetStart, "Could not locate Hijri Offset Control block");

  const startTasbih = scriptSrc.indexOf("/* Contextual Tasbih Presets & Counter Engine */");
  const endTasbih = scriptSrc.indexOf("function buildAccordionHtml(");
  assert.ok(startTasbih !== -1 && endTasbih !== -1, "Could not locate Tasbih Engine block");

  const configBlock = scriptSrc.slice(configStart, configEnd);
  const utilBlock = scriptSrc.slice(utilStart, utilEnd);
  const dailyBlock = scriptSrc.slice(startDaily, endDaily);
  const offsetBlock = scriptSrc.slice(offsetStart, offsetEnd);
  const tasbihBlock = scriptSrc.slice(startTasbih, endTasbih);

  const sandbox = {
    HIJRI_OFFSET_KEY: "mafatih_hijri_offset",
    LEGACY_HIJRI_OVERRIDE_KEY: "mafatih_hijri_override",
    HIJRI_OFFSET_MIN: -2,
    HIJRI_OFFSET_MAX: 2,
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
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
      tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null }
    },
    $: () => null,
    $$: () => [],
    ic: (name) => `<svg data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    setStepChecked: () => ({ done: false, steps: [], justCompleted: false }),
    toggleItemCompleteAll: () => ({ done: false, steps: [] }),
    announceStatus: () => {},
    toast: () => {}
  };

  vm.createContext(sandbox);
  vm.runInContext(`${configBlock}\n${utilBlock}\n${dailyBlock}\n${offsetBlock}\n${tasbihBlock}\nthis.__STATION_TASBIH_PRESETS = STATION_TASBIH_PRESETS;`, sandbox);
  return { sandbox, storage, vibrateCalls };
}

const plain = v => JSON.parse(JSON.stringify(v));

test("sw.js bumps CACHE_NAME to mafatih-m3-v17 or newer", () => {
  assert.match(SW_JS, /const CACHE_NAME = ['"]mafatih-m3-v(1[7-9]|[2-9]\d+)['"];/);
});

test("pruneDailyLog keeps recent Hijri YYYY-MM-DD entries and prunes entries older than 7 Hijri days", () => {
  const { sandbox } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 2026-12-12 -> 1448-07-03 (before sunset)
  const todayHijri = sandbox.computeAutoHijriDate(now);
  const todayKey = sandbox.getHijriDateKey(todayHijri);
  const keptKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -7));
  const prunedKey = sandbox.getHijriDateKey(sandbox.addHijriDays(todayHijri, -8));
  const raw = {
    [prunedKey]: { subh: true }, // 8 Hijri days old -> pruned
    [keptKey]: { subh: true }, // 7 Hijri days old -> kept
    [todayKey]: { dhuhr: { done: true, steps: [0, 1, 2] }, asr: { done: false, steps: [0] } },
    "bad-key": { subh: true }
  };
  const pruned = plain(sandbox.pruneDailyLog(raw, now));
  assert.equal(pruned[prunedKey], undefined);
  assert.equal(pruned["bad-key"], undefined);
  assert.deepEqual(pruned[keptKey], { subh: { done: true, steps: [] } });
  assert.deepEqual(pruned[todayKey], {
    dhuhr: { done: true, steps: [0, 1, 2] },
    asr: { done: false, steps: [0] }
  });
});

test("toggleDailyStationCompleteAll persists and clears stations under mafatih_daily_log with Hijri key", () => {
  const { sandbox, storage } = createHarness();
  const key = "1448-07-03";
  const r1 = plain(sandbox.toggleDailyStationCompleteAll(key, "dhuhr", 4));
  assert.equal(r1.done, true);
  assert.deepEqual(r1.steps, [0, 1, 2, 3]);

  const saved = JSON.parse(storage.get("mafatih_daily_log"));
  assert.equal(saved[key].dhuhr.done, true);

  const r2 = plain(sandbox.toggleDailyStationCompleteAll(key, "dhuhr", 4));
  assert.equal(r2.done, false);
  const savedAfter = JSON.parse(storage.get("mafatih_daily_log"));
  assert.equal(savedAfter[key], undefined);
});

test("STATION_TASBIH_PRESETS maps all required prayer stations to their contextual dhikr presets", () => {
  const { sandbox } = createHarness();
  const map = plain(sandbox.__STATION_TASBIH_PRESETS);
  for (const id of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.deepEqual(map[id], ["zahra"], `Expected ${id} to map to zahra`);
  }
  assert.equal(map.duha, undefined, "duha must be removed from STATION_TASBIH_PRESETS");
  assert.deepEqual(map.nafila_asr, ["istighfar70"]);
  assert.deepEqual(map.layl, ["istighfar70", "afw300", "zahra"]);
});

test("Tasbih al-Zahra auto-advances 34 -> 33 -> 33, completes at 100, supports undo across stage, and persists state", () => {
  const { sandbox, storage, vibrateCalls } = createHarness();
  sandbox.selectTasbihPreset("zahra", { forceReset: true });

  // Tap 33 times -> still stage 0, count 33
  for (let i = 0; i < 33; i++) sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.stage, 0);
  assert.equal(sandbox.state.tasbih.count, 33);

  // 34th tap -> auto-advances to stage 1 (Alhamdulillah), count 0
  const stageRes = sandbox.tapTasbih();
  assert.equal(stageRes.event, "stage");
  assert.equal(sandbox.state.tasbih.stage, 1);
  assert.equal(sandbox.state.tasbih.count, 0);
  assert.equal(stageRes.totalCount, 34);

  // Undo across stage boundary -> back to stage 0, count 33
  sandbox.undoTasbih();
  assert.equal(sandbox.state.tasbih.stage, 0);
  assert.equal(sandbox.state.tasbih.count, 33);

  // Re-advance to stage 1, then complete stages 1 (33) and 2 (33)
  sandbox.tapTasbih();
  for (let i = 0; i < 33; i++) sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.stage, 2);
  assert.equal(sandbox.state.tasbih.count, 0);

  let finalRes = null;
  for (let i = 0; i < 33; i++) finalRes = sandbox.tapTasbih();
  assert.equal(finalRes.event, "complete");
  assert.equal(sandbox.state.tasbih.completed, true);
  assert.equal(finalRes.totalCount, 100);
  assert.ok(vibrateCalls.some(v => Array.isArray(v) && v.length === 5), "Expected completion vibration pattern");

  // Verify persistence in localStorage
  const persisted = JSON.parse(storage.get("mafatih_tasbih_state"));
  assert.equal(persisted.presetId, "zahra");
  assert.equal(persisted.stage, 2);
  assert.equal(persisted.count, 33);
  assert.equal(persisted.completed, true);
});

test("70x Istighfar, 300x Al-Afw, and custom free-count presets work with optional target", () => {
  const { sandbox } = createHarness();

  sandbox.selectTasbihPreset("istighfar70", { forceReset: true });
  assert.equal(sandbox.getTasbihStageInfo().stage.label, "أستغفر الله ربي وأتوب إليه");
  for (let i = 0; i < 70; i++) sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.completed, true);

  sandbox.selectTasbihPreset("afw300", { forceReset: true });
  assert.equal(sandbox.getTasbihStageInfo().stage.label, "العفو");
  assert.equal(sandbox.getTasbihStageInfo().target, 300);

  sandbox.selectTasbihPreset("custom", { forceReset: true });
  sandbox.setTasbihCustomTarget("");
  for (let i = 0; i < 5; i++) sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.count, 5);
  assert.equal(sandbox.state.tasbih.completed, false);

  sandbox.setTasbihCustomTarget("7");
  sandbox.tapTasbih();
  sandbox.tapTasbih();
  assert.equal(sandbox.state.tasbih.count, 7);
  assert.equal(sandbox.state.tasbih.completed, true);
});

test("daily log keys shift at pt.sunset as Hijri YYYY-MM-DD across T-10m, T+10m, post-Maghrib, and post-midnight without resetting at 00:00", () => {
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

  assert.equal(sandbox.getIslamicDayKey(tMinus10), "1448-07-03");
  assert.equal(sandbox.getIslamicDayKey(tPlus10), "1448-07-04");
  assert.equal(sandbox.getIslamicDayKey(postMaghrib), "1448-07-04");
  assert.equal(sandbox.getIslamicDayKey(postMidnight), "1448-07-04");

  // Completing Maghrib after sunset persists under the same sunset-anchored Hijri key after midnight
  const eveningKey = sandbox.getIslamicDayKey(postMaghrib);
  sandbox.toggleDailyStationCompleteAll(eveningKey, "maghrib", 5);
  const saved = JSON.parse(storage.get("mafatih_daily_log"));
  assert.equal(saved["1448-07-04"].maghrib.done, true);
  assert.equal(sandbox.getDailyStationProgress(sandbox.getIslamicDayKey(postMidnight), "maghrib").done, true);

  // Safe fallback to pt.maghrib only when a mock omits pt.sunset
  sandbox.getBaseTimes = (now) => ({
    pt: { maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 19, 0) },
  });
  assert.equal(sandbox.getIslamicDayKey(tPlus10), "1448-07-03");
  assert.equal(sandbox.getIslamicDayKey(postMaghrib), "1448-07-04");
});

test("loadDailyLog migrates legacy Gregorian keys to Hijri keys once idempotently and merges collisions without dropping prayers", () => {
  const { sandbox, storage } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 1448-07-03
  sandbox.loadHijriDate(now);
  const todayHijriKey = sandbox.getHijriDateKey(sandbox.state.hijri);
  assert.equal(todayHijriKey, "1448-07-03");

  storage.set("mafatih_daily_log", JSON.stringify({
    "2020-01-01": { subh: true }, // old legacy key -> migrated & pruned
    "2026-12-11": { fajr: { done: true, steps: [0] } }, // yesterday -> 1448-07-02
    "2026-12-12": { subh: { done: true, steps: [0, 1] } }, // today -> merges with 1448-07-03
    "1448-07-03": { dhuhr: { done: true, steps: [0] } }
  }));

  sandbox.loadDailyLog(now);
  const first = JSON.parse(storage.get("mafatih_daily_log"));
  assert.equal(first["2020-01-01"], undefined);
  assert.equal(first["2026-12-11"], undefined);
  assert.equal(first["2026-12-12"], undefined);
  assert.equal(first["1448-07-02"].fajr.done, true);
  assert.equal(first["1448-07-03"].subh.done, true);
  assert.equal(first["1448-07-03"].dhuhr.done, true);

  // Second load is strictly idempotent
  sandbox.loadDailyLog(now);
  const second = JSON.parse(storage.get("mafatih_daily_log"));
  assert.deepEqual(second, first);
});
