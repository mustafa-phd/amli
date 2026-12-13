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
    TASBIH_STATE_KEY: "mafatih_tasbih_state",
    localStorage: localStorageMock,
    navigator: { vibrate(p) { vibrateCalls.push(p); return true; } },
    state: {
      hijri: { year: 1448, month: 7, day: 2 },
      progress: {},
      dailyLog: {},
      tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null }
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
  vm.runInContext(`${dailyBlock}\n${tasbihBlock}\nthis.__STATION_TASBIH_PRESETS = STATION_TASBIH_PRESETS;`, sandbox);
  return { sandbox, storage, vibrateCalls };
}

const plain = v => JSON.parse(JSON.stringify(v));

test("sw.js bumps CACHE_NAME to mafatih-m3-v17 or newer", () => {
  assert.match(SW_JS, /const CACHE_NAME = ['"]mafatih-m3-v(1[7-9]|[2-9]\d+)['"];/);
});

test("pruneDailyLog keeps recent local YYYY-MM-DD entries and prunes entries older than 7 days", () => {
  const { sandbox } = createHarness();
  const now = new Date(2026, 11, 12, 10, 0, 0); // 2026-12-12
  const raw = {
    "2026-12-04": { subh: true }, // 8 days old -> pruned
    "2026-12-05": { subh: true }, // 7 days old -> kept
    "2026-12-12": { dhuhr: { done: true, steps: [0, 1, 2] }, asr: { done: false, steps: [0] } },
    "bad-key": { subh: true }
  };
  const pruned = plain(sandbox.pruneDailyLog(raw, now));
  assert.equal(pruned["2026-12-04"], undefined);
  assert.equal(pruned["bad-key"], undefined);
  assert.deepEqual(pruned["2026-12-05"], { subh: { done: true, steps: [] } });
  assert.deepEqual(pruned["2026-12-12"], {
    dhuhr: { done: true, steps: [0, 1, 2] },
    asr: { done: false, steps: [0] }
  });
});

test("toggleDailyStationCompleteAll persists and clears stations under mafatih_daily_log", () => {
  const { sandbox, storage } = createHarness();
  const key = "2026-12-12";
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
  for (const id of ["subh", "duha", "dhuhr", "asr", "maghrib", "isha"]) {
    assert.deepEqual(map[id], ["zahra"], `Expected ${id} to map to zahra`);
  }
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

test("daily log keys shift at pt.sunset across T-10m, T+10m, post-Maghrib, and post-midnight without resetting at 00:00", () => {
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

  assert.equal(sandbox.getIslamicDayKey(tMinus10), "2026-12-12");
  assert.equal(sandbox.getIslamicDayKey(tPlus10), "2026-12-13");
  assert.equal(sandbox.getIslamicDayKey(postMaghrib), "2026-12-13");
  assert.equal(sandbox.getIslamicDayKey(postMidnight), "2026-12-13");

  // Completing Maghrib after sunset persists under the same sunset-anchored key after midnight
  const eveningKey = sandbox.getIslamicDayKey(postMaghrib);
  sandbox.toggleDailyStationCompleteAll(eveningKey, "maghrib", 5);
  const saved = JSON.parse(storage.get("mafatih_daily_log"));
  assert.equal(saved["2026-12-13"].maghrib.done, true);
  assert.equal(sandbox.getDailyStationProgress(sandbox.getIslamicDayKey(postMidnight), "maghrib").done, true);

  // Safe fallback to pt.maghrib only when a mock omits pt.sunset
  sandbox.getBaseTimes = (now) => ({
    pt: { maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 19, 0) },
  });
  assert.equal(sandbox.getIslamicDayKey(tPlus10), "2026-12-12");
  assert.equal(sandbox.getIslamicDayKey(postMaghrib), "2026-12-13");
});
