// Page entry module: Global Search (calendar.html).
import { appendNodesInFrames, focusElementSafely, subscribeDesktopViewport, debounce, escapeHtml } from "../shell-dom.js";
import { $, el, coreHooks, readLocalStorageJson, writeLocalStorageJson, state, ic, setSvgIcon, announceStatus, formatArCount, normalizeUiDigits, notifyBackupDataChanged, isDesktopViewport } from "../state.js";
import { preserveFocusAcrossRender, hideAndMoveFocus, renderDataPending, buildEmptyStateNode, bindClick as bindOnClick, RECENT_SEARCHES_KEY, RECENT_SEARCHES_MAX_ITEMS, normalizeRecentSearchesList, syncPaginatedDeedFooter, syncPaginatedLoadMore, createDismissibleDropdown, getDeedType, bindSearchInputWithClear } from "../ui-helpers.js";
import {
  bootPage,
  closeHeaderPopovers,
  dismissToast,
  schedulePostPaintIdleWork,
  openItemReader
} from "../core-app.js";
import {
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  areDeedMetaPartsEquivalent,
  formatDeedMetaSubtitle,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  getItemSearchFields,
  computeItemSearchFields,
  precomputeSearchFields,
  matchesItemSearchQuery,
  matchesExpandedQuery,
  createChunkedIdlePrecomputer,
  createFacetOrderCache,
  sortSearchMatches,
  isDiscoverableEntry,
  getSearchQuerySpec,
  runTimeSlicedItemLoop
} from "../search-helpers.js";
import "../catalog-store.js";
import { isItemInAnyCollection } from "../collections-prefs.js";

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const GLOBAL_SEARCH_MOBILE_PAGE_SIZE = 16;
const GLOBAL_SEARCH_DESKTOP_PAGE_SIZE = 32;
const GLOBAL_SEARCH_LOAD_MORE_SYNC_COUNT = 8;
const GLOBAL_SEARCH_MOBILE_SYNC_COUNT = 4;
const GLOBAL_SEARCH_DESKTOP_SYNC_COUNT = 8;
const GLOBAL_SEARCH_FRAME_BUDGET_MS = 12;
const GLOBAL_SEARCH_CHUNK_SIZE = 8;
const GLOBAL_SEARCH_COLD_SLICE_MS = 12;
const GLOBAL_SEARCH_COLD_BATCH_SIZE = 8;
let globalSearchUserExpanded = false;

function getInitialGlobalSearchPageSize(matchesDesktop = isDesktopViewport()) {
  return matchesDesktop ? GLOBAL_SEARCH_DESKTOP_PAGE_SIZE : GLOBAL_SEARCH_MOBILE_PAGE_SIZE;
}

function getItemGlobalHaystack(it) {
  const sf = computeItemSearchFields(it);
  if (sf) return sf._sGlobal;
  const tagsText = Array.isArray(it.tags) && it.tags.length ? it.tags.join(" ") : "";
  return normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${it.type || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""} ${tagsText}`);
}

function matchesSearchQuerySpec(it, querySpec) {
  if (!querySpec) return true;
  const sf = computeItemSearchFields(it);
  if (sf) return matchesItemSearchQuery(sf, querySpec);
  return matchesExpandedQuery(getItemGlobalHaystack(it), querySpec);
}

/* Search Accordions ("الأعمال") & Categories Dropdown ("تصنيفات") */
const searchAccordionState = {
  acts: { userToggled: false, open: null }
};
let searchAccordionLayoutSyncBound = false;
let searchCatsDropdownGlobalBound = false;

function getSearchAccordionElements(key) {
  if (key === "acts") {
    return {
      section: $("#searchActsSection"),
      toggleBtn: $("#searchActsToggle"),
      panel: $("#searchActsPanel")
    };
  }
  return {
    section: $("#searchCatsSection"),
    toggleBtn: $("#searchCatsToggle"),
    panel: $("#searchCatsPanel")
  };
}

function setSearchDisclosureOpen(key, isOpen, { restoreFocus = false, syncState = false } = {}) {
  const { section, toggleBtn, panel } = getSearchAccordionElements(key);
  const nextOpen = Boolean(isOpen);
  const focusInsideClosingPanel = Boolean(
    !nextOpen &&
    panel &&
    typeof document !== "undefined" &&
    document.activeElement &&
    typeof panel.contains === "function" &&
    panel.contains(document.activeElement)
  );
  if (syncState && searchAccordionState[key]) searchAccordionState[key].open = nextOpen;
  if (toggleBtn && toggleBtn.getAttribute("aria-expanded") !== String(nextOpen)) {
    toggleBtn.setAttribute("aria-expanded", String(nextOpen));
  }
  if (panel && panel.hidden !== !nextOpen) {
    panel.hidden = !nextOpen;
  }
  if (nextOpen) {
    if (key === "acts" && typeof actTypesFacet === "object" && actTypesFacet && typeof actTypesFacet.flushIfPending === "function") {
      actTypesFacet.flushIfPending();
    } else if (key === "cats" && typeof categoriesFacet === "object" && categoriesFacet && typeof categoriesFacet.flushIfPending === "function") {
      categoriesFacet.flushIfPending();
    }
  }
  if (section && section.classList) {
    section.classList.toggle("is-open", nextOpen);
  }
  if ((restoreFocus || focusInsideClosingPanel) && !nextOpen && toggleBtn) {
    focusElementSafely(toggleBtn);
  }
}

const searchCatsDropdown = createDismissibleDropdown({
  getTrigger: () => getSearchAccordionElements("cats").toggleBtn,
  getPanel: () => getSearchAccordionElements("cats").panel,
  getContainer: () => getSearchAccordionElements("cats").section,
  onAfterOpen: () => {
    const { section } = getSearchAccordionElements("cats");
    section?.classList.remove("is-collapsed");
    section?.classList.add("is-open");
    if (typeof categoriesFacet === "object" && categoriesFacet) {
      if (typeof categoriesFacet.flushIfPending === "function") {
        categoriesFacet.flushIfPending();
      }
      const listEl = $("#desktopCatList");
      if (state.dataLoaded && listEl && (!listEl.children || listEl.children.length === 0)) {
        categoriesFacet.refreshSelection(evaluateGlobalSearchState().categoryEntries);
      }
    }
  },
  onAfterClose: () => {
    const { section } = getSearchAccordionElements("cats");
    section?.classList.remove("is-open");
    section?.classList.add("is-collapsed");
  },
  focusTrigger: trigger => focusElementSafely(trigger),
  handleDocumentEscape: true
});

function setSearchCatsDropdownOpen(isOpen, { restoreFocus = false } = {}) {
  if (isOpen) searchCatsDropdown.open();
  else searchCatsDropdown.close({ restoreFocus });
}

function applySearchAccordionState(key, isOpen) {
  setSearchDisclosureOpen(key, isOpen, { syncState: true });
}

const getDesktopMq = () => window.matchMedia?.("(min-width: 1024px)");

function syncSearchAccordionsToViewport(matchesDesktop = (typeof isDesktopViewport === "function" ? isDesktopViewport() : Boolean(getDesktopMq()?.matches))) {
  if (!searchAccordionState.acts.userToggled) {
    applySearchAccordionState("acts", matchesDesktop);
  }
  if (typeof syncGlobalSearchLimitToViewport === "function") {
    syncGlobalSearchLimitToViewport(matchesDesktop);
  }
}

function initSearchAccordions() {
  const { toggleBtn: actsToggle } = getSearchAccordionElements("acts");
  if (actsToggle && !actsToggle.dataset?.accordionBound) {
    if (actsToggle.dataset) actsToggle.dataset.accordionBound = "1";
    actsToggle.addEventListener("click", () => {
      searchAccordionState.acts.userToggled = true;
      const nextOpen = actsToggle.getAttribute("aria-expanded") !== "true";
      applySearchAccordionState("acts", nextOpen);
    });
  }
  const { toggleBtn: catsToggle, panel: catsPanel } = getSearchAccordionElements("cats");
  if (catsToggle && !catsToggle.dataset?.dropdownBound) {
    if (catsToggle.dataset) catsToggle.dataset.dropdownBound = "1";
    catsToggle.addEventListener("click", e => {
      if (e && typeof e.stopPropagation === "function") e.stopPropagation();
      searchCatsDropdown.toggle();
    });
    searchCatsDropdown.bindEscapeOn(catsToggle, { onlyWhenOpen: true });
  }
  if (catsPanel && !catsPanel.dataset?.dropdownBound) {
    if (catsPanel.dataset) catsPanel.dataset.dropdownBound = "1";
    searchCatsDropdown.bindEscapeOn(catsPanel);
  }
  if (!searchCatsDropdownGlobalBound) {
    searchCatsDropdownGlobalBound = true;
    searchCatsDropdown.bindGlobalDismiss();
  }
  setSearchCatsDropdownOpen(false);
  syncSearchAccordionsToViewport();
  if (!searchAccordionLayoutSyncBound) {
    const onViewportChange = matches => syncSearchAccordionsToViewport(matches);
    if (typeof subscribeDesktopViewport === "function") {
      searchAccordionLayoutSyncBound = Boolean(subscribeDesktopViewport(onViewportChange));
    } else {
      const mq = getDesktopMq();
      if (mq?.addEventListener) {
        searchAccordionLayoutSyncBound = true;
        mq.addEventListener("change", e => onViewportChange(Boolean(e.matches)));
      }
    }
  }
}

/* Search Act Types ("الأعمال") & Categories ("تصنيفات") */
const arCollator = typeof Intl !== "undefined" && typeof Intl.Collator === "function"
  ? new Intl.Collator("ar")
  : null;
const compareAr = (a, b) => (arCollator ? arCollator.compare(a, b) : a.localeCompare(b, "ar"));

const FACET_FOCUS_OPTIONS = {
  getFocusKey: el => el?.dataset?.value || null,
  resolveTarget: (val, c) => Array.from(c.querySelectorAll(".cat-item")).find(b => b.dataset.value === val) || null,
  getFallbackTarget: c => c.querySelector(".cat-item") || null
};

function createSearchFacetController({
  listSelector,
  panelSelector = null,
  getCacheRef,
  isActive,
  buildIcon,
  onSyncButton,
  syncSummary,
  applySelection,
  afterSelect
}) {
  let renderedRef = null;
  let pendingEntries = null;
  const resolveEntries = entriesOverride => (Array.isArray(entriesOverride) ? entriesOverride : []);
  const isPanelHidden = () => {
    if (!panelSelector) return false;
    const panelEl = $(panelSelector);
    return Boolean(panelEl && panelEl.hidden);
  };

  function syncSelection(entriesOverride = null) {
    const entries = resolveEntries(entriesOverride);
    const entryByVal = new Map();
    for (let i = 0; i < entries.length; i++) {
      if (entries[i]) entryByVal.set(entries[i].value, entries[i]);
    }
    const listEl = $(listSelector);
    if (listEl) {
      const buttons = typeof listEl.querySelectorAll === "function"
        ? listEl.querySelectorAll(".cat-item")
        : (listEl.children || []);
      for (let i = 0; i < buttons.length; i++) {
        const btn = buttons[i];
        if (!btn || !btn.dataset) continue;
        const val = btn.dataset.value;
        const active = isActive(val);
        const nextPressed = String(active);
        if (btn.getAttribute("aria-pressed") !== nextPressed) {
          btn.setAttribute("aria-pressed", nextPressed);
        }
        const entry = entryByVal.get(val);
        if (entry) {
          const countEl = typeof btn.querySelector === "function" ? btn.querySelector(".cat-count") : null;
          const nextCountStr = String(entry.count);
          if (countEl && countEl.textContent !== nextCountStr) {
            countEl.textContent = nextCountStr;
          }
          const isZeroDisabled = Boolean(!active && val !== "all" && entry.count === 0);
          if (Boolean(btn.disabled) !== isZeroDisabled) {
            btn.disabled = isZeroDisabled;
          }
          btn.classList?.toggle("is-zero", isZeroDisabled);
        }
        if (typeof onSyncButton === "function") {
          onSyncButton(btn, active, entries);
        }
      }
    }
    syncSummary(entries);
  }

  function buildButton(entry) {
    const active = isActive(entry.value);
    const isZeroDisabled = Boolean(!active && entry.value !== "all" && entry.count === 0);
    const b = el("button", {
      type: "button",
      class: isZeroDisabled ? "cat-item sl focus-inset is-zero" : "cat-item sl focus-inset",
      dataset: { value: entry.value },
      "aria-pressed": active,
      disabled: isZeroDisabled
    });
    b.innerHTML = `
      <span class="cat-item-label">
        ${buildIcon(entry, active)}
        <span class="cat-item-text">${escapeHtml(entry.label)}</span>
      </span>
      <span class="cat-count">${entry.count}</span>
    `;
    b.onclick = () => {
      if (b.disabled) return;
      select(entry.value);
    };
    return b;
  }

  function prepareVisibleUpdate(entriesOverride) {
    if (!state.dataLoaded) return null;
    const entries = resolveEntries(entriesOverride);
    if (isPanelHidden()) {
      pendingEntries = entries;
      syncSummary(entries);
      return null;
    }
    pendingEntries = null;
    return { entries, listEl: $(listSelector), cacheRef: getCacheRef() };
  }

  function render(entriesOverride = null) {
    const ctx = prepareVisibleUpdate(entriesOverride);
    if (!ctx) return;
    const { entries, listEl, cacheRef } = ctx;
    if (listEl) {
      if (renderedRef === cacheRef && listEl.children && listEl.children.length === entries.length) {
        syncSelection(entries);
        return;
      }
      preserveFocusAcrossRender(
        listEl,
        () => {
          listEl.innerHTML = "";
          const frag = document.createDocumentFragment();
          entries.forEach(entry => frag.appendChild(buildButton(entry)));
          listEl.appendChild(frag);
        },
        FACET_FOCUS_OPTIONS
      );
      renderedRef = cacheRef;
    }
    syncSummary(entries);
  }

  function refreshSelection(entriesOverride = null) {
    const ctx = prepareVisibleUpdate(entriesOverride);
    if (!ctx) return;
    const { entries, listEl, cacheRef } = ctx;
    if (listEl && listEl.children && listEl.children.length > 0 && renderedRef === cacheRef) {
      syncSelection(entries);
    } else {
      render(entries);
    }
  }

  function flushIfPending() {
    if (!pendingEntries || !state.dataLoaded || isPanelHidden()) return;
    const entries = pendingEntries;
    pendingEntries = null;
    refreshSelection(entries);
  }

  function select(value) {
    debouncedRenderGlobalSearch.cancel();
    if (typeof pauseIdleSearchPrecomputation === "function") pauseIdleSearchPrecomputation();
    applySelection(value);
    globalSearchUserExpanded = false;
    state.globalSearchLimit = getInitialGlobalSearchPageSize();
    if (typeof afterSelect === "function") afterSelect();
    renderGlobalSearchResults({ announce: true });
  }

  return { syncSelection, render, refreshSelection, flushIfPending, select };
}

function sortActTypeBaseOrder(counts) {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || compareAr(a[0], b[0]))
    .map(([type]) => type);
}

function countDiscoverableFacet(items, extractKey) {
  const counts = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    const key = extractKey(it);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return counts;
}

function getSearchActTypesBase(items = state.data) {
  return sortActTypeBaseOrder(
    countDiscoverableFacet(items, it => (typeof it.type === "string" && it.type.trim() ? it.type.trim() : ""))
  );
}

const actTypesCache = createFacetOrderCache(getSearchActTypesBase, sortActTypeBaseOrder);

function syncSearchActTypesSelection(typesOverride = null) {
  const actsTotal = $("#searchActsTotal");
  const activeType = state.globalSearchType || "all";
  if (actsTotal) {
    const isFiltered = activeType !== "all";
    const typesList = Array.isArray(typesOverride)
      ? typesOverride
      : (typeof evaluateGlobalSearchState === "function" ? evaluateGlobalSearchState().actTypeEntries : []);
    const typeCount = Math.max(0, typesList.length - 1);
    const summary = isFiltered
      ? activeType
      : formatArCount(typeCount, { one: "نوع واحد", two: "نوعان", few: "أنواع", many: "نوعاً", other: "نوع" });
    if (actsTotal.textContent !== summary) actsTotal.textContent = summary;
    actsTotal.classList?.toggle("is-filtered", isFiltered);
  }
}

const actTypesFacet = createSearchFacetController({
  listSelector: "#searchActsList",
  panelSelector: "#searchActsPanel",
  getCacheRef: () => actTypesCache.getOrderRef(),
  isActive: val => {
    const activeType = state.globalSearchType || "all";
    return val === "all" ? activeType === "all" : activeType === val;
  },
  buildIcon: () => ic("check", "s16 cat-item-check"),
  syncSummary: syncSearchActTypesSelection,
  applySelection: value => {
    state.globalSearchType = (!value || value === "all" || value === "الكل") ? "all" : value;
  }
});

function sortCategoryBaseOrder(counts) {
  return Array.from(counts.entries())
    .sort(compareCanonicalShelfEntries)
    .map(([label]) => label);
}

const categoriesCache = createFacetOrderCache(
  items => sortCategoryBaseOrder(countDiscoverableFacet(items, getCanonicalShelf)),
  sortCategoryBaseOrder
);

function compareCanonicalShelfEntries(a, b) {
  const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
  const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
  if (pa !== -1 && pb !== -1) return pa - pb;
  if (pa !== -1) return -1;
  if (pb !== -1) return 1;
  return b[1] - a[1] || compareAr(a[0], b[0]);
}

function applyCategorySelection(value) {
  if (value === "saved") {
    state.globalSearchTemporal = "saved";
    state.globalSearchCategory = "all";
  } else {
    state.globalSearchCategory = (!value || value === "all" || value === "الكل") ? "all" : value;
    if (state.globalSearchTemporal === "saved") state.globalSearchTemporal = "all";
  }
}

function syncSearchCategoriesSelection() {
  const desktopTotal = $("#desktopCatsTotal");
  const catsToggle = $("#searchCatsToggle");
  if (!desktopTotal && !catsToggle) return;
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const isCatFiltered = !isSavedActive && activeCat !== "all" && activeCat !== "الكل";
  const isFiltered = isSavedActive || isCatFiltered;
  let summary;
  if (isSavedActive) {
    summary = "محفوظاتي";
  } else if (isCatFiltered) {
    summary = activeCat;
  } else {
    summary = "أصناف";
  }
  if (desktopTotal) {
    if (desktopTotal.textContent !== summary) desktopTotal.textContent = summary;
    desktopTotal.classList?.toggle("is-filtered", isFiltered);
  }
  if (catsToggle) {
    catsToggle.classList?.toggle("is-filtered", isFiltered);
    catsToggle.setAttribute("aria-label", isFiltered ? `أصناف: ${summary}` : "أصناف الأعمال");
  }
}

const categoriesFacet = createSearchFacetController({
  listSelector: "#desktopCatList",
  panelSelector: "#searchCatsPanel",
  getCacheRef: () => categoriesCache.getOrderRef(),
  isActive: val => {
    const isSavedActive = state.globalSearchTemporal === "saved";
    const activeCat = state.globalSearchCategory || "all";
    if (val === "saved") return isSavedActive;
    return val === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === val);
  },
  buildIcon: (entry, active) => (
    entry.isSaved
      ? ic(active ? "bookmark-fill" : "bookmark", "s16")
      : ic("check", "s16 cat-item-check")
  ),
  onSyncButton: (btn, active) => {
    if (btn.dataset.value !== "saved") return;
    const svgEl = typeof btn.querySelector === "function" ? btn.querySelector("svg") : null;
    if (svgEl) setSvgIcon(svgEl, active ? "bookmark-fill" : "bookmark");
  },
  syncSummary: syncSearchCategoriesSelection,
  applySelection: applyCategorySelection,
  afterSelect: () => setSearchCatsDropdownOpen(false, { restoreFocus: true })
});

function createGlobalSearchEvalContext(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const items = Array.isArray(state.data) ? state.data : [];
  const querySpec = getSearchQuerySpec(query);
  const rawTf = temporalFilter || "all";
  const isSavedTf = rawTf === "saved";
  const nonSavedTf = isSavedTf ? "all" : rawTf;
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const hasTypeFilter = typeF !== "all";
  const hasCatFilter = catF !== "all" && catF !== "الكل";
  return {
    items,
    querySpec,
    isSavedTf,
    nonSavedTf,
    typeF,
    catF,
    hasTypeFilter,
    hasCatFilter,
    isUnfilteredPass: !querySpec && !isSavedTf && nonSavedTf === "all" && !hasTypeFilter && !hasCatFilter,
    plainMatches: [],
    actCounts: new Map(),
    actTotal: 0,
    catCounts: new Map(),
    catTotal: 0,
    savedCount: 0
  };
}

function accumulateGlobalSearchItem(ctx, it) {
  if (!isDiscoverableEntry(it)) return;
  if (ctx.nonSavedTf !== "all" && getItemTemporalCategory(it) !== ctx.nonSavedTf) return;

  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const matchesType = !ctx.hasTypeFilter || itemType === ctx.typeF;
  const shelf = getCanonicalShelf(it);
  const matchesCat = !ctx.hasCatFilter || shelf === ctx.catF;
  const isSaved = ctx.isSavedTf ? isItemInAnyCollection(it.id) : false;
  const inActFacet = (!ctx.isSavedTf || isSaved) && matchesCat;
  const inCatFacet = matchesType;

  if (!inActFacet && !inCatFacet) return;
  if (ctx.querySpec && !matchesSearchQuerySpec(it, ctx.querySpec)) return;

  if (inActFacet) {
    ctx.actTotal++;
    if (itemType) {
      ctx.actCounts.set(itemType, (ctx.actCounts.get(itemType) || 0) + 1);
    }
  }

  if (inCatFacet) {
    ctx.catTotal++;
    if (ctx.isSavedTf ? isSaved : isItemInAnyCollection(it.id)) ctx.savedCount++;
    ctx.catCounts.set(shelf, (ctx.catCounts.get(shelf) || 0) + 1);
  }

  if (inActFacet && inCatFacet) {
    ctx.plainMatches.push(it);
  }
}

function finalizeGlobalSearchEval(ctx) {
  const { items, querySpec, isUnfilteredPass, plainMatches, actCounts, actTotal, catCounts, catTotal, savedCount } = ctx;
  const actBaseOrder = isUnfilteredPass ? actTypesCache.getFromCounts(items, actCounts) : actTypesCache.get(items);
  const catBaseOrder = isUnfilteredPass ? categoriesCache.getFromCounts(items, catCounts) : categoriesCache.get(items);

  const matches = querySpec
    ? sortSearchMatches(plainMatches, querySpec, it => {
        const sf = computeItemSearchFields(it);
        return sf ? sf._sTitle : normArSearch(it.title);
      })
    : plainMatches;
  const actTypeEntries = [
    { label: "الكل", value: "all", count: actTotal },
    ...actBaseOrder.map(type => ({
      label: type,
      value: type,
      count: actCounts.get(type) || 0
    }))
  ];
  const categoryEntries = [
    { label: "الكل", value: "all", count: catTotal },
    { label: "محفوظاتي", value: "saved", count: savedCount, isSaved: true },
    ...catBaseOrder.map(label => ({
      label,
      value: label,
      count: catCounts.get(label) || 0
    }))
  ];

  return { matches, actTypeEntries, categoryEntries };
}

function evaluateGlobalSearchState(...args) {
  const ctx = createGlobalSearchEvalContext(...args);
  for (let i = 0; i < ctx.items.length; i++) {
    accumulateGlobalSearchItem(ctx, ctx.items[i]);
  }
  return finalizeGlobalSearchEval(ctx);
}

function refreshAllSearchFacets({ actTypeEntries = null, categoryEntries = null } = {}) {
  if (!state.dataLoaded) return;
  if (typeof actTypesFacet === "object" && actTypesFacet) {
    actTypesFacet.refreshSelection(actTypeEntries);
  }
  if (typeof categoriesFacet === "object" && categoriesFacet) {
    categoriesFacet.refreshSelection(categoryEntries);
  }
}

function renderSearchCategories() {
  if (!state.dataLoaded) return;
  const { actTypeEntries, categoryEntries } = evaluateGlobalSearchState();
  categoriesFacet.render(categoryEntries);
  if (typeof actTypesFacet === "object" && actTypesFacet) {
    actTypesFacet.refreshSelection(actTypeEntries);
  }
}

const MAFATIH_RECENT_SEARCHES_KEY = typeof RECENT_SEARCHES_KEY === "string" ? RECENT_SEARCHES_KEY : "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = typeof RECENT_SEARCHES_MAX_ITEMS === "number" ? RECENT_SEARCHES_MAX_ITEMS : 8;

function getGlobalSearchLimit() {
  return Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : (typeof getInitialGlobalSearchPageSize === "function" ? getInitialGlobalSearchPageSize() : GLOBAL_SEARCH_PAGE_SIZE);
}

function syncGlobalSearchLimitToViewport(matchesDesktop = isDesktopViewport()) {
  if (globalSearchUserExpanded) return;
  const nextLimit = getInitialGlobalSearchPageSize(matchesDesktop);
  if (state.globalSearchLimit !== nextLimit) {
    state.globalSearchLimit = nextLimit;
    if (state.dataLoaded) {
      renderGlobalSearchResults({ announce: false });
    }
  }
}

function loadRecentSearches() {
  const parsed = readLocalStorageJson(MAFATIH_RECENT_SEARCHES_KEY, null);
  return parsed ? normalizeRecentSearchesList(parsed, normArSearch) : [];
}

function saveRecentSearches(list) {
  if (!writeLocalStorageJson(MAFATIH_RECENT_SEARCHES_KEY, list)) return false;
  notifyBackupDataChanged();
  return true;
}

function addRecentSearch(query) {
  const trimmed = typeof query === "string" ? query.trim() : "";
  const norm = normArSearch(trimmed);
  if (!trimmed || !norm) return state.recentSearches || [];
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const next = [trimmed, ...prev.filter(item => normArSearch(item) !== norm)].slice(0, MAX_RECENT_SEARCHES);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  return next;
}

function removeRecentSearch(query) {
  const norm = normArSearch(query);
  const prev = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  const removedIdx = prev.findIndex(item => normArSearch(item) === norm);
  const listEl = $("#recentQueriesList");
  const hadFocusInList = Boolean(
    listEl &&
    typeof document !== "undefined" &&
    document.activeElement &&
    listEl.contains(document.activeElement)
  );
  const next = prev.filter(item => normArSearch(item) !== norm);
  state.recentSearches = next;
  saveRecentSearches(next);
  renderRecentQueriesTray();
  if (!next.length) hideRecentQueriesTray();
  if (hadFocusInList) {
    const remainingBtns = listEl ? Array.from(listEl.querySelectorAll(".recent-query-remove")) : [];
    const target = remainingBtns.length
      ? remainingBtns[Math.min(Math.max(0, removedIdx), remainingBtns.length - 1)]
      : $("#globalSearchInput");
    focusElementSafely(target);
  }
  announceStatus(`تمت إزالة «${String(query || "").trim()}» من عمليات البحث الأخيرة`);
  return next;
}

function clearAllRecentSearches() {
  state.recentSearches = [];
  saveRecentSearches([]);
  renderRecentQueriesTray();
  hideRecentQueriesTray();
  const inp = $("#globalSearchInput");
  if (inp && typeof inp.focus === "function") inp.focus();
  announceStatus("تم مسح جميع عمليات البحث الأخيرة");
}

function runRecentGlobalSearch(query) {
  const value = String(query || "").trim();
  if (!value) return;
  debouncedRenderGlobalSearch.cancel();
  state.globalSearch = value;
  globalSearchUserExpanded = false;
  state.globalSearchLimit = getInitialGlobalSearchPageSize();
  const inp = $("#globalSearchInput");
  if (inp) inp.value = value;
  const clearBtn = $("#clearGlobalSearch");
  if (clearBtn) clearBtn.hidden = false;
  preserveFocusAcrossRender(
    $("#recentQueriesTray"),
    () => {
      addRecentSearch(value);
      hideRecentQueriesTray();
    },
    { getFallbackTarget: () => $("#globalSearchInput") }
  );
  renderGlobalSearchResults({ announce: true });
}

function renderRecentQueriesTray() {
  const listEl = $("#recentQueriesList");
  const tray = $("#recentQueriesTray");
  if (!listEl || !tray) return;
  const items = Array.isArray(state.recentSearches) ? state.recentSearches : [];
  listEl.innerHTML = "";
  if (!items.length) {
    tray.hidden = true;
    return;
  }
  items.forEach(q => {
    const chipBtn = el("button", {
      type: "button",
      class: "recent-query-chip sl focus-inset",
      onclick: () => runRecentGlobalSearch(q)
    });
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;

    const removeBtn = el("button", {
      type: "button",
      class: "recent-query-remove sl focus-inset",
      "aria-label": `إزالة ${q} من البحث الأخير`,
      onclick: e => {
        e.stopPropagation();
        removeRecentSearch(q);
      }
    });
    removeBtn.innerHTML = ic("close", "s14");

    listEl.appendChild(el("div", { class: "recent-query-item", role: "listitem" }, chipBtn, removeBtn));
  });
}

function showRecentQueriesTray() {
  const tray = $("#recentQueriesTray");
  if (!tray) return;
  const shouldShow = Array.isArray(state.recentSearches) && state.recentSearches.length > 0 && !normArSearch(state.globalSearch);
  if (shouldShow) renderRecentQueriesTray();
  tray.hidden = !shouldShow;
}

function hideRecentQueriesTray() {
  recentQueriesDropdown.close();
}

const gsCardDisplayCache = new WeakMap();
let gsCardTemplate = null;

function getGlobalSearchCardDisplay(it) {
  if (!it || typeof it !== "object") return { title: "", meta: "" };
  const cached = gsCardDisplayCache.get(it);
  if (cached) return cached;
  const shelf = getCanonicalShelf(it);
  const itemType = getDeedType(it);
  const metaText = formatDeedMetaSubtitle(shelf, itemType);
  const entry = {
    title: normalizeUiDigits(it.title || ""),
    meta: normalizeUiDigits(metaText)
  };
  gsCardDisplayCache.set(it, entry);
  return entry;
}

function getGlobalSearchCardTemplate() {
  if (gsCardTemplate) return gsCardTemplate;
  gsCardTemplate = el("div", { class: "lib-card-wrap gs-card-wrap" },
    el("button", { type: "button", class: "lib-card gs-card sl focus-inset" },
      el("div", { class: "gs-card-head" }, el("div", { class: "lib-title" })),
      el("div", { class: "lib-card-foot" }, el("div", { class: "lib-meta" }))
    )
  );
  return gsCardTemplate;
}

function createGlobalSearchCard(it) {
  const tpl = getGlobalSearchCardTemplate();
  const wrap = typeof tpl.cloneNode === "function" ? tpl.cloneNode(true) : (() => { gsCardTemplate = null; return getGlobalSearchCardTemplate(); })();
  const btn = wrap.firstElementChild;
  const titleEl = btn.firstElementChild.firstElementChild;
  const metaEl = btn.lastElementChild.firstElementChild;
  const display = getGlobalSearchCardDisplay(it);

  btn.dataset.itemId = String(it.id);
  btn.dataset.deedId = String(it.id);
  titleEl.textContent = display.title;
  metaEl.textContent = display.meta;
  return wrap;
}

function findGlobalSearchItemById(rawId) {
  if (rawId == null || rawId === "") return null;
  const strId = String(rawId);
  const numId = /^\d+$/.test(strId) ? Number(strId) : rawId;
  if (state.dataById && typeof state.dataById.get === "function") {
    const found = state.dataById.get(numId) ?? state.dataById.get(strId);
    if (found) return found;
  }
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    if (items[i] && String(items[i].id) === strId) return items[i];
  }
  return null;
}

function openGlobalSearchCardById(rawId, triggerEl = null) {
  const it = findGlobalSearchItemById(rawId);
  if (!it) return false;
  if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
  openItemReader(it, { dateObj: state.hijri, triggerEl });
  return true;
}

let pendingPreHydrationDeedClick = null;

function bindGlobalSearchGridClick(grid) {
  if (!grid || grid._gsClickBound || typeof grid.addEventListener !== "function") return;
  grid._gsClickBound = true;
  grid.addEventListener("click", e => {
    const target = e && e.target;
    const btn = target && typeof target.closest === "function" ? target.closest(".gs-card") : null;
    if (!btn || (typeof grid.contains === "function" && !grid.contains(btn))) return;
    const rawId = btn.dataset?.deedId || btn.dataset?.itemId;
    if (!rawId) return;
    if (!state.dataLoaded) {
      pendingPreHydrationDeedClick = { deedId: rawId, triggerEl: btn };
      return;
    }
    openGlobalSearchCardById(rawId, btn);
  });
}

function getPrerenderedSearchCardIds(grid) {
  if (!grid || !grid.childElementCount) return null;
  const children = grid.children;
  if (!children || !children.length) return null;
  const ids = [];
  for (let i = 0; i < children.length; i++) {
    const btn = children[i]?.firstElementChild;
    const id = btn?.dataset?.deedId || btn?.dataset?.itemId;
    if (!id || !btn.classList?.contains?.("gs-card")) return null;
    ids.push(String(id));
  }
  return ids.length ? ids : null;
}

function hasAnySavedDeed() {
  const items = Array.isArray(state.data) ? state.data : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (isDiscoverableEntry(it) && isItemInAnyCollection(it.id)) return true;
  }
  return false;
}

function buildEmptySearchMessage({ qNorm, rawQuery, tf, typeF, catF }) {
  const hasQuery = Boolean(qNorm);
  const hasType = typeF !== "all";
  const hasCat = catF !== "all" && catF !== "الكل";
  const hasDistinctType = hasType && (!hasCat || !areDeedMetaPartsEquivalent(catF, typeF));

  if (tf === "saved") {
    if (!hasAnySavedDeed()) return "لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي.";
    if (hasQuery && hasType) return `لا توجد أعمال محفوظة مطابقة للبحث «${rawQuery}» ضمن «${typeF}».`;
    if (hasQuery) return `لا توجد أعمال محفوظة مطابقة للبحث «${rawQuery}».`;
    if (hasType) return `لا توجد أعمال محفوظة مطابقة لنوع العمل «${typeF}».`;
    return "لا توجد أعمال محفوظة مطابقة للتصفية الحالية.";
  }
  if (hasQuery) {
    const scope = hasDistinctType && hasCat ? ` ضمن «${typeF}» و«${catF}»`
      : hasCat ? ` ضمن تصنيف «${catF}»`
      : hasType ? ` ضمن «${typeF}»` : "";
    return `لا توجد نتائج مطابقة للبحث «${rawQuery}»${scope}.`;
  }
  if (hasDistinctType && hasCat) return `لا توجد أعمال مطابقة لتصفية «${typeF}» ضمن تصنيف «${catF}».`;
  if (hasCat) return `لا توجد أعمال مطابقة لتصنيف «${catF}».`;
  if (hasType) return `لا توجد أعمال مطابقة لنوع العمل «${typeF}».`;
  return "لا توجد نتائج مطابقة للتصفية الحالية.";
}

function resetAllGlobalSearchFilters() {
  if (typeof debouncedRenderGlobalSearch === "function" && typeof debouncedRenderGlobalSearch.cancel === "function") {
    debouncedRenderGlobalSearch.cancel();
  }
  pauseIdleSearchPrecomputation();
  state.globalSearch = "";
  state.globalSearchTemporal = "all";
  state.globalSearchType = "all";
  state.globalSearchCategory = "all";
  globalSearchUserExpanded = false;
  state.globalSearchLimit = getInitialGlobalSearchPageSize();
  const input = $("#globalSearchInput");
  if (input) input.value = "";
  const clearBtn = $("#clearGlobalSearch");
  if (clearBtn) clearBtn.hidden = true;
  hideRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
  focusElementSafely($("#searchResultsHeading") || input);
}

let gsCachedCombined = null;
let gsCachedQNorm = "";
let gsCachedRenderedCount = 0;
let gsCancelBatch = null;
let gsPendingDomTimerId = null;
let gsCancelEvalBatch = null;
let gsSearchQueryToken = 0;
let gsColdHydrationDone = false;

const scheduleIdleSearchResume = debounce(() => {
  scheduleIdleSearchPrecomputation.resume();
}, 400);

function pauseIdleSearchPrecomputation() {
  scheduleIdleSearchPrecomputation.pause();
  scheduleIdleSearchResume.cancel();
}

function cancelPendingGlobalSearchEval() {
  if (typeof gsCancelEvalBatch === "function") {
    const cancel = gsCancelEvalBatch;
    gsCancelEvalBatch = null;
    cancel();
  }
}

function cancelPendingGlobalSearchDom() {
  if (gsPendingDomTimerId !== null) {
    clearTimeout(gsPendingDomTimerId);
    gsPendingDomTimerId = null;
  }
}

function cancelGlobalSearchBatch() {
  cancelPendingGlobalSearchEval();
  cancelPendingGlobalSearchDom();
  if (typeof gsCancelBatch !== "function") return false;
  const cancel = gsCancelBatch;
  gsCancelBatch = null;
  cancel();
  return true;
}

function syncGlobalSearchFooterUi(countEl, loadMoreBtn, shownCount, totalCount, focusTargetOnHide = null) {
  syncPaginatedDeedFooter({
    countEl,
    moreBtn: loadMoreBtn,
    shownCount,
    totalCount,
    alwaysShowOf: false,
    focusTargetOnHide: focusTargetOnHide || $("#globalSearchInput"),
    useHideAndMoveFocus: true
  });
}

function appendNextGlobalSearchPage() {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid || !Array.isArray(gsCachedCombined) || !gsCachedCombined.length) return false;
  const qNorm = normArSearch(state.globalSearch);
  if (qNorm !== gsCachedQNorm) return false;
  if (cancelGlobalSearchBatch()) {
    gsCachedRenderedCount = grid.childElementCount;
  }
  const currentDomCount = grid.childElementCount;
  if (currentDomCount !== gsCachedRenderedCount || gsCachedRenderedCount >= gsCachedCombined.length) {
    return false;
  }
  const nextLimit = getGlobalSearchLimit();
  const slice = gsCachedCombined.slice(gsCachedRenderedCount, nextLimit);
  if (!slice.length) return false;

  let firstNewCard = null;
  gsCancelBatch = appendNodesInFrames(grid, slice, {
    initialCount: GLOBAL_SEARCH_LOAD_MORE_SYNC_COUNT,
    chunkSize: GLOBAL_SEARCH_CHUNK_SIZE,
    renderNode: createGlobalSearchCard,
    onChunk: (mounted, start) => {
      if (start === 0 && mounted.length && !firstNewCard) {
        firstNewCard = mounted[0].firstElementChild || mounted[0];
      }
    },
    onComplete: () => {
      gsCancelBatch = null;
    }
  });
  gsCachedRenderedCount += slice.length;

  syncPaginatedLoadMore({
    countEl,
    moreBtn: loadMoreBtn,
    shownCount: gsCachedRenderedCount,
    totalCount: gsCachedCombined.length,
    addedCount: slice.length,
    focusTarget: firstNewCard,
    focusTargetOnHide: firstNewCard || $("#globalSearchInput"),
    useHideAndMoveFocus: true,
    itemForms: { one: "نتيجة إضافية واحدة", two: "نتيجتين إضافيتين", few: "نتائج إضافية", many: "نتيجة إضافية", other: "نتيجة إضافية" }
  });
  return true;
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false, focusIndexOnLoadMoreEnd = -1 } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;
  cancelGlobalSearchBatch();

  const rawQuery = String(state.globalSearch || "").trim();
  const qNorm = normArSearch(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const hasType = typeF !== "all";
  const hasCat = catF !== "all" && catF !== "الكل";
  const hasAnyFilter = Boolean(qNorm || tf !== "all" || hasType || hasCat);
  const allActsLabel = $("#searchAllActsLabel");
  if (allActsLabel) {
    if (qNorm) {
      allActsLabel.textContent = "نتائج البحث";
    } else if (tf === "saved") {
      allActsLabel.textContent = hasType ? `${typeF} • محفوظاتي` : "محفوظاتي";
    } else if (hasType && hasCat) {
      allActsLabel.textContent = formatDeedMetaSubtitle(catF, typeF);
    } else if (hasCat) {
      allActsLabel.textContent = catF;
    } else if (hasType) {
      allActsLabel.textContent = typeF;
    } else {
      allActsLabel.textContent = "جميع الأعمال";
    }
  }
  const combined = metaMatches;
  const visible = combined.slice(0, getGlobalSearchLimit());
  bindGlobalSearchGridClick(grid);

  if (!hasAnyFilter && gsCachedCombined === null && focusIndexOnLoadMoreEnd < 0 && combined.length > 0) {
    const existingIds = getPrerenderedSearchCardIds(grid);
    if (
      existingIds &&
      existingIds.length <= visible.length &&
      existingIds.every((id, idx) => String(visible[idx].id) === id)
    ) {
      const remainingVisible = visible.slice(existingIds.length);
      if (remainingVisible.length) {
        gsCancelBatch = appendNodesInFrames(grid, remainingVisible, {
          initialCount: GLOBAL_SEARCH_DESKTOP_SYNC_COUNT,
          chunkSize: GLOBAL_SEARCH_CHUNK_SIZE,
          frameBudgetMs: GLOBAL_SEARCH_FRAME_BUDGET_MS,
          renderNode: createGlobalSearchCard,
          onComplete: () => {
            gsCancelBatch = null;
            scheduleIdleSearchResume();
          }
        });
      } else {
        scheduleIdleSearchResume();
      }
      gsCachedCombined = combined;
      gsCachedQNorm = qNorm;
      gsCachedRenderedCount = visible.length;
      syncGlobalSearchFooterUi(countEl, loadMoreBtn, visible.length, combined.length, $("#globalSearchInput"));
      if (announce) {
        announceStatus(`تم العثور على ${formatArCount(combined.length, { one: "نتيجة واحدة", two: "نتيجتين", few: "نتائج", many: "نتيجة", other: "نتيجة" })} في البحث الشامل، يُعرض منها ${visible.length}`);
      }
      return;
    }
  }

  let focusInGrid = false;
  let resetBtn = null;
  let nextCards = [];

  preserveFocusAcrossRender(grid, () => {
    grid.innerHTML = "";
    if (!combined.length) {
      gsCachedCombined = null;
      gsCachedQNorm = qNorm;
      gsCachedRenderedCount = 0;
      const emptyWrap = buildEmptyStateNode({
        tag: "div",
        className: "gs-empty-wrap",
        messageTag: "p",
        messageClassName: "gs-empty",
        message: buildEmptySearchMessage({ qNorm, rawQuery, tf, typeF, catF }),
        actionLabel: hasAnyFilter ? "إعادة ضبط التصفية" : "",
        actionClassName: "btn tonal sl gs-empty-reset-btn",
        actionId: "globalSearchResetBtn",
        onAction: hasAnyFilter ? () => resetAllGlobalSearchFilters() : null
      });
      resetBtn = emptyWrap.querySelector?.("#globalSearchResetBtn") || null;
      grid.appendChild(emptyWrap);
      if (countEl) countEl.textContent = "0 عمل";
      if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, resetBtn || $("#searchResultsHeading") || $("#globalSearchInput"));
      return;
    }

    const needsSyncAllCards = focusInGrid || focusIndexOnLoadMoreEnd >= 0;
    const syncCount = isDesktopViewport() ? GLOBAL_SEARCH_DESKTOP_SYNC_COUNT : GLOBAL_SEARCH_MOBILE_SYNC_COUNT;
    gsCancelBatch = appendNodesInFrames(grid, visible, {
      initialCount: syncCount,
      chunkSize: GLOBAL_SEARCH_CHUNK_SIZE,
      frameBudgetMs: GLOBAL_SEARCH_FRAME_BUDGET_MS,
      sync: needsSyncAllCards || visible.length <= syncCount,
      renderNode: createGlobalSearchCard,
      onComplete: () => {
        gsCancelBatch = null;
        scheduleIdleSearchResume();
      }
    });
    gsCachedCombined = combined;
    gsCachedQNorm = qNorm;
    gsCachedRenderedCount = visible.length;

    nextCards = needsSyncAllCards && typeof grid.querySelectorAll === "function"
      ? Array.from(grid.querySelectorAll(".gs-card"))
      : [];
    const focusTargetOnHide = focusIndexOnLoadMoreEnd >= 0
      ? (nextCards[focusIndexOnLoadMoreEnd] || nextCards[nextCards.length - 1] || $("#globalSearchInput"))
      : $("#globalSearchInput");
    syncGlobalSearchFooterUi(countEl, loadMoreBtn, visible.length, combined.length, focusTargetOnHide);
  }, {
    getFocusKey: activeEl => {
      focusInGrid = true;
      const focusedCard = typeof activeEl.closest === "function" ? activeEl.closest(".gs-card") : activeEl;
      const id = focusedCard?.dataset ? (focusedCard.dataset.deedId || focusedCard.dataset.itemId || null) : null;
      const prevCards = typeof grid.querySelectorAll === "function" ? Array.from(grid.querySelectorAll(".gs-card")) : [];
      return { id, index: prevCards.indexOf(focusedCard) };
    },
    resolveTarget: focusKey => {
      if (!combined.length || focusIndexOnLoadMoreEnd >= 0 || !nextCards.length) return null;
      if (focusKey?.id) {
        const byId = nextCards.find(c => (c.dataset && (c.dataset.deedId || c.dataset.itemId)) === focusKey.id);
        if (byId) return byId;
      }
      const idx = focusKey && focusKey.index >= 0 ? Math.min(focusKey.index, nextCards.length - 1) : 0;
      return nextCards[idx] || null;
    },
    getFallbackTarget: () => (
      !combined.length
        ? (resetBtn || $("#searchResultsHeading") || $("#globalSearchInput"))
        : null
    )
  });

  if (!combined.length) {
    scheduleIdleSearchResume();
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  if (announce) {
    announceStatus(`تم العثور على ${formatArCount(combined.length, { one: "نتيجة واحدة", two: "نتيجتين", few: "نتائج", many: "نتيجة", other: "نتيجة" })} في البحث الشامل، يُعرض منها ${visible.length}`);
  }
}

function renderGlobalSearchResults({ announce = false, focusIndexOnLoadMoreEnd = -1 } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

  const token = ++gsSearchQueryToken;
  cancelGlobalSearchBatch();

  if (!state.dataLoaded) {
    bindGlobalSearchGridClick(grid);
    if (!getPrerenderedSearchCardIds(grid)) {
      if (countEl) countEl.textContent = "جارٍ التحميل...";
      if (loadMoreBtn) loadMoreBtn.hidden = true;
      renderDataPending(grid);
    }
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (qNorm) {
    hideRecentQueriesTray();
  }

  const ctx = createGlobalSearchEvalContext(
    state.globalSearch,
    state.globalSearchTemporal,
    state.globalSearchType,
    state.globalSearchCategory
  );
  const needsColdSlice = Boolean(
    ctx.querySpec &&
    typeof window !== "undefined" &&
    typeof setTimeout === "function" &&
    ctx.items.some(it => isDiscoverableEntry(it) && !getItemSearchFields(it))
  );

  const mountEvaluatedResults = ({ matches: metaMatches, actTypeEntries, categoryEntries }) => {
    if (token !== gsSearchQueryToken) return;
    refreshAllSearchFacets({ actTypeEntries, categoryEntries });
    cancelPendingGlobalSearchDom();
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const focusInGrid = Boolean(
      activeEl &&
      activeEl !== document.body &&
      activeEl !== document.documentElement &&
      typeof grid.contains === "function" &&
      grid.contains(activeEl)
    );
    const shouldYieldColdDom = Boolean(
      !gsColdHydrationDone &&
      !focusInGrid &&
      focusIndexOnLoadMoreEnd < 0 &&
      typeof requestAnimationFrame === "function" &&
      typeof setTimeout === "function"
    );
    gsColdHydrationDone = true;
    if (shouldYieldColdDom) {
      gsPendingDomTimerId = setTimeout(() => {
        gsPendingDomTimerId = null;
        if (token !== gsSearchQueryToken) return;
        renderGlobalSearchResultsDom(metaMatches, { announce, focusIndexOnLoadMoreEnd });
      }, 0);
      return;
    }
    renderGlobalSearchResultsDom(metaMatches, { announce, focusIndexOnLoadMoreEnd });
  };

  if (!needsColdSlice) {
    for (let i = 0; i < ctx.items.length; i++) {
      accumulateGlobalSearchItem(ctx, ctx.items[i]);
    }
    mountEvaluatedResults(finalizeGlobalSearchEval(ctx));
    return;
  }

  runTimeSlicedItemLoop(ctx.items, {
    batchSize: GLOBAL_SEARCH_COLD_BATCH_SIZE,
    sliceMs: GLOBAL_SEARCH_COLD_SLICE_MS,
    isActive: () => token === gsSearchQueryToken,
    onCancel: cancelFn => { gsCancelEvalBatch = cancelFn; },
    onItem: it => accumulateGlobalSearchItem(ctx, it),
    onComplete: () => mountEvaluatedResults(finalizeGlobalSearchEval(ctx))
  });
}

const debouncedRenderGlobalSearch = debounce(() => renderGlobalSearchResults({ announce: true }), 100);

function openGlobalSearchModal() {
  closeHeaderPopovers();
  dismissToast();
  const input = $("#globalSearchInput");
  if (input) {
    state.recentSearches = loadRecentSearches();
    input.value = state.globalSearch || "";
    const clearBtn = $("#clearGlobalSearch");
    if (clearBtn) clearBtn.hidden = !state.globalSearch;
    renderGlobalSearchResults({ announce: false });
    input.focus();
    return;
  }
  if (typeof window !== "undefined" && window.location) {
    window.location.href = "/calendar";
  }
}

let suppressRecentTrayOnNextFocus = false;
const globalSearchInputEl = $("#globalSearchInput");
const searchControlsWrapEl = globalSearchInputEl && typeof globalSearchInputEl.closest === "function"
  ? globalSearchInputEl.closest(".gs-controls")
  : null;
const recentQueriesTrayEl = $("#recentQueriesTray");
const recentQueriesDropdown = createDismissibleDropdown({
  getPanel: () => $("#recentQueriesTray"),
  getContainer: () => searchControlsWrapEl
});

bindSearchInputWithClear({
  input: globalSearchInputEl,
  clearBtn: $("#clearGlobalSearch"),
  getClearBtn: () => $("#clearGlobalSearch"),
  trimForClear: false,
  hideClearWithFocus: true,
  onInput: value => {
    pauseIdleSearchPrecomputation();
    gsSearchQueryToken++;
    cancelGlobalSearchBatch();
    state.globalSearch = value;
    globalSearchUserExpanded = false;
    state.globalSearchLimit = getInitialGlobalSearchPageSize();
    if (state.globalSearch) hideRecentQueriesTray();
    else showRecentQueriesTray();
    debouncedRenderGlobalSearch();
  },
  onClear: () => {
    debouncedRenderGlobalSearch.cancel();
    pauseIdleSearchPrecomputation();
    state.globalSearch = "";
    globalSearchUserExpanded = false;
    state.globalSearchLimit = getInitialGlobalSearchPageSize();
    showRecentQueriesTray();
    renderGlobalSearchResults({ announce: true });
  }
});
if (globalSearchInputEl) {
  globalSearchInputEl.addEventListener("focus", e => {
    if (suppressRecentTrayOnNextFocus) {
      suppressRecentTrayOnNextFocus = false;
      return;
    }
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  globalSearchInputEl.addEventListener("click", e => {
    if (!normArSearch(e.target.value)) showRecentQueriesTray();
  });
  recentQueriesDropdown.bindEscapeOn(globalSearchInputEl, { onlyWhenOpen: true });
  globalSearchInputEl.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
      pauseIdleSearchPrecomputation();
      if (normArSearch(e.target.value)) {
        addRecentSearch(e.target.value);
        hideRecentQueriesTray();
      }
      renderGlobalSearchResults({ announce: true });
    }
  });
}
if (recentQueriesTrayEl && typeof recentQueriesTrayEl.addEventListener === "function") {
  recentQueriesTrayEl.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !recentQueriesDropdown.isOpen()) return;
    e.preventDefault();
    e.stopPropagation();
    hideRecentQueriesTray();
    if (globalSearchInputEl) {
      suppressRecentTrayOnNextFocus = true;
      focusElementSafely(globalSearchInputEl);
    }
  });
}
recentQueriesDropdown.bindGlobalDismiss();
bindOnClick("#clearAllRecentQueriesBtn", () => clearAllRecentSearches());
bindOnClick("#globalSearchLoadMoreBtn", () => {
  const grid = $("#globalSearchGrid");
  const prevVisibleCount = gsCachedRenderedCount || (grid ? grid.childElementCount : getGlobalSearchLimit());
  globalSearchUserExpanded = true;
  state.globalSearchLimit = (state.globalSearchLimit || GLOBAL_SEARCH_PAGE_SIZE) + GLOBAL_SEARCH_PAGE_SIZE;
  if (appendNextGlobalSearchPage()) {
    return;
  }
  renderGlobalSearchResults({ announce: true, focusIndexOnLoadMoreEnd: prevVisibleCount });
});

function renderCalendarPage() {
  state.recentSearches = loadRecentSearches();
  initSearchAccordions();
  renderGlobalSearchResults({ announce: false });
}

Object.assign(coreHooks, {
  renderCalendarPage,
  openGlobalSearchModal,
  renderSearchCategories,
  renderGlobalSearchResults
});

const scheduleIdleSearchPrecomputation = createChunkedIdlePrecomputer(
  (items, start, end) => precomputeSearchFields(items, start, end),
  { scheduleFn: schedulePostPaintIdleWork }
);

bootPage({
  pageId: "calendar",
  catalogNeeds: { index: true, schedule: false, buckets: false },
  onBeforeRender() {
    state.recentSearches = loadRecentSearches();
    if (!globalSearchUserExpanded) {
      state.globalSearchLimit = getInitialGlobalSearchPageSize();
    }
    initSearchAccordions();
  },
  onRender() {
    renderCalendarPage();
    state.renderedTabs.calendar = true;
    state.dirtyTabs.calendar = false;
  },
  onCatalogHydrated(items) {
    scheduleIdleSearchPrecomputation(items);
    if (pendingPreHydrationDeedClick) {
      const { deedId, triggerEl } = pendingPreHydrationDeedClick;
      pendingPreHydrationDeedClick = null;
      openGlobalSearchCardById(deedId, triggerEl);
    }
  },
  onVisible({ persisted } = {}) {
    if (persisted && $("#globalSearchGrid")) {
      renderGlobalSearchResults({ announce: false });
    }
  }
});
