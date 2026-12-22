// Page entry module: Global Search (calendar.html).
import * as SharedShell from "../shared-shell.js";
import "../sunset-boundary.js";
import { focusElementSafely, preserveFocusAcrossRender, renderDataPending } from "../shared-shell.js";
import {
  $,
  coreHooks,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  readLocalStorageJson,
  writeLocalStorageJson,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  formatArCount,
  normalizeUiDigits,
  notifyBackupDataChanged
} from "../state.js";
import {
  bootPage,
  closeHeaderPopovers,
  dismissToast,
  scheduleIdleWork,
  debounce,
  escapeHtml,
  openItemReader
} from "../core-app.js";
import * as SearchHelpers from "../search-helpers.js";
import {
  CANONICAL_SHELF_ORDER,
  getCanonicalShelf,
  normArSearch,
  getItemTemporalCategory,
  getItemTemporalLabel,
  computeItemSearchFields,
  precomputeSearchFields,
  matchesAllTokens,
  titleMatchRank,
  isDiscoverableEntry
} from "../search-helpers.js";
import "../catalog-store.js";
import { isItemInAnyCollection } from "../collections-prefs.js";

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const GLOBAL_SEARCH_MOBILE_PAGE_SIZE = 16;
const GLOBAL_SEARCH_DESKTOP_PAGE_SIZE = 32;
let globalSearchUserExpanded = false;

function getInitialGlobalSearchPageSize(matchesDesktop = typeof isSearchDesktopViewport === "function" ? isSearchDesktopViewport() : false) {
  return matchesDesktop ? GLOBAL_SEARCH_DESKTOP_PAGE_SIZE : GLOBAL_SEARCH_MOBILE_PAGE_SIZE;
}

function bindOnClick(selector, handler) {
  const el = $(selector);
  if (el) el.onclick = handler;
  return el;
}

function matchesSearchFacets(it, tf, typeF, catF) {
  if (tf === "saved") {
    if (!isItemInAnyCollection(it.id)) return false;
  } else if (tf !== "all" && getItemTemporalCategory(it) !== tf) {
    return false;
  }
  if (typeF !== "all") {
    const itemType = typeof it.type === "string" ? it.type.trim() : "";
    if (itemType !== typeF) return false;
  }
  if (catF !== "all" && catF !== "الكل") {
    if (getCanonicalShelf(it) !== catF) return false;
  }
  return true;
}

function getSearchQuerySpec(query) {
  if (typeof SearchHelpers.buildExpandedQueryGroups === "function") {
    return SearchHelpers.buildExpandedQueryGroups(query);
  }
  const q = normArSearch(query);
  const tokens = q ? q.split(" ").filter(Boolean) : [];
  return tokens.length ? { tokens, phraseStrings: null, phraseAlts: null, tokenGroups: null } : null;
}

function getItemGlobalHaystack(it) {
  const sf = computeItemSearchFields(it);
  if (sf) return sf._sGlobal;
  const tagsText = Array.isArray(it.tags) && it.tags.length ? it.tags.join(" ") : "";
  return normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""} ${tagsText}`);
}

function matchesSearchQuerySpec(it, querySpec) {
  if (!querySpec) return true;
  const sf = computeItemSearchFields(it);
  if (sf && typeof SearchHelpers.matchesItemSearchQuery === "function") {
    return SearchHelpers.matchesItemSearchQuery(sf, querySpec);
  }
  const hay = sf ? sf._sGlobal : getItemGlobalHaystack(it);
  if (typeof SearchHelpers.matchesExpandedQuery === "function") {
    return SearchHelpers.matchesExpandedQuery(hay, querySpec);
  }
  return matchesAllTokens(hay, querySpec.tokens);
}

function getGlobalSearchMatches(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const querySpec = getSearchQuerySpec(query);
  const tf = temporalFilter || "all";
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const rank2 = [];
  const rank1 = [];
  const rank0 = [];
  const matches = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!isDiscoverableEntry(it) || !matchesSearchFacets(it, tf, typeF, catF)) continue;
    if (querySpec) {
      if (!matchesSearchQuerySpec(it, querySpec)) continue;
      const sf = computeItemSearchFields(it);
      const titleNorm = sf ? sf._sTitle : normArSearch(it.title);
      const rank = typeof SearchHelpers.titleMatchRankExpanded === "function"
        ? SearchHelpers.titleMatchRankExpanded(titleNorm, querySpec)
        : titleMatchRank(titleNorm, querySpec.tokens);
      if (rank === 2) rank2.push(it);
      else if (rank === 1) rank1.push(it);
      else rank0.push(it);
    } else {
      matches.push(it);
    }
  }
  if (querySpec) {
    return rank2.concat(rank1, rank0);
  }
  return matches;
}

/* Search Accordions ("الأعمال") & Categories Dropdown ("تصنيفات") */
const searchAccordionState = {
  acts: { userToggled: false, open: null }
};
let searchAccordionLayoutSyncBound = false;
let searchCatsDropdownGlobalBound = false;

function isSearchDesktopViewport() {
  if (typeof SharedShell !== "undefined" && typeof SharedShell.isDesktopViewport === "function") {
    return SharedShell.isDesktopViewport();
  }
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(min-width: 1024px)").matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= 1024;
}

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

function setSearchDisclosureOpen(key, isOpen, { restoreFocus = false, syncState = false, useSafeFocus = false } = {}) {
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
  if (section && section.classList) {
    section.classList.toggle("is-open", nextOpen);
  }
  if ((restoreFocus || focusInsideClosingPanel) && !nextOpen && toggleBtn) {
    if (useSafeFocus && typeof focusElementSafely === "function") {
      focusElementSafely(toggleBtn);
    } else if (typeof toggleBtn.focus === "function") {
      try {
        toggleBtn.focus({ preventScroll: true });
      } catch {
        toggleBtn.focus();
      }
    }
  }
}

function setSearchCatsDropdownOpen(isOpen, { restoreFocus = false } = {}) {
  setSearchDisclosureOpen("cats", isOpen, { restoreFocus, useSafeFocus: true });
}

function applySearchAccordionState(key, isOpen) {
  setSearchDisclosureOpen(key, isOpen, { syncState: true });
}

function syncSearchAccordionsToViewport(matchesDesktop = isSearchDesktopViewport()) {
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
      const nextOpen = catsToggle.getAttribute("aria-expanded") !== "true";
      setSearchCatsDropdownOpen(nextOpen);
    });
    catsToggle.addEventListener("keydown", e => {
      if (e.key === "Escape" && catsToggle.getAttribute("aria-expanded") === "true") {
        e.preventDefault();
        e.stopPropagation();
        setSearchCatsDropdownOpen(false, { restoreFocus: true });
      }
    });
  }
  if (catsPanel && !catsPanel.dataset?.dropdownBound) {
    if (catsPanel.dataset) catsPanel.dataset.dropdownBound = "1";
    catsPanel.addEventListener("keydown", e => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setSearchCatsDropdownOpen(false, { restoreFocus: true });
      }
    });
  }
  if (!searchCatsDropdownGlobalBound && typeof document !== "undefined" && typeof document.addEventListener === "function") {
    searchCatsDropdownGlobalBound = true;
    document.addEventListener("click", e => {
      const { section, panel } = getSearchAccordionElements("cats");
      if (!panel || panel.hidden) return;
      if (section && e?.target && typeof section.contains === "function" && section.contains(e.target)) return;
      setSearchCatsDropdownOpen(false);
    });
    document.addEventListener("focusin", e => {
      const { section, panel } = getSearchAccordionElements("cats");
      if (!panel || panel.hidden) return;
      if (section && e?.target && typeof section.contains === "function" && section.contains(e.target)) return;
      setSearchCatsDropdownOpen(false);
    });
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      const { panel } = getSearchAccordionElements("cats");
      if (!panel || panel.hidden) return;
      setSearchCatsDropdownOpen(false, { restoreFocus: true });
    });
  }
  setSearchCatsDropdownOpen(false);
  syncSearchAccordionsToViewport();
  if (!searchAccordionLayoutSyncBound) {
    if (typeof SharedShell !== "undefined" && typeof SharedShell.subscribeDesktopViewport === "function") {
      if (SharedShell.subscribeDesktopViewport(matches => syncSearchAccordionsToViewport(matches))) {
        searchAccordionLayoutSyncBound = true;
      }
    } else if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      const mq = window.matchMedia("(min-width: 1024px)");
      if (mq && typeof mq.addEventListener === "function") {
        searchAccordionLayoutSyncBound = true;
        mq.addEventListener("change", e => {
          syncSearchAccordionsToViewport(Boolean(e.matches));
        });
      }
    }
  }
}

/* Search Act Types ("الأعمال") & Categories ("تصنيفات") */
const FACET_FOCUS_OPTIONS = {
  getFocusKey: el => el?.dataset?.value || null,
  resolveTarget: (val, c) => Array.from(c.querySelectorAll(".cat-item")).find(b => b.dataset.value === val) || null,
  getFallbackTarget: c => c.querySelector(".cat-item") || null
};

function createSearchFacetController({
  listSelector,
  getEntries,
  getCacheRef,
  isActive,
  buildIcon,
  onSyncButton,
  syncSummary,
  applySelection,
  afterSelect
}) {
  let renderedRef = null;

  function syncSelection(entriesOverride = null) {
    const entries = Array.isArray(entriesOverride) ? entriesOverride : getEntries();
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
    const b = document.createElement("button");
    b.type = "button";
    b.className = "cat-item sl focus-inset";
    b.dataset.value = entry.value;
    const active = isActive(entry.value);
    const isZeroDisabled = Boolean(!active && entry.value !== "all" && entry.count === 0);
    b.setAttribute("aria-pressed", String(active));
    if (isZeroDisabled) {
      b.disabled = true;
      b.classList.add("is-zero");
    }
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

  function render(entriesOverride = null) {
    const listEl = $(listSelector);
    if (!state.dataLoaded) return;
    const entries = Array.isArray(entriesOverride) ? entriesOverride : getEntries();
    const cacheRef = getCacheRef();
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
    syncSelection(entries);
  }

  function refreshSelection(entriesOverride = null) {
    const listEl = $(listSelector);
    const cacheRef = getCacheRef();
    if (listEl && listEl.children && listEl.children.length > 0 && renderedRef === cacheRef) {
      syncSelection(Array.isArray(entriesOverride) ? entriesOverride : getEntries());
    } else {
      render(entriesOverride);
    }
  }

  function select(value) {
    debouncedRenderGlobalSearch.cancel();
    applySelection(value);
    globalSearchUserExpanded = false;
    state.globalSearchLimit = getInitialGlobalSearchPageSize();
    if (typeof afterSelect === "function") afterSelect();
    renderGlobalSearchResults({ announce: true });
  }

  return { syncSelection, render, refreshSelection, select };
}

let actTypesCache = { dataRef: null, dataLen: -1, baseOrder: null };

function getSearchActTypesBase() {
  const items = Array.isArray(state.data) ? state.data : [];
  if (actTypesCache.dataRef === items && actTypesCache.dataLen === items.length && actTypesCache.baseOrder) {
    return actTypesCache.baseOrder;
  }
  const counts = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    const itemType = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "";
    if (!itemType) continue;
    counts.set(itemType, (counts.get(itemType) || 0) + 1);
  }
  const baseOrder = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => type);
  actTypesCache = { dataRef: items, dataLen: items.length, baseOrder };
  return baseOrder;
}

function getSearchActTypes() {
  const items = Array.isArray(state.data) ? state.data : [];
  const baseOrder = getSearchActTypesBase();
  const querySpec = getSearchQuerySpec(state.globalSearch);
  const tf = state.globalSearchTemporal || "all";
  const catF = state.globalSearchCategory || "all";
  const counts = new Map();
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    if (!matchesSearchFacets(it, tf, "all", catF)) continue;
    if (querySpec && !matchesSearchQuerySpec(it, querySpec)) continue;
    total++;
    const itemType = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "";
    if (!itemType) continue;
    counts.set(itemType, (counts.get(itemType) || 0) + 1);
  }
  const sorted = baseOrder.map(type => ({
    label: type,
    value: type,
    count: counts.get(type) || 0
  }));
  return [
    { label: "الكل", value: "all", count: total },
    ...sorted
  ];
}

function syncSearchActTypesSelection(typesOverride = null) {
  const actsTotal = $("#searchActsTotal");
  const activeType = state.globalSearchType || "all";
  if (actsTotal) {
    const isFiltered = activeType !== "all";
    const typesList = typesOverride || getSearchActTypes();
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
  getEntries: getSearchActTypes,
  getCacheRef: () => actTypesCache.baseOrder,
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

function renderSearchActTypes() {
  actTypesFacet.render();
}

let categoriesCache = { dataRef: null, dataLen: -1, baseOrder: null };

function getSearchCategoriesOrder() {
  const items = Array.isArray(state.data) ? state.data : [];
  if (categoriesCache.dataRef === items && categoriesCache.dataLen === items.length && categoriesCache.baseOrder) {
    return categoriesCache.baseOrder;
  }
  const counts = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const baseOrder = Array.from(counts.entries())
    .sort(compareCanonicalShelfEntries)
    .map(([label]) => label);
  categoriesCache = { dataRef: items, dataLen: items.length, baseOrder };
  return baseOrder;
}

function getSearchCategoriesBase() {
  const items = Array.isArray(state.data) ? state.data : [];
  const baseOrder = getSearchCategoriesOrder();
  const querySpec = getSearchQuerySpec(state.globalSearch);
  const rawTf = state.globalSearchTemporal || "all";
  const tf = rawTf === "saved" ? "all" : rawTf;
  const typeF = state.globalSearchType || "all";
  const counts = new Map();
  let total = 0;
  let savedCount = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    if (!matchesSearchFacets(it, tf, typeF, "all")) continue;
    if (querySpec && !matchesSearchQuerySpec(it, querySpec)) continue;
    total++;
    if (isItemInAnyCollection(it.id)) savedCount++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const sorted = baseOrder.map(label => ({
    label,
    value: label,
    count: counts.get(label) || 0
  }));
  return { total, savedCount, sorted };
}

function getSearchCategories() {
  const base = getSearchCategoriesBase();
  return [
    { label: "الكل", value: "all", count: base.total },
    { label: "محفوظاتي", value: "saved", count: base.savedCount, isSaved: true },
    ...base.sorted
  ];
}

function compareCanonicalShelfEntries(a, b) {
  const pa = CANONICAL_SHELF_ORDER.indexOf(a[0]);
  const pb = CANONICAL_SHELF_ORDER.indexOf(b[0]);
  if (pa !== -1 && pb !== -1) return pa - pb;
  if (pa !== -1) return -1;
  if (pb !== -1) return 1;
  return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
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
  getEntries: getSearchCategories,
  getCacheRef: () => categoriesCache.baseOrder,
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

function evaluateGlobalSearchState(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const items = Array.isArray(state.data) ? state.data : [];
  const actBaseOrder = getSearchActTypesBase();
  const catBaseOrder = getSearchCategoriesOrder();
  const querySpec = getSearchQuerySpec(query);
  const rawTf = temporalFilter || "all";
  const isSavedTf = rawTf === "saved";
  const nonSavedTf = isSavedTf ? "all" : rawTf;
  const typeF = typeFilter || "all";
  const catF = categoryFilter || "all";
  const hasTypeFilter = typeF !== "all";
  const hasCatFilter = catF !== "all" && catF !== "الكل";

  const rank2 = [];
  const rank1 = [];
  const rank0 = [];
  const plainMatches = [];

  const actCounts = new Map();
  let actTotal = 0;

  const catCounts = new Map();
  let catTotal = 0;
  let savedCount = 0;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    if (nonSavedTf !== "all" && getItemTemporalCategory(it) !== nonSavedTf) continue;

    const itemType = typeof it.type === "string" ? it.type.trim() : "";
    const matchesType = !hasTypeFilter || itemType === typeF;
    const shelf = getCanonicalShelf(it);
    const matchesCat = !hasCatFilter || shelf === catF;
    const isSaved = isSavedTf ? isItemInAnyCollection(it.id) : false;
    const inActFacet = (!isSavedTf || isSaved) && matchesCat;
    const inCatFacet = matchesType;

    if (!inActFacet && !inCatFacet) continue;
    if (querySpec && !matchesSearchQuerySpec(it, querySpec)) continue;

    if (inActFacet) {
      actTotal++;
      if (itemType) {
        actCounts.set(itemType, (actCounts.get(itemType) || 0) + 1);
      }
    }

    if (inCatFacet) {
      catTotal++;
      if (isSavedTf ? isSaved : isItemInAnyCollection(it.id)) savedCount++;
      catCounts.set(shelf, (catCounts.get(shelf) || 0) + 1);
    }

    if (inActFacet && inCatFacet) {
      if (querySpec) {
        const sf = computeItemSearchFields(it);
        const titleNorm = sf ? sf._sTitle : normArSearch(it.title);
        const rank = typeof SearchHelpers.titleMatchRankExpanded === "function"
          ? SearchHelpers.titleMatchRankExpanded(titleNorm, querySpec)
          : titleMatchRank(titleNorm, querySpec.tokens);
        if (rank === 2) rank2.push(it);
        else if (rank === 1) rank1.push(it);
        else rank0.push(it);
      } else {
        plainMatches.push(it);
      }
    }
  }

  const matches = querySpec ? rank2.concat(rank1, rank0) : plainMatches;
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

function syncGlobalSearchLimitToViewport(matchesDesktop = typeof isSearchDesktopViewport === "function" ? isSearchDesktopViewport() : false) {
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
    const row = document.createElement("div");
    row.className = "recent-query-item";
    row.setAttribute("role", "listitem");

    const chipBtn = document.createElement("button");
    chipBtn.type = "button";
    chipBtn.className = "recent-query-chip sl focus-inset";
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl focus-inset";
    removeBtn.setAttribute("aria-label", `إزالة ${q} من البحث الأخير`);
    removeBtn.innerHTML = ic("close", "s14");
    removeBtn.onclick = e => {
      e.stopPropagation();
      removeRecentSearch(q);
    };

    row.appendChild(chipBtn);
    row.appendChild(removeBtn);
    listEl.appendChild(row);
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
  const tray = $("#recentQueriesTray");
  if (tray) tray.hidden = true;
}

function createGlobalSearchCard(it) {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl focus-inset";
  btn.dataset.itemId = String(it.id);
  btn.dataset.deedId = String(it.id);

  const shelf = getCanonicalShelf(it);
  const itemType = typeof it.type === "string" ? it.type.trim() : "";
  const isRedundantType = Boolean(itemType && shelf && itemType.replace(/^ال/, "") === shelf.replace(/^ال/, ""));
  const metaText = shelf
    ? (itemType && !isRedundantType ? `${shelf} • ${itemType}` : shelf)
    : itemType;

  btn.innerHTML = `
    <div class="gs-card-head">
      <div class="lib-title">${escapeHtml(normalizeUiDigits(it.title || ""))}</div>
    </div>
    <div class="lib-card-foot">
      <div class="lib-meta">${escapeHtml(normalizeUiDigits(metaText))}</div>
    </div>
  `;
  btn.onclick = () => {
    if (normArSearch(state.globalSearch)) addRecentSearch(state.globalSearch);
    openItemReader(it, { dateObj: state.hijri, triggerEl: btn });
  };
  wrap.appendChild(btn);
  return wrap;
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
  const isSaved = tf === "saved";
  const hasQuery = Boolean(qNorm);
  const hasType = typeF !== "all";
  const hasCat = catF !== "all" && catF !== "الكل";
  const safeQuery = escapeHtml(rawQuery);
  const safeType = escapeHtml(typeF);
  const safeCat = escapeHtml(catF);

  if (isSaved) {
    if (!hasAnySavedDeed()) {
      return "لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي.";
    }
    if (hasQuery && hasType) {
      return `لا توجد أعمال محفوظة مطابقة للبحث «${safeQuery}» ضمن «${safeType}».`;
    }
    if (hasQuery) {
      return `لا توجد أعمال محفوظة مطابقة للبحث «${safeQuery}».`;
    }
    if (hasType) {
      return `لا توجد أعمال محفوظة مطابقة لنوع العمل «${safeType}».`;
    }
    return "لا توجد أعمال محفوظة مطابقة للتصفية الحالية.";
  }

  if (!hasQuery && (hasType || hasCat)) {
    if (hasType && hasCat) {
      return `لا توجد أعمال مطابقة لتصفية «${safeType}» ضمن تصنيف «${safeCat}».`;
    }
    if (hasType) {
      return `لا توجد أعمال مطابقة لنوع العمل «${safeType}».`;
    }
    return `لا توجد أعمال مطابقة لتصنيف «${safeCat}».`;
  }

  if (hasQuery) {
    if (hasType && hasCat) {
      return `لا توجد نتائج مطابقة للبحث «${safeQuery}» ضمن «${safeType}» و«${safeCat}».`;
    }
    if (hasType) {
      return `لا توجد نتائج مطابقة للبحث «${safeQuery}» ضمن «${safeType}».`;
    }
    if (hasCat) {
      return `لا توجد نتائج مطابقة للبحث «${safeQuery}» ضمن تصنيف «${safeCat}».`;
    }
    return `لا توجد نتائج مطابقة للبحث «${safeQuery}».`;
  }

  return "لا توجد نتائج مطابقة للتصفية الحالية.";
}

function resetAllGlobalSearchFilters() {
  if (typeof debouncedRenderGlobalSearch === "function" && typeof debouncedRenderGlobalSearch.cancel === "function") {
    debouncedRenderGlobalSearch.cancel();
  }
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

function syncGlobalSearchFooterUi(countEl, loadMoreBtn, shownCount, totalCount, focusTargetOnHide = null) {
  if (countEl) {
    countEl.textContent = shownCount < totalCount
      ? `عرض ${shownCount} من ${formatArCount(totalCount, { one: "عمل واحد", two: "عملين", few: "أعمال", many: "عملاً", other: "عمل" })}`
      : formatArCount(totalCount, { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" });
  }
  if (loadMoreBtn) {
    const remaining = totalCount - shownCount;
    if (remaining > 0) {
      loadMoreBtn.textContent = `عرض المزيد (${formatArCount(remaining, { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" })})`;
      loadMoreBtn.hidden = false;
    } else {
      hideAndMoveFocus(loadMoreBtn, focusTargetOnHide || $("#globalSearchInput"));
    }
  }
}

function appendNextGlobalSearchPage() {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid || !Array.isArray(gsCachedCombined) || !gsCachedCombined.length) return false;
  const qNorm = normArSearch(state.globalSearch);
  if (qNorm !== gsCachedQNorm) return false;
  const currentDomCount = typeof grid.querySelectorAll === "function" ? grid.querySelectorAll(".gs-card").length : grid.childElementCount;
  if (currentDomCount !== gsCachedRenderedCount || gsCachedRenderedCount >= gsCachedCombined.length) {
    return false;
  }
  const nextLimit = getGlobalSearchLimit();
  const slice = gsCachedCombined.slice(gsCachedRenderedCount, nextLimit);
  if (!slice.length) return false;

  const frag = document.createDocumentFragment();
  let firstNewCard = null;
  for (let i = 0; i < slice.length; i++) {
    const card = createGlobalSearchCard(slice[i]);
    if (!firstNewCard) firstNewCard = card;
    frag.appendChild(card);
  }
  grid.appendChild(frag);
  gsCachedRenderedCount += slice.length;

  syncGlobalSearchFooterUi(countEl, loadMoreBtn, gsCachedRenderedCount, gsCachedCombined.length, firstNewCard);
  if (firstNewCard) {
    focusElementSafely(firstNewCard);
  }
  announceStatus(`تم تحميل ${formatArCount(slice.length, { one: "نتيجة إضافية واحدة", two: "نتيجتين إضافيتين", few: "نتائج إضافية", many: "نتيجة إضافية", other: "نتيجة إضافية" })}، يُعرض الآن ${gsCachedRenderedCount} من ${gsCachedCombined.length}`);
  return true;
}

function renderGlobalSearchResultsDom(metaMatches, { announce = false, focusIndexOnLoadMoreEnd = -1 } = {}) {
  const grid = $("#globalSearchGrid");
  const countEl = $("#globalSearchCount");
  const loadMoreBtn = $("#globalSearchLoadMoreBtn");
  if (!grid) return;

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
      allActsLabel.textContent = `${typeF} • ${catF}`;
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

  const activeEl = typeof document !== "undefined" ? document.activeElement : null;
  const focusInGrid = Boolean(
    activeEl &&
    activeEl !== document.body &&
    activeEl !== document.documentElement &&
    typeof grid.contains === "function" &&
    grid.contains(activeEl)
  );
  let focusedCardId = null;
  let focusedCardIndex = -1;
  if (focusInGrid) {
    const focusedCard = typeof activeEl.closest === "function" ? activeEl.closest(".gs-card") : activeEl;
    if (focusedCard && focusedCard.dataset) {
      focusedCardId = focusedCard.dataset.deedId || focusedCard.dataset.itemId || null;
    }
    if (typeof grid.querySelectorAll === "function") {
      const prevCards = Array.from(grid.querySelectorAll(".gs-card"));
      focusedCardIndex = prevCards.indexOf(focusedCard);
    }
  }

  grid.innerHTML = "";
  if (!combined.length) {
    gsCachedCombined = null;
    gsCachedQNorm = qNorm;
    gsCachedRenderedCount = 0;
    const emptyWrap = document.createElement("div");
    emptyWrap.className = "gs-empty-wrap";
    const emptyMsg = buildEmptySearchMessage({ qNorm, rawQuery, tf, typeF, catF });
    emptyWrap.innerHTML = `<p class="gs-empty">${emptyMsg}</p>`;
    let resetBtn = null;
    if (hasAnyFilter) {
      resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn tonal sl gs-empty-reset-btn";
      resetBtn.id = "globalSearchResetBtn";
      resetBtn.textContent = "إعادة ضبط التصفية";
      resetBtn.onclick = () => resetAllGlobalSearchFilters();
      emptyWrap.appendChild(resetBtn);
    }
    grid.appendChild(emptyWrap);
    if (countEl) countEl.textContent = "0 عمل";
    if (loadMoreBtn) hideAndMoveFocus(loadMoreBtn, resetBtn || $("#searchResultsHeading") || $("#globalSearchInput"));
    if (focusInGrid) {
      focusElementSafely(resetBtn || $("#searchResultsHeading") || $("#globalSearchInput"));
    }
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    frag.appendChild(createGlobalSearchCard(visible[i]));
  }
  grid.appendChild(frag);
  gsCachedCombined = combined;
  gsCachedQNorm = qNorm;
  gsCachedRenderedCount = visible.length;

  const nextCards = typeof grid.querySelectorAll === "function" ? Array.from(grid.querySelectorAll(".gs-card")) : [];
  const focusTargetOnHide = focusIndexOnLoadMoreEnd >= 0
    ? (nextCards[focusIndexOnLoadMoreEnd] || nextCards[nextCards.length - 1] || $("#globalSearchInput"))
    : $("#globalSearchInput");
  syncGlobalSearchFooterUi(countEl, loadMoreBtn, visible.length, combined.length, focusTargetOnHide);

  if (focusInGrid && focusIndexOnLoadMoreEnd < 0 && nextCards.length) {
    let restoreTarget = focusedCardId
      ? nextCards.find(c => (c.dataset && (c.dataset.deedId || c.dataset.itemId)) === focusedCardId) || null
      : null;
    if (!restoreTarget) {
      const idx = focusedCardIndex >= 0 ? Math.min(focusedCardIndex, nextCards.length - 1) : 0;
      restoreTarget = nextCards[idx];
    }
    focusElementSafely(restoreTarget);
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

  if (!state.dataLoaded) {
    if (countEl) countEl.textContent = "جارٍ التحميل...";
    if (loadMoreBtn) loadMoreBtn.hidden = true;
    renderDataPending(grid);
    return;
  }

  const qNorm = normArSearch(state.globalSearch);
  if (qNorm) {
    hideRecentQueriesTray();
  }

  const { matches: metaMatches, actTypeEntries, categoryEntries } = evaluateGlobalSearchState(
    state.globalSearch,
    state.globalSearchTemporal,
    state.globalSearchType,
    state.globalSearchCategory
  );
  refreshAllSearchFacets({ actTypeEntries, categoryEntries });
  renderGlobalSearchResultsDom(metaMatches, { announce, focusIndexOnLoadMoreEnd });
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

function dismissRecentTrayOnEscape(e, returnFocusToInput) {
  if (!e || e.key !== "Escape") return;
  const tray = $("#recentQueriesTray");
  if (!tray || tray.hidden) return;
  e.preventDefault();
  hideRecentQueriesTray();
  if (returnFocusToInput && globalSearchInputEl) {
    suppressRecentTrayOnNextFocus = true;
    focusElementSafely(globalSearchInputEl);
  }
}

if (globalSearchInputEl) {
  globalSearchInputEl.oninput = e => {
    state.globalSearch = e.target.value;
    globalSearchUserExpanded = false;
    state.globalSearchLimit = getInitialGlobalSearchPageSize();
    const clearBtn = $("#clearGlobalSearch");
    if (state.globalSearch) {
      if (clearBtn) clearBtn.hidden = false;
      hideRecentQueriesTray();
    } else {
      if (clearBtn) hideAndMoveFocus(clearBtn, globalSearchInputEl);
      showRecentQueriesTray();
    }
    debouncedRenderGlobalSearch();
  };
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
  globalSearchInputEl.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      dismissRecentTrayOnEscape(e, false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      debouncedRenderGlobalSearch.cancel();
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
    dismissRecentTrayOnEscape(e, true);
  });
}
if (searchControlsWrapEl && typeof searchControlsWrapEl.addEventListener === "function") {
  searchControlsWrapEl.addEventListener("focusout", e => {
    const tray = $("#recentQueriesTray");
    if (!tray || tray.hidden) return;
    const nextFocus = e && e.relatedTarget;
    if (nextFocus && typeof searchControlsWrapEl.contains === "function" && searchControlsWrapEl.contains(nextFocus)) {
      return;
    }
    setTimeout(() => {
      const curActive = typeof document !== "undefined" ? document.activeElement : null;
      if (!curActive || (typeof searchControlsWrapEl.contains === "function" && !searchControlsWrapEl.contains(curActive))) {
        hideRecentQueriesTray();
      }
    }, 0);
  });
}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("pointerdown", e => {
    const tray = $("#recentQueriesTray");
    if (!tray || tray.hidden) return;
    const target = e && e.target;
    if (searchControlsWrapEl && target && typeof searchControlsWrapEl.contains === "function" && searchControlsWrapEl.contains(target)) {
      return;
    }
    hideRecentQueriesTray();
  });
}
const clearGlobalSearchBtnEl = bindOnClick("#clearGlobalSearch", () => {
  debouncedRenderGlobalSearch.cancel();
  const input = $("#globalSearchInput");
  if (input) input.value = "";
  state.globalSearch = "";
  globalSearchUserExpanded = false;
  state.globalSearchLimit = getInitialGlobalSearchPageSize();
  hideAndMoveFocus(clearGlobalSearchBtnEl, input, true);
  showRecentQueriesTray();
  renderGlobalSearchResults({ announce: true });
});
bindOnClick("#clearAllRecentQueriesBtn", () => clearAllRecentSearches());
bindOnClick("#globalSearchLoadMoreBtn", () => {
  const grid = $("#globalSearchGrid");
  const prevVisibleCount = grid && typeof grid.querySelectorAll === "function"
    ? grid.querySelectorAll(".gs-card").length
    : getGlobalSearchLimit();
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

const scheduleIdleSearchPrecomputation = typeof SearchHelpers.createChunkedIdlePrecomputer === "function"
  ? SearchHelpers.createChunkedIdlePrecomputer(
      (items, start, end) => precomputeSearchFields(items, start, end),
      { scheduleFn: scheduleIdleWork }
    )
  : items => {
      if (Array.isArray(items) && items.length) precomputeSearchFields(items, 0, items.length);
    };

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
  },
  onVisible({ persisted } = {}) {
    if (persisted && $("#globalSearchGrid")) {
      renderGlobalSearchResults({ announce: false });
    }
  }
});
