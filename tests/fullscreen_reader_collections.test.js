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
  assert.ok(INDEX_HTML.includes('id="tab-btn-library"'), "Missing #tab-btn-library");
  assert.ok(INDEX_HTML.includes('id="tab-library"'), "Missing #tab-library");
  assert.ok(INDEX_HTML.includes("history.pushState"), "Missing history.pushState integration");
  assert.ok(INDEX_HTML.includes('addEventListener("popstate"'), "Missing popstate listener");

  const match = SW_JS.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(match, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(match[1]) >= 23, `Expected sw.js CACHE_NAME >= v23, got v${match[1]}`);
  assert.ok(INDEX_HTML.includes('id="readerCopyBtn"'), "Missing #readerCopyBtn in #readerView");
  assert.ok(INDEX_HTML.includes('id="ic-content_copy"'), "Missing #ic-content_copy SVG symbol");
  assert.ok(INDEX_HTML.includes('aria-labelledby="dlgTitle" tabindex="-1"'), "Missing ARIA dialog attributes on #modalDialog");
  assert.ok(INDEX_HTML.includes('document.body.style.overflow = isInert ? "hidden" : ""'), "Missing body scroll lock in setBackgroundInert");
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
    "#readerCopyBtn": { hidden: false },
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
    { id: "duha", category: "deed" },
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

  assert.equal(h.elements["#readerCopyBtn"].hidden, false, "Copy button must be visible when arabic_text exists");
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
  assert.equal(h.elements["#readerCopyBtn"].hidden, true, "Copy button must be hidden when arabic_text is empty");
  assert.match(stepOnlyBody, /id="readerPrepDisclosure" open/, "Prep disclosure must open automatically for step-only items");
  assert.match(stepOnlyGuide, /class="acc-item open" data-step-index="0"/, "First accordion panel must open automatically for step-only items");
  assert.doesNotMatch(stepOnlyGuide, /class="acc-item open" data-step-index="1"/);
});
