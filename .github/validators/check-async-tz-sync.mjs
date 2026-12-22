/**
 * Regression validator for shared timezone sync across async location updates:
 * 1. GPS Nominatim timezone refinement (e.g. Zabol, Dakhla, Laayoune) runs full syncLocationTimezoneEffects.
 * 2. stillSameGps guard ignores stale Nominatim responses after location changes.
 * 3. Unchanged-timezone GPS Nominatim update is a no-op for timezone sync effects.
 * 4. migrateLegacyLocationIfNeeded on non-times pages runs full syncLocationTimezoneEffects when tz changes.
 * 5. migrateLegacyLocationIfNeeded is a no-op for timezone sync effects when tz is unchanged.
 * 6. Subpage bootPage default IP geolocation and post-Maghrib rollover / Fajr timer arming.
 * 7. Cold-boot browser fallback catalog loading for requestGPS and manualForm.onsubmit.
 */
import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { withMockEnv, createMockStorage, runIsolatedScript } from "./lib/mocks.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { state, coreHooks, lazyHooks, LOCATION_STORAGE_KEY } from "../../assets/js/state.js";
import { bootPage, scheduleNextSunsetRollover, getHijriDateKey, getActiveTimeZone, DEFAULT_CALC_SETTINGS } from "../../assets/js/core-app.js";
import { requestGPS } from "../../assets/js/location-hub.js";
import { findNearestCity } from "../../assets/js/location-ip.js";
import { renderTrackerChecklist } from "../../assets/js/pages/tracker.js";
import { getSunsetBoundaries } from "../../assets/js/astro-engine.js";

function flushMicrotasks(turns = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) {
    p = p.then(() => {});
  }
  return p;
}

const COLD_BOOT_HARNESS = `
import { readFileSync } from "node:fs";

const scenario = process.argv[1];
const fallbackCitiesFixture = JSON.parse(readFileSync("./data/cities.json", "utf8"));

const { createMockStorage } = await import("./.github/validators/lib/mocks.mjs");
const { createMockDocument } = await import("./.github/validators/lib/mock-dom.mjs");

// Simulate browser cold boot: clear process.versions before importing location-ip.js
Object.defineProperty(process, "versions", { value: {}, configurable: true });
const { state, coreHooks, LOCATION_STORAGE_KEY } = await import("./assets/js/state.js");
await import("./assets/js/core-app.js");
const { getLoadedCitiesCatalog } = await import("./assets/js/location-ip.js");
const { requestGPS, openLocationModal } = await import("./assets/js/location-hub.js");

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function check(cond, msg) {
  if (!cond) fail(msg);
}

function flush(turns = 12) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) p = p.then(() => {});
  return p;
}

function setGlobal(key, value) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

check(
  getLoadedCitiesCatalog().length === 0,
  "Cold boot precondition failed: getLoadedCitiesCatalog() must start empty"
);

const ls = createMockStorage();
setGlobal("localStorage", ls);
setGlobal("setTimeout", (fn, delay) => {
  if (delay <= 1500 && typeof fn === "function") Promise.resolve().then(fn);
  return 1;
});
setGlobal("clearTimeout", () => {});
setGlobal("requestAnimationFrame", cb => { Promise.resolve().then(() => cb(0)); return 1; });
setGlobal("cancelAnimationFrame", () => {});

state.cities = [];
state.citiesLoaded = false;
state.citiesPromise = null;
state.gpsLoading = false;
state.location = { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" };
state.coords = null;

coreHooks.syncLocationUI = () => {};
coreHooks.renderWorshipTimes = () => {};
coreHooks.triggerBackgroundAlertSync = () => {};
coreHooks.toast = () => {};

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

  requestGPS(true, { fromDialog: false });
  await flush(4);
  check(fallbackFetches === 1, "gps-offline-geocoding-disabled: expected 1 fallback cities fetch, got " + fallbackFetches);
  check(state.gpsLoading === true, "gps-offline-geocoding-disabled: state.gpsLoading must remain true while awaiting fallback cities");

  resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
  await flush(12);

  check(state.gpsLoading === false, "gps-offline-geocoding-disabled: state.gpsLoading must reset to false after fallback cities resolve");
  check(state.location.tz === "Asia/Tehran", "gps-offline-geocoding-disabled: expected Asia/Tehran, got " + state.location.tz);
  check(state.location.source === "gps", "gps-offline-geocoding-disabled: expected source=gps, got " + state.location.source);
  const persisted = JSON.parse(ls.getItem(LOCATION_STORAGE_KEY) || "null");
  check(persisted && persisted.tz === "Asia/Tehran", "gps-offline-geocoding-disabled: expected persisted Asia/Tehran");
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

  requestGPS(true, { fromDialog: false });
  await flush(16);

  check(fallbackFetches === 1, "gps-nominatim-fails: expected 1 fallback cities fetch, got " + fallbackFetches);
  check(nominatimFetches >= 1, "gps-nominatim-fails: expected Nominatim attempt, got " + nominatimFetches);
  check(state.gpsLoading === false, "gps-nominatim-fails: state.gpsLoading must reset to false");
  check(state.location.tz === "Europe/Paris", "gps-nominatim-fails: expected Europe/Paris, got " + state.location.tz);
  check(state.location.source === "gps", "gps-nominatim-fails: expected source=gps");
} else if (scenario === "manual-form-submit" || scenario === "manual-form-closed-mid-fetch") {
  const { doc } = createMockDocument({
    page: "settings",
    elements: [
      "dlgTitle",
      "dlgBody",
      "locCurrentCity",
      "locCurrentBadge",
      "locCurrentCoords",
      "locSearchInput",
      "locSearchClear",
      "locGpsBtn",
      "locGpsLabel",
      "locGpsError",
      "locIpStatus",
      "locOfflineNotice",
      "locOfflineNoticeText",
      "locSearchResultsSection",
      "locSearchResultsLabel",
      "locRemoteLoading",
      "locCityStatus",
      "locCityList",
      "locRemoteList",
      "locManualDetails",
      "locManualForm",
      "locLatInput",
      "locLngInput",
      "locLabelInput",
      "locManualError",
      "locManualSaveBtn"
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

  openLocationModal(null);
  const manualForm = doc.querySelector("#locManualForm");
  const manualSaveBtn = doc.querySelector("#locManualSaveBtn");
  const latInput = doc.querySelector("#locLatInput");
  const lngInput = doc.querySelector("#locLngInput");
  const labelInput = doc.querySelector("#locLabelInput");
  check(Boolean(manualForm && manualSaveBtn && latInput && lngInput && labelInput), scenario + ": manual form elements missing");

  const isClosedMidFetch = scenario === "manual-form-closed-mid-fetch";
  latInput.value = isClosedMidFetch ? "40.7128" : "19.0760";
  lngInput.value = isClosedMidFetch ? "-74.0060" : "72.8777";
  labelInput.value = "";

  const firstSubmit = manualForm.onsubmit({ preventDefault() {} });
  check(manualSaveBtn.disabled === true, scenario + ": #locManualSaveBtn must be disabled while awaiting fallback cities");
  check(manualSaveBtn.getAttribute("aria-busy") === "true", scenario + ": #locManualSaveBtn must set aria-busy=true while awaiting");

  // Duplicate submit while in flight must be ignored
  const duplicateSubmit = manualForm.onsubmit({ preventDefault() {} });
  if (isClosedMidFetch) {
    state.locationDialogOpen = false;
  }

  resolveFallback({ ok: true, json: async () => fallbackCitiesFixture });
  await Promise.all([firstSubmit, duplicateSubmit]);
  await flush(8);

  check(fallbackFetches === 1, scenario + ": expected 1 fallback cities fetch, got " + fallbackFetches);
  check(persistCalls === 1, scenario + ": duplicate submit must be ignored (expected 1 persistLocation call, got " + persistCalls + ")");
  check(manualSaveBtn.disabled === false, scenario + ": #locManualSaveBtn must re-enable after submit completes");
  check(manualSaveBtn.getAttribute("aria-busy") === null, scenario + ": #locManualSaveBtn must clear aria-busy after submit completes");
  check(state.location.source === "manual", scenario + ": expected source=manual, got " + state.location.source);

  if (isClosedMidFetch) {
    check(state.location.tz === "America/New_York", scenario + ": expected America/New_York, got " + state.location.tz);
    check(state.location.cityAr === "نيويورك", scenario + ": expected nearest city نيويورك, got " + state.location.cityAr);
    check(closeModalCalls === 0, scenario + ": must NOT call closeModal() when modal was closed mid-fetch (got " + closeModalCalls + ")");
  } else {
    check(state.location.tz === "Asia/Kolkata", scenario + ": expected Asia/Kolkata, got " + state.location.tz);
    check(state.location.cityAr === "مومباي", scenario + ": expected nearest city مومباي, got " + state.location.cityAr);
    check(closeModalCalls === 1, scenario + ": expected closeModal() called once when modal stayed open (got " + closeModalCalls + ")");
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

  requestGPS(true, { fromDialog: false });
  await flush(12);

  check(fallbackFetches === 1, "gps-offline-fallback-fails: expected 1 fallback cities fetch, got " + fallbackFetches);
  check(state.gpsLoading === false, "gps-offline-fallback-fails: state.gpsLoading must reset cleanly to false on offline fetch failure");
  check(state.location.tz.startsWith("Etc/GMT"), "gps-offline-fallback-fails: expected graceful Etc/GMT fallback, got " + state.location.tz);
  check(state.location.source === "gps", "gps-offline-fallback-fails: expected source=gps");
} else {
  fail("Unknown cold-boot scenario: " + scenario);
}
`;

async function runColdBootScenario(scenario) {
  return runIsolatedScript(COLD_BOOT_HARNESS, { args: [scenario] });
}

export async function validateAsyncTzSync() {
  const { errors, assert } = createAssert();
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

    // 7. Browser cold-boot regression tests (empty fallback catalog on import)
    const coldBootScenarios = [
      "gps-offline-geocoding-disabled",
      "gps-nominatim-fails",
      "manual-form-submit",
      "manual-form-closed-mid-fetch",
      "gps-offline-fallback-fails"
    ];
    const coldBootResults = await Promise.all(
      coldBootScenarios.map(async scenario => ({ scenario, ...(await runColdBootScenario(scenario)) }))
    );
    for (const res of coldBootResults) {
      assert(res.ok, `Cold-boot scenario '${res.scenario}' failed: ${res.error}`);
    }
    }
  );

  return {
    name: "async-tz-sync",
    ok: errors.length === 0,
    errors,
    summary: "Shared syncLocationTimezoneEffects and browser cold-boot fallback catalog loading verified for GPS (online off, Nominatim failure, offline fallback failure), manual coordinates submit, stillSameGps guard, non-times legacy migration, and unchanged-timezone no-ops"
  };
}

await runCli(import.meta.url, validateAsyncTzSync, { exitOnPass: true });
