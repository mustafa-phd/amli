// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import WorshipSchedule from "../worship-schedule.js";
import * as SharedShell from "../shared-shell.js";
import * as StateMod from "../state.js";
import {
  $,
  $$,
  coreHooks,
  lazyHooks,
  OBLIGATORY_PRAYER_IDS,
  WORSHIP_TOGGLES,
  TIMER_FILTER_DEFS,
  autoEnableAlertsForOptionalOptions,
  saveTimerFilters,
  state,
  hasResolvedLocation,
  ic,
  setSvgIcon,
  formatArCount,
  normalizeUiDigits,
  notifyBackupDataChanged
} from "../state.js";
import * as CoreAppMod from "../core-app.js";
import {
  bootPage,
  toast,
  fmtTime,
  fmtTimeWithSeconds,
  fmtCountdown,
  escapeHtml,
  getHijriDateKey,
  getIslamicDayKey,
  syncHijriRollover,
  renderProgressBadgeHtml,
  buildAccessibleButtonLabel,
  showModal,
  resetSharedModalState,
  closeDlgSourcePopover,
  shouldIncludeWuduForStation,
  getAccordionItems,
  openItemModal,
  loadDeedModalModule,
  ensureOverlaysCss,
  ensureVerifyBadgeCss,
  ensureDeedSharedCss,
  openLocationModal,
  openQiblaDialog,
  openMonthlyTimetableModal,
  autoDetectLocationByIpIfUnset,
  loadAlertSyncModule,
  syncLocationUI,
  renderTrackerChecklist,
  getItemProgress,
  normArSearch,
  debounce,
  getActiveTimeZone
} from "../core-app.js";

import "../catalog-store.js";
import {
  worshipCache,
  isWorshipCacheValid,
  buildWorshipStations,
  getStationTotalSteps
} from "../worship-engine.js";

const FALLBACK_AUTO_SYNC_ALERT_SET = new Set(["shuruq", "asr", "isha", "nightPrayer", "extraStations"]);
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
function autoDisableAlertsForOptionalOptions(alertKeys) {
  if (typeof StateMod.autoDisableAlertsForOptionalOptions === "function") {
    return StateMod.autoDisableAlertsForOptionalOptions(alertKeys);
  }
  const keys = Array.isArray(alertKeys) ? alertKeys : [alertKeys];
  const normalize = typeof StateMod.normalizeAlertPrefs === "function" ? StateMod.normalizeAlertPrefs : (v => ({ ...(v || {}) }));
  const save = typeof StateMod.saveAlertPrefs === "function" ? StateMod.saveAlertPrefs : (v => v);
  const autoSet = StateMod.AUTO_SYNC_ALERT_SET || FALLBACK_AUTO_SYNC_ALERT_SET;
  const curAlerts = normalize(state.alertPrefs);
  let changed = false;
  const next = { ...curAlerts };
  for (const key of keys) {
    if (!key || !autoSet.has(key)) continue;
    if (next[key]) {
      next[key] = false;
      changed = true;
    }
  }
  if (!changed) return false;
  state.alertPrefs = save(next);
  if (typeof lazyHooks.syncAlertPrefsUI === "function") lazyHooks.syncAlertPrefsUI();
  return true;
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
  sectionsSignature: null,
  sectionsFastGuard: null,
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

function buildEmptyStateNode(options = {}) {
  if (typeof SharedShell.buildEmptyStateNode === "function") {
    return SharedShell.buildEmptyStateNode(options);
  }
  const {
    tag = "div",
    className = "",
    message = "",
    messageTag = "span",
    actionLabel = "",
    actionClassName = "btn tonal sl btn-sm w-drawer-reset-btn",
    onAction = null
  } = options || {};
  const wrap = document.createElement(tag);
  if (className) wrap.className = className;
  const msgEl = document.createElement(messageTag);
  msgEl.textContent = message;
  wrap.appendChild(msgEl);
  if (actionLabel && typeof onAction === "function") {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    if (actionClassName) actionBtn.className = actionClassName;
    actionBtn.textContent = actionLabel;
    actionBtn.onclick = onAction;
    wrap.appendChild(actionBtn);
  }
  return wrap;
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
  if (container.dataset) delete container.dataset.bootSkeleton;
  if (container.dataset?.locEmpty === "1" && container.querySelector(".worship-location-empty")) return;
  const card = document.createElement("div");
  card.className = "worship-location-empty";
  card.setAttribute("role", "region");
  card.setAttribute("aria-label", "تحديد الموقع الجغرافي");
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
      replaceChildrenCompat(container, card);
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
              <svg class="ms s16" width="16" height="16" aria-hidden="true"><use href="#ic-location_on"/></svg>
              <span class="loc-pill-text" id="locationPillText"></span>
              <svg class="ms s16 loc-pill-chev" width="16" height="16" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
            </button>
          </div>
          <div class="hero-meta-actions">
            <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog" aria-controls="modalRoot">
              <svg class="ms s20" width="20" height="20" aria-hidden="true"><use href="#ic-explore"/></svg>
            </button>
          </div>
        </div>
        <button type="button" class="hc-top sl" id="bigClockCard" aria-label="${BIG_CLOCK_SHIMMER_LABEL}" data-sk-label="1">
          <div class="hc-name-wrap">
            <svg class="ms s16" width="16" height="16" aria-hidden="true" id="bigClockIcon"><use href="#ic-auto_awesome"/></svg>
            <div class="hc-name" id="bigClockName" data-sk aria-hidden="true">&nbsp;</div>
          </div>
          <div class="hc-cd" id="bigClockCd" data-sk aria-hidden="true">&nbsp;</div>
        </button>
        <button type="button" class="mini-clock sl" id="miniClockBtn" aria-label="${MINI_CLOCK_SHIMMER_LABEL}" data-sk-label="1">
          <span class="mc-l"><svg class="ms s16" width="16" height="16" aria-hidden="true" id="miniClockIcon"><use href="#ic-mosque"/></svg><span id="miniClockText" data-sk aria-hidden="true">&nbsp;</span></span>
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
  return f ? `${f.nightPrayer ? 1 : 0}${f.nawafil ? 1 : 0}${f.taqibat ? 1 : 0}${f.adhkar ? 1 : 0}` : "1111";
}

function getCoreStations(stations = state.stations) {
  return worshipCache.coreStations || (stations || []).filter(s => s && s.isCore);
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
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(fn, { timeout: idleTimeout });
  } else {
    setTimeout(fn, fallbackDelay);
  }
}

function renderTimerFilterBar() {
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
      const row = document.createElement("label");
      row.className = "sw-row";

      const labelSpan = document.createElement("span");
      labelSpan.className = "sw-label";
      labelSpan.textContent = def.label;

      const swSpan = document.createElement("span");
      swSpan.className = "sw";

      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = `timerFilter_${def.key}`;
      input.setAttribute("aria-label", def.label);

      const thumb = document.createElement("span");
      thumb.className = "thumb";

      input.onchange = () => {
        if (WorshipSchedule.isTimerFilterLocked(state.timerFilters, def.key)) {
          input.checked = true;
        }
        handleTimerFilterToggle(def.key);
      };

      swSpan.appendChild(input);
      swSpan.appendChild(thumb);
      row.appendChild(labelSpan);
      row.appendChild(swSpan);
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

function rescheduleAlertsIfChanged(changedAlert) {
  if (!changedAlert) return;
  const now = new Date();
  const coreStations = getCoreStations();
  if (coreStations.length && typeof coreHooks.scheduleNextStationAlert === "function") {
    coreHooks.scheduleNextStationAlert(now, coreStations);
  }
  if (typeof coreHooks.triggerBackgroundAlertSync === "function") {
    coreHooks.triggerBackgroundAlertSync({ now, force: true });
  }
}

function handleTimerFilterToggle(key) {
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
  renderTimerFilterBar();
  const now = new Date();
  updateHeroClock(now, getCoreStations());
  renderWorshipSections(now, state.stations);
  rescheduleAlertsIfChanged(enabledAlert || disabledAlert || key === "fastObligatory" || key === "fastRecommended");
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  renderTimerFilterBar();

  const filteredHeroStations = state.timerFilters
    ? WorshipSchedule.filterWorshipSchedule(stations, null, [], state.timerFilters).coreStations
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

function getActiveFilteredCoreStations() {
  const rawCoreStations = getCoreStations();
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = getRawAnytimeDeeds();
  const filters = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
  const filtered = WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters);
  return filtered.coreStations || rawCoreStations;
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
  while (parent.children.length > desiredChildren.length) {
    parent.lastElementChild.remove();
  }
}

const deedDrawerMetaCache = new WeakMap();
const drawerSearchHayCache = new WeakMap();
const shelfSearchHayCache = new WeakMap();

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

function formatDeedDrawerMeta(deed) {
  if (!deed || typeof deed !== "object") return "";
  const tz = getActiveTimeZone();
  const timeMs = deed.time instanceof Date ? deed.time.getTime() : (deed.time ?? null);
  const endMs = deed.endTime instanceof Date ? deed.endTime.getTime() : (deed.endTime ?? null);
  const cached = deedDrawerMetaCache.get(deed);
  if (cached && cached.tz === tz && cached.timeMs === timeMs && cached.endMs === endMs) {
    return cached.meta;
  }
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(normalizeUiDigits(label));
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  // أعمال ساعات النهار: يظهر وقت كل ساعة بجانب عملها
  const anchor = deed.scheduleAnchor || (deed.rawItem && deed.rawItem.schedule_anchor);
  if (anchor === "day_hour" && deed.time && deed.endTime) parts.push(`${fmtTime(deed.time)} – ${fmtTime(deed.endTime)}`);
  const meta = parts.join(" • ");
  deedDrawerMetaCache.set(deed, { tz, timeMs, endMs, meta });
  return meta;
}

function getDrawerDeedSearchHay(deed) {
  if (!deed || typeof deed !== "object") return "";
  const name = deed.name || "";
  const meta = formatDeedDrawerMeta(deed);
  const cached = drawerSearchHayCache.get(deed);
  if (cached && cached.name === name && cached.meta === meta) {
    return cached.hay;
  }
  const hay = normArSearch(`${name} ${meta}`);
  drawerSearchHayCache.set(deed, { name, meta, hay });
  return hay;
}

function getShelfDeedSearchHay(deed) {
  if (!deed || typeof deed !== "object") return "";
  const name = deed.name || "";
  const kind = deed.kind || "";
  const cached = shelfSearchHayCache.get(deed);
  if (cached && cached.name === name && cached.kind === kind) {
    return cached.hay;
  }
  const hay = normArSearch(`${name} ${kind}`);
  shelfSearchHayCache.set(deed, { name, kind, hay });
  return hay;
}

function buildCardFootHtml(isEnded, dateKey, itemId, totalSteps, prog) {
  return `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)}`;
}

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = []) {
  const totalSteps = getStationTotalSteps(st);
  const prog = getItemProgress(dateKey, st.id);
  const isActive = mode === "active";
  const isEnded = mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTimeWithSeconds(st.time) : "";
  const footHtml = buildCardFootHtml(isEnded, dateKey, st.id, totalSteps, prog);

  let wrap = existingWrap;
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
      drawerToggleBtn: null,
      drawerCountEl: null,
      drawerPanel: null,
      drawerList: null,
      drawerSig: ""
    };
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds };
  const refs = wrap._refs;

  wrap.classList.toggle("active-now", isActive);
  wrap.classList.toggle("ended-fixed", isEnded);
  wrap.classList.toggle("is-done", prog.done);

  refs.card.classList.toggle("active-now", isActive);
  refs.card.classList.toggle("ended-fixed", isEnded);
  refs.card.classList.toggle("is-done", prog.done);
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

  if (refs.footEl.innerHTML !== footHtml) refs.footEl.innerHTML = footHtml;

  // Contextual Mafatih acts accordion for this core station (or pass-1 stable shell before hydration)
  const showDrawerShell = !state.dataLoaded && Boolean(st && st.isCore !== false && PASS1_DRAWER_STATION_IDS.has(st.id));
  if (attachedDeeds.length > 0 || showDrawerShell) {
    const isDrawerOpen = !showDrawerShell && worshipRenderState.openDrawers.has(st.id);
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
          populateDrawerList(panel, list, wrap._meta.attachedDeeds, toggleBtn, {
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
        populateDrawerList(refs.drawerPanel, refs.drawerList, attachedDeeds, refs.drawerToggleBtn, {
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

const DEED_SEARCH_DEBOUNCE_MS = 80;

function syncDeedFilterToolbar(containerEl, beforeEl, show, filterState, {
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
    bar = document.createElement("div");
    bar.className = extraClass ? `w-drawer-toolbar ${extraClass}` : "w-drawer-toolbar";
    bar.innerHTML = `
      <div class="sbar w-drawer-search">
        ${ic("search", "s16")}
        <input type="search" class="w-drawer-search-input" placeholder="${placeholder}" aria-label="${ariaLabel}">
        <button type="button" class="icon-btn sl w-drawer-clear-btn" aria-label="مسح البحث" title="مسح" hidden>${ic("close", "s16")}</button>
      </div>
      <button type="button" class="chip sl w-drawer-filter-chip" aria-pressed="false">المتبقي فقط</button>
    `;
    containerEl.insertBefore(bar, beforeEl);
  }
  const searchInput = bar.querySelector(".w-drawer-search-input");
  const clearBtn = bar.querySelector(".w-drawer-clear-btn");
  const remChip = bar.querySelector(".w-drawer-filter-chip");
  bar._onChange = onChange;
  if (!bar._debouncedNotify) {
    bar._debouncedNotify = debounce(() => {
      if (typeof bar._onChange === "function") bar._onChange();
    }, DEED_SEARCH_DEBOUNCE_MS);
  }
  const notifyImmediate = () => {
    bar._debouncedNotify?.cancel?.();
    if (typeof bar._onChange === "function") bar._onChange();
  };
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
    searchInput.oninput = e => {
      filterState.query = e.target.value || "";
      if (clearBtn) clearBtn.hidden = !filterState.query;
      bar._debouncedNotify();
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
      notifyImmediate();
    };
  }
  if (remChip) {
    remChip.onclick = e => {
      if (e) e.stopPropagation();
      filterState.remainingOnly = !filterState.remainingOnly;
      notifyImmediate();
    };
  }
  return bar;
}

function populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(), stationId = "" } = {}) {
  if (!listEl) return;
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
      placeholder: "ابحث في أعمال هذا الوقت...",
      ariaLabel: "البحث في أعمال مفاتيح",
      resetOnHide: false,
      onChange: () => populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, stationId })
    });
  }

  const normQuery = showToolbar && filterState.query ? normArSearch(filterState.query) : "";
  const remainingOnly = showToolbar && Boolean(filterState.remainingOnly);

  const visibleDeeds = allDeeds.filter(deed => {
    const deedId = getDrawerDeedId(deed);
    const done = deedId ? getItemProgress(dateKey, deedId).done : false;
    if (remainingOnly && done) return false;
    if (normQuery && !getDrawerDeedSearchHay(deed).includes(normQuery)) return false;
    return true;
  });

  if (visibleDeeds.length === 0) {
    const emptyMode = normQuery ? "search" : (remainingOnly ? "rem" : "empty");
    const emptySig = `${dateKey}|${stationId}|empty|${emptyMode}`;
    if (listEl._renderSig === emptySig) return;
    const emptyLi = buildEmptyStateNode({
      tag: "li",
      className: "w-drawer-empty",
      message: normQuery
        ? "لا توجد أعمال مطابقة للبحث."
        : "أتممت جميع أعمال هذا الوقت.",
      actionLabel: (normQuery || remainingOnly) ? "إظهار الكل" : "",
      actionClassName: "btn tonal sl btn-sm w-drawer-reset-btn",
      onAction: (normQuery || remainingOnly) ? (e => {
        if (e) e.stopPropagation();
        transitionContainerSafely(
          listEl,
          () => {
            filterState.query = "";
            filterState.remainingOnly = false;
            populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, stationId });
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
  if (listEl._renderSig === matchSig) return;

  const existingRows = new Map();
  const existingHeaders = new Map();
  for (let i = 0; i < listEl.children.length; i++) {
    const child = listEl.children[i];
    if (child.classList.contains("w-drawer-item-row") && child._refs && child._refs.itemId) {
      existingRows.set(child._refs.itemId, child);
    } else if (child.classList.contains("w-drawer-group-title") && child.dataset.phase) {
      existingHeaders.set(child.dataset.phase, child);
    }
  }

  let lastPhase = null;
  const desiredChildren = [];
  for (let i = 0; i < visibleDeeds.length; i++) {
    const deed = visibleDeeds[i];
    if (usePhases) {
      const phase = WorshipSchedule.getDeedPrayerPhase(deed);
      if (phase !== lastPhase) {
        lastPhase = phase;
        let headLi = existingHeaders.get(phase);
        if (headLi) {
          existingHeaders.delete(phase);
        } else {
          const phaseDef = WorshipSchedule.PRAYER_PHASES.find(p => p.key === phase);
          headLi = document.createElement("li");
          headLi.className = "w-drawer-group-title";
          headLi.dataset.phase = phase;
          headLi.setAttribute("role", "presentation");
          headLi.textContent = phaseDef ? phaseDef.label : "";
        }
        desiredChildren.push(headLi);
      }
    }
    const deedId = getDrawerDeedId(deed);
    const done = deedId ? getItemProgress(dateKey, deedId).done : false;
    const titleStr = deed.name || "";
    const metaStr = formatDeedDrawerMeta(deed);
    let row = deedId ? existingRows.get(deedId) : null;
    if (row) {
      existingRows.delete(deedId);
      const r = row._refs;
      r.deed = deed;
      r.triggerBtn = triggerBtn;
      r.btn.classList.toggle("is-done", done);
      if (done) r.btn.setAttribute("aria-label", `${titleStr} — مكتمل`);
      else r.btn.removeAttribute("aria-label");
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
      row = document.createElement("li");
      row.className = "w-drawer-item-row";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = done ? "w-drawer-item sl is-done" : "w-drawer-item sl";
      btn.dataset.itemId = deedId;
      if (done) {
        btn.setAttribute("aria-label", `${titleStr} — مكتمل`);
      }
      const body = document.createElement("span");
      body.className = "w-drawer-item-body";
      const titleEl = document.createElement("span");
      titleEl.className = "w-drawer-item-title";
      titleEl.textContent = titleStr;
      const metaEl = document.createElement("span");
      metaEl.className = "w-drawer-item-meta";
      metaEl.textContent = metaStr;
      body.appendChild(titleEl);
      body.appendChild(metaEl);
      let doneIcon = null;
      if (done) {
        doneIcon = cloneDrawerDoneIcon();
        btn.appendChild(doneIcon);
      }
      btn.appendChild(body);
      btn.appendChild(cloneDrawerChevIcon());
      const rowRefs = { itemId: deedId, btn, titleEl, metaEl, doneIcon, deed, triggerBtn };
      row._refs = rowRefs;
      btn.onclick = e => {
        if (e) e.stopPropagation();
        const cur = row._refs;
        if (cur && cur.deed && cur.deed.rawItem) {
          openTimesDeed(cur.deed.rawItem, { triggerEl: cur.triggerBtn || btn });
        }
      };
      row.appendChild(btn);
    }
    desiredChildren.push(row);
  }
  reconcileChildOrder(listEl, desiredChildren);
  listEl._renderSig = matchSig;
}

function getStrictUntimedDailyDeeds(anytimeDeeds, groupedMafatih) {
  const timedIds = new Set();
  if (groupedMafatih && typeof groupedMafatih.values === "function") {
    for (const list of groupedMafatih.values()) {
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!entry) continue;
        if (entry.id != null) timedIds.add(String(entry.id));
        if (entry.rawItem && entry.rawItem.id != null) {
          timedIds.add(String(entry.rawItem.id));
          timedIds.add("m-" + entry.rawItem.id);
        }
      }
    }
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

function scrollElementIntoViewSafe(el) {
  if (!el || typeof el.scrollIntoView !== "function") return;
  try {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch {
    try { el.scrollIntoView(); } catch {}
  }
}

function getUntimedShelfState() {
  const wrap = $("#dailyUntimedWrap");
  const shelf = wrap && wrap.querySelector(".anytime-shelf");
  const ready = Boolean(wrap && !wrap.hidden && shelf && shelf._refs && !shelf._refs.toggleBtn.disabled);
  const hasOccasionDeeds = Boolean(
    ready && Array.isArray(worshipRenderState.lastAnytimeDeeds) &&
    worshipRenderState.lastAnytimeDeeds.some(d => d && d.isOccasion === true)
  );
  return { wrap, shelf, ready, hasOccasionDeeds };
}

function expandUntimedShelf({ scroll = false } = {}) {
  const { wrap, shelf, ready } = getUntimedShelfState();
  if (!ready) return false;
  worshipRenderState.anytimeShelfOpen = true;
  applyAnytimeShelfOpenState(shelf, true);
  if (scroll) scrollElementIntoViewSafe(wrap);
  return true;
}

function findOccasionTimedStationWrap(phase) {
  const container = $("#worshipSections");
  if (!container) return null;
  const wraps = Array.from(container.querySelectorAll(".w-card-wrap[data-station-id]"));
  const candidates = [];
  for (let i = 0; i < wraps.length; i++) {
    const wrap = wraps[i];
    const sid = wrap.dataset.stationId || "";
    const deeds = wrap._meta && Array.isArray(wrap._meta.attachedDeeds) ? wrap._meta.attachedDeeds : [];
    if (!deeds.some(d => d && d.isOccasion === true)) continue;
    if (!wrap._refs || !wrap._refs.drawerToggleBtn || wrap._refs.drawerToggleBtn.disabled) continue;
    const grid = wrap.closest ? wrap.closest(".two-col-grid[data-section-mode]") : null;
    const sectionMode = grid?.dataset?.sectionMode || "";
    candidates.push({ wrap, sid, sectionMode });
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

function openAndScrollStationDrawer(candidate) {
  if (!candidate || !candidate.wrap) return false;
  const { wrap, sid } = candidate;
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
    });
  }
  scrollElementIntoViewSafe(wrap);
  return true;
}

function focusDailyDeedsShelfIfReady() {
  if (!pendingOccasionFocus) return false;
  if (worshipBootState.barrierActive) return false;

  const { mode, occasionPhase } = pendingOccasionFocus;
  const phase = occasionPhase === "eve" || occasionPhase === "day" ? occasionPhase : "";
  const untimed = getUntimedShelfState();
  const timedCandidate = findOccasionTimedStationWrap(phase);

  if (mode === "occasion") {
    if (phase === "eve") {
      if (timedCandidate && openAndScrollStationDrawer(timedCandidate)) {
        pendingOccasionFocus = null;
        return true;
      }
      if (state.dataLoaded) {
        if (untimed.hasOccasionDeeds && expandUntimedShelf({ scroll: true })) {
          pendingOccasionFocus = null;
          return true;
        }
        pendingOccasionFocus = null;
      }
      return false;
    }

    // phase === "day" (or occasion without explicit phase)
    if (timedCandidate && openAndScrollStationDrawer(timedCandidate)) {
      if (untimed.hasOccasionDeeds) {
        expandUntimedShelf({ scroll: false });
      }
      pendingOccasionFocus = null;
      return true;
    }
    if (untimed.ready && (untimed.hasOccasionDeeds || state.dataLoaded)) {
      expandUntimedShelf({ scroll: true });
      pendingOccasionFocus = null;
      return true;
    }
    if (state.dataLoaded) {
      pendingOccasionFocus = null;
    }
    return false;
  }

  // Legacy mode === "daily-deeds"
  if (untimed.ready) {
    expandUntimedShelf({ scroll: true });
    pendingOccasionFocus = null;
    return true;
  }
  if (state.dataLoaded && timedCandidate && openAndScrollStationDrawer(timedCandidate)) {
    pendingOccasionFocus = null;
    return true;
  }
  if (state.dataLoaded) {
    pendingOccasionFocus = null;
  }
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
  if (typeof SharedShell?.isDesktopViewport === "function") {
    return SharedShell.isDesktopViewport();
  }
  if (typeof window === "undefined") return false;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(min-width: 1024px)").matches;
  }
  return typeof window.innerWidth === "number" && window.innerWidth >= 1024;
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

function syncAnytimeShelf(existingShelf, anytimeDeeds, { isLoadingShell = false } = {}) {
  bindAnytimeShelfLayoutSync();
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf daily-untimed-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال اليوم بدون وقت محدد");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl focus-inset";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span class="anytime-shelf-text">
          <div class="anytime-shelf-title">أعمال اليوم</div>
          <div class="anytime-shelf-sub">أعمال يومية ومناسبات بدون وقت محدد</div>
        </span>
      </span>
      <span class="anytime-shelf-right">
        <span class="anytime-shelf-badge" id="anytimeShelfCount"></span>
        ${ic("keyboard_arrow_down", "s20 anytime-shelf-chev")}
      </span>
    `;

    const panel = document.createElement("div");
    panel.className = "anytime-shelf-panel";
    panel.id = "anytimeShelfPanel";
    panel.hidden = true;

    const grid = document.createElement("div");
    grid.className = "anytime-shelf-grid";
    panel.appendChild(grid);

    toggleBtn.onclick = () => {
      if (toggleBtn.disabled) return;
      const currentOpen = worshipRenderState.anytimeShelfOpen === null
        ? isTwoColumnLayout()
        : Boolean(worshipRenderState.anytimeShelfOpen);
      const nextOpen = !currentOpen;
      worshipRenderState.anytimeShelfOpen = nextOpen;
      applyAnytimeShelfOpenState(shelf, nextOpen);
    };

    shelf.appendChild(toggleBtn);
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

  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  const shelfFilter = getDrawerFilterState(SHELF_FILTER_KEY);
  const showShelfToolbar = !isLoadingShell && anytimeDeeds.length > SHELF_TOOLBAR_MIN_DEEDS;
  refs.toolbar = syncDeedFilterToolbar(refs.panel, refs.grid, showShelfToolbar, shelfFilter, {
    toolbar: refs.toolbar,
    extraClass: "anytime-shelf-toolbar",
    placeholder: "ابحث في أعمال اليوم...",
    ariaLabel: "البحث في أعمال اليوم",
    resetOnHide: true,
    onChange: () => syncAnytimeShelf(shelf, anytimeDeeds, { isLoadingShell })
  });
  const shelfQuery = showShelfToolbar && shelfFilter.query ? normArSearch(shelfFilter.query) : "";
  const shelfRemainingOnly = showShelfToolbar && Boolean(shelfFilter.remainingOnly);
  const visibleDeeds = isLoadingShell ? [] : anytimeDeeds.filter(deed => {
    const dId = deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : "");
    if (shelfRemainingOnly && dId && getItemProgress(dateKey, dId).done) return false;
    if (shelfQuery && !getShelfDeedSearchHay(deed).includes(shelfQuery)) return false;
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
    } else if (visibleDeeds.length === 0 && anytimeDeeds.length > 0) {
      const emptyEl = buildEmptyStateNode({
        tag: "div",
        className: "shelf-empty",
        message: shelfQuery ? "لا توجد أعمال مطابقة للبحث." : "أتممت جميع أعمال اليوم.",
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
              statusMessage: "تم إظهار جميع أعمال اليوم"
            }
          );
        }) : null
      });
      reconcileChildOrder(refs.grid, [emptyEl]);
    } else {
      const existingBtns = new Map();
      for (let i = 0; i < refs.grid.children.length; i++) {
        const child = refs.grid.children[i];
        if (child.classList.contains("shelf-deed-btn") && child.dataset.itemId) {
          existingBtns.set(child.dataset.itemId, child);
        }
      }
      const desiredNodes = [];
      for (let i = 0; i < visibleDeeds.length; i++) {
        const deed = visibleDeeds[i];
        const dId = deed.id || (deed.rawItem ? "m-" + deed.rawItem.id : "");
        const dDone = Boolean(dId && getItemProgress(dateKey, dId).done);
        const titleStr = deed.name || "";
        const pillStr = deed.isOccasion ? "مناسبة اليوم" : (deed.isWeekly ? "أسبوعي" : "يومي");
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

function renderWorshipSections(now, stations) {
  const container = $("#worshipSections");
  if (!container) return;

  const nowMs = now && typeof now.getTime === "function" ? now.getTime() : Date.now();

  const rawCoreStations = getCoreStations(stations);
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
    fastGuard.groupedRef === rawGroupedMafatih &&
    fastGuard.anytimeRef === rawAnytimeDeeds &&
    nowMs >= fastGuard.lastNowMs &&
    nowMs < fastGuard.nextBoundaryMs
  ) {
    fastGuard.lastNowMs = nowMs;
    if (pendingOccasionFocus) focusDailyDeedsShelfIfReady();
    return;
  }

  const filtered = WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters);

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const sortedGroupedMafatih = new Map();
  if (groupedMafatih && typeof groupedMafatih.forEach === "function") {
    groupedMafatih.forEach((list, stationId) => {
      const sorted = WorshipSchedule.sortDrawerDeeds(now, list);
      sortedGroupedMafatih.set(stationId, sorted);
    });
  }
  const anytimeDeeds = getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih);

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

  const groups = [
    { title: "النشطة الآن", icon: "play_circle", items: activeNow, mode: "active" },
    { title: "الأعمال القادمة", icon: "upcoming", items: upcoming, mode: "upcoming" },
    { title: "المنتهية اليوم", icon: "history", items: endedFixed, mode: "ended" }
  ];

  const desiredTopLevel = [];
  const activeGroupEntries = [];
  const firstHeadMode = groups.find(g => g.items.length)?.mode || null;
  const targetFilterHeadMode = activeNow.length ? "active" : firstHeadMode;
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

  const createDivider = () => {
    const hr = document.createElement("hr");
    hr.className = "worship-group-divider";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  };

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const blocks = WorshipSchedule.groupSectionStations(g.items, { mode: g.mode });
    const takeAndSyncCard = (st, isObligatory) => {
      const existing = existingWraps.get(st.id) || null;
      if (existing) existingWraps.delete(st.id);
      const wrap = syncWorshipCardWrap(existing, st, g.mode, dateKey, sortedGroupedMafatih.get(st.id) || []);
      wrap.classList.toggle("is-obligatory-prayer", isObligatory);
      return wrap;
    };

    const desiredGridChildren = [];
    for (let b = 0; b < blocks.length; b++) {
      const block = blocks[b];
      if (b > 0) {
        desiredGridChildren.push(createDivider());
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
  const dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey();
  const activeCoreStations = getActiveFilteredCoreStations();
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
    if (card) {
      card.classList.toggle("is-done", prog.done);
      const foot = $(".card-prog-foot", card);
      if (foot) {
        foot.innerHTML = buildCardFootHtml(wrap.classList.contains("ended-fixed"), dateKey, itemId, totalSteps, prog);
      }
    }
    const meta = wrap._meta;
    const refs = wrap._refs;
    if (meta && Array.isArray(meta.attachedDeeds) && meta.attachedDeeds.length > 0 && refs && refs.drawerToggleBtn) {
      const completedDrawerCount = syncDrawerToggleSummary(refs, meta.st, meta.attachedDeeds, dateKey);
      const sid = meta.st ? meta.st.id : itemId;
      if (worshipRenderState.openDrawers.has(sid) && refs.drawerList) {
        const filterState = getDrawerFilterState(sid);
        if (filterState.remainingOnly) {
          populateDrawerList(refs.drawerPanel, refs.drawerList, meta.attachedDeeds, refs.drawerToggleBtn, {
            dateKey,
            stationId: sid
          });
        } else {
          refs.drawerList.querySelectorAll(".w-drawer-item[data-item-id]").forEach(btn => {
            const dId = btn.dataset.itemId;
            const dDone = dId ? getItemProgress(dateKey, dId).done : false;
            btn.classList.toggle("is-done", dDone);
            const titleText = btn.querySelector(".w-drawer-item-title")?.textContent || "";
            if (dDone) btn.setAttribute("aria-label", `${titleText} — مكتمل`);
            else btn.removeAttribute("aria-label");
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
  $$("#dailyUntimedWrap .shelf-deed-btn[data-item-id]").forEach(btn => {
    const dId = btn.dataset.itemId;
    const dDone = Boolean(dId && getItemProgress(dateKey, dId).done);
    btn.classList.toggle("is-done", dDone);
    const titleText = btn.querySelector(".shelf-deed-title")?.textContent || "";
    if (dDone) btn.setAttribute("aria-label", `${titleText} — مكتمل`);
    else btn.removeAttribute("aria-label");
  });
}

let deferredAlertSyncScheduled = false;

function shouldEagerLoadAlertSync() {
  const prefs = state.alertPrefs || {};
  if (prefs.enabled === false) return false;
  return typeof Notification !== "undefined" && Notification.permission === "granted";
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
      .catch(() => {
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
    if (state.locationStatus === "resolving") {
      setHeroShimmer(refs, true);
      if (container) renderWorshipBootSkeleton(container);
    } else {
      setHeroShimmer(refs, false);
      if (refs) {
        if (refs.bigName) refs.bigName.textContent = "حدّد موقعك لحساب الأوقات";
        if (refs.bigCd) refs.bigCd.textContent = "--:--";
        if (refs.smallText) refs.smallText.textContent = "اضغط لاختيار مدينتك من القائمة";
        if (refs.smallCd) refs.smallCd.textContent = "";
      }
      if (container) renderWorshipLocationEmpty(container);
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
  if (!hasResolvedLocation()) return;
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
    const changedAlert = Boolean(alertKey) && (
      state[stateKey]
        ? autoEnableAlertsForOptionalOptions(alertKey)
        : autoDisableAlertsForOptionalOptions(alertKey)
    );
    notifyBackupDataChanged();
    syncWorshipToggleSummary();
    renderWorshipTimes();
    rescheduleAlertsIfChanged(changedAlert);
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

let stationGuidesModPromise = null;
function loadStationGuidesModule() {
  if (!stationGuidesModPromise) {
    stationGuidesModPromise = import("../worship-station-guides.js").catch(err => {
      stationGuidesModPromise = null;
      throw err;
    });
  }
  return stationGuidesModPromise;
}

async function openStationModal(st, { dateObj = state.hijri, triggerEl = null } = {}) {
  let guidesFailed = false;
  const guidesPromise = loadStationGuidesModule().catch(() => {
    guidesFailed = true;
    return null;
  });
  const [dm, guidesMod] = await Promise.all([
    loadDeedModalModule(),
    guidesPromise,
    ensureOverlaysCss(),
    ensureVerifyBadgeCss(),
    ensureDeedSharedCss()
  ]);
  resetSharedModalState();
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const guide = guidesMod && typeof guidesMod.getStationGuide === "function"
    ? guidesMod.getStationGuide(st)
    : null;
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
  const offlineNoticeHtml = guidesFailed && steps.length === 0
    ? `<p class="dlg-offline-note" role="status">تعذّر تحميل تفاصيل الخطوات دون اتصال بالإنترنت. أعد المحاولة عند توفر الاتصال.</p>`
    : "";
  const stepsHtml = steps.length > 0
    ? dm.buildAccordionHtml(steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true })
    : offlineNoticeHtml;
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
    return;
  }
  worshipBootState.barrierActive = true;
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
    scheduleDeferredAlertSync();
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
