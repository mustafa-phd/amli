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

function loadReaderRuntime(initialStorage = {}, options = {}) {
  const constStart = INDEX_HTML.indexOf('const READER_FONT_SIZE_KEY = "mafatih_reader_font_size";');
  const constEnd = INDEX_HTML.indexOf("const DEFAULT_LOCATION = {");
  assert.ok(constStart !== -1 && constEnd > constStart, "Could not locate reader constants");

  const fnStart = INDEX_HTML.indexOf("function clampReaderFontSize(");
  const fnEnd = INDEX_HTML.indexOf("/* Full-Screen Reader UI Lifecycle */");
  assert.ok(fnStart !== -1 && fnEnd > fnStart, "Could not locate reader preference & collections helpers");

  const storage = createStorage(initialStorage);
  const cssVars = {};
  const attrs = {};
  const announcements = [];
  const toasts = [];
  const iconCalls = [];
  const fakeRv = {
    hidden: Boolean(options.readerHidden),
    setAttribute: (k, v) => { attrs[k] = v; },
    removeAttribute: (k) => { delete attrs[k]; },
  };
  const fakeScroller = options.scroller || {
    scrollTop: 0,
    scrollHeight: 2000,
    clientHeight: 600,
  };
  const autoScrollBtnAttrs = {};
  const fakeAutoScrollBtn = {
    title: "",
    setAttribute: (k, v) => { autoScrollBtnAttrs[k] = v; },
    getAttribute: (k) => autoScrollBtnAttrs[k],
  };
  const fakeKeepAwakeRow = { hidden: false };
  const fakeKeepAwakeToggle = { disabled: false, checked: true };
  const state = {
    readerFontSize: 17,
    readerLineHeight: 2.15,
    readerSepia: false,
    readerKeepAwake: true,
    readerAutoScrollSpeed: 30,
    bookmarks: [],
    collections: [],
    activeLibraryCollectionId: "favorites",
    readingProgress: {},
    recentReads: [],
    activeReader: null,
    renderedTabs: { times: true, calendar: false, other: false, library: false, tracker: false },
    dirtyTabs: { calendar: false, other: false, library: false, tracker: false },
  };

  const rafQueue = [];
  let nextRafId = 1;
  const cancelledRafIds = new Set();

  const sandbox = {
    localStorage: storage,
    state,
    navigator: options.navigator,
    window: options.window || {},
    document: {
      hidden: Boolean(options.documentHidden),
      documentElement: {
        style: {
          setProperty: (k, v) => { cssVars[k] = v; },
        },
      },
    },
    requestAnimationFrame: options.requestAnimationFrame || ((cb) => {
      const id = nextRafId++;
      rafQueue.push({ id, cb });
      return id;
    }),
    cancelAnimationFrame: options.cancelAnimationFrame || ((id) => {
      cancelledRafIds.add(id);
    }),
    $: (sel) => {
      if (sel === "#readerView") return fakeRv;
      if (sel === "#readerScroll") return fakeScroller;
      if (sel === "#readerAutoScrollBtn") return fakeAutoScrollBtn;
      if (sel === "#readerKeepAwakeRow") return fakeKeepAwakeRow;
      if (sel === "#readerKeepAwakeToggle") return fakeKeepAwakeToggle;
      return null;
    },
    $$: () => [],
    setSvgIcon: (el, icon) => { iconCalls.push({ el, icon }); },
    announceStatus: (msg) => { announcements.push(msg); },
    toast: (msg) => { toasts.push(msg); },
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
      READER_KEEP_AWAKE_DEFAULT,
      READER_AUTOSCROLL_SPEEDS,
      READER_AUTOSCROLL_SPEED_DEFAULT,
      COLLECTIONS_KEY,
      READING_PROGRESS_KEY,
      READING_PROGRESS_MIN_CHARS,
      READING_PROGRESS_MAX_ITEMS,
      READING_PROGRESS_DEBOUNCE_MS,
      clampReaderFontSize,
      normalizeReaderLineHeight,
      normalizeReaderAutoScrollSpeed,
      getReaderAutoScrollSpeedLabel,
      applyReaderPrefs,
      applyReaderFontSize,
      applyReaderLineHeight,
      applyReaderSepia,
      applyReaderKeepAwake,
      applyReaderAutoScrollSpeed,
      isWakeLockSupported,
      acquireReaderWakeLock,
      releaseReaderWakeLock,
      prefersReducedMotion,
      startReaderAutoScroll,
      stopReaderAutoScroll,
      toggleReaderAutoScroll,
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
  const stepFrame = (ts) => {
    const next = rafQueue.shift();
    if (!next || cancelledRafIds.has(next.id)) return false;
    next.cb(ts);
    return true;
  };
  return {
    rt: sandbox.moduleExports,
    storage,
    cssVars,
    attrs,
    fakeRv,
    fakeScroller,
    fakeAutoScrollBtn,
    autoScrollBtnAttrs,
    fakeKeepAwakeRow,
    fakeKeepAwakeToggle,
    announcements,
    toasts,
    iconCalls,
    stepFrame,
    cancelledRafIds,
    sandbox,
  };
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
  assert.deepEqual(saved, { fontSize: 22, lineHeight: 2.5, sepia: true, keepAwake: true, autoScrollSpeed: 30 });

  // Reload from storage into fresh runtime
  const reloaded = loadReaderRuntime(storage.dump());
  reloaded.rt.loadReaderPrefs();
  assert.equal(reloaded.rt.state.readerFontSize, 22);
  assert.equal(reloaded.rt.state.readerLineHeight, 2.5);
  assert.equal(reloaded.rt.state.readerSepia, true);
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

test("index.html wires #readerView, #tab-library, history.pushState/popstate, wake lock, auto-scroll, and sw.js bumps cache to v23+", () => {
  assert.ok(INDEX_HTML.includes('id="readerView"'), "Missing #readerView");
  assert.ok(INDEX_HTML.includes('id="readerGuideSheet"'), "Missing #readerGuideSheet");
  assert.ok(INDEX_HTML.includes('id="readerCollectionSheet"'), "Missing #readerCollectionSheet");
  assert.ok(INDEX_HTML.includes('id="readerTypoPopover"'), "Missing #readerTypoPopover");
  assert.ok(INDEX_HTML.includes('id="readerAutoScrollBtn"'), "Missing #readerAutoScrollBtn");
  assert.ok(INDEX_HTML.includes('id="readerAutoScrollSpeedGroup"'), "Missing #readerAutoScrollSpeedGroup");
  assert.ok(INDEX_HTML.includes('id="readerKeepAwakeToggle"'), "Missing #readerKeepAwakeToggle");
  assert.ok(INDEX_HTML.includes('href="library.html"'), "Missing library.html bottom navigation link");
  assert.ok(INDEX_HTML.includes('id="tab-library"'), "Missing #tab-library");
  assert.ok(INDEX_HTML.includes("history.pushState"), "Missing history.pushState integration");
  assert.ok(INDEX_HTML.includes('addEventListener("popstate"'), "Missing popstate listener");
  assert.ok(INDEX_HTML.includes("acquireReaderWakeLock"), "Missing acquireReaderWakeLock wiring");
  assert.ok(INDEX_HTML.includes("releaseReaderWakeLock"), "Missing releaseReaderWakeLock wiring");

  const match = SW_JS.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 23, `Expected sw.js CACHE_NAME >= v23, got v${match[1]}`);
});

test("readerKeepAwake and readerAutoScrollSpeed normalize presets and persist under mafatih_reader_prefs", () => {
  const { rt, storage } = loadReaderRuntime();
  rt.loadReaderPrefs();
  assert.equal(rt.state.readerKeepAwake, true);
  assert.equal(rt.state.readerAutoScrollSpeed, 30);

  assert.equal(rt.normalizeReaderAutoScrollSpeed(10), 18);
  assert.equal(rt.normalizeReaderAutoScrollSpeed(31), 30);
  assert.equal(rt.normalizeReaderAutoScrollSpeed(99), 48);
  assert.equal(rt.normalizeReaderAutoScrollSpeed("bad"), 30);

  assert.equal(rt.applyReaderKeepAwake(false, true), false);
  assert.equal(rt.applyReaderAutoScrollSpeed(48, true), 48);

  const saved = JSON.parse(storage.getItem("mafatih_reader_prefs"));
  assert.equal(saved.keepAwake, false);
  assert.equal(saved.autoScrollSpeed, 48);

  const reloaded = loadReaderRuntime(storage.dump());
  reloaded.rt.loadReaderPrefs();
  assert.equal(reloaded.rt.state.readerKeepAwake, false);
  assert.equal(reloaded.rt.state.readerAutoScrollSpeed, 48);
});

test("wake lock acquires when reader is open, handles NotAllowedError rejections safely, releases cleanly, and hides toggle when unsupported", async () => {
  // Unsupported environment hides and disables toggle
  const unsupported = loadReaderRuntime({}, { navigator: {} });
  unsupported.rt.loadReaderPrefs();
  assert.equal(unsupported.rt.isWakeLockSupported(), false);
  assert.equal(unsupported.fakeKeepAwakeRow.hidden, true);
  assert.equal(unsupported.fakeKeepAwakeToggle.disabled, true);
  assert.equal(await unsupported.rt.acquireReaderWakeLock(), false);

  // Supported environment acquires and releases sentinel
  let requestCount = 0;
  let releaseCount = 0;
  const mockNav = {
    wakeLock: {
      request: async (type) => {
        assert.equal(type, "screen");
        requestCount++;
        const sentinel = {
          released: false,
          addEventListener: () => {},
          release: async () => {
            sentinel.released = true;
            releaseCount++;
          },
        };
        return sentinel;
      },
    },
  };
  const supported = loadReaderRuntime({}, { navigator: mockNav });
  supported.rt.loadReaderPrefs();
  assert.equal(supported.fakeKeepAwakeRow.hidden, false);
  assert.equal(supported.fakeKeepAwakeToggle.disabled, false);

  assert.equal(await supported.rt.acquireReaderWakeLock(), true);
  assert.equal(requestCount, 1);
  // Second call while active does not double-acquire
  assert.equal(await supported.rt.acquireReaderWakeLock(), true);
  assert.equal(requestCount, 1);

  await supported.rt.releaseReaderWakeLock();
  assert.equal(releaseCount, 1);

  // Re-acquire after release (simulating visibilitychange return)
  assert.equal(await supported.rt.acquireReaderWakeLock(), true);
  assert.equal(requestCount, 2);

  // Rejecting wakeLock.request (e.g., NotAllowedError in low-battery mode) fails safely
  const failingNav = {
    wakeLock: {
      request: async () => {
        const err = new Error("Battery too low");
        err.name = "NotAllowedError";
        throw err;
      },
    },
  };
  const failing = loadReaderRuntime({}, { navigator: failingNav });
  failing.rt.loadReaderPrefs();
  assert.equal(await failing.rt.acquireReaderWakeLock(), false);
});

test("auto-scroll accumulates fractional pixels, stops at bottom, and blocks when prefers-reduced-motion is enabled", () => {
  // Normal motion: fractional pixel accumulation and bottom stop
  const scroller = { scrollTop: 0, scrollHeight: 620, clientHeight: 600 };
  const rtCtx = loadReaderRuntime({}, {
    scroller,
    window: { matchMedia: () => ({ matches: false }) },
  });
  rtCtx.rt.loadReaderPrefs();
  rtCtx.rt.applyReaderAutoScrollSpeed(18, false); // 18 px/s -> 0.54px per 30ms frame

  assert.equal(rtCtx.rt.startReaderAutoScroll(), true);
  assert.equal(rtCtx.autoScrollBtnAttrs["aria-pressed"], "true");
  assert.equal(rtCtx.iconCalls.at(-1).icon, "pause_circle");

  // First frame seeds timestamp
  rtCtx.stepFrame(1000);
  assert.equal(scroller.scrollTop, 0);
  // +30ms -> 0.54px carried (still < 1px)
  rtCtx.stepFrame(1030);
  assert.equal(scroller.scrollTop, 0);
  // +30ms -> 1.08px carried -> advances by 1px
  rtCtx.stepFrame(1060);
  assert.equal(scroller.scrollTop, 1);

  // Switch to fast (48px/s) and step until bottom (maxScroll = 20)
  rtCtx.rt.applyReaderAutoScrollSpeed(48, false);
  let ts = 1060;
  for (let i = 0; i < 10 && rtCtx.autoScrollBtnAttrs["aria-pressed"] === "true"; i++) {
    ts += 100; // 4.8px per step
    rtCtx.stepFrame(ts);
  }
  assert.equal(scroller.scrollTop, 20);
  assert.equal(rtCtx.autoScrollBtnAttrs["aria-pressed"], "false");
  assert.equal(rtCtx.iconCalls.at(-1).icon, "play_circle");

  // Reduced motion blocks auto-scroll start
  const reducedCtx = loadReaderRuntime({}, {
    scroller: { scrollTop: 0, scrollHeight: 2000, clientHeight: 600 },
    window: { matchMedia: (q) => ({ matches: q.includes("prefers-reduced-motion") }) },
  });
  reducedCtx.rt.loadReaderPrefs();
  assert.equal(reducedCtx.rt.startReaderAutoScroll(), false);
  assert.equal(reducedCtx.autoScrollBtnAttrs["aria-pressed"], "false");
  assert.ok(reducedCtx.announcements.some((m) => m.includes("تقليل الحركة")));
});
