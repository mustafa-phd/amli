// Page entry module: My Library & Custom Collections (library.html).
import {
  $,
  coreHooks,
  DEFAULT_COLLECTION_ID,
  state,
  ic,
  announceStatus
} from "../state.js";
import {
  bootPage,
  toast,
  escapeHtml,
  showModal,
  closeModal,
  resetSharedModalState,
  renderDataPending,
  createLibCard,
  createCollection,
  renameCollection,
  deleteCollection,
  toggleItemInCollection,
  getItemCollectionIds
} from "../core-app.js";

function getCatalogItemById(id) {
  const num = Number(id);
  if (!Number.isInteger(num) || !Array.isArray(state.data)) return null;
  if (state.dataById instanceof Map && state.dataById.has(num)) return state.dataById.get(num);
  return state.data.find(it => it && Number(it.id) === num) || null;
}

function openCreateCollectionModal(triggerEl = null) {
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "إنشاء مجموعة جديدة";
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="libCreateColForm" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">اسم المجموعة</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" placeholder="مثال: أدعية ليلة الجمعة" required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="lib-col-dlg-error" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic("add", "s16")}<span>إنشاء</span></button>
      </div>
    </form>
  `;
  const form = $("#libCreateColForm");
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
      const res = createCollection(input ? input.value : "");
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
      state.activeLibraryCollectionId = res.collection.id;
      closeModal();
      renderLibraryTab();
      const okMsg = `تم إنشاء مجموعة «${res.collection.name}»`;
      toast(okMsg);
      announceStatus(okMsg);
    };
  }
  showModal(triggerEl);
  if (input) input.focus();
}

function openRenameCollectionModal(col, triggerEl = null) {
  if (!col || col.isDefault || col.id === DEFAULT_COLLECTION_ID) return;
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  dlgTitle.textContent = "إعادة تسمية المجموعة";
  dlgBody.innerHTML = `
    <form class="lib-col-dlg-form" id="libRenameColForm" novalidate>
      <label class="lib-col-dlg-label" for="libColNameInput">الاسم الجديد للمجموعة</label>
      <input class="col-new-input" id="libColNameInput" type="text" maxlength="40" autocomplete="off" value="${escapeHtml(col.name)}" required>
      <p class="lib-col-dlg-hint">الحد الأقصى 40 حرفاً.</p>
      <div class="lib-col-dlg-error" id="libColFormError" role="alert" hidden></div>
      <div class="lib-col-dlg-actions">
        <button type="button" class="btn outlined sl" id="libColCancelBtn">إلغاء</button>
        <button type="submit" class="btn sl" id="libColSubmitBtn">${ic("check", "s16")}<span>حفظ الاسم</span></button>
      </div>
    </form>
  `;
  const form = $("#libRenameColForm");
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
      const res = renameCollection(col.id, input ? input.value : "");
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
      closeModal();
      renderLibraryTab();
      const okMsg = `تمت إعادة تسمية المجموعة إلى «${res.collection.name}»`;
      toast(okMsg);
      announceStatus(okMsg);
    };
  }
  showModal(triggerEl);
  if (input) {
    input.focus();
    input.select();
  }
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
  prevColIds.forEach(cid => {
    const targetCol = (state.collections || []).find(c => c.id === cid);
    if (targetCol && targetCol.items.includes(itemId)) {
      toggleItemInCollection(cid, itemId);
    }
  });
  const msg = `تمت إزالة «${it.title}» من المحفوظات`;
  announceStatus(msg);
  toast(msg, {
    variant: "info",
    actionLabel: "تراجع",
    onAction: () => {
      let restored = false;
      prevColIds.forEach(cid => {
        const targetCol = (state.collections || []).find(c => c.id === cid);
        if (targetCol && !targetCol.items.includes(itemId)) {
          toggleItemInCollection(cid, itemId);
          restored = true;
        }
      });
      if (restored) {
        const restoredMsg = `تمت استعادة «${it.title}»`;
        toast(restoredMsg);
        announceStatus(restoredMsg);
      }
    }
  });
}

function renderLibraryTab() {
  const grid = $("#libraryCollectionGrid");
  const totalCountEl = $("#libraryTotalCount");
  const colBar = $("#libraryCollectionBar");
  const colManage = $("#libraryCollectionManage");
  if (!grid) return;

  const cols = Array.isArray(state.collections) ? state.collections : [];
  let activeId = state.activeLibraryCollectionId || "all";
  if (activeId !== "all" && !cols.some(c => c.id === activeId)) {
    activeId = "all";
    state.activeLibraryCollectionId = "all";
  }
  const selectedCol = activeId === "all" ? null : cols.find(c => c.id === activeId) || null;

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

  if (colBar) {
    colBar.innerHTML = "";
    const barFrag = document.createDocumentFragment();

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
      barFrag.appendChild(chip);
    });

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.id = "libraryNewColBtn";
    addBtn.className = "chip lib-col-add-btn sl";
    addBtn.innerHTML = `${ic("add", "s16")}<span>مجموعة جديدة</span>`;
    addBtn.onclick = () => openCreateCollectionModal(addBtn);
    barFrag.appendChild(addBtn);

    colBar.appendChild(barFrag);
  }

  if (colManage) {
    const isCustomSelected = Boolean(selectedCol && !selectedCol.isDefault && selectedCol.id !== DEFAULT_COLLECTION_ID);
    if (isCustomSelected) {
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
      if (renameBtn) renameBtn.onclick = () => openRenameCollectionModal(selectedCol, renameBtn);
      if (deleteBtn) deleteBtn.onclick = () => openDeleteCollectionModal(selectedCol, deleteBtn);
    } else {
      colManage.hidden = true;
      colManage.innerHTML = "";
    }
  }

  const activeIds = selectedCol ? (Array.isArray(selectedCol.items) ? selectedCol.items : []) : allUniqueIds;
  if (totalCountEl) totalCountEl.textContent = String(countIdsForDisplay(activeIds).length);

  if (!state.dataLoaded) {
    renderDataPending(grid);
    return;
  }

  const items = activeIds.map(id => getCatalogItemById(id)).filter(Boolean);
  if (totalCountEl) totalCountEl.textContent = String(items.length);

  grid.innerHTML = "";
  if (!items.length) {
    if (selectedCol) {
      const showAllBtnHtml = allValidIds.length > 0
        ? `<button type="button" class="btn outlined sl" id="libraryEmptyShowAllBtn">عرض كل المحفوظات</button>`
        : "";
      grid.innerHTML = `
        <div class="fav-empty" role="status">
          ${ic("collections_bookmark", "s20")}
          <p>لا توجد أعمال محفوظة في مجموعة «${escapeHtml(selectedCol.name)}» بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى هذه المجموعة.</p>
          <div class="fav-empty-actions">
            <a class="btn sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            ${showAllBtnHtml}
          </div>
        </div>
      `;
      const showAllBtn = $("#libraryEmptyShowAllBtn");
      if (showAllBtn) {
        showAllBtn.onclick = () => {
          state.activeLibraryCollectionId = "all";
          renderLibraryTab();
          announceStatus("عرض كل المحفوظات");
        };
      }
    } else {
      grid.innerHTML = `
        <div class="fav-empty" role="status">
          ${ic("collections_bookmark", "s20")}
          <p>لا توجد أعمال محفوظة بعد. افتح أي عمل واضغط على أيقونة الحفظ لإضافته إلى محفوظاتي، أو أنشئ مجموعة لتنظيم أعمالك.</p>
          <div class="fav-empty-actions">
            <a class="btn sl" href="calendar.html">${ic("search", "s16")}<span>تصفح الأعمال</span></a>
            <button type="button" class="btn outlined sl" id="libraryEmptyNewColBtn">${ic("add", "s16")}<span>إنشاء مجموعة</span></button>
          </div>
        </div>
      `;
      const emptyNewBtn = $("#libraryEmptyNewColBtn");
      if (emptyNewBtn) {
        emptyNewBtn.onclick = () => openCreateCollectionModal(emptyNewBtn);
      }
    }
    return;
  }

  const groups = new Map();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const typeName = typeof it.type === "string" && it.type.trim() ? it.type.trim() : "أعمال أخرى";
    if (!groups.has(typeName)) groups.set(typeName, []);
    groups.get(typeName).push(it);
  }

  const sortedGroups = Array.from(groups.entries()).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ar"));
  const frag = document.createDocumentFragment();
  sortedGroups.forEach(([typeName, groupItems]) => {
    const groupEl = document.createElement("div");
    groupEl.className = "lib-type-group";

    const headEl = document.createElement("div");
    headEl.className = "lib-type-group-head";
    headEl.innerHTML = `<h3 class="lib-type-group-title">${escapeHtml(typeName)}</h3><span class="lib-type-group-count">${groupItems.length}</span>`;
    groupEl.appendChild(headEl);

    const groupGrid = document.createElement("div");
    groupGrid.className = "two-col-grid";
    groupItems.forEach(it => {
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
  grid.appendChild(frag);
}

Object.assign(coreHooks, {
  renderLibraryTab
});

bootPage({
  pageId: "library",
  onRender() {
    renderLibraryTab();
    state.renderedTabs.library = true;
    state.dirtyTabs.library = false;
  }
});
