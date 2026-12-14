// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import TzDate from "../tz-date.js";
import AstroEngine from "../astro-engine.js";
import PrayerTiming from "../prayer-timing.js";
import WorshipSchedule from "../worship-schedule.js";
import { syncChromeHeights } from "../shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  HIJRI_MONTHS,
  DOW_NAMES,
  OBLIGATORY_PRAYER_IDS,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  WORSHIP_TOGGLES,
  TIMER_FILTER_DEFS,
  DEFAULT_COLLECTION_ID,
  saveTimerFilters,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  isAdhanClipMode
} from "../state.js";
import {
  bootPage,
  toast,
  fmtTime,
  fmtCountdown,
  escapeHtml,
  monthLen,
  addHijriDays,
  hijriToGregorian,
  formatHijriDateAr,
  computeAutoHijriDate,
  CALC_METHODS,
  getActiveTimeZone,
  getHijriDateKey,
  getIslamicDayKey,
  syncHijriRollover,
  getItemProgress,
  toggleItemCompleteAll,
  syncProgressViews,
  renderProgressBadgeHtml,
  getCompletionAriaLabel,
  buildAccessibleButtonLabel,
  getTemporalBadgeLabel,
  createLibCard,
  showModal,
  closeModal,
  resetSharedModalState,
  normArSearch,
  getItemAccordionCount,
  isItemInAnyCollection,
  toggleItemInCollection,
  syncDlgSourceButton,
  closeDlgSourcePopover,
  buildAccordionHtml,
  buildModalProgressBarHtml,
  bindModalChecklistHandlers,
  renderOptionalWuduHtml,
  bindOptionalWuduHandlers,
  shouldIncludeWuduForStation,
  getAccordionItems,
  openItemModal,
  openLocationCalcHub,
  openLocationModal,
  openQiblaDialog,
  autoDetectLocationByIpIfUnset,
  syncLocationUI,
  getEffectiveAlertPrefs,
  playAlertChime,
  playAdhanClip,
  renderTrackerChecklist
} from "../core-app.js";
import {
  worshipCache,
  getBaseTimes,
  getCachedBaseTimes,
  getWorshipCacheKey,
  buildWorshipStations,
  getStationTotalSteps
} from "../worship-engine.js";

const locBannerBrandBtnEl = $("#locBannerBrandBtn");
if (locBannerBrandBtnEl) locBannerBrandBtnEl.onclick = () => openLocationModal(locBannerBrandBtnEl);
const locBannerPickBtnEl = $("#locBannerPickBtn");
if (locBannerPickBtnEl) locBannerPickBtnEl.onclick = () => openLocationModal(locBannerPickBtnEl);

const GREG_MONTHS_AR = [
  "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
  "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
];

/* Decoupled Preview Date State (independent of live tickWorshipClock & alerts) */
const previewDateState = {
  offsetDays: 0
};

function isPreviewMode() {
  return previewDateState.offsetDays !== 0;
}

function getPreviewDateState() {
  return {
    offsetDays: previewDateState.offsetDays,
    isPreview: isPreviewMode()
  };
}

function getTodayHijriForDisplay(now = new Date()) {
  if (state.hijri && state.hijri.year && state.hijri.month && state.hijri.day) {
    return { year: state.hijri.year, month: state.hijri.month, day: state.hijri.day };
  }
  const tz = getActiveTimeZone();
  const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  return addHijriDays(computeAutoHijriDate(now, 0, tz), offset);
}

function formatGregorianDateAr(civil) {
  if (!civil) return "";
  const mName = GREG_MONTHS_AR[(civil.month || 1) - 1] || String(civil.month || "");
  return `${civil.day} ${mName} ${civil.year}`;
}

function formatGregorianShortAr(civil) {
  if (!civil) return "";
  const mName = GREG_MONTHS_AR[(civil.month || 1) - 1] || String(civil.month || "");
  return `${civil.day} ${mName}`;
}

function getPreviewDateContext(now = new Date()) {
  const tz = getActiveTimeZone();
  const offsetDays = previewDateState.offsetDays;
  const isPreview = offsetDays !== 0;
  const targetDate = isPreview ? PrayerTiming.shiftCalendarDate(now, offsetDays, tz) : now;
  const civil = TzDate.getCivilDate(targetDate, tz);
  const todayHijri = getTodayHijriForDisplay(now);
  const hijri = isPreview ? addHijriDays(todayHijri, offsetDays) : todayHijri;
  return { isPreview, offsetDays, targetDate, civil, hijri, tz };
}

function renderTimesDateNav(now = new Date()) {
  const nav = $("#timesDateNav");
  if (!nav) return;
  const ctx = getPreviewDateContext(now);
  const dowName = DOW_NAMES[ctx.civil.dow] || "";
  const hijriLabel = $("#timesDateHijri");
  const gregLabel = $("#timesDateGreg");
  const previewBadge = $("#timesPreviewBadge");
  const returnBtn = $("#timesReturnTodayBtn");

  if (hijriLabel) {
    const hText = formatHijriDateAr(ctx.hijri);
    hijriLabel.textContent = dowName ? `${dowName}، ${hText}` : hText;
  }
  if (gregLabel) {
    gregLabel.textContent = formatGregorianDateAr(ctx.civil);
  }
  if (previewBadge) {
    previewBadge.hidden = !ctx.isPreview;
    if (ctx.isPreview) {
      previewBadge.textContent = ctx.offsetDays > 0 ? "معاينة يوم قادم" : "معاينة يوم سابق";
    }
  }
  if (returnBtn) {
    returnBtn.hidden = !ctx.isPreview;
  }
  nav.classList.toggle("is-preview", ctx.isPreview);
}

function buildPreviewStationsForDate(targetDate, tz) {
  const coords = { lat: state.coords.lat, lng: state.coords.lng };
  const params = PrayerTiming.buildCalcParameters(coords, state.calcSettings, AstroEngine);
  const schedule = PrayerTiming.computePrayerTimes(coords, targetDate, state.calcSettings, {
    engine: AstroEngine,
    params,
    timeZone: tz
  });
  const pt = schedule.pt;
  const sunnah = schedule.sunnah;
  const asrStart = state.showAsrFadila ? pt.asr : pt.dhuhr;
  const ishaStart = state.showIshaOpt ? pt.isha : pt.maghrib;
  const coreStations = WorshipSchedule.buildCoreWorshipStations({
    dayPt: pt,
    eveningPt: pt,
    eveningSunnah: sunnah,
    ongoingNight: schedule.ongoingNight || null,
    prevSunnah: schedule.prevSunnah || null,
    schedulePt: pt,
    asrStart,
    ishaStart,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr: schedule.nextFajr,
    eveSunset: pt.sunset,
    isAfterSunset: false,
    isPreFajr: false,
    showShuruq: state.showShuruq,
    showAsrFadila: state.showAsrFadila,
    showIshaOpt: state.showIshaOpt
  });
  return { schedule, coreStations };
}

function renderActiveDaySections(now = new Date()) {
  renderTimesDateNav(now);
  if (isPreviewMode()) {
    const ctx = getPreviewDateContext(now);
    const { coreStations } = buildPreviewStationsForDate(ctx.targetDate, ctx.tz);
    renderWorshipSections(ctx.targetDate, coreStations, {
      isPreview: true,
      previewHijri: ctx.hijri,
      previewDate: ctx.targetDate
    });
  } else {
    renderWorshipSections(now, state.stations, { isPreview: false });
  }
}

function stepPreviewDate(deltaDays) {
  const delta = Math.trunc(Number(deltaDays) || 0);
  if (!delta) return getPreviewDateState();
  previewDateState.offsetDays += delta;
  const now = new Date();
  renderActiveDaySections(now);
  const ctx = getPreviewDateContext(now);
  announceStatus(
    ctx.isPreview
      ? `معاينة أوقات الصلاة ليوم ${formatHijriDateAr(ctx.hijri)}`
      : "تمت العودة إلى أوقات اليوم"
  );
  return getPreviewDateState();
}

function resetPreviewDate() {
  if (previewDateState.offsetDays === 0) return getPreviewDateState();
  previewDateState.offsetDays = 0;
  const now = new Date();
  renderActiveDaySections(now);
  announceStatus("تمت العودة إلى أوقات اليوم");
  return getPreviewDateState();
}

const timesPrevDayBtnEl = $("#timesPrevDayBtn");
if (timesPrevDayBtnEl) timesPrevDayBtnEl.onclick = () => stepPreviewDate(-1);
const timesNextDayBtnEl = $("#timesNextDayBtn");
if (timesNextDayBtnEl) timesNextDayBtnEl.onclick = () => stepPreviewDate(1);
const timesReturnTodayBtnEl = $("#timesReturnTodayBtn");
if (timesReturnTodayBtnEl) timesReturnTodayBtnEl.onclick = () => resetPreviewDate();

/* Monthly Imsakiyah Timetable Helpers */
function getRamadanTargetYear(todayHijri) {
  const h = todayHijri && todayHijri.year && todayHijri.month
    ? todayHijri
    : getTodayHijriForDisplay(new Date());
  return h.month <= 9 ? h.year : h.year + 1;
}

function getCalcMethodLabelAr(methodId) {
  const found = Array.isArray(CALC_METHODS) ? CALC_METHODS.find(m => m.id === methodId) : null;
  return found ? found.labelAr : (methodId || "الجعفري");
}

function computeMonthlyTimetable({
  year,
  month,
  coords = state.coords,
  calcSettings = state.calcSettings,
  timeZone = getActiveTimeZone(),
  todayHijri = getTodayHijriForDisplay(new Date()),
  now = new Date()
} = {}) {
  const safeYear = Math.trunc(Number(year) || todayHijri.year);
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(Number(month) || todayHijri.month)));
  const daysCount = monthLen(safeYear, safeMonth);
  const params = PrayerTiming.buildCalcParameters(coords, calcSettings, AstroEngine);
  const firstGreg = hijriToGregorian(safeYear, safeMonth, 1, now);
  const firstZonedNoon = TzDate.civilDateToZonedNoon(
    {
      year: firstGreg.getFullYear(),
      month: firstGreg.getMonth() + 1,
      day: firstGreg.getDate()
    },
    timeZone
  );

  const rows = [];
  for (let d = 1; d <= daysCount; d++) {
    const dayDate = d === 1 ? firstZonedNoon : PrayerTiming.shiftCalendarDate(firstZonedNoon, d - 1, timeZone);
    const schedule = AstroEngine.computeDaySchedule(coords, dayDate, params, timeZone ? { timeZone } : undefined);
    const pt = schedule.pt;
    const sunnah = schedule.sunnah;
    const imsak = new Date(pt.fajr.getTime() - 10 * 60000);
    const civil = TzDate.getCivilDate(dayDate, timeZone);
    const isToday = Boolean(
      todayHijri &&
      todayHijri.year === safeYear &&
      todayHijri.month === safeMonth &&
      todayHijri.day === d
    );
    rows.push({
      hijriDay: d,
      hijriDate: { year: safeYear, month: safeMonth, day: d },
      gregDate: dayDate,
      civil,
      isToday,
      imsak,
      fajr: pt.fajr,
      sunrise: pt.sunrise,
      dhuhr: pt.dhuhr,
      maghrib: pt.maghrib,
      midnight: sunnah.middleOfTheNight
    });
  }

  return {
    year: safeYear,
    month: safeMonth,
    monthName: HIJRI_MONTHS[safeMonth - 1] || "",
    daysCount,
    rows
  };
}

function renderMonthlyTimetableBody() {
  if (!state.activeModal || !state.activeModal.isMonthlyTimetable) return;
  const dlgBody = $("#dlgBody");
  if (!dlgBody) return;

  const now = new Date();
  const todayHijri = getTodayHijriForDisplay(now);
  const { year, month } = state.activeModal;
  const tz = getActiveTimeZone();
  const displayTz = tz || (typeof Intl !== "undefined" ? (Intl.DateTimeFormat().resolvedOptions().timeZone || "التوقيت المحلي") : "التوقيت المحلي");
  const cityBase = (state.location && (state.location.cityAr || state.location.label || state.location.name)) || "العمارة";
  const cityName = (state.location && state.location.cityAr && state.location.countryAr)
    ? `${state.location.cityAr}، ${state.location.countryAr}`
    : cityBase;
  const methodLabel = getCalcMethodLabelAr(state.calcSettings && state.calcSettings.method);
  const ramadanYear = getRamadanTargetYear(todayHijri);
  const isRamadanView = month === 9 && year === ramadanYear;

  const tableData = computeMonthlyTimetable({
    year,
    month,
    coords: state.coords,
    calcSettings: state.calcSettings,
    timeZone: tz,
    todayHijri,
    now
  });

  const rowsHtml = tableData.rows.map(row => {
    const todayAttr = row.isToday ? ' class="is-today" aria-current="date"' : "";
    const dowShort = DOW_NAMES[row.civil.dow] || "";
    const dayLabel = `${row.hijriDay} ${dowShort}`;
    return `<tr${todayAttr}>
      <td class="imsakiyah-day-cell">${escapeHtml(dayLabel)}</td>
      <td>${escapeHtml(formatGregorianShortAr(row.civil))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.imsak))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.fajr))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.sunrise))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.dhuhr))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.maghrib))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.midnight))}</td>
    </tr>`;
  }).join("");

  dlgBody.innerHTML = `
    <div class="imsakiyah-sheet" id="imsakiyahSheet">
      <div class="imsakiyah-meta" id="imsakiyahMeta">
        <span class="imsakiyah-meta-item">المدينة: <strong>${escapeHtml(cityName)}</strong></span>
        <span class="imsakiyah-meta-item">طريقة الحساب: <strong>${escapeHtml(methodLabel)}</strong></span>
        <span class="imsakiyah-meta-item">المنطقة الزمنية: <strong dir="ltr">${escapeHtml(displayTz)}</strong></span>
      </div>
      <div class="imsakiyah-nav" role="group" aria-label="التنقل بين الأشهر الهجرية">
        <button type="button" class="times-date-step-btn sl" id="imsakiyahPrevMonthBtn" aria-label="الشهر الهجري السابق" title="الشهر السابق">
          ${ic("chevron_right", "s20")}
        </button>
        <h4 class="imsakiyah-month-title" id="imsakiyahMonthLabel" aria-live="polite">${escapeHtml(`${tableData.monthName} ${tableData.year} هـ`)}</h4>
        <button type="button" class="times-date-step-btn sl" id="imsakiyahNextMonthBtn" aria-label="الشهر الهجري التالي" title="الشهر التالي">
          ${ic("chevron_left", "s20")}
        </button>
      </div>
      <div class="imsakiyah-actions">
        <button type="button" class="btn tonal sl imsakiyah-action-btn" id="imsakiyahRamadanBtn" aria-pressed="${String(isRamadanView)}">
          ${ic("nights_stay", "s18")}
          <span>إمساكية رمضان ${ramadanYear} هـ</span>
        </button>
        <button type="button" class="btn outlined sl imsakiyah-action-btn" id="imsakiyahPrintBtn">
          ${ic("calendar_month", "s18")}
          <span>طباعة الإمساكية</span>
        </button>
      </div>
      <div class="imsakiyah-table-wrap">
        <table class="imsakiyah-table" id="imsakiyahTable" aria-label="${escapeHtml(`جدول أوقات الصلاة لشهر ${tableData.monthName} ${tableData.year} هـ`)}">
          <thead>
            <tr>
              <th scope="col">اليوم</th>
              <th scope="col">الميلادي</th>
              <th scope="col">الإمساك</th>
              <th scope="col">الفجر</th>
              <th scope="col">الشروق</th>
              <th scope="col">الظهر</th>
              <th scope="col">المغرب</th>
              <th scope="col">منتصف الليل</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  `;

  const prevBtn = $("#imsakiyahPrevMonthBtn", dlgBody);
  const nextBtn = $("#imsakiyahNextMonthBtn", dlgBody);
  const ramadanBtn = $("#imsakiyahRamadanBtn", dlgBody);
  const printBtn = $("#imsakiyahPrintBtn", dlgBody);

  const shiftMonth = delta => {
    let nextMonth = state.activeModal.month + delta;
    let nextYear = state.activeModal.year;
    if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    } else if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    }
    state.activeModal.year = nextYear;
    state.activeModal.month = nextMonth;
    renderMonthlyTimetableBody();
    announceStatus(`عرض إمساكية ${HIJRI_MONTHS[nextMonth - 1]} ${nextYear} هـ`);
  };

  if (prevBtn) prevBtn.onclick = () => shiftMonth(-1);
  if (nextBtn) nextBtn.onclick = () => shiftMonth(1);
  if (ramadanBtn) {
    ramadanBtn.onclick = () => {
      state.activeModal.year = ramadanYear;
      state.activeModal.month = 9;
      renderMonthlyTimetableBody();
      announceStatus(`عرض إمساكية رمضان ${ramadanYear} هـ`);
    };
  }
  if (printBtn) {
    printBtn.onclick = () => {
      if (typeof window !== "undefined" && typeof window.print === "function") {
        window.print();
      }
    };
  }
}

function openMonthlyTimetableModal({ triggerEl = null, year = null, month = null } = {}) {
  resetSharedModalState();
  const todayHijri = getTodayHijriForDisplay(new Date());
  const targetYear = Number.isInteger(year) ? year : todayHijri.year;
  const targetMonth = Number.isInteger(month) ? month : todayHijri.month;

  state.activeModal = {
    isMonthlyTimetable: true,
    year: targetYear,
    month: targetMonth
  };
  syncDlgSourceButton(null);
  closeDlgSourcePopover(false);

  const dlgTitle = $("#dlgTitle");
  if (dlgTitle) dlgTitle.textContent = "الإمساكية الشهرية";

  renderMonthlyTimetableBody();

  const modalRoot = $("#modalRoot");
  if (modalRoot) modalRoot.classList.add("modal-root--timetable");
  showModal(triggerEl, { sheet: true });
}

/* Persistent Hero Clock & In-Place Worship Rendering */
const worshipRenderState = {
  big: null,
  small: null,
  bigKey: null,
  smallKey: null,
  sectionsSignature: null,
  heroRefs: null,
  anytimeShelfOpen: null
};

function mountHeroClock(heroWrap) {
  heroWrap.innerHTML = `
    <div class="hero-clock">
      <div class="hero-meta-row">
        <div class="hero-meta-pills">
          <button type="button" class="loc-pill sl" id="locationPillBtn" aria-haspopup="dialog" aria-controls="modalRoot">
            <svg class="ms s16" aria-hidden="true"><use href="#ic-location_on"/></svg>
            <span class="loc-pill-text" id="locationPillText"></span>
            <svg class="ms s16 loc-pill-chev" aria-hidden="true"><use href="#ic-keyboard_arrow_down"/></svg>
          </button>
        </div>
        <div class="hero-meta-actions">
          <button type="button" class="hero-timetable-btn sl" id="monthlyTimetableBtn" aria-haspopup="dialog" aria-controls="modalRoot" title="الإمساكية الشهرية">
            <svg class="ms s16" aria-hidden="true"><use href="#ic-calendar_month"/></svg>
            <span>الإمساكية الشهرية</span>
          </button>
          <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog" aria-controls="modalRoot">
            <svg class="ms s20" aria-hidden="true"><use href="#ic-explore"/></svg>
          </button>
        </div>
      </div>
      <button type="button" class="hc-top sl" id="bigClockCard">
        <div>
          <div class="hc-label"><svg class="ms s16" aria-hidden="true" id="bigClockIcon"><use href="#ic-auto_awesome"/></svg><span id="bigClockLabel"></span></div>
          <div class="hc-name" id="bigClockName"></div>
        </div>
        <div class="hc-cd" id="bigClockCd"></div>
      </button>
      <button type="button" class="mini-clock sl" id="miniClockBtn">
        <span class="mc-l"><svg class="ms s16" aria-hidden="true" id="miniClockIcon"><use href="#ic-mosque"/></svg><span id="miniClockText"></span></span>
        <span class="mc-cd" id="miniClockCd"></span>
      </button>
    </div>
  `;
  const locPill = $("#locationPillBtn", heroWrap);
  const timetableBtn = $("#monthlyTimetableBtn", heroWrap);
  const qiblaBtn = $("#qiblaBtn", heroWrap);
  const bigCard = $("#bigClockCard", heroWrap);
  const miniBtn = $("#miniClockBtn", heroWrap);
  const stickyMainBtn = $("#stickyClockMainBtn");

  const openHeroEntry = (entry, triggerEl) => {
    if (!entry || !entry.item) return;
    if (entry.item.rawItem) {
      openItemModal(entry.item.rawItem, { dateObj: state.hijri, triggerEl });
    } else {
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl });
    }
  };

  locPill.onclick = () => openLocationCalcHub(locPill, "location");
  if (timetableBtn) timetableBtn.onclick = () => openMonthlyTimetableModal({ triggerEl: timetableBtn });
  if (qiblaBtn) qiblaBtn.onclick = () => openQiblaDialog({ triggerEl: qiblaBtn });
  bigCard.onclick = () => openHeroEntry(worshipRenderState.big, bigCard);
  miniBtn.onclick = () => openHeroEntry(worshipRenderState.small, miniBtn);
  if (stickyMainBtn) {
    stickyMainBtn.onclick = () => openHeroEntry(worshipRenderState.big, stickyMainBtn);
  }

  worshipRenderState.heroRefs = {
    locPill,
    locPillText: $("#locationPillText", heroWrap),
    timetableBtn,
    qiblaBtn,
    bigCard,
    miniBtn,
    bigIcon: $("#bigClockIcon", heroWrap),
    bigLabel: $("#bigClockLabel", heroWrap),
    bigName: $("#bigClockName", heroWrap),
    bigCd: $("#bigClockCd", heroWrap),
    smallIcon: $("#miniClockIcon", heroWrap),
    smallText: $("#miniClockText", heroWrap),
    smallCd: $("#miniClockCd", heroWrap),
    stickyMainBtn,
    stickyIcon: $("#stickyClockIcon"),
    stickyLabel: $("#stickyClockLabel"),
    stickyName: $("#stickyClockName"),
    stickyCd: $("#stickyClockCd")
  };
  worshipRenderState.bigKey = null;
  worshipRenderState.smallKey = null;
  syncLocationUI();
  if (typeof initStickyClockObserver === "function") initStickyClockObserver();
}

const stickyClockState = {
  initialized: false,
  heroOutOfView: false,
  observer: null,
  mq: null
};

function syncStickyClockVisibility() {
  const bar = $("#stickyClockBar");
  if (!bar) return;
  const isCompactViewport = stickyClockState.mq ? stickyClockState.mq.matches : (typeof window !== "undefined" ? window.innerWidth < 1024 : true);
  const shouldShow = Boolean(isCompactViewport && stickyClockState.heroOutOfView);
  bar.classList.toggle("is-visible", shouldShow);
  bar.setAttribute("aria-hidden", shouldShow ? "false" : "true");
  if ("inert" in bar) bar.inert = !shouldShow;
  else if (shouldShow) bar.removeAttribute("inert");
  else bar.setAttribute("inert", "");
  const btn = $("#stickyClockMainBtn", bar);
  if (btn) btn.tabIndex = shouldShow ? 0 : -1;
  syncChromeHeights();
}

function initStickyClockObserver() {
  const bar = $("#stickyClockBar");
  const heroWrap = $("#heroClockWrap");
  if (!bar || !heroWrap) return;

  const { appBarH } = syncChromeHeights();

  if (stickyClockState.observer) {
    stickyClockState.observer.disconnect();
    stickyClockState.observer = null;
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function" && !stickyClockState.mq) {
    stickyClockState.mq = window.matchMedia("(max-width: 1023px)");
    const onMqChange = () => syncStickyClockVisibility();
    if (typeof stickyClockState.mq.addEventListener === "function") {
      stickyClockState.mq.addEventListener("change", onMqChange);
    }
  }

  if (!stickyClockState.initialized && typeof window !== "undefined") {
    stickyClockState.initialized = true;
    const onResize = () => {
      syncStickyClockVisibility();
    };
    window.addEventListener("resize", onResize, { passive: true });
  }

  if (typeof IntersectionObserver === "function") {
    stickyClockState.observer = new IntersectionObserver(
      entries => {
        const entry = entries && entries[0];
        if (!entry) return;
        const { appBarH: barHeight } = syncChromeHeights();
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

function renderTimerFilterBar() {
  const bar = $("#timerFilterBar");
  if (!bar) return;
  const f = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function"
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  state.timerFilters = f;

  if (!bar._chipRefs) {
    bar.innerHTML = "";
    const refs = {};
    TIMER_FILTER_DEFS.forEach(def => {
      const row = document.createElement("label");
      row.className = "sw-row";
      row.dataset.filterKey = def.key;

      const labelSpan = document.createElement("span");
      labelSpan.className = "sw-label";
      labelSpan.textContent = def.label;

      const swSpan = document.createElement("span");
      swSpan.className = "sw";

      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = `timerFilter_${def.key}`;
      input.dataset.filterKey = def.key;
      input.setAttribute("aria-label", def.label);

      const thumb = document.createElement("span");
      thumb.className = "thumb";

      input.onchange = () => {
        const cur = state.timerFilters;
        const locked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
          ? WorshipSchedule.isTimerFilterLocked(cur, def.key)
          : (def.key === "obligatory" || (def.key === "nightPrayer" && cur && cur.nawafil));
        if (locked) {
          input.checked = true;
          handleTimerFilterToggle(def.key);
          return;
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
    const isEnabled = def.key === "obligatory" ? true : Boolean(f[def.key]);
    const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
      ? WorshipSchedule.isTimerFilterLocked(f, def.key)
      : (def.key === "obligatory" || (def.key === "nightPrayer" && f.nawafil));
    entry.input.checked = isEnabled;
    entry.row.classList.toggle("is-active", isEnabled);
    entry.row.classList.toggle("is-locked", isLocked);
    if (isLocked) {
      entry.input.setAttribute("aria-disabled", "true");
    } else {
      entry.input.removeAttribute("aria-disabled");
    }
  });
  if (typeof syncWorshipToggleSummary === "function") syncWorshipToggleSummary();
}

function handleTimerFilterToggle(key) {
  const prev = state.timerFilters;
  const isLocked = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.isTimerFilterLocked === "function"
    ? WorshipSchedule.isTimerFilterLocked(prev, key)
    : (key === "obligatory" || (key === "nightPrayer" && prev && prev.nawafil));
  if (isLocked) {
    const msg = key === "obligatory"
      ? "الأعمال الفريضة مفعّلة دائماً ولا يمكن تعطيلها"
      : "صلاة الليل مقفلة بالتفعيل أثناء تفعيل النوافل";
    announceStatus(msg);
    return;
  }
  const next = typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.toggleTimerFilterState === "function"
    ? WorshipSchedule.toggleTimerFilterState(prev, key)
    : prev;
  state.timerFilters = next;
  saveTimerFilters(next);
  renderTimerFilterBar();
  const now = new Date();
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderActiveDaySections(now);
}

function updateHeroClock(now, stations) {
  if (!stations.length) return;
  const heroWrap = $("#heroClockWrap");
  if (!heroWrap) return;
  if (!worshipRenderState.heroRefs || !heroWrap.contains(worshipRenderState.heroRefs.bigCard)) {
    mountHeroClock(heroWrap);
  }
  renderTimerFilterBar();

  const filteredHeroStations = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function" && state.timerFilters)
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

  const deedDiff = nextDeed.time > now ? (nextDeed.time - now) : (nextDeed.time - now + 86400000);
  const prayerDiff = nextPrayer.time > now ? (nextPrayer.time - now) : (nextPrayer.time - now + 86400000);

  const pair = [
    { label: "العمل القادم", item: nextDeed, diff: deedDiff, icon: "auto_awesome" },
    { label: "الصلاة القادمة", item: nextPrayer, diff: prayerDiff, icon: "mosque" }
  ].sort((a, b) => a.diff - b.diff);

  const big = pair[0];
  const small = pair[1];
  worshipRenderState.big = big;
  worshipRenderState.small = small;

  const refs = worshipRenderState.heroRefs;
  const bigKey = `${big.item.id}|${big.label}|${big.icon}|${big.item.name}`;
  if (worshipRenderState.bigKey !== bigKey) {
    setSvgIcon(refs.bigIcon, big.icon);
    refs.bigLabel.textContent = big.label;
    refs.bigName.textContent = big.item.name;
    if (refs.stickyIcon) setSvgIcon(refs.stickyIcon, big.icon);
    if (refs.stickyLabel) refs.stickyLabel.textContent = big.label;
    if (refs.stickyName) refs.stickyName.textContent = big.item.name;
    worshipRenderState.bigKey = bigKey;
  }

  const smallKey = `${small.item.id}|${small.label}|${small.icon}|${small.item.name}`;
  if (worshipRenderState.smallKey !== smallKey) {
    setSvgIcon(refs.smallIcon, small.icon);
    refs.smallText.textContent = `${small.label}: ${small.item.name}`;
    worshipRenderState.smallKey = smallKey;
  }

  const bigCdText = fmtCountdown(big.diff);
  if (refs.bigCd.firstChild && refs.bigCd.firstChild.nodeType === 3) {
    if (refs.bigCd.firstChild.nodeValue !== bigCdText) refs.bigCd.firstChild.nodeValue = bigCdText;
  } else if (refs.bigCd.textContent !== bigCdText) {
    refs.bigCd.textContent = bigCdText;
  }
  if (refs.stickyCd) {
    if (refs.stickyCd.firstChild && refs.stickyCd.firstChild.nodeType === 3) {
      if (refs.stickyCd.firstChild.nodeValue !== bigCdText) refs.stickyCd.firstChild.nodeValue = bigCdText;
    } else if (refs.stickyCd.textContent !== bigCdText) {
      refs.stickyCd.textContent = bigCdText;
    }
  }
  const smallCdText = fmtCountdown(small.diff);
  if (refs.smallCd.firstChild && refs.smallCd.firstChild.nodeType === 3) {
    if (refs.smallCd.firstChild.nodeValue !== smallCdText) refs.smallCd.firstChild.nodeValue = smallCdText;
  } else if (refs.smallCd.textContent !== smallCdText) {
    refs.smallCd.textContent = smallCdText;
  }
}


function getActiveFilteredCoreStations() {
  const rawCoreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  const rawGroupedMafatih = worshipCache.groupedMafatih || new Map();
  const rawAnytimeDeeds = worshipCache.anytimeDeeds || state.stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily"));
  const filters = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function")
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  const filtered = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function")
    ? WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters)
    : { coreStations: rawCoreStations };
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

function partitionStations(now, stations) {
  return WorshipSchedule.partitionStations(now, stations);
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

function formatDeedDrawerMeta(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(label);
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  return parts.join(" • ");
}

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = [], isPreview = false) {
  const totalSteps = getStationTotalSteps(st);
  const prog = isPreview ? { done: false, checked: [] } : getItemProgress(dateKey, st.id);
  const isActive = !isPreview && mode === "active";
  const isEnded = !isPreview && mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTime(st.time) : "";
  const footHtml = isPreview
    ? ""
    : `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, st.id, totalSteps, prog)}`;
  const chkIconName = (!isPreview && prog.done) ? "check_circle-fill" : "radio_button_unchecked";
  const chkAriaLabel = isPreview
    ? `معاينة فقط — ${st.name}`
    : getCompletionAriaLabel(st.name, prog.done, "اكتمل");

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
    card.className = "w-card sl";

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
      if (meta.st.rawItem) openItemModal(meta.st.rawItem, { dateObj: state.hijri, triggerEl: card });
      else openStationModal(meta.st, { dateObj: state.hijri, triggerEl: card, previewMode: Boolean(meta.isPreview) });
    };

    const chkBtn = document.createElement("button");
    chkBtn.type = "button";
    chkBtn.className = "card-check-btn sl";
    chkBtn.dataset.itemId = st.id;
    chkBtn.innerHTML = `${ic(chkIconName, "s18")}<span class="card-check-label">اكتمل</span>`;
    chkBtn.onclick = e => {
      if (e) e.stopPropagation();
      const meta = wrap._meta;
      if (!meta || !meta.st || meta.isPreview) return;
      const res = toggleItemCompleteAll(meta.dateKey, meta.st.id, meta.totalSteps);
      syncProgressViews(meta.dateKey);
      const msg = res.done ? `تم إتمام «${meta.st.name}»` : `تم إلغاء إتمام «${meta.st.name}»`;
      toast(msg);
      announceStatus(msg);
    };

    mainRow.appendChild(card);
    mainRow.appendChild(chkBtn);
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
      chkBtn,
      chkIcon: $(".ms", chkBtn),
      drawerToggleBtn: null,
      drawerCountEl: null
    };
  }

  wrap._meta = { st, dateKey, totalSteps, attachedDeeds, isPreview: Boolean(isPreview) };
  const refs = wrap._refs;

  wrap.classList.toggle("active-now", isActive);
  wrap.classList.toggle("ended-fixed", isEnded);
  wrap.classList.toggle("is-done", !isPreview && prog.done);
  wrap.classList.toggle("is-preview", Boolean(isPreview));

  refs.card.classList.toggle("active-now", isActive);
  refs.card.classList.toggle("ended-fixed", isEnded);
  refs.card.classList.toggle("is-done", !isPreview && prog.done);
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

  const pressedStr = String(!isPreview && prog.done);
  if (refs.chkBtn.getAttribute("aria-pressed") !== pressedStr) {
    refs.chkBtn.setAttribute("aria-pressed", pressedStr);
  }
  if (refs.chkBtn.getAttribute("aria-label") !== chkAriaLabel) {
    refs.chkBtn.setAttribute("aria-label", chkAriaLabel);
  }
  refs.chkBtn.disabled = Boolean(isPreview);
  refs.chkBtn.classList.toggle("is-preview-disabled", Boolean(isPreview));
  if (isPreview) {
    refs.chkBtn.setAttribute("aria-disabled", "true");
  } else {
    refs.chkBtn.removeAttribute("aria-disabled");
  }
  if (refs.chkIcon) setSvgIcon(refs.chkIcon, chkIconName);

  // Contextual Mafatih acts bottom-sheet trigger for this core station
  if (attachedDeeds.length > 0) {
    if (!refs.drawerToggleBtn) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "w-drawer-toggle sl";
      toggleBtn.dataset.drawerStation = st.id;
      toggleBtn.setAttribute("aria-haspopup", "dialog");
      toggleBtn.setAttribute("aria-controls", "modalRoot");
      toggleBtn.innerHTML = `
        <span class="w-drawer-toggle-main">
          ${ic("menu_book", "s16")}
          <span class="w-drawer-toggle-label">أعمال مفاتيح</span>
          <span class="w-drawer-count"></span>
        </span>
        ${ic("chevron_left", "s18 w-drawer-chev")}
      `;
      toggleBtn.onclick = e => {
        if (e) e.stopPropagation();
        const meta = wrap._meta;
        if (!meta || !meta.st || !meta.attachedDeeds || !meta.attachedDeeds.length) return;
        openStationActsSheet(meta.st, meta.attachedDeeds, {
          dateKey: meta.dateKey,
          triggerEl: toggleBtn
        });
      };

      wrap.appendChild(toggleBtn);
      refs.drawerToggleBtn = toggleBtn;
      refs.drawerCountEl = $(".w-drawer-count", toggleBtn);
    }

    const countStr = String(attachedDeeds.length);
    if (refs.drawerCountEl.textContent !== countStr) {
      refs.drawerCountEl.textContent = countStr;
    }
    const toggleAriaLabel = buildAccessibleButtonLabel(
      ["أعمال مفاتيح", countStr],
      st && st.name ? `لوقت ${st.name}` : ""
    );
    if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
      refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
    }
  } else if (refs.drawerToggleBtn) {
    refs.drawerToggleBtn.remove();
    refs.drawerToggleBtn = null;
    refs.drawerCountEl = null;
  }

  return wrap;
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

function isDesktopViewport() {
  return typeof window !== "undefined" && typeof window.innerWidth === "number" && window.innerWidth >= 1024;
}

function syncAnytimeShelf(existingShelf, anytimeDeeds) {
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf daily-untimed-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال ومناسبات اليوم بدون وقت محدد");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl";
    toggleBtn.id = "anytimeShelfToggle";
    toggleBtn.setAttribute("aria-controls", "anytimeShelfPanel");
    toggleBtn.innerHTML = `
      <span class="anytime-shelf-toggle-main">
        ${ic("auto_awesome", "s20")}
        <span style="min-width:0">
          <div class="anytime-shelf-title">أعمال ومناسبات اليوم</div>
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
      const currentOpen = worshipRenderState.anytimeShelfOpen === null
        ? isDesktopViewport()
        : Boolean(worshipRenderState.anytimeShelfOpen);
      const nextOpen = !currentOpen;
      worshipRenderState.anytimeShelfOpen = nextOpen;
      toggleBtn.setAttribute("aria-expanded", String(nextOpen));
      panel.hidden = !nextOpen;
      shelf.classList.toggle("is-open", nextOpen);
    };

    shelf.appendChild(toggleBtn);
    shelf.appendChild(panel);
    shelf._refs = {
      toggleBtn,
      countEl: $("#anytimeShelfCount", toggleBtn),
      panel,
      grid,
      deedSig: null
    };
  }

  const refs = shelf._refs;
  const isOpen = worshipRenderState.anytimeShelfOpen === null
    ? isDesktopViewport()
    : Boolean(worshipRenderState.anytimeShelfOpen);
  if (refs.toggleBtn.getAttribute("aria-expanded") !== String(isOpen)) {
    refs.toggleBtn.setAttribute("aria-expanded", String(isOpen));
  }
  if (refs.panel.hidden !== !isOpen) {
    refs.panel.hidden = !isOpen;
  }
  shelf.classList.toggle("is-open", isOpen);
  const badgeText = `${anytimeDeeds.length} عمل`;
  if (refs.countEl.textContent !== badgeText) {
    refs.countEl.textContent = badgeText;
  }

  const deedSig = anytimeDeeds.map(d => d.id).join(",");
  if (refs.deedSig !== deedSig) {
    refs.grid.innerHTML = "";
    anytimeDeeds.forEach(deed => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "shelf-deed-btn sl";
      btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
      const titleEl = document.createElement("span");
      titleEl.className = "shelf-deed-title";
      titleEl.textContent = deed.name || "";
      const metaEl = document.createElement("span");
      metaEl.className = "shelf-deed-meta";
      const pillEl = document.createElement("span");
      pillEl.className = "shelf-deed-pill";
      pillEl.textContent = deed.isOccasion ? "مناسبة اليوم" : (deed.isWeekly ? "أسبوعي" : "يومي");
      metaEl.appendChild(pillEl);
      if (deed.kind) {
        const kindEl = document.createElement("span");
        kindEl.textContent = deed.kind;
        metaEl.appendChild(kindEl);
      }
      btn.appendChild(titleEl);
      btn.appendChild(metaEl);
      btn.onclick = () => {
        if (deed.rawItem) openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: btn });
      };
      refs.grid.appendChild(btn);
    });
    refs.deedSig = deedSig;
  }

  return shelf;
}

function renderDailyUntimedSidebar(anytimeDeeds) {
  const wrap = $("#dailyUntimedWrap");
  if (!wrap) return;
  if (!Array.isArray(anytimeDeeds) || anytimeDeeds.length === 0) {
    wrap.hidden = true;
    wrap.innerHTML = "";
    return;
  }
  const existingShelf = wrap.querySelector(".anytime-shelf");
  const shelf = syncAnytimeShelf(existingShelf, anytimeDeeds);
  if (shelf.parentNode !== wrap) {
    wrap.innerHTML = "";
    wrap.appendChild(shelf);
  }
  wrap.hidden = false;
}

function renderWorshipSections(now, stations, options = {}) {
  const container = $("#worshipSections");
  if (!container) return;

  const isPreview = Boolean(options && options.isPreview);
  const previewHijri = options && options.previewHijri ? options.previewHijri : null;

  const rawCoreStations = isPreview
    ? (Array.isArray(stations) ? stations.filter(s => s && s.isCore !== false) : [])
    : (worshipCache.coreStations || stations.filter(s => s.isCore));
  const rawGroupedMafatih = isPreview ? new Map() : (worshipCache.groupedMafatih || new Map());
  const rawAnytimeDeeds = isPreview
    ? []
    : (worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily")));

  const filters = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.normalizeTimerFilters === "function")
    ? WorshipSchedule.normalizeTimerFilters(state.timerFilters)
    : state.timerFilters;
  const filtered = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.filterWorshipSchedule === "function")
    ? WorshipSchedule.filterWorshipSchedule(rawCoreStations, rawGroupedMafatih, rawAnytimeDeeds, filters)
    : { coreStations: rawCoreStations, groupedMafatih: rawGroupedMafatih, anytimeDeeds: rawAnytimeDeeds };

  const coreStations = filtered.coreStations;
  const groupedMafatih = filtered.groupedMafatih;
  const sortedGroupedMafatih = new Map();
  if (groupedMafatih && typeof groupedMafatih.forEach === "function") {
    groupedMafatih.forEach((list, stationId) => {
      const sorted = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.sortDrawerDeeds === "function")
        ? WorshipSchedule.sortDrawerDeeds(now, list)
        : (Array.isArray(list) ? list : []);
      sortedGroupedMafatih.set(stationId, sorted);
    });
  }
  const anytimeDeeds = isPreview ? [] : getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih);

  const { activeNow, upcoming, endedFixed } = isPreview
    ? { activeNow: [], upcoming: coreStations, endedFixed: [] }
    : partitionStations(now, coreStations);
  const dateKey = isPreview
    ? (getHijriDateKey(previewHijri) || TzDate.getCivilDateKey(now, getActiveTimeZone()))
    : (getHijriDateKey(state.hijri) || getIslamicDayKey(now));
  const filterSig = filters
    ? `${filters.nightPrayer ? 1 : 0}${filters.nawafil ? 1 : 0}${filters.taqibat ? 1 : 0}${filters.adhkar ? 1 : 0}`
    : "1111";
  const groupSig = list => list.map(st => {
    const deedIds = (sortedGroupedMafatih.get(st.id) || []).map(d => (d && d.id != null ? String(d.id) : "")).join(";");
    return `${st.id}@${st.time ? fmtTime(st.time) : "anytime"}|${st.name}|${deedIds}`;
  }).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `${isPreview ? "prev:" : "live:"}${dateKey}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0) {
    return;
  }

  const activeEl = document.activeElement;
  const focusInsideSections = Boolean(activeEl && container.contains(activeEl));

  if (!isPreview) {
    renderDailySummary(coreStations, now);
  }

  const existingWraps = new Map();
  container.querySelectorAll(".w-card-wrap[data-station-id]").forEach(el => {
    const id = el.dataset.stationId;
    if (!existingWraps.has(id)) {
      existingWraps.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingPrayerGroups = new Map();
  container.querySelectorAll(".prayer-group[data-prayer-group]").forEach(el => {
    const id = el.dataset.prayerGroup;
    if (!existingPrayerGroups.has(id)) {
      existingPrayerGroups.set(id, el);
    } else {
      el.remove();
    }
  });

  const existingHeads = new Map();
  const existingGrids = new Map();
  let existingShelf = null;
  for (let i = 0; i < container.children.length; i++) {
    const ch = container.children[i];
    if (ch.classList.contains("sec-title") && ch.dataset && ch.dataset.sectionHead) {
      existingHeads.set(ch.dataset.sectionHead, ch);
    } else if (ch.classList.contains("two-col-grid") && ch.dataset && ch.dataset.sectionMode) {
      existingGrids.set(ch.dataset.sectionMode, ch);
    } else if (ch.classList.contains("anytime-shelf")) {
      existingShelf = ch;
    }
  }

  const groups = isPreview
    ? [{
      title: previewHijri ? `مواقيت ${formatHijriDateAr(previewHijri)}` : "مواقيت اليوم المعاين",
      icon: "calendar_month",
      items: upcoming,
      mode: "preview"
    }]
    : [
      { title: "النشطة الآن", icon: "play_circle", items: activeNow, mode: "active" },
      { title: "الأوقات القادمة", icon: "upcoming", items: upcoming, mode: "upcoming" },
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

    let head = existingHeads.get(g.mode);
    if (!head) {
      head = document.createElement("div");
      head.className = "sec-title";
      head.dataset.sectionHead = g.mode;
    }
    const desiredHeadMain = `<span class="sec-title-main">${ic(g.icon, "s18")}${escapeHtml(g.title)}</span>`;
    const mainSpan = head.querySelector(".sec-title-main");
    if (!mainSpan || mainSpan.textContent !== g.title) {
      if (toggleBtn && toggleBtn.parentNode === head) toggleBtn.remove();
      head.innerHTML = desiredHeadMain;
    }

    const isFilterHead = Boolean(toggleBtn && g.mode === targetFilterHeadMode);
    head.classList.toggle("sec-title-has-filter", isFilterHead);
    if (isFilterHead) {
      if (toggleBtn.parentNode !== head) {
        head.appendChild(toggleBtn);
      }
    } else if (toggleBtn && toggleBtn.parentNode === head) {
      toggleBtn.remove();
    }

    let grid = existingGrids.get(g.mode);
    if (!grid) {
      grid = document.createElement("div");
      grid.className = "two-col-grid";
      grid.dataset.sectionMode = g.mode;
    }

    desiredTopLevel.push(head);
    if (isFilterHead && worshipOptionsDisclosureEl) {
      desiredTopLevel.push(worshipOptionsDisclosureEl);
    }
    desiredTopLevel.push(grid);
    activeGroupEntries.push({ g, grid });
  }

  if (!isPreview) {
    renderDailyUntimedSidebar(anytimeDeeds);
  }

  // Ensure headings and grids are connected in canonical order before moving cards
  reconcileChildOrder(container, desiredTopLevel);
  syncWorshipOptionsState();

  const createDivider = () => {
    const hr = document.createElement("hr");
    hr.className = "worship-group-divider";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  };

  for (let i = 0; i < activeGroupEntries.length; i++) {
    const { g, grid } = activeGroupEntries[i];
    const blocks = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.groupSectionStations === "function")
      ? WorshipSchedule.groupSectionStations(g.items, { mode: g.mode })
      : [{ type: "standalone", items: g.items }];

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

        const existingPrayerWrap = existingWraps.get(prayerSt.id) || null;
        if (existingPrayerWrap) existingWraps.delete(prayerSt.id);
        const prayerAttached = sortedGroupedMafatih.get(prayerSt.id) || [];
        const prayerWrap = syncWorshipCardWrap(existingPrayerWrap, prayerSt, g.mode, dateKey, prayerAttached, isPreview);
        prayerWrap.classList.add("is-obligatory-prayer");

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
          const assocWraps = list.map(assocSt => {
            const existingAssoc = existingWraps.get(assocSt.id) || null;
            if (existingAssoc) existingWraps.delete(assocSt.id);
            const assocAttached = sortedGroupedMafatih.get(assocSt.id) || [];
            const assocWrap = syncWorshipCardWrap(existingAssoc, assocSt, g.mode, dateKey, assocAttached, isPreview);
            assocWrap.classList.remove("is-obligatory-prayer");
            return assocWrap;
          });
          reconcileChildOrder(actsGrid, assocWraps);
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
          const existing = existingWraps.get(st.id) || null;
          if (existing) existingWraps.delete(st.id);
          const attachedDeeds = sortedGroupedMafatih.get(st.id) || [];
          const wrap = syncWorshipCardWrap(existing, st, g.mode, dateKey, attachedDeeds, isPreview);
          const isObligatory = Boolean(st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)));
          wrap.classList.toggle("is-obligatory-prayer", isObligatory);
          desiredGridChildren.push(wrap);
        }
      }
    }
    reconcileChildOrder(grid, desiredGridChildren);
  }

  // Remove any stale wraps and prayer groups no longer present
  existingWraps.forEach(el => el.remove());
  existingPrayerGroups.forEach(el => el.remove());

  worshipRenderState.sectionsSignature = nextSignature;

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
  if (isPreviewMode()) return;
  const stationMap = new Map(state.stations.map(s => [s.id, s]));
  $$("#worshipSections .w-card-wrap[data-item-id]").forEach(wrap => {
    const itemId = wrap.dataset.itemId;
    const st = stationMap.get(itemId);
    const card = $(".w-card", wrap);
    const chkBtn = $(".card-check-btn", wrap);
    const totalSteps = st ? getStationTotalSteps(st) : parseInt(card?.dataset.totalSteps || "0", 10);
    if (card) card.dataset.totalSteps = String(totalSteps);
    const prog = getItemProgress(dateKey, itemId);
    wrap.classList.toggle("is-done", prog.done);
    if (card) {
      card.classList.toggle("is-done", prog.done);
      const foot = $(".card-prog-foot", card);
      if (foot) {
        const isEnded = wrap.classList.contains("ended-fixed");
        foot.innerHTML = `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)}`;
      }
    }
    if (chkBtn) {
      chkBtn.setAttribute("aria-pressed", String(prog.done));
      chkBtn.setAttribute("aria-label", getCompletionAriaLabel(st ? st.name : "", prog.done, "اكتمل"));
      setSvgIcon($(".ms", chkBtn), prog.done ? "check_circle-fill" : "radio_button_unchecked");
    }
  });

  if (state.activeModal && state.activeModal.isStationActsSheet && $("#modalRoot") && !$("#modalRoot").hidden) {
    const stationBtn = $("#stationActsCompleteBtn");
    if (stationBtn && state.activeModal.itemId) {
      const stProg = getItemProgress(dateKey, state.activeModal.itemId);
      stationBtn.setAttribute("aria-pressed", String(stProg.done));
      stationBtn.setAttribute("aria-label", getCompletionAriaLabel(state.activeModal.title || "", stProg.done, "اكتمل"));
      const iconEl = $(".ms", stationBtn);
      if (iconEl) setSvgIcon(iconEl, stProg.done ? "check_circle-fill" : "radio_button_unchecked");
      const labelEl = $(".station-acts-complete-label", stationBtn);
      if (labelEl) labelEl.textContent = stProg.done ? "مكتمل" : "إتمام المحطة";
    }
  }
}

function loadFiredAlerts(todayKey) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const prefix = `${todayKey}-`;
      Object.keys(raw).forEach(k => {
        if (k.startsWith(prefix) && raw[k]) out[k] = true;
      });
    }
  } catch {}
  return out;
}

function saveFiredAlerts(firedMap, todayKey) {
  const pruned = {};
  const prefix = `${todayKey}-`;
  Object.keys(firedMap || {}).forEach(k => {
    if (k.startsWith(prefix) && firedMap[k]) pruned[k] = true;
  });
  try {
    localStorage.setItem(FIRED_ALERTS_KEY, JSON.stringify(pruned));
  } catch {}
}

function showPrayerNotification(title, options) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  if ("serviceWorker" in navigator && typeof navigator.serviceWorker.getRegistration === "function") {
    navigator.serviceWorker.getRegistration().then(reg => {
      if (reg && reg.active && typeof reg.showNotification === "function") {
        return reg.showNotification(title, options);
      }
      new Notification(title, options);
    }).catch(() => {
      try { new Notification(title, options); } catch {}
    });
    return;
  }
  try { new Notification(title, options); } catch {}
}

const MAX_STATION_TIMEOUT_MS = 2147483647;
const SW_PERIODIC_SYNC_TAG = "prayer-alerts-sync";
const SW_PERIODIC_SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000;
let nextStationAlertTimer = null;
let nextStationAlertTargetMs = null;
let lastSwScheduleSig = null;

const EXTRA_ALERT_STATION_IDS = new Set([
  "fajr", "nafila_fajr", "bayn", "morning_deeds", "nafila_dhuhr", "nafila_asr",
  "ghuroob", "nafila_maghrib", "ghufayla", "watira", "layl", "sahar"
]);

function getStationAlertPrefKey(stationId) {
  if (stationId === "subh") return "fajr";
  if (stationId === "shuruq") return "shuruq";
  if (stationId === "dhuhr") return "dhuhr";
  if (stationId === "asr") return "asr";
  if (stationId === "maghrib") return "maghrib";
  if (stationId === "isha") return "isha";
  if (stationId === "imsak") return "imsak";
  if (stationId === "midnight") return "midnight";
  if (EXTRA_ALERT_STATION_IDS.has(stationId)) return "extraStations";
  return null;
}

function getAlertSpecialStations(now) {
  if (typeof worshipCache !== "undefined" && worshipCache && worshipCache.alertSpecials) {
    return worshipCache.alertSpecials;
  }
  if (typeof getCachedBaseTimes === "function") {
    const { baseTimes, nextBaseTimes, prevBaseTimes, ongoingSunnah } = getCachedBaseTimes(now);
    const scheduleCtx = WorshipSchedule.resolveScheduleTimeContext({
      now,
      baseTimes,
      prevBaseTimes,
      nextBaseTimes,
      ongoingSunnah,
      showAsrFadila: state.showAsrFadila,
      showIshaOpt: state.showIshaOpt
    });
    const activeMidnightSunnah = (scheduleCtx.isPreFajr && scheduleCtx.ongoingNight && scheduleCtx.ongoingNight.middleOfTheNight && !Number.isNaN(scheduleCtx.ongoingNight.middleOfTheNight.getTime()) && now <= scheduleCtx.ongoingNight.middleOfTheNight)
      ? scheduleCtx.ongoingNight
      : null;
    return WorshipSchedule.buildAlertSpecialStations(scheduleCtx.dayPt, scheduleCtx.calendarDaySunnah || baseTimes.sunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  }
  return {};
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

  const specials = getAlertSpecialStations(now);
  if (prefs.shuruq && !byId.has("shuruq") && specials.shuruq && specials.shuruq.time) {
    byId.set("shuruq", specials.shuruq);
  }
  if (prefs.imsak && !byId.has("imsak") && specials.imsak && specials.imsak.time) {
    byId.set("imsak", specials.imsak);
  }
  if (prefs.midnight && !byId.has("midnight") && specials.midnight && specials.midnight.time) {
    byId.set("midnight", specials.midnight);
  }

  const baseStations = [...byId.values()];
  const result = [...baseStations];
  const preMins = Number(prefs.preAlertMinutes) || 0;
  if (preMins > 0) {
    baseStations.forEach(st => {
      if (!st || !st.id || EXTRA_ALERT_STATION_IDS.has(st.id)) return;
      if (!st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
      result.push({
        id: `${st.id}-pre-${preMins}`,
        baseStationId: st.id,
        isPreAlert: true,
        preAlertMinutes: preMins,
        name: st.name,
        time: new Date(st.time.getTime() - preMins * 60 * 1000),
        targetTime: st.time
      });
    });
  }

  return result.sort((a, b) => a.time.getTime() - b.time.getTime());
}

function buildSwSchedulePayload(now, stations) {
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const prefs = getEffectiveAlertPrefs();
  const alertStations = buildAlertStations(now, stations);
  const items = [];
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    if (st.isPreAlert) {
      const targetFmt = fmtTime(st.targetTime || st.time);
      items.push({
        id: st.id,
        baseStationId: st.baseStationId || st.id,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        name: st.name,
        title: `مفاتيح الجنان — تذكير قبل ${st.name}`,
        body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
        tag: `${dayKey}-${st.id}`
      });
    } else {
      items.push({
        id: st.id,
        name: st.name,
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag: `${dayKey}-${st.id}`
      });
    }
  });
  return {
    dayKey,
    timezone,
    preAlertMinutes: prefs.preAlertMinutes,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt: now.getTime(),
    stations: items
  };
}

function notifyServiceWorkerAlertFired(tag, dayKey) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const msg = { type: "MARK_PRAYER_FIRED", tag, dayKey };
  try {
    if (navigator.serviceWorker.controller && typeof navigator.serviceWorker.controller.postMessage === "function") {
      navigator.serviceWorker.controller.postMessage(msg);
      return;
    }
    if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(reg => {
        if (reg && reg.active && typeof reg.active.postMessage === "function") {
          reg.active.postMessage(msg);
        }
      }).catch(() => {});
    }
  } catch {}
}

function syncScheduleToServiceWorker(now, stations, force = false) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!("Notification" in window) || Notification.permission !== "granted") return null;
  const payload = buildSwSchedulePayload(now, stations);
  const sig = `${payload.dayKey}|${payload.timezone}|${payload.preAlertMinutes || 0}|${payload.stations.map(s => `${s.id}:${s.timeMs}:${s.formattedTime}:${s.name}:${s.isPreAlert ? 1 : 0}`).join(",")}`;
  if (!force && sig === lastSwScheduleSig) return payload;
  lastSwScheduleSig = sig;

  const postToReg = reg => {
    if (!reg) return;
    const target = reg.active || navigator.serviceWorker.controller;
    if (target && typeof target.postMessage === "function") {
      try { target.postMessage({ type: "SYNC_PRAYER_SCHEDULE", schedule: payload }); } catch {}
    }
    if (reg.periodicSync && typeof reg.periodicSync.register === "function") {
      const registerPeriodic = () => {
        try {
          reg.periodicSync.register(SW_PERIODIC_SYNC_TAG, { minInterval: SW_PERIODIC_SYNC_MIN_INTERVAL_MS }).catch(() => {});
        } catch {}
      };
      if (navigator.permissions && typeof navigator.permissions.query === "function") {
        navigator.permissions.query({ name: "periodic-background-sync" }).then(status => {
          if (status && status.state === "granted") registerPeriodic();
        }).catch(() => {});
      } else {
        registerPeriodic();
      }
    }
  };

  try {
    if (navigator.serviceWorker.ready && typeof navigator.serviceWorker.ready.then === "function") {
      navigator.serviceWorker.ready.then(postToReg).catch(() => {});
    } else if (typeof navigator.serviceWorker.getRegistration === "function") {
      navigator.serviceWorker.getRegistration().then(postToReg).catch(() => {});
    }
  } catch {}
  return payload;
}

function scheduleNextStationAlert(now, stations) {
  const nowMs = now.getTime();
  const alertStations = buildAlertStations(now, stations);
  let nextStation = null;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const t = st.time.getTime();
    if (t > nowMs && (!nextStation || t < nextStation.time.getTime())) {
      nextStation = st;
    }
  });

  if (!nextStation) {
    if (nextStationAlertTimer !== null) {
      clearTimeout(nextStationAlertTimer);
      nextStationAlertTimer = null;
      nextStationAlertTargetMs = null;
    }
    return null;
  }

  const targetMs = nextStation.time.getTime();
  const delay = Math.min(Math.max(0, targetMs - nowMs), MAX_STATION_TIMEOUT_MS);
  if (nextStationAlertTimer !== null && nextStationAlertTargetMs === targetMs) {
    return { id: nextStation.id, time: targetMs, delay };
  }
  if (nextStationAlertTimer !== null) {
    clearTimeout(nextStationAlertTimer);
  }
  nextStationAlertTargetMs = targetMs;
  nextStationAlertTimer = setTimeout(() => {
    nextStationAlertTimer = null;
    nextStationAlertTargetMs = null;
    if (typeof tickWorshipClock === "function") tickWorshipClock();
  }, delay);
  return { id: nextStation.id, time: targetMs, delay };
}

function checkStationNotifications(now, stations) {
  const keyPrefix = TzDate.getCivilDateKey(now, getActiveTimeZone());
  const alertStations = typeof buildAlertStations === "function" ? buildAlertStations(now, stations) : (stations || []);
  let changed = false;
  let firedMainStation = null;
  let firedPreAlert = false;
  let firedPreAlertStation = null;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const elapsed = now.getTime() - st.time.getTime();
    const fk = `${keyPrefix}-${st.id}`;
    if (elapsed >= 0 && elapsed <= ALERT_CATCHUP_MS && !state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      if (st.isPreAlert) {
        firedPreAlert = true;
        firedPreAlertStation = st;
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          body: `بعد ${st.preAlertMinutes} دقائق يحين وقت ${st.name} (${targetFmt})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: "./index.html", stationId: st.id, baseStationId: st.baseStationId || st.id, stationName: st.name, isPreAlert: true }
        });
      } else {
        firedMainStation = st;
        showPrayerNotification(`مفاتيح الجنان — ${st.name}`, {
          body: `حان الآن وقت ${st.name} (${fmtTime(st.time)})`,
          icon: "./assets/icons/icon-192.png",
          tag: fk,
          dir: "rtl",
          lang: "ar",
          data: { url: `./index.html?playAdhan=${encodeURIComponent(st.id)}`, stationId: st.id, stationName: st.name, isPreAlert: false }
        });
      }
      if (typeof notifyServiceWorkerAlertFired === "function") {
        notifyServiceWorkerAlertFired(fk, keyPrefix);
      }
    }
  });
  if (changed) {
    const prefs = typeof getEffectiveAlertPrefs === "function" ? getEffectiveAlertPrefs() : null;
    const soundMode = prefs ? prefs.soundMode : "soft";
    if (soundMode !== "off") {
      const isAdhan = Boolean(prefs && typeof isAdhanClipMode === "function" && isAdhanClipMode(soundMode));
      if (firedMainStation && isAdhan && typeof playAdhanClip === "function") {
        Promise.resolve(
          playAdhanClip(soundMode, {
            fromUserGesture: false,
            stationId: firedMainStation.id,
            stationName: firedMainStation.name
          })
        ).catch(() => {});
      } else if (firedPreAlert && isAdhan && typeof playAlertChime === "function") {
        playAlertChime("soft", {
          fromUserGesture: false,
          stationName: firedPreAlertStation ? firedPreAlertStation.name : ""
        });
      } else if (typeof playAlertChime === "function") {
        const targetStation = firedMainStation || firedPreAlertStation;
        playAlertChime(undefined, {
          fromUserGesture: false,
          stationName: targetStation ? targetStation.name : ""
        });
      }
    }
    saveFiredAlerts(state.firedToday, keyPrefix);
  }
}

function renderWorshipTimes() {
  const now = new Date();
  state.stationsDayKey = getIslamicDayKey(now);
  state.stations = buildWorshipStations(now);
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  renderActiveDaySections(now);
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
  syncScheduleToServiceWorker(now, coreStations);
  if (state.activeModal && state.activeModal.isMonthlyTimetable && $("#modalRoot") && !$("#modalRoot").hidden) {
    renderMonthlyTimetableBody();
  }
  if (state.renderedTabs.tracker) {
    renderTrackerChecklist(now);
  } else {
    state.dirtyTabs.tracker = true;
  }
}

function tickWorshipClock() {
  const now = new Date();
  const hijriRolled = syncHijriRollover(now);
  const dayKey = getIslamicDayKey(now);
  if (hijriRolled || !state.stations.length || state.stationsDayKey !== dayKey || worshipCache.key !== getWorshipCacheKey(now)) {
    renderWorshipTimes();
    return;
  }
  const coreStations = worshipCache.coreStations || state.stations.filter(s => s.isCore);
  updateHeroClock(now, coreStations);
  if (!isPreviewMode()) {
    renderTimesDateNav(now);
    renderWorshipSections(now, state.stations, { isPreview: false });
  }
  checkStationNotifications(now, coreStations);
  scheduleNextStationAlert(now, coreStations);
}

const worshipOptionsDisclosureEl = $("#worshipOptionsDisclosure");
const worshipOptionsPanelEl = $("#worshipOptionsPanel");
let worshipOptionsToggleEl = $("#worshipOptionsToggle");
let worshipOptionsOpen = false;

function getFilterAnchorHead(container) {
  if (!container) return null;
  return container.querySelector(':scope > .sec-title[data-section-head="active"]')
    || container.querySelector(':scope > .sec-title[data-section-head]');
}

function ensureWorshipOptionsToggleBtn() {
  if (worshipOptionsToggleEl) return worshipOptionsToggleEl;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "worship-filter-icon-btn sl";
  btn.id = "worshipOptionsToggle";
  btn.setAttribute("aria-label", "تصفية الأعمال الاختيارية والفضيلة");
  btn.title = "أعمال اختيارية وفضيلة";
  btn.setAttribute("aria-expanded", "false");
  btn.setAttribute("aria-controls", "worshipOptionsDisclosure");
  btn.innerHTML = `${ic("tune", "s20")}<span class="wo-filter-btn-badge" id="worshipFilterBtnBadge" aria-hidden="true" hidden>0</span>`;
  btn.onclick = () => {
    worshipOptionsOpen = !worshipOptionsOpen;
    syncWorshipOptionsState();
  };
  worshipOptionsToggleEl = btn;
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
  const filterCount = ["nightPrayer", "nawafil", "taqibat", "adhkar"].reduce((acc, k) => acc + (f[k] ? 1 : 0), 0);
  const toggleCount = WORSHIP_TOGGLES.reduce((acc, { stateKey }) => acc + (state[stateKey] ? 1 : 0), 0);
  const activeCount = filterCount + toggleCount;

  const badge = $("#worshipToggleCountBadge");
  if (badge) {
    badge.textContent = `مفعّل (${activeCount})`;
    badge.dataset.activeCount = String(activeCount);
  }

  const btnBadge = $("#worshipFilterBtnBadge");
  if (btnBadge) {
    btnBadge.textContent = String(activeCount);
    btnBadge.hidden = activeCount === 0;
  }

  if (worshipOptionsToggleEl) {
    worshipOptionsToggleEl.classList.toggle("has-active-filters", activeCount > 0);
    const label = activeCount > 0
      ? buildAccessibleButtonLabel([String(activeCount)], `تصفية الأعمال الاختيارية والفضيلة (${activeCount} مفعّل)`)
      : buildAccessibleButtonLabel([], "تصفية الأعمال الاختيارية والفضيلة");
    worshipOptionsToggleEl.setAttribute("aria-label", label);
    worshipOptionsToggleEl.title = label;
  }
}

WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
  const el = $(selector);
  if (!el) return;
  el.checked = state[stateKey];
  el.onchange = e => {
    state[stateKey] = e.target.checked;
    try { localStorage.setItem(storageKey, state[stateKey] ? "1" : "0"); } catch {}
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

function openStationActsSheet(st, attachedDeeds, { dateKey = null, triggerEl = null } = {}) {
  const rawDeeds = Array.isArray(attachedDeeds) ? attachedDeeds : [];
  const deeds = (typeof WorshipSchedule !== "undefined" && typeof WorshipSchedule.sortDrawerDeeds === "function")
    ? WorshipSchedule.sortDrawerDeeds(new Date(), rawDeeds)
    : rawDeeds;
  if (!st || !deeds.length) return;

  resetSharedModalState();
  const activeDateKey = dateKey || getHijriDateKey(state.hijri) || getIslamicDayKey();
  const stationTotalSteps = getStationTotalSteps(st);
  const stationProg = getItemProgress(activeDateKey, st.id);
  const stationTriggerEl = triggerEl || (document.activeElement instanceof HTMLElement ? document.activeElement : null);

  state.activeModal = {
    isStationActsSheet: true,
    dateKey: activeDateKey,
    itemId: st.id,
    title: st.name,
    station: st,
    totalSteps: stationTotalSteps
  };
  syncDlgSourceButton(null);
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} (${deeds.length})`;

  const dlgBody = $("#dlgBody");
  dlgBody.innerHTML = "";

  const head = document.createElement("div");
  head.className = "station-acts-head";

  const headMeta = document.createElement("div");
  headMeta.className = "station-acts-meta";
  const subtitleParts = [];
  if (st.kind) subtitleParts.push(st.kind);
  if (st.time) subtitleParts.push(fmtTime(st.time));
  const subText = subtitleParts.join(" • ");

  const subEl = document.createElement("div");
  subEl.className = "station-acts-sub";
  subEl.textContent = subText ? `${subText} • ${deeds.length} عمل` : `${deeds.length} عمل من مفاتيح الجنان`;

  const doneSummaryEl = document.createElement("div");
  doneSummaryEl.className = "station-acts-done-count";
  headMeta.appendChild(subEl);
  headMeta.appendChild(doneSummaryEl);

  const stationCompleteBtn = document.createElement("button");
  stationCompleteBtn.type = "button";
  stationCompleteBtn.id = "stationActsCompleteBtn";
  stationCompleteBtn.className = "station-acts-complete-btn sl";
  stationCompleteBtn.setAttribute("aria-pressed", String(stationProg.done));
  stationCompleteBtn.setAttribute("aria-label", getCompletionAriaLabel(st.name, stationProg.done, "اكتمل"));
  stationCompleteBtn.innerHTML = `${ic(stationProg.done ? "check_circle-fill" : "radio_button_unchecked", "s18")}<span class="station-acts-complete-label">${stationProg.done ? "مكتمل" : "إتمام المحطة"}</span>`;
  stationCompleteBtn.onclick = () => {
    const res = toggleItemCompleteAll(activeDateKey, st.id, stationTotalSteps);
    syncProgressViews(activeDateKey);
    const msg = res.done ? `تم إتمام «${st.name}»` : `تم إلغاء إتمام «${st.name}»`;
    toast(msg);
    announceStatus(msg);
  };

  head.appendChild(headMeta);
  head.appendChild(stationCompleteBtn);
  dlgBody.appendChild(head);

  let filterInput = null;
  let clearBtn = null;
  let filterStatusEl = null;

  if (deeds.length > 10) {
    const sbar = document.createElement("div");
    sbar.className = "sbar station-acts-sbar";
    sbar.innerHTML = ic("search", "s18");

    filterInput = document.createElement("input");
    filterInput.type = "search";
    filterInput.id = "stationActsFilterInput";
    filterInput.placeholder = `ابحث في أعمال ${st.name}...`;
    filterInput.setAttribute("aria-label", `تصفية أعمال ${st.name}`);
    filterInput.autocomplete = "off";

    clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.id = "stationActsClearBtn";
    clearBtn.className = "icon-btn sl station-acts-clear";
    clearBtn.setAttribute("aria-label", "مسح البحث");
    clearBtn.title = "مسح البحث";
    clearBtn.hidden = true;
    clearBtn.innerHTML = ic("close", "s18");

    sbar.appendChild(filterInput);
    sbar.appendChild(clearBtn);
    dlgBody.appendChild(sbar);

    filterStatusEl = document.createElement("p");
    filterStatusEl.className = "station-acts-status";
    filterStatusEl.id = "stationActsFilterStatus";
    filterStatusEl.setAttribute("role", "status");
    filterStatusEl.setAttribute("aria-live", "polite");
    filterStatusEl.hidden = true;
    dlgBody.appendChild(filterStatusEl);
  }

  const list = document.createElement("ul");
  list.className = "w-drawer-list station-acts-list";
  list.setAttribute("role", "list");

  const rowEntries = [];
  const updateDoneSummary = () => {
    let completedDeeds = 0;
    for (let i = 0; i < rowEntries.length; i++) {
      if (getItemProgress(activeDateKey, rowEntries[i].deedItemId).done) completedDeeds++;
    }
    doneSummaryEl.textContent = `المنجز من الأعمال: ${completedDeeds}/${deeds.length}`;
  };

  deeds.forEach(deed => {
    const rawId = deed.rawItem ? Number(deed.rawItem.id) : null;
    const deedItemId = deed.rawItem ? `m-${deed.rawItem.id}` : deed.id;
    const deedTotalSteps = deed.rawItem ? getItemAccordionCount(deed.rawItem) : 0;
    const deedProg = getItemProgress(activeDateKey, deedItemId);
    const metaText = formatDeedDrawerMeta(deed);

    const row = document.createElement("li");
    row.className = "w-drawer-item-row station-act-row";
    row.classList.toggle("is-done", deedProg.done);

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "station-act-check sl";
    checkBtn.setAttribute("role", "checkbox");
    checkBtn.setAttribute("aria-checked", String(deedProg.done));
    checkBtn.setAttribute("aria-label", getCompletionAriaLabel(deed.name || "", deedProg.done, "إتمام"));
    checkBtn.innerHTML = `<span class="step-box">${deedProg.done ? ic("check", "s14") : ""}</span>`;
    checkBtn.onclick = e => {
      if (e) e.stopPropagation();
      const res = toggleItemCompleteAll(activeDateKey, deedItemId, deedTotalSteps);
      row.classList.toggle("is-done", res.done);
      checkBtn.setAttribute("aria-checked", String(res.done));
      checkBtn.setAttribute("aria-label", getCompletionAriaLabel(deed.name || "", res.done, "إتمام"));
      const box = $(".step-box", checkBtn);
      if (box) box.innerHTML = res.done ? ic("check", "s14") : "";
      updateDoneSummary();
      syncProgressViews(activeDateKey);
      const msg = res.done ? `تم إتمام «${deed.name || ""}»` : `تم إلغاء إتمام «${deed.name || ""}»`;
      toast(msg);
      announceStatus(msg);
    };

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "w-drawer-item sl";
    btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
    const body = document.createElement("span");
    body.className = "w-drawer-item-body";
    const titleEl = document.createElement("span");
    titleEl.className = "w-drawer-item-title";
    titleEl.textContent = deed.name || "";
    const metaEl = document.createElement("span");
    metaEl.className = "w-drawer-item-meta";
    metaEl.textContent = metaText;
    body.appendChild(titleEl);
    body.appendChild(metaEl);
    btn.appendChild(body);
    btn.insertAdjacentHTML("beforeend", ic("chevron_left", "s18 w-drawer-item-chev"));
    btn.onclick = e => {
      if (e) e.stopPropagation();
      if (deed.rawItem) {
        closeModal({ restoreFocus: false });
        openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: stationTriggerEl });
      }
    };

    row.appendChild(checkBtn);
    row.appendChild(btn);

    if (rawId && Number.isInteger(rawId)) {
      const bookmarked = isItemInAnyCollection(rawId);
      const bmBtn = document.createElement("button");
      bmBtn.type = "button";
      bmBtn.className = "icon-btn sl station-act-bm";
      bmBtn.setAttribute("aria-pressed", String(bookmarked));
      bmBtn.setAttribute("aria-label", bookmarked ? `إزالة «${deed.name || ""}» من محفوظاتي` : `حفظ «${deed.name || ""}» في محفوظاتي`);
      bmBtn.title = bookmarked ? "محفوظ في محفوظاتي" : "حفظ في محفوظاتي";
      bmBtn.innerHTML = ic(bookmarked ? "bookmark-fill" : "bookmark", "s18");
      bmBtn.onclick = e => {
        if (e) e.stopPropagation();
        const res = toggleItemInCollection(DEFAULT_COLLECTION_ID, rawId);
        if (!res.ok) return;
        const nowSaved = isItemInAnyCollection(rawId);
        bmBtn.setAttribute("aria-pressed", String(nowSaved));
        bmBtn.setAttribute("aria-label", nowSaved ? `إزالة «${deed.name || ""}» من محفوظاتي` : `حفظ «${deed.name || ""}» في محفوظاتي`);
        bmBtn.title = nowSaved ? "محفوظ في محفوظاتي" : "حفظ في محفوظاتي";
        setSvgIcon($(".ms", bmBtn), nowSaved ? "bookmark-fill" : "bookmark");
        const msg = nowSaved ? `تم حفظ «${deed.name || ""}» في محفوظاتي` : `تمت إزالة «${deed.name || ""}» من محفوظاتي`;
        toast(msg);
        announceStatus(msg);
      };
      row.appendChild(bmBtn);
    }

    list.appendChild(row);
    rowEntries.push({
      row,
      deedItemId,
      searchNorm: normArSearch(`${deed.name || ""} ${metaText}`)
    });
  });

  updateDoneSummary();
  dlgBody.appendChild(list);

  const emptyEl = document.createElement("p");
  emptyEl.className = "station-acts-empty";
  emptyEl.textContent = "لا توجد أعمال مطابقة للبحث";
  emptyEl.hidden = true;
  dlgBody.appendChild(emptyEl);

  if (filterInput) {
    const applyFilter = () => {
      const q = normArSearch(filterInput.value);
      let visibleCount = 0;
      for (let i = 0; i < rowEntries.length; i++) {
        const entry = rowEntries[i];
        const match = !q || entry.searchNorm.includes(q);
        entry.row.hidden = !match;
        if (match) visibleCount++;
      }
      if (clearBtn) clearBtn.hidden = !filterInput.value;
      if (filterStatusEl) {
        if (q) {
          filterStatusEl.textContent = `عرض ${visibleCount} من ${deeds.length} عمل`;
          filterStatusEl.hidden = false;
        } else {
          filterStatusEl.textContent = "";
          filterStatusEl.hidden = true;
        }
      }
      emptyEl.hidden = visibleCount > 0;
    };
    filterInput.oninput = applyFilter;
    if (clearBtn) {
      clearBtn.onclick = () => {
        filterInput.value = "";
        applyFilter();
        filterInput.focus();
      };
    }
  }

  showModal(stationTriggerEl, { sheet: true });
}

function openStationModal(st, { dateObj = state.hijri, triggerEl = null, previewMode = false } = {}) {
  resetSharedModalState();
  const isReadOnlyPreview = Boolean(previewMode || isPreviewMode());
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const totalSteps = getAccordionItems(st.steps, { includeWudu }).length;
  const progress = isReadOnlyPreview ? { done: false, checked: [] } : getItemProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, station: st, totalSteps, previewMode: isReadOnlyPreview };
  syncDlgSourceButton(st);
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} — ${fmtTime(st.time)}`;
  const desc = st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgStationOptWuduPanel");
  const previewNoticeHtml = isReadOnlyPreview
    ? `<p class="dlg-preview-note">وضع المعاينة: تسجيل الإنجاز معطّل لهذا اليوم حتى لا يتأثر سجل اليوم الحالي.</p>`
    : "";
  $("#dlgBody").innerHTML = `
    ${previewNoticeHtml}
    <p class="dlg-desc">${desc}</p>
    ${isReadOnlyPreview ? "" : buildModalProgressBarHtml(progress, totalSteps)}
    ${buildAccordionHtml(st.steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true })}
    ${optionalWuduHtml}
  `;
  if (isReadOnlyPreview) {
    $$("#dlgBody .step-chk").forEach(btn => {
      btn.disabled = true;
      btn.setAttribute("aria-disabled", "true");
    });
  } else {
    bindModalChecklistHandlers();
  }
  bindOptionalWuduHandlers();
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

function scheduleIdleIpLocationDetect() {
  if (!state.location || state.location.source !== "default") return;
  if (state.onlineGeocodingEnabled === false) return;
  const run = () => {
    autoDetectLocationByIpIfUnset();
  };
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 2500 });
  } else {
    setTimeout(run, 1200);
  }
}

Object.assign(coreHooks, {
  getHeroRefs: () => worshipRenderState.heroRefs,
  renderWorshipTimes,
  tickWorshipClock,
  refreshWorshipProgressUI,
  checkStationNotifications,
  scheduleNextStationAlert,
  syncScheduleToServiceWorker,
  openStationModal,
  stepPreviewDate,
  resetPreviewDate,
  getPreviewDateState,
  computeMonthlyTimetable,
  getRamadanTargetYear,
  openMonthlyTimetableModal
});

bootPage({
  pageId: "times",
  onBeforeRender() {
    state.firedToday = loadFiredAlerts(TzDate.getCivilDateKey(new Date(), getActiveTimeZone()));
  },
  onRender() {
    renderWorshipTimes();
    state.renderedTabs.times = true;
  },
  onCatalogHydrated() {
    renderWorshipTimes();
  },
  onAfterBoot() {
    startWorshipClockInterval();
    scheduleIdleIpLocationDetect();
  },
  onVisible() {
    tickWorshipClock();
    startWorshipClockInterval();
  },
  onHidden() {
    stopWorshipClockInterval();
  }
});
