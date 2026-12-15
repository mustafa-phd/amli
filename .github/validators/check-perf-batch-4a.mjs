import { readText, isDirectExecution } from "./lib/load-data.mjs";
import WorshipSchedule from "../../assets/js/worship-schedule.js";

export async function validatePerfBatch4a() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const worshipScheduleJs = readText("assets/js/worship-schedule.js");
  const timesJs = readText("assets/js/pages/times.js");
  const coreJs = readText("assets/js/core-app.js");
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
  assert(timesJs.includes("lastTimesDateNavKey"), "times.js must guard renderTimesDateNav with a state key");
  assert(
    /const groupSig = list => list\.map\(st => \{[\s\S]*?st\.time\.getTime\(\)/.test(timesJs),
    "times.js groupSig must use st.time.getTime() instead of fmtTime formatting"
  );
  assert(
    timesJs.includes("alertStationsCache") &&
    /const alertStations = buildAlertStations\(now, coreStations\);\s*checkStationNotifications\(now, coreStations, alertStations\);\s*scheduleNextStationAlert\(now, coreStations, alertStations\);/.test(timesJs),
    "times.js must deduplicate buildAlertStations across notification, scheduling, and SW sync"
  );
  assert(
    /function syncScheduleToServiceWorker[\s\S]*?if \(!force && preSig === lastSwScheduleSig/.test(timesJs),
    "times.js syncScheduleToServiceWorker must guard buildSwSchedulePayload with a pre-format signature"
  );

  // 2. Route-scoped catalog loading & on-demand citations (2bdc83fe)
  const hydrateFnMatch = coreJs.match(/function hydrateCatalogState\(bundle\) \{[\s\S]*?\n\}/);
  assert(
    hydrateFnMatch && !hydrateFnMatch[0].includes("ensureCitationsLoaded"),
    "core-app.js hydrateCatalogState must NOT unconditionally call ensureCitationsLoaded()"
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
    /async function writeCatalogToIdb\(bundle\)[\s\S]*?calendarSchedule: bundle\.calendarSchedule \|\| \(prev && prev\.calendarSchedule\)[\s\S]*?hijriDayBuckets: bundle\.hijriDayBuckets \|\| \(prev && prev\.hijriDayBuckets\)/.test(coreJs),
    "core-app.js writeCatalogToIdb must merge partial catalog updates to preserve cached calendarSchedule and hijriDayBuckets"
  );
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/.test(timesJs), "times.js must request index+schedule+buckets");
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/.test(calendarJs), "calendar.js must request index+schedule+buckets");
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*true,\s*buckets:\s*true\s*\}/.test(trackerJs), "tracker.js must request index+schedule+buckets");
  assert(/catalogNeeds:\s*\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs), "library.js must request index only");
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
  assert(swJs.includes("'./assets/js/location-ip.js'"), "sw.js CORE_ASSETS must precache ./assets/js/location-ip.js");

  // 4. Detail cache staleness gating & in-memory manifest hashes (467f6453)
  assert(
    /async function fetchItemDetail[\s\S]*?if \(cached\) \{\s*if \(chunkStale\) \{\s*fetchItemDetailFromNetwork\(itemId, undefined, \{ forceRefresh: true \}\)/.test(offlineDetailsJs),
    "offline-details.js fetchItemDetail must return cached immediately without network fetch when chunkStale is false"
  );
  assert(
    /function isManifestFileStale[\s\S]*?state\.manifestHashes/.test(coreJs) &&
    coreJs.includes("manifestHashesHydratedFromStorage") &&
    /function recordManifestFileHash[\s\S]*?if \(stored\[filename\] === remoteHash\)/.test(coreJs),
    "core-app.js must resolve isManifestFileStale from memory first and skip unchanged localStorage writes in recordManifestFileHash"
  );
  assert(
    /\[MAFATIH_MANIFEST_HASHES_KEY\]:\s*"manifestHashes"/.test(coreJs) &&
    /case "manifestHashes":/.test(coreJs),
    "core-app.js cross-tab storage sync must refresh state.manifestHashes on mafatih_manifest_hashes_v1 updates"
  );

  // 5. Home preload hints & pass-1 layout shells (5441bb4a)
  for (const href of ["./data/mafatih_index.json", "./data/hijri_day_buckets.json", "./data/calendar_schedule.json"]) {
    assert(
      indexHtml.includes(`<link rel="preload" href="${href}" as="fetch" crossorigin>`),
      `index.html must preload ${href} as fetch with crossorigin`
    );
  }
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

  // 6. Lockstep cache bump >= v160
  const cacheMatch = swJs.match(/CACHE_NAME\s*=\s*'mafatih-m3-v(\d+)'/);
  const cacheVer = cacheMatch ? Number(cacheMatch[1]) : 0;
  assert(cacheVer >= 160, `sw.js CACHE_NAME must be >= mafatih-m3-v160 (got v${cacheVer})`);
  const expectedQuery = `?v=${cacheVer}`;
  for (const f of ["sw.js", "index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const txt = readText(f);
    assert(!txt.includes("?v=159"), `${f} must not retain stale ?v=159`);
    assert(txt.includes(expectedQuery), `${f} must reference ${expectedQuery}`);
  }

  return {
    name: "perf-batch-4a",
    ok: errors.length === 0,
    errors,
    summary: "Tick memoization/guards, route-scoped catalog & lazy citations, location-ip split, detail staleness gating & in-memory hashes, home preloads & pass-1 layout shells, and v160 lockstep verified"
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validatePerfBatch4a();
  if (!res.ok) {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
  console.log(`[PASS] ${res.name}: ${res.summary}`);
}
