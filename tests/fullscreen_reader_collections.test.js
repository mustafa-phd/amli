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
      READER_AUTO_SCROLL_SPEEDS,
      READER_AUTO_SCROLL_SPEED_DEFAULT,
      COLLECTIONS_KEY,
      READING_PROGRESS_KEY,
      READING_PROGRESS_MIN_CHARS,
      READING_PROGRESS_MAX_ITEMS,
      READING_PROGRESS_DEBOUNCE_MS,
      clampReaderFontSize,
      normalizeReaderLineHeight,
      normalizeReaderAutoScrollSpeed,
      getReaderAutoScrollSpeedLabel,
      getReaderAutoScrollSpeedIndex,
      applyReaderPrefs,
      applyReaderFontSize,
      applyReaderLineHeight,
      applyReaderSepia,
      applyReaderKeepAwake,
      applyReaderAutoScrollSpeed,
      stepReaderAutoScrollSpeed,
      isWakeLockSupported,
      acquireReaderWakeLock,
      releaseReaderWakeLock,
      prefersReducedMotion,
      startReaderAutoScroll,
      stopReaderAutoScroll,
      pauseReaderAutoScroll,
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
  assert.ok(!INDEX_HTML.includes('id="readerCopyBtn"'), "#readerCopyBtn should be removed");
  assert.ok(!INDEX_HTML.includes('id="ic-content_copy"'), "#ic-content_copy SVG symbol should be removed");
  assert.ok(INDEX_HTML.includes('aria-labelledby="dlgTitle" tabindex="-1"'), "Missing ARIA dialog attributes on #modalDialog");
  assert.ok(INDEX_HTML.includes('document.body.style.overflow = isInert ? "hidden" : ""'), "Missing body scroll lock in setBackgroundInert");
  assert.ok(INDEX_HTML.includes('id="readerReciteDock"'), "Missing #readerReciteDock");
  assert.ok(INDEX_HTML.includes('id="readerReciteDockBtn"'), "Missing #readerReciteDockBtn");
  assert.ok(INDEX_HTML.includes("navigator.wakeLock"), "Missing navigator.wakeLock lifecycle");
  assert.ok(INDEX_HTML.includes("prefers-reduced-motion: reduce"), "Missing reduced-motion guard");

  for (const page of ["index.html", "calendar.html", "other.html", "library.html", "tracker.html", "settings.html"]) {
    const html = fs.readFileSync(path.join(ROOT, page), "utf8");
    assert.ok(html.includes('id="readerReciteDockBtn"'), `Missing #readerReciteDockBtn in ${page}`);
    assert.ok(html.includes('id="readerReciteDock"'), `Missing #readerReciteDock in ${page}`);
    assert.ok(html.includes('id="ic-play_arrow"'), `Missing #ic-play_arrow in ${page}`);
    assert.ok(html.includes('id="ic-pause"'), `Missing #ic-pause in ${page}`);
    assert.ok(html.includes('id="ic-remove"'), `Missing #ic-remove in ${page}`);
  }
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
    "#readerSourcePopover": makeEl("readerSourcePopover", { hidden: true }),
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
    closeReaderSourcePopover: () => { els["#readerSourcePopover"].hidden = true; },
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

const MAFATIH_DATA = JSON.parse(
  fs.readFileSync(path.join(ROOT, "data", "mafatih_full.json"), "utf8")
);

function loadReaderContentHelpers() {
  const predStart = INDEX_HTML.indexOf("function isPublishablePractice(");
  const predEnd = INDEX_HTML.indexOf("function buildWorshipStations(");
  const accStart = INDEX_HTML.indexOf("function getItemDesc(");
  const accEnd = INDEX_HTML.indexOf("function buildModalProgressBarHtml(");
  const provStart = INDEX_HTML.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = INDEX_HTML.indexOf("function openStationModal(");
  const readerStart = INDEX_HTML.indexOf("function renderReaderItemContent(");
  const readerEnd = INDEX_HTML.indexOf("async function openItemReader(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);
  assert.ok(readerStart !== -1 && readerEnd > readerStart);

  const elements = {
    "#readerBody": { innerHTML: "", querySelector: () => null },
    "#readerGuideBody": { innerHTML: "", querySelectorAll: () => [] },
    "#readerGuideBtn": { hidden: false, attrs: {}, setAttribute(k, v) { this.attrs[k] = String(v); } },
    "#readerGuideTitle": { innerHTML: "" },
    "#readerScroll": { scrollTop: 0 },
    "#readerScrollTopBtn": { hidden: true },
  };

  const sandbox = {
    WUDU_STEPS: [
      "النية: استحضار نية الوضوء قربةً إلى الله تعالى.",
      "غسل الوجه",
      "غسل اليد اليمنى",
      "غسل اليد اليسرى",
      "مسح الرأس",
      "مسح القدم اليمنى",
      "مسح القدم اليسرى",
    ],
    itemDetailCache: new Map(),
    state: { activeReader: null, readerFontSize: 17, readerLineHeight: 2.15 },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    getItemReadingTextLength: (it) => (typeof it?.arabic_text === "string" ? it.arabic_text.trim().length : 0),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    bindModalQiblaLauncher: () => {},
    setSvgIcon: () => {},
    syncReaderSaveButton: () => {},
    syncTypographyControlsUI: () => {},
    showResumeChipIfEligible: () => {},
    $: (sel) => elements[sel] || null,
    elements,
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${INDEX_HTML.slice(predStart, predEnd)}
    ${INDEX_HTML.slice(accStart, accEnd)}
    ${INDEX_HTML.slice(provStart, provEnd)}
    ${INDEX_HTML.slice(readerStart, readerEnd)}
    moduleExports = {
      PRAYER_STATION_IDS,
      DEFAULT_GUIDE_WAKING,
      DEFAULT_GUIDE_CLOSING,
      getItemSteps,
      shouldIncludeWuduForItem,
      shouldIncludeWuduForStation,
      renderOptionalWuduHtml,
      getAccordionItems,
      getItemAccordionCount,
      buildAccordionHtml,
      renderReaderItemContent,
      elements,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("shouldIncludeWuduForItem follows explicit requires_wudu independently of type across all 696 dataset entries", () => {
  const h = loadReaderContentHelpers();
  let wuduTrueCount = 0;
  let wuduFalseCount = 0;

  for (const it of MAFATIH_DATA) {
    const include = h.shouldIncludeWuduForItem(it);
    assert.equal(
      include,
      it.requires_wudu,
      `Expected shouldIncludeWuduForItem(${it.id}) to match requires_wudu=${it.requires_wudu} (type=${it.type})`
    );
    if (include) wuduTrueCount++;
    else wuduFalseCount++;
  }

  const item247 = MAFATIH_DATA.find((it) => it.id === 247);
  assert.equal(item247.type, "أدعية");
  assert.equal(h.shouldIncludeWuduForItem(item247), true, "Mixed prayer+dua id=247 must include Wudu");

  for (const id of [143, 415, 417, 422, 426, 552]) {
    const it = MAFATIH_DATA.find((x) => x.id === id);
    assert.equal(h.shouldIncludeWuduForItem(it), false, `Reclassified non-prayer id=${id} must omit Wudu`);
  }

  assert.equal(wuduTrueCount, 65, "Expected 65 entries requiring Wudu");
  assert.equal(wuduFalseCount, MAFATIH_DATA.length - 65);
  assert.equal(h.shouldIncludeWuduForItem({ type: "صلوات ركعتية (نماز)" }), true);
});

test("shouldIncludeWuduForStation enables Wudu only for prayer and optional-prayer stations", () => {
  const h = loadReaderContentHelpers();
  const prayerStations = [
    { id: "subh", category: "prayer" },
    { id: "dhuhr", category: "prayer" },
    { id: "asr", category: "prayer" },
    { id: "maghrib", category: "prayer" },
    { id: "isha", category: "prayer" },
    { id: "nafila_fajr", category: "deed" },
    { id: "shuruq", category: "deed" },
    { id: "nafila_dhuhr", category: "deed" },
    { id: "nafila_asr", category: "deed" },
    { id: "nafila_maghrib", category: "deed" },
    { id: "ghufayla", category: "deed" },
    { id: "watira", category: "deed" },
    { id: "layl", category: "deed" },
  ];
  const nonPrayerStations = [
    { id: "fajr", category: "deed" },
    { id: "bayn", category: "deed" },
    { id: "morning_deeds", category: "deed" },
    { id: "ghuroob", category: "deed" },
    { id: "sahar", category: "deed" },
  ];

  for (const st of prayerStations) {
    assert.equal(h.shouldIncludeWuduForStation(st), true, `Expected Wudu for station ${st.id}`);
  }
  for (const st of nonPrayerStations) {
    assert.equal(h.shouldIncludeWuduForStation(st), false, `Expected no Wudu for station ${st.id}`);
  }
});

test("getItemSteps suppresses default boilerplate waking and closing on non-prayer items while keeping them on prayers", () => {
  const h = loadReaderContentHelpers();

  const mashlul = MAFATIH_DATA.find((it) => it.id === 54);
  const nonPrayerSteps = h.getItemSteps(mashlul);
  assert.equal(nonPrayerSteps.some((s) => s.title === "النهوض والاستعداد"), false, "Default waking must be suppressed on non-prayer items");
  assert.equal(nonPrayerSteps.some((s) => s.title === "التعقيب والختام"), false, "Default closing must be suppressed on non-prayer items");
  assert.equal(nonPrayerSteps.some((s) => s.title === "كيفية الأداء"), true, "Performance step must be preserved");

  const customNonPrayer = {
    ...mashlul,
    guide: {
      ...mashlul.guide,
      waking: "استعداد خاص بهذه الزيارة.",
      closing: "ختام خاص بهذه الزيارة.",
    },
  };
  const customSteps = h.getItemSteps(customNonPrayer);
  assert.equal(customSteps.some((s) => s.title === "النهوض والاستعداد"), true);
  assert.equal(customSteps.some((s) => s.title === "التعقيب والختام"), true);

  const prayerItem = MAFATIH_DATA.find((it) => it.type === "صلوات ركعتية");
  assert.ok(prayerItem);
  const prayerSteps = h.getItemSteps(prayerItem);
  assert.equal(prayerSteps.some((s) => s.title === "النهوض والاستعداد"), true, "Prayer item must retain waking step");
  assert.equal(prayerSteps.some((s) => s.title === "التعقيب والختام"), true, "Prayer item must retain closing step");
});

test("renderReaderItemContent renders reading-first layout, optional Wudu disclosure on non-prayers, forced Wudu on prayers, and open guidance for step-only items", () => {
  const h = loadReaderContentHelpers();

  const mashlul = MAFATIH_DATA.find((it) => it.id === 54);
  assert.ok(mashlul, "Expected دعاء مَشلُول (id 54)");
  h.renderReaderItemContent(mashlul, null, "1448-07-01");
  const mashlulBody = h.elements["#readerBody"].innerHTML;
  const mashlulGuide = h.elements["#readerGuideBody"].innerHTML;

  assert.ok(mashlulBody.indexOf('class="arabic-box"') !== -1, "Expected .arabic-box in #readerBody");
  assert.ok(mashlulBody.indexOf('class="arabic-box"') < mashlulBody.indexOf('id="readerPrepDisclosure"'), "Expected .arabic-box before #readerPrepDisclosure");
  assert.doesNotMatch(mashlulBody, /class="acc-list"/, "No accordion list allowed directly inside #readerBody");
  assert.doesNotMatch(mashlulBody, /id="readerPrepDisclosure" open/, "Bottom prep disclosure must start collapsed when arabic_text exists");
  assert.doesNotMatch(mashlulGuide, /الوضوء الكامل خطوة بخطوة/, "Non-prayer supplication must not include forced Wudu panel");
  assert.ok(mashlulGuide.includes('class="wudu-opt-btn sl" aria-expanded="false"'), "Non-prayer guide sheet must include collapsed optional Wudu button");
  assert.doesNotMatch(mashlulGuide, /class="acc-item open/, "Accordion panels must start collapsed when arabic_text is present");

  const prayerItem = MAFATIH_DATA.find((it) => it.type === "صلوات ركعتية");
  assert.ok(prayerItem, "Expected a ritual prayer item");
  h.renderReaderItemContent(prayerItem, null, "1448-07-01");
  const prayerGuide = h.elements["#readerGuideBody"].innerHTML;
  assert.match(prayerGuide, /الوضوء الكامل خطوة بخطوة/, "Ritual prayer item must include 7-step Wudu panel");

  const stepOnly = { ...mashlul, arabic_text: "" };
  h.renderReaderItemContent(stepOnly, null, "1448-07-01");
  const stepOnlyBody = h.elements["#readerBody"].innerHTML;
  const stepOnlyGuide = h.elements["#readerGuideBody"].innerHTML;
  assert.match(stepOnlyBody, /id="readerPrepDisclosure" open/, "Prep disclosure must open automatically for step-only items");
  assert.match(stepOnlyGuide, /class="acc-item open" data-step-index="0"/, "First accordion panel must open automatically for step-only items");
  assert.doesNotMatch(stepOnlyGuide, /class="acc-item open" data-step-index="1"/);
});

test("readerKeepAwake and readerAutoScrollSpeed normalize presets and persist under mafatih_reader_prefs", () => {
  const { rt, storage } = loadReaderRuntime();
  rt.loadReaderPrefs();
  assert.equal(rt.state.readerKeepAwake, true);
  assert.equal(rt.state.readerAutoScrollSpeed, 28);

  assert.equal(rt.normalizeReaderAutoScrollSpeed(10), 16);
  assert.equal(rt.normalizeReaderAutoScrollSpeed(31), 28);
  assert.equal(rt.normalizeReaderAutoScrollSpeed(99), 90);
  assert.equal(rt.normalizeReaderAutoScrollSpeed("bad"), 28);

  assert.equal(rt.applyReaderKeepAwake(false, true), false);
  assert.equal(rt.applyReaderAutoScrollSpeed(44, true), 44);

  const saved = JSON.parse(storage.getItem("mafatih_reader_prefs"));
  assert.equal(saved.keepAwake, false);
  assert.equal(saved.autoScrollSpeed, 44);

  const reloaded = loadReaderRuntime(storage.dump());
  reloaded.rt.loadReaderPrefs();
  assert.equal(reloaded.rt.state.readerKeepAwake, false);
  assert.equal(reloaded.rt.state.readerAutoScrollSpeed, 44);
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
  rtCtx.rt.applyReaderAutoScrollSpeed(16, false); // 16 px/s -> 0.48px per 30ms frame

  assert.equal(rtCtx.rt.startReaderAutoScroll(), true);
  assert.equal(rtCtx.autoScrollBtnAttrs["aria-pressed"], "true");
  assert.equal(rtCtx.iconCalls.at(-1).icon, "pause_circle");

  // First frame seeds timestamp
  rtCtx.stepFrame(1000);
  assert.equal(scroller.scrollTop, 0);
  // +30ms -> 0.48px carried (still < 1px)
  rtCtx.stepFrame(1030);
  assert.equal(scroller.scrollTop, 0);
  // +40ms -> 1.12px carried -> advances by 1px
  rtCtx.stepFrame(1070);
  assert.equal(scroller.scrollTop, 1);

  // Switch to fast (44px/s) and step until bottom (maxScroll = 20)
  rtCtx.rt.applyReaderAutoScrollSpeed(44, false);
  let ts = 1070;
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
