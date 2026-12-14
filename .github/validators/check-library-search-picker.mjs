import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  DEFAULT_COLLECTION_ID,
  COLLECTIONS_KEY
} from "../../assets/js/state.js";
import {
  precomputeSearchFields,
  handleCrossTabStorageEvent
} from "../../assets/js/core-app.js";
import {
  DEED_PICKER_PAGE_SIZE,
  renderLibraryTab,
  openCollectionDeedPickerModal,
  setLibrarySearchQuery,
  getLibrarySearchQuery,
  filterLibraryItems
} from "../../assets/js/pages/library.js";

function createMemoryStorage() {
  const map = new Map();
  let writes = 0;
  return {
    map,
    resetWriteCount() { writes = 0; },
    getWriteCount() { return writes; },
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); writes++; },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function createMockElement(tagName, id = "") {
  const classes = new Set();
  const attrs = new Map();
  const children = [];
  let _innerHTML = "";
  const el = {
    tagName: String(tagName || "div").toUpperCase(),
    id,
    type: "",
    hidden: false,
    disabled: false,
    inert: false,
    value: "",
    textContent: "",
    dataset: {},
    style: {},
    onclick: null,
    oninput: null,
    focusCalls: 0,
    children,
    get className() { return Array.from(classes).join(" "); },
    set className(val) {
      classes.clear();
      String(val || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    },
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val || "");
      children.length = 0;
    },
    classList: {
      add(...cls) { cls.forEach(c => c && classes.add(c)); },
      remove(...cls) { cls.forEach(c => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return Boolean(force);
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") el.id = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); },
    appendChild(child) {
      if (!child) return child;
      if (child.__isFragment) {
        child.children.forEach(c => children.push(c));
        child.children.length = 0;
      } else {
        children.push(child);
      }
      return child;
    },
    focus() { el.focusCalls++; },
    click() { if (typeof el.onclick === "function") el.onclick(); },
    addEventListener() {},
    removeEventListener() {},
    querySelector(sel) {
      if (sel === ".lib-picker-item-check") return createMockElement("span");
      const all = el.querySelectorAll(sel);
      return all[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = node => {
        for (const c of node.children || []) {
          if (sel.startsWith(".") && c.classList && c.classList.contains(sel.slice(1))) out.push(c);
          else if (sel.startsWith("#") && c.id === sel.slice(1)) out.push(c);
          walk(c);
        }
      };
      walk(el);
      return out;
    }
  };
  return el;
}

function createMockLibraryDom() {
  const byId = new Map();
  const make = (id, tag = "div") => {
    const el = createMockElement(tag, id);
    byId.set(id, el);
    return el;
  };
  make("libraryTotalCount", "span");
  make("libraryQuickAddBtn", "button");
  make("libraryCollectionBar", "div");
  make("libraryCollectionManage", "div").hidden = true;
  make("librarySearchInput", "input");
  make("librarySearchClearBtn", "button").hidden = true;
  make("libraryCollectionGrid", "div");
  make("modalRoot", "div").hidden = true;
  make("modalDialog", "div");
  make("dlgTitle", "h3");
  make("dlgBody", "div");
  make("dlgCloseBtn", "button");
  make("dlgSourceBtn", "button").hidden = true;
  make("dlgSourcePopover", "div").hidden = true;
  make("notifPopover", "div").hidden = true;
  make("notifBtn", "button");
  make("readerView", "div").hidden = true;
  make("snack", "div").hidden = true;
  make("snackIcon", "svg");
  make("snackMsg", "span");
  make("snackActionBtn", "button").hidden = true;
  make("a11yStatus", "div");
  // Dynamic modal / empty-state elements queried by ID after innerHTML assignment
  const dynamicIds = [
    "libPickerSearchInput",
    "libPickerSearchClearBtn",
    "libPickerSelectedCount",
    "libPickerList",
    "libPickerFooter",
    "libPickerCount",
    "libPickerMoreBtn",
    "libPickerDoneBtn",
    "libraryAddDeedsBtn",
    "libraryRenameColBtn",
    "libraryDeleteColBtn",
    "libraryEmptyAddDeedsBtn",
    "libraryEmptyShowAllBtn",
    "libraryEmptyNewColBtn",
    "librarySearchResetBtn",
    "librarySearchPickerBtn"
  ];
  const dynamicEls = new Map();

  const findInTree = (root, id) => {
    for (const c of root.children || []) {
      if (c.id === id) return c;
      const found = findInTree(c, id);
      if (found) return found;
    }
    return null;
  };

  const doc = {
    activeElement: null,
    body: { dataset: { page: "library" }, style: {} },
    querySelector(sel) {
      if (typeof sel !== "string" || !sel.startsWith("#")) return null;
      const id = sel.slice(1);
      if (byId.has(id)) return byId.get(id);
      const fromBar = findInTree(byId.get("libraryCollectionBar"), id);
      if (fromBar) return fromBar;
      if (dynamicIds.includes(id)) {
        const htmlContainers = [
          byId.get("dlgBody").innerHTML,
          byId.get("libraryCollectionManage").innerHTML,
          byId.get("libraryCollectionGrid").innerHTML
        ].join("\n");
        if (htmlContainers.includes(`id="${id}"`)) {
          if (!dynamicEls.has(id)) dynamicEls.set(id, createMockElement("div", id));
          return dynamicEls.get(id);
        }
      }
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) { return createMockElement(tag); },
    createDocumentFragment() {
      return {
        __isFragment: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    }
  };
  return { byId, dynamicEls, doc };
}

export async function validateLibrarySearchPicker() {
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  // 1. Static preference & constraint checks
  const libraryHtml = readText("library.html");
  const libraryJs = readText("assets/js/pages/library.js");
  const libraryCss = readText("assets/css/library.css");

  assert(libraryHtml.includes("<title>مفاتيح الجنان — محفوظاتي</title>"), "library.html must remain named 'محفوظاتي'");
  assert(libraryHtml.includes('aria-label="محفوظاتي"'), "library.html #tab-library must keep aria-label='محفوظاتي'");

  // Strict preference: NO "قرئ مؤخراً" / Recently Read / Continue Reading shelf
  const forbiddenPatterns = [
    /قرئ\s*مؤخراً/,
    /أكمل\s*القراءة/,
    /recent-?reads/i,
    /recentReads/,
    /continue-?reading/i
  ];
  for (const re of forbiddenPatterns) {
    assert(!re.test(libraryHtml), `library.html must NOT re-add Recently Read / Continue Reading shelf (matched ${re})`);
    assert(!re.test(libraryJs), `assets/js/pages/library.js must NOT re-add Recently Read / Continue Reading shelf (matched ${re})`);
  }

  // Single non-duplicated counter
  const counterMatches = libraryHtml.match(/id="libraryTotalCount"/g) || [];
  assert(counterMatches.length === 1, `library.html must have exactly one #libraryTotalCount (found ${counterMatches.length})`);

  // Inline search bar & clear button markup
  assert(libraryHtml.includes('id="librarySearchInput"') && /<input[^>]*type="search"[^>]*id="librarySearchInput"/.test(libraryHtml), "library.html must include RTL type='search' #librarySearchInput");
  assert(libraryHtml.includes('id="librarySearchClearBtn"'), "library.html must include #librarySearchClearBtn");
  assert(libraryHtml.includes('id="libraryQuickAddBtn"'), "library.html must include #libraryQuickAddBtn");

  // Wiring checks in library.js
  for (const sym of ["normArSearch", "matchesAllTokens", "showModal", "resetSharedModalState", "toggleItemInCollection"]) {
    assert(libraryJs.includes(sym), `assets/js/pages/library.js must wire ${sym}`);
  }

  // 44px touch targets & overflow guard in library.css
  assert(/\.lib-search-input\{[^}]*min-height:44px/.test(libraryCss), ".lib-search-input must enforce 44px minimum touch target");
  assert(/\.lib-search-clear\{[^}]*min-width:44px[^}]*min-height:44px/.test(libraryCss), ".lib-search-clear must enforce 44px minimum touch target");
  assert(/\.lib-picker-item\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-item must enforce 44px minimum touch target");
  assert(/\.lib-picker-more-btn\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-more-btn must enforce 44px minimum touch target");
  assert(
    /@media\s*\(max-width:\s*519px\)\s*\{[^}]*\.lib-grouped-grid\s+\.two-col-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(libraryCss),
    "assets/css/library.css must define @media (max-width:519px) .lib-grouped-grid .two-col-grid { grid-template-columns: minmax(0,1fr) }"
  );
  const calendarCss = readText("assets/css/calendar.css");
  assert(
    !calendarCss.includes(".lib-grouped-grid"),
    "assets/css/calendar.css must NOT contain orphaned .lib-grouped-grid selector"
  );
  assert(
    /@media\s*\(max-width:\s*520px\)\s*\{[^}]*\.gs-grid\s*\{\s*grid-template-columns:\s*1fr\s*\}/.test(calendarCss),
    "assets/css/calendar.css must retain .gs-grid{grid-template-columns:1fr} inside @media (max-width:520px)"
  );

  // 2. Runtime behavior checks
  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const origRAF = globalThis.requestAnimationFrame;
  const prevState = {
    data: state.data,
    dataById: state.dataById,
    dataLoaded: state.dataLoaded,
    collections: state.collections,
    bookmarks: state.bookmarks,
    activeLibraryCollectionId: state.activeLibraryCollectionId,
    activeTab: state.activeTab,
    renderedLibrary: state.renderedTabs.library
  };

  try {
    const ls = createMemoryStorage();
    const { byId, dynamicEls, doc } = createMockLibraryDom();
    const rafQueue = [];
    globalThis.localStorage = ls;
    globalThis.document = doc;
    globalThis.requestAnimationFrame = cb => { rafQueue.push(cb); return rafQueue.length; };

    // Build 20 publishable catalog items so picker pagination (15/page) is exercised
    const sampleItems = [
      { id: 51, title: "دُعَاءُ كُمَيْل", type: "أدعية", main: "ليلة الجمعة", about: "دعاء معروف يقرأ ليلة الجمعة", entry_kind: "practice", content_status: "complete" },
      { id: 52, title: "زِيَارَةُ عَاشُورَاء", type: "زيارات", main: "زيارات الإمام الحسين", about: "زيارة مأثورة للإمام الحسين عليه السلام", entry_kind: "practice", content_status: "complete" },
      { id: 53, title: "تَعْقِيبُ صَلَاةِ الفَجْر", type: "تعقيبات", main: "التعقيبات", about: "تعقيب بعد صلاة الصبح", entry_kind: "practice", content_status: "complete" }
    ];
    for (let i = 4; i <= 20; i++) {
      sampleItems.push({
        id: 100 + i,
        title: `دعاء يومي رقم ${i}`,
        type: "أدعية",
        main: "الأدعية اليومية",
        about: `وصف عمل رقم ${i}`,
        entry_kind: "practice",
        content_status: "complete"
      });
    }
    precomputeSearchFields(sampleItems);

    state.data = sampleItems;
    state.dataById = new Map(sampleItems.map(it => [Number(it.id), it]));
    state.dataLoaded = true;
    state.activeTab = "library";
    state.renderedTabs.library = true;
    state.activeLibraryCollectionId = "all";
    state.collections = [
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51] }
    ];
    state.bookmarks = [51, 52, 53];
    ls.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
    setLibrarySearchQuery("");

    // 2a. Initial render groups saved items by act type (3 distinct types)
    renderLibraryTab();
    const grid = byId.get("libraryCollectionGrid");
    assert(byId.get("libraryTotalCount").textContent === "3", `Expected total count 3, got ${byId.get("libraryTotalCount").textContent}`);
    assert(grid.children.length === 3 && grid.children.every(c => c.classList.contains("lib-type-group")), "Saved items must remain grouped by act type (.lib-type-group)");
    assert(byId.get("librarySearchClearBtn").hidden === true, "Clear button must be hidden when search query is empty");

    // 2b. Inline Arabic-normalized search (unvocalized + taa marbuta variant)
    const filteredDirect = filterLibraryItems(sampleItems.slice(0, 3), "زياره عاشوراء");
    assert(filteredDirect.length === 1 && filteredDirect[0].id === 52, "filterLibraryItems must match diacritic/taa-marbuta normalized Arabic");

    const searchInput = byId.get("librarySearchInput");
    searchInput.value = "دعاء كميل";
    searchInput.oninput({ target: searchInput });
    assert(getLibrarySearchQuery() === "دعاء كميل", "Search input handler must update librarySearchQuery");
    assert(byId.get("librarySearchClearBtn").hidden === false, "Clear button must be visible for non-empty query");
    assert(byId.get("libraryTotalCount").textContent === "1", `Expected filtered count 1, got ${byId.get("libraryTotalCount").textContent}`);
    assert(grid.children.length === 1 && grid.children[0].classList.contains("lib-type-group"), "Filtered results must remain grouped by act type");

    // 2c. Zero-matches search renders clean Arabic empty state with reset & picker buttons
    searchInput.value = "نص غير موجود نهائيا";
    searchInput.oninput({ target: searchInput });
    assert(grid.innerHTML.includes('id="librarySearchNoMatches"'), "Zero-match search must render #librarySearchNoMatches");
    assert(grid.innerHTML.includes('id="librarySearchResetBtn"'), "Zero-match search must include clear search button");
    assert(grid.innerHTML.includes('id="librarySearchPickerBtn"'), "Zero-match search must include open deed picker button");

    // 2d. Clear search button restores full collection and focuses #librarySearchInput
    const prevFocus = searchInput.focusCalls;
    byId.get("librarySearchClearBtn").click();
    assert(getLibrarySearchQuery() === "", "Clear button must reset search query");
    assert(byId.get("libraryTotalCount").textContent === "3", "Clear button must restore all 3 saved items");
    assert(searchInput.focusCalls > prevFocus, "Clear button must restore focus to #librarySearchInput");

    // 2e. Custom collection manage bar includes #libraryAddDeedsBtn
    state.activeLibraryCollectionId = "col-friday";
    renderLibraryTab();
    assert(byId.get("libraryCollectionManage").hidden === false, "Custom collection must show #libraryCollectionManage");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryAddDeedsBtn"'), "Custom collection manage bar must include #libraryAddDeedsBtn");

    // 2f. Inline Collection Deed Picker modal: pagination (15/page + عرض المزيد), search, and toggleItemInCollection
    openCollectionDeedPickerModal(state.collections[1], byId.get("libraryQuickAddBtn"));
    assert(byId.get("modalRoot").hidden === false, "openCollectionDeedPickerModal must open shared modal via showModal");
    const pickerList = dynamicEls.get("libPickerList");
    const pickerMoreBtn = dynamicEls.get("libPickerMoreBtn");
    assert(pickerList.children.length === DEED_PICKER_PAGE_SIZE, `Expected first page to show ${DEED_PICKER_PAGE_SIZE} items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === false, "Picker with 20 items must show 'عرض المزيد' button");

    // Load more -> shows all 20 items
    pickerMoreBtn.click();
    assert(pickerList.children.length === 20, `Expected 'عرض المزيد' to load all 20 items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === true, "'عرض المزيد' button must hide once all items are shown");

    // Search inside picker for زياره عاشوراء -> toggle membership in col-friday
    const pickerSearch = dynamicEls.get("libPickerSearchInput");
    pickerSearch.value = "زياره عاشوراء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 1, `Expected 1 picker match for 'زياره عاشوراء', got ${pickerList.children.length}`);
    const ashuraRow = pickerList.children[0];
    assert(ashuraRow.getAttribute("aria-checked") === "false", "Ziyarat Ashura should start unchecked in col-friday");
    ashuraRow.click();
    assert(ashuraRow.getAttribute("aria-checked") === "true", "Clicking picker row must check item");
    const persistedCols = JSON.parse(ls.getItem(COLLECTIONS_KEY) || "[]");
    const persistedFriday = persistedCols.find(c => c.id === "col-friday");
    assert(persistedFriday && persistedFriday.items.includes(52), "Toggling item in picker must persist to localStorage immediately");
    assert(byId.get("libraryTotalCount").textContent === "2", "Toggling item in picker must update library count live");

    // 2g. Cross-tab storage sync preserves zero write-backs and updates library
    ls.resetWriteCount();
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51, 52, 53] }
    ]));
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    while (rafQueue.length) rafQueue.shift()();
    assert(ls.getWriteCount() === 0, `Cross-tab storage sync must not write back (writes=${ls.getWriteCount()})`);
    assert(byId.get("libraryTotalCount").textContent === "3", "Cross-tab storage sync must re-render active collection count to 3");
  } finally {
    setLibrarySearchQuery("");
    state.data = prevState.data;
    state.dataById = prevState.dataById;
    state.dataLoaded = prevState.dataLoaded;
    state.collections = prevState.collections;
    state.bookmarks = prevState.bookmarks;
    state.activeLibraryCollectionId = prevState.activeLibraryCollectionId;
    state.activeTab = prevState.activeTab;
    state.renderedTabs.library = prevState.renderedLibrary;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origRAF === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = origRAF;
  }

  // 3. Cache bust consistency (v135+)
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 135, `sw.js CACHE_NAME must be mafatih-m3-v135 or newer (got ${cacheVer})`);
  const prevVer = cacheVer - 1;
  assert(!swSrc.includes(`?v=${prevVer}`), `sw.js must not contain stale ?v=${prevVer}`);
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
    assert(!htmlSrc.includes(`?v=${prevVer}`), `${htmlFile} must not contain stale ?v=${prevVer}`);
  }

  return {
    ok: errors.length === 0,
    name: "library-search-picker",
    summary: "No Recently Read shelf re-added, inline RTL Arabic search + grouped results + zero-match empty state, paginated Collection Deed Picker (15/page + toggleItemInCollection), cross-tab sync, and v135 cache bust verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateLibrarySearchPicker();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
