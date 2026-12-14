import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isDirectExecution } from "./lib/load-data.mjs";
import {
  coreHooks,
  state,
  WORSHIP_HISTORY_KEY,
  WORSHIP_HISTORY_MAX_DAYS,
  OBLIGATORY_PRAYER_IDS,
  QADA_LEDGER_KEY
} from "../../assets/js/state.js";
import {
  addHijriDays,
  addHijriDateKeyDays,
  computeAutoHijriDate,
  dismissToast,
  getHijriDateKey,
  formatHijriDateAr,
  resetWorshipHistory,
  setHijriOffset,
  saveWorshipHistory
} from "../../assets/js/core-app.js";
import "../../assets/js/worship-engine.js";
import {
  loadQadaLedger,
  renderTrackerChecklist,
  renderTrackerHistory,
  renderTrackerQada,
  getPendingQadaAccrual,
  selectTrackerDate,
  stepTrackerDate,
  bindTrackerDateNavHandlers
} from "../../assets/js/tracker-tasbih.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readText(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), "utf8");
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    }
  };
}

function createMockElement(tagName, id = "") {
  const classes = new Set();
  const attrs = new Map();
  const listeners = new Map();
  const children = [];
  let _innerHTML = "";
  let _textContent = "";
  const el = {
    tagName: tagName.toUpperCase(),
    id,
    hidden: false,
    disabled: false,
    value: "",
    dataset: {},
    style: {},
    children,
    scrollIntoViewCalls: 0,
    onclick: null,
    oninput: null,
    classList: {
      add(...cls) { cls.forEach(c => c && classes.add(c)); },
      remove(...cls) { cls.forEach(c => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return Boolean(force);
      },
      contains(c) { return classes.has(c); }
    },
    setAttribute(name, val) {
      attrs.set(name, String(val));
      if (name === "class") {
        classes.clear();
        String(val).split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      }
      if (name === "data-date-key") el.dataset.dateKey = String(val);
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      list.forEach(fn => fn(evt));
    },
    appendChild(child) {
      children.push(child);
      child.parentNode = el;
      return child;
    },
    contains(node) {
      return node === el || children.includes(node);
    },
    closest(selector) {
      if (selector === ".history-cell[data-date-key]" && classes.has("history-cell") && (el.dataset.dateKey || attrs.has("data-date-key"))) {
        return el;
      }
      return el.parentNode && typeof el.parentNode.closest === "function" ? el.parentNode.closest(selector) : null;
    },
    scrollIntoView() {
      el.scrollIntoViewCalls++;
    },
    focus() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    get childElementCount() { return children.length; },
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val ?? "");
      children.length = 0;
    },
    get textContent() { return _textContent; },
    set textContent(val) { _textContent = String(val ?? ""); }
  };
  Object.defineProperty(el, "className", {
    get() { return Array.from(classes).join(" "); },
    set(v) {
      classes.clear();
      String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    }
  });
  return el;
}

function createMockTrackerDom() {
  const byId = new Map();
  const ids = [
    ["trackerHistoryCard", "section"],
    ["trackerHistoryGrid", "div"],
    ["trackerHistoryRangeBtn", "button"],
    ["trackerCurrentStreakVal", "span"],
    ["trackerLongestStreakVal", "span"],
    ["trackerTodayDhikrVal", "span"],
    ["trackerChecklistCard", "section"],
    ["trackerChecklistTitle", "h2"],
    ["trackerChecklistTitleText", "span"],
    ["trackerTodayObligatoryBadge", "span"],
    ["trackerDateNav", "div"],
    ["trackerPrevDayBtn", "button"],
    ["trackerSelectedDateLabel", "span"],
    ["trackerPastDayBadge", "span"],
    ["trackerNextDayBtn", "button"],
    ["trackerReturnTodayBtn", "button"],
    ["trackerObligatoryGrid", "div"],
    ["trackerNawafilList", "div"],
    ["trackerNawafilSummaryLabel", "span"],
    ["trackerMafatihDetails", "details"],
    ["trackerMafatihList", "div"],
    ["trackerMafatihSummaryLabel", "span"],
    ["trackerMafatihFooter", "div"],
    ["trackerMafatihCount", "span"],
    ["trackerMafatihMoreBtn", "button"],
    ["trackerMafatihClearBtn", "button"],
    ["trackerMafatihSearch", "input"],
    ["trackerQadaCard", "section"],
    ["qadaAccrualBanner", "div"],
    ["qadaAccrualSummary", "p"],
    ["snack", "div"],
    ["snackIcon", "svg"],
    ["snackMsg", "span"],
    ["snackActionBtn", "button"],
    ["a11yStatus", "div"]
  ];
  for (const [id, tag] of ids) {
    byId.set(id, createMockElement(tag, id));
  }
  byId.get("trackerPastDayBadge").hidden = true;
  byId.get("trackerReturnTodayBtn").hidden = true;
  byId.get("trackerNextDayBtn").disabled = true;
  byId.get("qadaAccrualBanner").hidden = true;

  const doc = {
    activeElement: null,
    querySelector(sel) {
      if (typeof sel === "string" && sel.startsWith("#")) {
        return byId.get(sel.slice(1)) || null;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
    createElement(tag) {
      return createMockElement(tag);
    }
  };
  return { doc, byId };
}

export async function validateTrackerPastDay() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const origDoc = globalThis.document;
  const origLS = globalThis.localStorage;
  const prevStateSnap = {
    hijri: state.hijri ? { ...state.hijri } : null,
    hijriOffset: state.hijriOffset,
    worshipHistory: state.worshipHistory,
    stations: state.stations,
    historyRangeDays: state.historyRangeDays,
    trackerSelectedDateKey: state.trackerSelectedDateKey,
    renderedTabs: { ...state.renderedTabs },
    dirtyTabs: { ...state.dirtyTabs },
    qadaLedger: state.qadaLedger,
    tasbih: state.tasbih ? { ...state.tasbih } : null
  };

  try {
    const ls = createMemoryStorage();
    globalThis.localStorage = ls;
    const { doc, byId } = createMockTrackerDom();
    globalThis.document = doc;

    const fixedNow = new Date();
    const todayHijri = computeAutoHijriDate(fixedNow);
    const todayKey = getHijriDateKey(todayHijri);
    const yesterdayKey = getHijriDateKey(addHijriDays(todayHijri, -1));
    const minDateKey = getHijriDateKey(addHijriDays(todayHijri, -(WORSHIP_HISTORY_MAX_DAYS - 1)));
    const futureKey = addHijriDateKeyDays(todayKey, 3);
    const tooOldKey = addHijriDateKeyDays(minDateKey, -5);

    state.hijriOffset = 0;
    state.hijri = { ...todayHijri };
    state.viewHijri = { ...todayHijri };
    state.selectedDay = { ...todayHijri };
    state.historyRangeDays = 7;
    state.trackerSelectedDateKey = null;
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
    state.tasbih = { presetId: "zahra", stage: 0, count: 12, completed: false, customTarget: null, haptic: true };

    // Provide deterministic stations with prayer clock times
    state.stations = [
      { id: "subh", name: "صلاة الصبح", isCore: true, time: new Date("2026-12-13T05:15:00Z"), items: [] },
      { id: "dhuhr", name: "صلاة الظهر", isCore: true, time: new Date("2026-12-13T12:05:00Z"), items: [] },
      { id: "asr", name: "صلاة العصر", isCore: true, time: new Date("2026-12-13T15:10:00Z"), items: [] },
      { id: "maghrib", name: "صلاة المغرب", isCore: true, time: new Date("2026-12-13T17:20:00Z"), items: [] },
      { id: "isha", name: "صلاة العشاء", isCore: true, time: new Date("2026-12-13T18:35:00Z"), items: [] },
      { id: "naf_dhuhr", name: "نافلة الظهر", isCore: true, time: new Date("2026-12-13T11:50:00Z"), items: [] }
    ];

    // Seed history: today has all 5 prayers + 33 dhikr; yesterday has 4 of 5 (missing isha)
    state.worshipHistory = {
      [todayKey]: {
        stations: Object.fromEntries(OBLIGATORY_PRAYER_IDS.map(id => [id, { done: true, steps: [] }])),
        dhikrTotal: 33,
        tasbihSessions: 1
      },
      [yesterdayKey]: {
        stations: {
          subh: { done: true, steps: [] },
          dhuhr: { done: true, steps: [] },
          asr: { done: true, steps: [] },
          maghrib: { done: true, steps: [] }
        },
        dhikrTotal: 0,
        tasbihSessions: 0
      }
    };
    saveWorshipHistory(fixedNow);

    // Enable Qada auto-accrual so yesterday's missing Isha triggers #qadaAccrualBanner
    ls.setItem(QADA_LEDGER_KEY, JSON.stringify({
      counts: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      baselines: { subh: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, ayat: 0, fasting: 0 },
      dailyPace: 1,
      recentLog: [],
      autoAccrualEnabled: true,
      lastReconciledDate: "",
      reconciledDates: []
    }));
    loadQadaLedger();

    // 1. Initial render on today
    bindTrackerDateNavHandlers();
    renderTrackerChecklist(fixedNow);
    renderTrackerHistory(fixedNow);
    renderTrackerQada(fixedNow);

    const gridHtml = byId.get("trackerHistoryGrid").innerHTML;
    const buttonMatches = gridHtml.match(/<button\s+type="button"\s+class="history-cell\s+sl[^"]*"/g) || [];
    assert(buttonMatches.length === 7, `Expected 7 interactive <button class="history-cell sl"> elements, got ${buttonMatches.length}`);
    assert(!gridHtml.includes('<div class="history-cell'), "History cells must be <button>, not <div>");
    assert(gridHtml.includes(`data-date-key="${todayKey}" aria-pressed="true"`), "Today cell must have aria-pressed=\"true\" by default");
    assert(gridHtml.includes(`data-date-key="${yesterdayKey}" aria-pressed="false"`), "Yesterday cell must have aria-pressed=\"false\" by default");
    assert(!/<button[^>]*class="history-cell[^"]*"[^>]*aria-label=/.test(gridHtml), "button.history-cell must NOT use overriding aria-label (WCAG 2.5.3 Label in Name)");
    assert(
      gridHtml.includes('class="history-day-lbl"') &&
      gridHtml.includes('class="history-date-num"') &&
      gridHtml.includes('class="history-dots" aria-hidden="true"') &&
      gridHtml.includes('class="history-count-lbl"') &&
      gridHtml.includes('<span class="sr-only">'),
      "button.history-cell must keep visible text, aria-hidden dots, and trailing .sr-only context span"
    );

    // 1b. Focus retention across renderTrackerHistory innerHTML rebuild
    {
      const gridEl = byId.get("trackerHistoryGrid");
      const origGridQuerySelector = gridEl.querySelector;
      const focusedBefore = createMockElement("button");
      focusedBefore.className = "history-cell sl";
      focusedBefore.setAttribute("data-date-key", yesterdayKey);
      focusedBefore.isConnected = true;
      gridEl.appendChild(focusedBefore);

      let restoredTarget = null;
      let focusOpts = null;
      const replacementCell = createMockElement("button");
      replacementCell.className = "history-cell sl";
      replacementCell.setAttribute("data-date-key", yesterdayKey);
      replacementCell.focus = opts => {
        restoredTarget = replacementCell;
        focusOpts = opts;
        doc.activeElement = replacementCell;
      };

      const origBody = doc.body;
      doc.body = doc.body || { tagName: "BODY" };
      doc.activeElement = focusedBefore;
      gridEl.querySelector = sel => (sel === `button.history-cell[data-date-key="${yesterdayKey}"]` ? replacementCell : null);
      const origDesc = Object.getOwnPropertyDescriptor(gridEl, "innerHTML");
      Object.defineProperty(gridEl, "innerHTML", {
        configurable: true,
        get() { return origDesc.get.call(this); },
        set(v) {
          if (gridEl.contains(doc.activeElement)) {
            focusedBefore.isConnected = false;
            doc.activeElement = doc.body;
          }
          origDesc.set.call(this, v);
        }
      });

      renderTrackerHistory(fixedNow);
      assert(restoredTarget === replacementCell, "renderTrackerHistory must restore focus to matching data-date-key cell after innerHTML rebuild");
      assert(focusOpts && focusOpts.preventScroll === true, "renderTrackerHistory focus restoration must pass { preventScroll: true }");

      // Outside focus must not be stolen
      const outsideEl = createMockElement("button", "trackerHistoryRangeBtn");
      doc.activeElement = outsideEl;
      restoredTarget = null;
      renderTrackerHistory(fixedNow);
      assert(doc.activeElement === outsideEl && restoredTarget === null, "renderTrackerHistory must not steal focus when activeElement is outside #trackerHistoryGrid");

      Object.defineProperty(gridEl, "innerHTML", origDesc);
      gridEl.querySelector = origGridQuerySelector;
      doc.body = origBody;
      doc.activeElement = null;
    }
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must be disabled on today");
    assert(byId.get("trackerPrevDayBtn").disabled === false, "Previous-day button must be enabled on today");
    assert(byId.get("trackerReturnTodayBtn").hidden === true, "Return-to-today button must be hidden on today");
    assert(!byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must not have .is-past-day on today");
    const todayPrayerBtns = byId.get("trackerObligatoryGrid").children;
    assert(todayPrayerBtns.length === 5, `Expected 5 obligatory prayer buttons, got ${todayPrayerBtns.length}`);
    assert(todayPrayerBtns.every(b => b.innerHTML.includes("tracker-prayer-time")), "Today's obligatory prayer buttons should display prayer clock times");
    assert(byId.get("trackerCurrentStreakVal").textContent === "1", `Expected initial currentStreak 1, got ${byId.get("trackerCurrentStreakVal").textContent}`);
    assert(byId.get("qadaAccrualBanner").hidden === false, "Qada accrual banner should be visible when yesterday is missing Isha");

    // 2. Delegated click on yesterday's history cell
    const fakeCell = createMockElement("button");
    fakeCell.className = "history-cell sl";
    fakeCell.setAttribute("data-date-key", yesterdayKey);
    byId.get("trackerHistoryGrid").appendChild(fakeCell);
    byId.get("trackerHistoryGrid").dispatchEvent({ type: "click", target: fakeCell });

    assert(state.trackerSelectedDateKey === yesterdayKey, `Expected trackerSelectedDateKey=${yesterdayKey}, got ${state.trackerSelectedDateKey}`);
    assert(byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must have .is-past-day when viewing yesterday");
    assert(byId.get("trackerReturnTodayBtn").hidden === false, "Return-to-today button must be visible on past day");
    assert(byId.get("trackerPastDayBadge").hidden === false, "Past-day badge must be visible on past day");
    assert(byId.get("trackerNextDayBtn").disabled === false, "Next-day button must be enabled on yesterday");
    assert(byId.get("trackerChecklistCard").scrollIntoViewCalls >= 1, "Clicking a history cell must scroll #trackerChecklistCard into view");
    const yesterdayFormatted = formatHijriDateAr(addHijriDays(todayHijri, -1));
    assert(byId.get("trackerSelectedDateLabel").textContent.includes(yesterdayFormatted), `Expected formatted Hijri date "${yesterdayFormatted}" in #trackerSelectedDateLabel`);
    await new Promise(resolve => setTimeout(resolve, 35));
    assert(byId.get("a11yStatus").textContent.includes(yesterdayFormatted), "Selecting a past day must announce the formatted Hijri date via #a11yStatus");

    const pastPrayerBtns = byId.get("trackerObligatoryGrid").children;
    assert(pastPrayerBtns.every(b => !b.innerHTML.includes("tracker-prayer-time")), "Past-day obligatory prayer buttons must hide today's live prayer clock times");
    const ishaBtn = pastPrayerBtns.find(b => b.dataset.stationId === "isha");
    assert(Boolean(ishaBtn) && ishaBtn.getAttribute("aria-pressed") === "false", "Yesterday's Isha button should initially be unpressed");

    // 3. Toggle yesterday's Isha -> live sync streaks, history dots, Qada accrual without altering todayDhikrTotal
    ishaBtn.onclick();
    const persisted = JSON.parse(ls.getItem(WORSHIP_HISTORY_KEY) || "{}");
    assert(persisted[yesterdayKey]?.stations?.isha?.done === true, "Toggling yesterday's Isha must persist under yesterdayKey in mafatih_worship_history");
    assert(byId.get("trackerCurrentStreakVal").textContent === "2", `Expected currentStreak 2 after backfilling yesterday's Isha, got ${byId.get("trackerCurrentStreakVal").textContent}`);
    assert(byId.get("trackerLongestStreakVal").textContent === "2", `Expected longestStreak 2 after backfilling yesterday's Isha, got ${byId.get("trackerLongestStreakVal").textContent}`);
    assert(byId.get("trackerTodayDhikrVal").textContent === "33", `Past-day edit must not alter todayDhikrTotal (got ${byId.get("trackerTodayDhikrVal").textContent})`);
    assert(state.tasbih.count === 12, `Past-day edit must not alter tasbih counter (got ${state.tasbih.count})`);
    assert(getPendingQadaAccrual(state.worshipHistory, state.qadaLedger, fixedNow).totalMissed === 0, "Pending Qada accrual should drop to 0 once yesterday's Isha is logged");
    assert(byId.get("qadaAccrualBanner").hidden === true, "Qada accrual banner must hide immediately once yesterday's Isha is logged");
    assert(
      byId.get("trackerHistoryGrid").innerHTML.includes(`data-date-key="${yesterdayKey}" aria-pressed="true"`),
      "Yesterday's history cell must stay highlighted after toggling prayer"
    );

    // 4. Clamping tests: future dates clamp to today, dates older than -89 clamp to day -89
    const futureCtx = selectTrackerDate(futureKey, { announce: false, now: fixedNow });
    assert(futureCtx.activeDateKey === todayKey && state.trackerSelectedDateKey === null, `Future date ${futureKey} must clamp to today (${todayKey}), got ${futureCtx.activeDateKey}`);
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must remain disabled after clamping future date to today");

    const tooOldCtx = selectTrackerDate(tooOldKey, { announce: false, now: fixedNow });
    assert(tooOldCtx.activeDateKey === minDateKey, `Date older than 89 days (${tooOldKey}) must clamp to ${minDateKey}, got ${tooOldCtx.activeDateKey}`);
    assert(tooOldCtx.isAtMin === true && byId.get("trackerPrevDayBtn").disabled === true, "Previous-day button must be disabled at day -89");

    const steppedPastMin = stepTrackerDate(-1, fixedNow);
    assert(steppedPastMin.activeDateKey === minDateKey, "Stepping backward from day -89 must remain clamped at day -89");

    const steppedForward = stepTrackerDate(1, fixedNow);
    assert(steppedForward.activeDateKey === addHijriDateKeyDays(minDateKey, 1), "Stepping forward from day -89 should move to day -88");
    assert(byId.get("trackerPrevDayBtn").disabled === false, "Previous-day button must re-enable after stepping forward from day -89");

    // 5. Return to Today button restores today's state
    byId.get("trackerReturnTodayBtn").onclick();
    assert(state.trackerSelectedDateKey === null, "Clicking Return to Today must reset state.trackerSelectedDateKey to null");
    assert(byId.get("trackerReturnTodayBtn").hidden === true, "Return to Today button must hide after returning to today");
    assert(byId.get("trackerNextDayBtn").disabled === true, "Next-day button must be disabled after returning to today");
    assert(!byId.get("trackerChecklistCard").classList.contains("is-past-day"), "Checklist card must clear .is-past-day after returning to today");

    // 6. Reset worship history & Hijri offset change both reset trackerSelectedDateKey to null
    selectTrackerDate(yesterdayKey, { announce: false, now: fixedNow });
    assert(state.trackerSelectedDateKey === yesterdayKey, "Expected yesterdayKey selected before resetWorshipHistory");
    resetWorshipHistory();
    assert(state.trackerSelectedDateKey === null, "resetWorshipHistory must reset trackerSelectedDateKey to null");

    selectTrackerDate(yesterdayKey, { announce: false, now: fixedNow });
    assert(state.trackerSelectedDateKey === yesterdayKey, "Expected yesterdayKey selected before setHijriOffset");
    setHijriOffset(1);
    assert(state.trackerSelectedDateKey === null, "setHijriOffset must reset trackerSelectedDateKey to null");
    setHijriOffset(0);

    // 7. Static checks: tracker.html card order and v131 cache bust consistency
    const trackerHtml = readText("tracker.html");
    const idxHistory = trackerHtml.indexOf('id="trackerHistoryCard"');
    const idxTasbih = trackerHtml.indexOf('id="trackerTasbihCard"');
    const idxChecklist = trackerHtml.indexOf('id="trackerChecklistCard"');
    const idxQada = trackerHtml.indexOf('id="trackerQadaCard"');
    assert(idxHistory > 0 && idxHistory < idxTasbih && idxTasbih < idxChecklist && idxChecklist < idxQada, "tracker.html must preserve card order with #trackerHistoryCard first");

    const swSrc = readText("sw.js");
    const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
    const cacheVer = swMatch ? Number(swMatch[1]) : 0;
    assert(cacheVer >= 131, `sw.js CACHE_NAME must be mafatih-m3-v131 or newer (got ${cacheVer})`);
    const prevVer = cacheVer - 1;
    assert(!swSrc.includes(`?v=${prevVer}`), `sw.js must not contain stale ?v=${prevVer}`);
    for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
      const htmlSrc = readText(htmlFile);
      assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
      assert(!htmlSrc.includes(`?v=${prevVer}`), `${htmlFile} must not contain stale ?v=${prevVer}`);
    }
  } finally {
    try { dismissToast(); } catch {}
    if (typeof coreHooks.scheduleNextStationAlert === "function") {
      try { coreHooks.scheduleNextStationAlert(new Date(), []); } catch {}
    }
    state.hijri = prevStateSnap.hijri;
    state.hijriOffset = prevStateSnap.hijriOffset;
    state.worshipHistory = prevStateSnap.worshipHistory;
    state.stations = prevStateSnap.stations;
    state.historyRangeDays = prevStateSnap.historyRangeDays;
    state.trackerSelectedDateKey = prevStateSnap.trackerSelectedDateKey;
    state.renderedTabs = prevStateSnap.renderedTabs;
    state.dirtyTabs = prevStateSnap.dirtyTabs;
    state.qadaLedger = prevStateSnap.qadaLedger;
    state.tasbih = prevStateSnap.tasbih;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
  }

  return {
    ok: errors.length === 0,
    name: "tracker-past-day",
    summary: "Interactive history cells, today..-89 day clamping, past-day prayer logging live sync (streaks/history/Qada), Return to Today, reset/offset clearing, and v131 cache bust verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateTrackerPastDay();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
