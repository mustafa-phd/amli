// Lazy ES module: other-deeds
// @stitch-module-header-start

import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  sharedRefs,
  state,
  ic,
  announceStatus,
  hideAndMoveFocus
} from "./state.7423916f.js";

const isDisplayablePractice = (...args) => coreHooks.isDisplayablePractice(...args);
const comparePendingOrder = (...args) => coreHooks.comparePendingOrder(...args);
const getCanonicalShelf = (...args) => coreHooks.getCanonicalShelf(...args);
const isOtherDeedsItem = (...args) => coreHooks.isOtherDeedsItem(...args);
const normArSearch = (...args) => coreHooks.normArSearch(...args);
const matchesAllTokens = (...args) => coreHooks.matchesAllTokens(...args);
const titleMatchRank = (...args) => coreHooks.titleMatchRank(...args);
const debounce = (...args) => coreHooks.debounce(...args);
const renderDataPending = (...args) => coreHooks.renderDataPending(...args);
const getOtherTagsWithFavorites = (...args) => coreHooks.getOtherTagsWithFavorites(...args);
const buildCategoryButton = (...args) => coreHooks.buildCategoryButton(...args);
const renderFilterSheetOptions = (...args) => coreHooks.renderFilterSheetOptions(...args);
const syncOtherScopeToggle = (...args) => coreHooks.syncOtherScopeToggle(...args);
const createLibCard = (...args) => coreHooks.createLibCard(...args);

// @stitch-module-header-end

// @stitch-chunk:08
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
  if (typeof syncOtherScopeToggle === "function") syncOtherScopeToggle();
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
  if (!grid) return;
  if (!state.dataLoaded) {
    renderDataPending(grid);
    if ($("#loadMoreOtherBtn")) $("#loadMoreOtherBtn").hidden = true;
    return;
  }
  const q = normArSearch(state.otherSearch);
  const tokens = q ? q.split(" ") : [];
  const activeTag = state.otherTag || "الكل";
  const activeType = state.otherType || "الكل";
  const isFavMode = activeTag === "المفضلة";
  const isCatalogSearch = Boolean(!isFavMode && tokens.length && state.otherSearchAllCatalog !== false);
  if (typeof syncOtherScopeToggle === "function") syncOtherScopeToggle();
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
    if (isCatalogSearch) {
      if (!isDisplayablePractice(it)) return false;
    } else if (!isOtherDeedsItem(it)) {
      return false;
    }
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
    undated.slice(0, state.otherLimit).forEach(it => grid.appendChild(createLibCard(it, false, true, null, true)));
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
  state.otherSearchAllCatalog = true;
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
  state.otherSearchAllCatalog = true;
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
const debouncedRenderOtherDeeds = debounce(renderOtherDeeds, 150);

if ($("#loadMoreOtherBtn")) {
  $("#loadMoreOtherBtn").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    state.otherLimit += 40;
    renderOtherDeeds();
  };
}
if ($("#otherSearchInput")) {
  $("#otherSearchInput").oninput = e => {
    state.otherSearch = e.target.value;
    state.otherLimit = 40;
    if (!normArSearch(state.otherSearch)) {
      state.otherSearchAllCatalog = true;
    }
    if (state.otherSearch) {
      if ($("#clearOtherSearch")) $("#clearOtherSearch").hidden = false;
    } else if ($("#clearOtherSearch")) {
      hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"));
    }
    debouncedRenderOtherDeeds();
  };
}
if ($("#clearOtherSearch")) {
  $("#clearOtherSearch").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    if ($("#otherSearchInput")) $("#otherSearchInput").value = "";
    state.otherSearch = "";
    state.otherSearchAllCatalog = true;
    hideAndMoveFocus($("#clearOtherSearch"), $("#otherSearchInput"), true);
    renderOtherDeeds();
    announceStatus("تم مسح بحث الأعمال الأخرى");
  };
}
if ($("#otherScopeToggle")) {
  $("#otherScopeToggle").onclick = () => {
    debouncedRenderOtherDeeds.cancel();
    state.otherSearchAllCatalog = !(state.otherSearchAllCatalog !== false);
    state.otherLimit = 40;
    renderOtherDeeds();
    const catRoot = $("#catModalRoot");
    if (catRoot && !catRoot.hidden) {
      renderFilterSheetOptions();
    }
    announceStatus(
      state.otherSearchAllCatalog
        ? "نطاق البحث: كل مفاتيح الجنان"
        : "نطاق البحث: الأعمال المطلقة فقط"
    );
  };
}

// @stitch-chunk-end

// @stitch-module-footer-start
Object.assign(lazyHooks, {
  renderOtherFilterToolbar,
  renderOtherCategories,
  renderOtherDeeds,
  clearOtherActiveFilters,
  clearOtherSearchOnly,
  resetOtherDeedsFilters,
});

export {
  renderOtherFilterToolbar,
  renderOtherCategories,
  renderOtherDeeds,
  clearOtherActiveFilters,
  clearOtherSearchOnly,
  resetOtherDeedsFilters,
  debouncedRenderOtherDeeds
};
// @stitch-module-footer-end
