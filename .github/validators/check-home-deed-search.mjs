import { createAssert, readJson, readText, runCli } from "./lib/load-data.mjs";
import { createMockDocument, createMockElement } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage } from "./lib/mocks.mjs";
import {
  getSearchQuerySpec,
  matchesExpandedQuery,
  normArSearch
} from "../../assets/js/search-helpers.js";
import {
  compileHomeDeedQuery,
  getShelfDeedSearchHay,
  loadSearchHelpersModule,
  matchesHomeDeedQuery,
  populateDrawerList,
  syncDeedFilterToolbar
} from "../../assets/js/pages/times-interactions.js";

function toHomeDeed(item) {
  return {
    id: `m-${item.id}`,
    name: item.title || "",
    kind: item.type || "",
    rawItem: item
  };
}

function getExpectedDrawerHay(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(String(label).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)));
  return normArSearch(`${deed.name || ""} ${parts.join(" • ")}`);
}

function reconcileChildOrder(parent, desiredChildren) {
  parent.children = [...desiredChildren];
  for (const child of desiredChildren) {
    if (child && typeof child === "object") child.parentNode = parent;
  }
}

export async function validateHomeDeedSearch(datasets) {
  const { errors, assert } = createAssert();

  // 1. Static architecture & lazy-loading guardrails
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const timesInteractionsMinJs = readText("assets/js/pages/times-interactions.min.js");

  assert(
    !/import\s+[\s\S]*?search-helpers\.js/.test(timesJs) &&
    !timesJs.includes("search-helpers.js"),
    "times.js must NOT import search-helpers.js directly"
  );
  assert(
    !/^\s*import\s+[^(\n]*search-helpers\.js/m.test(timesInteractionsJs),
    "times-interactions.js must NOT statically import search-helpers.js"
  );
  assert(
    timesInteractionsJs.includes('import("../search-helpers.js")') &&
    /export function loadSearchHelpersModule\(\)[\s\S]*?searchHelpersModPromise = null;/.test(timesInteractionsJs),
    "times-interactions.js must lazily load ../search-helpers.js via cached loadSearchHelpersModule() that resets on rejection"
  );
  assert(
    /searchInput\.onfocus\s*=\s*\(\)\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/.test(timesInteractionsJs) &&
    /searchInput\.oninput\s*=\s*e\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/.test(timesInteractionsJs),
    "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on both search input focus and input events"
  );
  assert(
    timesInteractionsMinJs.includes('import("../search-helpers.min.js")') &&
    !timesInteractionsMinJs.includes('import("../search-helpers.js")'),
    "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"
  );
  assert(
    timesJs.includes("timesInteractionsMod.compileHomeDeedQuery") &&
    timesJs.includes("timesInteractionsMod.matchesHomeDeedQuery"),
    "syncAnytimeShelf() in times.js must delegate shelf query matching to timesInteractionsMod.compileHomeDeedQuery / matchesHomeDeedQuery"
  );
  assert(
    !timesInteractionsJs.includes("getDrawerDeedSearchHay(deed).includes(") &&
    !timesJs.includes("!hay.includes(shelfQuery)"),
    "Home drawer and daily shelf search must not fall back to literal contiguous .includes(query)"
  );

  // 2. Lazy-load fallback-to-upgrade path (must run BEFORE loadSearchHelpersModule() resolves)
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
  const allDeeds = homeIndex.map(toHomeDeed);
  const ahdDeed = allDeeds.find(d => normArSearch(d.name).includes("عهد"));
  const dhuhrTaqibDeed = allDeeds.find(d => normArSearch(d.name) === normArSearch("تعقيب صلاة الظهر"));
  const fillerDeeds = allDeeds.filter(d => d !== ahdDeed && d !== dhuhrTaqibDeed).slice(0, 6);
  assert(Boolean(ahdDeed) && Boolean(dhuhrTaqibDeed) && fillerDeeds.length === 6, "Test fixture deeds (عهد, تعقيب صلاة الظهر, and 6 fillers) must exist in data/mafatih_home_index.json");

  const drawerDeeds = [ahdDeed, dhuhrTaqibDeed, ...fillerDeeds];
  const toolbarPartsByBar = new WeakMap();
  const { doc: mockDoc } = createMockDocument({
    page: "times",
    elements: [],
    elementOptions: {
      querySelector(el, sel) {
        if (sel === ".w-drawer-search-input" || sel === ".w-drawer-clear-btn" || sel === ".w-drawer-filter-chip") {
          let parts = toolbarPartsByBar.get(el);
          if (!parts) {
            parts = {
              ".w-drawer-search-input": createMockElement("input"),
              ".w-drawer-clear-btn": createMockElement("button"),
              ".w-drawer-filter-chip": createMockElement("button")
            };
            toolbarPartsByBar.set(el, parts);
          }
          return parts[sel];
        }
        return undefined;
      }
    }
  });
  const origCreateElement = mockDoc.createElement.bind(mockDoc);
  mockDoc.createElement = tag => {
    const node = origCreateElement(tag);
    if (String(tag).toLowerCase() === "template") {
      const iconEl = origCreateElement("svg");
      iconEl.cloneNode = () => origCreateElement("svg");
      node.content = { firstElementChild: iconEl };
    }
    return node;
  };

  await withMockEnv({ globals: { document: mockDoc, localStorage: createMockStorage() } }, async () => {
    // 2a. Fallback multi-token matching before search-helpers.js resolves
    const pendingMultiToken = compileHomeDeedQuery("تعقيب الظهر");
    assert(
      Boolean(pendingMultiToken) && pendingMultiToken.pending === true && pendingMultiToken.spec === null,
      "compileHomeDeedQuery() must return a pending fallback query while search-helpers.js is in flight"
    );
    assert(
      matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "drawer") === true,
      "Pending multi-token fallback must match non-contiguous tokens ('تعقيب الظهر' -> 'تعقيب صلاة الظهر')"
    );
    assert(
      matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "shelf") === true,
      "Pending multi-token fallback must also work on the shelf surface"
    );

    // 2b. populateDrawerList() upgrades from fallback empty state to full definite-article match on onReady
    const panelEl = mockDoc.createElement("div");
    panelEl.hidden = false;
    const listEl = mockDoc.createElement("ul");
    panelEl.appendChild(listEl);
    mockDoc.body.appendChild(panelEl);
    const triggerBtn = mockDoc.createElement("button");
    const filterState = { query: "دعاء العهد", remainingOnly: false };
    const worshipRenderState = { openDrawers: new Set(["dhuhr"]) };
    const drawerCtx = {
      worshipRenderState,
      getDrawerDeedId: d => d.id,
      getDrawerFilterState: () => filterState,
      transitionContainerSafely: (_c, fn) => fn(),
      reconcileChildOrder,
      openTimesDeed: () => {}
    };

    populateDrawerList(panelEl, listEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "dhuhr" }, drawerCtx);
    const initialHasEmpty = listEl.children.length === 1 && listEl.children[0].className === "w-drawer-empty";
    assert(
      initialHasEmpty,
      "Before search-helpers.js resolves, 'دعاء العهد' against 'دعاء عهد' renders fallback empty state"
    );

    // Also test stale-query guard on a closed drawer before awaiting resolution
    const closedPanelEl = mockDoc.createElement("div");
    closedPanelEl.hidden = false;
    const closedListEl = mockDoc.createElement("ul");
    closedPanelEl.appendChild(closedListEl);
    mockDoc.body.appendChild(closedPanelEl);
    const closedFilter = { query: "دعاء العهد", remainingOnly: false };
    const closedRenderState = { openDrawers: new Set(["closed_station"]) };
    populateDrawerList(closedPanelEl, closedListEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "closed_station" }, {
      ...drawerCtx,
      worshipRenderState: closedRenderState,
      getDrawerFilterState: () => closedFilter
    });
    // Close drawer before module resolves
    closedRenderState.openDrawers.delete("closed_station");

    // Wait for lazy search-helpers.js promise & microtasks to flush
    const loadedMod = await loadSearchHelpersModule();
    assert(Boolean(loadedMod && typeof loadedMod.getSearchQuerySpec === "function"), "loadSearchHelpersModule() must resolve with search-helpers.js exports");
    await new Promise(resolve => setTimeout(resolve, 0));

    const upgradedRows = listEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(
      upgradedRows.some(r => r._refs && r._refs.itemId === ahdDeed.id),
      "onReady must automatically re-filter open drawer with full definite-article matching ('دعاء العهد' -> 'دعاء عهد')"
    );
    const closedRows = closedListEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(
      closedRows.length === 0,
      "onReady must NOT re-render a drawer that was closed while search-helpers.js was loading"
    );

    // 2c. Toolbar focus & input warm-up wiring
    const tbContainer = mockDoc.createElement("div");
    const tbBefore = mockDoc.createElement("ul");
    tbContainer.appendChild(tbBefore);
    const tbFilter = { query: "", remainingOnly: false };
    let onChangeCount = 0;
    const bar = syncDeedFilterToolbar(tbContainer, tbBefore, true, tbFilter, {
      placeholder: "بحث...",
      ariaLabel: "بحث",
      onChange: () => { onChangeCount++; }
    });
    const input = bar && bar.querySelector(".w-drawer-search-input");
    assert(
      Boolean(input && typeof input.onfocus === "function" && typeof input.oninput === "function"),
      "syncDeedFilterToolbar() must attach onfocus and oninput handlers to .w-drawer-search-input"
    );
    if (input) {
      input.onfocus();
      input.oninput({ target: { value: "دعاء العهد" } });
      assert(tbFilter.query === "دعاء العهد", "searchInput.oninput must update filterState.query");
      bar._debouncedNotify?.cancel?.();
    }
    assert(onChangeCount === 0, "searchInput.oninput must stay debounced (not fire synchronously)");
  });

  // 3. Full parity checks against assets/js/search-helpers.js on all 269 Home index deeds
  const requiredQueries = [
    // Multi-word & definite-article queries from specification
    { q: "دعاء العهد", expectMin: 1, label: "definite-article" },
    { q: "تعقيب الظهر", expectMin: 1, label: "multi-word intervening" },
    { q: "دعاء النوم", expectMin: 1, label: "multi-word sleep" },
    { q: "دعاء المنام", expectMin: 1, label: "synonym+multi-word sleep" },
    { q: "دعاء رجب", expectMin: 1, label: "multi-word month" },
    { q: "دعاء الصباح", expectMin: 1, label: "multi-word morning" },
    // Proclitic variants
    { q: "بالصباح", expectMin: 1, label: "proclitic ب+ال" },
    { q: "للنوم", expectMin: 1, label: "proclitic لل" },
    { q: "والعهد", expectMin: 1, label: "proclitic و+ال" },
    // Synonym queries
    { q: "الحزن", expectMin: 2, label: "synonym grief -> الحزين + الهم" },
    { q: "الهم", expectMin: 1, label: "synonym worry" },
    { q: "المرض", expectMin: 1, label: "synonym illness" },
    { q: "قضاء الدين", expectMin: 1, label: "synonym debt -> أداء الدين" }
  ];

  let totalCheckedPairs = 0;
  for (const { q, expectMin, label } of requiredQueries) {
    let unexpectedOnReady = false;
    const compiled = compileHomeDeedQuery(q, () => { unexpectedOnReady = true; });
    assert(
      Boolean(compiled) && compiled.pending === false && Boolean(compiled.spec),
      `compileHomeDeedQuery(${JSON.stringify(q)}) must compile synchronously via search-helpers.js once loaded`
    );
    assert(!unexpectedOnReady, `compileHomeDeedQuery(${JSON.stringify(q)}) must not fire onReady when search-helpers.js is already cached`);

    const expectedSpec = getSearchQuerySpec(q);
    for (const surface of ["drawer", "shelf"]) {
      const actualIds = [];
      const expectedIds = [];
      for (const deed of allDeeds) {
        totalCheckedPairs++;
        const actual = matchesHomeDeedQuery(deed, compiled, surface);
        const expectedHay = surface === "shelf"
          ? getShelfDeedSearchHay(deed)
          : getExpectedDrawerHay(deed);
        const expected = matchesExpandedQuery(expectedHay, expectedSpec);
        if (actual) actualIds.push(deed.id);
        if (expected) expectedIds.push(deed.id);
      }
      assert(
        actualIds.join(",") === expectedIds.join(","),
        `Home ${surface} query ${JSON.stringify(q)} (${label}) diverged from search-helpers.js: got [${actualIds.join(",")}], expected [${expectedIds.join(",")}]`
      );
      if (surface === "drawer") {
        assert(
          actualIds.length >= expectMin,
          `Home ${surface} query ${JSON.stringify(q)} (${label}) expected >= ${expectMin} match(es), got ${actualIds.length}`
        );
      }
    }
  }

  // Empty / whitespace queries must return null and match all deeds
  assert(compileHomeDeedQuery("") === null && compileHomeDeedQuery("   ") === null, "Empty/whitespace queries must compile to null");
  assert(matchesHomeDeedQuery(ahdDeed, null, "drawer") === true && matchesHomeDeedQuery(ahdDeed, null, "shelf") === true, "Null compiled query must match all deeds");

  return {
    name: "home-deed-search",
    ok: errors.length === 0,
    errors,
    summary: `Lazy search-helpers.js loader, fallback-to-upgrade, and 100% parity across ${requiredQueries.length} multi-word/proclitic/synonym queries (${totalCheckedPairs} drawer+shelf deed checks) verified`
  };
}

runCli(import.meta.url, validateHomeDeedSearch);
