import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX_HTML = loadAppSources().combined;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map.entries()),
  };
}

function loadReaderRuntime(initialStorage = {}) {
  const constStart = INDEX_HTML.indexOf('const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";');
  const constEnd = INDEX_HTML.indexOf("const DEFAULT_LOCATION = {");
  assert.ok(constStart !== -1 && constEnd > constStart, "Could not locate reader constants");

  const fnStart = INDEX_HTML.indexOf("function clampReaderFontSize(");
  const fnEnd = INDEX_HTML.indexOf("/* Full-Screen Reader UI Lifecycle */");
  assert.ok(fnStart !== -1 && fnEnd > fnStart, "Could not locate reader preference & collections helpers");

  const storage = createStorage(initialStorage);
  const cssVars = {};
  const attrs = {};
  const fakeRv = {
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
  };
  const state = {
    readerFontSize: 17,
    readerLineHeight: 2.15,
    readerSepia: false,
    readerKeepAwake: true,
    readerAutoScrollSpeed: 28,
    bookmarks: [],
    collections: [],
    activeLibraryCollectionId: "favorites",
    readingProgress: {},
    recentReads: [],
    activeReader: null,
    renderedTabs: { times: true, calendar: false, other: false, library: false, tracker: false },
    dirtyTabs: { calendar: false, other: false, library: false, tracker: false },
  };

  const sandbox = {
    localStorage: storage,
    state,
    document: {
      documentElement: {
        style: {
          setProperty: (k, v) => { cssVars[k] = v; },
        },
      },
    },
    $: (sel) => (sel === "#readerView" ? fakeRv : null),
    $$: () => [],
    setSvgIcon: () => {},
    announceStatus: () => {},
    toast: () => {},
    getItemDesc: () => "",
    renderOtherCategories: () => {},
    renderOtherDeeds: () => {},
    renderDayOccasions: () => {},
    renderLibraryTab: () => {},
    renderLibraryRecent: () => {},
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(constStart, constEnd)}
    ${INDEX_HTML.slice(fnStart, fnEnd)}
    moduleExports = {
      READER_PREFS_KEY,
      COLLECTIONS_KEY,
      READING_PROGRESS_KEY,
      READING_PROGRESS_MIN_CHARS,
      READING_PROGRESS_MAX_ITEMS,
      READING_PROGRESS_DEBOUNCE_MS,
      clampReaderFontSize,
      normalizeReaderLineHeight,
      normalizeReaderAutoScrollSpeed,
      getReaderAutoScrollSpeedIndex,
      READER_KEEP_AWAKE_DEFAULT,
      READER_AUTO_SCROLL_SPEEDS,
      READER_AUTO_SCROLL_SPEED_DEFAULT,
      applyReaderPrefs,
      applyReaderFontSize,
      applyReaderLineHeight,
      applyReaderSepia,
      applyReaderKeepAwake,
      applyReaderAutoScrollSpeed,
      stepReaderAutoScrollSpeed,
      loadReaderPrefs,
      createCollection,
      renameCollection,
      deleteCollection,
      toggleItemInCollection,
      isItemInAnyCollection,
      getItemReadingTextLength,
      pruneReadingProgressMap,
      recordReadingProgress,
      getSavedReadingProgress,
      recordRecentRead,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return { rt: sandbox.moduleExports, storage, cssVars, attrs };
}

test("typography preferences clamp font size 14-30px, normalize line-height, toggle sepia, and persist under mafatih_reader_prefs", () => {
  const { rt, storage, cssVars, attrs } = loadReaderRuntime();
  rt.loadReaderPrefs();
  assert.equal(rt.state.readerFontSize, 17);
  assert.equal(rt.state.readerLineHeight, 2.15);
  assert.equal(rt.state.readerSepia, false);

  assert.equal(rt.applyReaderFontSize(34, true), 30);
  assert.equal(rt.applyReaderFontSize(10, true), 14);
  assert.equal(rt.applyReaderFontSize(22, true), 22);
  assert.equal(rt.applyReaderLineHeight(2.5, true), 2.5);
  assert.equal(rt.applyReaderSepia(true, true), true);

  assert.equal(cssVars["--reader-font-size"], "22px");
  assert.equal(cssVars["--reader-line-height"], "2.5");
  assert.equal(attrs["data-reader-surface"], "sepia");

  const saved = JSON.parse(storage.getItem("mafatih_reader_prefs"));
  assert.deepEqual(saved, { fontSize: 22, lineHeight: 2.5, sepia: true, keepAwake: true, autoScrollSpeed: 28 });

  assert.equal(rt.applyReaderKeepAwake(false, true), false);
  assert.equal(rt.stepReaderAutoScrollSpeed(1), 44);
  assert.equal(rt.stepReaderAutoScrollSpeed(10), 90);
  assert.equal(rt.stepReaderAutoScrollSpeed(-10), 16);
  const savedAfter = JSON.parse(storage.getItem("mafatih_reader_prefs"));
  assert.deepEqual(savedAfter, { fontSize: 22, lineHeight: 2.5, sepia: true, keepAwake: false, autoScrollSpeed: 16 });

  // Reload from storage into fresh runtime
  const reloaded = loadReaderRuntime(storage.dump());
  reloaded.rt.loadReaderPrefs();
  assert.equal(reloaded.rt.state.readerFontSize, 22);
  assert.equal(reloaded.rt.state.readerLineHeight, 2.5);
  assert.equal(reloaded.rt.state.readerSepia, true);
  assert.equal(reloaded.rt.state.readerKeepAwake, false);
  assert.equal(reloaded.rt.state.readerAutoScrollSpeed, 16);
});

test("collections store initializes default المفضلة, migrates legacy bookmarks, and supports create/rename/delete", () => {
  const { rt, storage } = loadReaderRuntime({
    mafatih_bookmarks: JSON.stringify([12, 45]),
  });
  rt.loadReaderPrefs();
  assert.equal(rt.state.collections.length, 1);
  assert.equal(rt.state.collections[0].id, "favorites");
  assert.equal(rt.state.collections[0].name, "المفضلة");
  assert.deepEqual(Array.from(rt.state.collections[0].items), [12, 45]);
  assert.deepEqual(Array.from(rt.state.bookmarks), [12, 45]);

  // Cannot rename or delete default favorites
  assert.equal(rt.renameCollection("favorites", "غير مسموح").ok, false);
  assert.equal(rt.deleteCollection("favorites").ok, false);

  // Create custom collection and add item
  const created = rt.createCollection("أدعية الصباح");
  assert.equal(created.ok, true);
  const colId = created.collection.id;

  // Duplicate name rejected
  assert.equal(rt.createCollection("أدعية الصباح").reason, "duplicate");

  // Toggle item in custom collection
  const added = rt.toggleItemInCollection(colId, 99);
  assert.equal(added.ok, true);
  assert.equal(added.saved, true);
  assert.equal(rt.isItemInAnyCollection(99), true);

  // Rename custom collection
  const renamed = rt.renameCollection(colId, "أذكار الصباح");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.collection.name, "أذكار الصباح");

  // Verify persistence in mafatih_collections
  const persisted = JSON.parse(storage.getItem("mafatih_collections"));
  assert.equal(persisted.length, 2);
  assert.equal(persisted[1].name, "أذكار الصباح");
  assert.deepEqual(persisted[1].items, [99]);

  // Delete custom collection
  const del = rt.deleteCollection(colId);
  assert.equal(del.ok, true);
  assert.equal(rt.state.collections.length, 1);
});

test("reading progress records only for >1000 char items, caps at 50 entries, and enforces >=400ms debounce", () => {
  const { rt, storage } = loadReaderRuntime();
  rt.loadReaderPrefs();

  assert.ok(rt.READING_PROGRESS_DEBOUNCE_MS >= 400, "Debounce must be at least 400ms");
  assert.equal(rt.READING_PROGRESS_MAX_ITEMS, 50);

  // Short text (<= 1000 chars) should not be recorded
  assert.equal(rt.recordReadingProgress(5, 0.5, 950, 1000), false);
  assert.equal(rt.getSavedReadingProgress(5), null);

  // Long text (> 1000 chars) is recorded and eligible for resume chip
  assert.equal(rt.recordReadingProgress(10, 0.45, 2500, 2000), true);
  const saved10 = rt.getSavedReadingProgress(10);
  assert.ok(saved10);
  assert.equal(saved10.ratio, 0.45);

  // Insert 55 items to verify 50-item cap keeps the 50 most recent
  for (let i = 1; i <= 55; i++) {
    rt.recordReadingProgress(100 + i, 0.4, 2000, 10000 + i * 10);
  }
  const persisted = JSON.parse(storage.getItem("mafatih_reading_progress"));
  assert.equal(Object.keys(persisted).length, 50);
  assert.equal(persisted["155"].ratio, 0.4);
  assert.equal(persisted["101"], undefined);
});

test("index.html wires #readerView, #tab-library, history.pushState/popstate, and sw.js bumps cache to v23+", () => {
  assert.ok(INDEX_HTML.includes('id="readerView"'), "Missing #readerView");
  assert.ok(INDEX_HTML.includes('id="readerGuideSheet"'), "Missing #readerGuideSheet");
  assert.ok(INDEX_HTML.includes('id="readerCollectionSheet"'), "Missing #readerCollectionSheet");
  assert.ok(INDEX_HTML.includes('id="readerTypoPopover"'), "Missing #readerTypoPopover");
  assert.ok(INDEX_HTML.includes('href="library.html"'), "Missing library.html bottom navigation link");
  assert.ok(INDEX_HTML.includes('id="tab-library"'), "Missing #tab-library");
  assert.ok(INDEX_HTML.includes("history.pushState"), "Missing history.pushState integration");
  assert.ok(INDEX_HTML.includes('addEventListener("popstate"'), "Missing popstate listener");

  const match = SW_JS.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 23, `Expected sw.js CACHE_NAME >= v23, got v${match[1]}`);
  assert.ok(INDEX_HTML.includes('id="readerReciteDock"'), "Missing #readerReciteDock");
  assert.ok(INDEX_HTML.includes('id="readerReciteDockBtn"'), "Missing #readerReciteDockBtn");
  assert.ok(INDEX_HTML.includes("navigator.wakeLock"), "Missing navigator.wakeLock lifecycle");
  assert.ok(INDEX_HTML.includes("prefers-reduced-motion: reduce"), "Missing reduced-motion guard");
});

function loadReciteDockRuntime({ wakeLock = undefined, reducedMotion = false, scrollHeight = 2000, clientHeight = 600 } = {}) {
  const constStart = INDEX_HTML.indexOf('const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";');
  const constEnd = INDEX_HTML.indexOf("const DEFAULT_LOCATION = {");
  const fnStart = INDEX_HTML.indexOf("function clampReaderFontSize(");
  const lifecycleEnd = INDEX_HTML.indexOf("function closeReaderCollectionSheet(");
  assert.ok(constStart !== -1 && constEnd > constStart);
  assert.ok(fnStart !== -1 && lifecycleEnd > fnStart);

  const storage = createStorage();
  const makeEl = (id, extra = {}) => {
    const elAttrs = {};
    return {
      id,
      hidden: true,
      disabled: false,
      textContent: "",
      dataset: {},
      isConnected: true,
      focus: () => {},
      setAttribute: (k, v) => { elAttrs[k] = String(v); },
      getAttribute: (k) => (k in elAttrs ? elAttrs[k] : null),
      removeAttribute: (k) => { delete elAttrs[k]; },
      querySelector: () => null,
      _attrs: elAttrs,
      ...extra,
    };
  };

  const els = {
    "#readerView": makeEl("readerView", { hidden: false }),
    "#readerReciteDock": makeEl("readerReciteDock", { hidden: true }),
    "#readerReciteDockBtn": makeEl("readerReciteDockBtn", { hidden: false }),
    "#readerAutoScrollToggleBtn": makeEl("readerAutoScrollToggleBtn", { hidden: false }),
    "#readerAutoScrollLabel": makeEl("readerAutoScrollLabel", { hidden: false }),
    "#readerSpeedDecBtn": makeEl("readerSpeedDecBtn", { hidden: false }),
    "#readerSpeedIncBtn": makeEl("readerSpeedIncBtn", { hidden: false }),
    "#readerSpeedVal": makeEl("readerSpeedVal", { hidden: false }),
    "#readerKeepAwakeBtn": makeEl("readerKeepAwakeBtn", { hidden: false }),
    "#readerGuideSheet": makeEl("readerGuideSheet", { hidden: true }),
    "#readerGuideBtn": makeEl("readerGuideBtn", { hidden: false }),
    "#readerGuideCloseBtn": makeEl("readerGuideCloseBtn", { hidden: false }),
    "#readerCollectionSheet": makeEl("readerCollectionSheet", { hidden: true }),
    "#readerCollectionList": makeEl("readerCollectionList", { hidden: false, innerHTML: "", appendChild: () => {} }),
    "#readerCollectionCloseBtn": makeEl("readerCollectionCloseBtn", { hidden: false }),
    "#readerSaveBtn": makeEl("readerSaveBtn", { hidden: false }),
    "#readerTypoPopover": makeEl("readerTypoPopover", { hidden: true }),
    "#readerTypoBtn": makeEl("readerTypoBtn", { hidden: false }),
    "#readerScroll": makeEl("readerScroll", { hidden: false, scrollTop: 0, scrollHeight, clientHeight }),
  };

  let nextRafId = 1;
  const rafQueue = new Map();
  const state = {
    readerFontSize: 17,
    readerLineHeight: 2.15,
    readerSepia: false,
    readerKeepAwake: true,
    readerAutoScrollSpeed: 28,
    bookmarks: [],
    collections: [{ id: "favorites", name: "المفضلة", items: [] }],
    activeLibraryCollectionId: "favorites",
    readingProgress: {},
    recentReads: [],
    activeReader: { item: { id: 42 } },
    renderedTabs: { times: true, calendar: false, other: false, library: false, tracker: false },
    dirtyTabs: { calendar: false, other: false, library: false, tracker: false },
  };

  const sandbox = {
    localStorage: storage,
    state,
    readerSheetTriggerEl: null,
    navigator: wakeLock === undefined ? {} : { wakeLock },
    document: {
      hidden: false,
      documentElement: { style: { setProperty: () => {} } },
      createElement: () => makeEl("btn"),
    },
    window: {
      matchMedia: (q) => ({ matches: q.includes("prefers-reduced-motion") ? reducedMotion : false }),
    },
    requestAnimationFrame: (cb) => {
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame: (id) => {
      rafQueue.delete(id);
    },
    $: (sel) => els[sel] || null,
    $$: () => [],
    ic: () => "",
    escapeHtml: (s) => String(s),
    setSvgIcon: () => {},
    announceStatus: () => {},
    toast: () => {},
    getItemDesc: () => "",
    renderOtherCategories: () => {},
    renderOtherDeeds: () => {},
    renderDayOccasions: () => {},
    renderLibraryTab: () => {},
    renderLibraryRecent: () => {},
    closeReaderCollectionSheet: () => { els["#readerCollectionSheet"].hidden = true; },
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(constStart, constEnd)}
    ${INDEX_HTML.slice(fnStart, lifecycleEnd)}
    moduleExports = {
      state,
      acquireReaderWakeLock,
      releaseReaderWakeLock,
      startReaderAutoScroll,
      pauseReaderAutoScroll,
      stopReaderAutoScroll,
      toggleReaderAutoScroll,
      stepReaderAutoScrollSpeed,
      openReaderReciteDock,
      closeReaderReciteDock,
      toggleReaderReciteDock,
      openReaderGuideSheet,
      openReaderCollectionSheet,
      syncReciteDockUI,
    };
  `;
  vm.runInNewContext(code, sandbox);

  const flushFrame = (ts) => {
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(ts);
  };

  return { rt: sandbox.moduleExports, els, rafQueue, flushFrame, sandbox };
}

test("wake lock acquires, releases, and gracefully degrades when unsupported or rejected", async () => {
  let requests = 0;
  let releases = 0;
  const mockWakeLock = {
    request: async (type) => {
      assert.equal(type, "screen");
      requests += 1;
      const sentinel = {
        released: false,
        addEventListener: () => {},
        release: async () => {
          sentinel.released = true;
          releases += 1;
        },
      };
      return sentinel;
    },
  };

  const { rt, els } = loadReciteDockRuntime({ wakeLock: mockWakeLock });
  assert.equal(await rt.acquireReaderWakeLock(), true);
  assert.equal(requests, 1);
  assert.equal(els["#readerKeepAwakeBtn"].disabled, false);
  assert.equal(els["#readerKeepAwakeBtn"].getAttribute("aria-pressed"), "true");

  await rt.releaseReaderWakeLock();
  assert.equal(releases, 1);

  // Unsupported navigator.wakeLock degrades cleanly
  const unsupported = loadReciteDockRuntime({ wakeLock: undefined });
  assert.equal(await unsupported.rt.acquireReaderWakeLock(), false);
  assert.equal(unsupported.els["#readerKeepAwakeBtn"].disabled, true);
  assert.equal(unsupported.els["#readerKeepAwakeBtn"].getAttribute("aria-pressed"), "false");

  // Rejected wakeLock.request degrades cleanly
  const rejected = loadReciteDockRuntime({
    wakeLock: { request: async () => { throw new Error("NotAllowedError"); } },
  });
  assert.equal(await rejected.rt.acquireReaderWakeLock(), false);
  assert.equal(rejected.els["#readerKeepAwakeBtn"].disabled, true);
});

test("rAF auto-scroll advances smoothly, stops at bottom, respects reduced motion, and hides dock on bottom sheets", () => {
  const { rt, els, rafQueue, flushFrame } = loadReciteDockRuntime({ scrollHeight: 700, clientHeight: 600 });

  rt.openReaderReciteDock();
  assert.equal(els["#readerReciteDock"].hidden, false);
  assert.equal(els["#readerView"].getAttribute("data-recite-dock"), "open");

  // Step speed to 90 px/s (index 4)
  rt.stepReaderAutoScrollSpeed(3);
  assert.equal(rt.state.readerAutoScrollSpeed, 90);
  assert.equal(els["#readerSpeedVal"].textContent, "5×");

  // Start auto-scroll and step frames (maxScroll = 100px)
  assert.equal(rt.startReaderAutoScroll(), true);
  assert.equal(els["#readerAutoScrollToggleBtn"].getAttribute("aria-pressed"), "true");
  flushFrame(1000); // initialize lastTs
  flushFrame(1100); // dt = 0.1s -> +9px
  assert.equal(els["#readerScroll"].scrollTop, 9);

  // Advance until bottom (100px) -> stops cleanly
  for (let i = 2; i <= 15 && rafQueue.size > 0; i++) {
    flushFrame(1000 + i * 100);
  }
  assert.equal(els["#readerScroll"].scrollTop, 100);
  assert.equal(rafQueue.size, 0);
  assert.equal(els["#readerAutoScrollToggleBtn"].getAttribute("aria-pressed"), "false");

  // Reset scrollTop, restart, and verify opening Guide Sheet hides dock and pauses auto-scroll
  els["#readerScroll"].scrollTop = 0;
  assert.equal(rt.startReaderAutoScroll(), true);
  rt.openReaderGuideSheet();
  assert.equal(els["#readerReciteDock"].hidden, true);
  assert.equal(els["#readerView"].getAttribute("data-recite-dock"), null);
  assert.equal(rafQueue.size, 0);

  // Reopen dock and verify Collection Sheet also hides dock
  rt.openReaderReciteDock();
  assert.equal(els["#readerReciteDock"].hidden, false);
  rt.openReaderCollectionSheet();
  assert.equal(els["#readerReciteDock"].hidden, true);

  // Reduced motion disables auto-scroll
  const rm = loadReciteDockRuntime({ reducedMotion: true });
  rm.rt.openReaderReciteDock();
  assert.equal(rm.els["#readerAutoScrollToggleBtn"].disabled, true);
  assert.equal(rm.rt.startReaderAutoScroll(), false);
  assert.equal(rm.rafQueue.size, 0);
});
