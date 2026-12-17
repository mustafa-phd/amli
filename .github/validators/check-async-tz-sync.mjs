/**
 * Regression validator for shared timezone sync across async location updates:
 * 1. GPS Nominatim timezone refinement (e.g. Zabol, Dakhla, Laayoune) runs full syncLocationTimezoneEffects.
 * 2. stillSameGps guard ignores stale Nominatim responses after location changes.
 * 3. Unchanged-timezone GPS Nominatim update is a no-op for timezone sync effects.
 * 4. migrateLegacyLocationIfNeeded on non-times pages runs full syncLocationTimezoneEffects when tz changes.
 * 5. migrateLegacyLocationIfNeeded is a no-op for timezone sync effects when tz is unchanged.
 */
import { runCli, createAssert } from "./lib/load-data.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { state, coreHooks, lazyHooks } from "../../assets/js/state.js";
import { bootPage, scheduleNextSunsetRollover } from "../../assets/js/core-app.js";
import { requestGPS } from "../../assets/js/location-hub.js";
import { findNearestCity } from "../../assets/js/location-ip.js";

function flushMicrotasks(turns = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < turns; i++) {
    p = p.then(() => {});
  }
  return p;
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

  const prevLocation = { ...state.location };
  const prevCoords = { ...state.coords };
  const prevCities = state.cities;
  const prevNeedsMigration = state.locationNeedsMigration;
  const prevOnlineGeo = state.onlineGeocodingEnabled;
  const prevActiveTab = state.activeTab;
  const prevDataLoaded = state.dataLoaded;
  const prevRenderedTracker = state.renderedTabs.tracker;
  const prevDirtyTracker = state.dirtyTabs.tracker;
  const prevDirtyCalendar = state.dirtyTabs.calendar;

  try {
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
          assert(initialTz.startsWith("Etc/GMT"), `${c.name}: expected initial fallback Etc/GMT* tz, got ${initialTz}`);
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

    assert(typeof coreHooks.syncLocationTimezoneEffects === "function", "coreHooks.syncLocationTimezoneEffects must be registered");
    assert(coreHooks.scheduleNextSunsetRollover === scheduleNextSunsetRollover, "coreHooks.scheduleNextSunsetRollover must be registered");
  } finally {
    bootPage(null);
    state.location = prevLocation;
    state.coords = prevCoords;
    state.cities = prevCities;
    state.locationNeedsMigration = prevNeedsMigration;
    state.onlineGeocodingEnabled = prevOnlineGeo;
    state.activeTab = prevActiveTab;
    state.dataLoaded = prevDataLoaded;
    state.renderedTabs.tracker = prevRenderedTracker;
    state.dirtyTabs.tracker = prevDirtyTracker;
    state.dirtyTabs.calendar = prevDirtyCalendar;
  }

  return {
    name: "async-tz-sync",
    ok: errors.length === 0,
    errors,
    summary: "Shared syncLocationTimezoneEffects verified for GPS Nominatim refinement (Zabol/Dakhla/Laayoune), stillSameGps guard, non-times legacy migration, and unchanged-timezone no-ops"
  };
}

await runCli(import.meta.url, validateAsyncTzSync, { exitOnPass: true });
