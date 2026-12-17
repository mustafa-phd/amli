import { readText, runCli, createAssert } from "./lib/load-data.mjs";

export async function validatePerfV244() {
  const { errors, assert } = createAssert();

  const coreJs = readText("assets/js/core-app.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const locationIpJs = readText("assets/js/location-ip.js");
  const themeBootJs = readText("assets/js/theme-boot.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const timesJs = readText("assets/js/pages/times.js");
  const indexHtml = readText("index.html");

  // 1. Scoped per-modal CSS loaders, parallel cities.json prefetch, and pointer-intent warmup
  assert(
    coreJs.includes("function ensureOverlaysCss()") &&
    coreJs.includes("const ensureAlertCardCss =") &&
    coreJs.includes("const ensureTypographyControlsCss =") &&
    coreJs.includes("const ensureVerifyBadgeCss =") &&
    coreJs.includes("const ensureTasbihCss =") &&
    coreJs.includes("const ensureDeedSharedCss ="),
    "core-app.js must define memoized ensureOverlaysCss, ensureAlertCardCss, ensureTypographyControlsCss, ensureVerifyBadgeCss, ensureTasbihCss, and ensureDeedSharedCss"
  );
  const ensureOverlaysMatch = coreJs.match(/function ensureOverlaysCss\(\)\s*\{[\s\S]*?\n\}/);
  assert(
    Boolean(ensureOverlaysMatch) &&
    !ensureOverlaysMatch[0].includes("TYPOGRAPHY_CONTROLS_CSS_HREF") &&
    !ensureOverlaysMatch[0].includes("VERIFY_BADGE_CSS_HREF") &&
    !ensureOverlaysMatch[0].includes("ALERT_CARD_SHARED_CSS_HREF") &&
    !ensureOverlaysMatch[0].includes("DEED_SHARED_CSS_HREF"),
    "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets"
  );
  assert(
    /function _loadLazyOverlayModule\(key,\s*importer,\s*extraCss\s*=\s*\[\]\)/.test(coreJs) &&
    /function loadLocationHubModule\(\)\s*\{\s*return _loadLazyOverlayModule\("location-hub",\s*\(\)\s*=>\s*import\("\.\/location-hub\.js"\),\s*\[ensureAlertCardCss\]\);/.test(coreJs) &&
    /function loadBackupModule\(\)\s*\{\s*return _loadLazyOverlayModule\("backup",\s*\(\)\s*=>\s*import\("\.\/backup\.js"\),\s*\[ensureAlertCardCss\]\);/.test(coreJs) &&
    /function loadImsakiyahModule\(\)\s*\{\s*return _loadLazyOverlayModule\("imsakiyah-modal",\s*\(\)\s*=>\s*import\("\.\/imsakiyah-modal\.js"\)\);/.test(coreJs) &&
    /function loadQiblaModule\(\)\s*\{\s*return _loadLazyOverlayModule\("qibla",\s*\(\)\s*=>\s*import\("\.\/qibla\.js"\)\);/.test(coreJs) &&
    /toggleDlgSourcePopover[\s\S]*?ensureVerifyBadgeCss\(\)[\s\S]*?ensureDeedSharedCss\(\)/.test(coreJs),
    "core-app.js _loadLazyOverlayModule must map each lazy modal to its exact stylesheet dependencies"
  );
  assert(
    /function toggleHeaderPopover[\s\S]*?ensureAlertCardCss/.test(coreJs) &&
    /async function openStationModal[\s\S]*?ensureVerifyBadgeCss\(\)[\s\S]*?ensureDeedSharedCss\(\)/.test(timesJs) &&
    /function openCollectionNameModal[\s\S]*?ensureDeedSharedCss\(\)/.test(libraryJs),
    "toggleHeaderPopover must load alert-card-shared.css, openStationModal must load verify-badge.css + deed-shared.css, and openCollectionNameModal must load deed-shared.css"
  );
  assert(
    /function prefetchCitiesJson\(\)[\s\S]*?isManifestFileStale\?\.\("cities\.json"\)[\s\S]*?\.\/data\/cities\.json/.test(coreJs) &&
    /function openLocationModal\([\s\S]*?prefetchCitiesJson\(\)[\s\S]*?loadLocationHubModule\(\)/.test(coreJs) &&
    /async function loadCitiesCatalog\(options = \{\}\)[\s\S]*?options\.prefetchedCitiesPromise/.test(locationHubJs) &&
    /function ensureCitiesLoaded\(options = \{\}\)[\s\S]*?prefetchedCitiesPromise/.test(locationHubJs),
    "openLocationModal must prefetch ./data/cities.json in parallel with loadLocationHubModule() and reuse it in location-hub.js"
  );
  assert(
    /function bindModalWarmup\(el,\s*kind\)[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?pointerdown[\s\S]*?focusin/.test(coreJs) &&
    /bindModalWarmup\(hijriOffsetBtnEl,\s*"hijri"\)/.test(coreJs) &&
    /bindModalWarmup\(locPill,\s*"location"\)/.test(timesJs) &&
    /bindModalWarmup\(timetableBtn,\s*"timetable"\)/.test(timesJs) &&
    /bindModalWarmup\(qiblaBtn,\s*"qibla"\)/.test(timesJs),
    "Primary modal triggers (#locationPillBtn, #monthlyTimetableBtn, #qiblaBtn, #hijriOffsetBtn) must bind passive pointerdown/focusin warmup with saveData guard"
  );

  // 2. /library conditional catalog preload & boot
  assert(
    themeBootJs.includes('"/library"') &&
    themeBootJs.includes('"/library.html"') &&
    themeBootJs.includes("mafatih_catalog_idb_warm_v1") &&
    themeBootJs.includes("mafatih_collections") &&
    themeBootJs.includes("mafatih_bookmarks") &&
    themeBootJs.includes("./data/mafatih_index.json"),
    "theme-boot.js must conditionally inject ./data/mafatih_index.json fetch preload on /library when saved items exist and IDB is not warm"
  );
  assert(
    /function hasSavedLibraryItems\(\)[\s\S]*?mafatih_collections[\s\S]*?mafatih_bookmarks/.test(libraryJs) &&
    /const hasSavedItems = hasSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*hasSavedItems,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs) &&
    /if \(activeIds\.length > 0 && !state\.dataLoaded\)[\s\S]*?loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(libraryJs),
    "pages/library.js must gate catalogNeeds.index on hasSavedLibraryItems() while keeping the renderLibraryTab() fallback intact"
  );

  // 3. First-visit IP geolocation preconnect, early parallel prefetch, and 350ms boot barrier
  assert(
    indexHtml.includes('<link rel="preconnect" href="https://get.geojs.io" crossorigin>'),
    "index.html must include <link rel=\"preconnect\" href=\"https://get.geojs.io\" crossorigin>"
  );
  const bootPageMatch = coreJs.match(/function bootPage\(pageConfig = \{\}\) \{[\s\S]*?const runInit = \(\) => \{/);
  assert(
    Boolean(bootPageMatch) &&
    /pageConfig\??\.parallelIpGeo/.test(bootPageMatch[0]) &&
    bootPageMatch[0].includes("IP_GEOLOCATION_ENDPOINT") &&
    bootPageMatch[0].includes("autoDetectLocationByIpIfUnset") &&
    bootPageMatch[0].includes("prefetchedResponsePromise"),
    "core-app.js bootPage() must start IP geolocation fetch and loadLocationIpModule() in parallel before DOMContentLoaded"
  );
  assert(
    /async function detectLocationByIp\(options = \{\}\)[\s\S]*?options\.prefetchedResponsePromise/.test(locationIpJs),
    "location-ip.js detectLocationByIp() must accept and reuse an optional prefetchedResponsePromise"
  );
  const barrierMatch = timesJs.match(/const BOOT_IP_BARRIER_MS\s*=\s*(\d+);/);
  assert(
    Boolean(barrierMatch) && Number(barrierMatch[1]) <= 350,
    `times.js BOOT_IP_BARRIER_MS must be capped at 350ms (got ${barrierMatch ? barrierMatch[1] : "none"})`
  );
  assert(
    timesJs.includes("function scheduleDeferredLocationReflow()") &&
    coreJs.includes("shouldDeferWorshipReflow"),
    "Deferred CLS-safe post-paint location reflow must remain intact"
  );

  return {
    name: "perf-v244",
    ok: errors.length === 0,
    errors,
    summary: "Scoped modal CSS + parallel cities.json prefetch + warmup, /library conditional catalog preload, and early IP geo prefetch + 350ms barrier verified"
  };
}

await runCli(import.meta.url, validatePerfV244);
