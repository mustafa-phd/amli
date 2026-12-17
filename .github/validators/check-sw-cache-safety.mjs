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
import vm from "node:vm";
import { runCli, readText, createAssert } from "./lib/load-data.mjs";

const ORIGIN = "https://amli.mustafa-phd.workers.dev";

function createMockCacheStore() {
  const buckets = new Map();

  function getBucket(name) {
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name);
  }

  function normalizeKey(reqOrUrl) {
    const raw = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
    return new URL(raw, `${ORIGIN}/sw.js`).href;
  }

  function makeCache(name) {
    const map = getBucket(name);
    return {
      async put(reqOrUrl, response) {
        map.set(normalizeKey(reqOrUrl), response);
      },
      async match(reqOrUrl, opts = {}) {
        const key = normalizeKey(reqOrUrl);
        if (map.has(key)) return map.get(key);
        if (opts && opts.ignoreSearch) {
          const targetPath = new URL(key).pathname;
          for (const [k, v] of map.entries()) {
            if (new URL(k).pathname === targetPath) return v;
          }
        }
        return undefined;
      },
      async delete(reqOrUrl) {
        return map.delete(normalizeKey(reqOrUrl));
      }
    };
  }

  return {
    buckets,
    caches: {
      async open(name) {
        return makeCache(name);
      },
      async keys() {
        return Array.from(buckets.keys());
      },
      async delete(name) {
        return buckets.delete(name);
      }
    }
  };
}

function loadSwSandbox(swSrc, fetchImpl, { clients = [] } = {}) {
  const listeners = new Map();
  const store = createMockCacheStore();
  const selfObj = {
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting() {
      return Promise.resolve();
    },
    clients: {
      claim() {
        return Promise.resolve();
      },
      matchAll() {
        return Promise.resolve(clients);
      }
    },
    registration: {
      showNotification() {
        return Promise.resolve();
      }
    }
  };

  const context = vm.createContext({
    self: selfObj,
    caches: store.caches,
    fetch: fetchImpl,
    Response,
    Headers,
    URL,
    Set,
    Map,
    Promise,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Date,
    Error,
    Math,
    JSON,
    encodeURIComponent,
    console
  });
  vm.runInContext(swSrc, context, { filename: "sw.js" });
  return { listeners, store };
}

export async function validateSwCacheSafety() {
  const { errors, assert } = createAssert();

  const swSrc = readText("sw.js");
  const timesJs = readText("assets/js/pages/times.js");

  const cacheMatch = swSrc.match(/const\s+CACHE_NAME\s*=\s*['"](mafatih-m3-v(\d+))['"]/);
  assert(Boolean(cacheMatch), "sw.js must declare CACHE_NAME = 'mafatih-m3-v<N>'");
  const cacheName = cacheMatch ? cacheMatch[1] : "";
  const cacheVer = cacheMatch ? Number(cacheMatch[2]) : 0;
  const prevVer = Math.max(1, cacheVer - 1);

  // 1a. Behavioral test: UPGRADE install (prior mafatih-m3-v<N-1> cache present) -> precaches all CORE_ASSETS with no-cache for unversioned entries
  const upgradeFetchCalls = [];
  const upgradeSandbox = loadSwSandbox(swSrc, async (input, init = {}) => {
    const urlStr = typeof input === "string" ? input : input.url;
    upgradeFetchCalls.push({ url: urlStr, cache: init.cache || "default" });
    return new Response(`body:${urlStr}`, {
      status: 200,
      headers: { "content-type": "text/javascript; charset=utf-8" }
    });
  });
  await upgradeSandbox.store.caches.open(`mafatih-m3-v${prevVer}`);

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
    "./assets/js/shared-shell.js",
    "./assets/js/core-app.js",
    "./assets/js/state.js",
    "./assets/js/worship-engine.js",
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
    `./assets/js/pages/times.js?v=${cacheVer}`,
    `./assets/css/base.css?v=${cacheVer}`,
    "./assets/fonts/noto-kufi-arabic-core.woff2",
    "./assets/icons/icon-192.png"
  ];
  for (const asset of versionedAndImmutableSamples) {
    assert(
      upgradeByUrl.get(asset) === "default",
      `sw.js precacheAssets must fetch versioned/immutable ${asset} with { cache: 'default' } (got ${upgradeByUrl.get(asset)})`
    );
  }

  // 1b. Behavioral test: FRESH install on /settings (no prior mafatih-m3-v* cache) -> uses force-cache and skips unrelated home/aml assets
  const freshSettingsCalls = [];
  const freshSettingsSandbox = loadSwSandbox(
    swSrc,
    async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      freshSettingsCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    },
    { clients: [{ url: `${ORIGIN}/settings` }] }
  );
  const freshInstallHandlers = freshSettingsSandbox.listeners.get("install") || [];
  if (freshInstallHandlers.length > 0) {
    let p = Promise.resolve();
    freshInstallHandlers[0]({ waitUntil(pr) { p = Promise.resolve(pr); } });
    await p;
  }
  const freshSettingsByUrl = new Map(freshSettingsCalls.map(c => [c.url, c.cache]));
  for (const asset of ["./assets/js/shared-shell.js", "./assets/js/core-app.js", "./assets/js/state.js"]) {
    assert(
      freshSettingsByUrl.get(asset) === "force-cache",
      `sw.js fresh install on /settings must fetch unversioned shared ${asset} with { cache: 'force-cache' } (got ${freshSettingsByUrl.get(asset)})`
    );
  }
  for (const asset of [`./assets/css/base.css?v=${cacheVer}`, "./assets/fonts/noto-kufi-arabic-core.woff2", "./assets/icons/icon-192.png"]) {
    assert(
      freshSettingsByUrl.get(asset) === "default",
      `sw.js fresh install on /settings must fetch versioned/immutable ${asset} with { cache: 'default' } (got ${freshSettingsByUrl.get(asset)})`
    );
  }
  for (const excluded of ["./", "./aml", `./assets/js/pages/times.js?v=${cacheVer}`, "./assets/js/worship-engine.js", "./data/mafatih_home_index.json"]) {
    assert(
      !freshSettingsByUrl.has(excluded),
      `sw.js fresh install on /settings must not precache unrelated home/aml asset ${excluded}`
    );
  }

  // 1c. Behavioral test: FRESH install with no window clients -> falls back to home shell with force-cache
  const freshFallbackCalls = [];
  const freshFallbackSandbox = loadSwSandbox(
    swSrc,
    async (input, init = {}) => {
      const urlStr = typeof input === "string" ? input : input.url;
      freshFallbackCalls.push({ url: urlStr, cache: init.cache || "default" });
      return new Response(`body:${urlStr}`, {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8" }
      });
    },
    { clients: [] }
  );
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
  const fetchSandbox = loadSwSandbox(swSrc, async (input, init = {}) => {
    if (forceOffline) throw new Error("Network offline");
    onlineNetworkHits++;
    const urlStr = typeof input === "string" ? input : input.url;
    fetchInitLog.push({ url: urlStr, cache: init.cache || (typeof input === "object" && input && input.cache) || "default" });
    return new Response(`fresh:${urlStr}`, {
      status: 200,
      headers: { "content-type": "text/javascript; charset=utf-8" }
    });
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

    // 2d. Online: HTML navigation (tracker.html) MUST fetch fresh from network even when stale copy exists in cache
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
      freshNavBody === `fresh:${navHtmlUrl}`,
      `sw.js must serve fresh network HTML on navigation when online (got ${freshNavBody})`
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

  return {
    name: "sw-cache-safety",
    ok: errors.length === 0,
    errors,
    summary: `SW precache no-cache revalidation (${unversionedJsSamples.length} unversioned + ${versionedAndImmutableSamples.length} versioned/immutable), online/offline ignoreSearch isolation, and resilient times.js shared-shell import verified`
  };
}

await runCli(import.meta.url, validateSwCacheSafety);
