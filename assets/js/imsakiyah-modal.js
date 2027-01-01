// Lazy ES module: Monthly Imsakiyah modal & optimized 32-pass timetable computation (extracted from pages/times.js).
import TzDate, { addHijriDays, getFastingDayInfo } from "./tz-calc.js";
import AstroEngine from "./astro-engine.js";
import { transitionContainerSafely, focusElementSafely, appendNodesInFrames, cancelNodeBatch, escapeHtml } from "./shell-dom.js";
import { $, el, setTextIfChanged, HIJRI_MONTHS, DOW_NAMES, HIJRI_OFFSET_MIN, HIJRI_OFFSET_MAX, AR_DAY_FORMS, state, hasResolvedLocation, ic, announceStatus, formatArCount, lazyHooks, cancelRaf, clearTimer } from "./state.js";
import { preserveFocusAcrossRender, syncBoundStepperFocus, formatGregorianDateAr, setAttrIfChanged, setHiddenIfChanged, buildLocationEmptyCard } from "./ui-helpers.js";
import {
  fmtTime,
  monthLen,
  hijriToGregorian,
  computeAutoHijriDate,
  getIslamicDayContext,
  formatHijriDateAr,
  setHijriOffset,
  getActiveTimeZone,
  openSharedModal,
  closeModal,
  openLocationModal,
  syncDlgSourceButton,
  closeDlgSourcePopover
} from "./core-app.js";

const monthlyTimetableCache = new Map();
const MAX_MONTHLY_CACHE_ENTRIES = 12;
let precomputeHandle = null;
let precomputeUsesIdle = false;
let precomputeSettleTimer = null;
let precomputeToken = 0;
let deferredRenderToken = 0;
let deferredRenderRaf = null;
let deferredRenderTimer = null;
let deferredRenderFlush = null;
const IMSAKIYAH_PRECOMPUTE_SETTLE_MS = 400;
const IMSAKIYAH_INITIAL_ROWS = 8;
const IMSAKIYAH_CHUNK_SIZE = 8;
const IMSAKIYAH_FRAME_BUDGET_MS = 6;

const IMSAKIYAH_TIME_COLUMNS = Object.freeze({
  maghrib: Object.freeze({ key: "maghrib", label: "المغرب", textKey: "maghribText", dateKey: "maghrib", colClass: "imsakiyah-col-time" }),
  isha: Object.freeze({ key: "isha", label: "العشاء", textKey: "ishaText", dateKey: "isha", colClass: "imsakiyah-col-time" }),
  midnight: Object.freeze({ key: "midnight", label: "منتصف الليل", textKey: "midnightText", dateKey: "midnight", colClass: "imsakiyah-col-midnight" }),
  imsak: Object.freeze({ key: "imsak", label: "الإمساك", textKey: "imsakText", dateKey: "imsak", colClass: "imsakiyah-col-time" }),
  fajr: Object.freeze({ key: "fajr", label: "الفجر", textKey: "fajrText", dateKey: "fajr", colClass: "imsakiyah-col-time" }),
  shuruq: Object.freeze({ key: "shuruq", label: "الشروق", textKey: "shuruqText", dateKey: "shuruq", colClass: "imsakiyah-col-time" }),
  dhuhr: Object.freeze({ key: "dhuhr", label: "الظهر", textKey: "dhuhrText", dateKey: "dhuhr", colClass: "imsakiyah-col-time" }),
  asr: Object.freeze({ key: "asr", label: "العصر", textKey: "asrText", dateKey: "asr", colClass: "imsakiyah-col-time" })
});

function getActiveImsakiyahTimeColumns(opts = state) {
  const cols = [IMSAKIYAH_TIME_COLUMNS.maghrib];
  if (opts && opts.showIshaOpt) cols.push(IMSAKIYAH_TIME_COLUMNS.isha);
  if (opts && opts.timerFilters && opts.timerFilters.nightPrayer) cols.push(IMSAKIYAH_TIME_COLUMNS.midnight);
  cols.push(
    IMSAKIYAH_TIME_COLUMNS.imsak,
    IMSAKIYAH_TIME_COLUMNS.fajr
  );
  if (opts && opts.showShuruq) cols.push(IMSAKIYAH_TIME_COLUMNS.shuruq);
  cols.push(IMSAKIYAH_TIME_COLUMNS.dhuhr);
  if (opts && opts.showAsrFadila) cols.push(IMSAKIYAH_TIME_COLUMNS.asr);
  return cols;
}

function buildMonthlyTimetableColgroupInnerHtml(timeCols) {
  return `<col class="imsakiyah-col-date">${timeCols.map(c => `<col class="${c.colClass}">`).join("")}`;
}

function buildMonthlyTimetableHeadRowHtml(timeCols) {
  return `<tr role="row"><th scope="col" role="columnheader">التاريخ</th>${timeCols.map(c => `<th scope="col" role="columnheader" class="${c.colClass}">${escapeHtml(c.label)}</th>`).join("")}</tr>`;
}

function shiftHijriMonth(year, month, delta) {
  let nextMonth = month + delta;
  let nextYear = year;
  if (nextMonth > 12) {
    nextMonth = 1;
    nextYear += 1;
  } else if (nextMonth < 1) {
    nextMonth = 12;
    nextYear -= 1;
  }
  return { year: nextYear, month: nextMonth };
}

function formatGregorianNumeric(civil) {
  if (!civil) return "";
  return `${String(civil.month).padStart(2, "0")}/${String(civil.day).padStart(2, "0")}`;
}

function nextGregorianCivilDate(civil) {
  let year = civil.year;
  let month = civil.month;
  let day = civil.day + 1;
  const dow = (civil.dow + 1) % 7;
  const monthDays = month === 2
    ? ((year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28)
    : (month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31);
  if (day > monthDays) {
    day = 1;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return { year, month, day, dow, key: TzDate.formatCivilDateKey(year, month, day) };
}

function cancelMonthlyTimetablePrecompute() {
  precomputeToken += 1;
  if (precomputeSettleTimer != null) {
    if (typeof clearTimeout === "function") clearTimeout(precomputeSettleTimer);
    precomputeSettleTimer = null;
  }
  if (precomputeHandle == null) return;
  if (precomputeUsesIdle && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(precomputeHandle);
  } else if (typeof clearTimeout === "function") {
    clearTimeout(precomputeHandle);
  }
  precomputeHandle = null;
  precomputeUsesIdle = false;
}

function normalizeMonthlyTimetableQuery({
  year,
  month,
  coords = state.coords,
  calcSettings = state.calcSettings,
  timeZone = getActiveTimeZone(),
  todayHijri = getTodayHijriForDisplay(new Date()),
  hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0
} = {}) {
  const safeYear = Math.trunc(Number(year) || todayHijri.year);
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(Number(month) || todayHijri.month)));
  const safeOffset = Number.isInteger(hijriOffset) ? hijriOffset : 0;
  const cacheKey = buildMonthlyCacheKey({ safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, hijriOffset: safeOffset });
  return { safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, safeOffset, cacheKey };
}

function scheduleMonthlyTimetablePrecompute(query = {}) {
  cancelMonthlyTimetablePrecompute();
  const { safeYear: year, safeMonth: month, coords, calcSettings, timeZone, todayHijri, safeOffset: hijriOffset } = normalizeMonthlyTimetableQuery(query);
  const delayMs = query.delayMs || 0;
  const candidates = [
    shiftHijriMonth(year, month, 1),
    shiftHijriMonth(year, month, -1)
  ];
  const seen = new Set([`${year}-${month}`]);
  const targets = [];
  for (const c of candidates) {
    const id = `${c.year}-${c.month}`;
    if (seen.has(id)) continue;
    seen.add(id);
    targets.push(c);
  }
  if (!targets.length) return;

  const token = precomputeToken;
  let idx = 0;
  const scheduleNext = () => {
    if (idx >= targets.length || token !== precomputeToken) return;
    if (typeof requestIdleCallback === "function") {
      precomputeUsesIdle = true;
      precomputeHandle = requestIdleCallback(runStep);
    } else if (typeof setTimeout === "function") {
      precomputeUsesIdle = false;
      precomputeHandle = setTimeout(runStep, 120);
      if (precomputeHandle && typeof precomputeHandle.unref === "function") {
        precomputeHandle.unref();
      }
    }
  };
  const runStep = deadline => {
    precomputeHandle = null;
    precomputeUsesIdle = false;
    if (token !== precomputeToken || !state.activeModal || !state.activeModal.isMonthlyTimetable || !hasResolvedLocation()) {
      return;
    }
    if (deadline && typeof deadline.timeRemaining === "function" && deadline.timeRemaining() < 8 && !deadline.didTimeout) {
      scheduleNext();
      return;
    }
    while (idx < targets.length) {
      const target = targets[idx++];
      const nextQuery = { year: target.year, month: target.month, coords, calcSettings, timeZone, todayHijri, hijriOffset };
      if (monthlyTimetableCache.has(normalizeMonthlyTimetableQuery(nextQuery).cacheKey)) continue;
      computeMonthlyTimetable({ ...nextQuery, now: new Date() });
      break;
    }
    if (idx < targets.length && token === precomputeToken) {
      scheduleNext();
    }
  };
  if (delayMs > 0 && typeof setTimeout === "function") {
    precomputeSettleTimer = setTimeout(() => {
      precomputeSettleTimer = null;
      if (token !== precomputeToken || !state.activeModal || !state.activeModal.isMonthlyTimetable) return;
      scheduleNext();
    }, delayMs);
    if (precomputeSettleTimer && typeof precomputeSettleTimer.unref === "function") {
      precomputeSettleTimer.unref();
    }
  } else {
    scheduleNext();
  }
}

function getTodayHijriForDisplay(now = new Date()) {
  if (state.hijri && state.hijri.year && state.hijri.month && state.hijri.day) {
    return { year: state.hijri.year, month: state.hijri.month, day: state.hijri.day };
  }
  const tz = getActiveTimeZone();
  const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  return addHijriDays(computeAutoHijriDate(now, null, tz), offset);
}

function buildMonthlyCacheKey({ safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, hijriOffset }) {
  const lat = Number(coords && (coords.latitude ?? coords.lat)).toFixed(4);
  const lng = Number(coords && (coords.longitude ?? coords.lng)).toFixed(4);
  const calcSig = JSON.stringify(calcSettings || {});
  const todayKey = todayHijri ? `${todayHijri.year}-${todayHijri.month}-${todayHijri.day}` : "";
  const safeOffset = Number.isInteger(hijriOffset) ? hijriOffset : 0;
  return `${safeYear}|${safeMonth}|${lat},${lng}|${calcSig}|${timeZone || ""}|${todayKey}|${safeOffset}`;
}

function cancelPendingMonthlyRender() {
  deferredRenderToken += 1;
  deferredRenderRaf = cancelRaf(deferredRenderRaf);
  deferredRenderTimer = clearTimer(deferredRenderTimer);
  deferredRenderFlush = null;
}

function flushDeferredMonthlyRender() {
  if (typeof deferredRenderFlush !== "function") return false;
  const flush = deferredRenderFlush;
  deferredRenderFlush = null;
  deferredRenderRaf = cancelRaf(deferredRenderRaf);
  deferredRenderTimer = clearTimer(deferredRenderTimer);
  flush();
  return true;
}

function clearMonthlyTimetableCache() {
  cancelMonthlyTimetablePrecompute();
  cancelPendingMonthlyRender();
  monthlyTimetableCache.clear();
  retainedImsakiyahSheet = null;
  retainedImsakiyahRenderKey = "";
}

function computeMonthlyTimetable(query = {}) {
  const { safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, safeOffset, cacheKey } = normalizeMonthlyTimetableQuery(query);
  const now = query.now || new Date();
  if (monthlyTimetableCache.has(cacheKey)) {
    return monthlyTimetableCache.get(cacheKey);
  }

  const daysCount = monthLen(safeYear, safeMonth);
  const params = AstroEngine.buildCalcParameters(coords, calcSettings);
  const firstGreg = hijriToGregorian(safeYear, safeMonth, 1, now, safeOffset);
  const firstZonedNoon = TzDate.civilDateToZonedNoon(
    {
      year: firstGreg.getFullYear(),
      month: firstGreg.getMonth() + 1,
      day: firstGreg.getDate()
    },
    timeZone
  );

  const firstCivil = TzDate.getCivilDate(firstZonedNoon, timeZone);
  const dayDates = new Array(daysCount);
  const dayCivils = new Array(daysCount);
  dayDates[0] = firstZonedNoon;
  dayCivils[0] = firstCivil;
  for (let i = 1; i < daysCount; i++) {
    const civil = nextGregorianCivilDate(dayCivils[i - 1]);
    dayCivils[i] = civil;
    dayDates[i] = TzDate.civilDateToZonedNoon(civil, timeZone);
  }
  const prevZonedNoon = TzDate.shiftCalendarDate(firstZonedNoon, -1, timeZone);
  const prevCivil = TzDate.getCivilDate(prevZonedNoon, timeZone);
  const scheduleExtraOpts = { civilDates: [prevCivil, ...dayCivils], zonedNoonDates: true };
  if (timeZone) scheduleExtraOpts.timeZone = timeZone;
  const schedules = AstroEngine.computeMonthSchedules(
    coords,
    [prevZonedNoon, ...dayDates],
    params,
    scheduleExtraOpts
  );

  const monthName = HIJRI_MONTHS[safeMonth - 1] || "";
  const rows = new Array(daysCount);
  for (let i = 0; i < daysCount; i++) {
    const d = i + 1;
    const dayDate = dayDates[i];
    const prevSchedule = schedules[i];
    const schedule = schedules[i + 1];
    const pt = schedule.pt;
    const prevPt = prevSchedule.pt;
    const midnight = schedule.ongoingNight.middleOfTheNight;
    const imsak = new Date(pt.fajr.getTime() - 10 * 60000);
    const shuruq = pt.sunrise
      ? new Date(Math.min(pt.sunrise.getTime() + 15 * 60000, pt.dhuhr ? pt.dhuhr.getTime() : Infinity))
      : null;
    const civil = dayCivils[i];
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
    const hijriText = monthName ? `${d} ${monthName}` : String(d);
    const gregText = formatGregorianNumeric(civil);
    rows[i] = {
      hijriDay: d,
      hijriDate: { year: safeYear, month: safeMonth, day: d },
      gregDate: dayDate,
      civil,
      isToday,
      fasting,
      imsak,
      fajr: pt.fajr,
      sunrise: pt.sunrise,
      shuruq,
      dhuhr: pt.dhuhr,
      asr: pt.asr,
      maghrib: prevPt.maghrib,
      isha: prevPt.isha,
      midnight,
      hijriText,
      gregText,
      _tz: timeZone
    };
  }

  const result = {
    year: safeYear,
    month: safeMonth,
    monthName,
    daysCount,
    rows
  };
  if (monthlyTimetableCache.size >= MAX_MONTHLY_CACHE_ENTRIES) {
    const firstKey = monthlyTimetableCache.keys().next().value;
    if (firstKey !== undefined) monthlyTimetableCache.delete(firstKey);
  }
  monthlyTimetableCache.set(cacheKey, result);
  return result;
}

let imsakiyahCueIconTpl = null;
let retainedImsakiyahSheet = null;
let retainedImsakiyahRenderKey = "";

function buildMonthlyTimetableDayCellParts(row) {
  const hasOccasionBadge = Boolean(row.fasting && row.fasting.type === "recommended" && row.fasting.occasion);
  const dowShort = DOW_NAMES[row.civil.dow] || "";
  const dayLabel = dowShort || String(row.hijriDay);
  const isFasting = Boolean(row.fasting);
  const occasionText = hasOccasionBadge ? row.fasting.occasion : "";
  return { hasOccasionBadge, dayLabel, isFasting, occasionText };
}

function getMonthlyRowDateTexts(row) {
  const monthName = row.hijriDate ? (HIJRI_MONTHS[row.hijriDate.month - 1] || "") : "";
  const hijriText = row.hijriText ?? (monthName ? `${row.hijriDay} ${monthName}` : String(row.hijriDay));
  const gregText = row.gregText ?? formatGregorianNumeric(row.civil);
  return { hijriText, gregText };
}

function getMonthlyRowTimeTexts(row, timeCols = getActiveImsakiyahTimeColumns()) {
  return timeCols.map(col => {
    const cached = row[col.textKey];
    if (cached !== undefined) return cached;
    const formatted = row[col.dateKey] ? fmtTime(row[col.dateKey], row._tz) : "";
    row[col.textKey] = formatted;
    return formatted;
  });
}

function getImsakiyahCueIconTemplate() {
  if (!imsakiyahCueIconTpl) {
    const tpl = document.createElement("template");
    tpl.innerHTML = ic("dark_mode", "s14").trim();
    imsakiyahCueIconTpl = tpl.content.firstElementChild;
  }
  return imsakiyahCueIconTpl;
}

function createMonthlyTimetableRowSkeleton(timeColCount = 4) {
  const dayLabelText = document.createTextNode("");
  const dayLabelEl = el("span", { class: "imsakiyah-day-name" }, dayLabelText);
  const hijriDateText = document.createTextNode("");
  const cueEl = el("span", { class: "imsakiyah-fast-cue", "aria-hidden": "true", hidden: true });
  const srFastEl = el("span", { class: "sr-only", hidden: true }, "يوم صيام");
  const hijriDateEl = el("span", { class: "imsakiyah-date-hijri" }, hijriDateText, cueEl, srFastEl);
  const todayBadgeEl = el("span", { class: "imsakiyah-today-badge", hidden: true }, "اليوم");
  const dayMainEl = el("div", { class: "imsakiyah-day-main" }, dayLabelEl, hijriDateEl, todayBadgeEl);
  const gregDateText = document.createTextNode("");
  const gregDateEl = el("span", { class: "imsakiyah-date-greg" }, gregDateText);
  const fastBadgeText = document.createTextNode("");
  const fastBadgeEl = el("span", { class: "imsakiyah-fast-badge is-recommended", hidden: true }, fastBadgeText);
  const dateSubEl = el("div", { class: "imsakiyah-date-sub" }, gregDateEl, fastBadgeEl);
  const dateCell = el("th", { class: "imsakiyah-date-cell", scope: "row", role: "rowheader" }, dayMainEl, dateSubEl);

  const timeCellTexts = Array.from({ length: timeColCount }, () => document.createTextNode(""));
  const timeCells = timeCellTexts.map(v => el("td", { class: "imsakiyah-time-cell", role: "cell" }, v));
  const tr = el("tr", { role: "row", class: "" }, dateCell, ...timeCells);
  tr._imsakiyahSlots = {
    dateCell,
    dayMainEl,
    dayLabelEl,
    dayLabelText,
    cueEl,
    srFastEl,
    todayBadgeEl,
    dateSubEl,
    fastBadgeEl,
    fastBadgeText,
    hijriDateEl,
    hijriDateText,
    gregDateEl,
    gregDateText,
    timeCells,
    timeCellTexts
  };
  return tr;
}

function buildMonthlyRowDescriptor(row, timeCols = getActiveImsakiyahTimeColumns()) {
  const fastingType = row.fasting ? row.fasting.type : "";
  return {
    cls: [row.isToday && "is-today", fastingType && `is-fasting-${fastingType}`].filter(Boolean).join(" "),
    isToday: Boolean(row.isToday),
    fastingType,
    dayParts: buildMonthlyTimetableDayCellParts(row),
    dateTexts: getMonthlyRowDateTexts(row),
    timeVals: getMonthlyRowTimeTexts(row, timeCols)
  };
}

function syncMonthlyTimetableRow(tr, row, timeCols = getActiveImsakiyahTimeColumns()) {
  const { cls, isToday, fastingType, dayParts, dateTexts, timeVals } = buildMonthlyRowDescriptor(row, timeCols);
  if (tr.className !== cls) tr.className = cls;

  setAttrIfChanged(tr, "aria-current", isToday ? "date" : null);
  setAttrIfChanged(tr, "data-fasting", fastingType || null);

  const slots = tr._imsakiyahSlots;
  if (slots.dayLabelText.nodeValue !== dayParts.dayLabel) {
    slots.dayLabelText.nodeValue = dayParts.dayLabel;
  }

  const hideFasting = !dayParts.isFasting;
  if (!hideFasting && !slots.cueEl.firstElementChild) {
    const cueIcon = getImsakiyahCueIconTemplate();
    if (cueIcon) slots.cueEl.appendChild(cueIcon.cloneNode(true));
  }
  setHiddenIfChanged(slots.cueEl, hideFasting);
  setHiddenIfChanged(slots.srFastEl, hideFasting);
  setHiddenIfChanged(slots.todayBadgeEl, !isToday);

  if (dayParts.hasOccasionBadge) {
    if (slots.fastBadgeText.nodeValue !== dayParts.occasionText) {
      slots.fastBadgeText.nodeValue = dayParts.occasionText;
    }
    if (slots.fastBadgeEl.title !== dayParts.occasionText) slots.fastBadgeEl.title = dayParts.occasionText;
    setHiddenIfChanged(slots.fastBadgeEl, false);
  } else {
    setHiddenIfChanged(slots.fastBadgeEl, true);
  }

  if (slots.hijriDateText.nodeValue !== dateTexts.hijriText) slots.hijriDateText.nodeValue = dateTexts.hijriText;
  if (slots.gregDateText.nodeValue !== dateTexts.gregText) slots.gregDateText.nodeValue = dateTexts.gregText;

  for (let c = 0; c < timeVals.length; c++) {
    const txt = slots.timeCellTexts[c];
    if (txt.nodeValue !== timeVals[c]) txt.nodeValue = timeVals[c];
  }
}

function buildMonthlyTimetableRowEl(row, timeCols = getActiveImsakiyahTimeColumns()) {
  const tr = createMonthlyTimetableRowSkeleton(timeCols.length);
  syncMonthlyTimetableRow(tr, row, timeCols);
  return tr;
}

function serializeMonthlyRowFallbackHtml(row, timeCols = getActiveImsakiyahTimeColumns()) {
  const { cls, isToday, fastingType, dayParts: p, dateTexts, timeVals } = buildMonthlyRowDescriptor(row, timeCols);
  const cue = p.isFasting ? `<span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span class="sr-only">يوم صيام</span>` : "";
  const today = isToday ? '<span class="imsakiyah-today-badge">اليوم</span>' : "";
  const fast = p.hasOccasionBadge ? `<span class="imsakiyah-fast-badge is-recommended" title="${escapeHtml(p.occasionText)}">${escapeHtml(p.occasionText)}</span>` : "";
  return `<tr role="row"${cls ? ` class="${cls}"` : ""}${isToday ? ' aria-current="date"' : ""}${fastingType ? ` data-fasting="${fastingType}"` : ""}><th scope="row" class="imsakiyah-date-cell" role="rowheader"><div class="imsakiyah-day-main"><span class="imsakiyah-day-name">${escapeHtml(p.dayLabel)}</span><span class="imsakiyah-date-hijri">${escapeHtml(dateTexts.hijriText)}${cue}</span>${today}</div><div class="imsakiyah-date-sub"><span class="imsakiyah-date-greg">${escapeHtml(dateTexts.gregText)}</span>${fast}</div></th>${timeVals.map(v => `<td class="imsakiyah-time-cell" role="cell">${escapeHtml(v)}</td>`).join("")}</tr>`;
}

function disconnectImsakiyahScrollObserver(modalState = state.activeModal) {
  if (!modalState || !modalState._imsakiyahIo) return;
  try { modalState._imsakiyahIo.disconnect(); } catch {}
  modalState._imsakiyahIo = null;
}

function cancelMonthlyRowBatch(tbody) {
  if (!tbody) return;
  if (tbody._cancelBatch || tbody._flushMonthlyRows) {
    retainedImsakiyahRenderKey = "";
  }
  cancelNodeBatch(tbody);
  tbody._flushMonthlyRows = null;
}

function flushMonthlyRowBatch(tbody = $("#imsakiyahTable tbody")) {
  let flushed = flushDeferredMonthlyRender();
  const targetTbody = tbody || $("#imsakiyahTable tbody");
  if (targetTbody && typeof targetTbody._flushMonthlyRows === "function") {
    const flush = targetTbody._flushMonthlyRows;
    targetTbody._flushMonthlyRows = null;
    flush();
    flushed = true;
  }
  return flushed;
}

function detachImsakiyahBeforePrintListener(modalState = state.activeModal) {
  if (!modalState || !modalState._onBeforePrint) return;
  if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    try { window.removeEventListener("beforeprint", modalState._onBeforePrint); } catch {}
  }
  modalState._onBeforePrint = null;
}

function cleanupMonthlyTimetableModal(modalState = state.activeModal) {
  const hadDeferredRender = typeof deferredRenderFlush === "function";
  cancelPendingMonthlyRender();
  cancelMonthlyTimetablePrecompute();
  disconnectImsakiyahScrollObserver(modalState);
  detachImsakiyahBeforePrintListener(modalState);
  if (modalState) modalState._attachImsakiyahScrollCueObserver = null;
  const sheet = $("#imsakiyahSheet");
  const tbody = sheet ? $("#imsakiyahTable tbody", sheet) : $("#imsakiyahTable tbody");
  const hadIncompleteRender = hadDeferredRender || Boolean(tbody && (tbody._cancelBatch || tbody._flushMonthlyRows));
  if (tbody) cancelMonthlyRowBatch(tbody);
  if (hadIncompleteRender) {
    retainedImsakiyahRenderKey = "";
    if (sheet) sheet._imsakiyahRenderKey = "";
  }
  if (sheet) {
    if (typeof sheet.remove === "function") sheet.remove();
    retainedImsakiyahSheet = sheet;
    retainedImsakiyahRenderKey = hadIncompleteRender ? "" : (sheet._imsakiyahRenderKey || "");
  }
}

function clearTbodyChildren(tbody) {
  if (typeof tbody.replaceChildren === "function") {
    tbody.replaceChildren();
  } else {
    tbody.textContent = "";
    while (tbody.lastElementChild) tbody.lastElementChild.remove();
  }
}

function patchMonthlyTimetableRows(existingTbody, rows, timeCols = getActiveImsakiyahTimeColumns(), opts = {}) {
  cancelMonthlyRowBatch(existingTbody);
  if (typeof existingTbody.appendChild !== "function" || typeof document === "undefined" || typeof document.createElement !== "function") {
    existingTbody.innerHTML = rows.map(row => serializeMonthlyRowFallbackHtml(row, timeCols)).join("");
    if (typeof opts.onComplete === "function") opts.onComplete();
    return;
  }
  const existingRows = existingTbody?.children;
  const canPatchInPlace = Boolean(
    existingRows &&
    existingRows.length > 0 &&
    existingRows[0]?._imsakiyahSlots &&
    existingRows[0]._imsakiyahSlots.timeCells?.length === timeCols.length
  );
  const total = rows.length;
  if (!canPatchInPlace) {
    clearTbodyChildren(existingTbody);
  } else {
    while (existingTbody.children.length > total) {
      existingTbody.lastElementChild.remove();
    }
  }
  if (!total) {
    if (typeof opts.onComplete === "function") opts.onComplete();
    return;
  }
  const patchIndex = i => {
    if (i < existingTbody.children.length) {
      const tr = existingTbody.children[i];
      if (tr && tr._imsakiyahSlots) {
        syncMonthlyTimetableRow(tr, rows[i], timeCols);
        setHiddenIfChanged(tr, false);
      } else {
        existingTbody.replaceChild(buildMonthlyTimetableRowEl(rows[i], timeCols), tr);
      }
      return null;
    }
    return buildMonthlyTimetableRowEl(rows[i], timeCols);
  };
  const appendPatchedRange = (start, end) => {
    let frag = null;
    for (let i = start; i < end; i++) {
      const newRow = patchIndex(i);
      if (newRow) {
        if (!frag) frag = document.createDocumentFragment();
        frag.appendChild(newRow);
      }
    }
    if (frag) existingTbody.appendChild(frag);
  };
  const syncEnd = (canPatchInPlace && existingTbody.children.length > IMSAKIYAH_INITIAL_ROWS) || typeof requestAnimationFrame !== "function"
    ? total
    : Math.min(total, IMSAKIYAH_INITIAL_ROWS);
  appendPatchedRange(0, syncEnd);
  if (syncEnd >= total) {
    if (typeof opts.onComplete === "function") opts.onComplete();
    return;
  }

  let patchedCount = syncEnd;
  let completed = false;
  const finish = () => {
    if (completed) return;
    completed = true;
    existingTbody._cancelBatch = null;
    existingTbody._flushMonthlyRows = null;
    if (typeof opts.onComplete === "function") opts.onComplete();
  };

  const stopFrames = appendNodesInFrames(existingTbody, rows.slice(syncEnd), {
    initialCount: 0,
    chunkSize: IMSAKIYAH_CHUNK_SIZE,
    frameBudgetMs: IMSAKIYAH_FRAME_BUDGET_MS,
    renderNode: (_row, offset) => patchIndex(syncEnd + offset),
    onChunk: (_mounted, _start, end) => {
      patchedCount = syncEnd + end;
    },
    onComplete: finish
  });

  if (!completed) {
    existingTbody._cancelBatch = stopFrames;
    existingTbody._flushMonthlyRows = () => {
      cancelNodeBatch(existingTbody);
      if (patchedCount < total) {
        appendPatchedRange(patchedCount, total);
        patchedCount = total;
      }
      finish();
    };
  }
}

function buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText = "") {
  return `
        <span class="imsakiyah-legend-item" id="imsakiyahLegendObligatory"${obligatoryCount > 0 ? "" : " hidden"}><span class="imsakiyah-legend-swatch is-obligatory" aria-hidden="true"></span><span class="imsakiyah-fast-cue is-obligatory" aria-hidden="true">${ic("dark_mode", "s14")}</span><span>أيام رمضان</span></span>
        <span class="imsakiyah-legend-item" id="imsakiyahLegendRecommended"${recommendedCount > 0 ? "" : " hidden"}><span class="imsakiyah-legend-swatch is-recommended" aria-hidden="true"></span><span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span>أيام الصيام</span></span>
        <span class="imsakiyah-print-hijri-title" id="imsakiyahPrintHijriTitle">${escapeHtml(monthTitleText)}</span>
        <span class="imsakiyah-legend-count" id="imsakiyahFastCount">${escapeHtml(fastingSummaryText)}</span>
      `;
}

function bindMonthlyTimetableHandlers(dlgBody) {
  const prevBtn = $("#imsakiyahPrevMonthBtn", dlgBody);
  const nextBtn = $("#imsakiyahNextMonthBtn", dlgBody);
  const printBtn = $("#imsakiyahPrintBtn", dlgBody);
  const scrollShell = $("#imsakiyahScrollShell", dlgBody);
  const tableWrap = $("#imsakiyahTableWrap", dlgBody);

  const attachScrollCueObserver = () => {
    disconnectImsakiyahScrollObserver(state.activeModal);
    if (!scrollShell || !tableWrap || typeof IntersectionObserver !== "function") {
      if (scrollShell && scrollShell.dataset.overflowEnd !== "false") {
        scrollShell.dataset.overflowEnd = "false";
      }
      return;
    }
    const lastTh = $("#imsakiyahTable thead th:last-child", dlgBody);
    if (!lastTh) {
      if (scrollShell.dataset.overflowEnd !== "false") scrollShell.dataset.overflowEnd = "false";
      return;
    }
    const io = new IntersectionObserver(
      entries => {
        if (!entries || !entries.length) return;
        const entry = entries[entries.length - 1];
        const hasMoreEnd = !(entry.isIntersecting && entry.intersectionRatio >= 0.98);
        const nextOverflowAttr = String(hasMoreEnd);
        if (scrollShell.dataset.overflowEnd !== nextOverflowAttr) {
          scrollShell.dataset.overflowEnd = nextOverflowAttr;
        }
      },
      { root: tableWrap, threshold: [0, 0.98] }
    );
    io.observe(lastTh);
    if (state.activeModal) state.activeModal._imsakiyahIo = io;
  };
  if (state.activeModal) {
    state.activeModal._attachImsakiyahScrollCueObserver = attachScrollCueObserver;
  }
  attachScrollCueObserver();

  const shiftMonth = delta => {
    const next = shiftHijriMonth(state.activeModal.year, state.activeModal.month, delta);
    state.activeModal.year = next.year;
    state.activeModal.month = next.month;
    renderMonthlyTimetableBody();
    announceStatus(`عرض إمساكية ${HIJRI_MONTHS[next.month - 1]} ${next.year} هـ`);
  };

  if (prevBtn) prevBtn.onclick = () => shiftMonth(-1);
  if (nextBtn) nextBtn.onclick = () => shiftMonth(1);
  if (printBtn) {
    printBtn.onclick = () => {
      flushMonthlyRowBatch($("#imsakiyahTable tbody", dlgBody));
      if (typeof window !== "undefined" && typeof window.print === "function") {
        window.print();
      }
    };
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function" && state.activeModal) {
    detachImsakiyahBeforePrintListener(state.activeModal);
    const onBeforePrint = () => {
      flushMonthlyRowBatch($("#imsakiyahTable tbody", dlgBody));
    };
    state.activeModal._onBeforePrint = onBeforePrint;
    window.addEventListener("beforeprint", onBeforePrint);
  }
}

function getImsakiyahSheetRefs(sheet) {
  if (sheet._imsakiyahSheetRefs) return sheet._imsakiyahSheetRefs;
  const legendEl = $("#imsakiyahFastLegend", sheet);
  const refs = {
    monthLabelEl: $("#imsakiyahMonthLabel", sheet),
    legendEl,
    legendObligatoryEl: legendEl ? $("#imsakiyahLegendObligatory", legendEl) : null,
    legendRecommendedEl: legendEl ? $("#imsakiyahLegendRecommended", legendEl) : null,
    printHijriTitleEl: legendEl ? $("#imsakiyahPrintHijriTitle", legendEl) : null,
    fastCountEl: legendEl ? $("#imsakiyahFastCount", legendEl) : null,
    minaNoteEl: $("#imsakiyahMinaNote", sheet),
    tableWrapEl: $("#imsakiyahTableWrap", sheet),
    tableEl: $("#imsakiyahTable", sheet)
  };
  sheet._imsakiyahSheetRefs = refs;
  return refs;
}

function buildMonthlyTimetableSheetHtml({ monthTitleText, legendItemsHtml, month, wrapAriaLabel, tableAriaLabel, totalCols, colsSig, timeCols }) {
  return `
    <div class="imsakiyah-sheet" id="imsakiyahSheet">
      <div class="imsakiyah-nav" role="group" aria-label="التنقل بين الأشهر الهجرية">
        <button type="button" class="times-date-step-btn sl" id="imsakiyahPrevMonthBtn" aria-label="الشهر الهجري السابق" title="الشهر السابق">
          ${ic("chevron_right", "s20")}
        </button>
        <h4 class="imsakiyah-month-title" id="imsakiyahMonthLabel" aria-live="polite">${escapeHtml(monthTitleText)}</h4>
        <button type="button" class="times-date-step-btn sl" id="imsakiyahNextMonthBtn" aria-label="الشهر الهجري التالي" title="الشهر التالي">
          ${ic("chevron_left", "s20")}
        </button>
      </div>
      <div class="imsakiyah-fast-legend" id="imsakiyahFastLegend" role="note" aria-label="دليل أيام الصيام">${legendItemsHtml}</div>
      <p class="imsakiyah-mina-note" id="imsakiyahMinaNote" role="note"${month === 12 ? "" : " hidden"}>${ic("info", "s14")}<span>تنبيه: يُمنع صيام أيام التشريق (11–13 ذو الحجة) لمن كان في منى فقط، ولا يشمل المنع من كان في غير منى.</span></p>
      <div class="imsakiyah-scroll-shell" id="imsakiyahScrollShell" data-overflow-end="false">
        <div class="imsakiyah-table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(wrapAriaLabel)}" id="imsakiyahTableWrap">
          <table class="imsakiyah-table" id="imsakiyahTable" role="table" aria-label="${escapeHtml(tableAriaLabel)}" data-cols="${totalCols}" data-cols-sig="${escapeHtml(colsSig)}">
            <colgroup>${buildMonthlyTimetableColgroupInnerHtml(timeCols)}</colgroup>
            <thead role="rowgroup">${buildMonthlyTimetableHeadRowHtml(timeCols)}</thead>
            <tbody role="rowgroup"></tbody>
          </table>
        </div>
      </div>
      <div class="imsakiyah-actions">
        <button type="button" class="btn outlined sl imsakiyah-action-btn" id="imsakiyahPrintBtn">
          ${ic("print", "s18")}
          <span>طباعة الإمساكية</span>
        </button>
      </div>
      <p class="imsakiyah-filter-note" id="imsakiyahFilterNote" role="note">${ic("info", "s14")}<span>تنبيه: لإظهار الأعمدة الاختيارية الأخرى (الشروق، العصر، العشاء، ومنتصف الليل)، يمكنك تفعيلها من زر «فلترة».</span></p>
    </div>
  `;
}

function formatMonthlyTimetableLabels(monthName, year) {
  const monthTitleText = `${monthName} ${year} هـ`;
  return {
    monthTitleText,
    wrapAriaLabel: `جدول الإمساكية لشهر ${monthTitleText}`,
    tableAriaLabel: `جدول أوقات الصلاة لشهر ${monthTitleText}`
  };
}

function mountMonthlyTimetableSheet(dlgBody, sheetOpts, afterMount = null) {
  retainedImsakiyahSheet = null;
  retainedImsakiyahRenderKey = "";
  disconnectImsakiyahScrollObserver(state.activeModal);
  preserveFocusAcrossRender(
    dlgBody,
    () => {
      dlgBody.innerHTML = buildMonthlyTimetableSheetHtml(sheetOpts);
      if (typeof afterMount === "function") afterMount();
      bindMonthlyTimetableHandlers(dlgBody);
    },
    { getFallbackTarget: () => $("#dlgCloseBtn") || $("#modalDialog") }
  );
}

function renderMonthlyTimetableBody(options = {}) {
  cancelPendingMonthlyRender();
  if (!state.activeModal || !state.activeModal.isMonthlyTimetable) return;
  const dlgBody = $("#dlgBody");
  if (!dlgBody) return;

  const prevState = state.activeModal._lastBodyState || "";

  if (!hasResolvedLocation()) {
    cancelMonthlyTimetablePrecompute();
    cancelMonthlyRowBatch($("#imsakiyahTable tbody", dlgBody));
    const isResolving = state.locationStatus === "resolving";
    const nextState = isResolving ? "loading" : "missing";
    const shouldAnnounce = options.announce !== false && prevState !== nextState;
    state.activeModal._lastBodyState = nextState;
    transitionContainerSafely(
      dlgBody,
      () => {
        if (isResolving) {
          dlgBody.innerHTML = `<div class="imsakiyah-loading-sk" role="status" aria-busy="true" aria-label="جارٍ تحديد الموقع وتحميل الإمساكية"><div class="sk sk-line sk-w3"></div><div class="sk sk-block"></div><div class="sk sk-block"></div></div>`;
        } else {
          const card = buildLocationEmptyCard({
            headingTag: "h3",
            title: "لم يُحدّد الموقع الجغرافي بعد",
            desc: "اختر مدينتك أولاً لعرض الإمساكية الشهرية وأوقات الصلاة بدقة.",
            actions: [{ id: "imsakiyahPickLocBtn", cls: "btn tonal sl", icon: "location_on", label: "اختيار المدينة" }]
          });
          dlgBody.replaceChildren(card);
          const btn = $("#imsakiyahPickLocBtn", card);
          if (btn) btn.onclick = () => openLocationModal(btn);
        }
      },
      {
        preferPostRenderFallback: true,
        fallbackTargets: [
          () => $("#imsakiyahPickLocBtn", dlgBody),
          () => $("#dlgCloseBtn"),
          () => $("#modalDialog")
        ],
        statusMessage: shouldAnnounce
          ? (isResolving ? "جارٍ تحديد الموقع وتحميل الإمساكية" : "لم يُحدّد الموقع الجغرافي بعد. اختر مدينتك لعرض الإمساكية الشهرية.")
          : ""
      }
    );
    return;
  }

  state.activeModal._lastBodyState = "ready";

  const now = new Date();
  const todayHijri = getTodayHijriForDisplay(now);
  const { year, month } = state.activeModal;
  const tz = getActiveTimeZone();
  const timeCols = getActiveImsakiyahTimeColumns(state);
  const colsSig = timeCols.map(c => c.key).join(",");
  const totalCols = timeCols.length + 1;
  const query = {
    year,
    month,
    coords: state.coords,
    calcSettings: state.calcSettings,
    timeZone: tz,
    todayHijri
  };
  const normalizedQuery = normalizeMonthlyTimetableQuery(query);
  const renderKey = `${normalizedQuery.cacheKey}|${colsSig}`;
  const cachedData = monthlyTimetableCache.get(normalizedQuery.cacheKey) || null;

  if (!cachedData && options.deferUncached && typeof requestAnimationFrame === "function") {
    const { safeYear, safeMonth } = normalizedQuery;
    const { monthTitleText, wrapAriaLabel, tableAriaLabel } = formatMonthlyTimetableLabels(HIJRI_MONTHS[safeMonth - 1] || "", safeYear);
    const legendItemsHtml = buildMonthlyTimetableLegendHtml(0, 0, "", monthTitleText);

    mountMonthlyTimetableSheet(dlgBody, {
      monthTitleText,
      legendItemsHtml,
      month: safeMonth,
      wrapAriaLabel,
      tableAriaLabel,
      totalCols,
      colsSig,
      timeCols
    });

    const token = deferredRenderToken;
    const shellSheet = $("#imsakiyahSheet", dlgBody);
    const shellTbody = (shellSheet && $("#imsakiyahTable tbody", shellSheet)) || $("#imsakiyahTable tbody", dlgBody);
    const commitDeferredRender = () => {
      if (token !== deferredRenderToken || !state.activeModal || !state.activeModal.isMonthlyTimetable || !hasResolvedLocation()) {
        return;
      }
      if (shellTbody) shellTbody._flushMonthlyRows = null;
      renderMonthlyTimetableBody({ announce: options.announce });
    };
    deferredRenderFlush = commitDeferredRender;
    if (shellTbody) {
      shellTbody._flushMonthlyRows = () => flushMonthlyRowBatch(shellTbody);
    }
    const runDeferredCommit = () => {
      deferredRenderTimer = null;
      if (deferredRenderFlush === commitDeferredRender) deferredRenderFlush = null;
      commitDeferredRender();
    };
    deferredRenderRaf = requestAnimationFrame(() => {
      deferredRenderRaf = null;
      if (typeof setTimeout === "function") {
        deferredRenderTimer = setTimeout(runDeferredCommit, 0);
      } else {
        runDeferredCommit();
      }
    });
    return;
  }

  const tableData = cachedData || computeMonthlyTimetable({ ...query, now });

  let obligatoryCount = 0;
  let recommendedCount = 0;
  for (const row of tableData.rows) {
    if (row.fasting && row.fasting.type === "obligatory") obligatoryCount++;
    else if (row.fasting && row.fasting.type === "recommended") recommendedCount++;
  }

  const fastingCount = obligatoryCount > 0 ? obligatoryCount : recommendedCount;
  const fastingSummaryText = formatArCount(fastingCount, {
    one: "يوم صيام واحد",
    two: "يوما صيام",
    few: "أيام صيام",
    many: "يوم صيام",
    other: "يوم صيام"
  });
  const { monthTitleText, wrapAriaLabel, tableAriaLabel } = formatMonthlyTimetableLabels(tableData.monthName, tableData.year);

  let existingSheet = $("#imsakiyahSheet", dlgBody);
  let reattachedSheet = false;
  if (!existingSheet && retainedImsakiyahSheet && typeof dlgBody.replaceChildren === "function") {
    existingSheet = retainedImsakiyahSheet;
    retainedImsakiyahSheet = null;
    reattachedSheet = true;
    preserveFocusAcrossRender(
      dlgBody,
      () => {
        dlgBody.replaceChildren(existingSheet);
        bindMonthlyTimetableHandlers(dlgBody);
      },
      { getFallbackTarget: () => $("#dlgCloseBtn") || $("#modalDialog") }
    );
  }
  const existingTbody = existingSheet ? $("#imsakiyahTable tbody", existingSheet) : null;
  const precomputeAdjacentMonths = () => scheduleMonthlyTimetablePrecompute({
    year,
    month,
    coords: state.coords,
    calcSettings: state.calcSettings,
    timeZone: tz,
    todayHijri,
    delayMs: IMSAKIYAH_PRECOMPUTE_SETTLE_MS
  });

  if (existingSheet && existingTbody) {
    const refs = getImsakiyahSheetRefs(existingSheet);
    if (
      reattachedSheet &&
      retainedImsakiyahRenderKey === renderKey &&
      existingSheet._imsakiyahRenderKey === renderKey &&
      existingTbody.children &&
      existingTbody.children.length === tableData.rows.length &&
      !existingTbody._cancelBatch &&
      !existingTbody._flushMonthlyRows
    ) {
      if (refs.tableWrapEl) refs.tableWrapEl.scrollTop = 0;
      precomputeAdjacentMonths();
      return;
    }
    if (existingTbody.children && existingTbody.children.length > 0 && refs.tableWrapEl) {
      refs.tableWrapEl.scrollTop = 0;
    }
    setTextIfChanged(refs.monthLabelEl, monthTitleText);
    if (refs.legendObligatoryEl && refs.legendRecommendedEl && refs.fastCountEl) {
      setHiddenIfChanged(refs.legendObligatoryEl, obligatoryCount <= 0);
      setHiddenIfChanged(refs.legendRecommendedEl, recommendedCount <= 0);
      setTextIfChanged(refs.printHijriTitleEl, monthTitleText);
      setTextIfChanged(refs.fastCountEl, fastingSummaryText);
    } else if (refs.legendEl) {
      const nextLegendHtml = buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText);
      if (refs.legendEl.innerHTML !== nextLegendHtml) refs.legendEl.innerHTML = nextLegendHtml;
    }
    setHiddenIfChanged(refs.minaNoteEl, month !== 12);
    setAttrIfChanged(refs.tableWrapEl, "aria-label", wrapAriaLabel);
    if (refs.tableEl) {
      setAttrIfChanged(refs.tableEl, "aria-label", tableAriaLabel);
      setAttrIfChanged(refs.tableEl, "data-cols", String(totalCols));
      if (refs.tableEl.getAttribute("data-cols-sig") !== colsSig) {
        refs.tableEl.setAttribute("data-cols-sig", colsSig);
        const colgroup = refs.tableEl.querySelector?.("colgroup");
        if (colgroup) colgroup.innerHTML = buildMonthlyTimetableColgroupInnerHtml(timeCols);
        const thead = refs.tableEl.querySelector?.("thead");
        if (thead) thead.innerHTML = buildMonthlyTimetableHeadRowHtml(timeCols);
        state.activeModal._attachImsakiyahScrollCueObserver?.();
      }
    }
    existingSheet._imsakiyahRenderKey = "";
    retainedImsakiyahRenderKey = "";
    patchMonthlyTimetableRows(existingTbody, tableData.rows, timeCols, {
      onComplete: () => {
        existingSheet._imsakiyahRenderKey = renderKey;
        precomputeAdjacentMonths();
      }
    });
    return;
  }

  const legendItemsHtml = buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText);

  mountMonthlyTimetableSheet(
    dlgBody,
    {
      monthTitleText,
      legendItemsHtml,
      month,
      wrapAriaLabel,
      tableAriaLabel,
      totalCols,
      colsSig,
      timeCols
    },
    () => {
      const sheet = $("#imsakiyahSheet", dlgBody);
      const tbody = (sheet && $("#imsakiyahTable tbody", sheet)) || $("#imsakiyahTable tbody", dlgBody);
      if (tbody) {
        if (sheet) sheet._imsakiyahRenderKey = "";
        patchMonthlyTimetableRows(tbody, tableData.rows, timeCols, {
          onComplete: () => {
            if (sheet) sheet._imsakiyahRenderKey = renderKey;
            precomputeAdjacentMonths();
          }
        });
      } else {
        precomputeAdjacentMonths();
      }
    }
  );
  if (options.announce !== false && (prevState === "loading" || prevState === "missing")) {
    announceStatus(`تم تحميل الإمساكية الشهرية لشهر ${tableData.monthName} ${tableData.year} هـ`);
  }
}

function openMonthlyTimetableModal({ triggerEl = null, year = null, month = null } = {}) {
  const todayHijri = getTodayHijriForDisplay(new Date());
  const modalState = {
    isMonthlyTimetable: true,
    year: Number.isInteger(year) ? year : todayHijri.year,
    month: Number.isInteger(month) ? month : todayHijri.month
  };
  openSharedModal({
    title: "الإمساكية الشهرية",
    rootClass: "modal-root--timetable",
    triggerEl,
    modalOptions: { sheet: true, onClose: () => cleanupMonthlyTimetableModal(modalState) },
    onReady: () => {
      state.activeModal = modalState;
      syncDlgSourceButton(null);
      closeDlgSourcePopover(false);
      renderMonthlyTimetableBody({ deferUncached: true });
    }
  });
}

function openHijriAdjustModal(triggerEl = null) {
  let draftOffset = state.hijriOffset;
  openSharedModal({
    title: "التاريخ الهجري",
    bodyHtml: `
    <div class="hijri-dlg-stack" id="hijriAdjustDialog">
      <div class="hijri-dlg-preview" id="hijriDlgPreview" aria-live="polite">
        <div class="hijri-dlg-preview-head">
          <span>المعاينة الحية للتاريخ الهجري</span>
          <span id="hijriDlgPreviewBadge"></span>
        </div>
        <div class="hijri-dlg-preview-date" id="hijriDlgPreviewDate"></div>
        <div class="hijri-dlg-preview-sub" id="hijriDlgPreviewGreg"></div>
      </div>

      <div class="hijri-custom-box">
        <div class="hijri-custom-head">
          <label for="hijriCustomOffsetInput">تعديل التاريخ بالأيام</label>
        </div>
        <div class="calc-stepper">
          <button type="button" class="calc-step-btn sl" id="hijriCustomDecBtn" aria-label="تأخير يوم واحد">−</button>
          <input type="number" class="calc-input" id="hijriCustomOffsetInput" step="1" inputmode="numeric" value="${draftOffset}" aria-label="تعديل التاريخ بالأيام">
          <button type="button" class="calc-step-btn sl" id="hijriCustomIncBtn" aria-label="تقديم يوم واحد">+</button>
        </div>
      </div>

      <div class="hijri-dlg-actions">
        <button type="button" class="btn outlined sl" id="hijriDlgResetBtn">
          ${ic("refresh", "s18")}
          <span>إعادة ضبط</span>
        </button>
        <button type="button" class="btn sl" id="hijriDlgApplyBtn">
          ${ic("check", "s18")}
          <span>تطبيق الإزاحة</span>
        </button>
      </div>
    </div>
  `,
    triggerEl: triggerEl || $("#hijriOffsetBtn"),
    onReady: () => {
      const dlgEl = $("#hijriAdjustDialog");
      const prevDateEl = $("#hijriDlgPreviewDate");
      const prevGregEl = $("#hijriDlgPreviewGreg");
      const prevBadgeEl = $("#hijriDlgPreviewBadge");
      const decBtn = $("#hijriCustomDecBtn");
      const incBtn = $("#hijriCustomIncBtn");
      const inputEl = $("#hijriCustomOffsetInput");
      const resetBtn = $("#hijriDlgResetBtn");
      const applyBtn = $("#hijriDlgApplyBtn");
      const stepperWrap = decBtn?.parentElement || incBtn?.parentElement || dlgEl;

      const renderPreview = () => {
        const now = new Date();
        const dayCtx = getIslamicDayContext(now);
        const autoDate = dayCtx.autoHijri || computeAutoHijriDate(now);
        const previewDate = addHijriDays(autoDate, draftOffset);
        const gregDate = dayCtx.shiftedGreg;

        if (prevDateEl) prevDateEl.textContent = formatHijriDateAr(previewDate);
        if (prevGregEl) {
          const sunsetNote = dayCtx.isAfterSunset ? " (بعد الغروب)" : "";
          prevGregEl.textContent = `${formatGregorianDateAr(gregDate, { weekday: true, utc: true })}${sunsetNote}`;
        }
        if (prevBadgeEl) {
          if (draftOffset === 0) {
            prevBadgeEl.textContent = "افتراضي";
          } else {
            const sign = draftOffset > 0 ? "+" : "−";
            const daysLabel = formatArCount(Math.abs(draftOffset), AR_DAY_FORMS.oblique);
            prevBadgeEl.textContent = `${sign}${daysLabel}`;
          }
        }
        if (inputEl && document.activeElement !== inputEl) {
          inputEl.value = String(draftOffset);
        }
        syncBoundStepperFocus(stepperWrap, {
          decBtn,
          incBtn,
          decDisabled: draftOffset <= HIJRI_OFFSET_MIN,
          incDisabled: draftOffset >= HIJRI_OFFSET_MAX,
          fallbackEl: inputEl
        });
        if (resetBtn) {
          const resetDisabled = state.hijriOffset === 0 && draftOffset === 0;
          if (resetDisabled) {
            const activeEl = typeof document !== "undefined" ? document.activeElement : null;
            if (activeEl && (activeEl === resetBtn || resetBtn.contains?.(activeEl))) {
              const fallbackTargets = [applyBtn, incBtn, $("#dlgCloseBtn")];
              for (const target of fallbackTargets) {
                if (target && !target.disabled && focusElementSafely(target)) break;
              }
            }
          }
          resetBtn.disabled = resetDisabled;
        }
      };

      const stepOffset = delta => {
        draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, draftOffset + delta));
        if (inputEl) inputEl.value = String(draftOffset);
        renderPreview();
      };

      if (decBtn) decBtn.onclick = () => stepOffset(-1);
      if (incBtn) incBtn.onclick = () => stepOffset(1);
      if (inputEl) {
        inputEl.oninput = () => {
          const raw = inputEl.value.trim();
          if (!/^[+-]?\d+$/.test(raw)) return;
          const parsed = Number.parseInt(raw, 10);
          if (Number.isInteger(parsed)) {
            draftOffset = Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, parsed));
            renderPreview();
          }
        };
        inputEl.onblur = () => {
          inputEl.value = String(draftOffset);
        };
      }
      if (resetBtn) {
        resetBtn.onclick = () => {
          draftOffset = 0;
          const activeEl = document.activeElement;
          if (activeEl && typeof activeEl.blur === "function" && (
            activeEl === inputEl ||
            (dlgEl?.contains?.(activeEl) && /^(INPUT|TEXTAREA|SELECT)$/i.test(activeEl.tagName || ""))
          )) {
            activeEl.blur();
          }
          if (inputEl) inputEl.value = "0";
          setHijriOffset(0);
          renderPreview();
        };
      }
      if (applyBtn) {
        applyBtn.onclick = () => {
          if (draftOffset !== state.hijriOffset) {
            setHijriOffset(draftOffset);
          }
          closeModal();
        };
      }

      renderPreview();
    }
  });
}

Object.assign(lazyHooks, {
  renderMonthlyTimetableBody,
  clearMonthlyTimetableCache
});

export {
  getActiveImsakiyahTimeColumns,
  computeMonthlyTimetable,
  clearMonthlyTimetableCache,
  renderMonthlyTimetableBody,
  openMonthlyTimetableModal,
  openHijriAdjustModal
};
