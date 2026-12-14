import { isDirectExecution } from "./lib/load-data.mjs";
import {
  state,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  getQadaTotalCount
} from "../../assets/js/state.js";
import "../../assets/js/core-app.js";
import {
  loadQadaLedger,
  resetQadaLedger,
  undoQadaAction,
  adjustQadaCategory,
  applyQadaDurationCalculation,
  computeQadaProjection,
  computeQadaCategoryProgress
} from "../../assets/js/tracker-tasbih.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    }
  };
}

function sumMap(obj) {
  return QADA_CATEGORY_IDS.reduce((acc, id) => acc + (obj?.[id] || 0), 0);
}

export async function validateQadaReset() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const prevLocalStorage = globalThis.localStorage;
  try {
    const ls = createMemoryStorage();
    globalThis.localStorage = ls;

    // 1. Resetting a populated ledger clears both counts and baselines, records undo snapshot, and preserves settings
    const populated = {
      counts: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, ayat: 0, fasting: 5 },
      baselines: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, ayat: 0, fasting: 5 },
      dailyPace: 3,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "1448-07-01",
      reconciledDates: ["1448-06-29", "1448-07-01"]
    };
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(populated));
    loadQadaLedger();

    const resetPopulated = resetQadaLedger(new Date("2026-12-13T12:00:00Z"));
    assert(resetPopulated.changed === true, "Resetting populated ledger must return changed: true");
    assert(getQadaTotalCount(state.qadaLedger) === 0, `Expected counts total 0 after reset, got ${getQadaTotalCount(state.qadaLedger)}`);
    assert(sumMap(state.qadaLedger.baselines) === 0, `Expected baselines total 0 after reset, got ${sumMap(state.qadaLedger.baselines)}`);
    assert(state.qadaLedger.recentLog.length === 1 && state.qadaLedger.recentLog[0].type === "reset", "Resetting populated ledger must record a reset undo snapshot");
    assert(state.qadaLedger.dailyPace === 3, "Reset must preserve dailyPace");
    assert(state.qadaLedger.autoAccrualEnabled === true, "Reset must preserve autoAccrualEnabled");
    assert(state.qadaLedger.lastReconciledDate === "1448-07-01", "Reset must preserve lastReconciledDate");
    assert(state.qadaLedger.reconciledDates.length === 2, "Reset must preserve reconciledDates");

    const projAfterReset = computeQadaProjection(state.qadaLedger);
    assert(projAfterReset.totalRemaining === 0, `Expected totalRemaining 0 after reset, got ${projAfterReset.totalRemaining}`);
    assert(projAfterReset.totalBaseline === 0, `Expected totalBaseline 0 after reset, got ${projAfterReset.totalBaseline}`);
    assert(projAfterReset.overallPercent === 0, `Expected overallPercent 0 after reset, got ${projAfterReset.overallPercent}`);
    assert(projAfterReset.projectedDateLabel === "—", `Expected projectedDateLabel '—' after reset, got ${projAfterReset.projectedDateLabel}`);

    // 2. Undo after reset restores both counts and baselines
    const undonePopulated = undoQadaAction();
    assert(Boolean(undonePopulated) && undonePopulated.type === "reset", "undoQadaAction must revert reset snapshot");
    assert(state.qadaLedger.counts.subh === 10 && state.qadaLedger.counts.fasting === 5, "Undo must restore prevCounts");
    assert(state.qadaLedger.baselines.subh === 12 && state.qadaLedger.baselines.fasting === 5, "Undo must restore prevBaselines");
    assert(state.qadaLedger.recentLog.length === 0, "Undo must pop reset snapshot from recentLog");

    // 3. Resetting a genuinely completed ledger (zero counts, non-zero baselines) clears baselines and supports undo
    const completed = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, ayat: 0, fasting: 5 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(completed));
    loadQadaLedger();

    const projCompletedBefore = computeQadaProjection(state.qadaLedger);
    assert(projCompletedBefore.overallPercent === 100 && projCompletedBefore.projectedDateLabel === "مكتمل", "Completed ledger fixture should report 100% / مكتمل before reset");

    const resetCompleted = resetQadaLedger(new Date("2026-12-13T12:05:00Z"));
    assert(resetCompleted.changed === true, "Resetting completed ledger with non-zero baselines must return changed: true");
    assert(sumMap(state.qadaLedger.baselines) === 0, "Resetting completed ledger must zero all baselines");
    assert(state.qadaLedger.recentLog.length === 1 && state.qadaLedger.recentLog[0].type === "reset", "Resetting completed ledger must record undo snapshot");

    const projCompletedAfter = computeQadaProjection(state.qadaLedger);
    assert(projCompletedAfter.overallPercent === 0 && projCompletedAfter.projectedDateLabel === "—", "Completed ledger after reset must report 0% / —");

    const undoneCompleted = undoQadaAction();
    assert(Boolean(undoneCompleted) && undoneCompleted.type === "reset", "Undo must revert reset of completed ledger");
    assert(sumMap(state.qadaLedger.counts) === 0 && sumMap(state.qadaLedger.baselines) === 55, "Undo of completed reset must restore zero counts and non-zero baselines");
    const projCompletedRestored = computeQadaProjection(state.qadaLedger);
    assert(projCompletedRestored.overallPercent === 100 && projCompletedRestored.projectedDateLabel === "مكتمل", "Undo of completed reset must restore 100% / مكتمل");

    // 4. Resetting an already empty ledger is a no-op with no redundant undo entry
    const empty = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    };
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(empty));
    loadQadaLedger();

    const resetEmpty = resetQadaLedger(new Date("2026-12-13T12:10:00Z"));
    assert(resetEmpty.changed === false, "Resetting already empty ledger must return changed: false");
    assert(state.qadaLedger.recentLog.length === 0, "Resetting already empty ledger must not push a redundant undo entry");

    // 5. Adding new entries after reset computes accurate baselines and progress percentages
    const addRes = applyQadaDurationCalculation({ days: 4, fastingDays: 0, mode: "add" }, new Date("2026-12-13T12:15:00Z"));
    assert(addRes.ok === true, "Adding new entries after reset should succeed");
    assert(state.qadaLedger.counts.subh === 4 && state.qadaLedger.baselines.subh === 4, "New entry after reset should set baseline equal to new count");
    assert(computeQadaCategoryProgress(state.qadaLedger.counts.subh, state.qadaLedger.baselines.subh).percent === 0, "Newly added entry after reset should start at 0% progress");

    const decOk = adjustQadaCategory("subh", -1, new Date("2026-12-13T12:16:00Z"));
    assert(decOk === true, "Decrementing subh after reset should succeed");
    const subhProg = computeQadaCategoryProgress(state.qadaLedger.counts.subh, state.qadaLedger.baselines.subh);
    assert(subhProg.cleared === 1 && subhProg.baseline === 4 && subhProg.percent === 25, `Expected 1/4 (25%) progress for subh, got ${subhProg.cleared}/${subhProg.baseline} (${subhProg.percent}%)`);
    const overallAfterAdd = computeQadaProjection(state.qadaLedger);
    assert(overallAfterAdd.totalRemaining === 19 && overallAfterAdd.totalBaseline === 20 && overallAfterAdd.overallPercent === 5, `Expected 19/20 (5%) overall progress, got ${overallAfterAdd.totalRemaining}/${overallAfterAdd.totalBaseline} (${overallAfterAdd.overallPercent}%)`);
  } finally {
    if (prevLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLocalStorage;
  }

  return {
    ok: errors.length === 0,
    name: "qada-reset",
    summary: "Qada reset clears baselines alongside counts, supports completed-ledger reset & undo, stays no-op when empty, and computes accurate post-reset progress",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateQadaReset();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
