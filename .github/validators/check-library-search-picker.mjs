import { runCli, readText, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage } from "./lib/mocks.mjs";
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
  LIBRARY_GRID_PAGE_SIZE,
  renderLibraryTab,
  openCollectionDeedPickerModal,
  setLibrarySearchQuery,
  getLibrarySearchQuery,
  filterLibraryItems
} from "../../assets/js/pages/library.js";

function createMockLibraryDom() {
  return createMockDocument({
    page: "library",
    elements: [
      ["libraryQuickAddBtn", "button"],
      ["libraryNewColBtn", "button"],
      ["libraryCollectionBar", "div"],
      ["libraryCollectionManage", "div", { hidden: true }],
      ["librarySearchInput", "input"],
      ["librarySearchClearBtn", "button", { hidden: true }],
      ["libraryCollectionGrid", "div"],
      ["modalRoot", "div", { hidden: true }],
      ["modalDialog", "div"],
      ["dlgTitle", "h3"],
      ["dlgBody", "div"],
      ["dlgCloseBtn", "button"],
      ["dlgSourceBtn", "button", { hidden: true }],
      ["dlgSourcePopover", "div", { hidden: true }],
      ["notifPopover", "div", { hidden: true }],
      ["notifBtn", "button"],
      ["readerView", "div", { hidden: true }],
      ["snack", "div", { hidden: true }],
      ["snackIcon", "svg"],
      ["snackMsg", "span"],
      ["snackActionBtn", "button", { hidden: true }],
      ["a11yStatus", "div"]
    ],
    treeRoots: ["libraryCollectionBar"],
    dynamicIds: [
      "libPickerSearchInput",
      "libPickerSearchClearBtn",
      "libPickerSelectedCount",
      "libPickerList",
      "libPickerFooter",
      "libPickerCount",
      "libPickerMoreBtn",
      "libPickerDoneBtn",
      "libraryRenameColBtn",
      "libraryDeleteColBtn",
      "libraryEmptyAddDeedsBtn",
      "libraryEmptyShowAllBtn",
      "libraryEmptyNewColBtn",
      "librarySearchResetBtn",
      "librarySearchPickerBtn"
    ],
    dynamicContainers: ["dlgBody", "libraryCollectionManage", "libraryCollectionGrid"],
    elementOptions: {
      querySelector(_el, sel) {
        if (sel === ".lib-picker-item-check") return createMockElement("span");
        return undefined;
      }
    }
  });
}

export async function validateLibrarySearchPicker() {
  const { errors, assert } = createAssert();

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

  // Top-left #libraryTotalCount counter pill must be removed (user preference)
  assert(!libraryHtml.includes('id="libraryTotalCount"'), "library.html must NOT include top-left #libraryTotalCount counter pill");
  assert(!libraryCss.includes(".lib-counter-pill"), "assets/css/library.css must NOT include unused .lib-counter-pill rule");

  // Inline search bar & clear button markup
  assert(libraryHtml.includes('id="librarySearchInput"') && /<input[^>]*type="search"[^>]*id="librarySearchInput"/.test(libraryHtml), "library.html must include RTL type='search' #librarySearchInput");
  assert(libraryHtml.includes('id="librarySearchClearBtn"'), "library.html must include #librarySearchClearBtn");
  assert(libraryHtml.includes('id="libraryQuickAddBtn"'), "library.html must include #libraryQuickAddBtn");
  assert(
    /<div class="lib-head-actions">[\s\S]*?id="libraryNewColBtn"[\s\S]*?<\/div>/.test(libraryHtml),
    "library.html must place static #libraryNewColBtn inside .lib-head-actions"
  );
  assert(
    !libraryJs.includes('addBtn.id = "libraryNewColBtn"'),
    "assets/js/pages/library.js must bind static #libraryNewColBtn instead of appending it inside #libraryCollectionBar"
  );
  assert(
    libraryCss.includes(".lib-col-bar.is-overflow-start") &&
    libraryCss.includes(".lib-col-bar.is-overflow-end") &&
    libraryCss.includes("mask-image:") &&
    !libraryCss.includes(".lib-col-add-btn"),
    "assets/css/library.css must define RTL mask-image overflow fades on .lib-col-bar and remove unused .lib-col-add-btn"
  );

  // Wiring checks in library.js
  for (const sym of ["normArSearch", "matchesAllTokens", "showModal", "resetSharedModalState", "toggleItemInCollection"]) {
    assert(libraryJs.includes(sym), `assets/js/pages/library.js must wire ${sym}`);
  }
  const coreAppJs = readText("assets/js/core-app.js");
  assert(
    coreAppJs.includes("options.initialFocusEl"),
    "assets/js/core-app.js showModal() must support options.initialFocusEl"
  );
  assert(
    /renderLibraryTab\(\);\s*closeModal\(\{\s*fallbackFocusTarget:\s*\(\)\s*=>\s*\$\("#libraryRenameColBtn"\)\s*\|\|\s*\$\("#libraryQuickAddBtn"\)\s*\}\);/.test(libraryJs),
    "assets/js/pages/library.js openCollectionNameModal must call renderLibraryTab() before closeModal({ fallbackFocusTarget })"
  );
  assert(
    libraryJs.includes("initialFocusEl: input") && libraryJs.includes("initialFocusEl: searchInput"),
    "assets/js/pages/library.js must pass initialFocusEl to showModal in openCollectionNameModal and openCollectionDeedPickerModal"
  );

  // 44px touch targets & shared .sbar reuse in base.css / library.css
  const baseCss = readText("assets/css/base.css");
  assert(
    /<div class="sbar lib-sbar"[^>]*role="search"/.test(libraryHtml),
    "library.html must reuse shared .sbar (.sbar.lib-sbar) for the main search bar"
  );
  assert(
    /<div class="sbar lib-picker-search-wrap"[^>]*role="search"/.test(libraryJs),
    "assets/js/pages/library.js must reuse shared .sbar (.sbar.lib-picker-search-wrap) for the picker search bar"
  );
  assert(
    !/\.lib-search-/.test(libraryCss),
    "assets/css/library.css must not duplicate .lib-search-* rules"
  );
  assert(/\.sbar input\{[^}]*min-height:44px/.test(baseCss), "assets/css/base.css .sbar input must enforce 44px minimum touch target");
  assert(/\.icon-btn\{[^}]*width:44px[^}]*height:44px/.test(baseCss), "assets/css/base.css .icon-btn must enforce 44px minimum touch target");
  assert(
    /\.lib-picker-list\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/.test(libraryCss),
    "assets/css/library.css must set flex-shrink:0 on .lib-picker-list>* so wrapped picker rows never clip vertically"
  );
  assert(/\.lib-picker-item\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-item must enforce 44px minimum touch target");
  assert(/\.lib-picker-more-btn\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-more-btn must enforce 44px minimum touch target");
  assert(
    /\.lib-grouped-grid\s+\.two-col-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(libraryCss) &&
    !/media\s*\(max-width:\s*519px\)\s*\{[^}]*\.lib-grouped-grid\s+\.two-col-grid/.test(libraryCss),
    "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"
  );
  assert(
    /\.lib-grouped-grid\s+\.card-remove-btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px[^}]*overflow:\s*visible/.test(libraryCss) &&
    /\.lib-grouped-grid\s+\.card-remove-btn::after\s*\{[^}]*inset:\s*-6px/.test(libraryCss),
    "assets/css/library.css must style .card-remove-btn as a compact 32x32 button with overflow:visible and a ::after inset:-6px 44x44 touch target"
  );
  assert(
    /\.lib-grouped-grid\s+\.lib-card-wrap\s*\{[^}]*content-visibility:\s*auto[^}]*contain-intrinsic-size:\s*auto\s+108px/.test(libraryCss),
    "assets/css/library.css must set content-visibility:auto and contain-intrinsic-size:auto 108px on .lib-grouped-grid .lib-card-wrap"
  );
  assert(
    LIBRARY_GRID_PAGE_SIZE === 16,
    `LIBRARY_GRID_PAGE_SIZE must be 16 (got ${LIBRARY_GRID_PAGE_SIZE})`
  );
  const deedModalJs = readText("assets/js/deed-modal.js");
  assert(
    deedModalJs.includes("renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)"),
    "assets/js/deed-modal.js must pass prog as progOverride to renderProgressBadgeHtml"
  );
  assert(
    !libraryJs.includes("verify-badge"),
    "assets/js/pages/library.js must not load verify-badge styles when library cards omit verification badges"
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
  withMockEnv(
    {
      globalKeys: ["document", "localStorage", "requestAnimationFrame", "ResizeObserver", "window"],
      state: [
        "data", "dataById", "dataLoaded", "collections", "bookmarks",
        "activeLibraryCollectionId", "activeTab", "renderedTabs"
      ],
      cleanup() {
        setLibrarySearchQuery("");
      }
    },
    () => {
    const ls = createMockStorage();
    const { byId, dynamicEls, doc } = createMockLibraryDom();
    const rafQueue = [];
    const flushRaf = () => {
      while (rafQueue.length) rafQueue.shift()();
    };
    const resizeObservers = [];
    class MockResizeObserver {
      constructor(cb) {
        this.cb = cb;
        this.observed = [];
        this.disconnected = false;
        resizeObservers.push(this);
      }
      observe(el) {
        this.observed.push(el);
      }
      disconnect() {
        this.disconnected = true;
      }
      trigger() {
        if (!this.disconnected) this.cb();
      }
    }
    const windowListeners = new Map();
    globalThis.localStorage = ls;
    globalThis.document = doc;
    globalThis.requestAnimationFrame = cb => { rafQueue.push(cb); return rafQueue.length; };
    globalThis.ResizeObserver = MockResizeObserver;
    globalThis.window = {
      addEventListener(type, fn, opts) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push({ fn, opts });
      }
    };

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
    flushRaf();
    const grid = byId.get("libraryCollectionGrid");
    const colBar = byId.get("libraryCollectionBar");
    const newColBtn = byId.get("libraryNewColBtn");
    assert(colBar.children[0].innerHTML.includes(">3<"), `Expected 'الكل' chip count 3, got ${colBar.children[0].innerHTML}`);
    assert(grid.children.length === 3 && grid.children.every(c => c.classList.contains("lib-type-group")), "Saved items must remain grouped by act type (.lib-type-group)");
    assert(byId.get("librarySearchClearBtn").hidden === true, "Clear button must be hidden when search query is empty");
    assert(
      colBar.children.length === 3 && colBar.children.every(c => c.id !== "libraryNewColBtn"),
      `#libraryCollectionBar must render only collection chips (expected 3, got ${colBar.children.length})`
    );
    assert(typeof newColBtn.onclick === "function", "Static #libraryNewColBtn must be wired to openCreateCollectionModal");
    assert(
      resizeObservers.length === 1 && resizeObservers[0].observed.includes(colBar),
      "bindCollectionBarOverflow must attach a single ResizeObserver on #libraryCollectionBar"
    );
    assert(
      !windowListeners.has("resize"),
      "bindCollectionBarOverflow must not attach window.resize when ResizeObserver is available"
    );

    // 2a-perf. Verify DOM writes complete before rAF geometry reads and bursts coalesce per frame
    let geomScrollW = 520;
    let geomClientW = 280;
    let geomScrollL = 0;
    let geomReadCount = 0;
    Object.defineProperties(colBar, {
      scrollWidth: {
        configurable: true,
        get() { geomReadCount += 1; return geomScrollW; },
        set(v) { geomScrollW = v; }
      },
      clientWidth: {
        configurable: true,
        get() { geomReadCount += 1; return geomClientW; },
        set(v) { geomClientW = v; }
      },
      scrollLeft: {
        configurable: true,
        get() { geomReadCount += 1; return geomScrollL; },
        set(v) { geomScrollL = v; }
      }
    });

    geomReadCount = 0;
    renderLibraryTab();
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `renderLibraryTab must finish all DOM writes before reading colBar geometry (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    const activeChipAfterRender = colBar.children.find(c => c.classList.contains("active"));
    assert(
      activeChipAfterRender && activeChipAfterRender.scrollIntoViewCalls === 0,
      "renderLibraryTab must defer activeChip.scrollIntoView until the post-render rAF callback"
    );
    flushRaf();
    assert(
      geomReadCount === 3 && activeChipAfterRender.scrollIntoViewCalls === 1,
      `Post-render rAF must perform 3 geometry reads and 1 scrollIntoView (reads=${geomReadCount}, scrollIntoView=${activeChipAfterRender?.scrollIntoViewCalls})`
    );
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle .is-overflow-end when overflowing at scrollLeft=0"
    );

    // Scroll burst (10 events) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -120;
    for (let i = 0; i < 10; i++) {
      for (const fn of (colBar.listeners.get("scroll") || [])) fn();
    }
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `Scroll burst must coalesce to 1 rAF with 0 synchronous geometry reads (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    flushRaf();
    assert(
      geomReadCount === 3,
      `Coalesced scroll burst must execute 1 updateCollectionBarOverflow pass (3 reads, got ${geomReadCount})`
    );
    assert(
      colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle both overflow fade classes while scrolled mid-bar in RTL"
    );

    // ResizeObserver burst (10 triggers) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -240;
    for (let i = 0; i < 10; i++) {
      resizeObservers[0].trigger();
    }
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `ResizeObserver burst must coalesce to 1 rAF (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    flushRaf();
    assert(
      geomReadCount === 3 && colBar.classList.contains("is-overflow-start") && !colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle only .is-overflow-start when scrolled to the trailing edge in RTL"
    );

    // Threshold check (offset <= 2 does not set is-overflow-start)
    colBar.scrollLeft = -2;
    resizeObservers[0].trigger();
    flushRaf();
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must keep RTL 2px overflow threshold intact"
    );

    // Disconnected stale activeChip must be skipped on flush
    renderLibraryTab();
    const staleChip = colBar.children.find(c => c.classList.contains("active"));
    staleChip.remove();
    flushRaf();
    assert(
      staleChip.scrollIntoViewCalls === 0,
      "Disconnected activeChip (isConnected === false) must not call scrollIntoView in rAF flush"
    );
    globalThis.window = undefined;

    // 2b. Inline Arabic-normalized search (unvocalized + taa marbuta variant)
    const filteredDirect = filterLibraryItems(sampleItems.slice(0, 3), "زياره عاشوراء");
    assert(filteredDirect.length === 1 && filteredDirect[0].id === 52, "filterLibraryItems must match diacritic/taa-marbuta normalized Arabic");

    const searchInput = byId.get("librarySearchInput");
    const initialDuaGroup = grid.children.find(g => g.children[0]?.innerHTML?.includes("أدعية"));
    const initialKumaylCard = initialDuaGroup ? initialDuaGroup.children[1]?.children?.[0] : null;
    assert(Boolean(initialKumaylCard), "Initial render must produce a card node for Dua Kumayl");
    searchInput.value = "دعاء كميل";
    searchInput.oninput({ target: searchInput });
    assert(getLibrarySearchQuery() === "دعاء كميل", "Search input handler must update librarySearchQuery");
    assert(byId.get("librarySearchClearBtn").hidden === false, "Clear button must be visible for non-empty query");
    assert(grid.children.length === 1 && grid.children[0].classList.contains("lib-type-group"), "Filtered results must remain grouped by act type");
    const reusedKumaylCard = grid.children[0]?.children?.[1]?.children?.[0];
    assert(
      reusedKumaylCard === initialKumaylCard,
      "gridOnly search update must reuse the cached .lib-card-wrap DOM node instead of rebuilding it"
    );
    const groupNodeBeforeNoop = grid.children[0];
    renderLibraryTab({ gridOnly: true });
    assert(
      grid.children[0] === groupNodeBeforeNoop,
      "Unchanged gridOnly slice signature must skip rebuilding group DOM nodes"
    );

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
    assert(grid.children.length === 3, "Clear button must restore all 3 saved item groups");
    assert(searchInput.focusCalls > prevFocus, "Clear button must restore focus to #librarySearchInput");

    // 2e. Custom collection manage bar omits duplicate #libraryAddDeedsBtn and keeps rename/delete
    state.activeLibraryCollectionId = "col-friday";
    renderLibraryTab();
    flushRaf();
    assert(byId.get("libraryCollectionManage").hidden === false, "Custom collection must show #libraryCollectionManage");
    assert(!byId.get("libraryCollectionManage").innerHTML.includes('id="libraryAddDeedsBtn"'), "Custom collection manage bar must NOT include duplicate #libraryAddDeedsBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryRenameColBtn"'), "Custom collection manage bar must keep #libraryRenameColBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryDeleteColBtn"'), "Custom collection manage bar must keep #libraryDeleteColBtn");

    // 2e-fallback. Early-return path + Node/no-rAF & no-ResizeObserver fallback
    const savedRaf = globalThis.requestAnimationFrame;
    const savedRo = globalThis.ResizeObserver;
    const fallbackWinListeners = new Map();
    globalThis.requestAnimationFrame = undefined;
    globalThis.ResizeObserver = undefined;
    globalThis.window = {
      addEventListener(type, fn, opts) {
        if (!fallbackWinListeners.has(type)) fallbackWinListeners.set(type, []);
        fallbackWinListeners.get(type).push({ fn, opts });
      }
    };
    colBar.scrollLeft = -120;
    // Trigger empty-collection early-return path via a temporary empty collection
    state.collections.push({ id: "col-empty-test", name: "فارغة", isDefault: false, items: [] });
    state.activeLibraryCollectionId = "col-empty-test";
    renderLibraryTab();
    assert(
      colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "Early-return renderLibraryTab path must still sync collection bar overflow when requestAnimationFrame is absent"
    );
    assert(
      (fallbackWinListeners.get("resize") || []).length === 1,
      "bindCollectionBarOverflow must bind window.resize fallback when ResizeObserver is absent"
    );
    colBar.scrollLeft = 0;
    fallbackWinListeners.get("resize")[0].fn();
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "window.resize fallback must update overflow classes cleanly"
    );
    state.collections.pop();
    state.activeLibraryCollectionId = "col-friday";
    globalThis.window = undefined;
    globalThis.requestAnimationFrame = savedRaf;
    globalThis.ResizeObserver = savedRo;
    renderLibraryTab();
    flushRaf();

    // 2f. Inline Collection Deed Picker modal: pagination (15/page + عرض المزيد), search, and toggleItemInCollection
    const dlgCloseFocusBefore = byId.get("dlgCloseBtn").focusCalls;
    openCollectionDeedPickerModal(state.collections[1], byId.get("libraryQuickAddBtn"));
    assert(byId.get("modalRoot").hidden === false, "openCollectionDeedPickerModal must open shared modal via showModal");
    while (rafQueue.length) rafQueue.shift()();
    const pickerSearchInitial = dynamicEls.get("libPickerSearchInput");
    assert(
      pickerSearchInitial.focusCalls > 0 && byId.get("dlgCloseBtn").focusCalls === dlgCloseFocusBefore,
      "showModal with initialFocusEl must focus #libPickerSearchInput instead of #dlgCloseBtn"
    );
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
    assert(dynamicEls.get("libPickerSelectedCount").textContent === "في المجموعة: 2", "Toggling item in picker must update picker selected count live");

    // 2g. Cross-tab storage sync preserves zero write-backs and updates library
    ls.resetWriteCount();
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51, 52, 53] }
    ]));
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    while (rafQueue.length) rafQueue.shift()();
    assert(ls.getWriteCount() === 0, `Cross-tab storage sync must not write back (writes=${ls.getWriteCount()})`);
    assert(colBar.children[2].innerHTML.includes(">3<"), "Cross-tab storage sync must re-render active collection chip count to 3");
    }
  );

  return {
    ok: errors.length === 0,
    name: "library-search-picker",
    summary: "No Recently Read shelf re-added, inline RTL Arabic search + grouped results + zero-match empty state, paginated Collection Deed Picker (15/page + toggleItemInCollection), and cross-tab sync verified",
    errors
  };
}

await runCli(import.meta.url, validateLibrarySearchPicker);
