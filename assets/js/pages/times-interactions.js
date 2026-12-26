// Lazy interaction-only module for Prayer Times & Today's Worship Schedule (index.html).
// Loaded on demand via dynamic import("./times-interactions.js") from assets/js/pages/times.js.
import * as StateMod from "../state.js";
import { $, el, coreHooks, lazyHooks, TIMER_FILTERS_STORAGE_KEY, writeLocalStorageJson, notifyBackupDataChanged, autoEnableAlertsForOptionalOptions, state, hasResolvedLocation, ic, announceStatus, formatArCount, normalizeUiDigits, cancelRaf, clearTimer, SHELF_FILTER_KEY } from "../state.js";
import { $$, buildEmptyStateNode } from "../ui-helpers.js";
import {
  toast,
  fmtTime,
  fmtTimeWithSeconds,
  getHijriDateKey,
  getIslamicDayKey,
  showModal,
  resetSharedModalState,
  closeDlgSourcePopover,
  shouldIncludeWuduForStation,
  getAccordionItems,
  loadDeedModalModule,
  ensureOverlaysCss,
  ensureDeedSharedCss,
  openLocationModal,
  autoDetectLocationByIpIfUnset,
  syncLocationUI,
  getItemProgress,
  normArSearch,
  debounce,
  getActiveTimeZone
} from "../core-app.js";
import WorshipSchedule, { worshipCache, getStationTotalSteps } from "../worship-engine.js";

const DEED_SEARCH_DEBOUNCE_MS = 80;
export const TIMER_FILTER_DEFS = [
  { key: "obligatory", label: "صلوات الفريضة", lockedAlways: true },
  { key: "fastObligatory", label: "الصيام الواجب", lockedAlways: true },
  { key: "nightPrayer", label: "صلاة الليل", lockedAlways: false },
  { key: "nawafil", label: "نوافل", lockedAlways: false },
  { key: "taqibat", label: "تعقيبات", lockedAlways: false },
  { key: "adhkar", label: "أذكار وأدعية", lockedAlways: false },
  { key: "fastRecommended", label: "الصيام المستحب", lockedAlways: false }
];
function saveTimerFilters(filters) {
  writeLocalStorageJson(TIMER_FILTERS_STORAGE_KEY, {
    nightPrayer: Boolean(filters.nightPrayer),
    nawafil: Boolean(filters.nawafil),
    taqibat: Boolean(filters.taqibat),
    adhkar: Boolean(filters.adhkar),
    fastObligatory: Boolean(filters.fastObligatory),
    fastRecommended: Boolean(filters.fastRecommended),
    nightPrayerBeforeNawafil: Boolean(filters.nightPrayerBeforeNawafil)
  });
  notifyBackupDataChanged();
}
const SHELF_TOOLBAR_MIN_DEEDS = 6;

export { buildEmptyStateNode };

let pendingAlertReschedule = null;

function cancelPendingAlertReschedule() {
  if (!pendingAlertReschedule) return;
  cancelRaf(pendingAlertReschedule.rafId);
  pendingAlertReschedule.timerId = clearTimer(pendingAlertReschedule.timerId);
  pendingAlertReschedule = null;
}

export function rescheduleAlertsIfChanged(changedAlert, getCoreStations) {
  if (!changedAlert) return;
  cancelPendingAlertReschedule();

  const run = () => {
    pendingAlertReschedule = null;
    const now = new Date();
    const coreStations = typeof getCoreStations === "function" ? getCoreStations() : [];
    if (coreStations.length && typeof coreHooks.scheduleNextStationAlert === "function") {
      coreHooks.scheduleNextStationAlert(now, coreStations);
    }
    if (typeof coreHooks.triggerBackgroundAlertSync === "function") {
      coreHooks.triggerBackgroundAlertSync({ now, force: true });
    }
  };

  const handle = { rafId: null, timerId: null };
  pendingAlertReschedule = handle;

  if (typeof requestAnimationFrame === "function" && (typeof document === "undefined" || !document.hidden)) {
    handle.rafId = requestAnimationFrame(() => {
      if (pendingAlertReschedule !== handle) return;
      handle.rafId = null;
      handle.timerId = setTimeout(() => {
        if (pendingAlertReschedule !== handle) return;
        run();
      }, 0);
    });
  } else {
    handle.timerId = setTimeout(() => {
      if (pendingAlertReschedule !== handle) return;
      run();
    }, 0);
  }
}

export function syncAnytimeShelfToolbar(shelf, anytimeDeeds, ctx = {}) {
  if (!shelf || !shelf._refs || shelf._refs.panel.hidden) return;
  const refs = shelf._refs;
  const { worshipRenderState, getDrawerFilterState, syncAnytimeShelf } = ctx;
  const shelfFilter = getDrawerFilterState(SHELF_FILTER_KEY);
  const latestDeeds = Array.isArray(worshipRenderState.lastAnytimeDeeds) && worshipRenderState.lastAnytimeDeeds.length
    ? worshipRenderState.lastAnytimeDeeds
    : anytimeDeeds;
  const stillShow = !shelf.classList.contains("is-loading") && Array.isArray(latestDeeds) && latestDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  refs.toolbar = syncDeedFilterToolbar(refs.panel, refs.grid, stillShow, shelfFilter, {
    toolbar: refs.toolbar,
    extraClass: "anytime-shelf-toolbar",
    placeholder: "بحث في اليوم...",
    ariaLabel: "البحث في أعمال ومناسبات اليوم",
    resetOnHide: true,
    onChange: opts => syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || latestDeeds, { isLoadingShell: false, announce: Boolean(opts?.announce) })
  });
}

export function buildShelfEmptyNode(shelf, anytimeDeeds, { isLoadingShell = false, shelfQuery = "", shelfRemainingOnly = false, shelfFilter } = {}, ctx = {}) {
  const refs = shelf._refs;
  const { transitionContainerSafely, syncAnytimeShelf } = ctx;
  return buildEmptyStateNode({
    tag: "div",
    className: "shelf-empty",
    message: shelfQuery ? "لا توجد أعمال مطابقة للبحث." : "أتممت جميع أعمال ومناسبات اليوم.",
    actionLabel: (shelfQuery || shelfRemainingOnly) ? "إظهار الكل" : "",
    actionClassName: "btn tonal sl btn-sm w-drawer-reset-btn",
    onAction: (shelfQuery || shelfRemainingOnly) ? (e => {
      if (e) e.stopPropagation();
      transitionContainerSafely(
        refs.grid,
        () => {
          shelfFilter.query = "";
          shelfFilter.remainingOnly = false;
          syncAnytimeShelf(shelf, anytimeDeeds, { isLoadingShell });
        },
        {
          fallbackTargets: [
            () => refs.panel && ($(".anytime-shelf-toolbar .w-drawer-search-input", refs.panel) || $(".w-drawer-search-input", refs.panel)),
            () => refs.panel && ($(".anytime-shelf-toolbar .w-drawer-filter-chip", refs.panel) || $(".w-drawer-filter-chip", refs.panel)),
            refs.toggleBtn
          ],
          statusMessage: "تم إظهار جميع أعمال ومناسبات اليوم"
        }
      );
    }) : null
  });
}

// ---------------------------------------------------------------------------
// Group 1: Drawer list, icon templates, search haystacks, and shared toolbar
// ---------------------------------------------------------------------------
const deedDrawerMetaCache = new WeakMap();
const drawerSearchHayCache = new WeakMap();
const shelfSearchHayCache = new WeakMap();

let searchHelpersMod = null;
let searchHelpersModPromise = null;
export function loadSearchHelpersModule() {
  if (searchHelpersMod) return Promise.resolve(searchHelpersMod);
  if (!searchHelpersModPromise) {
    searchHelpersModPromise = import("../search-helpers.js")
      .then(mod => {
        searchHelpersMod = mod;
        return mod;
      })
      .catch(err => {
        searchHelpersModPromise = null;
        throw err;
      });
  }
  return searchHelpersModPromise;
}

let drawerDoneIconTpl = null;
let drawerChevIconTpl = null;

function parseIconTemplate(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

function cloneDrawerDoneIcon() {
  if (!drawerDoneIconTpl) {
    drawerDoneIconTpl = parseIconTemplate(ic("check_circle-fill", "s16 w-drawer-item-done-ic"));
  }
  return drawerDoneIconTpl.cloneNode(true);
}

function cloneDrawerChevIcon() {
  if (!drawerChevIconTpl) {
    drawerChevIconTpl = parseIconTemplate(ic("chevron_left", "s18 w-drawer-item-chev"));
  }
  return drawerChevIconTpl.cloneNode(true);
}

function formatDeedDrawerMeta(deed, { includeKind = true } = {}) {
  if (!deed || typeof deed !== "object") return "";
  let tz = "";
  let timeMs = null;
  let endMs = null;
  if (includeKind) {
    tz = getActiveTimeZone();
    timeMs = deed.time instanceof Date ? deed.time.getTime() : (deed.time ?? null);
    endMs = deed.endTime instanceof Date ? deed.endTime.getTime() : (deed.endTime ?? null);
    const cached = deedDrawerMetaCache.get(deed);
    if (cached && cached.tz === tz && cached.timeMs === timeMs && cached.endMs === endMs) {
      return cached.meta;
    }
  }
  const parts = [];
  if (includeKind && deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(normalizeUiDigits(label));
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  // أعمال ساعات النهار: يظهر وقت كل ساعة بجانب عملها
  const anchor = deed.scheduleAnchor || (deed.rawItem && deed.rawItem.schedule_anchor);
  if (anchor === "day_hour" && deed.time && deed.endTime) parts.push(`${fmtTime(deed.time)} – ${fmtTime(deed.endTime)}`);
  const meta = parts.join(" • ");
  if (includeKind) deedDrawerMetaCache.set(deed, { tz, timeMs, endMs, meta });
  return meta;
}

function getHomeDeedExtraSearchText(deed, surface, useSpecific) {
  if (!deed || typeof deed !== "object") return "";
  const parts = [];
  if (deed.name && (!deed.rawItem || deed.name !== deed.rawItem.title)) {
    parts.push(deed.name);
  }
  if (surface === "shelf") {
    if (!useSpecific) {
      const meta = WorshipSchedule.formatShelfDeedSearchMeta(deed);
      if (meta) parts.push(meta);
    } else {
      const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
      if (label) parts.push(normalizeUiDigits(label));
      const sectionLabel = WorshipSchedule.getDailyUntimedSectionLabel(deed);
      if (sectionLabel && sectionLabel.includes(" ")) parts.push(sectionLabel);
      if (deed.isOccasion === true) parts.push("مناسبة اليوم");
    }
  } else {
    const meta = formatDeedDrawerMeta(deed, { includeKind: !useSpecific });
    if (meta) parts.push(meta);
  }
  return parts.length ? normArSearch(parts.join(" ")) : "";
}

function getCachedDeedSearchHay(cache, deed, extra) {
  if (!deed || typeof deed !== "object") return "";
  const name = deed.name || "";
  const enriched = Boolean(searchHelpersMod);
  const cached = cache.get(deed);
  if (cached && cached.name === name && cached.extra === extra && cached.enriched === enriched) return cached.hay;
  let hay = normArSearch(`${name} ${extra}`);
  if (enriched && deed.rawItem && typeof deed.rawItem === "object") {
    const rawItem = deed.rawItem;
    const mainNorm = typeof rawItem.main === "string" && rawItem.main ? normArSearch(rawItem.main) : "";
    const safeMain = mainNorm && typeof searchHelpersMod.getSafeMainSearchText === "function"
      ? searchHelpersMod.getSafeMainSearchText(rawItem, mainNorm)
      : "";
    const shelf = typeof searchHelpersMod.getCanonicalShelf === "function"
      ? normArSearch(searchHelpersMod.getCanonicalShelf(rawItem) || "")
      : "";
    const temporal = typeof rawItem.temporal === "string" && rawItem.temporal ? normArSearch(rawItem.temporal) : "";
    const parts = [hay, safeMain, shelf, temporal].filter(Boolean);
    hay = parts.join(" ");
  }
  cache.set(deed, { name, extra, enriched, hay });
  return hay;
}

function getDrawerDeedSearchHay(deed) {
  return getCachedDeedSearchHay(drawerSearchHayCache, deed, deed && typeof deed === "object" ? formatDeedDrawerMeta(deed) : "");
}

export function getShelfDeedSearchHay(deed) {
  return getCachedDeedSearchHay(
    shelfSearchHayCache,
    deed,
    deed && typeof deed === "object" ? WorshipSchedule.formatShelfDeedSearchMeta(deed) : ""
  );
}

export function compileHomeDeedQuery(rawQuery, onReady = null) {
  const raw = typeof rawQuery === "string" ? rawQuery.trim() : "";
  const normQuery = raw ? normArSearch(raw) : "";
  if (!normQuery) return null;
  if (searchHelpersMod && typeof searchHelpersMod.getSearchQuerySpec === "function") {
    const spec = searchHelpersMod.getSearchQuerySpec(raw);
    return spec ? { rawQuery: raw, normQuery, spec, tokens: spec.tokens, pending: false } : null;
  }
  const tokens = normQuery.split(" ").filter(Boolean);
  if (!tokens.length) return null;
  loadSearchHelpersModule()
    .then(mod => {
      if (mod && typeof onReady === "function") onReady(mod);
    })
    .catch(() => {});
  return { rawQuery: raw, normQuery, spec: null, tokens, pending: true };
}

export function matchesHomeDeedQuery(deed, compiledQuery, surface = "drawer") {
  if (!compiledQuery) return true;
  if (!deed || typeof deed !== "object") return false;
  if (
    compiledQuery.spec &&
    searchHelpersMod &&
    typeof searchHelpersMod.matchesItemSearchQuery === "function" &&
    typeof searchHelpersMod.computeItemSearchFields === "function" &&
    deed.rawItem &&
    typeof deed.rawItem === "object"
  ) {
    const useSpecific = typeof searchHelpersMod.shouldUseSpecificGlobalHaystack === "function"
      ? searchHelpersMod.shouldUseSpecificGlobalHaystack(compiledQuery.spec)
      : false;
    const sf = searchHelpersMod.computeItemSearchFields(deed.rawItem);
    const extraGlobal = getHomeDeedExtraSearchText(deed, surface, useSpecific);
    return searchHelpersMod.matchesItemSearchQuery(sf, compiledQuery.spec, extraGlobal);
  }
  const hay = surface === "shelf"
    ? getShelfDeedSearchHay(deed)
    : getDrawerDeedSearchHay(deed);
  if (!hay) return false;
  if (compiledQuery.spec && searchHelpersMod && typeof searchHelpersMod.matchesExpandedQuery === "function") {
    return searchHelpersMod.matchesExpandedQuery(hay, compiledQuery.spec);
  }
  const tokens = compiledQuery.tokens;
  if (!Array.isArray(tokens) || !tokens.length) return true;
  for (let i = 0; i < tokens.length; i++) {
    if (!hay.includes(tokens[i])) return false;
  }
  return true;
}

export function syncDeedFilterToolbar(containerEl, beforeEl, show, filterState, {
  toolbar = null,
  extraClass = "",
  placeholder = "",
  ariaLabel = "",
  resetOnHide = false,
  onChange = null
} = {}) {
  if (!containerEl) return null;
  let bar = toolbar || containerEl.querySelector(".w-drawer-toolbar");
  if (!show) {
    if (bar) {
      bar._debouncedNotify?.cancel?.();
      bar.remove();
    }
    if (resetOnHide && filterState) {
      filterState.query = "";
      filterState.remainingOnly = false;
    }
    return null;
  }
  if (!bar) {
    bar = StateMod.createDeedFilterToolbarShell({ extraClass, placeholder, ariaLabel });
    containerEl.insertBefore(bar, beforeEl);
  }
  const searchInput = bar.querySelector(".w-drawer-search-input");
  const clearBtn = bar.querySelector(".w-drawer-clear-btn");
  const remChip = bar.querySelector(".w-drawer-filter-chip");
  bar._onChange = onChange;
  if (!bar._debouncedNotify) {
    bar._debouncedNotify = debounce(opts => {
      if (typeof bar._onChange === "function") bar._onChange(opts);
    }, DEED_SEARCH_DEBOUNCE_MS);
  }
  const notifyImmediate = opts => {
    bar._debouncedNotify?.cancel?.();
    if (typeof bar._onChange === "function") bar._onChange(opts);
  };
  let adoptedEarlyInput = false;
  if (!bar._hydrated && searchInput && searchInput.value && !filterState.query) {
    filterState.query = searchInput.value;
    adoptedEarlyInput = true;
  }
  bar._hydrated = true;
  if (searchInput && searchInput.value !== filterState.query) {
    searchInput.value = filterState.query;
  }
  if (clearBtn) clearBtn.hidden = !filterState.query;
  if (remChip) {
    remChip.hidden = false;
    const isRem = Boolean(filterState.remainingOnly);
    remChip.setAttribute("aria-pressed", String(isRem));
    remChip.classList.toggle("active", isRem);
  }
  if (searchInput) {
    searchInput.onfocus = () => {
      loadSearchHelpersModule().catch(() => {});
    };
    searchInput.oninput = e => {
      filterState.query = e.target.value || "";
      if (clearBtn) clearBtn.hidden = !filterState.query;
      loadSearchHelpersModule().catch(() => {});
      bar._debouncedNotify({ announce: true });
    };
  }
  if (clearBtn) {
    clearBtn.onclick = e => {
      if (e) e.stopPropagation();
      filterState.query = "";
      if (searchInput) {
        searchInput.value = "";
        searchInput.focus();
      }
      clearBtn.hidden = true;
      notifyImmediate({ announce: true });
    };
  }
  if (remChip) {
    remChip.onclick = e => {
      if (e) e.stopPropagation();
      filterState.remainingOnly = !filterState.remainingOnly;
      notifyImmediate({ announce: true });
    };
  }
  if (adoptedEarlyInput) {
    loadSearchHelpersModule().catch(() => {});
    bar._debouncedNotify({ announce: true });
  }
  return bar;
}

const DRAWER_INITIAL_BATCH_SIZE = 6;
const DRAWER_CHUNK_SIZE = 6;
const DRAWER_FRAME_BUDGET_MS = 6;

export function populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, {
  dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(),
  stationId = "",
  announce = false
} = {}, ctx = {}) {
  if (!listEl) return;
  const {
    getDrawerDeedId,
    getDrawerFilterState,
    transitionContainerSafely,
    reconcileChildOrder,
    openTimesDeed
  } = ctx;
  const srcDeeds = Array.isArray(attachedDeeds) ? attachedDeeds : [];
  const minuteBucket = Math.floor(Date.now() / 60000);
  let allDeeds;
  if (
    listEl._sortedCache &&
    listEl._sortedCache.src === srcDeeds &&
    listEl._sortedCache.minuteBucket === minuteBucket
  ) {
    allDeeds = listEl._sortedCache.sorted;
  } else {
    allDeeds = WorshipSchedule.sortDrawerDeeds(new Date(), srcDeeds);
    listEl._sortedCache = { src: srcDeeds, minuteBucket, sorted: allDeeds };
  }
  const filterState = getDrawerFilterState(stationId);
  const showToolbar = allDeeds.length >= 6 && panelEl;

  if (panelEl) {
    syncDeedFilterToolbar(panelEl, listEl, showToolbar, filterState, {
      placeholder: "بحث في الوقت...",
      ariaLabel: "البحث في أعمال مفاتيح",
      resetOnHide: false,
      onChange: opts => populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, stationId, announce: Boolean(opts?.announce) }, ctx)
    });
  }

  const rawQuery = showToolbar && filterState.query ? filterState.query : "";
  const compiledQuery = rawQuery ? compileHomeDeedQuery(rawQuery, () => {
    const stillOpen = !stationId || !ctx.worshipRenderState?.openDrawers || ctx.worshipRenderState.openDrawers.has(stationId);
    if (!stillOpen) return;
    if (panelEl && panelEl.hidden) return;
    if (listEl && listEl.isConnected === false) return;
    const curRaw = typeof filterState.query === "string" ? filterState.query.trim() : "";
    if (!curRaw || curRaw !== compiledQuery.rawQuery) return;
    populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, stationId }, ctx);
  }) : null;
  const normQuery = compiledQuery ? compiledQuery.normQuery : "";
  const remainingOnly = showToolbar && Boolean(filterState.remainingOnly);

  const visibleDeeds = allDeeds.filter(deed => {
    const deedId = getDrawerDeedId(deed);
    const done = deedId ? getItemProgress(dateKey, deedId).done : false;
    if (remainingOnly && done) return false;
    if (compiledQuery && !matchesHomeDeedQuery(deed, compiledQuery, "drawer")) return false;
    return true;
  });

  if (visibleDeeds.length === 0) {
    const emptyMode = normQuery ? "search" : (remainingOnly ? "rem" : "empty");
    const emptyMsg = normQuery
      ? "لا توجد أعمال مطابقة للبحث."
      : "أتممت جميع أعمال هذا الوقت.";
    const emptySig = `${dateKey}|${stationId}|empty|${emptyMode}`;
    if (listEl._renderSig === emptySig && !listEl._cancelBatch) {
      if (announce) announceStatus(emptyMsg);
      return;
    }
    StateMod.cancelNodeBatch?.(listEl);
    const emptyLi = buildEmptyStateNode({
      tag: "li",
      className: "w-drawer-empty",
      message: emptyMsg,
      actionLabel: (normQuery || remainingOnly) ? "إظهار الكل" : "",
      actionClassName: "btn tonal sl btn-sm w-drawer-reset-btn",
      onAction: (normQuery || remainingOnly) ? (e => {
        if (e) e.stopPropagation();
        transitionContainerSafely(
          listEl,
          () => {
            filterState.query = "";
            filterState.remainingOnly = false;
            populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, stationId }, ctx);
          },
          {
            fallbackTargets: [
              () => panelEl && $(".w-drawer-search-input", panelEl),
              () => panelEl && $(".w-drawer-filter-chip", panelEl),
              triggerBtn
            ],
            statusMessage: "تم إظهار جميع أعمال هذا الوقت"
          }
        );
      }) : null
    });
    reconcileChildOrder(listEl, [emptyLi]);
    listEl._renderSig = emptySig;
    if (announce) announceStatus(emptyMsg);
    return;
  }

  // بطاقات الصلوات (الواجبة والمستحبة): الأعمال في أقسام قبل الصلاة / أثناء الصلاة / بعد الصلاة / أعمال هذا الوقت
  const isPhaseStation = WorshipSchedule.isPrayerPhaseStation(stationId);
  let usePhases = isPhaseStation;
  if (isPhaseStation) {
    const phases = new Set(visibleDeeds.map(d => WorshipSchedule.getDeedPrayerPhase(d)));
    if (phases.size === 1 && phases.has("general")) {
      usePhases = false;
    } else {
      const phaseRank = { before: 0, during: 1, after: 2, general: 3 };
      visibleDeeds.sort((a, b) => (phaseRank[WorshipSchedule.getDeedPrayerPhase(a)] ?? 3) - (phaseRank[WorshipSchedule.getDeedPrayerPhase(b)] ?? 3));
    }
  }

  const sigParts = new Array(visibleDeeds.length);
  for (let i = 0; i < visibleDeeds.length; i++) {
    const dId = getDrawerDeedId(visibleDeeds[i]);
    const doneFlag = dId && getItemProgress(dateKey, dId).done ? 1 : 0;
    sigParts[i] = `${dId}:${doneFlag}`;
  }
  const matchSig = `${dateKey}|${stationId}|${usePhases ? 1 : 0}|${sigParts.join(",")}`;
  const announceMatches = () => {
    if (!announce) return;
    const countLabel = formatArCount(visibleDeeds.length, {
      one: "عمل واحد",
      two: "عملان",
      few: "أعمال",
      many: "عملاً",
      other: "عمل"
    });
    const statusMsg = normQuery
      ? `تم العثور على ${countLabel} مطابقة للبحث`
      : (remainingOnly ? `يُعرض ${countLabel} متبقٍ في هذا الوقت` : `يُعرض ${countLabel} في هذا الوقت`);
    announceStatus(statusMsg);
  };
  if (listEl._renderSig === matchSig && !listEl._cancelBatch) {
    announceMatches();
    return;
  }
  StateMod.cancelNodeBatch?.(listEl);
  announceMatches();

  listEl._renderSig = matchSig;
  StateMod.reconcileDeedRowList(listEl, visibleDeeds, {
    getExistingItemKey: child => (
      child.classList.contains("w-drawer-item-row") && child._refs && child._refs.itemId
        ? child._refs.itemId
        : ""
    ),
    getExistingHeaderKey: child => (
      child.classList.contains("w-drawer-group-title") && child.dataset.phase
        ? child.dataset.phase
        : ""
    ),
    buildSpecs: (items, { takeExistingHeader, takeExistingItem }) => {
      let lastPhase = null;
      const desiredSpecs = [];
      for (let i = 0; i < items.length; i++) {
        const deed = items[i];
        if (usePhases) {
          const phase = WorshipSchedule.getDeedPrayerPhase(deed);
          if (phase !== lastPhase) {
            lastPhase = phase;
            desiredSpecs.push({ type: "header", phase, existing: takeExistingHeader(phase) });
          }
        }
        const deedId = getDrawerDeedId(deed);
        desiredSpecs.push({ type: "deed", deed, deedId, existing: deedId ? takeExistingItem(deedId) : null });
      }
      return desiredSpecs;
    },
    renderHeader: spec => {
      if (spec.existing) return spec.existing;
      const phaseDef = WorshipSchedule.PRAYER_PHASES.find(p => p.key === spec.phase);
      return el("li", {
        class: "w-drawer-group-title",
        dataset: { phase: spec.phase },
        role: "presentation"
      }, phaseDef ? phaseDef.label : "");
    },
    renderItem: spec => {
      const { deed, deedId } = spec;
      const done = deedId ? getItemProgress(dateKey, deedId).done : false;
      const titleStr = deed.name || "";
      const metaStr = formatDeedDrawerMeta(deed);
      let row = spec.existing;
      if (row) {
        const r = row._refs;
        r.deed = deed;
        r.triggerBtn = triggerBtn;
        r.btn.classList.toggle("is-done", done);
        StateMod.syncDeedCompletionStatus(r.btn, done);
        if (r.titleEl.textContent !== titleStr) r.titleEl.textContent = titleStr;
        if (r.metaEl.textContent !== metaStr) r.metaEl.textContent = metaStr;
        if (done && !r.doneIcon) {
          r.doneIcon = cloneDrawerDoneIcon();
          r.btn.insertBefore(r.doneIcon, r.btn.firstChild);
        } else if (!done && r.doneIcon) {
          r.doneIcon.remove();
          r.doneIcon = null;
        }
      } else {
        const titleEl = el("span", { class: "w-drawer-item-title" }, titleStr);
        const metaEl = el("span", { class: "w-drawer-item-meta" }, metaStr);
        const body = el("span", { class: "w-drawer-item-body" }, titleEl, metaEl);
        const doneIcon = done ? cloneDrawerDoneIcon() : null;
        const btn = el("button", {
          type: "button",
          class: done ? "w-drawer-item sl is-done" : "w-drawer-item sl",
          dataset: { itemId: deedId }
        }, doneIcon, body, cloneDrawerChevIcon());
        StateMod.syncDeedCompletionStatus(btn, done);
        row = el("li", { class: "w-drawer-item-row" }, btn);
        row._refs = { itemId: deedId, btn, titleEl, metaEl, doneIcon, deed, triggerBtn };
        btn.onclick = e => {
          if (e) e.stopPropagation();
          const cur = row._refs;
          if (cur && cur.deed && cur.deed.rawItem) {
            openTimesDeed(cur.deed.rawItem, { triggerEl: cur.triggerBtn || btn });
          }
        };
      }
      return row;
    },
    initialCount: DRAWER_INITIAL_BATCH_SIZE,
    chunkSize: DRAWER_CHUNK_SIZE,
    frameBudgetMs: DRAWER_FRAME_BUDGET_MS,
    reconcile: reconcileChildOrder,
    cancelTarget: listEl,
    cancelProp: "_cancelBatch",
    onCancel: () => { listEl._renderSig = ""; }
  });
}

// ---------------------------------------------------------------------------
// Group 2: Timer filter bar, toggle handler, and optional alert disable
// ---------------------------------------------------------------------------
export function autoDisableAlertsForOptionalOptions(alertKeys) {
  return typeof StateMod.autoDisableAlertsForOptionalOptions === "function"
    ? StateMod.autoDisableAlertsForOptionalOptions(alertKeys)
    : false;
}

export function renderTimerFilterBar(ctx = {}) {
  const {
    worshipRenderState,
    getTimerFilterSig,
    syncWorshipToggleSummary
  } = ctx;
  const bar = $("#timerFilterBar");
  if (!bar) return;
  const f = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
  state.timerFilters = f;
  const filterBarSig = getTimerFilterSig(f);
  if (bar._chipRefs && worshipRenderState.filterBarSignature === filterBarSig) {
    syncWorshipToggleSummary();
    return;
  }

  if (!bar._chipRefs) {
    bar.innerHTML = "";
    const refs = {};
    TIMER_FILTER_DEFS.forEach(def => {
      const input = el("input", {
        type: "checkbox",
        id: `timerFilter_${def.key}`,
        "aria-label": def.label
      });
      input.onchange = () => {
        if (WorshipSchedule.isTimerFilterLocked(state.timerFilters, def.key)) {
          input.checked = true;
        }
        handleTimerFilterToggle(def.key, ctx);
      };
      const row = el("label", { class: "sw-row" },
        el("span", { class: "sw-label" }, def.label),
        el("span", { class: "sw" }, input, el("span", { class: "thumb" }))
      );
      bar.appendChild(row);
      refs[def.key] = { row, input, def };
    });
    bar._chipRefs = refs;
  }

  TIMER_FILTER_DEFS.forEach(def => {
    const entry = bar._chipRefs[def.key];
    if (!entry) return;
    const isEnabled = (def.key === "obligatory" || def.key === "fastObligatory") ? true : Boolean(f[def.key]);
    const isLocked = WorshipSchedule.isTimerFilterLocked(f, def.key);
    entry.input.checked = isEnabled;
    entry.input.disabled = false;
    entry.row.classList.toggle("is-active", isEnabled);
    entry.row.classList.toggle("is-locked", isLocked);
    entry.row.classList.toggle("is-disabled", isLocked);
    if (isLocked) {
      entry.input.setAttribute("aria-disabled", "true");
    } else {
      entry.input.removeAttribute("aria-disabled");
    }
  });
  worshipRenderState.filterBarSignature = filterBarSig;
  syncWorshipToggleSummary();
}

export function handleTimerFilterToggle(key, ctx = {}) {
  const {
    getCoreStations,
    updateHeroClock,
    renderWorshipSections,
    scheduleWorshipToggleRender
  } = ctx;
  const prev = state.timerFilters;
  const isLocked = WorshipSchedule.isTimerFilterLocked(prev, key);
  if (isLocked) {
    const msg = key === "obligatory"
      ? "صلوات الفريضة مفعّلة دائماً ولا يمكن تعطيلها"
      : key === "fastObligatory"
        ? "الصيام الواجب مفعّل دائماً ولا يمكن تعطيله"
        : "صلاة الليل مقفلة بالتفعيل أثناء تفعيل النوافل";
    toast(msg, "info");
    return;
  }
  const next = WorshipSchedule.toggleTimerFilterState(prev, key);
  state.timerFilters = next;
  saveTimerFilters(next);
  const enabledKeys = [];
  const disabledKeys = [];
  for (const [filterKey, alertKey] of [["nawafil", "extraStations"], ["nightPrayer", "nightPrayer"]]) {
    if (!prev[filterKey] && next[filterKey]) enabledKeys.push(alertKey);
    else if (prev[filterKey] && !next[filterKey]) disabledKeys.push(alertKey);
  }
  const enabledAlert = enabledKeys.length > 0 && autoEnableAlertsForOptionalOptions(enabledKeys);
  const disabledAlert = disabledKeys.length > 0 && autoDisableAlertsForOptionalOptions(disabledKeys);
  renderTimerFilterBar(ctx);
  if (state.activeModal?.isMonthlyTimetable && prev.nightPrayer !== next.nightPrayer) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
  const shouldReschedule = Boolean(enabledAlert || disabledAlert || key === "fastObligatory" || key === "fastRecommended");
  if (typeof scheduleWorshipToggleRender === "function") {
    scheduleWorshipToggleRender({
      fullRender: false,
      rescheduleAlerts: shouldReschedule
    });
  } else {
    const now = new Date();
    updateHeroClock(now, getCoreStations());
    renderWorshipSections(now, state.stations);
    rescheduleAlertsIfChanged(shouldReschedule, getCoreStations);
  }
}

// ---------------------------------------------------------------------------
// Group 3: Deep-link occasion & daily-deeds focus helpers
// ---------------------------------------------------------------------------
function scrollElementIntoViewSafe(el) {
  if (!el || typeof el.scrollIntoView !== "function") return;
  try {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch {
    try { el.scrollIntoView(); } catch {}
  }
}

function getUntimedShelfState(ctx = {}) {
  const { worshipRenderState } = ctx;
  const wrap = $("#dailyUntimedWrap");
  const shelf = wrap && wrap.querySelector(".anytime-shelf");
  const ready = Boolean(wrap && !wrap.hidden && shelf && shelf._refs && !shelf._refs.toggleBtn.disabled);
  const hasOccasionDeeds = Boolean(
    ready && Array.isArray(worshipRenderState.lastAnytimeDeeds) &&
    worshipRenderState.lastAnytimeDeeds.some(d => d && d.isOccasion === true)
  );
  return { wrap, shelf, ready, hasOccasionDeeds };
}

function expandUntimedShelf({ scroll = false } = {}, ctx = {}) {
  const { worshipRenderState, applyAnytimeShelfOpenState, syncAnytimeShelf } = ctx;
  const { wrap, shelf, ready } = getUntimedShelfState(ctx);
  if (!ready) return false;
  worshipRenderState.anytimeShelfOpen = true;
  applyAnytimeShelfOpenState(shelf, true);
  if (typeof syncAnytimeShelf === "function") {
    syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || [], { isLoadingShell: false });
  } else {
    syncAnytimeShelfToolbar(shelf, worshipRenderState.lastAnytimeDeeds || [], ctx);
  }
  if (scroll) scrollElementIntoViewSafe(wrap);
  return true;
}

export function findOccasionTimedStationWrap(phase) {
  const container = $("#worshipSections");
  if (!container) return null;
  const wraps = Array.from(container.querySelectorAll(".w-card-wrap[data-station-id]"));
  const candidates = [];
  for (let i = 0; i < wraps.length; i++) {
    const wrap = wraps[i];
    const sid = wrap.dataset.stationId || "";
    const meta = wrap._meta;
    const isStandaloneOcc = Boolean(meta && meta.st && meta.st.isStandaloneTimed && meta.st.isOccasion === true);
    const deeds = meta && Array.isArray(meta.attachedDeeds) ? meta.attachedDeeds : [];
    const hasDrawerOcc = deeds.some(d => d && d.isOccasion === true) && Boolean(wrap._refs && wrap._refs.drawerToggleBtn && !wrap._refs.drawerToggleBtn.disabled);
    if (!isStandaloneOcc && !hasDrawerOcc) continue;
    const grid = wrap.closest ? wrap.closest(".two-col-grid[data-section-mode]") : null;
    const sectionMode = grid?.dataset?.sectionMode || "";
    candidates.push({ wrap, sid, sectionMode, isStandaloneTimed: isStandaloneOcc && !hasDrawerOcc });
  }
  if (!candidates.length) return null;

  const scoreCandidate = c => {
    if (phase === "eve") {
      if (c.sid === "eve_deeds") return c.sectionMode === "active" ? 0 : 1;
      if (c.sid === "sahar") return c.sectionMode === "active" ? 2 : 3;
      if (c.sectionMode === "active") return 4;
      if (c.sectionMode === "upcoming") return 5;
      return 6;
    }
    // phase === "day" or unspecified
    const isEveOnly = c.sid === "eve_deeds" || c.sid === "sahar";
    if (!isEveOnly && c.sectionMode === "active") return 0;
    if (!isEveOnly && c.sectionMode === "upcoming") return 1;
    if (!isEveOnly) return 2;
    if (c.sectionMode === "active") return 3;
    return 4;
  };

  candidates.sort((a, b) => scoreCandidate(a) - scoreCandidate(b));
  return candidates[0];
}

export function openAndScrollStationDrawer(candidate, ctx = {}) {
  const { worshipRenderState } = ctx;
  if (!candidate || !candidate.wrap) return false;
  const { wrap, sid, isStandaloneTimed } = candidate;
  if (isStandaloneTimed) {
    scrollElementIntoViewSafe(wrap);
    return true;
  }
  const refs = wrap._refs;
  if (!refs || !refs.drawerToggleBtn || refs.drawerToggleBtn.disabled) return false;
  worshipRenderState.openDrawers.add(sid);
  wrap.classList.add("drawer-open");
  refs.drawerToggleBtn.setAttribute("aria-expanded", "true");
  if (refs.drawerPanel) refs.drawerPanel.hidden = false;
  if (wrap._meta && refs.drawerPanel && refs.drawerList) {
    populateDrawerList(refs.drawerPanel, refs.drawerList, wrap._meta.attachedDeeds, refs.drawerToggleBtn, {
      dateKey: wrap._meta.dateKey,
      stationId: sid
    }, ctx);
  }
  scrollElementIntoViewSafe(wrap);
  return true;
}

export function focusDailyDeedsShelfIfReady(ctx = {}) {
  const { worshipBootState, getPendingOccasionFocus, setPendingOccasionFocus } = ctx;
  const pending = getPendingOccasionFocus();
  if (!pending) return false;
  if (worshipBootState.barrierActive) return false;

  const { mode, occasionPhase } = pending;
  const phase = occasionPhase === "eve" || occasionPhase === "day" ? occasionPhase : "";
  const untimed = getUntimedShelfState(ctx);
  const timedCandidate = findOccasionTimedStationWrap(phase);

  if (mode === "occasion") {
    if (phase === "eve") {
      if (timedCandidate && openAndScrollStationDrawer(timedCandidate, ctx)) {
        setPendingOccasionFocus(null);
        return true;
      }
      if (state.dataLoaded) {
        if (untimed.hasOccasionDeeds && expandUntimedShelf({ scroll: true }, ctx)) {
          setPendingOccasionFocus(null);
          return true;
        }
        setPendingOccasionFocus(null);
      }
      return false;
    }

    // phase === "day" (or occasion without explicit phase)
    if (timedCandidate && openAndScrollStationDrawer(timedCandidate, ctx)) {
      if (untimed.hasOccasionDeeds) {
        expandUntimedShelf({ scroll: false }, ctx);
      }
      setPendingOccasionFocus(null);
      return true;
    }
    if (untimed.ready && (untimed.hasOccasionDeeds || state.dataLoaded)) {
      expandUntimedShelf({ scroll: true }, ctx);
      setPendingOccasionFocus(null);
      return true;
    }
    if (state.dataLoaded) {
      setPendingOccasionFocus(null);
    }
    return false;
  }

  // Legacy mode === "daily-deeds"
  if (untimed.ready) {
    expandUntimedShelf({ scroll: true }, ctx);
    setPendingOccasionFocus(null);
    return true;
  }
  if (state.dataLoaded && timedCandidate && openAndScrollStationDrawer(timedCandidate, ctx)) {
    setPendingOccasionFocus(null);
    return true;
  }
  if (state.dataLoaded) {
    setPendingOccasionFocus(null);
  }
  return false;
}

// ---------------------------------------------------------------------------
// Group 4: Station modal, ritual guides, empty-location recovery card, and progress refresh
// ---------------------------------------------------------------------------
export function buildPrayerSteps2Rak(qiraah1, qiraah2, hasQunut = true, seated = false) {
  const startPosture = seated ? "الجلوس متجهاً للقبلة" : "الوقوف تجاه القبلة";
  const ruku1 = seated ? "الانحناء للركوع جالساً" : "الركوع";
  const rise1 = seated ? "الاعتدال جالساً" : "الاعتدال واقفاً";
  const nextRak = seated ? "الجلوس للركعة الثانية" : "القيام للركعة الثانية";
  const ruku2 = seated ? "الانحناء للركوع جالساً والاعتدال" : "الركوع والاعتدال";
  return [
    {
      title: "الركعة الأولى",
      text: `${startPosture}، تكبيرة الإحرام «الله أكبر»، ثم قراءة سورة الفاتحة، ثم ${qiraah1}، ثم ${ruku1} (سبحان ربي العظيم وبحمده)، ثم ${rise1}، ثم السجدة الأولى (سبحان ربي الأعلى وبحمده)، ثم الجلوس بين السجدتين، ثم السجدة الثانية، ثم ${nextRak}.`
    },
    {
      title: "الركعة الثانية والتشهد والتسليم",
      text: `قراءة سورة الفاتحة، ثم ${qiraah2}، ${hasQunut ? "ثم رفع اليدين للقنوت والدعاء قبل الركوع، " : ""}ثم ${ruku2}، ثم السجدة الأولى فالجلوس فالسجدة الثانية، ثم الجلوس لقراءة التشهد («أشهد أن لا إله إلا الله...») ثم التسليم («السلام عليك أيها النبي... السلام علينا... السلام عليكم ورحمة الله وبركاته»).`
    }
  ];
}

function buildPrayerSteps4Rak(loudFirstTwo) {
  const mode = loudFirstTwo ? "جهراً" : "إخفاتاً";
  return [
    {
      title: "الركعة الأولى",
      text: `الوقوف تجاه القبلة، تكبيرة الإحرام، ثم قراءة الفاتحة وسورة كاملة ${mode}، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام.`
    },
    {
      title: "الركعة الثانية والتشهد الأوسط",
      text: `قراءة الفاتحة وسورة كاملة ${mode}، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأوسط (من دون تسليم)، ثم القيام للركعة الثالثة.`
    },
    {
      title: "الركعة الثالثة",
      text: "قراءة الفاتحة أو التسبيحات الأربع ثلاث مرات إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام للركعة الرابعة."
    },
    {
      title: "الركعة الرابعة والختام",
      text: "قراءة الفاتحة أو التسبيحات الأربع ثلاث مرات إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأخير والتسليم."
    }
  ];
}

export const CORE_STATION_GUIDES = Object.freeze({
  nafila_fajr: {
    desc: "ركعتان مستحبتان تُصلّيان بين أذان الفجر وصلاة الصبح تقرباً إلى الله وتمهيداً لفريضة الفجر.",
    steps: [
      { title: "النهوض والنية", text: "الوضوء الكامل واستقبال القبلة بنية أداء نافلة الفجر ركعتين قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true),
      { title: "الختام", text: "التعقيب بالاستغفار والتهيؤ لصلاة الصبح." }
    ]
  },
  subh: {
    desc: "أولى الصلوات الخمس المفروضة؛ ركعتان جهريتان تُستفتح بهما الصحيفة اليومية بالخشوع والتعقيب.",
    steps: [
      { title: "النهوض والأذان والإقامة", text: "الوقوف بخشوع وأداء الأذان والإقامة، ثم نية أداء فريضة صلاة الصبح ركعتين قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("سورة كاملة جهراً (كالقدر)", "سورة كاملة جهراً (كالتوحيد)", true),
      { title: "التعقيب والختام", text: "تسبيح السيدة الزهراء عليها السلام، وسجدة الشكر، وقراءة تعقيب صلاة الصبح." }
    ]
  },
  morning_deeds: {
    desc: "الأدعية والأذكار الصباحية المأثورة التي يبدأ وقتها بطلوع الفجر الصادق وتمتد حتى ما بعد طلوع الشمس.",
    steps: [
      { title: "الاستقبال والنية", text: "استقبال الصباح بعد طلوع الفجر بالسكينة والذكر، واستحضار نية الإتيان بأعمال الصباح المأثورة قربةً إلى الله تعالى." },
      { title: "أعمال الصباح المأثورة", text: "المواظبة على أدعية الصباح وما بين الطلوعين وسجدة الشكر وأدعية طلوع الشمس." }
    ]
  },
  shuruq: {
    desc: "ركعتان مستحبتان بعد ارتفاع الشمس تُؤدّيان شكراً لله وطلباً للبركة والتوفيق في السعي.",
    steps: [
      { title: "النية", text: "تجديد الوضوء واستقبال القبلة بنية صلاة الشروق ركعتين قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("سورة الشمس أو الأعلى", "سورة الضحى أو التوحيد", true),
      { title: "الختام", text: "سجدة الشكر والدعاء بالبركة في اليوم." }
    ]
  },
  nafila_dhuhr: {
    desc: "ثماني ركعات نافلة (مثنى مثنى) تُصلّى بعد زوال الشمس وقبل فريضة الظهر تهيئةً للقلب وجبراً لنقص الفريضة.",
    steps: [
      { title: "النية", text: "تجديد الوضوء بعد زوال الشمس ونية أداء نافلة الظهر (أربع صلوات كل صلاة ركعتان) قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("سورة قصيرة", "سورة التوحيد", true),
      { title: "تكرار الصلوات", text: "تُكرر هذه الركعتان 4 مرات لإتمام 8 ركعات، ثم الاستغفار والتهيؤ لفريضة الظهر." }
    ]
  },
  dhuhr: {
    desc: "الفريضة الثانية في اليوم (أربع ركعات إخفاتاً) عند زوال الشمس، تتوسط نهار المؤمن بالسكينة والذكر.",
    steps: [
      { title: "الأذان والإقامة والنية", text: "الوضوء وإقامة الأذان والإقامة، ثم نية أداء فريضة صلاة الظهر 4 ركعات قربةً إلى الله تعالى." },
      ...buildPrayerSteps4Rak(false),
      { title: "التعقيب والختام", text: "تسبيح السيدة الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة الظهر." }
    ]
  },
  nafila_asr: {
    desc: "ثماني ركعات نافلة (مثنى مثنى) تُؤدّى بعد الزوال وقبل فريضة العصر للاستزادة من القرب والاستغفار.",
    steps: [
      { title: "النية", text: "الحفاظ على الوضوء واستقبال القبلة بعد الزوال وقبل صلاة العصر بنية نافلة العصر (4 صلوات × ركعتين)." },
      ...buildPrayerSteps2Rak("سورة قصيرة", "سورة التوحيد", true),
      { title: "الختام", text: "تُتم 8 ركعات (ركعتين ركعتين)، ثم الاستغفار 70 مرة والاستعداد لفريضة العصر." }
    ]
  },
  asr: {
    desc: "الفريضة الثالثة في اليوم (أربع ركعات إخفاتاً)، ختام صلوات النهار ومحط أنظار الملائكة.",
    steps: [
      { title: "الأذان والإقامة والنية", text: "القيام بخشوع مع الطهارة والأذان والإقامة، ونية أداء فريضة صلاة العصر 4 ركعات قربةً إلى الله تعالى." },
      ...buildPrayerSteps4Rak(false),
      { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة العصر." }
    ]
  },
  ghuroob: {
    desc: "أذكار وأدعية مسائية مأثورة عند اصفرار الشمس وقبيل الغروب للتحصين وختام النهار بالذكر.",
    steps: [
      { title: "الجلوس باستقبال القبلة", text: "الجلوس عند اصفرار الشمس وقرب الغروب على طهارة." },
      { title: "الأداء", text: "قراءة دعاء الغروب المأثور والاستغفار والصلاة على محمد وآل محمد." }
    ]
  },
  eve_deeds: {
    desc: "الأدعية والأعمال الليلية المأثورة التي يبدأ وقتها بدخول الليلة عند غروب الشمس وتمتد حتى طلوع الفجر.",
    steps: [
      { title: "الاستقبال والنية", text: "استقبال الليلة بعد غروب الشمس بالسكينة والذكر، واستحضار نية الإتيان بأعمال هذه الليلة قربةً إلى الله تعالى." },
      { title: "أعمال الليلة المأثورة", text: "المواظبة على الأدعية والزيارات والصلوات المأثورة الخاصة بهذه الليلة من غروب الشمس حتى طلوع الفجر." }
    ]
  },
  maghrib: {
    desc: "أولى صلوات الليل المفروضة (ثلاث ركعات)، تُستقبل بها الليلة بالشكر والثناء على الله.",
    steps: [
      { title: "الأذان والإقامة والنية", text: "الوضوء الكامل والأذان والإقامة، ثم نية أداء فريضة صلاة المغرب 3 ركعات قربةً إلى الله تعالى." },
      { title: "الركعة الأولى", text: "تكبيرة الإحرام، ثم قراءة الفاتحة وسورة كاملة جهراً، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام." },
      { title: "الركعة الثانية والتشهد الأوسط", text: "قراءة الفاتحة وسورة كاملة جهراً، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأوسط (من دون تسليم)، ثم القيام للركعة الثالثة." },
      { title: "الركعة الثالثة والختام", text: "قراءة الفاتحة أو التسبيحات الأربع إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأخير والتسليم." },
      { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة المغرب." }
    ]
  },
  nafila_maghrib: {
    desc: "أربع ركعات نافلة (ركعتان ثم ركعتان) تُصلّى بعد فريضة المغرب وتُعدّ من آكد النوافل اليومية.",
    steps: [
      { title: "النية", text: "القيام بعد تعقيب المغرب بنية نافلة المغرب (ركعتين + ركعتين) قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true),
      { title: "الختام", text: "تُصلى ركعتان أخريان بنفس الترتيب، ثم الدعاء بالقبول." }
    ]
  },
  ghufayla: {
    desc: "ركعتان مستحبتان بين المغرب والعشاء بآيات وأدعية مخصوصة لطلب الحاجات ومغفرة الذنوب.",
    steps: [
      { title: "النية", text: "الوقوف بين المغرب والعشاء بنية صلاة الغفيلة ركعتين قربةً إلى الله تعالى." },
      { title: "الركعة الأولى", text: "تكبيرة الإحرام، الفاتحة، ثم آية «وذا النون إذ ذهب مغاضباً...»، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام." },
      { title: "الركعة الثانية والقنوت", text: "الفاتحة، ثم آية «وعنده مفاتح الغيب...»، ثم القنوت بدعاء «اللهم إني أسألك بمفاتح الغيب...» وطلب الحاجة، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم." }
    ]
  },
  isha: {
    desc: "الفريضة الخامسة والأخيرة في اليوم (أربع ركعات)، يُختم بها يوم المسلم بالطاعة والاستقرار.",
    steps: [
      { title: "الأذان والإقامة والنية", text: "الوضوء وأداء الأذان والإقامة، ثم نية أداء فريضة صلاة العشاء 4 ركعات قربةً إلى الله تعالى." },
      ...buildPrayerSteps4Rak(true),
      { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة العشاء." }
    ]
  },
  watira: {
    desc: "ركعتان مستحبتان من جلوس بعد صلاة العشاء تعوضان نقص النوافل وتُختم بهما صلوات أول الليل.",
    steps: [
      { title: "الجلوس والنية", text: "الجلوس متجهاً للقبلة بعد تعقيب العشاء بنية صلاة الوتيرة ركعتين من جلوس قربةً إلى الله تعالى." },
      ...buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true, true),
      { title: "الختام", text: "الاستغفار والدعاء قبل النوم." }
    ]
  },
  layl: {
    desc: "إحدى عشرة ركعة في جوف الليل (8 نافلة الليل + 2 الشفع + 1 الوتر)، من أعظم القربات ومناجاة الأسحار.",
    steps: [
      { title: "النهوض والنية", text: "الاستيقاظ في الثلث الأخير من الليل، والسواك والوضوء، ونية أداء نافلة الليل (8 ركعات) ثم الشفع (ركعتان) ثم الوتر (ركعة واحدة)." },
      { title: "نافلة الليل (8 ركعات)", text: "تُصلى 8 ركعات مثنى مثنى (4 صلوات كل صلاة ركعتان: الفاتحة وسورة، ركوع، سجدتين، ثم في الثانية القنوت فالركوع فالسجدتين فالتشهد والتسليم)." },
      { title: "ركعتا الشفع", text: "ركعتان بنية الشفع: في الأولى الفاتحة والناس، وفي الثانية الفاتحة والفلق، ثم الركوع والسجدتان والتشهد والتسليم (من دون قنوت)." },
      { title: "ركعة الوتر والختام", text: "ركعة واحدة: الفاتحة والتوحيد 3 مرات والمعوذتان، ثم القنوت بالاستغفار 70 مرة والدعاء لـ 40 مؤمناً وقول «العفو» 300 مرة، ثم الركوع والاعتدال والسجدتان والتشهد والتسليم، ثم تسبيح الزهراء عليها السلام." }
    ]
  },
  sahar: {
    desc: "أوقات الاستغفار والمناجاة الخالصة في السحر قبيل الفجر، وهي من أرجى ساعات استجابة الدعاء.",
    steps: [
      { title: "الاستعداد", text: "البقاء على طهارة بعد صلاة الليل أو الاستيقاظ قبل الفجر." },
      { title: "الأداء", text: "الاستغفار في الأسحار، وقراءة دعاء السحر أو المناجاة حتى أذان الفجر." }
    ]
  }
});

export function getStationGuide(station) {
  if (!station || typeof station !== "object") {
    return { desc: "", steps: [] };
  }
  const id = station.id;
  if (id === "imsak") {
    const isObligatory = station.fastingType === "obligatory";
    const reason = typeof station.fastingReason === "string" ? station.fastingReason : "";
    return {
      desc: `وقت الإمساك عن المفطرات قبل طلوع الفجر بعشر دقائق احتياطاً${reason ? ` — ${reason}` : ""}.`,
      steps: [
        { title: "النية", text: `نيّة الصيام قربةً إلى الله تعالى${isObligatory ? " (صيام شهر رمضان)" : ""}.` },
        { title: "الإمساك", text: "الإمساك عن الأكل والشرب وسائر المفطرات من طلوع الفجر الصادق حتى دخول وقت المغرب." }
      ]
    };
  }
  if (id === "iftar") {
    const reason = typeof station.fastingReason === "string" ? station.fastingReason : "";
    return {
      desc: `وقت الإفطار عند دخول المغرب${reason ? ` — ${reason}` : ""}.`,
      steps: [
        { title: "دعاء الإفطار", text: "«اللهم لك صمتُ وعلى رزقك أفطرتُ وعليك توكلتُ»." },
        { title: "الإفطار", text: "الإفطار بعد دخول وقت المغرب، والبدء بتمر أو ماء، ثم أداء صلاة المغرب." }
      ]
    };
  }
  if (id && Object.hasOwn(CORE_STATION_GUIDES, id)) {
    const guide = CORE_STATION_GUIDES[id];
    return { desc: guide.desc, steps: guide.steps };
  }
  return {
    desc: station.desc || (station.name ? `${station.name} (${station.kind || ""}).` : ""),
    steps: Array.isArray(station.steps) ? station.steps : []
  };
}

export async function openStationModal(st, { dateObj = state.hijri, triggerEl = null } = {}) {
  const [dm] = await Promise.all([
    loadDeedModalModule(),
    ensureOverlaysCss(),
    ensureDeedSharedCss()
  ]);
  resetSharedModalState();
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const guide = getStationGuide(st);
  const steps = Array.isArray(guide?.steps) && guide.steps.length
    ? guide.steps
    : (Array.isArray(st.steps) ? st.steps : []);
  const totalSteps = steps.length
    ? getAccordionItems(steps, { includeWudu }).length
    : getStationTotalSteps(st);
  const progress = getItemProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, station: st, totalSteps };
  dm.syncDlgSourceButton(st);
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} — ${fmtTimeWithSeconds(st.time)}`;
  const desc = guide?.desc || st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : dm.renderOptionalWuduHtml("dlgStationOptWuduPanel");
  const stepsHtml = steps.length > 0
    ? dm.buildAccordionHtml(steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true })
    : "";
  $("#dlgBody").innerHTML = `
    <p class="dlg-desc">${desc}</p>
    ${dm.buildModalProgressBarHtml(progress, totalSteps)}
    ${stepsHtml}
    ${optionalWuduHtml}
  `;
  dm.bindModalChecklistHandlers();
  dm.bindOptionalWuduHandlers();
  showModal(triggerEl);
}

export function renderWorshipLocationEmpty(container, ctx = {}) {
  if (!container) return;
  if (hasResolvedLocation() || state.locationStatus === "resolving") return;
  const untimedWrap = $("#dailyUntimedWrap");
  if (untimedWrap) untimedWrap.hidden = true;
  const { transitionContainerSafely, invalidateWorshipSections, renderWorshipTimes } = ctx;
  if (container.dataset) delete container.dataset.bootSkeleton;
  if (container.dataset?.locEmpty === "1" && container.querySelector(".worship-location-empty")) return;
  const card = el("div", {
    class: "worship-location-empty",
    role: "region",
    "aria-label": "تحديد الموقع الجغرافي"
  });
  card.innerHTML = `
    <div class="wle-icon" aria-hidden="true">${ic("location_on", "s24")}</div>
    <h2 class="wle-title">تعذّر تحديد موقعك تلقائياً</h2>
    <p class="wle-desc">اختر مدينتك من القائمة أو أعد محاولة التحديد التلقائي لعرض أوقات الصلاة وأعمال اليوم بدقة.</p>
    <div class="wle-actions">
      <button type="button" class="btn tonal sl" id="locEmptyPickBtn">${ic("location_on", "s18")}<span>اختيار المدينة</span></button>
      <button type="button" class="btn outlined sl" id="locEmptyRetryBtn">${ic("refresh", "s18")}<span>إعادة المحاولة</span></button>
    </div>
  `;
  transitionContainerSafely(
    container,
    () => {
      container.replaceChildren(card);
      if (container.dataset) {
        container.dataset.locEmpty = "1";
        delete container.dataset.snapRestored;
      }
    },
    {
      fallbackTargets: [() => $("#locEmptyPickBtn", card), () => $("#locationPillBtn")],
      preferPostRenderFallback: true
    }
  );
  const pickBtn = $("#locEmptyPickBtn", card);
  const retryBtn = $("#locEmptyRetryBtn", card);
  if (pickBtn) pickBtn.onclick = () => openLocationModal(pickBtn);
  if (retryBtn) {
    retryBtn.onclick = () => {
      transitionContainerSafely(
        container,
        () => {
          state.locationStatus = "resolving";
          invalidateWorshipSections();
          syncLocationUI();
          renderWorshipTimes();
        },
        {
          fallbackTargets: [() => $("#locationPillBtn")],
          statusMessage: "جارٍ إعادة محاولة تحديد الموقع وتحميل أوقات الصلاة"
        }
      );
      autoDetectLocationByIpIfUnset();
    };
  }
}

export function refreshWorshipProgressUI(ctx = {}) {
  const {
    worshipRenderState,
    getCoreStations,
    getMemoizedFilteredSchedule,
    renderDailySummary,
    buildCardFootHtml,
    syncDrawerToggleSummary,
    getDrawerFilterState,
    buildDrawerSig
  } = ctx;
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  let activeCoreStations;
  if (typeof getMemoizedFilteredSchedule === "function") {
    activeCoreStations = getMemoizedFilteredSchedule().filtered.coreStations;
  } else {
    const rawCoreStations = typeof getCoreStations === "function" ? getCoreStations() : [];
    const combinedTimedStations = [...rawCoreStations, ...(worshipCache.standaloneTimedDeeds || [])];
    const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
    const rawAnytimeDeeds = worshipCache.anytimeDeeds || [];
    const filters = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
    activeCoreStations = WorshipSchedule.filterWorshipSchedule(combinedTimedStations, rawGroupedMafatih, rawAnytimeDeeds, filters).coreStations || combinedTimedStations;
  }
  if (activeCoreStations.length) {
    renderDailySummary(activeCoreStations);
  }
  const stationMap = new Map(state.stations.map(s => [s.id, s]));
  $$("#worshipSections .w-card-wrap[data-item-id]").forEach(wrap => {
    const itemId = wrap.dataset.itemId;
    const st = stationMap.get(itemId);
    const card = $(".w-card", wrap);
    const totalSteps = st ? getStationTotalSteps(st) : parseInt(card?.dataset.totalSteps || "0", 10);
    if (card) card.dataset.totalSteps = String(totalSteps);
    const prog = getItemProgress(dateKey, itemId);
    wrap.classList.toggle("is-done", prog.done);
    const meta = wrap._meta;
    const refs = wrap._refs;
    if (card) {
      card.classList.toggle("is-done", prog.done);
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const cardMode = meta?.mode || (wrap.classList.contains("ended-fixed") ? "ended" : wrap.classList.contains("active-now") ? "active" : "upcoming");
        const sectionMode = meta?.sectionMode || cardMode;
        const nextFootHtml = buildCardFootHtml(cardMode, sectionMode, dateKey, itemId, totalSteps, prog);
        if (!refs || refs.lastFootHtml !== nextFootHtml) {
          foot.innerHTML = nextFootHtml;
          if (refs) refs.lastFootHtml = nextFootHtml;
        }
      }
    }
    if (refs) refs.cardSig = "";
    if (meta && Array.isArray(meta.attachedDeeds) && meta.attachedDeeds.length > 0 && refs && refs.drawerToggleBtn) {
      const completedDrawerCount = syncDrawerToggleSummary(refs, meta.st, meta.attachedDeeds, dateKey);
      const sid = meta.st ? meta.st.id : itemId;
      if (worshipRenderState.openDrawers.has(sid) && refs.drawerList) {
        const filterState = getDrawerFilterState(sid);
        if (filterState.remainingOnly) {
          populateDrawerList(refs.drawerPanel, refs.drawerList, meta.attachedDeeds, refs.drawerToggleBtn, {
            dateKey,
            stationId: sid
          }, ctx);
        } else {
          refs.drawerList.querySelectorAll(".w-drawer-item[data-item-id]").forEach(btn => {
            const dId = btn.dataset.itemId;
            const dDone = dId ? getItemProgress(dateKey, dId).done : false;
            btn.classList.toggle("is-done", dDone);
            StateMod.syncDeedCompletionStatus(btn, dDone);
            const existingIc = btn.querySelector(".w-drawer-item-done-ic");
            const rowRefs = btn.parentElement && btn.parentElement._refs;
            if (dDone && !existingIc) {
              const iconEl = cloneDrawerDoneIcon();
              btn.insertBefore(iconEl, btn.firstChild);
              if (rowRefs) rowRefs.doneIcon = iconEl;
              refs.drawerList._renderSig = "";
            } else if (!dDone && existingIc) {
              existingIc.remove();
              if (rowRefs) rowRefs.doneIcon = null;
              refs.drawerList._renderSig = "";
            }
          });
        }
      }
      refs.drawerSig = buildDrawerSig(dateKey, completedDrawerCount, meta.attachedDeeds);
    }
  });
  StateMod.syncShelfDeedButtonsCompletion($("#dailyUntimedWrap"), dateKey, getItemProgress);
}
