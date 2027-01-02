// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import { fmtCountdown } from "../tz-calc.js";
import * as StateMod from "../state.js";
import * as ShellDomMod from "../shell-dom.js";
import * as CoreAppMod from "../core-app.js";

const { onFirstUserInteraction, transitionContainerSafely, onChromeHeightChange, buildAccessibleButtonLabel } = ShellDomMod;
const { $, el, setTextIfChanged, coreHooks, lazyHooks, OBLIGATORY_PRAYER_IDS, WORSHIP_TOGGLES, state, SVG_SPRITE_HREF, hasResolvedLocation, ic, setSvgIcon, announceStatus, formatArCount, createLazyModuleLoader, notifyBackupDataChanged, safeSetStorageItem, cancelRaf, clearTimer, DAY_MS } = StateMod;
const {
  bootPage,
  fmtTimeWithSeconds,
  getHijriDateKey,
  getIslamicDayKey,
  getCivilWorshipDayKey,
  resolveCivilHijriDate,
  syncHijriRollover,
  getAccordionItems,
  openItemReader,
  openTasbihModal,
  toggleItemCompleteAll,
  syncProgressViews,
  openLocationModal,
  openQiblaDialog,
  openMonthlyTimetableModal,
  syncLocationUI,
  renderTrackerChecklist,
  getItemProgress,
  scheduleDeferredAlertSync,
  clearDeferredAlertTriggers,
  triggerPassiveAlertBoundaryLoad,
  getDeferredAlertBoundaryMs,
  schedulePostPaintIdleWork
} = CoreAppMod;

import WorshipSchedule, {
  worshipCache,
  getCachedBaseTimes,
  resolveCurrentScheduleTimeContext
} from "../worship-core.js";

function getTimesStationsDayKey(now = new Date()) {
  return `${getCivilWorshipDayKey(now)}|${getIslamicDayKey(now)}`;
}

function openTimesDeed(rawItem, { triggerEl = null, dateObj = null, dateKey = null } = {}) {
  if (!rawItem) return;
  const liveCivilKey = getCivilWorshipDayKey();
  const effDateObj = dateObj || resolveCivilHijriDate();
  const effDateKey = (typeof dateKey === "string" && dateKey) || getHijriDateKey(effDateObj) || liveCivilKey;
  const tasbihPresetId = StateMod.getDedicatedTasbihPresetId(rawItem);
  if (tasbihPresetId) {
    const itemId = "m-" + rawItem.id;
    const rawSteps = Array.isArray(rawItem.steps) ? rawItem.steps : [];
    const totalSteps = getAccordionItems(rawSteps, { includeWudu: true, wuduFirst: true }).length;
    openTasbihModal({
      presetId: tasbihPresetId,
      triggerEl,
      autoCloseOnComplete: true,
      onComplete: () => {
        if (!getItemProgress(effDateKey, itemId).done) {
          toggleItemCompleteAll(effDateKey, itemId, totalSteps);
        }
        syncProgressViews(effDateKey);
      }
    });
    return;
  }
  const readerOpts = { triggerEl, from: "times" };
  if (effDateKey && effDateKey !== liveCivilKey) {
    readerOpts.dayKey = effDateKey;
  }
  openItemReader(rawItem, readerOpts);
}

const timesInteractionsLoader = createLazyModuleLoader(() => import("./times-interactions.js"));
const worshipEngineLoader = createLazyModuleLoader(() => import("../worship-engine.js"));
const timesSectionsLoader = createLazyModuleLoader(() => import("./times-sections.js"));
let postHeroBootCtx = null;
let postHeroHydrationStarted = false;
let postHeroHydrationPromise = null;
let timesSectionsInitialized = false;

function getLoadedWorshipEngine() {
  return worshipEngineLoader.get() || lazyHooks._worshipEngine || null;
}

function getLoadedTimesSections() {
  const mod = timesSectionsLoader.get() || lazyHooks._timesSections || null;
  if (mod && !timesSectionsInitialized) {
    timesSectionsInitialized = true;
    mod.initTimesSections(getTimesSectionsCtx());
  }
  return mod;
}

function getLoadedPostHeroModules() {
  const engine = getLoadedWorshipEngine();
  const sections = getLoadedTimesSections();
  return engine && sections ? { engine, sections } : null;
}

function loadPostHeroModules() {
  const ready = getLoadedPostHeroModules();
  if (ready) return Promise.resolve(ready);
  return Promise.all([worshipEngineLoader.load(), timesSectionsLoader.load()])
    .then(([engine, sections]) => {
      if (sections && !timesSectionsInitialized) {
        timesSectionsInitialized = true;
        sections.initTimesSections(getTimesSectionsCtx());
      }
      return { engine, sections };
    });
}

function triggerPostHeroHydration() {
  if (!postHeroHydrationStarted) {
    postHeroHydrationStarted = true;
    postHeroBootCtx?.startCatalogLoad?.();
    if (postHeroBootCtx?.catalogTask && typeof postHeroBootCtx.catalogTask.then === "function") {
      postHeroBootCtx.catalogTask.then(scheduleIncrementalCatalogIndexWarm, () => {});
    }
  }
  const p = loadPostHeroModules();
  postHeroHydrationPromise = p;
  return p;
}

function boundedWait(task, ms) {
  if (!task || typeof task.then !== "function") return Promise.resolve();
  return new Promise(resolve => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimer(timerId);
      resolve();
    };
    const timerId = setTimeout(done, ms);
    task.then(done, done);
  });
}

function isWorshipCacheValid(now = new Date()) {
  const engine = getLoadedWorshipEngine();
  return Boolean(engine && engine.isWorshipCacheValid(now));
}

function buildWorshipStations(now = new Date(), options = null) {
  const engine = getLoadedWorshipEngine();
  return engine ? engine.buildWorshipStations(now, options) : [];
}

function warmWorshipCatalogIndexes() {
  const engine = getLoadedWorshipEngine();
  return engine ? engine.warmWorshipCatalogIndexes() : false;
}

function renderWorshipSections(now, stations, opts) {
  const sections = getLoadedTimesSections();
  if (sections) sections.renderWorshipSections(now, stations, opts);
}

function focusDailyDeedsShelfIfReady() {
  const sections = getLoadedTimesSections();
  if (sections) sections.focusDailyDeedsShelfIfReady();
}

function bindAnytimeShelfLayoutSync() {
  const sections = getLoadedTimesSections();
  if (sections) sections.bindAnytimeShelfLayoutSync();
}
function loadTimesInteractionsModule() {
  return timesInteractionsLoader.load();
}

function runWithTimesInteractions(fn, guard = null) {
  const mod = timesInteractionsLoader.get();
  if (mod) return fn(mod, getTimesInteractionsCtx());
  loadTimesInteractionsModule()
    .then(loaded => {
      if (loaded && (!guard || guard())) fn(loaded, getTimesInteractionsCtx());
    })
    .catch(() => {});
  return undefined;
}

function warmTimesInteractions() {
  if (timesInteractionsLoader.get() || timesInteractionsLoader.isPending()) return;
  if (typeof navigator !== "undefined" && navigator.connection?.saveData) return;
  loadTimesInteractionsModule().catch(() => {});
}

const bindModalWarmup = (...args) => (
  typeof CoreAppMod.bindModalWarmup === "function" ? CoreAppMod.bindModalWarmup(...args) : undefined
);



/* Persistent Hero Clock & In-Place Worship Rendering */
const worshipRenderState = {
  big: null,
  small: null,
  bigKey: null,
  smallKey: null,
  heroFastGuard: null,
  filteredScheduleCache: null,
  sectionsSignature: null,
  sectionsFastGuard: null,
  combinedTimedCache: {
    coreRef: null,
    standaloneRef: null,
    combined: null
  },
  sortedDrawerCache: [],
  filterBarSignature: null,
  toggleSummarySignature: null,
  heroRefs: null,
  anytimeShelfOpen: null,
  openDrawers: new Set(),
  drawerFilters: new Map()
};
const BOOT_IP_BARRIER_MS = 350;
const worshipBootState = {
  locationGateActive: false,
  sectionsBarrierActive: false,
  pendingPostBarrierRender: false,
  initialHydrationPending: false,
  heroCoreStations: null,
  heroCoreDayKey: "",
  firstCardPaintDone: false,
  pendingDeferredLocationReflow: false,
  deferredListenersBound: false,
  pendingSecondaryWork: null
};
let deferredSecondaryPassTimerId = null;
let deferredSectionTimerId = null;
let deferredSectionRenderGen = 0;
let deferredBaseWarmTimerId = null;
let deferredCatalogWarmTimerId = null;

function canDeferSecondaryRender() {
  return Boolean(typeof process === "undefined" && typeof setTimeout === "function");
}
function clearInFlightSectionRender() {
  const sections = timesSectionsLoader.get() || lazyHooks._timesSections || null;
  sections?.clearInFlightSectionRender?.();
}
function cancelDeferredSecondaryPass() {
  deferredSecondaryPassTimerId = clearTimer(deferredSecondaryPassTimerId);
  worshipBootState.pendingSecondaryWork = null;
  clearInFlightSectionRender();
}
function cancelDeferredSectionMount() {
  deferredSectionRenderGen += 1;
  deferredSectionTimerId = clearTimer(deferredSectionTimerId);
  worshipBootState.pendingSecondaryWork = null;
  clearInFlightSectionRender();
}
function cancelPendingColdBootWork() {
  cancelDeferredSectionMount();
  worshipBootState.initialHydrationPending = false;
  deferredBaseWarmTimerId = clearTimer(deferredBaseWarmTimerId);
  deferredCatalogWarmTimerId = clearTimer(deferredCatalogWarmTimerId);
}
function scheduleIncrementalBaseTimesWarm() {
  if (!canDeferSecondaryRender() || worshipCache.baseTimes || deferredBaseWarmTimerId !== null) return;
  if (!hasResolvedLocation(state.location, state.coords)) return;
  deferredBaseWarmTimerId = setTimeout(() => {
    deferredBaseWarmTimerId = null;
    if (hasResolvedLocation(state.location, state.coords) && !worshipCache.baseTimes) {
      getCachedBaseTimes(new Date());
    }
  }, 0);
}
function scheduleIncrementalCatalogIndexWarm() {
  if (!canDeferSecondaryRender() || deferredCatalogWarmTimerId !== null) return;
  if (!state.dataLoaded) return;
  deferredCatalogWarmTimerId = setTimeout(() => {
    deferredCatalogWarmTimerId = null;
    if (state.dataLoaded) warmWorshipCatalogIndexes();
  }, 0);
}

const BIG_CLOCK_SHIMMER_LABEL = "جارٍ تحميل الوقت القادم، اضغط لاختيار المدينة يدوياً";
const MINI_CLOCK_SHIMMER_LABEL = "جارٍ تحميل الصلاة أو العمل التالي، اضغط لاختيار المدينة يدوياً";

function invalidateWorshipSections() {
  cancelDeferredSectionMount();
  worshipRenderState.sectionsSignature = null;
  worshipRenderState.sectionsFastGuard = null;
  worshipRenderState.heroFastGuard = null;
  worshipRenderState.filteredScheduleCache = null;
}

function renderWorshipBootSkeleton(container, options = {}) {
  if (!container) return;
  if (container.dataset) delete container.dataset.locEmpty;
  if ((container.dataset?.bootSkeleton === "1" || container.dataset?.snapRestored === "1") && container.childElementCount > 0) return;
  const skel = el("div", {
    class: "worship-boot-skeleton",
    role: "status",
    "aria-busy": "true",
    "aria-label": "جارٍ تحديد الموقع وتحميل أوقات الصلاة وأعمال اليوم"
  });
  skel.innerHTML =
    `<div class="sec-title-row sec-title-has-filter" data-section-head="active"><h2 class="sec-title"><span class="sec-title-main">${ic("play_circle", "s18")}الأعمال النشطة</span></h2></div>` +
    '<div class="sk worship-boot-skel-card is-tall" aria-hidden="true"></div>' +
    `<div class="sec-title-row" data-section-head="upcoming"><h2 class="sec-title"><span class="sec-title-main">${ic("upcoming", "s18")}الأعمال القادمة</span></h2></div>` +
    '<div class="sk worship-boot-skel-card" aria-hidden="true"></div>' +
    '<div class="sk worship-boot-skel-card" aria-hidden="true"></div>' +
    `<div class="sec-title-row" data-section-head="ended"><h2 class="sec-title"><span class="sec-title-main">${ic("history", "s18")}الأعمال المنتهية</span></h2></div>` +
    '<div class="sk worship-boot-skel-card" aria-hidden="true"></div>' +
    '<div class="sk worship-boot-skel-card" aria-hidden="true"></div>' +
    '<div class="sk worship-boot-skel-card" aria-hidden="true"></div>';
  const activeHead = skel.querySelector?.('[data-section-head="active"]');
  if (activeHead && worshipOptionsDisclosureEl) {
    activeHead.appendChild(ensureWorshipOptionsToggleBtn());
  }
  transitionContainerSafely(
    container,
    () => {
      container.replaceChildren(skel);
      if (container.dataset) container.dataset.bootSkeleton = "1";
    },
    {
      fallbackTargets: [() => $("#locationPillBtn")],
      statusMessage: options.announce ? "جارٍ تحديد الموقع وتحميل أوقات الصلاة" : ""
    }
  );
}

function setHeroShimmer(refs, active) {
  if (!refs) return;
  const nextActive = Boolean(active);
  if (refs.shimmerActive === nextActive) return;
  refs.shimmerActive = nextActive;
  if (refs.heroClock) {
    if (nextActive) refs.heroClock.setAttribute("aria-busy", "true");
    else refs.heroClock.removeAttribute("aria-busy");
  }
  if (refs.bigCard) {
    if (nextActive) {
      refs.bigCard.setAttribute("aria-label", BIG_CLOCK_SHIMMER_LABEL);
      refs.bigCard.setAttribute("data-sk-label", "1");
    } else {
      refs.bigCard.removeAttribute("aria-label");
      refs.bigCard.removeAttribute("data-sk-label");
    }
  }
  if (refs.miniBtn) {
    if (nextActive) {
      refs.miniBtn.setAttribute("aria-label", MINI_CLOCK_SHIMMER_LABEL);
      refs.miniBtn.setAttribute("data-sk-label", "1");
    } else {
      refs.miniBtn.removeAttribute("aria-label");
      refs.miniBtn.removeAttribute("data-sk-label");
    }
  }
  const fields = [refs.bigName, refs.bigCd, refs.smallText, refs.smallCd];
  for (const el of fields) {
    if (!el) continue;
    if (nextActive) {
      el.setAttribute("data-sk", "");
      el.setAttribute("aria-hidden", "true");
      el.textContent = "\u00A0";
    } else {
      el.removeAttribute("data-sk");
      el.removeAttribute("aria-hidden");
    }
  }
  const progCount = $("#dailyProgressCount");
  if (progCount) {
    if (nextActive) {
      progCount.setAttribute("data-sk", "");
      progCount.setAttribute("aria-hidden", "true");
      progCount.textContent = "\u00A0";
    } else if (progCount.hasAttribute("data-sk")) {
      progCount.removeAttribute("data-sk");
      progCount.removeAttribute("aria-hidden");
      if (!hasResolvedLocation()) progCount.textContent = "—";
    }
  }
}

function renderWorshipLocationEmpty(container) {
  if (!container) return;
  runWithTimesInteractions(
    (mod, ctx) => mod.renderWorshipLocationEmpty(container, ctx),
    () => !hasResolvedLocation() && state.locationStatus !== "resolving"
  );
}

let cancelDeferredLocationListeners = null;

function clearDeferredLocationReflowState() {
  worshipBootState.pendingDeferredLocationReflow = false;
  worshipBootState.deferredListenersBound = false;
  if (cancelDeferredLocationListeners) {
    const cancel = cancelDeferredLocationListeners;
    cancelDeferredLocationListeners = null;
    cancel();
  }
}

function flushDeferredLocationReflow() {
  if (!worshipBootState.pendingDeferredLocationReflow) return;
  clearDeferredLocationReflowState();
  invalidateWorshipSections();
  renderWorshipTimes();
}

function scheduleDeferredLocationReflow() {
  worshipBootState.pendingDeferredLocationReflow = true;
  if (hasResolvedLocation() && !worshipBootState.sectionsBarrierActive) {
    const now = new Date();
    state.stationsDayKey = getTimesStationsDayKey(now);
    state.stations = buildWorshipStations(now);
    const coreStations = getCoreStations();
    updateHeroClock(now, coreStations);
    dispatchForegroundAlertCycle(now, coreStations, { syncSw: true, clearOnEmpty: true });
  }
  if (worshipBootState.deferredListenersBound || typeof document === "undefined") return;
  worshipBootState.deferredListenersBound = true;
  cancelDeferredLocationListeners = onFirstUserInteraction(() => {
    cancelDeferredLocationListeners = null;
    flushDeferredLocationReflow();
  }, { quiet: true });
}

function mountHeroClock(heroWrap) {
  if (!$("#bigClockCard", heroWrap) || !$("#miniClockBtn", heroWrap) || !$("#locationPillBtn", heroWrap)) {
    heroWrap.innerHTML = `
      <div class="hero-clock">
        <div class="hero-meta-row">
          <div class="hero-meta-pills">
            <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog">
              <svg class="ms s16" width="16" height="16" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-location_on"/></svg>
              <span class="loc-pill-text" id="locationPillText"></span>
              <svg class="ms s16 loc-pill-chev" width="16" height="16" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-keyboard_arrow_down"/></svg>
            </button>
          </div>
          <div class="hero-meta-actions">
            <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog">
              <svg class="ms s20" width="20" height="20" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-explore"/></svg>
            </button>
          </div>
        </div>
        <button type="button" class="hc-top sl" id="bigClockCard" aria-label="${BIG_CLOCK_SHIMMER_LABEL}" data-sk-label="1">
          <div class="hc-name-wrap">
            <svg class="ms s16" width="16" height="16" aria-hidden="true" id="bigClockIcon"><use href="${SVG_SPRITE_HREF}#ic-auto_awesome"/></svg>
            <div class="hc-name" id="bigClockName" data-sk aria-hidden="true">&nbsp;</div>
          </div>
          <div class="hc-cd" id="bigClockCd" data-sk aria-hidden="true">&nbsp;</div>
        </button>
        <button type="button" class="mini-clock sl" id="miniClockBtn" aria-label="${MINI_CLOCK_SHIMMER_LABEL}" data-sk-label="1">
          <span class="mc-l"><svg class="ms s16" width="16" height="16" aria-hidden="true" id="miniClockIcon"><use href="${SVG_SPRITE_HREF}#ic-mosque"/></svg><span id="miniClockText" data-sk aria-hidden="true">&nbsp;</span></span>
          <span class="mc-cd" id="miniClockCd" data-sk aria-hidden="true">&nbsp;</span>
        </button>
      </div>
    `;
  } else {
    const shell = $(".hero-clock[data-static-shell]", heroWrap);
    if (shell && shell.dataset) delete shell.dataset.staticShell;
  }
  const locPill = $("#locationPillBtn", heroWrap);
  const timetableBtn = $("#monthlyTimetableBtn");
  const qiblaBtn = $("#qiblaBtn", heroWrap);
  const bigCard = $("#bigClockCard", heroWrap);
  const miniBtn = $("#miniClockBtn", heroWrap);
  const stickyMainBtn = $("#stickyClockMainBtn");

  const openHeroEntry = (entry, triggerEl) => {
    if (!hasResolvedLocation()) return openLocationModal(triggerEl);
    if (!entry || !entry.item) return;
    if (entry.item.rawItem) {
      openTimesDeed(entry.item.rawItem, { triggerEl, dateKey: entry.item.completionDayKey });
    } else {
      openStationModal(entry.item, { triggerEl });
    }
  };

  if (locPill) {
    locPill.onclick = () => openLocationModal(locPill);
    bindModalWarmup(locPill, "location");
  }
  if (timetableBtn) {
    timetableBtn.onclick = () => openMonthlyTimetableModal({ triggerEl: timetableBtn });
    bindModalWarmup(timetableBtn, "timetable");
  }
  if (qiblaBtn) {
    qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
    bindModalWarmup(qiblaBtn, "qibla");
  }
  for (const [btn, key] of [[bigCard, "big"], [miniBtn, "small"], [stickyMainBtn, "big"]]) {
    if (btn) btn.onclick = () => openHeroEntry(worshipRenderState[key], btn);
  }

  worshipRenderState.heroRefs = {
    heroClock: $(".hero-clock", heroWrap),
    locPill,
    locPillText: $("#locationPillText", heroWrap),
    timetableBtn,
    qiblaBtn,
    bigCard,
    miniBtn,
    bigIcon: $("#bigClockIcon", heroWrap),
    bigName: $("#bigClockName", heroWrap),
    bigCd: $("#bigClockCd", heroWrap),
    smallIcon: $("#miniClockIcon", heroWrap),
    smallText: $("#miniClockText", heroWrap),
    smallCd: $("#miniClockCd", heroWrap),
    stickyMainBtn,
    stickyIcon: $("#stickyClockIcon"),
    stickyName: $("#stickyClockName"),
    stickyCd: $("#stickyClockCd"),
    shimmerActive: null
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
  worshipRenderState.heroFastGuard = null;
  syncLocationUI();
}

const stickyClockState = {
  initialized: false,
  heroOutOfView: false,
  lastVisible: null,
  appBarH: 56,
  observer: null,
  mq: null
};

function syncStickyClockVisibility() {
  const bar = $("#stickyClockBar");
  if (!bar) return;
  const isCompactViewport = stickyClockState.mq ? stickyClockState.mq.matches : (typeof window !== "undefined" ? window.innerWidth < 1024 : true);
  const shouldShow = Boolean(isCompactViewport && stickyClockState.heroOutOfView);
  if (stickyClockState.lastVisible !== shouldShow) {
    stickyClockState.lastVisible = shouldShow;
    bar.classList.toggle("is-visible", shouldShow);
    bar.setAttribute("aria-hidden", shouldShow ? "false" : "true");
    const keepInert = !shouldShow || Boolean(coreHooks.isAnyOverlayOpen?.());
    if ("inert" in bar) bar.inert = keepInert;
    else if (!keepInert) bar.removeAttribute("inert");
    else bar.setAttribute("inert", "");
    const btn = $("#stickyClockMainBtn", bar);
    if (btn) btn.tabIndex = shouldShow ? 0 : -1;
    ShellDomMod.scheduleChromeHeightSync();
  }
}

function initStickyClockObserver() {
  const bar = $("#stickyClockBar");
  const heroWrap = $("#heroClockWrap");
  if (!bar || !heroWrap) return;

  const { appBarH } = typeof ShellDomMod.getCachedChromeHeights === "function"
    ? ShellDomMod.getCachedChromeHeights()
    : ShellDomMod.syncChromeHeights();
  stickyClockState.appBarH = appBarH;
  stickyClockState.lastVisible = bar.classList.contains("is-visible");

  if (stickyClockState.observer) {
    stickyClockState.observer.disconnect();
    stickyClockState.observer = null;
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function" && !stickyClockState.mq) {
    stickyClockState.mq = window.matchMedia("(max-width: 1023px)");
    stickyClockState.mq.addEventListener?.("change", syncStickyClockVisibility);
  }

  if (!stickyClockState.initialized && typeof window !== "undefined") {
    stickyClockState.initialized = true;
    const onResize = () => {
      ShellDomMod.scheduleChromeHeightSync();
      syncStickyClockVisibility();
    };
    window.addEventListener("resize", onResize, { passive: true });
    onChromeHeightChange(({ appBarH: nextAppBarH } = {}) => {
      if (nextAppBarH && nextAppBarH !== stickyClockState.appBarH) {
        initStickyClockObserver();
      }
    });
  }

  if (typeof IntersectionObserver === "function") {
    stickyClockState.observer = new IntersectionObserver(
      entries => {
        const entry = entries && entries[0];
        if (!entry) return;
        const barHeight = stickyClockState.appBarH || 56;
        stickyClockState.heroOutOfView = !entry.isIntersecting && entry.boundingClientRect.bottom <= barHeight + 4;
        syncStickyClockVisibility();
      },
      {
        root: null,
        rootMargin: `-${appBarH}px 0px 0px 0px`,
        threshold: 0
      }
    );
    stickyClockState.observer.observe(heroWrap);
  }
  syncStickyClockVisibility();
}

function getTimerFilterSig(f) {
  if (!f || typeof f !== "object") return "001110";
  return `${f.nightPrayer ? 1 : 0}${f.nawafil ? 1 : 0}${f.taqibat !== false ? 1 : 0}${f.adhkar !== false ? 1 : 0}${f.fastObligatory !== false ? 1 : 0}${f.fastRecommended ? 1 : 0}`;
}

function getCoreStations(stations = state.stations) {
  return worshipCache.coreStations || (stations || []).filter(s => s && s.isCore);
}

function getMemoizedCombinedTimedStations(rawCoreStations, rawStandaloneTimed) {
  const coreList = Array.isArray(rawCoreStations) ? rawCoreStations : [];
  const standaloneList = Array.isArray(rawStandaloneTimed) ? rawStandaloneTimed : [];
  if (!standaloneList.length) return coreList;
  const cache = worshipRenderState.combinedTimedCache;
  if (cache.coreRef === coreList && cache.standaloneRef === standaloneList && Array.isArray(cache.combined)) {
    return cache.combined;
  }
  const combined = coreList.concat(standaloneList);
  cache.coreRef = coreList;
  cache.standaloneRef = standaloneList;
  cache.combined = combined;
  return combined;
}

function getMemoizedFilteredSchedule(stations = state.stations, filtersInput = state.timerFilters) {
  const filters = WorshipSchedule.normalizeTimerFilters(filtersInput);
  const filterSig = getTimerFilterSig(filters);
  const rawCoreStations = getCoreStations(stations);
  const rawStandaloneTimed = worshipCache.standaloneTimedDeeds || (stations || []).filter(s => s && s.isStandaloneTimed);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));
  const cache = worshipRenderState.filteredScheduleCache;
  if (
    cache &&
    cache.worshipKey === worshipCache.key &&
    cache.worshipRevision === worshipCache.revision &&
    cache.filterSig === filterSig &&
    cache.coreRef === rawCoreStations &&
    cache.standaloneRef === rawStandaloneTimed &&
    cache.groupedRef === rawGroupedMafatih &&
    cache.anytimeRef === rawAnytimeDeeds
  ) {
    return { filters, filterSig, rawCoreStations, rawStandaloneTimed, rawGroupedMafatih, rawAnytimeDeeds, filtered: cache.result };
  }
  const combinedTimedStations = getMemoizedCombinedTimedStations(rawCoreStations, rawStandaloneTimed);
  const filtered = WorshipSchedule.filterWorshipSchedule(combinedTimedStations, rawGroupedMafatih, rawAnytimeDeeds, filters);
  worshipRenderState.filteredScheduleCache = {
    worshipKey: worshipCache.key,
    worshipRevision: worshipCache.revision,
    filterSig,
    coreRef: rawCoreStations,
    standaloneRef: rawStandaloneTimed,
    groupedRef: rawGroupedMafatih,
    anytimeRef: rawAnytimeDeeds,
    result: filtered
  };
  return { filters, filterSig, rawCoreStations, rawStandaloneTimed, rawGroupedMafatih, rawAnytimeDeeds, filtered };
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const nowMs = now.getTime();
  const cachedRefs = worshipRenderState.heroRefs;
  const heroGuard = worshipRenderState.heroFastGuard;
  if (
    heroGuard &&
    cachedRefs &&
    heroGuard.heroRefs === cachedRefs &&
    cachedRefs.bigCard?.isConnected !== false &&
    heroGuard.worshipKey === worshipCache.key &&
    heroGuard.worshipRevision === worshipCache.revision &&
    heroGuard.timerFilters === state.timerFilters &&
    heroGuard.stationsRef === stations &&
    nowMs >= heroGuard.lastNowMs &&
    nowMs < heroGuard.nextHeroBoundaryMs
  ) {
    heroGuard.lastNowMs = nowMs;
    const bigTimeMs = heroGuard.bigItem.time.getTime();
    const smallTimeMs = heroGuard.smallItem.time.getTime();
    const bigDiff = bigTimeMs > nowMs ? bigTimeMs - nowMs : bigTimeMs - nowMs + DAY_MS;
    const smallDiff = smallTimeMs > nowMs ? smallTimeMs - nowMs : smallTimeMs - nowMs + DAY_MS;
    const bigCdText = fmtCountdown(bigDiff);
    setTextIfChanged(cachedRefs.bigCd, bigCdText);
    setTextIfChanged(cachedRefs.stickyCd, bigCdText);
    setTextIfChanged(cachedRefs.smallCd, fmtCountdown(smallDiff));
    return;
  }

  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  if (worshipOptionsOpen) {
    runWithTimesInteractions((mod, ctx) => mod.renderTimerFilterBar(ctx), () => worshipOptionsOpen);
  } else {
    syncWorshipToggleSummary();
  }

  const filteredHeroStations = state.timerFilters
    ? (getMemoizedFilteredSchedule(stations, state.timerFilters)?.filtered?.coreStations
      || WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters).coreStations)
    : stations;

  let nextDeed = null, firstDeed = null;
  let nextPrayer = null, firstPrayer = null;
  const scanStations = list => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s || s.untimed || s.scheduleMode === "anytime" || s.scheduleMode === "excluded" || !s.time) continue;
      if (s.isCore) {
        if (s.heroEligible === false) continue;
      } else if (!s.isStandaloneTimed) {
        continue;
      }
      const t = s.time.getTime();
      if (s.category === "deed") {
        if (!firstDeed || t < firstDeed.time.getTime()) firstDeed = s;
        if (t > nowMs && (!nextDeed || t < nextDeed.time.getTime())) nextDeed = s;
      } else if (s.category === "prayer") {
        if (!firstPrayer || t < firstPrayer.time.getTime()) firstPrayer = s;
        if (t > nowMs && (!nextPrayer || t < nextPrayer.time.getTime())) nextPrayer = s;
      }
    }
  };
  scanStations(filteredHeroStations);
  if (!nextDeed && !firstDeed) scanStations(stations);
  nextDeed = nextDeed || firstDeed;
  nextPrayer = nextPrayer || firstPrayer;
  if (!nextDeed || !nextPrayer) return;

  const diffFromNow = time => (time > now ? time - now : time - now + DAY_MS);
  const pair = [
    { item: nextDeed, diff: diffFromNow(nextDeed.time), icon: "auto_awesome" },
    { item: nextPrayer, diff: diffFromNow(nextPrayer.time), icon: "mosque" }
  ].sort((a, b) => a.diff - b.diff);

  const big = pair[0];
  const small = pair[1];
  worshipRenderState.big = big;
  worshipRenderState.small = small;

  const refs = worshipRenderState.heroRefs;
  setHeroShimmer(refs, false);
  const bigKey = `${big.item.id}|${big.icon}|${big.item.name}`;
  if (worshipRenderState.bigKey !== bigKey) {
    setSvgIcon(refs.bigIcon, big.icon);
    refs.bigName.textContent = big.item.name;
    if (refs.stickyIcon) setSvgIcon(refs.stickyIcon, big.icon);
    if (refs.stickyName) refs.stickyName.textContent = big.item.name;
    worshipRenderState.bigKey = bigKey;
  }

  const smallKey = `${small.item.id}|${small.icon}|${small.item.name}`;
  if (worshipRenderState.smallKey !== smallKey) {
    setSvgIcon(refs.smallIcon, small.icon);
    refs.smallText.textContent = small.item.name;
    worshipRenderState.smallKey = smallKey;
  }

  let nextHeroBoundaryMs = Infinity;
  const deedMs = nextDeed.time.getTime();
  const prayerMs = nextPrayer.time.getTime();
  if (deedMs > nowMs && deedMs < nextHeroBoundaryMs) nextHeroBoundaryMs = deedMs;
  if (prayerMs > nowMs && prayerMs < nextHeroBoundaryMs) nextHeroBoundaryMs = prayerMs;
  if (Number.isFinite(worshipCache.nextTransitionMs) && worshipCache.nextTransitionMs > nowMs && worshipCache.nextTransitionMs < nextHeroBoundaryMs) {
    nextHeroBoundaryMs = worshipCache.nextTransitionMs;
  }
  worshipRenderState.heroFastGuard = {
    heroRefs: refs,
    worshipKey: worshipCache.key,
    worshipRevision: worshipCache.revision,
    timerFilters: state.timerFilters,
    stationsRef: stations,
    bigItem: big.item,
    smallItem: small.item,
    lastNowMs: nowMs,
    nextHeroBoundaryMs
  };

  const bigCdText = fmtCountdown(big.diff);
  setTextIfChanged(refs.bigCd, bigCdText);
  setTextIfChanged(refs.stickyCd, bigCdText);
  setTextIfChanged(refs.smallCd, fmtCountdown(small.diff));
}


let pendingOccasionFocus = null;
let dailyDeedsFocusBound = false;

function requestFocusOccasion({ occasionKey = "", occasionPhase = "" } = {}) {
  pendingOccasionFocus = {
    mode: "occasion",
    occasionKey: String(occasionKey || "").trim(),
    occasionPhase: occasionPhase === "eve" || occasionPhase === "day" ? occasionPhase : ""
  };
  focusDailyDeedsShelfIfReady();
}

function requestFocusDailyDeeds() {
  worshipRenderState.anytimeShelfOpen = true;
  pendingOccasionFocus = { mode: "daily-deeds", occasionKey: "", occasionPhase: "" };
  focusDailyDeedsShelfIfReady();
}

function consumeDailyDeedsFocusTriggers() {
  if (typeof window !== "undefined" && window.location) {
    try {
      const params = new URLSearchParams(window.location.search || "");
      const focusVal = params.get("focus");
      if (focusVal === "occasion" || focusVal === "daily-deeds") {
        const occ = params.get("occ") || "";
        const phase = params.get("phase") || "";
        params.delete("focus");
        params.delete("occ");
        params.delete("phase");
        const nextSearch = params.toString();
        const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash || ""}`;
        window.history?.replaceState?.(null, "", cleanUrl);
        if (focusVal === "occasion" && (occ || phase)) {
          requestFocusOccasion({ occasionKey: occ, occasionPhase: phase });
        } else {
          requestFocusDailyDeeds();
        }
      }
    } catch {}
  }
  if (
    !dailyDeedsFocusBound &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof navigator.serviceWorker?.addEventListener === "function"
  ) {
    dailyDeedsFocusBound = true;
    navigator.serviceWorker.addEventListener("message", e => {
      if (e?.data?.type === "FOCUS_OCCASION") {
        requestFocusOccasion({
          occasionKey: e.data.occasionKey || "",
          occasionPhase: e.data.occasionPhase || ""
        });
      } else if (e?.data?.type === "FOCUS_DAILY_DEEDS") {
        requestFocusDailyDeeds();
      }
    });
  }
}


function isSectionsFastGuardValid(fastGuard, nowMs, dataLoadedFlag, checkStateRefs = false) {
  if (
    !fastGuard ||
    worshipRenderState.sectionsSignature === null ||
    fastGuard.worshipKey !== worshipCache.key ||
    fastGuard.worshipRevision !== worshipCache.revision ||
    fastGuard.dataLoaded !== dataLoadedFlag ||
    nowMs < fastGuard.lastNowMs ||
    nowMs >= fastGuard.nextBoundaryMs
  ) {
    return false;
  }
  if (checkStateRefs && (
    fastGuard.timerFilters !== state.timerFilters ||
    fastGuard.hijriRef !== state.hijri ||
    fastGuard.hijriOffset !== state.hijriOffset
  )) {
    return false;
  }
  return true;
}


function refreshWorshipProgressUI() {
  runWithTimesInteractions((mod, ctx) => mod.refreshWorshipProgressUI(ctx));
}

coreHooks._pas = () => ({
  coreStations: getCoreStations(),
  allStations: worshipCache.stations || state.stations || [],
  baseTimes: worshipCache.baseTimes,
  prevBaseTimes: worshipCache.prevBaseTimes,
  nextBaseTimes: worshipCache.nextBaseTimes,
  nextTransitionMs: worshipCache.nextTransitionMs
});

function dispatchForegroundAlertCycle(now, coreStations, { syncSw = false, passiveNowMs = null, clearOnEmpty = false } = {}) {
  const alertSource = worshipCache.stations || state.stations || coreStations;
  if (typeof lazyHooks.runForegroundAlertCycle === "function") {
    if (syncSw) clearDeferredAlertTriggers();
    lazyHooks.runForegroundAlertCycle(now, alertSource, { syncSw });
  } else if (syncSw) {
    if (worshipBootState.firstCardPaintDone && coreStations.length) {
      scheduleDeferredAlertSync();
    } else if (clearOnEmpty) {
      clearDeferredAlertTriggers();
    }
  } else if (passiveNowMs !== null && passiveNowMs >= getDeferredAlertBoundaryMs()) {
    triggerPassiveAlertBoundaryLoad();
  }
}

function ensureHeroClockMounted(shimmerActive = null) {
  const heroWrap = $("#heroClockWrap");
  if (heroWrap && (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard))) {
    mountHeroClock(heroWrap);
  }
  const refs = worshipRenderState.heroRefs;
  if (shimmerActive !== null) setHeroShimmer(refs, shimmerActive);
  return refs;
}

function refreshMonthlyTimetableIfOpen() {
  const modalRoot = $("#modalRoot");
  if (state.activeModal?.isMonthlyTimetable && modalRoot && !modalRoot.hidden) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
}

function buildBootHeroCoreStations(now = new Date()) {
  if (!state.coords) return [];
  const cachedBase = getCachedBaseTimes(now);
  if (!cachedBase) return [];
  const scheduleCtx = resolveCurrentScheduleTimeContext(now, cachedBase);
  const civilDayKey = getCivilWorshipDayKey(now);
  const nightDayKey = getIslamicDayKey(now) || civilDayKey;
  return WorshipSchedule.buildCoreWorshipStations({
    ...scheduleCtx,
    civilDayKey,
    nightDayKey,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
}

function paintHeroFromCoreStations(now = new Date()) {
  const dayKey = getTimesStationsDayKey(now);
  if (!worshipBootState.heroCoreStations || worshipBootState.heroCoreDayKey !== dayKey) {
    worshipBootState.heroCoreDayKey = dayKey;
    worshipBootState.heroCoreStations = buildBootHeroCoreStations(now);
  }
  if (worshipBootState.heroCoreStations.length) {
    updateHeroClock(now, worshipBootState.heroCoreStations);
    triggerPostHeroHydration();
    return true;
  }
  return false;
}

function runWorshipClockTickTail(now, nowMs, syncSections = false) {
  const coreStations = getCoreStations();
  updateHeroClock(now, coreStations);
  if (syncSections) renderWorshipSections(now, state.stations);
  dispatchForegroundAlertCycle(now, coreStations, { syncSw: false, passiveNowMs: nowMs });
}

function renderWorshipTimes() {
  const skipAlertSync = Boolean(arguments[0] && arguments[0].skipAlertSync);
  if (!hasResolvedLocation()) {
    cancelDeferredSectionMount();
    const refs = ensureHeroClockMounted();
    const container = $("#worshipSections");
    syncLocationUI();
    Object.assign(worshipRenderState, { big: null, small: null, bigKey: null, smallKey: null, heroFastGuard: null });
    const untimedWrap = $("#dailyUntimedWrap");
    if (state.locationStatus === "resolving") {
      setHeroShimmer(refs, true);
      if (container) renderWorshipBootSkeleton(container);
      if (untimedWrap) untimedWrap.hidden = false;
      triggerPostHeroHydration();
    } else {
      setHeroShimmer(refs, false);
      if (untimedWrap) untimedWrap.hidden = true;
      if (refs) {
        setTextIfChanged(refs.bigName, "حدّد موقعك لحساب الأوقات");
        setTextIfChanged(refs.bigCd, "--:--");
        setTextIfChanged(refs.smallText, "اضغط لاختيار مدينتك من القائمة");
        setTextIfChanged(refs.smallCd, "");
      }
      if (container) renderWorshipLocationEmpty(container);
      triggerPostHeroHydration();
      coreHooks.markFirstPaintReady?.();
    }
    return;
  }
  worshipBootState.locationGateActive = false;
  if (worshipBootState.sectionsBarrierActive) {
    worshipBootState.pendingPostBarrierRender = true;
    const now = new Date();
    if (!paintHeroFromCoreStations(now)) ensureHeroClockMounted(true);
    const container = $("#worshipSections");
    if (container) renderWorshipBootSkeleton(container);
    syncLocationUI();
    scheduleIncrementalBaseTimesWarm();
    refreshMonthlyTimetableIfOpen();
    if (!state.renderedTabs.tracker) state.dirtyTabs.tracker = true;
    return;
  }
  worshipBootState.heroCoreStations = null;
  worshipBootState.heroCoreDayKey = "";
  cancelDeferredSecondaryPass();
  cancelDeferredSectionMount();
  clearDeferredLocationReflowState();
  const now = new Date();
  if (!getLoadedPostHeroModules()) {
    if (!paintHeroFromCoreStations(now)) ensureHeroClockMounted(true);
    const container = $("#worshipSections");
    if (container && !worshipBootState.firstCardPaintDone) renderWorshipBootSkeleton(container);
    syncLocationUI();
    const renderGen = deferredSectionRenderGen;
    const modulesTask = triggerPostHeroHydration();
    const catalogWait = (!state.dataLoaded && !worshipBootState.firstCardPaintDone && postHeroBootCtx?.catalogTask)
      ? boundedWait(postHeroBootCtx.catalogTask, BOOT_IP_BARRIER_MS)
      : Promise.resolve();
    worshipBootState.initialHydrationPending = true;
    Promise.all([modulesTask, catalogWait]).then(() => {
      worshipBootState.initialHydrationPending = false;
      bindAnytimeShelfLayoutSync();
      if (renderGen !== deferredSectionRenderGen || worshipBootState.sectionsBarrierActive || !hasResolvedLocation()) return;
      renderWorshipTimes({ skipAlertSync });
    }).catch(() => {
      worshipBootState.initialHydrationPending = false;
    });
    return;
  }
  state.stationsDayKey = getTimesStationsDayKey(now);
  state.stations = buildWorshipStations(now, { deferHiddenSorts: canDeferSecondaryRender() });
  const coreStations = getCoreStations();
  updateHeroClock(now, coreStations);
  const runPostRenderSecondary = () => {
    if (worshipBootState.pendingSecondaryWork) {
      const secondaryWork = worshipBootState.pendingSecondaryWork;
      worshipBootState.pendingSecondaryWork = null;
      secondaryWork();
    }
    if (!skipAlertSync) {
      dispatchForegroundAlertCycle(now, coreStations, { syncSw: true, clearOnEmpty: true });
    }
    refreshMonthlyTimetableIfOpen();
    if (state.renderedTabs.tracker) renderTrackerChecklist(now);
  };
  const schedulePostRenderSecondary = () => {
    const postGen = deferredSectionRenderGen;
    deferredSecondaryPassTimerId = setTimeout(() => {
      deferredSecondaryPassTimerId = null;
      if (postGen !== deferredSectionRenderGen || worshipBootState.sectionsBarrierActive || !hasResolvedLocation()) return;
      runPostRenderSecondary();
    }, 0);
  };
  if (!state.renderedTabs.tracker) state.dirtyTabs.tracker = true;
  if (canDeferSecondaryRender()) {
    const renderGen = deferredSectionRenderGen;
    const stationsSnapshot = state.stations;
    deferredSectionTimerId = setTimeout(() => {
      deferredSectionTimerId = null;
      if (renderGen !== deferredSectionRenderGen || worshipBootState.sectionsBarrierActive || !hasResolvedLocation() || state.stations !== stationsSnapshot) return;
      renderWorshipSections(now, state.stations, { deferSecondary: true });
      schedulePostRenderSecondary();
    }, 0);
    return;
  }
  renderWorshipSections(now, state.stations, { deferSecondary: true });
  runPostRenderSecondary();
}

function tickWorshipClock() {
  if (!hasResolvedLocation() || worshipBootState.locationGateActive) return;
  const now = new Date();
  const nowMs = now.getTime();
  if (worshipBootState.sectionsBarrierActive) {
    paintHeroFromCoreStations(now);
    return;
  }
  if (worshipBootState.pendingDeferredLocationReflow) {
    const hijriRolled = syncHijriRollover(now);
    const dayKey = getTimesStationsDayKey(now);
    if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || !isWorshipCacheValid(now)) {
      state.stationsDayKey = dayKey;
      state.stations = buildWorshipStations(now);
    }
    runWorshipClockTickTail(now, nowMs);
    return;
  }
  const fastGuard = worshipRenderState.sectionsFastGuard;
  if (
    isSectionsFastGuardValid(fastGuard, nowMs, Boolean(state.dataLoaded), true) &&
    state.stations.length > 0 &&
    worshipCache.stations === state.stations &&
    Number.isFinite(worshipCache.validFromMs) &&
    Number.isFinite(worshipCache.nextTransitionMs) &&
    nowMs >= worshipCache.validFromMs &&
    nowMs < worshipCache.nextTransitionMs &&
    fastGuard.coordsRef === state.coords &&
    !pendingOccasionFocus
  ) {
    fastGuard.lastNowMs = nowMs;
    runWorshipClockTickTail(now, nowMs);
    return;
  }
  const hijriRolled = syncHijriRollover(now);
  const dayKey = getTimesStationsDayKey(now);
  if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || !isWorshipCacheValid(now)) {
    renderWorshipTimes();
    return;
  }
  if (deferredSectionTimerId !== null || deferredSecondaryPassTimerId !== null) {
    runWorshipClockTickTail(now, nowMs);
    return;
  }
  runWorshipClockTickTail(now, nowMs, true);
}

const worshipOptionsDisclosureEl = $("#worshipOptionsDisclosure");
const worshipOptionsPanelEl = $("#worshipOptionsPanel");
let worshipOptionsToggleEl = $("#worshipOptionsToggle");
let worshipFilterBtnBadgeEl = worshipOptionsToggleEl?.querySelector?.("#worshipFilterBtnBadge") || $("#worshipFilterBtnBadge");
let worshipOptionsOpen = false;

function handleWorshipOptionsToggleClick() {
  worshipOptionsOpen = !worshipOptionsOpen;
  syncWorshipOptionsState();
  if (worshipOptionsOpen) {
    runWithTimesInteractions((mod, ctx) => mod.renderTimerFilterBar(ctx), () => worshipOptionsOpen);
  }
}

function getFilterAnchorHead(container) {
  if (!container) return null;
  return container.querySelector(':scope > .sec-title-row[data-section-head="active"]')
    || container.querySelector(':scope > .sec-title-row[data-section-head]');
}

function ensureWorshipOptionsToggleBtn() {
  if (worshipOptionsToggleEl) {
    if (!worshipFilterBtnBadgeEl) {
      worshipFilterBtnBadgeEl = worshipOptionsToggleEl.querySelector?.("#worshipFilterBtnBadge") || null;
    }
    if (
      worshipFilterBtnBadgeEl &&
      worshipFilterBtnBadgeEl.parentNode === worshipOptionsToggleEl &&
      typeof worshipOptionsToggleEl.insertBefore === "function" &&
      typeof document !== "undefined" &&
      typeof document.createTextNode === "function"
    ) {
      const prev = worshipFilterBtnBadgeEl.previousSibling;
      if (!prev || prev.nodeType !== 3 || !/\s/.test(prev.nodeValue || "")) {
        worshipOptionsToggleEl.insertBefore(document.createTextNode(" "), worshipFilterBtnBadgeEl);
      }
    }
    if (typeof worshipOptionsToggleEl.onclick !== "function") {
      worshipOptionsToggleEl.onclick = handleWorshipOptionsToggleClick;
    }
    bindModalWarmup(worshipOptionsToggleEl, warmTimesInteractions);
    return worshipOptionsToggleEl;
  }
  const badgeEl = el("span", {
    class: "wo-filter-btn-badge",
    id: "worshipFilterBtnBadge",
    "aria-hidden": "true",
    hidden: true
  }, "0");
  const btn = el("button", {
    type: "button",
    class: "worship-filter-icon-btn sl",
    id: "worshipOptionsToggle",
    "aria-label": "فلترة الأعمال الاختيارية والفضيلة",
    title: "فلترة الأعمال الاختيارية والفضيلة",
    "aria-expanded": "false",
    "aria-controls": "worshipOptionsDisclosure",
    onclick: handleWorshipOptionsToggleClick
  });
  btn.innerHTML = `${ic("tune", "s18")}<span class="wo-filter-btn-label">فلترة</span> `;
  btn.appendChild(badgeEl);
  bindModalWarmup(btn, warmTimesInteractions);
  worshipOptionsToggleEl = btn;
  worshipFilterBtnBadgeEl = badgeEl;
  syncWorshipToggleSummary();
  return btn;
}

function syncWorshipOptionsState() {
  const container = $("#worshipSections");
  const toggleBtn = worshipOptionsToggleEl;

  if (worshipOptionsDisclosureEl) {
    const anchorHead = getFilterAnchorHead(container);
    if (anchorHead && anchorHead.parentNode === container) {
      if (
        worshipOptionsDisclosureEl.parentNode !== container ||
        worshipOptionsDisclosureEl.previousElementSibling !== anchorHead
      ) {
        anchorHead.insertAdjacentElement("afterend", worshipOptionsDisclosureEl);
      }
    }
    worshipOptionsDisclosureEl.hidden = !worshipOptionsOpen;
    worshipOptionsDisclosureEl.classList.toggle("is-open", worshipOptionsOpen);
    if (worshipOptionsPanelEl) worshipOptionsPanelEl.hidden = !worshipOptionsOpen;
  }

  if (toggleBtn) {
    toggleBtn.setAttribute("aria-expanded", String(worshipOptionsOpen));
    toggleBtn.classList.toggle("is-open", worshipOptionsOpen);
  }
}

function syncWorshipToggleSummary() {
  const f = state.timerFilters || {};
  const filterCount = 1 + (f.nightPrayer ? 1 : 0) + (f.nawafil ? 1 : 0) + (f.taqibat ? 1 : 0) + (f.adhkar ? 1 : 0) + (f.fastObligatory ? 1 : 0) + (f.fastRecommended ? 1 : 0);
  const toggleCount = WORSHIP_TOGGLES.reduce((acc, { stateKey }) => acc + (state[stateKey] ? 1 : 0), 0);
  const activeCount = filterCount + toggleCount;
  const btnBadge = worshipFilterBtnBadgeEl
    || worshipOptionsToggleEl?.querySelector?.("#worshipFilterBtnBadge")
    || $("#worshipFilterBtnBadge");
  const summarySig = `${activeCount}|${Boolean(worshipOptionsToggleEl)}|${Boolean(btnBadge)}`;
  if (worshipRenderState.toggleSummarySignature === summarySig) {
    return;
  }
  worshipRenderState.toggleSummarySignature = summarySig;

  const badge = $("#worshipToggleCountBadge");
  if (badge) {
    badge.textContent = `مفعّل (${activeCount})`;
  }

  if (btnBadge) {
    btnBadge.textContent = String(activeCount);
    btnBadge.removeAttribute("data-sk");
    btnBadge.hidden = activeCount === 0;
  }

  if (worshipOptionsToggleEl) {
    worshipOptionsToggleEl.classList.toggle("has-active-filters", activeCount > 0);
    const label = activeCount > 0
      ? buildAccessibleButtonLabel(["فلترة", String(activeCount)], `فلترة الأعمال الاختيارية والفضيلة (${formatArCount(activeCount, { one: "خيار واحد مفعّل", two: "خياران مفعّلان", few: "خيارات مفعّلة", many: "خياراً مفعّلاً", other: "خيار مفعّل" })})`)
      : buildAccessibleButtonLabel(["فلترة"], "فلترة الأعمال الاختيارية والفضيلة");
    worshipOptionsToggleEl.setAttribute("aria-label", label);
    worshipOptionsToggleEl.title = label;
  }
}

let pendingToggleRender = null;
let pendingToggleFullRender = false;
let pendingToggleSkipAlertSync = true;
let pendingToggleRescheduleAlerts = false;
const pendingToggleAlertKeys = new Map();

function cancelPendingToggleRender() {
  if (!pendingToggleRender) return;
  cancelRaf(pendingToggleRender.rafId);
  pendingToggleRender.timerId = clearTimer(pendingToggleRender.timerId);
  pendingToggleRender = null;
}

function flushWorshipToggleRender() {
  pendingToggleRender = null;
  const fullRender = pendingToggleFullRender;
  const skipAlertSync = pendingToggleSkipAlertSync;
  const rescheduleAlerts = pendingToggleRescheduleAlerts;
  const alertEntries = pendingToggleAlertKeys.size ? Array.from(pendingToggleAlertKeys.entries()) : null;
  pendingToggleFullRender = false;
  pendingToggleSkipAlertSync = true;
  pendingToggleRescheduleAlerts = false;
  pendingToggleAlertKeys.clear();

  if (fullRender) {
    renderWorshipTimes({ skipAlertSync: Boolean(skipAlertSync || alertEntries || rescheduleAlerts) });
  } else {
    const now = new Date();
    updateHeroClock(now, getCoreStations());
    renderWorshipSections(now, state.stations);
  }

  if (alertEntries || rescheduleAlerts) {
    const applyAlerts = mod => {
      if (!mod) return;
      let changedAlert = rescheduleAlerts;
      if (alertEntries) {
        for (let i = 0; i < alertEntries.length; i++) {
          const [key, enabled] = alertEntries[i];
          const changed = mod.setAutoSyncedOptionalAlerts(key, enabled);
          if (changed) changedAlert = true;
        }
      }
      if (changedAlert) {
        mod.rescheduleAlertsIfChanged(true, getCoreStations);
      } else if (fullRender) {
        dispatchForegroundAlertCycle(new Date(), getCoreStations(), { syncSw: true });
      }
    };
    const interactionsMod = timesInteractionsLoader.get();
    if (interactionsMod) applyAlerts(interactionsMod);
    else loadTimesInteractionsModule().then(applyAlerts).catch(() => {});
  }
}

function scheduleWorshipToggleRender({ fullRender = false, skipAlertSync = false, alertKey = null, enabled = false, rescheduleAlerts = false } = {}) {
  if (fullRender) {
    pendingToggleFullRender = true;
    if (!skipAlertSync && !alertKey) pendingToggleSkipAlertSync = false;
  }
  if (rescheduleAlerts) pendingToggleRescheduleAlerts = true;
  if (alertKey) pendingToggleAlertKeys.set(alertKey, Boolean(enabled));
  cancelPendingToggleRender();
  if (typeof requestAnimationFrame === "function" && (typeof document === "undefined" || !document.hidden)) {
    const handle = { rafId: null, timerId: null };
    pendingToggleRender = handle;
    handle.rafId = requestAnimationFrame(() => {
      if (pendingToggleRender !== handle) return;
      handle.rafId = null;
      handle.timerId = setTimeout(() => {
        if (pendingToggleRender !== handle) return;
        flushWorshipToggleRender();
      }, 0);
    });
  } else {
    flushWorshipToggleRender();
  }
}

WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey, alertKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    safeSetStorageItem(storageKey, state[stateKey] ? "1" : "0");
    notifyBackupDataChanged();
    syncWorshipToggleSummary();
    if (state.activeModal?.isMonthlyTimetable) {
      lazyHooks.renderMonthlyTimetableBody?.();
    }
    scheduleWorshipToggleRender({
      fullRender: true,
      skipAlertSync: Boolean(alertKey),
      alertKey,
      enabled: state[stateKey]
    });
  };
});
syncWorshipToggleSummary();
syncWorshipOptionsState();

if (worshipOptionsDisclosureEl) {
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape" || !worshipOptionsOpen) return;
    const active = document.activeElement;
    if (
      (active && worshipOptionsDisclosureEl.contains(active)) ||
      (worshipOptionsToggleEl && active === worshipOptionsToggleEl)
    ) {
      worshipOptionsOpen = false;
      syncWorshipOptionsState();
      if (worshipOptionsToggleEl) worshipOptionsToggleEl.focus();
    }
  });
}

function getTimesSectionsCtx() {
  return {
    worshipRenderState,
    worshipBootState,
    timesInteractionsLoader,
    worshipOptionsDisclosureEl,
    getPendingOccasionFocus: () => pendingOccasionFocus,
    getDeferredSectionRenderGen: () => deferredSectionRenderGen,
    setDeferredSectionTimerId: id => { deferredSectionTimerId = id; },
    openTimesDeed,
    openStationModal,
    loadTimesInteractionsModule,
    runWithTimesInteractions,
    warmTimesInteractions,
    getTimesInteractionsCtx,
    getMemoizedFilteredSchedule,
    ensureWorshipOptionsToggleBtn,
    syncWorshipOptionsState,
    canDeferSecondaryRender,
    cancelDeferredSectionMount,
    isSectionsFastGuardValid
  };
}

function getTimesInteractionsCtx() {
  const sec = getLoadedTimesSections();
  const fwd = Object.fromEntries(
    "renderDailySummary getDrawerDeedId getDrawerFilterState buildCardFootHtml syncWorshipCardProgressState syncDrawerToggleSummary buildDrawerSig applyAnytimeShelfOpenState syncAnytimeShelf"
      .split(" ")
      .map(k => [k, (...a) => sec?.[k](...a)])
  );
  return {
    worshipRenderState,
    worshipBootState,
    getPendingOccasionFocus: () => pendingOccasionFocus,
    setPendingOccasionFocus: val => { pendingOccasionFocus = val; },
    getTimerFilterSig,
    syncWorshipToggleSummary,
    getCoreStations,
    getMemoizedFilteredSchedule,
    updateHeroClock,
    renderWorshipSections,
    transitionContainerSafely,
    openTimesDeed,
    invalidateWorshipSections,
    renderWorshipTimes,
    scheduleWorshipToggleRender,
    ...fwd
  };
}

function openStationModal(st, opts = {}) {
  return loadTimesInteractionsModule().then(mod => mod.openStationModal(st, opts));
}

let worshipClockIntervalId = null;

function startWorshipClockInterval() {
  if (worshipClockIntervalId !== null) return worshipClockIntervalId;
  if (document.hidden || !($("#heroClockWrap") || $("#worshipSections"))) return null;
  worshipClockIntervalId = setInterval(tickWorshipClock, 1000);
  return worshipClockIntervalId;
}

Object.assign(coreHooks, {
  getHeroRefs: () => worshipRenderState.heroRefs,
  isWorshipFirstPaintDone: () => worshipBootState.firstCardPaintDone,
  scheduleDeferredLocationReflow,
  renderWorshipTimes,
  tickWorshipClock,
  refreshWorshipProgressUI
});

function armWorshipBootBarrier(bootCtx) {
  postHeroBootCtx = bootCtx || null;
  postHeroHydrationStarted = false;
  postHeroHydrationPromise = null;
  const blockingIpGeoTask = !hasResolvedLocation(state.location, state.coords) && bootCtx && bootCtx.ipGeoTask
    ? bootCtx.ipGeoTask
    : null;
  const blockingCatalogTask = !state.dataLoaded && bootCtx && bootCtx.catalogTask
    ? bootCtx.catalogTask
    : null;
  const blockingTasks = [blockingIpGeoTask, blockingCatalogTask].filter(Boolean);
  const isBrowser = Boolean(
    typeof process === "undefined" &&
    typeof window !== "undefined" &&
    window.location &&
    /^https?:$/.test(window.location.protocol || "") &&
    typeof fetch === "function"
  );
  const useLocationGate = Boolean(isBrowser && blockingIpGeoTask);
  const useSectionsBarrier = Boolean(isBrowser && blockingTasks.length > 0);
  worshipBootState.locationGateActive = useLocationGate;
  worshipBootState.sectionsBarrierActive = useSectionsBarrier;
  worshipBootState.pendingPostBarrierRender = false;
  worshipBootState.initialHydrationPending = false;
  worshipBootState.heroCoreStations = null;
  worshipBootState.heroCoreDayKey = "";
  if (!useSectionsBarrier) return;
  const waitForBootHydration = () => {
    const extra = [];
    if (!state.dataLoaded && postHeroBootCtx?.catalogTask) extra.push(postHeroBootCtx.catalogTask);
    if (postHeroHydrationPromise) extra.push(postHeroHydrationPromise);
    return extra.length ? Promise.all(extra) : Promise.resolve();
  };
  const unifiedBootTask = Promise.all(blockingTasks).then(waitForBootHydration, waitForBootHydration);
  if (blockingIpGeoTask && typeof blockingIpGeoTask.then === "function") {
    blockingIpGeoTask.then(scheduleIncrementalBaseTimesWarm, () => {});
  }
  if (blockingCatalogTask && typeof blockingCatalogTask.then === "function") {
    blockingCatalogTask.then(scheduleIncrementalCatalogIndexWarm, () => {});
  }
  if (useLocationGate) {
    boundedWait(blockingIpGeoTask, BOOT_IP_BARRIER_MS).then(() => {
      if (!worshipBootState.locationGateActive) return;
      worshipBootState.locationGateActive = false;
      if (!hasResolvedLocation(state.location, state.coords) && state.locationStatus === "resolving") {
        state.locationStatus = "failed";
      }
      if (worshipBootState.sectionsBarrierActive) {
        renderWorshipTimes();
      }
    });
  }
  boundedWait(unifiedBootTask, BOOT_IP_BARRIER_MS).then(() => {
    if (!worshipBootState.sectionsBarrierActive) return;
    worshipBootState.locationGateActive = false;
    worshipBootState.sectionsBarrierActive = false;
    worshipBootState.pendingPostBarrierRender = false;
    worshipBootState.heroCoreStations = null;
    worshipBootState.heroCoreDayKey = "";
    invalidateWorshipSections();
    renderWorshipTimes();
  });
}

bootPage({
  pageId: "times",
  parallelIpGeo: true,
  deferCatalogUntilHero: true,
  catalogNeeds: { index: true, schedule: true, buckets: true },
  onBeforeRender(bootCtx) {
    consumeDailyDeedsFocusTriggers();
    armWorshipBootBarrier(bootCtx);
  },
  onRender() {
    renderWorshipTimes();
    state.renderedTabs.times = true;
  },
  onCatalogHydrated() {
    if (worshipBootState.sectionsBarrierActive) {
      worshipBootState.pendingPostBarrierRender = true;
      return;
    }
    if (!getLoadedPostHeroModules() || worshipBootState.initialHydrationPending) return;
    invalidateWorshipSections();
    renderWorshipTimes();
  },
  onAfterBoot() {
    bindAnytimeShelfLayoutSync();
    startWorshipClockInterval();
    if (canDeferSecondaryRender()) {
      schedulePostPaintIdleWork(() => initStickyClockObserver(), 1500, 100);
    } else {
      initStickyClockObserver();
    }
  },
  onVisible({ persisted } = {}) {
    if (worshipBootState.pendingDeferredLocationReflow) {
      flushDeferredLocationReflow();
    } else if (
      hasResolvedLocation() &&
      !worshipBootState.locationGateActive &&
      !worshipBootState.sectionsBarrierActive &&
      !worshipRenderState.sectionsFastGuard &&
      deferredSectionTimerId === null &&
      deferredSecondaryPassTimerId === null
    ) {
      renderWorshipTimes();
    } else {
      tickWorshipClock();
    }
    if (persisted) {
      refreshWorshipProgressUI();
    }
    startWorshipClockInterval();
  },
  onHidden() {
    if (worshipClockIntervalId !== null) {
      clearInterval(worshipClockIntervalId);
      worshipClockIntervalId = null;
    }
    if (pendingToggleRender) {
      cancelPendingToggleRender();
      flushWorshipToggleRender();
    }
    if (worshipBootState.pendingDeferredLocationReflow) {
      flushDeferredLocationReflow();
    }
  },
  onPageHide() {
    cancelPendingColdBootWork();
    cancelDeferredSecondaryPass();
  }
});

export { scheduleDeferredAlertSync, clearDeferredAlertTriggers };
