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
  const upgradeFetchCalls = [];
  const upgradeSandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    fetchImpl: async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      upgradeFetchCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    }
  });
  await upgradeSandbox.store.caches.open(`amli-v${prevVer}`);

  const installHandlers = upgradeSandbox.listeners.get("install") || [];
  assert(installHandlers.length === 1, "sw.js must register an install listener");
  if (installHandlers.length > 0) {
    let installPromise = Promise.resolve();
    installHandlers[0]({
      waitUntil(p) {
        installPromise = Promise.resolve(p);
      }
    });
    await installPromise;
  }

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
  assert(
    upgradeByUrl.get("./") === "no-cache" && upgradeByUrl.get("./aml") === "no-cache",
    `sw.js upgrade precacheAssets must fetch clean HTML routes with { cache: 'no-cache' } (got /=${upgradeByUrl.get("./")}, /aml=${upgradeByUrl.get("./aml")})`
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

  // 1b. Behavioral test: FRESH install on /settings (no prior amli-v* cache) -> uses force-cache and skips unrelated home/aml assets
  const freshSettingsCalls = [];
  const freshSettingsSandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    fetchImpl: async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      freshSettingsCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    },
    clients: [{ url: `${ORIGIN}/settings` }]
  });
  const freshInstallHandlers = freshSettingsSandbox.listeners.get("install") || [];
  if (freshInstallHandlers.length > 0) {
    let p = Promise.resolve();
    freshInstallHandlers[0]({ waitUntil(pr) { p = Promise.resolve(pr); } });
    await p;
  }
  const freshSettingsByUrl = new Map(freshSettingsCalls.map(c => [c.url, c.cache]));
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
  for (const excluded of ["./", "./aml", `./assets/js/pages/times.min.js?v=${cacheVer}`, "./assets/js/worship-engine.min.js", "./data/mafatih_home_index.json"]) {
    assert(
      !freshSettingsByUrl.has(excluded),
      `sw.js fresh install on /settings must not precache unrelated home/aml asset ${excluded}`
    );
  }

  // 1c. Behavioral test: FRESH install with no window clients -> falls back to home shell with force-cache
  const freshFallbackCalls = [];
  const freshFallbackSandbox = loadSwSandbox(swSrc, {
    origin: ORIGIN,
    fetchImpl: async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      freshFallbackCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    },
    clients: []
  });
  const fallbackInstallHandlers = freshFallbackSandbox.listeners.get("install") || [];
  if (fallbackInstallHandlers.length > 0) {
    let p = Promise.resolve();
    fallbackInstallHandlers[0]({ waitUntil(pr) { p = Promise.resolve(pr); } });
    await p;
  }
  const freshFallbackByUrl = new Map(freshFallbackCalls.map(c => [c.url, c.cache]));
  assert(
    freshFallbackByUrl.get("./") === "force-cache" &&
    freshFallbackByUrl.get("./data/mafatih_home_index.json") === "force-cache" &&
    !freshFallbackByUrl.has("./aml"),
    "sw.js fresh install with no window clients must fall back to home shell with force-cache and exclude ./aml"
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

  async function dispatchFetch(url, cacheMode = "default") {
    let responsePromise = null;
    const waitPromises = [];
    fetchHandlers[0]({
      request: {
        url,
        method: "GET",
        mode: "cors",
        cache: cacheMode,
        headers: new Headers()
      },
      respondWith(p) {
        responsePromise = Promise.resolve(p);
      },
      waitUntil(p) {
        waitPromises.push(Promise.resolve(p));
      }
    });
    const res = await responsePromise;
    await Promise.all(waitPromises);
    return res;
  }

  if (fetchHandlers.length > 0) {
    // 2a. Online: requesting ?v=N when only ?v=N-1 is cached MUST fetch ?v=N from network
    forceOffline = false;
    const onlineRes = await dispatchFetch(newAssetUrl);
    const onlineBody = await onlineRes.text();
    assert(
      onlineNetworkHits === 1 && onlineBody === `fresh:${newAssetUrl}`,
      `sw.js fetch handler must fetch new ?v=${cacheVer} from network instead of serving stale ?v=${prevVer} via ignoreSearch (hits=${onlineNetworkHits}, body=${onlineBody})`
    );

    // 2b. Offline: requesting an uncached ?v=N+1 when ?v=N is cached MUST fall back via ignoreSearch
    const futureAssetUrl = `${ORIGIN}/assets/js/pages/times.js?v=${cacheVer + 1}`;
    forceOffline = true;
    const offlineRes = await dispatchFetch(futureAssetUrl);
    const offlineBody = await offlineRes.text();
    assert(
      offlineRes.status === 200 && (offlineBody === `fresh:${newAssetUrl}` || offlineBody === `stale:v${prevVer}`),
      `sw.js fetch handler must fall back to cached version via ignoreSearch when offline (status=${offlineRes.status}, body=${offlineBody})`
    );

    // 2c. Unversioned JS: cache-miss fetches with { cache: 'no-cache' }, warm hit serves cache-first from release-scoped CACHE_NAME, forceRefresh revalidates, offline serves cached copy
    const unversionedJsUrl = `${ORIGIN}/assets/js/tracker-tasbih.js`;
    forceOffline = false;
    const hitsBeforeMiss = onlineNetworkHits;
    const missJsRes = await dispatchFetch(unversionedJsUrl);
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
    const warmJsRes = await dispatchFetch(unversionedJsUrl);
    const warmJsBody = await warmJsRes.text();
    assert(
      onlineNetworkHits === hitsBeforeWarm && warmJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must serve cached unversioned JS cache-first from ${cacheName} with 0 network fetches (hits=${onlineNetworkHits - hitsBeforeWarm}, body=${warmJsBody})`
    );
    // forceRefresh (reload): must revalidate from network
    const hitsBeforeReload = onlineNetworkHits;
    const reloadJsRes = await dispatchFetch(unversionedJsUrl, "reload");
    const reloadJsBody = await reloadJsRes.text();
    assert(
      onlineNetworkHits === hitsBeforeReload + 1 && reloadJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must revalidate unversioned JS on forceRefresh reload (hits=${onlineNetworkHits - hitsBeforeReload}, body=${reloadJsBody})`
    );
    // Offline: unversioned JS MUST fall back to cached copy
    forceOffline = true;
    const offlineJsRes = await dispatchFetch(unversionedJsUrl);
    const offlineJsBody = await offlineJsRes.text();
    assert(
      offlineJsRes.status === 200 && offlineJsBody === `fresh:${unversionedJsUrl}`,
      `sw.js must fall back to cached unversioned JS when offline (status=${offlineJsRes.status}, body=${offlineJsBody})`
    );

    // 2d. Online: HTML navigation (tracker.html) is stale-while-revalidate: the cached copy is served instantly and the network copy refreshes the cache in the background
    const navHtmlUrl = `${ORIGIN}/tracker.html`;
    await activeCache.put(
      "./tracker.html",
      new Response("<html>stale-tracker</html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      })
    );
    forceOffline = false;
    const freshNavRes = await dispatchFetch(navHtmlUrl);
    const freshNavBody = await freshNavRes.text();
    assert(
      freshNavBody === "<html>stale-tracker</html>",
      `sw.js must serve the cached page instantly on navigation (got ${freshNavBody})`
    );
    await new Promise(resolve => setTimeout(resolve, 80));
    const refreshedNav = await activeCache.match("./tracker.html");
    let refreshedNavBody = "";
    try {
      refreshedNavBody = refreshedNav ? await refreshedNav.clone().text() : "";
    } catch {
      refreshedNavBody = "(stale response object: background refresh did not replace it)";
    }
    assert(
      refreshedNavBody === `fresh:${navHtmlUrl}`,
      `sw.js must refresh the cached HTML from the network in the background (cache has ${refreshedNavBody})`
    );
    forceOffline = true;
    const offlineNavRes = await dispatchFetch(navHtmlUrl);
    const offlineNavBody = await offlineNavRes.text();
    assert(
      offlineNavRes.status === 200 && offlineNavBody === `fresh:${navHtmlUrl}`,
      `sw.js must fall back to cached HTML on navigation when offline (status=${offlineNavRes.status}, body=${offlineNavBody})`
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
    const nextVerRes = await dispatchFetch(nextVerAssetUrl);
    assert(
      nextVerRes.status === 200 && (await nextVerRes.text()) === `fresh:${nextVerAssetUrl}`,
      `sw.js must fetch newer ?v=${cacheVer + 1} asset online`
    );
    const upgradedStateRes = await dispatchFetch(staleStateUrl);
    const upgradedStateBody = await upgradedStateRes.text();
    assert(
      upgradedStateBody === `fresh:${staleStateUrl}`,
      `sw.js must serve fresh network state.js after observing newer ?v=${cacheVer + 1} asset online (got ${upgradedStateBody})`
    );
    forceOffline = true;
    const offlineUpgradedStateRes = await dispatchFetch(staleStateUrl);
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

    function dispatchNavFetch(url) {
      let responsePromise = null;
      const waitPromises = [];
      navStreamFetch({
        request: {
          url,
          method: "GET",
          mode: "navigate",
          cache: "default",
          headers: new Headers()
        },
        preloadResponse: Promise.resolve(undefined),
        respondWith(p) {
          responsePromise = Promise.resolve(p);
        },
        waitUntil(p) {
          waitPromises.push(Promise.resolve(p));
        }
      });
      return {
        responsePromise,
        waitUntilPromise: Promise.all(waitPromises)
      };
    }

    if (typeof navStreamFetch === "function") {
      // Same-version cache miss (/calendar): respondWith resolves before HTML body finishes streaming; waitUntil caches it afterward
      const sameVerStream = createStreamingHtmlResponse();
      const sameVerHtml = `<!doctype html><link rel="stylesheet" href="./assets/css/base.css?v=${cacheVer}"><title>Calendar</title>`;
      nextNavResponse = sameVerStream.res;
      let sameVerWaitDone = false;
      const sameVerEvent = dispatchNavFetch(`${ORIGIN}/calendar`);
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
      const mismatchEvent = dispatchNavFetch(`${ORIGIN}/library`);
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
      const redirectedEvent = dispatchNavFetch(`${ORIGIN}/settings`);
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
      const errorNavEvent = dispatchNavFetch(`${ORIGIN}/aml`);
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

      function dispatchAudioFetch(url, headersInit = undefined) {
        let responsePromise = null;
        const waitPromises = [];
        audioFetchListener({
          request: {
            url,
            method: "GET",
            mode: "no-cors",
            cache: "default",
            headers: new Headers(headersInit)
          },
          respondWith(p) {
            responsePromise = Promise.resolve(p);
          },
          waitUntil(p) {
            waitPromises.push(Promise.resolve(p));
          }
        });
        return {
          responsePromise,
          waitUntilPromise: Promise.all(waitPromises)
        };
      }

      if (typeof audioFetchListener === "function") {
        // 2g-i. 200 OK audio miss is cached in amli-audio-v2 and warm hit skips network
        const najafUrl = `${ORIGIN}/assets/audio/adhan-najaf.mp3`;
        audioFetchHandler = async () => new Response("mp3-najaf", {
          status: 200,
          headers: { "content-type": "audio/mpeg" }
        });
        const missAudioEv = dispatchAudioFetch(najafUrl);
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

        const warmAudioEv = dispatchAudioFetch(najafUrl);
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
        const redirAudioEv = dispatchAudioFetch(hijazUrl);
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
        const partialEv = dispatchAudioFetch(mashhadUrl, { range: "bytes=0-12" });
        const partialRes = await partialEv.responsePromise;
        await partialEv.waitUntilPromise;
        const cachedPartial = await audioCache.match(mashhadUrl);
        assert(
          partialRes.status === 206 && (await partialRes.text()) === "partial-bytes" && !cachedPartial,
          `sw.js must pass through 206 Partial Content audio responses without calling cache.put() (status=${partialRes.status}, cached=${Boolean(cachedPartial)})`
        );

        const errAudioUrl = `${ORIGIN}/assets/audio/adhan-missing.mp3`;
        audioFetchHandler = async () => new Response("Server Error", { status: 500 });
        const errAudioEv = dispatchAudioFetch(errAudioUrl);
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
        const concurrentEv1 = dispatchAudioFetch(coalesceUrl);
        const concurrentEv2 = dispatchAudioFetch(coalesceUrl);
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
        const quotaFetchListener = (quotaSandbox.listeners.get("fetch") || [])[0];
        let quotaResPromise = null;
        const quotaWaits = [];
        quotaFetchListener({
          request: {
            url: `${ORIGIN}/assets/audio/adhan-quota.mp3`,
            method: "GET",
            mode: "no-cors",
            cache: "default",
            headers: new Headers()
          },
          respondWith(p) { quotaResPromise = Promise.resolve(p); },
          waitUntil(p) { quotaWaits.push(Promise.resolve(p)); }
        });
        const quotaRes = await quotaResPromise;
        await Promise.all(quotaWaits);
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

      // 4a. Controlled page: sw.js owns all 7 detail+citation+index cache.put calls; page does 0 put, 0 match, <=1 open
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
                : (s.includes("details") ? { "0": { text: "ok" } } : { "0": [{ source_id: "s1" }] });
              const res = makeMockResponse(payload, () => { bodyCancelCount += 1; });
              if (s.includes("/data/details/") || s.includes("/data/citations/") || s.includes("/data/mafatih_index.json")) {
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
          assert(swPutCount === 7, `Controlled page expected 7 SW cache.put calls (3 detail + 3 citation + 1 index), got ${swPutCount}`);
          assert(controlled.stats.put === 0, `Controlled page must perform 0 page cache.put calls, got ${controlled.stats.put}`);
          assert(controlled.stats.match === 0, `Controlled page must perform 0 page cache.match calls, got ${controlled.stats.match}`);
          assert(controlled.stats.open <= 1, `Controlled page expected <=1 page caches.open call, got ${controlled.stats.open}`);
          assert(bodyCancelCount === 7, `Controlled cacheOnly loads expected 7 body cancels, got ${bodyCancelCount}`);
          assert(
            recordedHashes.size === 7 && recordedHashes.has("mafatih_index.json"),
            `Controlled cacheOnly loads expected 7 manifest hashes incl. mafatih_index.json, got ${recordedHashes.size}`
          );
        }
      );

      // 4b. Uncontrolled page: 1 memoized caches.open, 0 pre-fetch cache.match, 7 page cache.put (incl. mafatih_index.json), and clear resets handle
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
                : (s.includes("details") ? { "0": { text: "ok" } } : { "0": [{ source_id: "s1" }] });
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
          assert(uncontrolled.stats.put === 7, `Uncontrolled download expected 7 page cache.put calls (incl. mafatih_index.json), got ${uncontrolled.stats.put}`);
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
          assert(uncontrolled.stats.put === 7, `Post-clear download expected 7 page cache.put calls, got ${uncontrolled.stats.put}`);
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
                : (s.includes("details") ? { "0": { text: "ok" } } : { "0": [{ source_id: "s1" }] });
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
          const firstChunkFetches = fetchedUrls.filter(u => u.includes("/data/details/") || u.includes("/data/citations/"));
          assert(firstPass.complete === true, `Pipelined downloadOfflineLibraryPack failed: ${JSON.stringify(firstPass)}`);
          assert(pipelined.stats.has === 0, `Valid preInspected must skip caches.has scan (got ${pipelined.stats.has})`);
          assert(idbKeyReads === 0, `Valid preInspected must skip IDB key scan (got ${idbKeyReads})`);
          assert(firstChunkFetches.length === 6, `Expected 6 chunk fetches on initial pass, got ${firstChunkFetches.length}`);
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

  // 5. Behavioral tests: favicon.svg immutable caching, /data/deeds/ routing to DETAIL_CACHE_NAME,
  //    release-upgrade persistence, and offline synthesis from cached chunks.
  {
    let deedNetCalls = 0;
    let deedOffline = false;
    let updatedIndexTitle = "دعاء محدث";
    const deedSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: async input => {
        const urlStr = typeof input === "string" ? input : input.url;
        if (deedOffline) throw new Error("Network offline");
        deedNetCalls++;
        if (urlStr.endsWith("/assets/icons/favicon.svg")) {
          return new Response("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 64 64\"></svg>", {
            status: 200,
            headers: { "content-type": "image/svg+xml" }
          });
        }
        if (urlStr.endsWith("/data/deeds/58.json")) {
          return new Response(JSON.stringify({ id: 58, title: "دعاء كميل", arabic_text: "اللهم إني أسألك" }), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" }
          });
        }
        if (urlStr.endsWith("/data/deeds/190.json")) {
          return new Response(JSON.stringify({
            id: 190,
            title: "دعاء يوم عرفة",
            arabic_text: "الحمد لله الذي ليس لقضائه دافع",
            subtemporal: "يوم عرفة • التاسع من ذي الحجة",
            execution_window: {
              recurrence: "hijri_date",
              label_ar: "سنوي • يوم عرفة من الزوال حتى الغروب"
            },
            verification_status: "verified",
            verification_tier: "source_linked",
            citations: [
              {
                source_id: "iqbal_al_amal",
                source_tier: "primary",
                primary_book: "إقبال الأعمال",
                narrator: "بشر وبشير"
              }
            ]
          }), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" }
          });
        }
        if (urlStr.endsWith("/data/deeds/191.json")) {
          return new Response(JSON.stringify({
            id: 191,
            title: updatedIndexTitle,
            arabic_text: "نص عمل ١٩١ الكامل من الشبكة",
            subtemporal: "أعمال ذي الحجة",
            execution_window: {
              recurrence: "hijri_date",
              label_ar: "سنوي • عشر ذي الحجة"
            },
            verification_status: "verified",
            verification_tier: "source_linked",
            citations: [
              {
                source_id: "iqbal_al_amal",
                source_tier: "primary",
                primary_book: "إقبال الأعمال"
              }
            ]
          }), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" }
          });
        }
        if (urlStr.endsWith("/data/mafatih_index.json")) {
          return new Response(JSON.stringify([
            { id: 190, title: "دعاء يوم عرفة", book: "الباب الثاني" },
            { id: 191, title: updatedIndexTitle, book: "الباب الثاني" },
            { id: 192, title: updatedIndexTitle, book: "الباب الثاني" },
            { id: 20, title: "صلاة جعفر الطيار", canonical_id: 35 }
          ]), {
            status: 200,
            headers: { "content-type": "application/json; charset=utf-8" }
          });
        }
        return new Response("not found", { status: 404 });
      }
    });

    const deedFetchHandlers = deedSandbox.listeners.get("fetch") || [];
    const dispatchDeedFetch = async (url, cacheMode = "default") => {
      let responsePromise = null;
      const waitPromises = [];
      deedFetchHandlers[0]({
        request: {
          url,
          method: "GET",
          mode: "cors",
          cache: cacheMode,
          headers: new Headers()
        },
        respondWith(p) {
          responsePromise = Promise.resolve(p);
        },
        waitUntil(p) {
          waitPromises.push(Promise.resolve(p));
        }
      });
      const res = await responsePromise;
      await Promise.all(waitPromises);
      return res;
    };

    // 5a. favicon.svg routes to STATIC_IMMUTABLE_CACHE (amli-static-v2), not release cache
    const faviconUrl = `${ORIGIN}/assets/icons/favicon.svg`;
    const favRes = await dispatchDeedFetch(faviconUrl);
    assert(favRes.status === 200, `favicon.svg fetch must return 200 (got ${favRes.status})`);
    const immutableCache = await deedSandbox.store.caches.open("amli-static-v2");
    const releaseCache = await deedSandbox.store.caches.open(cacheName);
    assert(
      Boolean(await immutableCache.match(faviconUrl)) && !(await releaseCache.match(faviconUrl)),
      "favicon.svg must be cached in amli-static-v2 (STATIC_IMMUTABLE_CACHE) and not in release CACHE_NAME"
    );
    deedOffline = true;
    const favOfflineRes = await dispatchDeedFetch(faviconUrl);
    assert(favOfflineRes.status === 200, `favicon.svg must be served from amli-static-v2 offline (got ${favOfflineRes.status})`);

    // 5b. /data/deeds/58.json routes to DETAIL_CACHE_NAME, survives CACHE_NAME release upgrade,
    //     while legacy poisoned /data/deeds/*.json entries without x-amli-deed-source: network are evicted on activate
    deedOffline = false;
    const deed58Url = `${ORIGIN}/data/deeds/58.json`;
    const deed58Res = await dispatchDeedFetch(deed58Url);
    assert(deed58Res.status === 200, `/data/deeds/58.json fetch must return 200 (got ${deed58Res.status})`);
    const detailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    assert(
      Boolean(await detailCache.match(deed58Url)) && !(await releaseCache.match(deed58Url)),
      `/data/deeds/58.json must be stored in ${DETAIL_CACHE_NAME} and not in ${cacheName}`
    );

    const poisonedDeedUrl = `${ORIGIN}/data/deeds/10.json`;
    await detailCache.put(
      poisonedDeedUrl,
      new Response(JSON.stringify({ id: 10, title: "دعاء يوم الأحد", verification_status: "pending_review", citations: [] }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" }
      })
    );
    const preservedChunkUrl = `${ORIGIN}/data/details/chunk_1.json`;
    await detailCache.put(
      preservedChunkUrl,
      new Response(JSON.stringify({ "58": { arabic_text: "اللهم إني أسألك" } }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" }
      })
    );

    const upgradedSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = 'amli-v${cacheVer + 1}';`);
    const upgradedSandbox = loadSwSandbox(upgradedSwSrc, {
      origin: ORIGIN,
      store: deedSandbox.store
    });
    const activateHandlers = upgradedSandbox.listeners.get("activate") || [];
    if (activateHandlers.length > 0) {
      let p = Promise.resolve();
      activateHandlers[0]({ waitUntil(pr) { p = Promise.resolve(pr); } });
      await p;
    }
    const remainingCaches = await deedSandbox.store.caches.keys();
    assert(
      !remainingCaches.includes(cacheName) && remainingCaches.includes(DETAIL_CACHE_NAME),
      `Release upgrade activate must delete ${cacheName} while preserving ${DETAIL_CACHE_NAME} (remaining: ${remainingCaches.join(", ")})`
    );
    const upgradedDetailCache = await deedSandbox.store.caches.open(DETAIL_CACHE_NAME);
    const persistedDeed58 = await upgradedDetailCache.match(deed58Url);
    assert(Boolean(persistedDeed58), "/data/deeds/58.json must survive release upgrade in DETAIL_CACHE_NAME");
    assert(
      !(await upgradedDetailCache.match(poisonedDeedUrl)),
      "Legacy poisoned /data/deeds/10.json without x-amli-deed-source: network must be evicted on activate"
    );
    assert(
      Boolean(await upgradedDetailCache.match(preservedChunkUrl)),
      "Offline detail chunks in DETAIL_CACHE_NAME must survive activate eviction of poisoned /data/deeds/ entries"
    );

    // 5c. Online network-first deed fetch, non-cached offline synthesis (embedded execution_window & subtemporal
    //     from detail chunks, zero timing_windows.json), post-reconnect canonical recovery, canonical_id preservation,
    //     503 fallback, and memo invalidation
    const synthReleaseCache = await deedSandbox.store.caches.open(cacheName);
    await detailCache.put(
      `${ORIGIN}/data/mafatih_index.json`,
      new Response(JSON.stringify([
        { id: 190, title: "دعاء يوم عرفة", type: "أدعية", book: "الباب الثاني", about: "ملخص" },
        { id: 191, title: "دعاء قديم", type: "أدعية", book: "الباب الثاني" },
        { id: 192, title: "دعاء قديم ١٩٢", type: "أدعية", book: "الباب الثاني" },
        { id: 20, title: "صلاة جعفر الطيار", canonical_id: 35, book: "الباب الأول" }
      ]), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })
    );
    await synthReleaseCache.put(
      `${ORIGIN}/data/sources_catalog.json`,
      new Response(JSON.stringify([
        {
          source_id: "iqbal_al_amal",
          book_title: "إقبال الأعمال",
          author: "السيد ابن طاووس",
          edition: "تحقيق القيومي",
          source_tier: "primary"
        }
      ]), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })
    );
    await detailCache.put(
      `${ORIGIN}/data/details/chunk_3.json`,
      new Response(JSON.stringify({
        "190": {
          arabic_text: "الحمد لله الذي ليس لقضائه دافع",
          about: "وصف تفصيلي",
          guide: "يُقرأ يوم عرفة",
          fadila: "فضل عظيم",
          book: "الباب الثاني",
          part: "ذي الحجة",
          subtemporal: "يوم عرفة • التاسع من ذي الحجة",
          execution_window: {
            recurrence: "hijri_date",
            label_ar: "سنوي • يوم عرفة من الزوال حتى الغروب"
          }
        },
        "191": {
          arabic_text: "نص عمل ١٩١",
          about: "وصف تفصيلي ١٩١",
          book: "الباب الثاني",
          part: "ذي الحجة",
          subtemporal: "أعمال ذي الحجة",
          execution_window: {
            recurrence: "hijri_date",
            label_ar: "سنوي • عشر ذي الحجة"
          }
        },
        "192": {
          arabic_text: "نص عمل ١٩٢",
          book: "الباب الثاني",
          part: "ذي الحجة",
          subtemporal: "أعمال ذي الحجة",
          execution_window: {
            recurrence: "anytime",
            label_ar: "في أي وقت"
          }
        }
      }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })
    );
    await detailCache.put(
      `${ORIGIN}/data/citations/chunk_3.json`,
      new Response(JSON.stringify({
        "191": {
          verification_status: "verified",
          citations: [
            {
              source_id: "iqbal_al_amal",
              narrator: "بشر وبشير",
              narrator_specificity: "specific",
              section: "يوم عرفة",
              volume_page: "ج1 ص340",
              note: "ملاحظة"
            }
          ]
        }
      }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })
    );
    await detailCache.put(
      `${ORIGIN}/data/details/chunk_0.json`,
      new Response(JSON.stringify({
        "20": {
          arabic_text: "نص صلاة جعفر",
          book: "الباب الأول",
          part: "يوم الجمعة"
        }
      }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } })
    );

    // Online cache miss with cached detail chunk MUST fetch canonical /data/deeds/190.json from network and cache it
    deedOffline = false;
    const netBeforeOnlineDeed = deedNetCalls;
    const deed190Url = `${ORIGIN}/data/deeds/190.json`;
    const online190Res = await dispatchDeedFetch(deed190Url);
    assert(
      online190Res.status === 200 &&
      deedNetCalls === netBeforeOnlineDeed + 1 &&
      online190Res.headers.get("x-amli-synthesized") === null,
      `Online /data/deeds/190.json cache miss must fetch from network instead of synthesizing (status=${online190Res.status}, netDelta=${deedNetCalls - netBeforeOnlineDeed}, synthHeader=${online190Res.headers.get("x-amli-synthesized")})`
    );
    const online190 = await online190Res.json();
    assert(
      online190.id === 190 &&
      online190.subtemporal === "يوم عرفة • التاسع من ذي الحجة" &&
      online190.execution_window?.label_ar === "سنوي • يوم عرفة من الزوال حتى الغروب" &&
      online190.verification_tier === "source_linked" &&
      online190.verification_status === "verified" &&
      Array.isArray(online190.citations) &&
      online190.citations.length === 1 &&
      online190.citations[0].primary_book === "إقبال الأعمال",
      `Online /data/deeds/190.json must return canonical execution_window, subtemporal, verification_tier, and citations (got ${JSON.stringify(online190)})`
    );
    const cached190Res = await detailCache.match(deed190Url);
    assert(
      Boolean(cached190Res) && cached190Res.headers.get("x-amli-deed-source") === "network",
      "Online canonical /data/deeds/190.json must be cached in DETAIL_CACHE_NAME with x-amli-deed-source: network"
    );

    // Offline cache miss with cached detail chunk + index synthesizes HTTP 200 with x-amli-synthesized: 1 and does NOT cache it
    deedOffline = true;
    const deed191Url = `${ORIGIN}/data/deeds/191.json`;
    const synth191OfflineRes = await dispatchDeedFetch(deed191Url);
    assert(
      synth191OfflineRes.status === 200 && synth191OfflineRes.headers.get("x-amli-synthesized") === "1",
      `Offline /data/deeds/191.json must synthesize HTTP 200 with x-amli-synthesized: 1 (status=${synth191OfflineRes.status}, header=${synth191OfflineRes.headers.get("x-amli-synthesized")})`
    );
    const synth191Offline = await synth191OfflineRes.json();
    assert(
      synth191Offline.id === 191 &&
      synth191Offline.title === "دعاء قديم" &&
      synth191Offline.arabic_text === "نص عمل ١٩١" &&
      synth191Offline.about === "وصف تفصيلي ١٩١" &&
      synth191Offline.subtemporal === "أعمال ذي الحجة" &&
      synth191Offline.execution_window?.label_ar === "سنوي • عشر ذي الحجة" &&
      synth191Offline.verification_status === "verified" &&
      Array.isArray(synth191Offline.citations) &&
      synth191Offline.citations.length === 1 &&
      synth191Offline.citations[0].primary_book === "إقبال الأعمال" &&
      synth191Offline.citations[0].source_tier === "primary",
      `Offline synthesized /data/deeds/191.json must include embedded execution_window, subtemporal, and enriched citations without timing_windows.json (got ${JSON.stringify(synth191Offline)})`
    );
    assert(
      !(await detailCache.match(deed191Url)),
      "Synthesized offline /data/deeds/191.json must NOT be written into DETAIL_CACHE_NAME"
    );

    const synth20Res = await dispatchDeedFetch(`${ORIGIN}/data/deeds/20.json`);
    const synth20 = synth20Res.status === 200 ? await synth20Res.json() : null;
    assert(
      synth20 && synth20.id === 20 && synth20.canonical_id === 35 && synth20Res.headers.get("x-amli-synthesized") === "1",
      `Synthesized canonical deed must preserve canonical_id and x-amli-synthesized header (got ${JSON.stringify(synth20)})`
    );
    assert(
      !(await detailCache.match(`${ORIGIN}/data/deeds/20.json`)),
      "Synthesized offline /data/deeds/20.json must NOT be written into DETAIL_CACHE_NAME"
    );

    const missingDeedRes = await dispatchDeedFetch(`${ORIGIN}/data/deeds/400.json`);
    assert(
      missingDeedRes.status === 503,
      `Offline /data/deeds/400.json with uncached chunk must fall back to HTTP 503 (got ${missingDeedRes.status})`
    );

    // Post-reconnect request for /data/deeds/191.json MUST fetch and cache canonical bundle from network
    deedOffline = false;
    updatedIndexTitle = "دعاء محدث بعد التحديث";
    const netBeforeReconnect = deedNetCalls;
    const reconnect191Res = await dispatchDeedFetch(deed191Url);
    assert(
      reconnect191Res.status === 200 &&
      deedNetCalls === netBeforeReconnect + 1 &&
      reconnect191Res.headers.get("x-amli-synthesized") === null,
      `Post-reconnect /data/deeds/191.json must fetch canonical bundle from network (status=${reconnect191Res.status}, netDelta=${deedNetCalls - netBeforeReconnect})`
    );
    const reconnect191 = await reconnect191Res.json();
    assert(
      reconnect191.id === 191 &&
      reconnect191.subtemporal === "أعمال ذي الحجة" &&
      reconnect191.verification_tier === "source_linked" &&
      reconnect191.execution_window?.label_ar === "سنوي • عشر ذي الحجة" &&
      Boolean(await detailCache.match(deed191Url)),
      `Post-reconnect /data/deeds/191.json must return canonical metadata and persist in DETAIL_CACHE_NAME (got ${JSON.stringify(reconnect191)})`
    );

    // Force-refreshing mafatih_index.json must invalidate the worker-scoped memoized index Map
    const refreshIdxRes = await dispatchDeedFetch(`${ORIGIN}/data/mafatih_index.json`, "no-cache");
    assert(refreshIdxRes.status === 200, `forceRefresh mafatih_index.json must return 200 (got ${refreshIdxRes.status})`);

    deedOffline = true;
    const synth192Res = await dispatchDeedFetch(`${ORIGIN}/data/deeds/192.json`);
    const synth192 = synth192Res.status === 200 ? await synth192Res.json() : null;
    assert(
      synth192 && synth192.title === updatedIndexTitle && synth192Res.headers.get("x-amli-synthesized") === "1",
      `Synthesized /data/deeds/192.json after index forceRefresh must use invalidated/reloaded index metadata (got ${synth192 && synth192.title})`
    );
  }

  // 5d. End-to-end Offline Library Pack synthesis using ONLY assets cached by CORE_ASSETS and
  //     downloadOfflineLibraryPack() (zero manual index/timing_windows injection), both before and
  //     after a simulated SW install+activate release upgrade, plus mafatih_home_index.json fallback.
  {
    let e2eOffline = false;
    const homeIndexRows = [
      { id: 190, title: "دعاء يوم عرفة", type: "أدعية", book: "الباب الثاني" }
    ];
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
    const detailChunk3 = {
      "190": {
        arabic_text: "الحمد لله الذي ليس لقضائه دافع",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "يوم عرفة • التاسع من ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • يوم عرفة من الزوال حتى الغروب"
        }
      },
      "191": {
        arabic_text: "نص عمل ١٩١ الكامل",
        book: "الباب الثاني",
        part: "ذي الحجة",
        subtemporal: "أعمال عشر ذي الحجة",
        execution_window: {
          recurrence: "hijri_date",
          label_ar: "سنوي • عشر ذي الحجة"
        }
      }
    };
    const citationChunk3 = {
      "191": {
        verification_status: "verified",
        citations: [
          {
            source_id: "iqbal_al_amal",
            narrator: "بشر وبشير",
            narrator_specificity: "specific",
            section: "ذي الحجة",
            volume_page: "ج1 ص340",
            note: ""
          }
        ]
      }
    };

    const e2eOriginFetch = async input => {
      const urlStr = typeof input === "string" ? input : input.url;
      if (e2eOffline) throw new Error("Network offline");
      if (urlStr.includes("timing_windows.json")) {
        return new Response("Not Found", { status: 404 });
      }
      if (urlStr.endsWith("/data/mafatih_home_index.json") || urlStr.endsWith("./data/mafatih_home_index.json")) {
        return new Response(JSON.stringify(homeIndexRows), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/mafatih_index.json") || urlStr.endsWith("./data/mafatih_index.json")) {
        return new Response(JSON.stringify(fullIndexRows), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/sources_catalog.json") || urlStr.endsWith("./data/sources_catalog.json")) {
        return new Response(JSON.stringify(sourcesRows), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/details/chunk_3.json") || urlStr.endsWith("./data/details/chunk_3.json")) {
        return new Response(JSON.stringify(detailChunk3), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      if (urlStr.endsWith("/data/citations/chunk_3.json") || urlStr.endsWith("./data/citations/chunk_3.json")) {
        return new Response(JSON.stringify(citationChunk3), {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" }
        });
      }
      return new Response("ok", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
    };

    const runSwLifecycle = async (sandbox, eventName) => {
      const handlers = sandbox.listeners.get(eventName) || [];
      if (handlers.length > 0) {
        let p = Promise.resolve();
        handlers[0]({ waitUntil(pr) { p = Promise.resolve(pr); } });
        await p;
      }
    };

    const dispatchSwFetch = async (sandbox, url, cacheMode = "default") => {
      const handlers = sandbox.listeners.get("fetch") || [];
      let responsePromise = null;
      const waitPromises = [];
      handlers[0]({
        request: {
          url,
          method: "GET",
          mode: "cors",
          cache: cacheMode,
          headers: new Headers()
        },
        respondWith(p) {
          responsePromise = Promise.resolve(p);
        },
        waitUntil(p) {
          waitPromises.push(Promise.resolve(p));
        }
      });
      const res = await responsePromise;
      await Promise.all(waitPromises);
      return res;
    };

    const e2eSandbox = loadSwSandbox(swSrc, {
      origin: ORIGIN,
      fetchImpl: e2eOriginFetch
    });
    // Step 1: Install SW (precaches CORE_ASSETS only — no mafatih_index.json, no timing_windows.json)
    await runSwLifecycle(e2eSandbox, "install");
    await runSwLifecycle(e2eSandbox, "activate");

    // Step 2: Run real downloadOfflineLibraryPack() through the controlled SW fetch handler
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
              const swRes = await dispatchSwFetch(e2eSandbox, absUrl, opts?.cache || "default");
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

    // Verify mafatih_index.json was cached in DETAIL_CACHE_NAME and NOT in release CACHE_NAME
    const e2eDetailCache = await e2eSandbox.store.caches.open(DETAIL_CACHE_NAME);
    const e2eReleaseCache = await e2eSandbox.store.caches.open(cacheName);
    assert(
      Boolean(await e2eDetailCache.match(`${ORIGIN}/data/mafatih_index.json`)) &&
      !(await e2eReleaseCache.match(`${ORIGIN}/data/mafatih_index.json`)),
      "downloadOfflineLibraryPack() through SW must cache data/mafatih_index.json in DETAIL_CACHE_NAME"
    );

    // Step 3: Go offline immediately — synthesize non-home-indexed timed deed 191
    e2eOffline = true;
    const preUpgrade191Res = await dispatchSwFetch(e2eSandbox, `${ORIGIN}/data/deeds/191.json`);
    assert(
      preUpgrade191Res.status === 200 && preUpgrade191Res.headers.get("x-amli-synthesized") === "1",
      `Pre-upgrade offline /data/deeds/191.json must return 200 synthesized (got ${preUpgrade191Res.status})`
    );
    const preUpgrade191 = await preUpgrade191Res.json();
    assert(
      preUpgrade191.id === 191 &&
      preUpgrade191.title === "دعاء غير موجود في الرئيسية" &&
      preUpgrade191.subtemporal === "أعمال عشر ذي الحجة" &&
      preUpgrade191.execution_window?.label_ar === "سنوي • عشر ذي الحجة" &&
      preUpgrade191.citations?.[0]?.primary_book === "إقبال الأعمال",
      `Pre-upgrade offline deed 191 missing expected metadata: ${JSON.stringify(preUpgrade191)}`
    );

    // Step 4: Simulate SW release upgrade (install new CACHE_NAME with CORE_ASSETS only, activate deletes old CACHE_NAME)
    e2eOffline = false;
    const nextCacheName = `amli-v${cacheVer + 1}`;
    const e2eUpgradedSwSrc = swSrc.replace(`const CACHE_NAME = '${cacheName}';`, `const CACHE_NAME = '${nextCacheName}';`);
    const e2eUpgradedSandbox = loadSwSandbox(e2eUpgradedSwSrc, {
      origin: ORIGIN,
      store: e2eSandbox.store,
      fetchImpl: e2eOriginFetch
    });
    await runSwLifecycle(e2eUpgradedSandbox, "install");
    await runSwLifecycle(e2eUpgradedSandbox, "activate");
    const postUpgradeKeys = await e2eSandbox.store.caches.keys();
    assert(
      !postUpgradeKeys.includes(cacheName) && postUpgradeKeys.includes(nextCacheName) && postUpgradeKeys.includes(DETAIL_CACHE_NAME),
      `Upgraded SW must delete ${cacheName} and preserve ${nextCacheName} + ${DETAIL_CACHE_NAME} (got ${postUpgradeKeys.join(", ")})`
    );

    // Still offline after upgrade: non-home-indexed deed 191 must still synthesize cleanly from DETAIL_CACHE_NAME
    e2eOffline = true;
    const postUpgrade191Res = await dispatchSwFetch(e2eUpgradedSandbox, `${ORIGIN}/data/deeds/191.json`);
    assert(
      postUpgrade191Res.status === 200 && postUpgrade191Res.headers.get("x-amli-synthesized") === "1",
      `Post-upgrade offline /data/deeds/191.json must still synthesize HTTP 200 (got ${postUpgrade191Res.status})`
    );
    const postUpgrade191 = await postUpgrade191Res.json();
    assert(
      postUpgrade191.id === 191 &&
      postUpgrade191.subtemporal === "أعمال عشر ذي الحجة" &&
      postUpgrade191.execution_window?.label_ar === "سنوي • عشر ذي الحجة" &&
      postUpgrade191.citations?.[0]?.primary_book === "إقبال الأعمال",
      `Post-upgrade offline deed 191 missing expected metadata: ${JSON.stringify(postUpgrade191)}`
    );

    // Step 5: Home-index fallback when data/mafatih_index.json is absent from both DETAIL_CACHE_NAME and CACHE_NAME
    await e2eDetailCache.delete(`${ORIGIN}/data/mafatih_index.json`);
    const fallbackSandbox = loadSwSandbox(e2eUpgradedSwSrc, {
      origin: ORIGIN,
      store: e2eSandbox.store,
      fetchImpl: e2eOriginFetch
    });
    const fallback190Res = await dispatchSwFetch(fallbackSandbox, `${ORIGIN}/data/deeds/190.json`);
    assert(
      fallback190Res.status === 200 && fallback190Res.headers.get("x-amli-synthesized") === "1",
      `Home-indexed /data/deeds/190.json must fall back to mafatih_home_index.json and return 200 (got ${fallback190Res.status})`
    );
    const fallback190 = await fallback190Res.json();
    assert(
      fallback190.id === 190 &&
      fallback190.title === "دعاء يوم عرفة" &&
      fallback190.subtemporal === "يوم عرفة • التاسع من ذي الحجة" &&
      fallback190.execution_window?.label_ar === "سنوي • يوم عرفة من الزوال حتى الغروب",
      `Home-index fallback deed 190 missing expected metadata: ${JSON.stringify(fallback190)}`
    );
    const fallback191Res = await dispatchSwFetch(fallbackSandbox, `${ORIGIN}/data/deeds/191.json`);
    assert(
      fallback191Res.status === 503,
      `Non-home-indexed /data/deeds/191.json without mafatih_index.json must return 503 (got ${fallback191Res.status})`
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
