import { existsSync, statSync } from "node:fs";
import { posix, resolve } from "node:path";
import { REPO_ROOT, readText, walkFiles, runCli, createAssert, assertCoreAssetBudgets, parseSwCacheInfo } from "./lib/load-data.mjs";
import { withMockEnv, createMockStorage, runThemeBootSandbox } from "./lib/mocks.mjs";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { writeCatalogToIdb, loadCatalogInBackground } from "../../assets/js/catalog-store.js";
import { state } from "../../assets/js/state.js";

const LAZY_ONLY_MODULES = new Set([
  "./assets/js/location-hub.min.js",
  "./assets/js/location-ip.min.js",
  "./assets/js/qibla.min.js",
  "./assets/js/reader.min.js",
  "./assets/js/backup.min.js",
  "./assets/js/hijri-modal.min.js",
  "./assets/js/adhan-audio.min.js",
  "./assets/js/offline-details.min.js",
  "./assets/js/provenance-popover.min.js",
  "./assets/js/imsakiyah-modal.min.js",
  "./assets/js/alert-sync.min.js",
  "./assets/js/tasbih-modal.min.js",
  "./assets/js/catalog-sync.min.js",
  "./assets/js/day-rule-matcher.min.js"
]);

function extractStaticImports(relFile) {
  const stripped = readText(relFile)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
  const deps = new Set();
  const addSpec = spec => {
    if (spec && spec.endsWith(".js")) deps.add(posix.normalize(posix.join(posix.dirname(relFile), spec)));
  };
  for (const m of stripped.matchAll(/(?:^|[\n;}])\s*import\s*["'](\.[^"']+)["']/g)) addSpec(m[1]);
  for (const m of stripped.matchAll(/(?:^|[\n;}])\s*import(?:\s+|(?=[{*]))(?!\()[^;'"\n]*(?:\{[\s\S]*?\}[^;'"\n]*)?\bfrom\s*["'](\.[^"']+)["']/g)) addSpec(m[1]);
  return Array.from(deps);
}

function computeTransitiveStaticGraph(entryRelFile) {
  const visited = new Set();
  const stack = [entryRelFile];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const dep of extractStaticImports(cur)) {
      if (!visited.has(dep)) stack.push(dep);
    }
  }
  return visited;
}

function parseUnicodeRange(rangeStr) {
  const ranges = [];
  for (const part of rangeStr.split(",")) {
    const m = /^U\+([0-9A-Fa-f]+)(?:-([0-9A-Fa-f]+))?$/.exec(part.trim());
    if (m) ranges.push([Number.parseInt(m[1], 16), m[2] ? Number.parseInt(m[2], 16) : Number.parseInt(m[1], 16)]);
  }
  return ranges;
}

export async function validatePerfBudgets() {
  const { errors, assert } = createAssert();

  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const coreJs = readText("assets/js/core-app.js");
  const catalogStoreJs = readText("assets/js/catalog-store.js");
  const catalogSyncJs = readText("assets/js/catalog-sync.js");
  const worshipEngineJs = readText("assets/js/worship-engine.js");
  const dayBucketsJs = readText("assets/js/day-buckets.js");
  const dayRuleMatcherJs = readText("assets/js/day-rule-matcher.js");
  const provenanceJs = readText("assets/js/provenance-popover.js");
  const offlineDetailsJs = readText("assets/js/offline-details.js");
  const calendarJs = readText("assets/js/pages/calendar.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const trackerJs = readText("assets/js/pages/tracker.js");
  const settingsJs = readText("assets/js/pages/settings.js");
  const locationIpJs = readText("assets/js/location-ip.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const timesCss = readText("assets/css/times.css");
  const indexHtml = readText("index.html");
  const calendarHtml = readText("calendar.html");
  const trackerHtml = readText("tracker.html");
  const swJs = readText("sw.js");

  // 1. Worship tick memoization & schedule filters (328f89c7)
  assert(
    /new WeakMap\(\)/.test(worshipScheduleJs) && /function isTaqibatDeed/.test(worshipScheduleJs),
    "worship-schedule.js must memoize isTaqibatDeed using a WeakMap"
  );
  {
    const sampleCore = [
      { id: "subh", category: "prayer", isCore: true, time: new Date(2026, 0, 1, 5, 0) },
      { id: "layl", category: "deed", isCore: true, time: new Date(2026, 0, 1, 3, 0) }
    ];
    const sampleGrouped = new Map([
      ["subh", [
        { id: "m-1", name: "تعقيب صلاة الصبح", rawItem: { id: 1, type: "تعقيب", title: "تعقيب صلاة الصبح" } },
        { id: "m-2", name: "دعاء الصباح", rawItem: { id: 2, type: "دعاء", title: "دعاء الصباح" } }
      ]]
    ]);
    const sampleAnytime = [
      { id: "m-3", name: "دعاء يومي", rawItem: { id: 3, type: "دعاء", title: "دعاء يومي" } }
    ];
    const f1 = { obligatory: true, nightPrayer: false, nawafil: false, taqibat: true, adhkar: true };
    const r1 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, f1);
    const r2 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1 });
    assert(r1 === r2, "filterWorshipSchedule must return the memoized object reference for identical inputs and filters");
    const r3 = WorshipSchedule.filterWorshipSchedule(sampleCore, sampleGrouped, sampleAnytime, { ...f1, taqibat: false });
    assert(r3 !== r1 && (r3.groupedMafatih.get("subh") || []).length === 1, "filterWorshipSchedule must recompute when filter flags change");
    const hero1 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], f1);
    const hero2 = WorshipSchedule.filterWorshipSchedule(sampleCore, null, [], { ...f1 });
    assert(hero1 === hero2, "filterWorshipSchedule must hit cache for empty array literals (updateHeroClock pattern)");
  }

  assert(timesJs.includes("sectionsFastGuard") && timesJs.includes("computeNextSectionBoundaryMs"), "times.js must guard renderWorshipSections with boundary timestamps");
  assert(timesJs.includes("filterBarSignature") && timesJs.includes("toggleSummarySignature"), "times.js must guard renderTimerFilterBar and syncWorshipToggleSummary with signatures");
  assert(
    timesJs.includes("worshipFilterBtnBadgeEl") &&
    /summarySig\s*=\s*`\$\{activeCount\}\|\$\{Boolean\(worshipOptionsToggleEl\)\}\|\$\{Boolean\(btnBadge\)\}`/.test(timesJs),
    "times.js syncWorshipToggleSummary must resolve #worshipFilterBtnBadge before DOM attachment and include Boolean(btnBadge) in summarySig"
  );
  assert(
    /const groupSig = list => list\.map\(st => \{[\s\S]*?st\.time\.getTime\(\)/.test(timesJs),
    "times.js groupSig must use st.time.getTime() instead of fmtTime formatting"
  );
  assert(
    alertSyncJs.includes("alertStationsCache") &&
    /const alertStations = buildAlertStations\(now, coreStations\);\s*checkStationNotifications\(now, coreStations, alertStations\);\s*scheduleNextStationAlert\(now, coreStations, alertStations\);/.test(alertSyncJs),
    "alert-sync.js must deduplicate buildAlertStations across notification, scheduling, and SW sync"
  );
  assert(
    /function syncScheduleToServiceWorker[\s\S]*?if \(!force && preSig === lastSwScheduleSig/.test(alertSyncJs),
    "alert-sync.js syncScheduleToServiceWorker must guard buildSwSchedulePayload with a pre-format signature"
  );

  // 2. Route-scoped catalog loading & on-demand citations (2bdc83fe)
  const hydrateFnMatch = catalogStoreJs.match(/function hydrateCatalogState\(bundle\) \{[\s\S]*?\n\}/);
  assert(
    hydrateFnMatch && !hydrateFnMatch[0].includes("ensureCitationsLoaded"),
    "catalog-store.js hydrateCatalogState must NOT unconditionally call ensureCitationsLoaded()"
  );
  assert(
    /function toggleDlgSourcePopover\(\) \{[\s\S]*?ensureCitationsLoaded\(\)/.test(provenanceJs),
    "provenance-popover.js toggleDlgSourcePopover must lazily trigger ensureCitationsLoaded()"
  );
  assert(
    /function refreshActiveProvenanceSection\(\) \{[\s\S]*?state\.activeModal\.item \|\| state\.activeModal\.station/.test(provenanceJs),
    "provenance-popover.js refreshActiveProvenanceSection must refresh #dlgSourcePopover for both items and stations"
  );
  assert(
    /loadCatalogInBackground\(pageConfig\.catalogNeeds\)/.test(coreJs) &&
    /function loadCatalogInBackground\(catalogNeeds\)/.test(coreJs),
    "core-app.js bootPage and loadCatalogInBackground must support route-scoped catalogNeeds"
  );
  assert(
    /async function writeCatalogToIdb\(bundle\)[\s\S]*?hasSchedule: Boolean\([\s\S]*?bundle\.calendarSchedule[\s\S]*?prev && prev\.hasSchedule[\s\S]*?hasBuckets: Boolean\([\s\S]*?bundle\.hijriDayBuckets[\s\S]*?prev && prev\.hasBuckets/.test(catalogSyncJs),
    "catalog-sync.js writeCatalogToIdb must merge partial catalog updates to preserve cached calendarSchedule and hijriDayBuckets"
  );
  assert(
    !catalogStoreJs.includes("yieldToIdleSlice") && !catalogSyncJs.includes("yieldToIdleSlice"),
    "catalog-store.js and catalog-sync.js must remove unused yieldToIdleSlice helper and idle yields from writeCatalogToIdb"
  );
  assert(
    catalogStoreJs.includes('import("./catalog-sync.js")') &&
    !catalogStoreJs.includes("function revalidateCachedBundle") &&
    catalogSyncJs.includes("async function revalidateCachedBundle"),
    "catalog-store.js must dynamically import ./catalog-sync.js and keep revalidateCachedBundle in catalog-sync.js"
  );
  assert(
    !worshipEngineJs.includes('from "./day-buckets.js"') &&
    worshipEngineJs.includes('import("./day-rule-matcher.js")') &&
    !dayBucketsJs.includes("matchOccasionsForDate") &&
    dayRuleMatcherJs.includes("export function matchOccasionsForDate"),
    "worship-engine.js must lazily import ./day-rule-matcher.js instead of statically importing matchOccasionsForDate from ./day-buckets.js"
  );

  // 2b. Atomic single-transaction IndexedDB batching regression test for writeCatalogToIdb
  {
    const backingStore = new Map();
    let readwriteTxCount = 0;
    let idleYieldCalls = 0;
    let abortNextReadwrite = false;
    let activeMockDb = null;

    const createMockIdb = () => ({
      open() {
        const req = {};
        queueMicrotask(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore() {},
            close() {},
            onversionchange: null,
            onclose: null,
            transaction(_storeName, mode) {
              if (mode === "readwrite") readwriteTxCount++;
              const staged = mode === "readwrite" ? new Map(backingStore) : null;
              const shouldAbort = mode === "readwrite" && abortNextReadwrite;
              if (shouldAbort) abortNextReadwrite = false;
              const tx = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                  return {
                    get(key) {
                      const r = {};
                      queueMicrotask(() => {
                        r.result = backingStore.get(key);
                        r.onsuccess?.();
                      });
                      return r;
                    },
                    put(val, key) {
                      if (staged) staged.set(key, val);
                    },
                    delete(key) {
                      if (staged) staged.delete(key);
                    }
                  };
                }
              };
              queueMicrotask(() => {
                if (mode === "readwrite") {
                  if (shouldAbort) {
                    tx.onabort?.();
                  } else {
                    backingStore.clear();
                    for (const [k, v] of staged.entries()) backingStore.set(k, v);
                    tx.oncomplete?.();
                  }
                } else {
                  tx.oncomplete?.();
                }
              });
              return tx;
            }
          };
          activeMockDb = db;
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      }
    });

    await withMockEnv(
      {
        globalKeys: ["indexedDB", "localStorage", "requestIdleCallback", "setTimeout"],
        cleanup() {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
        }
      },
      async () => {
        const ls = createMockStorage();
        globalThis.localStorage = ls;
        globalThis.indexedDB = createMockIdb();
        globalThis.requestIdleCallback = cb => { idleYieldCalls++; cb(); return 1; };
        globalThis.setTimeout = cb => { idleYieldCalls++; cb(); return 1; };

        const makeItems = (n, prefix) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}` }));

        // Full write: 250 items (3 chunks) + all 5 auxiliary records
        const fullOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(250, "v1"),
          calendarSchedule: { "1-1": [1] },
          hijriDayBuckets: { friday: [2] },
          timingWindows: { fajr: [3] },
          sourcesCatalog: [{ id: "s1" }],
          citationsById: { "1": ["c1"] },
          etag: '"v1-etag"',
          manifestHashes: { "mafatih_index.json": "h1" }
        });
        assert(fullOk === true, "writeCatalogToIdb full write must resolve true");
        assert(readwriteTxCount === 1, `writeCatalogToIdb full write must open exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(idleYieldCalls === 0, `writeCatalogToIdb must perform 0 idle yields (got ${idleYieldCalls})`);
        assert(backingStore.has("bundle_items_v2:full:0") && backingStore.has("bundle_items_v2:full:2"), "writeCatalogToIdb must store all 3 item chunks");
        assert(backingStore.get("bundle_meta_v2:full")?.chunkCount === 3, "meta.chunkCount must equal 3 after full write");
        assert(ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1", "full write must set warm full flag");

        // Partial update shrinking from 3 chunks to 2 chunks without schedule/buckets
        const partialOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(120, "v2"),
          etag: '"v2-etag"'
        });
        assert(partialOk === true, "writeCatalogToIdb partial update must resolve true");
        assert(readwriteTxCount === 2, `writeCatalogToIdb partial update must add exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(idleYieldCalls === 0, `writeCatalogToIdb partial update must perform 0 idle yields (got ${idleYieldCalls})`);
        assert(!backingStore.has("bundle_items_v2:full:2"), "writeCatalogToIdb must delete stale chunk bundle_items_v2:full:2 atomically");
        const metaAfterPartial = backingStore.get("bundle_meta_v2:full");
        assert(
          metaAfterPartial?.chunkCount === 2 &&
          metaAfterPartial?.hasSchedule === true &&
          metaAfterPartial?.hasBuckets === true &&
          backingStore.has("bundle_schedule_v2:full") &&
          backingStore.has("bundle_buckets_v2:full"),
          "writeCatalogToIdb partial update must preserve hasSchedule, hasBuckets, and existing auxiliary records"
        );

        // Aborted transaction must roll back all writes and skip markIdbWarm
        ls.clear();
        abortNextReadwrite = true;
        const abortedOk = await writeCatalogToIdb({
          catalogScope: "full",
          data: makeItems(50, "v3-aborted"),
          etag: '"v3-aborted-etag"'
        });
        assert(abortedOk === false, "writeCatalogToIdb must return false when readwrite transaction aborts");
        assert(readwriteTxCount === 3, `Aborted writeCatalogToIdb must attempt exactly 1 readwrite tx (got ${readwriteTxCount})`);
        assert(
          backingStore.get("bundle_meta_v2:full")?.etag === '"v2-etag"' &&
          backingStore.get("bundle_items_v2:full:0")?.[0]?.id === "v2-0" &&
          backingStore.has("bundle_items_v2:full:1"),
          "Aborted writeCatalogToIdb transaction must roll back atomically without leaving torn chunks"
        );
        assert(
          ls.getItem("mafatih_catalog_idb_warm_v1") === null && ls.getItem("mafatih_catalog_idb_warm_full_v1") === null,
          "Aborted writeCatalogToIdb must skip markIdbWarm"
        );
      }
    );
  }

  // 2c. Scoped IndexedDB warm-flag guard & legacy fallback regression tests for loadCatalogInBackground
  {
    const backingStore = new Map();
    let openCalls = 0;
    let activeMockDb = null;
    let fetchedUrls = [];

    const createReadMockIdb = () => ({
      open() {
        openCalls++;
        const req = {};
        queueMicrotask(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore() {},
            close() {},
            onversionchange: null,
            onclose: null,
            transaction() {
              let pendingGets = 0;
              let completionQueued = false;
              const tx = {
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                  return {
                    get(key) {
                      pendingGets++;
                      const r = {};
                      queueMicrotask(() => {
                        r.result = backingStore.get(key);
                        r.onsuccess?.();
                        pendingGets--;
                        if (pendingGets === 0 && !completionQueued) {
                          completionQueued = true;
                          queueMicrotask(() => {
                            if (pendingGets === 0) tx.oncomplete?.();
                          });
                        }
                      });
                      return r;
                    }
                  };
                }
              };
              return tx;
            }
          };
          activeMockDb = db;
          req.result = db;
          req.onsuccess?.();
        });
        return req;
      }
    });

    await withMockEnv(
      {
        globalKeys: ["indexedDB", "localStorage", "fetch", "requestIdleCallback"],
        state: {
          data: [],
          dataById: new Map(),
          dataLoaded: false,
          dataPromise: null,
          dataError: null,
          catalogScope: null,
          dataMode: "static",
          calendarSchedule: null,
          hijriDayBuckets: null,
          timingWindows: null,
          sourcesCatalog: [],
          sourcesById: new Map(),
          citationsById: null,
          citationsLoaded: false,
          catalogManifest: null,
          manifestHashes: {},
          dailyItems: [],
          activeTab: "calendar",
          dirtyTabs: { calendar: false, library: false, tracker: false }
        },
        coreHooks: {
          scheduleIdleWork: () => {},
          getCurrentPageId: () => "calendar",
          getActivePageConfig: () => null,
          ensureTabRendered: () => {},
          maybeOpenDeedFromUrl: () => {},
          renderWorshipTimes: () => {},
          precomputeNormFields: () => {},
          toast: () => {}
        },
        cleanup() {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
        }
      },
      async () => {
        const ls = createMockStorage();
        globalThis.localStorage = ls;
        globalThis.indexedDB = createReadMockIdb();
        globalThis.fetch = async url => {
          const u = String(url);
          fetchedUrls.push(u);
          if (u.includes("catalog_manifest.json")) {
            return { ok: false, status: 404, headers: { get: () => null }, json: async () => null };
          }
          if (u.includes("mafatih_home_index.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ id: 201, title: "home-net" }] };
          }
          if (u.includes("mafatih_index.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => [{ id: 101, title: "full-net" }] };
          }
          if (u.includes("calendar_schedule.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ "1-1": [201] }) };
          }
          if (u.includes("hijri_day_buckets.json")) {
            return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ hijri: { "1-1": [201] } }) };
          }
          return { ok: false, status: 404, headers: { get: () => null }, json: async () => null };
        };

        const resetCase = () => {
          if (activeMockDb && typeof activeMockDb.onclose === "function") {
            activeMockDb.onclose();
          }
          activeMockDb = null;
          openCalls = 0;
          fetchedUrls = [];
          backingStore.clear();
          ls.clear();
          state.data = [];
          state.dataById = new Map();
          state.dataLoaded = false;
          state.dataPromise = null;
          state.dataError = null;
          state.catalogScope = null;
          state.calendarSchedule = null;
          state.hijriDayBuckets = null;
          state.catalogManifest = null;
          state.manifestHashes = {};
        };

        // Case 1: home warm + shared warm, full cold -> full-scope skips IDB completely
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_home_v1", "1");
        const fullColdRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 0 &&
          fetchedUrls.includes("./data/mafatih_index.json") &&
          fullColdRes[0]?.id === 101 &&
          ls.getItem("mafatih_catalog_idb_warm_home_v1") === "1" &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === "1",
          `Full-scope load with only home warm flag set must perform 0 indexedDB.open calls (got opens=${openCalls}, urls=${JSON.stringify(fetchedUrls)})`
        );

        // Case 2: full warm + shared warm, home cold -> home-scope skips IDB completely
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_full_v1", "1");
        const homeColdRes = await loadCatalogInBackground({ index: true, schedule: true, buckets: true, homeIndex: true });
        assert(
          openCalls === 0 &&
          fetchedUrls.includes("./data/mafatih_home_index.json") &&
          homeColdRes[0]?.id === 201 &&
          ls.getItem("mafatih_catalog_idb_warm_full_v1") === "1" &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === "1",
          `Home-scope load with only full warm flag set must perform 0 indexedDB.open calls (got opens=${openCalls}, urls=${JSON.stringify(fetchedUrls)})`
        );

        // Case 3: legacy-only warm flag with bundle_v1 present -> reads legacy bundle from IDB
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        backingStore.set("bundle_v1", {
          schemaVersion: 1,
          catalogScope: "full",
          data: [{ id: 301, title: "legacy-idb" }],
          dataMode: "static"
        });
        const legacyHitRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          legacyHitRes[0]?.id === 301 &&
          !fetchedUrls.includes("./data/mafatih_index.json"),
          `Legacy-only warm flag with bundle_v1 must read IndexedDB and hydrate without cold index fetch (got opens=${openCalls}, id=${legacyHitRes[0]?.id})`
        );

        // Case 4: legacy-only warm flag with empty IDB -> miss clears stale legacy flag and fetches cold bundle
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        const legacyMissRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          ls.getItem("mafatih_catalog_idb_warm_v1") === null &&
          fetchedUrls.includes("./data/mafatih_index.json") &&
          legacyMissRes[0]?.id === 101,
          `Legacy-only warm flag miss must clear mafatih_catalog_idb_warm_v1 and fall back to cold fetch (got opens=${openCalls}, legacyFlag=${ls.getItem("mafatih_catalog_idb_warm_v1")})`
        );

        // Case 5: warm full scope -> reads chunked v2 full bundle from IDB
        resetCase();
        ls.setItem("mafatih_catalog_idb_warm_v1", "1");
        ls.setItem("mafatih_catalog_idb_warm_full_v1", "1");
        backingStore.set("bundle_meta_v2:full", {
          schemaVersion: 2,
          catalogScope: "full",
          chunkCount: 1,
          dataMode: "static"
        });
        backingStore.set("bundle_items_v2:full:0", [{ id: 401, title: "chunked-full-idb" }]);
        const fullWarmRes = await loadCatalogInBackground({ index: true, schedule: false, buckets: false, homeIndex: false });
        assert(
          openCalls === 1 &&
          fullWarmRes[0]?.id === 401 &&
          !fetchedUrls.includes("./data/mafatih_index.json"),
          `Warm full-scope load must read chunked v2 full bundle from IndexedDB (got opens=${openCalls}, id=${fullWarmRes[0]?.id})`
        );
      }
    );
  }
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/.test(timesJs), "times.js must request index+schedule+buckets");
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(calendarJs), "calendar.js must request only index (skipping unused schedule+buckets)");
  assert(/catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(trackerJs), "tracker.js must defer catalog fetch until Mafatih accordion opens");
  assert(
    /function hasUncachedSavedLibraryItems\(\)/.test(libraryJs) &&
    /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs),
    "library.js must defer catalog fetch when no uncached saved items exist and enable index when saved items are missing metadata"
  );
  assert(
    /catalogNeeds:\s*\{\s*index:\s*false,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(settingsJs) &&
    settingsJs.includes("getManifestDetailBuckets") &&
    /loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(settingsJs),
    "settings.js must skip eager catalog hydration and hydrate on demand when downloading offline pack"
  );

  // 3. Dedicated lazy IP geolocation module (27c9f983) & consolidated cities.json catalog
  const expectedIpExports = [
    "loadCitiesCatalogData",
    "getLoadedCitiesCatalog",
    "findNearestCity",
    "formatCoordFallbackLabel",
    "isValidIanaTimeZone",
    "resolveTimezoneForCoords",
    "applyLocationUpdate",
    "ipGeoRuntime",
    "hasSavedLocationPreference",
    "parseIpGeolocationPayload",
    "resolveIpLocationToRecord",
    "detectLocationByIp",
    "autoDetectLocationByIpIfUnset"
  ];
  for (const sym of expectedIpExports) {
    assert(locationIpJs.includes(sym), `assets/js/location-ip.js must define/export ${sym}`);
  }
  assert(
    !locationIpJs.includes("const OFFLINE_FALLBACK_CITIES = [") &&
    !existsSync(resolve(REPO_ROOT, "data/offline_fallback_cities.json")) &&
    existsSync(resolve(REPO_ROOT, "data/cities.json")) &&
    swJs.includes("'./data/cities.json'"),
    "data/offline_fallback_cities.json must be removed and consolidated into data/cities.json precached in sw.js CORE_ASSETS"
  );
  assert(
    locationHubJs.includes('from "./location-ip.js"') && /export \{[\s\S]*?autoDetectLocationByIpIfUnset/.test(locationHubJs),
    "assets/js/location-hub.js must import from ./location-ip.js and keep autoDetectLocationByIpIfUnset exported"
  );
  assert(
    /"location-ip":\s*\{\s*fns:\s*\[\(\)\s*=>\s*import\("\.\/location-ip\.js"\)\]\s*\}/.test(coreJs) &&
    /function autoDetectLocationByIpIfUnset[\s\S]*?_loadLazy\("location-ip"\)\.then\(mod => mod\.autoDetectLocationByIpIfUnset\(options\)\)/.test(coreJs),
    "core-app.js autoDetectLocationByIpIfUnset must load ./location-ip.js via LAZY_REGISTRY and not ./location-hub.js"
  );
  assert(
    existsSync(resolve(REPO_ROOT, "assets/js/location-ip.js")) &&
    swJs.includes("url.pathname.includes('/assets/js/')") &&
    swJs.includes("scheduleCachePut(cache, cacheKey, clean)"),
    "assets/js/location-ip.js must exist on disk and be runtime-cached by sw.js static-asset fetch handler"
  );

  // 4. Detail cache staleness gating & in-memory manifest hashes (467f6453)
  assert(
    /async function fetchItemDetail[\s\S]*?if \(cached\) \{\s*if \(chunkStale\) \{\s*fetchItemDetailFromNetwork\(itemId, undefined, \{ forceRefresh: true \}\)/.test(offlineDetailsJs),
    "offline-details.js fetchItemDetail must return cached immediately without network fetch when chunkStale is false"
  );
  assert(
    /function isManifestFileStale[\s\S]*?state\.manifestHashes/.test(catalogStoreJs) &&
    catalogStoreJs.includes("manifestHashesHydratedFromStorage") &&
    /function recordManifestFileHash[\s\S]*?if \(stored\[filename\] === remoteHash\)/.test(catalogStoreJs),
    "catalog-store.js must resolve isManifestFileStale from memory first and skip unchanged localStorage writes in recordManifestFileHash"
  );
  assert(
    /\[MAFATIH_MANIFEST_HASHES_KEY\]:\s*"manifestHashes"/.test(coreJs) &&
    /case "manifestHashes":/.test(readText("assets/js/cross-tab-sync.js")),
    "core-app.js cross-tab storage sync must refresh state.manifestHashes on mafatih_manifest_hashes_v1 updates"
  );

  // 5. Route-specific data JSON preloads (cold-only via theme-boot.js), clean cold bundle fetch, & pass-1 layout shells
  const amlHtml = readText("aml.html");
  const themeBootJs = readText("assets/js/theme-boot.js");
  assert(
    !indexHtml.includes('rel="preload" as="fetch"') &&
    themeBootJs.includes("mafatih_catalog_idb_warm_home_v1") &&
    themeBootJs.includes("./data/mafatih_home_index.json") &&
    themeBootJs.includes("./data/calendar_schedule.json") &&
    themeBootJs.includes("./data/hijri_day_buckets.json"),
    "index.html must delegate home JSON preloads to theme-boot.js gated on mafatih_catalog_idb_warm_home_v1"
  );
  assert(
    !calendarHtml.includes('rel="preload" as="fetch"') &&
    !calendarHtml.includes("calendar_schedule.json") &&
    !calendarHtml.includes("hijri_day_buckets.json") &&
    themeBootJs.includes("mafatih_catalog_idb_warm_full_v1") &&
    themeBootJs.includes("./data/mafatih_index.json"),
    "calendar.html must delegate mafatih_index.json preload to theme-boot.js gated on mafatih_catalog_idb_warm_full_v1"
  );
  const amlJs = readText("assets/js/pages/aml.js");
  assert(
    !amlHtml.includes('<link rel="preload" as="fetch" crossorigin="anonymous" href="./data/mafatih_index.json">') &&
    themeBootJs.includes("data/details/chunk_") &&
    amlJs.includes("data/details/chunk_"),
    "aml.html must not preload mafatih_index.json and must prefetch combined ./data/details/chunk_<n>.json bundles"
  );
  const fetchColdMatch = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{[\s\S]*?return Promise\.all\(\[[\s\S]*?\]\)/);
  assert(
    Boolean(fetchColdMatch) && !fetchColdMatch[0].includes("forceRefresh: true"),
    "catalog-store.js fetchColdBundle must omit forceRefresh: true so cold fetches can hit SW CacheStorage"
  );
  assert(
    indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap">') &&
    !indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap" hidden') &&
    indexHtml.includes('class="anytime-shelf daily-untimed-shelf is-loading" data-section-mode="anytime" data-static-shell="1"') &&
    indexHtml.includes('<h2 class="anytime-shelf-heading">') &&
    indexHtml.includes('id="anytimeShelfToggle" aria-controls="anytimeShelfPanel" aria-expanded="false" disabled') &&
    indexHtml.includes('<span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>') &&
    indexHtml.includes('<span class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</span>') &&
    indexHtml.includes('id="anytimeShelfCount">…</span>') &&
    indexHtml.includes('<div class="anytime-shelf-panel" id="anytimeShelfPanel" hidden>'),
    "index.html #dailyUntimedWrap must pre-render the visible collapsed .anytime-shelf static shell with data-static-shell='1'"
  );
  assert(
    timesJs.includes('delete shelf.dataset.staticShell') &&
    /if \(shelf && !shelf\._refs\)[\s\S]*?delete shelf\.dataset\.staticShell/.test(timesJs),
    "times.js syncAnytimeShelf must adopt .anytime-shelf[data-static-shell] in place without replacing the DOM node"
  );
  assert(
    /loadCatalogInBackground\(pageConfig\.catalogNeeds\);[\s\S]*?pageConfig\.onRender\(\)/.test(coreJs),
    "core-app.js bootPage must start loadCatalogInBackground() before synchronous pageConfig.onRender()"
  );
  assert(
    timesJs.includes("showDrawerShell") && timesJs.includes("isLoadingShell") && timesJs.includes("أعمال ومناسبات اليوم"),
    "times.js must render pass-1 .w-drawer-toggle and collapsed .anytime-shelf shells"
  );
  assert(
    timesCss.includes("#dailySummaryBar{min-width:") &&
    timesJs.includes('width="16" height="16" aria-hidden="true" id="miniClockIcon"'),
    "times.css must reserve min-width on #dailySummaryBar and times.js must set explicit 16px dimensions on svg#miniClockIcon"
  );

  // 6. Pre-barrier worship render suppression (dirty flag + tick guard + single post-barrier flush)
  assert(
    /const worshipBootState = \{[\s\S]*?barrierActive:\s*false,[\s\S]*?pendingPostBarrierRender:\s*false,/.test(timesJs),
    "times.js worshipBootState must declare pendingPostBarrierRender dirty flag"
  );
  {
    const renderFnMatch = timesJs.match(/function renderWorshipTimes\(\) \{[\s\S]*?\n\}/);
    const renderFnSrc = renderFnMatch ? renderFnMatch[0] : "";
    const barrierGuardIdx = renderFnSrc.indexOf("if (worshipBootState.barrierActive)");
    const buildStationsIdx = renderFnSrc.indexOf("buildWorshipStations(");
    const updateHeroIdx = renderFnSrc.indexOf("updateHeroClock(");
    const renderSectionsIdx = renderFnSrc.indexOf("renderWorshipSections(");
    assert(
      barrierGuardIdx > 0 &&
      buildStationsIdx > barrierGuardIdx &&
      updateHeroIdx > barrierGuardIdx &&
      renderSectionsIdx > barrierGuardIdx &&
      renderFnSrc.includes("worshipBootState.pendingPostBarrierRender = true;") &&
      renderFnSrc.includes("state.dirtyTabs.tracker = true;"),
      "times.js renderWorshipTimes must short-circuit when worshipBootState.barrierActive is true before buildWorshipStations/updateHeroClock/renderWorshipSections"
    );
  }
  assert(
    /function tickWorshipClock\(\)\s*\{\s*if \(!hasResolvedLocation\(\) \|\| worshipBootState\.barrierActive\) return;/.test(timesJs),
    "times.js tickWorshipClock must return early while worshipBootState.barrierActive is true"
  );
  assert(
    /Promise\.all\(\[catalogWait, ipWait\]\)\.then\(\(\) => \{[\s\S]*?worshipBootState\.barrierActive = false;[\s\S]*?worshipBootState\.pendingPostBarrierRender = false;[\s\S]*?invalidateWorshipSections\(\);[\s\S]*?renderWorshipTimes\(\);/.test(timesJs),
    "times.js armWorshipBootBarrier must clear barrierActive and pendingPostBarrierRender, invalidate sections, and run one authoritative renderWorshipTimes() pass"
  );
  // Runtime simulation of pre-barrier IP resolution + catalog hydration + 1s clock tick
  {
    let buildStationsCalls = 0;
    let renderSectionsCalls = 0;
    let invalidations = 0;
    const bootState = { barrierActive: true, pendingPostBarrierRender: false };
    let locationResolved = false;
    let resolveIp;
    let resolveCatalog;
    const ipWait = new Promise(r => { resolveIp = r; });
    const catalogWait = new Promise(r => { resolveCatalog = r; });

    const simRenderWorshipTimes = () => {
      if (!locationResolved) return;
      if (bootState.barrierActive) {
        bootState.pendingPostBarrierRender = true;
        return;
      }
      buildStationsCalls++;
      renderSectionsCalls++;
    };
    const simTickWorshipClock = () => {
      if (!locationResolved || bootState.barrierActive) return;
      simRenderWorshipTimes();
    };
    const barrierDone = Promise.all([catalogWait, ipWait]).then(() => {
      if (!bootState.barrierActive) return;
      bootState.barrierActive = false;
      bootState.pendingPostBarrierRender = false;
      invalidations++;
      simRenderWorshipTimes();
    });

    // IP resolves while barrierActive is true
    locationResolved = true;
    simRenderWorshipTimes();
    // 1-second tick fires while barrierActive is true
    simTickWorshipClock();
    // Catalog hydrates while barrierActive is true
    simRenderWorshipTimes();

    assert(
      bootState.pendingPostBarrierRender === true &&
      buildStationsCalls === 0 &&
      renderSectionsCalls === 0,
      `Pre-barrier IP/catalog/tick events must trigger 0 buildWorshipStations/renderWorshipSections calls (got ${buildStationsCalls}/${renderSectionsCalls})`
    );

    resolveIp();
    resolveCatalog();
    await barrierDone;
    assert(
      bootState.barrierActive === false &&
      bootState.pendingPostBarrierRender === false &&
      invalidations === 1 &&
      buildStationsCalls === 1 &&
      renderSectionsCalls === 1,
      `Post-barrier settlement must execute exactly 1 authoritative render pass (got invalidations=${invalidations}, build=${buildStationsCalls}, sections=${renderSectionsCalls})`
    );
  }

  // 7. Consolidated lazy times-interactions.js module & hidden panel gating
  assert(
    existsSync(resolve(REPO_ROOT, "assets/js/pages/times-interactions.js")) &&
    timesJs.includes('import("./times-interactions.js")') &&
    /function loadTimesInteractionsModule\(\)[\s\S]*?timesInteractionsModPromise = null;/.test(timesJs),
    "times.js must lazily load ./times-interactions.js via cached loadTimesInteractionsModule() that resets on failure"
  );
  for (const fnSig of [
    "function renderTimerFilterBar(",
    "function handleTimerFilterToggle(",
    "function syncDeedFilterToolbar(",
    "function populateDrawerList(",
    "function findOccasionTimedStationWrap(",
    "function openAndScrollStationDrawer(",
    "function getStationGuide(",
    "function autoDisableAlertsForOptionalOptions("
  ]) {
    assert(
      !timesJs.includes(fnSig) && timesInteractionsJs.includes(fnSig),
      `Interaction-only helper '${fnSig}' must live in assets/js/pages/times-interactions.js and NOT eagerly in times.js`
    );
  }
  assert(
    /if \(worshipOptionsOpen\) \{[\s\S]*?renderTimerFilterBar/.test(timesJs) &&
    /handleWorshipOptionsToggleClick\(\) \{[\s\S]*?if \(worshipOptionsOpen\)/.test(timesJs) &&
    /function ensureAnytimeShelfToolbar[\s\S]*?if \(refs\.panel\.hidden\) return;/.test(timesJs),
    "times.js must gate renderTimerFilterBar behind worshipOptionsOpen and syncAnytimeShelfToolbar behind open shelf panel state"
  );
  assert(
    !swJs.includes("times-interactions.js") &&
    !indexHtml.includes("times-interactions.js"),
    "times-interactions.js must NOT be listed in sw.js CORE_ASSETS or index.html modulepreload tags"
  );

  // 8. Lazy subsystem extraction, asset budgets, overlays CSS split, modulepreload graph parity, SW immutable cache, and merged WOFF2 (formerly perf-batch-4b)
  const baseCss = readText("assets/css/base.css");
  const overlaysCss = readText("assets/css/overlays.css");
  const deedSharedCss = readText("assets/css/deed-shared.css");
  const tasbihSharedCss = readText("assets/css/tasbih-shared.css");
  const expectedQuery = parseSwCacheInfo(swJs)?.expectedQuery || "";

  for (const modPath of [
    "assets/js/hijri-modal.js", "assets/js/adhan-audio.js", "assets/js/offline-details.js",
    "assets/js/provenance-popover.js", "assets/js/catalog-store.js", "assets/js/worship-history.js", "assets/js/search-helpers.js"
  ]) {
    assert(existsSync(resolve(REPO_ROOT, modPath)), `Missing extracted module ${modPath}`);
  }
  assert(swJs.includes("url.pathname.includes('/assets/js/')") && swJs.includes("scheduleCachePut(cache, cacheKey, clean)"), "sw.js runtime static-asset fetch handler must cache lazy JS modules on first request");
  assert(
    coreJs.includes('import("./hijri-modal.js")') && coreJs.includes('import("./adhan-audio.js")') &&
    coreJs.includes('import("./offline-details.js")') && coreJs.includes('import("./provenance-popover.js")') &&
    coreJs.includes('import("./catalog-store.js")') && coreJs.includes('import("./worship-history.js")'),
    "core-app.js must dynamically import extracted lazy/route modules via _loadLazyModule"
  );

  const { coreAppBytes: coreBytes, baseCssBytes, baseCssGzBytes: baseCssGzip } = assertCoreAssetBudgets(assert, { checkGzip: true, baseCss });
  const overlaysCssBytes = Buffer.byteLength(overlaysCss, "utf8");
  const deedSharedCssBytes = Buffer.byteLength(deedSharedCss, "utf8");
  assert(overlaysCssBytes + deedSharedCssBytes > 40000 && overlaysCssBytes > 30000 && deedSharedCssBytes > 8000, `assets/css/overlays.css (${overlaysCssBytes} B) + assets/css/deed-shared.css (${deedSharedCssBytes} B) must contain extracted modal/overlay and shared deed rules`);
  assert(baseCss.includes(".tasbih-fab{") && !baseCss.includes(".tasbih-tap-btn{") && tasbihSharedCss.includes(".tasbih-tap-btn{"), "base.css must retain .tasbih-fab{ while modal-only .tasbih-tap-btn{ rules live in assets/css/tasbih-shared.css");
  assert(!baseCss.includes(".modal-root{") && overlaysCss.includes(".modal-root{"), "modal-root rules must live in overlays.css, not base.css");
  assert(coreJs.includes("function ensureOverlaysCss()"), "core-app.js must define ensureOverlaysCss()");

  const pageEntries = [
    { html: "index.html", entry: "assets/js/pages/times.min.js", expectedCount: 10 },
    { html: "calendar.html", entry: "assets/js/pages/calendar.min.js", expectedCount: 9 },
    { html: "library.html", entry: "assets/js/pages/library.min.js", expectedCount: 9 },
    { html: "tracker.html", entry: "assets/js/pages/tracker.min.js", expectedCount: 7 },
    { html: "settings.html", entry: "assets/js/pages/settings.min.js", expectedCount: 10 },
    { html: "aml.html", entry: "assets/js/pages/aml.min.js", expectedCount: 8, allowReaderModules: true }
  ];
  for (const { html, entry, expectedCount, allowReaderModules } of pageEntries) {
    const htmlSrc = readText(html);
    const headMatch = htmlSrc.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i);
    const headSrc = headMatch ? headMatch[1] : "";
    const themeMetaMatch = headSrc.match(/<meta\b[^>]*\bid="themeMeta"[^>]*>/i);
    const themeBootTag = `<script src="./assets/js/theme-boot.min.js${expectedQuery}"></script>`;
    const themeBootIdx = headSrc.indexOf(themeBootTag);
    const firstStylesheetMatch = headSrc.match(/<link\b[^>]*\brel="stylesheet"[^>]*>/i);
    assert(
      Boolean(themeMetaMatch) &&
      themeBootIdx !== -1 &&
      Boolean(firstStylesheetMatch) &&
      themeMetaMatch.index < themeBootIdx &&
      themeBootIdx < firstStylesheetMatch.index,
      `${html} must place synchronous ${themeBootTag} after #themeMeta and before the first <link rel="stylesheet"> in <head>`
    );
    assert(!htmlSrc.includes("overlays.css") && !htmlSrc.includes("overlays.min.css"), `${html} must not include render-blocking overlays CSS link`);
    if (html !== "aml.html") assert(!htmlSrc.includes("deed-shared.css") && !htmlSrc.includes("deed-shared.min.css"), `${html} must not include render-blocking deed-shared CSS link`);
    const graph = computeTransitiveStaticGraph(entry);
    if (html === "aml.html") {
      for (const forbidden of ["assets/js/astro-engine.min.js", "assets/js/deed-modal.min.js", "assets/js/collections-prefs.min.js"]) {
        assert(!graph.has(forbidden), `aml.html cold static graph must not include ${forbidden}`);
      }
    }
    const expectedHrefs = new Set(Array.from(graph, rel => (rel === entry ? `./${rel}${expectedQuery}` : `./${rel}`)));
    const actualHrefs = Array.from(htmlSrc.matchAll(/<link\s+rel="modulepreload"\s+href="([^"]+)"(?:\s+fetchpriority="low")?\s*>/g), m => m[1]);
    const actualSet = new Set(actualHrefs);
    assert(actualSet.size === actualHrefs.length, `${html} contains duplicate modulepreload hrefs`);
    assert(actualSet.size === expectedCount && graph.size === expectedCount, `${html} must preload ${expectedCount} static modules (got ${actualSet.size} tags, ${graph.size} graph nodes)`);
    for (const href of expectedHrefs) assert(actualSet.has(href), `${html} missing <link rel="modulepreload" href="${href}">`);
    for (const href of actualSet) {
      assert(expectedHrefs.has(href), `${html} has extra/non-static modulepreload href="${href}"`);
      const bare = href.split("?")[0];
      const allowedOnAml = allowReaderModules && (bare === "./assets/js/reader.min.js" || bare === "./assets/js/provenance-popover.min.js");
      if (!allowedOnAml) assert(!LAZY_ONLY_MODULES.has(bare), `${html} must not modulepreload lazy module ${bare}`);
    }
    if (html === "calendar.html" || html === "library.html" || html === "settings.html" || html === "tracker.html") assert(!actualSet.has("./assets/js/worship-schedule.min.js"), `${html} must never preload worship-schedule.min.js`);
    if (html === "aml.html") assert(!actualSet.has("./assets/js/catalog-store.min.js"), "aml.html must not modulepreload catalog-store.min.js");
    if (html === "tracker.html") {
      for (const forbidden of ["./assets/js/worship-engine.min.js", "./assets/js/day-buckets.min.js", "./assets/js/tasbih-modal.min.js"]) {
        assert(!actualSet.has(forbidden), `tracker.html must never preload ${forbidden}`);
      }
    }
    if (html === "settings.html") assert(!actualSet.has("./assets/js/pages/tracker.min.js"), "settings.html must never preload pages/tracker.min.js");
    assert(htmlSrc.includes('<link rel="preload" href="./assets/fonts/noto-kufi-arabic-core.woff2" as="font" type="font/woff2" crossorigin>'), `${html} must preload ./assets/fonts/noto-kufi-arabic-core.woff2`);
    assert(!htmlSrc.includes("noto-kufi-arabic-arabic.woff2") && !htmlSrc.includes("noto-kufi-arabic-latin.woff2"), `${html} must not reference legacy font files`);
  }

  assert(swJs.includes("k !== STATIC_IMMUTABLE_CACHE"), "sw.js activate cleanup must whitelist STATIC_IMMUTABLE_CACHE");
  assert(!swJs.includes("'./assets/js/theme-boot.js',") && !swJs.includes("'./assets/js/theme-boot.min.js',"), "sw.js CORE_ASSETS must remove duplicate unversioned theme-boot");
  const precacheFn = swJs.match(/async function precacheAssets[\s\S]*?\n\}/)?.[0] || "";
  assert(precacheFn.length > 0 && !precacheFn.includes("cache: 'reload'"), "sw.js precacheAssets must not use unconditional { cache: 'reload' }");
  assert(precacheFn.includes("cache: 'default'") && precacheFn.includes("cache: 'no-cache'"), "sw.js precacheAssets must use 'default' for versioned/immutable assets and 'no-cache' for unversioned assets");
  assert(precacheFn.includes("HTML_CLEAN_ROUTES") && swJs.includes("'./index.html': './'"), "sw.js precacheAssets must fetch canonical clean HTML routes to avoid HTTP 307 redirects");
  assert(/const PRECACHE_CONCURRENCY\s*=\s*[456];/.test(swJs), "sw.js must bound precacheAssets concurrency to 4-6");
  assert(/window\.addEventListener\("load",\s*\(\)\s*=>\s*\{[\s\S]*?requestIdleCallback\([\s\S]*?timeout:\s*2000[\s\S]*?navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs) || /const registerSw\s*=\s*\(\)\s*=>\s*\{\s*navigator\.serviceWorker\.register\("sw\.js"\)/.test(coreJs), "core-app.js must defer navigator.serviceWorker.register('sw.js') to requestIdleCallback with 2000ms fallback after window.load");

  const coreFontPath = resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-core.woff2");
  assert(existsSync(coreFontPath), "assets/fonts/noto-kufi-arabic-core.woff2 must exist");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-arabic.woff2")), "Legacy noto-kufi-arabic-arabic.woff2 must be removed");
  assert(!existsSync(resolve(REPO_ROOT, "assets/fonts/noto-kufi-arabic-latin.woff2")), "Legacy noto-kufi-arabic-latin.woff2 must be removed");
  const coreFontBytes = existsSync(coreFontPath) ? statSync(coreFontPath).size : 0;
  assert(coreFontBytes > 10000 && coreFontBytes < 65000, `noto-kufi-arabic-core.woff2 size (${coreFontBytes} B) must be between 10 KB and 65 KB`);
  const fontFaceMatches = baseCss.match(/@font-face\{[^}]+\}/g) || [];
  assert(fontFaceMatches.length === 1, `base.css must declare exactly 1 @font-face rule (got ${fontFaceMatches.length})`);
  const fontFaceRule = fontFaceMatches[0] || "";
  assert(fontFaceRule.includes("../fonts/noto-kufi-arabic-core.woff2"), "base.css @font-face must reference ../fonts/noto-kufi-arabic-core.woff2");
  const unicodeRanges = parseUnicodeRange(fontFaceRule.match(/unicode-range:([^;}\n]+)/)?.[1] || "");
  assert(unicodeRanges.length > 0, "base.css @font-face must declare unicode-range");
  assert(swJs.includes("'./assets/fonts/noto-kufi-arabic-core.woff2'") && !swJs.includes("noto-kufi-arabic-arabic.woff2") && !swJs.includes("noto-kufi-arabic-latin.woff2"), "sw.js CORE_ASSETS must reference only ./assets/fonts/noto-kufi-arabic-core.woff2");

  const uncovered = new Set();
  for (const rel of [
    "index.html", "calendar.html", "library.html", "tracker.html", "settings.html", "aml.html",
    ...walkFiles("assets/js").filter(f => f.endsWith(".js")),
    ...walkFiles("data").filter(f => f.endsWith(".json"))
  ]) {
    for (const ch of readText(rel)) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20 || cp === 0x2500) continue;
      if (!unicodeRanges.some(([lo, hi]) => cp >= lo && cp <= hi)) uncovered.add(`U+${cp.toString(16).toUpperCase().padStart(4, "0")}`);
    }
  }
  assert(uncovered.size === 0, `Codepoints outside declared @font-face unicode-range: ${Array.from(uncovered).join(", ")}`);

  // 9. Scoped modal CSS, parallel cities.json prefetch & warmup, /library conditional catalog preload, early IP geo prefetch (formerly perf-v244)
  const settingsHtml = readText("settings.html");
  const settingsCss = readText("assets/css/settings.css");
  assert(coreJs.includes("const ensureTasbihCss =") && coreJs.includes("const ensureDeedSharedCss ="), "core-app.js must define memoized ensureTasbihCss and ensureDeedSharedCss");
  assert(settingsHtml.includes("assets/css/settings.min.css") && settingsCss.includes(".typo-row{"), "settings.html must load assets/css/settings.min.css statically with merged .typo-* controls");
  const ensureOverlaysMatch = coreJs.match(/function ensureOverlaysCss\(\)\s*\{[\s\S]*?\n\}/);
  assert(Boolean(ensureOverlaysMatch) && !ensureOverlaysMatch[0].includes("typography-controls.css") && !ensureOverlaysMatch[0].includes("DEED_SHARED_CSS_HREF"), "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets");
  assert(/const LAZY_REGISTRY\s*=\s*\{/.test(coreJs) && /"location-hub":\s*\{[\s\S]*?import\("\.\/location-hub\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"backup":\s*\{[\s\S]*?import\("\.\/backup\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"imsakiyah-modal":\s*\{[\s\S]*?import\("\.\/imsakiyah-modal\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"qibla":\s*\{[\s\S]*?import\("\.\/qibla\.js"\)[\s\S]*?overlay:\s*1/.test(coreJs) && /"tasbih-modal":\s*\{[\s\S]*?import\("\.\/tasbih-modal\.js"\)[\s\S]*?overlay:\s*1[\s\S]*?css:\s*\[ensureTasbihCss\]/.test(coreJs) && /toggleDlgSourcePopover[\s\S]*?ensureDeedSharedCss\(\)/.test(coreJs), "core-app.js LAZY_REGISTRY must map each lazy modal to its exact stylesheet dependencies");
  assert(/function toggleHeaderPopover[\s\S]*?runWithOverlaysCss/.test(coreJs) && /async function openStationModal[\s\S]*?ensureDeedSharedCss\(\)/.test(timesInteractionsJs) && /function openCollectionNameModal[\s\S]*?ensureDeedSharedCss\(\)/.test(libraryJs), "toggleHeaderPopover must load overlays CSS, openStationModal must load deed-shared.css, and openCollectionNameModal must load deed-shared.css");
  assert(/function prefetchCitiesJson\(\)[\s\S]*?isManifestFileStale\?\.\("cities\.json"\)[\s\S]*?\.\/data\/cities\.json/.test(coreJs) && /function openLocationModal\([\s\S]*?prefetchCitiesJson\(\)[\s\S]*?_loadLazy\("location-hub"\)/.test(coreJs) && /async function loadCitiesCatalog\(options = \{\}\)[\s\S]*?options\.prefetchedCitiesPromise/.test(locationHubJs) && /function ensureCitiesLoaded\(options = \{\}\)[\s\S]*?prefetchedCitiesPromise/.test(locationHubJs), "openLocationModal must prefetch ./data/cities.json in parallel with _loadLazy('location-hub') and reuse it in location-hub.js");
  assert(/"notif-ui":\s*\{[\s\S]*?import\("\.\/notif-ui\.js"\)[\s\S]*?overlayIf:\s*canExpandNotifPopover/.test(coreJs) && /cfg\.overlayIf\(\)\s*\?\s*Promise\.all\(\[_lazyCache\[key\],\s*ensureOverlaysCss\(\)\]\)/.test(coreJs), "notif-ui in LAZY_REGISTRY must load ensureOverlaysCss() in parallel with notif-ui.js when popover can expand");
  assert(/const WARMUP_KEY_MAP\s*=\s*\{[\s\S]*?notif:\s*"notif-ui"/.test(coreJs) && /function bindModalWarmup\(el,\s*kind\)[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?_loadLazy\(key\)\.catch/.test(coreJs) && /bindModalWarmup\(hijriOffsetBtnEl,\s*"hijri"\)/.test(coreJs) && /bindModalWarmup\(\$\("#notifBtn"\),\s*"notif"\)/.test(coreJs) && /bindModalWarmup\(locPill,\s*"location"\)/.test(timesJs) && /bindModalWarmup\(timetableBtn,\s*"timetable"\)/.test(timesJs) && /bindModalWarmup\(qiblaBtn,\s*"qibla"\)/.test(timesJs), "Primary modal triggers must bind passive pointerdown/focusin warmup with saveData guard");

  const runThemeBootLibrary = ({ warm, saved, metaCached = false }) => {
    const storageEntries = new Map();
    if (warm) storageEntries.set("mafatih_catalog_idb_warm_v1", "1");
    if (saved) storageEntries.set("mafatih_bookmarks", JSON.stringify([58]));
    if (metaCached) storageEntries.set("mafatih_saved_deed_meta_v1", JSON.stringify({ "58": { id: 58, title: "دعاء كميل", type: "أدعية" } }));
    return runThemeBootSandbox({ pathname: "/library", storageEntries, captureHeadAppends: true, bootSrc: themeBootJs }).appended;
  };
  const coldSavedLinks = runThemeBootLibrary({ warm: false, saved: true, metaCached: false });
  const warmSavedLinks = runThemeBootLibrary({ warm: true, saved: true, metaCached: false });
  assert(coldSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && coldSavedLinks.some(l => l.rel === "preload" && l.as === "fetch" && l.href === "./data/mafatih_index.json") && coldSavedLinks.length === 2, `theme-boot.js on /library (cold IDB + uncached saved items) must inject catalog-store.min.js modulepreload and mafatih_index.json fetch preload`);
  assert(warmSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") && !warmSavedLinks.some(l => l.href === "./data/mafatih_index.json") && warmSavedLinks.length === 1, `theme-boot.js on /library (warm IDB + uncached saved items) must inject only catalog-store.min.js modulepreload`);
  assert(runThemeBootLibrary({ warm: false, saved: true, metaCached: true }).length === 0, "theme-boot.js on /library (saved items covered by mafatih_saved_deed_meta_v1) must inject zero preload links");
  assert(runThemeBootLibrary({ warm: false, saved: false, metaCached: false }).length === 0, "theme-boot.js on /library (empty library) must inject zero preload links");
  assert(/function hasUncachedSavedLibraryItems\(\)/.test(libraryJs) && /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs) && /const hasMissingActiveMeta = !state\.dataLoaded && activeIds\.some\(id => !getCatalogItemById\(id\)\);[\s\S]*?if \(hasMissingActiveMeta\)[\s\S]*?loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(libraryJs), "pages/library.js must gate catalogNeeds.index on hasUncachedSavedLibraryItems() while keeping the renderLibraryTab() fallback intact");

  assert(indexHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "index.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  assert(settingsHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "settings.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  assert(trackerHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'), "tracker.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>");
  const bootPageMatch = coreJs.match(/function bootPage\(pageConfig = \{\}\) \{[\s\S]*?const runInit = \(\) => \{/);
  assert(Boolean(bootPageMatch) && /pageConfig\??\.parallelIpGeo\s*===\s*true/.test(bootPageMatch[0]) && !bootPageMatch[0].includes('p !== "aml"') && bootPageMatch[0].includes("IP_GEOLOCATION_ENDPOINT") && bootPageMatch[0].includes("autoDetectLocationByIpIfUnset") && bootPageMatch[0].includes("prefetchedResponsePromise"), "core-app.js bootPage() must use strict opt-in parallelIpGeo === true (without p !== 'aml') and start IP geolocation fetch in parallel before DOMContentLoaded");
  assert(/bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(trackerJs) && /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(settingsJs) && /bootPage\(\{[\s\S]*?parallelIpGeo:\s*true/.test(timesJs), "times.js, tracker.js, and settings.js must explicitly opt into parallelIpGeo: true");
  assert(!/parallelIpGeo/.test(calendarJs) && !/parallelIpGeo/.test(libraryJs), "calendar.js and library.js must omit parallelIpGeo to stay opted out on cold boot");
  assert(/async function detectLocationByIp\(options = \{\}\)[\s\S]*?options\.prefetchedResponsePromise/.test(locationIpJs), "location-ip.js detectLocationByIp() must accept and reuse an optional prefetchedResponsePromise");
  const barrierMatch = timesJs.match(/const BOOT_IP_BARRIER_MS\s*=\s*(\d+);/);
  assert(Boolean(barrierMatch) && Number(barrierMatch[1]) <= 350, `times.js BOOT_IP_BARRIER_MS must be capped at 350ms (got ${barrierMatch ? barrierMatch[1] : "none"})`);
  assert(timesJs.includes("function scheduleDeferredLocationReflow()") && coreJs.includes("shouldDeferWorshipReflow"), "Deferred CLS-safe post-paint location reflow must remain intact");

  return {
    name: "perf-budgets",
    ok: errors.length === 0,
    errors,
    summary: `Perf budgets & preloads verified (core-app ${(coreBytes / 1024).toFixed(1)}KB, base.css ${(baseCssBytes / 1024).toFixed(1)}KB/${(baseCssGzip / 1024).toFixed(1)}KB gz, 6-page modulepreload parity, WOFF2 ${(coreFontBytes / 1024).toFixed(1)}KB, tick guards, scoped CSS & IP prefetch)`
  };
}

await runCli(import.meta.url, validatePerfBudgets);
