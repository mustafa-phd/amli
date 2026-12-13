import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { installMockLocalStorage } from "./helpers/test_env.js";
import { state, dayMatchCache } from "../js/state.js";
import {
  resetIdbStateForTests,
  openLibraryDb,
  readCatalogFromIdb,
  writeCatalogToIdb,
  readDetailFromIdb,
  writeDetailToIdb,
  writeChunkToIdb,
  readCachedDetailKeysFromIdb,
  loadCatalogInBackground,
  loadFiredAlerts,
  saveFiredAlerts,
  showPrayerNotification,
  checkStationNotifications,
  getRequiredDetailBuckets,
  loadDetailChunk,
  getCachedDetailBuckets,
  shouldWarmOfflineChunks,
  downloadOfflineLibraryPack,
  scheduleIdleChunkWarming,
} from "../js/main.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const STYLES_CSS = fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
const MAIN_JS = fs.readFileSync(path.join(ROOT, "js", "main.js"), "utf8");
const READER_JS = fs.readFileSync(path.join(ROOT, "js", "reader.js"), "utf8");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `Invalid PNG signature: ${filePath}`);
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", `Missing IHDR chunk: ${filePath}`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20)
  };
}

function extractFunctionSource(source, name) {
  let start = source.indexOf(`async function ${name}(`);
  if (start === -1) start = source.indexOf(`function ${name}(`);
  assert.ok(start !== -1, `Could not find function ${name}`);
  let parenIdx = source.indexOf("(", start);
  let parenDepth = 0;
  for (; parenIdx < source.length; parenIdx++) {
    if (source[parenIdx] === "(") parenDepth++;
    else if (source[parenIdx] === ")") {
      parenDepth--;
      if (parenDepth === 0) break;
    }
  }
  let idx = source.indexOf("{", parenIdx);
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === "{") depth++;
    else if (source[idx] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, idx + 1);
    }
  }
  throw new Error(`Unbalanced braces for function ${name}`);
}

test("manifest.json declares valid 192x192, 512x512, and maskable PNG icons that exist on disk", () => {
  assert.ok(Array.isArray(MANIFEST.icons), "manifest.json must declare an icons array");
  assert.ok(MANIFEST.icons.length >= 3, "manifest.json must declare at least 3 icon entries");

  const has192 = MANIFEST.icons.some(ic => ic.sizes === "192x192" && ic.type === "image/png");
  const has512 = MANIFEST.icons.some(ic => ic.sizes === "512x512" && ic.type === "image/png");
  const hasMaskable = MANIFEST.icons.some(ic => ic.sizes === "512x512" && String(ic.purpose || "").includes("maskable"));
  assert.ok(has192, "manifest.json must include a 192x192 PNG icon");
  assert.ok(has512, "manifest.json must include a 512x512 PNG icon");
  assert.ok(hasMaskable, "manifest.json must include a maskable 512x512 PNG icon");

  for (const ic of MANIFEST.icons) {
    const rel = ic.src.replace(/^\.\//, "");
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Manifest icon missing on disk: ${ic.src}`);
    const [w, h] = ic.sizes.split("x").map(Number);
    const dims = readPngDimensions(abs);
    assert.equal(dims.width, w, `Expected ${ic.src} width ${w}, got ${dims.width}`);
    assert.equal(dims.height, h, `Expected ${ic.src} height ${h}, got ${dims.height}`);
  }
});

function readWoff2Signature(filePath) {
  const buf = fs.readFileSync(filePath);
  return buf.subarray(0, 4).toString("ascii");
}

test("self-hosted Noto Kufi Arabic WOFF2 fonts exist on disk with valid headers and zero external Google Fonts links", () => {
  const arabicFont = path.join(ROOT, "fonts", "noto-kufi-arabic-arabic.woff2");
  const latinFont = path.join(ROOT, "fonts", "noto-kufi-arabic-latin.woff2");
  assert.ok(fs.existsSync(arabicFont), "Missing fonts/noto-kufi-arabic-arabic.woff2");
  assert.ok(fs.existsSync(latinFont), "Missing fonts/noto-kufi-arabic-latin.woff2");
  assert.equal(readWoff2Signature(arabicFont), "wOF2", "Arabic font must be a valid WOFF2 file");
  assert.equal(readWoff2Signature(latinFont), "wOF2", "Latin font must be a valid WOFF2 file");

  assert.doesNotMatch(INDEX_HTML, /fonts\.googleapis\.com/, "index.html must not reference fonts.googleapis.com");
  assert.doesNotMatch(INDEX_HTML, /fonts\.gstatic\.com/, "index.html must not reference fonts.gstatic.com");
  assert.doesNotMatch(STYLES_CSS, /fonts\.googleapis\.com/, "styles.css must not reference fonts.googleapis.com");
  assert.doesNotMatch(STYLES_CSS, /fonts\.gstatic\.com/, "styles.css must not reference fonts.gstatic.com");
  assert.match(STYLES_CSS, /@font-face\{[^}]*font-family:"Noto Kufi Arabic"[^}]*noto-kufi-arabic-arabic\.woff2/);
  assert.match(STYLES_CSS, /@font-face\{[^}]*font-family:"Noto Kufi Arabic"[^}]*noto-kufi-arabic-latin\.woff2/);
  assert.match(STYLES_CSS, /font-display:swap/);
});

test("sw.js bumps CACHE_NAME to v25+, precaches icons, self-hosted fonts, and mafatih_index.json, and has offline fallbacks", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 25, `Expected CACHE_NAME >= v25, got v${m[1]}`);

  assert.match(SW_JS, /['"]\.\/adhan\.umd\.min\.js['"]/);
  assert.match(SW_JS, /['"]\.\/icons\/icon-192\.png['"]/);
  assert.match(SW_JS, /['"]\.\/icons\/icon-512\.png['"]/);
  assert.match(SW_JS, /['"]\.\/icons\/icon-512-maskable\.png['"]/);
  assert.match(SW_JS, /['"]\.\/fonts\/noto-kufi-arabic-arabic\.woff2['"]/);
  assert.match(SW_JS, /['"]\.\/fonts\/noto-kufi-arabic-latin\.woff2['"]/);
  assert.match(SW_JS, /['"]\.\/data\/mafatih_index\.json['"]/);
  assert.doesNotMatch(SW_JS, /fonts\.googleapis\.com/);
  assert.doesNotMatch(SW_JS, /fonts\.gstatic\.com/);
  assert.match(SW_JS, /url\.origin !== self\.location\.origin/);
  assert.match(SW_JS, /e\.request\.mode === ['"]navigate['"]/);
  assert.match(SW_JS, /status:\s*503/);
});

test("index.html renders worship times and calendar immediately in init(), registers sw.js unconditionally, and provides Arabic notification feedback", () => {
  assert.match(INDEX_HTML, /<link rel="icon" type="image\/png" sizes="192x192" href="icons\/icon-192\.png">/);
  assert.match(MAIN_JS, /navigator\.serviceWorker\.register\("sw\.js"\)/);

  const initSrc = extractFunctionSource(MAIN_JS, "init");
  const idxWorship = initSrc.indexOf("renderWorshipTimes()");
  const idxCal = initSrc.indexOf("renderCalendar()");
  const idxBg = initSrc.indexOf("loadCatalogInBackground()");
  assert.ok(idxWorship !== -1 && idxCal !== -1 && idxBg !== -1, "init() must call renderWorshipTimes, renderCalendar, and loadCatalogInBackground");
  assert.ok(idxWorship < idxBg, "renderWorshipTimes() must run before loadCatalogInBackground()");
  assert.ok(idxCal < idxBg, "renderCalendar() must run before loadCatalogInBackground()");
  assert.match(initSrc, /visibilitychange/);

  assert.match(MAIN_JS, /أثناء بقاء التطبيق مفتوحاً/);
  assert.match(MAIN_JS, /Notification\.permission === "denied"/);
});

test("IndexedDB helpers degrade cleanly when storage is unavailable and support stale-while-revalidate hydration", async () => {
  const prevIdb = globalThis.indexedDB;
  const prevFetch = globalThis.fetch;
  const prevDoc = globalThis.document;
  try {
    // 1. Graceful degradation when indexedDB is unavailable or throws (e.g. strict private browsing)
    resetIdbStateForTests();
    globalThis.indexedDB = {
      open() {
        throw new Error("SecurityError: IndexedDB disabled");
      }
    };
    assert.equal(await openLibraryDb(), null);
    assert.equal(await readCatalogFromIdb(), null);
    assert.equal(await writeCatalogToIdb({ data: [{ id: 1 }] }), false);
    assert.equal(await readDetailFromIdb(1), null);
    assert.equal(await writeDetailToIdb(1, { arabic: "نص" }), false);

    // 2. Successful read/write + conditional stale-while-revalidate with mock IndexedDB
    resetIdbStateForTests();
    const stores = { catalog: new Map(), details: new Map() };
    let catalogPutCount = 0;
    function makeMockIdb() {
      const db = {
        objectStoreNames: {
          contains: name => Boolean(stores[name])
        },
        createObjectStore: name => {
          if (!stores[name]) stores[name] = new Map();
        },
        transaction: storeName => {
          const tx = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: () => ({
              get: key => {
                const req = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  req.result = stores[storeName].get(key);
                  if (req.onsuccess) req.onsuccess();
                });
                return req;
              },
              put: (val, key) => {
                if (storeName === "catalog") catalogPutCount++;
                stores[storeName].set(key, val);
                queueMicrotask(() => {
                  if (tx.oncomplete) tx.oncomplete();
                });
              }
            })
          };
          return tx;
        }
      };
      return {
        open: () => {
          const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
          queueMicrotask(() => {
            if (req.onupgradeneeded) req.onupgradeneeded();
            if (req.onsuccess) req.onsuccess();
          });
          return req;
        }
      };
    }

    let indexNetworkCalls = 0;
    let scheduleNetworkCalls = 0;
    let manifestCalls = 0;
    let lastIndexFetchOpts = null;
    let nextManifest = {
      version: 1,
      files: {
        "mafatih_index.json": "hash-idx-v1",
        "calendar_schedule.json": "hash-cal-v1"
      }
    };
    let nextIndexData = [{ id: 1, title: "قديم" }];
    let nextScheduleData = { "1-1": [1] };

    globalThis.indexedDB = makeMockIdb();
    globalThis.document = {
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.fetch = async (url, opts) => {
      const u = String(url);
      if (u.includes("catalog_manifest.json")) {
        manifestCalls++;
        if (!nextManifest) throw new TypeError("Offline");
        return { ok: true, json: async () => nextManifest };
      }
      if (u.includes("mafatih_index.json")) {
        indexNetworkCalls++;
        lastIndexFetchOpts = opts || null;
        return {
          ok: true,
          status: 200,
          headers: { get: (k) => (k.toLowerCase() === "etag" ? '"v2"' : null) },
          json: async () => nextIndexData,
        };
      }
      if (u.includes("calendar_schedule.json")) {
        scheduleNetworkCalls++;
        return {
          ok: true,
          status: 200,
          headers: { get: (k) => (k.toLowerCase() === "etag" ? '"s1"' : null) },
          json: async () => nextScheduleData,
        };
      }
      return { ok: false, status: 404, headers: { get: () => null } };
    };

    Object.assign(state, {
      data: [],
      dataLoaded: false,
      dataPromise: null,
      dataError: null,
      dataMode: "static",
      dataSource: null,
      catalogManifest: null,
      manifestHashes: {},
      activeTab: "times",
      dirtyTabs: { calendar: false, other: false, library: false }
    });
    dayMatchCache.clear();

    // Seed IndexedDB with v1 catalog + manifest hashes
    const wrote = await writeCatalogToIdb({
      data: [{ id: 1, title: "قديم" }],
      calendarSchedule: { "1-1": [1] },
      timingWindows: null,
      sourcesCatalog: [],
      citationsById: null,
      dataMode: "static",
      etag: '"v1"',
      lastModified: "Wed, 01 Jan 2025 00:00:00 GMT",
      scheduleEtag: '"s1"',
      manifestHashes: {
        "mafatih_index.json": "hash-idx-v1",
        "calendar_schedule.json": "hash-cal-v1"
      }
    });
    assert.equal(wrote, true);
    assert.equal(catalogPutCount, 1);

    // 2a. Repeat visit when manifest hashes match: hydrates from IDB, 0 full JSON fetches, 0 IDB puts
    const hydratedMatch = await loadCatalogInBackground();
    assert.equal(state.dataSource, "idb", "Should hydrate immediately from IndexedDB");
    assert.equal(state.dataMode, "static", "Should restore cached dataMode");
    assert.equal(hydratedMatch.length, 1);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(manifestCalls, 1, "Repeat visit should check catalog_manifest.json");
    assert.equal(indexNetworkCalls, 0, "Matching manifest hash must issue 0 mafatih_index.json fetches");
    assert.equal(scheduleNetworkCalls, 0, "Matching manifest hash must issue 0 calendar_schedule.json fetches");
    assert.equal(catalogPutCount, 1, "Matching manifest hash must perform 0 additional IDBObjectStore.put calls");

    // 2b. Repeat visit offline (manifest fetch returns null): continues cleanly from IDB with 0 writes
    state.dataLoaded = false;
    state.dataPromise = null;
    nextManifest = null;
    await loadCatalogInBackground();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(manifestCalls, 2);
    assert.equal(indexNetworkCalls, 0, "Offline fallback must not fetch mafatih_index.json");
    assert.equal(scheduleNetworkCalls, 0, "Offline fallback must not fetch calendar_schedule.json");
    assert.equal(catalogPutCount, 1, "Offline fallback must perform 0 additional IDBObjectStore.put calls");

    // 2c. Repeat visit when ONLY mafatih_index.json hash changes: fetches only index with forceRefresh and updates IDB
    state.dataLoaded = false;
    state.dataPromise = null;
    nextManifest = {
      version: 1,
      files: {
        "mafatih_index.json": "hash-idx-v2",
        "calendar_schedule.json": "hash-cal-v1"
      }
    };
    nextIndexData = [{ id: 1, title: "محدّث" }, { id: 2, title: "جديد" }];
    await loadCatalogInBackground();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(indexNetworkCalls, 1, "Changed index hash must fetch mafatih_index.json");
    assert.equal(lastIndexFetchOpts?.cache, "reload", "Targeted refresh must pass cache: reload to bypass SW cache");
    assert.equal(scheduleNetworkCalls, 0, "Unchanged calendar_schedule.json hash must not re-fetch schedule");
    assert.equal(state.data.length, 2, "Fresh catalog should update state when manifest hash changes");
    assert.equal(catalogPutCount, 2, "Changed catalog should persist back to IndexedDB");

    const refreshedInIdb = await readCatalogFromIdb();
    assert.equal(refreshedInIdb.data.length, 2, "Refreshed catalog should be persisted back to IndexedDB");
    assert.equal(refreshedInIdb.manifestHashes["mafatih_index.json"], "hash-idx-v2", "Refreshed catalog should persist updated manifest hash");
    assert.equal(refreshedInIdb.manifestHashes["calendar_schedule.json"], "hash-cal-v1", "Unchanged schedule hash should be preserved");

    // Detail read/write round-trip
    assert.equal(await writeDetailToIdb(42, { arabic: "اللهم صل على محمد" }), true);
    const cachedDetail = await readDetailFromIdb(42);
    assert.deepEqual(cachedDetail, { arabic: "اللهم صل على محمد" });
  } finally {
    resetIdbStateForTests();
    globalThis.indexedDB = prevIdb;
    globalThis.fetch = prevFetch;
    globalThis.document = prevDoc;
  }
});

test("checkStationNotifications persists fired alerts in localStorage, triggers within 5-minute catch-up window, and prefers SW showNotification()", async () => {
  const localStorage = installMockLocalStorage();
  const swNotifs = [];
  const fallbackNotifs = [];

  class FakeNotification {
    static permission = "granted";
    constructor(title, opts) {
      fallbackNotifs.push({ title, opts });
    }
  }

  const prevNotif = globalThis.Notification;
  const prevWindow = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  let swRegGetter = async () => ({
    active: {},
    showNotification: async (title, opts) => { swNotifs.push({ title, opts }); }
  });

  globalThis.Notification = FakeNotification;
  globalThis.window = { Notification: FakeNotification };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      serviceWorker: {
        getRegistration: () => swRegGetter()
      }
    }
  });

  try {
    // Seed a stale yesterday entry and verify loadFiredAlerts prunes it
    const now = new Date(2026, 5, 15, 12, 3, 0); // 12:03:00
    const todayKey = now.toDateString();
    localStorage.setItem("mafatih_fired_alerts_v1", JSON.stringify({
      "Sun Jun 14 2026-fajr": true,
      [`${todayKey}-fajr`]: true
    }));

    state.firedToday = loadFiredAlerts(todayKey);
    assert.equal(state.firedToday["Sun Jun 14 2026-fajr"], undefined, "Stale day key should be pruned");
    assert.equal(state.firedToday[`${todayKey}-fajr`], true, "Today key should be restored");

    const stations = [
      { id: "fajr", name: "الفجر", time: new Date(2026, 5, 15, 12, 2, 0) },    // already fired
      { id: "dhuhr", name: "الظهر", time: new Date(2026, 5, 15, 12, 0, 0) },   // 3 min ago (within 5m catch-up)
      { id: "old", name: "قديم", time: new Date(2026, 5, 15, 11, 55, 0) },     // 8 min ago (outside 5m window)
      { id: "asr", name: "العصر", time: new Date(2026, 5, 15, 12, 5, 0) }      // 2 min in future
    ];

    checkStationNotifications(now, stations);
    await new Promise(r => setTimeout(r, 10));

    assert.equal(swNotifs.length, 1, "Only dhuhr (3 min ago) should fire via SW showNotification");
    assert.equal(fallbackNotifs.length, 0, "Fallback Notification constructor should not be used when SW is active");
    assert.match(swNotifs[0].title, /الظهر/);
    assert.equal(swNotifs[0].opts.tag, `${todayKey}-dhuhr`);

    const persisted = JSON.parse(localStorage.getItem("mafatih_fired_alerts_v1"));
    assert.equal(persisted[`${todayKey}-dhuhr`], true, "Fired key must be persisted in localStorage");

    // Simulate reload: restore from localStorage and run checkStationNotifications again
    state.firedToday = loadFiredAlerts(todayKey);
    checkStationNotifications(now, stations);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(swNotifs.length, 1, "Reloading within the 5-minute window must not fire a duplicate notification");

    // Verify fallback to new Notification() when SW registration is unavailable
    swRegGetter = async () => undefined;
    const later = new Date(2026, 5, 15, 12, 6, 0); // 1 min after asr
    checkStationNotifications(later, stations);
    await new Promise(r => setTimeout(r, 10));
    assert.equal(fallbackNotifs.length, 1, "Should fall back to new Notification() when SW registration is absent");
    assert.match(fallbackNotifs[0].title, /العصر/);
  } finally {
    globalThis.Notification = prevNotif;
    globalThis.window = prevWindow;
    if (prevNavDesc) Object.defineProperty(globalThis, "navigator", prevNavDesc);
  }
});

test("index.html loads adhan.umd.min.js externally without inline duplication or dangling sourceMappingURL and sw.js precaches it", () => {
  const adhanPath = path.join(ROOT, "adhan.umd.min.js");
  assert.ok(fs.existsSync(adhanPath), "Missing standalone adhan.umd.min.js");
  const adhanSrc = fs.readFileSync(adhanPath, "utf8");

  assert.doesNotMatch(adhanSrc, /sourceMappingURL/, "adhan.umd.min.js must not contain a dangling sourceMappingURL comment");
  assert.doesNotMatch(INDEX_HTML, /sourceMappingURL/, "index.html must not contain a dangling sourceMappingURL comment");
  assert.doesNotMatch(INDEX_HTML, /globalThis\?globalThis:t\|\|self\)\.adhan=/, "index.html must not embed an inline copy of Adhan");

  const extTagMatch = INDEX_HTML.match(/<script\s+src="\.\/adhan\.umd\.min\.js"><\/script>/);
  assert.ok(extTagMatch, "index.html must include a synchronous <script src=\"./adhan.umd.min.js\"></script> tag");

  const appModuleMatch = INDEX_HTML.match(/<script\s+type="module"\s+src="\.\/assets\/main\.[0-9a-f]{8}\.js"><\/script>/);
  assert.ok(appModuleMatch, "Could not locate hashed main ES module script tag in index.html");
  assert.ok(extTagMatch.index < appModuleMatch.index, "External adhan.umd.min.js script must precede the main ES module script");

  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 35, "sw.js must bump CACHE_NAME to v35+");
  assert.match(SW_JS, /['"]\.\/adhan\.umd\.min\.js['"]/, "sw.js must precache ./adhan.umd.min.js");
});

test("writeChunkToIdb stores all items in one transaction and degrades cleanly when IndexedDB is unavailable", async () => {
  const prevIdb = globalThis.indexedDB;
  try {
    // Degraded mode (e.g. private browsing where IndexedDB throws)
    resetIdbStateForTests();
    globalThis.indexedDB = {
      open() {
        throw new Error("SecurityError: IndexedDB disabled");
      }
    };
    assert.equal(await writeChunkToIdb({ "1": { arabic_text: "بسم الله" } }), false);
    assert.equal(await writeChunkToIdb(null), false);
    assert.equal(await writeChunkToIdb({}), false);

    // Single-transaction bulk write verification
    resetIdbStateForTests();
    const stores = { catalog: new Map(), details: new Map() };
    let readwriteTxCount = 0;
    let putCount = 0;
    globalThis.indexedDB = {
      open: () => {
        const db = {
          objectStoreNames: { contains: name => Boolean(stores[name]) },
          createObjectStore: name => { if (!stores[name]) stores[name] = new Map(); },
          transaction: (storeName, mode) => {
            if (storeName === "details" && mode === "readwrite") readwriteTxCount++;
            let scheduled = false;
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: () => ({
                get: key => {
                  const req = { result: undefined, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    req.result = stores[storeName].get(key);
                    if (req.onsuccess) req.onsuccess();
                  });
                  return req;
                },
                getAllKeys: () => {
                  const req = { result: undefined, onsuccess: null, onerror: null };
                  queueMicrotask(() => {
                    req.result = Array.from(stores[storeName].keys());
                    if (req.onsuccess) req.onsuccess();
                  });
                  return req;
                },
                put: (val, key) => {
                  putCount++;
                  stores[storeName].set(key, val);
                  if (!scheduled) {
                    scheduled = true;
                    queueMicrotask(() => {
                      if (tx.oncomplete) tx.oncomplete();
                    });
                  }
                }
              })
            };
            return tx;
          }
        };
        const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
        queueMicrotask(() => {
          if (req.onupgradeneeded) req.onupgradeneeded();
          if (req.onsuccess) req.onsuccess();
        });
        return req;
      }
    };

    const chunkObj = {
      "50": { arabic_text: "دعاء 50" },
      "51": { arabic_text: "دعاء 51" },
      "99": { arabic_text: "دعاء 99" }
    };
    const ok = await writeChunkToIdb(chunkObj);
    assert.equal(ok, true, "writeChunkToIdb should return true on success");
    assert.equal(readwriteTxCount, 1, "writeChunkToIdb must store all items of a chunk in a single readwrite transaction");
    assert.equal(putCount, 3, "writeChunkToIdb must put all 3 chunk items");
    assert.deepEqual(await readDetailFromIdb(50), { arabic_text: "دعاء 50" });
    assert.deepEqual(await readDetailFromIdb(99), { arabic_text: "دعاء 99" });
    const keys = await readCachedDetailKeysFromIdb();
    assert.deepEqual(keys.sort(), ["50", "51", "99"]);
  } finally {
    resetIdbStateForTests();
    globalThis.indexedDB = prevIdb;
  }
});

test("getRequiredDetailBuckets, saveData idle warming skip, and downloadOfflineLibraryPack concurrency & resume", async () => {
  const prevIdb = globalThis.indexedDB;
  const prevFetch = globalThis.fetch;
  const prevRic = globalThis.requestIdleCallback;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, "navigator");

  try {
    resetIdbStateForTests();
    globalThis.indexedDB = undefined;

    // 1. Verify getRequiredDetailBuckets on synthetic items and real mafatih_index.json
    const indexItems = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "mafatih_index.json"), "utf8"));
    state.data = indexItems;
    state.offlinePack = { totalBuckets: 0, cachedBuckets: new Set(), downloading: false, warming: false, error: false, probed: false };

    assert.deepEqual(
      getRequiredDetailBuckets([{ id: 120 }, { id: 0 }, { id: 49 }, { id: 50 }, { id: 101 }, { id: -1 }, null]),
      [0, 1, 2],
      "getRequiredDetailBuckets must deduplicate, sort, and ignore invalid IDs"
    );
    const realBuckets = getRequiredDetailBuckets();
    assert.equal(realBuckets.length, 15, "mafatih_index.json should map to 15 detail buckets");
    assert.deepEqual(realBuckets, Array.from({ length: 15 }, (_, i) => i));

    // 2. Verify saveData: true and offline skip idle warming
    let idleCallbacksScheduled = 0;
    let warmFetches = 0;
    state.data = [{ id: 1 }, { id: 55 }];
    state.offlinePack = { totalBuckets: 0, cachedBuckets: new Set(), downloading: false, warming: false, error: false, probed: false };

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true, connection: { saveData: true } }
    });
    globalThis.requestIdleCallback = () => { idleCallbacksScheduled++; return 1; };
    globalThis.fetch = async () => { warmFetches++; return { ok: true, json: async () => ({}) }; };

    assert.equal(shouldWarmOfflineChunks(), false, "saveData: true must disable idle warming");
    assert.equal(scheduleIdleChunkWarming(), false, "scheduleIdleChunkWarming must return false when saveData is true");
    assert.equal(idleCallbacksScheduled, 0);
    assert.equal(warmFetches, 0);

    // Offline also skips
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: false, connection: { saveData: false } }
    });
    assert.equal(shouldWarmOfflineChunks(), false, "navigator.onLine === false must disable idle warming");
    assert.equal(scheduleIdleChunkWarming(), false);

    // Online with saveData: false warms chunks one by one via requestIdleCallback
    const queuedIdleCbs = [];
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true, connection: { saveData: false } }
    });
    globalThis.requestIdleCallback = cb => { queuedIdleCbs.push(cb); return queuedIdleCbs.length; };
    assert.equal(shouldWarmOfflineChunks(), true);
    assert.equal(scheduleIdleChunkWarming(), true);
    await new Promise(r => setTimeout(r, 15));
    assert.equal(queuedIdleCbs.length, 1, "Idle warming should schedule one chunk at a time");
    queuedIdleCbs.shift()({ didTimeout: false, timeRemaining: () => 20 });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(warmFetches, 1, "First idle turn should warm exactly one chunk");
    assert.equal(queuedIdleCbs.length, 1, "Second chunk should be scheduled after first completes");
    queuedIdleCbs.shift()({ didTimeout: false, timeRemaining: () => 20 });
    await new Promise(r => setTimeout(r, 15));
    assert.equal(warmFetches, 2, "Second idle turn should warm the remaining chunk");
    assert.equal(state.offlinePack.warming, false);

    // 3. Verify downloadOfflineLibraryPack concurrency limit (3) and resume after mid-download failure
    resetIdbStateForTests();
    let inflight = 0;
    let maxInflight = 0;
    let failBucket3 = true;
    const fetchedBuckets = [];
    const progressEvents = [];

    state.data = [{ id: 1 }, { id: 51 }, { id: 101 }, { id: 151 }, { id: 201 }, { id: 251 }];
    state.offlinePack = { totalBuckets: 0, cachedBuckets: new Set(), downloading: false, warming: false, error: false, probed: false };

    globalThis.fetch = async url => {
      const m = url.match(/chunk_(\d+)\.json$/);
      const b = Number(m[1]);
      fetchedBuckets.push(b);
      inflight++;
      if (inflight > maxInflight) maxInflight = inflight;
      await new Promise(r => setTimeout(r, 12));
      inflight--;
      if (b === 3 && failBucket3) {
        return { ok: false, status: 503 };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ [String(b * 50 + 1)]: { arabic_text: `نص ${b}` } })
      };
    };

    const firstAttempt = await downloadOfflineLibraryPack({
      onProgress: p => progressEvents.push(p)
    });
    assert.ok(maxInflight <= 3, `Concurrency must not exceed 3, got ${maxInflight}`);
    assert.equal(firstAttempt.complete, false);
    assert.deepEqual(Array.from(firstAttempt.failed), [3]);
    assert.equal(firstAttempt.completed, 5, "Completed chunks must stay cached when one chunk fails");
    assert.ok(progressEvents.length >= 6, "onProgress must fire during download");

    // Resume after network recovers: should only fetch bucket 3
    fetchedBuckets.length = 0;
    failBucket3 = false;
    const resumeAttempt = await downloadOfflineLibraryPack();
    assert.equal(resumeAttempt.complete, true);
    assert.deepEqual(fetchedBuckets, [3], "Resume must only fetch missing bucket 3");
    assert.equal(resumeAttempt.completed, 6);

    // Verify UI markup & reader offline hint exist
    assert.match(INDEX_HTML, /id="offlineLibraryCard"/);
    assert.match(INDEX_HTML, /id="offlinePackDownloadBtn"/);
    assert.match(INDEX_HTML, /id="offlinePackReadyBadge"/);
    assert.match(INDEX_HTML, /id="offlinePackProgressBar"/);
    assert.match(READER_JS, /حزمة القراءة دون إنترنت/);
  } finally {
    resetIdbStateForTests();
    globalThis.indexedDB = prevIdb;
    globalThis.fetch = prevFetch;
    globalThis.requestIdleCallback = prevRic;
    if (prevNavDesc) Object.defineProperty(globalThis, "navigator", prevNavDesc);
  }
});

