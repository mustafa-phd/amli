/**
 * Regression validator for Service Worker cache safety & home page boot resilience.
 *
 * Prevents recurrence of the v184-v186 home-page white screen where:
 *  1. sw.js precacheAssets() fetched unversioned JS/data assets with { cache: 'default' }
 *     instead of { cache: 'no-cache' }, pulling stale 24h HTTP-cached modules (e.g. pre-v184
 *     shared-shell.js lacking getCachedChromeHeights) into the new SW cache.
 *  2. sw.js static-asset fetch handler used cache.match(key, { ignoreSearch: true })
 *     cache-first before network, allowing a stale ?v=N-1 asset to satisfy a ?v=N request
 *     while online and defeating ?v=N cache-busting.
 *  3. pages/times.js statically imported getCachedChromeHeights by name, causing a fatal
 *     module-link SyntaxError if an older cached shared-shell.js was served mid-upgrade.
 */
import { runCli, readText, createAssert, parseSwCacheInfo } from "./lib/load-data.mjs";
import { withMockEnv, loadSwSandbox } from "./lib/mocks.mjs";
import { state, DETAIL_CACHE_NAME, resetDetailCacheHandle } from "../../assets/js/state.js";
import { inspectCachedBuckets, downloadOfflineLibraryPack, clearOfflineLibraryPack } from "../../assets/js/offline-details.js";
import { ensureCitationsLoaded } from "../../assets/js/provenance-popover.js";

const ORIGIN = "https://amli.mustafa-phd.workers.dev";

async function dispatchLifecycle(sandbox, eventName) {
  const handlers = sandbox.listeners.get(eventName) || [];
  if (handlers.length > 0) {
    let waitPromise = Promise.resolve();
    handlers[0]({
      waitUntil(p) {
        waitPromise = Promise.resolve(p);
      }
    });
    await waitPromise;
  }
}

function createRecordingInstallSandbox(swSrc, clients = []) {
  const fetchCalls = [];
  const sandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    clients,
    fetchImpl: async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      fetchCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    }
  });
  return { sandbox, fetchCalls };
}

function dispatchFetchEvent(sandbox, url, { mode = "cors", cache = "default", headers, preloadResponse } = {}) {
  const fetchListener = (sandbox.listeners.get("fetch") || [])[0];
  let respondWithCalled = false;
  let waitUntilCalled = false;
  let responsePromise = null;
  const waitPromises = [];
  const event = {
    request: {
      url,
      method: "GET",
      mode,
      cache,
      headers: new Headers(headers)
    },
    respondWith(p) {
      respondWithCalled = true;
      responsePromise = Promise.resolve(p);
    },
    waitUntil(p) {
      waitUntilCalled = true;
      waitPromises.push(Promise.resolve(p));
    }
  };
  if (preloadResponse !== undefined) {
    event.preloadResponse = preloadResponse;
  }
  fetchListener(event);
  return {
    responsePromise,
    waitUntilPromise: Promise.all(waitPromises),
    respondWithCalled,
    waitUntilCalled
  };
}

async function dispatchFetchAndWait(sandbox, url, options = {}) {
  const { responsePromise, waitUntilPromise } = dispatchFetchEvent(sandbox, url, options);
  const res = responsePromise ? await responsePromise : null;
  await waitUntilPromise;
  return res;
}

export async function validateSwCacheSafety() {
  const { errors, assert } = createAssert();

  const swSrc = readText("sw.js");
  const timesJs = readText("assets/js/pages/times.js");

  // 0. Static deployment safety: sw.js must never reference .assetsignore-excluded files
  //    (such as data/timing_windows.json), and must keep data/mafatih_index.json out of CORE_ASSETS.
  assert(
    !swSrc.includes("timing_windows.json"),
    "sw.js must contain zero runtime references to undeployed data/timing_windows.json"
  );
  const coreAssetsMatch = swSrc.match(/const\s+CORE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
  assert(Boolean(coreAssetsMatch), "sw.js must declare CORE_ASSETS array");
  if (coreAssetsMatch) {
    assert(
      !coreAssetsMatch[1].includes("mafatih_index.json"),
      "sw.js CORE_ASSETS must keep data/mafatih_index.json out of cold-boot precache"
    );
  }
  const assetsIgnoreRules = readText(".assetsignore")
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"))
    .map(line => {
      const negated = line.startsWith("!");
      const raw = negated ? line.slice(1) : line;
      const reStr = raw
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*\*\//g, "(?:.+/)?")
        .replace(/\*/g, "[^/]*");
      return { negated, raw, re: new RegExp(`^${reStr}$`) };
    });
  const isExcludedByAssetsIgnore = relPath => {
    let excluded = false;
    for (const rule of assetsIgnoreRules) {
      if (rule.re.test(relPath)) excluded = !rule.negated;
    }
    return excluded;
  };
  const swRuntimeRefRe = /['"`](?:\.?\/)?((?:data|assets)\/[A-Za-z0-9_./-]+\.[a-z0-9]+)(?:\?[^'"`]*)?['"`]/g;
  const swRuntimePaths = new Set();
  for (const m of swSrc.matchAll(swRuntimeRefRe)) {
    const p = m[1];
    if (!p.includes("${")) swRuntimePaths.add(p);
  }
  for (const relPath of swRuntimePaths) {
    assert(
      !isExcludedByAssetsIgnore(relPath),
      `sw.js runtime URL '${relPath}' is excluded by .assetsignore and will 404 in production`
    );
  }

  const cacheInfo = parseSwCacheInfo(swSrc);
  assert(Boolean(cacheInfo), "sw.js must declare CACHE_NAME = 'amli-v<N>'");
  const cacheName = cacheInfo ? cacheInfo.name : "";
  const cacheVer = cacheInfo ? cacheInfo.version : 0;
  const prevVer = Math.max(1, cacheVer - 1);

  // 1a. Behavioral test: UPGRADE install (prior amli-v<N-1> cache present) -> precaches all CORE_ASSETS with no-cache for unversioned entries
  const { sandbox: upgradeSandbox, fetchCalls: upgradeFetchCalls } = createRecordingInstallSandbox(swSrc);
  await upgradeSandbox.store.caches.open(`amli-v${prevVer}`);

  const installHandlers = upgradeSandbox.listeners.get("install") || [];
  assert(installHandlers.length === 1, "sw.js must register an install listener");
  await dispatchLifecycle(upgradeSandbox, "install");

  const upgradeByUrl = new Map(upgradeFetchCalls.map(c => [c.url, c.cache]));
  const unversionedJsSamples = [
    "./assets/js/shared-shell.min.js",
    "./assets/js/core-app.min.js",
    "./assets/js/state.min.js",
    "./assets/js/worship-engine.min.js",
    "./data/mafatih_home_index.json"
  ];
  for (const asset of unversionedJsSamples) {
    assert(
      upgradeByUrl.get(asset) === "no-cache",
      `sw.js upgrade precacheAssets must fetch unversioned ${asset} with { cache: 'no-cache' } to bypass 24h HTTP cache (got ${upgradeByUrl.get(asset)})`
    );
  }
  const allCleanHtmlRoutes = ["./", "./calendar", "./library", "./tracker", "./settings", "./aml"];
  for (const route of allCleanHtmlRoutes) {
    assert(
      upgradeByUrl.get(route) === "no-cache",
      `sw.js upgrade precacheAssets must fetch clean HTML route ${route} with { cache: 'no-cache' } (got ${upgradeByUrl.get(route)})`
    );
  }
  assert(
    upgradeByUrl.get("./data/sources_catalog.json") === "no-cache" &&
    upgradeByUrl.get("./data/cities.json") === "no-cache",
    `sw.js upgrade precacheAssets must fetch ./data/sources_catalog.json and ./data/cities.json with { cache: 'no-cache' } (got sources=${upgradeByUrl.get("./data/sources_catalog.json")}, cities=${upgradeByUrl.get("./data/cities.json")})`
  );

  const versionedAndImmutableSamples = [
    `./assets/js/pages/times.min.js?v=${cacheVer}`,
    `./assets/css/base.min.css?v=${cacheVer}`,
    "./assets/fonts/noto-kufi-arabic-core.woff2",
    "./assets/icons/icon-192.png",
    "./assets/icons/favicon.svg"
  ];
  for (const asset of versionedAndImmutableSamples) {
    assert(
      upgradeByUrl.get(asset) === "default",
      `sw.js precacheAssets must fetch versioned/immutable ${asset} with { cache: 'default' } (got ${upgradeByUrl.get(asset)})`
    );
  }

  // 1b. Behavioral test: FRESH install on /settings (no prior amli-v* cache) -> precaches all 6 HTML shells + shared shell with force-cache and skips unrelated home/aml/deferred JSON assets
  const { sandbox: freshSettingsSandbox, fetchCalls: freshSettingsCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/settings` }]);
  await dispatchLifecycle(freshSettingsSandbox, "install");
  const freshSettingsByUrl = new Map(freshSettingsCalls.map(c => [c.url, c.cache]));
  for (const route of allCleanHtmlRoutes) {
    assert(
      freshSettingsByUrl.get(route) === "force-cache",
      `sw.js fresh install on /settings must precache HTML shell ${route} with { cache: 'force-cache' } (got ${freshSettingsByUrl.get(route)})`
    );
  }
  for (const asset of ["./assets/js/shared-shell.min.js", "./assets/js/core-app.min.js", "./assets/js/state.min.js"]) {
    assert(
      freshSettingsByUrl.get(asset) === "force-cache",
      `sw.js fresh install on /settings must fetch unversioned shared ${asset} with { cache: 'force-cache' } (got ${freshSettingsByUrl.get(asset)})`
    );
  }
  for (const asset of [`./assets/css/base.min.css?v=${cacheVer}`, "./assets/fonts/noto-kufi-arabic-core.woff2", "./assets/icons/icon-192.png", "./assets/icons/favicon.svg"]) {
    assert(
      freshSettingsByUrl.get(asset) === "default",
      `sw.js fresh install on /settings must fetch versioned/immutable ${asset} with { cache: 'default' } (got ${freshSettingsByUrl.get(asset)})`
    );
  }
  for (const excluded of [`./assets/js/pages/times.min.js?v=${cacheVer}`, "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/sources_catalog.json", "./data/cities.json"]) {
    assert(
      !freshSettingsByUrl.has(excluded),
      `sw.js fresh install on /settings must not precache unrelated home/aml/deferred asset ${excluded}`
    );
  }

  // 1c. Behavioral test: FRESH install with no window clients -> precaches all 6 HTML shells + home shell with force-cache while deferring cities.json & sources_catalog.json
  const { sandbox: freshFallbackSandbox, fetchCalls: freshFallbackCalls } = createRecordingInstallSandbox(swSrc, []);
  await dispatchLifecycle(freshFallbackSandbox, "install");
  const freshFallbackByUrl = new Map(freshFallbackCalls.map(c => [c.url, c.cache]));
  for (const route of allCleanHtmlRoutes) {
    assert(
      freshFallbackByUrl.get(route) === "force-cache",
      `sw.js fresh install with no window clients must precache HTML shell ${route} with { cache: 'force-cache' } (got ${freshFallbackByUrl.get(route)})`
    );
  }
  assert(
    freshFallbackByUrl.get("./data/mafatih_home_index.json") === "force-cache" &&
    !freshFallbackByUrl.has("./data/sources_catalog.json") &&
    !freshFallbackByUrl.has("./data/cities.json"),
    "sw.js fresh install with no window clients must precache home shell with force-cache while deferring sources_catalog.json and cities.json"
  );

  // 1d. Behavioral test: FRESH install on /aml -> precaches all 6 HTML shells and ./data/sources_catalog.json with force-cache while skipping unrelated home assets and cities.json
  const { sandbox: freshAmlSandbox, fetchCalls: freshAmlCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/aml?id=1` }]);
  await dispatchLifecycle(freshAmlSandbox, "install");
  const freshAmlByUrl = new Map(freshAmlCalls.map(c => [c.url, c.cache]));
  for (const route of allCleanHtmlRoutes) {
    assert(
      freshAmlByUrl.get(route) === "force-cache",
      `sw.js fresh install on /aml must precache HTML shell ${route} with { cache: 'force-cache' } (got ${freshAmlByUrl.get(route)})`
    );
  }
  assert(
    freshAmlByUrl.get("./data/sources_catalog.json") === "force-cache",
    `sw.js fresh install on /aml must precache ./data/sources_catalog.json with { cache: 'force-cache' } (got sources_catalog=${freshAmlByUrl.get("./data/sources_catalog.json")})`
  );
  for (const excluded of [`./assets/js/pages/times.min.js?v=${cacheVer}`, "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json", "./data/cities.json"]) {
    assert(
      !freshAmlByUrl.has(excluded),
      `sw.js fresh install on /aml must not precache unrelated home/deferred asset ${excluded}`
    );
  }

  // 1e. Behavioral test: FRESH install on / -> precaches all 6 HTML shells + home assets with force-cache while deferring cities.json and sources_catalog.json
  const { sandbox: freshHomeSandbox, fetchCalls: freshHomeCalls } = createRecordingInstallSandbox(swSrc, [{ url: `${ORIGIN}/` }]);
  await dispatchLifecycle(freshHomeSandbox, "install");
  const freshHomeByUrl = new Map(freshHomeCalls.map(c => [c.url, c.cache]));
  for (const route of allCleanHtmlRoutes) {
    assert(
      freshHomeByUrl.get(route) === "force-cache",
      `sw.js fresh install on / must precache HTML shell ${route} with { cache: 'force-cache' } (got ${freshHomeByUrl.get(route)})`
    );
  }
  assert(
    freshHomeByUrl.get("./data/mafatih_home_index.json") === "force-cache" &&
    !freshHomeByUrl.has("./data/cities.json") &&
    !freshHomeByUrl.has("./data/sources_catalog.json"),
    "sw.js fresh install on / must precache home assets while deferring cities.json and sources_catalog.json"
  );

  // 2. Behavioral test: static asset fetch handler must NOT serve stale ?v= via ignoreSearch when online
  const oldAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${prevVer}`;
  const newAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer}`;

  let onlineNetworkHits = 0;
  let forceOffline = false;
  const fetchInitLog = [];
  const fetchSandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    fetchImpl: async (input, init = {}) => {
      if (forceOffline) throw new Error("Network offline");
      onlineNetworkHits++;
      const urlStr = typeof input === "string" ? input : input.url;
      fetchInitLog.push({ url: urlStr, cache: init.cache || (typeof input === "object" && input && input.cache) || "default" });
      return new Response(`fresh:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    }
  });

  const activeCache = await fetchSandbox.store.caches.open(cacheName);
  await activeCache.put(
    oldAssetUrl,
    new Response(`stale:v${prevVer}`, {
      status: 200,
      headers: { "content-type": "text/javascript; charset=utf-8" }
    })
  );

  const fetchHandlers = fetchSandbox.listeners.get("fetch") || [];
  assert(fetchHandlers.length === 1, "sw.js must register a fetch listener");

  if (fetchHandlers.length > 0) {
    // 2a. Online: requesting ?v=N when only ?v=N-1 is cached MUST fetch ?v=N from network
    forceOffline = false;
    const onlineRes = await dispatchFetchAndWait(fetchSandbox, newAssetUrl);
    const onlineBody = await onlineRes.text();
    assert(
      onlineNetworkHits === 1 && onlineBody === `fresh:${newAssetUrl}`,
      `sw.js fetch handler must fetch new ?v=${cacheVer} from network instead of serving stale ?v=${prevVer} via ignoreSearch (hits=${onlineNetworkHits}, body=${onlineBody})`
    );

    // 2b. Offline: requesting an uncached ?v=N+1 when ?v=N is cached MUST fall back via ignoreSearch
    const futureAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer + 1}`;
    forceOffline = true;
    const offlineRes = await dispatchFetchAndWait(fetchSandbox, futureAssetUrl);
    const offlineBody = await offlineRes.text();
    assert(
      offlineRes.status === 200 && (offlineBody === `fresh:${newAssetUrl}` || offlineBody === `stale:v${prevVer}`),
      `sw.js fetch handler must fall back to cached version via ignoreSearch when offline (status=${offlineRes.status}, body=${offlineBody})`
    );

    // 2c. Unversioned JS: cache-miss fetches with { cache: 'no-cache' }, warm hit serves cache-first from release-scoped CACHE_NAME, forceRefresh revalidates, offline serves cached copy
    const unversionedJsUrl = `${ORIGIN}/assets/js/tasbih-modal.js`;
    forceOffline = false;
    const hitsBeforeMiss = onlineNetworkHits;
    const missJsRes = await dispatchFetchAndWait(fetchSandbox, unversionedJsUrl);
    const missJsBody = await missJsRes.text();
    const missInit = fetchInitLog[fetchInitLog.length - 1];
    assert(
      onlineNetworkHits === hitsBeforeMiss + 1 &&
      missInit && missInit.url === unversionedJsUrl && missInit.cache === "no-cache" &&
      missJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must fetch uncached unversioned JS from network with { cache: 'no-cache' } (hits=${onlineNetworkHits - hitsBeforeMiss}, cache=${missInit && missInit.cache}, body=${missJsBody})`
    );
    // Warm hit: must serve cache-first from active release CACHE_NAME with 0 network hits
    const hitsBeforeWarm = onlineNetworkHits;
    const warmJsRes = await dispatchFetchAndWait(fetchSandbox, unversionedJsUrl);
    const warmJsBody = await warmJsRes.text();
    assert(
      onlineNetworkHits === hitsBeforeWarm && warmJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must serve cached unversioned JS cache-first from ${cacheName} with 0 network fetches (hits=${onlineNetworkHits - hitsBeforeWarm}, body=${warmJsBody})`
    );
    // forceRefresh (reload): must revalidate from network
    const hitsBeforeReload = onlineNetworkHits;
    const reloadJsRes = await dispatchFetchAndWait(fetchSandbox, unversionedJsUrl, { cache: "reload" });
    const reloadJsBody = await reloadJsRes.text();
    assert(
      onlineNetworkHits === hitsBeforeReload + 1 && reloadJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must revalidate unversioned JS on forceRefresh reload (hits=${onlineNetworkHits - hitsBeforeReload}, body=${reloadJsBody})`
    );
    // Offline: unversioned JS MUST fall back to cached copy
    forceOffline = true;
    const offlineJsRes = await dispatchFetchAndWait(fetchSandbox, unversionedJsUrl);
    const offlineJsBody = await offlineJsRes.text();
    assert(
      offlineJsRes.status === 200 && offlineJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must fall back to cached unversioned JS when offline (status=${offlineJsRes.status}, body=${offlineJsBody})`
    );

    // 2d. Online: HTML navigation (tracker.html) is cache-first: the cached copy is served instantly with 0 network fetches and 0 cache rewrites
    const navHtmlUrl = `${ORIGIN}/tracker.html`;
    await activeCache.put(
      "./tracker.html",
      new Response("<html>cached-tracker</html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      })
    );
    forceOffline = false;
    const hitsBeforeNav = onlineNetworkHits;
    const freshNavRes = await dispatchFetchAndWait(fetchSandbox, navHtmlUrl);
    const freshNavBody = await freshNavRes.clone().text();
    assert(
      freshNavBody === "<html>cached-tracker</html>" && onlineNetworkHits === hitsBeforeNav,
      `sw.js must serve cached HTML cache-first without network refetch (got ${freshNavBody}, netHits=${onlineNetworkHits - hitsBeforeNav})`
    );
    const stillCachedNav = await activeCache.match("./tracker.html");
    const stillCachedNavBody = stillCachedNav ? await stillCachedNav.clone().text() : "";
    assert(
      stillCachedNavBody === "<html>cached-tracker</html>",
      `sw.js must keep cached HTML intact without background overwrite (cache has ${stillCachedNavBody})`
    );
    forceOffline = true;
    const offlineNavRes = await dispatchFetchAndWait(fetchSandbox, navHtmlUrl);
    const offlineNavBody = await offlineNavRes.clone().text();
    assert(
      offlineNavRes.status === 200 && offlineNavBody === "<html>cached-tracker</html>",
      `sw.js must serve cached HTML on navigation when offline (status=${offlineNavRes.status}, body=${offlineNavBody})`
    );

    // 2e. Mid-upgrade mismatch guard: once a newer ?v=N+1 asset is fetched online, unversioned JS switches to network-first (bypassing stale vN cache) while still falling back offline
    const staleStateUrl = `${ORIGIN}/assets/js/state.js`;
    await activeCache.put(
      staleStateUrl,
      new Response(`stale:state:v${cacheVer}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      })
    );
    forceOffline = false;
    const nextVerAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer + 1}`;
    const nextVerRes = await dispatchFetchAndWait(fetchSandbox, nextVerAssetUrl);
    assert(
      nextVerRes.status === 200 && (await nextVerRes.text()) === `fresh:${nextVerAssetUrl}`,
      `sw.js must fetch newer ?v=${cacheVer + 1} asset online`
    );
    const upgradedStateRes = await dispatchFetchAndWait(fetchSandbox, staleStateUrl);
    const upgradedStateBody = await upgradedStateRes.text();
    assert(
      upgradedStateBody === `fresh:${staleStateUrl}`,
      `sw.js must serve fresh network state.js after observing newer ?v=${cacheVer + 1} asset online (got ${upgradedStateBody})`
    );
    forceOffline = true;
    const offlineUpgradedStateRes = await dispatchFetchAndWait(fetchSandbox, staleStateUrl);
    const offlineUpgradedStateBody = await offlineUpgradedStateRes.text();
    assert(
      offlineUpgradedStateRes.status === 200 && offlineUpgradedStateBody === `stale:state:v${cacheVer}`,
      `sw.js must still fall back to cached state.js when offline during upgrade (status=${offlineUpgradedStateRes.status}, body=${offlineUpgradedStateBody})`
    );

    // 2f. Streaming navigation HTML on cache misses: e.respondWith() must resolve before res.clone().text() and self.registration.update() finish,
    // while e.waitUntil() still caches same-version HTML and skips caching while calling self.registration.update() on version mismatch.
    const encoder = new TextEncoder();
    const createDeferred = () => {
      let resolve;
      const promise = new Promise(r => { resolve = r; });
      return { promise, resolve };
    };
    const createStreamingHtmlResponse = ({ redirected = false, status = 200 } = {}) => {
      let streamController = null;
      const stream = new ReadableStream({
        start(controller) {
          streamController = controller;
        }
      });
      const res = new Response(stream, {
        status,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
      if (redirected) {
        Object.defineProperty(res, "redirected", { value: true, configurable: true });
      }
      return {
        res,
        finish(html) {
          streamController.enqueue(encoder.encode(html));
          streamController.close();
        }
      };
    };

    let nextNavResponse = null;
    let updateCalls = 0;
    let updateDeferred = null;
    const navStreamSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async () => nextNavResponse
    });
    navStreamSandbox.context.self.registration.update = () => {
      updateCalls++;
      return updateDeferred ? updateDeferred.promise : Promise.resolve();
    };
    const navStreamCache = await navStreamSandbox.store.caches.open(cacheName);
    const navStreamFetch = (navStreamSandbox.listeners.get("fetch") || [])[0];
    assert(typeof navStreamFetch === "function", "sw.js must register a fetch listener for navigation streaming test");

    if (typeof navStreamFetch === "function") {
      // Same-version cache miss (/calendar): respondWith resolves before HTML body finishes streaming; waitUntil caches it afterward
      const sameVerStream = createStreamingHtmlResponse();
      const sameVerHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer}"><title>Calendar</title>`;
      nextNavResponse = sameVerStream.res;
      let sameVerWaitDone = false;
      const sameVerEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/calendar`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      sameVerEvent.waitUntilPromise.then(() => { sameVerWaitDone = true; });

      const sameVerRes = await sameVerEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(
        sameVerRes.status === 200 && sameVerRes.bodyUsed === false && !sameVerWaitDone,
        `sw.js must resolve e.respondWith() before streaming HTML body finishes decoding on same-version cache miss (status=${sameVerRes.status}, bodyUsed=${sameVerRes.bodyUsed}, waitDone=${sameVerWaitDone})`
      );
      const cachedBeforeFinish = await navStreamCache.match("./calendar.html");
      assert(
        !cachedBeforeFinish,
        "sw.js must not cache navigation HTML before body version inspection finishes"
      );

      sameVerStream.finish(sameVerHtml);
      const sameVerBody = await sameVerRes.text();
      await sameVerEvent.waitUntilPromise;
      const cachedSameVer = await navStreamCache.match("./calendar.html");
      const cachedSameVerBody = cachedSameVer ? await cachedSameVer.clone().text() : "";
      assert(
        sameVerBody === sameVerHtml && cachedSameVerBody === sameVerHtml && updateCalls === 0,
        `sw.js must deliver streamed same-version HTML and cache it in e.waitUntil() without calling registration.update() (bodyMatch=${sameVerBody === sameVerHtml}, cacheMatch=${cachedSameVerBody === sameVerHtml}, updateCalls=${updateCalls})`
      );

      // Version-mismatch cache miss (/library): respondWith resolves before body decode and registration.update(); waitUntil triggers update() and skips caching
      const mismatchStream = createStreamingHtmlResponse();
      const mismatchHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer + 1}"><title>Library</title>`;
      nextNavResponse = mismatchStream.res;
      updateDeferred = createDeferred();
      let mismatchWaitDone = false;
      const mismatchEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/library`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      mismatchEvent.waitUntilPromise.then(() => { mismatchWaitDone = true; });

      const mismatchRes = await mismatchEvent.responsePromise;
      await new Promise(resolve => setTimeout(resolve, 10));
      assert(
        mismatchRes.status === 200 && mismatchRes.bodyUsed === false && updateCalls === 0 && !mismatchWaitDone,
        `sw.js must resolve e.respondWith() before res.clone().text() and self.registration.update() on version-mismatch cache miss (status=${mismatchRes.status}, bodyUsed=${mismatchRes.bodyUsed}, updateCalls=${updateCalls}, waitDone=${mismatchWaitDone})`
      );

      mismatchStream.finish(mismatchHtml);
      const mismatchBody = await mismatchRes.text();
      await new Promise(resolve => setTimeout(resolve, 20));
      assert(
        updateCalls === 1 && !mismatchWaitDone,
        `sw.js e.waitUntil() must invoke and await self.registration.update() on version mismatch (updateCalls=${updateCalls}, waitDone=${mismatchWaitDone})`
      );

      updateDeferred.resolve();
      await mismatchEvent.waitUntilPromise;
      const cachedMismatch = await navStreamCache.match("./library.html");
      assert(
        mismatchBody === mismatchHtml && !cachedMismatch && mismatchWaitDone,
        `sw.js must skip caching version-mismatched HTML while still delivering the response (bodyMatch=${mismatchBody === mismatchHtml}, cached=${Boolean(cachedMismatch)}, waitDone=${mismatchWaitDone})`
      );

      // Redirected 200 navigation response (/settings): sanitized before returning and still cached on same-version
      const redirectedRes = new Response(
        `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer}"><title>Settings</title>`,
        { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
      );
      Object.defineProperty(redirectedRes, "redirected", { value: true, configurable: true });
      nextNavResponse = redirectedRes;
      const redirectedEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/settings`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      const sanitizedNavRes = await redirectedEvent.responsePromise;
      await redirectedEvent.waitUntilPromise;
      const cachedRedirected = await navStreamCache.match("./settings.html");
      assert(
        sanitizedNavRes.status === 200 && !sanitizedNavRes.redirected && Boolean(cachedRedirected),
        `sw.js must sanitize redirected navigation responses before returning and still cache same-version HTML (redirected=${sanitizedNavRes.redirected}, cached=${Boolean(cachedRedirected)})`
      );

      // Non-200 navigation response (/aml): returned without caching
      nextNavResponse = new Response("Server Error", {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
      const errorNavEvent = dispatchFetchEvent(navStreamSandbox, `${ORIGIN}/aml`, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      const errorNavRes = await errorNavEvent.responsePromise;
      await errorNavEvent.waitUntilPromise;
      const cachedErrorNav = await navStreamCache.match("./aml.html");
      assert(
        errorNavRes.status === 500 && !cachedErrorNav,
        `sw.js must return non-200 navigation responses without caching (status=${errorNavRes.status}, cached=${Boolean(cachedErrorNav)})`
      );
    }

    // 2g. /assets/audio/ cache-on-miss (200 OK), non-caching for 206 Partial Content / non-200, concurrent request coalescing, and quota-error resilience
    {
      let audioFetchCalls = 0;
      const audioFetchUrls = [];
      let audioFetchHandler = async () => new Response("mp3-default", {
        status: 200,
        headers: { "content-type": "audio/mpeg" }
      });
      const audioSandbox = loadSwSandbox(swSrc, {
        origin: ORIGIN,
        fetchImpl: async (input, init) => {
          audioFetchCalls++;
          const urlStr = typeof input === "string" ? input : input.url;
          audioFetchUrls.push(urlStr);
          return audioFetchHandler(urlStr, input, init);
        }
      });
      const audioCache = await audioSandbox.store.caches.open("amli-audio-v2");
      const audioFetchListener = (audioSandbox.listeners.get("fetch") || [])[0];
      assert(typeof audioFetchListener === "function", "sw.js must register a fetch listener for /assets/audio/ test");

      if (typeof audioFetchListener === "function") {
        // 2g-i. 200 OK audio miss is cached in amli-audio-v2 and warm hit skips network
        const najafUrl = `${ORIGIN}/assets/audio/adhan-najaf.mp3`;
        audioFetchHandler = async () => new Response("mp3-najaf", {
          status: 200,
          headers: { "content-type": "audio/mpeg" }
        });
        const missAudioEv = dispatchFetchEvent(audioSandbox, najafUrl, { mode: "no-cors" });
        const missAudioRes = await missAudioEv.responsePromise;
        await missAudioEv.waitUntilPromise;
        const missAudioBody = await missAudioRes.text();
        const cachedAudioHit = await audioCache.match(najafUrl);
        const cachedAudioBody = cachedAudioHit ? await cachedAudioHit.clone().text() : "";
        assert(
          missAudioRes.status === 200 && missAudioBody === "mp3-najaf" &&
          audioFetchCalls === 1 && cachedAudioBody === "mp3-najaf",
          `sw.js must cache 200 OK /assets/audio/ miss into amli-audio-v2 (status=${missAudioRes.status}, fetchCalls=${audioFetchCalls}, cachedBody=${cachedAudioBody})`
        );

        const warmAudioEv = dispatchFetchEvent(audioSandbox, najafUrl, { mode: "no-cors" });
        const warmAudioRes = await warmAudioEv.responsePromise;
        await warmAudioEv.waitUntilPromise;
        const warmAudioBody = await warmAudioRes.clone().text();
        assert(
          warmAudioRes.status === 200 && warmAudioBody === "mp3-najaf" && audioFetchCalls === 1,
          `sw.js must serve cached /assets/audio/ warm hit with 0 network fetches (fetchCalls=${audioFetchCalls}, body=${warmAudioBody})`
        );

        // 2g-ii. Redirected 200 OK audio response is sanitized before caching
        const hijazUrl = `${ORIGIN}/assets/audio/adhan-hijaz.mp3`;
        audioFetchHandler = async () => {
          const r = new Response("mp3-hijaz", {
            status: 200,
            headers: { "content-type": "audio/mpeg" }
          });
          Object.defineProperty(r, "redirected", { value: true, configurable: true });
          return r;
        };
        const redirAudioEv = dispatchFetchEvent(audioSandbox, hijazUrl, { mode: "no-cors" });
        const redirAudioRes = await redirAudioEv.responsePromise;
        await redirAudioEv.waitUntilPromise;
        const cachedHijaz = await audioCache.match(hijazUrl);
        assert(
          redirAudioRes.status === 200 && !redirAudioRes.redirected &&
          Boolean(cachedHijaz) && !cachedHijaz.redirected,
          `sw.js must sanitize redirected 200 OK audio responses before caching (resRedirected=${redirAudioRes.redirected}, cached=${Boolean(cachedHijaz)})`
        );

        // 2g-iii. 206 Partial Content and non-200 audio responses must NOT be cached
        const mashhadUrl = `${ORIGIN}/assets/audio/adhan-mashhad.mp3`;
        audioFetchHandler = async () => new Response("partial-bytes", {
          status: 206,
          headers: { "content-type": "audio/mpeg", "content-range": "bytes 0-12/87684" }
        });
        const partialEv = dispatchFetchEvent(audioSandbox, mashhadUrl, { mode: "no-cors", headers: { range: "bytes=0-12" } });
        const partialRes = await partialEv.responsePromise;
        await partialEv.waitUntilPromise;
        const cachedPartial = await audioCache.match(mashhadUrl);
        assert(
          partialRes.status === 206 && (await partialRes.text()) === "partial-bytes" && !cachedPartial,
          `sw.js must pass through 206 Partial Content audio responses without calling cache.put() (status=${partialRes.status}, cached=${Boolean(cachedPartial)})`
        );

        const errAudioUrl = `${ORIGIN}/assets/audio/adhan-missing.mp3`;
        audioFetchHandler = async () => new Response("Server Error", { status: 500 });
        const errAudioEv = dispatchFetchEvent(audioSandbox, errAudioUrl, { mode: "no-cors" });
        const errAudioRes = await errAudioEv.responsePromise;
        await errAudioEv.waitUntilPromise;
        const cachedErrAudio = await audioCache.match(errAudioUrl);
        assert(
          errAudioRes.status === 500 && !cachedErrAudio,
          `sw.js must not cache non-200 audio responses (status=${errAudioRes.status}, cached=${Boolean(cachedErrAudio)})`
        );

        // 2g-iv. Concurrent uncached requests for the same /assets/audio/ URL coalesce into 1 network fetch
        const coalesceUrl = `${ORIGIN}/assets/audio/adhan-coalesce.mp3`;
        const coalesceDeferred = createDeferred();
        const fetchesBeforeCoalesce = audioFetchCalls;
        audioFetchHandler = async () => {
          await coalesceDeferred.promise;
          return new Response("mp3-coalesced", {
            status: 200,
            headers: { "content-type": "audio/mpeg" }
          });
        };
        const concurrentEv1 = dispatchFetchEvent(audioSandbox, coalesceUrl, { mode: "no-cors" });
        const concurrentEv2 = dispatchFetchEvent(audioSandbox, coalesceUrl, { mode: "no-cors" });
        await new Promise(resolve => setTimeout(resolve, 10));
        coalesceDeferred.resolve();
        const [concurrentRes1, concurrentRes2] = await Promise.all([
          concurrentEv1.responsePromise,
          concurrentEv2.responsePromise
        ]);
        await Promise.all([concurrentEv1.waitUntilPromise, concurrentEv2.waitUntilPromise]);
        const [concurrentBody1, concurrentBody2] = await Promise.all([
          concurrentRes1.text(),
          concurrentRes2.clone().text()
        ]);
        const cachedCoalesced = await audioCache.match(coalesceUrl);
        assert(
          audioFetchCalls === fetchesBeforeCoalesce + 1 &&
          concurrentRes1.status === 200 && concurrentRes2.status === 200 &&
          concurrentBody1 === "mp3-coalesced" && concurrentBody2 === "mp3-coalesced" &&
          Boolean(cachedCoalesced),
          `sw.js must coalesce concurrent uncached /assets/audio/ fetches into 1 network fetch (deltaFetches=${audioFetchCalls - fetchesBeforeCoalesce}, bodies=[${concurrentBody1}, ${concurrentBody2}], cached=${Boolean(cachedCoalesced)})`
        );

        // 2g-v. Cache Storage quota error inside e.waitUntil must not interrupt 200 OK playback
        let quotaPutAttempts = 0;
        const quotaStore = {
          caches: {
            async open() {
              return {
                async match() { return undefined; },
                async put() {
                  quotaPutAttempts++;
                  throw new Error("QuotaExceededError");
                },
                async delete() { return false; }
              };
            },
            async keys() { return []; },
            async delete() { return false; }
          }
        };
        const quotaSandbox = loadSwSandbox(swSrc, {
          origin: ORIGIN,
          store: quotaStore,
          fetchImpl: async () => new Response("mp3-quota", {
            status: 200,
            headers: { "content-type": "audio/mpeg" }
          })
        });
        const quotaRes = await dispatchFetchAndWait(quotaSandbox, `${ORIGIN}/assets/audio/adhan-quota.mp3`, { mode: "no-cors" });
        const quotaBody = await quotaRes.text();
        assert(
          quotaRes.status === 200 && quotaBody === "mp3-quota" && quotaPutAttempts === 1,
          `sw.js must catch Cache Storage quota errors in e.waitUntil without interrupting audio playback (status=${quotaRes.status}, body=${quotaBody}, putAttempts=${quotaPutAttempts})`
        );
      }
    }
  }

  // 3. Resilient cross-module imports in pages/times.js, pages/library.js, and pages/aml.js
  assert(
    !/import\s*\{[^}]*\bgetCachedChromeHeights\b[^}]*\}\s*from\s*["']\.\.\/shared-shell\.js["']/.test(timesJs),
    "assets/js/pages/times.js must not statically import getCachedChromeHeights by name from ../shared-shell.js (guard via namespace import with syncChromeHeights fallback)"
  );
  assert(
    timesJs.includes("getCachedChromeHeights") && timesJs.includes("syncChromeHeights"),
    "assets/js/pages/times.js must use getCachedChromeHeights with a syncChromeHeights fallback"
  );
  assert(
    !/import\s*\{[^}]*\bautoDisableAlertsForOptionalOptions\b[^}]*\}\s*from\s*["']\.\.\/state\.js["']/.test(timesJs),
    "assets/js/pages/times.js must not statically import autoDisableAlertsForOptionalOptions by name from ../state.js (guard via namespace import with inline fallback)"
  );
  assert(
    !/import\s*\{[^}]*\bbindModalWarmup\b[^}]*\}\s*from\s*["']\.\.\/core-app\.js["']/.test(timesJs),
    "assets/js/pages/times.js must not statically import bindModalWarmup by name from ../core-app.js"
  );
  const amlJs = readText("assets/js/pages/aml.js");
  assert(
    !/import\s*\{[^}]*\brefreshActiveReaderOnVisible\b[^}]*\}\s*from\s*["']\.\.\/reader\.js["']/.test(amlJs),
    "assets/js/pages/aml.js must not statically import refreshActiveReaderOnVisible by name from ../reader.js"
  );
  const libraryJs = readText("assets/js/pages/library.js");
  assert(
    !/import\s*\{[^}]*\bsetItemMembershipInCollections\b[^}]*\}\s*from\s*["']\.\.\/collections-prefs\.js["']/.test(libraryJs),
    "assets/js/pages/library.js must not statically import setItemMembershipInCollections by name from ../collections-prefs.js (guard via namespace import with toggleItemInCollection fallback)"
  );
  assert(
    swSrc.includes("isUnversionedJs ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request)"),
    "sw.js static-asset fetch handler must fetch unversioned JS with { cache: 'no-cache' } to bypass 24h HTTP cache"
  );

  // 4. Detail cache ownership delegation: controlled pages delegate to sw.js (0 page cache.put / cache.match),
  // uncontrolled pages use 1 memoized caches.open + skipCacheMatch, and clearOfflineLibraryPack resets the handle.
  {
    const makeMockCaches = () => {
      const store = new Map();
      const stats = { has: 0, open: 0, match: 0, put: 0, delete: 0 };
      const cacheApi = {
        async has(name) {
          stats.has += 1;
          return store.has(name);
        },
        async open(name) {
          stats.open += 1;
          if (!store.has(name)) store.set(name, new Map());
          const entries = store.get(name);
          return {
            async keys() {
              return Array.from(entries.keys(), url => ({ url }));
            },
            async match(req) {
              stats.match += 1;
              const url = typeof req === "string" ? req : req?.url;
              return entries.get(url) || undefined;
            },
            async put(req, res) {
              stats.put += 1;
              const url = typeof req === "string" ? req : req?.url;
              entries.set(url, res);
            }
          };
        },
        async delete(name) {
          stats.delete += 1;
          return store.delete(name);
        }
      };
      return { cacheApi, store, stats };
    };

    const prevData = state.data;
    const prevOfflinePack = state.offlinePack;
    const prevSourcesById = state.sourcesById;
    const prevCitationsById = state.citationsById;
    const prevCitationsLoaded = state.citationsLoaded;
    try {
      state.data = [{ id: 0 }, { id: 50 }, { id: 100 }];
      state.offlinePack = { totalBuckets: 0, cachedBuckets: new Set(), probed: false, downloading: false, error: false, abortController: null };
      state.sourcesById = new Map([["s1", { id: "s1", title: "Source 1" }]]);

      const makeMockResponse = (payload, onCancel = null) => ({
        ok: true,
        status: 200,
        body: {
          cancel: async () => {
            if (typeof onCancel === "function") onCancel();
          }
        },
        clone() {
          return makeMockResponse(payload);
        },
        async json() {
          return payload;
        }
      });

      // 4a. Controlled page: sw.js owns all 4 combined chunk + index cache.put calls; page does 0 put, 0 match, <=1 open
      const controlled = makeMockCaches();
      let swPutCount = 0;
      let bodyCancelCount = 0;
      const recordedHashes = new Set();
      await withMockEnv(
        {
          globals: {
            caches: controlled.cacheApi,
            navigator: { serviceWorker: { controller: {} } },
            fetch: async url => {
              const s = String(url);
              const payload = s.includes("mafatih_index")
                ? [{ id: 0, title: "عمل" }]
                : { "0": { arabic_text: "ok", citations: [{ source_id: "s1" }] } };
              const res = makeMockResponse(payload, () => { bodyCancelCount += 1; });
              if (s.includes("/data/details/") || s.includes("/data/mafatih_index.json")) {
                swPutCount += 1;
                if (!controlled.store.has(DETAIL_CACHE_NAME)) controlled.store.set(DETAIL_CACHE_NAME, new Map());
                controlled.store.get(DETAIL_CACHE_NAME).set(s, res.clone());
              }
              return res;
            }
          },
          coreHooks: {
            ensureCitationsLoaded,
            isManifestFileStale: () => false,
            recordManifestFileHash: key => recordedHashes.add(key),
            flushManifestHashes: () => {},
            readCachedDetailKeysFromIdb: async () => [],
            deleteDetailKeysFromIdb: async () => {}
          }
        },
        async () => {
          resetDetailCacheHandle();
          const packRes = await downloadOfflineLibraryPack();
          assert(packRes.complete === true, `Controlled downloadOfflineLibraryPack failed: ${JSON.stringify(packRes)}`);
          assert(swPutCount === 4, `Controlled page expected 4 SW cache.put calls (3 combined chunks + 1 index), got ${swPutCount}`);
          assert(controlled.stats.put === 0, `Controlled page must perform 0 page cache.put calls, got ${controlled.stats.put}`);
          assert(controlled.stats.match === 0, `Controlled page must perform 0 page cache.match calls, got ${controlled.stats.match}`);
          assert(controlled.stats.open <= 1, `Controlled page expected <=1 page caches.open call, got ${controlled.stats.open}`);
          assert(bodyCancelCount === 4, `Controlled cacheOnly loads expected 4 body cancels, got ${bodyCancelCount}`);
          assert(
            recordedHashes.size === 4 && recordedHashes.has("mafatih_index.json"),
            `Controlled cacheOnly loads expected 4 manifest hashes incl. mafatih_index.json, got ${recordedHashes.size}`
          );
        }
      );

      // 4b. Uncontrolled page: 1 memoized caches.open, 0 pre-fetch cache.match, 4 page cache.put (incl. mafatih_index.json), and clear resets handle
      const uncontrolled = makeMockCaches();
      await withMockEnv(
        {
          globals: {
            caches: uncontrolled.cacheApi,
            navigator: {},
            fetch: async url => {
              const s = String(url);
              const payload = s.includes("mafatih_index")
                ? [{ id: 0, title: "عمل" }]
                : { "0": { arabic_text: "ok", citations: [{ source_id: "s1" }] } };
              return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
            }
          },
          coreHooks: {
            ensureCitationsLoaded,
            isManifestFileStale: () => false,
            recordManifestFileHash: () => {},
            flushManifestHashes: () => {},
            readCachedDetailKeysFromIdb: async () => [],
            deleteDetailKeysFromIdb: async () => {}
          }
        },
        async () => {
          resetDetailCacheHandle();
          const packRes1 = await downloadOfflineLibraryPack();
          assert(packRes1.complete === true, `Uncontrolled downloadOfflineLibraryPack failed: ${JSON.stringify(packRes1)}`);
          assert(uncontrolled.stats.open === 1, `Uncontrolled download expected 1 memoized caches.open call, got ${uncontrolled.stats.open}`);
          assert(uncontrolled.stats.match === 0, `Uncontrolled download expected 0 pre-fetch cache.match calls, got ${uncontrolled.stats.match}`);
          assert(uncontrolled.stats.put === 4, `Uncontrolled download expected 4 page cache.put calls (incl. mafatih_index.json), got ${uncontrolled.stats.put}`);
          assert(
            uncontrolled.store.get(DETAIL_CACHE_NAME)?.has("./data/mafatih_index.json"),
            "Uncontrolled downloadOfflineLibraryPack must store ./data/mafatih_index.json in DETAIL_CACHE_NAME"
          );

          await clearOfflineLibraryPack();
          assert(uncontrolled.stats.delete === 1, `clearOfflineLibraryPack expected 1 caches.delete call, got ${uncontrolled.stats.delete}`);
          uncontrolled.stats.open = 0;
          uncontrolled.stats.put = 0;
          const packRes2 = await downloadOfflineLibraryPack();
          assert(packRes2.complete === true, `Post-clear downloadOfflineLibraryPack failed: ${JSON.stringify(packRes2)}`);
          assert(uncontrolled.stats.open === 1, `Post-clear download expected 1 fresh caches.open after handle reset, got ${uncontrolled.stats.open}`);
          assert(uncontrolled.stats.put === 4, `Post-clear download expected 4 page cache.put calls, got ${uncontrolled.stats.put}`);
        }
      );

      // 4c. preInspected reuse skips duplicate inspectCachedBuckets scan (0 caches.has, 0 IDB key reads),
      // and stale bucket or stale mafatih_index.json discovered during overlapping catalog hydration is downloaded in a delta pass.
      const pipelined = makeMockCaches();
      let idbKeyReads = 0;
      let staleBucketSet = new Set();
      const fetchedUrls = [];
      const fetchedOpts = [];
      await withMockEnv(
        {
          globals: {
            caches: pipelined.cacheApi,
            navigator: {},
            fetch: async (url, opts = {}) => {
              const s = String(url);
              fetchedUrls.push(s);
              fetchedOpts.push({ url: s, cache: opts?.cache || "default" });
              const payload = s.includes("mafatih_index")
                ? [{ id: 0, title: "عمل" }]
                : { "0": { arabic_text: "ok", citations: [{ source_id: "s1" }] } };
              return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
            }
          },
          coreHooks: {
            ensureCitationsLoaded,
            isManifestFileStale: key => staleBucketSet.has(key),
            recordManifestFileHash: key => staleBucketSet.delete(key),
            flushManifestHashes: () => {},
            readCachedDetailKeysFromIdb: async () => {
              idbKeyReads += 1;
              return [];
            },
            deleteDetailKeysFromIdb: async () => {}
          }
        },
        async () => {
          resetDetailCacheHandle();
          const buckets = [0, 1, 2];
          const preInspected = await inspectCachedBuckets(buckets);
          assert(idbKeyReads === 1, `Initial inspectCachedBuckets expected 1 IDB read, got ${idbKeyReads}`);
          assert(preInspected.indexCached === false, "Initial inspectCachedBuckets must report indexCached=false before download");
          pipelined.stats.has = 0;
          idbKeyReads = 0;
          fetchedUrls.length = 0;
          fetchedOpts.length = 0;

          const firstPass = await downloadOfflineLibraryPack({ buckets, preInspected });
          const firstChunkFetches = fetchedUrls.filter(u => u.includes("/data/details/"));
          assert(firstPass.complete === true, `Pipelined downloadOfflineLibraryPack failed: ${JSON.stringify(firstPass)}`);
          assert(pipelined.stats.has === 0, `Valid preInspected must skip caches.has scan (got ${pipelined.stats.has})`);
          assert(idbKeyReads === 0, `Valid preInspected must skip IDB key scan (got ${idbKeyReads})`);
          assert(firstChunkFetches.length === 3, `Expected 3 combined chunk fetches on initial pass, got ${firstChunkFetches.length}`);
          assert(
            fetchedUrls.some(u => u.includes("/data/mafatih_index.json")),
            "Initial offline pack download must fetch data/mafatih_index.json"
          );

          const postFirstInspect = await inspectCachedBuckets(buckets);
          assert(postFirstInspect.indexCached === true, "inspectCachedBuckets must report indexCached=true after download");

          // Simulate overlapping catalog hydration marking bucket 1 detail chunk stale
          staleBucketSet.add("details/chunk_1.json");
          state.offlinePack.cachedBuckets.delete(1);
          fetchedUrls.length = 0;
          fetchedOpts.length = 0;

          const deltaPass = await downloadOfflineLibraryPack({ buckets });
          assert(deltaPass.complete === true, `Stale-bucket delta pass failed: ${JSON.stringify(deltaPass)}`);
          assert(
            fetchedUrls.some(u => u.includes("details/chunk_1.json")) &&
            !fetchedUrls.some(u => u.includes("details/chunk_0.json")) &&
            !fetchedUrls.some(u => u.includes("mafatih_index.json")),
            `Delta pass must fetch only newly stale bucket 1 detail chunk (fetched: ${fetchedUrls.join(", ")})`
          );

          // Simulate manifest marking mafatih_index.json stale -> inspectCachedBuckets detects staleness and delta pass reloads it
          staleBucketSet.add("mafatih_index.json");
          const staleIdxInspect = await inspectCachedBuckets(buckets);
          assert(staleIdxInspect.indexCached === false, "inspectCachedBuckets must report indexCached=false when mafatih_index.json is stale");
          fetchedUrls.length = 0;
          fetchedOpts.length = 0;

          const indexDeltaPass = await downloadOfflineLibraryPack({ buckets });
          assert(indexDeltaPass.complete === true, `Stale mafatih_index.json delta pass failed: ${JSON.stringify(indexDeltaPass)}`);
          const indexReloadCall = fetchedOpts.find(c => c.url.includes("mafatih_index.json"));
          assert(
            Boolean(indexReloadCall) && indexReloadCall.cache === "reload",
            `Stale mafatih_index.json must be re-fetched with cache: 'reload' (got ${JSON.stringify(indexReloadCall)})`
          );
        }
      );

      // 4d. core-app.js ensureCitationsLoaded({ all: true, cacheOnly: true }) skips deed-modal.js import,
      // and settings.js pipelines loadCatalogInBackground with downloadOfflineLibraryPack + delta pass.
      const coreAppJs = readText("assets/js/core-app.js");
      const settingsJs = readText("assets/js/pages/settings.js");
      assert(
        /function _loadProvenancePopoverCore\(\)\s*\{[^}]*import\("\.\/provenance-popover\.js"\)/.test(coreAppJs) &&
        !/function _loadProvenancePopoverCore\(\)\s*\{[^}]*deed-modal/.test(coreAppJs),
        "core-app.js _loadProvenancePopoverCore() must import only ./provenance-popover.js without deed-modal.js"
      );
      assert(
        /const ensureCitationsLoaded\s*=\s*\(opts\s*=\s*\{\}\)\s*=>\s*\(opts\?\.cacheOnly\s*===\s*true\s*\?\s*_loadProvenancePopoverCore\(\)\s*:\s*loadProvenancePopoverModule\(\)\)\.then\(/.test(coreAppJs),
        "core-app.js ensureCitationsLoaded must use _loadProvenancePopoverCore() when opts?.cacheOnly === true without importing deed-modal.js"
      );
      assert(
        /Promise\.all\(\[\s*loadCatalogInBackground\(\{\s*index:\s*true,\s*schedule:\s*false,\s*buckets:\s*false\s*\}\),\s*downloadOfflineLibraryPack\(\{/.test(settingsJs),
        "settings.js must run loadCatalogInBackground and downloadOfflineLibraryPack concurrently via Promise.all"
      );
      assert(
        settingsJs.includes("inspectCachedBuckets(buckets)") &&
        settingsJs.includes("preInspected") &&
        settingsJs.includes("if (!res.aborted && !controller.signal.aborted)"),
        "settings.js must store inspectCachedBuckets snapshot, pass preInspected, and guard delta pass against abort"
      );
    } finally {
      resetDetailCacheHandle();
      state.data = prevData;
      state.offlinePack = prevOfflinePack;
      state.sourcesById = prevSourcesById;
      state.citationsById = prevCitationsById;
      state.citationsLoaded = prevCitationsLoaded;
    }
  }

  // 5. Behavioral tests: favicon.svg immutable caching, /data/details/ combined chunk routing to DETAIL_CACHE_NAME,
  //    release-upgrade persistence, and end-to-end Offline Library Pack durability.
  {
    let deedOffline = false;
    const deedSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        if (deedOffline) throw new Error("Network offline");
        if (urlStr.endsWith("/assets/icons/favicon.svg")) {
          return new Response("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"></svg>", {
            status: 200,
            headers: { "content-type": "image/svg+xml" }
          });
        }
        if (urlStr.endsWith("/data/details/chunk_2.json")) {
          return new Response(JSON.stringify({
            "58": {
              id: 58,
              title: "دعاء كميل",
              arabic_text: "اللهم إني أسألك",
              verification_status: "verified",
              citations: [{ source_id: "misbah_al_mutahajjid" }]
            }
          }), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" }
          });
        }
        return new Response("not found", { status: 404 });
      }
    });

    // 5a. favicon.svg routes to STATIC_IMMUTABLE_CACHE (amli-static-v2), not release cache
    const faviconUrl = `${ORIGIN}/assets/icons/favicon.svg`;
    const favRes = await dispatchFetchAndWait(deedSandbox, faviconUrl);
    assert(favRes.status === 200, `favicon.svg fetch must return 200 (got ${favRes.status})`);
    const immutableCache = await deedSandbox.store.caches.open("amli-static-v2");
    const releaseCache = await deedSandbox.store.caches.open(cacheName);
    assert(
      Boolean(await immutableCache.match(faviconUrl)) && !(await releaseCache.match(faviconUrl)),
      "favicon.svg must be cached in amli-static-v2 (STATIC_IMMUTABLE_CACHE) and not in release CACHE_NAME"
    );
    deedOffline = true;
    const favOfflineRes = await dispatchFetchAndWait(deedSandbox, faviconUrl);
    assert(favOfflineRes.status === 200, `favicon.svg must be served from amli-static-v2 offline (got ${favOfflineRes.status})`);

    // 5b. /data/details/chunk_2.json routes to DETAIL_CACHE_NAME and survives CACHE_NAME release upgrade,
    //     while legacy /data/deeds/ and /data/citations/ entries are evicted on activate
    deedOffline = false;
    const chunk2Url = `${ORIGIN}/data/details/chunk_2.json`;
    const chunk2Res = await dispatchFetchAndWait(deedSandbox, chunk2Url);
    assert(chunk2Res.status === 200, `/data/details/chunk_2.json fetch must return 200 (got ${chunk2Res.status})`);
    const detailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    assert(
      Boolean(await detailCache.match(chunk2Url)) && !(await releaseCache.match(chunk2Url)),
      `/data/details/chunk_2.json must be stored in ${DETAIL_CACHE_NAME} and not in ${cacheName}`
    );

    const legacyDeedUrl = `${ORIGIN}/data/deeds/10.json`;
    const legacyCitUrl = `${ORIGIN}/data/citations/chunk_0.json`;
    await detailCache.put(legacyDeedUrl, new Response(JSON.stringify({ id: 10 }), {
      status: 200, headers: { "content-type": "application/json; charset=utf-8" }
    }));
    await detailCache.put(legacyCitUrl, new Response(JSON.stringify({ "10": { citations: [] } }), {
      status: 200, headers: { "content-type": "application/json; charset=utf-8" }
    }));

    const upgradedSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = 'amli-v${cacheVer + 1}';`);
    const upgradedSandbox = loadSwSandbox(upgradedSwSrc, {
      origin: ORIGIN,
      store: deedSandbox.store
    });
    await dispatchLifecycle(upgradedSandbox, "activate");
    const remainingCaches = await deedSandbox.store.caches.keys();
    assert(
      !remainingCaches.includes(cacheName) && remainingCaches.includes(DETAIL_CACHE_NAME),
      `Release upgrade activate must delete ${cacheName} while preserving ${DETAIL_CACHE_NAME} (remaining: ${remainingCaches.join(", ")})`
    );
    const upgradedDetailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    assert(
      Boolean(await upgradedDetailCache.match(chunk2Url)),
      "/data/details/chunk_2.json must survive release upgrade in DETAIL_CACHE_NAME"
    );
    assert(
      !(await upgradedDetailCache.match(legacyDeedUrl)) && !(await upgradedDetailCache.match(legacyCitUrl)),
      "Legacy /data/deeds/ and /data/citations/ entries must be evicted on activate"
    );
  }

  // 5c. End-to-end Offline Library Pack durability through SW before and after release upgrade
  {
    let e2eOffline = false;
    const fullIndexRows = [
      { id: 190, title: "دعاء يوم عرفة", type: "أدعية", book: "الباب الثاني" },
      { id: 191, title: "دعاء غير موجود في الرئيسية", type: "أدعية", book: "الباب الثاني" }
    ];
    const sourcesRows = [
      {
        source_id: "iqbal_al_amal",
        book_title: "إقبال الأعمال",
        author: "السيد ابن طاووس",
        edition: "تحقيق القيومي",
        source_tier: "primary"
      }
    ];
    const combinedChunk7 = {
      "190": {
        id: 190,
        title: "دعاء يوم عرفة",
        arabic_text: "الحمد لله الذي ليس لقضائه دافع",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "يوم عرفة • التاسع من ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • يوم عرفة من الزوال حتى الغروب"
        },
        verification_status: "verified",
        citations: [{ source_id: "iqbal_al_amal", narrator: "بشر وبشير", narrator_specificity: "specific" }]
      },
      "191": {
        id: 191,
        title: "دعاء غير موجود في الرئيسية",
        arabic_text: "نص عمل ١٩١ الكامل",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "أعمال عشر ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • عشر ذي الحجة"
        },
        verification_status: "verified",
        citations: [{ source_id: "iqbal_al_amal", narrator: "بشر وبشير", narrator_specificity: "specific" }]
      }
    };

    const e2eOriginFetch = async input => {
      const urlStr = typeof input === "string" ? input : input.url;
      if (e2eOffline) throw new Error("Network offline");
      if (urlStr.includes("timing_windows.json") || urlStr.includes("offline_fallback_cities.json")) {
        return new Response("Not Found", { status: 404 });
      }
      if (urlStr.endsWith("/data/mafatih_index.json") || urlStr.endsWith("./data/mafatih_index.json")) {
        return new Response(JSON.stringify(fullIndexRows), {
          status: 200, headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/sources_catalog.json") || urlStr.endsWith("./data/sources_catalog.json")) {
        return new Response(JSON.stringify(sourcesRows), {
          status: 200, headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/details/chunk_3.json") || urlStr.endsWith("./data/details/chunk_3.json")) {
        return new Response(JSON.stringify(combinedChunk7), {
          status: 200, headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      return new Response("ok", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    };

    const e2eSandbox = loadSwSandbox(swSrc, { origin: ORIGIN, fetchImpl: e2eOriginFetch });
    await dispatchLifecycle(e2eSandbox, "install");
    await dispatchLifecycle(e2eSandbox, "activate");

    const prevData = state.data;
    const prevOfflinePack = state.offlinePack;
    const prevSourcesById = state.sourcesById;
    const prevCitationsById = state.citationsById;
    const prevCitationsLoaded = state.citationsLoaded;
    try {
      state.data = [{ id: 190 }, { id: 191 }];
      state.offlinePack = { totalBuckets: 0, cachedBuckets: new Set(), probed: false, downloading: false, error: false, abortController: null };
      state.sourcesById = new Map();
      state.citationsById = null;
      state.citationsLoaded = false;

      await withMockEnv(
        {
          globals: {
            caches: e2eSandbox.store.caches,
            location: { href: `${ORIGIN}/settings` },
            navigator: { serviceWorker: { controller: {} } },
            fetch: async (input, opts = {}) => {
              const absUrl = new URL(String(input), `${ORIGIN}/`).href;
              const swRes = await dispatchFetchAndWait(e2eSandbox, absUrl, { cache: opts?.cache || "default" });
              const body = await swRes.clone().arrayBuffer();
              return new Response(body, { status: swRes.status, statusText: swRes.statusText, headers: swRes.headers });
            }
          },
          coreHooks: {
            ensureCitationsLoaded,
            isManifestFileStale: () => false,
            recordManifestFileHash: () => {},
            flushManifestHashes: () => {},
            readCachedDetailKeysFromIdb: async () => [],
            deleteDetailKeysFromIdb: async () => {}
          }
        },
        async () => {
          resetDetailCacheHandle();
          const packRes = await downloadOfflineLibraryPack({ buckets: [3] });
          assert(packRes.complete === true, `E2E downloadOfflineLibraryPack failed: ${JSON.stringify(packRes)}`);
        }
      );
    } finally {
      resetDetailCacheHandle();
      state.data = prevData;
      state.offlinePack = prevOfflinePack;
      state.sourcesById = prevSourcesById;
      state.citationsById = prevCitationsById;
      state.citationsLoaded = prevCitationsLoaded;
    }

    const e2eDetailCache = await e2eSandbox.store.caches.open(DETAIL_CACHE_NAME);
    const e2eReleaseCache = await e2eSandbox.store.caches.open(cacheName);
    assert(
      Boolean(await e2eDetailCache.match(`${ORIGIN}/data/mafatih_index.json`)) &&
      !(await e2eReleaseCache.match(`${ORIGIN}/data/mafatih_index.json`)) &&
      Boolean(await e2eDetailCache.match(`${ORIGIN}/data/details/chunk_3.json`)),
      "downloadOfflineLibraryPack() through SW must cache data/mafatih_index.json and data/details/chunk_3.json in DETAIL_CACHE_NAME"
    );

    // Simulate SW release upgrade and verify combined chunk 7 remains readable offline
    const nextCacheName = `amli-v${cacheVer + 1}`;
    const e2eUpgradedSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = '${nextCacheName}';`);
    const e2eUpgradedSandbox = loadSwSandbox(e2eUpgradedSwSrc, {
      origin: ORIGIN,
      store: e2eSandbox.store,
      fetchImpl: e2eOriginFetch
    });
    await dispatchLifecycle(e2eUpgradedSandbox, "install");
    await dispatchLifecycle(e2eUpgradedSandbox, "activate");
    const postUpgradeKeys = await e2eSandbox.store.caches.keys();
    assert(
      !postUpgradeKeys.includes(cacheName) && postUpgradeKeys.includes(nextCacheName) && postUpgradeKeys.includes(DETAIL_CACHE_NAME),
      `Upgraded SW must delete ${cacheName} and preserve ${nextCacheName} + ${DETAIL_CACHE_NAME} (got ${postUpgradeKeys.join(", ")})`
    );

    e2eOffline = true;
    const offlineChunk3Res = await dispatchFetchAndWait(e2eUpgradedSandbox, `${ORIGIN}/data/details/chunk_3.json`);
    assert(offlineChunk3Res.status === 200, `Post-upgrade offline /data/details/chunk_3.json must return 200 (got ${offlineChunk3Res.status})`);
    const offlineChunk3 = await offlineChunk3Res.json();
    assert(
      offlineChunk3["191"]?.title === "دعاء غير موجود في الرئيسية" &&
      offlineChunk3["191"]?.citations?.[0]?.source_id === "iqbal_al_amal",
      `Post-upgrade offline combined chunk_3.json missing expected deed 191 payload: ${JSON.stringify(offlineChunk3["191"])}`
    );
  }

  // 6. Behavioral test: Unrecognized nested navigations pass through to 404 without calling respondWith,
  //    while known routes serve cached HTML cache-first with zero network refetches/rewrites and preserve offline fallback.
  {
    let nav404Offline = false;
    let nav404NetworkCalls = 0;
    const nav404Sandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async input => {
        nav404NetworkCalls++;
        if (nav404Offline) throw new Error("Network offline");
        const urlStr = typeof input === "string" ? input : input.url;
        return new Response(`<html>net:${urlStr}</html>`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" }
        });
      }
    });
    const nav404Cache = await nav404Sandbox.store.caches.open(cacheName);
    await nav404Cache.put("./index.html", new Response("<html>cached-index</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    }));
    await nav404Cache.put("./calendar.html", new Response("<html>cached-calendar</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    }));
    await nav404Cache.put("./aml.html", new Response("<html>cached-aml</html>", {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" }
    }));
    let nav404CachePutCalls = 0;
    const origNav404Put = nav404Cache.put.bind(nav404Cache);
    nav404Cache.put = async (...args) => {
      nav404CachePutCalls++;
      return origNav404Put(...args);
    };
    const dispatchNavigate = async url => {
      const { responsePromise, waitUntilPromise, respondWithCalled, waitUntilCalled } = dispatchFetchEvent(nav404Sandbox, url, {
        mode: "navigate",
        preloadResponse: Promise.resolve(undefined)
      });
      const res = responsePromise ? await responsePromise : null;
      await waitUntilPromise;
      return { respondWithCalled, waitUntilCalled, res };
    };

    for (const unknownPath of ["/foo/bar", "/nonexistent/path"]) {
      const result = await dispatchNavigate(`${ORIGIN}${unknownPath}`);
      assert(
        !result.respondWithCalled && !result.waitUntilCalled,
        `Unknown navigation ${unknownPath} must pass through without respondWith/waitUntil (respondWith=${result.respondWithCalled}, waitUntil=${result.waitUntilCalled})`
      );
    }
    const indexAfterUnknown = await nav404Cache.match("./index.html");
    const indexAfterUnknownBody = indexAfterUnknown ? await indexAfterUnknown.clone().text() : "";
    assert(
      indexAfterUnknownBody === "<html>cached-index</html>",
      `Unknown navigations must not overwrite cached ./index.html (got ${indexAfterUnknownBody})`
    );

    // Known cached routes serve cache-first with 0 network HTML requests and 0 cache.put rewrites
    for (const [knownPath, expectedCached] of [
      ["/", "<html>cached-index</html>"],
      ["/calendar", "<html>cached-calendar</html>"],
      ["/aml?id=10", "<html>cached-aml</html>"]
    ]) {
      nav404Offline = false;
      nav404NetworkCalls = 0;
      nav404CachePutCalls = 0;
      const onlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const onlineBody = onlineKnown.res ? await onlineKnown.res.clone().text() : "";
      assert(
        onlineKnown.respondWithCalled &&
        onlineKnown.res?.status === 200 &&
        onlineBody === expectedCached &&
        nav404NetworkCalls === 0 &&
        nav404CachePutCalls === 0,
        `Known cached navigation ${knownPath} must serve cache-first with 0 network fetches and 0 cache.put rewrites (status=${onlineKnown.res?.status}, body=${onlineBody}, net=${nav404NetworkCalls}, puts=${nav404CachePutCalls})`
      );
      nav404Offline = true;
      const offlineKnown = await dispatchNavigate(`${ORIGIN}${knownPath}`);
      const offlineBody = offlineKnown.res ? await offlineKnown.res.clone().text() : "";
      assert(
        offlineKnown.respondWithCalled && offlineKnown.res?.status === 200 && offlineBody === expectedCached,
        `Known cached navigation ${knownPath} must serve cached page offline (status=${offlineKnown.res?.status}, body=${offlineBody})`
      );
    }

    // Uncached known route when offline falls back to cached ./index.html
    nav404Offline = true;
    const offlineMiss = await dispatchNavigate(`${ORIGIN}/tracker`);
    const offlineMissBody = offlineMiss.res ? await offlineMiss.res.clone().text() : "";
    assert(
      offlineMiss.respondWithCalled && offlineMiss.res?.status === 200 && offlineMissBody === "<html>cached-index</html>",
      `Offline cache miss on known route /tracker must fall back to ./index.html (status=${offlineMiss.res?.status}, body=${offlineMissBody})`
    );
  }

  // 7. Static & behavioral verification: sw.js has removed deed synthesis, LRU memoization, and CLEAR_DETAIL_MEMO,
  //    and clearOfflineLibraryPack() deletes DETAIL_CACHE_NAME cleanly without posting CLEAR_DETAIL_MEMO.
  {
    assert(
      !swSrc.includes("synthesizeDeedResponse") &&
      !swSrc.includes("expandSynthesizedCitation") &&
      !swSrc.includes("getMemoizedIndexById") &&
      !swSrc.includes("getMemoizedSourcesById") &&
      !swSrc.includes("x-amli-deed-source") &&
      !swSrc.includes("CLEAR_DETAIL_MEMO"),
      "sw.js must not retain removed deed synthesis, memoization helpers, x-amli-deed-source, or CLEAR_DETAIL_MEMO"
    );
    const postedSwMessages = [];
    let deletedCacheName = null;
    await withMockEnv(
      {
        globals: {
          caches: { delete: async name => { deletedCacheName = name; return true; } },
          navigator: {
            serviceWorker: {
              controller: {
                postMessage(msg) { postedSwMessages.push(msg); }
              }
            }
          }
        },
        coreHooks: {
          readCachedDetailKeysFromIdb: async () => [],
          deleteDetailKeysFromIdb: async () => {}
        }
      },
      async () => {
        await clearOfflineLibraryPack();
      }
    );
    assert(
      deletedCacheName === DETAIL_CACHE_NAME && postedSwMessages.length === 0,
      `clearOfflineLibraryPack() must delete ${DETAIL_CACHE_NAME} without posting CLEAR_DETAIL_MEMO (deleted=${deletedCacheName}, msgs=${JSON.stringify(postedSwMessages)})`
    );
  }

  // 8. Behavioral test: Post-claim bounded legacy deed/citation cache cleanup (concurrency <= 4),
  //    one-time persistent migration marker skip on subsequent upgrades, and retry after mid-scan error.
  {
    const orderEvents = [];
    let keysCallCount = 0;
    let inFlightDeleteOps = 0;
    let peakDeleteConcurrency = 0;
    let failOnDeleteUrl = null;

    const cleanupSandbox = loadSwSandbox(swSrc, { origin: ORIGIN });
    const rawCleanupOpen = cleanupSandbox.store.caches.open.bind(cleanupSandbox.store.caches);
    cleanupSandbox.store.caches.open = async name => {
      const c = await rawCleanupOpen(name);
      if (name !== DETAIL_CACHE_NAME) return c;
      const origKeys = c.keys.bind(c);
      const origMatch = c.match.bind(c);
      const origDelete = c.delete.bind(c);
      return {
        ...c,
        async keys() {
          keysCallCount++;
          orderEvents.push("detailCache.keys");
          return origKeys();
        },
        async match(reqOrUrl, opts) {
          return origMatch(reqOrUrl, opts);
        },
        async delete(reqOrUrl) {
          const urlStr = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
          const p = new URL(urlStr, `${ORIGIN}/sw.js`).pathname;
          const isLegacy = p.includes("/data/deeds/") || p.includes("/data/citations/") || p.endsWith("/__deed_source_migration_v1__.json");
          if (isLegacy) {
            orderEvents.push("detailCache.delete.legacy");
            inFlightDeleteOps++;
            if (inFlightDeleteOps > peakDeleteConcurrency) peakDeleteConcurrency = inFlightDeleteOps;
            await new Promise(r => setTimeout(r, 10));
            try {
              if (failOnDeleteUrl && urlStr.endsWith(failOnDeleteUrl)) {
                throw new Error("Simulated Cache.delete failure");
              }
              return await origDelete(reqOrUrl);
            } finally {
              inFlightDeleteOps--;
            }
          }
          return origDelete(reqOrUrl);
        }
      };
    };

    cleanupSandbox.context.self.registration.navigationPreload = {
      async disable() { orderEvents.push("navigationPreload.disable"); },
      async enable() { orderEvents.push("navigationPreload.enable"); }
    };
    cleanupSandbox.context.self.clients.claim = async () => {
      orderEvents.push("clients.claim");
    };

    // Seed obsolete cache + 8 legacy deeds + 2 legacy citation chunks + v1 marker + 1 combined chunk
    await rawCleanupOpen("amli-v1");
    const seedDetailCache = await rawCleanupOpen(DETAIL_CACHE_NAME);
    for (let i = 1; i <= 8; i++) {
      await seedDetailCache.put(`${ORIGIN}/data/deeds/${i}.json`, new Response(JSON.stringify({ id: i }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" }
      }));
    }
    for (let i = 0; i <= 1; i++) {
      await seedDetailCache.put(`${ORIGIN}/data/citations/chunk_${i}.json`, new Response("{}", {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" }
      }));
    }
    await seedDetailCache.put(`${ORIGIN}/__deed_source_migration_v1__.json`, new Response("{\"ok\":true}", {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" }
    }));
    await seedDetailCache.put(`${ORIGIN}/data/details/chunk_0.json`, new Response("{}", {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" }
    }));

    // 8a. First upgrade: claim before cleanup, concurrency <= 4, all legacy deeds/citations/v1 marker evicted, chunk preserved, v2 marker written
    await dispatchLifecycle(cleanupSandbox, "activate");
    const claimIdx = orderEvents.indexOf("clients.claim");
    const preloadDisableIdx = orderEvents.indexOf("navigationPreload.disable");
    const preloadEnableIdx = orderEvents.indexOf("navigationPreload.enable");
    const keysIdx = orderEvents.indexOf("detailCache.keys");
    assert(
      preloadEnableIdx === -1 && preloadDisableIdx !== -1 && claimIdx !== -1 && keysIdx !== -1 && preloadDisableIdx < keysIdx && claimIdx < keysIdx,
      `navigationPreload.disable and clients.claim must run before detailCache.keys without enabling navigationPreload (order: ${orderEvents.slice(0, 6).join(" -> ")})`
    );
    assert(
      peakDeleteConcurrency >= 2 && peakDeleteConcurrency <= 4,
      `Legacy detail cleanup concurrency must be bounded to PRECACHE_CONCURRENCY (4), got peak=${peakDeleteConcurrency}`
    );
    for (let i = 1; i <= 8; i++) {
      assert(!(await seedDetailCache.match(`${ORIGIN}/data/deeds/${i}.json`)), `Legacy /data/deeds/${i}.json must be deleted`);
    }
    for (let i = 0; i <= 1; i++) {
      assert(!(await seedDetailCache.match(`${ORIGIN}/data/citations/chunk_${i}.json`)), `Legacy /data/citations/chunk_${i}.json must be deleted`);
    }
    assert(!(await seedDetailCache.match(`${ORIGIN}/__deed_source_migration_v1__.json`)), "Legacy v1 migration marker must be deleted");
    assert(Boolean(await seedDetailCache.match(`${ORIGIN}/data/details/chunk_0.json`)), "Combined detail chunk must be preserved");
    assert(
      Boolean(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)),
      "One-time cleanup marker ./__legacy_deed_citation_cleanup_v2__.json must be written after full cleanup"
    );

    // 8b. Second upgrade skips detailCache.keys() when v2 marker is present
    keysCallCount = 0;
    const secondUpgradeSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = 'amli-v${cacheVer + 1}';`);
    const secondUpgradeSandbox = loadSwSandbox(secondUpgradeSwSrc, {
      origin: ORIGIN,
      store: cleanupSandbox.store
    });
    await dispatchLifecycle(secondUpgradeSandbox, "activate");
    assert(
      keysCallCount === 0,
      `Second SW upgrade must skip detailCache.keys() when v2 cleanup marker exists (got keysCallCount=${keysCallCount})`
    );

    // 8c. Mid-scan delete error skips writing v2 marker so next activate retries cleanup
    await seedDetailCache.delete(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`);
    await seedDetailCache.put(`${ORIGIN}/data/deeds/99.json`, new Response(JSON.stringify({ id: 99 }), {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8" }
    }));
    failOnDeleteUrl = "/data/deeds/99.json";
    const retrySandbox1 = loadSwSandbox(secondUpgradeSwSrc, { origin: ORIGIN, store: cleanupSandbox.store });
    await dispatchLifecycle(retrySandbox1, "activate");
    assert(
      !(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)),
      "Cleanup marker must NOT be written when mid-scan error occurs"
    );
    assert(
      Boolean(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)),
      "Legacy deed 99 remains pending retry after mid-scan error"
    );

    failOnDeleteUrl = null;
    const retrySandbox2 = loadSwSandbox(secondUpgradeSwSrc, { origin: ORIGIN, store: cleanupSandbox.store });
    await dispatchLifecycle(retrySandbox2, "activate");
    assert(
      !(await seedDetailCache.match(`${ORIGIN}/data/deeds/99.json`)) &&
      Boolean(await seedDetailCache.match(`${ORIGIN}/__legacy_deed_citation_cleanup_v2__.json`)),
      "Subsequent activate after mid-scan error must retry cleanup, evict legacy deed 99, and write v2 cleanup marker"
    );
  }

  return {
    name: "sw-cache-safety",
    ok: errors.length === 0,
    errors,
    summary: `SW precache no-cache revalidation (${unversionedJsSamples.length} unversioned + ${versionedAndImmutableSamples.length} versioned/immutable), online/offline ignoreSearch isolation, and resilient times.js shared-shell import verified`
  };
}

await runCli(import.meta.url, validateSwCacheSafety);
