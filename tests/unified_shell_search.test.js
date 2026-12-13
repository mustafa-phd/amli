import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SOURCES = loadAppSources();
const INDEX_HTML = SOURCES.html;
const APP_JS = SOURCES.js;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

function loadUnifiedSearchRuntime({ items = indexDataset, cachedDetails = {}, todayOccIds = new Set() } = {}) {
  const predStart = APP_JS.indexOf("function isPublishablePractice(");
  const predEnd = APP_JS.indexOf("function resolveAnchorTime(");
  const searchStart = APP_JS.indexOf("function normAr(");
  const searchEnd = APP_JS.indexOf("function renderDataPending(");
  const escStart = APP_JS.indexOf("function escapeHtml(");
  const escEnd = APP_JS.indexOf("\n}\n", escStart) + 3;
  const unifiedStart = APP_JS.indexOf("/* Persistent Shell Search, Recent Queries & Cached Body-Text Search */");
  const unifiedEnd = APP_JS.indexOf("function init() {");

  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate practice predicates");
  assert.ok(searchStart !== -1 && searchEnd > searchStart, "Could not locate search helpers");
  assert.ok(escStart !== -1 && escEnd > escStart, "Could not locate escapeHtml");
  assert.ok(unifiedStart !== -1 && unifiedEnd > unifiedStart, "Could not locate unified search block");

  const storage = new Map();
  const announcements = [];
  const openedReaderItems = [];

  function makeEl(tag, id = "") {
    let htmlVal = "";
    const el = {
      tagName: tag.toUpperCase(),
      id,
      className: "",
      type: "",
      value: "",
      textContent: "",
      hidden: false,
      focused: false,
      dataset: {},
      attrs: {},
      children: [],
      onclick: null,
      listeners: {},
      get firstElementChild() {
        return this.children[0] || null;
      },
      get innerHTML() {
        return htmlVal;
      },
      set innerHTML(v) {
        htmlVal = String(v);
        this.children = [];
      },
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      getAttribute(k) {
        return this.attrs[k];
      },
      appendChild(child) {
        this.children.push(child);
        return child;
      },
      addEventListener(type, fn) {
        this.listeners[type] = this.listeners[type] || [];
        this.listeners[type].push(fn);
      },
      focus() {
        this.focused = true;
      },
      contains(target) {
        return target === this || this.children.some(c => c && typeof c.contains === "function" && c.contains(target));
      },
      querySelector(sel) {
        if (sel === ".lib-card") {
          return this.children.find(c => c.className && c.className.includes("lib-card")) || null;
        }
        return null;
      },
    };
    return el;
  }

  const domMap = {
    "#globalShellSearch": makeEl("div", "globalShellSearch"),
    "#globalSearchInput": makeEl("input", "globalSearchInput"),
    "#clearGlobalSearch": Object.assign(makeEl("button", "clearGlobalSearch"), { hidden: true }),
    "#recentQueriesTray": Object.assign(makeEl("div", "recentQueriesTray"), { hidden: true }),
    "#recentQueriesList": makeEl("div", "recentQueriesList"),
    "#clearAllRecentQueriesBtn": makeEl("button", "clearAllRecentQueriesBtn"),
    "#unifiedSearchPanel": Object.assign(makeEl("section", "unifiedSearchPanel"), { hidden: true }),
    "#unifiedSearchSummary": makeEl("h2", "unifiedSearchSummary"),
    "#bodySearchStatus": Object.assign(makeEl("p", "bodySearchStatus"), { hidden: true }),
    "#bodySearchToggle": makeEl("button", "bodySearchToggle"),
    "#unifiedSearchCloseBtn": makeEl("button", "unifiedSearchCloseBtn"),
    "#unifiedSearchGroups": makeEl("div", "unifiedSearchGroups"),
    "#tab-times": makeEl("section", "tab-times"),
    "#tab-calendar": Object.assign(makeEl("section", "tab-calendar"), { hidden: true }),
    "#tab-other": Object.assign(makeEl("section", "tab-other"), { hidden: true }),
    "#tab-library": Object.assign(makeEl("section", "tab-library"), { hidden: true }),
    "#tab-tracker": Object.assign(makeEl("section", "tab-tracker"), { hidden: true }),
    "#desktopOtherCats": Object.assign(makeEl("section", "desktopOtherCats"), { hidden: true }),
  };

  const clonedItems = items.map(it => ({ ...it }));
  const idbDetails = new Map(Object.entries(cachedDetails).map(([k, v]) => [String(k), v]));

  const sandbox = {
    domMap,
    announcements,
    openedReaderItems,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: k => { storage.delete(k); },
    },
    state: {
      data: clonedItems,
      dataLoaded: true,
      activeTab: "times",
      hijri: { year: 1448, month: 7, day: 1 },
      globalSearch: "",
      bodyTextSearchEnabled: false,
      recentSearches: [],
      globalSearchLimits: { today: 10, daily: 10, weekly: 10, seasonal: 10, undated: 10 },
      bookmarks: [],
    },
    $: sel => domMap[sel] || null,
    document: {
      activeElement: null,
      createElement: tag => makeEl(tag),
      addEventListener: () => {},
    },
    setTimeout,
    clearTimeout,
    itemDetailCache: new Map(),
    readCachedDetailKeysFromIdb: async () => Array.from(idbDetails.keys()),
    readDetailFromIdb: async key => idbDetails.get(String(key)) || null,
    getDayMatches: () => ({ items: [], occIds: new Set(todayOccIds) }),
    createLibCard: it => {
      const wrap = makeEl("div");
      wrap.className = "lib-card-wrap";
      const btn = makeEl("button");
      btn.className = "lib-card";
      btn.dataset.itemId = String(it.id);
      const inner = makeEl("div");
      inner.textContent = it.title;
      btn.appendChild(inner);
      wrap.appendChild(btn);
      return wrap;
    },
    openItemReader: (it, opts) => {
      openedReaderItems.push({ id: it.id, title: it.title, opts });
    },
    renderDataPending: () => {},
    hideAndMoveFocus: (el, fallback, forceFocus) => {
      if (el) el.hidden = true;
      if (forceFocus && fallback) fallback.focus();
    },
    ic: name => `<svg data-ic="${name}"></svg>`,
    announceStatus: msg => announcements.push(msg),
    moduleExports: null,
  };

  const code = `
    ${APP_JS.slice(predStart, predEnd)}
    ${APP_JS.slice(searchStart, searchEnd)}
    ${APP_JS.slice(escStart, escEnd)}
    ${APP_JS.slice(unifiedStart, unifiedEnd)}
    moduleExports = {
      state,
      domMap,
      announcements,
      openedReaderItems,
      precomputeSearchFields,
      loadRecentSearches,
      addRecentSearch,
      removeRecentSearch,
      clearAllRecentSearches,
      classifyPracticeGroup,
      extractHighlightedSnippet,
      buildUnifiedSearchGroups,
      scanCachedDetailsForBodyMatches,
      renderUnifiedSearchPanel,
      runUnifiedSearchQuery,
      clearGlobalSearch,
      toggleBodyTextSearch,
      getScanToken: () => bodySearchScanToken,
      bumpScanToken: () => ++bodySearchScanToken,
      UNIFIED_SEARCH_PAGE_SIZE,
      MAX_RECENT_SEARCHES,
    };
  `;
  vm.runInNewContext(code, sandbox);
  sandbox.moduleExports.precomputeSearchFields(sandbox.state.data);
  return { rt: sandbox.moduleExports, storage };
}

test("index.html renders #globalShellSearch and #unifiedSearchPanel and consolidates #calSearchInput and #otherSearchInput", () => {
  assert.match(INDEX_HTML, /id="globalShellSearch"/);
  assert.match(INDEX_HTML, /id="globalSearchInput"/);
  assert.match(INDEX_HTML, /id="recentQueriesTray"/);
  assert.match(INDEX_HTML, /id="unifiedSearchPanel"/);
  assert.match(INDEX_HTML, /id="bodySearchToggle"/);
  assert.doesNotMatch(INDEX_HTML, /id="calSearchInput"/);
  assert.doesNotMatch(INDEX_HTML, /id="otherSearchInput"/);
});

test("unified search returns all publishable matches for acceptance queries with grouping and zero silent truncation", () => {
  const { rt } = loadUnifiedSearchRuntime({ todayOccIds: new Set([51]) });

  // 1. دعاء كميل (in todayOccIds -> classified in today group, not duplicated)
  const kumayl = rt.buildUnifiedSearchGroups("دعاء كميل");
  assert.ok(kumayl.total >= 1, "Expected at least 1 match for دعاء كميل");
  const kumaylToday = kumayl.groups.find(g => g.key === "today");
  assert.ok(kumaylToday.items.some(e => e.item.id === 51), "Expected دعاء كميل in today group when matching today");
  const totalAcrossGroups = kumayl.groups.reduce((s, g) => s + g.items.length, 0);
  assert.equal(totalAcrossGroups, kumayl.total, "Items must not be duplicated across groups");

  // 2. زيارة عاشوراء -> seasonal
  const ashura = rt.buildUnifiedSearchGroups("زيارة عاشوراء");
  assert.ok(ashura.total >= 5, `Expected >= 5 matches for زيارة عاشوراء, got ${ashura.total}`);
  const ashuraSeasonal = ashura.groups.find(g => g.key === "seasonal");
  assert.ok(ashuraSeasonal.items.length >= 5, "Expected زيارة عاشوراء items in seasonal group");

  // 3. دعاء العهد -> includes daily item 433
  const ahd = rt.buildUnifiedSearchGroups("دعاء العهد");
  assert.ok(ahd.total >= 1, `Expected >= 1 match for دعاء العهد, got ${ahd.total}`);
  const ahdDaily = ahd.groups.find(g => g.key === "daily");
  assert.ok(ahdDaily.items.some(e => e.item.id === 433), "Expected daily دعاء العهد (id 433) in daily group");

  // 4. دعاء التوسل -> returns all publishable matches without truncation
  const tawassul = rt.buildUnifiedSearchGroups("دعاء التوسل");
  assert.ok(tawassul.total >= 2, `Expected >= 2 matches for دعاء التوسل, got ${tawassul.total}`);

  // 5. Broad query دعاء -> >20 matches (zero silent truncation; per-section pagination exposes all)
  const duaAll = rt.buildUnifiedSearchGroups("دعاء");
  assert.ok(duaAll.total > 20, `Expected > 20 matches for دعاء, got ${duaAll.total}`);
  rt.runUnifiedSearchQuery("دعاء", { immediate: true });
  assert.equal(rt.domMap["#unifiedSearchPanel"].hidden, false);
  assert.equal(rt.domMap["#tab-times"].hidden, true);
  const undatedSection = rt.domMap["#unifiedSearchGroups"].children.find(c => c.dataset.group === "undated");
  assert.ok(undatedSection, "Expected undated section in DOM");
  const loadMoreWrap = undatedSection.children.find(c => c.className === "unified-load-more-wrap");
  assert.ok(loadMoreWrap, "Expected per-section load-more button when section exceeds page size");
  const initialCards = undatedSection.children[1].children.length;
  assert.equal(initialCards, rt.UNIFIED_SEARCH_PAGE_SIZE);
  // Click load more -> renders next page
  loadMoreWrap.children[0].onclick();
  const expandedSection = rt.domMap["#unifiedSearchGroups"].children.find(c => c.dataset.group === "undated");
  assert.equal(expandedSection.children[1].children.length, rt.UNIFIED_SEARCH_PAGE_SIZE * 2);
});

test("recent queries persist in localStorage, deduplicate normalized Arabic, cap at 8, and support single removal and clear-all", () => {
  const { rt, storage } = loadUnifiedSearchRuntime();
  for (let i = 1; i <= 10; i++) {
    rt.addRecentSearch(`دعاء رقم ${i}`);
  }
  assert.equal(rt.state.recentSearches.length, 8);
  assert.equal(rt.state.recentSearches[0], "دعاء رقم 10");
  assert.equal(rt.state.recentSearches[7], "دعاء رقم 3");

  // Deduplication with Arabic normalization (أ vs ا)
  rt.addRecentSearch("دعاء كميل");
  rt.addRecentSearch("دعاء كُميل");
  assert.equal(rt.state.recentSearches[0], "دعاء كُميل");
  assert.equal(rt.state.recentSearches.filter(q => q.includes("ميل")).length, 1);

  // Persisted to localStorage and reloads cleanly
  const reloaded = rt.loadRecentSearches();
  assert.equal(reloaded.length, 8);
  assert.equal(reloaded[0], "دعاء كُميل");
  assert.ok(storage.has("mafatih_recent_searches_v1"));

  // Individual removal
  rt.removeRecentSearch("دعاء كُميل");
  assert.equal(rt.state.recentSearches.length, 7);
  assert.ok(!rt.state.recentSearches.includes("دعاء كُميل"));

  // Clear all
  rt.clearAllRecentSearches();
  assert.equal(rt.state.recentSearches.length, 0);
  assert.equal(rt.domMap["#recentQueriesTray"].hidden, true);
});

test("extractHighlightedSnippet preserves Arabic diacritics and escapes HTML safely", () => {
  const { rt } = loadUnifiedSearchRuntime();
  const raw = "اللَّهُمَّ إِنِّي أَسْأَلُكَ بِرَحْمَتِكَ الَّتِي وَسِعَتْ كُلَّ شَيْءٍ <script>alert(1)</script>";
  const snippet = rt.extractHighlightedSnippet(raw, ["برحمتك", "التي"], 140);
  assert.match(snippet, /<mark class="search-hl">بِرَحْمَتِكَ الَّتِي<\/mark>/);
  assert.doesNotMatch(snippet, /<script>/);
  assert.match(snippet, /&lt;script&gt;/);
});

test("scanCachedDetailsForBodyMatches scans cached IDB details in chunks and cancels stale scans", async () => {
  const cachedDetails = {
    "51": { arabic_text: "اللَّهُمَّ إِنِّي أَسْأَلُكَ بِرَحْمَتِكَ الَّتِي وَسِعَتْ كُلَّ شَيْءٍ" },
    "433": { arabic_text: "اللَّهُمَّ رَبَّ النُّورِ الْعَظِيمِ وَرَبَّ الْكُرْسِيِّ الرَّفِيعِ" },
  };
  const { rt } = loadUnifiedSearchRuntime({ cachedDetails });
  const token = rt.bumpScanToken();
  const progressEvents = [];
  const res = await rt.scanCachedDetailsForBodyMatches(["النور", "العظيم"], new Set(), token, p => {
    progressEvents.push({ done: p.done, scanned: p.scanned, total: p.total, count: p.matches.size });
  });
  assert.equal(res.cancelled, false);
  assert.equal(res.totalScanned, 2);
  assert.equal(res.matches.has(433), true);
  assert.match(res.matches.get(433).snippetHtml, /<mark class="search-hl">/);
  assert.ok(progressEvents.some(e => e.done && e.count === 1));

  // Stale token cancels immediately
  const staleToken = rt.getScanToken();
  rt.bumpScanToken();
  const cancelledRes = await rt.scanCachedDetailsForBodyMatches(["النور"], new Set(), staleToken);
  assert.equal(cancelledRes.cancelled, true);
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v52 or newer", () => {
  const m = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "sw.js must define CACHE_NAME as mafatih-m3-vN");
  assert.ok(Number(m[1]) >= 52, `Expected mafatih-m3-v52+, got v${m[1]}`);
});
