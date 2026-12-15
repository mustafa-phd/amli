// Page entry module: Prayer Times & Today's Worship Schedule (index.html).
import TzDate from "../tz-date.js";
import AstroEngine from "../astro-engine.js";
import PrayerTiming from "../prayer-timing.js";
import WorshipSchedule from "../worship-schedule.js";
import { preserveFocusAcrossRender, syncChromeHeights } from "../shared-shell.js";
import {
  $,
  $$,
  coreHooks,
  HIJRI_MONTHS,
  DOW_NAMES,
  formatGregorianDateAr,
  formatGregorianShortAr,
  OBLIGATORY_PRAYER_IDS,
  FIRED_ALERTS_KEY,
  ALERT_CATCHUP_MS,
  WORSHIP_TOGGLES,
  TIMER_FILTER_DEFS,
  saveTimerFilters,
  state,
  ic,
  setSvgIcon,
  announceStatus,
  isAdhanClipMode,
  formatArCount,
  normalizeUiDigits
} from "../state.js";
import {
  bootPage,
  toast,
  normArSearch,
  fmtTime,
  fmtTimeWithSeconds,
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
  renderProgressBadgeHtml,
  buildAccessibleButtonLabel,
  showModal,
  resetSharedModalState,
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
  getCachedBaseTimes,
  getWorshipCacheKey,
  buildWorshipStations,
  getStationTotalSteps
} from "../worship-engine.js";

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
  return addHijriDays(computeAutoHijriDate(now, null, tz), offset);
}

function getPreviewDateContext(now = new Date()) {
  const tz = getActiveTimeZone();
  const offsetDays = previewDateState.offsetDays;
  const isPreview = offsetDays !== 0;
  const todayHijri = getTodayHijriForDisplay(now);
  const hijri = isPreview ? addHijriDays(todayHijri, offsetDays) : todayHijri;
  const greg = hijriToGregorian(hijri.year, hijri.month, hijri.day, now);
  const civil = TzDate.getCivilDate(
    {
      year: greg.getFullYear(),
      month: greg.getMonth() + 1,
      day: greg.getDate()
    },
    tz
  );
  const targetDate = TzDate.civilDateToZonedNoon(civil, tz);
  return { isPreview, offsetDays, targetDate, civil, hijri, tz };
}

let lastTimesDateNavKey = null;

function renderTimesDateNav(now = new Date()) {
  const nav = $("#timesDateNav");
  if (!nav) return;
  const tz = getActiveTimeZone();
  const civilKey = TzDate.getCivilDateKey(now, tz);
  const hijriKey = state.hijri && state.hijri.year && state.hijri.month && state.hijri.day
    ? `${state.hijri.year}-${state.hijri.month}-${state.hijri.day}`
    : "";
  const navKey = `${civilKey}|${hijriKey}|${state.hijriOffset || 0}|${previewDateState.offsetDays}|${tz}`;
  const hijriLabel = $("#timesDateHijri");
  if (navKey === lastTimesDateNavKey && hijriLabel && hijriLabel.textContent) {
    return;
  }
  lastTimesDateNavKey = navKey;

  const ctx = getPreviewDateContext(now);
  const dowName = DOW_NAMES[ctx.civil.dow] || "";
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

function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
  const m = Math.trunc(Number(month) || 0);
  const d = Math.trunc(Number(day) || 0);
  if (m < 1 || m > 12 || d < 1 || d > 30) return null;

  // Prohibited / discouraged days in Shia Ja'fari fiqh — never marked as fasting:
  // 1 Shawwal (Eid al-Fitr), 10 Dhu al-Hijjah (Eid al-Adha),
  // 11–13 Dhu al-Hijjah (Ayyam al-Tashriq), and 10 Muharram (Ashura).
  if (
    (m === 10 && d === 1) ||
    (m === 12 && (d === 10 || d === 11 || d === 12 || d === 13)) ||
    (m === 1 && d === 10)
  ) {
    return null;
  }

  if (m === 9) {
    return {
      type: "obligatory",
      occasion: "",
      reason: "شهر رمضان",
      reasons: ["شهر رمضان"]
    };
  }

  const distinctiveReasons = [];
  const addReason = txt => {
    if (txt && !distinctiveReasons.includes(txt)) distinctiveReasons.push(txt);
  };

  if (m === 1 && d >= 1 && d <= 9) {
    addReason("أول تسعة من محرم");
  } else if (m === 3 && d === 17) {
    addReason("المولد النبوي");
  } else if (m === 7) {
    if (d === 1) addReason("أول رجب");
    else if (d === 27) addReason("يوم المبعث");
  } else if (m === 8) {
    if (d === 1) addReason("أول شعبان");
    else if (daysInMonth >= 29 && d >= daysInMonth - 2) addReason("أواخر شعبان");
  } else if (m === 11 && d === 25) {
    addReason("دحو الأرض");
  } else if (m === 12) {
    if (d === 9) addReason("يوم عرفة");
    else if (d >= 1 && d <= 8) addReason("العشر من ذي الحجة");
    else if (d === 18) addReason("عيد الغدير");
    else if (d === 24) addReason("يوم المباهلة");
  }

  if (d === 13 || d === 14 || d === 15) {
    addReason("الأيام البيض");
  }

  const isWeekly = dow === 1 || dow === 4;

  if (!distinctiveReasons.length && !isWeekly) return null;

  return {
    type: "recommended",
    occasion: distinctiveReasons[0] || "",
    reason: distinctiveReasons[0] || "",
    reasons: distinctiveReasons,
    isWeekly
  };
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
    const fasting = getFastingDayInfo({
      month: safeMonth,
      day: d,
      dow: civil.dow,
      daysInMonth: daysCount
    });
    rows.push({
      hijriDay: d,
      hijriDate: { year: safeYear, month: safeMonth, day: d },
      gregDate: dayDate,
      civil,
      isToday,
      fasting,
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

function formatImsakiyahTimezoneAr(tz) {
  if (!tz) return "التوقيت المحلي";
  try {
    const fmtLong = new Intl.DateTimeFormat("ar", { timeZone: tz, timeZoneName: "long" });
    const parts = fmtLong.formatToParts(new Date());
    const tzPart = parts.find(p => p.type === "timeZoneName")?.value?.trim() || "";
    if (tzPart && /[\u0600-\u06FF]/.test(tzPart) && !/[A-Za-z]+\/[A-Za-z_]+/.test(tzPart)) {
      return tzPart;
    }
  } catch {}
  try {
    const fmtOffset = new Intl.DateTimeFormat("ar", { timeZone: tz, timeZoneName: "shortOffset" });
    const parts = fmtOffset.formatToParts(new Date());
    const offPart = parts.find(p => p.type === "timeZoneName")?.value?.trim() || "";
    if (offPart) return offPart;
  } catch {}
  return "التوقيت المحلي";
}

function renderMonthlyTimetableBody() {
  if (!state.activeModal || !state.activeModal.isMonthlyTimetable) return;
  const dlgBody = $("#dlgBody");
  if (!dlgBody) return;

  const now = new Date();
  const todayHijri = getTodayHijriForDisplay(now);
  const { year, month } = state.activeModal;
  const tz = getActiveTimeZone();
  const displayTz = tz || (typeof Intl !== "undefined" ? (Intl.DateTimeFormat().resolvedOptions().timeZone || "") : "");
  const displayTzLabel = formatImsakiyahTimezoneAr(displayTz);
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

  let obligatoryCount = 0;
  let recommendedCount = 0;
  for (const row of tableData.rows) {
    if (row.fasting && row.fasting.type === "obligatory") obligatoryCount++;
    else if (row.fasting && row.fasting.type === "recommended") recommendedCount++;
  }

  const rowsHtml = tableData.rows.map(row => {
    const rowClasses = [];
    if (row.isToday) rowClasses.push("is-today");
    if (row.fasting) rowClasses.push(`is-fasting-${row.fasting.type}`);
    const classAttr = rowClasses.length ? ` class="${rowClasses.join(" ")}"` : "";
    const currentAttr = row.isToday ? ' aria-current="date"' : "";
    const fastingAttr = row.fasting ? ` data-fasting="${row.fasting.type}"` : "";
    const dowShort = DOW_NAMES[row.civil.dow] || "";
    const dayLabel = `${row.hijriDay} ${dowShort}`;
    const isWeeklyOnlyFast = Boolean(row.fasting && row.fasting.type === "recommended" && !row.fasting.occasion);
    const weeklyCueHtml = isWeeklyOnlyFast
      ? `<span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span class="sr-only">يوم صيام</span>`
      : "";
    const todayPillHtml = row.isToday ? '<span class="imsakiyah-today-badge">اليوم</span>' : "";
    let fastingHtml = "";
    if (row.fasting && row.fasting.type === "recommended" && row.fasting.occasion) {
      const occasionText = row.fasting.occasion;
      fastingHtml = `<div class="imsakiyah-fast-meta"><span class="imsakiyah-fast-badge is-recommended" title="${escapeHtml(occasionText)}">${escapeHtml(occasionText)}</span></div>`;
    }
    return `<tr${classAttr}${currentAttr}${fastingAttr}>
      <td class="imsakiyah-day-cell"><div class="imsakiyah-day-main"><span>${escapeHtml(dayLabel)}</span>${weeklyCueHtml}${todayPillHtml}</div>${fastingHtml}</td>
      <td>${escapeHtml(formatGregorianShortAr(row.civil))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.imsak))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.fajr))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.sunrise))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.dhuhr))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.maghrib))}</td>
      <td class="imsakiyah-time-cell">${escapeHtml(fmtTime(row.midnight))}</td>
    </tr>`;
  }).join("");

  const fastingCount = obligatoryCount > 0 ? obligatoryCount : recommendedCount;
  const fastingSummaryText = formatArCount(fastingCount, {
    one: "يوم صيام واحد",
    two: "يوما صيام",
    few: "أيام صيام",
    many: "يوم صيام",
    other: "يوم صيام"
  });
  const legendItemsHtml = [
    obligatoryCount > 0
      ? `<span class="imsakiyah-legend-item"><span class="imsakiyah-legend-swatch is-obligatory" aria-hidden="true"></span><span>أيام رمضان</span></span>`
      : "",
    recommendedCount > 0
      ? `<span class="imsakiyah-legend-item"><span class="imsakiyah-legend-swatch is-recommended" aria-hidden="true"></span><span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span>أيام الصيام</span></span>`
      : ""
  ].filter(Boolean).join("");

  if (state.activeModal._imsakiyahRo) {
    try { state.activeModal._imsakiyahRo.disconnect(); } catch {}
    state.activeModal._imsakiyahRo = null;
  }

  preserveFocusAcrossRender(
    dlgBody,
    () => {
      dlgBody.innerHTML = `
    <div class="imsakiyah-sheet" id="imsakiyahSheet">
      <div class="imsakiyah-meta" id="imsakiyahMeta">
        <span class="imsakiyah-meta-item">المدينة: <strong>${escapeHtml(cityName)}</strong></span>
        <span class="imsakiyah-meta-item">طريقة الحساب: <strong>${escapeHtml(methodLabel)}</strong></span>
        <span class="imsakiyah-meta-item">المنطقة الزمنية: <strong>${escapeHtml(displayTzLabel)}</strong></span>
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
          <span>إمساكية رمضان ${ramadanYear}\u00A0هـ</span>
        </button>
        <button type="button" class="btn outlined sl imsakiyah-action-btn" id="imsakiyahPrintBtn">
          ${ic("print", "s18")}
          <span>طباعة الإمساكية</span>
        </button>
      </div>
      <div class="imsakiyah-fast-legend" id="imsakiyahFastLegend" role="note" aria-label="دليل أيام الصيام">
        ${legendItemsHtml}
        <span class="imsakiyah-legend-count" id="imsakiyahFastCount">${escapeHtml(fastingSummaryText)}</span>
      </div>
      <div class="imsakiyah-scroll-shell" id="imsakiyahScrollShell" data-overflow-end="false">
        <div class="imsakiyah-table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(`جدول الإمساكية لشهر ${tableData.monthName} ${tableData.year} هـ`)}" id="imsakiyahTableWrap">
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
        <div class="imsakiyah-scroll-hint" id="imsakiyahScrollHint" aria-hidden="true" hidden>مرّر أفقياً لباقي الأوقات</div>
      </div>
    </div>
  `;

      const prevBtn = $("#imsakiyahPrevMonthBtn", dlgBody);
      const nextBtn = $("#imsakiyahNextMonthBtn", dlgBody);
      const ramadanBtn = $("#imsakiyahRamadanBtn", dlgBody);
      const printBtn = $("#imsakiyahPrintBtn", dlgBody);
      const scrollShell = $("#imsakiyahScrollShell", dlgBody);
      const tableWrap = $("#imsakiyahTableWrap", dlgBody);
      const scrollHint = $("#imsakiyahScrollHint", dlgBody);

      const syncImsakiyahScrollCue = () => {
        if (!scrollShell || !tableWrap) return;
        const overflowPx = (tableWrap.scrollWidth || 0) - (tableWrap.clientWidth || 0);
        const hasMoreEnd = overflowPx > 2 && (Math.abs(tableWrap.scrollLeft || 0) < overflowPx - 2);
        scrollShell.dataset.overflowEnd = String(hasMoreEnd);
        if (scrollHint) scrollHint.hidden = !hasMoreEnd;
      };
      if (tableWrap && typeof tableWrap.addEventListener === "function") {
        tableWrap.addEventListener("scroll", syncImsakiyahScrollCue, { passive: true });
      }
      if (typeof ResizeObserver === "function" && tableWrap) {
        const ro = new ResizeObserver(syncImsakiyahScrollCue);
        ro.observe(tableWrap);
        state.activeModal._imsakiyahRo = ro;
      }
      syncImsakiyahScrollCue();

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
    },
    { getFallbackTarget: () => $("#dlgCloseBtn") || $("#modalDialog") }
  );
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
  sectionsFastGuard: null,
  filterBarSignature: null,
  toggleSummarySignature: null,
  heroRefs: null,
  anytimeShelfOpen: null,
  openDrawers: new Set(),
  drawerFilters: new Map()
};

function mountHeroClock(heroWrap) {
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
          <button type="button" class="hero-timetable-btn sl" id="monthlyTimetableBtn" aria-haspopup="dialog" aria-controls="modalRoot" title="الإمساكية الشهرية">
            <svg class="ms s16" width="16" height="16" aria-hidden="true"><use href="#ic-calendar_month"/></svg>
            <span>الإمساكية الشهرية</span>
          </button>
          <button type="button" class="icon-btn hero-qibla-btn sl" id="qiblaBtn" aria-label="بوصلة اتجاه القبلة" title="اتجاه القبلة" aria-haspopup="dialog" aria-controls="modalRoot">
            <svg class="ms s20" width="20" height="20" aria-hidden="true"><use href="#ic-explore"/></svg>
          </button>
        </div>
      </div>
      <button type="button" class="hc-top sl" id="bigClockCard">
        <div>
          <div class="hc-label"><svg class="ms s16" width="16" height="16" aria-hidden="true" id="bigClockIcon"><use href="#ic-auto_awesome"/></svg><span id="bigClockLabel"></span></div>
          <div class="hc-name" id="bigClockName"></div>
        </div>
        <div class="hc-cd" id="bigClockCd"></div>
      </button>
      <button type="button" class="mini-clock sl" id="miniClockBtn">
        <span class="mc-l"><svg class="ms s16" width="16" height="16" aria-hidden="true" id="miniClockIcon"><use href="#ic-mosque"/></svg><span id="miniClockText"></span></span>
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
      openStationModal(entry.item, { dateObj: state.hijri, triggerEl, previewMode: false });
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
  const f = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
  state.timerFilters = f;
  const filterBarSig = `${f.nightPrayer ? 1 : 0}${f.nawafil ? 1 : 0}${f.taqibat ? 1 : 0}${f.adhkar ? 1 : 0}`;
  if (bar._chipRefs && worshipRenderState.filterBarSignature === filterBarSig) {
    if (typeof syncWorshipToggleSummary === "function") syncWorshipToggleSummary();
    return;
  }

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
        const locked = WorshipSchedule.isTimerFilterLocked(cur, def.key);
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
    if (def.key === "nightPrayer") {
      if (f.nawafil) entry.input.setAttribute("aria-describedby", "timerFilterHint");
      else entry.input.removeAttribute("aria-describedby");
    }
  });
  const filterHintEl = $("#timerFilterHint");
  if (filterHintEl) {
    filterHintEl.hidden = !Boolean(f.nawafil);
  }
  worshipRenderState.filterBarSignature = filterBarSig;
  if (typeof syncWorshipToggleSummary === "function") syncWorshipToggleSummary();
}

function handleTimerFilterToggle(key) {
  const prev = state.timerFilters;
  const isLocked = WorshipSchedule.isTimerFilterLocked(prev, key);
  if (isLocked) {
    const msg = key === "obligatory"
      ? "الأعمال الفريضة مفعّلة دائماً ولا يمكن تعطيلها"
      : "صلاة الليل مقفلة بالتفعيل أثناء تفعيل النوافل";
    toast(msg, "info");
    announceStatus(msg);
    return;
  }
  const next = WorshipSchedule.toggleTimerFilterState(prev, key);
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
  if (label) parts.push(normalizeUiDigits(label));
  else if (deed.isWeekly) parts.push("عمل أسبوعي");
  return parts.join(" • ");
}

function syncWorshipCardWrap(existingWrap, st, mode, dateKey, attachedDeeds = [], isPreview = false) {
  const totalSteps = getStationTotalSteps(st);
  const prog = isPreview ? { done: false, checked: [] } : getItemProgress(dateKey, st.id);
  const isActive = !isPreview && mode === "active";
  const isEnded = !isPreview && mode === "ended";
  const showTime = mode !== "anytime" && Boolean(st.time);
  const timeStr = showTime ? fmtTimeWithSeconds(st.time) : "";
  const footHtml = isPreview
    ? ""
    : `${isEnded ? '<span class="state-pill">منتهٍ</span>' : ""}${renderProgressBadgeHtml(dateKey, st.id, totalSteps, prog)}`;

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

  // Contextual Mafatih acts accordion for this core station (or pass-1 stable shell before hydration)
  const PASS1_DRAWER_STATION_IDS = new Set(["subh", "dhuhr", "asr", "maghrib", "isha", "ghuroob", "eve_deeds"]);
  const showDrawerShell = !isPreview && !state.dataLoaded && Boolean(st && st.isCore !== false && PASS1_DRAWER_STATION_IDS.has(st.id));
  if (attachedDeeds.length > 0 || showDrawerShell) {
    const isDrawerOpen = !showDrawerShell && worshipRenderState.openDrawers.has(st.id);
    if (!refs.drawerToggleBtn) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "w-drawer-toggle sl";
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
            isPreview: wrap._meta.isPreview,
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
    const completedDrawerCount = isLoadingShell ? 0 : countCompletedDrawerDeeds(attachedDeeds, dateKey, isPreview);
    const countStr = isLoadingShell
      ? "…"
      : (completedDrawerCount > 0 ? `${completedDrawerCount}/${attachedDeeds.length}` : String(attachedDeeds.length));
    if (refs.drawerCountEl && refs.drawerCountEl.textContent !== countStr) {
      refs.drawerCountEl.textContent = countStr;
    }
    const toggleAriaLabel = isLoadingShell
      ? buildAccessibleButtonLabel(["أعمال مفاتيح", "جارٍ التحميل"], st && st.name ? `لوقت ${st.name}` : "")
      : buildAccessibleButtonLabel(
          ["أعمال مفاتيح", completedDrawerCount > 0 ? `${completedDrawerCount} من ${attachedDeeds.length} مكتمل` : countStr],
          st && st.name ? `لوقت ${st.name}` : ""
        );
    if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
      refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
    }
    wrap.classList.toggle("drawer-open", isDrawerOpen);
    refs.drawerToggleBtn.setAttribute("aria-expanded", String(isDrawerOpen));
    refs.drawerPanel.hidden = !isDrawerOpen;

    if (!isLoadingShell) {
      const drawerSig = `${dateKey}|${isPreview ? 1 : 0}|${completedDrawerCount}|${attachedDeeds.map(d => d.id).join(",")}`;
      if (isDrawerOpen && refs.drawerSig !== drawerSig) {
        populateDrawerList(refs.drawerPanel, refs.drawerList, attachedDeeds, refs.drawerToggleBtn, {
          dateKey,
          isPreview,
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

function countCompletedDrawerDeeds(attachedDeeds, dateKey, isPreview) {
  if (isPreview || !Array.isArray(attachedDeeds) || !attachedDeeds.length) return 0;
  let doneCount = 0;
  for (let i = 0; i < attachedDeeds.length; i++) {
    const id = getDrawerDeedId(attachedDeeds[i]);
    if (id && getItemProgress(dateKey, id).done) doneCount++;
  }
  return doneCount;
}

function getDrawerFilterState(stationId) {
  const sid = String(stationId || "");
  if (!worshipRenderState.drawerFilters.has(sid)) {
    worshipRenderState.drawerFilters.set(sid, { query: "", remainingOnly: false });
  }
  return worshipRenderState.drawerFilters.get(sid);
}

function populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey = getHijriDateKey(state.hijri) || getIslamicDayKey(), isPreview = false, stationId = "" } = {}) {
  if (!listEl) return;
  const allDeeds = WorshipSchedule.sortDrawerDeeds(new Date(), Array.isArray(attachedDeeds) ? attachedDeeds : []);
  const filterState = getDrawerFilterState(stationId);
  const showToolbar = allDeeds.length >= 6 && panelEl;

  if (panelEl) {
    let toolbar = panelEl.querySelector(".w-drawer-toolbar");
    if (showToolbar) {
      if (!toolbar) {
        toolbar = document.createElement("div");
        toolbar.className = "w-drawer-toolbar";
        toolbar.innerHTML = `
          <div class="sbar w-drawer-search">
            ${ic("search", "s16")}
            <input type="search" class="w-drawer-search-input" placeholder="ابحث في أعمال هذا الوقت..." aria-label="البحث في أعمال مفاتيح">
            <button type="button" class="icon-btn sl w-drawer-clear-btn" aria-label="مسح البحث" title="مسح" hidden>${ic("close", "s16")}</button>
          </div>
          <button type="button" class="chip sl w-drawer-filter-chip" aria-pressed="false">المتبقي فقط</button>
        `;
        panelEl.insertBefore(toolbar, listEl);
      }
      const searchInput = toolbar.querySelector(".w-drawer-search-input");
      const clearBtn = toolbar.querySelector(".w-drawer-clear-btn");
      const remChip = toolbar.querySelector(".w-drawer-filter-chip");
      if (searchInput && searchInput.value !== filterState.query) {
        searchInput.value = filterState.query;
      }
      if (clearBtn) clearBtn.hidden = !filterState.query;
      if (remChip) {
        remChip.hidden = Boolean(isPreview);
        const isRem = !isPreview && Boolean(filterState.remainingOnly);
        remChip.setAttribute("aria-pressed", String(isRem));
        remChip.classList.toggle("active", isRem);
      }
      if (searchInput) {
        searchInput.oninput = e => {
          filterState.query = e.target.value || "";
          if (clearBtn) clearBtn.hidden = !filterState.query;
          populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, isPreview, stationId });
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
          populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, isPreview, stationId });
        };
      }
      if (remChip) {
        remChip.onclick = e => {
          if (e) e.stopPropagation();
          filterState.remainingOnly = !filterState.remainingOnly;
          populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, isPreview, stationId });
        };
      }
    } else if (toolbar) {
      toolbar.remove();
    }
  }

  const normQuery = showToolbar && filterState.query ? normArSearch(filterState.query) : "";
  const remainingOnly = showToolbar && !isPreview && Boolean(filterState.remainingOnly);

  const visibleDeeds = allDeeds.filter(deed => {
    const deedId = getDrawerDeedId(deed);
    const done = !isPreview && deedId ? getItemProgress(dateKey, deedId).done : false;
    if (remainingOnly && done) return false;
    if (normQuery) {
      const hay = normArSearch(`${deed.name || ""} ${formatDeedDrawerMeta(deed)}`);
      if (!hay.includes(normQuery)) return false;
    }
    return true;
  });

  listEl.innerHTML = "";
  if (visibleDeeds.length === 0) {
    const emptyLi = document.createElement("li");
    emptyLi.className = "w-drawer-empty";
    emptyLi.setAttribute("role", "status");
    const msgSpan = document.createElement("span");
    msgSpan.textContent = normQuery
      ? "لا توجد أعمال مطابقة للبحث."
      : "أتممت جميع أعمال هذا الوقت.";
    emptyLi.appendChild(msgSpan);
    if (normQuery || remainingOnly) {
      const resetBtn = document.createElement("button");
      resetBtn.type = "button";
      resetBtn.className = "btn tonal sl btn-sm w-drawer-reset-btn";
      resetBtn.textContent = "إظهار الكل";
      resetBtn.onclick = e => {
        if (e) e.stopPropagation();
        filterState.query = "";
        filterState.remainingOnly = false;
        populateDrawerList(panelEl, listEl, attachedDeeds, triggerBtn, { dateKey, isPreview, stationId });
      };
      emptyLi.appendChild(resetBtn);
    }
    listEl.appendChild(emptyLi);
    return;
  }

  visibleDeeds.forEach(deed => {
    const deedId = getDrawerDeedId(deed);
    const done = !isPreview && deedId ? getItemProgress(dateKey, deedId).done : false;
    const row = document.createElement("li");
    row.className = "w-drawer-item-row";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = done ? "w-drawer-item sl is-done" : "w-drawer-item sl";
    btn.dataset.itemId = deedId;
    btn.dataset.mafatihId = String(deed.rawItem ? deed.rawItem.id : deed.id);
    if (done) {
      btn.setAttribute("aria-label", `${deed.name || ""} — مكتمل`);
    }
    const body = document.createElement("span");
    body.className = "w-drawer-item-body";
    const titleEl = document.createElement("span");
    titleEl.className = "w-drawer-item-title";
    titleEl.textContent = deed.name || "";
    const metaEl = document.createElement("span");
    metaEl.className = "w-drawer-item-meta";
    metaEl.textContent = formatDeedDrawerMeta(deed);
    body.appendChild(titleEl);
    body.appendChild(metaEl);
    if (done) {
      btn.insertAdjacentHTML("beforeend", ic("check_circle-fill", "s16 w-drawer-item-done-ic"));
    }
    btn.appendChild(body);
    btn.insertAdjacentHTML("beforeend", ic("chevron_left", "s18 w-drawer-item-chev"));
    btn.onclick = e => {
      if (e) e.stopPropagation();
      if (deed.rawItem) {
        openItemModal(deed.rawItem, { dateObj: state.hijri, triggerEl: triggerBtn || btn });
      }
    };
    row.appendChild(btn);
    listEl.appendChild(row);
  });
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

function syncAnytimeShelf(existingShelf, anytimeDeeds, { isLoadingShell = false } = {}) {
  let shelf = existingShelf;
  if (!shelf || !shelf._refs) {
    shelf = document.createElement("section");
    shelf.className = "anytime-shelf daily-untimed-shelf";
    shelf.dataset.sectionMode = "anytime";
    shelf.setAttribute("aria-label", "أعمال اليوم بدون وقت محدد");

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "anytime-shelf-toggle sl";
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
  refs.toggleBtn.disabled = Boolean(isLoadingShell);
  shelf.classList.toggle("is-loading", Boolean(isLoadingShell));
  const isOpen = isLoadingShell
    ? false
    : (worshipRenderState.anytimeShelfOpen === null
      ? isDesktopViewport()
      : Boolean(worshipRenderState.anytimeShelfOpen));
  if (refs.toggleBtn.getAttribute("aria-expanded") !== String(isOpen)) {
    refs.toggleBtn.setAttribute("aria-expanded", String(isOpen));
  }
  if (refs.panel.hidden !== !isOpen) {
    refs.panel.hidden = !isOpen;
  }
  shelf.classList.toggle("is-open", isOpen);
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

  const deedSig = isLoadingShell ? "__loading__" : anytimeDeeds.map(d => d.id).join(",");
  if (refs.deedSig !== deedSig) {
    refs.grid.innerHTML = "";
    if (!isLoadingShell) {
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
    }
    refs.deedSig = deedSig;
  }

  return shelf;
}

function renderDailyUntimedSidebar(anytimeDeeds) {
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

function renderWorshipSections(now, stations, options = {}) {
  const container = $("#worshipSections");
  if (!container) return;

  const isPreview = Boolean(options && options.isPreview);
  const previewHijri = options && options.previewHijri ? options.previewHijri : null;
  const nowMs = now && typeof now.getTime === "function" ? now.getTime() : Date.now();

  const rawCoreStations = isPreview
    ? (Array.isArray(stations) ? stations.filter(s => s && s.isCore !== false) : [])
    : (worshipCache.coreStations || stations.filter(s => s.isCore));
  const rawGroupedMafatih = isPreview ? new Map() : (worshipCache.groupedMafatih || new Map());
  const rawAnytimeDeeds = isPreview
    ? []
    : (worshipCache.anytimeDeeds || stations.filter(s => !s.isCore && (s.untimed || s.parentStationId === "anytime_daily")));

  const filters = WorshipSchedule.normalizeTimerFilters(state.timerFilters);
  const filterSig = filters
    ? `${filters.nightPrayer ? 1 : 0}${filters.nawafil ? 1 : 0}${filters.taqibat ? 1 : 0}${filters.adhkar ? 1 : 0}`
    : "1111";
  const dateKey = isPreview
    ? (getHijriDateKey(previewHijri) || TzDate.getCivilDateKey(now, getActiveTimeZone()))
    : (getHijriDateKey(state.hijri) || getIslamicDayKey(now));
  const dataLoadedFlag = Boolean(state.dataLoaded);

  const fastGuard = worshipRenderState.sectionsFastGuard;
  if (
    !isPreview &&
    fastGuard &&
    worshipRenderState.sectionsSignature !== null &&
    container.childElementCount > 0 &&
    fastGuard.worshipKey === worshipCache.key &&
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
  const anytimeDeeds = isPreview ? [] : getStrictUntimedDailyDeeds(filtered.anytimeDeeds, sortedGroupedMafatih);

  const { activeNow, upcoming, endedFixed } = isPreview
    ? { activeNow: [], upcoming: coreStations, endedFixed: [] }
    : partitionStations(now, coreStations);
  const groupSig = list => list.map(st => {
    const deedIds = (sortedGroupedMafatih.get(st.id) || []).map(d => (d && d.id != null ? String(d.id) : "")).join(";");
    const timeMs = st.time && typeof st.time.getTime === "function" ? st.time.getTime() : "anytime";
    return `${st.id}@${timeMs}|${st.name}|${deedIds}`;
  }).join(",");
  const anytimeSig = anytimeDeeds.map(d => d.id).join(",");
  const nextSignature = `${isPreview ? "prev:" : "live:"}${dateKey}|dl:${dataLoadedFlag ? 1 : 0}|f:${filterSig}|${groupSig(activeNow)}|${groupSig(upcoming)}|${groupSig(endedFixed)}|any:${anytimeSig}`;

  const untimedWrap = !isPreview ? $("#dailyUntimedWrap") : null;
  const expectUntimedVisible = anytimeDeeds.length > 0 || !dataLoadedFlag;
  const untimedNeedsSync = Boolean(
    untimedWrap && (
      (expectUntimedVisible && (untimedWrap.hidden || !untimedWrap.querySelector(".anytime-shelf"))) ||
      (!expectUntimedVisible && !untimedWrap.hidden)
    )
  );
  if (!isPreview) {
    worshipRenderState.sectionsFastGuard = {
      worshipKey: worshipCache.key,
      filterSig,
      dateKey,
      dataLoaded: dataLoadedFlag,
      coreRef: rawCoreStations,
      groupedRef: rawGroupedMafatih,
      anytimeRef: rawAnytimeDeeds,
      lastNowMs: nowMs,
      nextBoundaryMs: computeNextSectionBoundaryMs(nowMs, coreStations, groupedMafatih)
    };
  } else {
    worshipRenderState.sectionsFastGuard = null;
  }
  if (nextSignature === worshipRenderState.sectionsSignature && container.childElementCount > 0 && !untimedNeedsSync) {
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
    const blocks = WorshipSchedule.groupSectionStations(g.items, { mode: g.mode });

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
    const meta = wrap._meta;
    const refs = wrap._refs;
    if (meta && Array.isArray(meta.attachedDeeds) && meta.attachedDeeds.length > 0 && refs && refs.drawerToggleBtn) {
      const completedDrawerCount = countCompletedDrawerDeeds(meta.attachedDeeds, dateKey, false);
      const countStr = completedDrawerCount > 0
        ? `${completedDrawerCount}/${meta.attachedDeeds.length}`
        : String(meta.attachedDeeds.length);
      if (refs.drawerCountEl && refs.drawerCountEl.textContent !== countStr) {
        refs.drawerCountEl.textContent = countStr;
      }
      const toggleAriaLabel = buildAccessibleButtonLabel(
        ["أعمال مفاتيح", completedDrawerCount > 0 ? `${completedDrawerCount} من ${meta.attachedDeeds.length} مكتمل` : countStr],
        meta.st && meta.st.name ? `لوقت ${meta.st.name}` : ""
      );
      if (refs.drawerToggleBtn.getAttribute("aria-label") !== toggleAriaLabel) {
        refs.drawerToggleBtn.setAttribute("aria-label", toggleAriaLabel);
      }
      const sid = meta.st ? meta.st.id : itemId;
      if (worshipRenderState.openDrawers.has(sid) && refs.drawerList) {
        const filterState = getDrawerFilterState(sid);
        if (filterState.remainingOnly) {
          populateDrawerList(refs.drawerPanel, refs.drawerList, meta.attachedDeeds, refs.drawerToggleBtn, {
            dateKey,
            isPreview: false,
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
            if (dDone && !existingIc) {
              btn.insertAdjacentHTML("afterbegin", ic("check_circle-fill", "s16 w-drawer-item-done-ic"));
            } else if (!dDone && existingIc) {
              existingIc.remove();
            }
          });
        }
      }
      refs.drawerSig = `${dateKey}|0|${completedDrawerCount}|${meta.attachedDeeds.map(d => d.id).join(",")}`;
    }
  });
}

function getValidFiredAlertDayKeys(todayKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(todayKey || ""));
  if (!m) return todayKey ? [String(todayKey)] : [];
  const baseCivil = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
  return [
    TzDate.shiftCivilDate(baseCivil, -1).key,
    TzDate.shiftCivilDate(baseCivil, 0).key,
    TzDate.shiftCivilDate(baseCivil, 1).key
  ];
}

function loadFiredAlerts(todayKey) {
  const out = {};
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_ALERTS_KEY) || "null");
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const prefixes = getValidFiredAlertDayKeys(todayKey).map(k => `${k}-`);
      Object.keys(raw).forEach(k => {
        if (raw[k] && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) out[k] = true;
      });
    }
  } catch {}
  return out;
}

function saveFiredAlerts(firedMap, todayKey) {
  const pruned = {};
  const prefixes = getValidFiredAlertDayKeys(todayKey).map(k => `${k}-`);
  Object.keys(firedMap || {}).forEach(k => {
    if (firedMap[k] && (!prefixes.length || prefixes.some(p => k.startsWith(p)))) pruned[k] = true;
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
let lastSwSchedulePayload = null;
const alertStationsCache = {
  key: null,
  stationsRef: null,
  specialsRef: null,
  result: []
};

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
    const activeMidnightSunnah = (scheduleCtx.isPreFajr && scheduleCtx.ongoingNight && scheduleCtx.ongoingNight.middleOfTheNight && !Number.isNaN(scheduleCtx.ongoingNight.middleOfTheNight.getTime()) && now.getTime() <= scheduleCtx.ongoingNight.middleOfTheNight.getTime() + ALERT_CATCHUP_MS)
      ? scheduleCtx.ongoingNight
      : null;
    return WorshipSchedule.buildAlertSpecialStations(scheduleCtx.dayPt, scheduleCtx.calendarDaySunnah || baseTimes.sunnah, activeMidnightSunnah, Boolean(activeMidnightSunnah));
  }
  return {};
}

function serializeAlertPrefsForCache(prefs) {
  if (!prefs || typeof prefs !== "object") return "none";
  return `${prefs.enabled !== false ? 1 : 0}|${Number(prefs.preAlertMinutes) || 0}|${prefs.fajr ? 1 : 0}${prefs.shuruq ? 1 : 0}${prefs.dhuhr ? 1 : 0}${prefs.asr ? 1 : 0}${prefs.maghrib ? 1 : 0}${prefs.isha ? 1 : 0}${prefs.imsak ? 1 : 0}${prefs.midnight ? 1 : 0}${prefs.extraStations ? 1 : 0}`;
}

function buildAlertStations(now, stations, alertPrefsOverride) {
  const prefs = getEffectiveAlertPrefs(alertPrefsOverride);
  if (prefs.enabled === false) return [];
  const specials = getAlertSpecialStations(now);
  const cacheKey = `${worshipCache.key || ""}|${serializeAlertPrefsForCache(prefs)}`;
  if (
    alertStationsCache.key === cacheKey &&
    alertStationsCache.stationsRef === stations &&
    alertStationsCache.specialsRef === specials
  ) {
    return alertStationsCache.result;
  }

  const byId = new Map();
  (stations || []).forEach(st => {
    if (!st || !st.id || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const prefKey = getStationAlertPrefKey(st.id);
    if (!prefKey || !prefs[prefKey]) return;
    if (!byId.has(st.id)) byId.set(st.id, st);
  });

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

  result.sort((a, b) => a.time.getTime() - b.time.getTime());
  alertStationsCache.key = cacheKey;
  alertStationsCache.stationsRef = stations;
  alertStationsCache.specialsRef = specials;
  alertStationsCache.result = result;
  return result;
}

function buildSwSchedulePayload(now, stations, prebuiltAlertStations = null) {
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const validDayKeys = getValidFiredAlertDayKeys(dayKey);
  const prefs = getEffectiveAlertPrefs();
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const items = [];
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const stationDayKey = TzDate.getCivilDateKey(st.time, timezone);
    if (st.isPreAlert) {
      const targetFmt = fmtTime(st.targetTime || st.time);
      items.push({
        id: st.id,
        baseStationId: st.baseStationId || st.id,
        isPreAlert: true,
        preAlertMinutes: st.preAlertMinutes,
        name: st.name,
        title: `مفاتيح الجنان — تذكير قبل ${st.name}`,
        body: `بعد ${formatArCount(st.preAlertMinutes, { one: "دقيقة واحدة", two: "دقيقتين", few: "دقائق", many: "دقيقة", other: "دقيقة" })} يحين وقت ${st.name} (${targetFmt})`,
        timeMs: st.time.getTime(),
        formattedTime: targetFmt,
        tag: `${stationDayKey}-${st.id}`
      });
    } else {
      items.push({
        id: st.id,
        name: st.name,
        timeMs: st.time.getTime(),
        formattedTime: fmtTime(st.time),
        tag: `${stationDayKey}-${st.id}`
      });
    }
  });
  return {
    dayKey,
    validDayKeys,
    timezone,
    preAlertMinutes: prefs.preAlertMinutes,
    catchupMs: ALERT_CATCHUP_MS,
    updatedAt: now.getTime(),
    stations: items
  };
}

function notifyServiceWorkerAlertFired(tag, dayKey, validDayKeys = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const resolvedValidDayKeys = Array.isArray(validDayKeys) && validDayKeys.length
    ? validDayKeys
    : getValidFiredAlertDayKeys(dayKey);
  const msg = { type: "MARK_PRAYER_FIRED", tag, dayKey, validDayKeys: resolvedValidDayKeys };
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

function syncScheduleToServiceWorker(now, stations, force = false, prebuiltAlertStations = null) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (!("Notification" in window) || Notification.permission !== "granted") return null;
  const timezone = getActiveTimeZone();
  const dayKey = TzDate.getCivilDateKey(now, timezone);
  const prefs = getEffectiveAlertPrefs();
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
  const preSig = `${dayKey}|${timezone}|${prefs.preAlertMinutes || 0}|${alertStations.map(st => {
    const t = st && st.time && typeof st.time.getTime === "function" ? st.time.getTime() : NaN;
    return `${st.id}:${t}:${st.name}:${st.isPreAlert ? 1 : 0}`;
  }).join(",")}`;
  if (!force && preSig === lastSwScheduleSig && lastSwSchedulePayload) {
    return lastSwSchedulePayload;
  }
  const payload = buildSwSchedulePayload(now, stations, alertStations);
  lastSwScheduleSig = preSig;
  lastSwSchedulePayload = payload;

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

function scheduleNextStationAlert(now, stations, prebuiltAlertStations = null) {
  const nowMs = now.getTime();
  const alertStations = Array.isArray(prebuiltAlertStations) ? prebuiltAlertStations : buildAlertStations(now, stations);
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

function checkStationNotifications(now, stations, prebuiltAlertStations = null) {
  const timezone = getActiveTimeZone();
  const keyPrefix = TzDate.getCivilDateKey(now, timezone);
  const validDayKeys = getValidFiredAlertDayKeys(keyPrefix);
  const alertStations = Array.isArray(prebuiltAlertStations)
    ? prebuiltAlertStations
    : (typeof buildAlertStations === "function" ? buildAlertStations(now, stations) : (stations || []));
  let changed = false;
  let firedMainStation = null;
  let firedPreAlert = false;
  let firedPreAlertStation = null;
  alertStations.forEach(st => {
    if (!st || !st.time || typeof st.time.getTime !== "function" || Number.isNaN(st.time.getTime())) return;
    const elapsed = now.getTime() - st.time.getTime();
    const stationDayKey = TzDate.getCivilDateKey(st.time, timezone);
    const fk = `${stationDayKey}-${st.id}`;
    if (elapsed >= 0 && elapsed <= ALERT_CATCHUP_MS && !state.firedToday[fk]) {
      state.firedToday[fk] = true;
      changed = true;
      if (st.isPreAlert) {
        firedPreAlert = true;
        firedPreAlertStation = st;
        const targetFmt = fmtTime(st.targetTime || st.time);
        showPrayerNotification(`مفاتيح الجنان — تذكير قبل ${st.name}`, {
          body: `بعد ${formatArCount(st.preAlertMinutes, { one: "دقيقة واحدة", two: "دقيقتين", few: "دقائق", many: "دقيقة", other: "دقيقة" })} يحين وقت ${st.name} (${targetFmt})`,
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
        notifyServiceWorkerAlertFired(fk, keyPrefix, validDayKeys);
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
  const alertStations = buildAlertStations(now, coreStations);
  checkStationNotifications(now, coreStations, alertStations);
  scheduleNextStationAlert(now, coreStations, alertStations);
  syncScheduleToServiceWorker(now, coreStations, false, alertStations);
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
  const alertStations = buildAlertStations(now, coreStations);
  checkStationNotifications(now, coreStations, alertStations);
  scheduleNextStationAlert(now, coreStations, alertStations);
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
  const filterCount = ["obligatory", "nightPrayer", "nawafil", "taqibat", "adhkar"].reduce(
    (acc, k) => acc + ((k === "obligatory" || f[k]) ? 1 : 0),
    0
  );
  const toggleCount = WORSHIP_TOGGLES.reduce((acc, { stateKey }) => acc + (state[stateKey] ? 1 : 0), 0);
  const activeCount = filterCount + toggleCount;
  const summarySig = `${activeCount}|${Boolean(worshipOptionsToggleEl)}`;
  if (worshipRenderState.toggleSummarySignature === summarySig) {
    return;
  }
  worshipRenderState.toggleSummarySignature = summarySig;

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

function openStationModal(st, { dateObj = state.hijri, triggerEl = null, previewMode = false } = {}) {
  resetSharedModalState();
  const isReadOnlyPreview = Boolean(previewMode);
  const dateKey = getHijriDateKey(dateObj || state.hijri);
  const includeWudu = shouldIncludeWuduForStation(st);
  const totalSteps = getAccordionItems(st.steps, { includeWudu }).length;
  const progress = isReadOnlyPreview ? { done: false, steps: [] } : getItemProgress(dateKey, st.id);
  state.activeModal = { dateKey, isDailyStation: true, itemId: st.id, title: st.name, station: st, totalSteps, previewMode: isReadOnlyPreview };
  syncDlgSourceButton(st);
  closeDlgSourcePopover(false);

  $("#dlgTitle").textContent = `${st.name} — ${fmtTimeWithSeconds(st.time)}`;
  const desc = st.desc || `${st.name} (${st.kind}).`;
  const optionalWuduHtml = includeWudu ? "" : renderOptionalWuduHtml("dlgStationOptWuduPanel");
  const previewNoticeHtml = isReadOnlyPreview
    ? `<p class="dlg-preview-note">وضع المعاينة: تسجيل الإنجاز معطّل لهذا اليوم حتى لا يتأثر سجل اليوم الحالي.</p>`
    : "";
  $("#dlgBody").innerHTML = `
    ${previewNoticeHtml}
    <p class="dlg-desc">${desc}</p>
    ${isReadOnlyPreview ? "" : buildModalProgressBarHtml(progress, totalSteps)}
    ${buildAccordionHtml(st.steps, progress, { stationId: st.id, includeWudu, defaultOpenFirst: true, previewMode: isReadOnlyPreview })}
    ${optionalWuduHtml}
  `;
  bindModalChecklistHandlers();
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
  stepPreviewDate,
  resetPreviewDate,
  getPreviewDateState,
  getPreviewDateContext,
  getFastingDayInfo,
  computeMonthlyTimetable,
  getRamadanTargetYear,
  openMonthlyTimetableModal,
  openStationModal
});

bootPage({
  pageId: "times",
  catalogNeeds: { index: true, schedule: true, buckets: true },
  onBeforeRender() {
    state.firedToday = loadFiredAlerts(TzDate.getCivilDateKey(new Date(), getActiveTimeZone()));
  },
  onRender() {
    renderWorshipTimes();
    state.renderedTabs.times = true;
  },
  onCatalogHydrated() {
    worshipRenderState.sectionsSignature = null;
    worshipRenderState.sectionsFastGuard = null;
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
