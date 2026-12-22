// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import WorshipSchedule from "../worship-schedule.js";
import * as SharedShell from "../shared-shell.js";
import * as StateMod from "../state.js";
import {
  $,
  coreHooks,
  lazyHooks,
  OBLIGATORY_PRAYER_IDS,
  WORSHIP_TOGGLES,
  autoEnableAlertsForOptionalOptions,
  normalizeAlertPrefs,
  state,
  SVG_SPRITE_HREF,
  hasResolvedLocation,
  ic,
  setSvgIcon,
  formatArCount,
  notifyBackupDataChanged,
  isViewportMinWidth
} from "../state.js";
import * as CoreAppMod from "../core-app.js";
import {
  bootPage,
  fmtTimeWithSeconds,
  fmtCountdown,
  escapeHtml,
  getHijriDateKey,
  getIslamicDayKey,
  syncHijriRollover,
  renderProgressBadgeHtml,
  buildAccessibleButtonLabel,
  getAccordionItems,
  openItemModal,
  openLocationModal,
  openQiblaDialog,
  openMonthlyTimetableModal,
  loadAlertSyncModule,
  syncLocationUI,
  renderTrackerChecklist,
  getItemProgress,
  normArSearch,
  getNotifPermission
} from "../core-app.js";

import "../catalog-store.js";
import {
  worshipCache,
  isWorshipCacheValid,
  buildWorshipStations,
  getStationTotalSteps
} from "../worship-engine.js";

const DEDICATED_TASBIH_DEED_PRESET_MAP = Object.freeze({
  145: "ramadan_sahar",
  147: "ramadan_tasbihat10",
  184: "dhulhijjah_tahlil10",
  188: "arafah_tasbihat",
  413: "zahra",
  415: "takbirat3",
  422: "tawhid12",
  429: "basmala_hawqala7",
  467: "istighfar400"
});
const EDUCATIONAL_PROSTRATION_KIND = "تعليمي • سجدة الشكر";
function getEducationalProstrationCards() {
  const items = Array.isArray(state.data) ? state.data : [];
  const cards = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it && it.home_section === "educational_prostration" && Number.isInteger(it.id)) {
      cards.push({
        id: it.id,
        stationId: `edu-m-${it.id}`,
        title: typeof it.title === "string" ? it.title : "",
        kind: EDUCATIONAL_PROSTRATION_KIND
      });
    }
  }
  cards.sort((a, b) => a.id - b.id);
  return cards;
}
function getDedicatedTasbihPresetId(item) {
  if (!item || item.id == null) return null;
  const numId = Number(item.id);
  return Object.hasOwn(DEDICATED_TASBIH_DEED_PRESET_MAP, numId)
    ? DEDICATED_TASBIH_DEED_PRESET_MAP[numId]
    : null;
}

function openTimesDeed(rawItem, { triggerEl = null } = {}) {
  if (!rawItem) return;
  const tasbihPresetId = getDedicatedTasbihPresetId(rawItem);
  const openTasbih = typeof CoreAppMod.openTasbihModal === "function"
    ? CoreAppMod.openTasbihModal
    : coreHooks.openTasbihModal;
  if (tasbihPresetId && typeof openTasbih === "function") {
    const dateKey = getHijriDateKey(state.hijri);
    const itemId = "m-" + rawItem.id;
    const rawSteps = Array.isArray(rawItem.steps) ? rawItem.steps : [];
    const totalSteps = getAccordionItems(rawSteps, { includeWudu: true, wuduFirst: true }).length;
    openTasbih({
      presetId: tasbihPresetId,
      triggerEl,
      autoCloseOnComplete: true,
      onComplete: () => {
        if (!getItemProgress(dateKey, itemId).done) {
          const toggleComplete = typeof CoreAppMod.toggleItemCompleteAll === "function"
            ? CoreAppMod.toggleItemCompleteAll
            : coreHooks.toggleItemCompleteAll;
          if (typeof toggleComplete === "function") {
            toggleComplete(dateKey, itemId, totalSteps);
          }
        }
        const syncViews = typeof CoreAppMod.syncProgressViews === "function"
          ? CoreAppMod.syncProgressViews
          : coreHooks.syncProgressViews;
        if (typeof syncViews === "function") {
          syncViews(dateKey);
        }
      }
    });
    return;
  }
  openItemModal(rawItem, { dateObj: state.hijri, triggerEl, from: "times" });
}

let timesInteractionsMod = null;
let timesInteractionsModPromise = null;
function loadTimesInteractionsModule() {
  if (timesInteractionsMod) return Promise.resolve(timesInteractionsMod);
  if (!timesInteractionsModPromise) {
    timesInteractionsModPromise = import("./times-interactions.js")
      .then(mod => {
        timesInteractionsMod = mod;
        return mod;
      })
      .catch(err => {
        timesInteractionsModPromise = null;
        throw err;
      });
  }
  return timesInteractionsModPromise;
}

const bindModalWarmup = (...args) => (
  typeof CoreAppMod.bindModalWarmup === "function" ? CoreAppMod.bindModalWarmup(...args) : undefined
);

/* Persistent Hero Clock & In-Place Worship Rendering */
const EMPTY_ATTACHED_DEEDS = Object.freeze([]);
const SORTED_DRAWER_CACHE_MAX = 4;

const worshipRenderState = {
  big: null,
  small: null,
  bigKey: null,
  smallKey: null,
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
const PASS1_DRAWER_STATION_IDS = new Set(["subh", "dhuhr", "asr", "maghrib", "isha", "ghuroob", "eve_deeds"]);
const BOOT_IP_BARRIER_MS = 350;
const BOOT_CATALOG_BARRIER_MS = 1200;
const worshipBootState = {
  barrierActive: false,
  pendingPostBarrierRender: false,
  firstCardPaintDone: false,
  pendingDeferredLocationReflow: false,
  deferredListenersBound: false
};

const DEFERRED_INTERACT_EVENTS = ["pointerdown", "keydown", "click"];
const BIG_CLOCK_SHIMMER_LABEL = "جارٍ تحميل الوقت القادم، اضغط لاختيار المدينة يدوياً";
const MINI_CLOCK_SHIMMER_LABEL = "جارٍ تحميل الصلاة أو العمل التالي، اضغط لاختيار المدينة يدوياً";

function transitionContainerSafely(container, renderFn, options = {}) {
  if (typeof SharedShell.transitionContainerSafely === "function") {
    return SharedShell.transitionContainerSafely(container, renderFn, options);
  }
  if (typeof renderFn === "function") renderFn();
  if (options && options.statusMessage && typeof StateMod.announceStatus === "function") {
    StateMod.announceStatus(options.statusMessage, options.statusOptions || {});
  }
}

function replaceChildrenCompat(parent, node) {
  if (typeof parent.replaceChildren === "function") {
    parent.replaceChildren(node);
  } else {
    parent.innerHTML = "";
    parent.appendChild(node);
  }
}

function invalidateWorshipSections() {
  worshipRenderState.sectionsSignature = null;
  worshipRenderState.sectionsFastGuard = null;
}

function renderWorshipBootSkeleton(container, options = {}) {
  if (!container) return;
  if (container.dataset) delete container.dataset.locEmpty;
  if (container.dataset?.bootSkeleton === "1" && container.childElementCount > 0) return;
  const skel = document.createElement("div");
  skel.className = "worship-boot-skeleton";
  skel.setAttribute("role", "status");
  skel.setAttribute("aria-busy", "true");
  skel.setAttribute("aria-label", "جارٍ تحديد الموقع وتحميل أوقات الصلاة وأعمال اليوم");
  skel.innerHTML =
    '<div class="worship-boot-skel-head" aria-hidden="true"></div>' +
    '<div class="worship-boot-skel-card is-tall" aria-hidden="true"></div>' +
    '<div class="worship-boot-skel-head" aria-hidden="true"></div>' +
    '<div class="worship-boot-skel-card" aria-hidden="true"></div>' +
    '<div class="worship-boot-skel-card" aria-hidden="true"></div>' +
    '<div class="worship-boot-skel-card" aria-hidden="true"></div>';
  transitionContainerSafely(
    container,
    () => {
      replaceChildrenCompat(container, skel);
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
  if (refs.heroClock) {
    if (active) refs.heroClock.setAttribute("aria-busy", "true");
    else refs.heroClock.removeAttribute("aria-busy");
  }
  if (refs.bigCard) {
    if (active) {
      refs.bigCard.setAttribute("aria-label", BIG_CLOCK_SHIMMER_LABEL);
      refs.bigCard.setAttribute("data-sk-label", "1");
    } else {
      refs.bigCard.removeAttribute("aria-label");
      refs.bigCard.removeAttribute("data-sk-label");
    }
  }
  if (refs.miniBtn) {
    if (active) {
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
    if (active) {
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
    if (active) {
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
  if (timesInteractionsMod) {
    timesInteractionsMod.renderWorshipLocationEmpty(container, getTimesInteractionsCtx());
    return;
  }
  loadTimesInteractionsModule()
    .then(mod => {
      if (mod && !hasResolvedLocation() && state.locationStatus !== "resolving") {
        mod.renderWorshipLocationEmpty(container, getTimesInteractionsCtx());
      }
    })
    .catch(() => {});
}

function flushDeferredLocationReflow() {
  if (!worshipBootState.pendingDeferredLocationReflow) return;
  worshipBootState.pendingDeferredLocationReflow = false;
  worshipBootState.deferredListenersBound = false;
  invalidateWorshipSections();
  renderWorshipTimes();
}

function scheduleDeferredLocationReflow() {
  worshipBootState.pendingDeferredLocationReflow = true;
  if (worshipBootState.deferredListenersBound || typeof document === "undefined") return;
  worshipBootState.deferredListenersBound = true;
  const onInteract = () => {
    for (const ev of DEFERRED_INTERACT_EVENTS) {
      try { document.removeEventListener(ev, onInteract, true); } catch {}
    }
    flushDeferredLocationReflow();
  };
  for (const ev of DEFERRED_INTERACT_EVENTS) {
    try { document.addEventListener(ev, onInteract, { capture: true, passive: true, once: true }); } catch {}
  }
}

function mountHeroClock(heroWrap) {
  if (!$("#bigClockCard", heroWrap) || !$("#miniClockBtn", heroWrap) || !$("#locationPillBtn", heroWrap)) {
    heroWrap.innerHTML = `
      <div class="hero-clock">
        <div class="hero-meta-row">
          <div class="hero-meta-pills">
            <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog" aria-controls="modalRoot">
              <svg class="ms s16" width="16" height="16" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-location_on"/></svg>
              <span class="loc-pill-text" id="locationPillText"></span>
              <svg class="ms s16 loc-pill-chev" width="16" height="16" aria-hidden="true"><use href="${SVG_SPRITE_HREF}#ic-keyboard_arrow_down"/></svg>
            </button>
          </div>
          <div class="hero-meta-actions">
            <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog" aria-controls="modalRoot">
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
      openTimesDeed(entry.item.rawItem, { triggerEl });
    } else {
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl, previewMode: false });
    }
  };

  locPill.onclick = () => openLocationModal(locPill);
  bindModalWarmup(locPill, "location");
  if (timetableBtn) {
    timetableBtn.onclick = () => openMonthlyTimetableModal({ triggerEl: timetableBtn });
    bindModalWarmup(timetableBtn, "timetable");
  }
  if (qiblaBtn) {
    qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
    bindModalWarmup(qiblaBtn, "qibla");
  }
  bigCard.onclick = () => openHeroEntry(worshipRenderState.big, bigCard);
  miniBtn.onclick = () => openHeroEntry(worshipRenderState.small, miniBtn);
  if (stickyMainBtn) {
    stickyMainBtn.onclick = () => openHeroEntry(worshipRenderState.big, stickyMainBtn);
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
    stickyCd: $("#stickyClockCd")
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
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
    SharedShell.scheduleChromeHeightSync();
  }
}

function initStickyClockObserver() {
  const bar = $("#stickyClockBar");
  const heroWrap = $("#heroClockWrap");
  if (!bar || !heroWrap) return;

  const { appBarH } = typeof SharedShell.getCachedChromeHeights === "function"
    ? SharedShell.getCachedChromeHeights()
    : SharedShell.syncChromeHeights();
  stickyClockState.appBarH = appBarH;
  stickyClockState.lastVisible = null;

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
      SharedShell.scheduleChromeHeightSync();
      syncStickyClockVisibility();
    };
    window.addEventListener("resize", onResize, { passive: true });
    if (typeof SharedShell.onChromeHeightChange === "function") {
      SharedShell.onChromeHeightChange(({ appBarH: nextAppBarH } = {}) => {
        if (nextAppBarH && nextAppBarH !== stickyClockState.appBarH) {
          initStickyClockObserver();
        }
      });
    }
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

function getStandaloneTimedDeeds(stations = state.stations) {
  return worshipCache.standaloneTimedDeeds || (stations || []).filter(s => s && s.isStandaloneTimed);
}

function setTextFast(el, text) {
  if (!el) return;
  if (el.firstChild && el.firstChild.nodeType === 3) {
    if (el.firstChild.nodeValue !== text) el.firstChild.nodeValue = text;
  } else if (el.textContent !== text) {
    el.textContent = text;
  }
}

function scheduleIdleTask(fn, idleTimeout, fallbackDelay) {
  const schedule = () => {
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(fn, { timeout: idleTimeout });
    } else {
      setTimeout(fn, fallbackDelay);
    }
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(schedule);
  } else {
    schedule();
  }
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  if (worshipOptionsOpen) {
    if (timesInteractionsMod) {
      timesInteractionsMod.renderTimerFilterBar(getTimesInteractionsCtx());
    } else {
      loadTimesInteractionsModule()
        .then(mod => {
          if (worshipOptionsOpen && mod) mod.renderTimerFilterBar(getTimesInteractionsCtx());
        })
        .catch(() => {});
    }
  } else {
    syncWorshipToggleSummary();
  }

  const filteredHeroStations = state.timerFilters
    ? WorshipSchedule.filterWorshipSchedule(stations, worshipCache.groupedMafatih || null, [], state.timerFilters).coreStations
    : stations;

  let nextDeed = null, firstDeed = null;
  let nextPrayer = null, firstPrayer = null;
  const nowMs = now.getTime();
  const scanStations = list => {
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.isCore || s.rawItem || s.untimed || s.scheduleMode === "anytime" || s.scheduleMode === "excluded" || s.heroEligible === false || !s.time) continue;
      const t = s.time.getTime();
      if (s.category === "deed") {
        if (!firstDeed) firstDeed = s;
        if (t > nowMs && (!nextDeed || t < nextDeed.time.getTime())) nextDeed = s;
      } else if (s.category === "prayer") {
        if (!firstPrayer) firstPrayer = s;
        if (t > nowMs && (!nextPrayer || t < nextPrayer.time.getTime())) nextPrayer = s;
      }
    }
  };
  scanStations(filteredHeroStations);
  if (!nextDeed && !firstDeed) scanStations(stations);
  nextDeed = nextDeed || firstDeed;
  nextPrayer = nextPrayer || firstPrayer;
  if (!nextDeed || !nextPrayer) return;

  const diffFromNow = time => (time > now ? time - now : time - now + 86400000);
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

  const bigCdText = fmtCountdown(big.diff);
  setTextFast(refs.bigCd, bigCdText);
  setTextFast(refs.stickyCd, bigCdText);
  setTextFast(refs.smallCd, fmtCountdown(small.diff));
}

function getRawAnytimeDeeds(stations = state.stations) {
  return worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));
}

function renderDailySummary(stations, now = new Date()) {
  const bar = $("#dailySummaryBar");
  if (!bar) return;
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const list = Array.isArray(stations) ? stations : [];
  const total = list.length;
  let completed = 0;
  list.forEach(st => {
    if (getItemProgress(dateKey, st.id).done) completed++;
  });
  const pct = total ? Math.round((completed / total) * 100) : 0;
  bar.innerHTML = `${ic("task_alt", "s16")}<span class="hp-label">إنجاز</span><span class="hp-count" id="dailyProgressCount">${completed}/${total}</span>`;
  bar.setAttribute("aria-label", `إنجاز أعمال اليوم: ${completed} من ${total} (${pct}%)`);
  bar.title = `إنجاز اليوم: ${completed}/${total} (${pct}%)`;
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

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = EMPTY_ATTACHED_DEEDS, sectionMode = mode) {
  if (!Array.isArray(attachedDeeds) || attachedDeeds.length === 0) {
    attachedDeeds = EMPTY_ATTACHED_DEEDS;
  }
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

  if (!wrap || !wrap._refs) {
    wrap = document.createElement("div");
    wrap.dataset.stationId = st.id;
    wrap.dataset.itemId = st.id;
    wrap.className = "w-card-wrap";

    const mainRow = document.createElement("div");
    mainRow.className = "w-card-main";

    const card = document.createElement("button");
    card.type = "button";
    card.dataset.stationId = st.id;
    card.dataset.itemId = st.id;
    card.className = "w-card sl focus-inset";

    const topEl = document.createElement("div");
    topEl.className = "w-card-top";
    const textCol = document.createElement("div");
    textCol.style.minWidth = "0";
    const nameEl = document.createElement("div");
    nameEl.className = "w-name";
    const kindEl = document.createElement("div");
    kindEl.className = "w-kind";
    textCol.appendChild(nameEl);
    textCol.appendChild(kindEl);
    topEl.appendChild(textCol);

    const footEl = document.createElement("div");
    footEl.className = "card-prog-foot";

    card.appendChild(topEl);
    card.appendChild(footEl);
    card.onclick = () => {
      const meta = wrap._meta;
      if (!meta || !meta.st) return;
      if (meta.st.rawItem) openTimesDeed(meta.st.rawItem, { triggerEl: card });
      else openStationModal(meta.st, { dateObj: state.hijri, triggerEl: card });
    };

    mainRow.appendChild(card);
    wrap.appendChild(mainRow);
    wrap._refs = {
      mainRow,
      card,
      topEl,
      nameEl,
      kindEl,
      timeBadgeEl: null,
      timeTextNode: null,
      footEl,
      lastFootHtml: "",
      cardSig: "",
      lastAttachedDeeds: null,
      lastIsObligatory: null,
      drawerToggleBtn: null,
      drawerCountEl: null,
      drawerPanel: null,
      drawerList: null,
      drawerSig: ""
    };
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds, mode, sectionMode };
  const refs = wrap._refs;

  wrap.classList.toggle("active-now", isActive);
  wrap.classList.toggle("ended-fixed", isEnded);
  wrap.classList.toggle("is-done", progDone);

  refs.card.classList.toggle("active-now", isActive);
  refs.card.classList.toggle("ended-fixed", isEnded);
  refs.card.classList.toggle("is-done", progDone);
  if (isActive) refs.card.setAttribute("aria-current", "time");
  else refs.card.removeAttribute("aria-current");
  refs.card.dataset.totalSteps = String(totalSteps);

  if (refs.nameEl.textContent !== st.name) refs.nameEl.textContent = st.name;
  const kindStr = st.kind || "";
  if (refs.kindEl.textContent !== kindStr) refs.kindEl.textContent = kindStr;

  if (showTime) {
    if (!refs.timeBadgeEl) {
      const badge = document.createElement("span");
      badge.className = "w-time-badge";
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

  if (refs.lastFootHtml !== footHtml) {
    refs.footEl.innerHTML = footHtml;
    refs.lastFootHtml = footHtml;
  }

  // Contextual Mafatih acts accordion for this core station (or pass-1 stable shell before hydration)
  if (hasDrawer) {
    if (!refs.drawerToggleBtn) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "w-drawer-toggle sl focus-inset";
      toggleBtn.dataset.drawerStation = st.id;
      toggleBtn.setAttribute("aria-controls", `drawer-${st.id}`);
      toggleBtn.innerHTML = `
        <span class="w-drawer-toggle-main">
          ${ic("menu_book", "s16")}
          <span class="w-drawer-toggle-label">أعمال مفاتيح</span>
          <span class="w-drawer-count"></span>
        </span>
        ${ic("keyboard_arrow_down", "s18 w-drawer-chev")}
      `;

      const panel = document.createElement("div");
      panel.className = "w-drawer-panel";
      panel.id = `drawer-${st.id}`;
      const list = document.createElement("ul");
      list.className = "w-drawer-list";
      list.setAttribute("role", "list");
      panel.appendChild(list);

      toggleBtn.onclick = e => {
        if (e) e.stopPropagation();
        if (toggleBtn.disabled) return;
        const sid = toggleBtn.dataset.drawerStation;
        const willOpen = !worshipRenderState.openDrawers.has(sid);
        if (willOpen) worshipRenderState.openDrawers.add(sid);
        else worshipRenderState.openDrawers.delete(sid);
        wrap.classList.toggle("drawer-open", willOpen);
        toggleBtn.setAttribute("aria-expanded", String(willOpen));
        panel.hidden = !willOpen;
        if (willOpen && wrap._meta) {
          populateDrawerListLazy(panel, list, wrap._meta.attachedDeeds, toggleBtn, {
            dateKey: wrap._meta.dateKey,
            stationId: sid
          });
        }
      };

      wrap.appendChild(toggleBtn);
      wrap.appendChild(panel);
      refs.drawerToggleBtn = toggleBtn;
      refs.drawerCountEl = $(".w-drawer-count", toggleBtn);
      refs.drawerPanel = panel;
      refs.drawerList = list;
      refs.drawerSig = "";
    }

    const isLoadingShell = showDrawerShell && attachedDeeds.length === 0;
    refs.drawerToggleBtn.disabled = isLoadingShell;
    refs.drawerToggleBtn.classList.toggle("is-loading", isLoadingShell);
    const completedDrawerCount = syncDrawerToggleSummary(refs, st, attachedDeeds, dateKey, isLoadingShell);
    wrap.classList.toggle("drawer-open", isDrawerOpen);
    refs.drawerToggleBtn.setAttribute("aria-expanded", String(isDrawerOpen));
    refs.drawerPanel.hidden = !isDrawerOpen;

    if (!isLoadingShell) {
      const drawerSig = buildDrawerSig(dateKey, completedDrawerCount, attachedDeeds);
      if (isDrawerOpen && refs.drawerSig !== drawerSig) {
        populateDrawerListLazy(refs.drawerPanel, refs.drawerList, attachedDeeds, refs.drawerToggleBtn, {
          dateKey,
          stationId: st.id
        });
        refs.drawerSig = drawerSig;
      } else if (!isDrawerOpen && refs.drawerSig !== drawerSig) {
        refs.drawerSig = "";
      }
    }
  } else if (refs.drawerToggleBtn) {
    wrap.classList.remove("drawer-open");
    refs.drawerToggleBtn.remove();
    if (refs.drawerPanel) refs.drawerPanel.remove();
    refs.drawerToggleBtn = null;
    refs.drawerCountEl = null;
    refs.drawerPanel = null;
    refs.drawerList = null;
    refs.drawerSig = "";
  }

  refs.cardSig = cardSig;
  refs.lastAttachedDeeds = attachedDeeds;
  return wrap;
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
    const id = getDrawerDeedId(attachedDeeds[i]);
    if (id && getItemProgress(dateKey, id).done) doneCount++;
  }
  return doneCount;
}

function buildDrawerSig(dateKey, completedCount, attachedDeeds) {
  return `${dateKey}|${completedCount}|${attachedDeeds.map(d => d.id).join(",")}`;
}

function syncDrawerToggleSummary(refs, st, attachedDeeds, dateKey, isLoadingShell = false) {
  const completedCount = isLoadingShell ? 0 : countCompletedDrawerDeeds(attachedDeeds, dateKey);
  const countStr = isLoadingShell
    ? "…"
    : (completedCount > 0 ? `${completedCount}/${attachedDeeds.length}` : String(attachedDeeds.length));
  if (refs.drawerCountEl && refs.drawerCountEl.textContent !== countStr) {
    refs.drawerCountEl.textContent = countStr;
  }
  const toggleAriaLabel = isLoadingShell
    ? buildAccessibleButtonLabel(["أعمال مفاتيح", "جارٍ التحميل"], st && st.name ? `لوقت ${st.name}` : "")
    : buildAccessibleButtonLabel(
        ["أعمال مفاتيح", completedCount > 0 ? `${completedCount} من ${attachedDeeds.length} مكتمل` : countStr],
        st && st.name ? `لوقت ${st.name}` : ""
      );
  if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
    refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
  }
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
  if (timesInteractionsMod) {
    timesInteractionsMod.populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, opts, getTimesInteractionsCtx());
    return;
  }
  loadTimesInteractionsModule()
    .then(mod => {
      if (!mod) return;
      if (opts.stationId && !worshipRenderState.openDrawers.has(opts.stationId)) return;
      mod.populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, opts, getTimesInteractionsCtx());
    })
    .catch(() => {});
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
  if (!pendingOccasionFocus || worshipBootState.barrierActive) return false;
  if (timesInteractionsMod) {
    return timesInteractionsMod.focusDailyDeedsShelfIfReady(getTimesInteractionsCtx());
  }
  loadTimesInteractionsModule()
    .then(mod => {
      if (mod && pendingOccasionFocus && !worshipBootState.barrierActive) {
        mod.focusDailyDeedsShelfIfReady(getTimesInteractionsCtx());
      }
    })
    .catch(() => {});
  return false;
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
  return typeof SharedShell?.isDesktopViewport === "function"
    ? SharedShell.isDesktopViewport()
    : isViewportMinWidth(1024);
}

function applyAnytimeShelfOpenState(shelf, isOpen) {
  if (!shelf || !shelf._refs) return;
  const { toggleBtn, panel } = shelf._refs;
  const nextOpen = Boolean(isOpen);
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
  if (typeof SharedShell?.subscribeDesktopViewport === "function") {
    if (SharedShell.subscribeDesktopViewport(onChange)) {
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

const SHELF_FILTER_KEY = "__anytime_shelf__";
const SHELF_TOOLBAR_MIN_DEEDS = 6;

function ensureAnytimeShelfToolbar(shelf, anytimeDeeds, { isLoadingShell = false } = {}) {
  if (!shelf || !shelf._refs) return;
  const refs = shelf._refs;
  const showShelfToolbar = !isLoadingShell && Array.isArray(anytimeDeeds) && anytimeDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  if (!showShelfToolbar) {
    if (refs.toolbar) {
      refs.toolbar._debouncedNotify?.cancel?.();
      refs.toolbar.remove();
      refs.toolbar = null;
    }
    const shelfFilter = worshipRenderState.drawerFilters.get(SHELF_FILTER_KEY);
    if (shelfFilter) {
      shelfFilter.query = "";
      shelfFilter.remainingOnly = false;
    }
    return;
  }
  if (refs.panel.hidden) return;
  if (timesInteractionsMod) {
    timesInteractionsMod.syncAnytimeShelfToolbar(shelf, anytimeDeeds, getTimesInteractionsCtx());
  } else {
    loadTimesInteractionsModule()
      .then(mod => {
        if (mod) mod.syncAnytimeShelfToolbar(shelf, anytimeDeeds, getTimesInteractionsCtx());
      })
      .catch(() => {});
  }
}

function bindAnytimeShelfToggle(shelf, toggleBtn) {
  toggleBtn.onclick = () => {
    if (toggleBtn.disabled) return;
    const currentOpen = worshipRenderState.anytimeShelfOpen === null
      ? isTwoColumnLayout()
      : Boolean(worshipRenderState.anytimeShelfOpen);
    const nextOpen = !currentOpen;
    worshipRenderState.anytimeShelfOpen = nextOpen;
    applyAnytimeShelfOpenState(shelf, nextOpen);
    if (nextOpen) {
      syncAnytimeShelf(shelf, worshipRenderState.lastAnytimeDeeds || [], { isLoadingShell: false });
    }
  };
}

function syncAnytimeShelf(existingShelf, anytimeDeeds, { isLoadingShell = false } = {}) {
  bindAnytimeShelfLayoutSync();
  let shelf = existingShelf;
  if (shelf && !shelf._refs) {
    const toggleBtn = $("#anytimeShelfToggle", shelf);
    const countEl = $("#anytimeShelfCount", shelf);
    const panel = $("#anytimeShelfPanel", shelf);
    const grid = panel ? $(".anytime-shelf-grid", panel) : null;
    if (toggleBtn && panel && grid) {
      if (shelf.dataset && "staticShell" in shelf.dataset) {
        delete shelf.dataset.staticShell;
      }
      bindAnytimeShelfToggle(shelf, toggleBtn);
      shelf._refs = {
        toggleBtn,
        countEl,
        panel,
        grid,
        deedSig: null,
        toolbar: null
      };
    }
  }
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf daily-untimed-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl focus-inset";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span class="anytime-shelf-text">
          <span class="anytime-shelf-title">أعمال ومناسبات اليوم</span>
          <span class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</span>
        </span>
      </span>
      <span class="anytime-shelf-right">
        <span class="anytime-shelf-badge" id="anytimeShelfCount"></span>
        ${ic("keyboard_arrow_down", "s20 anytime-shelf-chev")}
      </span>
    `;

    const heading = document.createElement("h2");
    heading.className = "anytime-shelf-heading";
    heading.appendChild(toggleBtn);

    const panel = document.createElement("div");
    panel.className = "anytime-shelf-panel";
    panel.id = "anytimeShelfPanel";
    panel.hidden = true;

    const grid = document.createElement("div");
    grid.className = "anytime-shelf-grid";
    panel.appendChild(grid);

    bindAnytimeShelfToggle(shelf, toggleBtn);

    shelf.appendChild(heading);
    shelf.appendChild(panel);
    shelf._refs = {
      toggleBtn,
      countEl: $("#anytimeShelfCount", toggleBtn),
      panel,
      grid,
      deedSig: null,
      toolbar: null
    };
  }

  const refs = shelf._refs;
  refs.toggleBtn.disabled = Boolean(isLoadingShell);
  shelf.classList.toggle("is-loading", Boolean(isLoadingShell));
  const isOpen = isLoadingShell
    ? false
    : (worshipRenderState.anytimeShelfOpen === null
      ? isTwoColumnLayout()
      : Boolean(worshipRenderState.anytimeShelfOpen));
  applyAnytimeShelfOpenState(shelf, isOpen);
  const badgeText = isLoadingShell
    ? "…"
    : formatArCount(anytimeDeeds.length, {
      one: "عمل واحد",
      two: "عملان",
      few: "أعمال",
      many: "عملاً",
      other: "عمل"
    });
  if (refs.countEl && refs.countEl.textContent !== badgeText) {
    refs.countEl.textContent = badgeText;
  }

  ensureAnytimeShelfToolbar(shelf, anytimeDeeds, { isLoadingShell });
  if (!isLoadingShell && refs.panel.hidden) {
    refs.deedSig = null;
    return shelf;
  }

  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  const shelfFilter = getDrawerFilterState(SHELF_FILTER_KEY);
  const showShelfToolbar = !isLoadingShell && anytimeDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  const shelfQuery = showShelfToolbar && shelfFilter.query ? normArSearch(shelfFilter.query) : "";
  const shelfRemainingOnly = showShelfToolbar && Boolean(shelfFilter.remainingOnly);
  const visibleDeeds = isLoadingShell ? [] : anytimeDeeds.filter(deed => {
    const dId = deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : "");
    if (shelfRemainingOnly && dId && getItemProgress(dateKey, dId).done) return false;
    if (shelfQuery) {
      const hay = timesInteractionsMod
        ? timesInteractionsMod.getShelfDeedSearchHay(deed)
        : normArSearch(`${deed.name || ""} ${deed.kind || ""}`);
      if (!hay.includes(shelfQuery)) return false;
    }
    return true;
  });
  const emptyMode = (!isLoadingShell && visibleDeeds.length === 0 && anytimeDeeds.length > 0)
    ? (shelfQuery ? "search" : (shelfRemainingOnly ? "rem" : "empty"))
    : "";
  const deedSig = isLoadingShell
    ? "__loading__"
    : `${anytimeDeeds.length}|${visibleDeeds.map(d => d.id).join(",")}|${emptyMode}`;
  if (refs.deedSig !== deedSig) {
    if (isLoadingShell) {
      reconcileChildOrder(refs.grid, []);
    } else if (visibleDeeds.length === 0 && anytimeDeeds.length > 0 && timesInteractionsMod) {
      const emptyEl = timesInteractionsMod.buildShelfEmptyNode(
        shelf,
        anytimeDeeds,
        { isLoadingShell, shelfQuery, shelfRemainingOnly, shelfFilter },
        getTimesInteractionsCtx()
      );
      reconcileChildOrder(refs.grid, [emptyEl]);
    } else {
      const existingBtns = new Map();
      const existingHeaders = new Map();
      for (let i = 0; i < refs.grid.children.length; i++) {
        const child = refs.grid.children[i];
        if (child.classList.contains("shelf-deed-btn") && child.dataset.itemId) {
          existingBtns.set(child.dataset.itemId, child);
        } else if (child.classList.contains("shelf-group-title") && child.dataset.shelfSection) {
          existingHeaders.set(child.dataset.shelfSection, child);
        }
      }
      const sectionDefs = WorshipSchedule.DAILY_UNTIMED_SECTIONS || [];
      const bucketed = new Map();
      for (let i = 0; i < sectionDefs.length; i++) {
        bucketed.set(sectionDefs[i].key, []);
      }
      for (let i = 0; i < visibleDeeds.length; i++) {
        const deed = visibleDeeds[i];
        const secKey = typeof WorshipSchedule.getDailyUntimedSection === "function"
          ? WorshipSchedule.getDailyUntimedSection(deed)
          : "today";
        if (!bucketed.has(secKey)) bucketed.set(secKey, []);
        bucketed.get(secKey).push(deed);
      }
      const desiredNodes = [];
      for (let s = 0; s < sectionDefs.length; s++) {
        const secDef = sectionDefs[s];
        const secDeeds = bucketed.get(secDef.key) || [];
        if (!secDeeds.length) continue;
        let headEl = existingHeaders.get(secDef.key);
        if (headEl) {
          existingHeaders.delete(secDef.key);
        } else {
          headEl = document.createElement("div");
          headEl.className = "shelf-group-title";
          headEl.dataset.shelfSection = secDef.key;
          headEl.setAttribute("role", "heading");
          headEl.setAttribute("aria-level", "3");
        }
        const countLabel = String(secDeeds.length);
        if (!headEl._refs) {
          const labelSpan = document.createElement("span");
          labelSpan.className = "shelf-group-label";
          const countSpan = document.createElement("span");
          countSpan.className = "shelf-group-count";
          headEl.appendChild(labelSpan);
          headEl.appendChild(countSpan);
          headEl._refs = { labelSpan, countSpan };
        }
        if (headEl._refs.labelSpan.textContent !== secDef.label) {
          headEl._refs.labelSpan.textContent = secDef.label;
        }
        if (headEl._refs.countSpan.textContent !== countLabel) {
          headEl._refs.countSpan.textContent = countLabel;
        }
        desiredNodes.push(headEl);
        for (let i = 0; i < secDeeds.length; i++) {
          const deed = secDeeds[i];
          const dId = deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : "");
          const dDone = Boolean(dId && getItemProgress(dateKey, dId).done);
          const titleStr = deed.name || "";
          const pillStr = deed.isMonthly
            ? "شهري"
            : (deed.isOccasion ? "مناسبة اليوم" : (deed.isWeekly ? "أسبوعي" : "يومي"));
          const kindStr = deed.kind || "";
          let btn = dId ? existingBtns.get(dId) : null;
          if (btn && btn._refs) {
            existingBtns.delete(dId);
            const b = btn._refs;
            b.deed = deed;
            btn.classList.toggle("is-done", dDone);
            if (dDone) btn.setAttribute("aria-label", `${titleStr} — مكتمل`);
            else btn.removeAttribute("aria-label");
            if (b.titleEl.textContent !== titleStr) b.titleEl.textContent = titleStr;
            if (b.pillEl.textContent !== pillStr) b.pillEl.textContent = pillStr;
            if (kindStr) {
              if (!b.kindEl) {
                b.kindEl = document.createElement("span");
                b.metaEl.appendChild(b.kindEl);
              }
              if (b.kindEl.textContent !== kindStr) b.kindEl.textContent = kindStr;
            } else if (b.kindEl) {
              b.kindEl.remove();
              b.kindEl = null;
            }
          } else {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "shelf-deed-btn sl" + (dDone ? " is-done" : "");
            if (dId) btn.dataset.itemId = dId;
            if (dDone) btn.setAttribute("aria-label", `${titleStr} — مكتمل`);
            const titleEl = document.createElement("span");
            titleEl.className = "shelf-deed-title";
            titleEl.textContent = titleStr;
            const metaEl = document.createElement("span");
            metaEl.className = "shelf-deed-meta";
            const pillEl = document.createElement("span");
            pillEl.className = "shelf-deed-pill";
            pillEl.textContent = pillStr;
            metaEl.appendChild(pillEl);
            let kindEl = null;
            if (kindStr) {
              kindEl = document.createElement("span");
              kindEl.textContent = kindStr;
              metaEl.appendChild(kindEl);
            }
            btn.appendChild(titleEl);
            btn.appendChild(metaEl);
            btn._refs = { titleEl, metaEl, pillEl, kindEl, deed };
            btn.onclick = () => {
              const cur = btn._refs && btn._refs.deed;
              if (cur && cur.rawItem) openTimesDeed(cur.rawItem, { triggerEl: btn });
            };
          }
          desiredNodes.push(btn);
        }
      }
      reconcileChildOrder(refs.grid, desiredNodes);
    }
    refs.deedSig = deedSig;
  } else if (!isLoadingShell && refs.grid) {
    refs.grid.querySelectorAll(".shelf-deed-btn[data-item-id]").forEach(btn => {
      const dId = btn.dataset.itemId;
      const dDone = Boolean(dId && getItemProgress(dateKey, dId).done);
      btn.classList.toggle("is-done", dDone);
      const titleText = btn.querySelector(".shelf-deed-title")?.textContent || "";
      if (dDone) btn.setAttribute("aria-label", `${titleText} — مكتمل`);
      else btn.removeAttribute("aria-label");
    });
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

function computeNextSectionBoundaryMs(nowMs, coreStations, groupedMafatih) {
  let nextBoundary = Infinity;
  const inspect = st => {
    if (!st || st.untimed || st.scheduleMode === "anytime") return;
    const startMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : NaN;
    if (!Number.isFinite(startMs)) return;
    const endRaw = st.endTime && typeof st.endTime.getTime === "function" ? st.endTime.getTime() : NaN;
    const endMs = Number.isFinite(endRaw) ? endRaw : startMs;
    if (nowMs < startMs && startMs < nextBoundary) {
      nextBoundary = startMs;
    } else if (nowMs <= endMs) {
      const endTransition = endMs + 1;
      if (endTransition > nowMs && endTransition < nextBoundary) {
        nextBoundary = endTransition;
      }
    }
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
  return nextBoundary;
}

function computeDrawerBoundaryWindow(nowMs, groupedMafatih) {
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
  if (groupedMafatih && typeof groupedMafatih.forEach === "function") {
    groupedMafatih.forEach(list => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const st = list[i];
        if (!st || st.untimed || st.scheduleMode === "anytime") continue;
        const startMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : NaN;
        if (!Number.isFinite(startMs)) continue;
        inspectBoundary(startMs);
        const endRaw = st.endTime && typeof st.endTime.getTime === "function" ? st.endTime.getTime() : NaN;
        const endMs = Number.isFinite(endRaw) ? endRaw : startMs;
        inspectBoundary(endMs + 1);
      }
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

function getSortedGroupedMafatih(now, nowMs, groupedMafatih, rawGroupedMafatih, filters) {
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

  const { validFromMs, nextBoundaryMs } = computeDrawerBoundaryWindow(nowMs, groupedMafatih);
  const canReusePresorted = (
    rawGroupedMafatih === worshipCache.groupedMafatih &&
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

function renderWorshipSections(now, stations) {
  const container = $("#worshipSections");
  if (!container) return;

  const nowMs = now && typeof now.getTime === "function" ? now.getTime() : Date.now();

  const rawCoreStations = getCoreStations(stations);
  const rawStandaloneTimed = getStandaloneTimedDeeds(stations);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = getRawAnytimeDeeds(stations);

  const filters = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
  const filterSig = getTimerFilterSig(filters);
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(now);
  const dataLoadedFlag = Boolean(state.dataLoaded);

  const fastGuard = worshipRenderState.sectionsFastGuard;
  if (
    fastGuard &&
    worshipRenderState.sectionsSignature !== null &&
    container.childElementCount > 0 &&
    fastGuard.worshipKey === worshipCache.key &&
    fastGuard.worshipRevision === worshipCache.revision &&
    fastGuard.filterSig === filterSig &&
    fastGuard.dateKey === dateKey &&
    fastGuard.dataLoaded === dataLoadedFlag &&
    fastGuard.coreRef === rawCoreStations &&
    fastGuard.standaloneRef === rawStandaloneTimed &&
    fastGuard.groupedRef === rawGroupedMafatih &&
    fastGuard.anytimeRef === rawAnytimeDeeds &&
    nowMs >= fastGuard.lastNowMs &&
    nowMs < fastGuard.nextBoundaryMs
  ) {
    fastGuard.lastNowMs = nowMs;
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
    return;
  }

  const combinedTimedStations = getMemoizedCombinedTimedStations(rawCoreStations, rawStandaloneTimed);
  const filtered = WorshipSchedule.filterWorshipSchedule(combinedTimedStations, rawGroupedMafatih, rawAnytimeDeeds, filters);

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const sortedGroupedMafatih = getSortedGroupedMafatih(now, nowMs, groupedMafatih, rawGroupedMafatih, filters);
  const anytimeDeeds = getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih, coreStations);

  const { activeNow, upcoming, endedFixed } = WorshipSchedule.partitionStations(now, coreStations);
  const groupSig = list => list.map(st => {
    const deedIds = (sortedGroupedMafatih.get(st.id) || []).map(d => (d && d.id != null ? String(d.id) : "")).join(";");
    const timeMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : "anytime";
    return `${st.id}@${timeMs}|${st.name}|${deedIds}`;
  }).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `live:${dateKey}|dl:${dataLoadedFlag ? 1 : 0}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

  const untimedWrap = $("#dailyUntimedWrap");
  const expectUntimedVisible = anytimeDeeds.length > 0 || !dataLoadedFlag;
  const untimedNeedsSync = Boolean(
    untimedWrap && (
      (expectUntimedVisible && (untimedWrap.hidden || !untimedWrap.querySelector(".anytime-shelf"))) ||
      (!expectUntimedVisible && !untimedWrap.hidden)
    )
  );
  worshipRenderState.sectionsFastGuard = {
    worshipKey: worshipCache.key,
    worshipRevision: worshipCache.revision,
    filterSig,
    dateKey,
    dataLoaded: dataLoadedFlag,
    coreRef: rawCoreStations,
    standaloneRef: rawStandaloneTimed,
    groupedRef: rawGroupedMafatih,
    anytimeRef: rawAnytimeDeeds,
    lastNowMs: nowMs,
    nextBoundaryMs: computeNextSectionBoundaryMs(nowMs, coreStations, groupedMafatih)
  };
  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0 && !untimedNeedsSync) {
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  renderDailySummary(coreStations, now);

  if (worshipBootState.barrierActive) {
    renderDailyUntimedSidebar(anytimeDeeds);
    renderWorshipBootSkeleton(container);
    return;
  }

  const isColdAtomicSwap = Boolean(
    (container.dataset && (container.dataset.bootSkeleton === "1" || container.dataset.locEmpty === "1")) ||
    container.childElementCount === 0
  );

  const existingWraps = new Map();
  const existingPrayerGroups = new Map();
  const existingHeads = new Map();
  const existingGrids = new Map();

  if (!isColdAtomicSwap) {
    container.querySelectorAll(".w-card-wrap[data-station-id]").forEach(el => {
      const id = el.dataset.stationId;
      if (!existingWraps.has(id)) {
        existingWraps.set(id, el);
      } else {
        el.remove();
      }
    });

    container.querySelectorAll(".prayer-group[data-prayer-group]").forEach(el => {
      const id = el.dataset.prayerGroup;
      if (!existingPrayerGroups.has(id)) {
        existingPrayerGroups.set(id, el);
      } else {
        el.remove();
      }
    });

    for (let i = 0; i < container.children.length; i++) {
      const ch = container.children[i];
      if (ch.classList.contains("sec-title-row") && ch.dataset && ch.dataset.sectionHead) {
        existingHeads.set(ch.dataset.sectionHead, ch);
      } else if (ch.classList.contains("two-col-grid") && ch.dataset && ch.dataset.sectionMode) {
        existingGrids.set(ch.dataset.sectionMode, ch);
      }
    }
  }

  const mergedSections = typeof WorshipSchedule.mergeNawafilIntoPrayerSections === "function"
    ? WorshipSchedule.mergeNawafilIntoPrayerSections({ activeNow, upcoming, endedFixed })
    : { activeNow, upcoming, endedFixed, stationModeById: new Map() };
  const stationModeById = mergedSections.stationModeById || new Map();

  const groups = [
    { title: "النشطة الآن", icon: "play_circle", items: mergedSections.activeNow, mode: "active" },
    { title: "الأعمال القادمة", icon: "upcoming", items: mergedSections.upcoming, mode: "upcoming" },
    { title: "المنتهية اليوم", icon: "history", items: mergedSections.endedFixed, mode: "ended" }
  ];

  const desiredTopLevel = [];
  const activeGroupEntries = [];
  const firstHeadMode = groups.find(g => g.items.length)?.mode || null;
  const targetFilterHeadMode = mergedSections.activeNow.length ? "active" : firstHeadMode;
  const toggleBtn = worshipOptionsDisclosureEl ? ensureWorshipOptionsToggleBtn() : null;

  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!g.items.length) continue;

    let headRow = existingHeads.get(g.mode);
    if (!headRow) {
      headRow = document.createElement("div");
      headRow.className = "sec-title-row";
      headRow.dataset.sectionHead = g.mode;
    }
    let headingEl = headRow.querySelector("h2.sec-title");
    if (!headingEl) {
      headingEl = document.createElement("h2");
      headingEl.className = "sec-title";
      if (headRow.firstChild) headRow.insertBefore(headingEl, headRow.firstChild);
      else headRow.appendChild(headingEl);
    }
    const desiredHeadMain = `<span class="sec-title-main">${ic(g.icon, "s18")}${escapeHtml(g.title)}</span>`;
    const mainSpan = headingEl.querySelector(".sec-title-main");
    if (!mainSpan || mainSpan.textContent !== g.title) {
      headingEl.innerHTML = desiredHeadMain;
    }

    const isFilterHead = Boolean(toggleBtn && g.mode === targetFilterHeadMode);
    headRow.classList.toggle("sec-title-has-filter", isFilterHead);
    if (isFilterHead) {
      if (toggleBtn.parentNode !== headRow) {
        headRow.appendChild(toggleBtn);
      }
    } else if (toggleBtn && toggleBtn.parentNode === headRow) {
      toggleBtn.remove();
    }

    let grid = existingGrids.get(g.mode);
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "two-col-grid";
      grid.dataset.sectionMode = g.mode;
    }

    desiredTopLevel.push(headRow);
    if (isFilterHead && worshipOptionsDisclosureEl) {
      desiredTopLevel.push(worshipOptionsDisclosureEl);
    }
    desiredTopLevel.push(grid);
    activeGroupEntries.push({ g, grid });
  }

  renderDailyUntimedSidebar(anytimeDeeds);

  if (!isColdAtomicSwap) {
    // Ensure headings and grids are connected in canonical order before moving cards
    reconcileChildOrder(container, desiredTopLevel);
    syncWorshipOptionsState();
  }

  const getBlockDividerKey = (block, idx) => {
    if (block && block.type === "prayer-group" && block.prayer && block.prayer.id) {
      return `prayer-group:${block.prayer.id}`;
    }
    const firstId = block && Array.isArray(block.items) && block.items[0] && block.items[0].id
      ? block.items[0].id
      : `idx-${idx}`;
    return `block:${firstId}`;
  };

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const blocks = WorshipSchedule.groupSectionStations(g.items, { mode: g.mode });
    const existingDividers = new Map();
    if (!isColdAtomicSwap) {
      for (let c = 0; c < grid.children.length; c++) {
        const ch = grid.children[c];
        if (ch && ch.classList && ch.classList.contains("worship-group-divider") && ch.dataset && ch.dataset.dividerKey) {
          const dKey = ch.dataset.dividerKey;
          if (!existingDividers.has(dKey)) {
            existingDividers.set(dKey, ch);
          }
        }
      }
    }
    const getOrCreateDivider = dividerKey => {
      let hr = existingDividers.get(dividerKey);
      if (hr) {
        existingDividers.delete(dividerKey);
        return hr;
      }
      hr = document.createElement("hr");
      hr.className = "worship-group-divider";
      hr.dataset.dividerKey = dividerKey;
      hr.setAttribute("aria-hidden", "true");
      return hr;
    };
    const takeAndSyncCard = (st, isObligatory) => {
      const existing = existingWraps.get(st.id) || null;
      if (existing) existingWraps.delete(st.id);
      const stMode = stationModeById.get(st.id) || g.mode;
      const wrap = syncWorshipCardWrap(existing, st, stMode, dateKey, sortedGroupedMafatih.get(st.id) || EMPTY_ATTACHED_DEEDS, g.mode);
      const refs = wrap._refs;
      if (!refs || refs.lastIsObligatory !== isObligatory) {
        wrap.classList.toggle("is-obligatory-prayer", isObligatory);
        if (refs) refs.lastIsObligatory = isObligatory;
      }
      return wrap;
    };

    const desiredGridChildren = [];
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (b > 0) {
        desiredGridChildren.push(getOrCreateDivider(getBlockDividerKey(block, b)));
      }
      if (block.type === "prayer-group") {
        const prayerSt = block.prayer;
        let groupEl = existingPrayerGroups.get(prayerSt.id);
        if (groupEl) {
          existingPrayerGroups.delete(prayerSt.id);
        } else {
          groupEl = document.createElement("div");
          groupEl.className = "prayer-group";
          groupEl.dataset.prayerGroup = prayerSt.id;
        }
        groupEl.dataset.sectionMode = g.mode;

        const prayerWrap = takeAndSyncCard(prayerSt, true);
        const preList = Array.isArray(block.preAssociated) ? block.preAssociated : [];
        const postList = Array.isArray(block.postAssociated)
          ? block.postAssociated
          : (Array.isArray(block.associated) && !Array.isArray(block.preAssociated) ? block.associated : []);

        const desiredGroupChildren = [];
        const buildAssocSlot = (slotName, list) => {
          let actsGrid = groupEl.querySelector(`:scope > .prayer-group-acts[data-slot="${slotName}"]`);
          if (!actsGrid) {
            actsGrid = document.createElement("div");
            actsGrid.className = `prayer-group-acts prayer-group-${slotName}`;
            actsGrid.dataset.slot = slotName;
          }
          reconcileChildOrder(actsGrid, list.map(assocSt => takeAndSyncCard(assocSt, false)));
          return actsGrid;
        };

        if (preList.length > 0) {
          desiredGroupChildren.push(buildAssocSlot("pre", preList));
        }
        desiredGroupChildren.push(prayerWrap);
        if (postList.length > 0) {
          desiredGroupChildren.push(buildAssocSlot("post", postList));
        }

        groupEl.classList.toggle("has-pre", preList.length > 0);
        groupEl.classList.toggle("has-post", postList.length > 0);
        reconcileChildOrder(groupEl, desiredGroupChildren);
        desiredGridChildren.push(groupEl);
      } else {
        for (let k = 0; k < block.items.length; k++) {
          const st = block.items[k];
          const isObligatory = Boolean(st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)));
          desiredGridChildren.push(takeAndSyncCard(st, isObligatory));
        }
      }
    }
    reconcileChildOrder(grid, desiredGridChildren);
  }

  // Dedicated educational prostration cards (removed from prayer drawers, full-width cards linking to aml.html)
  const educationalProstrationCards = getEducationalProstrationCards();
  if (educationalProstrationCards.length > 0) {
    let eduHead = existingHeads.get("educational");
    if (!eduHead) {
      eduHead = document.createElement("div");
      eduHead.className = "sec-title-row";
      eduHead.dataset.sectionHead = "educational";
    }
    let eduHeadingEl = eduHead.querySelector("h2.sec-title");
    if (!eduHeadingEl) {
      eduHeadingEl = document.createElement("h2");
      eduHeadingEl.className = "sec-title";
      eduHead.appendChild(eduHeadingEl);
    }
    const eduTitle = "سجدة الشكر (تعليمية)";
    const eduMainSpan = eduHeadingEl.querySelector(".sec-title-main");
    if (!eduMainSpan || eduMainSpan.textContent !== eduTitle) {
      eduHeadingEl.innerHTML = `<span class="sec-title-main">${ic("menu_book", "s18")}${escapeHtml(eduTitle)}</span>`;
    }
    let eduGrid = existingGrids.get("educational");
    if (!eduGrid) {
      eduGrid = document.createElement("div");
      eduGrid.className = "two-col-grid";
      eduGrid.dataset.sectionMode = "educational";
    }
    const desiredEduCards = [];
    for (let e = 0; e < educationalProstrationCards.length; e++) {
      const def = educationalProstrationCards[e];
      let wrap = existingWraps.get(def.stationId);
      if (wrap) {
        existingWraps.delete(def.stationId);
      } else {
        wrap = document.createElement("div");
        wrap.className = "w-card-wrap is-educational-card";
        wrap.dataset.stationId = def.stationId;
        wrap.dataset.itemId = `m-${def.id}`;
        const mainRow = document.createElement("div");
        mainRow.className = "w-card-main";
        const link = document.createElement("a");
        link.className = "w-card sl focus-inset";
        link.href = `/aml?id=${encodeURIComponent(String(def.id))}`;
        link.dataset.stationId = def.stationId;
        link.dataset.itemId = `m-${def.id}`;
        link.innerHTML = `
          <div class="w-card-top">
            <div>
              <div class="w-name">${escapeHtml(def.title)}</div>
              <div class="w-kind">${escapeHtml(def.kind)}</div>
            </div>
          </div>
          <div class="card-prog-foot">
            <span class="w-card-link-cue">اقرأ العمل ${ic("chevron_left", "s16")}</span>
          </div>
        `;
        mainRow.appendChild(link);
        wrap.appendChild(mainRow);
      }
      desiredEduCards.push(wrap);
    }
    reconcileChildOrder(eduGrid, desiredEduCards);
    desiredTopLevel.push(eduHead, eduGrid);
    if (!isColdAtomicSwap) {
      reconcileChildOrder(container, desiredTopLevel);
    }
  }

  if (isColdAtomicSwap) {
    const frag = document.createDocumentFragment();
    for (let i = 0; i < desiredTopLevel.length; i++) {
      frag.appendChild(desiredTopLevel[i]);
    }
    replaceChildrenCompat(container, frag);
    if (container.dataset) {
      delete container.dataset.bootSkeleton;
      delete container.dataset.locEmpty;
      delete container.dataset.snapRestored;
    }
    syncWorshipOptionsState();
  }

  // Remove any stale wraps and prayer groups no longer present
  existingWraps.forEach(el => el.remove());
  existingPrayerGroups.forEach(el => el.remove());

  worshipBootState.firstCardPaintDone = true;
  coreHooks.markFirstPaintReady?.();
  worshipRenderState.sectionsSignature = nextSignature;

  if (pendingOccasionFocus) {
    focusDailyDeedsShelfIfReady();
  }

  if (focusInsideSections) {
    if (activeEl && container.contains(activeEl)) {
      if (document.activeElement !== activeEl) {
        activeEl.focus({ preventScroll: true });
      }
    } else {
      const fallbackCard = container.querySelector(".w-card");
      if (fallbackCard) fallbackCard.focus({ preventScroll: true });
    }
  }
}

function refreshWorshipProgressUI() {
  if (timesInteractionsMod) {
    timesInteractionsMod.refreshWorshipProgressUI(getTimesInteractionsCtx());
    return;
  }
  loadTimesInteractionsModule()
    .then(mod => {
      if (mod) mod.refreshWorshipProgressUI(getTimesInteractionsCtx());
    })
    .catch(() => {});
}

let deferredAlertSyncScheduled = false;

function shouldEagerLoadAlertSync() {
  const prefs = normalizeAlertPrefs(state.alertPrefs);
  if (prefs.enabled === false) return false;
  if (getNotifPermission() === "granted") return true;
  if (prefs.soundMode !== "off") return true;
  const stationModes = prefs.stationSoundModes;
  if (stationModes && typeof stationModes === "object") {
    for (const mode of Object.values(stationModes)) {
      if (mode && mode !== "off") return true;
    }
  }
  return false;
}

function scheduleDeferredAlertSync() {
  if (deferredAlertSyncScheduled || typeof lazyHooks.runForegroundAlertCycle === "function") return;
  if (!shouldEagerLoadAlertSync()) return;
  deferredAlertSyncScheduled = true;
  const run = () => {
    loadAlertSyncModule()
      .then(mod => {
        if (!mod || typeof mod.runForegroundAlertCycle !== "function") return;
        const now = new Date();
        const coreStations = getCoreStations();
        if (coreStations.length) {
          mod.runForegroundAlertCycle(now, coreStations, { syncSw: true });
        }
      })
      .catch(() => {})
      .finally(() => {
        deferredAlertSyncScheduled = false;
      });
  };
  scheduleIdleTask(run, 2000, 800);
}

function renderWorshipTimes() {
  if (!hasResolvedLocation()) {
    const heroWrap = $("#heroClockWrap");
    if (heroWrap && (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard))) {
      mountHeroClock(heroWrap);
    }
    const refs = worshipRenderState.heroRefs;
    const container = $("#worshipSections");
    syncLocationUI();
    worshipRenderState.big = null;
    worshipRenderState.small = null;
    worshipRenderState.bigKey = null;
    worshipRenderState.smallKey = null;
    const untimedWrap = $("#dailyUntimedWrap");
    if (state.locationStatus === "resolving") {
      setHeroShimmer(refs, true);
      if (container) renderWorshipBootSkeleton(container);
      if (untimedWrap) untimedWrap.hidden = false;
    } else {
      setHeroShimmer(refs, false);
      if (untimedWrap) untimedWrap.hidden = true;
      if (refs) {
        if (refs.bigName) refs.bigName.textContent = "حدّد موقعك لحساب الأوقات";
        if (refs.bigCd) refs.bigCd.textContent = "--:--";
        if (refs.smallText) refs.smallText.textContent = "اضغط لاختيار مدينتك من القائمة";
        if (refs.smallCd) refs.smallCd.textContent = "";
      }
      if (container) renderWorshipLocationEmpty(container);
      coreHooks.markFirstPaintReady?.();
    }
    return;
  }
  if (worshipBootState.barrierActive) {
    worshipBootState.pendingPostBarrierRender = true;
    const heroWrap = $("#heroClockWrap");
    if (heroWrap && (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard))) {
      mountHeroClock(heroWrap);
    }
    setHeroShimmer(worshipRenderState.heroRefs, true);
    const container = $("#worshipSections");
    if (container) renderWorshipBootSkeleton(container);
    syncLocationUI();
    const modalRoot = $("#modalRoot");
    if (state.activeModal && state.activeModal.isMonthlyTimetable && modalRoot && !modalRoot.hidden) {
      lazyHooks.renderMonthlyTimetableBody?.();
    }
    if (!state.renderedTabs.tracker) {
      state.dirtyTabs.tracker = true;
    }
    return;
  }
  const now = new Date();
  state.stationsDayKey = getIslamicDayKey(now);
  state.stations = buildWorshipStations(now);
  const coreStations = getCoreStations();
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  if (typeof lazyHooks.runForegroundAlertCycle === "function") {
    lazyHooks.runForegroundAlertCycle(now, coreStations, { syncSw: true });
  } else if (worshipBootState.firstCardPaintDone && coreStations.length) {
    scheduleDeferredAlertSync();
  }
  const modalRoot = $("#modalRoot");
  if (state.activeModal && state.activeModal.isMonthlyTimetable && modalRoot && !modalRoot.hidden) {
    lazyHooks.renderMonthlyTimetableBody?.();
  }
  if (state.renderedTabs.tracker) {
    renderTrackerChecklist(now);
  } else {
    state.dirtyTabs.tracker = true;
  }
}

function tickWorshipClock() {
  if (!hasResolvedLocation() || worshipBootState.barrierActive) return;
  const now = new Date();
  if (worshipBootState.pendingDeferredLocationReflow) {
    const freshStations = buildWorshipStations(now);
    const freshCore = getCoreStations(freshStations);
    updateHeroClock(now, freshCore);
    return;
  }
  const hijriRolled = syncHijriRollover(now);
  const dayKey = getIslamicDayKey(now);
  if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || !isWorshipCacheValid(now)) {
    renderWorshipTimes();
    return;
  }
  const coreStations = getCoreStations();
  updateHeroClock(now, coreStations);
  renderWorshipSections(now, state.stations);
  if (typeof lazyHooks.runForegroundAlertCycle === "function") {
    lazyHooks.runForegroundAlertCycle(now, coreStations, { syncSw: false });
  }
}

const worshipOptionsDisclosureEl = $("#worshipOptionsDisclosure");
const worshipOptionsPanelEl = $("#worshipOptionsPanel");
let worshipOptionsToggleEl = $("#worshipSections")?.hasAttribute?.("data-snap-restored")
  ? null
  : $("#worshipOptionsToggle");
let worshipFilterBtnBadgeEl = worshipOptionsToggleEl?.querySelector?.("#worshipFilterBtnBadge") || $("#worshipFilterBtnBadge");
let worshipOptionsOpen = false;

function handleWorshipOptionsToggleClick() {
  worshipOptionsOpen = !worshipOptionsOpen;
  syncWorshipOptionsState();
  if (worshipOptionsOpen) {
    if (timesInteractionsMod) {
      timesInteractionsMod.renderTimerFilterBar(getTimesInteractionsCtx());
    } else {
      loadTimesInteractionsModule()
        .then(mod => {
          if (worshipOptionsOpen && mod) mod.renderTimerFilterBar(getTimesInteractionsCtx());
        })
        .catch(() => {});
    }
  }
}

function getFilterAnchorHead(container) {
  if (!container) return null;
  return container.querySelector(':scope > .sec-title-row[data-section-head="active"]')
    || container.querySelector(':scope > .sec-title-row[data-section-head]');
}

function ensureWorshipOptionsToggleBtn() {
  if (worshipOptionsToggleEl) {
    if (typeof worshipOptionsToggleEl.onclick !== "function") {
      worshipOptionsToggleEl.onclick = handleWorshipOptionsToggleClick;
    }
    return worshipOptionsToggleEl;
  }
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "worship-filter-icon-btn sl";
  btn.id = "worshipOptionsToggle";
  btn.setAttribute("aria-label", "فلترة الأعمال الاختيارية والفضيلة");
  btn.title = "فلترة الأعمال الاختيارية والفضيلة";
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "worshipOptionsDisclosure");
  btn.innerHTML = `${ic("tune", "s18")}<span class="wo-filter-btn-label">فلترة</span>`;
  const badgeEl = document.createElement("span");
  badgeEl.className = "wo-filter-btn-badge";
  badgeEl.id = "worshipFilterBtnBadge";
  badgeEl.setAttribute("aria-hidden", "true");
  badgeEl.hidden = true;
  badgeEl.textContent = "0";
  btn.appendChild(badgeEl);
  btn.onclick = handleWorshipOptionsToggleClick;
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

WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey, alertKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    StateMod.safeSetStorageItem(storageKey, state[stateKey] ? "1" : "0");
    if (alertKey) {
      loadTimesInteractionsModule()
        .then(mod => {
          if (!mod) return;
          const changedAlert = state[stateKey]
            ? autoEnableAlertsForOptionalOptions(alertKey)
            : mod.autoDisableAlertsForOptionalOptions(alertKey);
          mod.rescheduleAlertsIfChanged(changedAlert, getCoreStations);
        })
        .catch(() => {});
    }
    notifyBackupDataChanged();
    syncWorshipToggleSummary();
    renderWorshipTimes();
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
    getRawAnytimeDeeds,
    updateHeroClock,
    renderWorshipSections,
    renderDailySummary,
    getDrawerDeedId,
    getDrawerFilterState,
    buildCardFootHtml,
    syncDrawerToggleSummary,
    buildDrawerSig,
    transitionContainerSafely,
    replaceChildrenCompat,
    reconcileChildOrder,
    openTimesDeed,
    applyAnytimeShelfOpenState,
    syncAnytimeShelf,
    invalidateWorshipSections,
    renderWorshipTimes
  };
}

function openStationModal(st, opts = {}) {
  return loadTimesInteractionsModule().then(mod => mod.openStationModal(st, opts));
}

let worshipClockIntervalId = null;

function hasWorshipClockContainers() {
  return Boolean($("#heroClockWrap") || $("#worshipSections"));
}

function stopWorshipClockInterval() {
  if (worshipClockIntervalId !== null) {
    clearInterval(worshipClockIntervalId);
    worshipClockIntervalId = null;
  }
}

function startWorshipClockInterval() {
  if (worshipClockIntervalId !== null) return worshipClockIntervalId;
  if (document.hidden || !hasWorshipClockContainers()) return null;
  worshipClockIntervalId = setInterval(tickWorshipClock, 1000);
  return worshipClockIntervalId;
}

function makeLazyAlertHook(name, fallbackValue, skipEmptyStations = false) {
  return (...args) => {
    if (typeof lazyHooks[name] === "function") return lazyHooks[name](...args);
    if (skipEmptyStations && Array.isArray(args[1]) && args[1].length === 0) return fallbackValue;
    return loadAlertSyncModule()
      .then(m => (typeof m[name] === "function" ? m[name](...args) : fallbackValue))
      .catch(() => fallbackValue);
  };
}

Object.assign(coreHooks, {
  getHeroRefs: () => worshipRenderState.heroRefs,
  isWorshipFirstPaintDone: () => worshipBootState.firstCardPaintDone,
  scheduleDeferredLocationReflow,
  renderWorshipTimes,
  tickWorshipClock,
  refreshWorshipProgressUI,
  checkStationNotifications: makeLazyAlertHook("checkStationNotifications", undefined, true),
  scheduleNextStationAlert: makeLazyAlertHook("scheduleNextStationAlert", null, true),
  syncScheduleToServiceWorker: makeLazyAlertHook("syncScheduleToServiceWorker", null),
  getFastingDayInfo: (...args) => lazyHooks.getFastingDayInfo?.(...args),
  computeMonthlyTimetable: (...args) => lazyHooks.computeMonthlyTimetable?.(...args),
  getRamadanTargetYear: (...args) => lazyHooks.getRamadanTargetYear?.(...args),
  openStationModal
});

function armWorshipBootBarrier(bootCtx) {
  const canUseBarrier = Boolean(
    typeof process === "undefined" &&
    typeof window !== "undefined" &&
    window.location &&
    /^https?:$/.test(window.location.protocol || "") &&
    typeof fetch === "function" &&
    (!state.dataLoaded || (bootCtx && bootCtx.ipGeoTask))
  );
  if (!canUseBarrier) {
    worshipBootState.barrierActive = false;
    worshipBootState.pendingPostBarrierRender = false;
    return;
  }
  worshipBootState.barrierActive = true;
  worshipBootState.pendingPostBarrierRender = false;
  const boundedWait = (task, ms) => {
    if (!task || typeof task.then !== "function") return Promise.resolve();
    return new Promise(resolve => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timerId);
        resolve();
      };
      const timerId = setTimeout(done, ms);
      task.then(done, done);
    });
  };
  const catalogWait = state.dataLoaded
    ? Promise.resolve()
    : boundedWait(bootCtx && bootCtx.catalogTask, BOOT_CATALOG_BARRIER_MS);
  const ipWait = boundedWait(bootCtx && bootCtx.ipGeoTask, BOOT_IP_BARRIER_MS);
  Promise.all([catalogWait, ipWait]).then(() => {
    if (!worshipBootState.barrierActive) return;
    worshipBootState.barrierActive = false;
    worshipBootState.pendingPostBarrierRender = false;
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
    stopWorshipClockInterval();
    if (worshipBootState.pendingDeferredLocationReflow) {
      flushDeferredLocationReflow();
    }
  }
});

export { shouldEagerLoadAlertSync, scheduleDeferredAlertSync };
