import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { withMockEnv, createMockStorage, createMockDocument, createMockIndexedDB } from "./lib/mocks.mjs";
import {
  state,
  coreHooks,
  QADA_LEDGER_KEY,
  WORSHIP_HISTORY_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  RECENT_SEARCHES_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  LEGACY_COORDS_KEY,
  LEGACY_COORDS_SOURCE_KEY,
  CALC_SETTINGS_KEY,
  hydrateSavedLocationState,
  createCachedIdbOpener,
  getQadaTotalCount
} from "../../assets/js/state.js";
import {
  TASBIH_STATE_KEY,
  readTasbihStateFromStorage,
  markTasbihDirtyFields,
  scheduleTasbihStateSave,
  loadTasbihState,
  getTasbihStageInfo,
  buildTasbihLaunchButtonsHtml
} from "../../assets/js/tasbih-state.js";
import { readCalcSettings, getIslamicDayKey } from "../../assets/js/core-app.js";
import {
  loadWorshipHistory,
  syncStationToWorshipHistory,
  setWorshipDayFastingStatus,
  setWorshipDayExcused,
  recordWorshipDhikr,
  getFastingDayRuling,
  flushPendingTasbihPersistence
} from "../../assets/js/worship-history.js";
import {
  BACKUP_ALLOWED_KEYS,
  BACKUP_FILE_MIME,
  BACKUP_SHARE_HEADER,
  QADA_BACKUP_SHARE_HEADER,
  BACKUP_ROLLBACK_SESSION_KEY,
  LINKED_BACKUP_UPDATED_AT_KEY,
  getBackupFilename,
  getQadaBackupFilename,
  buildBackupEnvelope,
  buildStandaloneQadaEnvelope,
  formatBackupShareText,
  formatQadaBackupShareText,
  extractPortableBackupCode,
  encodePortableBackupCode,
  decodePortableBackupCode,
  validateAndNormalizeBackupEnvelope,
  applyBackupRestore,
  rehydrateAppStateAfterImport,
  restorePreRestoreSnapshot,
  shareBackupText,
  shareQadaBackupText,
  readStoredBackupHandle,
  storeBackupHandle,
  clearStoredBackupHandle,
  syncLinkedBackupFileSilently,
  cancelLinkedBackupAutoSync
} from "../../assets/js/backup.js";
import {
  loadQadaLedger,
  importQadaLedgerJson,
  undoQadaAction
} from "../../assets/js/pages/tracker.js";

export async function validateBackupUnified() {
  const { errors, assert } = createAssert();

  const ls = createMockStorage();
  const ss = createMockStorage();

  await withMockEnv(
    {
      globals: {
        localStorage: ls,
        sessionStorage: ss
      }
    },
    async () => {

    // 1. Allowlist & export check
    assert(BACKUP_ALLOWED_KEYS.includes(QADA_LEDGER_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_qada_ledger");
    assert(BACKUP_ALLOWED_KEYS.includes(TIMER_FILTERS_STORAGE_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_timer_filters_v1");
    assert(BACKUP_ALLOWED_KEYS.includes(RECENT_SEARCHES_KEY), "BACKUP_ALLOWED_KEYS missing mafatih_recent_searches_v1");
    assert(!BACKUP_ALLOWED_KEYS.includes(BACKUP_ROLLBACK_SESSION_KEY), "Rollback session key must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes(LINKED_BACKUP_UPDATED_AT_KEY), "Linked backup updatedAt key must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes("mafatih_recent_reads"), "Obsolete mafatih_recent_reads must not be in BACKUP_ALLOWED_KEYS");
    assert(!BACKUP_ALLOWED_KEYS.includes("mafatih_daily_log"), "Obsolete mafatih_daily_log must not be in BACKUP_ALLOWED_KEYS");

    // Older backup envelopes containing obsolete mafatih_recent_reads / mafatih_daily_log import cleanly
    const legacyObsoleteValidated = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      exportedAt: "2026-12-13T12:00:00Z",
      data: {
        mafatih_recent_reads: [{ id: 10, updatedAt: 1700000000000 }],
        mafatih_daily_log: { "1448-07-01": { fajr: { done: 1, total: 1 } } },
        mafatih_theme: "dark"
      }
    });
    assert(legacyObsoleteValidated.data.mafatih_theme === "dark", "Valid keys must survive alongside obsolete keys");
    assert(!Object.hasOwn(legacyObsoleteValidated.data, "mafatih_recent_reads"), "Obsolete mafatih_recent_reads must be omitted during normalization");
    assert(!Object.hasOwn(legacyObsoleteValidated.data, "mafatih_daily_log"), "Obsolete mafatih_daily_log must be omitted during normalization");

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
    assert(!Object.hasOwn(exported.data, BACKUP_ROLLBACK_SESSION_KEY), "Rollback key leaked into export");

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

    // 3b. Rollback undo must flush and discard pending debounced worship-history and tasbih writes
    {
      const testDayKey = getIslamicDayKey();
      const fastingTargetStatus = getFastingDayRuling(testDayKey) === "prohibited" ? "not_fasted" : "fasted";
      const seededHistory = {
        [testDayKey]: {
          stations: { subh: { done: true, steps: ["subh"] } },
          dhikrTotal: 0,
          tasbihSessions: 0,
          fasting: "",
          excused: false
        }
      };
      const seededTasbih = {
        presetId: "zahra",
        stage: 1,
        count: 12,
        completed: false,
        customTarget: 33,
        haptic: true,
        sound: false,
        fullAreaTap: false,
        presetProgress: { zahra: { stage: 1, count: 12, completed: false } },
        customPresets: []
      };

      ls.setItem(WORSHIP_HISTORY_KEY, JSON.stringify(seededHistory));
      ls.setItem(TASBIH_STATE_KEY, JSON.stringify(seededTasbih));
      loadWorshipHistory();
      loadTasbihState();

      const preRestoreHistoryRaw = ls.getItem(WORSHIP_HISTORY_KEY);
      const preRestoreTasbihRaw = ls.getItem(TASBIH_STATE_KEY);

      const pendingTimers = new Map();
      let nextTimerId = 1;
      const mockSetTimeout = (fn, ms) => {
        const id = nextTimerId++;
        pendingTimers.set(id, { fn, ms });
        return id;
      };
      const mockClearTimeout = id => {
        pendingTimers.delete(id);
      };

      withMockEnv(
        {
          globals: {
            setTimeout: mockSetTimeout,
            clearTimeout: mockClearTimeout
          },
          coreHooks: {
            scheduleNextSunsetRollover: () => {}
          },
          lazyHooks: {
            scheduleLinkedBackupAutoSync: () => {}
          }
        },
        () => {
          applyBackupRestore(minimalBackup, "replace");
          rehydrateAppStateAfterImport();

          // Queue debounced post-restore mutations across all worship-history queues and tasbih state
          syncStationToWorshipHistory(testDayKey, "dhuhr", { done: true, steps: ["dhuhr"] });
          setWorshipDayFastingStatus(testDayKey, fastingTargetStatus);
          setWorshipDayExcused(testDayKey, true);
          recordWorshipDhikr(5, false);
          state.tasbih.presetId = "salawat";
          state.tasbih.stage = 0;
          state.tasbih.count = 27;
          markTasbihDirtyFields("presetId", "stage", "count");
          scheduleTasbihStateSave();

          assert(pendingTimers.size >= 2, `Expected pending debounce timers for worship-history and tasbih before rollback, got ${pendingTimers.size}`);

          const rollbackWithPending = restorePreRestoreSnapshot();
          assert(rollbackWithPending === true, "restorePreRestoreSnapshot with pending debounced writes should return true");
          assert(pendingTimers.size === 0, `Rollback must clear all pending debounce timers, still active: ${pendingTimers.size}`);

          const restoredHistoryRaw = ls.getItem(WORSHIP_HISTORY_KEY);
          const restoredTasbihRaw = ls.getItem(TASBIH_STATE_KEY);
          assert(restoredHistoryRaw === preRestoreHistoryRaw, `Rollback localStorage worshipHistory must match pre-restore snapshot (got ${restoredHistoryRaw})`);
          assert(restoredTasbihRaw === preRestoreTasbihRaw, `Rollback localStorage tasbihState must match pre-restore snapshot (got ${restoredTasbihRaw})`);

          const restoredDay = state.worshipHistory?.[testDayKey];
          assert(restoredDay?.stations?.subh?.done === true, "Rollback state.worshipHistory must preserve pre-restore subh completion");
          assert(!restoredDay?.stations?.dhuhr, "Rollback state.worshipHistory must not replay post-restore dhuhr edit");
          assert((restoredDay?.fasting || "") === "", `Rollback state.worshipHistory must not replay post-restore fasting edit (got "${restoredDay?.fasting}")`);
          assert(restoredDay?.excused !== true, "Rollback state.worshipHistory must not replay post-restore excused edit");
          assert((Number(restoredDay?.dhikrTotal) || 0) === 0, `Rollback state.worshipHistory must not replay post-restore dhikr edit (got ${restoredDay?.dhikrTotal})`);
          assert(state.tasbih?.presetId === "zahra" && state.tasbih?.stage === 1 && state.tasbih?.count === 12,
            `Rollback state.tasbih must match pre-restore snapshot (got ${state.tasbih?.presetId}/${state.tasbih?.stage}/${state.tasbih?.count})`);

          // Missing snapshot must return false without flushing pending debounced mutations
          syncStationToWorshipHistory(testDayKey, "asr", { done: true, steps: ["asr"] });
          assert(pendingTimers.size === 1, "Expected pending worship-history timer before missing-snapshot rollback");
          assert(restorePreRestoreSnapshot() === false, "restorePreRestoreSnapshot with no snapshot must return false");
          assert(pendingTimers.size === 1, "Missing-snapshot rollback must not flush pending debounce timer");
          assert(!JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}")?.[testDayKey]?.stations?.asr, "Missing-snapshot rollback must not flush queued edits to localStorage");
          flushPendingTasbihPersistence();

          // Fallback when coreHooks.flushPendingTasbihPersistence is unavailable still flushes tasbih timers
          ls.setItem(WORSHIP_HISTORY_KEY, preRestoreHistoryRaw);
          ls.setItem(TASBIH_STATE_KEY, preRestoreTasbihRaw);
          loadWorshipHistory();
          loadTasbihState();
          withMockEnv(
            { coreHooks: { flushPendingTasbihPersistence: undefined } },
            () => {
              applyBackupRestore(minimalBackup, "replace");
              rehydrateAppStateAfterImport();
              state.tasbih.presetId = "salawat";
              state.tasbih.count = 19;
              markTasbihDirtyFields("presetId", "count");
              scheduleTasbihStateSave();
              assert(pendingTimers.size === 1, "Expected pending tasbih timer before fallback rollback");
              assert(restorePreRestoreSnapshot() === true, "Fallback rollback without flushPendingTasbihPersistence should return true");
              assert(pendingTimers.size === 0, "Fallback rollback must still clear pending tasbih timer via flushTasbihStateSave");
              assert(ls.getItem(TASBIH_STATE_KEY) === preRestoreTasbihRaw && state.tasbih?.presetId === "zahra" && state.tasbih?.count === 12,
                "Fallback rollback must restore exact pre-restore tasbih state");
            }
          );
        }
      );

      // Clean up seeded worship/tasbih keys so downstream assertions start from original state
      ls.removeItem(WORSHIP_HISTORY_KEY);
      ls.removeItem(TASBIH_STATE_KEY);
      loadWorshipHistory();
      loadTasbihState();
    }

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

    // 4b. Location & calculation settings merge reconciliation, rollback, and post-import invalidations
    const existingUnifiedLocCalc = {
      version: 1,
      lat: 33.3152,
      lng: 44.3661,
      cityAr: "بغداد",
      countryAr: "العراق",
      tz: "Asia/Baghdad",
      source: "catalog",
      onlineGeocodingEnabled: false,
      method: "Tehran",
      customAngles: { fajr: 17.7, maghrib: 4.5, isha: 14 },
      highLatitudeRule: "recommended",
      madhab: "Shafi",
      adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 }
    };
    ls.setItem(LOCATION_SETTINGS_KEY, JSON.stringify(existingUnifiedLocCalc));
    ls.setItem(LOCATION_STORAGE_KEY, JSON.stringify({
      lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog"
    }));
    ls.setItem(CALC_SETTINGS_KEY, JSON.stringify({
      version: 1,
      method: "Tehran",
      customAngles: { fajr: 17.7, maghrib: 4.5, isha: 14 },
      highLatitudeRule: "recommended",
      madhab: "Shafi",
      adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 }
    }));

    // 4b-i. Legacy location + calc merge over existing unified record (including unbounded adjustments)
    const legacyLocCalcBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [LOCATION_STORAGE_KEY]: {
          lat: 51.5074,
          lng: -0.1278,
          cityAr: "لندن",
          countryAr: "المملكة المتحدة",
          tz: "Europe/London",
          source: "catalog"
        },
        [CALC_SETTINGS_KEY]: {
          method: "Jafari",
          highLatitudeRule: "TwilightAngle",
          madhab: "Shafi",
          adjustments: { fajr: 45, maghrib: -120 }
        }
      }
    });
    applyBackupRestore(legacyLocCalcBackup, "merge");
    rehydrateAppStateAfterImport();
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London",
      `Legacy-over-unified merge must update active location to London/Europe/London, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Jafari" && state.calcSettings.highLatitudeRule === "TwilightAngle",
      `Legacy-over-unified merge must update calcSettings to Jafari/TwilightAngle, got ${state.calcSettings.method}/${state.calcSettings.highLatitudeRule}`);
    assert(state.calcSettings.adjustments.fajr === 45 && state.calcSettings.adjustments.maghrib === -120,
      `Legacy-over-unified merge must preserve unbounded minute adjustments (got fajr=${state.calcSettings.adjustments.fajr}, maghrib=${state.calcSettings.adjustments.maghrib})`);
    assert(state.onlineGeocodingEnabled === false,
      "Legacy-over-unified merge must preserve existing onlineGeocodingEnabled=false");
    const syncedUnifiedAfterLegacy = JSON.parse(ls.getItem(LOCATION_SETTINGS_KEY) || "null");
    const syncedLegacyLocAfterLegacy = JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "null");
    const syncedLegacyCalcAfterLegacy = JSON.parse(ls.getItem(CALC_SETTINGS_KEY) || "null");
    assert(syncedUnifiedAfterLegacy?.cityAr === "لندن" && syncedUnifiedAfterLegacy?.tz === "Europe/London" && syncedUnifiedAfterLegacy?.method === "Jafari" && syncedUnifiedAfterLegacy?.onlineGeocodingEnabled === false,
      "Legacy-over-unified merge must reconcile and write mafatih_location_settings");
    assert(syncedLegacyLocAfterLegacy?.cityAr === "لندن" && syncedLegacyLocAfterLegacy?.tz === "Europe/London",
      "Legacy-over-unified merge must keep mafatih_location synchronized");
    assert(syncedLegacyCalcAfterLegacy?.method === "Jafari" && syncedLegacyCalcAfterLegacy?.adjustments?.fajr === 45,
      "Legacy-over-unified merge must keep mafatih_calc_settings synchronized");
    // Simulated reload
    hydrateSavedLocationState();
    const reloadedCalc = readCalcSettings();
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London" && reloadedCalc.method === "Jafari" && reloadedCalc.adjustments.maghrib === -120,
      "Reconciled location and calc settings must persist after simulated reload");

    // 4b-ii. Rollback restores exact pre-restore unified and legacy keys
    const locRollbackOk = restorePreRestoreSnapshot();
    assert(locRollbackOk === true, "restorePreRestoreSnapshot after location/calc merge should return true");
    assert(state.location.cityAr === "بغداد" && state.location.tz === "Asia/Baghdad",
      `Rollback must restore Baghdad/Asia/Baghdad, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Tehran",
      `Rollback must restore calc method Tehran, got ${state.calcSettings.method}`);
    assert(JSON.parse(ls.getItem(LOCATION_SETTINGS_KEY) || "{}").cityAr === "بغداد" &&
      JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "{}").cityAr === "بغداد" &&
      JSON.parse(ls.getItem(CALC_SETTINGS_KEY) || "{}").method === "Tehran",
      "Rollback must restore mafatih_location_settings, mafatih_location, and mafatih_calc_settings");

    // 4b-iii. Partial unified merge preserves untouched sibling location and calc fields
    const partialUnifiedBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [LOCATION_SETTINGS_KEY]: {
          version: 1,
          onlineGeocodingEnabled: true
        }
      }
    });
    applyBackupRestore(partialUnifiedBackup, "merge");
    rehydrateAppStateAfterImport();
    assert(state.onlineGeocodingEnabled === true,
      "Partial unified merge must update onlineGeocodingEnabled=true");
    assert(state.location.cityAr === "بغداد" && state.location.tz === "Asia/Baghdad",
      `Partial unified merge must preserve existing location Baghdad, got ${state.location.cityAr}/${state.location.tz}`);
    assert(state.calcSettings.method === "Tehran",
      `Partial unified merge must preserve existing calc method Tehran, got ${state.calcSettings.method}`);
    const unifiedAfterPartial = JSON.parse(ls.getItem(LOCATION_SETTINGS_KEY) || "{}");
    assert(unifiedAfterPartial.cityAr === "بغداد" && unifiedAfterPartial.method === "Tehran" && unifiedAfterPartial.onlineGeocodingEnabled === true,
      "Partial unified merge must keep sibling location and calc fields in mafatih_location_settings");

    // 4b-iv. Incoming unified fields take precedence over incoming legacy keys for same field group while omitted group falls back to incoming legacy
    const mixedUnifiedLegacyBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [LOCATION_SETTINGS_KEY]: {
          version: 1,
          method: "Karachi"
        },
        [LOCATION_STORAGE_KEY]: {
          lat: 51.5074,
          lng: -0.1278,
          cityAr: "لندن",
          countryAr: "المملكة المتحدة",
          tz: "Europe/London",
          source: "catalog"
        },
        [CALC_SETTINGS_KEY]: {
          method: "Jafari"
        }
      }
    });
    applyBackupRestore(mixedUnifiedLegacyBackup, "merge");
    rehydrateAppStateAfterImport();
    assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London",
      "Omitted location in incoming unified record must fall back to incoming legacy mafatih_location");
    assert(state.calcSettings.method === "Karachi",
      `Incoming unified method must take precedence over incoming legacy mafatih_calc_settings (got ${state.calcSettings.method})`);

    // 4b-iva. Replace-mode restore of unified-only backup mirrors LOCATION_SETTINGS_KEY, LOCATION_STORAGE_KEY, and CALC_SETTINGS_KEY
    const unifiedOnlyReplaceBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: {
        [LOCATION_SETTINGS_KEY]: {
          version: 1,
          lat: 31.9996,
          lng: 44.3148,
          cityAr: "النجف",
          countryAr: "العراق",
          tz: "Asia/Baghdad",
          source: "catalog",
          onlineGeocodingEnabled: false,
          method: "Tehran",
          highLatitudeRule: "recommended",
          madhab: "Shafi",
          adjustments: { fajr: 12, maghrib: -5 }
        }
      }
    });
    applyBackupRestore(unifiedOnlyReplaceBackup, "replace");
    rehydrateAppStateAfterImport();
    const repUnified = JSON.parse(ls.getItem(LOCATION_SETTINGS_KEY) || "null");
    const repLegacyLoc = JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "null");
    const repLegacyCalc = JSON.parse(ls.getItem(CALC_SETTINGS_KEY) || "null");
    assert(repUnified?.cityAr === "النجف" && repUnified?.method === "Tehran" && repUnified?.onlineGeocodingEnabled === false,
      "Replace-mode unified-only restore must write normalized mafatih_location_settings");
    assert(repLegacyLoc?.cityAr === "النجف" && repLegacyLoc?.tz === "Asia/Baghdad",
      "Replace-mode unified-only restore must mirror mafatih_location");
    assert(repLegacyCalc?.method === "Tehran" && repLegacyCalc?.adjustments?.fajr === 12 && repLegacyCalc?.adjustments?.maghrib === -5,
      "Replace-mode unified-only restore must mirror mafatih_calc_settings");
    assert(state.location.cityAr === "النجف" && state.calcSettings.method === "Tehran",
      `Replace-mode unified-only restore must rehydrate active location/calcSettings (got ${state.location?.cityAr}/${state.calcSettings?.method})`);

    // Replace-mode restore omitting all LOCATION_CALC_GROUP_KEYS leaves all three keys + legacy coord keys cleared (null)
    const seededLegacyCoords = JSON.stringify({ lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" });
    ls.setItem(LEGACY_COORDS_KEY, seededLegacyCoords);
    ls.setItem(LEGACY_COORDS_SOURCE_KEY, "manual");
    const noLocCalcReplaceBackup = validateAndNormalizeBackupEnvelope({
      app: "amli",
      schemaVersion: 1,
      data: { mafatih_theme: "dark" }
    });
    applyBackupRestore(noLocCalcReplaceBackup, "replace");
    rehydrateAppStateAfterImport();
    assert(
      ls.getItem(LOCATION_SETTINGS_KEY) === null &&
      ls.getItem(LOCATION_STORAGE_KEY) === null &&
      ls.getItem(CALC_SETTINGS_KEY) === null &&
      ls.getItem(LEGACY_COORDS_KEY) === null &&
      ls.getItem(LEGACY_COORDS_SOURCE_KEY) === null,
      "Replace-mode restore omitting location/calc keys must leave primary and legacy coordinate keys cleared (null)"
    );
    assert(
      state.coords === null && state.locationStatus === "failed",
      `Replace-mode restore without location must leave coords=null and locationStatus='failed' (got coords=${JSON.stringify(state.coords)}, status=${state.locationStatus})`
    );
    // Restore previous Najaf/Tehran state + legacy coords via rollback
    assert(restorePreRestoreSnapshot() === true, "Rollback after omitted-group replace restore must succeed");
    assert(JSON.parse(ls.getItem(CALC_SETTINGS_KEY) || "null")?.method === "Tehran", "Rollback must restore mirrored mafatih_calc_settings");
    assert(
      ls.getItem(LEGACY_COORDS_KEY) === seededLegacyCoords && ls.getItem(LEGACY_COORDS_SOURCE_KEY) === "manual",
      "Rollback must restore pre-restore LEGACY_COORDS_KEY and LEGACY_COORDS_SOURCE_KEY"
    );
    assert(state.locationStatus === "resolved", `Rollback of valid location must preserve locationStatus='resolved' (got ${state.locationStatus})`);

    // Standalone Qada replace restore must preserve legacy coordinate keys
    const standaloneQadaReplace = validateAndNormalizeBackupEnvelope({
      version: 1,
      exportedAt: new Date().toISOString(),
      counts: { subh: 2, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 2, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    });
    applyBackupRestore(standaloneQadaReplace, "replace");
    assert(
      ls.getItem(LEGACY_COORDS_KEY) === seededLegacyCoords && ls.getItem(LEGACY_COORDS_SOURCE_KEY) === "manual",
      "Standalone Qada replace restore must preserve LEGACY_COORDS_KEY and LEGACY_COORDS_SOURCE_KEY"
    );
    assert(restorePreRestoreSnapshot() === true, "Rollback after standalone Qada replace restore must succeed");

    // Legacy "default" location replace restore must set locationStatus="failed", clear dataset.locResolving, and remove data-sk
    {
      const { doc: locDoc, docEl: locDocEl, byId: locById } = createMockDocument({
        page: "settings",
        elements: ["settingsLocationSummary", "settingsCalcMethodSummary"]
      });
      const summaryEl = locById.get("settingsLocationSummary");
      locDocEl.dataset.locResolving = "1";
      summaryEl.setAttribute("data-sk", "");
      withMockEnv(
        {
          globals: { document: locDoc },
          stateKeys: ["location", "coords", "locationStatus"]
        },
        () => {
          const legacyDefaultBackup = validateAndNormalizeBackupEnvelope({
            app: "amli",
            schemaVersion: 1,
            data: {
              mafatih_theme: "dark",
              [LOCATION_STORAGE_KEY]: { lat: 31.8359, lng: 47.1448, cityAr: "العمارة", countryAr: "العراق", tz: "Asia/Baghdad", source: "default" }
            }
          });
          applyBackupRestore(legacyDefaultBackup, "replace");
          rehydrateAppStateAfterImport();
          assert(state.coords === null, "Legacy 'default' replace restore must not resurrect coordinates");
          assert(state.locationStatus === "failed", `Legacy 'default' replace restore must set locationStatus='failed' (got ${state.locationStatus})`);
          assert(locDocEl.dataset.locResolving === undefined, `Legacy 'default' replace restore must clear dataset.locResolving (got ${locDocEl.dataset.locResolving})`);
          assert(!summaryEl.hasAttribute("data-sk"), "Legacy 'default' replace restore must remove data-sk from #settingsLocationSummary");
          assert(restorePreRestoreSnapshot() === true, "Rollback after legacy default replace restore must succeed");
        }
      );
    }

    // 4b-v. Post-import rehydration invalidations: caches, sunset rollover, tracker date, dirty tabs, open monthly timetable modal
    let invalidateWorshipCalls = 0;
    let dayMatchClearCalls = 0;
    let clearMonthlyCacheCalls = 0;
    let sunsetRolloverCalls = 0;
    let monthlyRenderCalls = 0;
    const origDayMatchClear = coreHooks.dayMatchCache.clear.bind(coreHooks.dayMatchCache);
    withMockEnv(
      {
        stateKeys: ["activeTab", "activeModal", "trackerSelectedDateKey", "dirtyTabs"],
        coreHooks: {
          invalidateWorshipCache: () => { invalidateWorshipCalls += 1; },
          dayMatchCache: {
            clear: () => {
              dayMatchClearCalls += 1;
              origDayMatchClear();
            }
          },
          scheduleNextSunsetRollover: () => { sunsetRolloverCalls += 1; }
        },
        lazyHooks: {
          clearMonthlyTimetableCache: () => { clearMonthlyCacheCalls += 1; },
          renderMonthlyTimetableBody: () => { monthlyRenderCalls += 1; }
        }
      },
      () => {
        state.activeTab = "settings";
        state.trackerSelectedDateKey = "1448-07-01";
        state.dirtyTabs.tracker = false;
        state.dirtyTabs.library = false;
        state.dirtyTabs.calendar = false;
        state.activeModal = { isMonthlyTimetable: true };

        rehydrateAppStateAfterImport();

        assert(invalidateWorshipCalls >= 1, `rehydrateAppStateAfterImport must invoke coreHooks.invalidateWorshipCache (got ${invalidateWorshipCalls})`);
        assert(dayMatchClearCalls >= 1, `rehydrateAppStateAfterImport must invoke coreHooks.dayMatchCache.clear (got ${dayMatchClearCalls})`);
        assert(clearMonthlyCacheCalls >= 1, `rehydrateAppStateAfterImport must invoke lazyHooks.clearMonthlyTimetableCache (got ${clearMonthlyCacheCalls})`);
        assert(sunsetRolloverCalls >= 1, `rehydrateAppStateAfterImport must invoke coreHooks.scheduleNextSunsetRollover (got ${sunsetRolloverCalls})`);
        assert(monthlyRenderCalls >= 1, `rehydrateAppStateAfterImport must refresh open monthly timetable modal (got ${monthlyRenderCalls})`);
        assert(state.trackerSelectedDateKey === null, `rehydrateAppStateAfterImport must reset state.trackerSelectedDateKey to null (got ${state.trackerSelectedDateKey})`);
        assert(state.dirtyTabs.tracker === true && state.dirtyTabs.library === true && state.dirtyTabs.calendar === true,
          `rehydrateAppStateAfterImport must mark inactive dirtyTabs (got ${JSON.stringify(state.dirtyTabs)})`);
      }
    );

    // 5. Standalone Qada JSON adaptation in Settings
    const standaloneJson = JSON.stringify({
      version: 1,
      exportedAt: new Date().toISOString(),
      counts: { subh: 12, dhuhr: 12, asr: 12, maghrib: 12, isha: 12, ayat: 3, fasting: 7 },
      baselines: { subh: 15, dhuhr: 15, asr: 15, maghrib: 15, isha: 15, ayat: 3, fasting: 10 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }, null, 2);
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

    // 7. Encrypted backup v2 (600,000 PBKDF2 + AES-GCM AAD) & v1 backward-compatibility tests
    const cryptoApi = globalThis.crypto;
    if (cryptoApi && cryptoApi.subtle) {
      const b64uDecode = s => {
        const norm = s.replace(/-/g, "+").replace(/_/g, "/");
        const pad = norm.length % 4 ? "=".repeat(4 - (norm.length % 4)) : "";
        return Uint8Array.from(Buffer.from(norm + pad, "base64"));
      };
      const b64uEncode = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");

      const testEnv = {
        app: "amli",
        schemaVersion: 1,
        data: { mafatih_hijri_offset: -1 }
      };
      const encPass = "amli-v2-strong-passphrase";
      const encodedV2 = await encodePortableBackupCode(testEnv, encPass);
      assert(encodedV2.encrypted === true && encodedV2.code.startsWith("AMLI1:ENC:"), "encodePortableBackupCode must emit AMLI1:ENC: code");
      const packedV2 = b64uDecode(encodedV2.code.slice("AMLI1:ENC:".length));
      assert(packedV2[0] === 2, `Newly encrypted backup must use envelope version 2 (got ${packedV2[0]})`);

      // v2 round-trip
      const decodedV2 = await decodePortableBackupCode(encodedV2.code, encPass);
      assert(decodedV2.needsPassphrase === false && decodedV2.envelope?.data?.mafatih_hijri_offset === -1, "v2 encrypted backup round-trip must succeed");

      // 100k-iteration decryption must fail on v2 ciphertext
      let decryptedWith100k = false;
      try {
        const km = await cryptoApi.subtle.importKey("raw", new TextEncoder().encode(encPass), "PBKDF2", false, ["deriveKey"]);
        const key100k = await cryptoApi.subtle.deriveKey(
          { name: "PBKDF2", salt: packedV2.subarray(2, 18), iterations: 100000, hash: "SHA-256" },
          km,
          { name: "AES-GCM", length: 256 },
          false,
          ["decrypt"]
        );
        await cryptoApi.subtle.decrypt(
          { name: "AES-GCM", iv: packedV2.subarray(18, 30), additionalData: packedV2.subarray(0, 18) },
          key100k,
          packedV2.subarray(30)
        );
        decryptedWith100k = true;
      } catch {
        decryptedWith100k = false;
      }
      assert(decryptedWith100k === false, "100,000-iteration PBKDF2 key must NOT decrypt v2 backup ciphertext");

      // Tampered v2 header checks (reserved flag bit, compression flag bit, version downgrade, salt flip, truncation)
      const tamperCases = [
        ["reserved flag bit", b => { b[1] ^= 0x80; return b; }],
        ["compression flag bit", b => { b[1] ^= 0x01; return b; }],
        ["version downgrade to 1", b => { b[0] = 1; return b; }],
        ["unsupported version 99", b => { b[0] = 99; return b; }],
        ["salt byte flip", b => { b[2] ^= 0x01; return b; }],
        ["truncated payload", b => b.slice(0, 32)]
      ];
      for (const [label, mutate] of tamperCases) {
        const mutated = mutate(new Uint8Array(packedV2));
        let failed = false;
        try {
          await decodePortableBackupCode("AMLI1:ENC:" + b64uEncode(mutated), encPass);
        } catch {
          failed = true;
        }
        assert(failed === true, `Tampered v2 backup (${label}) must be rejected`);
      }

      // v1 backward-compatible decryption (100,000 iterations, no AAD)
      const v1PlainBytes = new TextEncoder().encode(JSON.stringify(testEnv));
      const v1Salt = cryptoApi.getRandomValues(new Uint8Array(16));
      const v1Iv = cryptoApi.getRandomValues(new Uint8Array(12));
      const v1Km = await cryptoApi.subtle.importKey("raw", new TextEncoder().encode(encPass), "PBKDF2", false, ["deriveKey"]);
      const v1Key = await cryptoApi.subtle.deriveKey(
        { name: "PBKDF2", salt: v1Salt, iterations: 100000, hash: "SHA-256" },
        v1Km,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"]
      );
      const v1Ct = new Uint8Array(await cryptoApi.subtle.encrypt({ name: "AES-GCM", iv: v1Iv }, v1Key, v1PlainBytes));
      const packedV1 = new Uint8Array(2 + 16 + 12 + v1Ct.length);
      packedV1[0] = 1;
      packedV1[1] = 0; // uncompressed
      packedV1.set(v1Salt, 2);
      packedV1.set(v1Iv, 18);
      packedV1.set(v1Ct, 30);
      const decodedV1 = await decodePortableBackupCode("AMLI1:ENC:" + b64uEncode(packedV1), encPass);
      assert(decodedV1.needsPassphrase === false && decodedV1.envelope?.data?.mafatih_hijri_offset === -1, "Legacy v1 encrypted backup must remain decryptable");
    }

    // 8. Prototype-key lookup guard regression tests (TASBIH_PRESETS, STATION_TASBIH_PRESETS, ADHAN_STATION_LABELS)
    for (const protoKey of ["toString", "constructor", "__proto__"]) {
      const protoEnv = {
        app: "amli",
        schemaVersion: 1,
        data: {
          mafatih_tasbih_state: { presetId: protoKey, stage: 0, count: 7, customTarget: 99, haptic: false }
        }
      };
      const validatedProto = validateAndNormalizeBackupEnvelope(protoEnv);
      assert(
        validatedProto.data.mafatih_tasbih_state.presetId === "custom",
        `Backup normalization must map prototype presetId "${protoKey}" to "custom", got "${validatedProto.data.mafatih_tasbih_state.presetId}"`
      );
      applyBackupRestore(validatedProto, "replace");
      const readBack = readTasbihStateFromStorage();
      assert(readBack !== null && readBack.presetId === "custom" && readBack.count === 7, `readTasbihStateFromStorage must preserve sanitized state for "${protoKey}"`);
      loadTasbihState();
      assert(state.tasbih.presetId === "custom" && state.tasbih.count === 7, `loadTasbihState must rehydrate sanitized state for "${protoKey}"`);
      const stageInfo = getTasbihStageInfo({ presetId: protoKey, stage: 0, count: 0 });
      assert(stageInfo && stageInfo.preset && stageInfo.preset.id === "custom", `getTasbihStageInfo must fall back to "custom" for "${protoKey}"`);
      assert(buildTasbihLaunchButtonsHtml(protoKey) === "", `buildTasbihLaunchButtonsHtml must return "" for prototype stationId "${protoKey}"`);
    }
    const adhanAudioSrc = readText("assets/js/adhan-audio.js");
    assert(
      adhanAudioSrc.includes("Object.hasOwn(ADHAN_STATION_LABELS"),
      "assets/js/adhan-audio.js must guard ADHAN_STATION_LABELS lookup with Object.hasOwn"
    );

    // 9. v199 regression tests: strict .amli MIME & filenames, mandatory Qada in full backup, standalone Qada .amli export/import, descriptive Arabic share text, and linked file auto-sync
    const amliFilename = getBackupFilename(new Date("2026-12-16T12:00:00Z"));
    assert(amliFilename === "amli-backup-2026-12-16.amli", `Expected amli-backup-2026-12-16.amli, got ${amliFilename}`);
    const qadaFilename = getQadaBackupFilename(new Date("2026-12-16T12:00:00Z"));
    assert(qadaFilename === "amli-qada-2026-12-16.amli", `Expected amli-qada-2026-12-16.amli, got ${qadaFilename}`);
    assert(BACKUP_FILE_MIME === "application/x-amli" && !BACKUP_FILE_MIME.includes("text/plain"), `Expected non-text/plain MIME application/x-amli, got ${BACKUP_FILE_MIME}`);

    // 9a. Full backup ALWAYS includes Qada (mandatory) and round-trips without password
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem("mafatih_theme", "dark");
    const envWithQada = buildBackupEnvelope(new Date("2026-12-16T12:00:00Z"));
    assert(Boolean(envWithQada.data[QADA_LEDGER_KEY]), "buildBackupEnvelope() must always include Qada ledger");
    const plainEncoded = await encodePortableBackupCode(envWithQada, "");
    assert(plainEncoded.encrypted === false && (plainEncoded.code.startsWith("AMLI1:GZ:") || plainEncoded.code.startsWith("AMLI1:RAW:")), "Unencrypted .amli backup must emit AMLI1:GZ: or AMLI1:RAW:");
    const plainDecoded = await decodePortableBackupCode(plainEncoded.code, "");
    assert(plainDecoded.needsPassphrase === false && plainDecoded.envelope?.data?.[QADA_LEDGER_KEY]?.counts?.subh === 10, "Unencrypted .amli backup must decode cleanly without password");

    // 9b. Standalone Qada .amli export & import (unencrypted and encrypted), and replace mode preserves non-Qada data
    const standaloneQadaEnv = buildStandaloneQadaEnvelope(new Date("2026-12-16T12:00:00Z"));
    assert(standaloneQadaEnv.version === 1 && standaloneQadaEnv.counts.subh === 10, "buildStandaloneQadaEnvelope must produce standalone Qada payload");
    const qadaEncodedPlain = await encodePortableBackupCode(standaloneQadaEnv, "");
    const qadaDecodedPlain = await decodePortableBackupCode(qadaEncodedPlain.code, "");
    const qadaValidated = validateAndNormalizeBackupEnvelope(qadaDecodedPlain.envelope);
    assert(qadaValidated.isStandaloneQada === true && qadaValidated.counts.totalKeys === 1 && qadaValidated.counts.qadaRemainingTotal === 36, "Standalone Qada .amli must validate as isStandaloneQada with total 36");
    ls.setItem("mafatih_theme", "dark");
    applyBackupRestore(qadaValidated, "replace");
    assert(ls.getItem("mafatih_theme") === "dark", "Standalone Qada replace restore must preserve non-Qada settings");
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const qadaEncodedEnc = await encodePortableBackupCode(standaloneQadaEnv, "qada-secret");
      assert(qadaEncodedEnc.encrypted === true && qadaEncodedEnc.code.startsWith("AMLI1:ENC:"), "Encrypted standalone Qada .amli must emit AMLI1:ENC:");
      const qadaDecodedEnc = await decodePortableBackupCode(qadaEncodedEnc.code, "qada-secret");
      const qadaValidatedEnc = validateAndNormalizeBackupEnvelope(qadaDecodedEnc.envelope);
      assert(qadaValidatedEnc.isStandaloneQada === true && qadaValidatedEnc.counts.qadaRemainingTotal === 36, "Encrypted standalone Qada .amli must decrypt and validate cleanly");
    }

    // 9c. shareBackupText shares descriptive Arabic text + AMLI1 code and decodePortableBackupCode extracts it cleanly
    const sharedPayloads = [];
    await withMockEnv(
      {
        globals: {
          navigator: {
            share: async payload => {
              sharedPayloads.push(payload);
            }
          }
        }
      },
      async () => {
        const shareRes = await shareBackupText(envWithQada);
        assert(shareRes.method === "share", `Expected shareBackupText method 'share', got ${shareRes.method}`);
        assert(sharedPayloads.length === 1, "shareBackupText must invoke navigator.share once");
        assert(
          typeof sharedPayloads[0].text === "string" &&
          sharedPayloads[0].text.includes(BACKUP_SHARE_HEADER) &&
          sharedPayloads[0].text.includes("AMLI1:") &&
          !sharedPayloads[0].text.startsWith("AMLI1:"),
          "shareBackupText must include descriptive Arabic header before AMLI1 code"
        );
        assert(!Object.hasOwn(sharedPayloads[0], "files"), "shareBackupText must share text rather than files");
        const decodedFromShared = await decodePortableBackupCode(sharedPayloads[0].text, "");
        assert(decodedFromShared.needsPassphrase === false && decodedFromShared.envelope?.data?.[QADA_LEDGER_KEY]?.counts?.subh === 10, "decodePortableBackupCode must extract and decode AMLI1 code from full shared Arabic message");
      }
    );
    const copiedTexts = [];
    await withMockEnv(
      {
        globals: {
          navigator: {
            clipboard: {
              writeText: async text => {
                copiedTexts.push(text);
              }
            }
          }
        }
      },
      async () => {
        const copyRes = await shareBackupText(envWithQada);
        assert(copyRes.method === "copy", `Expected shareBackupText fallback method 'copy', got ${copyRes.method}`);
        assert(copiedTexts.length === 1 && copiedTexts[0].includes(BACKUP_SHARE_HEADER) && copiedTexts[0].includes("AMLI1:"), "shareBackupText fallback must copy descriptive Arabic header + AMLI1 code");
      }
    );
    if (globalThis.crypto && globalThis.crypto.subtle) {
      const encCode = await encodePortableBackupCode(envWithQada, "share-pass");
      const wrappedEnc = `${formatBackupShareText(encCode.code)}\n\nحفظ آمن`;
      assert(extractPortableBackupCode(wrappedEnc) === encCode.code, "extractPortableBackupCode must extract AMLI1:ENC token with Arabic text before and after");
      const decWrappedEnc = await decodePortableBackupCode(wrappedEnc, "share-pass");
      assert(decWrappedEnc.needsPassphrase === false && decWrappedEnc.envelope?.data?.mafatih_theme === "dark", "decodePortableBackupCode must decrypt AMLI1:ENC embedded in Arabic text");
    }

    // 9c-2. shareQadaBackupText shares descriptive Arabic Qada header + standalone Qada AMLI1 code with clipboard fallback and clean paste round-trip
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify(sampleQada));
    ls.setItem("mafatih_theme", "dark");
    const qadaSharedPayloads = [];
    await withMockEnv(
      {
        globals: {
          navigator: {
            share: async payload => {
              qadaSharedPayloads.push(payload);
            }
          }
        }
      },
      async () => {
        const qadaShareRes = await shareQadaBackupText(new Date("2026-12-16T12:15:00Z"));
        assert(qadaShareRes.method === "share", `Expected shareQadaBackupText method 'share', got ${qadaShareRes.method}`);
        assert(qadaSharedPayloads.length === 1, "shareQadaBackupText must invoke navigator.share once");
        assert(
          typeof qadaSharedPayloads[0].text === "string" &&
          qadaSharedPayloads[0].text.includes(QADA_BACKUP_SHARE_HEADER) &&
          qadaSharedPayloads[0].text.includes("سجل القضاء") &&
          qadaSharedPayloads[0].text.includes("AMLI1:") &&
          !qadaSharedPayloads[0].text.startsWith("AMLI1:"),
          "shareQadaBackupText must include descriptive Arabic Qada header before AMLI1 code"
        );
        assert(!Object.hasOwn(qadaSharedPayloads[0], "files"), "shareQadaBackupText must share text rather than files");
        const extractedQadaCode = extractPortableBackupCode(qadaSharedPayloads[0].text);
        assert(extractedQadaCode === qadaShareRes.code && extractedQadaCode.startsWith("AMLI1:"), "extractPortableBackupCode must cleanly extract standalone Qada AMLI1 code from shared text");
        assert(formatQadaBackupShareText(extractedQadaCode) === qadaSharedPayloads[0].text, "formatQadaBackupShareText must match shared Qada payload text");
        const decodedQadaFromShared = await decodePortableBackupCode(qadaSharedPayloads[0].text, "");
        assert(decodedQadaFromShared.needsPassphrase === false, "Shared Qada text must decode without password");
        const validatedSharedQada = validateAndNormalizeBackupEnvelope(decodedQadaFromShared.envelope);
        assert(validatedSharedQada.isStandaloneQada === true && validatedSharedQada.counts.totalKeys === 1 && validatedSharedQada.counts.qadaRemainingTotal === 36, "Shared Qada text must validate as isStandaloneQada with total 36");
        ls.setItem("mafatih_theme", "light");
        applyBackupRestore(validatedSharedQada, "replace");
        assert(ls.getItem("mafatih_theme") === "light", "Restoring shared Qada text must not wipe non-Qada data");
      }
    );
    const qadaCopiedTexts = [];
    await withMockEnv(
      {
        globals: {
          navigator: {
            clipboard: {
              writeText: async text => {
                qadaCopiedTexts.push(text);
              }
            }
          }
        }
      },
      async () => {
        const qadaCopyRes = await shareQadaBackupText(new Date("2026-12-16T12:16:00Z"));
        assert(qadaCopyRes.method === "copy", `Expected shareQadaBackupText fallback method 'copy', got ${qadaCopyRes.method}`);
        assert(qadaCopiedTexts.length === 1 && qadaCopiedTexts[0].includes(QADA_BACKUP_SHARE_HEADER) && qadaCopiedTexts[0].includes("AMLI1:"), "shareQadaBackupText fallback must copy descriptive Arabic Qada header + AMLI1 code");
      }
    );

    // 9d. Silent linked backup file auto-sync checks queryPermission once without prompting, skips IDB puts, and reuses cached IDB connection
    const idbMock = createMockIndexedDB();
    const idb = idbMock.state;

    await withMockEnv(
      {
        globals: {
          indexedDB: idbMock.indexedDB
        }
      },
      async () => {
        let autoSyncWritten = "";
        let requestPermCalled = false;
        let queryPermCount = 0;
        const grantedHandle = {
          name: "amli-auto.amli",
          queryPermission: async () => { queryPermCount += 1; return "granted"; },
          requestPermission: async () => { requestPermCalled = true; return "granted"; },
          createWritable: async () => ({
            write: async data => { autoSyncWritten = String(data); },
            close: async () => {}
          })
        };

        // Initial link stores handle once in IDB
        await storeBackupHandle(grantedHandle, "2026-12-16T12:00:00.000Z");
        assert(idb.openCount === 1, `Expected 1 indexedDB.open on initial storeBackupHandle, got ${idb.openCount}`);
        assert(idb.putCount === 1, `Expected 1 store.put on initial storeBackupHandle, got ${idb.putCount}`);

        // Multiple silent syncs must check queryPermission once per sync and perform 0 store.put / 0 extra indexedDB.open
        const syncTimestamps = [
          "2026-12-16T12:30:00.000Z",
          "2026-12-16T12:31:00.000Z",
          "2026-12-16T12:32:00.000Z"
        ];
        for (const ts of syncTimestamps) {
          const autoSyncRes = await syncLinkedBackupFileSilently(new Date(ts));
          assert(autoSyncRes.ok === true && autoSyncWritten.startsWith("AMLI1:"), "syncLinkedBackupFileSilently must write latest AMLI1 code when readwrite permission is granted");
        }
        assert(requestPermCalled === false, "syncLinkedBackupFileSilently must never prompt via requestPermission");
        assert(queryPermCount === syncTimestamps.length, `Expected exactly 1 queryPermission call per silent sync (${syncTimestamps.length}), got ${queryPermCount}`);
        assert(idb.putCount === 1, `Expected 0 store.put calls during silent syncs (total still 1), got ${idb.putCount}`);
        assert(idb.openCount === 1, `Expected cached indexedDB.open reuse during silent syncs (total still 1), got ${idb.openCount}`);
        assert(ls.getItem(LINKED_BACKUP_UPDATED_AT_KEY) === "2026-12-16T12:32:00.000Z", "Silent sync must persist latest updatedAt in LINKED_BACKUP_UPDATED_AT_KEY");

        // Reloading handle from IDB reuses cached connection and prefers newer LINKED_BACKUP_UPDATED_AT_KEY timestamp
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        const reloadedHandle = await readStoredBackupHandle();
        assert(reloadedHandle === grantedHandle, "readStoredBackupHandle must return stored handle");
        assert(idb.openCount === 1, `readStoredBackupHandle must reuse cached IDB connection, got ${idb.openCount} opens`);
        assert(state.linkedBackupUpdatedAt === "2026-12-16T12:32:00.000Z", `readStoredBackupHandle must prefer newer LINKED_BACKUP_UPDATED_AT_KEY timestamp, got ${state.linkedBackupUpdatedAt}`);

        // Removing LINKED_BACKUP_UPDATED_AT_KEY falls back to rec.updatedAt from IDB
        ls.removeItem(LINKED_BACKUP_UPDATED_AT_KEY);
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        await readStoredBackupHandle();
        assert(state.linkedBackupUpdatedAt === "2026-12-16T12:00:00.000Z", `readStoredBackupHandle must fall back to rec.updatedAt when localStorage timestamp is absent, got ${state.linkedBackupUpdatedAt}`);
        assert(idb.openCount === 1, `Fallback readStoredBackupHandle must reuse cached IDB connection, got ${idb.openCount} opens`);

        // db.onversionchange closes db and clears cached promise so next call reopens
        assert(typeof idb.lastDb.onversionchange === "function", "openBackupHandleDb must attach db.onversionchange handler");
        idb.lastDb.onversionchange();
        assert(idb.closeCount === 1, `db.onversionchange must close db, got ${idb.closeCount} closes`);
        state.linkedBackupHandle = null;
        await readStoredBackupHandle();
        assert(idb.openCount === 2, `Expected fresh indexedDB.open after onversionchange, got ${idb.openCount}`);

        // db.onclose clears cached promise so next call reopens
        assert(typeof idb.lastDb.onclose === "function", "openBackupHandleDb must attach db.onclose handler");
        idb.lastDb.onclose();
        state.linkedBackupHandle = null;
        await readStoredBackupHandle();
        assert(idb.openCount === 3, `Expected fresh indexedDB.open after onclose, got ${idb.openCount}`);

        // Throwing db.transaction on a closing handle resets cache so subsequent call recovers
        idb.throwOnNextTransaction = true;
        state.linkedBackupHandle = null;
        const failedRead = await readStoredBackupHandle();
        assert(failedRead === null, "readStoredBackupHandle must resolve null when db.transaction throws");
        const recoveredRead = await readStoredBackupHandle();
        assert(recoveredRead === grantedHandle && idb.openCount === 4, `Expected cache reset and fresh open after db.transaction throw, got ${idb.openCount} opens`);

        // clearStoredBackupHandle removes LINKED_BACKUP_UPDATED_AT_KEY and deletes record from IDB
        ls.setItem(LINKED_BACKUP_UPDATED_AT_KEY, "2026-12-16T12:32:00.000Z");
        await clearStoredBackupHandle();
        assert(ls.getItem(LINKED_BACKUP_UPDATED_AT_KEY) === null, "clearStoredBackupHandle must remove LINKED_BACKUP_UPDATED_AT_KEY");
        assert(idb.deleteCount === 1, `clearStoredBackupHandle must delete stored handle record, got ${idb.deleteCount}`);

        // Denied permission still skips without prompting
        state.linkedBackupHandle = {
          name: "amli-denied.amli",
          queryPermission: async () => "prompt",
          requestPermission: async () => { requestPermCalled = true; return "granted"; },
          createWritable: async () => { throw new Error("should not write when not granted"); }
        };
        const deniedSyncRes = await syncLinkedBackupFileSilently(new Date("2026-12-16T12:31:00Z"));
        assert(deniedSyncRes.ok === false && deniedSyncRes.reason === "permission-required" && requestPermCalled === false, "syncLinkedBackupFileSilently must silently skip when permission is not granted");

        // Reset cached IDB promise before exiting mock environment
        idbMock.closeLastDb();
        state.linkedBackupHandle = null;
        state.linkedBackupUpdatedAt = null;
        cancelLinkedBackupAutoSync();
      }
    );

    // 9b. Direct behavioral checks on shared createCachedIdbOpener helper
    await withMockEnv(
      { globals: { indexedDB: undefined } },
      async () => {
        const noIdbOpener = createCachedIdbOpener({ name: "unit_no_idb", version: 1, stores: ["s1"] });
        assert(noIdbOpener.hasCached() === false, "createCachedIdbOpener.hasCached() must be false initially");
        assert(await noIdbOpener.open() === null, "createCachedIdbOpener.open() must resolve null when indexedDB is unavailable");
        assert(noIdbOpener.hasCached() === false, "createCachedIdbOpener must not cache when indexedDB is unavailable");
      }
    );
    {
      const unitIdb = createMockIndexedDB({ openMode: "throw", trackStores: true });
      const u = unitIdb.state;
      await withMockEnv(
        { globals: { indexedDB: unitIdb.indexedDB } },
        async () => {
          const opener = createCachedIdbOpener({ name: "unit_shared_idb", version: 2, stores: ["catalog", "details"] });

          // Sync throw must resolve null without caching failed promise
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on synchronous indexedDB.open throw");
          assert(opener.hasCached() === false, "createCachedIdbOpener must not cache a promise after synchronous throw");

          // Async onerror and onblocked must resolve null and clear cache
          u.openMode = "error";
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on req.onerror");
          assert(opener.hasCached() === false, "createCachedIdbOpener must clear cache on req.onerror");

          u.openMode = "blocked";
          assert(await opener.open() === null, "createCachedIdbOpener.open() must resolve null on req.onblocked");
          assert(opener.hasCached() === false, "createCachedIdbOpener must clear cache on req.onblocked");

          // Successful open creates missing stores, caches promise, and reuses connection
          u.openMode = "ok";
          const db1 = await opener.open();
          assert(db1 === u.lastDb, "createCachedIdbOpener.open() must resolve db on success");
          assert(opener.hasCached() === true, "createCachedIdbOpener.hasCached() must be true after successful open");
          assert(u.createdStores.includes("catalog") && u.createdStores.includes("details"), "createCachedIdbOpener must create all configured stores in onupgradeneeded");
          const callsBeforeReuse = u.openCount;
          const db2 = await opener.open();
          assert(db2 === db1 && u.openCount === callsBeforeReuse, "createCachedIdbOpener.open() must reuse cached connection");

          // Explicit reset() invalidates cache
          opener.reset();
          assert(opener.hasCached() === false, "createCachedIdbOpener.reset() must clear cached promise");
          const db3 = await opener.open();
          assert(db3 === u.lastDb && u.openCount === callsBeforeReuse + 1, "createCachedIdbOpener.open() must reopen after reset()");

          // onversionchange closes db and clears cache
          db3.onversionchange();
          assert(u.closeCount === 1 && opener.hasCached() === false, "createCachedIdbOpener db.onversionchange must close db and clear cache");

          // onclose clears cache
          const db4 = await opener.open();
          assert(opener.hasCached() === true, "createCachedIdbOpener must cache reopened db");
          db4.onclose();
          assert(opener.hasCached() === false, "createCachedIdbOpener db.onclose must clear cache");
        }
      );
    }

    // 10. Static checks on assets/js/backup.js and settings.html
    const backupSrc = readText("assets/js/backup.js");
    const settingsHtml = readText("settings.html");
    assert(!backupSrc.includes("pages/tracker.js"), "assets/js/backup.js must not import pages/tracker.js");
    assert(!backupSrc.includes("text/plain"), "assets/js/backup.js must never use text/plain MIME (prevents browsers saving .txt)");
    assert(backupSrc.includes('BACKUP_FILE_MIME = "application/x-amli"'), "assets/js/backup.js must use application/x-amli MIME for .amli downloads and showSaveFilePicker");
    const modalIdx = backupSrc.indexOf("function openBackupModal(");
    const modalSrc = modalIdx >= 0 ? backupSrc.slice(modalIdx) : backupSrc;
    assert(modalSrc.includes('for="backupImportFileInput"') && modalSrc.includes('ic("upload", "s16")'), "Import file picker button must use #ic-upload");
    assert(modalSrc.includes('id="backupImportFileInput" accept=".amli"'), "Import file picker must strictly accept .amli only (no .json, no .txt)");
    assert(!modalSrc.includes('id="backupIncludeQadaToggle"'), "Backup modal must remove optional Qada toggle #backupIncludeQadaToggle");
    assert(modalSrc.includes('id="backupDownloadQadaBtn"') && modalSrc.includes("سجل القضاء وخطة السداد"), "Backup modal must include dedicated standalone Qada .amli export button #backupDownloadQadaBtn");
    const idxPanelExport = modalSrc.indexOf('id="backupPanelExport"');
    const idxLinkedSec = modalSrc.indexOf('id="backupLinkedFileSection"');
    const idxFullSec = modalSrc.indexOf('id="backupFullExportSection"');
    const idxFullTitle = modalSrc.indexOf("مشاركة أو تنزيل ملف النسخة الاحتياطية");
    const idxQadaSec = modalSrc.indexOf('id="backupQadaSection"');
    const idxQadaBtn = modalSrc.indexOf('id="backupDownloadQadaBtn"');
    const idxPanelImport = modalSrc.indexOf('id="backupPanelImport"');
    assert(
      idxPanelExport >= 0 &&
      idxLinkedSec > idxPanelExport &&
      idxFullSec > idxLinkedSec &&
      idxFullTitle > idxFullSec &&
      idxQadaSec > idxFullTitle &&
      idxQadaBtn > idxQadaSec &&
      idxPanelImport > idxQadaBtn,
      "Backup modal must order sections: linked file auto-sync first -> full backup (without #backupDownloadQadaBtn) -> dedicated Qada section (with #backupDownloadQadaBtn) -> import/restore"
    );
    const fullSecHtml = idxFullSec >= 0 && idxQadaSec > idxFullSec ? modalSrc.slice(idxFullSec, idxQadaSec) : "";
    assert(!fullSecHtml.includes('id="backupDownloadQadaBtn"'), "Full backup section must not contain #backupDownloadQadaBtn");
    const qadaSecHtml = idxQadaSec >= 0 && idxPanelImport > idxQadaSec ? modalSrc.slice(idxQadaSec, idxPanelImport) : "";
    assert(
      qadaSecHtml.includes("سجل القضاء وخطة السداد") &&
      qadaSecHtml.includes('id="backupDownloadQadaBtn"') &&
      qadaSecHtml.includes('id="backupShareQadaBtn"') &&
      qadaSecHtml.includes("<span>مشاركة</span>"),
      "Dedicated Qada section must contain heading 'سجل القضاء وخطة السداد', #backupDownloadQadaBtn, and #backupShareQadaBtn ('مشاركة')"
    );
    assert(!modalSrc.includes('id="backupUpdateLinkedBtn"'), "Backup modal must remove manual #backupUpdateLinkedBtn button");
    assert(modalSrc.includes("تلقائياً"), "Linked backup file section must explain automatic updates");
    const exportPanelHtml = idxPanelExport >= 0 && idxPanelImport > idxPanelExport ? modalSrc.slice(idxPanelExport, idxPanelImport) : "";
    assert(!backupSrc.includes('id="backupExportPassphrase"') && !exportPanelHtml.includes('type="password"'), "Backup export UI must NOT contain #backupExportPassphrase or any password input");
    const importPanelHtml = idxPanelImport >= 0 ? modalSrc.slice(idxPanelImport) : "";
    assert(importPanelHtml.includes('id="backupImportPassphrase"'), "Backup import UI must retain #backupImportPassphrase for backward-compatible AMLI1:ENC: decryption");
    assert(modalSrc.includes('id="backupShareBtn"') && modalSrc.includes("<span>مشاركة</span>"), "Backup modal must include Share button labeled 'مشاركة'");
    assert(modalSrc.includes('id="backupDownloadBtn"') && modalSrc.includes("<span>تصدير ملف</span>"), "Backup modal must include export button labeled 'تصدير ملف'");
    assert(modalSrc.includes('id="backupDownloadQadaBtn"') && qadaSecHtml.includes("<span>تصدير ملف</span>"), "Backup modal Qada section must label #backupDownloadQadaBtn as 'تصدير ملف'");
    assert(importPanelHtml.includes("<span>استيراد ملف</span>"), "Backup modal import button must be labeled 'استيراد ملف'");
    const modalVisibleText = modalSrc.replace(/accept="\.amli"/g, "");
    assert(!/\.amli/i.test(modalVisibleText), "Backup modal UI copy and toasts must not contain visible .amli text");
    assert(!modalSrc.includes("AES-GCM"), "Backup modal copy must not contain AES-GCM jargon");
    assert(!modalSrc.includes("AMLI1:..."), "Backup modal copy must not contain AMLI1:... jargon");
    assert(!backupSrc.includes("ملف JSON"), "backup.js must not contain JSON jargon in user-facing copy or errors");
    assert(!modalSrc.includes("JSON") && !modalSrc.includes(".json"), "Backup modal must not contain JSON or .json anywhere");
    assert(!modalSrc.includes("رمز النسخ الاحتياطي المحمول"), "Backup modal must remove 'رمز النسخ الاحتياطي المحمول' section");
    assert(!modalSrc.includes("backupGenerateCodeBtn") && !modalSrc.includes("backupCopyCodeBtn") && !modalSrc.includes("backupCodeOutput"), "Backup modal must remove portable code generator UI");
    assert(!modalSrc.includes("عنصران"), "Backup modal must remove 'عنصران' item-count badge from export section");
    const settingsBody = settingsHtml.slice(settingsHtml.indexOf("<body"));
    assert(!settingsBody.includes("JSON") && !settingsBody.includes(".json"), "settings.html must not contain JSON or .json in backup UI");
    assert(!/\.amli/i.test(settingsBody), "settings.html must not contain visible .amli text");
    assert(backupSrc.includes("function canShareBackupText("), "backup.js must define canShareBackupText() for text sharing");
    assert(backupSrc.includes("async function shareBackupText("), "backup.js must define shareBackupText() for text sharing with clipboard fallback");
    assert(!backupSrc.includes("function canShareBackupFile("), "backup.js must remove file-based canShareBackupFile()");
    assert(!modalSrc.includes("مشاركة / تنزيل النسخة الاحتياطية"), "openBackupModal must remove ambiguous 'مشاركة / تنزيل النسخة الاحتياطية' heading");
    }
  );

  return {
    ok: errors.length === 0,
    name: "backup-unified",
    summary: "Unified v1 backup allowlist, normalization, Qada merge/replace, standalone Qada adapter, rollback undo, and modal polish verified",
    errors
  };
}

await runCli(import.meta.url, validateBackupUnified);
