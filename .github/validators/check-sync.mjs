/**
 * Unified in-process sync validator covering:
 * - Cross-tab storage rehydration (0 write-backs), rAF coalescing, key===null clear,
 *   visibilitychange catch-up, RMW concurrent worship/Qada/Tasbih/collection edits,
 *   and cold-tab excused pause sync (in-process, zero subprocesses)
 * - Async location/timezone sync (GPS Nominatim refinement, stillSameGps guard,
 *   non-times legacy migration, subpage IP geolocation, and browser cold-boot
 *   fallback catalog loading via in-process cache-busted ESM imports)
 */
import { registerHooks } from "node:module";
import { runCli, readJson, readText, createAssert } from "./lib/load-data.mjs";
import { withMockEnv, createMockStorage, createMockDocument, createFakeFrameScheduler } from "./lib/mocks.mjs";
import {
  state,
  coreHooks,
  lazyHooks,
  WORSHIP_HISTORY_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY,
  LINKED_BACKUP_ACTIVE_KEY,
  isExcusedPauseActiveCached,
  isLinkedBackupActiveCached,
  QADA_LEDGER_KEY,
  TASBIH_STATE_KEY,
  COLLECTIONS_KEY,
  READER_PREFS_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  LOCATION_STORAGE_KEY,
  CALC_SETTINGS_KEY,
  DEFAULT_COLLECTION_ID
} from "../../assets/js/state.js";
import { setTasbihHaptic, loadTasbihState } from "../../assets/js/tasbih-state.js";
import { showTopLayerPopover, openNativeDialog, closeNativeDialog } from "../../assets/js/state.js";
import {
  bootPage,
  hasActivePageConfig,
  scheduleNextSunsetRollover,
  getHijriDateKey,
  getActiveTimeZone,
  getIslamicDayKey,
  addHijriDateKeyDays,
  setHijriOffset,
  loadWorshipHistory,
  resetWorshipHistory,
  syncStationToWorshipHistory,
  recordWorshipDhikr,
  flushWorshipHistorySave,
  flushPendingTasbihPersistence,
  captureObservedStorageSnapshot,
  reconcileStorageChangesOnVisible as coreReconcileStorageChangesOnVisible,
  DEFAULT_CALC_SETTINGS
} from "../../assets/js/core-app.js";
import {
  loadProgressStore,
  getFastingDayRuling,
  setWorshipDayFastingStatus,
  setWorshipDayExcused
} from "../../assets/js/worship-history.js";
import { applyBackupRestore } from "../../assets/js/backup.js";
import {
  toggleItemInCollection,
  createCollection
} from "../../assets/js/collections-prefs.js";
import {
  handleCrossTabStorageEvent,
  reconcileStorageChangesOnVisible
} from "../../assets/js/cross-tab-sync.js";
import {
  loadQadaLedger,
  adjustQadaCategory,
  logQadaDay,
  resetQadaLedger,
  getPendingQadaAccrual,
  renderTrackerChecklist
} from "../../assets/js/pages/tracker.js";
import { tapTasbih } from "../../assets/js/tasbih-modal.js";
import { requestGPS } from "../../assets/js/location-hub.js";
import { findNearestCity } from "../../assets/js/location-ip.js";
import { getSunsetBoundaries } from "../../assets/js/astro-engine.js";

function flushMicrotasks(turns = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) {
    p = p.then(() => {});
  }
  return p;
}

let coldBootHookRegistered = false;
let coldBootImportSeq = 0;

function ensureColdBootResolverHook() {
  if (coldBootHookRegistered) return;
  coldBootHookRegistered = true;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context);
      if (context.parentURL && context.parentURL.includes("?cold=") && specifier === "./location-ip.js") {
        const query = context.parentURL.slice(context.parentURL.indexOf("?cold="));
        return { ...resolved, url: `${resolved.url}${query}` };
      }
      return resolved;
    }
  });
}

async function importColdLocationModules(scenario) {
  ensureColdBootResolverHook();
  const tag = `?cold=${encodeURIComponent(scenario)}-${++coldBootImportSeq}`;
  const origVersionsDesc = Object.getOwnPropertyDescriptor(process, "versions");
  Object.defineProperty(process, "versions", { value: {}, configurable: true });
  try {
    const coldLocIp = await import(`../../assets/js/location-ip.js${tag}`);
    const coldLocHub = await import(`../../assets/js/location-hub.js${tag}`);
    return { coldLocIp, coldLocHub };
  } finally {
    if (origVersionsDesc) {
      Object.defineProperty(process, "versions", origVersionsDesc);
    }
  }
}

async function runColdExcusedVisibilitySync(assert) {
  const ls = createMockStorage();
  const { doc, byId } = createMockDocument({
    page: "settings",
    elements: [["notifBtn", "button"], ["notifBtnLabel", "span"], ["notifBtnDot", "span"]]
  });
  let alertPrefsUiCalls = 0;
  let scheduleCalls = 0;
  let swSyncCalls = 0;
  let lastSwOpts = null;
  const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };

  await withMockEnv(
    {
      globals: {
        localStorage: ls,
        document: doc,
        requestAnimationFrame: cb => { cb(); return 1; },
        Notification: { permission: "granted" },
        navigator: {
          serviceWorker: {
            controller: { postMessage() {} },
            ready: Promise.resolve({ active: { postMessage() {} } })
          }
        }
      },
      state: {
        activeTab: "settings",
        hijri: { year: 1448, month: 7, day: 1 },
        alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true },
        worshipHistory: {},
        excusedPauseActive: false
      },
      coreHooks: {
        syncAlertPrefsUI: () => { alertPrefsUiCalls += 1; },
        scheduleNextStationAlert: () => { scheduleCalls += 1; },
        isWorshipCacheValid: () => false,
        buildWorshipStations: () => [fakeStation],
        syncScheduleToServiceWorker: (_ref, _core, force) => { swSyncCalls += 1; lastSwOpts = { force: Boolean(force) }; },
        renderWorshipTimes: () => {},
        renderLibraryTab: () => {},
        renderTrackerTab: () => {}
      },
      lazyHooks: {
        reconcileStorageChangesOnVisible: undefined
      }
    },
    async () => {
      assert(typeof lazyHooks.reconcileStorageChangesOnVisible !== "function", "Expected lazyHooks.reconcileStorageChangesOnVisible cleared for cold visibility test");
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "0");
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      const changed = coreReconcileStorageChangesOnVisible({ immediate: true });
      assert(changed.includes("worshipHistory"), "Expected cold reconcileStorageChangesOnVisible to detect worshipHistory change");
      for (let i = 0; i < 15; i++) {
        await flushMicrotasks(4);
        if (alertPrefsUiCalls > 0) break;
        await new Promise(r => setTimeout(r, 5));
      }
      assert(alertPrefsUiCalls === 1, `Expected syncAlertPrefsUI called once on cold visibility sync, got ${alertPrefsUiCalls}`);
      assert(Boolean(byId.get("notifBtn").getAttribute("aria-label")), "Expected syncNotifBtn to update #notifBtn on cold visibility sync");
      assert(scheduleCalls === 1, `Expected scheduleNextStationAlert called once, got ${scheduleCalls}`);
      assert(swSyncCalls === 1 && lastSwOpts?.force === true, `Expected triggerBackgroundAlertSync({ force: true }) once, got ${swSyncCalls}`);
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Expected 0 storage writes/removes, got writes=${ls.getWriteCount()} removes=${ls.getRemoveCount()}`);

      const prevUi = alertPrefsUiCalls;
      const prevSched = scheduleCalls;
      const prevSw = swSyncCalls;
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 3, tasbihSessions: 0 } }));
      coreReconcileStorageChangesOnVisible({ immediate: true });
      await flushMicrotasks(8);
      assert(alertPrefsUiCalls === prevUi, `Non-excused worshipHistory update must not re-trigger syncAlertPrefsUI (got +${alertPrefsUiCalls - prevUi})`);
      assert(scheduleCalls === prevSched && swSyncCalls === prevSw, "Non-excused worshipHistory update must not re-trigger alert/SW resync");
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Subsequent sync must perform 0 storage writes");
    }
  );
}

async function runColdExcusedToggleSync(assert) {
  const ls = createMockStorage();
  const { doc, byId } = createMockDocument({
    page: "times",
    elements: [["notifBtn", "button"], ["notifBtnLabel", "span"], ["notifBtnDot", "span"]]
  });
  doc.hidden = true;
  let alertPrefsUiCalls = 0;
  let scheduleCalls = 0;
  let swSyncCalls = 0;
  let lastSwOpts = null;
  const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };

  await withMockEnv(
    {
      globals: {
        localStorage: ls,
        document: doc,
        requestAnimationFrame: cb => { cb(); return 1; },
        Notification: { permission: "granted" },
        navigator: {
          serviceWorker: {
            controller: { postMessage() {} },
            ready: Promise.resolve({ active: { postMessage() {} } })
          }
        }
      },
      state: {
        activeTab: "times",
        hijri: { year: 1448, month: 7, day: 1 },
        alertPrefs: { enabled: true, fajr: true, dhuhr: true, maghrib: true },
        worshipHistory: {},
        excusedPauseActive: undefined
      },
      coreHooks: {
        syncAlertPrefsUI: () => { alertPrefsUiCalls += 1; },
        scheduleNextStationAlert: () => { scheduleCalls += 1; },
        isWorshipCacheValid: () => false,
        buildWorshipStations: () => [fakeStation],
        syncScheduleToServiceWorker: (_ref, _core, force) => { swSyncCalls += 1; lastSwOpts = { force: Boolean(force) }; },
        renderWorshipTimes: () => {},
        refreshWorshipProgressUI: () => {},
        rehydrateWorshipHistoryInPlace: undefined
      }
    },
    async () => {
      delete state.excusedPauseActive;
      assert(typeof coreHooks.rehydrateWorshipHistoryInPlace !== "function", "Expected worship-history.js hook cleared for cold cross-tab test");
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
      captureObservedStorageSnapshot();
      ls.resetCounters();

      const waitForCounts = async (minUi, minSched, minSw) => {
        for (let i = 0; i < 30; i++) {
          if (alertPrefsUiCalls >= minUi && scheduleCalls >= minSched && swSyncCalls >= minSw) return;
          await new Promise(r => setTimeout(r, 2));
        }
      };

      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({ "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 1, tasbihSessions: 0 } }));
      handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
      await waitForCounts(1, 1, 1);
      assert(typeof coreHooks.rehydrateWorshipHistoryInPlace !== "function", "worship-history.js must remain unloaded during cold cross-tab sync");
      assert(state.excusedPauseActive === false, `Expected state.excusedPauseActive === false after initial WORSHIP_HISTORY_KEY sync, got ${String(state.excusedPauseActive)}`);
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Expected 0 storage writes/removes after initial sync");

      const uiBeforeOn = alertPrefsUiCalls;
      const schedBeforeOn = scheduleCalls;
      const swBeforeOn = swSyncCalls;
      lastSwOpts = null;
      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOn + 1, schedBeforeOn + 1, swBeforeOn + 1);
      assert(state.excusedPauseActive === true && isExcusedPauseActiveCached() === true, "Expected excused pause ON in state and cache");
      assert(alertPrefsUiCalls === uiBeforeOn + 1 && scheduleCalls === schedBeforeOn + 1 && swSyncCalls === swBeforeOn + 1 && lastSwOpts?.force === true, "Expected +1 UI/alert/SW resync on ON toggle");
      assert(Boolean(byId.get("notifBtn").getAttribute("aria-label")), "Expected #notifBtn aria-label updated on ON toggle");
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Expected 0 storage write-backs on ON toggle");

      const uiBeforeOff = alertPrefsUiCalls;
      const schedBeforeOff = scheduleCalls;
      const swBeforeOff = swSyncCalls;
      lastSwOpts = null;
      ls.map.delete(EXCUSED_PAUSE_ACTIVE_KEY);
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOff + 1, schedBeforeOff + 1, swBeforeOff + 1);
      assert(state.excusedPauseActive === false && isExcusedPauseActiveCached() === false, "Expected excused pause OFF in state and cache");
      assert(alertPrefsUiCalls === uiBeforeOff + 1 && scheduleCalls === schedBeforeOff + 1 && swSyncCalls === swBeforeOff + 1 && lastSwOpts?.force === true, "Expected +1 UI/alert/SW resync on OFF toggle");
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Expected 0 storage write-backs on OFF toggle");

      ls.map.set(EXCUSED_PAUSE_ACTIVE_KEY, "1");
      handleCrossTabStorageEvent({ key: EXCUSED_PAUSE_ACTIVE_KEY, storageArea: ls });
      await waitForCounts(uiBeforeOff + 2, schedBeforeOff + 2, swBeforeOff + 2);
      assert(state.excusedPauseActive === true, "Expected state.excusedPauseActive === true before clear");

      const uiBeforeClear = alertPrefsUiCalls;
      const schedBeforeClear = scheduleCalls;
      const swBeforeClear = swSyncCalls;
      ls.map.clear();
      handleCrossTabStorageEvent({ key: null, storageArea: ls });
      await waitForCounts(uiBeforeClear + 1, schedBeforeClear + 1, swBeforeClear + 1);
      assert(state.excusedPauseActive === false && isExcusedPauseActiveCached() === false, "Expected key===null clear to reset excused pause to false");
      assert(alertPrefsUiCalls >= uiBeforeClear + 1 && scheduleCalls >= schedBeforeClear + 1 && swSyncCalls >= swBeforeClear + 1, "Expected key===null clear to resync alerts and UI");
      assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, "Expected 0 storage write-backs on key===null clear");
    }
  );
}

async function runColdBootScenario(scenario, fallbackCitiesFixture, assert) {
  const { coldLocIp, coldLocHub } = await importColdLocationModules(scenario);
  const ls = createMockStorage();

  await withMockEnv(
    {
      globals: {
        localStorage: ls,
        setTimeout: (fn, delay) => {
          if (delay <= 1500 && typeof fn === "function") Promise.resolve().then(fn);
          return 1;
        },
        clearTimeout: () => {},
        requestAnimationFrame: cb => { Promise.resolve().then(() => cb(0)); return 1; },
        cancelAnimationFrame: () => {}
      },
      globalKeys: ["document", "navigator", "fetch"],
      state: {
        cities: [],
        citiesLoaded: false,
        citiesPromise: null,
        gpsLoading: false,
        onlineGeocodingEnabled: true,
        locationDialogOpen: false,
        location: { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" },
        coords: null
      },
      coreHooks: {
        syncLocationUI: () => {},
        renderWorshipTimes: () => {},
        triggerBackgroundAlertSync: () => {},
        toast: () => {},
        persistLocation: coreHooks.persistLocation,
        resetSharedModalState: coreHooks.resetSharedModalState,
        showModal: coreHooks.showModal,
        closeModal: coreHooks.closeModal
      }
    },
    async ({ setGlobal }) => {
      assert(
        coldLocIp.getLoadedCitiesCatalog().length === 0,
        `${scenario}: Cold boot precondition failed: getLoadedCitiesCatalog() must start empty`
      );

      if (scenario === "gps-offline-geocoding-disabled") {
        const { doc } = createMockDocument({ page: "settings", elements: [] });
        setGlobal("document", doc);
        state.onlineGeocodingEnabled = false;

        let fallbackFetches = 0;
        let resolveFallback;
        const fallbackPromise = new Promise(resolve => { resolveFallback = resolve; });

        setGlobal("navigator", {
          onLine: true,
          geolocation: {
            getCurrentPosition(success) {
              success({ coords: { latitude: 35.6892, longitude: 51.3890 } });
            }
          }
        });
        setGlobal("fetch", async url => {
          if (String(url).includes("cities.json")) {
            fallbackFetches += 1;
            return fallbackPromise;
          }
          return { ok: false, status: 404, json: async () => ({}) };
        });

        coldLocHub.requestGPS(true, { fromDialog: false });
        await flushMicrotasks(4);
        assert(fallbackFetches === 1, `gps-offline-geocoding-disabled: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        assert(state.gpsLoading === true, "gps-offline-geocoding-disabled: state.gpsLoading must remain true while awaiting fallback cities");

        resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
        await flushMicrotasks(12);

        assert(state.gpsLoading === false, "gps-offline-geocoding-disabled: state.gpsLoading must reset to false after fallback cities resolve");
        assert(state.location.tz === "Asia/Tehran", `gps-offline-geocoding-disabled: expected Asia/Tehran, got ${state.location.tz}`);
        assert(state.location.source === "gps", `gps-offline-geocoding-disabled: expected source=gps, got ${state.location.source}`);
        const persisted = JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "null");
        assert(persisted && persisted.tz === "Asia/Tehran", "gps-offline-geocoding-disabled: expected persisted Asia/Tehran");
      } else if (scenario === "gps-nominatim-fails") {
        const { doc } = createMockDocument({ page: "settings", elements: [] });
        setGlobal("document", doc);
        state.onlineGeocodingEnabled = true;

        let fallbackFetches = 0;
        let nominatimFetches = 0;

        setGlobal("navigator", {
          onLine: true,
          geolocation: {
            getCurrentPosition(success) {
              success({ coords: { latitude: 48.8566, longitude: 2.3522 } });
            }
          }
        });
        setGlobal("fetch", async url => {
          const u = String(url);
          if (u.includes("cities.json")) {
            fallbackFetches += 1;
            return { ok: true, json: async () => fallbackCitiesFixture };
          }
          if (u.includes("nominatim")) {
            nominatimFetches += 1;
            throw new Error("Nominatim network failure");
          }
          return { ok: false, status: 404, json: async () => ({}) };
        });

        coldLocHub.requestGPS(true, { fromDialog: false });
        await flushMicrotasks(16);

        assert(fallbackFetches === 1, `gps-nominatim-fails: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        assert(nominatimFetches >= 1, `gps-nominatim-fails: expected Nominatim attempt, got ${nominatimFetches}`);
        assert(state.gpsLoading === false, "gps-nominatim-fails: state.gpsLoading must reset to false");
        assert(state.location.tz === "Europe/Paris", `gps-nominatim-fails: expected Europe/Paris, got ${state.location.tz}`);
        assert(state.location.source === "gps", "gps-nominatim-fails: expected source=gps");
      } else if (scenario === "manual-form-submit" || scenario === "manual-form-closed-mid-fetch") {
        const { doc } = createMockDocument({
          page: "settings",
          elements: [
            "dlgTitle", "dlgBody", "locCurrentCity", "locCurrentBadge", "locCurrentCoords",
            "locSearchInput", "locSearchClear", "locGpsBtn", "locGpsLabel", "locGpsError",
            "locIpStatus", "locOfflineNotice", "locOfflineNoticeText", "locSearchResultsSection",
            "locSearchResultsLabel", "locRemoteLoading", "locCityStatus", "locCityList",
            "locRemoteList", "locManualDetails", "locManualForm", "locLatInput", "locLngInput",
            "locLabelInput", "locManualError", "locManualSaveBtn"
          ],
          dynamicContainers: ["dlgBody"]
        });
        setGlobal("document", doc);
        setGlobal("navigator", { onLine: true });

        let closeModalCalls = 0;
        let persistCalls = 0;
        const origPersist = coreHooks.persistLocation;
        coreHooks.persistLocation = (...args) => {
          persistCalls += 1;
          return origPersist(...args);
        };
        coreHooks.resetSharedModalState = key => {
          state.locationDialogOpen = key === "locationDialogOpen";
        };
        coreHooks.showModal = () => {};
        coreHooks.closeModal = () => {
          closeModalCalls += 1;
          state.locationDialogOpen = false;
        };

        let fallbackFetches = 0;
        let resolveFallback;
        const fallbackPromise = new Promise(resolve => { resolveFallback = resolve; });

        setGlobal("fetch", async url => {
          const u = String(url);
          if (u.includes("cities.json")) {
            fallbackFetches += 1;
            return fallbackPromise;
          }
          return { ok: false, status: 503, json: async () => ([]) };
        });

        coldLocHub.openLocationModal(null);
        const manualForm = doc.querySelector("#locManualForm");
        const manualSaveBtn = doc.querySelector("#locManualSaveBtn");
        const latInput = doc.querySelector("#locLatInput");
        const lngInput = doc.querySelector("#locLngInput");
        const labelInput = doc.querySelector("#locLabelInput");
        assert(Boolean(manualForm && manualSaveBtn && latInput && lngInput && labelInput), `${scenario}: manual form elements missing`);

        const isClosedMidFetch = scenario === "manual-form-closed-mid-fetch";
        latInput.value = isClosedMidFetch ? "40.7128" : "19.0760";
        lngInput.value = isClosedMidFetch ? "-74.0060" : "72.8777";
        labelInput.value = "";

        const firstSubmit = manualForm.onsubmit({ preventDefault() {} });
        assert(manualSaveBtn.disabled === true, `${scenario}: #locManualSaveBtn must be disabled while awaiting fallback cities`);
        assert(manualSaveBtn.getAttribute("aria-busy") === "true", `${scenario}: #locManualSaveBtn must set aria-busy=true while awaiting`);

        const duplicateSubmit = manualForm.onsubmit({ preventDefault() {} });
        if (isClosedMidFetch) {
          state.locationDialogOpen = false;
        }

        resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
        await Promise.all([firstSubmit, duplicateSubmit]);
        await flushMicrotasks(8);

        assert(fallbackFetches === 1, `${scenario}: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        assert(persistCalls === 1, `${scenario}: duplicate submit must be ignored (expected 1 persistLocation call, got ${persistCalls})`);
        assert(manualSaveBtn.disabled === false, `${scenario}: #locManualSaveBtn must re-enable after submit completes`);
        assert(manualSaveBtn.getAttribute("aria-busy") === null, `${scenario}: #locManualSaveBtn must clear aria-busy after submit completes`);
        assert(state.location.source === "manual", `${scenario}: expected source=manual, got ${state.location.source}`);

        if (isClosedMidFetch) {
          assert(state.location.tz === "America/New_York", `${scenario}: expected America/New_York, got ${state.location.tz}`);
          assert(state.location.cityAr === "نيويورك", `${scenario}: expected nearest city نيويورك, got ${state.location.cityAr}`);
          assert(closeModalCalls === 0, `${scenario}: must NOT call closeModal() when modal was closed mid-fetch (got ${closeModalCalls})`);
        } else {
          assert(state.location.tz === "Asia/Kolkata", `${scenario}: expected Asia/Kolkata, got ${state.location.tz}`);
          assert(state.location.cityAr === "مومباي", `${scenario}: expected nearest city مومباي, got ${state.location.cityAr}`);
          assert(closeModalCalls === 1, `${scenario}: expected closeModal() called once when modal stayed open (got ${closeModalCalls})`);
        }
      } else if (scenario === "gps-offline-fallback-fails") {
        const { doc } = createMockDocument({ page: "settings", elements: [] });
        setGlobal("document", doc);
        state.onlineGeocodingEnabled = false;

        let fallbackFetches = 0;
        setGlobal("navigator", {
          onLine: false,
          geolocation: {
            getCurrentPosition(success) {
              success({ coords: { latitude: 35.6892, longitude: 51.3890 } });
            }
          }
        });
        setGlobal("fetch", async url => {
          if (String(url).includes("cities.json")) {
            fallbackFetches += 1;
            throw new Error("Offline network failure");
          }
          return { ok: false, status: 503, json: async () => ({}) };
        });

        coldLocHub.requestGPS(true, { fromDialog: false });
        await flushMicrotasks(12);

        assert(fallbackFetches === 1, `gps-offline-fallback-fails: expected 1 fallback cities fetch, got ${fallbackFetches}`);
        assert(state.gpsLoading === false, "gps-offline-fallback-fails: state.gpsLoading must reset cleanly to false on offline fetch failure");
        assert(state.location.tz.startsWith("Etc/GMT"), `gps-offline-fallback-fails: expected graceful Etc/GMT fallback, got ${state.location.tz}`);
        assert(state.location.source === "gps", "gps-offline-fallback-fails: expected source=gps");
      }
    }
  );
}

async function runCrossTabSyncChecks(assert) {
  const { doc, docEl, byId } = createMockDocument({
    page: "tracker",
    elements: [
      "themeMeta",
      "settingsThemeToggle",
      "settingsContrastToggle",
      "tasbihFab",
      ["tasbihModalRoot", "div", { hidden: true }],
      "toggleShuruq",
      "hijriDateLabel",
      "hijriOffsetBadge",
      "hijriOffsetBtn",
      "settingsLocationSummary",
      "snackMsg",
      "snack"
    ]
  });
  const ls = createMockStorage();
  const frames = createFakeFrameScheduler();

  withMockEnv(
    {
      globals: {
        document: doc,
        localStorage: ls,
        requestAnimationFrame: frames.requestAnimationFrame,
        cancelAnimationFrame: frames.cancelAnimationFrame
      },
      coreHooks: {
        renderWorshipTimes: () => {},
        renderLibraryTab: () => {},
        scheduleNextStationAlert: undefined
      },
      lazyHooks: {
        loadQadaLedger,
        renderTrackerQada: () => {},
        renderTasbihUI: () => {},
        scheduleNextStationAlert: undefined
      }
    },
    () => {
    state.hijri = { year: 1448, month: 7, day: 1 };
    state.activeTab = "tracker";
    state.renderedTabs.tracker = true;
    state.renderedTabs.times = false;
    state.renderedTabs.library = false;
    state.renderedTabs.calendar = false;
    const todayKey = getHijriDateKey(state.hijri);

    resetWorshipHistory();
    loadQadaLedger();
    loadTasbihState();
    captureObservedStorageSnapshot();
    ls.resetCounters();

    // 1. Cross-tab theme & contrast sync with ZERO write-backs
    ls.map.set("mafatih_theme", "dark");
    ls.map.set("mafatih_contrast", "high");
    frames.resetScheduledCount();
    handleCrossTabStorageEvent({ key: "mafatih_theme", storageArea: ls });
    handleCrossTabStorageEvent({ key: "mafatih_contrast", storageArea: ls });
    assert(frames.getScheduledCount() === 1, `Expected rapid theme+contrast events to coalesce into 1 rAF, got ${frames.getScheduledCount()}`);
    frames.flush();
    assert(docEl.getAttribute("data-theme") === "dark", `Expected data-theme=dark, got ${docEl.getAttribute("data-theme")}`);
    assert(docEl.getAttribute("data-contrast") === "high", `Expected data-contrast=high, got ${docEl.getAttribute("data-contrast")}`);
    assert(byId.get("settingsThemeToggle").checked === true, "Expected settingsThemeToggle.checked=true");
    assert(byId.get("settingsContrastToggle").checked === true, "Expected settingsContrastToggle.checked=true");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Theme/contrast storage sync must not write back (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

    // 2. Multi-key backup restore coalescing (worshipHistory, qadaLedger, tasbih, readerPrefs, collections, toggles)
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 12, tasbihSessions: 0 }
    }));
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 7, dhuhr: 2, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 1 },
      baselines: { subh: 7, dhuhr: 2, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 1 },
      dailyPace: 2,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    ls.map.set(TASBIH_STATE_KEY, JSON.stringify({
      presetId: "zahra",
      stage: 0,
      count: 15,
      completed: false,
      customTarget: 50,
      haptic: false
    }));
    ls.map.set(READER_PREFS_KEY, JSON.stringify({ fontSize: 24, lineHeight: 2.1, sepia: true }));
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [10, 20] },
      { id: "col-other", name: "أدعية الصباح", isDefault: false, items: [30] }
    ]));
    ls.map.set(TIMER_FILTERS_STORAGE_KEY, JSON.stringify({ nightPrayer: false, nawafil: true, taqibat: true, adhkar: false }));
    ls.map.set("mafatih_shuruq", "1");

    frames.resetScheduledCount();
    handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: QADA_LEDGER_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TASBIH_STATE_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: READER_PREFS_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TIMER_FILTERS_STORAGE_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: "mafatih_shuruq", storageArea: ls });
    assert(frames.getScheduledCount() === 1, `Expected 7 rapid storage events to coalesce into 1 rAF, got ${frames.getScheduledCount()}`);
    frames.flush();

    assert(state.worshipHistory[todayKey]?.stations?.subh?.done === true, "Expected worshipHistory.subh to rehydrate");
    assert(state.qadaLedger.counts.subh === 7 && state.qadaLedger.counts.dhuhr === 2, "Expected qadaLedger to rehydrate");
    assert(state.tasbih.count === 15 && state.tasbih.haptic === false, "Expected tasbih state to rehydrate");
    assert(state.readerFontSize === 24 && state.readerSepia === true, "Expected reader prefs to rehydrate");
    assert(state.collections.length === 2 && state.bookmarks.includes(20), "Expected collections & bookmarks to rehydrate");
    assert(state.showShuruq === true && byId.get("toggleShuruq").checked === true, "Expected worship toggle to rehydrate");
    assert(state.timerFilters.adhkar === false, "Expected timer filters to rehydrate");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Multi-key storage sync must not write back (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

    // 3. event.key === null (localStorage.clear()) resets all watched keys to defaults without write-back
    ls.clear();
    handleCrossTabStorageEvent({ key: null, storageArea: ls });
    frames.flush();
    assert(docEl.getAttribute("data-theme") === "light", `Expected theme reset to light after clear, got ${docEl.getAttribute("data-theme")}`);
    assert(docEl.getAttribute("data-contrast") === null, "Expected contrast attribute removed after clear");
    assert(Object.keys(state.worshipHistory).length === 0, "Expected worshipHistory cleared after event.key===null");
    assert(state.qadaLedger.counts.subh === 0, "Expected qadaLedger reset to 0 after event.key===null");
    assert(state.tasbih.count === 0 && state.tasbih.haptic === true, "Expected tasbih reset to defaults after event.key===null");
    assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Clear sync must not write back (writes=${ls.getWriteCount()})`);

    // 4. Malformed JSON & SecurityError resilience
    ls.map.set(WORSHIP_HISTORY_KEY, "{broken json");
    ls.map.set(QADA_LEDGER_KEY, "[not valid");
    ls.map.set(TASBIH_STATE_KEY, "<<<");
    handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: QADA_LEDGER_KEY, storageArea: ls });
    handleCrossTabStorageEvent({ key: TASBIH_STATE_KEY, storageArea: ls });
    frames.flush();
    assert(typeof state.worshipHistory === "object" && state.worshipHistory !== null, "Malformed worshipHistory JSON should fallback cleanly");

    ls.setThrowOnGet(true);
    handleCrossTabStorageEvent({ key: "mafatih_theme", storageArea: ls });
    reconcileStorageChangesOnVisible();
    frames.flush();
    ls.setThrowOnGet(false);

    // 5. visibilitychange catch-up sync detects background changes
    ls.clear();
    captureObservedStorageSnapshot();
    ls.resetCounters();
    ls.map.set("mafatih_theme", "dark");
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 3, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 3, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    const changed = reconcileStorageChangesOnVisible();
    frames.flush();
    assert(changed.includes("theme") && changed.includes("qadaLedger"), `Expected visibility sync to detect theme & qadaLedger, got ${changed.join(",")}`);
    assert(docEl.getAttribute("data-theme") === "dark", "Expected visibility sync to apply dark theme");
    assert(state.qadaLedger.counts.subh === 3, "Expected visibility sync to rehydrate qadaLedger");
    assert(ls.getWriteCount() === 0, "Visibility catch-up sync must not write back");

    // 6. Read-modify-write concurrent prayer completions (Tab A marks Fajr; stale Tab B marks Dhuhr; Tab B unchecks Fajr)
    ls.clear();
    resetWorshipHistory();
    loadWorshipHistory();
    // Simulate Tab A marking Fajr complete directly in localStorage while Tab B's memory is stale
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 0, tasbihSessions: 0 }
    }));
    // Stale Tab B marks Dhuhr complete (debounced until flush)
    ls.resetCounters();
    syncStationToWorshipHistory(todayKey, "dhuhr", { done: true, steps: [] });
    assert(ls.getWriteCount() === 0, `Debounced syncStationToWorshipHistory must do 0 sync writes before flush, got ${ls.getWriteCount()}`);
    flushWorshipHistorySave();
    const afterConcurrentPrayers = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(afterConcurrentPrayers[todayKey]?.stations?.subh?.done === true, "Concurrent Dhuhr write erased Tab A's Fajr completion");
    assert(afterConcurrentPrayers[todayKey]?.stations?.dhuhr?.done === true, "Concurrent Dhuhr write failed to save Dhuhr");

    // Unchecking Fajr in Tab B removes only Fajr and keeps Dhuhr intact
    syncStationToWorshipHistory(todayKey, "subh", null);
    flushWorshipHistorySave();
    const afterUncheckFajr = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(!afterUncheckFajr[todayKey]?.stations?.subh, "Unchecking Fajr did not remove Fajr");
    assert(afterUncheckFajr[todayKey]?.stations?.dhuhr?.done === true, "Unchecking Fajr erased Dhuhr");

    // 6b. 5-prayer toggle burst performs 0 sync localStorage writes/reads before flush, and 1 read + 1 write on flush
    ls.resetCounters();
    for (const pid of ["subh", "dhuhr", "asr", "maghrib", "isha"]) {
      syncStationToWorshipHistory(todayKey, pid, { done: true, steps: [] });
    }
    assert(
      ls.getWriteCount() === 0,
      `Expected 0 localStorage.setItem writes during 5-prayer burst before flush, got ${ls.getWriteCount()}`
    );
    assert(
      ls.getReadCount() === 0,
      `Expected 0 localStorage.getItem reads during 5-prayer burst before flush, got ${ls.getReadCount()}`
    );
    flushWorshipHistorySave();
    assert(
      ls.getReadCount(WORSHIP_HISTORY_KEY) === 1,
      `Expected 1 ${WORSHIP_HISTORY_KEY} read on flush after 5-prayer burst, got ${ls.getReadCount(WORSHIP_HISTORY_KEY)}`
    );
    assert(
      ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY) === 0,
      `Expected 0 ${LINKED_BACKUP_ACTIVE_KEY} reads once cached, got ${ls.getReadCount(LINKED_BACKUP_ACTIVE_KEY)}`
    );
    assert(
      ls.getWriteCount(WORSHIP_HISTORY_KEY) === 1,
      `Expected 1 ${WORSHIP_HISTORY_KEY} write on flush after 5-prayer burst, got ${ls.getWriteCount(WORSHIP_HISTORY_KEY)}`
    );

    // 6b1. Immediate loadWorshipHistory / loadProgressStore flushes pending debounced toggles, merges cross-tab edits, and stays zero-write when clean
    {
      ls.clear();
      resetWorshipHistory();
      loadWorshipHistory();
      ls.resetCounters();

      // Debounced station, fasting, excused-day, and dhikr toggles survive immediate loadWorshipHistory & loadProgressStore
      const dhikrDayKey = getIslamicDayKey() || todayKey;
      const prevDayKey = addHijriDateKeyDays(todayKey, -1);
      const fastDayKey = getFastingDayRuling(prevDayKey) === "prohibited"
        ? addHijriDateKeyDays(todayKey, -2)
        : prevDayKey;
      syncStationToWorshipHistory(todayKey, "dhuhr", { done: true, steps: [] });
      setWorshipDayFastingStatus(fastDayKey, "fasted");
      setWorshipDayExcused(todayKey, true);
      recordWorshipDhikr(7, false);
      assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 0, "Pending toggles must remain debounced before reload");

      loadWorshipHistory();
      const afterLoadHist = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(
        state.worshipHistory[todayKey]?.stations?.dhuhr?.done === true &&
        afterLoadHist[todayKey]?.stations?.dhuhr?.done === true &&
        state.worshipHistory[fastDayKey]?.fasting === "fasted" &&
        afterLoadHist[fastDayKey]?.fasting === "fasted" &&
        state.worshipHistory[todayKey]?.excused === true &&
        afterLoadHist[todayKey]?.excused === true &&
        state.worshipHistory[dhikrDayKey]?.dhikrTotal === 7 &&
        afterLoadHist[dhikrDayKey]?.dhikrTotal === 7,
        "loadWorshipHistory must flush pending station, fasting, excused-day, and dhikr toggles before reloading"
      );

      // Clean reload with no pending mutations performs zero writes
      ls.resetCounters();
      loadWorshipHistory();
      loadProgressStore();
      assert(ls.getWriteCount(WORSHIP_HISTORY_KEY) === 0, `Clean reload must perform 0 writes, got ${ls.getWriteCount(WORSHIP_HISTORY_KEY)}`);

      // Debounced toggle + concurrent cross-tab write in localStorage merges cleanly on immediate loadProgressStore
      const remoteHistory = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      remoteHistory[todayKey].stations.asr = { done: true, steps: [] };
      ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(remoteHistory));
      syncStationToWorshipHistory(todayKey, "maghrib", { done: true, steps: [] });
      loadProgressStore();
      const afterCrossTabReload = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(
        state.worshipHistory[todayKey]?.stations?.asr?.done === true &&
        state.worshipHistory[todayKey]?.stations?.maghrib?.done === true &&
        afterCrossTabReload[todayKey]?.stations?.asr?.done === true &&
        afterCrossTabReload[todayKey]?.stations?.maghrib?.done === true,
        "Immediate loadProgressStore must merge pending local toggle with concurrent cross-tab write"
      );

      // applyBackupRestore('replace') flushes pending pre-restore mutations before wiping so they cannot replay on reload
      syncStationToWorshipHistory(todayKey, "isha", { done: true, steps: [] });
      applyBackupRestore({
        data: {
          [WORSHIP_HISTORY_KEY]: {
            [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 0, tasbihSessions: 0 }
          }
        }
      }, "replace");
      loadProgressStore();
      loadWorshipHistory();
      const afterReplace = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
      assert(
        afterReplace[todayKey]?.stations?.subh?.done === true &&
        !afterReplace[todayKey]?.stations?.isha &&
        !state.worshipHistory[todayKey]?.stations?.isha,
        "applyBackupRestore('replace') must flush pending mutations before wiping so stale pre-restore toggles cannot replay"
      );
    }

    // 6b2. Shared-shell popover reuse & native dialog transition ordering
    {
      let popOpen = false, hideCalls = 0, showCalls = 0;
      const bodyHost = {
        children: [],
        appendChild(node) { node.parentNode = this; if (!this.children.includes(node)) this.children.push(node); return node; }
      };
      const prevBody = document.body;
      document.body = bodyHost;
      try {
        const fakePop = {
          id: "snack",
          hidden: true,
          parentNode: bodyHost,
          matches(sel) { return sel === ":popover-open" && popOpen; },
          showPopover() { showCalls++; popOpen = true; },
          hidePopover() { hideCalls++; popOpen = false; }
        };
        showTopLayerPopover(fakePop);
        assert(showCalls === 1 && hideCalls === 0, `First showTopLayerPopover should call showPopover once (show=${showCalls}, hide=${hideCalls})`);
        showTopLayerPopover(fakePop);
        assert(showCalls === 1 && hideCalls === 0, `Repeated showTopLayerPopover in same host must reuse open popover without hide/show thrash (show=${showCalls}, hide=${hideCalls})`);
        showTopLayerPopover(fakePop, { forcePromote: true });
        assert(showCalls === 2 && hideCalls === 1, `forcePromote must re-promote open popover (show=${showCalls}, hide=${hideCalls})`);

        const dialogEvents = [];
        let dlgHidden = true, dlgOpen = false;
        const fakeDlg = {
          isConnected: true,
          get hidden() { return dlgHidden; },
          set hidden(v) { dlgHidden = v; dialogEvents.push(`hidden=${v}`); },
          get open() { return dlgOpen; },
          appendChild(node) { node.parentNode = this; dialogEvents.push(`append:${node.id}`); return node; },
          showModal() { dlgOpen = true; dialogEvents.push("showModal"); },
          close() { dlgOpen = false; dialogEvents.push(`close(hidden=${dlgHidden})`); }
        };
        openNativeDialog(fakeDlg);
        assert(
          dialogEvents.indexOf("hidden=false") !== -1 &&
          dialogEvents.indexOf("hidden=false") < dialogEvents.indexOf("showModal"),
          `openNativeDialog must unhide before showModal (${dialogEvents.join(",")})`
        );
        closeNativeDialog(fakeDlg);
        assert(
          dialogEvents.includes("close(hidden=true)"),
          `closeNativeDialog must set dlg.hidden = true before calling dlg.close() (${dialogEvents.join(",")})`
        );
      } finally {
        document.body = prevBody;
      }
    }

    // 6c. linkedBackupActiveCache invalidates on cross-tab storage event (key or null) and visibility sync
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();
    assert(isLinkedBackupActiveCached() === false, "Expected linkedBackupActiveCache to warm as false");
    ls.map.set(LINKED_BACKUP_ACTIVE_KEY, "1");
    assert(isLinkedBackupActiveCached() === false, "Expected cached linkedBackupActive flag to stay false before invalidation");
    handleCrossTabStorageEvent({ key: LINKED_BACKUP_ACTIVE_KEY, storageArea: ls });
    assert(isLinkedBackupActiveCached() === true, "Expected storage event for LINKED_BACKUP_ACTIVE_KEY to invalidate cache");
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();
    assert(isLinkedBackupActiveCached() === false, "Expected reconcileStorageChangesOnVisible() to invalidate linkedBackupActiveCache");
    ls.map.set(LINKED_BACKUP_ACTIVE_KEY, "1");
    handleCrossTabStorageEvent({ key: null, storageArea: ls });
    frames.flush();
    assert(isLinkedBackupActiveCached() === true, "Expected storage event with key===null to invalidate linkedBackupActiveCache");
    ls.map.delete(LINKED_BACKUP_ACTIVE_KEY);
    reconcileStorageChangesOnVisible();

    // 7. Read-modify-write debounced dhikr taps + concurrent prayer completion
    ls.clear();
    resetWorshipHistory();
    loadWorshipHistory();
    ls.resetCounters();
    const dhikrDayKey = getIslamicDayKey();
    for (let i = 0; i < 5; i++) {
      recordWorshipDhikr(1, false);
    }
    assert(ls.getWriteCount() === 0, `Debounced recordWorshipDhikr must do 0 sync writes, got ${ls.getWriteCount()}`);
    // Meanwhile Tab B marks Fajr complete and adds 3 dhikr
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({
      [dhikrDayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 3, tasbihSessions: 0 }
    }));
    // Now Tab A flushes its 5 pending taps
    flushWorshipHistorySave();
    const afterDhikrFlush = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(afterDhikrFlush[dhikrDayKey]?.stations?.subh?.done === true, "Dhikr flush erased Tab B's Fajr completion");
    assert(afterDhikrFlush[dhikrDayKey]?.dhikrTotal === 8, `Expected merged dhikrTotal=8 (3+5), got ${afterDhikrFlush[dhikrDayKey]?.dhikrTotal}`);

    // 8. Read-modify-write concurrent Qada mutations
    ls.clear();
    loadQadaLedger();
    // Tab A writes subh: 4 in storage while Tab B has stale subh: 0
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 4, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 4, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    adjustQadaCategory("dhuhr", 3);
    const afterQadaMerge = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterQadaMerge.counts?.subh === 4 && afterQadaMerge.counts?.dhuhr === 3, `Concurrent Qada edit lost data: subh=${afterQadaMerge.counts?.subh}, dhuhr=${afterQadaMerge.counts?.dhuhr}`);

    // logQadaDay reads latest before decrementing
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 2, fasting: 1 },
      baselines: { subh: 5, dhuhr: 5, asr: 5, maghrib: 5, isha: 5, ayat: 2, fasting: 1 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: false,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    logQadaDay();
    const afterLogDay = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterLogDay.counts?.subh === 4 && afterLogDay.counts?.ayat === 2, `logQadaDay did not read latest storage: subh=${afterLogDay.counts?.subh}, ayat=${afterLogDay.counts?.ayat}`);

    // resetQadaLedger reads latest before resetting
    resetQadaLedger();
    const afterQadaReset = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(afterQadaReset.counts?.subh === 0 && afterQadaReset.counts?.ayat === 0, "resetQadaLedger did not clear latest storage");

    // 9. Read-modify-write concurrent Tasbih state (haptic change in Tab A preserved when stale Tab B taps and flushes)
    ls.clear();
    loadTasbihState();
    assert(state.tasbih.haptic === true, "Expected default tasbih haptic=true");
    // Tab A disables haptic in storage while Tab B still has haptic=true in memory
    ls.map.set(TASBIH_STATE_KEY, JSON.stringify({
      presetId: "zahra",
      stage: 0,
      count: 0,
      completed: false,
      customTarget: 99,
      haptic: false
    }));
    tapTasbih();
    tapTasbih();
    flushPendingTasbihPersistence();
    const afterTasbihFlush = JSON.parse(ls.getItem(TASBIH_STATE_KEY) || "{}");
    assert(afterTasbihFlush.count === 2, `Expected tasbih count=2, got ${afterTasbihFlush.count}`);
    assert(afterTasbihFlush.haptic === false, "Stale Tab B tasbih flush overwrote Tab A's haptic=false");
    assert(afterTasbihFlush.customTarget === 99, "Stale Tab B tasbih flush overwrote Tab A's customTarget=99");
    setTasbihHaptic(true);
    const afterHapticToggle = JSON.parse(ls.getItem(TASBIH_STATE_KEY) || "{}");
    assert(afterHapticToggle.haptic === true && afterHapticToggle.count === 2, "setTasbihHaptic should preserve count");

    // 10. Read-modify-write concurrent Collections
    ls.clear();
    state.collections = [{ id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [] }];
    state.bookmarks = [];
    // Tab A creates a custom collection in storage
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [] },
      { id: "col-tab-a", name: "مجموعة أ", isDefault: false, items: [7] }
    ]));
    // Stale Tab B toggles item 42 in default favorites
    toggleItemInCollection(DEFAULT_COLLECTION_ID, 42);
    const afterColToggle = JSON.parse(ls.getItem(COLLECTIONS_KEY) || "[]");
    assert(afterColToggle.some(c => c.id === "col-tab-a"), "Stale Tab B toggleItemInCollection erased Tab A's collection");
    assert(afterColToggle[0]?.items?.includes(42), "toggleItemInCollection did not save item 42");
    const createdB = createCollection("مجموعة ب");
    assert(createdB.ok === true && state.collections.length === 3, "createCollection should preserve both existing collections");

    // 11. setHijriOffset(+1 / -1) shifts Qada reconciled dates in lockstep with worshipHistory (0 duplicate pending accrual)
    ls.clear();
    state.hijriOffset = 0;
    setHijriOffset(0);
    const todayKey0 = getHijriDateKey(state.hijri);
    const prevKey0 = addHijriDateKeyDays(todayKey0, -1);
    state.worshipHistory = {
      [prevKey0]: { completed: ["subh", "dhuhr", "asr"], done: {}, dhikr: {} }
    };
    ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify(state.worshipHistory));
    const initQada = {
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 1, isha: 1, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: prevKey0,
      reconciledDates: [prevKey0]
    };
    ls.map.set(QADA_LEDGER_KEY, JSON.stringify(initQada));
    state.qadaLedger = initQada;
    setHijriOffset(1);
    const shiftedPlus = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    const expectedPlusKey = addHijriDateKeyDays(prevKey0, 1);
    assert(shiftedPlus.lastReconciledDate === expectedPlusKey, `setHijriOffset(+1) should shift lastReconciledDate to ${expectedPlusKey}, got ${shiftedPlus.lastReconciledDate}`);
    assert(Array.isArray(shiftedPlus.reconciledDates) && shiftedPlus.reconciledDates.includes(expectedPlusKey), "setHijriOffset(+1) should shift reconciledDates");
    const pendingPlus = getPendingQadaAccrual(state.worshipHistory, shiftedPlus);
    assert(pendingPlus.totalMissed === 0, `setHijriOffset(+1) should not re-flag reconciled prayers as missed (got ${pendingPlus.totalMissed})`);

    setHijriOffset(0);
    const shiftedBack = JSON.parse(ls.getItem(QADA_LEDGER_KEY) || "{}");
    assert(shiftedBack.lastReconciledDate === prevKey0, `setHijriOffset(-1 back to 0) should shift lastReconciledDate back to ${prevKey0}, got ${shiftedBack.lastReconciledDate}`);
    const pendingBack = getPendingQadaAccrual(state.worshipHistory, shiftedBack);
    assert(pendingBack.totalMissed === 0, `setHijriOffset(-1 back to 0) should report 0 duplicate missed prayers (got ${pendingBack.totalMissed})`);

    // 12. Cross-tab location & calcSettings events recompute state.hijri and reschedule sunset rollover with 0 write-backs while preserving non-today selectedDay
    const origSetTimeout = globalThis.setTimeout;
    const origClearTimeout = globalThis.clearTimeout;
    const rolloverScheduledDelays = [];
    let mockTimerSeq = 1000;
    const setActivePageConfigForTest = cfg => withMockEnv({ globals: { document: undefined } }, () => bootPage(cfg));
    withMockEnv(
      {
        globals: {
          setTimeout: (fn, delay) => {
            if (typeof delay === "number" && delay >= 1000) {
              rolloverScheduledDelays.push(delay);
              return ++mockTimerSeq;
            }
            return origSetTimeout(fn, delay);
          },
          clearTimeout: id => {
            if (typeof id === "number" && id > 1000) return;
            return origClearTimeout(id);
          }
        },
        cleanup() {
          setActivePageConfigForTest(null);
        }
      },
      () => {
      setActivePageConfigForTest({ pageId: "tracker" });
      assert(hasActivePageConfig() === true, "Test setup must activate page config before rollover test");

      const customSelected = { year: 1448, month: 1, day: 10 };
      state.hijri = { year: 1440, month: 1, day: 1 };
      state.viewHijri = { ...customSelected };
      state.selectedDay = { ...customSelected };
      rolloverScheduledDelays.length = 0;
      const writesBeforeLoc = ls.getWriteCount();
      ls.map.set("mafatih_location", JSON.stringify({ lat: 33.3152, lng: 44.3661, cityAr: "بغداد", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: "mafatih_location", newValue: ls.map.get("mafatih_location") });
      frames.flush();
      assert(ls.getWriteCount() === writesBeforeLoc, `Cross-tab location sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeLoc})`);
      assert(state.hijri.year !== 1440, "Cross-tab location sync must recompute stale state.hijri");
      assert(state.selectedDay.year === 1448 && state.selectedDay.day === 10, "Cross-tab location sync must preserve user-selected non-today selectedDay");
      assert(rolloverScheduledDelays.length === 1, `Cross-tab location sync must reschedule sunset rollover timer once when page config is active (got ${rolloverScheduledDelays.length})`);

      rolloverScheduledDelays.length = 0;
      const writesBeforeCalc = ls.getWriteCount();
      state.hijri = { year: 1440, month: 1, day: 1 };
      state.selectedDay = { year: 1440, month: 1, day: 1 };
      ls.map.set("mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi" }));
      handleCrossTabStorageEvent({ key: "mafatih_calc_settings", newValue: ls.map.get("mafatih_calc_settings") });
      frames.flush();
      assert(ls.getWriteCount() === writesBeforeCalc, `Cross-tab calcSettings sync must perform 0 storage write-backs (got ${ls.getWriteCount() - writesBeforeCalc})`);
      assert(state.hijri.year !== 1440 && state.selectedDay.year === state.hijri.year, "Cross-tab calcSettings sync must update state.hijri and today-matched selectedDay");
      assert(rolloverScheduledDelays.length === 1, `Cross-tab calcSettings sync must reschedule sunset rollover timer once when page config is active (got ${rolloverScheduledDelays.length})`);

      // When no page config is active, syncCrossTabRollover must safely skip timer scheduling without throwing
      setActivePageConfigForTest(null);
      assert(hasActivePageConfig() === false, "hasActivePageConfig() must be false when activePageConfig is null");
      rolloverScheduledDelays.length = 0;
      const writesNoConfig = ls.getWriteCount();
      ls.map.set("mafatih_location", JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: "mafatih_location", newValue: ls.map.get("mafatih_location") });
      frames.flush();
      assert(ls.getWriteCount() === writesNoConfig, "Cross-tab location sync with no active page config must perform 0 write-backs");
      assert(rolloverScheduledDelays.length === 0, `Cross-tab location sync must skip sunset rollover timer when no page config is active (got ${rolloverScheduledDelays.length})`);

      // Cross-tab location clear must transition locationStatus to "failed", clear dataset.locResolving, and remove data-sk
      const summaryEl = byId.get("settingsLocationSummary");
      docEl.dataset.locResolving = "1";
      summaryEl.setAttribute("data-sk", "");
      state.locationStatus = "resolving";
      const writesBeforeClear = ls.getWriteCount();
      ls.clear();
      handleCrossTabStorageEvent({ key: null, storageArea: ls });
      frames.flush();
      assert(state.coords === null && state.locationStatus === "failed", `Cross-tab storage clear must set locationStatus='failed' (got ${state.locationStatus})`);
      assert(docEl.dataset.locResolving === undefined, `Cross-tab storage clear must clear dataset.locResolving (got ${docEl.dataset.locResolving})`);
      assert(!summaryEl.hasAttribute("data-sk"), "Cross-tab storage clear must remove data-sk from #settingsLocationSummary");
      assert(ls.getWriteCount() === writesBeforeClear, "Cross-tab location clear must perform 0 write-backs");

      // Cross-tab valid coordinates must restore locationStatus="resolved"
      ls.map.set(LOCATION_STORAGE_KEY, JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
      handleCrossTabStorageEvent({ key: LOCATION_STORAGE_KEY, storageArea: ls });
      frames.flush();
      assert(state.locationStatus === "resolved" && state.coords?.lat === 31.9996, `Cross-tab valid location sync must preserve locationStatus='resolved' (got ${state.locationStatus})`);
      }
    );

    // 13. Cross-tab worshipToggles refreshes active tracker, marks inactive tracker dirty, invalidates worship cache, and performs 0 write-backs
    {
      let trackerRenderCalls = 0;
      withMockEnv(
        {
          state: ["activeTab", "renderedTabs", "dirtyTabs", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
          lazyHooks: {
            renderTrackerTab: () => { trackerRenderCalls += 1; }
          }
        },
        () => {
          // Active tracker tab
          doc.body.dataset.page = "tracker";
          state.activeTab = "tracker";
          state.renderedTabs.tracker = true;
          state.renderedTabs.times = false;
          state.dirtyTabs.tracker = false;
          state.stations = [{ id: "subh", isCore: true }];
          state.showAsrFadila = false;
          state.showIshaOpt = false;
          const writesBeforeActive = ls.getWriteCount();

          ls.map.set("mafatih_asr_fadila", "1");
          handleCrossTabStorageEvent({ key: "mafatih_asr_fadila", storageArea: ls });
          frames.flush();

          assert(state.showAsrFadila === true, "Cross-tab worshipToggles must update state.showAsrFadila");
          assert(state.stations.length === 0, "Cross-tab worshipToggles must invalidate worship cache (state.stations cleared)");
          assert(trackerRenderCalls === 1, `Cross-tab worshipToggles on active tracker must render tracker once (got ${trackerRenderCalls})`);
          assert(ls.getWriteCount() === writesBeforeActive, `Cross-tab worshipToggles on active tracker must perform 0 write-backs (got ${ls.getWriteCount() - writesBeforeActive})`);

          // Inactive tracker tab (e.g. settings page)
          trackerRenderCalls = 0;
          doc.body.dataset.page = "settings";
          state.activeTab = "settings";
          state.renderedTabs.tracker = false;
          state.renderedTabs.times = false;
          state.dirtyTabs.tracker = false;
          state.stations = [{ id: "subh", isCore: true }];
          const writesBeforeInactive = ls.getWriteCount();

          ls.map.set("mafatih_isha_opt", "1");
          handleCrossTabStorageEvent({ key: "mafatih_isha_opt", storageArea: ls });
          frames.flush();

          assert(state.showIshaOpt === true, "Cross-tab worshipToggles must update state.showIshaOpt");
          assert(state.stations.length === 0, "Cross-tab worshipToggles on inactive tracker must still invalidate worship cache");
          assert(trackerRenderCalls === 0, `Cross-tab worshipToggles on inactive tracker must not render tracker immediately (got ${trackerRenderCalls})`);
          assert(state.dirtyTabs.tracker === true, "Cross-tab worshipToggles on inactive tracker must mark state.dirtyTabs.tracker = true");
          assert(ls.getWriteCount() === writesBeforeInactive, `Cross-tab worshipToggles on inactive tracker must perform 0 write-backs (got ${ls.getWriteCount() - writesBeforeInactive})`);
        }
      );
      doc.body.dataset.page = "tracker";
    }

    // 14. Cross-tab alert rescheduling & SW sync on non-times pages across location, calcSettings, hijriOffset, worshipToggles, and per-day excused changes
    {
      const alertScheduleCalls = [];
      const swSyncCalls = [];
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
      withMockEnv(
        {
          globals: {
            Notification: { permission: "granted" },
            navigator: {
              serviceWorker: {
                controller: { postMessage() {} },
                ready: Promise.resolve({ active: { postMessage() {} } })
              }
            }
          },
          state: ["activeTab", "renderedTabs", "dirtyTabs", "alertPrefs", "excusedPauseActive", "worshipHistory", "hijriOffset", "hijri", "viewHijri", "selectedDay", "coords", "location", "cityTimeZone", "calcSettings", "stations", "showShuruq", "showAsrFadila", "showIshaOpt"],
          coreHooks: {
            isWorshipCacheValid: () => false,
            buildWorshipStations: () => [fakeStation],
            syncScheduleToServiceWorker: (_ref, core, force) => {
              swSyncCalls.push({ force: Boolean(force), coreCount: core.length });
              return { stations: core };
            }
          },
          lazyHooks: {
            scheduleNextStationAlert: (_now, stations) => {
              alertScheduleCalls.push({ count: Array.isArray(stations) ? stations.length : -1 });
            }
          }
        },
        () => {
          doc.body.dataset.page = "settings";
          state.activeTab = "settings";
          state.renderedTabs.times = false;
          state.renderedTabs.tracker = false;
          state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
          state.excusedPauseActive = false;
          state.worshipHistory = {};
          ls.map.set(WORSHIP_HISTORY_KEY, JSON.stringify({}));
          // Establish baseline excused signature in cross-tab-sync
          handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
          frames.flush();
          alertScheduleCalls.length = 0;
          swSyncCalls.length = 0;

          const checkDomainResync = (label, key, value) => {
            const prevSched = alertScheduleCalls.length;
            const prevSw = swSyncCalls.length;
            const prevWrites = ls.getWriteCount();
            ls.map.set(key, value);
            handleCrossTabStorageEvent({ key, storageArea: ls });
            frames.flush();
            assert(alertScheduleCalls.length === prevSched + 1, `Cross-tab ${label} on non-times page must reschedule in-page alert (got +${alertScheduleCalls.length - prevSched})`);
            assert(swSyncCalls.length === prevSw + 1 && swSyncCalls[swSyncCalls.length - 1].force === true, `Cross-tab ${label} on non-times page must force-sync SW schedule (got +${swSyncCalls.length - prevSw})`);
            assert(ls.getWriteCount() === prevWrites, `Cross-tab ${label} resync must perform 0 storage write-backs`);
          };

          checkDomainResync("location", "mafatih_location", JSON.stringify({ lat: 31.9996, lng: 44.3148, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" }));
          checkDomainResync("calcSettings", "mafatih_calc_settings", JSON.stringify({ method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 3 } }));
          checkDomainResync("hijriOffset", "mafatih_hijri_offset", "1");
          checkDomainResync("worshipToggles", "mafatih_asr_fadila", "0");

          // Per-day excused flag added while excusedPauseActive stays false
          checkDomainResync(
            "worshipHistory per-day excused=true",
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: {}, dhikrTotal: 0, tasbihSessions: 0, excused: true } })
          );

          // Non-excused worshipHistory edit must NOT trigger redundant alert resync
          const schedBeforeNonExcused = alertScheduleCalls.length;
          const swBeforeNonExcused = swSyncCalls.length;
          ls.map.set(
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0, excused: true } })
          );
          handleCrossTabStorageEvent({ key: WORSHIP_HISTORY_KEY, storageArea: ls });
          frames.flush();
          assert(alertScheduleCalls.length === schedBeforeNonExcused && swSyncCalls.length === swBeforeNonExcused,
            "Cross-tab non-excused worshipHistory update must not trigger redundant alert/SW resync");

          // Per-day excused flag removed while excusedPauseActive stays false
          checkDomainResync(
            "worshipHistory per-day excused removed",
            WORSHIP_HISTORY_KEY,
            JSON.stringify({ [todayKey]: { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 5, tasbihSessions: 0 } })
          );

          // Graceful fallback when scheduleNextStationAlert is absent on non-times page
          lazyHooks.scheduleNextStationAlert = undefined;
          coreHooks.scheduleNextStationAlert = undefined;
          const swBeforeFallback = swSyncCalls.length;
          ls.map.set("mafatih_shuruq", "0");
          handleCrossTabStorageEvent({ key: "mafatih_shuruq", storageArea: ls });
          frames.flush();
          assert(swSyncCalls.length === swBeforeFallback + 1 && swSyncCalls[swSyncCalls.length - 1].force === true,
            "Cross-tab resync without scheduleNextStationAlert must not throw and must still trigger SW sync");
        }
      );
      doc.body.dataset.page = "tracker";
    }

    // 15. Cross-tab unified-only LOCATION_SETTINGS_KEY update reloads state.calcSettings with 0 write-backs (storage event + visibility reconciliation)
    {
      const schedMethods = [];
      const swMethods = [];
      const fakeStation = { id: "subh", isCore: true, time: new Date(Date.now() + 60000) };
      withMockEnv(
        {
          globals: {
            Notification: { permission: "granted" },
            navigator: {
              serviceWorker: {
                controller: { postMessage() {} },
                ready: Promise.resolve({ active: { postMessage() {} } })
              }
            }
          },
          state: ["activeTab", "renderedTabs", "dirtyTabs", "alertPrefs", "coords", "location", "cityTimeZone", "calcSettings", "stations"],
          coreHooks: {
            isWorshipCacheValid: () => false,
            buildWorshipStations: () => [fakeStation],
            syncScheduleToServiceWorker: (_ref, _core, force) => {
              swMethods.push({ method: state.calcSettings?.method, force: Boolean(force) });
              return { stations: [fakeStation] };
            }
          },
          lazyHooks: {
            scheduleNextStationAlert: () => {
              schedMethods.push(state.calcSettings?.method);
            }
          }
        },
        () => {
          doc.body.dataset.page = "times";
          state.activeTab = "times";
          state.renderedTabs.times = true;
          state.alertPrefs = { enabled: true, fajr: true, dhuhr: true, maghrib: true };
          state.calcSettings = { method: "Jafari", highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, nightPrayer: 0 } };
          ls.map.delete(LOCATION_STORAGE_KEY);
          ls.map.delete(CALC_SETTINGS_KEY);
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 33.3152,
            lng: 44.3661,
            cityAr: "بغداد",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Jafari",
            highLatitudeRule: "recommended",
            madhab: "Shafi"
          }));
          captureObservedStorageSnapshot();
          ls.resetCounters();

          // 15a. handleCrossTabStorageEvent on unified LOCATION_SETTINGS_KEY updates state.calcSettings before alert resync
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 31.9996,
            lng: 44.3148,
            cityAr: "النجف",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Tehran",
            highLatitudeRule: "recommended",
            madhab: "Shafi",
            adjustments: { fajr: 2 }
          }));
          handleCrossTabStorageEvent({ key: LOCATION_SETTINGS_KEY, storageArea: ls });
          frames.flush();
          assert(state.location.cityAr === "النجف", `Unified LOCATION_SETTINGS_KEY storage event must update location (got ${state.location?.cityAr})`);
          assert(state.calcSettings.method === "Tehran" && state.calcSettings.adjustments?.fajr === 2, `Unified LOCATION_SETTINGS_KEY storage event must reload state.calcSettings (got ${state.calcSettings?.method}, fajr=${state.calcSettings?.adjustments?.fajr})`);
          assert(schedMethods[schedMethods.length - 1] === "Tehran", `Foreground alert resync must see updated Tehran calcSettings (got ${schedMethods[schedMethods.length - 1]})`);
          assert(swMethods[swMethods.length - 1]?.method === "Tehran" && swMethods[swMethods.length - 1]?.force === true, `SW alert resync must see updated Tehran calcSettings with force=true (got ${JSON.stringify(swMethods[swMethods.length - 1])})`);
          assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Unified LOCATION_SETTINGS_KEY storage event must perform 0 write-backs (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);

          // 15b. reconcileStorageChangesOnVisible on unified LOCATION_SETTINGS_KEY updates state.calcSettings with 0 write-backs
          ls.map.set(LOCATION_SETTINGS_KEY, JSON.stringify({
            version: 1,
            lat: 32.616,
            lng: 44.0249,
            cityAr: "كربلاء",
            countryAr: "العراق",
            tz: "Asia/Baghdad",
            source: "catalog",
            method: "Karachi",
            highLatitudeRule: "recommended",
            madhab: "Shafi",
            adjustments: { maghrib: -3 }
          }));
          const visChanged = reconcileStorageChangesOnVisible();
          frames.flush();
          assert(visChanged.includes("location"), `Visibility sync must detect unified LOCATION_SETTINGS_KEY change (got ${visChanged.join(",")})`);
          assert(state.location.cityAr === "كربلاء", `Unified LOCATION_SETTINGS_KEY visibility sync must update location (got ${state.location?.cityAr})`);
          assert(state.calcSettings.method === "Karachi" && state.calcSettings.adjustments?.maghrib === -3, `Unified LOCATION_SETTINGS_KEY visibility sync must reload state.calcSettings (got ${state.calcSettings?.method}, maghrib=${state.calcSettings?.adjustments?.maghrib})`);
          assert(schedMethods[schedMethods.length - 1] === "Karachi", `Visibility alert resync must see updated Karachi calcSettings (got ${schedMethods[schedMethods.length - 1]})`);
          assert(swMethods[swMethods.length - 1]?.method === "Karachi" && swMethods[swMethods.length - 1]?.force === true, `Visibility SW alert resync must see updated Karachi calcSettings with force=true`);
          assert(ls.getWriteCount() === 0 && ls.getRemoveCount() === 0, `Unified LOCATION_SETTINGS_KEY visibility sync must perform 0 write-backs (writes=${ls.getWriteCount()}, removes=${ls.getRemoveCount()})`);
        }
      );
      doc.body.dataset.page = "tracker";
    }
    }
  );

  await runColdExcusedVisibilitySync(assert);
  await runColdExcusedToggleSync(assert);
}

async function runAsyncTzSyncChecks(assert) {
  const ls = createMockStorage();
  const { doc } = createMockDocument({ page: "settings", elements: [] });

  const gpsCases = [
    { name: "Zabol", lat: 31.0294, lng: 61.4974, cityAr: "زابل", countryAr: "إيران", expectedTz: "Asia/Tehran" },
    { name: "Dakhla", lat: 23.6848, lng: -15.9570, cityAr: "الداخلة", countryAr: "المغرب", expectedTz: "Africa/Casablanca" },
    { name: "Laayoune", lat: 27.1536, lng: -13.2033, cityAr: "العيون", countryAr: "المغرب", expectedTz: "Africa/Casablanca" }
  ];

  await withMockEnv(
    {
      stateKeys: [
        "location",
        "coords",
        "cities",
        "locationNeedsMigration",
        "onlineGeocodingEnabled",
        "activeTab",
        "dataLoaded",
        "renderedTabs",
        "dirtyTabs"
      ],
      cleanup() {
        bootPage(null);
      }
    },
    async () => {
    // 1. GPS Nominatim timezone refinement cases
    for (const c of gpsCases) {
      let invalidateCalls = 0;
      let loadHijriCalls = 0;
      let dayMatchClearCalls = 0;
      let loadProgressCalls = 0;
      let alertSyncCalls = 0;
      let lastAlertSyncOpts = null;
      let rolloverScheduled = 0;
      let renderWorshipCalls = 0;

      const origLoadHijri = coreHooks.loadHijriDate;
      const origDayMatchClear = coreHooks.dayMatchCache.clear.bind(coreHooks.dayMatchCache);

      await withMockEnv(
        {
          globals: {
            localStorage: ls,
            document: doc,
            setTimeout: (fn, delay) => {
              const src = typeof fn === "function" ? fn.toString() : "";
              if (src.includes("syncHijriRollover")) {
                rolloverScheduled += 1;
                return 1;
              }
              if (delay <= 1500 && typeof fn === "function") {
                Promise.resolve().then(fn);
              }
              return 1;
            },
            clearTimeout: () => {},
            navigator: {
              onLine: true,
              geolocation: {
                getCurrentPosition(success) {
                  success({ coords: { latitude: c.lat, longitude: c.lng } });
                }
              }
            },
            fetch: async url => {
              if (String(url).includes("nominatim")) {
                return {
                  ok: true,
                  json: async () => ({
                    lat: String(c.lat),
                    lon: String(c.lng),
                    address: { city: c.cityAr, country: c.countryAr }
                  })
                };
              }
              return { ok: false, status: 404, json: async () => ({}) };
            }
          },
          coreHooks: {
            invalidateWorshipCache: () => { invalidateCalls += 1; },
            loadHijriDate: (...args) => {
              loadHijriCalls += 1;
              origLoadHijri(...args);
            },
            dayMatchCache: {
              clear: () => {
                dayMatchClearCalls += 1;
                origDayMatchClear();
              }
            },
            loadProgressStore: () => { loadProgressCalls += 1; },
            renderWorshipTimes: () => { renderWorshipCalls += 1; },
            triggerBackgroundAlertSync: opts => {
              alertSyncCalls += 1;
              lastAlertSyncOpts = opts;
            },
            syncLocationUI: () => {}
          }
        },
        async () => {
          bootPage({ pageId: "settings" });
          state.activeTab = "settings";
          state.onlineGeocodingEnabled = true;
          state.renderedTabs.tracker = false;
          state.dataLoaded = false;

          // Trigger GPS; initial applyLocationUpdate runs synchronously inside getCurrentPosition
          requestGPS(false, false);

          // Reset counters after initial synchronous applyLocationUpdate to isolate async Nominatim refinement
          const initialTz = state.location.tz;
          assert(initialTz && initialTz !== c.expectedTz, `${c.name}: expected initial pre-refinement tz to differ from ${c.expectedTz}, got ${initialTz}`);
          invalidateCalls = 0;
          loadHijriCalls = 0;
          dayMatchClearCalls = 0;
          loadProgressCalls = 0;
          alertSyncCalls = 0;
          lastAlertSyncOpts = null;
          rolloverScheduled = 0;
          renderWorshipCalls = 0;
          state.dirtyTabs.tracker = false;
          state.dirtyTabs.calendar = false;

          await flushMicrotasks();

          assert(state.location.tz === c.expectedTz, `${c.name}: expected refined tz ${c.expectedTz}, got ${state.location.tz}`);
          assert(invalidateCalls === 1, `${c.name}: expected 1 invalidateWorshipCache after tz refinement, got ${invalidateCalls}`);
          assert(loadHijriCalls === 1, `${c.name}: expected 1 loadHijriDate after tz refinement, got ${loadHijriCalls}`);
          assert(rolloverScheduled >= 1, `${c.name}: expected sunset rollover scheduled via loadHijriDate, got ${rolloverScheduled}`);
          assert(dayMatchClearCalls === 1, `${c.name}: expected 1 dayMatchCache.clear after tz refinement, got ${dayMatchClearCalls}`);
          assert(loadProgressCalls === 1, `${c.name}: expected 1 loadProgressStore after tz refinement, got ${loadProgressCalls}`);
          assert(alertSyncCalls === 1 && lastAlertSyncOpts?.force === true, `${c.name}: expected triggerBackgroundAlertSync({ force: true }), got calls=${alertSyncCalls}`);
          assert(state.dirtyTabs.tracker === true, `${c.name}: expected dirtyTabs.tracker=true`);
          assert(state.dirtyTabs.calendar === true, `${c.name}: expected dirtyTabs.calendar=true when dataLoaded=false`);
          assert(renderWorshipCalls === 1, `${c.name}: expected 1 renderWorshipTimes call, got ${renderWorshipCalls}`);
        }
      );
    }

    // 2. stillSameGps guard: stale Nominatim response must NOT overwrite newer location or sync
    {
      let syncEffectsCalls = 0;
      let resolveFetch;
      const fetchPromise = new Promise(resolve => { resolveFetch = resolve; });

      await withMockEnv(
        {
          globals: {
            localStorage: ls,
            document: doc,
            setTimeout: (fn, delay) => {
              if (delay <= 1500 && typeof fn === "function") Promise.resolve().then(fn);
              return 1;
            },
            clearTimeout: () => {},
            navigator: {
              onLine: true,
              geolocation: {
                getCurrentPosition(success) {
                  success({ coords: { latitude: 31.0294, longitude: 61.4974 } });
                }
              }
            },
            fetch: () => fetchPromise
          },
          coreHooks: {
            syncLocationTimezoneEffects: () => { syncEffectsCalls += 1; },
            syncLocationUI: () => {}
          }
        },
        async () => {
          state.onlineGeocodingEnabled = true;
          requestGPS(false, false);
          syncEffectsCalls = 0;

          // User manually selects London before Nominatim resolves
          state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "catalog" };
          resolveFetch({ ok: true, json: async () => ({ lat: "31.0294", lon: "61.4974", address: { city: "زابل", country: "إيران" } }) });
          await flushMicrotasks();

          assert(state.location.cityAr === "لندن" && state.location.tz === "Europe/London",
            "stillSameGps guard must prevent stale Nominatim response from overwriting newer location");
          assert(syncEffectsCalls === 0,
            `stillSameGps guard must skip syncLocationTimezoneEffects for stale response (got ${syncEffectsCalls})`);
        }
      );
    }

    // 3. Unchanged-timezone GPS Nominatim update is a no-op for syncLocationTimezoneEffects
    {
      let syncEffectsCalls = 0;
      await withMockEnv(
        {
          globals: {
            localStorage: ls,
            document: doc,
            setTimeout: (fn, delay) => {
              if (delay <= 1500 && typeof fn === "function") Promise.resolve().then(fn);
              return 1;
            },
            clearTimeout: () => {},
            navigator: {
              onLine: true,
              geolocation: {
                getCurrentPosition(success) {
                  success({ coords: { latitude: 32.0, longitude: 44.336 } });
                }
              }
            },
            fetch: async () => ({
              ok: true,
              json: async () => ({ lat: "32.0", lon: "44.336", address: { city: "النجف", country: "العراق" } })
            })
          },
          coreHooks: {
            syncLocationTimezoneEffects: () => { syncEffectsCalls += 1; },
            syncLocationUI: () => {}
          }
        },
        async () => {
          state.onlineGeocodingEnabled = true;
          requestGPS(false, false);
          assert(state.location.tz === "Asia/Baghdad", `Expected initial Najaf tz Asia/Baghdad, got ${state.location.tz}`);
          syncEffectsCalls = 0;

          await flushMicrotasks();

          assert(state.location.cityAr === "النجف", "Expected city label updated from Nominatim");
          assert(syncEffectsCalls === 0, `Unchanged-timezone GPS update must not call syncLocationTimezoneEffects (got ${syncEffectsCalls})`);
        }
      );
    }

    // 4. migrateLegacyLocationIfNeeded on non-times page (renderWorshipTimes is _noop)
    {
      let invalidateCalls = 0;
      let loadHijriCalls = 0;
      let dayMatchClearCalls = 0;
      let loadProgressCalls = 0;
      let alertSyncCalls = 0;
      let lastAlertSyncOpts = null;
      let rolloverScheduled = 0;
      const origLoadHijri = coreHooks.loadHijriDate;
      const origDayMatchClear = coreHooks.dayMatchCache.clear.bind(coreHooks.dayMatchCache);

      withMockEnv(
        {
          globals: {
            localStorage: ls,
            document: doc,
            setTimeout: (fn, delay) => {
              if (delay >= 1000) rolloverScheduled += 1;
              return 1;
            },
            clearTimeout: () => {}
          },
          coreHooks: {
            invalidateWorshipCache: () => { invalidateCalls += 1; },
            loadHijriDate: (...args) => {
              loadHijriCalls += 1;
              origLoadHijri(...args);
            },
            dayMatchCache: {
              clear: () => {
                dayMatchClearCalls += 1;
                origDayMatchClear();
              }
            },
            loadProgressStore: () => { loadProgressCalls += 1; },
            renderWorshipTimes: () => {},
            triggerBackgroundAlertSync: opts => {
              alertSyncCalls += 1;
              lastAlertSyncOpts = opts;
            },
            syncLocationUI: () => {}
          },
          lazyHooks: {
            findNearestCity
          }
        },
        () => {
          bootPage({ pageId: "settings" });
          state.activeTab = "settings";
          state.renderedTabs.tracker = false;
          state.dirtyTabs.tracker = false;
          state.dirtyTabs.calendar = false;
          state.dataLoaded = false;
          state.cities = [
            { id: "london", cityAr: "لندن", countryAr: "المملكة المتحدة", lat: 51.5074, lng: -0.1278, tz: "Europe/London" }
          ];
          state.location = { lat: 51.51, lng: -0.13, cityAr: "", countryAr: "", tz: "", source: "gps" };
          state.coords = { lat: 51.51, lng: -0.13 };
          state.locationNeedsMigration = true;

          const migrated = coreHooks.migrateLegacyLocationIfNeeded();
          assert(migrated === true, "migrateLegacyLocationIfNeeded should return true");
          assert(state.location.tz === "Europe/London", `Expected migrated tz Europe/London, got ${state.location.tz}`);
          assert(invalidateCalls === 1, `Legacy migration must call invalidateWorshipCache once, got ${invalidateCalls}`);
          assert(loadHijriCalls === 1, `Legacy migration must call loadHijriDate once, got ${loadHijriCalls}`);
          assert(rolloverScheduled >= 1, `Legacy migration must schedule sunset rollover, got ${rolloverScheduled}`);
          assert(dayMatchClearCalls === 1, `Legacy migration must clear dayMatchCache once, got ${dayMatchClearCalls}`);
          assert(loadProgressCalls === 1, `Legacy migration must call loadProgressStore once, got ${loadProgressCalls}`);
          assert(alertSyncCalls === 1 && lastAlertSyncOpts?.force === true, `Legacy migration on non-times page must call triggerBackgroundAlertSync({ force: true }), got ${alertSyncCalls}`);
          assert(state.dirtyTabs.tracker === true && state.dirtyTabs.calendar === true, "Legacy migration must mark tracker and calendar dirty");

          // 5. Unchanged-timezone legacy migration no-op
          invalidateCalls = 0;
          loadHijriCalls = 0;
          alertSyncCalls = 0;
          state.location = { lat: 51.51, lng: -0.13, cityAr: "", countryAr: "", tz: "Europe/London", source: "gps" };
          state.locationNeedsMigration = true;
          const migratedSameTz = coreHooks.migrateLegacyLocationIfNeeded();
          assert(migratedSameTz === true, "migrateLegacyLocationIfNeeded with existing tz should still migrate city label");
          assert(state.location.cityAr === "لندن", "Expected migrated city label لندن");
          assert(invalidateCalls === 0 && loadHijriCalls === 0 && alertSyncCalls === 0,
            `Unchanged-timezone legacy migration must be a no-op for timezone sync (invalidate=${invalidateCalls}, hijri=${loadHijriCalls}, alert=${alertSyncCalls})`);
        }
      );
    }

    // 6. Subpage bootPage default IP geolocation (tracker, calendar, library enabled; aml & parallelIpGeo:false excluded) + post-Maghrib rollover & Fajr timer arming
    {
      const trackerSrc = readText("assets/js/pages/tracker.js");
      assert(
        /onLocationUpdated\s*\(\s*\)\s*\{[\s\S]*?scheduleNextFajrRefresh\s*\(/.test(trackerSrc),
        "assets/js/pages/tracker.js must register onLocationUpdated() calling scheduleNextFajrRefresh()"
      );
      assert(typeof coreHooks.autoDetectLocationByIpIfUnset === "function", "coreHooks.autoDetectLocationByIpIfUnset must be registered");

      const RealDate = Date;
      const fixedNowMs = RealDate.parse("2026-12-21T16:30:00Z");
      class FixedPostMaghribDate extends RealDate {
        constructor(...args) {
          super(...(args.length ? args : [fixedNowMs]));
        }
        static now() { return fixedNowMs; }
        static [Symbol.hasInstance](v) { return v instanceof RealDate; }
      }

      const unsetLoc = () => ({ lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" });
      const baghdadIpPayload = { latitude: 33.3152, longitude: 44.3661, city: "Baghdad", country: "Iraq", timezone: "Asia/Baghdad" };

      for (const pageId of ["tracker", "calendar", "library", "aml", "tracker-omitted", "tracker-optout"]) {
        const freshLs = createMockStorage();
        const isOptOut = pageId === "tracker-optout";
        const isOmitted = pageId === "tracker-omitted";
        const effectivePageId = (isOptOut || isOmitted) ? "tracker" : pageId;
        const shouldGeo = pageId === "tracker";
        const { doc: subDoc, byId: subById } = createMockDocument({ page: effectivePageId, elements: ["trackerObligatoryGrid"] });
        let ipFetchCalls = 0;
        let onLocationUpdatedCalls = 0;
        let fajrTimerArmed = false;
        let rolloverTimerArmed = false;
        let calendarRenderCalls = 0;
        let libraryRenderCalls = 0;
        let clearMonthlyCalls = 0;
        let capturedIpGeoTask = null;

        await withMockEnv(
          {
            stateKeys: ["location", "coords", "locationStatus", "hijri", "hijriOffset", "viewHijri", "selectedDay", "activeTab", "renderedTabs", "dirtyTabs", "onlineGeocodingEnabled", "dataLoaded"],
            globals: {
              Date: FixedPostMaghribDate,
              process: undefined,
              window: { location: { protocol: "https:", search: "", hash: "" }, addEventListener: () => {} },
              localStorage: freshLs,
              document: subDoc,
              navigator: { onLine: true },
              setTimeout: (fn, delay) => {
                const src = typeof fn === "function" ? fn.toString() : "";
                if (src.includes("syncHijriRollover")) rolloverTimerArmed = true;
                return 1;
              },
              clearTimeout: () => {},
              fetch: async url => {
                if (String(url).includes("geojs.io")) {
                  ipFetchCalls += 1;
                  return { ok: true, json: async () => baghdadIpPayload };
                }
                return { ok: false, status: 404, json: async () => ({}) };
              }
            },
            coreHooks: {
              renderWorshipTimes: () => {},
              renderTrackerTab: () => {},
              renderCalendarPage: () => { calendarRenderCalls += 1; },
              renderLibraryTab: () => { libraryRenderCalls += 1; },
              triggerBackgroundAlertSync: () => {},
              syncLocationUI: () => {}
            },
            lazyHooks: {
              clearMonthlyTimetableCache: () => { clearMonthlyCalls += 1; }
            }
          },
          async () => {
            state.location = unsetLoc();
            state.coords = null;
            state.locationStatus = "resolving";
            state.onlineGeocodingEnabled = true;
            state.hijriOffset = 0;
            state.dataLoaded = true;
            state.renderedTabs = { times: false, calendar: false, library: false, tracker: false };
            state.dirtyTabs = { calendar: false, library: false, tracker: false };
            state.stations = [];
            state.trackerSelectedDateKey = null;

            const obGrid = subById.get("trackerObligatoryGrid");
            if (effectivePageId === "tracker" && shouldGeo) {
              renderTrackerChecklist(new Date());
              const beforeTimeCount = (obGrid.children || []).filter(c => String(c.innerHTML || "").includes("tracker-prayer-time")).length;
              assert(
                beforeTimeCount === 0,
                `Before IP geolocation resolves on tracker, obligatory prayer times must be empty (got ${beforeTimeCount})`
              );
            }

            let hijriBeforeGeo = null;
            bootPage({
              pageId: effectivePageId,
              ...(shouldGeo ? { parallelIpGeo: true } : isOptOut ? { parallelIpGeo: false } : {}),
              catalogNeeds: { index: false, schedule: false, buckets: false },
              onRender() {
                if (effectivePageId in state.renderedTabs) state.renderedTabs[effectivePageId] = true;
                if (state.hijri) hijriBeforeGeo = getHijriDateKey(state.hijri);
              },
              onAfterBoot(ctx) {
                capturedIpGeoTask = ctx?.ipGeoTask || null;
              },
              onLocationUpdated() {
                onLocationUpdatedCalls += 1;
                if (effectivePageId === "tracker") {
                  const b = getSunsetBoundaries(new Date(), state.coords, state.calcSettings || DEFAULT_CALC_SETTINGS, getActiveTimeZone());
                  if (b && (b.fajr || b.nextFajr)) fajrTimerArmed = true;
                }
              }
            });

            if (capturedIpGeoTask) await capturedIpGeoTask;
            await flushMicrotasks(12);

            if (shouldGeo) {
              assert(ipFetchCalls >= 1, `${pageId}: expected opt-in bootPage IP geolocation fetch (got ${ipFetchCalls})`);
              assert(state.coords && Math.abs(state.coords.lat - 33.3152) < 0.01, `${pageId}: expected Baghdad coords persisted after IP geo`);
              assert(Boolean(freshLs.getItem(LOCATION_STORAGE_KEY)), `${pageId}: expected resolved IP location persisted to localStorage`);
              assert(onLocationUpdatedCalls >= 1, `${pageId}: expected onLocationUpdated hook invoked (got ${onLocationUpdatedCalls})`);
              assert(clearMonthlyCalls >= 1, `${pageId}: expected clearMonthlyTimetableCache invoked (got ${clearMonthlyCalls})`);
              assert(hijriBeforeGeo === "1448-07-12", `${pageId}: expected pre-geo post-Maghrib Hijri 1448-07-12, got ${hijriBeforeGeo}`);
              assert(getHijriDateKey(state.hijri) === "1448-07-13", `${pageId}: expected post-geo post-Maghrib Hijri 1448-07-13, got ${getHijriDateKey(state.hijri)}`);
              assert(rolloverTimerArmed === true, `${pageId}: expected sunset rollover timer scheduled after IP geo`);
              state.stations = [];
              obGrid.children.length = 0;
              renderTrackerChecklist(new Date());
              const afterTimeCount = (obGrid.children || []).filter(c => String(c.innerHTML || "").includes("tracker-prayer-time")).length;
              assert(
                afterTimeCount === 5,
                `tracker: expected all 5 obligatory prayer times populated after IP geolocation (got ${afterTimeCount})`
              );
              assert(fajrTimerArmed === true, "tracker: expected Fajr refresh boundary available in onLocationUpdated");
            } else {
              assert(ipFetchCalls === 0, `${pageId}: expected 0 IP geolocation fetches (got ${ipFetchCalls})`);
              assert(capturedIpGeoTask === null, `${pageId}: expected ipGeoTask === null`);
              assert(state.coords === null, `${pageId}: expected state.coords to remain null`);
              assert(state.locationStatus === "failed", `${pageId}: expected state.locationStatus === 'failed' so data-loc-resolving does not stick (got ${state.locationStatus})`);
            }
          }
        );
      }

      // 6b. Opening the location modal with unset location triggers autoDetectLocationByIpIfUnset when online & enabled
      {
        const modalLs = createMockStorage();
        const { doc: modalDoc } = createMockDocument({ page: "calendar", elements: ["dlgTitle", "dlgBody", "modalRoot"] });
        let modalIpFetches = 0;
        await withMockEnv(
          {
            stateKeys: ["location", "coords", "locationStatus", "onlineGeocodingEnabled", "locationDialogOpen"],
            globals: {
              window: { location: { protocol: "https:", search: "", hash: "" }, addEventListener: () => {} },
              localStorage: modalLs,
              document: modalDoc,
              navigator: { onLine: true },
              fetch: async url => {
                if (String(url).includes("geojs.io")) {
                  modalIpFetches += 1;
                  return { ok: true, json: async () => baghdadIpPayload };
                }
                return { ok: false, status: 404, json: async () => ({}) };
              }
            },
            coreHooks: {
              resetSharedModalState: () => {},
              showModal: () => {},
              syncLocationUI: () => {},
              renderWorshipTimes: () => {},
              triggerBackgroundAlertSync: () => {}
            }
          },
          async () => {
            state.location = unsetLoc();
            state.coords = null;
            state.locationStatus = "failed";
            state.onlineGeocodingEnabled = true;
            const { openLocationModal } = await import("../../assets/js/location-hub.js");
            openLocationModal(null);
            await flushMicrotasks(12);
            assert(modalIpFetches >= 1, `openLocationModal with unset location must trigger IP geolocation (got ${modalIpFetches})`);
            assert(state.coords && Math.abs(state.coords.lat - 33.3152) < 0.01, "openLocationModal IP geolocation must resolve coordinates");
          }
        );
      }
    }

    assert(typeof coreHooks.syncLocationTimezoneEffects === "function", "coreHooks.syncLocationTimezoneEffects must be registered");
    assert(coreHooks.scheduleNextSunsetRollover === scheduleNextSunsetRollover, "coreHooks.scheduleNextSunsetRollover must be registered");


    // 7. Browser cold-boot regression tests (in-process via cache-busted ESM imports)
    const fallbackCitiesFixture = readJson("data/cities.json");
    for (const scenario of [
      "gps-offline-geocoding-disabled",
      "gps-nominatim-fails",
      "manual-form-submit",
      "manual-form-closed-mid-fetch",
      "gps-offline-fallback-fails"
    ]) {
      await runColdBootScenario(scenario, fallbackCitiesFixture, assert);
    }
    }
  );
}

export async function validateSync() {
  const { errors, assert } = createAssert();
  await runCrossTabSyncChecks(assert);
  await runAsyncTzSyncChecks(assert);
  return {
    name: "sync",
    ok: errors.length === 0,
    errors,
    summary: "Cross-tab storage rehydration (0 write-backs), rAF coalescing, key===null clear, visibilitychange catch-up, RMW concurrent edits, async GPS/IP timezone sync, and in-process browser cold-boot fallbacks verified"
  };
}

await runCli(import.meta.url, validateSync, { exitOnPass: true });
