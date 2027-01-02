// Lazy-loaded post-hero Home sections, drawers, and anytime shelf DOM renderer.
import * as StateMod from "../state.js";
import * as ShellDomMod from "../shell-dom.js";
import * as CoreAppMod from "../core-app.js";
import WorshipSchedule, { worshipCache, getStationTotalSteps } from "../worship-engine.js";

const { transitionContainerSafely, focusElementSafely, filterHomeDeedsWithQuery, escapeHtml, reconcileChildOrder, renderProgressBadgeHtml } = ShellDomMod;
const { $, el, setTextIfChanged, coreHooks, lazyHooks, state, OBLIGATORY_PRAYER_IDS, SHELF_TOOLBAR_MIN_DEEDS, hasResolvedLocation, ic, setSvgIcon, announceStatus, formatArCount, AR_DEED_FORMS, isDesktopViewport, safeSetStorageItem, DAY_MS, SHELF_FILTER_KEY } = StateMod;
const {
  fmtTimeWithSeconds,
  getHijriDateKey,
  getCivilWorshipDayKey,
  getItemProgress,
  normArSearch
} = CoreAppMod;
const bindModalWarmup = (...args) => (
  typeof CoreAppMod.bindModalWarmup === "function" ? CoreAppMod.bindModalWarmup(...args) : undefined
);

const EMPTY_ATTACHED_DEEDS = Object.freeze([]);
const SORTED_DRAWER_CACHE_MAX = 4;
const PASS1_DRAWER_STATION_IDS = new Set(["subh", "morning_deeds", "dhuhr", "asr", "maghrib", "isha", "ghuroob", "eve_deeds"]);
const DEFERRED_CARD_BATCH_SIZE = 4;

let _ctx = null;
let worshipRenderState = null;
let worshipBootState = null;
let timesInteractionsLoader = null;
let worshipOptionsDisclosureEl = null;
let inFlightRender = null;

export function clearInFlightSectionRender() {
  inFlightRender = null;
}

function commitInFlightRender(expected) {
  if (!expected || inFlightRender !== expected) return false;
  if (expected.renderGen !== _ctx.getDeferredSectionRenderGen()) return false;
  if (!expected.batchesDone || !expected.secondaryDone) return false;
  worshipRenderState.sectionsSignature = expected.signature;
  worshipRenderState.sectionsFastGuard = expected.fastGuard;
  inFlightRender = null;
  return true;
}

export function initTimesSections(ctx) {
  _ctx = ctx;
  worshipRenderState = ctx.worshipRenderState;
  worshipBootState = ctx.worshipBootState;
  timesInteractionsLoader = ctx.timesInteractionsLoader;
  worshipOptionsDisclosureEl = ctx.worshipOptionsDisclosureEl;
}

const openTimesDeed = (...a) => _ctx.openTimesDeed(...a);
const openStationModal = (...a) => _ctx.openStationModal(...a);
const loadTimesInteractionsModule = (...a) => _ctx.loadTimesInteractionsModule(...a);
const runWithTimesInteractions = (...a) => _ctx.runWithTimesInteractions(...a);
const warmTimesInteractions = (...a) => _ctx.warmTimesInteractions(...a);
const getTimesInteractionsCtx = (...a) => _ctx.getTimesInteractionsCtx(...a);
const getMemoizedFilteredSchedule = (...a) => _ctx.getMemoizedFilteredSchedule(...a);
const ensureWorshipOptionsToggleBtn = (...a) => _ctx.ensureWorshipOptionsToggleBtn(...a);
const syncWorshipOptionsState = (...a) => _ctx.syncWorshipOptionsState(...a);
const canDeferSecondaryRender = (...a) => _ctx.canDeferSecondaryRender(...a);
const cancelDeferredSectionMount = (...a) => _ctx.cancelDeferredSectionMount(...a);
const isSectionsFastGuardValid = (...a) => _ctx.isSectionsFastGuardValid(...a);

export function setDrawerOpenState(wrap, toggleBtn, panel, isOpen) {
  if (!isOpen) {
    const list = wrap?._refs?.drawerList || panel?.querySelector?.(".w-drawer-list");
    if (ShellDomMod.cancelNodeBatch?.(list) && wrap?._refs) {
      wrap._refs.drawerSig = "";
    }
  }
  wrap.classList.toggle("drawer-open", isOpen);
  toggleBtn.setAttribute("aria-expanded", String(isOpen));
  panel.hidden = !isOpen;
}

export function renderDailySummary(stations, now = new Date()) {
  const bar = $("#dailySummaryBar");
  if (!bar) return;
  const fallbackDateKey = getCivilWorshipDayKey(now);
  const list = Array.isArray(stations) ? stations.filter(WorshipSchedule.isObligatoryStation) : [];
  const total = list.length;
  let completed = 0;
  list.forEach(st => {
    const stDateKey = (st && st.completionDayKey) || fallbackDateKey;
    if (getItemProgress(stDateKey, st.id).done) completed++;
  });
  const summaryKey = `${completed}/${total}`;
  if (bar._lastSummaryKey === summaryKey) return;
  bar._lastSummaryKey = summaryKey;
  const pct = total ? Math.round((completed / total) * 100) : 0;
  const countEl = $("#dailyProgressCount", bar) || $("#dailyProgressCount");
  if (countEl) {
    setTextIfChanged(countEl, summaryKey);
    countEl.classList?.remove?.("sk-w1");
    countEl.removeAttribute?.("data-sk");
    countEl.removeAttribute?.("aria-hidden");
  }
  bar.setAttribute("aria-label", `إنجاز الأعمال الواجبة اليوم: ${completed} من ${total} (${pct}%)`);
  bar.title = `إنجاز الأعمال الواجبة اليوم: ${completed}/${total} (${pct}%)`;
}

export function buildCardFootHtml(stMode, sectionMode, dateKey, itemId, totalSteps, prog) {
  let pillHtml = "";
  if (stMode === "ended") {
    pillHtml = '<span class="state-pill">منتهٍ</span>';
  } else if (stMode === "active" && sectionMode !== "active") {
    pillHtml = '<span class="state-pill state-pill--active">نشط الآن</span>';
  } else if (stMode === "upcoming" && sectionMode !== "upcoming") {
    pillHtml = '<span class="state-pill state-pill--upcoming">قادم</span>';
  }
  return `${pillHtml}${renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)}`;
}

function bindWorshipCardClick(wrap, card) {
  card.onclick = () => {
    const meta = wrap._meta;
    if (!meta?.st) return;
    const stDateKey = meta.st.completionDayKey || meta.dateKey || getCivilWorshipDayKey();
    if (meta.st.rawItem) openTimesDeed(meta.st.rawItem, { triggerEl: card, dateKey: stDateKey });
    else openStationModal(meta.st, { triggerEl: card, dateKey: stDateKey });
  };
  bindModalWarmup(card, warmTimesInteractions);
}

function bindWorshipDrawerToggle(wrap, toggleBtn, panel, list) {
  toggleBtn.onclick = e => {
    if (e) e.stopPropagation();
    if (toggleBtn.disabled) return;
    const sid = toggleBtn.dataset.drawerStation;
    const willOpen = !worshipRenderState.openDrawers.has(sid);
    if (!willOpen) {
      worshipRenderState.openDrawers.delete(sid);
      setDrawerOpenState(wrap, toggleBtn, panel, false);
      return;
    }
    worshipRenderState.openDrawers.add(sid);
    const interactionsMod = timesInteractionsLoader.get();
    if (interactionsMod) {
      if (wrap._meta) {
        interactionsMod.populateDrawerList(panel, list, wrap._meta.attachedDeeds, toggleBtn, { dateKey: wrap._meta.dateKey, stationId: sid }, getTimesInteractionsCtx());
      }
      setDrawerOpenState(wrap, toggleBtn, panel, true);
      return;
    }
    loadTimesInteractionsModule()
      .then(mod => {
        if (!mod || !worshipRenderState.openDrawers.has(sid)) return;
        if (wrap._meta) {
          mod.populateDrawerList(panel, list, wrap._meta.attachedDeeds, toggleBtn, { dateKey: wrap._meta.dateKey, stationId: sid }, getTimesInteractionsCtx());
        }
        setDrawerOpenState(wrap, toggleBtn, panel, true);
      })
      .catch(() => {
        worshipRenderState.openDrawers.delete(sid);
        setDrawerOpenState(wrap, toggleBtn, panel, false);
      });
  };
  bindModalWarmup(toggleBtn, warmTimesInteractions);
}

const EMPTY_DRAWER_REFS = {
  drawerToggleBtn: null, drawerCountEl: null, drawerSrEl: null, drawerPanel: null, drawerList: null, drawerSig: ""
};

function createWorshipCardRefs(fields = {}) {
  return {
    mainRow: null, card: null, topEl: null, nameEl: null, kindEl: null,
    timeBadgeEl: null, timeTextNode: null, footEl: null,
    lastFootHtml: "", cardSig: "", lastAttachedDeeds: null, lastIsObligatory: null,
    ...EMPTY_DRAWER_REFS,
    ...fields
  };
}

function hydrateWorshipCardRefs(wrap) {
  if (!wrap) return null;
  const mainRow = wrap.querySelector(".w-card-main");
  const card = mainRow?.querySelector("button.w-card");
  const topEl = card?.querySelector(".w-card-top");
  const nameEl = topEl?.querySelector(".w-name");
  const kindEl = topEl?.querySelector(".w-kind");
  const footEl = card?.querySelector(".card-prog-foot");
  if (!mainRow || !card || !topEl || !nameEl || !kindEl || !footEl) return null;

  const timeBadgeEl = topEl.querySelector(".w-time-badge");
  let timeTextNode = null;
  if (timeBadgeEl) {
    const nodes = timeBadgeEl.childNodes || [];
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (nodes[i]?.nodeType === 3) { timeTextNode = nodes[i]; break; }
    }
    if (!timeTextNode) timeBadgeEl.appendChild(timeTextNode = document.createTextNode(""));
  }

  let drawerToggleBtn = wrap.querySelector(".w-drawer-toggle");
  let drawerPanel = wrap.querySelector(".w-drawer-panel");
  const drawerList = drawerPanel?.querySelector(".w-drawer-list") || null;
  const drawerCountEl = drawerToggleBtn?.querySelector(".w-drawer-count") || null;
  const drawerSrEl = drawerToggleBtn?.querySelector(".w-drawer-toggle-sr") || null;
  let drawerFields = EMPTY_DRAWER_REFS;
  if (drawerToggleBtn && drawerPanel && drawerList && drawerCountEl && drawerSrEl) {
    bindWorshipDrawerToggle(wrap, drawerToggleBtn, drawerPanel, drawerList);
    drawerFields = { drawerToggleBtn, drawerCountEl, drawerSrEl, drawerPanel, drawerList, drawerSig: "" };
  } else {
    drawerToggleBtn?.remove();
    drawerPanel?.remove();
  }

  bindWorshipCardClick(wrap, card);
  wrap._refs = createWorshipCardRefs({
    mainRow, card, topEl, nameEl, kindEl, timeBadgeEl, timeTextNode, footEl,
    lastFootHtml: footEl.innerHTML,
    lastIsObligatory: wrap.classList.contains("is-obligatory-prayer"),
    ...drawerFields
  });
  return wrap._refs;
}

function syncWorshipCardWrap(existingWrap, st, mode, fallbackDateKey, attachedDeeds = EMPTY_ATTACHED_DEEDS, sectionMode = mode) {
  if (!Array.isArray(attachedDeeds) || attachedDeeds.length === 0) {
    attachedDeeds = EMPTY_ATTACHED_DEEDS;
  }
  const dateKey = (st && st.completionDayKey) || fallbackDateKey || getCivilWorshipDayKey();
  const totalSteps = getStationTotalSteps(st);
  const prog = getItemProgress(dateKey, st.id);
  const timeMs = st && st.time && typeof st.time.getTime === "function" ? st.time.getTime() : -1;
  const dataLoaded = Boolean(state.dataLoaded);
  const showDrawerShell = !dataLoaded && Boolean(st && st.isCore !== false && PASS1_DRAWER_STATION_IDS.has(st.id));
  const hasDrawer = attachedDeeds.length > 0 || showDrawerShell;
  const isDrawerOpen = hasDrawer && !showDrawerShell && worshipRenderState.openDrawers.has(st.id);
  const progDone = Boolean(prog.done);
  const progStepsLen = Array.isArray(prog.steps) ? prog.steps.length : 0;
  const cardSig = `${st.id}|${st.name || ""}|${st.kind || ""}|${timeMs}|${mode}|${sectionMode}|${dateKey}|${totalSteps}|${progDone ? 1 : 0}:${progStepsLen}|${dataLoaded ? 1 : 0}|${isDrawerOpen ? 1 : 0}|${attachedDeeds.length}`;

  let wrap = existingWrap;
  if (
    wrap &&
    wrap._refs &&
    wrap._refs.cardSig === cardSig &&
    wrap._refs.lastAttachedDeeds === attachedDeeds
  ) {
    wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode };
    return wrap;
  }

  const isActive = mode === "active";
  const isEnded = mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTimeWithSeconds(st.time) : "";
  const footHtml = buildCardFootHtml(mode, sectionMode, dateKey, st.id, totalSteps, prog);

  if (wrap && !wrap._refs) {
    if (!hydrateWorshipCardRefs(wrap)) wrap = null;
  }

  if (!wrap || !wrap._refs) {
    const nameEl = el("div", { className: "w-name" });
    const kindEl = el("div", { className: "w-kind" });
    const topEl = el("div", { className: "w-card-top" }, el("div", null, nameEl, kindEl));
    const footEl = el("div", { className: "card-prog-foot" });
    const card = el("button", {
      type: "button", className: "w-card sl focus-inset", dataset: { stationId: st.id, itemId: st.id }
    }, topEl, footEl);
    const mainRow = el("div", { className: "w-card-main" }, card);
    wrap = el("div", { className: "w-card-wrap", dataset: { stationId: st.id, itemId: st.id } }, mainRow);
    bindWorshipCardClick(wrap, card);
    wrap._refs = createWorshipCardRefs({ mainRow, card, topEl, nameEl, kindEl, footEl });
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode };
  const refs = wrap._refs;

  for (const node of [wrap, refs.card]) {
    node.classList.toggle("active-now", isActive);
    node.classList.toggle("ended-fixed", isEnded);
  }
  if (isActive) refs.card.setAttribute("aria-current", "time");
  else refs.card.removeAttribute("aria-current");
  syncWorshipCardProgressState(wrap, refs.card, refs.footEl, refs, { totalSteps, progDone, footHtml });

  setTextIfChanged(refs.nameEl, st.name);
  setTextIfChanged(refs.kindEl, st.kind || "");

  if (showTime) {
    if (!refs.timeBadgeEl) {
      const badge = el("span", { className: "w-time-badge" });
      badge.innerHTML = ic("schedule", "s16");
      const textNode = document.createTextNode(timeStr);
      badge.appendChild(textNode);
      refs.topEl.appendChild(badge);
      refs.timeBadgeEl = badge;
      refs.timeTextNode = textNode;
    } else if (refs.timeTextNode && refs.timeTextNode.nodeValue !== timeStr) {
      refs.timeTextNode.nodeValue = timeStr;
    }
  } else if (refs.timeBadgeEl) {
    refs.timeBadgeEl.remove();
    refs.timeBadgeEl = null;
    refs.timeTextNode = null;
  }

  // Contextual Mafatih acts accordion for this core station (or pass-1 stable shell before hydration)
  if (hasDrawer) {
    if (!refs.drawerToggleBtn) {
      const list = el("ul", { className: "w-drawer-list seg-list", role: "list" });
      const panel = el("div", { className: "w-drawer-panel", id: `drawer-${st.id}` }, list);
      const toggleBtn = el("button", {
        type: "button", className: "w-drawer-toggle sl focus-inset",
        dataset: { drawerStation: st.id }, "aria-controls": `drawer-${st.id}`
      });
      toggleBtn.innerHTML = `<span class="w-drawer-toggle-main">${ic("menu_book", "s16")}<span class="w-drawer-toggle-label">أعمال مفاتيح</span><span class="w-drawer-count"></span></span><span class="sr-only w-drawer-toggle-sr"></span>${ic("keyboard_arrow_down", "s18 w-drawer-chev")}`;
      bindWorshipDrawerToggle(wrap, toggleBtn, panel, list);
      wrap.appendChild(toggleBtn);
      wrap.appendChild(panel);
      Object.assign(refs, { drawerToggleBtn: toggleBtn, drawerCountEl: $(".w-drawer-count", toggleBtn), drawerSrEl: $(".w-drawer-toggle-sr", toggleBtn), drawerPanel: panel, drawerList: list, drawerSig: "" });
    }

    const isLoadingShell = showDrawerShell && attachedDeeds.length === 0;
    refs.drawerToggleBtn.disabled = isLoadingShell;
    refs.drawerToggleBtn.classList.toggle("is-loading", isLoadingShell);
    const completedDrawerCount = syncDrawerToggleSummary(refs, st, attachedDeeds, dateKey, isLoadingShell);
    setDrawerOpenState(wrap, refs.drawerToggleBtn, refs.drawerPanel, isDrawerOpen);

    if (!isLoadingShell) {
      const drawerSig = buildDrawerSig(dateKey, completedDrawerCount, attachedDeeds);
      if (isDrawerOpen && refs.drawerSig !== drawerSig) {
        populateDrawerListLazy(refs.drawerPanel, refs.drawerList, attachedDeeds, refs.drawerToggleBtn, { dateKey, stationId: st.id });
        refs.drawerSig = drawerSig;
      } else if (!isDrawerOpen && refs.drawerSig !== drawerSig) {
        refs.drawerSig = "";
      }
    }
  } else if (refs.drawerToggleBtn) {
    ShellDomMod.cancelNodeBatch?.(refs.drawerList);
    wrap.classList.remove("drawer-open");
    refs.drawerToggleBtn.remove();
    refs.drawerPanel?.remove();
    Object.assign(refs, EMPTY_DRAWER_REFS);
  }

  refs.cardSig = cardSig;
  refs.lastAttachedDeeds = attachedDeeds;
  return wrap;
}

export function syncWorshipCardProgressState(wrap, card, footEl, refs, { totalSteps, progDone, footHtml }) {
  wrap.classList.toggle("is-done", progDone);
  if (card) {
    card.classList.toggle("is-done", progDone);
    card.dataset.totalSteps = String(totalSteps);
  }
  if (footEl && (!refs || refs.lastFootHtml !== footHtml)) {
    footEl.innerHTML = footHtml;
    if (refs) refs.lastFootHtml = footHtml;
  }
}

export function getDrawerDeedId(deed) {
  if (!deed) return "";
  if (deed.id != null && String(deed.id)) return String(deed.id);
  if (deed.rawItem && deed.rawItem.id != null) return `m-${deed.rawItem.id}`;
  return "";
}

function countCompletedDrawerDeeds(attachedDeeds, dateKey) {
  if (!Array.isArray(attachedDeeds) || !attachedDeeds.length) return 0;
  let doneCount = 0;
  for (let i = 0; i < attachedDeeds.length; i++) {
    const deed = attachedDeeds[i];
    const id = getDrawerDeedId(deed);
    if (id && getItemProgress(deed?.completionDayKey || dateKey, id).done) doneCount++;
  }
  return doneCount;
}

export function buildDrawerSig(dateKey, completedCount, attachedDeeds) {
  return `${dateKey}|${completedCount}|${attachedDeeds.map(d => `${d.id}@${d.completionDayKey || dateKey}`).join(",")}`;
}

export function syncDrawerToggleSummary(refs, st, attachedDeeds, dateKey, isLoadingShell = false) {
  const completedCount = isLoadingShell ? 0 : countCompletedDrawerDeeds(attachedDeeds, dateKey);
  const countStr = isLoadingShell
    ? "…"
    : (completedCount > 0 ? `${completedCount}/${attachedDeeds.length}` : String(attachedDeeds.length));
  setTextIfChanged(refs.drawerCountEl, countStr);
  refs.drawerToggleBtn?.removeAttribute("aria-label");
  const stationSuffix = st && st.name ? ` — لوقت ${st.name}` : "";
  const srText = isLoadingShell
    ? ` — جارٍ التحميل${stationSuffix}`
    : `${completedCount > 0 ? " مكتمل" : ""}${stationSuffix}`;
  if (refs.drawerSrEl && refs.drawerSrEl.textContent !== srText) refs.drawerSrEl.textContent = srText;
  return completedCount;
}

export function getDrawerFilterState(stationId) {
  const sid = String(stationId || "");
  if (!worshipRenderState.drawerFilters.has(sid)) {
    worshipRenderState.drawerFilters.set(sid, { query: "", remainingOnly: false });
  }
  return worshipRenderState.drawerFilters.get(sid);
}

function populateDrawerListLazy(panelEl, listEl, attachedDeeds, triggerBtn, opts = {}) {
  if (!listEl) return;
  runWithTimesInteractions(
    (mod, ctx) => mod.populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, opts, ctx),
    () => !opts.stationId || worshipRenderState.openDrawers.has(opts.stationId)
  );
}

function getStrictUntimedDailyDeeds(anytimeDeeds, groupedMafatih, standaloneTimedDeeds = []) {
  const timedIds = new Set();
  const recordTimedEntry = entry => {
    if (!entry) return;
    if (entry.id != null) timedIds.add(String(entry.id));
    if (entry.rawItem && entry.rawItem.id != null) {
      timedIds.add(String(entry.rawItem.id));
      timedIds.add("m-" + entry.rawItem.id);
    }
  };
  if (groupedMafatih && typeof groupedMafatih.values === "function") {
    for (const list of groupedMafatih.values()) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) recordTimedEntry(list[i]);
    }
  }
  if (Array.isArray(standaloneTimedDeeds)) {
    for (let i = 0; i < standaloneTimedDeeds.length; i++) recordTimedEntry(standaloneTimedDeeds[i]);
  }
  const seen = new Set();
  const result = [];
  const src = Array.isArray(anytimeDeeds) ? anytimeDeeds : [];
  for (let i = 0; i < src.length; i++) {
    const deed = src[i];
    if (!deed) continue;
    if (deed.untimed !== true || deed.scheduleMode === "timed" || deed.time != null) continue;
    if (deed.rawItem && deed.rawItem.schedule_mode === "timed") continue;
    const rawId = deed.rawItem && deed.rawItem.id != null ? String(deed.rawItem.id) : null;
    const deedId = deed.id != null ? String(deed.id) : null;
    if ((rawId && timedIds.has(rawId)) || (deedId && timedIds.has(deedId))) continue;
    const dedupeKey = rawId || deedId;
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    result.push(deed);
  }
  return result;
}

let anytimeShelfLayoutSyncBound = false;

export function focusDailyDeedsShelfIfReady() {
  if (!pendingOccasionFocus || worshipBootState.sectionsBarrierActive) return false;
  return Boolean(runWithTimesInteractions(
    (mod, ctx) => mod.focusDailyDeedsShelfIfReady(ctx),
    () => Boolean(pendingOccasionFocus && !worshipBootState.sectionsBarrierActive)
  ));
}

function isTwoColumnLayout() {
  return isDesktopViewport();
}

function cancelAnytimeShelfBatch(refs, { resetSig = false } = {}) {
  if (ShellDomMod.cancelNodeBatch?.(refs, "cancelBatch") && resetSig) {
    refs.deedSig = null;
  }
}

export function applyAnytimeShelfOpenState(shelf, isOpen) {
  if (!shelf || !shelf._refs) return;
  const { toggleBtn, panel } = shelf._refs;
  const nextOpen = Boolean(isOpen);
  if (!nextOpen) {
    cancelAnytimeShelfBatch(shelf._refs, { resetSig: true });
  }
  if (toggleBtn.getAttribute("aria-expanded") !== String(nextOpen)) {
    toggleBtn.setAttribute("aria-expanded", String(nextOpen));
  }
  if (panel.hidden !== !nextOpen) {
    panel.hidden = !nextOpen;
  }
  shelf.classList.toggle("is-open", nextOpen);
}

export function bindAnytimeShelfLayoutSync() {
  if (anytimeShelfLayoutSyncBound) return;
  const onChange = matches => {
    if (worshipRenderState.anytimeShelfOpen !== null) return;
    const wrap = $("#dailyUntimedWrap");
    const shelf = wrap && wrap.querySelector(".anytime-shelf");
    if (!shelf || !shelf._refs || shelf._refs.toggleBtn.disabled) return;
    applyAnytimeShelfOpenState(shelf, matches);
    if (matches) {
      syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || [], { isLoadingShell: false });
    }
  };
  if (typeof ShellDomMod?.subscribeDesktopViewport === "function") {
    if (ShellDomMod.subscribeDesktopViewport(onChange)) {
      anytimeShelfLayoutSyncBound = true;
    }
    return;
  }
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const mq = window.matchMedia("(min-width: 1024px)");
  if (!mq || typeof mq.addEventListener !== "function") return;
  anytimeShelfLayoutSyncBound = true;
  mq.addEventListener("change", e => onChange(Boolean(e.matches)));
}

const SHELF_MOBILE_INITIAL_BATCH_SIZE = 8;
const SHELF_DESKTOP_INITIAL_BATCH_SIZE = 60;
const SHELF_CHUNK_SIZE = 6;
const SHELF_FRAME_BUDGET_MS = 6;

function ensureAnytimeShelfToolbar(shelf, anytimeDeeds, { isLoadingShell = false } = {}) {
  if (!shelf || !shelf._refs) return;
  const refs = shelf._refs;
  const showShelfToolbar = !isLoadingShell && Array.isArray(anytimeDeeds) && anytimeDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  if (!showShelfToolbar) {
    ShellDomMod.syncDeedFilterToolbarDom(refs.panel, refs.grid, false, worshipRenderState.drawerFilters.get(SHELF_FILTER_KEY), {
      toolbar: refs.toolbar,
      selector: ".anytime-shelf-toolbar",
      resetOnHide: true
    });
    refs.toolbar = null;
    return;
  }
  if (refs.panel.hidden) return;
  if (!refs.toolbar) {
    const { bar } = ShellDomMod.syncDeedFilterToolbarDom(refs.panel, refs.grid, true, getDrawerFilterState(SHELF_FILTER_KEY), {
      selector: ".anytime-shelf-toolbar",
      extraClass: "anytime-shelf-toolbar",
      placeholder: "بحث في اليوم...",
      ariaLabel: "البحث في أعمال ومناسبات اليوم",
      createShell: ShellDomMod.createDeedFilterToolbarShell
    });
    if (bar) refs.toolbar = bar;
  }
  const interactionsMod = timesInteractionsLoader.get();
  if (interactionsMod) {
    interactionsMod.syncAnytimeShelfToolbar(shelf, anytimeDeeds, getTimesInteractionsCtx());
    return;
  }
  const bar = refs.toolbar;
  if (bar && !bar._lazyBound && typeof bar.addEventListener === "function") {
    bar._lazyBound = true;
    const preEvts = ["focusin", "input", "pointerdown"];
    const hydrateToolbar = e => {
      if (bar._hydrated) return;
      const replaySel = e?.type === "click"
        ? (e.target?.closest?.(".w-drawer-filter-chip") ? ".w-drawer-filter-chip" : e.target?.closest?.(".w-drawer-clear-btn") ? ".w-drawer-clear-btn" : "")
        : "";
      if (replaySel) e.stopPropagation?.();
      preEvts.forEach(ev => bar.removeEventListener(ev, hydrateToolbar));
      runWithTimesInteractions((mod, ctx) => {
        bar.removeEventListener("click", hydrateToolbar);
        mod.syncAnytimeShelfToolbar(shelf, worshipRenderState.lastAnytimeDeeds || anytimeDeeds, ctx);
        if (replaySel) bar.querySelector?.(replaySel)?.onclick?.(null);
      });
    };
    preEvts.forEach(ev => bar.addEventListener(ev, hydrateToolbar, { passive: true }));
    bar.addEventListener("click", hydrateToolbar);
  }
}

function getAnytimeShelfOpen() {
  return worshipRenderState.anytimeShelfOpen === null
    ? isTwoColumnLayout()
    : Boolean(worshipRenderState.anytimeShelfOpen);
}

function bindAnytimeShelfToggle(shelf, toggleBtn) {
  toggleBtn.onclick = () => {
    if (toggleBtn.disabled) return;
    const nextOpen = !getAnytimeShelfOpen();
    worshipRenderState.anytimeShelfOpen = nextOpen;
    applyAnytimeShelfOpenState(shelf, nextOpen);
    if (nextOpen) {
      syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || [], { isLoadingShell: false });
    }
  };
}

function createAnytimeShelfRefs(shelf, toggleBtn, countEl, panel, grid) {
  bindAnytimeShelfToggle(shelf, toggleBtn);
  shelf._refs = { toggleBtn, countEl, panel, grid, deedSig: null, toolbar: null, cancelBatch: null };
  return shelf._refs;
}

export function syncAnytimeShelf(existingShelf, anytimeDeeds, { isLoadingShell = false, announce = false } = {}) {
  bindAnytimeShelfLayoutSync();
  let shelf = existingShelf;
  if (shelf && !shelf._refs) {
    const toggleBtn = $("#anytimeShelfToggle", shelf);
    const panel = $("#anytimeShelfPanel", shelf);
    const grid = panel ? $(".anytime-shelf-grid", panel) : null;
    if (toggleBtn && panel && grid) {
      if (shelf.dataset && "staticShell" in shelf.dataset) delete shelf.dataset.staticShell;
      createAnytimeShelfRefs(shelf, toggleBtn, $("#anytimeShelfCount", shelf), panel, grid);
    }
  }
  if (!shelf || !shelf._refs) {
    const toggleBtn = el("button", { type: "button", className: "anytime-shelf-toggle sl focus-inset", id: "anytimeShelfToggle", "aria-controls": "anytimeShelfPanel" });
    toggleBtn.innerHTML = `<span class="anytime-shelf-toggle-main">${ic("auto_awesome", "s20")}<span class="anytime-shelf-text"><span class="anytime-shelf-title">أعمال ومناسبات اليوم</span><span class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</span></span></span><span class="anytime-shelf-right"><span class="anytime-shelf-badge" id="anytimeShelfCount"></span>${ic("keyboard_arrow_down", "s20 anytime-shelf-chev")}</span>`;
    const heading = el("h2", null, toggleBtn);
    heading.className = "anytime-shelf-heading";
    const grid = el("div", { className: "anytime-shelf-grid" });
    const panel = el("div", { className: "anytime-shelf-panel", id: "anytimeShelfPanel", hidden: true }, grid);
    shelf = el("section", { className: "anytime-shelf daily-untimed-shelf", dataset: { sectionMode: "anytime" } }, heading, panel);
    shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد");
    createAnytimeShelfRefs(shelf, toggleBtn, $("#anytimeShelfCount", toggleBtn), panel, grid);
  }

  const refs = shelf._refs;
  refs.toggleBtn.disabled = Boolean(isLoadingShell);
  shelf.classList.toggle("is-loading", Boolean(isLoadingShell));
  applyAnytimeShelfOpenState(shelf, isLoadingShell ? false : getAnytimeShelfOpen());
  setTextIfChanged(refs.countEl, isLoadingShell ? "…" : formatArCount(anytimeDeeds.length, AR_DEED_FORMS.nominative));

  ensureAnytimeShelfToolbar(shelf, anytimeDeeds, { isLoadingShell });
  if (!isLoadingShell && refs.panel.hidden) {
    cancelAnytimeShelfBatch(refs);
    refs.deedSig = null;
    return shelf;
  }

  const dateKey = getCivilWorshipDayKey();
  const shelfFilter = getDrawerFilterState(SHELF_FILTER_KEY);
  const showShelfToolbar = !isLoadingShell && anytimeDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  const rawShelfQuery = showShelfToolbar && shelfFilter.query ? shelfFilter.query : "";
  const interactionsMod = timesInteractionsLoader.get();
  const shelfRemainingOnly = showShelfToolbar && Boolean(shelfFilter.remainingOnly);
  let displayDeeds = isLoadingShell ? [] : anytimeDeeds;
  if (!isLoadingShell && displayDeeds.length > 1) {
    if (refs._sortedAnytimeSrc === displayDeeds) {
      displayDeeds = refs._sortedAnytimeDeeds;
    } else {
      const sorted = [...displayDeeds].sort(WorshipSchedule.compareDeedsBySpecificity);
      refs._sortedAnytimeSrc = displayDeeds;
      refs._sortedAnytimeDeeds = sorted;
      displayDeeds = sorted;
    }
  }
  const { normQuery: shelfQuery, visibleDeeds, emptyMode, emptyMsg, statusMsg } = filterHomeDeedsWithQuery(displayDeeds, {
    rawQuery: rawShelfQuery,
    remainingOnly: shelfRemainingOnly,
    dateKey,
    scopeLabel: "في أعمال اليوم",
    emptyRemainingMsg: "أتممت جميع أعمال ومناسبات اليوم.",
    getItemProgress,
    normSearch: normArSearch,
    formatDeedMeta: deed => WorshipSchedule.formatShelfDeedSearchMeta(deed),
    queryScope: "shelf",
    compileQuery: interactionsMod ? (q, onReady) => interactionsMod.compileHomeDeedQuery(q, onReady) : null,
    matchDeed: interactionsMod ? (d, q, s) => interactionsMod.matchesHomeDeedQuery(d, q, s) : null,
    sortDeeds: interactionsMod ? (d, q) => interactionsMod.sortHomeDeedMatches(d, q) : null,
    onUpgrade: compiledShelfQuery => {
      if (!shelf || !shelf._refs || shelf._refs.panel.hidden) return;
      const curRaw = typeof shelfFilter.query === "string" ? shelfFilter.query.trim() : "";
      if (!compiledShelfQuery || !curRaw || curRaw !== compiledShelfQuery.rawQuery) return;
      syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || anytimeDeeds, { isLoadingShell: false });
    }
  });
  const deedSig = isLoadingShell
    ? "__loading__"
    : `${anytimeDeeds.length}|${visibleDeeds.map(d => d.id).join(",")}|${emptyMode}`;
  if (refs.deedSig !== deedSig) {
    cancelAnytimeShelfBatch(refs);
    if (isLoadingShell) {
      reconcileChildOrder(refs.grid, []);
    } else if (visibleDeeds.length === 0 && anytimeDeeds.length > 0 && interactionsMod) {
      const emptyEl = interactionsMod.buildShelfEmptyNode(
        shelf,
        anytimeDeeds,
        { isLoadingShell, shelfQuery, shelfRemainingOnly, shelfFilter },
        getTimesInteractionsCtx()
      );
      reconcileChildOrder(refs.grid, [emptyEl]);
    } else {
      const sectionDefs = WorshipSchedule.DAILY_UNTIMED_SECTIONS || [];
      const initialBatchSize = isTwoColumnLayout() ? SHELF_DESKTOP_INITIAL_BATCH_SIZE : SHELF_MOBILE_INITIAL_BATCH_SIZE;
      ShellDomMod.reconcileDeedRowList(refs.grid, visibleDeeds, {
        getExistingItemKey: child => (child.classList.contains("shelf-deed-btn") && child.dataset.itemId) || "",
        getExistingHeaderKey: child => (child.classList.contains("shelf-group-title") && child.dataset.shelfSection) || "",
        buildSpecs: (deeds, { takeExistingHeader, takeExistingItem }) => {
          const bucketed = new Map();
          for (let i = 0; i < sectionDefs.length; i++) bucketed.set(sectionDefs[i].key, []);
          for (let i = 0; i < deeds.length; i++) {
            const deed = deeds[i];
            const secKey = WorshipSchedule.getDailyUntimedSection(deed);
            if (!bucketed.has(secKey)) bucketed.set(secKey, []);
            bucketed.get(secKey).push(deed);
          }
          const specs = [];
          for (let s = 0; s < sectionDefs.length; s++) {
            const secDef = sectionDefs[s];
            const secDeeds = bucketed.get(secDef.key) || [];
            if (!secDeeds.length) continue;
            specs.push({ type: "header", secDef, countLabel: String(secDeeds.length), existing: takeExistingHeader(secDef.key) });
            for (let i = 0; i < secDeeds.length; i++) {
              const deed = secDeeds[i];
              const dId = deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : "");
              specs.push({ type: "deed", deed, dId, existing: takeExistingItem(dId) });
            }
          }
          return specs;
        },
        renderHeader: spec => {
          const headEl = spec.existing || el("div", { className: "shelf-group-title", dataset: { shelfSection: spec.secDef.key }, role: "heading", "aria-level": "3" });
          if (!headEl._refs) {
            const labelSpan = el("span", { className: "shelf-group-label" });
            const countSpan = el("span", { className: "shelf-group-count" });
            headEl.appendChild(labelSpan);
            headEl.appendChild(countSpan);
            headEl._refs = { labelSpan, countSpan };
          }
          setTextIfChanged(headEl._refs.labelSpan, spec.secDef.label);
          setTextIfChanged(headEl._refs.countSpan, spec.countLabel);
          return headEl;
        },
        renderItem: spec => {
          const { deed, dId } = spec;
          const dDone = Boolean(dId && getItemProgress(deed.completionDayKey || dateKey, dId).done);
          const titleStr = deed.name || "";
          const kindStr = deed.kind || "";
          let btn = spec.existing;
          if (!btn || !btn._refs) {
            const titleEl = el("span", { className: "shelf-deed-title" }, titleStr);
            btn = el("button", {
              type: "button", className: "shelf-deed-btn sl",
              dataset: dId ? { itemId: dId } : undefined,
              onclick: () => {
                const cur = btn._refs?.deed;
                if (cur?.rawItem) openTimesDeed(cur.rawItem, { triggerEl: btn, dateKey: cur.completionDayKey || getCivilWorshipDayKey() });
              }
            }, titleEl);
            btn._refs = { titleEl, metaEl: null, deed };
          }
          const b = btn._refs;
          b.deed = deed;
          btn.classList.toggle("is-done", dDone);
          ShellDomMod.syncDeedCompletionStatus(btn, dDone);
          setTextIfChanged(b.titleEl, titleStr);
          if (kindStr) {
            if (!b.metaEl) btn.appendChild(b.metaEl = el("span", { className: "shelf-deed-meta" }, kindStr));
            else setTextIfChanged(b.metaEl, kindStr);
          } else if (b.metaEl) {
            b.metaEl.remove();
            b.metaEl = null;
          }
          return btn;
        },
        initialCount: initialBatchSize,
        chunkSize: SHELF_CHUNK_SIZE,
        frameBudgetMs: SHELF_FRAME_BUDGET_MS,
        cancelTarget: refs,
        cancelProp: "cancelBatch",
        useFragmentWhenEmpty: true
      });
    }
    refs.deedSig = deedSig;
  } else if (!isLoadingShell && refs.grid) {
    ShellDomMod.syncShelfDeedButtonsCompletion(refs.grid, dateKey, getItemProgress);
  }

  if (!isLoadingShell && announce) {
    if (visibleDeeds.length === 0 && anytimeDeeds.length > 0) {
      announceStatus(emptyMsg);
    } else {
      announceStatus(statusMsg);
    }
  }

  return shelf;
}

function renderDailyUntimedSidebar(anytimeDeeds) {
  worshipRenderState.lastAnytimeDeeds = Array.isArray(anytimeDeeds) ? anytimeDeeds : [];
  const wrap = $("#dailyUntimedWrap");
  if (!wrap) return;
  const hasDeeds = Array.isArray(anytimeDeeds) && anytimeDeeds.length > 0;
  const isLoadingShell = !hasDeeds && !state.dataLoaded;
  if (!hasDeeds && !isLoadingShell) {
    const existingShelf = wrap.querySelector(".anytime-shelf");
    if (existingShelf?._refs) cancelAnytimeShelfBatch(existingShelf._refs, { resetSig: true });
    wrap.hidden = true;
    wrap.innerHTML = "";
    return;
  }
  const existingShelf = wrap.querySelector(".anytime-shelf");
  const shelf = syncAnytimeShelf(existingShelf, hasDeeds ? anytimeDeeds : [], { isLoadingShell });
  if (shelf.parentNode !== wrap) {
    wrap.innerHTML = "";
    wrap.appendChild(shelf);
  }
  wrap.hidden = false;
}

function computeStationBoundaryWindow(nowMs, coreStations, groupedMafatih) {
  let validFromMs = -Infinity;
  let nextBoundaryMs = Infinity;
  const inspectBoundary = ms => {
    if (!Number.isFinite(ms)) return;
    if (ms <= nowMs) {
      if (ms > validFromMs) validFromMs = ms;
    } else if (ms < nextBoundaryMs) {
      nextBoundaryMs = ms;
    }
  };
  const inspect = st => {
    if (!st || st.untimed || st.scheduleMode === "anytime") return;
    const startMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : NaN;
    if (!Number.isFinite(startMs)) return;
    inspectBoundary(startMs);
    const endRaw = st.endTime && typeof st.endTime.getTime === "function" ? st.endTime.getTime() : NaN;
    const endMs = Number.isFinite(endRaw) ? endRaw : startMs;
    inspectBoundary(endMs + 1);
  };
  if (Array.isArray(coreStations)) {
    for (let i = 0; i < coreStations.length; i++) inspect(coreStations[i]);
  }
  if (groupedMafatih && typeof groupedMafatih.forEach === "function") {
    groupedMafatih.forEach(list => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) inspect(list[i]);
    });
  }
  return { validFromMs, nextBoundaryMs };
}

function getSortedGroupedMafatih(now, nowMs, groupedMafatih, rawGroupedMafatih, filters, onlyStationIds = null) {
  if (!groupedMafatih || typeof groupedMafatih.forEach !== "function") {
    return new Map();
  }
  const cache = worshipRenderState.sortedDrawerCache;
  for (let i = 0; i < cache.length; i++) {
    const entry = cache[i];
    if (
      entry.groupedRef === groupedMafatih &&
      nowMs >= entry.validFromMs &&
      nowMs < entry.nextBoundaryMs
    ) {
      return entry.sortedMap;
    }
  }

  const { validFromMs, nextBoundaryMs } = computeStationBoundaryWindow(nowMs, null, groupedMafatih);
  const canReusePresorted = (
    rawGroupedMafatih === worshipCache.groupedMafatih &&
    worshipCache.groupedMafatihPresorted !== false &&
    nowMs >= worshipCache.validFromMs &&
    nowMs < worshipCache.nextTransitionMs
  );
  const mayHaveRelocatedLayl = Boolean(
    !filters.nightPrayer &&
    filters.adhkar &&
    rawGroupedMafatih &&
    typeof rawGroupedMafatih.get === "function" &&
    Array.isArray(rawGroupedMafatih.get("layl")) &&
    rawGroupedMafatih.get("layl").length > 0
  );

  if (onlyStationIds && onlyStationIds.size >= 0) {
    if (onlyStationIds.size === 0 || (canReusePresorted && !mayHaveRelocatedLayl)) {
      return groupedMafatih;
    }
    const partialMap = new Map(groupedMafatih);
    onlyStationIds.forEach(stationId => {
      if (partialMap.has(stationId)) {
        partialMap.set(stationId, WorshipSchedule.sortDrawerDeeds(now, partialMap.get(stationId)));
      }
    });
    return partialMap;
  }

  let sortedMap;
  if (canReusePresorted) {
    if (mayHaveRelocatedLayl && (groupedMafatih.has("sahar") || groupedMafatih.has("eve_deeds"))) {
      sortedMap = new Map(groupedMafatih);
      if (sortedMap.has("sahar")) {
        sortedMap.set("sahar", WorshipSchedule.sortDrawerDeeds(now, sortedMap.get("sahar")));
      }
      if (sortedMap.has("eve_deeds")) {
        sortedMap.set("eve_deeds", WorshipSchedule.sortDrawerDeeds(now, sortedMap.get("eve_deeds")));
      }
    } else {
      sortedMap = groupedMafatih;
    }
  } else {
    sortedMap = new Map();
    groupedMafatih.forEach((list, stationId) => {
      sortedMap.set(stationId, WorshipSchedule.sortDrawerDeeds(now, list));
    });
  }

  if (cache.length >= SORTED_DRAWER_CACHE_MAX) {
    cache.shift();
  }
  cache.push({ groupedRef: groupedMafatih, validFromMs, nextBoundaryMs, sortedMap });
  return sortedMap;
}

function collectSectionNodes(container, selector, dataKey) {
  const map = new Map();
  container.querySelectorAll(selector).forEach(node => {
    const id = node.dataset[dataKey];
    map.has(id) ? node.remove() : map.set(id, node);
  });
  return map;
}

function finalizeWorshipPaint() {
  coreHooks.markFirstPaintReady?.();
  if (_ctx.getPendingOccasionFocus()) focusDailyDeedsShelfIfReady();
}

export function renderWorshipSections(now, stations, { deferSecondary: allowDeferSecondary = false } = {}) {
  const nowMs = now && typeof now.getTime === "function" ? now.getTime() : Date.now();
  const dataLoadedFlag = Boolean(state.dataLoaded);
  const fastGuard = worshipRenderState.sectionsFastGuard;
  if (
    isSectionsFastGuardValid(fastGuard, nowMs, dataLoadedFlag, true) &&
    fastGuard.container &&
    fastGuard.container.isConnected !== false &&
    fastGuard.container.childElementCount > 0 &&
    fastGuard.stationsRef === stations
  ) {
    fastGuard.lastNowMs = nowMs;
    if (_ctx.getPendingOccasionFocus()) focusDailyDeedsShelfIfReady();
    return;
  }

  const container = $("#worshipSections");
  if (!container) return;

  const {
    filters, filterSig, rawCoreStations, rawStandaloneTimed, rawGroupedMafatih, rawAnytimeDeeds, filtered
  } = getMemoizedFilteredSchedule(stations, state.timerFilters);
  const dateKey = getCivilWorshipDayKey(now);

  if (
    isSectionsFastGuardValid(fastGuard, nowMs, dataLoadedFlag) &&
    container.childElementCount > 0 &&
    fastGuard.filterSig === filterSig &&
    fastGuard.dateKey === dateKey &&
    fastGuard.coreRef === rawCoreStations &&
    fastGuard.standaloneRef === rawStandaloneTimed &&
    fastGuard.groupedRef === rawGroupedMafatih &&
    fastGuard.anytimeRef === rawAnytimeDeeds
  ) {
    Object.assign(fastGuard, {
      container, stationsRef: stations, timerFilters: state.timerFilters,
      hijriRef: state.hijri, hijriOffset: state.hijriOffset, lastNowMs: nowMs
    });
    if (_ctx.getPendingOccasionFocus()) focusDailyDeedsShelfIfReady();
    return;
  }

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const { activeNow, upcoming, endedFixed } = WorshipSchedule.partitionStations(now, coreStations);

  const isColdAtomicSwap = Boolean(
    !worshipBootState.sectionsBarrierActive && (
      (container.dataset && (container.dataset.bootSkeleton === "1" || container.dataset.locEmpty === "1")) ||
      container.childElementCount === 0
    )
  );
  const deferSecondary = Boolean(allowDeferSecondary && !worshipBootState.sectionsBarrierActive && canDeferSecondaryRender());

  let activeSortIds = null;
  if (deferSecondary || canDeferSecondaryRender() || worshipCache.groupedMafatihPresorted === false) {
    activeSortIds = new Set(worshipRenderState.openDrawers);
  }
  const sortedGroupedMafatih = getSortedGroupedMafatih(now, nowMs, groupedMafatih, rawGroupedMafatih, filters, activeSortIds);
  const anytimeDeeds = deferSecondary
    ? EMPTY_ATTACHED_DEEDS
    : getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih, coreStations);

  const groupSig = list => list.map(st => {
    const deedIds = (sortedGroupedMafatih.get(st.id) || []).map(d => (d?.id != null ? String(d.id) : "")).join(";");
    const timeMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : "anytime";
    const stDateKey = st.completionDayKey || dateKey;
    return `${st.id}@${timeMs}#${stDateKey}|${st.name}|${deedIds}`;
  }).join(",");
  const nextSignature = `live:${dateKey}|dl:${dataLoadedFlag ? 1 : 0}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${deferSecondary ? "deferred" : anytimeDeeds.map(d => d.id).join(",")}`;

  const untimedWrap = $("#dailyUntimedWrap");
  const expectUntimedVisible = deferSecondary ? true : (anytimeDeeds.length > 0 || !dataLoadedFlag);
  const untimedNeedsSync = Boolean(
    !deferSecondary && untimedWrap && (
      (expectUntimedVisible && (untimedWrap.hidden || !untimedWrap.querySelector(".anytime-shelf"))) ||
      (!expectUntimedVisible && !untimedWrap.hidden)
    )
  );
  const stationNextBoundaryMs = computeStationBoundaryWindow(nowMs, coreStations, groupedMafatih).nextBoundaryMs;
  const cacheNextTransitionMs = Number.isFinite(worshipCache.nextTransitionMs) ? worshipCache.nextTransitionMs : Infinity;
  const nextFastGuard = {
    container, stationsRef: stations, worshipKey: worshipCache.key, worshipRevision: worshipCache.revision,
    timerFilters: state.timerFilters, hijriRef: state.hijri, hijriOffset: state.hijriOffset, coordsRef: state.coords,
    filterSig, dateKey, dataLoaded: dataLoadedFlag, coreRef: rawCoreStations, standaloneRef: rawStandaloneTimed,
    groupedRef: rawGroupedMafatih, anytimeRef: rawAnytimeDeeds, lastNowMs: nowMs,
    nextBoundaryMs: Math.min(stationNextBoundaryMs, cacheNextTransitionMs)
  };
  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0 && !untimedNeedsSync) {
    worshipRenderState.sectionsFastGuard = nextFastGuard;
    if (_ctx.getPendingOccasionFocus()) focusDailyDeedsShelfIfReady();
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  if (worshipBootState.sectionsBarrierActive) {
    cancelDeferredSectionMount();
    worshipRenderState.sectionsFastGuard = null;
    worshipRenderState.sectionsSignature = null;
    renderDailySummary(coreStations, now);
    renderDailyUntimedSidebar(anytimeDeeds);
    renderWorshipBootSkeleton(container);
    return;
  }

  cancelDeferredSectionMount();
  worshipRenderState.sectionsFastGuard = null;
  worshipRenderState.sectionsSignature = null;
  const renderGenAtSchedule = _ctx.getDeferredSectionRenderGen();
  const currentRender = {
    renderGen: renderGenAtSchedule,
    signature: nextSignature,
    fastGuard: nextFastGuard,
    batchesDone: false,
    secondaryDone: !deferSecondary
  };
  inFlightRender = currentRender;
  if (!deferSecondary) renderDailySummary(coreStations, now);

  const existingWraps = isColdAtomicSwap ? new Map() : collectSectionNodes(container, ".w-card-wrap[data-station-id]", "stationId");
  const existingPrayerGroups = isColdAtomicSwap ? new Map() : collectSectionNodes(container, ".prayer-group[data-prayer-group]", "prayerGroup");
  const existingHeads = new Map();
  const existingGrids = new Map();
  const existingSectionDividers = new Map();
  if (!isColdAtomicSwap) {
    for (const ch of container.children) {
      if (ch.classList.contains("sec-title-row") && ch.dataset?.sectionHead) existingHeads.set(ch.dataset.sectionHead, ch);
      else if (ch.classList.contains("two-col-grid") && ch.dataset?.sectionMode) existingGrids.set(ch.dataset.sectionMode, ch);
      else if (ch.classList.contains("worship-section-divider") && ch.dataset?.sectionDivider) existingSectionDividers.set(ch.dataset.sectionDivider, ch);
    }
  }

  const mergedSections = WorshipSchedule.mergeNawafilIntoPrayerSections({ activeNow, upcoming, endedFixed });
  const stationModeById = mergedSections.stationModeById || new Map();
  const groups = [
    { title: "النشطة الآن", icon: "play_circle", items: mergedSections.activeNow, mode: "active" },
    { title: "الأعمال القادمة", icon: "upcoming", items: mergedSections.upcoming, mode: "upcoming" },
    { title: "المنتهية اليوم", icon: "history", items: mergedSections.endedFixed, mode: "ended" }
  ];

  const activeGroupEntries = [];
  const targetFilterHeadMode = mergedSections.activeNow.length ? "active" : (groups.find(g => g.items.length)?.mode || null);
  const toggleBtn = worshipOptionsDisclosureEl ? ensureWorshipOptionsToggleBtn() : null;

  for (const g of groups) {
    if (!g.items.length) continue;
    const divider = activeGroupEntries.length > 0
      ? (existingSectionDividers.get(g.mode) || el("hr", {
        className: "worship-section-divider", dataset: { sectionDivider: g.mode }, "aria-hidden": "true"
      }))
      : null;
    const headRow = existingHeads.get(g.mode) || el("div", { className: "sec-title-row", dataset: { sectionHead: g.mode } });
    let headingEl = headRow.querySelector("h2.sec-title");
    if (!headingEl) {
      headingEl = el("h2", { className: "sec-title" });
      headRow.insertBefore(headingEl, headRow.firstChild || null);
    }
    const mainSpan = headingEl.querySelector(".sec-title-main");
    if (!mainSpan || mainSpan.textContent !== g.title) headingEl.innerHTML = `<span class="sec-title-main">${ic(g.icon, "s18")}${escapeHtml(g.title)}</span>`;

    const isFilterHead = Boolean(toggleBtn && g.mode === targetFilterHeadMode);
    headRow.classList.toggle("sec-title-has-filter", isFilterHead);
    if (isFilterHead) { if (toggleBtn.parentNode !== headRow) headRow.appendChild(toggleBtn); }
    else if (toggleBtn?.parentNode === headRow) toggleBtn.remove();

    const disclosureEl = isFilterHead && worshipOptionsDisclosureEl ? worshipOptionsDisclosureEl : null;
    const grid = existingGrids.get(g.mode) || el("div", { className: "two-col-grid", dataset: { sectionMode: g.mode } });
    activeGroupEntries.push({ g, divider, headRow, disclosureEl, grid });
  }

  if (!deferSecondary) renderDailyUntimedSidebar(anytimeDeeds);

  const takeAndSyncCard = (st, mode, isObligatory, sortedMap) => {
    const existing = existingWraps.get(st.id) || null;
    if (existing) existingWraps.delete(st.id);
    const wrap = syncWorshipCardWrap(existing, st, stationModeById.get(st.id) || mode, st.completionDayKey || dateKey, sortedMap.get(st.id) || EMPTY_ATTACHED_DEEDS, mode);
    const refs = wrap._refs;
    if (!refs || refs.lastIsObligatory !== isObligatory) {
      wrap.classList.toggle("is-obligatory-prayer", isObligatory);
      if (refs) refs.lastIsObligatory = isObligatory;
    }
    return wrap;
  };

  const buildUnitNode = (mode, unit, sortedMap) => {
    if (unit.type === "prayer-group") {
      const { block } = unit;
      const prayerSt = block.prayer;
      const groupEl = existingPrayerGroups.get(prayerSt.id) || el("div", { className: "prayer-group", dataset: { prayerGroup: prayerSt.id } });
      existingPrayerGroups.delete(prayerSt.id);
      groupEl.dataset.sectionMode = mode;
      const preList = Array.isArray(block.preAssociated) ? block.preAssociated : [];
      const postList = Array.isArray(block.postAssociated) ? block.postAssociated : [];
      const buildAssocSlot = (slotName, list) => {
        const actsGrid = groupEl.querySelector(`:scope > .prayer-group-acts[data-slot="${slotName}"]`) || el("div", { className: `prayer-group-acts prayer-group-${slotName}`, dataset: { slot: slotName } });
        reconcileChildOrder(actsGrid, list.map(assocSt => takeAndSyncCard(assocSt, mode, false, sortedMap)));
        return actsGrid;
      };
      groupEl.classList.toggle("has-pre", preList.length > 0);
      groupEl.classList.toggle("has-post", postList.length > 0);
      reconcileChildOrder(groupEl, [
        ...(preList.length ? [buildAssocSlot("pre", preList)] : []),
        takeAndSyncCard(prayerSt, mode, true, sortedMap),
        ...(postList.length ? [buildAssocSlot("post", postList)] : [])
      ]);
      return groupEl;
    }
    const st = unit.st;
    return takeAndSyncCard(st, mode, Boolean(st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id))), sortedMap);
  };

  const collectSectionUnits = g => {
    const units = [];
    for (const block of WorshipSchedule.groupSectionStations(g.items)) {
      if (block.type === "prayer-group") {
        const preLen = Array.isArray(block.preAssociated) ? block.preAssociated.length : 0;
        const postLen = Array.isArray(block.postAssociated) ? block.postAssociated.length : 0;
        units.push({ type: "prayer-group", block, weight: 1 + preLen + postLen });
      } else {
        for (const st of block.items) {
          units.push({ type: "station", st, weight: 1 });
        }
      }
    }
    return units;
  };

  const populateSectionGrid = ({ g, grid }, sortedMap = sortedGroupedMafatih, maxBatchSize = 0) => {
    const units = collectSectionUnits(g);
    let syncUnitCount = units.length;
    if (maxBatchSize > 0 && units.length > 1) {
      syncUnitCount = 0;
      let cardsInBatch = 0;
      while (
        syncUnitCount < units.length &&
        (cardsInBatch === 0 || cardsInBatch + units[syncUnitCount].weight <= maxBatchSize)
      ) {
        cardsInBatch += units[syncUnitCount].weight;
        syncUnitCount += 1;
      }
    }
    const desiredGridChildren = new Array(syncUnitCount);
    for (let i = 0; i < syncUnitCount; i++) {
      desiredGridChildren[i] = buildUnitNode(g.mode, units[i], sortedMap);
    }
    reconcileChildOrder(grid, desiredGridChildren);
    return syncUnitCount < units.length ? { units, unitIdx: syncUnitCount } : null;
  };

  const forEachSectionNode = (entry, fn) => {
    if (entry.divider) fn(entry.divider);
    fn(entry.headRow);
    if (entry.disclosureEl) fn(entry.disclosureEl);
    fn(entry.grid);
  };
  const removeStaleNodes = () => {
    existingWraps.forEach(node => node.remove());
    existingPrayerGroups.forEach(node => node.remove());
  };

  const desiredTopLevel = [];
  const primaryDeferredEntries = [];
  const deferredGroupEntries = [];
  const canDefer = canDeferSecondaryRender();
  const shouldDeferSecondaryGroups = Boolean(canDefer && activeGroupEntries.length > 1);
  activeGroupEntries.forEach((entry, i) => {
    if (shouldDeferSecondaryGroups && i > 0 && (entry.g.mode === "upcoming" || entry.g.mode === "ended")) {
      deferredGroupEntries.push(entry);
    } else {
      forEachSectionNode(entry, node => desiredTopLevel.push(node));
      const overflow = populateSectionGrid(entry, sortedGroupedMafatih, canDefer ? DEFERRED_CARD_BATCH_SIZE : 0);
      if (overflow) {
        primaryDeferredEntries.push({ entry, units: overflow.units, unitIdx: overflow.unitIdx });
      }
    }
  });

  if (isColdAtomicSwap) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < desiredTopLevel.length; i++) frag.appendChild(desiredTopLevel[i]);
    container.replaceChildren(frag);
    if (container.dataset) { delete container.dataset.bootSkeleton; delete container.dataset.locEmpty; }
    syncWorshipOptionsState();
  } else {
    reconcileChildOrder(container, desiredTopLevel);
    syncWorshipOptionsState();
  }

  const queuedEntries = primaryDeferredEntries.concat(
    deferredGroupEntries.map(entry => ({ entry, units: collectSectionUnits(entry.g), unitIdx: 0 }))
  );
  if (queuedEntries.length) {
    let entryIdx = 0;
    const flushNextDeferredBatch = () => {
      _ctx.setDeferredSectionTimerId(null);
      if (inFlightRender !== currentRender || renderGenAtSchedule !== _ctx.getDeferredSectionRenderGen()) return;
      const current = queuedEntries[entryIdx];
      if (!current) return;
      const { entry, units } = current;
      const isFirstBatch = current.unitIdx === 0;
      const batchFrag = document.createDocumentFragment();
      let cardsInBatch = 0;
      while (current.unitIdx < units.length && (cardsInBatch === 0 || cardsInBatch + units[current.unitIdx].weight <= DEFERRED_CARD_BATCH_SIZE)) {
        const unit = units[current.unitIdx++];
        batchFrag.appendChild(buildUnitNode(entry.g.mode, unit, sortedGroupedMafatih));
        cardsInBatch += unit.weight;
      }
      if (isFirstBatch) {
        entry.grid.replaceChildren(batchFrag);
        const mountFrag = document.createDocumentFragment();
        forEachSectionNode(entry, node => mountFrag.appendChild(node));
        container.appendChild(mountFrag);
      } else {
        entry.grid.appendChild(batchFrag);
      }
      if (current.unitIdx >= units.length) entryIdx += 1;
      if (entryIdx < queuedEntries.length) {
        _ctx.setDeferredSectionTimerId(setTimeout(flushNextDeferredBatch, 0));
      } else {
        removeStaleNodes();
        currentRender.batchesDone = true;
        commitInFlightRender(currentRender);
      }
    };
    _ctx.setDeferredSectionTimerId(setTimeout(flushNextDeferredBatch, 0));
  } else {
    removeStaleNodes();
    currentRender.batchesDone = true;
  }
  if (container.dataset) delete container.dataset.snapRestored;

  worshipBootState.firstCardPaintDone = true;
  worshipBootState.pendingSecondaryWork = deferSecondary
    ? () => {
      if (inFlightRender !== currentRender || renderGenAtSchedule !== _ctx.getDeferredSectionRenderGen()) return;
      const deferredAnytime = getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih, coreStations);
      renderDailySummary(coreStations, now);
      renderDailyUntimedSidebar(deferredAnytime);
      finalizeWorshipPaint();
      currentRender.secondaryDone = true;
      commitInFlightRender(currentRender);
    }
    : null;
  if (!deferSecondary) {
    finalizeWorshipPaint();
    commitInFlightRender(currentRender);
  }

  if (focusInsideSections) {
    const target = activeEl && container.contains(activeEl) ? activeEl : container.querySelector(".w-card");
    if (target && document.activeElement !== target) focusElementSafely(target);
  }
}

lazyHooks._timesSections = {
  initTimesSections,
  clearInFlightSectionRender,
  setDrawerOpenState,
  renderDailySummary,
  reconcileChildOrder,
  buildCardFootHtml,
  syncWorshipCardProgressState,
  getDrawerDeedId,
  getDrawerFilterState,
  syncDrawerToggleSummary,
  buildDrawerSig,
  focusDailyDeedsShelfIfReady,
  applyAnytimeShelfOpenState,
  bindAnytimeShelfLayoutSync,
  syncAnytimeShelf,
  renderWorshipSections
};
export { reconcileChildOrder };
