// Lazy ES module: Other Deeds Tab (#tab-other), Desktop Sidebar & Mobile Category Filter Sheet.
import {
  coreHooks,
  lazyHooks,
  state,
  $,
  $$,
  ic,
  escapeHtml,
  announceStatus,
  hideAndMoveFocus,
  dismissToast,
  FAVORITES_TAG,
  isBookmarked
} from "./state.798089b3.js";

const debounce = (...a) => coreHooks.debounce?.(...a);
const normArSearch = (...a) => coreHooks.normArSearch?.(...a);
const matchesAllTokens = (...a) => coreHooks.matchesAllTokens?.(...a);
const isOtherDeedsItem = (...a) => coreHooks.isOtherDeedsItem?.(...a);
const getCanonicalShelf = (...a) => coreHooks.getCanonicalShelf?.(...a);
const comparePendingOrder = (...a) => coreHooks.comparePendingOrder?.(...a);
const createLibCard = (...a) => coreHooks.createLibCard?.(...a);
const renderDataPending = (...a) => coreHooks.renderDataPending?.(...a);
const closeHeaderPopovers = (...a) => coreHooks.closeHeaderPopovers?.(...a);
const setBackgroundInert = (...a) => coreHooks.setBackgroundInert?.(...a);
const isAnyOverlayOpen = (...a) => coreHooks.isAnyOverlayOpen?.(...a);
const titleMatchRank = (...a) => coreHooks.titleMatchRank?.(...a);

let catModalTriggerEl = null;

/* Other Deeds Categories (Desktop Sidebar + Mobile Sheet) */
function getOtherTags() {
  const counts = new Map();
  let total = 0;
  state.data.forEach(it => {
    if (!isOtherDeedsItem(it)) return;
    total++;
    const shelf = getCanonicalShelf(it);
    counts.set(shelf, (counts.get(shelf) || 0) + 1);
  });
  const shelfOrder = coreHooks.CANONICAL_SHELF_ORDER || [];
  return [
    { tag: "الكل", count: total },
    ...Array.from(counts.entries())
      .sort((a, b) => {
        const pa = shelfOrder.indexOf(a[0]);
        const pb = shelfOrder.indexOf(b[0]);
        if (pa !== -1 && pb !== -1) return pa - pb;
        if (pa !== -1) return -1;
        if (pb !== -1) return 1;
        return b[1] - a[1] || a[0].localeCompare(b[0], "ar");
      })
      .map(([tag, count]) => ({ tag, count }))
  ];
}

function selectOtherTag(tag, fromMobileModal = false) {
  debouncedRenderOtherDeeds.cancel();
  state.otherTag = tag;
  state.otherLimit = 40;
  renderOtherCategories();
  renderOtherDeeds();
  if (fromMobileModal) closeCatModal(true);
}

function selectOtherType(type) {
  debouncedRenderOtherDeeds.cancel();
  state.otherType = type || "الكل";
  state.otherLimit = 40;
  renderOtherCategories();
  renderOtherDeeds();
}

function getOtherDeedTypeValue(it) {
  return it && typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
}

function getBookmarkedItems() {
  const bmSet = new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : []);
  if (!bmSet.size || !Array.isArray(state.data)) return [];
  return state.data.filter(it => it && bmSet.has(Number(it.id)));
}

function getOtherTagsWithFavorites() {
  const base = getOtherTags();
  const favCount = getBookmarkedItems().length;
  const favEntry = { tag: FAVORITES_TAG, count: favCount, isFavorites: true };
  return base.length ? [base[0], favEntry, ...base.slice(1)] : [favEntry];
}

function getOtherSearchTokens(searchText = state.otherSearch) {
  const q = normArSearch(searchText);
  return q ? q.split(" ") : [];
}

function filterOtherDeedItems({ search = state.otherSearch, type = state.otherType || "الكل", tag = state.otherTag || "الكل" } = {}) {
  const tokens = getOtherSearchTokens(search);
  const favTag = typeof FAVORITES_TAG === "string" ? FAVORITES_TAG : "المفضلة";
  const isFavMode = tag === favTag;
  const bmSet = isFavMode
    ? new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : [])
    : null;
  return state.data.filter(it => {
    if (isFavMode) {
      if (!bmSet.has(Number(it.id))) return false;
      if (type !== "الكل" && getOtherDeedTypeValue(it) !== type) return false;
      if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
      return true;
    }
    if (!isOtherDeedsItem(it)) return false;
    if (type !== "الكل" && getOtherDeedTypeValue(it) !== type) return false;
    if (tag !== "الكل" && getCanonicalShelf(it) !== tag) return false;
    if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
    return true;
  });
}

function getOtherTypes(searchText = state.otherSearch, selectedTag = state.otherTag || "الكل") {
  const baseTotals = new Map();
  state.data.forEach(it => {
    if (!isOtherDeedsItem(it)) return;
    const t = getOtherDeedTypeValue(it);
    baseTotals.set(t, (baseTotals.get(t) || 0) + 1);
  });
  const matching = filterOtherDeedItems({ search: searchText, type: "الكل", tag: selectedTag });
  const liveCounts = new Map();
  matching.forEach(it => {
    const t = getOtherDeedTypeValue(it);
    liveCounts.set(t, (liveCounts.get(t) || 0) + 1);
  });
  const orderedTypes = Array.from(baseTotals.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ar"))
    .map(([type]) => ({ type, count: liveCounts.get(type) || 0 }));
  return [{ type: "الكل", count: matching.length }, ...orderedTypes];
}

function getOtherTagsWithLiveCounts(searchText = state.otherSearch, selectedType = state.otherType || "الكل") {
  const baseTags = getOtherTags();
  const matching = filterOtherDeedItems({ search: searchText, type: selectedType, tag: "الكل" });
  const liveCounts = new Map();
  matching.forEach(it => {
    const shelf = getCanonicalShelf(it);
    liveCounts.set(shelf, (liveCounts.get(shelf) || 0) + 1);
  });
  const favMatching = filterOtherDeedItems({ search: searchText, type: selectedType, tag: FAVORITES_TAG });
  const result = [
    { tag: "الكل", count: matching.length },
    { tag: FAVORITES_TAG, count: favMatching.length, isFavorites: true }
  ];
  baseTags.slice(1).forEach(({ tag }) => {
    result.push({ tag, count: liveCounts.get(tag) || 0 });
  });
  return result;
}

let filterSheetDraft = { type: "الكل", tag: "الكل" };

function buildCategoryButton({ tag, count, isFavorites }, fromMobileModal) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cat-item sl";
  const active = state.otherTag === tag;
  b.setAttribute("aria-pressed", String(active));
  const iconHtml = isFavorites
    ? ic(active ? "bookmark-fill" : "bookmark", "s16")
    : ic("check", "s16 cat-item-check");
  b.innerHTML = `
    <span class="cat-item-label">
      ${iconHtml}
      <span class="cat-item-text">${tag}</span>
    </span>
    <span class="cat-count">${count}</span>
  `;
  b.onclick = () => selectOtherTag(tag, fromMobileModal);
  return b;
}

function buildFilterSheetOption({ label, count, active, disabled, iconName, facet, value, onSelect }) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "filter-opt sl";
  b.dataset.facet = facet;
  b.dataset.value = value;
  b.setAttribute("aria-pressed", String(active));
  if (disabled) {
    b.disabled = true;
    b.setAttribute("aria-disabled", "true");
  }
  const iconHtml = iconName ? ic(iconName, "s16") : "";
  b.innerHTML = `${iconHtml}<span class="filter-opt-text">${label}</span><span class="filter-opt-count">${count}</span>`;
  b.onclick = onSelect;
  return b;
}

function renderFilterSheetOptions() {
  const typeList = $("#filterTypeList");
  const occList = $("#mobileCatList");
  const types = getOtherTypes(state.otherSearch, filterSheetDraft.tag);
  const tags = getOtherTagsWithLiveCounts(state.otherSearch, filterSheetDraft.type);

  if (typeList) {
    typeList.innerHTML = "";
    types.forEach(({ type, count }) => {
      const active = filterSheetDraft.type === type;
      const disabled = type !== "الكل" && !active && count === 0;
      typeList.appendChild(buildFilterSheetOption({
        label: type,
        count,
        active,
        disabled,
        iconName: active ? "check" : "",
        facet: "type",
        value: type,
        onSelect: () => {
          filterSheetDraft.type = type;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  if (occList) {
    occList.innerHTML = "";
    tags.forEach(({ tag, count, isFavorites }) => {
      const active = filterSheetDraft.tag === tag;
      const disabled = tag !== "الكل" && !isFavorites && !active && count === 0;
      const iconName = isFavorites
        ? (active ? "bookmark-fill" : "bookmark")
        : (active ? "check" : "");
      occList.appendChild(buildFilterSheetOption({
        label: tag,
        count,
        active,
        disabled,
        iconName,
        facet: "tag",
        value: tag,
        onSelect: () => {
          filterSheetDraft.tag = tag;
          renderFilterSheetOptions();
        }
      }));
    });
  }

  const combinedCount = filterOtherDeedItems({
    search: state.otherSearch,
    type: filterSheetDraft.type,
    tag: filterSheetDraft.tag
  }).length;
  const applyBtn = $("#filterApplyBtn");
  if (applyBtn) {
    applyBtn.textContent = `عرض النتائج (${combinedCount})`;
  }
  const resetBtn = $("#filterResetBtn");
  if (resetBtn) {
    resetBtn.disabled = filterSheetDraft.type === "الكل" && filterSheetDraft.tag === "الكل";
  }
}

function applyFilterSheet() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherType = filterSheetDraft.type || "الكل";
  state.otherTag = filterSheetDraft.tag || "الكل";
  state.otherLimit = 40;
  renderOtherCategories();
  renderOtherDeeds();
  closeCatModal(true);
  announceStatus("تم تطبيق فلاتر الأعمال الأخرى");
}

function renderOtherFilterToolbar() {
  const activeType = state.otherType || "الكل";
  const activeTag = state.otherTag || "الكل";
  const activeFilters = [];
  if (activeType !== "الكل") activeFilters.push({ facet: "type", label: activeType, ariaLabel: `إزالة تصفية النوع: ${activeType}` });
  if (activeTag !== "الكل") activeFilters.push({ facet: "tag", label: activeTag, ariaLabel: `إزالة تصفية المناسبة: ${activeTag}` });

  const badgeEl = $("#otherFilterCountBadge");
  if (badgeEl) {
    badgeEl.textContent = String(activeFilters.length);
    badgeEl.hidden = activeFilters.length === 0;
  }

  const pillsEl = $("#otherActivePills");
  if (pillsEl) {
    pillsEl.innerHTML = "";
    if (!activeFilters.length) {
      const summary = document.createElement("span");
      summary.className = "ofb-empty-label";
      summary.textContent = "جميع الأعمال";
      pillsEl.appendChild(summary);
    } else {
      activeFilters.forEach(({ facet, label, ariaLabel }) => {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "ofb-pill sl";
        pill.dataset.facet = facet;
        pill.dataset.value = label;
        pill.setAttribute("aria-label", ariaLabel);
        pill.innerHTML = `<span>${label}</span>${ic("close", "s14")}`;
        pill.onclick = () => {
          if (facet === "type") state.otherType = "الكل";
          else state.otherTag = "الكل";
          state.otherLimit = 40;
          renderOtherCategories();
          renderOtherDeeds();
          const nextPill = pillsEl.querySelector && pillsEl.querySelector(".ofb-pill");
          const focusTarget = nextPill || $("#openCatsBtn");
          if (focusTarget && typeof focusTarget.focus === "function") focusTarget.focus();
          announceStatus(ariaLabel);
        };
        pillsEl.appendChild(pill);
      });
    }
  }
}

function renderOtherCategories() {
  if (!state.dataLoaded) return;
  const tags = getOtherTagsWithFavorites();
  renderOtherFilterToolbar();

  const desktopList = $("#desktopCatList");
  if (desktopList) {
    desktopList.innerHTML = "";
    tags.forEach(entry => desktopList.appendChild(buildCategoryButton(entry, false)));
  }
  const desktopTotal = $("#desktopCatsTotal");
  if (desktopTotal) desktopTotal.textContent = `${tags.length} تصنيف`;

  const catRoot = $("#catModalRoot");
  if (catRoot && !catRoot.hidden) {
    renderFilterSheetOptions();
  }
}

function renderOtherDeeds() {
  const grid = $("#otherGrid");
  if (!state.dataLoaded) {
    renderDataPending(grid);
    $("#loadMoreOtherBtn").hidden = true;
    return;
  }
  const q = normArSearch(state.otherSearch);
  const tokens = q ? q.split(" ") : [];
  const activeTag = state.otherTag || "الكل";
  const activeType = state.otherType || "الكل";
  const isFavMode = activeTag === "المفضلة";
  const bmSet = isFavMode
    ? new Set(Array.isArray(state.bookmarks) ? state.bookmarks.map(Number) : [])
    : null;
  const undated = state.data.filter(it => {
    const itemType = it && typeof it.type === "string" && it.type.trim() ? it.type.trim() : "غير مصنف";
    if (isFavMode) {
      if (!bmSet.has(Number(it.id))) return false;
      if (activeType !== "الكل" && itemType !== activeType) return false;
      if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
      return true;
    }
    if (!isOtherDeedsItem(it)) return false;
    if (activeType !== "الكل" && itemType !== activeType) return false;
    const shelf = getCanonicalShelf(it);
    if (activeTag !== "الكل" && shelf !== activeTag) return false;
    if (tokens.length && !matchesAllTokens(it._sOther, tokens)) return false;
    return true;
  });
  undated.sort((a, b) => {
    const pendingDiff = comparePendingOrder(a, b);
    if (pendingDiff !== 0) return pendingDiff;
    if (tokens.length) {
      return titleMatchRank(b._sTitle, tokens) - titleMatchRank(a._sTitle, tokens);
    }
    return 0;
  });
  const countEl = $("#otherResultCount");
  if (countEl) countEl.textContent = `${undated.length} عمل`;
  grid.innerHTML = "";
  if (!undated.length) {
    const emptyCard = document.createElement("div");
    emptyCard.className = isFavMode && bmSet.size === 0 ? "fav-empty" : "other-empty";
    emptyCard.setAttribute("role", "status");
    emptyCard.setAttribute("aria-live", "polite");

    const iconWrap = document.createElement("div");
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = ic(isFavMode && bmSet.size === 0 ? "bookmark" : "search", "s20");
    emptyCard.appendChild(iconWrap);

    const titleEl = document.createElement("p");
    titleEl.className = "other-empty-title";
    const msgEl = document.createElement("p");
    msgEl.className = "other-empty-msg";
    const trimmedQuery = String(state.otherSearch || "").trim();
    const hasFilter = activeTag !== "الكل" || activeType !== "الكل";
    const filterParts = [];
    if (activeType !== "الكل") filterParts.push(`النوع «${activeType}»`);
    if (activeTag !== "الكل") filterParts.push(`المناسبة «${activeTag}»`);
    const filterDesc = filterParts.join(" و");

    if (isFavMode && bmSet.size === 0) {
      titleEl.textContent = "المفضلة فارغة حالياً";
      msgEl.textContent = "لا توجد أعمال محفوظة في المفضلة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته هنا.";
    } else if (trimmedQuery && hasFilter) {
      titleEl.textContent = "لا توجد أعمال مطابقة";
      msgEl.textContent = `لا توجد نتائج مطابقة لـ «${trimmedQuery}» ضمن ${filterDesc}.`;
    } else if (trimmedQuery) {
      titleEl.textContent = "لا توجد أعمال مطابقة";
      msgEl.textContent = `لم نعثر على أعمال تطابق «${trimmedQuery}». جرّب كلمات أخرى أو امسح البحث.`;
    } else {
      titleEl.textContent = "لا توجد أعمال مطابقة للفلاتر المحددة";
      msgEl.textContent = `لا توجد أعمال ضمن ${filterDesc} حالياً. يمكنك مسح الفلاتر للعودة إلى عرض جميع الأعمال.`;
    }
    emptyCard.appendChild(titleEl);
    emptyCard.appendChild(msgEl);

    const actions = document.createElement("div");
    actions.className = "other-empty-actions";

    if (hasFilter && !(isFavMode && bmSet.size === 0)) {
      const clearFiltersBtn = document.createElement("button");
      clearFiltersBtn.type = "button";
      clearFiltersBtn.id = "otherEmptyClearFiltersBtn";
      clearFiltersBtn.className = "btn outlined sl";
      clearFiltersBtn.textContent = "مسح الفلاتر";
      clearFiltersBtn.onclick = () => clearOtherActiveFilters();
      actions.appendChild(clearFiltersBtn);
    }

    if (trimmedQuery && hasFilter) {
      const clearSearchBtn = document.createElement("button");
      clearSearchBtn.type = "button";
      clearSearchBtn.id = "otherEmptyClearSearchBtn";
      clearSearchBtn.className = "btn outlined sl";
      clearSearchBtn.textContent = "مسح البحث";
      clearSearchBtn.onclick = () => clearOtherSearchOnly();
      actions.appendChild(clearSearchBtn);
    }

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.id = "otherEmptyResetBtn";
    resetBtn.className = "btn tonal sl";
    resetBtn.textContent = isFavMode && bmSet.size === 0
      ? "عرض جميع الأعمال"
      : (trimmedQuery && hasFilter ? "إعادة ضبط الكل" : (trimmedQuery ? "مسح البحث" : "إعادة ضبط الفلاتر"));
    resetBtn.onclick = () => resetOtherDeedsFilters();
    actions.appendChild(resetBtn);
    emptyCard.appendChild(actions);

    grid.appendChild(emptyCard);
  } else {
    undated.slice(0, state.otherLimit).forEach(it => grid.appendChild(createLibCard(it, false, true, null)));
  }
  $("#loadMoreOtherBtn").hidden = undated.length <= state.otherLimit;
}

function clearOtherActiveFilters() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherType = "الكل";
  state.otherTag = "الكل";
  state.otherLimit = 40;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  const triggerBtn = $("#openCatsBtn");
  if (triggerBtn && typeof triggerBtn.focus === "function") triggerBtn.focus();
  if (typeof announceStatus === "function") announceStatus("تم مسح فلاتر الأعمال الأخرى");
}

function clearOtherSearchOnly() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherSearch = "";
  state.otherLimit = 40;
  const searchInput = $("#otherSearchInput");
  if (searchInput) searchInput.value = "";
  const clearBtn = $("#clearOtherSearch");
  if (clearBtn) clearBtn.hidden = true;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  if (searchInput && typeof searchInput.focus === "function") searchInput.focus();
  if (typeof announceStatus === "function") announceStatus("تم مسح بحث الأعمال الأخرى");
}

function resetOtherDeedsFilters() {
  if (typeof debouncedRenderOtherDeeds !== "undefined" && debouncedRenderOtherDeeds && typeof debouncedRenderOtherDeeds.cancel === "function") {
    debouncedRenderOtherDeeds.cancel();
  }
  state.otherSearch = "";
  state.otherTag = "الكل";
  state.otherType = "الكل";
  state.otherLimit = 40;
  const searchInput = $("#otherSearchInput");
  if (searchInput) searchInput.value = "";
  const clearBtn = $("#clearOtherSearch");
  if (clearBtn) clearBtn.hidden = true;
  if (typeof renderOtherCategories === "function") renderOtherCategories();
  renderOtherDeeds();
  if (searchInput && typeof searchInput.focus === "function") searchInput.focus();
  if (typeof announceStatus === "function") announceStatus("تمت إعادة ضبط البحث والتصفية وعرض جميع الأعمال");
}
const debouncedRenderOtherDeeds = coreHooks.debounce ? coreHooks.debounce(renderOtherDeeds, 150) : renderOtherDeeds;

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
$("#loadMoreOtherBtn").onclick = () => {
  debouncedRenderOtherDeeds.cancel();
  state.otherLimit += 40;
  renderOtherDeeds();
};
$("#otherSearchInput").oninput = e => {
  state.otherSearch = e.target.value;
  state.otherLimit = 40;
  if (state.otherSearch) $("#clearOtherSearch").hidden = false;
  else hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"));
  debouncedRenderOtherDeeds();
};
$("#clearOtherSearch").onclick = () => {
  debouncedRenderOtherDeeds.cancel();
  $("#otherSearchInput").value = "";
  state.otherSearch = "";
  hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"), true);
  renderOtherDeeds();
  announceStatus("تم مسح بحث الأعمال الأخرى");
};
}


function openCatModal() {
  closeHeaderPopovers();
  dismissToast();
  filterSheetDraft = {
    type: state.otherType || "الكل",
    tag: state.otherTag || "الكل"
  };
  renderFilterSheetOptions();
  const root = $("#catModalRoot");
  if (root.hidden) {
    catModalTriggerEl = document.activeElement instanceof HTMLElement ? document.activeElement : $("#openCatsBtn");
  }
  setBackgroundInert(true);
  root.hidden = false;
  const activeBtn = $("#filterTypeList .filter-opt[aria-pressed='true']") || $("#mobileCatList .filter-opt[aria-pressed='true']") || $("#catDlgCloseBtn") || $("#catModalDialog");
  if (activeBtn) activeBtn.focus();
}

function closeCatModal(restoreFocus = true) {
  const root = $("#catModalRoot");
  if (root.hidden) return;
  root.hidden = true;
  if (!isAnyOverlayOpen()) setBackgroundInert(false);
  const target = catModalTriggerEl || $("#openCatsBtn");
  catModalTriggerEl = null;
  if (restoreFocus && target && target.isConnected) target.focus({ preventScroll: true });
}

if (typeof document !== "undefined" && !globalThis.__AMLI_TEST_MODE__) {
$("#openCatsBtn").onclick = openCatModal;
$("#catDlgCloseBtn").onclick = () => closeCatModal(true);
$("#catModalScrim").onclick = () => closeCatModal(true);
if ($("#filterResetBtn")) {
  $("#filterResetBtn").onclick = () => {
    filterSheetDraft = { type: "الكل", tag: "الكل" };
    renderFilterSheetOptions();
  };
}
if ($("#filterApplyBtn")) {
  $("#filterApplyBtn").onclick = () => applyFilterSheet();
}
}


lazyHooks.renderOtherCategories = renderOtherCategories;
lazyHooks.renderOtherDeeds = renderOtherDeeds;
lazyHooks.openCatModal = openCatModal;
lazyHooks.closeCatModal = closeCatModal;

export {
  getOtherTags,
  selectOtherTag,
  selectOtherType,
  getOtherDeedTypeValue,
  getBookmarkedItems,
  getOtherTagsWithFavorites,
  getOtherSearchTokens,
  filterOtherDeedItems,
  getOtherTypes,
  getOtherTagsWithLiveCounts,
  filterSheetDraft,
  buildCategoryButton,
  buildFilterSheetOption,
  renderFilterSheetOptions,
  applyFilterSheet,
  renderOtherFilterToolbar,
  renderOtherCategories,
  renderOtherDeeds,
  clearOtherActiveFilters,
  clearOtherSearchOnly,
  resetOtherDeedsFilters,
  debouncedRenderOtherDeeds,
  openCatModal,
  closeCatModal
};
