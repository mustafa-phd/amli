import { readText, runCli, createAssert } from "./lib/load-data.mjs";
import { runThemeBootSandbox } from "./lib/mock-vm.mjs";

export async function validatePerfV244() {
  const { errors, assert } = createAssert();

  const coreJs = readText("assets/js/core-app.js");
  const locationHubJs = readText("assets/js/location-hub.js");
  const locationIpJs = readText("assets/js/location-ip.js");
  const themeBootJs = readText("assets/js/theme-boot.js");
  const libraryJs = readText("assets/js/pages/library.js");
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const indexHtml = readText("index.html");
  const settingsHtml = readText("settings.html");

  // 1. Scoped per-modal CSS loaders, parallel cities.json prefetch, and pointer-intent warmup
  assert(
    coreJs.includes("function ensureOverlaysCss()") &&
    coreJs.includes("const ensureAlertCardCss =") &&
    coreJs.includes("const ensureVerifyBadgeCss =") &&
    coreJs.includes("const ensureTasbihCss =") &&
    coreJs.includes("const ensureDeedSharedCss ="),
    "core-app.js must define memoized ensureOverlaysCss, ensureAlertCardCss, ensureVerifyBadgeCss, ensureTasbihCss, and ensureDeedSharedCss"
  );
  const settingsCss = readText("assets/css/settings.css");
  assert(
    settingsHtml.includes("assets/css/settings.min.css") && settingsCss.includes(".typo-row{"),
    "settings.html must load assets/css/settings.min.css statically with merged .typo-* controls"
  );
  const ensureOverlaysMatch = coreJs.match(/function ensureOverlaysCss\(\)\s*\{[\s\S]*?\n\}/);
  assert(
    Boolean(ensureOverlaysMatch) &&
    !ensureOverlaysMatch[0].includes("typography-controls.css") &&
    !ensureOverlaysMatch[0].includes("VERIFY_BADGE_CSS_HREF") &&
    !ensureOverlaysMatch[0].includes("ALERT_CARD_SHARED_CSS_HREF") &&
    !ensureOverlaysMatch[0].includes("DEED_SHARED_CSS_HREF"),
    "ensureOverlaysCss() must load only OVERLAYS_CSS_HREF and not secondary stylesheets"
  );
  assert(
    /function _loadLazyOverlayModule\(key,\s*importer,\s*extraCss\s*=\s*\[\]\)/.test(coreJs) &&
    /function loadLocationHubModule\(\)[\s\S]*?_loadLazyOverlayModule\(\s*"location-hub",[\s\S]*?import\("\.\/location-hub\.js"\)[\s\S]*?\[ensureAlertCardCss\]\s*\);/.test(coreJs) &&
    /function loadBackupModule\(\)[\s\S]*?_loadLazyOverlayModule\(\s*"backup",[\s\S]*?import\("\.\/backup\.js"\)[\s\S]*?\[ensureAlertCardCss\]\s*\);/.test(coreJs) &&
    /function loadImsakiyahModule\(\)[\s\S]*?_loadLazyOverlayModule\(\s*"imsakiyah-modal",[\s\S]*?import\("\.\/imsakiyah-modal\.js"\)/.test(coreJs) &&
    /function loadQiblaModule\(\)\s*\{\s*return _loadLazyOverlayModule\("qibla",\s*\(\)\s*=>\s*import\("\.\/qibla\.js"\)\);/.test(coreJs) &&
    /toggleDlgSourcePopover[\s\S]*?ensureVerifyBadgeCss\(\)[\s\S]*?ensureDeedSharedCss\(\)/.test(coreJs),
    "core-app.js _loadLazyOverlayModule must map each lazy modal to its exact stylesheet dependencies"
  );
  assert(
    /function toggleHeaderPopover[\s\S]*?ensureAlertCardCss/.test(coreJs) &&
    /async function openStationModal[\s\S]*?ensureVerifyBadgeCss\(\)[\s\S]*?ensureDeedSharedCss\(\)/.test(timesInteractionsJs) &&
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
    /function loadNotifUiModule\(\)[\s\S]*?canExpandNotifPopover\(\)[\s\S]*?Promise\.all\(\[modPromise,\s*ensureOverlaysCss\(\),\s*ensureAlertCardCss\(\)\]\)/.test(coreJs),
    "loadNotifUiModule must load ensureOverlaysCss() and ensureAlertCardCss() in parallel with notif-ui.js when popover can expand"
  );
  assert(
    /function bindModalWarmup\(el,\s*kind\)[\s\S]*?navigator\.connection\?\.saveData[\s\S]*?pointerdown[\s\S]*?focusin[\s\S]*?kind === "notif"[\s\S]*?loadNotifUiModule\(\)\.catch/.test(coreJs) &&
    /bindModalWarmup\(hijriOffsetBtnEl,\s*"hijri"\)/.test(coreJs) &&
    /bindModalWarmup\(\$\("#notifBtn"\),\s*"notif"\)/.test(coreJs) &&
    /bindModalWarmup\(locPill,\s*"location"\)/.test(timesJs) &&
    /bindModalWarmup\(timetableBtn,\s*"timetable"\)/.test(timesJs) &&
    /bindModalWarmup\(qiblaBtn,\s*"qibla"\)/.test(timesJs),
    "Primary modal triggers (#locationPillBtn, #monthlyTimetableBtn, #qiblaBtn, #hijriOffsetBtn, #notifBtn) must bind passive pointerdown/focusin warmup with saveData guard"
  );

  // 2. /library conditional catalog preload & boot (verify all 4 states in VM)
  const runThemeBootLibrary = ({ warm, saved, metaCached = false }) => {
    const storageEntries = new Map();
    if (warm) storageEntries.set("mafatih_catalog_idb_warm_v1", "1");
    if (saved) storageEntries.set("mafatih_bookmarks", JSON.stringify([58]));
    if (metaCached) {
      storageEntries.set("mafatih_saved_deed_meta_v1", JSON.stringify({
        "58": { id: 58, title: "دعاء كميل", type: "أدعية" }
      }));
    }
    return runThemeBootSandbox({
      pathname: "/library",
      storageEntries,
      captureHeadAppends: true,
      bootSrc: themeBootJs
    }).appended;
  };
  const coldSavedLinks = runThemeBootLibrary({ warm: false, saved: true, metaCached: false });
  const warmSavedLinks = runThemeBootLibrary({ warm: true, saved: true, metaCached: false });
  const warmMetaSavedLinks = runThemeBootLibrary({ warm: false, saved: true, metaCached: true });
  const emptyLinks = runThemeBootLibrary({ warm: false, saved: false, metaCached: false });
  assert(
    coldSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") &&
    coldSavedLinks.some(l => l.rel === "preload" && l.as === "fetch" && l.href === "./data/mafatih_index.json") &&
    coldSavedLinks.length === 2,
    `theme-boot.js on /library (cold IDB + uncached saved items) must inject catalog-store.min.js modulepreload and mafatih_index.json fetch preload (got ${JSON.stringify(coldSavedLinks)})`
  );
  assert(
    warmSavedLinks.some(l => l.rel === "modulepreload" && l.href === "./assets/js/catalog-store.min.js") &&
    !warmSavedLinks.some(l => l.href === "./data/mafatih_index.json") &&
    warmSavedLinks.length === 1,
    `theme-boot.js on /library (warm IDB + uncached saved items) must inject only catalog-store.min.js modulepreload (got ${JSON.stringify(warmSavedLinks)})`
  );
  assert(
    warmMetaSavedLinks.length === 0,
    `theme-boot.js on /library (saved items covered by mafatih_saved_deed_meta_v1) must inject zero preload links (got ${JSON.stringify(warmMetaSavedLinks)})`
  );
  assert(
    emptyLinks.length === 0,
    `theme-boot.js on /library (empty library) must inject zero preload links (got ${JSON.stringify(emptyLinks)})`
  );
  assert(
    /function hasUncachedSavedLibraryItems\(\)/.test(libraryJs) &&
    /const needsCatalogIndex = hasUncachedSavedLibraryItems\(\);[\s\S]*?catalogNeeds:\s*\{\s*index:\s*needsCatalogIndex,\s*schedule:\s*false,\s*buckets:\s*false\s*\}/.test(libraryJs) &&
    /const hasMissingActiveMeta = !state\.dataLoaded && activeIds\.some\(id => !getCatalogItemById\(id\)\);[\s\S]*?if \(hasMissingActiveMeta\)[\s\S]*?loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\)/.test(libraryJs),
    "pages/library.js must gate catalogNeeds.index on hasUncachedSavedLibraryItems() while keeping the renderLibraryTab() fallback intact"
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
