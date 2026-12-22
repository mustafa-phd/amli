/**
 * Consolidated Page-Level UX Validator:
 * Consolidates check-calendar-ux, check-library-search-picker, and check-home-deed-search.
 */
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { runCli, readJson, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument, withMockEnv, createMockStorage, runInVmSandbox } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-schedule.js";
import { state, coreHooks, DEFAULT_COLLECTION_ID, COLLECTIONS_KEY } from "../../assets/js/state.js";
import { appendNodesInFrames, createDeedFilterToolbarShell, preserveFocusAcrossRender } from "../../assets/js/shared-shell.js";
import { computeAutoHijriDate, DEFAULT_CALC_SETTINGS, precomputeSearchFields, handleCrossTabStorageEvent } from "../../assets/js/core-app.js";
import "../../assets/js/cross-tab-sync.js";
import {
  DEED_PICKER_PAGE_SIZE,
  LIBRARY_GRID_PAGE_SIZE,
  renderLibraryTab,
  openCollectionDeedPickerModal,
  setLibrarySearchQuery,
  getLibrarySearchQuery,
  filterLibraryItems
} from "../../assets/js/pages/library.js";
import {
  getSearchQuerySpec,
  matchesExpandedQuery,
  normArSearch
} from "../../assets/js/search-helpers.js";
import {
  compileHomeDeedQuery,
  getShelfDeedSearchHay,
  loadSearchHelpersModule,
  matchesHomeDeedQuery,
  populateDrawerList,
  syncDeedFilterToolbar
} from "../../assets/js/pages/times-interactions.js";

// === PART 1: Calendar, Imsakiyah & Search Accordions UX ===
function loadAccordionHelpers(calendarJsSource, { queryMap, initialDesktop }) {
  const startIdx = calendarJsSource.indexOf("/* Search Accordions");
  const endIdx = calendarJsSource.indexOf("/* Search Act Types");
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error("Could not locate Search Accordions helpers in assets/js/pages/calendar.js");
  }
  const snippet = calendarJsSource.slice(startIdx, endIdx);
  const mqListeners = [];
  let matchesDesktop = Boolean(initialDesktop);
  const mockWindow = {
    innerWidth: matchesDesktop ? 1280 : 390,
    matchMedia(query) {
      return {
        media: query,
        get matches() {
          return matchesDesktop;
        },
        addEventListener(ev, fn) {
          if (ev === "change") mqListeners.push(fn);
        }
      };
    }
  };
  const sandbox = {
    window: mockWindow,
    $: sel => queryMap.get(sel) || null
  };
  runInVmSandbox(
    `${snippet}\nthis.__exports = { initSearchAccordions, applySearchAccordionState, syncSearchAccordionsToViewport, searchAccordionState };`,
    sandbox,
    "assets/js/pages/calendar.js#search-accordions"
  );
  return {
    ...sandbox.__exports,
    fireViewportChange(nextDesktop) {
      matchesDesktop = Boolean(nextDesktop);
      mockWindow.innerWidth = matchesDesktop ? 1280 : 390;
      for (const fn of mqListeners) fn({ matches: matchesDesktop });
    },
    listenerCount: () => mqListeners.length
  };
}

export async function validateCalendarUx() {
  const { errors, assert } = createAssert();

  const origClearTimeout = clearTimeout;
  const origClearInterval = clearInterval;
  let fetchCalls = 0;
  let nextTimerId = 1;
  const activeTimers = new Set();
  await withMockEnv(
    {
      globalKeys: [
        "document", "window", "HTMLElement", "localStorage", "fetch",
        "setTimeout", "clearTimeout", "setInterval", "clearInterval"
      ],
      state: ["coords", "location", "calcSettings", "hijri", "progress"]
    },
    async ({ setGlobal }) => {
    await import("../../assets/js/pages/times.js");
    await import("../../assets/js/imsakiyah-modal.js");
    setGlobal("setTimeout", () => {
      const id = nextTimerId++;
      activeTimers.add(id);
      return id;
    });
    setGlobal("clearTimeout", id => {
      if (activeTimers.has(id)) activeTimers.delete(id);
      else origClearTimeout(id);
    });
    setGlobal("setInterval", () => {
      const id = nextTimerId++;
      activeTimers.add(id);
      return id;
    });
    setGlobal("clearInterval", id => {
      if (activeTimers.has(id)) activeTimers.delete(id);
      else origClearInterval(id);
    });
    const ls = createMockStorage();
    setGlobal("localStorage", ls);
    const { doc, byId, make } = createMockDocument({
        page: "times",
        elements: [
          ["appBar", "header"],
          ["monthlyTimetableBtn", "button"],
          ["hijriDateLabel", "span"],
          ["hijriOffsetBadge", "span"],
          ["dailySummaryBar", "div"],
          ["dailyProgressCount", "span"],
          ["stickyClockBar", "div"],
          ["stickyClockMainBtn", "button"],
          ["stickyClockIcon", "svg"],
          ["stickyClockLabel", "span"],
          ["stickyClockName", "span"],
          ["stickyClockCd", "span"],
          ["heroClockWrap", "div"],
          ["dailyUntimedWrap", "div"],
          ["worshipOptionsDisclosure", "div"],
          ["worshipOptionsPanel", "div"],
          ["timerFilterBar", "div"],
          ["worshipSections", "div"],
          ["modalRoot", "div", { hidden: true }],
          ["modalDialog", "div"],
          ["dlgTitle", "h3"],
          ["dlgBody", "div"],
          ["dlgCloseBtn", "button"],
          ["dlgSourceBtn", "button"],
          ["snack", "div"],
          ["snackIcon", "svg"],
          ["snackMsg", "span"],
          ["snackActionBtn", "button"],
          ["a11yStatus", "div"]
        ]
      });
    
      const heroChildIds = [
        ["locationPillBtn", "button"],
        ["locationPillText", "span"],
        ["qiblaBtn", "button"],
        ["bigClockCard", "button"],
        ["miniClockBtn", "button"],
        ["bigClockIcon", "svg"],
        ["bigClockLabel", "span"],
        ["bigClockName", "span"],
        ["bigClockCd", "div"],
        ["miniClockIcon", "svg"],
        ["miniClockText", "span"],
        ["miniClockCd", "span"]
      ];
      const heroWrap = byId.get("heroClockWrap");
      const heroMap = new Map();
      for (const [id, tag] of heroChildIds) {
        const ch = make(tag, id);
        heroMap.set(id, ch);
      }
      const origHeroQs = heroWrap.querySelector.bind(heroWrap);
      heroWrap.querySelector = sel => {
        if (typeof sel === "string" && sel.startsWith("#")) {
          const hit = heroMap.get(sel.slice(1));
          if (hit) return hit;
        }
        return origHeroQs(sel);
      };
      const origHeroContains = heroWrap.contains.bind(heroWrap);
      heroWrap.contains = node => (node && heroMap.has(node.id)) || origHeroContains(node);
    setGlobal("document", doc);
    if (typeof HTMLElement === "undefined") {
      setGlobal("HTMLElement", class HTMLElement {});
    }
    setGlobal("window", {
      innerWidth: 1280,
      location: { href: "https://amli.local/index.html", search: "" },
      addEventListener() {},
      removeEventListener() {},
      print() {}
    });
    setGlobal("fetch", async () => {
      fetchCalls++;
      throw new Error("Network fetch must not be invoked during day stepping or monthly timetable computation");
    });

    state.coords = { lat: 31.8359, lng: 47.1448 };
    state.location = { name: "العمارة", label: "العمارة", tz: "Asia/Baghdad", source: "manual" };
    state.calcSettings = JSON.parse(JSON.stringify(DEFAULT_CALC_SETTINGS));
    state.hijri = computeAutoHijriDate(new Date(), 0, "Asia/Baghdad");
    state.progress = {};

    fetchCalls = 0;

    assert(typeof coreHooks.computeMonthlyTimetable === "function", "coreHooks.computeMonthlyTimetable must be registered");
    assert(typeof coreHooks.getRamadanTargetYear === "function", "coreHooks.getRamadanTargetYear must be registered");
    assert(typeof coreHooks.renderWorshipTimes === "function", "coreHooks.renderWorshipTimes must be registered");
    assert(typeof coreHooks.tickWorshipClock === "function", "coreHooks.tickWorshipClock must be registered");
    assert(typeof coreHooks.openStationModal === "function", "coreHooks.openStationModal must be registered");

    // 1. Initial live render & modal-only completion + HH:MM:SS time badges
    coreHooks.renderWorshipTimes();
    const liveSubhBefore = state.stations.find(s => s.id === "subh");
    assert(Boolean(liveSubhBefore && liveSubhBefore.time), "Live stations must include subh prayer");
    const liveSubhKeyBefore = liveSubhBefore && liveSubhBefore.time
      ? TzDate.getCivilDateKey(liveSubhBefore.time, "Asia/Baghdad")
      : "";
    const liveSubhMsBefore = liveSubhBefore && liveSubhBefore.time ? liveSubhBefore.time.getTime() : NaN;

    for (let i = 0; i < 3; i++) {
      coreHooks.tickWorshipClock();
    }
    const liveSubhAfterTick = state.stations.find(s => s.id === "subh");
    assert(
      liveSubhAfterTick &&
      TzDate.getCivilDateKey(liveSubhAfterTick.time, "Asia/Baghdad") === liveSubhKeyBefore &&
      liveSubhAfterTick.time.getTime() === liveSubhMsBefore,
      "state.stations must remain anchored to real today across tickWorshipClock cycles"
    );

    const liveChecks = byId.get("worshipSections").querySelectorAll(".card-check-btn");
    assert(liveChecks.length === 0, "Live worship cards must keep completion inside modal only (0 outer .card-check-btn)");
    const liveWraps = byId.get("worshipSections").querySelectorAll(".w-card-wrap");
    assert(liveWraps.length > 0, "Live mode must render prayer cards");
    const liveBadges = byId.get("worshipSections").querySelectorAll(".w-time-badge");
    const badgeHasSeconds = b => {
      const txt = [b.textContent || "", ...(b.children || []).map(c => c.nodeValue || c.textContent || "")].join(" ");
      return /\d{1,2}:\d{2}:\d{2}/.test(txt);
    };
    assert(
      liveBadges.length > 0 && liveBadges.every(badgeHasSeconds),
      "Worship card time badges must display time with seconds (HH:MM:SS)"
    );

    // 6. DST-safe date shifting via PrayerTiming.shiftCalendarDate
    const preDst = TzDate.civilDateToZonedNoon({ year: 2026, month: 3, day: 7 }, "America/New_York");
    const postDst = PrayerTiming.shiftCalendarDate(preDst, 1, "America/New_York");
    const postDstCivil = TzDate.getCivilDate(postDst, "America/New_York");
    assert(
      postDstCivil.year === 2026 && postDstCivil.month === 3 && postDstCivil.day === 8,
      `DST shiftCalendarDate expected 2026-03-08, got ${postDstCivil.key}`
    );

    // 7. Monthly Imsakiyah 29/30-day computation, Ramadan quick-jump, performance (<100ms), 0 network calls
    assert(
      coreHooks.getRamadanTargetYear({ year: 1448, month: 7, day: 1 }) === 1448,
      "Ramadan target year before Ramadan must be current Hijri year"
    );
    assert(
      coreHooks.getRamadanTargetYear({ year: 1448, month: 10, day: 1 }) === 1449,
      "Ramadan target year after Ramadan must be next Hijri year"
    );

    const t0 = performance.now();
    const ramadanTable = coreHooks.computeMonthlyTimetable({
      year: 1448,
      month: 9,
      coords: state.coords,
      calcSettings: state.calcSettings,
      timeZone: "Asia/Baghdad",
      todayHijri: { year: 1448, month: 9, day: 15 }
    });
    const elapsedMs = performance.now() - t0;

    assert(ramadanTable.daysCount === 29 || ramadanTable.daysCount === 30, `Ramadan daysCount must be 29 or 30 (got ${ramadanTable.daysCount})`);
    assert(ramadanTable.rows.length === ramadanTable.daysCount, "Ramadan rows length must match daysCount");
    assert(elapsedMs < 250, `Monthly timetable computation took too long (${elapsedMs.toFixed(1)}ms)`);

    // 7b. تغيير اليوم الهجري (إزاحة الهجري) يحرّك تواريخ الإمساكية ومواعيد الإمساك/الإفطار ولا تبقى قيم قديمة
    {
      const baseArgs = { year: 1448, month: 9, coords: state.coords, calcSettings: state.calcSettings, timeZone: "Asia/Baghdad", todayHijri: { year: 1448, month: 9, day: 15 } };
      const shiftBase = coreHooks.computeMonthlyTimetable({ ...baseArgs, hijriOffset: 0 });
      const shiftPlus = coreHooks.computeMonthlyTimetable({ ...baseArgs, hijriOffset: 1 });
      assert(shiftPlus.rows[0].civil.key !== shiftBase.rows[0].civil.key, "Hijri offset +1 must move 1 Ramadan to the previous Gregorian day");
      assert(new Date(shiftPlus.rows[0].imsak).getTime() !== new Date(shiftBase.rows[0].imsak).getTime(), "Hijri offset change must recompute the imsak time");
      assert(new Date(shiftPlus.rows[0].maghrib).getTime() !== new Date(shiftBase.rows[0].maghrib).getTime(), "Hijri offset change must recompute the iftar (maghrib) time");
      assert(shiftPlus.rows.every(r => r.fasting && r.fasting.type === "obligatory"), "Every Ramadan row must stay obligatory fasting after an offset change");
      assert(shiftPlus.rows.filter(r => r.isToday).length === 1 && shiftPlus.rows.find(r => r.isToday).hijriDay === 15, "The today row must follow todayHijri after an offset change");
    }
    assert(fetchCalls === 0, `Expected 0 network fetch calls, got ${fetchCalls}`);

    let todayRowCount = 0;
    for (const r of ramadanTable.rows) {
      if (r.isToday) todayRowCount++;
      assert(r.imsak instanceof Date && !Number.isNaN(r.imsak.getTime()), `Row ${r.hijriDay} invalid imsak`);
      assert(r.fajr instanceof Date && !Number.isNaN(r.fajr.getTime()), `Row ${r.hijriDay} invalid fajr`);
      assert(r.sunrise instanceof Date && !Number.isNaN(r.sunrise.getTime()), `Row ${r.hijriDay} invalid sunrise`);
      assert(r.dhuhr instanceof Date && !Number.isNaN(r.dhuhr.getTime()), `Row ${r.hijriDay} invalid dhuhr`);
      assert(r.maghrib instanceof Date && !Number.isNaN(r.maghrib.getTime()), `Row ${r.hijriDay} invalid maghrib`);
      assert(r.midnight instanceof Date && !Number.isNaN(r.midnight.getTime()), `Row ${r.hijriDay} invalid midnight`);
      assert(r.fajr.getTime() - r.imsak.getTime() === 10 * 60000, `Row ${r.hijriDay} imsak must be 10m before fajr`);
      assert(r.imsak < r.fajr && r.fajr < r.sunrise && r.sunrise < r.dhuhr && r.dhuhr < r.maghrib, `Row ${r.hijriDay} times must be ordered`);
    }
    assert(todayRowCount === 1, `Expected exactly 1 highlighted today row, got ${todayRowCount}`);

    // 8. Calc settings change updates monthly timetable
    const adjustedSettings = {
      ...state.calcSettings,
      adjustments: { ...state.calcSettings.adjustments, fajr: 7 }
    };
    const adjustedTable = coreHooks.computeMonthlyTimetable({
      year: 1448,
      month: 9,
      coords: state.coords,
      calcSettings: adjustedSettings,
      timeZone: "Asia/Baghdad",
      todayHijri: { year: 1448, month: 9, day: 15 }
    });
    const fajrDeltaMin = Math.round((adjustedTable.rows[0].fajr.getTime() - ramadanTable.rows[0].fajr.getTime()) / 60000);
    assert(fajrDeltaMin === 7, `Expected +7m fajr shift after calcSettings adjustment, got ${fajrDeltaMin}m`);

    // 9. Static checks: index.html (calendar stepper removed from home), times.css @media print, Imsakiyah focusability & focus preservation
    const indexHtml = readText("index.html");
    assert(!indexHtml.includes('id="timesDateNav"'), "index.html must not contain removed #timesDateNav calendar section");
    const imsakiyahJs = readText("assets/js/imsakiyah-modal.js");
    assert(
      imsakiyahJs.includes("preserveFocusAcrossRender") && /preserveFocusAcrossRender\(\s*dlgBody\b/.test(imsakiyahJs),
      "assets/js/imsakiyah-modal.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"
    );
    assert(
      /<div\s+class="imsakiyah-table-wrap"\s+tabindex="0"\s+role="region"\s+aria-label="/.test(imsakiyahJs),
      "assets/js/imsakiyah-modal.js .imsakiyah-table-wrap must have tabindex=\"0\", role=\"region\", and localized aria-label"
    );
    const baseCss = readText("assets/css/base.css");
    const timesCss = readText("assets/css/times.css");
    assert(timesCss.includes("@media print"), "assets/css/times.css missing @media print rules");
    assert(baseCss.includes("#appBar") && baseCss.includes("#bottomNav") && timesCss.includes("#stickyClockBar"), "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar");
    assert(
      /:focus-visible\{[^}]*--focus-ring-width[^}]*--focus-ring-color[^}]*--focus-ring-offset[^}]*--focus-ring-inner/.test(baseCss) &&
      !/\.imsakiyah-table-wrap:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/.test(timesCss),
      "base.css must define global :focus-visible using shared --focus-ring-* tokens and times.css must not suppress .imsakiyah-table-wrap focus outline"
    );
    const imsakiyahTableRule = timesCss.match(/\.imsakiyah-table\{([^}]+)\}/)?.[1] || "";
    assert(
      /table-layout\s*:\s*fixed\b/.test(imsakiyahTableRule) &&
      /min-width\s*:\s*\d+(?:\.\d+)?rem\b/.test(imsakiyahTableRule),
      "assets/css/times.css .imsakiyah-table must keep table-layout:fixed with a rem-based min-width"
    );
    const imsakiyahFastBadgeRule = timesCss.match(/\.imsakiyah-fast-badge\{([^}]+)\}/)?.[1] || "";
    assert(
      /max-width\s*:\s*100%/.test(imsakiyahFastBadgeRule) &&
      /white-space\s*:\s*normal\b/.test(imsakiyahFastBadgeRule) &&
      !/white-space\s*:\s*nowrap\b/.test(imsakiyahFastBadgeRule),
      "assets/css/times.css .imsakiyah-fast-badge must set max-width:100% and white-space:normal to prevent horizontal protrusion"
    );
    assert(
      /\.modal-root\.modal-root--sheet\.modal-root--timetable\s+\.dialog\{[^}]*max-width\s*:[^;}]*\d+(?:\.\d+)?rem/.test(timesCss),
      "assets/css/times.css must scope desktop timetable dialog with .modal-root.modal-root--sheet.modal-root--timetable .dialog and a rem-based max-width"
    );

    // 10b. Runtime focus-preservation check for preserveFocusAcrossRender (same-id retention, fallback, and no focus stealing)
    {
      let activeEl = null;
      const bodyEl = { tagName: "BODY", id: "" };
      const makeBtn = id => {
        const b = {
          id,
          isConnected: true,
          parentNode: null,
          focusCalls: [],
          focus(opts) {
            b.focusCalls.push(opts || null);
            activeEl = b;
          }
        };
        return b;
      };
      let currentBtn = makeBtn("imsakiyahNextMonthBtn");
      const fallbackBtn = makeBtn("dlgCloseBtn");
      const outsideBtn = makeBtn("outsideControl");
      const container = {
        contains(node) {
          return node === container || node === currentBtn;
        },
        querySelector(sel) {
          if (currentBtn && sel === `#${currentBtn.id}`) return currentBtn;
          return null;
        }
      };
      withMockEnv(
        {
          globals: {
            document: {
              body: bodyEl,
              documentElement: { tagName: "HTML" },
              get activeElement() { return activeEl; },
              getElementById(id) {
                if (currentBtn && currentBtn.id === id) return currentBtn;
                if (id === "dlgCloseBtn") return fallbackBtn;
                return null;
              }
            }
          }
        },
        () => {
          // Case A: focused inside container -> replacement with same ID gets focus({ preventScroll: true })
          activeEl = currentBtn;
          preserveFocusAcrossRender(
            container,
            () => {
              currentBtn.isConnected = false;
              activeEl = bodyEl;
              currentBtn = makeBtn("imsakiyahNextMonthBtn");
            },
            { getFallbackTarget: () => fallbackBtn }
          );
          assert(
            activeEl === currentBtn && activeEl.id === "imsakiyahNextMonthBtn",
            "preserveFocusAcrossRender must restore focus to replacement #imsakiyahNextMonthBtn after innerHTML rebuild"
          );
          assert(
            currentBtn.focusCalls.length === 1 && currentBtn.focusCalls[0]?.preventScroll === true,
            "preserveFocusAcrossRender must call focus({ preventScroll: true })"
          );

          // Case B: focused key removed -> fallback target receives focus
          activeEl = currentBtn;
          preserveFocusAcrossRender(
            container,
            () => {
              currentBtn.isConnected = false;
              activeEl = bodyEl;
              currentBtn = makeBtn("otherBtn");
            },
            { getFallbackTarget: () => fallbackBtn }
          );
          assert(
            activeEl === fallbackBtn,
            "preserveFocusAcrossRender must fall back to #dlgCloseBtn when focused key disappears"
          );

          // Case C: focus outside container -> must NOT steal focus
          activeEl = outsideBtn;
          preserveFocusAcrossRender(
            container,
            () => {
              currentBtn = makeBtn("imsakiyahNextMonthBtn");
            },
            { getFallbackTarget: () => fallbackBtn }
          );
          assert(
            activeEl === outsideBtn,
            "preserveFocusAcrossRender must never steal focus when activeElement is outside container"
          );
        }
      );
    }

    // 10c. Incremental Imsakiyah modal refresh updates #imsakiyahMeta, rows, #imsakiyahRamadanBtn label, and click target
    {
      const { lazyHooks, DOW_NAMES } = await import("../../assets/js/state.js");
      const imsakiyahMod = await import("../../assets/js/imsakiyah-modal.js");
      const dlgBody = byId.get("dlgBody");
      const makeSheetEl = (id, tag = "div") => {
        const attrs = new Map();
        return {
          id,
          tagName: tag.toUpperCase(),
          innerHTML: "",
          textContent: "",
          hidden: false,
          onclick: null,
          children: [],
          setAttribute(k, v) { attrs.set(k, String(v)); },
          getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
          querySelector() { return null; }
        };
      };
      const metaEl = makeSheetEl("imsakiyahMeta", "div");
      const monthLabelEl = makeSheetEl("imsakiyahMonthLabel", "h4");
      const ramadanSpanEl = makeSheetEl("", "span");
      const ramadanBtnEl = makeSheetEl("imsakiyahRamadanBtn", "button");
      ramadanBtnEl.querySelector = sel => (sel === "span" ? ramadanSpanEl : null);
      const legendEl = makeSheetEl("imsakiyahFastLegend", "div");
      const minaNoteEl = makeSheetEl("imsakiyahMinaNote", "p");
      const tableWrapEl = makeSheetEl("imsakiyahTableWrap", "div");
      const tableEl = makeSheetEl("imsakiyahTable", "table");
      const tbodyEl = makeSheetEl("", "tbody");
      const sheetEl = makeSheetEl("imsakiyahSheet", "div");
      const sheetMap = new Map([
        ["#imsakiyahMeta", metaEl],
        ["#imsakiyahMonthLabel", monthLabelEl],
        ["#imsakiyahRamadanBtn", ramadanBtnEl],
        ["#imsakiyahFastLegend", legendEl],
        ["#imsakiyahMinaNote", minaNoteEl],
        ["#imsakiyahTableWrap", tableWrapEl],
        ["#imsakiyahTable", tableEl],
        ["#imsakiyahTable tbody", tbodyEl]
      ]);
      sheetEl.querySelector = sel => sheetMap.get(sel) || null;
      const origDlgQs = dlgBody.querySelector.bind(dlgBody);
      withMockEnv(
        {
          stateKeys: ["activeModal", "hijriOffset", "coords", "location", "calcSettings", "cityTimeZone"],
          cleanup() {
            dlgBody.querySelector = origDlgQs;
          }
        },
        () => {
        dlgBody.querySelector = sel => (sel === "#imsakiyahSheet" ? sheetEl : origDlgQs(sel));
        state.coords = { lat: 31.8358, lng: 47.1448 };
        state.location = { lat: 31.8358, lng: 47.1448, cityAr: "العمارة", countryAr: "العراق", tz: "Asia/Baghdad", source: "manual" };
        state.cityTimeZone = "Asia/Baghdad";
        state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Jafari" };
        state.hijriOffset = 0;
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 8 };
        lazyHooks.renderMonthlyTimetableBody();
        const amarahMeta = metaEl.innerHTML;
        const amarahRows = tbodyEl.innerHTML;
        assert(amarahMeta.includes("العمارة"), "Incremental Imsakiyah refresh must render Amarah in #imsakiyahMeta");

        // Switch location, method, and timezone while modal stays open
        state.coords = { lat: 51.5074, lng: -0.1278 };
        state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "manual" };
        state.cityTimeZone = "Europe/London";
        state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Tehran" };
        lazyHooks.renderMonthlyTimetableBody();
        assert(
          metaEl.innerHTML.includes("لندن") && !metaEl.innerHTML.includes("العمارة"),
          "Incremental Imsakiyah refresh must update #imsakiyahMeta to London"
        );
        assert(
          metaEl.innerHTML !== amarahMeta && tbodyEl.innerHTML !== amarahRows,
          "Incremental Imsakiyah refresh must update both #imsakiyahMeta and tbody rows"
        );
        const expectedRamadanYear = imsakiyahMod.getRamadanTargetYear(computeAutoHijriDate(new Date(), 0, "Europe/London"));
        assert(
          ramadanSpanEl.textContent.includes(String(expectedRamadanYear)),
          `Incremental Imsakiyah refresh must update #imsakiyahRamadanBtn label to ${expectedRamadanYear} (got ${ramadanSpanEl.textContent})`
        );
        assert(
          imsakiyahJs.includes("getRamadanTargetYear(getTodayHijriForDisplay(new Date()))"),
          "ramadanBtn.onclick must dynamically recompute getRamadanTargetYear(getTodayHijriForDisplay(new Date()))"
        );

        // 10d. Imsakiyah DST timezone header label reflects viewed month dates (winter, summer, DST-transition)
        const { formatImsakiyahTimezoneAr } = imsakiyahMod;
        assert(
          typeof formatImsakiyahTimezoneAr("Europe/London") === "string" && formatImsakiyahTimezoneAr("Europe/London").length > 0,
          "Single-argument formatImsakiyahTimezoneAr(tz) must remain backward-compatible"
        );
        for (const tzCase of [
          { tz: "Europe/London", winter: [new Date("2026-01-05T12:00:00Z"), new Date("2026-01-25T12:00:00Z")], summer: [new Date("2026-07-05T12:00:00Z"), new Date("2026-07-25T12:00:00Z")], transition: [new Date("2026-03-15T12:00:00Z"), new Date("2026-04-10T12:00:00Z")] },
          { tz: "America/New_York", winter: [new Date("2026-01-05T12:00:00Z"), new Date("2026-01-25T12:00:00Z")], summer: [new Date("2026-07-05T12:00:00Z"), new Date("2026-07-25T12:00:00Z")], transition: [new Date("2026-03-01T12:00:00Z"), new Date("2026-03-25T12:00:00Z")] }
        ]) {
          const wLabel = formatImsakiyahTimezoneAr(tzCase.tz, tzCase.winter);
          const sLabel = formatImsakiyahTimezoneAr(tzCase.tz, tzCase.summer);
          const tLabel = formatImsakiyahTimezoneAr(tzCase.tz, tzCase.transition);
          assert(wLabel !== sLabel, `${tzCase.tz} winter (${wLabel}) and summer (${sLabel}) timezone labels must differ`);
          assert(!wLabel.includes(" / ") && !sLabel.includes(" / "), `${tzCase.tz} single-season month must not join two labels`);
          assert(tLabel === `${wLabel} / ${sLabel}`, `${tzCase.tz} DST transition month must join both labels with ' / ' (got '${tLabel}')`);
        }

        // Verify #imsakiyahMeta updates timezone label when switching between winter and summer Hijri months in London
        state.coords = { lat: 51.5074, lng: -0.1278 };
        state.location = { lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", tz: "Europe/London", source: "manual" };
        state.cityTimeZone = "Europe/London";
        state.calcSettings = { ...DEFAULT_CALC_SETTINGS, method: "Jafari" };
        state.activeModal = { isMonthlyTimetable: true, year: 1447, month: 7 }; // Rajab 1447 (Dec 2025 / Jan 2026 — GMT)
        lazyHooks.renderMonthlyTimetableBody();
        const winterMetaHtml = metaEl.innerHTML;
        const londonWinterLabel = formatImsakiyahTimezoneAr("Europe/London", new Date("2026-01-10T12:00:00Z"));
        assert(winterMetaHtml.includes(londonWinterLabel), `London winter #imsakiyahMeta must show ${londonWinterLabel}`);

        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 1 }; // Muharram 1448 (Jun/Jul 2026 — BST)
        lazyHooks.renderMonthlyTimetableBody();
        const summerMetaHtml = metaEl.innerHTML;
        const londonSummerLabel = formatImsakiyahTimezoneAr("Europe/London", new Date("2026-07-01T12:00:00Z"));
        assert(summerMetaHtml.includes(londonSummerLabel) && summerMetaHtml !== winterMetaHtml,
          `London summer #imsakiyahMeta must update to ${londonSummerLabel}`);

        // 10e. Occasion rows omit weekday name while regular, Ramadan obligatory, and weekly-only rows preserve dowShort
        const parseRowDayLabels = html => {
          const rows = [];
          const trRe = /<tr([^>]*)>[\s\S]*?<td class="imsakiyah-day-cell"><div class="imsakiyah-day-main"><span>([^<]+)<\/span>([\s\S]*?)<\/div>([\s\S]*?)<\/td>/g;
          let m;
          while ((m = trRe.exec(html)) !== null) {
            rows.push({
              trAttrs: m[1],
              dayLabel: m[2].trim(),
              dayMainRest: m[3],
              fastingHtml: m[4]
            });
          }
          return rows;
        };
        const hasDowName = label => DOW_NAMES.some(d => d && label.includes(d));

        // Rajab 1448 AH: has distinctive recommended fasting occasions, weekly-only fasts, and regular days
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 };
        lazyHooks.renderMonthlyTimetableBody();
        const rajabRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(rajabRows.length >= 29, `Rajab 1448 AH must render >=29 rows (got ${rajabRows.length})`);
        const occasionRows = rajabRows.filter(r => r.fastingHtml.includes("imsakiyah-fast-badge"));
        const weeklyOnlyRows = rajabRows.filter(r => r.dayMainRest.includes("imsakiyah-fast-cue"));
        const regularRows = rajabRows.filter(r => !r.trAttrs.includes("is-fasting-"));
        assert(occasionRows.length >= 5, `Rajab 1448 AH must include >=5 fasting occasion rows (got ${occasionRows.length})`);
        assert(weeklyOnlyRows.length >= 1, `Rajab 1448 AH must include weekly-only fasting rows (got ${weeklyOnlyRows.length})`);
        assert(regularRows.length >= 10, `Rajab 1448 AH must include regular rows (got ${regularRows.length})`);
        for (const r of occasionRows) {
          assert(
            /^\d+$/.test(r.dayLabel) && !hasDowName(r.dayLabel),
            `Rajab occasion row must omit weekday name and show only Hijri day number (got "${r.dayLabel}")`
          );
          assert(
            !r.dayMainRest.includes("imsakiyah-fast-cue"),
            `Rajab occasion row must not render weekly-only crescent cue alongside occasion badge (day ${r.dayLabel})`
          );
        }
        for (const r of weeklyOnlyRows) {
          assert(
            /^\d+\s+\S+/.test(r.dayLabel) && hasDowName(r.dayLabel),
            `Weekly-only fasting row must preserve weekday name (got "${r.dayLabel}")`
          );
        }
        for (const r of regularRows) {
          assert(
            /^\d+\s+\S+/.test(r.dayLabel) && hasDowName(r.dayLabel),
            `Regular Imsakiyah row must preserve weekday name (got "${r.dayLabel}")`
          );
        }

        // Ramadan 1448 AH: all rows are obligatory fasting and must keep weekday names
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 };
        lazyHooks.renderMonthlyTimetableBody();
        const ramadanRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(ramadanRows.length >= 29, `Ramadan 1448 AH must render >=29 rows (got ${ramadanRows.length})`);
        for (const r of ramadanRows) {
          assert(
            r.trAttrs.includes("is-fasting-obligatory") && /^\d+\s+\S+/.test(r.dayLabel) && hasDowName(r.dayLabel),
            `Ramadan obligatory row must preserve weekday name (got "${r.dayLabel}")`
          );
        }
        }
      );
    }

    }
  );

  // Part 2: Calendar search page rules, removed widgets & responsive search accordions
  {
  const calendarHtml = readText("calendar.html");
  const calendarCss = readText("assets/css/calendar.css");
  const calendarJs = readText("assets/js/pages/calendar.js");

  // 1. Strict user preferences on calendar.html
  assert(!existsSync(repoPath("search.html")), "Must NOT split out a separate search.html page");
  assert(
    calendarHtml.includes("<title>مفاتيح الجنان — بحث</title>"),
    "calendar.html must keep title 'مفاتيح الجنان — بحث'"
  );
  assert(
    /id="nav-calendar"[^>]*href="\/calendar"[\s\S]*?<span class="bottom-nav-label">بحث<\/span>/.test(calendarHtml),
    "#nav-calendar must keep href='/calendar' and label 'بحث'"
  );

  const headerMatch = calendarHtml.match(/<header[^>]*id="appBar"[\s\S]*?<\/header>/);
  const headerHtml = headerMatch ? headerMatch[0] : "";
  assert(!/ic-search|globalSearchBtn|headerSearch/i.test(headerHtml), "Top header must NOT add a Search button");
  assert(
    !/class="[^"]*chip-bar[^"]*"|id="searchChipBar"|id="topFilterChips"/i.test(calendarHtml),
    "calendar.html must NOT add a top multi-chip filter bar"
  );
  assert(calendarHtml.includes('id="searchAllActsLabel">جميع الأعمال</span>'), "calendar.html must keep 'جميع الأعمال' section heading");

  // 2. Complete absence of removed controls & sections
  const removedIds = [
    "openCatsBtn",
    "catModalRoot",
    "catModalDialog",
    "filterTypeList",
    "mobileCatList",
    "filterResetBtn",
    "filterApplyBtn",
    "bodySearchToggle",
    "bodySearchStatus",
    "hijriConverterCard",
    "upcomingOccasionsCard",
    "upcomingOccExportIcsBtn",
    "tab-calendar",
    "calGrid",
    "dayOccList",
    "calendarJumpBtn",
    "calendarBackToSearchBtn"
  ];
  for (const id of removedIds) {
    assert(!calendarHtml.includes(`id="${id}"`), `calendar.html must NOT include removed #${id}`);
  }
  assert(!calendarHtml.includes("البحث في النصوص المحفوظة"), "calendar.html must NOT render 'البحث في النصوص المحفوظة'");
  assert(!calendarHtml.includes("محوّل التاريخ الهجري والميلادي"), "calendar.html must NOT render Hijri-Gregorian converter");
  assert(!calendarHtml.includes("المناسبات القادمة"), "calendar.html must NOT render 'المناسبات القادمة'");
  assert(!calendarJs.includes("renderCalendar(") && !calendarJs.includes("openCatModal(") && !calendarJs.includes("toggleBodyTextSearch("), "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers");

  // 3. Exact DOM order: Search input + تصنيفات dropdown -> الأعمال accordion (nested inside #searchInputSection) -> results (جميع الأعمال)
  assert(!calendarHtml.includes("search-page-title"), "calendar.html must remove the 'بحث' heading/icon above #globalSearchInput");
  const searchCardStartIdx = calendarHtml.indexOf('id="searchInputSection"');
  const searchInputIdx = calendarHtml.indexOf('id="globalSearchInput"');
  const catsIdx = calendarHtml.indexOf('id="searchCatsSection"');
  const actsIdx = calendarHtml.indexOf('id="searchActsSection"');
  const resultsIdx = calendarHtml.indexOf('id="globalSearchGrid"');
  const sidebarCloseIdx = calendarHtml.indexOf("</aside>");
  assert(searchCardStartIdx !== -1 && searchInputIdx !== -1, "calendar.html must include #searchInputSection and #globalSearchInput");
  assert(catsIdx !== -1, "calendar.html must include #searchCatsSection (تصنيفات dropdown)");
  assert(actsIdx !== -1, "calendar.html must include #searchActsSection (الأعمال)");
  assert(resultsIdx !== -1, "calendar.html must include #globalSearchGrid");
  assert(
    searchCardStartIdx < searchInputIdx && searchInputIdx < catsIdx && catsIdx < actsIdx && actsIdx < sidebarCloseIdx && sidebarCloseIdx < resultsIdx,
    "calendar.html DOM order must be: Search card (#globalSearchInput + تصنيفات dropdown -> الأعمال) -> results"
  );
  const searchCardSlice = calendarHtml.slice(searchCardStartIdx, sidebarCloseIdx);
  const catsInSlice = searchCardSlice.indexOf('id="searchCatsSection"');
  const actsInSlice = searchCardSlice.indexOf('id="searchActsSection"');
  const closeBeforeActs = searchCardSlice.slice(0, actsInSlice).includes("</section>");
  assert(
    !closeBeforeActs && catsInSlice > 0 && actsInSlice > catsInSlice,
    "calendar.html must nest #searchCatsSection (dropdown) and #searchActsSection INSIDE #searchInputSection"
  );
  assert(
    calendarHtml.includes('id="searchActsToggle"') &&
    calendarHtml.includes('aria-controls="searchActsPanel"') &&
    calendarHtml.includes('<span class="sidebar-cats-title">الأعمال</span>'),
    "calendar.html must render accessible 'الأعمال' accordion toggle and panel"
  );
  assert(
    calendarHtml.includes('id="searchCatsToggle"') &&
    calendarHtml.includes('aria-controls="searchCatsPanel"') &&
    calendarHtml.includes('class="search-cats-dropdown"') &&
    calendarHtml.includes('أصناف'),
    "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"
  );

  // 4. CSS checks: mobile controls stack at top, 44px+ touch targets, desktop 2-column grid
  assert(
    /body\[data-page="calendar"\]\s+\.shell-sidebar\{[^}]*order:0/.test(calendarCss) &&
    /body\[data-page="calendar"\]\s+\.shell-main\{[^}]*order:0/.test(calendarCss),
    "calendar.css must keep controls stack at the top on mobile (natural DOM order)"
  );
  assert(
    /\.search-accordion-toggle\{[^}]*min-height:48px/.test(calendarCss),
    "calendar.css .search-accordion-toggle must enforce >=44px touch target"
  );
  const desktopMediaIdx = calendarCss.indexOf("@media (min-width:1024px)");
  assert(desktopMediaIdx !== -1, "assets/css/calendar.css must have @media (min-width:1024px) block");
  const desktopCss = desktopMediaIdx !== -1 ? calendarCss.slice(desktopMediaIdx) : "";
  assert(
    /\.search-facet-panel\s+\.cat-list\{[^}]*max-height:none[^}]*overflow-y:visible/.test(desktopCss),
    "calendar.css desktop (>=1024px) .search-facet-panel .cat-list must expand in-flow with max-height:none and overflow-y:visible"
  );
  assert(
    /\.gs-card\{[^}]*min-height:\s*(?:9[2-9]|1\d\d)px/.test(desktopCss),
    "calendar.css desktop (>=1024px) .gs-card must be taller/roomier (>=92px) to balance column height with the sidebar"
  );
  const desktopPageSizeMatch = calendarJs.match(/const\s+GLOBAL_SEARCH_DESKTOP_PAGE_SIZE\s*=\s*(\d+)/);
  assert(
    Boolean(desktopPageSizeMatch) && Number(desktopPageSizeMatch[1]) >= 32,
    "calendar.js must define GLOBAL_SEARCH_DESKTOP_PAGE_SIZE >= 32 for desktop جميع الأعمال"
  );

  // 5. Runtime accordion & categories dropdown checks
  const buildAccordionDoc = () => createMockDocument({
    elements: [
      ["searchActsSection", "section"],
      ["searchActsToggle", "button"],
      ["searchActsPanel", "div"],
      ["searchCatsSection", "div"],
      ["searchCatsToggle", "button"],
      ["searchCatsPanel", "div"]
    ]
  });

  // 5a. Mobile initial (< 1024px): الأعمال closed, تصنيفات dropdown closed; live resize to >= 1024px opens الأعمال while keeping تصنيفات dropdown closed
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: false });
    harness.initSearchAccordions();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchActsPanel").hidden === true, "Mobile (<1024px): 'الأعمال' must be collapsed by default");
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Mobile (<1024px): 'تصنيفات' dropdown must be closed by default");
    assert(harness.listenerCount() === 1, "initSearchAccordions must register a matchMedia(min-width: 1024px) change listener");

    // User clicks 'تصنيفات' dropdown trigger -> opens; clicking again closes
    const catsClick = byId.get("searchCatsToggle").listeners.get("click")?.[0];
    assert(typeof catsClick === "function", "#searchCatsToggle must bind a click handler");
    catsClick({ stopPropagation() {} });
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchCatsPanel").hidden === false, "Clicking #searchCatsToggle must open 'تصنيفات' dropdown");
    catsClick({ stopPropagation() {} });
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Clicking #searchCatsToggle again must close 'تصنيفات' dropdown");

    // Resize to desktop -> untoggled 'الأعمال' auto-opens; resize back to mobile -> auto-closes
    harness.fireViewportChange(true);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Resize to >=1024px must auto-open untoggled 'الأعمال'");
    harness.fireViewportChange(false);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchActsPanel").hidden === true, "Resize to <1024px must auto-close untoggled 'الأعمال'");

    // User manually opens 'الأعمال', resize preserves manual toggle
    const actsClick = byId.get("searchActsToggle").listeners.get("click")?.[0];
    assert(typeof actsClick === "function", "#searchActsToggle must bind a click handler");
    actsClick();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Clicking #searchActsToggle must expand 'الأعمال'");
    harness.fireViewportChange(true);
    harness.fireViewportChange(false);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Manual toggle on 'الأعمال' must be preserved across viewport resize");
  }

  // 5b. Desktop initial (>= 1024px): 'الأعمال' open by default, 'تصنيفات' dropdown closed by default
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: true });
    harness.initSearchAccordions();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Desktop (>=1024px): 'الأعمال' must be open by default");
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Desktop (>=1024px): 'تصنيفات' dropdown must start closed by default");
  }
  }

  return {
    name: "calendar-ux",
    ok: errors.length === 0,
    errors,
    summary: "Day-stepper, Imsakiyah modal performance, and Calendar search accordion & layout rules verified"
  };
}

// === PART 2: Library Search & Deed Picker UX ===
export async function validateLibrarySearchPicker() {
  const { errors, assert } = createAssert();

  // 1. Static preference & constraint checks
  const libraryHtml = readText("library.html");
  const libraryJs = readText("assets/js/pages/library.js");
  const libraryCss = readText("assets/css/library.css");

  assert(libraryHtml.includes("<title>مفاتيح الجنان — محفوظاتي</title>"), "library.html must remain named 'محفوظاتي'");
  assert(libraryHtml.includes('aria-label="محفوظاتي"'), "library.html #tab-library must keep aria-label='محفوظاتي'");

  // Strict preference: NO "قرئ مؤخراً" / Recently Read / Continue Reading shelf
  const forbiddenPatterns = [
    /قرئ\s*مؤخراً/,
    /أكمل\s*القراءة/,
    /recent-?reads/i,
    /recentReads/,
    /continue-?reading/i
  ];
  for (const re of forbiddenPatterns) {
    assert(!re.test(libraryHtml), `library.html must NOT re-add Recently Read / Continue Reading shelf (matched ${re})`);
    assert(!re.test(libraryJs), `assets/js/pages/library.js must NOT re-add Recently Read / Continue Reading shelf (matched ${re})`);
  }

  // Top-left #libraryTotalCount counter pill must be removed (user preference)
  assert(!libraryHtml.includes('id="libraryTotalCount"'), "library.html must NOT include top-left #libraryTotalCount counter pill");
  assert(!libraryCss.includes(".lib-counter-pill"), "assets/css/library.css must NOT include unused .lib-counter-pill rule");

  // Inline search bar & clear button markup
  assert(libraryHtml.includes('id="librarySearchInput"') && /<input[^>]*type="search"[^>]*id="librarySearchInput"/.test(libraryHtml), "library.html must include RTL type='search' #librarySearchInput");
  assert(libraryHtml.includes('id="librarySearchClearBtn"'), "library.html must include #librarySearchClearBtn");
  assert(libraryHtml.includes('id="libraryQuickAddBtn"'), "library.html must include #libraryQuickAddBtn");
  assert(
    /<div class="lib-head-actions">[\s\S]*?id="libraryNewColBtn"[\s\S]*?<\/div>/.test(libraryHtml),
    "library.html must place static #libraryNewColBtn inside .lib-head-actions"
  );
  assert(
    !libraryJs.includes('addBtn.id = "libraryNewColBtn"'),
    "assets/js/pages/library.js must bind static #libraryNewColBtn instead of appending it inside #libraryCollectionBar"
  );
  assert(
    libraryCss.includes(".lib-col-bar.is-overflow-start") &&
    libraryCss.includes(".lib-col-bar.is-overflow-end") &&
    libraryCss.includes("mask-image:") &&
    !libraryCss.includes(".lib-col-add-btn"),
    "assets/css/library.css must define RTL mask-image overflow fades on .lib-col-bar and remove unused .lib-col-add-btn"
  );

  // Wiring checks in library.js
  for (const sym of ["normArSearch", "matchesAllTokens", "showModal", "resetSharedModalState", "toggleItemInCollection"]) {
    assert(libraryJs.includes(sym), `assets/js/pages/library.js must wire ${sym}`);
  }
  const coreAppJs = readText("assets/js/core-app.js");
  assert(
    coreAppJs.includes("options.initialFocusEl"),
    "assets/js/core-app.js showModal() must support options.initialFocusEl"
  );
  assert(
    /renderLibraryTab\(\);\s*closeModal\(\{\s*fallbackFocusTarget:\s*\(\)\s*=>\s*\$\("#libraryRenameColBtn"\)\s*\|\|\s*\$\("#libraryQuickAddBtn"\)\s*\}\);/.test(libraryJs),
    "assets/js/pages/library.js openCollectionNameModal must call renderLibraryTab() before closeModal({ fallbackFocusTarget })"
  );
  assert(
    libraryJs.includes("initialFocusEl: input") && libraryJs.includes("initialFocusEl: searchInput"),
    "assets/js/pages/library.js must pass initialFocusEl to showModal in openCollectionNameModal and openCollectionDeedPickerModal"
  );

  // 44px touch targets & shared .sbar reuse in base.css / library.css
  const baseCss = readText("assets/css/base.css");
  assert(
    /<div class="sbar lib-sbar"[^>]*role="search"/.test(libraryHtml),
    "library.html must reuse shared .sbar (.sbar.lib-sbar) for the main search bar"
  );
  assert(
    /<div class="sbar lib-picker-search-wrap"[^>]*role="search"/.test(libraryJs),
    "assets/js/pages/library.js must reuse shared .sbar (.sbar.lib-picker-search-wrap) for the picker search bar"
  );
  assert(
    !/\.lib-search-/.test(libraryCss),
    "assets/css/library.css must not duplicate .lib-search-* rules"
  );
  assert(/\.sbar input\{[^}]*min-height:44px/.test(baseCss), "assets/css/base.css .sbar input must enforce 44px minimum touch target");
  assert(/\.icon-btn\{[^}]*width:44px[^}]*height:44px/.test(baseCss), "assets/css/base.css .icon-btn must enforce 44px minimum touch target");
  assert(
    /\.lib-picker-list\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/.test(libraryCss),
    "assets/css/library.css must set flex-shrink:0 on .lib-picker-list>* so wrapped picker rows never clip vertically"
  );
  assert(/\.lib-picker-item\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-item must enforce 44px minimum touch target");
  assert(/\.lib-picker-more-btn\{[^}]*min-height:44px/.test(libraryCss), ".lib-picker-more-btn must enforce 44px minimum touch target");
  assert(
    /\.lib-grouped-grid\s+\.two-col-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(libraryCss) &&
    !/media\s*\(max-width:\s*519px\)\s*\{[^}]*\.lib-grouped-grid\s+\.two-col-grid/.test(libraryCss),
    "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"
  );
  assert(
    /\.lib-grouped-grid\s+\.card-remove-btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px[^}]*overflow:\s*visible/.test(libraryCss) &&
    /\.lib-grouped-grid\s+\.card-remove-btn::after\s*\{[^}]*inset:\s*-6px/.test(libraryCss),
    "assets/css/library.css must style .card-remove-btn as a compact 32x32 button with overflow:visible and a ::after inset:-6px 44x44 touch target"
  );
  assert(
    /\.lib-grouped-grid\s+\.lib-card-wrap\s*\{[^}]*content-visibility:\s*auto[^}]*contain-intrinsic-size:\s*auto\s+108px/.test(libraryCss),
    "assets/css/library.css must set content-visibility:auto and contain-intrinsic-size:auto 108px on .lib-grouped-grid .lib-card-wrap"
  );
  assert(
    LIBRARY_GRID_PAGE_SIZE === 16,
    `LIBRARY_GRID_PAGE_SIZE must be 16 (got ${LIBRARY_GRID_PAGE_SIZE})`
  );
  const deedModalJs = readText("assets/js/deed-modal.js");
  assert(
    deedModalJs.includes("renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)"),
    "assets/js/deed-modal.js must pass prog as progOverride to renderProgressBadgeHtml"
  );
  assert(
    !libraryJs.includes("verify-badge"),
    "assets/js/pages/library.js must not load verify-badge styles when library cards omit verification badges"
  );
  const calendarCss = readText("assets/css/calendar.css");
  assert(
    !calendarCss.includes(".lib-grouped-grid"),
    "assets/css/calendar.css must NOT contain orphaned .lib-grouped-grid selector"
  );
  assert(
    /@media\s*\(max-width:\s*520px\)\s*\{[^}]*\.gs-grid\s*\{\s*grid-template-columns:\s*1fr\s*\}/.test(calendarCss),
    "assets/css/calendar.css must retain .gs-grid{grid-template-columns:1fr} inside @media (max-width:520px)"
  );

  // 2. Runtime behavior checks
  withMockEnv(
    {
      globalKeys: ["document", "localStorage", "requestAnimationFrame", "ResizeObserver", "window"],
      state: [
        "data", "dataById", "dataLoaded", "collections", "bookmarks",
        "activeLibraryCollectionId", "activeTab", "renderedTabs"
      ],
      cleanup() {
        setLibrarySearchQuery("");
      }
    },
    ({ setGlobal }) => {
    const ls = createMockStorage();
    const { byId, dynamicEls, doc } = createMockDocument({
    page: "library",
    elements: [
      ["libraryQuickAddBtn", "button"],
      ["libraryNewColBtn", "button"],
      ["libraryCollectionBar", "div"],
      ["libraryCollectionManage", "div", { hidden: true }],
      ["librarySearchInput", "input"],
      ["librarySearchClearBtn", "button", { hidden: true }],
      ["libraryCollectionGrid", "div"],
      ["modalRoot", "div", { hidden: true }],
      ["modalDialog", "div"],
      ["dlgTitle", "h3"],
      ["dlgBody", "div"],
      ["dlgCloseBtn", "button"],
      ["dlgSourceBtn", "button", { hidden: true }],
      ["dlgSourcePopover", "div", { hidden: true }],
      ["notifPopover", "div", { hidden: true }],
      ["notifBtn", "button"],
      ["readerView", "div", { hidden: true }],
      ["snack", "div", { hidden: true }],
      ["snackIcon", "svg"],
      ["snackMsg", "span"],
      ["snackActionBtn", "button", { hidden: true }],
      ["a11yStatus", "div"]
    ],
    treeRoots: ["libraryCollectionBar"],
    dynamicIds: [
      "libPickerSearchInput",
      "libPickerSearchClearBtn",
      "libPickerSelectedCount",
      "libPickerList",
      "libPickerFooter",
      "libPickerCount",
      "libPickerMoreBtn",
      "libPickerDoneBtn",
      "libraryRenameColBtn",
      "libraryDeleteColBtn",
      "libraryEmptyAddDeedsBtn",
      "libraryEmptyShowAllBtn",
      "libraryEmptyNewColBtn",
      "librarySearchResetBtn",
      "librarySearchPickerBtn"
    ],
    dynamicContainers: ["dlgBody", "libraryCollectionManage", "libraryCollectionGrid"],
    elementOptions: {
      querySelector(_el, sel) {
        if (sel === ".lib-picker-item-check") return createMockElement("span");
        return undefined;
      }
    }
  });
    const rafQueue = [];
    const flushRaf = () => {
      while (rafQueue.length) rafQueue.shift()();
    };
    const resizeObservers = [];
    class MockResizeObserver {
      constructor(cb) {
        this.cb = cb;
        this.observed = [];
        this.disconnected = false;
        resizeObservers.push(this);
      }
      observe(el) {
        this.observed.push(el);
      }
      disconnect() {
        this.disconnected = true;
      }
      trigger() {
        if (!this.disconnected) this.cb();
      }
    }
    const windowListeners = new Map();
    setGlobal("localStorage", ls);
    setGlobal("document", doc);
    const rafImpl = cb => { rafQueue.push(cb); return rafQueue.length; };
    setGlobal("requestAnimationFrame", rafImpl);
    setGlobal("ResizeObserver", MockResizeObserver);
    setGlobal("window", {
      addEventListener(type, fn, opts) {
        if (!windowListeners.has(type)) windowListeners.set(type, []);
        windowListeners.get(type).push({ fn, opts });
      }
    });

    // Build 20 publishable catalog items so picker pagination (15/page) is exercised
    const sampleItems = [
      { id: 51, title: "دُعَاءُ كُمَيْل", type: "أدعية", main: "ليلة الجمعة", about: "دعاء معروف يقرأ ليلة الجمعة", entry_kind: "practice", content_status: "complete" },
      { id: 52, title: "زِيَارَةُ عَاشُورَاء", type: "زيارات", main: "زيارات الإمام الحسين", about: "زيارة مأثورة للإمام الحسين عليه السلام", entry_kind: "practice", content_status: "complete" },
      { id: 53, title: "تَعْقِيبُ صَلَاةِ الفَجْر", type: "تعقيبات", main: "التعقيبات", about: "تعقيب بعد صلاة الصبح", entry_kind: "practice", content_status: "complete" }
    ];
    for (let i = 4; i <= 20; i++) {
      sampleItems.push({
        id: 100 + i,
        title: `دعاء يومي رقم ${i}`,
        type: "أدعية",
        main: "الأدعية اليومية",
        about: `وصف عمل رقم ${i}`,
        entry_kind: "practice",
        content_status: "complete"
      });
    }
    precomputeSearchFields(sampleItems);

    state.data = sampleItems;
    state.dataById = new Map(sampleItems.map(it => [Number(it.id), it]));
    state.dataLoaded = true;
    state.activeTab = "library";
    state.renderedTabs.library = true;
    state.activeLibraryCollectionId = "all";
    state.collections = [
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51] }
    ];
    state.bookmarks = [51, 52, 53];
    ls.setItem(COLLECTIONS_KEY, JSON.stringify(state.collections));
    setLibrarySearchQuery("");

    // 2a. Initial render groups saved items by act type (3 distinct types)
    renderLibraryTab();
    flushRaf();
    const grid = byId.get("libraryCollectionGrid");
    const colBar = byId.get("libraryCollectionBar");
    const newColBtn = byId.get("libraryNewColBtn");
    assert(colBar.children[0].innerHTML.includes(">3<"), `Expected 'الكل' chip count 3, got ${colBar.children[0].innerHTML}`);
    assert(grid.children.length === 3 && grid.children.every(c => c.classList.contains("lib-type-group")), "Saved items must remain grouped by act type (.lib-type-group)");
    assert(byId.get("librarySearchClearBtn").hidden === true, "Clear button must be hidden when search query is empty");
    assert(
      colBar.children.length === 3 && colBar.children.every(c => c.id !== "libraryNewColBtn"),
      `#libraryCollectionBar must render only collection chips (expected 3, got ${colBar.children.length})`
    );
    assert(typeof newColBtn.onclick === "function", "Static #libraryNewColBtn must be wired to openCreateCollectionModal");
    assert(
      resizeObservers.length === 1 && resizeObservers[0].observed.includes(colBar),
      "bindCollectionBarOverflow must attach a single ResizeObserver on #libraryCollectionBar"
    );
    assert(
      !windowListeners.has("resize"),
      "bindCollectionBarOverflow must not attach window.resize when ResizeObserver is available"
    );

    // 2a-perf. Verify DOM writes complete before rAF geometry reads and bursts coalesce per frame
    let geomScrollW = 520;
    let geomClientW = 280;
    let geomScrollL = 0;
    let geomReadCount = 0;
    Object.defineProperties(colBar, {
      scrollWidth: {
        configurable: true,
        get() { geomReadCount += 1; return geomScrollW; },
        set(v) { geomScrollW = v; }
      },
      clientWidth: {
        configurable: true,
        get() { geomReadCount += 1; return geomClientW; },
        set(v) { geomClientW = v; }
      },
      scrollLeft: {
        configurable: true,
        get() { geomReadCount += 1; return geomScrollL; },
        set(v) { geomScrollL = v; }
      }
    });

    geomReadCount = 0;
    renderLibraryTab();
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `renderLibraryTab must finish all DOM writes before reading colBar geometry (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    const activeChipAfterRender = colBar.children.find(c => c.classList.contains("active"));
    assert(
      activeChipAfterRender && activeChipAfterRender.scrollIntoViewCalls === 0,
      "renderLibraryTab must defer activeChip.scrollIntoView until the post-render rAF callback"
    );
    flushRaf();
    assert(
      geomReadCount === 3 && activeChipAfterRender.scrollIntoViewCalls === 1,
      `Post-render rAF must perform 3 geometry reads and 1 scrollIntoView (reads=${geomReadCount}, scrollIntoView=${activeChipAfterRender?.scrollIntoViewCalls})`
    );
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle .is-overflow-end when overflowing at scrollLeft=0"
    );

    // Scroll burst (10 events) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -120;
    for (let i = 0; i < 10; i++) {
      for (const fn of (colBar.listeners.get("scroll") || [])) fn();
    }
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `Scroll burst must coalesce to 1 rAF with 0 synchronous geometry reads (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    flushRaf();
    assert(
      geomReadCount === 3,
      `Coalesced scroll burst must execute 1 updateCollectionBarOverflow pass (3 reads, got ${geomReadCount})`
    );
    assert(
      colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle both overflow fade classes while scrolled mid-bar in RTL"
    );

    // ResizeObserver burst (10 triggers) coalesces into 1 rAF update
    geomReadCount = 0;
    colBar.scrollLeft = -240;
    for (let i = 0; i < 10; i++) {
      resizeObservers[0].trigger();
    }
    assert(
      geomReadCount === 0 && rafQueue.length === 1,
      `ResizeObserver burst must coalesce to 1 rAF (reads=${geomReadCount}, raf=${rafQueue.length})`
    );
    flushRaf();
    assert(
      geomReadCount === 3 && colBar.classList.contains("is-overflow-start") && !colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle only .is-overflow-start when scrolled to the trailing edge in RTL"
    );

    // Threshold check (offset <= 2 does not set is-overflow-start)
    colBar.scrollLeft = -2;
    resizeObservers[0].trigger();
    flushRaf();
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must keep RTL 2px overflow threshold intact"
    );

    // Disconnected stale activeChip must be skipped on flush
    renderLibraryTab();
    const staleChip = colBar.children.find(c => c.classList.contains("active"));
    staleChip.remove();
    flushRaf();
    assert(
      staleChip.scrollIntoViewCalls === 0,
      "Disconnected activeChip (isConnected === false) must not call scrollIntoView in rAF flush"
    );
    setGlobal("window", undefined);

    // 2b. Inline Arabic-normalized search (unvocalized + taa marbuta variant)
    const filteredDirect = filterLibraryItems(sampleItems.slice(0, 3), "زياره عاشوراء");
    assert(filteredDirect.length === 1 && filteredDirect[0].id === 52, "filterLibraryItems must match diacritic/taa-marbuta normalized Arabic");

    const searchInput = byId.get("librarySearchInput");
    const initialDuaGroup = grid.children.find(g => g.children[0]?.innerHTML?.includes("أدعية"));
    const initialKumaylCard = initialDuaGroup ? initialDuaGroup.children[1]?.children?.[0] : null;
    assert(Boolean(initialKumaylCard), "Initial render must produce a card node for Dua Kumayl");
    searchInput.value = "دعاء كميل";
    searchInput.oninput({ target: searchInput });
    assert(getLibrarySearchQuery() === "دعاء كميل", "Search input handler must update librarySearchQuery");
    assert(byId.get("librarySearchClearBtn").hidden === false, "Clear button must be visible for non-empty query");
    assert(grid.children.length === 1 && grid.children[0].classList.contains("lib-type-group"), "Filtered results must remain grouped by act type");
    const reusedKumaylCard = grid.children[0]?.children?.[1]?.children?.[0];
    assert(
      reusedKumaylCard === initialKumaylCard,
      "gridOnly search update must reuse the cached .lib-card-wrap DOM node instead of rebuilding it"
    );
    const groupNodeBeforeNoop = grid.children[0];
    renderLibraryTab({ gridOnly: true });
    assert(
      grid.children[0] === groupNodeBeforeNoop,
      "Unchanged gridOnly slice signature must skip rebuilding group DOM nodes"
    );

    // 2c. Zero-matches search renders clean Arabic empty state with reset & picker buttons
    searchInput.value = "نص غير موجود نهائيا";
    searchInput.oninput({ target: searchInput });
    assert(grid.innerHTML.includes('id="librarySearchNoMatches"'), "Zero-match search must render #librarySearchNoMatches");
    assert(grid.innerHTML.includes('id="librarySearchResetBtn"'), "Zero-match search must include clear search button");
    assert(grid.innerHTML.includes('id="librarySearchPickerBtn"'), "Zero-match search must include open deed picker button");

    // 2d. Clear search button restores full collection and focuses #librarySearchInput
    const prevFocus = searchInput.focusCalls;
    byId.get("librarySearchClearBtn").click();
    assert(getLibrarySearchQuery() === "", "Clear button must reset search query");
    assert(grid.children.length === 3, "Clear button must restore all 3 saved item groups");
    assert(searchInput.focusCalls > prevFocus, "Clear button must restore focus to #librarySearchInput");

    // 2e. Custom collection manage bar omits duplicate #libraryAddDeedsBtn and keeps rename/delete
    state.activeLibraryCollectionId = "col-friday";
    renderLibraryTab();
    flushRaf();
    assert(byId.get("libraryCollectionManage").hidden === false, "Custom collection must show #libraryCollectionManage");
    assert(!byId.get("libraryCollectionManage").innerHTML.includes('id="libraryAddDeedsBtn"'), "Custom collection manage bar must NOT include duplicate #libraryAddDeedsBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryRenameColBtn"'), "Custom collection manage bar must keep #libraryRenameColBtn");
    assert(byId.get("libraryCollectionManage").innerHTML.includes('id="libraryDeleteColBtn"'), "Custom collection manage bar must keep #libraryDeleteColBtn");

    // 2e-fallback. Early-return path + Node/no-rAF & no-ResizeObserver fallback
    const fallbackWinListeners = new Map();
    setGlobal("requestAnimationFrame", undefined);
    setGlobal("ResizeObserver", undefined);
    setGlobal("window", {
      addEventListener(type, fn, opts) {
        if (!fallbackWinListeners.has(type)) fallbackWinListeners.set(type, []);
        fallbackWinListeners.get(type).push({ fn, opts });
      }
    });
    colBar.scrollLeft = -120;
    // Trigger empty-collection early-return path via a temporary empty collection
    state.collections.push({ id: "col-empty-test", name: "فارغة", isDefault: false, items: [] });
    state.activeLibraryCollectionId = "col-empty-test";
    renderLibraryTab();
    assert(
      colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "Early-return renderLibraryTab path must still sync collection bar overflow when requestAnimationFrame is absent"
    );
    assert(
      (fallbackWinListeners.get("resize") || []).length === 1,
      "bindCollectionBarOverflow must bind window.resize fallback when ResizeObserver is absent"
    );
    colBar.scrollLeft = 0;
    fallbackWinListeners.get("resize")[0].fn();
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "window.resize fallback must update overflow classes cleanly"
    );
    state.collections.pop();
    state.activeLibraryCollectionId = "col-friday";
    setGlobal("window", undefined);
    setGlobal("requestAnimationFrame", rafImpl);
    setGlobal("ResizeObserver", MockResizeObserver);
    renderLibraryTab();
    flushRaf();

    // 2f. Inline Collection Deed Picker modal: pagination (15/page + عرض المزيد), search, and toggleItemInCollection
    const dlgCloseFocusBefore = byId.get("dlgCloseBtn").focusCalls;
    openCollectionDeedPickerModal(state.collections[1], byId.get("libraryQuickAddBtn"));
    assert(byId.get("modalRoot").hidden === false, "openCollectionDeedPickerModal must open shared modal via showModal");
    while (rafQueue.length) rafQueue.shift()();
    const pickerSearchInitial = dynamicEls.get("libPickerSearchInput");
    assert(
      pickerSearchInitial.focusCalls > 0 && byId.get("dlgCloseBtn").focusCalls === dlgCloseFocusBefore,
      "showModal with initialFocusEl must focus #libPickerSearchInput instead of #dlgCloseBtn"
    );
    const pickerList = dynamicEls.get("libPickerList");
    const pickerMoreBtn = dynamicEls.get("libPickerMoreBtn");
    assert(pickerList.children.length === DEED_PICKER_PAGE_SIZE, `Expected first page to show ${DEED_PICKER_PAGE_SIZE} items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === false, "Picker with 20 items must show 'عرض المزيد' button");

    // Load more -> shows all 20 items
    pickerMoreBtn.click();
    assert(pickerList.children.length === 20, `Expected 'عرض المزيد' to load all 20 items, got ${pickerList.children.length}`);
    assert(pickerMoreBtn.hidden === true, "'عرض المزيد' button must hide once all items are shown");

    // Search inside picker for زياره عاشوراء -> toggle membership in col-friday
    const pickerSearch = dynamicEls.get("libPickerSearchInput");
    pickerSearch.value = "زياره عاشوراء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 1, `Expected 1 picker match for 'زياره عاشوراء', got ${pickerList.children.length}`);
    const ashuraRow = pickerList.children[0];
    assert(ashuraRow.getAttribute("aria-checked") === "false", "Ziyarat Ashura should start unchecked in col-friday");
    ashuraRow.click();
    assert(ashuraRow.getAttribute("aria-checked") === "true", "Clicking picker row must check item");
    const persistedCols = JSON.parse(ls.getItem(COLLECTIONS_KEY) || "[]");
    const persistedFriday = persistedCols.find(c => c.id === "col-friday");
    assert(persistedFriday && persistedFriday.items.includes(52), "Toggling item in picker must persist to localStorage immediately");
    assert(dynamicEls.get("libPickerSelectedCount").textContent === "في المجموعة: 2", "Toggling item in picker must update picker selected count live");

    // 2g. Cross-tab storage sync preserves zero write-backs and updates library
    ls.resetWriteCount();
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51, 52, 53] }
    ]));
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    while (rafQueue.length) rafQueue.shift()();
    assert(ls.getWriteCount() === 0, `Cross-tab storage sync must not write back (writes=${ls.getWriteCount()})`);
    assert(colBar.children[2].innerHTML.includes(">3<"), "Cross-tab storage sync must re-render active collection chip count to 3");
    }
  );

  return {
    ok: errors.length === 0,
    name: "library-search-picker",
    summary: "No Recently Read shelf re-added, inline RTL Arabic search + grouped results + zero-match empty state, paginated Collection Deed Picker (15/page + toggleItemInCollection), and cross-tab sync verified",
    errors
  };
}

// === PART 3: Home Deed Search & Filter Toolbar UX ===
function toHomeDeed(item) {
  return {
    id: `m-${item.id}`,
    name: item.title || "",
    kind: item.type || "",
    rawItem: item
  };
}

function getExpectedDrawerHay(deed) {
  const parts = [];
  if (deed.kind) parts.push(deed.kind);
  const label = deed.rawItem && deed.rawItem.execution_window && deed.rawItem.execution_window.label_ar;
  if (label) parts.push(String(label).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660)));
  return normArSearch(`${deed.name || ""} ${parts.join(" • ")}`);
}

function reconcileChildOrder(parent, desiredChildren) {
  parent.children = [...desiredChildren];
  for (const child of desiredChildren) {
    if (child && typeof child === "object") child.parentNode = parent;
  }
}

export async function validateHomeDeedSearch(datasets) {
  const { errors, assert } = createAssert();

  // 1. Static architecture & lazy-loading guardrails
  const timesJs = readText("assets/js/pages/times.js");
  const timesInteractionsJs = readText("assets/js/pages/times-interactions.js");
  const timesInteractionsMinJs = readText("assets/js/pages/times-interactions.min.js");

  assert(
    !/import\s+[\s\S]*?search-helpers\.js/.test(timesJs) &&
    !timesJs.includes("search-helpers.js"),
    "times.js must NOT import search-helpers.js directly"
  );
  assert(
    !/^\s*import\s+[^(\n]*search-helpers\.js/m.test(timesInteractionsJs),
    "times-interactions.js must NOT statically import search-helpers.js"
  );
  assert(
    timesInteractionsJs.includes('import("../search-helpers.js")') &&
    /export function loadSearchHelpersModule\(\)[\s\S]*?searchHelpersModPromise = null;/.test(timesInteractionsJs),
    "times-interactions.js must lazily load ../search-helpers.js via cached loadSearchHelpersModule() that resets on rejection"
  );
  assert(
    /searchInput\.onfocus\s*=\s*\(\)\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/.test(timesInteractionsJs) &&
    /searchInput\.oninput\s*=\s*e\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/.test(timesInteractionsJs),
    "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on both search input focus and input events"
  );
  assert(
    timesInteractionsMinJs.includes('import("../search-helpers.min.js")') &&
    !timesInteractionsMinJs.includes('import("../search-helpers.js")'),
    "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"
  );
  assert(
    timesJs.includes("timesInteractionsMod.compileHomeDeedQuery") &&
    timesJs.includes("timesInteractionsMod.matchesHomeDeedQuery"),
    "syncAnytimeShelf() in times.js must delegate shelf query matching to timesInteractionsMod.compileHomeDeedQuery / matchesHomeDeedQuery"
  );
  assert(
    !timesInteractionsJs.includes("getDrawerDeedSearchHay(deed).includes(") &&
    !timesJs.includes("!hay.includes(shelfQuery)"),
    "Home drawer and daily shelf search must not fall back to literal contiguous .includes(query)"
  );
  assert(
    typeof WorshipSchedule.getDailyUntimedSectionLabel === "function" &&
    typeof WorshipSchedule.getShelfDeedRecurrencePill === "function" &&
    typeof WorshipSchedule.formatShelfDeedSearchMeta === "function",
    "WorshipSchedule must export getDailyUntimedSectionLabel, getShelfDeedRecurrencePill, and formatShelfDeedSearchMeta"
  );
  assert(
    timesJs.includes("WorshipSchedule.formatShelfDeedSearchMeta(deed)") &&
    timesJs.includes("WorshipSchedule.getShelfDeedRecurrencePill(deed)") &&
    !timesJs.includes('deed.isMonthly ? "شهري"'),
    "times.js must delegate pre-lazy shelf search metadata and recurrence pills to WorshipSchedule helpers"
  );
  assert(
    timesInteractionsJs.includes("WorshipSchedule.formatShelfDeedSearchMeta(deed)"),
    "times-interactions.js getShelfDeedSearchHay() must delegate metadata formatting to WorshipSchedule.formatShelfDeedSearchMeta(deed)"
  );

  // 2. Lazy-load fallback-to-upgrade path (must run BEFORE loadSearchHelpersModule() resolves)
  const homeIndex = datasets?.homeIndex ?? readJson("data/mafatih_home_index.json");
  const allDeeds = homeIndex.map(toHomeDeed);
  const ahdDeed = allDeeds.find(d => normArSearch(d.name).includes("عهد"));
  const dhuhrTaqibDeed = allDeeds.find(d => normArSearch(d.name) === normArSearch("تعقيب صلاة الظهر"));
  const fillerDeeds = allDeeds.filter(d => d !== ahdDeed && d !== dhuhrTaqibDeed).slice(0, 6);
  assert(Boolean(ahdDeed) && Boolean(dhuhrTaqibDeed) && fillerDeeds.length === 6, "Test fixture deeds (عهد, تعقيب صلاة الظهر, and 6 fillers) must exist in data/mafatih_home_index.json");

  const drawerDeeds = [ahdDeed, dhuhrTaqibDeed, ...fillerDeeds];
  const toolbarPartsByBar = new WeakMap();
  const { doc: mockDoc } = createMockDocument({
    page: "times",
    elements: [],
    elementOptions: {
      querySelector(el, sel) {
        if (sel === ".w-drawer-search-input" || sel === ".w-drawer-clear-btn" || sel === ".w-drawer-filter-chip") {
          let parts = toolbarPartsByBar.get(el);
          if (!parts) {
            parts = {
              ".w-drawer-search-input": createMockElement("input"),
              ".w-drawer-clear-btn": createMockElement("button"),
              ".w-drawer-filter-chip": createMockElement("button")
            };
            toolbarPartsByBar.set(el, parts);
          }
          return parts[sel];
        }
        return undefined;
      }
    }
  });
  const origCreateElement = mockDoc.createElement.bind(mockDoc);
  mockDoc.createElement = tag => {
    const node = origCreateElement(tag);
    if (String(tag).toLowerCase() === "template") {
      const iconEl = origCreateElement("svg");
      iconEl.cloneNode = () => origCreateElement("svg");
      node.content = { firstElementChild: iconEl };
    }
    return node;
  };

  await withMockEnv({ globals: { document: mockDoc, localStorage: createMockStorage() } }, async () => {
    // 2a. Fallback multi-token matching before search-helpers.js resolves
    const pendingMultiToken = compileHomeDeedQuery("تعقيب الظهر");
    assert(
      Boolean(pendingMultiToken) && pendingMultiToken.pending === true && pendingMultiToken.spec === null,
      "compileHomeDeedQuery() must return a pending fallback query while search-helpers.js is in flight"
    );
    assert(
      matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "drawer") === true,
      "Pending multi-token fallback must match non-contiguous tokens ('تعقيب الظهر' -> 'تعقيب صلاة الظهر')"
    );
    assert(
      matchesHomeDeedQuery(dhuhrTaqibDeed, pendingMultiToken, "shelf") === true,
      "Pending multi-token fallback must also work on the shelf surface"
    );

    // 2b. populateDrawerList() upgrades from fallback empty state to full definite-article match on onReady
    const panelEl = mockDoc.createElement("div");
    panelEl.hidden = false;
    const listEl = mockDoc.createElement("ul");
    panelEl.appendChild(listEl);
    mockDoc.body.appendChild(panelEl);
    const triggerBtn = mockDoc.createElement("button");
    const filterState = { query: "دعاء العهد", remainingOnly: false };
    const worshipRenderState = { openDrawers: new Set(["dhuhr"]) };
    const drawerCtx = {
      worshipRenderState,
      getDrawerDeedId: d => d.id,
      getDrawerFilterState: () => filterState,
      transitionContainerSafely: (_c, fn) => fn(),
      reconcileChildOrder,
      openTimesDeed: () => {}
    };

    populateDrawerList(panelEl, listEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "dhuhr" }, drawerCtx);
    const initialHasEmpty = listEl.children.length === 1 && listEl.children[0].className === "w-drawer-empty";
    assert(
      initialHasEmpty,
      "Before search-helpers.js resolves, 'دعاء العهد' against 'دعاء عهد' renders fallback empty state"
    );

    // Also test stale-query guard on a closed drawer before awaiting resolution
    const closedPanelEl = mockDoc.createElement("div");
    closedPanelEl.hidden = false;
    const closedListEl = mockDoc.createElement("ul");
    closedPanelEl.appendChild(closedListEl);
    mockDoc.body.appendChild(closedPanelEl);
    const closedFilter = { query: "دعاء العهد", remainingOnly: false };
    const closedRenderState = { openDrawers: new Set(["closed_station"]) };
    populateDrawerList(closedPanelEl, closedListEl, drawerDeeds, triggerBtn, { dateKey: "1447-07-01", stationId: "closed_station" }, {
      ...drawerCtx,
      worshipRenderState: closedRenderState,
      getDrawerFilterState: () => closedFilter
    });
    // Close drawer before module resolves
    closedRenderState.openDrawers.delete("closed_station");

    // Wait for lazy search-helpers.js promise & microtasks to flush
    const loadedMod = await loadSearchHelpersModule();
    assert(Boolean(loadedMod && typeof loadedMod.getSearchQuerySpec === "function"), "loadSearchHelpersModule() must resolve with search-helpers.js exports");
    await new Promise(resolve => setTimeout(resolve, 0));

    const upgradedRows = listEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(
      upgradedRows.some(r => r._refs && r._refs.itemId === ahdDeed.id),
      "onReady must automatically re-filter open drawer with full definite-article matching ('دعاء العهد' -> 'دعاء عهد')"
    );
    const closedRows = closedListEl.children.filter(c => c.className === "w-drawer-item-row");
    assert(
      closedRows.length === 0,
      "onReady must NOT re-render a drawer that was closed while search-helpers.js was loading"
    );

    // 2c. Toolbar focus & input warm-up wiring
    const tbContainer = mockDoc.createElement("div");
    const tbBefore = mockDoc.createElement("ul");
    tbContainer.appendChild(tbBefore);
    const tbFilter = { query: "", remainingOnly: false };
    let onChangeCount = 0;
    const bar = syncDeedFilterToolbar(tbContainer, tbBefore, true, tbFilter, {
      placeholder: "بحث...",
      ariaLabel: "بحث",
      onChange: () => { onChangeCount++; }
    });
    const input = bar && bar.querySelector(".w-drawer-search-input");
    assert(
      Boolean(input && typeof input.onfocus === "function" && typeof input.oninput === "function"),
      "syncDeedFilterToolbar() must attach onfocus and oninput handlers to .w-drawer-search-input"
    );
    if (input) {
      input.onfocus();
      input.oninput({ target: { value: "دعاء العهد" } });
      assert(tbFilter.query === "دعاء العهد", "searchInput.oninput must update filterState.query");
      bar._debouncedNotify?.cancel?.();
    }
    assert(onChangeCount === 0, "searchInput.oninput must stay debounced (not fire synchronously)");
  });

  // 3. Full parity checks against assets/js/search-helpers.js on all 269 Home index deeds
  const requiredQueries = [
    // Multi-word & definite-article queries from specification
    { q: "دعاء العهد", expectMin: 1, label: "definite-article" },
    { q: "تعقيب الظهر", expectMin: 1, label: "multi-word intervening" },
    { q: "دعاء النوم", expectMin: 1, label: "multi-word sleep" },
    { q: "دعاء المنام", expectMin: 1, label: "synonym+multi-word sleep" },
    { q: "دعاء رجب", expectMin: 1, label: "multi-word month" },
    { q: "دعاء الصباح", expectMin: 1, label: "multi-word morning" },
    // Proclitic variants
    { q: "بالصباح", expectMin: 1, label: "proclitic ب+ال" },
    { q: "للنوم", expectMin: 1, label: "proclitic لل" },
    { q: "والعهد", expectMin: 1, label: "proclitic و+ال" },
    // Synonym queries
    { q: "الحزن", expectMin: 2, label: "synonym grief -> الحزين + الهم" },
    { q: "الهم", expectMin: 1, label: "synonym worry" },
    { q: "المرض", expectMin: 1, label: "synonym illness" },
    { q: "قضاء الدين", expectMin: 1, label: "synonym debt -> أداء الدين" }
  ];

  let totalCheckedPairs = 0;
  for (const { q, expectMin, label } of requiredQueries) {
    let unexpectedOnReady = false;
    const compiled = compileHomeDeedQuery(q, () => { unexpectedOnReady = true; });
    assert(
      Boolean(compiled) && compiled.pending === false && Boolean(compiled.spec),
      `compileHomeDeedQuery(${JSON.stringify(q)}) must compile synchronously via search-helpers.js once loaded`
    );
    assert(!unexpectedOnReady, `compileHomeDeedQuery(${JSON.stringify(q)}) must not fire onReady when search-helpers.js is already cached`);

    const expectedSpec = getSearchQuerySpec(q);
    for (const surface of ["drawer", "shelf"]) {
      const actualIds = [];
      const expectedIds = [];
      for (const deed of allDeeds) {
        totalCheckedPairs++;
        const actual = matchesHomeDeedQuery(deed, compiled, surface);
        const expectedHay = surface === "shelf"
          ? getShelfDeedSearchHay(deed)
          : getExpectedDrawerHay(deed);
        const expected = matchesExpandedQuery(expectedHay, expectedSpec);
        if (actual) actualIds.push(deed.id);
        if (expected) expectedIds.push(deed.id);
      }
      assert(
        actualIds.join(",") === expectedIds.join(","),
        `Home ${surface} query ${JSON.stringify(q)} (${label}) diverged from search-helpers.js: got [${actualIds.join(",")}], expected [${expectedIds.join(",")}]`
      );
      if (surface === "drawer") {
        assert(
          actualIds.length >= expectMin,
          `Home ${surface} query ${JSON.stringify(q)} (${label}) expected >= ${expectMin} match(es), got ${actualIds.length}`
        );
      }
    }
  }

  // Empty / whitespace queries must return null and match all deeds
  assert(compileHomeDeedQuery("") === null && compileHomeDeedQuery("   ") === null, "Empty/whitespace queries must compile to null");
  assert(matchesHomeDeedQuery(ahdDeed, null, "drawer") === true && matchesHomeDeedQuery(ahdDeed, null, "shelf") === true, "Null compiled query must match all deeds");

  // 3b. Unified Home shelf search metadata: Hijri months, bedtime, recurrence pills, subsection headings, and missing-rawItem safety
  {
    // Hijri month queries on untimed annual items via execution_window.label_ar
    const hijriMonthNames = ["محرم", "صفر", "ربيع الأول", "ربيع الثاني", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"];
    const annualWithMonth = allDeeds.filter(d => {
      const label = d.rawItem?.execution_window?.label_ar || "";
      return label && hijriMonthNames.some(m => normArSearch(label).includes(normArSearch(m)));
    });
    assert(annualWithMonth.length > 0, "Fixture homeIndex must contain deeds with Hijri months in execution_window.label_ar");
    let monthChecked = 0;
    for (const monthName of hijriMonthNames) {
      const normMonth = normArSearch(monthName);
      const expectedForMonth = annualWithMonth.filter(d => normArSearch(d.rawItem.execution_window.label_ar).includes(normMonth));
      if (!expectedForMonth.length) continue;
      const compiledMonth = compileHomeDeedQuery(monthName);
      for (const deed of expectedForMonth) {
        monthChecked++;
        assert(
          matchesHomeDeedQuery(deed, compiledMonth, "shelf") === true,
          `Shelf query ${JSON.stringify(monthName)} must match deed ${deed.id} (${deed.name}) via execution_window.label_ar (${deed.rawItem.execution_window.label_ar})`
        );
      }
    }
    assert(monthChecked >= 20, `Expected >= 20 Hijri-month shelf matches checked, got ${monthChecked}`);

    // Bedtime queries ('نوم' and 'قبل النوم') must match all bedtime-section deeds
    const bedtimeDeeds = allDeeds.filter(d => WorshipSchedule.getDailyUntimedSection(d) === "bedtime");
    assert(bedtimeDeeds.length > 0, "Fixture homeIndex must contain bedtime untimed deeds");
    for (const q of ["نوم", "قبل النوم"]) {
      const compiledBed = compileHomeDeedQuery(q);
      for (const deed of bedtimeDeeds) {
        assert(
          matchesHomeDeedQuery(deed, compiledBed, "shelf") === true,
          `Bedtime shelf query ${JSON.stringify(q)} must match bedtime deed ${deed.id} (${deed.name})`
        );
      }
    }

    // Recurrence pills ('مناسبة اليوم', 'أسبوعي', 'شهري', 'يومي') & subsection headings
    const recurrenceFixtures = [
      { deed: { id: "s-occ", name: "عمل مناسبة", kind: "عمل", isOccasion: true, rawItem: { home_section: "today" } }, pill: "مناسبة اليوم", heading: "اليوم" },
      { deed: { id: "s-wk", name: "عمل أسبوع", kind: "دعاء", isWeekly: true, rawItem: { home_section: "purpose_specific" } }, pill: "أسبوعي", heading: "أدعية لحاجات وأغراض محددة" },
      { deed: { id: "s-mo", name: "عمل شهر", kind: "عمل", isMonthly: true, rawItem: { home_section: "today", execution_window: { label_ar: "ليلة ١٥ شعبان" } } }, pill: "شهري", heading: "اليوم" },
      { deed: { id: "s-day", name: "ذكر خفيف", kind: "ذكر", rawItem: { home_section: "bedtime" } }, pill: "يومي", heading: "قبل النوم" }
    ];
    for (const fx of recurrenceFixtures) {
      assert(
        WorshipSchedule.getShelfDeedRecurrencePill(fx.deed) === fx.pill,
        `getShelfDeedRecurrencePill(${fx.deed.id}) expected ${fx.pill}, got ${WorshipSchedule.getShelfDeedRecurrencePill(fx.deed)}`
      );
      assert(
        WorshipSchedule.getDailyUntimedSectionLabel(fx.deed) === fx.heading,
        `getDailyUntimedSectionLabel(${fx.deed.id}) expected ${fx.heading}, got ${WorshipSchedule.getDailyUntimedSectionLabel(fx.deed)}`
      );
      assert(
        matchesHomeDeedQuery(fx.deed, compileHomeDeedQuery(fx.pill), "shelf") === true,
        `Recurrence pill query ${JSON.stringify(fx.pill)} must match ${fx.deed.id}`
      );
      assert(
        matchesHomeDeedQuery(fx.deed, compileHomeDeedQuery(fx.heading), "shelf") === true,
        `Subsection heading query ${JSON.stringify(fx.heading)} must match ${fx.deed.id}`
      );
    }
    // Arabic-Indic digit normalization in execution_window.label_ar ("١٥" -> "15")
    assert(
      matchesHomeDeedQuery(recurrenceFixtures[2].deed, compileHomeDeedQuery("15 شعبان"), "shelf") === true,
      "Shelf search metadata must normalize Arabic-Indic digits in execution_window.label_ar"
    );

    // Defensive safety: deed without rawItem or execution_window must not throw and still index kind, pill, and section
    const minimalDeed = { id: "s-min", name: "تسبيح", kind: "ذكر" };
    const minimalMeta = WorshipSchedule.formatShelfDeedSearchMeta(minimalDeed);
    assert(
      minimalMeta.includes("ذكر") && minimalMeta.includes("يومي") && minimalMeta.includes("اليوم"),
      `formatShelfDeedSearchMeta must handle deeds without rawItem (got ${JSON.stringify(minimalMeta)})`
    );
    assert(
      WorshipSchedule.formatShelfDeedSearchMeta(null) === "" &&
      WorshipSchedule.getShelfDeedRecurrencePill(null) === "",
      "Shelf metadata helpers must safely return empty string for null deed"
    );
  }

  // 4. Grid containment, template cloning, synchronous shelf toolbar, and cancellable frame batching
  {
    const timesCss = readText("assets/css/times.css");
    const calendarCss = readText("assets/css/calendar.css");
    const calendarJs = readText("assets/js/pages/calendar.js");

    // 4a. CSS containment & content-visibility on Home shelf and Calendar grid (+ print overrides)
    assert(
      /\.anytime-shelf-panel\{[^}]*contain\s*:\s*layout style\b/.test(timesCss) &&
      /\.anytime-shelf-grid\{[^}]*contain\s*:\s*layout style\b/.test(timesCss) &&
      /\.shelf-deed-btn\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 64px/.test(timesCss),
      "times.css must apply contain:layout style to .anytime-shelf-panel/.anytime-shelf-grid and preserve content-visibility:auto on .shelf-deed-btn"
    );
    assert(
      /\.gs-grid\{[^}]*contain\s*:\s*layout style\b/.test(calendarCss) &&
      /\.gs-card-wrap\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 84px/.test(calendarCss) &&
      /@media \(min-width:1024px\)\{[\s\S]*?\.gs-card-wrap\{[^}]*contain-intrinsic-size\s*:\s*auto 98px/.test(calendarCss) &&
      /@media print\{[\s\S]*?\.gs-card-wrap\{[^}]*content-visibility\s*:\s*visible!important[^}]*contain-intrinsic-size\s*:\s*auto!important/.test(calendarCss),
      "calendar.css must apply contain:layout style to .gs-grid, content-visibility:auto (84px mobile / 98px desktop) to .gs-card-wrap, and @media print override"
    );

    // 4b. Calendar createGlobalSearchCard uses cached template cloning + WeakMap display cache (no btn.innerHTML)
    const cardFnMatch = calendarJs.match(/function createGlobalSearchCard\(it\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(cardFnMatch), "calendar.js must define createGlobalSearchCard(it)");
    if (cardFnMatch) {
      const cardFnBody = cardFnMatch[0];
      assert(!cardFnBody.includes(".innerHTML"), "createGlobalSearchCard must NOT use btn.innerHTML");
      assert(cardFnBody.includes("cloneNode(true)"), "createGlobalSearchCard must clone a cached DOM template");
      assert(cardFnBody.includes(".textContent"), "createGlobalSearchCard must set textContent on .lib-title and .lib-meta");
    }
    assert(
      calendarJs.includes("const gsCardDisplayCache = new WeakMap()") &&
      calendarJs.includes("getGlobalSearchCardDisplay("),
      "calendar.js must cache normalized card title and canonical shelf/type metadata in a WeakMap"
    );

    // 4c. Calendar Load More uses O(1) childElementCount / gsCachedRenderedCount and appendNodesInFrames
    const appendFnMatch = calendarJs.match(/function appendNextGlobalSearchPage\(\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(appendFnMatch), "calendar.js must define appendNextGlobalSearchPage()");
    if (appendFnMatch) {
      const appendBody = appendFnMatch[0];
      assert(!appendBody.includes('querySelectorAll(".gs-card")'), "appendNextGlobalSearchPage must NOT scan grid.querySelectorAll('.gs-card')");
      assert(appendBody.includes("grid.childElementCount"), "appendNextGlobalSearchPage must use grid.childElementCount");
      assert(appendBody.includes("appendNodesInFrames("), "appendNextGlobalSearchPage must use shared appendNodesInFrames helper");
    }
    const loadMoreBindMatch = calendarJs.match(/bindOnClick\("#globalSearchLoadMoreBtn"[\s\S]*?\n\}\);/);
    assert(
      Boolean(loadMoreBindMatch) && !loadMoreBindMatch[0].includes('querySelectorAll(".gs-card")'),
      "#globalSearchLoadMoreBtn handler must NOT scan grid.querySelectorAll('.gs-card')"
    );

    // 4d. Home shelf mounts .anytime-shelf-toolbar synchronously, commits typical <=48/60 lists in one pass via DocumentFragment, and preserves cancellable chunked insertion for oversized lists
    const mobileBatchMatch = timesJs.match(/const SHELF_MOBILE_INITIAL_BATCH_SIZE\s*=\s*(\d+);/);
    const desktopBatchMatch = timesJs.match(/const SHELF_DESKTOP_INITIAL_BATCH_SIZE\s*=\s*(\d+);/);
    const chunkSizeMatch = timesJs.match(/const SHELF_CHUNK_SIZE\s*=\s*(\d+);/);
    const mobileBatchSize = mobileBatchMatch ? Number(mobileBatchMatch[1]) : 0;
    const desktopBatchSize = desktopBatchMatch ? Number(desktopBatchMatch[1]) : 0;
    const shelfChunkSize = chunkSizeMatch ? Number(chunkSizeMatch[1]) : 0;
    assert(
      mobileBatchSize >= 48 && desktopBatchSize >= 60 && shelfChunkSize >= 24,
      `times.js shelf single-pass batch thresholds must be >=48 mobile / >=60 desktop / >=24 chunk so typical 25-node shelves commit in one pass (got ${mobileBatchSize}/${desktopBatchSize}/${shelfChunkSize})`
    );
    assert(
      timesJs.includes("SharedShell.createDeedFilterToolbarShell") &&
      timesJs.includes("SharedShell.appendNodesInFrames") &&
      timesJs.includes("cancelAnytimeShelfBatch(") &&
      /refs\.grid\.children\.length === 0[\s\S]*?createDocumentFragment\(\)[\s\S]*?refs\.grid\.appendChild\(frag\)/.test(timesJs),
      "times.js must synchronously mount .anytime-shelf-toolbar, commit single-pass empty-grid shelves via DocumentFragment, and keep cancellable SharedShell.appendNodesInFrames intact"
    );

    // 4e. Runtime check: pre-mounted synchronous toolbar hydrates in place without duplicating node & preserves early input
    await withMockEnv({ globals: { document: mockDoc } }, () => {
      const panel = mockDoc.createElement("div");
      const grid = mockDoc.createElement("div");
      panel.appendChild(grid);
      const preBar = createDeedFilterToolbarShell({
        extraClass: "anytime-shelf-toolbar",
        placeholder: "بحث في اليوم...",
        ariaLabel: "البحث في أعمال ومناسبات اليوم"
      });
      panel.insertBefore(preBar, grid);
      const earlyInput = preBar.querySelector(".w-drawer-search-input");
      if (earlyInput) earlyInput.value = "عهد";
      const shelfFilter = { query: "", remainingOnly: false };
      let changeCalls = 0;
      const hydratedBar = syncDeedFilterToolbar(panel, grid, true, shelfFilter, {
        toolbar: preBar,
        extraClass: "anytime-shelf-toolbar",
        placeholder: "بحث في اليوم...",
        ariaLabel: "البحث في أعمال ومناسبات اليوم",
        onChange: () => { changeCalls++; }
      });
      assert(hydratedBar === preBar, "syncDeedFilterToolbar must hydrate pre-mounted .anytime-shelf-toolbar in place");
      assert(panel.children.length === 2 && panel.children[0] === preBar && panel.children[1] === grid, "In-place toolbar hydration must not insert duplicate toolbar elements");
      assert(shelfFilter.query === "عهد", "In-place toolbar hydration must preserve early user input typed before times-interactions.js resolved");
      hydratedBar._debouncedNotify?.cancel?.();
      assert(changeCalls === 0, "Adopted early input must remain debounced");
    });

    // 4f. Runtime check: appendNodesInFrames synchronous initial slice, rAF chunks, and clean cancellation
    {
      let nextRafId = 1;
      const rafQueue = new Map();
      const flushNextFrame = () => {
        const entry = rafQueue.entries().next().value;
        if (!entry) return false;
        const [id, cb] = entry;
        rafQueue.delete(id);
        cb(16);
        return true;
      };
      await withMockEnv(
        {
          globals: {
            document: mockDoc,
            requestAnimationFrame: cb => {
              const id = nextRafId++;
              rafQueue.set(id, cb);
              return id;
            },
            cancelAnimationFrame: id => {
              rafQueue.delete(id);
            }
          }
        },
        () => {
          const container = mockDoc.createElement("div");
          mockDoc.body.appendChild(container);
          const items = Array.from({ length: 10 }, (_, idx) => idx);
          let completed = 0;
          const cancel = appendNodesInFrames(container, items, {
            initialCount: 4,
            chunkSize: 3,
            renderNode: n => {
              const node = mockDoc.createElement("div");
              node.dataset.idx = String(n);
              return node;
            },
            onComplete: () => { completed++; }
          });
          assert(container.children.length === 4, `appendNodesInFrames must insert initialCount (4) synchronously (got ${container.children.length})`);
          assert(completed === 0, "onComplete must not fire before remaining chunks finish");
          assert(flushNextFrame(), "First rAF chunk must be scheduled");
          assert(container.children.length === 7, `First rAF chunk must append chunkSize (3) nodes (got ${container.children.length})`);
          assert(flushNextFrame(), "Second rAF chunk must be scheduled");
          assert(container.children.length === 10 && completed === 1, "Final rAF chunk must complete all 10 nodes and fire onComplete once");
          const mountedOrder = container.children.map(c => Number(c.dataset.idx));
          assert(mountedOrder.join(",") === "0,1,2,3,4,5,6,7,8,9", `Mounted order must have 0 duplicates or gaps (got ${mountedOrder.join(",")})`);
          cancel();

          // Cancellation mid-flight must stop pending frames cleanly
          const container2 = mockDoc.createElement("div");
          mockDoc.body.appendChild(container2);
          let completed2 = 0;
          const cancel2 = appendNodesInFrames(container2, items, {
            initialCount: 3,
            chunkSize: 3,
            renderNode: n => {
              const node = mockDoc.createElement("div");
              node.dataset.idx = String(n);
              return node;
            },
            onComplete: () => { completed2++; }
          });
          assert(container2.children.length === 3, "Initial slice of cancelled batch must mount 3 nodes");
          cancel2();
          assert(rafQueue.size === 0, "cancel() must remove scheduled rAF frame via cancelAnimationFrame");
          while (flushNextFrame()) {}
          assert(container2.children.length === 3 && completed2 === 0, "Cancelled batch must not append any further nodes or fire onComplete");
        }
      );
    }
  }

  return {
    name: "home-deed-search",
    ok: errors.length === 0,
    errors,
    summary: `Lazy search-helpers.js loader, fallback-to-upgrade, and 100% parity across ${requiredQueries.length} multi-word/proclitic/synonym queries (${totalCheckedPairs} drawer+shelf deed checks) verified`
  };
}

export async function validateUxPages(datasets) {
  const calRes = await validateCalendarUx();
  const libRes = await validateLibrarySearchPicker();
  const homeRes = await validateHomeDeedSearch(datasets);
  const errors = [...calRes.errors, ...libRes.errors, ...homeRes.errors];
  return {
    name: "ux-pages",
    ok: errors.length === 0,
    errors,
    summary: `${calRes.summary}; ${libRes.summary}; ${homeRes.summary}`
  };
}

await runCli(import.meta.url, validateUxPages, { loadDatasets: true, exitOnPass: true });
