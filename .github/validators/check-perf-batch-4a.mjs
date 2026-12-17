import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { REPO_ROOT, readText, runCli, createAssert } from "./lib/load-data.mjs";
import WorshipSchedule from "../../assets/js/worship-schedule.js";

export async function validatePerfBatch4a() {
  const { errors, assert } = createAssert();

  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  const timesJs = readText("assets/js/pages/times.js");
  const alertSyncJs = readText("assets/js/alert-sync.js");
  const coreJs = readText("assets/js/core-app.js");
  const catalogStoreJs = readText("assets/js/catalog-store.js");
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
    /async function writeCatalogToIdb\(bundle\)[\s\S]*?hasSchedule: Boolean\([\s\S]*?bundle\.calendarSchedule[\s\S]*?prev && prev\.hasSchedule[\s\S]*?hasBuckets: Boolean\([\s\S]*?bundle\.hijriDayBuckets[\s\S]*?prev && prev\.hasBuckets/.test(catalogStoreJs),
    "catalog-store.js writeCatalogToIdb must merge partial catalog updates to preserve cached calendarSchedule and hijriDayBuckets"
  );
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

  // 3. Dedicated lazy IP geolocation module (27c9f983)
  const expectedIpExports = [
    "OFFLINE_FALLBACK_CITIES",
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
    locationHubJs.includes('from "./location-ip.js"') && /export \{[\s\S]*?autoDetectLocationByIpIfUnset/.test(locationHubJs),
    "assets/js/location-hub.js must import from ./location-ip.js and keep autoDetectLocationByIpIfUnset exported"
  );
  assert(
    /function loadLocationIpModule\(\)\s*\{\s*return _loadLazyModule\("location-ip",\s*\(\)\s*=>\s*import\("\.\/location-ip\.js"\)\);\s*\}/.test(coreJs) &&
    /function autoDetectLocationByIpIfUnset[\s\S]*?return loadLocationIpModule\(\)\.then\(mod => mod\.autoDetectLocationByIpIfUnset\(options\)\);/.test(coreJs),
    "core-app.js autoDetectLocationByIpIfUnset must load ./location-ip.js via loadLocationIpModule() and not ./location-hub.js"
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
    (themeBootJs.includes("data/deeds/") || amlHtml.includes("data/deeds/")) &&
    amlJs.includes("data/deeds/"),
    "aml.html must not preload mafatih_index.json and must prefetch per-deed ./data/deeds/<id>.json bundles"
  );
  const fetchColdMatch = catalogStoreJs.match(/const fetchColdBundle = \(\) => \{[\s\S]*?return Promise\.all\(\[[\s\S]*?\]\)/);
  assert(
    Boolean(fetchColdMatch) && !fetchColdMatch[0].includes("forceRefresh: true"),
    "catalog-store.js fetchColdBundle must omit forceRefresh: true so cold fetches can hit SW CacheStorage"
  );
  assert(
    indexHtml.includes('<div id="dailyUntimedWrap" class="daily-untimed-wrap"></div>'),
    "index.html #dailyUntimedWrap must be visible by default (no hidden attribute)"
  );
  assert(
    /loadCatalogInBackground\(pageConfig\.catalogNeeds\);[\s\S]*?pageConfig\.onRender\(\)/.test(coreJs),
    "core-app.js bootPage must start loadCatalogInBackground() before synchronous pageConfig.onRender()"
  );
  assert(
    timesJs.includes("showDrawerShell") && timesJs.includes("isLoadingShell") && timesJs.includes("أعمال اليوم"),
    "times.js must render pass-1 .w-drawer-toggle and collapsed .anytime-shelf shells"
  );
  assert(
    timesCss.includes("#dailySummaryBar{min-width:") &&
    timesJs.includes('width="16" height="16" aria-hidden="true" id="miniClockIcon"'),
    "times.css must reserve min-width on #dailySummaryBar and times.js must set explicit 16px dimensions on svg#miniClockIcon"
  );

  return {
    name: "perf-batch-4a",
    ok: errors.length === 0,
    errors,
    summary: "Tick memoization/guards, route-scoped catalog & lazy citations, location-ip split, detail staleness gating & in-memory hashes, and home preloads & pass-1 layout shells verified"
  };
}

await runCli(import.meta.url, validatePerfBatch4a);
