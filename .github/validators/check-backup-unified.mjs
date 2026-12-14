import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  QADA_LEDGER_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  RECENT_SEARCHES_KEY,
  getQadaTotalCount
} from "../../assets/js/state.js";
import "../../assets/js/core-app.js";
import {
  BACKUP_ALLOWED_KEYS,
  BACKUP_ROLLBACK_SESSION_KEY,
  buildBackupEnvelope,
  validateAndNormalizeBackupEnvelope,
  applyBackupRestore,
  rehydrateAppStateAfterImport,
  restorePreRestoreSnapshot
} from "../../assets/js/backup.js";
import {
  loadQadaLedger,
  importQadaLedgerJson,
  serializeQadaLedgerBackup,
  undoQadaAction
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
    },
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    }
  };
}

export async function validateBackupUnified() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const prevLocalStorage = globalThis.localStorage;
  const prevSessionStorage = globalThis.sessionStorage;

  try {
    const ls = createMemoryStorage();
    const ss = createMemoryStorage();
    globalThis.localStorage = ls;
    globalThis.sessionStorage = ss;

    // 1. Allowlist & export check
    assert(BACKUP_ALLOWED_KEYS.includes(QADA_LEDGER_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_qada_ledger");
    assert(BACKUP_ALLOWED_KEYS.includes(TIMER_FILTERS_STORAGE_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_timer_filters_v1");
    assert(BACKUP_ALLOWED_KEYS.includes(RECENT_SEARCHES_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_recent_searches_v1");
    assert(!BACKUP_ALLOWED_KEYS.includes(BACKUP_ROLLBACK_SESSION_KEY), "Rollback session key must not be in BACKUP_ALLOWED_KEYS");

    const sampleQada = {
      counts: { subh: 10, dhuhr: 8, asr: 6, maghrib: 4, isha: 2, ayat: 1, fasting: 5 },
      baselines: { subh: 20, dhuhr: 20, asr: 20, maghrib: 20, isha: 20, ayat: 2, fasting: 10 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "1448-07-01",
      reconciledDates: ["1448-06-29", "1448-07-01"]
    };
    const sampleTimers = {
      nightPrayer: false,
      nawafil: false,
      taqibat: true,
      adhkar: false,
      nightPrayerBeforeNawafil: false
    };
    const sampleSearches = ["دعاء كميل", "زيارة عاشوراء", "دعاء كميل", "مناجاة التائبين"];

    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem(TIMER_FILTERS_STORAGE_KEY, JSON.stringify(sampleTimers));
    ls.setItem(RECENT_SEARCHES_KEY, JSON.stringify(sampleSearches));
    ls.setItem("mafatih_theme", "dark");

    const exported = buildBackupEnvelope(new Date("2026-12-13T12:00:00Z"));
    assert(exported.schemaVersion === 1, `Expected schemaVersion 1, got ${exported.schemaVersion}`);
    assert(Boolean(exported.data[QADA_LEDGER_KEY]), "Exported envelope missing mafatih_qada_ledger");
    assert(Boolean(exported.data[TIMER_FILTERS_STORAGE_KEY]), "Exported envelope missing mafatih_timer_filters_v1");
    assert(Array.isArray(exported.data[RECENT_SEARCHES_KEY]), "Exported envelope missing mafatih_recent_searches_v1");
    assert(!Object.prototype.hasOwnProperty.call(exported.data, BACKUP_ROLLBACK_SESSION_KEY), "Rollback key leaked into export");

    // 2. Normalization bounds check
    const oversizedDates = [];
    for (let i = 1; i <= 140; i++) {
      const m = String(Math.floor((i - 1) / 28) + 1).padStart(2, "0");
      const d = String(((i - 1) % 28) + 1).padStart(2, "0");
      oversizedDates.push(`1447-${m}-${d}`);
    }
    const oversizedLog = Array.from({ length: 28 }, (_, idx) => ({
      type: "step",
      at: `2026-12-01T00:${String(idx).padStart(2, "0")}:00.000Z`,
      prevCounts: { subh: idx },
      prevBaselines: { subh: idx },
      prevDailyPace: 1
    }));
    const rawNoisyEnvelope = {
      app: "amli",
      schemaVersion: 1,
      exportedAt: "2026-12-13T12:00:00Z",
      data: {
        [QADA_LEDGER_KEY]: {
          counts: { subh: -5, dhuhr: 3.9, asr: 2, maghrib: 0, isha: 0, ayat: 0, fasting: 4 },
          baselines: { subh: -1, dhuhr: 10, asr: 5, maghrib: 0, isha: 0, ayat: 0, fasting: 4 },
          dailyPace: 99,
          recentLog: oversizedLog,
          reconciledDates: oversizedDates
        },
        [TIMER_FILTERS_STORAGE_KEY]: {
          nawafil: false,
          nightPrayer: false,
          taqibat: "yes",
          adhkar: false
        },
        [RECENT_SEARCHES_KEY]: [
          "دعاء 1", "دعاء 2", "دعاء 3", "دعاء 4", "دعاء 5",
          "دعاء 6", "دعاء 7", "دعاء 8", "دعاء 9", "دعاء 10", "دعاء 1"
        ]
      }
    };
    const normValidated = validateAndNormalizeBackupEnvelope(rawNoisyEnvelope);
    const normQada = normValidated.data[QADA_LEDGER_KEY];
    assert(normQada.counts.subh === 0, `Negative Qada count should clamp to 0, got ${normQada.counts.subh}`);
    assert(normQada.counts.dhuhr === 3, `Float Qada count should floor to 3, got ${normQada.counts.dhuhr}`);
    assert(normQada.recentLog.length === 20, `recentLog should trim to 20, got ${normQada.recentLog.length}`);
    assert(normQada.reconciledDates.length === 120, `reconciledDates should trim to 120, got ${normQada.reconciledDates.length}`);
    assert(normValidated.counts.qadaRemainingTotal === 9, `Expected qadaRemainingTotal 9, got ${normValidated.counts.qadaRemainingTotal}`);
    assert(normValidated.data[TIMER_FILTERS_STORAGE_KEY].taqibat === true, "Invalid timer filter boolean should default to true");
    assert(normValidated.data[TIMER_FILTERS_STORAGE_KEY].adhkar === false, "Boolean false timer filter should persist");
    assert(normValidated.data[RECENT_SEARCHES_KEY].length === 8, `Recent searches should cap at 8, got ${normValidated.data[RECENT_SEARCHES_KEY].length}`);

    // 3. Replace mode clears omitted Qada, timer filters, and recent searches + rehydrates + rollback undo
    const minimalBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      exportedAt: "2026-12-13T12:00:00Z",
      data: { mafatih_theme: "light" }
    });
    applyBackupRestore(minimalBackup, "replace");
    rehydrateAppStateAfterImport();
    assert(ls.getItem(QADA_LEDGER_KEY) === null, "Replace mode must clear mafatih_qada_ledger when omitted");
    assert(ls.getItem(TIMER_FILTERS_STORAGE_KEY) === null, "Replace mode must clear mafatih_timer_filters_v1 when omitted");
    assert(ls.getItem(RECENT_SEARCHES_KEY) === null, "Replace mode must clear mafatih_recent_searches_v1 when omitted");
    assert(getQadaTotalCount(state.qadaLedger) === 0, "rehydrateAppStateAfterImport must reset state.qadaLedger after replace clear");
    assert(state.recentSearches.length === 0, "rehydrateAppStateAfterImport must reset state.recentSearches after replace clear");
    assert(ss.getItem(BACKUP_ROLLBACK_SESSION_KEY) !== null, "Pre-restore rollback snapshot must be saved in sessionStorage");

    // Rollback undo must restore all pre-restore keys and state
    const rolledBack = restorePreRestoreSnapshot();
    assert(rolledBack === true, "restorePreRestoreSnapshot should return true");
    assert(getQadaTotalCount(state.qadaLedger) === 36, `Rollback undo should restore Qada total 36, got ${getQadaTotalCount(state.qadaLedger)}`);
    assert(state.timerFilters.adhkar === false, "Rollback undo should restore timerFilters.adhkar === false");
    assert(state.recentSearches.length === 3, `Rollback undo should restore 3 unique recent searches, got ${state.recentSearches.length}`);
    assert(ss.getItem(BACKUP_ROLLBACK_SESSION_KEY) === null, "Rollback snapshot should clear after undo");

    // 4. Merge mode safety: empty incoming Qada preserves local non-empty balances
    const emptyQadaBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [QADA_LEDGER_KEY]: {
          counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
          baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
          dailyPace: 1,
          reconciledDates: ["1448-07-02"]
        }
      }
    });
    applyBackupRestore(emptyQadaBackup, "merge");
    rehydrateAppStateAfterImport();
    assert(getQadaTotalCount(state.qadaLedger) === 36, "Merge with empty incoming Qada must preserve local non-empty Qada balances");
    assert(state.qadaLedger.reconciledDates.includes("1448-07-02") && state.qadaLedger.reconciledDates.includes("1448-07-01"), "Merge must union reconciledDates");

    // Merge with non-empty incoming Qada does NOT double-count and records pre-merge snapshot
    const nonEmptyMergeBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [QADA_LEDGER_KEY]: {
          counts: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 0, fasting: 2 },
          baselines: { subh: 10, dhuhr: 10, asr: 10, maghrib: 10, isha: 10, ayat: 0, fasting: 5 },
          dailyPace: 3,
          reconciledDates: ["1448-07-03"]
        },
        [RECENT_SEARCHES_KEY]: ["دعاء الجوشن", "دعاء الندبة", "زيارة آل ياسين", "دعاء العهد", "دعاء الصباح", "دعاء التوسل", "دعاء كميل"]
      }
    });
    applyBackupRestore(nonEmptyMergeBackup, "merge");
    rehydrateAppStateAfterImport();
    assert(state.qadaLedger.counts.subh === 5, `Merge must not double-count Qada (expected subh=5, got ${state.qadaLedger.counts.subh})`);
    assert(state.qadaLedger.recentLog.length >= 1 && state.qadaLedger.recentLog[state.qadaLedger.recentLog.length - 1].type === "backup_merge", "Merge must record pre-merge snapshot in recentLog");
    assert(state.recentSearches.length === 8, `Merged recent searches should deduplicate and cap at 8, got ${state.recentSearches.length}`);

    // 5. Standalone Qada JSON adaptation in Settings
    const standaloneJson = serializeQadaLedgerBackup({
      counts: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, ayat: 3, fasting: 7 },
      baselines: { subh: 15, dhuhr: 15, asr: 15, maghrib: 15, isha: 15, ayat: 3, fasting: 10 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    });
    const adapted = validateAndNormalizeBackupEnvelope(JSON.parse(standaloneJson));
    assert(adapted.isStandaloneQada === true, "Standalone Qada JSON must be detected");
    assert(adapted.counts.totalKeys === 1 && Boolean(adapted.data[QADA_LEDGER_KEY]), "Standalone Qada JSON must adapt to single-key mafatih_qada_ledger envelope");
    assert(adapted.counts.qadaRemainingTotal === 70, `Standalone Qada preview total should be 70, got ${adapted.counts.qadaRemainingTotal}`);

    // 6. Tracker standalone Qada import records undo snapshot
    loadQadaLedger();
    const beforeImportSubh = state.qadaLedger.counts.subh;
    const importRes = importQadaLedgerJson(standaloneJson);
    assert(importRes.ok === true, `importQadaLedgerJson should succeed: ${importRes.error || ""}`);
    assert(state.qadaLedger.counts.subh === 12, "importQadaLedgerJson should apply incoming subh=12");
    assert(state.qadaLedger.recentLog.length >= 1, "importQadaLedgerJson must record undo snapshot");
    const undone = undoQadaAction();
    assert(Boolean(undone), "undoQadaAction should revert importQadaLedgerJson");
    assert(state.qadaLedger.counts.subh === beforeImportSubh, `undoQadaAction should restore subh=${beforeImportSubh}, got ${state.qadaLedger.counts.subh}`);

    // 7. Static checks on assets/js/backup.js
    const backupSrc = readText("assets/js/backup.js");
    assert(!backupSrc.includes("tracker-tasbih.js"), "assets/js/backup.js must not import tracker-tasbih.js");
    const modalIdx = backupSrc.indexOf("function openBackupModal(");
    const modalSrc = modalIdx >= 0 ? backupSrc.slice(modalIdx) : backupSrc;
    assert(modalSrc.includes('for="backupImportFileInput"') && modalSrc.includes('ic("upload", "s16")'), "Import file picker button must use #ic-upload");
    assert(!modalSrc.includes("AES-GCM"), "Backup modal copy must not contain AES-GCM jargon");
    assert(!modalSrc.includes("AMLI1:..."), "Backup modal copy must not contain AMLI1:... jargon");
    assert(!modalSrc.includes("ملف JSON"), "Backup modal copy must not contain raw JSON jargon");
  } finally {
    if (prevLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLocalStorage;
    if (prevSessionStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = prevSessionStorage;
  }

  return {
    ok: errors.length === 0,
    name: "backup-unified",
    summary: "Unified v1 backup allowlist, normalization, Qada merge/replace, standalone Qada adapter, rollback undo, and modal polish verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateBackupUnified();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
