// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import { fmtCountdown } from "../tz-calc.js";
import * as StateMod from "../state.js";
import * as ShellDomMod from "../shell-dom.js";
import * as CoreAppMod from "../core-app.js";

const { onFirstUserInteraction, transitionContainerSafely, onChromeHeightChange, focusElementSafely, filterHomeDeedsWithQuery, escapeHtml, buildAccessibleButtonLabel } = ShellDomMod;
const { $, el, setTextIfChanged, coreHooks, lazyHooks, OBLIGATORY_PRAYER_IDS, WORSHIP_TOGGLES, state, SHELF_TOOLBAR_MIN_DEEDS, SVG_SPRITE_HREF, hasResolvedLocation, ic, setSvgIcon, announceStatus, formatArCount, AR_DEED_FORMS, createLazyModuleLoader, notifyBackupDataChanged, isDesktopViewport, safeSetStorageItem, cancelRaf, clearTimer, DAY_MS, SHELF_FILTER_KEY } = StateMod;
const {
  bootPage,
  fmtTimeWithSeconds,
  getHijriDateKey,
  getIslamicDayKey,
  getCivilWorshipDayKey,
  resolveCivilHijriDate,
  syncHijriRollover,
  renderProgressBadgeHtml,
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
  normArSearch,
  scheduleDeferredAlertSync,
  clearDeferredAlertTriggers,
  triggerPassiveAlertBoundaryLoad,
  getDeferredAlertBoundaryMs
} = CoreAppMod;

import "../catalog-store.js";
import WorshipSchedule, {
  worshipCache,
  getCachedBaseTimes,
  isWorshipCacheValid,
  resolveCurrentScheduleTimeContext,
  buildWorshipStations,
  warmWorshipCatalogIndexes,
  getStationTotalSteps
} from "../worship-engine.js";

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

function setDrawerOpenState(wrap, toggleBtn, panel, isOpen) {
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

/* Persistent Hero Clock & In-Place Worship Rendering */
const EMPTY_ATTACHED_DEEDS = Object.freeze([]);
const SORTED_DRAWER_CACHE_MAX = 4;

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
const PASS1_DRAWER_STATION_IDS = new Set(["subh", "morning_deeds", "dhuhr", "asr", "maghrib", "isha", "ghuroob", "eve_deeds"]);
const BOOT_IP_BARRIER_MS = 350;
const worshipBootState = {
  locationGateActive: false,
  sectionsBarrierActive: false,
  pendingPostBarrierRender: false,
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
const DEFERRED_CARD_BATCH_SIZE = 4;

function canDeferSecondaryRender() {
  return Boolean(typeof process === "undefined" && typeof setTimeout === "function");
}
function cancelDeferredSecondaryPass() {
  deferredSecondaryPassTimerId = clearTimer(deferredSecondaryPassTimerId);
}
function cancelDeferredSectionMount() {
  deferredSectionRenderGen += 1;
  deferredSectionTimerId = clearTimer(deferredSectionTimerId);
}
function cancelPendingColdBootWork() {
  cancelDeferredSectionMount();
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
  initStickyClockObserver();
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

function renderDailySummary(stations, now = new Date()) {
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

function reconcileChildOrder(parent, desiredChildren) {
  if (desiredChildren.length === 0) {
    while (parent.lastElementChild) {
      parent.lastElementChild.remove();
    }
    return;
  }
  const desiredSet = new Set(desiredChildren);
  for (let i = parent.children.length - 1; i >= 0; i--) {
    const ch = parent.children[i];
    if (!desiredSet.has(ch)) {
      ch.remove();
    }
  }
  for (let i = 0; i < desiredChildren.length; i++) {
    const child = desiredChildren[i];
    const current = parent.children[i] || null;
    if (current !== child) {
      if (typeof parent.moveBefore === "function" && child.isConnected && parent.isConnected) {
        try {
          parent.moveBefore(child, current);
          continue;
        } catch {}
      }
      parent.insertBefore(child, current);
    }
  }
}

function buildCardFootHtml(stMode, sectionMode, dateKey, itemId, totalSteps, prog) {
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

function syncWorshipCardProgressState(wrap, card, footEl, refs, { totalSteps, progDone, footHtml }) {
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

function getDrawerDeedId(deed) {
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

function buildDrawerSig(dateKey, completedCount, attachedDeeds) {
  return `${dateKey}|${completedCount}|${attachedDeeds.map(d => `${d.id}@${d.completionDayKey || dateKey}`).join(",")}`;
}

function syncDrawerToggleSummary(refs, st, attachedDeeds, dateKey, isLoadingShell = false) {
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

function getDrawerFilterState(stationId) {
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
let pendingOccasionFocus = null;
let dailyDeedsFocusBound = false;

function focusDailyDeedsShelfIfReady() {
  if (!pendingOccasionFocus || worshipBootState.sectionsBarrierActive) return false;
  return Boolean(runWithTimesInteractions(
    (mod, ctx) => mod.focusDailyDeedsShelfIfReady(ctx),
    () => Boolean(pendingOccasionFocus && !worshipBootState.sectionsBarrierActive)
  ));
}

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

function isTwoColumnLayout() {
  return isDesktopViewport();
}

function cancelAnytimeShelfBatch(refs, { resetSig = false } = {}) {
  if (ShellDomMod.cancelNodeBatch?.(refs, "cancelBatch") && resetSig) {
    refs.deedSig = null;
  }
}

function applyAnytimeShelfOpenState(shelf, isOpen) {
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

function bindAnytimeShelfLayoutSync() {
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

function syncAnytimeShelf(existingShelf, anytimeDeeds, { isLoadingShell = false, announce = false } = {}) {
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
          const dDone = Boolean(dId && getItemProgress(dateKey, dId).done);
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
        reconcile: reconcileChildOrder,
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

function getMemoizedCombinedTimedStations(rawCoreStations, rawStandaloneTimed) {
  if (!Array.isArray(rawStandaloneTimed) || rawStandaloneTimed.length === 0) {
    return rawCoreStations;
  }
  const cache = worshipRenderState.combinedTimedCache;
  if (
    cache.coreRef === rawCoreStations &&
    cache.standaloneRef === rawStandaloneTimed &&
    Array.isArray(cache.combined)
  ) {
    return cache.combined;
  }
  const combined = [...rawCoreStations, ...rawStandaloneTimed];
  cache.coreRef = rawCoreStations;
  cache.standaloneRef = rawStandaloneTimed;
  cache.combined = combined;
  return combined;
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
  if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
}

function renderWorshipSections(now, stations, { deferSecondary: allowDeferSecondary = false } = {}) {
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
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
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
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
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
  const deferSecondary = Boolean(allowDeferSecondary && isColdAtomicSwap && !worshipBootState.firstCardPaintDone && canDeferSecondaryRender());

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
  worshipRenderState.sectionsFastGuard = {
    container, stationsRef: stations, worshipKey: worshipCache.key, worshipRevision: worshipCache.revision,
    timerFilters: state.timerFilters, hijriRef: state.hijri, hijriOffset: state.hijriOffset, coordsRef: state.coords,
    filterSig, dateKey, dataLoaded: dataLoadedFlag, coreRef: rawCoreStations, standaloneRef: rawStandaloneTimed,
    groupedRef: rawGroupedMafatih, anytimeRef: rawAnytimeDeeds, lastNowMs: nowMs,
    nextBoundaryMs: Math.min(stationNextBoundaryMs, cacheNextTransitionMs)
  };
  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0 && !untimedNeedsSync) {
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  if (worshipBootState.sectionsBarrierActive) {
    cancelDeferredSectionMount();
    renderDailySummary(coreStations, now);
    renderDailyUntimedSidebar(anytimeDeeds);
    renderWorshipBootSkeleton(container);
    return;
  }

  cancelDeferredSectionMount();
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

  const populateSectionGrid = ({ g, grid }, sortedMap = sortedGroupedMafatih) => {
    const units = collectSectionUnits(g);
    const desiredGridChildren = new Array(units.length);
    for (let i = 0; i < units.length; i++) {
      desiredGridChildren[i] = buildUnitNode(g.mode, units[i], sortedMap);
    }
    reconcileChildOrder(grid, desiredGridChildren);
  };

  const desiredTopLevel = [];
  const deferredGroupEntries = [];
  const shouldDeferSecondaryGroups = Boolean(canDeferSecondaryRender() && activeGroupEntries.length > 1);
  activeGroupEntries.forEach((entry, i) => {
    if (shouldDeferSecondaryGroups && i > 0 && (entry.g.mode === "upcoming" || entry.g.mode === "ended")) {
      deferredGroupEntries.push(entry);
    } else {
      if (entry.divider) desiredTopLevel.push(entry.divider);
      desiredTopLevel.push(entry.headRow);
      if (entry.disclosureEl) desiredTopLevel.push(entry.disclosureEl);
      desiredTopLevel.push(entry.grid);
      populateSectionGrid(entry);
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

  if (deferredGroupEntries.length) {
    const sigAtSchedule = nextSignature;
    const queuedEntries = deferredGroupEntries.map(entry => ({ entry, units: collectSectionUnits(entry.g), unitIdx: 0 }));
    let entryIdx = 0;
    const flushNextDeferredBatch = () => {
      deferredSectionTimerId = null;
      if (worshipRenderState.sectionsSignature !== sigAtSchedule) return;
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
        if (entry.divider) mountFrag.appendChild(entry.divider);
        mountFrag.appendChild(entry.headRow);
        if (entry.disclosureEl) mountFrag.appendChild(entry.disclosureEl);
        mountFrag.appendChild(entry.grid);
        container.appendChild(mountFrag);
      } else {
        entry.grid.appendChild(batchFrag);
      }
      if (current.unitIdx >= units.length) entryIdx += 1;
      if (entryIdx < queuedEntries.length) {
        deferredSectionTimerId = setTimeout(flushNextDeferredBatch, 0);
      } else {
        existingWraps.forEach(node => node.remove());
        existingPrayerGroups.forEach(node => node.remove());
      }
    };
    deferredSectionTimerId = setTimeout(flushNextDeferredBatch, 0);
  } else {
    existingWraps.forEach(node => node.remove());
    existingPrayerGroups.forEach(node => node.remove());
  }
  if (container.dataset) delete container.dataset.snapRestored;

  worshipBootState.firstCardPaintDone = true;
  worshipRenderState.sectionsSignature = nextSignature;
  worshipBootState.pendingSecondaryWork = deferSecondary
    ? () => {
      const deferredAnytime = getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih, coreStations);
      renderDailySummary(coreStations, now);
      renderDailyUntimedSidebar(deferredAnytime);
      finalizeWorshipPaint();
    }
    : null;
  if (!deferSecondary) finalizeWorshipPaint();

  if (focusInsideSections) {
    const target = activeEl && container.contains(activeEl) ? activeEl : container.querySelector(".w-card");
    if (target && document.activeElement !== target) focusElementSafely(target);
  }
}

function refreshWorshipProgressUI() {
  runWithTimesInteractions((mod, ctx) => mod.refreshWorshipProgressUI(ctx));
}

coreHooks._pas = () => ({
  coreStations: getCoreStations(),
  allStations: worshipCache.stations || state.stations || [],
  alertSpecials: worshipCache.alertSpecials,
  prevPt: worshipCache.prevBaseTimes?.pt,
  basePt: worshipCache.baseTimes?.pt,
  nextBase: worshipCache.nextBaseTimes,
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
    deferredSecondaryPassTimerId = setTimeout(() => {
      deferredSecondaryPassTimerId = null;
      runPostRenderSecondary();
    }, 0);
  };
  if (!state.renderedTabs.tracker) state.dirtyTabs.tracker = true;
  if (!worshipBootState.firstCardPaintDone && canDeferSecondaryRender()) {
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
  if (canDeferSecondaryRender()) {
    schedulePostRenderSecondary();
    return;
  }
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
  if (deferredSectionTimerId !== null && !worshipBootState.firstCardPaintDone) {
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
          const changed = enabled
            ? mod.autoEnableAlertsForOptionalOptions(key)
            : mod.autoDisableAlertsForOptionalOptions(key);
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

function getTimesInteractionsCtx() {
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
    renderDailySummary,
    getDrawerDeedId,
    getDrawerFilterState,
    buildCardFootHtml,
    syncWorshipCardProgressState,
    syncDrawerToggleSummary,
    buildDrawerSig,
    transitionContainerSafely,
    reconcileChildOrder,
    openTimesDeed,
    applyAnytimeShelfOpenState,
    syncAnytimeShelf,
    invalidateWorshipSections,
    renderWorshipTimes,
    scheduleWorshipToggleRender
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
  worshipBootState.heroCoreStations = null;
  worshipBootState.heroCoreDayKey = "";
  if (!useSectionsBarrier) return;
  const boundedWait = (task, ms) => {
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
  };
  const unifiedBootTask = blockingTasks.length === 1 ? blockingTasks[0] : Promise.all(blockingTasks);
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
    invalidateWorshipSections();
    renderWorshipTimes();
  },
  onAfterBoot() {
    bindAnytimeShelfLayoutSync();
    startWorshipClockInterval();
  },
  onVisible({ persisted } = {}) {
    if (worshipBootState.pendingDeferredLocationReflow) {
      flushDeferredLocationReflow();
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
