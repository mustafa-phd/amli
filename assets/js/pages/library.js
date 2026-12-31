// Page entry module: My Library & Custom Collections (library.html).
import { $, el, setTextIfChanged, coreHooks, DEFAULT_COLLECTION_ID, BOOKMARKS_KEY, COLLECTIONS_KEY, readLocalStorageJson, state, ic, setSvgIcon, announceStatus, formatArCount, AR_DEED_FORMS, normalizeUiDigits, cancelRaf } from "../state.js";
import { $$, setAttrIfChanged, toggleClassIfChanged, setFieldError, clearFieldError, syncPaginatedDeedFooter, syncPaginatedLoadMore, preserveFocusAcrossRender, escapeAttrVal, renderDataPending, readSavedDeedMetaCache, getDeedType, getCollectionErrorMessage } from "../ui-helpers.js";
import { focusElementSafely, appendNodesInFrames, escapeHtml, debounce } from "../shell-dom.js";
import {
  bootPage,
  toast,
  getHijriDateKey,
  getCivilWorshipDayKey,
  resolveCivilHijriDate,
  getItemProgress,
  renderProgressBadgeHtml,
  isStructuralNote,
  isReferenceNote,
  getItemAccordionCount,
  openItemReader,
  showModal,
  closeModal,
  resetSharedModalState,
  loadCatalogInBackground,
  resolveCanonicalItem,
  ensureDeedSharedCss,
  schedulePostPaintIdleWork,
  bindModalWarmup
} from "../core-app.js";
import {
  normArSearch,
  computeItemSearchFields,
  matchesItemSearchQuery,
  matchesExpandedQuery,
  matchesAllTokens,
  createChunkedIdlePrecomputer,
  sortSearchMatches,
  getCanonicalShelf,
  formatDeedMetaSubtitle,
  isDiscoverableEntry,
  isExpandedQuerySpec,
  getSearchQuerySpec
} from "../search-helpers.js";
import * as CollectionsPrefs from "../collections-prefs.js";

function createLibCard(it, showShelf = false, dateObj = null, options = null) {
  const itemId = "m-" + it.id;
  const resolveDateObj = () => dateObj || resolveCivilHijriDate();
  const dateKey = dateObj ? getHijriDateKey(dateObj) : getCivilWorshipDayKey();
  const nonActionable = isStructuralNote(it) || isReferenceNote(it);
  const totalSteps = nonActionable ? 0 : getItemAccordionCount(it);
  const prog = nonActionable ? { done: false, steps: [] } : getItemProgress(dateKey, itemId);
  const cardMods = prog.done ? " is-done" : "";

  const shelf = getCanonicalShelf(it);
  const itemType = getDeedType(it);
  const showType = options?.showType !== false;
  const metaText = formatDeedMetaSubtitle(shelf, itemType, { showShelf, showType, fallback: "إعمالي" });
  const progBadgeHtml = nonActionable ? "" : renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog);
  const progFootHtml = progBadgeHtml ? `<div class="card-prog-foot">${progBadgeHtml}</div>` : "";
  const btn = el("button", {
    type: "button",
    class: "lib-card sl focus-inset" + cardMods
  });
  btn.innerHTML = `
    <div class="lib-card-body">
      <div class="lib-title">${normalizeUiDigits(it.title)}</div>
      <div class="lib-card-foot">
        <div class="lib-meta">${normalizeUiDigits(metaText)}</div>
      </div>
    </div>
    ${progFootHtml}
  `;
  btn.onclick = () => openItemReader(it, { dateObj: resolveDateObj(), triggerEl: btn });

  return el("div", { class: "lib-card-wrap" + cardMods },
    btn,
    options && typeof options.onRemove === "function"
      ? el("div", { class: "lib-card-actions" }, createCardRemoveButton(it, options))
      : null
  );
}

function createCardRemoveButton(it, options) {
  const removeLabel = typeof options.removeLabel === "string" && options.removeLabel.trim()
    ? options.removeLabel.trim()
    : `إزالة «${it.title}» من المحفوظات`;
  const removeBtn = el("button", {
    type: "button",
    class: "card-remove-btn sl",
    "aria-label": removeLabel,
    title: removeLabel
  });
  removeBtn.innerHTML = ic("close", options.compactRemove ? "s16" : "s18");
  removeBtn.onclick = e => {
    e?.stopPropagation?.();
    options.onRemove(it, removeBtn);
  };
  return removeBtn;
}

const {
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  getItemCollectionIds
} = CollectionsPrefs;
const setItemMembershipInCollections = (colIds, itemId, present, options = {}) => {
  if (typeof CollectionsPrefs.setItemMembershipInCollections === "function") {
    return CollectionsPrefs.setItemMembershipInCollections(colIds, itemId, present, options);
  }
  const numId = Number(itemId);
  let changed = false;
  (Array.isArray(colIds) ? colIds : []).forEach(cid => {
    const col = (state.collections || []).find(c => c.id === cid);
    const has = Boolean(col && Array.isArray(col.items) && col.items.includes(numId));
    if (Boolean(present) !== has) {
      const res = toggleItemInCollection(cid, numId, options);
      if (res && res.ok) changed = true;
    }
  });
  return { ok: true, changed };
};

const DEED_PICKER_PAGE_SIZE = 15;
let librarySearchQuery = "";
let librarySearchEventsBound = false;
let activePickerState = null;
const librarySearchFieldCache = new WeakMap();
const schedulePickerSearchRender = debounce(() => renderCollectionDeedPickerList({ announce: true, frameChunked: true }), 100);
const scheduleIdleLibrarySearchResume = debounce(() => {
  if (activePickerState) activePickerState.isTyping = false;
  runIdleLibrarySearchPrecomputation.resume();
}, 400);

function setLibrarySearchQuery(query) {
  librarySearchQuery = typeof query === "string" ? query : "";
  const input = $("#librarySearchInput");
  if (input && input.value !== librarySearchQuery) {
    input.value = librarySearchQuery;
  }
  const clearBtn = $("#librarySearchClearBtn");
  if (clearBtn) {
    clearBtn.hidden = !librarySearchQuery.trim();
  }
}

function getCollectionItemIdSet(col) {
  return new Set((Array.isArray(col?.items) ? col.items : []).map(Number));
}

const libraryCategoryNormCache = new Map();

function getLibrarySearchFields(it) {
  if (!it || typeof it !== "object") return { hay: "", specificHay: "", titleNorm: "" };
  const cached = librarySearchFieldCache.get(it);
  if (cached) return cached;
  const sf = computeItemSearchFields(it);
  const precomputed = typeof sf?._sGlobal === "string" ? sf._sGlobal : "";
  const precomputedSpecific = typeof sf?._sSpecificGlobal === "string" ? sf._sSpecificGlobal : "";
  const rawSubtitle = typeof it.subtitle === "string" ? it.subtitle.trim() : "";
  const subtitleNorm = rawSubtitle ? normArSearch(rawSubtitle) : "";
  let hay, specificHay;
  if (precomputed) {
    const rawCategory = typeof it.category === "string" ? it.category.trim() : "";
    let extraCatNorm = "";
    if (rawCategory && rawCategory !== getCanonicalShelf(it)) {
      extraCatNorm = libraryCategoryNormCache.get(rawCategory);
      if (extraCatNorm === undefined) {
        extraCatNorm = normArSearch(rawCategory);
        libraryCategoryNormCache.set(rawCategory, extraCatNorm);
      }
    }
    hay = precomputed;
    if (subtitleNorm) hay = `${hay} ${subtitleNorm}`;
    if (extraCatNorm) hay = `${hay} ${extraCatNorm}`;
    const baseSpecific = precomputedSpecific || precomputed;
    specificHay = subtitleNorm ? `${baseSpecific} ${subtitleNorm}` : baseSpecific;
  } else {
    const tagsText = Array.isArray(it.tags) && it.tags.length ? it.tags.join(" ") : "";
    const rawTemporal = typeof it.temporal === "string" && it.temporal.trim() && !it.temporal.includes("بدون تاريخ أو وقت محدد") ? it.temporal : "";
    const baseParts = [it.main || "", it.title || "", it.about || "", it.subtitle || "", it.type || "", it.category || "", getCanonicalShelf(it) || "", rawTemporal, tagsText];
    hay = normArSearch(baseParts.join(" "));
    specificHay = hay;
  }
  const entry = {
    hay,
    specificHay,
    _sType: typeof sf?._sType === "string" ? sf._sType : "",
    _sShelf: typeof sf?._sShelf === "string" ? sf._sShelf : "",
    titleNorm: typeof sf?._sTitle === "string" ? sf._sTitle : normArSearch(it.title || "")
  };
  librarySearchFieldCache.set(it, entry);
  return entry;
}

function matchesLibraryQuery(fieldsOrText, querySpec) {
  if (!querySpec) return true;
  if (fieldsOrText && typeof fieldsOrText === "object") {
    return matchesItemSearchQuery(
      { _sGlobal: fieldsOrText.hay, _sSpecificGlobal: fieldsOrText.specificHay, _sType: fieldsOrText._sType, _sShelf: fieldsOrText._sShelf },
      querySpec
    );
  }
  return isExpandedQuerySpec(querySpec)
    ? matchesExpandedQuery(fieldsOrText, querySpec)
    : matchesAllTokens(fieldsOrText, querySpec.tokens);
}

function filterLibraryItems(items, rawQuery) {
  if (!Array.isArray(items) || !items.length) return [];
  const querySpec = getSearchQuerySpec(rawQuery);
  if (!querySpec) return items;
  const matched = items.filter(it => matchesLibraryQuery(getLibrarySearchFields(it), querySpec));
  return sortSearchMatches(matched, querySpec, it => getLibrarySearchFields(it).titleNorm);
}

let pickerCatalogCacheSource = null;
let pickerCatalogCacheItems = [];
let lastIdleLibrarySearchData = null;

const runIdleLibrarySearchPrecomputation = createChunkedIdlePrecomputer(
  (items, start, end) => {
    for (let i = start; i < end; i++) getLibrarySearchFields(items[i]);
  },
  {
    scheduleFn: schedulePostPaintIdleWork,
    maxSliceMs: 12,
    microBatchSize: 6,
    minTimeRemainingMs: 4
  }
);

function scheduleIdleLibrarySearchPrecomputation(items = getPickerCatalogItems()) {
  if (!Array.isArray(items) || !items.length) return;
  if (items === lastIdleLibrarySearchData) return;
  lastIdleLibrarySearchData = items;
  runIdleLibrarySearchPrecomputation(items);
}

function warmPickerSearchCache() {
  if (state.dataLoaded) {
    scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
    runIdleLibrarySearchPrecomputation.resume();
    return;
  }
  loadCatalogInBackground({ index: true, schedule: false, buckets: false })
    .then(() => {
      scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
      if (!activePickerState || !activePickerState.isTyping) {
        runIdleLibrarySearchPrecomputation.resume();
      }
    })
    .catch(() => {});
}

function getPickerCatalogItems() {
  if (!Array.isArray(state.data) || !state.data.length) {
    pickerCatalogCacheSource = null;
    pickerCatalogCacheItems = [];
    return [];
  }
  if (pickerCatalogCacheSource === state.data) {
    return pickerCatalogCacheItems;
  }
  const seen = new Set();
  const out = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    const numId = Number(it?.id);
    if (!Number.isInteger(numId) || numId <= 0 || !isDiscoverableEntry(it)) continue;
    const canon = resolveCanonicalItem(it) || it;
    if (!canon || seen.has(canon.id)) continue;
    seen.add(canon.id);
    out.push(canon);
  }
  pickerCatalogCacheSource = state.data;
  pickerCatalogCacheItems = out;
  return out;
}

function resolvePickerTargetCollection(col = null) {
  const cols = Array.isArray(state.collections) ? state.collections : [];
  if (col && col.id) {
    const found = cols.find(c => c.id === col.id);
    if (found) return found;
  }
  const activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all") {
    const foundActive = cols.find(c => c.id === activeId);
    if (foundActive) return foundActive;
  }
  return cols.find(c => c.id === DEFAULT_COLLECTION_ID) || cols[0] || null;
}

const LIBRARY_GRID_PAGE_SIZE = 16;
let libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
const libraryCardCache = new Map();
let libraryCardCacheScope = "";
let lastLibraryGridSliceSig = "";
const scheduleLibrarySearchRender = debounce(() => renderLibraryTab({ gridOnly: true, announce: true }), 120);
let librarySearchBackfillPromise = null;

function collectPositiveIntIdsFromCollections(cols) {
  const ids = new Set();
  for (const col of (Array.isArray(cols) ? cols : [])) {
    for (const raw of (Array.isArray(col?.items) ? col.items : [])) {
      const n = Number(raw);
      if (Number.isInteger(n) && n > 0) ids.add(n);
    }
  }
  return ids;
}

function hasSavedItemsMissingTags() {
  if (state.dataLoaded) return false;
  const ids = collectPositiveIntIdsFromCollections(state.collections);
  if (!ids.size) getSavedLibraryItemIds().forEach(id => ids.add(id));
  for (const id of ids) {
    const item = getCatalogItemById(id);
    if (!item || !Array.isArray(item.tags) || !item.tags.length) return true;
  }
  return false;
}

function invalidateLibraryCardCache() {
  libraryCardCache.clear();
  libraryCardCacheScope = "";
  lastLibraryGridSliceSig = "";
}

function notifyLibraryStatus(msg) {
  toast(msg);
}

function clearLibrarySearch({ gridOnly = false } = {}) {
  scheduleLibrarySearchRender.cancel();
  libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
  setLibrarySearchQuery("");
  renderLibraryTab(gridOnly ? { gridOnly: true } : {});
  const searchEl = $("#librarySearchInput");
  if (searchEl) searchEl.focus();
  announceStatus("تم مسح البحث في محفوظاتي");
}

function bindLibrarySearchControls() {
  const input = $("#librarySearchInput");
  const clearBtn = $("#librarySearchClearBtn");
  if (!input && !clearBtn) return;
  if (librarySearchEventsBound && (!input || input.dataset?.libSearchBound === "1")) return;
  librarySearchEventsBound = true;
  if (input) {
    if (input.dataset) input.dataset.libSearchBound = "1";
    input.oninput = e => {
      librarySearchQuery = e && e.target ? String(e.target.value || "") : "";
      libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
      const trimmed = librarySearchQuery.trim();
      const clr = $("#librarySearchClearBtn");
      if (clr) clr.hidden = !trimmed;
      if (trimmed && !librarySearchBackfillPromise && hasSavedItemsMissingTags()) {
        librarySearchBackfillPromise = Promise.resolve(
          loadCatalogInBackground({ index: true, schedule: false, buckets: false })
        )
          .then(() => {
            if (librarySearchQuery.trim()) {
              renderLibraryTab({ gridOnly: true, announce: true });
            }
          })
          .catch(() => {})
          .finally(() => {
            librarySearchBackfillPromise = null;
          });
      }
      if (typeof window !== "undefined") {
        scheduleLibrarySearchRender();
      } else {
        renderLibraryTab({ gridOnly: true, announce: true });
      }
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => clearLibrarySearch({ gridOnly: true });
  }
}

function buildPickerRowAriaLabel(isSaved, title, colName) {
  const cleanTitle = normalizeUiDigits(title || "");
  return isSaved
    ? `إزالة «${cleanTitle}» من «${colName}»`
    : `إضافة «${cleanTitle}» إلى «${colName}»`;
}

let pickerRowTpl = null;

function getPickerRowTemplate() {
  if (!pickerRowTpl) {
    const tpl = document.createElement("template");
    tpl.innerHTML = `<button type="button" class="lib-picker-item sl" role="checkbox" aria-checked="false"><span class="lib-picker-item-check" aria-hidden="true">${ic("radio_button_unchecked", "s20")}</span><span class="lib-picker-item-body"><span class="lib-picker-item-title"></span><span class="lib-picker-item-meta"></span></span></button>`;
    pickerRowTpl = tpl.content.firstElementChild;
  }
  return pickerRowTpl;
}

function renderPickerRowCheckState(btn, isSaved, title, colName) {
  if (!btn) return;
  btn.setAttribute("aria-checked", String(isSaved));
  btn.classList.toggle("is-selected", isSaved);
  btn.setAttribute("aria-label", buildPickerRowAriaLabel(isSaved, title, colName));
  const iconName = isSaved ? "check_circle-fill" : "radio_button_unchecked";
  const svgEl = btn._pickerSlots?.checkSvg || (btn.querySelector ? btn.querySelector(".lib-picker-item-check svg") : null);
  if (svgEl) {
    setSvgIcon(svgEl, iconName);
    return;
  }
  const checkWrap = btn.querySelector ? btn.querySelector(".lib-picker-item-check") : null;
  if (checkWrap) {
    checkWrap.innerHTML = ic(iconName, "s20");
  }
}

const PICKER_COLD_FILTER_SLICE_MS = 12;
const PICKER_COLD_FILTER_BATCH = 8;

function cancelActivePickerFrameBatch() {
  if (activePickerState && typeof activePickerState.cancelFrameBatch === "function") {
    activePickerState.cancelFrameBatch();
    activePickerState.cancelFrameBatch = null;
  }
}

function cancelActivePickerFilterBatch() {
  if (!activePickerState) return;
  activePickerState.queryToken = (activePickerState.queryToken || 0) + 1;
  if (typeof activePickerState.cancelFilterBatch === "function") {
    activePickerState.cancelFilterBatch();
    activePickerState.cancelFilterBatch = null;
  }
}

function buildCollectionPickerRow(it, { rowTemplate, savedSet, targetCol, selectedPill }) {
  const itemId = Number(it.id);
  const isSaved = savedSet.has(itemId);
  const typeName = getDeedType(it);
  const shelfName = getCanonicalShelf(it);
  const metaText = normalizeUiDigits(formatDeedMetaSubtitle(shelfName, typeName, { fallback: "إعمالي" }));
  const displayTitle = normalizeUiDigits(it.title || "");
  const ariaLabel = buildPickerRowAriaLabel(isSaved, displayTitle, targetCol.name);

  const row = rowTemplate.cloneNode(true);
  const checkWrap = row.firstElementChild;
  const checkSvg = checkWrap ? checkWrap.firstElementChild : null;
  const bodyEl = checkWrap ? checkWrap.nextElementSibling : null;
  const titleEl = bodyEl ? bodyEl.firstElementChild : null;
  const metaEl = titleEl ? titleEl.nextElementSibling : null;
  row._pickerSlots = { checkSvg, titleEl, metaEl };
  row.dataset.itemId = String(itemId);
  row.setAttribute("aria-checked", String(isSaved));
  row.setAttribute("aria-label", ariaLabel);
  if (isSaved) {
    row.classList.add("is-selected");
    if (checkSvg) setSvgIcon(checkSvg, "check_circle-fill");
  }
  if (titleEl) titleEl.textContent = displayTitle;
  if (metaEl) metaEl.textContent = metaText;
  row.onclick = () => {
    const res = toggleItemInCollection(targetCol.id, itemId, { deferLibraryRender: true });
    if (!res.ok) return;
    const latestCol = resolvePickerTargetCollection({ id: targetCol.id }) || targetCol;
    renderPickerRowCheckState(row, res.saved, it.title || "", latestCol.name);
    if (selectedPill) selectedPill.textContent = `في المجموعة: ${Array.isArray(latestCol.items) ? latestCol.items.length : 0}`;
    announceStatus(res.saved ? `تمت إضافة «${it.title}» إلى «${latestCol.name}»` : `تمت إزالة «${it.title}» من «${latestCol.name}»`);
  };
  return row;
}

function renderCollectionDeedPickerList({ announce = false, frameChunked = false } = {}) {
  if (!activePickerState) return;
  const listEl = $("#libPickerList");
  const footerEl = $("#libPickerFooter");
  const countEl = $("#libPickerCount");
  const moreBtn = $("#libPickerMoreBtn");
  const selectedPill = $("#libPickerSelectedCount");
  const clearBtn = $("#libPickerSearchClearBtn");
  if (!listEl) return;

  const targetCol = resolvePickerTargetCollection({ id: activePickerState.colId });
  if (!targetCol) return;

  const savedSet = getCollectionItemIdSet(targetCol);
  if (selectedPill) selectedPill.textContent = `في المجموعة: ${savedSet.size}`;
  if (clearBtn) clearBtn.hidden = !activePickerState.query.trim();

  if (!state.dataLoaded) {
    cancelActivePickerFilterBatch();
    cancelActivePickerFrameBatch();
    renderDataPending(listEl);
    if (footerEl) footerEl.hidden = true;
    return;
  }

  const rowCtx = { rowTemplate: getPickerRowTemplate(), savedSet, targetCol, selectedPill };
  const buildPickerRow = it => buildCollectionPickerRow(it, rowCtx);
  const syncPickerFooter = (shownLen, totalLen, focusTargetOnHide = null) => {
    syncPaginatedDeedFooter({
      footerEl,
      countEl,
      moreBtn,
      shownCount: shownLen,
      totalCount: totalLen,
      alwaysShowOf: true,
      focusTargetOnHide,
      useHideAndMoveFocus: false
    });
  };

  const limit = Math.max(DEED_PICKER_PAGE_SIZE, Number(activePickerState.limit) || DEED_PICKER_PAGE_SIZE);
  const canAppend = Boolean(
    activePickerState._appendRequested &&
    Array.isArray(activePickerState.filtered) &&
    activePickerState.filteredQuery === activePickerState.query &&
    Number.isInteger(activePickerState.renderedCount) &&
    activePickerState.renderedCount > 0 &&
    listEl.childElementCount === activePickerState.renderedCount
  );
  activePickerState._appendRequested = false;

  if (canAppend) {
    const filtered = activePickerState.filtered;
    const prevCount = activePickerState.renderedCount;
    const nextSlice = filtered.slice(prevCount, limit);
    if (nextSlice.length) {
      const frag = document.createDocumentFragment();
      let firstNewRow = null;
      nextSlice.forEach(it => {
        const row = buildPickerRow(it);
        if (!firstNewRow) firstNewRow = row;
        frag.appendChild(row);
      });
      listEl.appendChild(frag);
      activePickerState.renderedCount = prevCount + nextSlice.length;
      syncPaginatedLoadMore({
        footerEl,
        countEl,
        moreBtn,
        shownCount: activePickerState.renderedCount,
        totalCount: filtered.length,
        addedCount: nextSlice.length,
        alwaysShowOf: true,
        focusTarget: firstNewRow
      });
      return;
    }
  }

  cancelActivePickerFilterBatch();
  cancelActivePickerFrameBatch();
  const pickerStateRef = activePickerState;
  const token = ++pickerStateRef.queryToken;
  const trimmedPickerQuery = pickerStateRef.query.trim();
  const items = getPickerCatalogItems();
  const querySpec = getSearchQuerySpec(pickerStateRef.query);

  const mountFilteredResults = filtered => {
    if (activePickerState !== pickerStateRef || pickerStateRef.queryToken !== token) return;
    listEl.innerHTML = "";
    pickerStateRef.renderedCatalogSource = state.data;
    if (!filtered.length) {
      pickerStateRef.filtered = [];
      pickerStateRef.filteredQuery = pickerStateRef.query;
      pickerStateRef.renderedCount = 0;
      listEl.innerHTML = `<p class="lib-picker-empty">لا توجد أعمال مطابقة للبحث «${escapeHtml(trimmedPickerQuery)}».</p>`;
      if (footerEl) footerEl.hidden = true;
      if (trimmedPickerQuery) scheduleIdleLibrarySearchResume();
      if (announce) announceStatus(`لا توجد أعمال مطابقة للبحث «${trimmedPickerQuery}» في قائمة الأعمال`);
      return;
    }

    const shown = filtered.slice(0, limit);
    pickerStateRef.filtered = filtered;
    pickerStateRef.filteredQuery = pickerStateRef.query;
    syncPickerFooter(shown.length, filtered.length);
    const useSyncMount = !frameChunked || shown.length <= 8 || listEl.isConnected === false;
    pickerStateRef.renderedCount = 0;
    pickerStateRef.cancelFrameBatch = appendNodesInFrames(listEl, shown, {
      initialCount: 8,
      chunkSize: 8,
      sync: useSyncMount,
      renderNode: buildPickerRow,
      onChunk(mounted) {
        if (activePickerState === pickerStateRef) pickerStateRef.renderedCount += mounted.length;
      },
      onComplete() {
        if (activePickerState === pickerStateRef) {
          pickerStateRef.cancelFrameBatch = null;
          pickerStateRef.renderedCount = shown.length;
        }
        if (trimmedPickerQuery) scheduleIdleLibrarySearchResume();
      }
    });
    if (announce) {
      announceStatus(formatLibraryMatchAnnouncement(shown.length, filtered.length, trimmedPickerQuery, "قائمة الأعمال", true));
    }
  };

  const isSyncFilter = !querySpec || typeof window === "undefined" || !items.some(it => !librarySearchFieldCache.has(it));
  if (isSyncFilter) {
    mountFilteredResults(querySpec ? filterLibraryItems(items, pickerStateRef.query) : items);
    return;
  }

  const matched = [];
  let idx = 0;
  const getNow = () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now());
  const stepFilter = () => {
    if (activePickerState !== pickerStateRef || pickerStateRef.queryToken !== token) return;
    const startMs = getNow();
    while (idx < items.length) {
      const batchEnd = Math.min(items.length, idx + PICKER_COLD_FILTER_BATCH);
      for (; idx < batchEnd; idx++) {
        const it = items[idx];
        if (matchesLibraryQuery(getLibrarySearchFields(it), querySpec)) matched.push(it);
      }
      if ((getNow() - startMs) >= PICKER_COLD_FILTER_SLICE_MS) break;
    }
    if (idx < items.length) {
      const tid = setTimeout(() => {
        pickerStateRef.cancelFilterBatch = null;
        stepFilter();
      }, 0);
      pickerStateRef.cancelFilterBatch = () => clearTimeout(tid);
      return;
    }
    pickerStateRef.cancelFilterBatch = null;
    const sorted = sortSearchMatches(matched, querySpec, it => getLibrarySearchFields(it).titleNorm);
    mountFilteredResults(sorted);
  };
  stepFilter();
}

function refreshOpenDeedPicker() {
  if (!activePickerState) return;
  const modalRoot = $("#modalRoot");
  const listEl = $("#libPickerList");
  if (!listEl || (modalRoot && modalRoot.hidden)) {
    activePickerState = null;
    return;
  }
  const targetCol = resolvePickerTargetCollection({ id: activePickerState.colId });
  if (!targetCol) return;
  const savedSet = getCollectionItemIdSet(targetCol);
  const selectedPill = $("#libPickerSelectedCount");
  if (selectedPill) {
    selectedPill.textContent = `في المجموعة: ${savedSet.size}`;
  }
  const rows = listEl.querySelectorAll?.(".lib-picker-item") || [];
  if (!rows.length && state.dataLoaded) {
    if (activePickerState.pendingColdCatalog) return;
    renderCollectionDeedPickerList({ frameChunked: true });
    return;
  }
  rows.forEach(row => {
    const id = Number(row.dataset?.itemId);
    if (!Number.isInteger(id)) return;
    const it = getCatalogItemById(id);
    renderPickerRowCheckState(row, savedSet.has(id), it ? (it.title || "") : "", targetCol.name);
  });
}

function buildCollectionPickerModalHtml(targetCol, cleanInitial) {
  return `
    <div class="lib-picker-wrap">
      <div class="sbar lib-picker-search-wrap" role="search" aria-label="البحث في جميع أعمال إعمالي">
        <label class="sr-only" for="libPickerSearchInput">ابحث في جميع أعمال إعمالي</label>
        ${ic("search", "s18")}
        <input type="search" id="libPickerSearchInput" placeholder="ابحث في جميع الأعمال (مثال: دعاء كميل)..." autocomplete="off" dir="rtl" value="${escapeHtml(cleanInitial)}" aria-label="ابحث في جميع أعمال إعمالي">
        <button type="button" class="icon-btn sl" id="libPickerSearchClearBtn" aria-label="مسح البحث" title="مسح البحث" ${cleanInitial.trim() ? "" : "hidden"}>${ic("close", "s18")}</button>
      </div>
      <div class="lib-picker-meta">
        <span>اختر الأعمال لإضافتها أو إزالتها مباشرةً</span>
        <span class="lib-picker-selected-pill" id="libPickerSelectedCount">في المجموعة: ${Array.isArray(targetCol.items) ? targetCol.items.length : 0}</span>
      </div>
      <div class="lib-picker-list seg-list" id="libPickerList" role="group" aria-label="قائمة أعمال إعمالي"></div>
      <div class="lib-picker-footer" id="libPickerFooter" hidden>
        <span class="lib-picker-count" id="libPickerCount"></span>
        <button type="button" class="btn tonal sl lib-picker-more-btn" id="libPickerMoreBtn">عرض المزيد</button>
      </div>
      <div class="lib-picker-actions">
        <button type="button" class="btn sl" id="libPickerDoneBtn">${ic("check", "s16")}<span>تم</span></button>
      </div>
    </div>
  `;
}

function bindCollectionPickerControls(searchInput, clearBtn, moreBtn, doneBtn) {
  const resetPickerQuery = (nextQuery, { cancelScheduledRender = false } = {}) => {
    runIdleLibrarySearchPrecomputation.pause();
    scheduleIdleLibrarySearchResume.cancel();
    cancelActivePickerFilterBatch();
    cancelActivePickerFrameBatch();
    if (cancelScheduledRender) schedulePickerSearchRender.cancel();
    activePickerState.query = nextQuery;
    activePickerState.limit = DEED_PICKER_PAGE_SIZE;
  };
  if (searchInput) {
    searchInput.onfocus = () => {
      if (!activePickerState || !state.dataLoaded) return;
      scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
      runIdleLibrarySearchPrecomputation.resume();
    };
    searchInput.oninput = e => {
      if (!activePickerState) return;
      activePickerState.isTyping = true;
      runIdleLibrarySearchPrecomputation.pause();
      scheduleIdleLibrarySearchResume.cancel();
      resetPickerQuery(e && e.target ? String(e.target.value || "") : "");
      if (clearBtn) clearBtn.hidden = !activePickerState.query.trim();
      if (typeof window !== "undefined") schedulePickerSearchRender();
      else renderCollectionDeedPickerList({ announce: true, frameChunked: true });
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!activePickerState) return;
      resetPickerQuery("", { cancelScheduledRender: true });
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      renderCollectionDeedPickerList({ frameChunked: true });
      announceStatus("تم مسح البحث في قائمة الأعمال");
    };
  }
  if (moreBtn) {
    moreBtn.onclick = () => {
      if (!activePickerState) return;
      activePickerState.limit = (Number(activePickerState.limit) || DEED_PICKER_PAGE_SIZE) + DEED_PICKER_PAGE_SIZE;
      activePickerState._appendRequested = true;
      renderCollectionDeedPickerList();
    };
  }
  if (doneBtn) doneBtn.onclick = () => closeModal();
}

function openCollectionDeedPickerModal(col = null, triggerEl = null, initialQuery = "") {
  const targetCol = resolvePickerTargetCollection(col);
  if (!targetCol) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;

  const cleanInitial = typeof initialQuery === "string" ? initialQuery : "";
  activePickerState = {
    colId: targetCol.id,
    query: cleanInitial,
    limit: DEED_PICKER_PAGE_SIZE,
    pendingColdCatalog: !state.dataLoaded,
    renderedCatalogSource: null,
    queryToken: 0,
    cancelFilterBatch: null,
    isTyping: false
  };

  dlgTitle.textContent = `إضافة أعمال إلى «${targetCol.name}»`;
  dlgBody.classList.add("dlg-body--flush-bottom");
  dlgBody.innerHTML = buildCollectionPickerModalHtml(targetCol, cleanInitial);

  const searchInput = $("#libPickerSearchInput");
  bindCollectionPickerControls(searchInput, $("#libPickerSearchClearBtn"), $("#libPickerMoreBtn"), $("#libPickerDoneBtn"));

  let pickerInitialRafId = null;
  const pickerState = activePickerState;
  const flushPickerOnClose = () => {
    cancelRaf(pickerInitialRafId);
    pickerInitialRafId = null;
    cancelActivePickerFilterBatch();
    cancelActivePickerFrameBatch();
    schedulePickerSearchRender.cancel();
    scheduleIdleLibrarySearchResume.cancel();
    activePickerState = null;
    if (state.dataLoaded) scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
    runIdleLibrarySearchPrecomputation.resume();
    if (state.dirtyTabs && state.dirtyTabs.library) {
      state.dirtyTabs.library = false;
      renderLibraryTab();
    }
  };

  if (state.dataLoaded) {
    scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
    runIdleLibrarySearchPrecomputation.resume();
  } else {
    loadCatalogInBackground({ index: true, schedule: false, buckets: false })
      .then(() => {
        pickerState.pendingColdCatalog = false;
        scheduleIdleLibrarySearchPrecomputation(getPickerCatalogItems());
        if (activePickerState === pickerState) {
          if (pickerState.renderedCatalogSource !== state.data) renderCollectionDeedPickerList({ frameChunked: true });
          if (!pickerState.isTyping) runIdleLibrarySearchPrecomputation.resume();
        } else {
          runIdleLibrarySearchPrecomputation.resume();
        }
      })
      .catch(() => {
        pickerState.pendingColdCatalog = false;
        scheduleIdleLibrarySearchResume.cancel();
        runIdleLibrarySearchPrecomputation.resume();
      });
  }

  showModal(triggerEl, {
    sheet: true,
    onClose: flushPickerOnClose,
    initialFocusEl: searchInput,
    fallbackFocusTarget: () => $("#libraryQuickAddBtn") || $("#librarySearchInput")
  });
  if (typeof requestAnimationFrame === "function") {
    pickerInitialRafId = requestAnimationFrame(() => {
      pickerInitialRafId = null;
      if (activePickerState !== pickerState) return;
      renderCollectionDeedPickerList({ frameChunked: true });
    });
  } else {
    renderCollectionDeedPickerList({ frameChunked: true });
  }
}

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) return null;
  const raw = (state.dataById instanceof Map && state.dataById.get(num))
    || (Array.isArray(state.data) && state.data.find(it => it && Number(it.id) === num))
    || null;
  if (raw) return resolveCanonicalItem(raw);
  const metaCache = readSavedDeedMetaCache();
  const cached = (metaCache && metaCache[String(num)]) || null;
  if (!cached) return null;
  if (Number.isInteger(cached.canonical_id) && cached.canonical_id > 0 && cached.canonical_id !== num) {
    return metaCache[String(cached.canonical_id)] || cached;
  }
  return cached;
}

const COLLECTION_NAME_MODAL_MODES = {
  create: {
    title: "إنشاء مجموعة جديدة", formId: "libCreateColForm", labelText: "اسم المجموعة",
    submitIcon: "add", submitLabel: "إنشاء",
    successMsg: name => `تم إنشاء مجموعة «${name}»`
  },
  rename: {
    title: "إعادة تسمية المجموعة", formId: "libRenameColForm", labelText: "الاسم الجديد للمجموعة",
    submitIcon: "check", submitLabel: "حفظ الاسم",
    successMsg: name => `تمت إعادة تسمية المجموعة إلى «${name}»`
  }
};

function openCollectionNameModal({ mode = "create", col = null, triggerEl = null } = {}) {
  const isRename = mode === "rename";
  if (isRename && (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID)) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  const cfg = COLLECTION_NAME_MODAL_MODES[isRename ? "rename" : "create"];
  dlgTitle.textContent = cfg.title;
  const inputExtra = isRename ? `value="${escapeHtml(col.name)}"` : 'placeholder="مثال: أدعية ليلة الجمعة"';
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="${cfg.formId}" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">${cfg.labelText}</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" ${inputExtra} required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="inline-error-box" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic(cfg.submitIcon, "s16")}<span>${cfg.submitLabel}</span></button>
      </div>
    </form>
  `;
  const form = $(`#${cfg.formId}`);
  const input = $("#libColNameInput");
  const errBox = $("#libColFormError");
  const cancelBtn = $("#libColCancelBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (input) input.oninput = () => { if (errBox && !errBox.hidden) clearFieldError(input, errBox); };
  if (form) {
    form.onsubmit = e => {
      e.preventDefault();
      const res = isRename ? renameCollection(col.id, input ? input.value : "") : createCollection(input ? input.value : "");
      if (!res.ok) {
        setFieldError(input, errBox, getCollectionErrorMessage(res.reason), { focus: true, announce: true });
        return;
      }
      clearFieldError(input, errBox);
      if (!isRename) {
        state.activeLibraryCollectionId = res.collection.id;
        setLibrarySearchQuery("");
      }
      renderLibraryTab();
      closeModal();
      notifyLibraryStatus(cfg.successMsg(res.collection.name));
    };
  }
  ensureDeedSharedCss();
  if (input && isRename && typeof input.addEventListener === "function") {
    input.addEventListener("focus", () => { if (typeof input.select === "function") input.select(); }, { once: true });
  }
  showModal(triggerEl, {
    initialFocusEl: input,
    fallbackFocusTarget: () => $("#libraryRenameColBtn") || $("#libraryQuickAddBtn")
  });
}

function openCreateCollectionModal(triggerEl = null) {
  openCollectionNameModal({ mode: "create", triggerEl });
}

function openDeleteCollectionModal(col, triggerEl = null) {
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return;
  coreHooks.openConfirmModal({
    title: "حذف المجموعة",
    bodyClass: "lib-col-dlg-form",
    messageClass: "lib-col-dlg-confirm",
    messageHtml: `هل تريد حذف مجموعة «<strong>${escapeHtml(col.name)}</strong>»؟`,
    reminderText: "سيتم حذف هذه المجموعة فقط، وتبقى الأعمال المحفوظة في المفضلة أو في المجموعات الأخرى دون تغيير.",
    reminderClass: "lib-col-dlg-hint",
    actionsClass: "lib-col-dlg-actions",
    cancelId: "libColCancelBtn",
    cancelLabel: "إلغاء",
    confirmId: "libColDeleteConfirmBtn",
    confirmHtml: `${ic("delete", "s16")}<span>حذف المجموعة</span>`,
    triggerEl,
    fallbackFocusTarget: () => $("#libraryCollectionBar")?.querySelector?.('.chip[data-col-id="all"]') || null,
    onConfirm: () => {
      const colName = col.name;
      const res = deleteCollection(col.id);
      if (res.ok) {
        renderLibraryTab();
        closeModal();
        notifyLibraryStatus(`تم حذف مجموعة «${colName}»`);
      } else {
        closeModal();
      }
    }
  });
}

function restoreLibraryFocusAfterRemoval(grid, removedIdx) {
  const focusIfVisible = focusElementSafely;
  const wrapsAfter = grid ? $$(".lib-card-wrap", grid) : [];
  if (wrapsAfter.length > 0) {
    const idx = removedIdx >= 0 ? Math.min(removedIdx, wrapsAfter.length - 1) : 0;
    const targetWrap = wrapsAfter[idx];
    const target = targetWrap?.querySelector?.(".card-remove-btn") || targetWrap?.querySelector?.("button.lib-card") || null;
    if (focusIfVisible(target)) return;
  }
  const colBar = $("#libraryCollectionBar");
  const activeTab = colBar?.querySelector?.('.chip[aria-selected="true"]')
    || colBar?.querySelector?.(".chip.active")
    || colBar?.querySelector?.(".chip")
    || null;
  for (const candidate of [
    $("#librarySearchResetBtn"),
    $("#libraryEmptyAddDeedsBtn"),
    $("#libraryQuickAddBtn"),
    activeTab,
    $("#librarySearchInput")
  ]) {
    if (focusIfVisible(candidate)) return;
  }
}

function removeLibraryItemWithUndo(it, selectedCol, triggerBtn = null) {
  if (!it) return;
  const itemId = Number(it.id);
  const grid = $("#libraryCollectionGrid");
  const prevActive = typeof document !== "undefined" ? document.activeElement : null;
  const removedWrap = triggerBtn?.closest?.(".lib-card-wrap") || prevActive?.closest?.(".lib-card-wrap") || null;
  const shouldRestoreFocus = Boolean(
    removedWrap && (prevActive === triggerBtn || (prevActive && removedWrap.contains?.(prevActive)))
  );
  const wrapsBefore = shouldRestoreFocus && grid ? $$(".lib-card-wrap", grid) : [];
  const removedIdx = removedWrap ? wrapsBefore.indexOf(removedWrap) : -1;

  const finishRemoval = (msg, onAction) => {
    if (shouldRestoreFocus) restoreLibraryFocusAfterRemoval(grid, removedIdx);
    toast(msg, { variant: "info", actionLabel: "تراجع", onAction });
  };

  if (selectedCol) {
    const { id: colId, name: colName } = selectedCol;
    const res = toggleItemInCollection(colId, itemId);
    if (!res.ok) return;
    finishRemoval(`تمت إزالة «${it.title}» من «${colName}»`, () => {
      const targetCol = (state.collections || []).find(c => c.id === colId);
      if (targetCol && !targetCol.items.includes(itemId)) {
        toggleItemInCollection(colId, itemId);
        notifyLibraryStatus(`تمت استعادة «${it.title}» إلى «${targetCol.name}»`);
      }
    });
    return;
  }

  const prevColIds = getItemCollectionIds(itemId);
  if (!prevColIds.length) return;
  const remRes = setItemMembershipInCollections(prevColIds, itemId, false);
  if (!remRes.changed) return;
  finishRemoval(`تمت إزالة «${it.title}» من المحفوظات`, () => {
    if (setItemMembershipInCollections(prevColIds, itemId, true).changed) {
      notifyLibraryStatus(`تمت استعادة «${it.title}»`);
    }
  });
}

let collectionBarRafId = null;
let collectionBarPendingBar = null;
let collectionBarPendingChip = null;
let collectionBarResizeObserver = null;
let collectionBarObservedEl = null;
let collectionBarResizeBoundWindow = null;

function updateCollectionBarOverflow(colBar) {
  if (!colBar || !colBar.classList) return;
  const scrollW = Number(colBar.scrollWidth) || 0;
  const clientW = Number(colBar.clientWidth) || 0;
  const scrollL = Number(colBar.scrollLeft) || 0;
  const maxScroll = Math.max(0, scrollW - clientW);
  const offset = Math.abs(scrollL);
  const hasStart = maxScroll > 2 && offset > 2;
  const hasEnd = maxScroll > 2 && (maxScroll - offset) > 2;
  colBar.classList.toggle("is-overflow-start", hasStart);
  colBar.classList.toggle("is-overflow-end", hasEnd);
}

function flushCollectionBarSync() {
  collectionBarRafId = null;
  const bar = collectionBarPendingBar || $("#libraryCollectionBar");
  const chip = collectionBarPendingChip;
  collectionBarPendingBar = null;
  collectionBarPendingChip = null;
  if (chip && chip.isConnected !== false && typeof chip.scrollIntoView === "function") {
    chip.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  if (bar) {
    updateCollectionBarOverflow(bar);
  }
}

function scheduleCollectionBarSync(colBar, activeChip) {
  if (colBar) collectionBarPendingBar = colBar;
  if (activeChip !== undefined) collectionBarPendingChip = activeChip;
  if (typeof requestAnimationFrame !== "function") {
    flushCollectionBarSync();
    return;
  }
  if (collectionBarRafId != null) return;
  collectionBarRafId = requestAnimationFrame(flushCollectionBarSync);
}

function bindCollectionBarOverflow(colBar) {
  if (!colBar) return;
  if (colBar.dataset && colBar.dataset.overflowBound !== "1") {
    colBar.dataset.overflowBound = "1";
    if (typeof colBar.addEventListener === "function") {
      colBar.addEventListener("scroll", () => scheduleCollectionBarSync(colBar), { passive: true });
    }
  }
  if (typeof ResizeObserver === "function") {
    if (collectionBarObservedEl !== colBar) {
      if (collectionBarResizeObserver && typeof collectionBarResizeObserver.disconnect === "function") {
        collectionBarResizeObserver.disconnect();
      }
      collectionBarResizeObserver = new ResizeObserver(() => {
        const bar = $("#libraryCollectionBar") || colBar;
        if (bar) scheduleCollectionBarSync(bar);
      });
      collectionBarResizeObserver.observe(colBar);
      collectionBarObservedEl = colBar;
    }
  } else if (
    typeof window !== "undefined" &&
    collectionBarResizeBoundWindow !== window &&
    typeof window.addEventListener === "function"
  ) {
    collectionBarResizeBoundWindow = window;
    window.addEventListener("resize", () => {
      const bar = $("#libraryCollectionBar");
      if (bar) scheduleCollectionBarSync(bar);
    }, { passive: true });
  }
}

function formatLibraryMatchAnnouncement(shownCount, totalCount, trimmedQuery, scopeLabel, alwaysShowOf = false) {
  const countText = formatArCount(totalCount, AR_DEED_FORMS.oblique);
  if (trimmedQuery) {
    return shownCount < totalCount
      ? `تم العثور على ${countText} في ${scopeLabel}، يُعرض منها ${shownCount}`
      : `تم العثور على ${countText} في ${scopeLabel}`;
  }
  return (alwaysShowOf || shownCount < totalCount)
    ? `عرض ${shownCount} من ${countText} في ${scopeLabel}`
    : `عرض ${countText} في ${scopeLabel}`;
}

function renderLibraryEmptyState(grid, { id = "", role = "", icon, messageHtml, actions = [], reuseStaticShell = false }) {
  const staticEmpty = reuseStaticShell && typeof grid.querySelector === "function"
    ? grid.querySelector('.fav-empty[data-static-shell="1"]')
    : null;
  if (!staticEmpty) {
    const attrs = `${id ? ` id="${id}"` : ""}${role ? ` role="${role}"` : ""}`;
    const actionsHtml = actions.map(a =>
      `<button type="button" class="${a.cls}" id="${a.id}">${a.icon ? `${ic(a.icon, "s16")}<span>${a.label}</span>` : a.label}</button>`
    ).join("");
    grid.innerHTML = `<div class="fav-empty"${attrs}>${ic(icon, "s20")}<p>${messageHtml}</p><div class="fav-empty-actions">${actionsHtml}</div></div>`;
  } else if (staticEmpty.dataset) {
    delete staticEmpty.dataset.staticShell;
  }
  for (const a of actions) {
    const btn = $(`#${a.id}`);
    if (btn && a.onClick) btn.onclick = () => a.onClick(btn);
  }
}

function createLibrarySectionGroup(typeName, totalCount) {
  const groupHead = el("div", { className: "lib-type-group-head" });
  groupHead.innerHTML = `<h3 class="lib-type-group-title">${escapeHtml(typeName)}</h3><span class="lib-type-group-count">${totalCount}</span>`;
  const groupGrid = el("div", { className: "two-col-grid" });
  const groupEl = el("div", { className: "lib-type-group", dataset: { typeName } }, groupHead, groupGrid);
  groupEl._groupHead = groupHead;
  groupEl._groupGrid = groupGrid;
  groupEl._groupTypeName = typeName;
  groupEl._groupCount = totalCount;
  return { groupEl, groupGrid, rendered: 0 };
}

function updateLibrarySectionGroupCount(groupEl, typeName, totalCount) {
  if (groupEl._groupCount === totalCount) return;
  groupEl._groupCount = totalCount;
  const countEl = typeof groupEl.querySelector === "function" ? groupEl.querySelector(".lib-type-group-count") : null;
  if (countEl) {
    setTextIfChanged(countEl, String(totalCount));
  } else if (groupEl._groupHead) {
    groupEl._groupHead.innerHTML = `<h3 class="lib-type-group-title">${escapeHtml(typeName)}</h3><span class="lib-type-group-count">${totalCount}</span>`;
  }
}

function renderLibraryCollectionBar(colBar, { cols, activeId, allValidIds, countIdsForDisplay }) {
  const descriptors = [
    { colId: "all", label: "الكل", count: allValidIds.length, statusText: `عرض كل المحفوظات (${allValidIds.length})` }
  ];
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    const colCount = countIdsForDisplay(col.items).length;
    descriptors.push({ colId: col.id, label: col.name, count: colCount, statusText: `عرض مجموعة ${col.name} (${colCount})` });
  }

  const existingChildren = colBar.children;
  let canReconcile = Boolean(existingChildren && existingChildren.length === descriptors.length);
  if (canReconcile) {
    for (let i = 0; i < descriptors.length; i++) {
      if (existingChildren[i]?.dataset?.colId !== descriptors[i].colId) {
        canReconcile = false;
        break;
      }
    }
  }

  let activeChip = null;
  if (canReconcile) {
    for (let i = 0; i < descriptors.length; i++) {
      const chip = existingChildren[i];
      const { colId, label, count, statusText } = descriptors[i];
      const isSelected = activeId === colId;
      toggleClassIfChanged(chip, "active", isSelected);
      setAttrIfChanged(chip, "aria-pressed", String(isSelected));
      chip._statusText = statusText;
      const countEl = typeof chip.querySelector === "function" ? chip.querySelector(".lib-col-chip-count") : null;
      if (countEl) {
        const labelEl = chip.firstElementChild;
        if (labelEl && labelEl !== countEl) setTextIfChanged(labelEl, label);
        setTextIfChanged(countEl, String(count));
      } else {
        const nextHtml = `<span>${escapeHtml(label)}</span><span class="lib-col-chip-count">${count}</span>`;
        if (chip.innerHTML !== nextHtml) chip.innerHTML = nextHtml;
      }
      if (isSelected) activeChip = chip;
    }
    bindCollectionBarOverflow(colBar);
    return activeChip;
  }

  preserveFocusAcrossRender(
    colBar,
    () => {
      colBar.innerHTML = "";
      const barFrag = document.createDocumentFragment();
      for (let i = 0; i < descriptors.length; i++) {
        const { colId, label, count, statusText } = descriptors[i];
        const isSelected = activeId === colId;
        const chip = el("button", {
          type: "button", className: "chip sl focus-inset" + (isSelected ? " active" : ""),
          dataset: { colId }, "aria-pressed": String(isSelected),
          onclick: () => {
            if (state.activeLibraryCollectionId === colId) return;
            state.activeLibraryCollectionId = colId;
            renderLibraryTab();
            announceStatus(chip._statusText || statusText);
          }
        });
        chip._statusText = statusText;
        chip.innerHTML = `<span>${escapeHtml(label)}</span><span class="lib-col-chip-count">${count}</span>`;
        if (isSelected) activeChip = chip;
        barFrag.appendChild(chip);
      }
      colBar.appendChild(barFrag);
    },
    {
      getFocusKey: node => (node?.dataset?.colId ? node.dataset.colId : null),
      resolveTarget: (colId, container) => (
        typeof container.querySelector === "function"
          ? container.querySelector(`.chip[data-col-id="${escapeAttrVal(colId)}"]`)
          : null
      ),
      getFallbackTarget: container => (
        typeof container.querySelector === "function"
          ? (container.querySelector('.chip[data-col-id="all"]') || container.querySelector(".chip"))
          : null
      )
    }
  );
  bindCollectionBarOverflow(colBar);
  return activeChip;
}

function renderLibraryCollectionManageBar(colManage, selectedCol, isCustomSelected) {
  if (!isCustomSelected) {
    colManage.hidden = true;
    colManage.innerHTML = "";
    return;
  }
  colManage.hidden = false;
  colManage.innerHTML = `
    <span class="lib-col-manage-name">${escapeHtml(selectedCol.name)}</span>
    <div class="lib-col-manage-actions">
      <button type="button" class="btn tonal lib-btn-sm sl" id="libraryRenameColBtn" aria-label="إعادة تسمية مجموعة ${escapeHtml(selectedCol.name)}">${ic("edit", "s16")}<span>إعادة تسمية</span></button>
      <button type="button" class="btn lib-btn-sm btn-danger sl" id="libraryDeleteColBtn" aria-label="حذف مجموعة ${escapeHtml(selectedCol.name)}">${ic("delete", "s16")}<span>حذف</span></button>
    </div>
  `;
  const renameBtn = $("#libraryRenameColBtn");
  const deleteBtn = $("#libraryDeleteColBtn");
  if (renameBtn) renameBtn.onclick = () => openCollectionNameModal({ mode: "rename", col: selectedCol, triggerEl: renameBtn });
  if (deleteBtn) deleteBtn.onclick = () => openDeleteCollectionModal(selectedCol, deleteBtn);
}

function renderLibraryEmptyCollectionState(grid, { selectedCol, pickerTargetCol, allValidIds }) {
  if (selectedCol) {
    const actions = [
      { id: "libraryEmptyAddDeedsBtn", cls: "btn sl", icon: "add", label: "إضافة أعمال", onClick: btn => openCollectionDeedPickerModal(selectedCol, btn) }
    ];
    if (allValidIds.length > 0) {
      actions.push({
        id: "libraryEmptyShowAllBtn",
        cls: "btn outlined sl",
        label: "عرض كل المحفوظات",
        onClick: () => {
          state.activeLibraryCollectionId = "all";
          renderLibraryTab();
          announceStatus("عرض كل المحفوظات");
        }
      });
    }
    renderLibraryEmptyState(grid, {
      role: "status",
      icon: "collections_bookmark",
      messageHtml: `لا توجد أعمال محفوظة في مجموعة «${escapeHtml(selectedCol.name)}» بعد. أضف أعمالاً مباشرةً من القائمة.`,
      actions
    });
    return;
  }
  renderLibraryEmptyState(grid, {
    role: "status",
    icon: "collections_bookmark",
    messageHtml: "لا توجد أعمال محفوظة بعد. أضف أعمالك المفضلة مباشرةً أو أنشئ مجموعة لتنظيم أعمالك.",
    reuseStaticShell: true,
    actions: [
      { id: "libraryEmptyAddDeedsBtn", cls: "btn sl", icon: "add", label: "إضافة أعمال", onClick: btn => openCollectionDeedPickerModal(pickerTargetCol, btn) },
      { id: "libraryEmptyNewColBtn", cls: "btn outlined sl", icon: "add", label: "إنشاء مجموعة", onClick: btn => openCreateCollectionModal(btn) }
    ]
  });
}

function buildSortedLibraryGroups(filteredItems, trimmedQuery) {
  const groups = new Map();
  for (let i = 0; i < filteredItems.length; i++) {
    const it = filteredItems[i];
    const typeName = getDeedType(it, "أعمال أخرى");
    if (!groups.has(typeName)) groups.set(typeName, []);
    groups.get(typeName).push(it);
  }
  const sortedGroups = trimmedQuery
    ? Array.from(groups.entries())
    : Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ar"));
  return sortedGroups;
}

function computeLibrarySliceSig(sortedGroups, cacheScopeKey, totalCount, budget) {
  let rem = budget;
  const parts = [cacheScopeKey, String(totalCount), String(budget)];
  for (let g = 0; g < sortedGroups.length && rem > 0; g++) {
    const [typeName, groupItems] = sortedGroups[g];
    const take = Math.min(rem, groupItems.length);
    rem -= take;
    const ids = [];
    for (let k = 0; k < take; k++) ids.push(groupItems[k].id);
    parts.push(`${typeName}:${groupItems.length}:${ids.join(",")}`);
  }
  return parts.join("|");
}

function renderLibraryTab(options = {}) {
  const gridOnly = Boolean(options && options.gridOnly);
  const announce = Boolean(options && options.announce);
  const grid = $("#libraryCollectionGrid");
  const colBar = $("#libraryCollectionBar");
  const colManage = $("#libraryCollectionManage");
  const quickAddBtn = $("#libraryQuickAddBtn");
  const newColBtn = $("#libraryNewColBtn");
  const searchInput = $("#librarySearchInput");
  const searchClearBtn = $("#librarySearchClearBtn");
  if (!grid) return;

  if (!gridOnly) libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
  bindLibrarySearchControls();

  const cols = Array.isArray(state.collections) ? state.collections : [];
  let activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all" && !cols.some(c => c.id === activeId)) {
    activeId = "all";
    state.activeLibraryCollectionId = "all";
  }
  const selectedCol = activeId === "all" ? null : cols.find(c => c.id === activeId) || null;
  const pickerTargetCol = resolvePickerTargetCollection(selectedCol);
  const isCustomSelected = Boolean(selectedCol && !selectedCol.isDefault && selectedCol.id !== DEFAULT_COLLECTION_ID);

  if (newColBtn) newColBtn.onclick = () => openCreateCollectionModal(newColBtn);
  if (searchInput && document.activeElement !== searchInput && searchInput.value !== librarySearchQuery) {
    searchInput.value = librarySearchQuery;
  }
  if (searchClearBtn) searchClearBtn.hidden = !librarySearchQuery.trim();

  const countIdsForDisplay = rawIds => {
    if (!Array.isArray(rawIds) || !rawIds.length) return [];
    if (!state.dataLoaded) return rawIds;
    return rawIds.filter(id => Boolean(getCatalogItemById(id)));
  };

  const seenAll = new Map();
  for (const col of cols) {
    for (const id of (Array.isArray(col?.items) ? col.items : [])) {
      const key = String(id);
      if (!seenAll.has(key)) seenAll.set(key, id);
    }
  }
  const allUniqueIds = Array.from(seenAll.values());
  const allValidIds = countIdsForDisplay(allUniqueIds);
  const activeIds = selectedCol ? (Array.isArray(selectedCol.items) ? selectedCol.items : []) : allUniqueIds;

  if (quickAddBtn) {
    const targetName = pickerTargetCol ? pickerTargetCol.name : "المفضلة";
    quickAddBtn.setAttribute("aria-label", `إضافة أعمال إلى ${targetName}`);
    quickAddBtn.onclick = () => openCollectionDeedPickerModal(pickerTargetCol, quickAddBtn);
    quickAddBtn.hidden = false;
    bindModalWarmup(quickAddBtn, "picker");
    bindModalWarmup(quickAddBtn, warmPickerSearchCache);
  }

  let pendingCollectionBarSync = false;
  let activeChip = null;

  if (!gridOnly && colBar) {
    activeChip = renderLibraryCollectionBar(colBar, { cols, activeId, allValidIds, countIdsForDisplay });
    pendingCollectionBarSync = true;
  }

  try {
    if (!gridOnly && colManage) {
      renderLibraryCollectionManageBar(colManage, selectedCol, isCustomSelected);
    }

    const hasMissingActiveMeta = !state.dataLoaded && activeIds.some(id => !getCatalogItemById(id));
    if (hasMissingActiveMeta) {
      lastLibraryGridSliceSig = "";
      loadCatalogInBackground({ index: true, schedule: false, buckets: false });
      renderDataPending(grid);
      return;
    }

    const colScopeKey = selectedCol ? `${selectedCol.id}:${selectedCol.name || ""}` : "all";
    const cacheScopeKey = `${colScopeKey}|${getCivilWorshipDayKey() || ""}`;
    if (libraryCardCacheScope !== cacheScopeKey) {
      invalidateLibraryCardCache();
      libraryCardCacheScope = cacheScopeKey;
    }

    const items = [];
    const seenCanonicalIds = new Set();
    if (activeIds.length > 0) {
      for (let i = 0; i < activeIds.length; i++) {
        const resolved = getCatalogItemById(activeIds[i]);
        if (!resolved || seenCanonicalIds.has(resolved.id)) continue;
        seenCanonicalIds.add(resolved.id);
        items.push(resolved);
      }
    }
    if (libraryCardCache.size > seenCanonicalIds.size) {
      for (const cachedId of libraryCardCache.keys()) {
        if (!seenCanonicalIds.has(cachedId)) libraryCardCache.delete(cachedId);
      }
    }
    const trimmedQuery = librarySearchQuery.trim();
    const filteredItems = trimmedQuery ? filterLibraryItems(items, trimmedQuery) : items;

    if (trimmedQuery && !filteredItems.length) {
      if (!items.length) invalidateLibraryCardCache();
      lastLibraryGridSliceSig = "";
      const scopeLabel = selectedCol ? `مجموعة «${escapeHtml(selectedCol.name)}»` : "المحفوظات";
      const scopePlain = selectedCol ? `مجموعة «${selectedCol.name}»` : "المحفوظات";
      renderLibraryEmptyState(grid, {
        id: "librarySearchNoMatches",
        icon: "search",
        messageHtml: `لا توجد أعمال مطابقة للبحث «${escapeHtml(trimmedQuery)}» في ${scopeLabel}.`,
        actions: [
          { id: "librarySearchResetBtn", cls: "btn outlined sl", icon: "close", label: "مسح البحث", onClick: () => clearLibrarySearch() },
          { id: "librarySearchPickerBtn", cls: "btn sl", icon: "add", label: "إضافة أعمال من الدليل", onClick: btn => openCollectionDeedPickerModal(pickerTargetCol, btn, trimmedQuery) }
        ]
      });
      if (announce) announceStatus(`لا توجد أعمال مطابقة للبحث «${trimmedQuery}» في ${scopePlain}`);
      refreshOpenDeedPicker();
      return;
    }

    if (!items.length) {
      invalidateLibraryCardCache();
      renderLibraryEmptyCollectionState(grid, { selectedCol, pickerTargetCol, allValidIds });
      refreshOpenDeedPicker();
      return;
    }

    const sortedGroups = buildSortedLibraryGroups(filteredItems, trimmedQuery);
    const initialBudget = Math.max(LIBRARY_GRID_PAGE_SIZE, libraryRenderedLimit);
    const announceLibraryMatchCount = (shownCount, totalCount) => {
      announceStatus(formatLibraryMatchAnnouncement(shownCount, totalCount, trimmedQuery, "محفوظاتي"));
    };

    const nextSliceSig = computeLibrarySliceSig(sortedGroups, cacheScopeKey, filteredItems.length, initialBudget);
    if (gridOnly && nextSliceSig === lastLibraryGridSliceSig && grid.children && grid.children.length > 0) {
      if (announce) announceLibraryMatchCount(Math.min(initialBudget, filteredItems.length), filteredItems.length);
      refreshOpenDeedPicker();
      return;
    }
    lastLibraryGridSliceSig = nextSliceSig;

    const buildCardForItem = it => {
      const cached = libraryCardCache.get(it.id);
      if (cached) return cached;
      const removeLabel = selectedCol
        ? `إزالة «${it.title}» من «${selectedCol.name}»`
        : `إزالة «${it.title}» من المحفوظات`;
      const card = createLibCard(it, true, null, {
        removeLabel,
        onRemove: (_item, removeBtn) => removeLibraryItemWithUndo(it, selectedCol, removeBtn),
        showType: false,
        compactRemove: true
      });
      libraryCardCache.set(it.id, card);
      return card;
    };

    const existingGroupByType = new Map();
    const canPatchGrid = Boolean(grid.children && typeof grid.removeChild === "function" && typeof grid.insertBefore === "function");
    if (canPatchGrid) {
      for (let i = grid.children.length - 1; i >= 0; i--) {
        const child = grid.children[i];
        const tName = child?._groupTypeName || child?.dataset?.typeName || "";
        if (tName && child._groupGrid) {
          existingGroupByType.set(tName, child);
        } else {
          grid.removeChild(child);
        }
      }
    } else if (grid.children && typeof grid.removeChild === "function") {
      while (grid.children.length > 0) grid.removeChild(grid.children[grid.children.length - 1]);
    } else {
      grid.innerHTML = "";
    }

    const reconcileChildrenInPlace = (parent, desiredNodes) => {
      const desiredSet = new Set(desiredNodes);
      for (let i = parent.children.length - 1; i >= 0; i--) {
        const child = parent.children[i];
        if (!desiredSet.has(child)) parent.removeChild(child);
      }
      for (let i = 0; i < desiredNodes.length; i++) {
        const node = desiredNodes[i];
        const cur = parent.children[i];
        if (cur === node) continue;
        if (cur) parent.insertBefore(node, cur);
        else parent.appendChild(node);
      }
    };

    const groupState = new Map();
    let renderedCount = 0;

    if (canPatchGrid && existingGroupByType.size > 0) {
      let left = initialBudget;
      const desiredGroupEls = [];
      for (let g = 0; g < sortedGroups.length && left > 0; g++) {
        const [typeName, groupItems] = sortedGroups[g];
        const take = Math.min(left, groupItems.length);
        left -= take;
        renderedCount += take;
        const desiredCards = [];
        for (let k = 0; k < take; k++) desiredCards.push(buildCardForItem(groupItems[k]));
        const reusedEl = existingGroupByType.get(typeName);
        let entry;
        if (reusedEl) {
          updateLibrarySectionGroupCount(reusedEl, typeName, groupItems.length);
          reconcileChildrenInPlace(reusedEl._groupGrid, desiredCards);
          entry = { groupEl: reusedEl, groupGrid: reusedEl._groupGrid, rendered: take };
        } else {
          entry = createLibrarySectionGroup(typeName, groupItems.length);
          const cardsFrag = document.createDocumentFragment();
          for (let k = 0; k < desiredCards.length; k++) cardsFrag.appendChild(desiredCards[k]);
          entry.groupGrid.appendChild(cardsFrag);
          entry.rendered = take;
        }
        groupState.set(typeName, entry);
        desiredGroupEls.push(entry.groupEl);
      }
      reconcileChildrenInPlace(grid, desiredGroupEls);
    }

    const appendLibrarySlice = (budget, insertBeforeEl = null) => {
      let left = budget;
      let firstNewCard = null;
      let addedNewGroup = false;
      const newGroupsFrag = document.createDocumentFragment();
      for (let g = 0; g < sortedGroups.length && left > 0; g++) {
        const [typeName, groupItems] = sortedGroups[g];
        let entry = groupState.get(typeName);
        const alreadyRendered = entry ? entry.rendered : 0;
        if (alreadyRendered >= groupItems.length) continue;
        const take = Math.min(left, groupItems.length - alreadyRendered);
        const slice = groupItems.slice(alreadyRendered, alreadyRendered + take);
        left -= slice.length;
        renderedCount += slice.length;

        if (!entry) {
          entry = createLibrarySectionGroup(typeName, groupItems.length);
          newGroupsFrag.appendChild(entry.groupEl);
          addedNewGroup = true;
          groupState.set(typeName, entry);
        }
        const cardsFrag = document.createDocumentFragment();
        slice.forEach(it => {
          const card = buildCardForItem(it);
          if (!firstNewCard) firstNewCard = card;
          cardsFrag.appendChild(card);
        });
        entry.groupGrid.appendChild(cardsFrag);
        entry.rendered += slice.length;
      }
      if (addedNewGroup) {
        if (insertBeforeEl && insertBeforeEl.parentNode === grid && typeof grid.insertBefore === "function") {
          grid.insertBefore(newGroupsFrag, insertBeforeEl);
        } else {
          grid.appendChild(newGroupsFrag);
        }
      }
      return firstNewCard;
    };

    if (renderedCount === 0) appendLibrarySlice(initialBudget);
    if (announce) announceLibraryMatchCount(renderedCount, filteredItems.length);

    if (renderedCount < filteredItems.length) {
      let moreWrap;
      const moreBtn = el("button", {
        type: "button", id: "libraryLoadMoreBtn", className: "btn tonal lib-picker-more-btn sl",
        onclick: () => {
          const prevRendered = renderedCount;
          libraryRenderedLimit += LIBRARY_GRID_PAGE_SIZE;
          lastLibraryGridSliceSig = computeLibrarySliceSig(sortedGroups, cacheScopeKey, filteredItems.length, Math.max(LIBRARY_GRID_PAGE_SIZE, libraryRenderedLimit));
          const firstNewCard = appendLibrarySlice(LIBRARY_GRID_PAGE_SIZE, moreWrap);
          const addedCount = renderedCount - prevRendered;
          const focusTarget = (typeof firstNewCard?.querySelector === "function" ? firstNewCard.querySelector("button.lib-card") : null) || firstNewCard || null;
          syncPaginatedLoadMore({
            footerEl: moreWrap,
            moreBtn,
            shownCount: renderedCount,
            totalCount: filteredItems.length,
            addedCount,
            focusTarget,
            removeFooterWhenDone: true
          });
        }
      });
      moreWrap = el("div", { className: "lib-picker-footer" }, moreBtn);
      syncPaginatedDeedFooter({ footerEl: moreWrap, moreBtn, shownCount: renderedCount, totalCount: filteredItems.length });
      grid.appendChild(moreWrap);
    }
    refreshOpenDeedPicker();
  } finally {
    if (pendingCollectionBarSync) scheduleCollectionBarSync(colBar, activeChip);
  }
}

export {
  DEED_PICKER_PAGE_SIZE,
  LIBRARY_GRID_PAGE_SIZE,
  renderLibraryTab,
  openCollectionDeedPickerModal,
  setLibrarySearchQuery,
  matchesLibraryQuery,
  filterLibraryItems
};

Object.assign(coreHooks, {
  renderLibraryTab
});

function getSavedLibraryItemIds() {
  if (typeof localStorage === "undefined") return [];
  const seen = new Set();
  const collect = arr => {
    if (!Array.isArray(arr)) return;
    for (let i = 0; i < arr.length; i++) {
      const n = Number(arr[i]);
      if (Number.isInteger(n) && n > 0) seen.add(n);
    }
  };
  const cols = readLocalStorageJson(COLLECTIONS_KEY, null);
  if (Array.isArray(cols)) {
    for (let i = 0; i < cols.length; i++) {
      const entry = cols[i];
      if (!entry || typeof entry !== "object") continue;
      const isDef = entry.id === DEFAULT_COLLECTION_ID || Boolean(entry.isDefault);
      if (!isDef && !(typeof entry.name === "string" && entry.name.trim())) continue;
      collect(entry.items);
    }
  }
  const bm = readLocalStorageJson(BOOKMARKS_KEY, null);
  if (Array.isArray(bm)) collect(bm);
  return Array.from(seen);
}

function hasSavedItemSearchMeta(entry) {
  return Boolean(
    entry &&
    typeof entry.category === "string" &&
    entry.category.trim() &&
    Array.isArray(entry.tags) &&
    entry.tags.length > 0
  );
}

function hasUncachedSavedLibraryItems() {
  const ids = getSavedLibraryItemIds();
  if (!ids.length) return false;
  const metaCache = readSavedDeedMetaCache();
  if (!metaCache) return true;
  return ids.some(id => !hasSavedItemSearchMeta(metaCache[String(id)]));
}

if (typeof document !== "undefined") {
  const needsCatalogIndex = hasUncachedSavedLibraryItems();
  bootPage({
    pageId: "library",
    catalogNeeds: { index: needsCatalogIndex, schedule: false, buckets: false },
    onRender() {
      renderLibraryTab();
      state.renderedTabs.library = true;
      state.dirtyTabs.library = false;
    },
    onCatalogHydrated(items) {
      scheduleIdleLibrarySearchPrecomputation(items);
    },
    onVisible({ persisted } = {}) {
      if (persisted) {
        renderLibraryTab();
      }
    }
  });
}
