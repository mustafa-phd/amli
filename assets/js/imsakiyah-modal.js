// Lazy ES module: Monthly Imsakiyah modal & optimized 32-pass timetable computation (extracted from pages/times.js).
import TzDate from "./state.js";
import AstroEngine from "./astro-engine.js";
import { preserveFocusAcrossRender, transitionContainerSafely, getFastingDayInfo, syncBoundStepperFocus, focusElementSafely } from "./state.js";
import {
  $,
  el,
  setTextIfChanged,
  HIJRI_MONTHS,
  DOW_NAMES,
  formatGregorianDateAr,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  AR_DAY_FORMS,
  state,
  hasResolvedLocation,
  ic,
  announceStatus,
  formatArCount,
  normalizeUiDigits,
  coreHooks,
  lazyHooks,
  cancelRaf
} from "./state.js";
import {
  fmtTime,
  escapeHtml,
  monthLen,
  addHijriDays,
  hijriToGregorian,
  computeAutoHijriDate,
  CALC_METHODS,
  getActiveTimeZone,
  showModal,
  openLocationModal,
  resetSharedModalState,
  syncDlgSourceButton,
  closeDlgSourcePopover
} from "./core-app.js";

const tzLabelCache = new Map();
const tzDateLabelCache = new Map();
const MAX_TZ_DATE_LABEL_CACHE = 64;
const tzFmtLongCache = new Map();
const tzFmtOffsetCache = new Map();
const monthlyTimetableCache = new Map();
const MAX_MONTHLY_CACHE_ENTRIES = 12;
let precomputeHandle = null;
let precomputeUsesIdle = false;
let precomputeToken = 0;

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
  return `${String(civil.day).padStart(2, "0")}/${String(civil.month).padStart(2, "0")}`;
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
  if (precomputeHandle == null) return;
  if (precomputeUsesIdle && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(precomputeHandle);
  } else if (typeof clearTimeout === "function") {
    clearTimeout(precomputeHandle);
  }
  precomputeHandle = null;
  precomputeUsesIdle = false;
}

function scheduleMonthlyTimetablePrecompute({
  year,
  month,
  ramadanYear,
  coords = state.coords,
  calcSettings = state.calcSettings,
  timeZone = getActiveTimeZone(),
  todayHijri = getTodayHijriForDisplay(new Date()),
  hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0
}) {
  cancelMonthlyTimetablePrecompute();
  const candidates = [
    shiftHijriMonth(year, month, 1),
    shiftHijriMonth(year, month, -1),
    { year: ramadanYear, month: 9 }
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
      precomputeHandle = requestIdleCallback(runStep, { timeout: 1500 });
    } else if (typeof setTimeout === "function") {
      precomputeUsesIdle = false;
      precomputeHandle = setTimeout(runStep, 120);
      if (precomputeHandle && typeof precomputeHandle.unref === "function") {
        precomputeHandle.unref();
      }
    }
  };
  const runStep = () => {
    precomputeHandle = null;
    precomputeUsesIdle = false;
    if (token !== precomputeToken || !state.activeModal || !state.activeModal.isMonthlyTimetable || !hasResolvedLocation()) {
      return;
    }
    while (idx < targets.length) {
      const target = targets[idx++];
      const key = buildMonthlyCacheKey({
        safeYear: target.year,
        safeMonth: target.month,
        coords,
        calcSettings,
        timeZone,
        todayHijri,
        hijriOffset
      });
      if (monthlyTimetableCache.has(key)) continue;
      computeMonthlyTimetable({
        year: target.year,
        month: target.month,
        coords,
        calcSettings,
        timeZone,
        todayHijri,
        hijriOffset,
        now: new Date()
      });
      break;
    }
    if (idx < targets.length && token === precomputeToken) {
      scheduleNext();
    }
  };
  scheduleNext();
}

function getTodayHijriForDisplay(now = new Date()) {
  if (state.hijri && state.hijri.year && state.hijri.month && state.hijri.day) {
    return { year: state.hijri.year, month: state.hijri.month, day: state.hijri.day };
  }
  const tz = getActiveTimeZone();
  const offset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0;
  return addHijriDays(computeAutoHijriDate(now, null, tz), offset);
}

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

function buildMonthlyCacheKey({ safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, hijriOffset }) {
  const lat = Number(coords && (coords.latitude ?? coords.lat)).toFixed(4);
  const lng = Number(coords && (coords.longitude ?? coords.lng)).toFixed(4);
  const calcSig = JSON.stringify(calcSettings || {});
  const todayKey = todayHijri ? `${todayHijri.year}-${todayHijri.month}-${todayHijri.day}` : "";
  const safeOffset = Number.isInteger(hijriOffset) ? hijriOffset : 0;
  return `${safeYear}|${safeMonth}|${lat},${lng}|${calcSig}|${timeZone || ""}|${todayKey}|${safeOffset}`;
}

function clearMonthlyTimetableCache() {
  cancelMonthlyTimetablePrecompute();
  monthlyTimetableCache.clear();
}

function computeMonthlyTimetable({
  year,
  month,
  coords = state.coords,
  calcSettings = state.calcSettings,
  timeZone = getActiveTimeZone(),
  todayHijri = getTodayHijriForDisplay(new Date()),
  hijriOffset = Number.isInteger(state.hijriOffset) ? state.hijriOffset : 0,
  now = new Date()
} = {}) {
  const safeYear = Math.trunc(Number(year) || todayHijri.year);
  const safeMonth = Math.max(1, Math.min(12, Math.trunc(Number(month) || todayHijri.month)));
  const safeOffset = Number.isInteger(hijriOffset) ? hijriOffset : 0;
  const cacheKey = buildMonthlyCacheKey({ safeYear, safeMonth, coords, calcSettings, timeZone, todayHijri, hijriOffset: safeOffset });
  if (monthlyTimetableCache.has(cacheKey)) {
    return monthlyTimetableCache.get(cacheKey);
  }

  const daysCount = monthLen(safeYear, safeMonth);
  const params = AstroEngine.buildCalcParameters(coords, calcSettings, AstroEngine);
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
  const schedules = AstroEngine.computeMonthSchedules(
    coords,
    dayDates,
    params,
    timeZone ? { timeZone } : undefined
  );

  const monthName = HIJRI_MONTHS[safeMonth - 1] || "";
  const rows = new Array(daysCount);
  for (let i = 0; i < daysCount; i++) {
    const d = i + 1;
    const dayDate = dayDates[i];
    const schedule = schedules[i];
    const pt = schedule.pt;
    const sunnah = schedule.sunnah;
    const imsak = new Date(pt.fajr.getTime() - 10 * 60000);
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
    const imsakText = fmtTime(imsak, timeZone);
    const fajrText = fmtTime(pt.fajr, timeZone);
    const sunriseText = fmtTime(pt.sunrise, timeZone);
    const dhuhrText = fmtTime(pt.dhuhr, timeZone);
    const maghribText = fmtTime(pt.maghrib, timeZone);
    const midnightText = fmtTime(sunnah.middleOfTheNight, timeZone);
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
      dhuhr: pt.dhuhr,
      maghrib: pt.maghrib,
      midnight: sunnah.middleOfTheNight,
      hijriText,
      gregText,
      imsakText,
      fajrText,
      sunriseText,
      dhuhrText,
      maghribText,
      midnightText,
      timeTexts: [fajrText, sunriseText, dhuhrText, maghribText, midnightText, imsakText]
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

function formatTzNamePart(cache, tz, timeZoneName, date = new Date()) {
  try {
    let fmt = cache.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("ar", { timeZone: tz, timeZoneName, numberingSystem: "latn" });
      cache.set(tz, fmt);
    }
    const safeDate = TzDate.isValidDateObj(date) ? date : new Date();
    const parts = fmt.formatToParts(safeDate);
    return normalizeUiDigits(parts.find(p => p.type === "timeZoneName")?.value?.trim() || "");
  } catch {
    return "";
  }
}

function formatImsakiyahTimezoneAr(tz, dateOrDates = null) {
  if (!tz) return "التوقيت المحلي";
  const rawDates = Array.isArray(dateOrDates) ? dateOrDates : [dateOrDates];
  const dates = rawDates.map(d => (TzDate.isValidDateObj(d) ? d : new Date()));
  if (!dates.length) dates.push(new Date());
  const labels = [];
  for (const dt of dates) {
    const isoDay = dt.toISOString().slice(0, 10);
    const dateCacheKey = `${tz}|${isoDay}`;
    let label = tzDateLabelCache.get(dateCacheKey);
    if (!label) {
      const offPart = formatTzNamePart(tzFmtOffsetCache, tz, "shortOffset", dt);
      const cacheKey = `${tz}|${offPart || isoDay}`;
      label = tzLabelCache.get(cacheKey);
      if (!label) {
        const longPart = formatTzNamePart(tzFmtLongCache, tz, "long", dt);
        label = "التوقيت المحلي";
        if (longPart && /[\u0600-\u06FF]/.test(longPart) && !/[A-Za-z]+\/[A-Za-z_]+/.test(longPart)) {
          label = longPart;
        } else if (offPart) {
          label = offPart;
        }
        tzLabelCache.set(cacheKey, label);
      }
      if (tzDateLabelCache.size >= MAX_TZ_DATE_LABEL_CACHE) {
        const oldestKey = tzDateLabelCache.keys().next().value;
        if (oldestKey !== undefined) tzDateLabelCache.delete(oldestKey);
      }
      tzDateLabelCache.set(dateCacheKey, label);
    }
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels.length ? labels.join(" / ") : "التوقيت المحلي";
}

let imsakiyahCueIconTpl = null;

function buildMonthlyTimetableDayCellParts(row) {
  const hasOccasionBadge = Boolean(row.fasting && row.fasting.type === "recommended" && row.fasting.occasion);
  const dowShort = DOW_NAMES[row.civil.dow] || "";
  const dayLabel = dowShort || String(row.hijriDay);
  const isWeeklyOnlyFast = Boolean(row.fasting && row.fasting.type === "recommended" && !row.fasting.occasion);
  const occasionText = hasOccasionBadge ? row.fasting.occasion : "";
  return { hasOccasionBadge, dayLabel, isWeeklyOnlyFast, occasionText };
}

function getMonthlyRowDateTexts(row) {
  const monthName = row.hijriDate ? (HIJRI_MONTHS[row.hijriDate.month - 1] || "") : "";
  const hijriText = row.hijriText ?? (monthName ? `${row.hijriDay} ${monthName}` : String(row.hijriDay));
  const gregText = row.gregText ?? formatGregorianNumeric(row.civil);
  return { hijriText, gregText };
}

function getMonthlyRowTimeTexts(row) {
  return row.timeTexts || [
    row.fajrText ?? fmtTime(row.fajr),
    row.sunriseText ?? fmtTime(row.sunrise),
    row.dhuhrText ?? fmtTime(row.dhuhr),
    row.maghribText ?? fmtTime(row.maghrib),
    row.midnightText ?? fmtTime(row.midnight),
    row.imsakText ?? fmtTime(row.imsak)
  ];
}

function buildMonthlyTimetableRowEl(row) {
  const dayParts = buildMonthlyTimetableDayCellParts(row);
  const dayLabelText = document.createTextNode(dayParts.dayLabel);
  const dayLabelEl = el("span", {}, dayLabelText);
  let cueEl = null;
  let srFastEl = null;
  let todayBadgeEl = null;
  let fastMetaEl = null;
  let fastBadgeEl = null;
  let fastBadgeText = null;

  const dayMainEl = el("div", { class: "imsakiyah-day-main" }, dayLabelEl);
  if (dayParts.isWeeklyOnlyFast) {
    if (!imsakiyahCueIconTpl) {
      const tpl = document.createElement("template");
      tpl.innerHTML = ic("dark_mode", "s14").trim();
      imsakiyahCueIconTpl = tpl.content.firstElementChild;
    }
    cueEl = el("span", { class: "imsakiyah-fast-cue", "aria-hidden": "true" }, imsakiyahCueIconTpl.cloneNode(true));
    srFastEl = el("span", { class: "sr-only" }, "يوم صيام");
    dayMainEl.appendChild(cueEl);
    dayMainEl.appendChild(srFastEl);
  }
  if (row.isToday) {
    todayBadgeEl = el("span", { class: "imsakiyah-today-badge" }, "اليوم");
    dayMainEl.appendChild(todayBadgeEl);
  }

  const dayCell = el("td", { class: "imsakiyah-day-cell", role: "cell" }, dayMainEl);
  if (dayParts.hasOccasionBadge) {
    fastBadgeText = document.createTextNode(dayParts.occasionText);
    fastBadgeEl = el("span", {
      class: "imsakiyah-fast-badge is-recommended",
      title: dayParts.occasionText || undefined
    }, fastBadgeText);
    fastMetaEl = el("div", { class: "imsakiyah-fast-meta" }, fastBadgeEl);
    dayCell.appendChild(fastMetaEl);
  }

  const dateTexts = getMonthlyRowDateTexts(row);
  const hijriDateText = document.createTextNode(dateTexts.hijriText);
  const gregDateText = document.createTextNode(dateTexts.gregText);
  const hijriDateEl = el("div", { class: "imsakiyah-date-hijri" }, hijriDateText);
  const gregDateEl = el("div", { class: "imsakiyah-date-greg" }, gregDateText);
  const dateCell = el("td", { class: "imsakiyah-date-cell", role: "cell" }, hijriDateEl, gregDateEl);

  const timeVals = getMonthlyRowTimeTexts(row);
  const timeCells = timeVals.map(v => el("td", { class: "imsakiyah-time-cell", role: "cell" }, v));
  const timeCellTexts = timeCells.map(td => (td.firstChild && "nodeValue" in td.firstChild ? td.firstChild : null));
  const tr = el("tr", {
    role: "row",
    class: [row.isToday && "is-today", row.fasting && `is-fasting-${row.fasting.type}`],
    "aria-current": row.isToday ? "date" : undefined,
    "data-fasting": row.fasting ? row.fasting.type : undefined
  },
    dayCell,
    dateCell,
    ...timeCells
  );
  tr._imsakiyahSlots = {
    dayCell,
    dayMainEl,
    dayLabelEl,
    dayLabelText,
    cueEl,
    srFastEl,
    todayBadgeEl,
    fastMetaEl,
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

function serializeMonthlyRowFallbackHtml(row) {
  const cls = [row.isToday && "is-today", row.fasting && `is-fasting-${row.fasting.type}`].filter(Boolean).join(" ");
  const p = buildMonthlyTimetableDayCellParts(row);
  const cue = p.isWeeklyOnlyFast ? `<span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span class="sr-only">يوم صيام</span>` : "";
  const today = row.isToday ? '<span class="imsakiyah-today-badge">اليوم</span>' : "";
  const fast = p.hasOccasionBadge ? `<div class="imsakiyah-fast-meta"><span class="imsakiyah-fast-badge is-recommended" title="${escapeHtml(p.occasionText)}">${escapeHtml(p.occasionText)}</span></div>` : "";
  const dateTexts = getMonthlyRowDateTexts(row);
  const timeVals = getMonthlyRowTimeTexts(row);
  return `<tr role="row"${cls ? ` class="${cls}"` : ""}${row.isToday ? ' aria-current="date"' : ""}${row.fasting ? ` data-fasting="${row.fasting.type}"` : ""}><td class="imsakiyah-day-cell" role="cell"><div class="imsakiyah-day-main"><span>${escapeHtml(p.dayLabel)}</span>${cue}${today}</div>${fast}</td><td class="imsakiyah-date-cell" role="cell"><div class="imsakiyah-date-hijri">${escapeHtml(dateTexts.hijriText)}</div><div class="imsakiyah-date-greg">${escapeHtml(dateTexts.gregText)}</div></td>${timeVals.map(v => `<td class="imsakiyah-time-cell" role="cell">${escapeHtml(v)}</td>`).join("")}</tr>`;
}

const IMSAKIYAH_INITIAL_ROWS = 10;
const IMSAKIYAH_CHUNK_SIZE = 8;

function cancelImsakiyahRowRender(modalState = state.activeModal) {
  if (!modalState) return;
  modalState._imsakiyahRenderToken = (modalState._imsakiyahRenderToken || 0) + 1;
  if (modalState._imsakiyahRowsRafId != null) {
    cancelRaf(modalState._imsakiyahRowsRafId);
    modalState._imsakiyahRowsRafId = null;
  }
  modalState._flushImsakiyahRows = null;
}

function flushPendingImsakiyahRows(modalState = state.activeModal) {
  const flush = modalState && typeof modalState._flushImsakiyahRows === "function"
    ? modalState._flushImsakiyahRows
    : null;
  if (flush) flush();
}

function cleanupMonthlyTimetableModal(modalState = state.activeModal) {
  cancelImsakiyahRowRender(modalState);
  cancelMonthlyTimetablePrecompute();
  if (modalState?._imsakiyahBeforePrintHandler && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    window.removeEventListener("beforeprint", modalState._imsakiyahBeforePrintHandler);
    modalState._imsakiyahBeforePrintHandler = null;
  }
}

function scheduleImsakiyahRowChunks(tbody, totalRows, { renderRange, onFinish = null, modal = state.activeModal } = {}) {
  if (typeof requestAnimationFrame !== "function" || totalRows <= IMSAKIYAH_INITIAL_ROWS || !modal) {
    renderRange(0, totalRows);
    if (typeof onFinish === "function") onFinish();
    return;
  }
  renderRange(0, IMSAKIYAH_INITIAL_ROWS);
  let nextIdx = IMSAKIYAH_INITIAL_ROWS;
  const token = (modal._imsakiyahRenderToken = (modal._imsakiyahRenderToken || 0) + 1);
  const finish = () => {
    modal._imsakiyahRowsRafId = null;
    if (modal._flushImsakiyahRows === flushNow) modal._flushImsakiyahRows = null;
    if (typeof onFinish === "function") onFinish();
  };
  const flushNow = () => {
    if (modal._imsakiyahRenderToken !== token) return;
    if (modal._imsakiyahRowsRafId != null) {
      cancelRaf(modal._imsakiyahRowsRafId);
      modal._imsakiyahRowsRafId = null;
    }
    if (nextIdx < totalRows && tbody.isConnected !== false) {
      renderRange(nextIdx, totalRows);
      nextIdx = totalRows;
    }
    finish();
  };
  modal._flushImsakiyahRows = flushNow;
  const step = () => {
    modal._imsakiyahRowsRafId = null;
    if (state.activeModal !== modal || modal._imsakiyahRenderToken !== token || tbody.isConnected === false) {
      if (modal._flushImsakiyahRows === flushNow) modal._flushImsakiyahRows = null;
      return;
    }
    const end = Math.min(nextIdx + IMSAKIYAH_CHUNK_SIZE, totalRows);
    renderRange(nextIdx, end);
    nextIdx = end;
    if (nextIdx < totalRows) {
      modal._imsakiyahRowsRafId = requestAnimationFrame(step);
    } else {
      finish();
    }
  };
  modal._imsakiyahRowsRafId = requestAnimationFrame(step);
}

function appendMonthlyTimetableRows(tbody, rows, { onComplete = null } = {}) {
  const modal = state.activeModal;
  cancelImsakiyahRowRender(modal);
  if (typeof tbody.appendChild !== "function" || typeof document === "undefined" || typeof document.createElement !== "function") {
    tbody.innerHTML = rows.map(serializeMonthlyRowFallbackHtml).join("");
    if (typeof onComplete === "function") onComplete();
    return;
  }
  tbody.textContent = "";
  scheduleImsakiyahRowChunks(tbody, rows.length, {
    modal,
    renderRange: (start, end) => {
      const frag = document.createDocumentFragment();
      for (let i = start; i < end; i++) frag.appendChild(buildMonthlyTimetableRowEl(rows[i]));
      tbody.appendChild(frag);
    },
    onFinish: onComplete
  });
}

function patchSingleMonthlyTimetableRow(existingTbody, existingRows, row, i) {
  const tr = existingRows[i];
  if (!tr || !tr._imsakiyahSlots) {
    existingTbody.appendChild(buildMonthlyTimetableRowEl(row));
    return;
  }

  const nextClass = `${row.isToday ? "is-today" : ""}${row.isToday && row.fasting ? " " : ""}${row.fasting ? `is-fasting-${row.fasting.type}` : ""}`;
  if (tr.className !== nextClass) tr.className = nextClass;

  if (row.isToday) {
    if (tr.getAttribute("aria-current") !== "date") tr.setAttribute("aria-current", "date");
  } else if (tr.hasAttribute("aria-current")) {
    tr.removeAttribute("aria-current");
  }

  if (row.fasting) {
    if (tr.getAttribute("data-fasting") !== row.fasting.type) tr.setAttribute("data-fasting", row.fasting.type);
  } else if (tr.hasAttribute("data-fasting")) {
    tr.removeAttribute("data-fasting");
  }

  const slots = tr._imsakiyahSlots;
  const dayParts = buildMonthlyTimetableDayCellParts(row);
  if (slots.dayLabelText.nodeValue !== dayParts.dayLabel) {
    slots.dayLabelText.nodeValue = dayParts.dayLabel;
  }

  if (dayParts.isWeeklyOnlyFast) {
    if (!slots.cueEl) {
      if (!imsakiyahCueIconTpl) {
        const tpl = document.createElement("template");
        tpl.innerHTML = ic("dark_mode", "s14").trim();
        imsakiyahCueIconTpl = tpl.content.firstElementChild;
      }
      slots.cueEl = el("span", { class: "imsakiyah-fast-cue", "aria-hidden": "true" }, imsakiyahCueIconTpl.cloneNode(true));
      slots.srFastEl = el("span", { class: "sr-only" }, "يوم صيام");
      if (slots.todayBadgeEl) {
        slots.dayMainEl.insertBefore(slots.cueEl, slots.todayBadgeEl);
        slots.dayMainEl.insertBefore(slots.srFastEl, slots.todayBadgeEl);
      } else {
        slots.dayMainEl.appendChild(slots.cueEl);
        slots.dayMainEl.appendChild(slots.srFastEl);
      }
    }
  } else if (slots.cueEl) {
    slots.cueEl.remove();
    slots.srFastEl.remove();
    slots.cueEl = null;
    slots.srFastEl = null;
  }

  if (row.isToday) {
    if (!slots.todayBadgeEl) {
      slots.todayBadgeEl = el("span", { class: "imsakiyah-today-badge" }, "اليوم");
      slots.dayMainEl.appendChild(slots.todayBadgeEl);
    }
  } else if (slots.todayBadgeEl) {
    slots.todayBadgeEl.remove();
    slots.todayBadgeEl = null;
  }

  if (dayParts.hasOccasionBadge) {
    if (!slots.fastMetaEl) {
      slots.fastBadgeText = document.createTextNode(dayParts.occasionText);
      slots.fastBadgeEl = el("span", {
        class: "imsakiyah-fast-badge is-recommended",
        title: dayParts.occasionText || undefined
      }, slots.fastBadgeText);
      slots.fastMetaEl = el("div", { class: "imsakiyah-fast-meta" }, slots.fastBadgeEl);
      slots.dayCell.appendChild(slots.fastMetaEl);
    } else {
      if (slots.fastBadgeText.nodeValue !== dayParts.occasionText) {
        slots.fastBadgeText.nodeValue = dayParts.occasionText;
      }
      if (slots.fastBadgeEl.title !== dayParts.occasionText) slots.fastBadgeEl.title = dayParts.occasionText;
    }
  } else if (slots.fastMetaEl) {
    slots.fastMetaEl.remove();
    slots.fastMetaEl = null;
    slots.fastBadgeEl = null;
    slots.fastBadgeText = null;
  }

  const dateTexts = getMonthlyRowDateTexts(row);
  if (slots.hijriDateText) {
    if (slots.hijriDateText.nodeValue !== dateTexts.hijriText) slots.hijriDateText.nodeValue = dateTexts.hijriText;
  } else if (slots.hijriDateEl) {
    setTextIfChanged(slots.hijriDateEl, dateTexts.hijriText);
  }
  if (slots.gregDateText) {
    if (slots.gregDateText.nodeValue !== dateTexts.gregText) slots.gregDateText.nodeValue = dateTexts.gregText;
  } else if (slots.gregDateEl) {
    setTextIfChanged(slots.gregDateEl, dateTexts.gregText);
  }

  const timeVals = getMonthlyRowTimeTexts(row);
  for (let c = 0; c < timeVals.length; c++) {
    const txt = slots.timeCellTexts?.[c];
    if (txt) {
      if (txt.nodeValue !== timeVals[c]) txt.nodeValue = timeVals[c];
    } else {
      setTextIfChanged(slots.timeCells[c], timeVals[c]);
    }
  }
}

function patchMonthlyTimetableRows(existingTbody, rows, { onComplete = null } = {}) {
  const existingRows = existingTbody?.children;
  const canPatchInPlace = Boolean(
    existingRows &&
    existingRows.length > 0 &&
    existingRows[0]?._imsakiyahSlots
  );
  if (!canPatchInPlace) {
    appendMonthlyTimetableRows(existingTbody, rows, { onComplete });
    return;
  }
  const modal = state.activeModal;
  cancelImsakiyahRowRender(modal);

  const trimExcess = () => {
    while (existingTbody.children.length > rows.length) {
      existingTbody.lastElementChild.remove();
    }
  };
  scheduleImsakiyahRowChunks(existingTbody, rows.length, {
    modal,
    renderRange: (start, end) => {
      for (let i = start; i < end; i++) {
        patchSingleMonthlyTimetableRow(existingTbody, existingRows, rows[i], i);
      }
    },
    onFinish: () => {
      trimExcess();
      if (typeof onComplete === "function") onComplete();
    }
  });
}

function buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText = "") {
  return `
        <span class="imsakiyah-legend-item" id="imsakiyahLegendObligatory"${obligatoryCount > 0 ? "" : " hidden"}><span class="imsakiyah-legend-swatch is-obligatory" aria-hidden="true"></span><span>أيام رمضان</span></span>
        <span class="imsakiyah-legend-item" id="imsakiyahLegendRecommended"${recommendedCount > 0 ? "" : " hidden"}><span class="imsakiyah-legend-swatch is-recommended" aria-hidden="true"></span><span class="imsakiyah-fast-cue" aria-hidden="true">${ic("dark_mode", "s14")}</span><span>أيام الصيام</span></span>
        <span class="imsakiyah-print-hijri-title" id="imsakiyahPrintHijriTitle">${escapeHtml(monthTitleText)}</span>
        <span class="imsakiyah-legend-count" id="imsakiyahFastCount">${escapeHtml(fastingSummaryText)}</span>
      `;
}

function bindMonthlyTimetableHandlers(dlgBody) {
  const prevBtn = $("#imsakiyahPrevMonthBtn", dlgBody);
  const nextBtn = $("#imsakiyahNextMonthBtn", dlgBody);
  const ramadanBtn = $("#imsakiyahRamadanBtn", dlgBody);
  const printBtn = $("#imsakiyahPrintBtn", dlgBody);
  const scrollShell = $("#imsakiyahScrollShell", dlgBody);
  const tableWrap = $("#imsakiyahTableWrap", dlgBody);
  const tableHead = $("#imsakiyahTable thead", dlgBody);
  const scrollHint = $("#imsakiyahScrollHint", dlgBody);

  let wrapInlineW = -1;
  let headInlineW = -1;
  const syncImsakiyahScrollCue = () => {
    if (state.activeModal) state.activeModal._imsakiyahRafId = null;
    if (!scrollShell || !tableWrap) return;
    // Use ResizeObserver inline widths when available to avoid forced scrollWidth grid layout
    const hasObserverWidths = wrapInlineW > 0 && headInlineW > 0;
    const overflowPx = hasObserverWidths
      ? Math.max(0, headInlineW - wrapInlineW)
      : Math.max(0, (tableWrap.scrollWidth || 0) - (tableWrap.clientWidth || 0));
    const scrollL = overflowPx > 2 ? Math.abs(tableWrap.scrollLeft || 0) : 0;
    const hasMoreEnd = overflowPx > 2 && (scrollL < overflowPx - 2);
    const nextOverflowAttr = String(hasMoreEnd);
    if (scrollShell.dataset.overflowEnd !== nextOverflowAttr) {
      scrollShell.dataset.overflowEnd = nextOverflowAttr;
    }
    if (scrollHint && scrollHint.hidden !== !hasMoreEnd) {
      scrollHint.hidden = !hasMoreEnd;
    }
  };
  const scheduleImsakiyahScrollCue = () => {
    if (typeof requestAnimationFrame !== "function") {
      syncImsakiyahScrollCue();
      return;
    }
    if (state.activeModal && state.activeModal._imsakiyahRafId != null) return;
    const rafId = requestAnimationFrame(syncImsakiyahScrollCue);
    if (state.activeModal) state.activeModal._imsakiyahRafId = rafId;
  };
  if (state.activeModal) {
    state.activeModal._scheduleImsakiyahScrollCue = scheduleImsakiyahScrollCue;
  }
  if (tableWrap && typeof tableWrap.addEventListener === "function") {
    tableWrap.addEventListener("scroll", scheduleImsakiyahScrollCue, { passive: true });
  }
  if (typeof ResizeObserver === "function" && tableWrap) {
    const readEntryInlineSize = entry => {
      if (!entry) return -1;
      const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
      if (box && Number.isFinite(box.inlineSize)) return Math.round(box.inlineSize);
      if (entry.contentRect && Number.isFinite(entry.contentRect.width)) return Math.round(entry.contentRect.width);
      return -1;
    };
    const ro = new ResizeObserver(entries => {
      let changed = false;
      for (const entry of entries || []) {
        const inlineW = readEntryInlineSize(entry);
        if (inlineW < 0) continue;
        if (tableHead && entry.target === tableHead) {
          if (inlineW !== headInlineW) {
            headInlineW = inlineW;
            changed = true;
          }
        } else if (inlineW !== wrapInlineW) {
          wrapInlineW = inlineW;
          changed = true;
        }
      }
      if (!changed) return;
      if (tableHead && (wrapInlineW <= 0 || headInlineW <= 0)) return;
      scheduleImsakiyahScrollCue();
    });
    ro.observe(tableWrap);
    if (tableHead) ro.observe(tableHead);
    state.activeModal._imsakiyahRo = ro;
  } else {
    scheduleImsakiyahScrollCue();
  }

  const shiftMonth = delta => {
    const next = shiftHijriMonth(state.activeModal.year, state.activeModal.month, delta);
    state.activeModal.year = next.year;
    state.activeModal.month = next.month;
    renderMonthlyTimetableBody();
    announceStatus(`عرض إمساكية ${HIJRI_MONTHS[next.month - 1]} ${next.year} هـ`);
  };

  if (prevBtn) prevBtn.onclick = () => shiftMonth(-1);
  if (nextBtn) nextBtn.onclick = () => shiftMonth(1);
  if (ramadanBtn) {
    ramadanBtn.onclick = () => {
      const targetRamadanYear = getRamadanTargetYear(getTodayHijriForDisplay(new Date()));
      state.activeModal.year = targetRamadanYear;
      state.activeModal.month = 9;
      renderMonthlyTimetableBody();
      announceStatus(`عرض إمساكية رمضان ${targetRamadanYear} هـ`);
    };
  }
  if (printBtn) {
    printBtn.onclick = () => {
      flushPendingImsakiyahRows();
      if (typeof window !== "undefined" && typeof window.print === "function") {
        window.print();
      }
    };
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function" && state.activeModal) {
    if (state.activeModal._imsakiyahBeforePrintHandler && typeof window.removeEventListener === "function") {
      window.removeEventListener("beforeprint", state.activeModal._imsakiyahBeforePrintHandler);
    }
    const onBeforePrint = () => flushPendingImsakiyahRows();
    window.addEventListener("beforeprint", onBeforePrint);
    state.activeModal._imsakiyahBeforePrintHandler = onBeforePrint;
  }
}

function buildMonthlyTimetableMetaHtml(cityName, methodLabel, displayTzLabel) {
  return `
        <span class="imsakiyah-meta-item">المدينة: <strong id="imsakiyahMetaCity">${escapeHtml(cityName)}</strong></span>
        <span class="imsakiyah-meta-item">طريقة الحساب: <strong id="imsakiyahMetaMethod">${escapeHtml(methodLabel)}</strong></span>
        <span class="imsakiyah-meta-item">المنطقة الزمنية: <strong id="imsakiyahMetaTz">${escapeHtml(displayTzLabel)}</strong></span>
      `;
}

function getImsakiyahSheetRefs(sheet) {
  if (sheet._imsakiyahSheetRefs) return sheet._imsakiyahSheetRefs;
  const metaEl = $("#imsakiyahMeta", sheet);
  const legendEl = $("#imsakiyahFastLegend", sheet);
  const ramadanBtnEl = $("#imsakiyahRamadanBtn", sheet);
  const refs = {
    metaEl,
    metaCityEl: metaEl ? $("#imsakiyahMetaCity", metaEl) : null,
    metaMethodEl: metaEl ? $("#imsakiyahMetaMethod", metaEl) : null,
    metaTzEl: metaEl ? $("#imsakiyahMetaTz", metaEl) : null,
    monthLabelEl: $("#imsakiyahMonthLabel", sheet),
    ramadanBtnEl,
    ramadanLabelEl: ramadanBtnEl ? $("span", ramadanBtnEl) : null,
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

function renderMonthlyTimetableBody(options = {}) {
  if (!state.activeModal || !state.activeModal.isMonthlyTimetable) return;
  const dlgBody = $("#dlgBody");
  if (!dlgBody) return;

  const prevState = state.activeModal._lastBodyState || "";

  if (!hasResolvedLocation()) {
    cancelMonthlyTimetablePrecompute();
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
          dlgBody.innerHTML = `<div class="worship-location-empty"><div class="wle-icon" aria-hidden="true">${ic("location_on", "s24")}</div><h3 class="wle-title">لم يُحدّد الموقع الجغرافي بعد</h3><p class="wle-desc">اختر مدينتك أولاً لعرض الإمساكية الشهرية وأوقات الصلاة بدقة.</p><div class="wle-actions"><button type="button" class="btn tonal sl" id="imsakiyahPickLocBtn">${ic("location_on", "s18")}<span>اختيار المدينة</span></button></div></div>`;
          const btn = $("#imsakiyahPickLocBtn", dlgBody);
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
  const displayTz = tz || (typeof Intl !== "undefined" ? (Intl.DateTimeFormat().resolvedOptions().timeZone || "") : "");
  const cityBase = (state.location && (state.location.cityAr || state.location.label || state.location.name)) || "موقع محفوظ";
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
  let displayTzLabel = tableData._displayTzKey === displayTz ? tableData._displayTzLabel : "";
  if (!displayTzLabel) {
    const displayTzDates = tableData.rows.length
      ? [tableData.rows[0].gregDate, tableData.rows[tableData.rows.length - 1].gregDate]
      : now;
    displayTzLabel = formatImsakiyahTimezoneAr(displayTz, displayTzDates);
    tableData._displayTzKey = displayTz;
    tableData._displayTzLabel = displayTzLabel;
  }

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
  const monthTitleText = `${tableData.monthName} ${tableData.year} هـ`;
  const wrapAriaLabel = `جدول الإمساكية لشهر ${tableData.monthName} ${tableData.year} هـ`;
  const tableAriaLabel = `جدول أوقات الصلاة لشهر ${tableData.monthName} ${tableData.year} هـ`;
  const ramadanBtnText = `إمساكية رمضان ${ramadanYear}\u00A0هـ`;

  const existingSheet = $("#imsakiyahSheet", dlgBody);
  const existingTbody = existingSheet ? $("#imsakiyahTable tbody", existingSheet) : null;
  const precomputeAdjacentMonths = () => scheduleMonthlyTimetablePrecompute({
    year,
    month,
    ramadanYear,
    coords: state.coords,
    calcSettings: state.calcSettings,
    timeZone: tz,
    todayHijri
  });

  if (existingSheet && existingTbody) {
    const refs = getImsakiyahSheetRefs(existingSheet);
    if (refs.metaCityEl && refs.metaMethodEl && refs.metaTzEl) {
      setTextIfChanged(refs.metaCityEl, cityName);
      setTextIfChanged(refs.metaMethodEl, methodLabel);
      setTextIfChanged(refs.metaTzEl, displayTzLabel);
    } else if (refs.metaEl) {
      const metaHtml = buildMonthlyTimetableMetaHtml(cityName, methodLabel, displayTzLabel);
      if (refs.metaEl.innerHTML !== metaHtml) refs.metaEl.innerHTML = metaHtml;
    }
    setTextIfChanged(refs.monthLabelEl, monthTitleText);
    if (refs.ramadanBtnEl) {
      const nextPressed = String(isRamadanView);
      if (refs.ramadanBtnEl.getAttribute("aria-pressed") !== nextPressed) {
        refs.ramadanBtnEl.setAttribute("aria-pressed", nextPressed);
      }
      setTextIfChanged(refs.ramadanLabelEl, ramadanBtnText);
    }
    if (refs.legendObligatoryEl && refs.legendRecommendedEl && refs.fastCountEl) {
      const hideObligatory = obligatoryCount <= 0;
      const hideRecommended = recommendedCount <= 0;
      if (refs.legendObligatoryEl.hidden !== hideObligatory) refs.legendObligatoryEl.hidden = hideObligatory;
      if (refs.legendRecommendedEl.hidden !== hideRecommended) refs.legendRecommendedEl.hidden = hideRecommended;
      setTextIfChanged(refs.printHijriTitleEl, monthTitleText);
      setTextIfChanged(refs.fastCountEl, fastingSummaryText);
    } else if (refs.legendEl) {
      const nextLegendHtml = buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText);
      if (refs.legendEl.innerHTML !== nextLegendHtml) refs.legendEl.innerHTML = nextLegendHtml;
    }
    if (refs.minaNoteEl) {
      const hideMina = month !== 12;
      if (refs.minaNoteEl.hidden !== hideMina) refs.minaNoteEl.hidden = hideMina;
    }
    if (refs.tableWrapEl && refs.tableWrapEl.getAttribute("aria-label") !== wrapAriaLabel) {
      refs.tableWrapEl.setAttribute("aria-label", wrapAriaLabel);
    }
    if (refs.tableEl && refs.tableEl.getAttribute("aria-label") !== tableAriaLabel) {
      refs.tableEl.setAttribute("aria-label", tableAriaLabel);
    }
    patchMonthlyTimetableRows(existingTbody, tableData.rows, { onComplete: precomputeAdjacentMonths });
    if (!state.activeModal._imsakiyahRo) {
      state.activeModal._scheduleImsakiyahScrollCue?.();
    }
    return;
  }

  const metaHtml = buildMonthlyTimetableMetaHtml(cityName, methodLabel, displayTzLabel);
  const legendItemsHtml = buildMonthlyTimetableLegendHtml(obligatoryCount, recommendedCount, fastingSummaryText, monthTitleText);

  if (state.activeModal._imsakiyahRo) {
    try { state.activeModal._imsakiyahRo.disconnect(); } catch {}
    state.activeModal._imsakiyahRo = null;
  }
  cancelRaf(state.activeModal._imsakiyahRafId);
  state.activeModal._imsakiyahRafId = null;

  preserveFocusAcrossRender(
    dlgBody,
    () => {
      dlgBody.innerHTML = `
    <div class="imsakiyah-sheet" id="imsakiyahSheet">
      <div class="imsakiyah-meta" id="imsakiyahMeta">${metaHtml}</div>
      <div class="imsakiyah-nav" role="group" aria-label="التنقل بين الأشهر الهجرية">
        <button type="button" class="times-date-step-btn sl" id="imsakiyahPrevMonthBtn" aria-label="الشهر الهجري السابق" title="الشهر السابق">
          ${ic("chevron_right", "s20")}
        </button>
        <h4 class="imsakiyah-month-title" id="imsakiyahMonthLabel" aria-live="polite">${escapeHtml(monthTitleText)}</h4>
        <button type="button" class="times-date-step-btn sl" id="imsakiyahNextMonthBtn" aria-label="الشهر الهجري التالي" title="الشهر التالي">
          ${ic("chevron_left", "s20")}
        </button>
      </div>
      <div class="imsakiyah-actions">
        <button type="button" class="btn tonal sl imsakiyah-action-btn" id="imsakiyahRamadanBtn" aria-pressed="${String(isRamadanView)}">
          ${ic("nights_stay", "s18")}
          <span>${ramadanBtnText}</span>
        </button>
        <button type="button" class="btn outlined sl imsakiyah-action-btn" id="imsakiyahPrintBtn">
          ${ic("print", "s18")}
          <span>طباعة الإمساكية</span>
        </button>
      </div>
      <div class="imsakiyah-fast-legend" id="imsakiyahFastLegend" role="note" aria-label="دليل أيام الصيام">${legendItemsHtml}</div>
      <p class="imsakiyah-mina-note" id="imsakiyahMinaNote" role="note"${month === 12 ? "" : " hidden"}>${ic("info", "s14")}<span>تنبيه: يُمنع صيام أيام التشريق (11–13 ذو الحجة) لمن كان في منى فقط، ولا يشمل المنع من كان في غير منى.</span></p>
      <div class="imsakiyah-scroll-shell" id="imsakiyahScrollShell" data-overflow-end="false">
        <div class="imsakiyah-table-wrap" tabindex="0" role="region" aria-label="${escapeHtml(wrapAriaLabel)}" id="imsakiyahTableWrap">
          <table class="imsakiyah-table" id="imsakiyahTable" role="table" aria-label="${escapeHtml(tableAriaLabel)}">
            <colgroup>
              <col class="imsakiyah-col-day">
              <col class="imsakiyah-col-date">
              <col class="imsakiyah-col-time">
              <col class="imsakiyah-col-time">
              <col class="imsakiyah-col-time">
              <col class="imsakiyah-col-time">
              <col class="imsakiyah-col-midnight">
              <col class="imsakiyah-col-time">
            </colgroup>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader"><span class="imsakiyah-th-screen">اليوم</span><span class="imsakiyah-th-print" aria-hidden="true">يوم الأسبوع</span></th>
                <th scope="col" role="columnheader">التاريخ</th>
                <th scope="col" role="columnheader">الفجر</th>
                <th scope="col" role="columnheader">الشروق</th>
                <th scope="col" role="columnheader">الظهر</th>
                <th scope="col" role="columnheader">المغرب</th>
                <th scope="col" role="columnheader">منتصف الليل</th>
                <th scope="col" role="columnheader">الإمساك</th>
              </tr>
            </thead>
            <tbody role="rowgroup"></tbody>
          </table>
        </div>
        <div class="imsakiyah-scroll-hint" id="imsakiyahScrollHint" aria-hidden="true" hidden>مرّر أفقياً لباقي الأوقات</div>
      </div>
    </div>
  `;
      const tbody = $("#imsakiyahTable tbody", dlgBody);
      if (tbody) appendMonthlyTimetableRows(tbody, tableData.rows, { onComplete: precomputeAdjacentMonths });
      else precomputeAdjacentMonths();
      bindMonthlyTimetableHandlers(dlgBody);
    },
    { getFallbackTarget: () => $("#dlgCloseBtn") || $("#modalDialog") }
  );
  if (options.announce !== false && (prevState === "loading" || prevState === "missing")) {
    announceStatus(`تم تحميل الإمساكية الشهرية لشهر ${tableData.monthName} ${tableData.year} هـ`);
  }
}

function openMonthlyTimetableModal({ triggerEl = null, year = null, month = null } = {}) {
  resetSharedModalState();
  const todayHijri = getTodayHijriForDisplay(new Date());
  const targetYear = Number.isInteger(year) ? year : todayHijri.year;
  const targetMonth = Number.isInteger(month) ? month : todayHijri.month;

  const modalState = {
    isMonthlyTimetable: true,
    year: targetYear,
    month: targetMonth
  };
  state.activeModal = modalState;
  syncDlgSourceButton(null);
  closeDlgSourcePopover(false);

  const dlgTitle = $("#dlgTitle");
  if (dlgTitle) dlgTitle.textContent = "الإمساكية الشهرية";

  const modalRoot = $("#modalRoot");
  if (modalRoot) modalRoot.classList.add("modal-root--timetable");
  showModal(triggerEl, { sheet: true, onClose: () => cleanupMonthlyTimetableModal(modalState) });
  renderMonthlyTimetableBody();
}

function openHijriAdjustModal(triggerEl = null) {
  coreHooks.resetSharedModalState();

  let draftOffset = state.hijriOffset;

  $("#dlgTitle").textContent = "التاريخ الهجري";
  $("#dlgBody").innerHTML = `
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
  `;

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
    const dayCtx = coreHooks.getIslamicDayContext(now);
    const autoDate = dayCtx.autoHijri || coreHooks.computeAutoHijriDate(now);
    const previewDate = coreHooks.addHijriDays(autoDate, draftOffset);
    const gregDate = dayCtx.shiftedGreg;

    if (prevDateEl) prevDateEl.textContent = coreHooks.formatHijriDateAr(previewDate);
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
      coreHooks.setHijriOffset(0);
      renderPreview();
    };
  }
  if (applyBtn) {
    applyBtn.onclick = () => {
      if (draftOffset !== state.hijriOffset) {
        coreHooks.setHijriOffset(draftOffset);
      }
      coreHooks.closeModal();
    };
  }

  renderPreview();
  coreHooks.showModal(triggerEl || $("#hijriOffsetBtn"));
}

Object.assign(lazyHooks, {
  renderMonthlyTimetableBody,
  getFastingDayInfo,
  computeMonthlyTimetable,
  clearMonthlyTimetableCache,
  getRamadanTargetYear
});

export {
  getRamadanTargetYear,
  getFastingDayInfo,
  computeMonthlyTimetable,
  clearMonthlyTimetableCache,
  formatImsakiyahTimezoneAr,
  renderMonthlyTimetableBody,
  openMonthlyTimetableModal,
  openHijriAdjustModal
};
