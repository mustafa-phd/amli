// Page entry module: My Library & Custom Collections (library.html).
import {
  $,
  coreHooks,
  DEFAULT_COLLECTION_ID,
  state,
  ic,
  announceStatus,
  formatArCount,
  normalizeUiDigits
} from "../state.js";
import {
  bootPage,
  toast,
  escapeHtml,
  showModal,
  closeModal,
  resetSharedModalState,
  normArSearch,
  matchesAllTokens,
  titleMatchRank,
  debounce,
  getCanonicalShelf,
  isDiscoverableEntry,
  loadCatalogInBackground,
  resolveCanonicalItem
} from "../core-app.js";
import { renderDataPending, createLibCard } from "../deed-modal.js";
import {
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  setItemMembershipInCollections,
  getItemCollectionIds
} from "../collections-prefs.js";

const DEED_PICKER_PAGE_SIZE = 15;
let librarySearchQuery = "";
let librarySearchEventsBound = false;
let activePickerState = null;
const librarySearchFieldCache = new WeakMap();
const schedulePickerSearchRender = debounce(() => renderCollectionDeedPickerList(), 100);

function getLibrarySearchQuery() {
  return librarySearchQuery;
}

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

function getSearchTokens(rawQuery) {
  const norm = normArSearch(typeof rawQuery === "string" ? rawQuery : "");
  return norm ? norm.split(" ").filter(Boolean) : [];
}

function getLibrarySearchFields(it) {
  if (!it || typeof it !== "object") return { hay: "", titleNorm: "" };
  const cached = librarySearchFieldCache.get(it);
  if (cached) return cached;
  const precomputed = typeof it._sGlobal === "string"
    ? it._sGlobal
    : (typeof it._sOther === "string" ? it._sOther : "");
  const extraParts = [];
  if (typeof it.type === "string" && it.type.trim()) extraParts.push(it.type);
  if (typeof it.subtitle === "string" && it.subtitle.trim()) extraParts.push(it.subtitle);
  if (typeof it.category === "string" && it.category.trim()) extraParts.push(it.category);
  let hay;
  if (precomputed) {
    const extraNorm = extraParts.length ? normArSearch(extraParts.join(" ")) : "";
    hay = extraNorm ? `${precomputed} ${extraNorm}` : precomputed;
  } else {
    const shelf = getCanonicalShelf(it);
    hay = normArSearch([
      it.title || "",
      it.about || "",
      it.main || "",
      it.type || "",
      it.subtitle || "",
      it.category || "",
      shelf || "",
      it.temporal || ""
    ].join(" "));
  }
  const titleNorm = typeof it._sTitle === "string" ? it._sTitle : normArSearch(it.title || "");
  const entry = { hay, titleNorm };
  librarySearchFieldCache.set(it, entry);
  return entry;
}

function getItemSearchHaystack(it) {
  return getLibrarySearchFields(it).hay;
}

function filterLibraryItems(items, rawQuery) {
  if (!Array.isArray(items) || !items.length) return [];
  const tokens = getSearchTokens(rawQuery);
  if (!tokens.length) return items;
  return items.filter(it => matchesAllTokens(getItemSearchHaystack(it), tokens));
}

function getPickerCatalogItems() {
  if (!Array.isArray(state.data) || !state.data.length) return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < state.data.length; i++) {
    const it = state.data[i];
    if (!it || !Number.isInteger(Number(it.id)) || Number(it.id) <= 0 || !isDiscoverableEntry(it)) continue;
    const canon = resolveCanonicalItem(it) || it;
    if (!canon || seen.has(canon.id)) continue;
    seen.add(canon.id);
    out.push(canon);
  }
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

const LIBRARY_GRID_PAGE_SIZE = 30;
let libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
let librarySearchDebounceTimer = null;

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
      const clr = $("#librarySearchClearBtn");
      if (clr) clr.hidden = !librarySearchQuery.trim();
      if (typeof window !== "undefined") {
        if (librarySearchDebounceTimer !== null) clearTimeout(librarySearchDebounceTimer);
        librarySearchDebounceTimer = setTimeout(() => {
          librarySearchDebounceTimer = null;
          renderLibraryTab({ gridOnly: true });
        }, 120);
      } else {
        renderLibraryTab({ gridOnly: true });
      }
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (librarySearchDebounceTimer !== null) {
        clearTimeout(librarySearchDebounceTimer);
        librarySearchDebounceTimer = null;
      }
      libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
      setLibrarySearchQuery("");
      renderLibraryTab({ gridOnly: true });
      const searchEl = $("#librarySearchInput");
      if (searchEl) searchEl.focus();
      announceStatus("تم مسح البحث في محفوظاتي");
    };
  }
}

function renderPickerRowCheckState(btn, isSaved, title, colName) {
  if (!btn) return;
  btn.setAttribute("aria-checked", String(isSaved));
  btn.classList.toggle("is-selected", isSaved);
  btn.setAttribute(
    "aria-label",
    isSaved
      ? `إزالة «${title}» من «${colName}»`
      : `إضافة «${title}» إلى «${colName}»`
  );
  const checkWrap = btn.querySelector ? btn.querySelector(".lib-picker-item-check") : null;
  if (checkWrap) {
    checkWrap.innerHTML = ic(isSaved ? "check_circle-fill" : "radio_button_unchecked", "s20");
  }
}

function renderCollectionDeedPickerList() {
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

  const savedSet = new Set((Array.isArray(targetCol.items) ? targetCol.items : []).map(id => Number(id)));
  if (selectedPill) {
    selectedPill.textContent = `في المجموعة: ${savedSet.size}`;
  }
  if (clearBtn) {
    clearBtn.hidden = !activePickerState.query.trim();
  }

  if (!state.dataLoaded) {
    renderDataPending(listEl);
    if (footerEl) footerEl.hidden = true;
    return;
  }

  const catalog = getPickerCatalogItems();
  const tokens = getSearchTokens(activePickerState.query);
  let filtered = tokens.length
    ? catalog.filter(it => matchesAllTokens(getItemSearchHaystack(it), tokens))
    : catalog.slice();

  if (tokens.length) {
    filtered.sort((a, b) => {
      const aTitle = getLibrarySearchFields(a).titleNorm;
      const bTitle = getLibrarySearchFields(b).titleNorm;
      return titleMatchRank(bTitle, tokens) - titleMatchRank(aTitle, tokens);
    });
  }

  listEl.innerHTML = "";
  if (!filtered.length) {
    listEl.innerHTML = `<p class="lib-picker-empty" role="status">لا توجد أعمال مطابقة للبحث «${escapeHtml(activePickerState.query.trim())}».</p>`;
    if (footerEl) footerEl.hidden = true;
    return;
  }

  const limit = Math.max(DEED_PICKER_PAGE_SIZE, Number(activePickerState.limit) || DEED_PICKER_PAGE_SIZE);
  const shown = filtered.slice(0, limit);
  const frag = document.createDocumentFragment();

  shown.forEach(it => {
    const itemId = Number(it.id);
    const isSaved = savedSet.has(itemId);
    const typeName = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "";
    const shelfName = getCanonicalShelf(it);
    const metaText = typeName && shelfName && typeName !== shelfName
      ? `${typeName} • ${shelfName}`
      : (typeName || shelfName || "مفاتيح الجنان");

    const row = document.createElement("button");
    row.type = "button";
    row.className = "lib-picker-item sl" + (isSaved ? " is-selected" : "");
    row.setAttribute("role", "checkbox");
    row.setAttribute("aria-checked", String(isSaved));
    row.dataset.itemId = String(itemId);
    const displayTitle = normalizeUiDigits(it.title || "");
    row.setAttribute(
      "aria-label",
      isSaved
        ? `إزالة «${displayTitle}» من «${targetCol.name}»`
        : `إضافة «${displayTitle}» إلى «${targetCol.name}»`
    );
    row.innerHTML = `
      <span class="lib-picker-item-check" aria-hidden="true">${ic(isSaved ? "check_circle-fill" : "radio_button_unchecked", "s20")}</span>
      <span class="lib-picker-item-body">
        <span class="lib-picker-item-title">${escapeHtml(displayTitle)}</span>
        <span class="lib-picker-item-meta">${escapeHtml(normalizeUiDigits(metaText))}</span>
      </span>
    `;
    row.onclick = () => {
      const res = toggleItemInCollection(targetCol.id, itemId, { deferLibraryRender: true });
      if (!res.ok) return;
      const latestCol = resolvePickerTargetCollection({ id: targetCol.id }) || targetCol;
      renderPickerRowCheckState(row, res.saved, it.title || "", latestCol.name);
      if (selectedPill) {
        const latestCount = Array.isArray(latestCol.items) ? latestCol.items.length : 0;
        selectedPill.textContent = `في المجموعة: ${latestCount}`;
      }
      syncLibraryTotalCountInPlace();
      const msg = res.saved
        ? `تمت إضافة «${it.title}» إلى «${latestCol.name}»`
        : `تمت إزالة «${it.title}» من «${latestCol.name}»`;
      announceStatus(msg);
    };
    frag.appendChild(row);
  });

  listEl.appendChild(frag);

  if (footerEl) {
    footerEl.hidden = false;
  }
  if (countEl) {
    countEl.textContent = `عرض ${shown.length} من ${formatArCount(filtered.length, { one: "عمل واحد", two: "عملين", few: "أعمال", many: "عملاً", other: "عمل" })}`;
  }
  if (moreBtn) {
    const remaining = filtered.length - shown.length;
    moreBtn.hidden = remaining <= 0;
    if (remaining > 0) {
      moreBtn.textContent = `عرض المزيد (${formatArCount(remaining, { one: "متبقٍ واحد", two: "متبقيان", few: "متبقية", many: "متبقياً", other: "متبقٍ" })})`;
    }
  }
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
  const savedSet = new Set((Array.isArray(targetCol.items) ? targetCol.items : []).map(id => Number(id)));
  const selectedPill = $("#libPickerSelectedCount");
  if (selectedPill) {
    selectedPill.textContent = `في المجموعة: ${savedSet.size}`;
  }
  const rows = typeof listEl.querySelectorAll === "function"
    ? listEl.querySelectorAll(".lib-picker-item")
    : [];
  if (!rows.length && state.dataLoaded) {
    renderCollectionDeedPickerList();
    return;
  }
  rows.forEach(row => {
    const id = Number(row.dataset?.itemId);
    if (!Number.isInteger(id)) return;
    const it = getCatalogItemById(id);
    renderPickerRowCheckState(row, savedSet.has(id), it ? (it.title || "") : "", targetCol.name);
  });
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
    limit: DEED_PICKER_PAGE_SIZE
  };

  dlgTitle.textContent = `إضافة أعمال إلى «${targetCol.name}»`;
  dlgBody.innerHTML = `
    <div class="lib-picker-wrap">
      <div class="lib-search-wrap lib-picker-search-wrap" role="search" aria-label="البحث في جميع أعمال مفاتيح الجنان">
        <label class="sr-only" for="libPickerSearchInput">ابحث في جميع أعمال مفاتيح الجنان</label>
        <svg class="ms s18 lib-search-icon" aria-hidden="true"><use href="#ic-search"/></svg>
        <input type="search" id="libPickerSearchInput" class="lib-search-input" placeholder="ابحث في جميع الأعمال (مثال: دعاء كميل)..." autocomplete="off" dir="rtl" value="${escapeHtml(cleanInitial)}" aria-label="ابحث في جميع أعمال مفاتيح الجنان">
        <button type="button" class="icon-btn sl lib-search-clear" id="libPickerSearchClearBtn" aria-label="مسح البحث" title="مسح البحث" ${cleanInitial.trim() ? "" : "hidden"}>${ic("close", "s18")}</button>
      </div>
      <div class="lib-picker-meta">
        <span>اختر الأعمال لإضافتها أو إزالتها مباشرةً</span>
        <span class="lib-picker-selected-pill" id="libPickerSelectedCount">في المجموعة: ${Array.isArray(targetCol.items) ? targetCol.items.length : 0}</span>
      </div>
      <div class="lib-picker-list" id="libPickerList" role="group" aria-label="قائمة أعمال مفاتيح الجنان"></div>
      <div class="lib-picker-footer" id="libPickerFooter" hidden>
        <span class="lib-picker-count" id="libPickerCount"></span>
        <button type="button" class="btn tonal sl lib-picker-more-btn" id="libPickerMoreBtn">عرض المزيد</button>
      </div>
      <div class="lib-picker-actions">
        <button type="button" class="btn sl" id="libPickerDoneBtn">${ic("check", "s16")}<span>تم</span></button>
      </div>
    </div>
  `;

  const searchInput = $("#libPickerSearchInput");
  const clearBtn = $("#libPickerSearchClearBtn");
  const moreBtn = $("#libPickerMoreBtn");
  const doneBtn = $("#libPickerDoneBtn");

  if (searchInput) {
    searchInput.oninput = e => {
      if (!activePickerState) return;
      activePickerState.query = e && e.target ? String(e.target.value || "") : "";
      activePickerState.limit = DEED_PICKER_PAGE_SIZE;
      if (clearBtn) clearBtn.hidden = !activePickerState.query.trim();
      if (typeof window !== "undefined") {
        schedulePickerSearchRender();
      } else {
        renderCollectionDeedPickerList();
      }
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      if (!activePickerState) return;
      schedulePickerSearchRender.cancel();
      activePickerState.query = "";
      activePickerState.limit = DEED_PICKER_PAGE_SIZE;
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      renderCollectionDeedPickerList();
      announceStatus("تم مسح البحث في قائمة الأعمال");
    };
  }
  if (moreBtn) {
    moreBtn.onclick = () => {
      if (!activePickerState) return;
      activePickerState.limit = (Number(activePickerState.limit) || DEED_PICKER_PAGE_SIZE) + DEED_PICKER_PAGE_SIZE;
      renderCollectionDeedPickerList();
    };
  }
  const flushPickerOnClose = () => {
    schedulePickerSearchRender.cancel();
    activePickerState = null;
    if (state.dirtyTabs && state.dirtyTabs.library) {
      state.dirtyTabs.library = false;
      renderLibraryTab();
    }
  };
  if (doneBtn) {
    doneBtn.onclick = () => {
      closeModal();
    };
  }

  if (!state.dataLoaded) {
    loadCatalogInBackground({ index: true, schedule: false, buckets: false })
      .then(() => {
        if (activePickerState) renderCollectionDeedPickerList();
      })
      .catch(() => {});
  }

  renderCollectionDeedPickerList();
  showModal(triggerEl, { sheet: true, onClose: flushPickerOnClose });
  if (searchInput) searchInput.focus();
}

function syncLibraryTotalCountInPlace() {
  const totalCountEl = $("#libraryTotalCount");
  if (!totalCountEl) return;
  const cols = Array.isArray(state.collections) ? state.collections : [];
  let activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all" && !cols.some(c => c.id === activeId)) {
    activeId = "all";
  }
  const selectedCol = activeId === "all" ? null : cols.find(c => c.id === activeId) || null;
  let activeIds;
  if (selectedCol) {
    activeIds = Array.isArray(selectedCol.items) ? selectedCol.items : [];
  } else {
    activeIds = [];
    const seen = new Set();
    for (let i = 0; i < cols.length; i++) {
      const colItems = Array.isArray(cols[i]?.items) ? cols[i].items : [];
      for (let j = 0; j < colItems.length; j++) {
        const id = colItems[j];
        const key = String(id);
        if (!seen.has(key)) {
          seen.add(key);
          activeIds.push(id);
        }
      }
    }
  }
  if (!state.dataLoaded) {
    totalCountEl.textContent = String(activeIds.length);
    return;
  }
  const items = [];
  const seenCanon = new Set();
  for (let i = 0; i < activeIds.length; i++) {
    const resolved = getCatalogItemById(activeIds[i]);
    if (!resolved || seenCanon.has(resolved.id)) continue;
    seenCanon.add(resolved.id);
    items.push(resolved);
  }
  const trimmedQuery = librarySearchQuery.trim();
  const count = trimmedQuery ? filterLibraryItems(items, trimmedQuery).length : items.length;
  totalCountEl.textContent = String(count);
}

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  const raw = (state.dataById instanceof Map && state.dataById.get(num))
    || state.data.find(it => it && Number(it.id) === num)
    || null;
  return raw ? resolveCanonicalItem(raw) : null;
}

function openCollectionNameModal({ mode = "create", col = null, triggerEl = null } = {}) {
  const isRename = mode === "rename";
  if (isRename && (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID)) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = isRename ? "إعادة تسمية المجموعة" : "إنشاء مجموعة جديدة";
  const formId = isRename ? "libRenameColForm" : "libCreateColForm";
  const labelText = isRename ? "الاسم الجديد للمجموعة" : "اسم المجموعة";
  const inputExtra = isRename
    ? `value="${escapeHtml(col.name)}"`
    : 'placeholder="مثال: أدعية ليلة الجمعة"';
  const submitIcon = isRename ? "check" : "add";
  const submitLabel = isRename ? "حفظ الاسم" : "إنشاء";
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="${formId}" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">${labelText}</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" ${inputExtra} required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="lib-col-dlg-error" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic(submitIcon, "s16")}<span>${submitLabel}</span></button>
      </div>
    </form>
  `;
  const form = $(`#${formId}`);
  const input = $("#libColNameInput");
  const errBox = $("#libColFormError");
  const cancelBtn = $("#libColCancelBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (input) {
    input.oninput = () => {
      if (errBox && !errBox.hidden) {
        errBox.hidden = true;
        errBox.textContent = "";
      }
    };
  }
  if (form) {
    form.onsubmit = e => {
      e.preventDefault();
      const val = input ? input.value : "";
      const res = isRename ? renameCollection(col.id, val) : createCollection(val);
      if (!res.ok) {
        const errMsg = res.reason === "duplicate"
          ? "يوجد مجموعة بهذا الاسم بالفعل"
          : "أدخل اسماً للمجموعة";
        if (errBox) {
          errBox.textContent = errMsg;
          errBox.hidden = false;
        }
        announceStatus(errMsg);
        if (input) input.focus();
        return;
      }
      if (!isRename) {
        state.activeLibraryCollectionId = res.collection.id;
        setLibrarySearchQuery("");
      }
      closeModal();
      renderLibraryTab();
      const okMsg = isRename
        ? `تمت إعادة تسمية المجموعة إلى «${res.collection.name}»`
        : `تم إنشاء مجموعة «${res.collection.name}»`;
      toast(okMsg);
      announceStatus(okMsg);
    };
  }
  showModal(triggerEl);
  if (input) {
    input.focus();
    if (isRename) input.select();
  }
}

function openCreateCollectionModal(triggerEl = null) {
  openCollectionNameModal({ mode: "create", triggerEl });
}

function openRenameCollectionModal(col, triggerEl = null) {
  openCollectionNameModal({ mode: "rename", col, triggerEl });
}

function openDeleteCollectionModal(col, triggerEl = null) {
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "حذف المجموعة";
  dlgBody.innerHTML = `
    <div class="lib-col-dlg-form">
      <p class="lib-col-dlg-confirm">هل تريد حذف مجموعة «<strong>${escapeHtml(col.name)}</strong>»؟</p>
      <p class="lib-col-dlg-hint">سيتم حذف هذه المجموعة فقط، وتبقى الأعمال المحفوظة في المفضلة أو في المجموعات الأخرى دون تغيير.</p>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="libColDeleteConfirmBtn">${ic("delete", "s16")}<span>حذف المجموعة</span></button>
      </div>
    </div>
  `;
  const cancelBtn = $("#libColCancelBtn");
  const confirmBtn = $("#libColDeleteConfirmBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (confirmBtn) {
    confirmBtn.onclick = () => {
      const colName = col.name;
      const res = deleteCollection(col.id);
      closeModal();
      if (res.ok) {
        renderLibraryTab();
        const okMsg = `تم حذف مجموعة «${colName}»`;
        toast(okMsg);
        announceStatus(okMsg);
      }
    };
  }
  showModal(triggerEl);
}

function removeLibraryItemWithUndo(it, selectedCol) {
  if (!it) return;
  const itemId = Number(it.id);
  if (selectedCol) {
    const colId = selectedCol.id;
    const colName = selectedCol.name;
    const res = toggleItemInCollection(colId, itemId);
    if (!res.ok) return;
    const msg = `تمت إزالة «${it.title}» من «${colName}»`;
    announceStatus(msg);
    toast(msg, {
      variant: "info",
      actionLabel: "تراجع",
      onAction: () => {
        const targetCol = (state.collections || []).find(c => c.id === colId);
        if (targetCol && !targetCol.items.includes(itemId)) {
          toggleItemInCollection(colId, itemId);
          const restoredMsg = `تمت استعادة «${it.title}» إلى «${targetCol.name}»`;
          toast(restoredMsg);
          announceStatus(restoredMsg);
        }
      }
    });
    return;
  }

  const prevColIds = getItemCollectionIds(itemId);
  if (!prevColIds.length) return;
  const remRes = setItemMembershipInCollections(prevColIds, itemId, false);
  if (!remRes.changed) return;
  const msg = `تمت إزالة «${it.title}» من المحفوظات`;
  announceStatus(msg);
  toast(msg, {
    variant: "info",
    actionLabel: "تراجع",
    onAction: () => {
      const undoRes = setItemMembershipInCollections(prevColIds, itemId, true);
      if (undoRes.changed) {
        const restoredMsg = `تمت استعادة «${it.title}»`;
        toast(restoredMsg);
        announceStatus(restoredMsg);
      }
    }
  });
}

let collectionBarResizeBound = false;

function updateCollectionBarOverflow(colBar) {
  if (!colBar || !colBar.classList) return;
  const scrollW = Number(colBar.scrollWidth) || 0;
  const clientW = Number(colBar.clientWidth) || 0;
  const maxScroll = Math.max(0, scrollW - clientW);
  const offset = Math.abs(Number(colBar.scrollLeft) || 0);
  const hasStart = maxScroll > 2 && offset > 2;
  const hasEnd = maxScroll > 2 && (maxScroll - offset) > 2;
  colBar.classList.toggle("is-overflow-start", hasStart);
  colBar.classList.toggle("is-overflow-end", hasEnd);
}

function bindCollectionBarOverflow(colBar) {
  if (!colBar) return;
  if (colBar.dataset && colBar.dataset.overflowBound !== "1") {
    colBar.dataset.overflowBound = "1";
    if (typeof colBar.addEventListener === "function") {
      colBar.addEventListener("scroll", () => updateCollectionBarOverflow(colBar), { passive: true });
    }
  }
  if (!collectionBarResizeBound && typeof window !== "undefined" && typeof window.addEventListener === "function") {
    collectionBarResizeBound = true;
    window.addEventListener("resize", () => {
      const bar = $("#libraryCollectionBar");
      if (bar) updateCollectionBarOverflow(bar);
    }, { passive: true });
  }
}

function renderLibraryTab(options = {}) {
  const gridOnly = Boolean(options && options.gridOnly);
  const grid = $("#libraryCollectionGrid");
  const totalCountEl = $("#libraryTotalCount");
  const colBar = $("#libraryCollectionBar");
  const colManage = $("#libraryCollectionManage");
  const quickAddBtn = $("#libraryQuickAddBtn");
  const newColBtn = $("#libraryNewColBtn");
  const searchInput = $("#librarySearchInput");
  const searchClearBtn = $("#librarySearchClearBtn");
  if (!grid) return;

  if (!gridOnly) {
    libraryRenderedLimit = LIBRARY_GRID_PAGE_SIZE;
  }

  bindLibrarySearchControls();

  const cols = Array.isArray(state.collections) ? state.collections : [];
  let activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all" && !cols.some(c => c.id === activeId)) {
    activeId = "all";
    state.activeLibraryCollectionId = "all";
  }
  const selectedCol = activeId === "all" ? null : cols.find(c => c.id === activeId) || null;
  const pickerTargetCol = resolvePickerTargetCollection(selectedCol);

  if (quickAddBtn) {
    const targetName = pickerTargetCol ? pickerTargetCol.name : "المفضلة";
    quickAddBtn.setAttribute("aria-label", `إضافة أعمال إلى ${targetName}`);
    quickAddBtn.onclick = () => openCollectionDeedPickerModal(pickerTargetCol, quickAddBtn);
  }
  if (newColBtn) {
    newColBtn.onclick = () => openCreateCollectionModal(newColBtn);
  }

  if (searchInput && document.activeElement !== searchInput && searchInput.value !== librarySearchQuery) {
    searchInput.value = librarySearchQuery;
  }
  if (searchClearBtn) {
    searchClearBtn.hidden = !librarySearchQuery.trim();
  }

  const countIdsForDisplay = rawIds => {
    if (!Array.isArray(rawIds) || !rawIds.length) return [];
    if (!state.dataLoaded) return rawIds;
    return rawIds.filter(id => Boolean(getCatalogItemById(id)));
  };

  const allUniqueIds = [];
  const seenAll = new Set();
  for (let i = 0; i < cols.length; i++) {
    const colItems = Array.isArray(cols[i]?.items) ? cols[i].items : [];
    for (let j = 0; j < colItems.length; j++) {
      const id = colItems[j];
      const key = String(id);
      if (!seenAll.has(key)) {
        seenAll.add(key);
        allUniqueIds.push(id);
      }
    }
  }
  const allValidIds = countIdsForDisplay(allUniqueIds);

  if (!gridOnly && colBar) {
    colBar.innerHTML = "";
    const barFrag = document.createDocumentFragment();
    let activeChip = null;

    const allChip = document.createElement("button");
    allChip.type = "button";
    allChip.className = "chip sl" + (activeId === "all" ? " active" : "");
    allChip.dataset.colId = "all";
    allChip.setAttribute("aria-pressed", String(activeId === "all"));
    allChip.innerHTML = `<span>الكل</span><span class="lib-col-chip-count">${allValidIds.length}</span>`;
    allChip.onclick = () => {
      if (state.activeLibraryCollectionId === "all") return;
      state.activeLibraryCollectionId = "all";
      renderLibraryTab();
      announceStatus(`عرض كل المحفوظات (${allValidIds.length})`);
    };
    if (activeId === "all") activeChip = allChip;
    barFrag.appendChild(allChip);

    cols.forEach(col => {
      const colCount = countIdsForDisplay(col.items).length;
      const isSelected = activeId === col.id;
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip sl" + (isSelected ? " active" : "");
      chip.dataset.colId = col.id;
      chip.setAttribute("aria-pressed", String(isSelected));
      chip.innerHTML = `<span>${escapeHtml(col.name)}</span><span class="lib-col-chip-count">${colCount}</span>`;
      chip.onclick = () => {
        if (state.activeLibraryCollectionId === col.id) return;
        state.activeLibraryCollectionId = col.id;
        renderLibraryTab();
        announceStatus(`عرض مجموعة ${col.name} (${colCount})`);
      };
      if (isSelected) activeChip = chip;
      barFrag.appendChild(chip);
    });

    colBar.appendChild(barFrag);
    bindCollectionBarOverflow(colBar);
    if (activeChip && typeof activeChip.scrollIntoView === "function") {
      activeChip.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    updateCollectionBarOverflow(colBar);
  }

  if (!gridOnly && colManage) {
    const isCustomSelected = Boolean(selectedCol && !selectedCol.isDefault && selectedCol.id !== DEFAULT_COLLECTION_ID);
    if (isCustomSelected) {
      colManage.hidden = false;
      colManage.innerHTML = `
        <span class="lib-col-manage-name">${escapeHtml(selectedCol.name)}</span>
        <div class="lib-col-manage-actions">
          <button type="button" class="btn lib-btn-sm sl" id="libraryAddDeedsBtn" aria-label="إضافة أعمال إلى مجموعة ${escapeHtml(selectedCol.name)}">${ic("add", "s16")}<span>إضافة أعمال</span></button>
          <button type="button" class="btn tonal lib-btn-sm sl" id="libraryRenameColBtn" aria-label="إعادة تسمية مجموعة ${escapeHtml(selectedCol.name)}">${ic("edit", "s16")}<span>إعادة تسمية</span></button>
          <button type="button" class="btn lib-btn-sm btn-danger sl" id="libraryDeleteColBtn" aria-label="حذف مجموعة ${escapeHtml(selectedCol.name)}">${ic("delete", "s16")}<span>حذف</span></button>
        </div>
      `;
      const addDeedsBtn = $("#libraryAddDeedsBtn");
      const renameBtn = $("#libraryRenameColBtn");
      const deleteBtn = $("#libraryDeleteColBtn");
      if (addDeedsBtn) addDeedsBtn.onclick = () => openCollectionDeedPickerModal(selectedCol, addDeedsBtn);
      if (renameBtn) renameBtn.onclick = () => openRenameCollectionModal(selectedCol, renameBtn);
      if (deleteBtn) deleteBtn.onclick = () => openDeleteCollectionModal(selectedCol, deleteBtn);
    } else {
      colManage.hidden = true;
      colManage.innerHTML = "";
    }
  }

  const activeIds = selectedCol ? (Array.isArray(selectedCol.items) ? selectedCol.items : []) : allUniqueIds;
  if (totalCountEl) totalCountEl.textContent = String(countIdsForDisplay(activeIds).length);

  if (activeIds.length > 0 && !state.dataLoaded) {
    loadCatalogInBackground({ index: true, schedule: false, buckets: false });
    renderDataPending(grid);
    return;
  }

  const items = [];
  if (activeIds.length > 0) {
    const seenCanonicalIds = new Set();
    for (let i = 0; i < activeIds.length; i++) {
      const resolved = getCatalogItemById(activeIds[i]);
      if (!resolved || seenCanonicalIds.has(resolved.id)) continue;
      seenCanonicalIds.add(resolved.id);
      items.push(resolved);
    }
  }
  const trimmedQuery = librarySearchQuery.trim();
  const filteredItems = trimmedQuery ? filterLibraryItems(items, trimmedQuery) : items;
  if (totalCountEl) totalCountEl.textContent = String(trimmedQuery ? filteredItems.length : items.length);

  if (!items.length) {
    if (selectedCol) {
      grid.innerHTML = "";
      const showAllBtnHtml = allValidIds.length > 0
        ? `<button type="button" class="btn outlined sl" id="libraryEmptyShowAllBtn">عرض كل المحفوظات</button>`
        : "";
      grid.innerHTML = `
        <div class="fav-empty" role="status">
          ${ic("collections_bookmark", "s20")}
          <p>لا توجد أعمال محفوظة في مجموعة «${escapeHtml(selectedCol.name)}» بعد. أضف أعمالاً مباشرةً من القائمة أو تصفح دليل الأعمال.</p>
          <div class="fav-empty-actions">
            <button type="button" class="btn sl" id="libraryEmptyAddDeedsBtn">${ic("add", "s16")}<span>إضافة أعمال</span></button>
            <a class="btn outlined sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            ${showAllBtnHtml}
          </div>
        </div>
      `;
      const emptyAddBtn = $("#libraryEmptyAddDeedsBtn");
      if (emptyAddBtn) {
        emptyAddBtn.onclick = () => openCollectionDeedPickerModal(selectedCol, emptyAddBtn);
      }
      const showAllBtn = $("#libraryEmptyShowAllBtn");
      if (showAllBtn) {
        showAllBtn.onclick = () => {
          state.activeLibraryCollectionId = "all";
          renderLibraryTab();
          announceStatus("عرض كل المحفوظات");
        };
      }
    } else {
      const staticEmpty = typeof grid.querySelector === "function"
        ? grid.querySelector('.fav-empty[data-static-shell="1"]')
        : null;
      if (!staticEmpty) {
        grid.innerHTML = `
          <div class="fav-empty" role="status">
            ${ic("collections_bookmark", "s20")}
            <p>لا توجد أعمال محفوظة بعد. أضف أعمالك المفضلة مباشرةً أو أنشئ مجموعة لتنظيم أعمالك.</p>
            <div class="fav-empty-actions">
              <button type="button" class="btn sl" id="libraryEmptyAddDeedsBtn">${ic("add", "s16")}<span>إضافة أعمال</span></button>
              <button type="button" class="btn outlined sl" id="libraryEmptyNewColBtn">${ic("add", "s16")}<span>إنشاء مجموعة</span></button>
              <a class="btn outlined sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            </div>
          </div>
        `;
      } else if (staticEmpty.dataset) {
        delete staticEmpty.dataset.staticShell;
      }
      const emptyAddBtn = $("#libraryEmptyAddDeedsBtn");
      if (emptyAddBtn) {
        emptyAddBtn.onclick = () => openCollectionDeedPickerModal(pickerTargetCol, emptyAddBtn);
      }
      const emptyNewBtn = $("#libraryEmptyNewColBtn");
      if (emptyNewBtn) {
        emptyNewBtn.onclick = () => openCreateCollectionModal(emptyNewBtn);
      }
    }
    refreshOpenDeedPicker();
    return;
  }
  grid.innerHTML = "";

  if (trimmedQuery && !filteredItems.length) {
    const scopeLabel = selectedCol ? `مجموعة «${escapeHtml(selectedCol.name)}»` : "المحفوظات";
    grid.innerHTML = `
      <div class="fav-empty" id="librarySearchNoMatches" role="status">
        ${ic("search", "s20")}
        <p>لا توجد أعمال مطابقة للبحث «${escapeHtml(trimmedQuery)}» في ${scopeLabel}.</p>
        <div class="fav-empty-actions">
          <button type="button" class="btn outlined sl" id="librarySearchResetBtn">${ic("close", "s16")}<span>مسح البحث</span></button>
          <button type="button" class="btn sl" id="librarySearchPickerBtn">${ic("add", "s16")}<span>إضافة أعمال من الدليل</span></button>
        </div>
      </div>
    `;
    const resetBtn = $("#librarySearchResetBtn");
    if (resetBtn) {
      resetBtn.onclick = () => {
        setLibrarySearchQuery("");
        renderLibraryTab();
        const searchEl = $("#librarySearchInput");
        if (searchEl) searchEl.focus();
        announceStatus("تم مسح البحث في محفوظاتي");
      };
    }
    const pickerBtn = $("#librarySearchPickerBtn");
    if (pickerBtn) {
      pickerBtn.onclick = () => openCollectionDeedPickerModal(pickerTargetCol, pickerBtn, trimmedQuery);
    }
    refreshOpenDeedPicker();
    return;
  }

  const groups = new Map();
  for (let i = 0; i < filteredItems.length; i++) {
    const it = filteredItems[i];
    const typeName = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "أعمال أخرى";
    if (!groups.has(typeName)) groups.set(typeName, []);
    groups.get(typeName).push(it);
  }

  const sortedGroups = Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ar"));
  const frag = document.createDocumentFragment();
  let remainingBudget = Math.max(LIBRARY_GRID_PAGE_SIZE, libraryRenderedLimit);
  let renderedCount = 0;
  sortedGroups.forEach(([typeName, groupItems]) => {
    if (remainingBudget <= 0) return;
    const slice = groupItems.length <= remainingBudget ? groupItems : groupItems.slice(0, remainingBudget);
    remainingBudget -= slice.length;
    renderedCount += slice.length;

    const groupEl = document.createElement("div");
    groupEl.className = "lib-type-group";

    const headEl = document.createElement("div");
    headEl.className = "lib-type-group-head";
    headEl.innerHTML = `<h3 class="lib-type-group-title">${escapeHtml(typeName)}</h3><span class="lib-type-group-count">${groupItems.length}</span>`;
    groupEl.appendChild(headEl);

    const groupGrid = document.createElement("div");
    groupGrid.className = "two-col-grid";
    slice.forEach(it => {
      const removeLabel = selectedCol
        ? `إزالة «${it.title}» من «${selectedCol.name}»`
        : `إزالة «${it.title}» من المحفوظات`;
      groupGrid.appendChild(createLibCard(it, false, true, null, false, {
        removeLabel,
        onRemove: () => removeLibraryItemWithUndo(it, selectedCol)
      }));
    });
    groupEl.appendChild(groupGrid);

    frag.appendChild(groupEl);
  });
  if (renderedCount < filteredItems.length) {
    const remaining = filteredItems.length - renderedCount;
    const moreWrap = document.createElement("div");
    moreWrap.className = "lib-picker-footer";
    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.id = "libraryLoadMoreBtn";
    moreBtn.className = "btn tonal lib-picker-more-btn sl";
    moreBtn.textContent = `عرض المزيد (${remaining})`;
    moreBtn.onclick = () => {
      libraryRenderedLimit += LIBRARY_GRID_PAGE_SIZE;
      renderLibraryTab({ gridOnly: true });
    };
    moreWrap.appendChild(moreBtn);
    frag.appendChild(moreWrap);
  }
  grid.appendChild(frag);
  refreshOpenDeedPicker();
}

export {
  DEED_PICKER_PAGE_SIZE,
  renderLibraryTab,
  openCollectionDeedPickerModal,
  setLibrarySearchQuery,
  getLibrarySearchQuery,
  filterLibraryItems
};

Object.assign(coreHooks, {
  renderLibraryTab
});

if (typeof document !== "undefined") {
  bootPage({
    pageId: "library",
    catalogNeeds: { index: false, schedule: false, buckets: false },
    onRender() {
      renderLibraryTab();
      state.renderedTabs.library = true;
      state.dirtyTabs.library = false;
    }
  });
}
