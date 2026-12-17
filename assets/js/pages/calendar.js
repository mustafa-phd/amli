// Page entry module: Global Search (calendar.html).
import { preserveFocusAcrossRender, renderDataPending } from "../shared-shell.js";
import {
  $,
  coreHooks,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  normalizeRecentSearchesList,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  hideAndMoveFocus,
  formatArCount,
  isArabicDiacriticCode,
  foldArabicCharCode,
  normalizeUiDigits,
  notifyBackupDataChanged
} from "../state.js";
import {
  bootPage,
  itemDetailCache,
  bodySearchIndexCache,
  closeHeaderPopovers,
  dismissToast,
  scheduleIdleWork,
  debounce,
  escapeHtml,
  hasValidArabicString,
  hasArabicText,
  openItemReader
} from "../core-app.js";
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
import {
  readCachedDetailKeysFromIdb,
  readDetailsBatchFromIdb
} from "../catalog-store.js";
import { isItemInAnyCollection } from "../collections-prefs.js";

const GLOBAL_SEARCH_PAGE_SIZE = 25;
const GLOBAL_SEARCH_MOBILE_PAGE_SIZE = 16;
const GLOBAL_SEARCH_DESKTOP_PAGE_SIZE = 32;
let globalSearchUserExpanded = false;

function isSearchDesktopViewport() {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(min-width: 1024px)").matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= 1024;
}

function getInitialGlobalSearchPageSize(matchesDesktop = isSearchDesktopViewport()) {
  return matchesDesktop ? GLOBAL_SEARCH_DESKTOP_PAGE_SIZE : GLOBAL_SEARCH_MOBILE_PAGE_SIZE;
}

function bindOnClick(selector, handler) {
  const el = $(selector);
  if (el) el.onclick = handler;
  return el;
}

function focusPreventScroll(el) {
  if (!el || typeof el.focus !== "function") return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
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

function getGlobalSearchMatches(
  query = state.globalSearch,
  temporalFilter = state.globalSearchTemporal,
  typeFilter = state.globalSearchType,
  categoryFilter = state.globalSearchCategory
) {
  const q = normArSearch(query);
  const tokens = q ? q.split(" ") : [];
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
    if (tokens.length) {
      const sf = computeItemSearchFields(it);
      const hay = sf ? sf._sGlobal : normArSearch(`${it.title || ""} ${it.about || ""} ${it.main || ""} ${getCanonicalShelf(it)} ${getItemTemporalLabel(it)} ${it.temporal || ""}`);
      if (!matchesAllTokens(hay, tokens)) continue;
      const titleNorm = sf ? sf._sTitle : normArSearch(it.title);
      const rank = titleMatchRank(titleNorm, tokens);
      if (rank === 2) rank2.push(it);
      else if (rank === 1) rank1.push(it);
      else rank0.push(it);
    } else {
      matches.push(it);
    }
  }
  if (tokens.length) {
    return rank2.concat(rank1, rank0);
  }
  return matches;
}

/* Search Accordions ("الأعمال") & Categories Dropdown ("تصنيفات") */
const SEARCH_ACCORDION_DESKTOP_MQ = "(min-width: 1024px)";
const searchAccordionState = {
  acts: { userToggled: false, open: null }
};
let searchAccordionLayoutSyncBound = false;
let searchCatsDropdownGlobalBound = false;

function isSearchAccordionDesktop() {
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(SEARCH_ACCORDION_DESKTOP_MQ).matches;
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

function setSearchCatsDropdownOpen(isOpen, { restoreFocus = false } = {}) {
  const { section, toggleBtn, panel } = getSearchAccordionElements("cats");
  const nextOpen = Boolean(isOpen);
  const focusInsideClosingPanel = Boolean(
    !nextOpen &&
    panel &&
    typeof document !== "undefined" &&
    document.activeElement &&
    typeof panel.contains === "function" &&
    panel.contains(document.activeElement)
  );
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
    focusPreventScroll(toggleBtn);
  }
}

function applySearchAccordionState(key, isOpen) {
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
  if (searchAccordionState[key]) searchAccordionState[key].open = nextOpen;
  if (toggleBtn && toggleBtn.getAttribute("aria-expanded") !== String(nextOpen)) {
    toggleBtn.setAttribute("aria-expanded", String(nextOpen));
  }
  if (panel && panel.hidden !== !nextOpen) {
    panel.hidden = !nextOpen;
  }
  if (section && section.classList) {
    section.classList.toggle("is-open", nextOpen);
  }
  if (focusInsideClosingPanel && toggleBtn && typeof toggleBtn.focus === "function") {
    try {
      toggleBtn.focus({ preventScroll: true });
    } catch {
      toggleBtn.focus();
    }
  }
}

function syncSearchAccordionsToViewport(matchesDesktop = isSearchAccordionDesktop()) {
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
    document.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      const { panel } = getSearchAccordionElements("cats");
      if (!panel || panel.hidden) return;
      setSearchCatsDropdownOpen(false, { restoreFocus: true });
    });
  }
  setSearchCatsDropdownOpen(false);
  syncSearchAccordionsToViewport();
  if (!searchAccordionLayoutSyncBound && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    const mq = window.matchMedia(SEARCH_ACCORDION_DESKTOP_MQ);
    if (mq && typeof mq.addEventListener === "function") {
      searchAccordionLayoutSyncBound = true;
      mq.addEventListener("change", e => {
        syncSearchAccordionsToViewport(Boolean(e.matches));
      });
    }
  }
}

/* Search Act Types ("الأعمال") & Categories ("تصنيفات") */
let actTypesCache = { dataRef: null, dataLen: -1, list: null };
let renderedActTypesRef = null;

const CAT_LIST_FOCUS_OPTS = {
  getFocusKey: el => el?.dataset?.value || null,
  resolveTarget: (val, c) => Array.from(c.querySelectorAll(".cat-item")).find(b => b.dataset.value === val) || null,
  getFallbackTarget: c => c.querySelector(".cat-item") || null
};

function getSearchActTypes() {
  const items = Array.isArray(state.data) ? state.data : [];
  if (actTypesCache.dataRef === items && actTypesCache.dataLen === items.length && actTypesCache.list) {
    return actTypesCache.list;
  }
  const counts = new Map();
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    total++;
    const itemType = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "";
    if (!itemType) continue;
    counts.set(itemType, (counts.get(itemType) || 0) + 1);
  }
  const sorted = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type, count]) => ({ label: type, value: type, count }));
  const list = [
    { label: "الكل", value: "all", count: total },
    ...sorted
  ];
  actTypesCache = { dataRef: items, dataLen: items.length, list };
  return list;
}

function syncSearchActTypesSelection(typesOverride = null) {
  const actsList = $("#searchActsList");
  const actsTotal = $("#searchActsTotal");
  const activeType = state.globalSearchType || "all";
  if (actsList) {
    const buttons = typeof actsList.querySelectorAll === "function"
      ? actsList.querySelectorAll(".cat-item")
      : (actsList.children || []);
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (!btn || !btn.dataset) continue;
      const val = btn.dataset.value;
      const nextPressed = String(val === "all" ? activeType === "all" : activeType === val);
      if (btn.getAttribute("aria-pressed") !== nextPressed) {
        btn.setAttribute("aria-pressed", nextPressed);
      }
    }
  }
  if (actsTotal) {
    const isFiltered = activeType !== "all";
    const typesList = typesOverride || actTypesCache.list || getSearchActTypes();
    const totalDeeds = typesList[0] && typeof typesList[0].count === "number" ? typesList[0].count : 0;
    const summary = isFiltered
      ? activeType
      : formatArCount(totalDeeds, { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" });
    if (actsTotal.textContent !== summary) actsTotal.textContent = summary;
    actsTotal.classList?.toggle("is-filtered", isFiltered);
  }
}

function selectSearchActType(value) {
  debouncedRenderGlobalSearch.cancel();
  const nextType = (!value || value === "all" || value === "الكل") ? "all" : value;
  state.globalSearchType = nextType;
  globalSearchUserExpanded = false;
  state.globalSearchLimit = getInitialGlobalSearchPageSize();
  const actsList = $("#searchActsList");
  if (actsList && actsList.children && actsList.children.length > 0 && renderedActTypesRef === actTypesCache.list) {
    syncSearchActTypesSelection(renderedActTypesRef);
  } else {
    renderSearchActTypes();
  }
  renderGlobalSearchResults({ announce: true });
}

function buildActTypeButton({ label, value, count }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  b.dataset.value = value;
  const activeType = state.globalSearchType || "all";
  const active = value === "all" ? activeType === "all" : activeType === value;
  b.setAttribute("aria-pressed", String(active));
  b.innerHTML = `
    <span class="cat-item-label">
      ${ic("check", "s16 cat-item-check")}
      <span class="cat-item-text">${escapeHtml(label)}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectSearchActType(value);
  return b;
}

function renderSearchActTypes() {
  const actsList = $("#searchActsList");
  if (!state.dataLoaded) return;
  const types = getSearchActTypes();
  if (actsList) {
    if (renderedActTypesRef === types && actsList.children && actsList.children.length === types.length) {
      syncSearchActTypesSelection(types);
      return;
    }
    preserveFocusAcrossRender(
      actsList,
      () => {
        actsList.innerHTML = "";
        const frag = document.createDocumentFragment();
        types.forEach(entry => frag.appendChild(buildActTypeButton(entry)));
        actsList.appendChild(frag);
      },
      CAT_LIST_FOCUS_OPTS
    );
    renderedActTypesRef = types;
  }
  syncSearchActTypesSelection(types);
}

let categoriesCache = { dataRef: null, dataLen: -1, total: 0, sorted: null, discoverableIds: null };
let renderedCategoriesSortedRef = null;

function getSearchCategoriesBase() {
  const items = Array.isArray(state.data) ? state.data : [];
  if (categoriesCache.dataRef === items && categoriesCache.dataLen === items.length && categoriesCache.sorted) {
    return categoriesCache;
  }
  const counts = new Map();
  let total = 0;
  const discoverableIds = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!isDiscoverableEntry(it)) continue;
    total++;
    discoverableIds.push(it.id);
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  }
  const sorted = Array.from(counts.entries())
    .sort(compareCanonicalShelfEntries)
    .map(([tag, count]) => ({ tag, value: tag, count }));
  categoriesCache = { dataRef: items, dataLen: items.length, total, sorted, discoverableIds };
  return categoriesCache;
}

function getSearchCategories() {
  const base = getSearchCategoriesBase();
  let savedCount = 0;
  const ids = base.discoverableIds || [];
  for (let i = 0; i < ids.length; i++) {
    if (isItemInAnyCollection(ids[i])) savedCount++;
  }
  return [
    { tag: "الكل", value: "all", count: base.total },
    { tag: "محفوظاتي", value: "saved", count: savedCount, isSaved: true },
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

function syncSearchCategoriesSelection(catsOverride = null) {
  const desktopList = $("#desktopCatList");
  const desktopTotal = $("#desktopCatsTotal");
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const savedEntry = Array.isArray(catsOverride) ? catsOverride.find(c => c && c.value === "saved") : null;
  if (desktopList) {
    const buttons = typeof desktopList.querySelectorAll === "function"
      ? desktopList.querySelectorAll(".cat-item")
      : (desktopList.children || []);
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (!btn || !btn.dataset) continue;
      const val = btn.dataset.value;
      const isSaved = val === "saved";
      const active = isSaved
        ? isSavedActive
        : (val === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === val));
      const nextPressed = String(active);
      if (btn.getAttribute("aria-pressed") !== nextPressed) {
        btn.setAttribute("aria-pressed", nextPressed);
      }
      if (isSaved) {
        const svgEl = typeof btn.querySelector === "function" ? btn.querySelector("svg") : null;
        if (svgEl) {
          setSvgIcon(svgEl, active ? "bookmark-fill" : "bookmark");
        }
        if (savedEntry && typeof btn.querySelector === "function") {
          const countEl = btn.querySelector(".cat-count");
          const nextCountStr = String(savedEntry.count);
          if (countEl && countEl.textContent !== nextCountStr) {
            countEl.textContent = nextCountStr;
          }
        }
      }
    }
  }
  const catsToggle = $("#searchCatsToggle");
  if (desktopTotal || catsToggle) {
    const isCatFiltered = !isSavedActive && activeCat !== "all" && activeCat !== "الكل";
    const isFiltered = isSavedActive || isCatFiltered;
    let summary;
    if (isSavedActive) {
      summary = "محفوظاتي";
    } else if (isCatFiltered) {
      summary = activeCat;
    } else {
      summary = "فلترة";
    }
    if (desktopTotal) {
      if (desktopTotal.textContent !== summary) desktopTotal.textContent = summary;
      desktopTotal.classList?.toggle("is-filtered", isFiltered);
    }
    if (catsToggle) {
      catsToggle.classList?.toggle("is-filtered", isFiltered);
      catsToggle.setAttribute("aria-label", isFiltered ? `فلترة حسب التصنيف: ${summary}` : "فلترة حسب التصنيفات");
    }
  }
}

function selectSearchCategory(value) {
  debouncedRenderGlobalSearch.cancel();
  applyCategorySelection(value);
  globalSearchUserExpanded = false;
  state.globalSearchLimit = getInitialGlobalSearchPageSize();
  setSearchCatsDropdownOpen(false, { restoreFocus: true });
  const desktopList = $("#desktopCatList");
  if (desktopList && desktopList.children && desktopList.children.length > 0 && renderedCategoriesSortedRef === categoriesCache.sorted) {
    syncSearchCategoriesSelection();
  } else {
    renderSearchCategories();
  }
  renderGlobalSearchResults({ announce: true });
}

function buildCategoryButton({ tag, value, count, isSaved }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  b.dataset.value = value;
  const isSavedActive = state.globalSearchTemporal === "saved";
  const activeCat = state.globalSearchCategory || "all";
  const active = isSaved
    ? isSavedActive
    : (value === "all" ? (!isSavedActive && activeCat === "all") : (!isSavedActive && activeCat === value));
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isSaved
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${escapeHtml(tag)}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectSearchCategory(value);
  return b;
}

function renderSearchCategories() {
  const desktopList = $("#desktopCatList");
  if (!state.dataLoaded) return;
  const cats = getSearchCategories();
  if (desktopList) {
    if (renderedCategoriesSortedRef === categoriesCache.sorted && desktopList.children && desktopList.children.length === cats.length) {
      syncSearchCategoriesSelection(cats);
      return;
    }
    preserveFocusAcrossRender(
      desktopList,
      () => {
        desktopList.innerHTML = "";
        const frag = document.createDocumentFragment();
        cats.forEach(entry => frag.appendChild(buildCategoryButton(entry)));
        desktopList.appendChild(frag);
      },
      CAT_LIST_FOCUS_OPTS
    );
    renderedCategoriesSortedRef = categoriesCache.sorted;
  }
  syncSearchCategoriesSelection(cats);
}

const MAFATIH_RECENT_SEARCHES_KEY = typeof RECENT_SEARCHES_KEY === "string" ? RECENT_SEARCHES_KEY : "mafatih_recent_searches_v1";
const MAX_RECENT_SEARCHES = typeof RECENT_SEARCHES_MAX_ITEMS === "number" ? RECENT_SEARCHES_MAX_ITEMS : 8;
const BODY_SEARCH_CHUNK_SIZE = 120;
let bodySearchScanToken = 0;
let activeBodyMatchesById = new Map();
let activeBodyScanQueryNorm = "";
let activeBodyScanComplete = false;
let activeBodyScanInFlight = false;
let activeBodyScanMetaMatches = [];

function resetBodySearchState({ cancelScan = false, queryNorm = "" } = {}) {
  if (cancelScan) bodySearchScanToken++;
  activeBodyMatchesById = new Map();
  activeBodyScanQueryNorm = queryNorm;
  activeBodyScanComplete = false;
  activeBodyScanInFlight = false;
}

function getGlobalSearchLimit() {
  return Number.isFinite(state.globalSearchLimit) && state.globalSearchLimit > 0
    ? state.globalSearchLimit
    : (typeof getInitialGlobalSearchPageSize === "function" ? getInitialGlobalSearchPageSize() : GLOBAL_SEARCH_PAGE_SIZE);
}

function syncGlobalSearchLimitToViewport(matchesDesktop = isSearchDesktopViewport()) {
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
  try {
    if (typeof localStorage === "undefined" || !localStorage) return [];
    const raw = localStorage.getItem(MAFATIH_RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return normalizeRecentSearchesList(parsed, normArSearch);
  } catch {
    return [];
  }
}

function saveRecentSearches(list) {
  try {
    if (typeof localStorage === "undefined" || !localStorage) return false;
    localStorage.setItem(MAFATIH_RECENT_SEARCHES_KEY, JSON.stringify(list));
    notifyBackupDataChanged();
    return true;
  } catch {
    return false;
  }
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
    focusPreventScroll(target);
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
    chipBtn.className = "recent-query-chip sl";
    chipBtn.innerHTML = `${ic("history", "s14")}<span class="recent-query-text">${escapeHtml(q)}</span>`;
    chipBtn.onclick = () => runRecentGlobalSearch(q);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "recent-query-remove sl";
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

function extractDetailBodyText(detail) {
  if (!detail || typeof detail !== "object") return "";
  const parts = [];
  const pushTrimmed = val => {
    if (typeof val === "string" && val.trim()) parts.push(val.trim());
  };
  if (hasArabicText(detail)) {
    parts.push(detail.arabic_text.trim());
  } else if (Array.isArray(detail.arabic_text)) {
    detail.arabic_text.forEach(seg => {
      if (hasValidArabicString(seg)) parts.push(seg.trim());
    });
  }
  if (typeof detail.guide === "string") {
    pushTrimmed(detail.guide);
  } else if (detail.guide && typeof detail.guide === "object") {
    const pushGuideVal = val => {
      if (typeof val === "string") {
        pushTrimmed(val);
      } else if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) pushGuideVal(val[i]);
      } else if (val && typeof val === "object") {
        for (const key of Object.keys(val)) pushGuideVal(val[key]);
      }
    };
    pushGuideVal(detail.guide);
  }
  pushTrimmed(detail.after_ziyarah);
  if (Array.isArray(detail.steps)) {
    detail.steps.forEach(st => {
      if (typeof st === "string") pushTrimmed(st);
      else if (st && typeof st === "object") {
        pushTrimmed(st.title);
        pushTrimmed(st.text);
        if (hasValidArabicString(st.arabic_text)) parts.push(st.arabic_text.trim());
      }
    });
  }
  return parts.join(" ");
}

function isSnippetWhitespaceCode(code) {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12 || code === 11 || code === 0xA0 || code === 0xFEFF || (code >= 0x2000 && code <= 0x200A);
}

function normalizeSnippetCharCode(code, ch) {
  const folded = foldArabicCharCode(code, ch);
  if (folded !== ch) return folded;
  if (code >= 65 && code <= 90) return String.fromCharCode(code + 32);
  if (code > 127) return ch.toLowerCase();
  return ch;
}

function findSnippetMatchInNorm(normStr, tokens) {
  const fullPhrase = Array.isArray(tokens) ? tokens.join(" ").trim() : "";
  let matchIdx = fullPhrase ? normStr.indexOf(fullPhrase) : -1;
  let matchLen = fullPhrase.length;
  if (matchIdx === -1 && Array.isArray(tokens)) {
    for (let i = 0; i < tokens.length; i++) {
      const idx = normStr.indexOf(tokens[i]);
      if (idx !== -1) {
        matchIdx = idx;
        matchLen = tokens[i].length;
        break;
      }
    }
  }
  return { matchIdx, matchLen };
}

function mapNormRangeToRawEarlyExit(src, matchIdx, lastNormIdx) {
  let normPos = 0;
  let prevSpace = false;
  let rawMatchStart = -1;
  let rawMatchEnd = -1;
  for (let i = 0; i < src.length; i++) {
    const code = src.charCodeAt(i);
    if (isArabicDiacriticCode(code)) continue;
    if (isSnippetWhitespaceCode(code)) {
      if (prevSpace || normPos === 0) continue;
      prevSpace = true;
    } else {
      prevSpace = false;
    }
    if (normPos === matchIdx) rawMatchStart = i;
    if (normPos === lastNormIdx) {
      rawMatchEnd = i + 1;
      break;
    }
    normPos++;
  }
  return { rawMatchStart, rawMatchEnd };
}

function extractHighlightedSnippet(rawText, tokens, maxLen = 140, normText = "") {
  const src = String(rawText || "").replace(/\s+/g, " ").trim();
  if (!src) return "";
  const fallbackSnippet = () => escapeHtml(src.length > maxLen ? `${src.slice(0, maxLen).trim()}…` : src);

  let rawMatchStart = -1;
  let rawMatchEnd = -1;

  if (typeof normText === "string" && normText.length > 0) {
    const { matchIdx, matchLen } = findSnippetMatchInNorm(normText, tokens);
    if (matchIdx === -1) return fallbackSnippet();
    const lastNormIdx = Math.min(normText.length - 1, matchIdx + Math.max(1, matchLen) - 1);
    const mapped = mapNormRangeToRawEarlyExit(src, matchIdx, lastNormIdx);
    if (mapped.rawMatchStart !== -1 && mapped.rawMatchEnd !== -1) {
      rawMatchStart = mapped.rawMatchStart;
      rawMatchEnd = mapped.rawMatchEnd;
    }
  }

  if (rawMatchStart === -1 || rawMatchEnd === -1) {
    const normChars = [];
    const normToRaw = [];
    let prevSpace = false;
    for (let i = 0; i < src.length; i++) {
      const code = src.charCodeAt(i);
      if (isArabicDiacriticCode(code)) continue;
      if (isSnippetWhitespaceCode(code)) {
        if (prevSpace || normChars.length === 0) continue;
        prevSpace = true;
        normChars.push(" ");
        normToRaw.push(i);
      } else {
        prevSpace = false;
        normChars.push(normalizeSnippetCharCode(code, src[i]));
        normToRaw.push(i);
      }
    }
    const normStr = normChars.join("");
    const { matchIdx, matchLen } = findSnippetMatchInNorm(normStr, tokens);
    if (matchIdx === -1) return fallbackSnippet();
    rawMatchStart = normToRaw[matchIdx];
    const lastNormIdx = Math.min(normToRaw.length - 1, matchIdx + Math.max(1, matchLen) - 1);
    rawMatchEnd = normToRaw[lastNormIdx] + 1;
  }

  while (rawMatchEnd < src.length && isArabicDiacriticCode(src.charCodeAt(rawMatchEnd))) {
    rawMatchEnd++;
  }
  const contextPad = Math.max(24, Math.floor((maxLen - (rawMatchEnd - rawMatchStart)) / 2));
  let winStart = Math.max(0, rawMatchStart - contextPad);
  let winEnd = Math.min(src.length, rawMatchEnd + contextPad);
  if (winStart > 0) {
    const sp = src.indexOf(" ", winStart);
    if (sp !== -1 && sp < rawMatchStart) winStart = sp + 1;
  }
  if (winEnd < src.length) {
    const sp = src.lastIndexOf(" ", winEnd);
    if (sp > rawMatchEnd) winEnd = sp;
  }
  const prefix = winStart > 0 ? "…" : "";
  const suffix = winEnd < src.length ? "…" : "";
  const before = escapeHtml(src.slice(winStart, rawMatchStart));
  const hit = escapeHtml(src.slice(rawMatchStart, rawMatchEnd));
  const after = escapeHtml(src.slice(rawMatchEnd, winEnd));
  return `${prefix}${before}<mark class="search-hl">${hit}</mark>${after}${suffix}`;
}

function scheduleIdleSlice(cb) {
  if (typeof requestIdleCallback === "function") {
    return requestIdleCallback(deadline => cb(deadline), { timeout: 60 });
  }
  return setTimeout(() => cb(null), 0);
}

let cachedBodySearchIdbKeys = null;

async function scanCachedDetailsForBodyMatches(tokens, metaMatchedIds, scanToken, onProgress) {
  const byId = new Map();
  if (Array.isArray(state.data)) {
    for (let i = 0; i < state.data.length; i++) {
      const it = state.data[i];
      if (isDiscoverableEntry(it)) byId.set(String(it.id), it);
    }
  }
  const hasBodyIndexCache = typeof bodySearchIndexCache !== "undefined" && bodySearchIndexCache && typeof bodySearchIndexCache.get === "function";
  const hasItemDetailCache = typeof itemDetailCache !== "undefined" && itemDetailCache && typeof itemDetailCache.get === "function";
  const candidateKeySet = new Set();
  const addDiscoverableKeys = keys => {
    for (const k of keys) {
      const sk = String(k);
      if (byId.has(sk)) candidateKeySet.add(sk);
    }
  };
  if (hasItemDetailCache && typeof itemDetailCache.keys === "function") {
    addDiscoverableKeys(itemDetailCache.keys());
  }
  const warmIndexReady = Boolean(
    hasBodyIndexCache &&
    cachedBodySearchIdbKeys &&
    cachedBodySearchIdbKeys.length > 0 &&
    bodySearchIndexCache.size >= cachedBodySearchIdbKeys.length
  );
  let idbKeys;
  if (warmIndexReady) {
    await Promise.resolve();
    if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
    idbKeys = cachedBodySearchIdbKeys;
  } else {
    idbKeys = await readCachedDetailKeysFromIdb();
    if (scanToken !== bodySearchScanToken) return { cancelled: true, totalScanned: 0, matches: new Map() };
    const discoverableKeys = [];
    if (Array.isArray(idbKeys)) {
      for (let i = 0; i < idbKeys.length; i++) {
        const sk = String(idbKeys[i]);
        if (byId.has(sk)) discoverableKeys.push(sk);
      }
    }
    cachedBodySearchIdbKeys = discoverableKeys;
    idbKeys = discoverableKeys;
  }
  addDiscoverableKeys(idbKeys);
  if (hasBodyIndexCache && typeof bodySearchIndexCache.keys === "function") {
    addDiscoverableKeys(bodySearchIndexCache.keys());
  }
  const candidateKeys = Array.from(candidateKeySet);
  const totalCached = candidateKeys.length;
  const matches = new Map();
  if (!totalCached) {
    if (typeof onProgress === "function") onProgress({ done: true, scanned: 0, total: 0, matches });
    return { cancelled: false, totalScanned: 0, matches };
  }

  const BODY_SEARCH_SLICE_BUDGET_MS = 10;
  const getNowMs = () => (typeof performance !== "undefined" && typeof performance.now === "function")
    ? performance.now()
    : (typeof Date !== "undefined" ? Date.now() : 0);

  let cursor = 0;
  let sliceDeadline = null;
  let sliceStartMs = getNowMs();
  const prefetchedDetails = new Map();
  while (cursor < totalCached) {
    if (scanToken !== bodySearchScanToken) {
      return { cancelled: true, totalScanned: cursor, matches };
    }
    const batch = candidateKeys.slice(cursor, cursor + BODY_SEARCH_CHUNK_SIZE);
    const missingKeys = [];
    const memDetails = new Map();
    for (let i = 0; i < batch.length; i++) {
      const key = batch[i];
      const it = byId.get(key);
      if (!it) continue;
      if (hasBodyIndexCache && bodySearchIndexCache.has(key)) continue;
      if (prefetchedDetails.has(key)) continue;
      let detail = null;
      if (hasItemDetailCache) {
        detail = itemDetailCache.get(it.id) || itemDetailCache.get(Number(key)) || itemDetailCache.get(key) || null;
      }
      if (detail) {
        memDetails.set(key, detail);
      } else {
        missingKeys.push(key);
      }
    }

    const didIdbBatchRead = missingKeys.length > 0;
    if (didIdbBatchRead) {
      const idbDetails = await readDetailsBatchFromIdb(missingKeys);
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
      for (let i = 0; i < missingKeys.length; i++) {
        const key = missingKeys[i];
        prefetchedDetails.set(key, idbDetails.get(key) || null);
      }
      sliceStartMs = getNowMs();
    }

    let foundNew = false;
    let batchIdx = 0;
    while (batchIdx < batch.length) {
      let processedInSlice = 0;
      while (batchIdx < batch.length) {
        if (processedInSlice > 0) {
          if (sliceStartMs > 0 && (getNowMs() - sliceStartMs) >= BODY_SEARCH_SLICE_BUDGET_MS) {
            break;
          }
          if (sliceDeadline && typeof sliceDeadline.timeRemaining === "function" && !sliceDeadline.didTimeout && sliceDeadline.timeRemaining() <= 2) {
            break;
          }
        }
        const key = batch[batchIdx++];
        processedInSlice++;
        const it = byId.get(key);
        const prefetched = prefetchedDetails.get(key);
        prefetchedDetails.delete(key);
        if (!it) continue;
        let indexed = hasBodyIndexCache ? bodySearchIndexCache.get(key) : null;
        if (!indexed) {
          const detail = memDetails.get(key) || prefetched || null;
          if (!detail) continue;
          const rawBody = extractDetailBodyText(detail);
          const normBody = rawBody ? normArSearch(rawBody) : "";
          indexed = { rawBody, normBody };
          if (hasBodyIndexCache) {
            bodySearchIndexCache.set(key, indexed);
          }
        }
        if (!indexed.rawBody || !matchesAllTokens(indexed.normBody, tokens)) continue;
        matches.set(it.id, {
          item: it,
          rawBody: indexed.rawBody,
          normBody: indexed.normBody,
          snippetHtml: null,
          snippetQueryNorm: "",
          bodyOnly: !metaMatchedIds.has(it.id)
        });
        foundNew = true;
      }
      cursor += processedInSlice;
      if (batchIdx < batch.length) {
        sliceDeadline = await new Promise(resolve => scheduleIdleSlice(resolve));
        if (scanToken !== bodySearchScanToken) {
          return { cancelled: true, totalScanned: cursor, matches };
        }
        sliceStartMs = getNowMs();
      }
    }
    const isDone = cursor >= totalCached;
    const shouldYield = didIdbBatchRead || (sliceStartMs > 0 && (getNowMs() - sliceStartMs) >= BODY_SEARCH_SLICE_BUDGET_MS);
    if (typeof onProgress === "function" && (isDone || (foundNew && shouldYield))) {
      onProgress({ done: isDone, scanned: cursor, total: totalCached, matches });
    }
    if (!isDone && shouldYield) {
      sliceDeadline = await new Promise(resolve => scheduleIdleSlice(resolve));
      if (scanToken !== bodySearchScanToken) {
        return { cancelled: true, totalScanned: cursor, matches };
      }
      sliceStartMs = getNowMs();
    }
  }
  return { cancelled: false, totalScanned: totalCached, matches };
}

function createGlobalSearchCard(it, snippetHtml = "") {
  const wrap = document.createElement("div");
  wrap.className = "lib-card-wrap gs-card-wrap";

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "lib-card gs-card sl";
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
    ${snippetHtml ? `<p class="gs-snippet">${snippetHtml}</p>` : ""}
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

function buildCombinedSearchEntries(metaMatches, qNorm) {
  const tf = state.globalSearchTemporal || "all";
  const typeF = state.globalSearchType || "all";
  const catF = state.globalSearchCategory || "all";
  const useBodyMatches = Boolean(state.bodyTextSearchEnabled && qNorm && activeBodyMatchesById && activeBodyMatchesById.size > 0);
  const metaIds = new Set(metaMatches.map(it => it.id));
  const combined = metaMatches.map(it => {
    const bodyHit = useBodyMatches ? activeBodyMatchesById.get(it.id) : null;
    return { item: it, bodyHit };
  });

  if (useBodyMatches) {
    activeBodyMatchesById.forEach((hit, id) => {
      if (metaIds.has(id) || !hit || !hit.item || !isDiscoverableEntry(hit.item)) return;
      if (!matchesSearchFacets(hit.item, tf, typeF, catF)) return;
      combined.push({ item: hit.item, bodyHit: hit });
    });
  }

  return combined;
}

function getVisibleSliceSignature(metaMatches, qNorm) {
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);
  const visible = combined.slice(0, getGlobalSearchLimit());
  let sig = "";
  for (let i = 0; i < visible.length; i++) {
    sig += `${visible[i].item.id},`;
  }
  return sig;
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
  resetBodySearchState({ cancelScan: true });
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
  const actsList = $("#searchActsList");
  if (actsList && actsList.children && actsList.children.length > 0 && renderedActTypesRef === actTypesCache.list) {
    syncSearchActTypesSelection(renderedActTypesRef);
  } else if (typeof renderSearchActTypes === "function") {
    renderSearchActTypes();
  }
  const desktopList = $("#desktopCatList");
  if (desktopList && desktopList.children && desktopList.children.length > 0 && renderedCategoriesSortedRef === categoriesCache.sorted) {
    syncSearchCategoriesSelection();
  } else if (typeof renderSearchCategories === "function") {
    renderSearchCategories();
  }
  renderGlobalSearchResults({ announce: true });
  focusPreventScroll($("#searchResultsHeading") || input);
}

let gsCachedCombined = null;
let gsCachedQNorm = "";
let gsCachedRenderedCount = 0;

function createGlobalSearchCardFromEntry(entry, qNorm, tokens) {
  const hit = entry.bodyHit;
  let snippetHtml = "";
  if (hit) {
    if (hit.snippetHtml == null || hit.snippetQueryNorm !== qNorm) {
      hit.snippetHtml = hit.rawBody ? extractHighlightedSnippet(hit.rawBody, tokens, 140, hit.normBody) : "";
      hit.snippetQueryNorm = qNorm;
    }
    snippetHtml = hit.snippetHtml;
  }
  return createGlobalSearchCard(entry.item, snippetHtml);
}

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

  const tokens = qNorm ? qNorm.split(" ") : [];
  const frag = document.createDocumentFragment();
  let firstNewCard = null;
  for (let i = 0; i < slice.length; i++) {
    const card = createGlobalSearchCardFromEntry(slice[i], qNorm, tokens);
    if (!firstNewCard) firstNewCard = card;
    frag.appendChild(card);
  }
  grid.appendChild(frag);
  gsCachedRenderedCount += slice.length;

  syncGlobalSearchFooterUi(countEl, loadMoreBtn, gsCachedRenderedCount, gsCachedCombined.length, firstNewCard);
  if (firstNewCard) {
    focusPreventScroll(firstNewCard);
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
  const combined = buildCombinedSearchEntries(metaMatches, qNorm);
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
      focusPreventScroll(resetBtn || $("#searchResultsHeading") || $("#globalSearchInput"));
    }
    if (announce) announceStatus("لا توجد نتائج مطابقة في البحث الشامل");
    return;
  }

  const tokens = qNorm ? qNorm.split(" ") : [];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i++) {
    frag.appendChild(createGlobalSearchCardFromEntry(visible[i], qNorm, tokens));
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
    focusPreventScroll(restoreTarget);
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
  if (!qNorm) {
    resetBodySearchState({ cancelScan: true });
  } else {
    hideRecentQueriesTray();
    if (qNorm !== activeBodyScanQueryNorm) {
      resetBodySearchState({ queryNorm: qNorm });
    }
  }

  const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType, state.globalSearchCategory);
  activeBodyScanMetaMatches = metaMatches;
  renderGlobalSearchResultsDom(metaMatches, { announce, focusIndexOnLoadMoreEnd });

  if (!state.bodyTextSearchEnabled || !qNorm) {
    bodySearchScanToken++;
    activeBodyScanComplete = false;
    activeBodyScanInFlight = false;
    return;
  }

  if (qNorm === activeBodyScanQueryNorm && (activeBodyScanComplete || activeBodyScanInFlight)) {
    return;
  }

  let lastVisibleSig = getVisibleSliceSignature(metaMatches, qNorm);
  const tokens = qNorm.split(" ");
  const metaIds = new Set(metaMatches.map(it => it.id));
  const scanToken = ++bodySearchScanToken;
  activeBodyScanComplete = false;
  activeBodyScanInFlight = true;
  scanCachedDetailsForBodyMatches(tokens, metaIds, scanToken, progress => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyMatchesById = progress.matches;
    if (progress.total === 0) {
      activeBodyScanComplete = true;
      activeBodyScanInFlight = false;
      return;
    }
    if (progress.done) {
      activeBodyScanComplete = true;
      activeBodyScanInFlight = false;
    }
    const currentMeta = activeBodyScanMetaMatches || metaMatches;
    const nextVisibleSig = getVisibleSliceSignature(currentMeta, qNorm);
    if (progress.done || nextVisibleSig !== lastVisibleSig) {
      lastVisibleSig = nextVisibleSig;
      renderGlobalSearchResultsDom(currentMeta, { announce: progress.done });
    }
  }).catch(() => {
    if (scanToken !== bodySearchScanToken) return;
    activeBodyScanInFlight = false;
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

function dismissRecentTrayOnEscape(e, returnFocusToInput) {
  if (!e || e.key !== "Escape") return;
  const tray = $("#recentQueriesTray");
  if (!tray || tray.hidden) return;
  e.preventDefault();
  hideRecentQueriesTray();
  if (returnFocusToInput && globalSearchInputEl) {
    suppressRecentTrayOnNextFocus = true;
    focusPreventScroll(globalSearchInputEl);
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
  resetBodySearchState({ cancelScan: true });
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
  const qNorm = normArSearch(state.globalSearch);
  if (state.bodyTextSearchEnabled && qNorm && activeBodyScanQueryNorm === qNorm && activeBodyScanComplete) {
    const metaMatches = getGlobalSearchMatches(state.globalSearch, state.globalSearchTemporal, state.globalSearchType, state.globalSearchCategory);
    renderGlobalSearchResultsDom(metaMatches, { announce: true, focusIndexOnLoadMoreEnd: prevVisibleCount });
    return;
  }
  renderGlobalSearchResults({ announce: true, focusIndexOnLoadMoreEnd: prevVisibleCount });
});

function renderCalendarPage() {
  state.recentSearches = loadRecentSearches();
  initSearchAccordions();
  renderSearchActTypes();
  renderSearchCategories();
  renderGlobalSearchResults({ announce: false });
}

Object.assign(coreHooks, {
  renderCalendarPage,
  openGlobalSearchModal,
  renderSearchCategories,
  renderGlobalSearchResults
});

let cancelIdleSearchIndex = null;

function scheduleIdleSearchPrecomputation(items) {
  if (typeof cancelIdleSearchIndex === "function") {
    cancelIdleSearchIndex();
    cancelIdleSearchIndex = null;
  }
  if (!Array.isArray(items) || !items.length) return;
  const CHUNK_SIZE = 100;
  let offset = 0;
  const step = () => {
    cancelIdleSearchIndex = null;
    if (offset >= items.length) return;
    const nextEnd = Math.min(items.length, offset + CHUNK_SIZE);
    precomputeSearchFields(items, offset, nextEnd);
    offset = nextEnd;
    if (offset < items.length) {
      cancelIdleSearchIndex = scheduleIdleWork(step, 1500);
    }
  };
  cancelIdleSearchIndex = scheduleIdleWork(step, 1500);
}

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
