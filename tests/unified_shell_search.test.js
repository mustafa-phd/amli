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
const APP_JS = SOURCES.js;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const HTML_PAGES = ["index.html", "calendar.html", "other.html", "library.html", "tracker.html", "settings.html"];

function loadGlobalSearchEnhancementsRuntime({ items = indexDataset, cachedDetails = {} } = {}) {
  const predStart = APP_JS.indexOf("function isPublishablePractice(");
  const predEnd = APP_JS.indexOf("function resolveAnchorTime(");
  const searchStart = APP_JS.indexOf("function normAr(");
  const searchEnd = APP_JS.indexOf("function renderDataPending(");
  const escStart = APP_JS.indexOf("function escapeHtml(");
  const escEnd = APP_JS.indexOf("\n}\n", escStart) + 3;
  const modalStart = APP_JS.indexOf("/* Global Search Modal (#globalSearchModalRoot) */");
  const modalEnd = APP_JS.indexOf("/* On-Demand Detail Loading");

  assert.ok(predStart !== -1 && predEnd > predStart, "Could not locate practice predicates");
  assert.ok(searchStart !== -1 && searchEnd > searchStart, "Could not locate search helpers");
  assert.ok(escStart !== -1 && escEnd > escStart, "Could not locate escapeHtml");
  assert.ok(modalStart !== -1 && modalEnd > modalStart, "Could not locate global search modal block");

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
      inert: false,
      focused: false,
      isConnected: true,
      dataset: {},
      attrs: {},
      children: [],
      onclick: null,
      oninput: null,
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
        if (child && child.tagName === "FRAGMENT" && Array.isArray(child.children)) {
          this.children.push(...child.children);
        } else {
          this.children.push(child);
        }
        return child;
      },
      addEventListener(type, fn) {
        this.listeners[type] = this.listeners[type] || [];
        this.listeners[type].push(fn);
      },
      focus() {
        this.focused = true;
      },
    };
    return el;
  }

  const domMap = {
    "#globalSearchModalRoot": Object.assign(makeEl("div", "globalSearchModalRoot"), { hidden: true }),
    "#globalSearchDialog": makeEl("div", "globalSearchDialog"),
    "#globalSearchBtn": makeEl("button", "globalSearchBtn"),
    "#globalSearchCloseBtn": makeEl("button", "globalSearchCloseBtn"),
    "#globalSearchScrim": makeEl("div", "globalSearchScrim"),
    "#globalSearchInput": makeEl("input", "globalSearchInput"),
    "#clearGlobalSearch": Object.assign(makeEl("button", "clearGlobalSearch"), { hidden: true }),
    "#recentQueriesTray": Object.assign(makeEl("div", "recentQueriesTray"), { hidden: true }),
    "#recentQueriesList": makeEl("div", "recentQueriesList"),
    "#clearAllRecentQueriesBtn": makeEl("button", "clearAllRecentQueriesBtn"),
    "#globalSearchChips": makeEl("div", "globalSearchChips"),
    "#globalSearchCount": makeEl("span", "globalSearchCount"),
    "#bodySearchToggle": makeEl("button", "bodySearchToggle"),
    "#bodySearchStatus": Object.assign(makeEl("p", "bodySearchStatus"), { hidden: true }),
    "#globalSearchGrid": makeEl("div", "globalSearchGrid"),
    "#globalSearchLoadMoreBtn": Object.assign(makeEl("button", "globalSearchLoadMoreBtn"), { hidden: true }),
  };

  const clonedItems = items.map(it => ({ ...it }));
  const idbDetails = new Map(Object.entries(cachedDetails).map(([k, v]) => [String(k), v]));

  const sandbox = {
    domMap,
    announcements,
    openedReaderItems,
    GLOBAL_SEARCH_PAGE_SIZE: 25,
    HTMLElement: Object,
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: k => { storage.delete(k); },
    },
    state: {
      data: clonedItems,
      dataLoaded: true,
      hijri: { year: 1448, month: 7, day: 1 },
      globalSearch: "",
      globalSearchTemporal: "all",
      globalSearchLimit: 25,
      bodyTextSearchEnabled: false,
      recentSearches: [],
    },
    $: sel => domMap[sel] || null,
    $$: () => [],
    document: {
      activeElement: null,
      createElement: tag => makeEl(tag),
      createDocumentFragment: () => makeEl("fragment"),
      addEventListener: () => {},
    },
    setTimeout,
    clearTimeout,
    itemDetailCache: new Map(),
    readCachedDetailKeysFromIdb: async () => Array.from(idbDetails.keys()),
    readDetailFromIdb: async key => idbDetails.get(String(key)) || null,
    openItemReader: (it, opts) => {
      openedReaderItems.push({ id: it.id, title: it.title, opts });
    },
    renderDataPending: () => {},
    closeHeaderPopovers: () => {},
    dismissToast: () => {},
    setBackgroundInert: () => {},
    isAnyOverlayOpen: () => false,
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
    ${APP_JS.slice(modalStart, modalEnd)}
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
      renderRecentQueriesTray,
      showRecentQueriesTray,
      hideRecentQueriesTray,
      extractHighlightedSnippet,
      scanCachedDetailsForBodyMatches,
      renderGlobalSearchResults,
      toggleBodyTextSearch,
      getScanToken: () => bodySearchScanToken,
      bumpScanToken: () => ++bodySearchScanToken,
      MAX_RECENT_SEARCHES,
    };
  `;
  vm.runInNewContext(code, sandbox);
  sandbox.moduleExports.precomputeSearchFields(sandbox.state.data);
  return { rt: sandbox.moduleExports, storage };
}

test("all 6 static HTML pages wire recent queries tray and cached body-text search inside #globalSearchModalRoot without duplicate search inputs", () => {
  const swMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(swMatch, "sw.js must define CACHE_NAME as mafatih-m3-vN");
  const ver = swMatch[1];
  assert.ok(Number(ver) >= 60, `Expected mafatih-m3-v60 or newer, got v${ver}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  const hashedCss = manifest["styles.css"];
  const hashedMain = manifest["js/main.js"];

  for (const page of HTML_PAGES) {
    const html = fs.readFileSync(path.join(ROOT, page), "utf8");
    const inputMatches = html.match(/id="globalSearchInput"/g) || [];
    assert.equal(inputMatches.length, 1, `${page} must have exactly one #globalSearchInput`);
    assert.match(html, /id="globalSearchBtn"/, `${page} must include #globalSearchBtn`);
    assert.match(html, /id="globalSearchModalRoot"/, `${page} must include #globalSearchModalRoot`);
    assert.match(html, /id="recentQueriesTray"/, `${page} must include #recentQueriesTray`);
    assert.match(html, /id="clearAllRecentQueriesBtn"/, `${page} must include #clearAllRecentQueriesBtn`);
    assert.match(html, /id="bodySearchToggle"[^>]*role="switch"/, `${page} must include #bodySearchToggle switch`);
    assert.match(html, /id="bodySearchStatus"/, `${page} must include #bodySearchStatus`);
    assert.doesNotMatch(html, /id="headerBrandLocBtn"/, `${page} must not duplicate #headerBrandLocBtn in top header`);
    assert.match(html, /id="bottomNav"/, `${page} must preserve #bottomNav`);
    assert.ok(html.includes(`href="${hashedCss}"`), `${page} must reference ${hashedCss}`);
    assert.ok(html.includes(`src="${hashedMain}"`), `${page} must reference ${hashedMain}`);
  }
});

test("recent queries persist in localStorage, deduplicate Arabic variants, cap at 8, and support single removal and clear-all", () => {
  const { rt, storage } = loadGlobalSearchEnhancementsRuntime();

  rt.addRecentSearch("دعاء كميل");
  rt.addRecentSearch("زيارة عاشوراء");
  rt.addRecentSearch("دُعَاء كُمَيْل"); // diacritic variant deduplicates & promotes to top
  assert.equal(rt.state.recentSearches.length, 2);
  assert.equal(rt.state.recentSearches[0], "دُعَاء كُمَيْل");

  for (let i = 1; i <= 10; i++) {
    rt.addRecentSearch(`بحث رقم ${i}`);
  }
  assert.equal(rt.state.recentSearches.length, rt.MAX_RECENT_SEARCHES);
  assert.equal(rt.state.recentSearches[0], "بحث رقم 10");

  const reloaded = rt.loadRecentSearches();
  assert.equal(reloaded.length, 8);
  assert.equal(reloaded[0], "بحث رقم 10");

  rt.removeRecentSearch("بحث رقم 10");
  assert.equal(rt.state.recentSearches.length, 7);
  assert.equal(rt.state.recentSearches[0], "بحث رقم 9");

  rt.clearAllRecentSearches();
  assert.equal(rt.state.recentSearches.length, 0);
  assert.equal(storage.get("mafatih_recent_searches_v1"), "[]");
  assert.equal(rt.domMap["#recentQueriesTray"].hidden, true);
});

test("extractHighlightedSnippet preserves Arabic diacritics and safely escapes HTML", () => {
  const { rt } = loadGlobalSearchEnhancementsRuntime();
  const raw = "بِسْمِ اللّهِ الرَّحْمنِ الرَّحِيمِ <script>alert(1)</script> اللّهُمَّ إِنِّي أَسْأَلُكَ بِرَحْمَتِكَ الَّتِي وَسِعَتْ كُلَّ شَيْءٍ";
  const snippet = rt.extractHighlightedSnippet(raw, ["برحمتك", "التي"], 120);
  assert.ok(snippet.includes('<mark class="search-hl">بِرَحْمَتِكَ الَّتِي</mark>'), `Expected diacritic-preserving highlight, got: ${snippet}`);
  assert.ok(!snippet.includes("<script>"), "Snippet must escape HTML tags");
});

test("cached body-text search scans cached details in chunks with cancellation support and renders highlighted snippets", async () => {
  const sampleItem = indexDataset.find(it => it.id === 51) || indexDataset[0];
  const cachedDetails = {
    [sampleItem.id]: {
      id: sampleItem.id,
      arabic_text: "اللّهُمَّ إِنِّي أَسْأَلُكَ بِقُوَّتِكَ الَّتِي قَهَرْتَ بِهَا كُلَّ شَيْءٍ وَخَضَعَ لَهَا كُلُّ شَيْءٍ",
    },
  };
  const { rt } = loadGlobalSearchEnhancementsRuntime({ cachedDetails });

  const token1 = rt.bumpScanToken();
  const progressEvents = [];
  const res = await rt.scanCachedDetailsForBodyMatches(["بقوتك", "التي"], new Set(), token1, ev => {
    progressEvents.push({ done: ev.done, count: ev.matches.size });
  });
  assert.equal(res.cancelled, false);
  assert.equal(res.totalScanned, 1);
  assert.equal(res.matches.has(sampleItem.id), true);
  assert.ok(res.matches.get(sampleItem.id).snippetHtml.includes('<mark class="search-hl">بِقُوَّتِكَ الَّتِي</mark>'));
  assert.ok(progressEvents.some(e => e.done && e.count === 1));

  // Verify cancellation when a newer scan token supersedes an older scan
  const staleToken = rt.bumpScanToken();
  rt.bumpScanToken();
  const cancelledRes = await rt.scanCachedDetailsForBodyMatches(["بقوتك"], new Set(), staleToken);
  assert.equal(cancelledRes.cancelled, true);
});
