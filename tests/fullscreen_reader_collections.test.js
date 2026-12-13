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
      applyReaderPrefs,
      applyReaderFontSize,
      applyReaderLineHeight,
      applyReaderSepia,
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
  assert.deepEqual(saved, { fontSize: 22, lineHeight: 2.5, sepia: true });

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
});
