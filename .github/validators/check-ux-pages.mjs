/**
 * Consolidated Page-Level UX Validator:
 * Consolidates check-calendar-ux, check-library-search-picker, and check-home-deed-search.
 */
import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { runCli, readJson, readText, repoPath, createAssert, runSourceChecks } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument, withMockEnv, createMockStorage, createFakeFrameScheduler, createFakeTimerScheduler, runInVmSandbox } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/state.js";
import PrayerTiming from "../../assets/js/astro-engine.js";
import WorshipSchedule from "../../assets/js/worship-engine.js";
import { state, coreHooks, DEFAULT_COLLECTION_ID, COLLECTIONS_KEY } from "../../assets/js/state.js";
import { appendNodesInFrames, cancelNodeBatch, reconcileNodesInFrames, createDeedFilterToolbarShell, preserveFocusAcrossRender } from "../../assets/js/state.js";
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
  getCanonicalShelf,
  getSafeMainSearchText,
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

  let fetchCalls = 0;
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
    const timerScheduler = createFakeTimerScheduler({
      fallbackClearTimeout: clearTimeout,
      fallbackClearInterval: clearInterval
    });
    setGlobal("setTimeout", timerScheduler.setTimeout);
    setGlobal("clearTimeout", timerScheduler.clearTimeout);
    setGlobal("setInterval", timerScheduler.setInterval);
    setGlobal("clearInterval", timerScheduler.clearInterval);
    const ls = createMockStorage();
    setGlobal("localStorage", ls);
    const { doc, byId, make } = createMockDocument({
        page: "times",
        presets: ["modal", "snack", "hijri"],
        elements: [
          ["appBar", "header"],
          ["monthlyTimetableBtn", "button"],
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
          ["worshipSections", "div"]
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

    // 7. Monthly Imsakiyah 29/30-day computation, performance (<250ms), 0 network calls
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
    runSourceChecks(assert, [
      { file: "index.html", mustExclude: [['id="timesDateNav"', "index.html must not contain removed #timesDateNav calendar section"]] },
      {
        file: "assets/js/imsakiyah-modal.js",
        mustInclude: [
          ["preserveFocusAcrossRender", "assets/js/imsakiyah-modal.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"]
        ],
        mustExclude: [
          ["imsakiyahRamadanBtn", "assets/js/imsakiyah-modal.js must not contain removed #imsakiyahRamadanBtn"]
        ],
        mustMatch: [
          [/preserveFocusAcrossRender\(\s*dlgBody\b/, "assets/js/imsakiyah-modal.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"],
          [/<div\s+class="imsakiyah-table-wrap"\s+tabindex="0"\s+role="region"\s+aria-label="/, 'assets/js/imsakiyah-modal.js .imsakiyah-table-wrap must have tabindex="0", role="region", and localized aria-label']
        ]
      },
      {
        file: "assets/css/base.css",
        mustInclude: [
          ["#appBar", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"],
          ["#bottomNav", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"]
        ],
        mustMatch: [[/:focus-visible\{[^}]*--focus-ring-width[^}]*--focus-ring-color[^}]*--focus-ring-offset[^}]*--focus-ring-inner/, "base.css must define global :focus-visible using shared --focus-ring-* tokens"]]
      },
      {
        file: "assets/css/times.css",
        mustInclude: [
          ["@media print", "assets/css/times.css missing @media print rules"],
          ["#stickyClockBar", "base.css/times.css print rules must hide #appBar, #bottomNav, and #stickyClockBar"]
        ]
      },
      {
        file: "assets/css/overlays.css",
        mustMatch: [
          [/\.imsakiyah-table\{[^}]*table-layout\s*:\s*fixed\b/, "assets/css/overlays.css .imsakiyah-table must keep table-layout:fixed with a rem-based min-width"],
          [/\.imsakiyah-table\{[^}]*min-width\s*:\s*\d+(?:\.\d+)?rem\b/, "assets/css/overlays.css .imsakiyah-table must keep table-layout:fixed with a rem-based min-width"],
          [/\.imsakiyah-fast-badge\{[^}]*max-width\s*:\s*100%/, "assets/css/overlays.css .imsakiyah-fast-badge must set max-width:100% and white-space:normal to prevent horizontal protrusion"],
          [/\.imsakiyah-fast-badge\{[^}]*white-space\s*:\s*normal\b/, "assets/css/overlays.css .imsakiyah-fast-badge must set max-width:100% and white-space:normal to prevent horizontal protrusion"],
          [/\.modal-root\.modal-root--sheet\.modal-root--timetable\s+\.dialog\{[^}]*max-width\s*:[^;}]*\d+(?:\.\d+)?rem/, "assets/css/overlays.css must scope desktop timetable dialog with .modal-root.modal-root--sheet.modal-root--timetable .dialog and a rem-based max-width"]
        ],
        mustNotMatch: [
          [/\.imsakiyah-table-wrap:focus(?:-visible)?\s*\{[^}]*outline\s*:\s*(?:none|0)\b/, "overlays.css must not suppress .imsakiyah-table-wrap focus outline"],
          [/\.imsakiyah-fast-badge\{[^}]*white-space\s*:\s*nowrap\b/, "assets/css/overlays.css .imsakiyah-fast-badge must not set white-space:nowrap"]
        ]
      }
    ]);

    // 10b. Runtime focus-preservation check for preserveFocusAcrossRender (same-id retention, fallback, and no focus stealing)
    {
      let activeEl = null;
      const bodyEl = { tagName: "BODY", id: "" };
      const makeBtn = id => {
        const b = { id, isConnected: true, parentNode: null, focusCalls: [], focus(opts) { b.focusCalls.push(opts || null); activeEl = b; } };
        return b;
      };
      let currentBtn = makeBtn("imsakiyahNextMonthBtn");
      const fallbackBtn = makeBtn("dlgCloseBtn");
      const outsideBtn = makeBtn("outsideControl");
      const container = {
        contains: node => node === container || node === currentBtn,
        querySelector: sel => (currentBtn && sel === `#${currentBtn.id}` ? currentBtn : null)
      };
      withMockEnv(
        {
          globals: {
            document: {
              body: bodyEl,
              documentElement: { tagName: "HTML" },
              get activeElement() { return activeEl; },
              getElementById: id => (currentBtn && currentBtn.id === id ? currentBtn : id === "dlgCloseBtn" ? fallbackBtn : null)
            }
          }
        },
        () => {
          const runFocusCase = (startEl, rebuild) => {
            activeEl = startEl;
            preserveFocusAcrossRender(container, rebuild, { getFallbackTarget: () => fallbackBtn });
          };
          // Case A: focused inside container -> replacement with same ID gets focus({ preventScroll: true })
          runFocusCase(currentBtn, () => { currentBtn.isConnected = false; activeEl = bodyEl; currentBtn = makeBtn("imsakiyahNextMonthBtn"); });
          assert(activeEl === currentBtn && activeEl.id === "imsakiyahNextMonthBtn", "preserveFocusAcrossRender must restore focus to replacement #imsakiyahNextMonthBtn after innerHTML rebuild");
          assert(currentBtn.focusCalls.length === 1 && currentBtn.focusCalls[0]?.preventScroll === true, "preserveFocusAcrossRender must call focus({ preventScroll: true })");
          // Case B: focused key removed -> fallback target receives focus
          runFocusCase(currentBtn, () => { currentBtn.isConnected = false; activeEl = bodyEl; currentBtn = makeBtn("otherBtn"); });
          assert(activeEl === fallbackBtn, "preserveFocusAcrossRender must fall back to #dlgCloseBtn when focused key disappears");
          // Case C: focus outside container -> must NOT steal focus
          runFocusCase(outsideBtn, () => { currentBtn = makeBtn("imsakiyahNextMonthBtn"); });
          assert(activeEl === outsideBtn, "preserveFocusAcrossRender must never steal focus when activeElement is outside container");
        }
      );
    }

    // 10c. Incremental Imsakiyah modal refresh updates #imsakiyahMeta and rows
    {
      const { lazyHooks, DOW_NAMES } = await import("../../assets/js/state.js");
      const imsakiyahMod = await import("../../assets/js/imsakiyah-modal.js");
      const dlgBody = byId.get("dlgBody");
      const sheetIds = [
        ["#imsakiyahMeta", "imsakiyahMeta", "div"],
        ["#imsakiyahMonthLabel", "imsakiyahMonthLabel", "h4"],
        ["#imsakiyahFastLegend", "imsakiyahFastLegend", "div"],
        ["#imsakiyahMinaNote", "imsakiyahMinaNote", "p"],
        ["#imsakiyahTableWrap", "imsakiyahTableWrap", "div"],
        ["#imsakiyahTable", "imsakiyahTable", "table"],
        ["#imsakiyahTable tbody", "", "tbody"]
      ];
      const sheetMap = new Map(sheetIds.map(([sel, id, tag]) => [sel, createMockElement(tag, id)]));
      const metaEl = sheetMap.get("#imsakiyahMeta");
      const tbodyEl = { innerHTML: "" };
      sheetMap.set("#imsakiyahTable tbody", tbodyEl);
      const sheetEl = createMockElement("div", "imsakiyahSheet");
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

        // 10e. All rows (including White Days / occasion rows, Ramadan obligatory, weekly-only, and regular) preserve weekday names and render Hijri primary + numeric-only Gregorian underneath
        const parseRowDayLabels = html => {
          const rows = [];
          const trRe = /<tr([^>]*)>[\s\S]*?<td class="imsakiyah-day-cell"[^>]*><div class="imsakiyah-day-main"><span>([^<]+)<\/span>([\s\S]*?)<\/div>([\s\S]*?)<\/td><td class="imsakiyah-date-cell"[^>]*><div class="imsakiyah-date-hijri">([^<]+)<\/div><div class="imsakiyah-date-greg">([^<]+)<\/div><\/td>/g;
          let m;
          while ((m = trRe.exec(html)) !== null) {
            rows.push({
              trAttrs: m[1],
              dayLabel: m[2].trim(),
              dayMainRest: m[3],
              fastingHtml: m[4],
              hijriText: m[5].trim(),
              gregText: m[6].trim()
            });
          }
          return rows;
        };
        const hasDowName = label => DOW_NAMES.some(d => d && label.includes(d));

        // Rajab 1448 AH: has distinctive recommended fasting occasions (including White Days 13-15), weekly-only fasts, and regular days
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 };
        lazyHooks.renderMonthlyTimetableBody();
        const rajabRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(rajabRows.length >= 29, `Rajab 1448 AH must render >=29 rows (got ${rajabRows.length})`);
        const occasionRows = rajabRows.filter(r => r.fastingHtml.includes("imsakiyah-fast-badge"));
        const whiteDayRows = rajabRows.filter(r => r.fastingHtml.includes("الأيام البيض"));
        const weeklyOnlyRows = rajabRows.filter(r => r.dayMainRest.includes("imsakiyah-fast-cue"));
        const regularRows = rajabRows.filter(r => !r.trAttrs.includes("is-fasting-"));
        assert(occasionRows.length >= 5, `Rajab 1448 AH must include >=5 fasting occasion rows (got ${occasionRows.length})`);
        assert(whiteDayRows.length === 3, `Rajab 1448 AH must include 3 White Days rows (got ${whiteDayRows.length})`);
        assert(weeklyOnlyRows.length >= 1, `Rajab 1448 AH must include weekly-only fasting rows (got ${weeklyOnlyRows.length})`);
        assert(regularRows.length >= 10, `Rajab 1448 AH must include regular rows (got ${regularRows.length})`);
        for (const r of rajabRows) {
          assert(
            hasDowName(r.dayLabel),
            `Every Rajab row (including White Days and occasion rows) must display Arabic weekday name (got "${r.dayLabel}")`
          );
          assert(
            /^\d+\s+رجب$/.test(r.hijriText),
            `Date column must show Hijri date as primary (got "${r.hijriText}")`
          );
          assert(
            /^\d{2}\/\d{2}$/.test(r.gregText),
            `Date column must show numeric-only Gregorian date underneath without month names (got "${r.gregText}")`
          );
        }
        for (const r of occasionRows) {
          assert(
            !r.dayMainRest.includes("imsakiyah-fast-cue"),
            `Rajab occasion row must not render weekly-only crescent cue alongside occasion badge (day ${r.hijriText})`
          );
        }

        // Ramadan 1448 AH: all rows are obligatory fasting and must keep weekday names
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 };
        lazyHooks.renderMonthlyTimetableBody();
        const ramadanRows = parseRowDayLabels(tbodyEl.innerHTML);
        assert(ramadanRows.length >= 29, `Ramadan 1448 AH must render >=29 rows (got ${ramadanRows.length})`);
        for (const r of ramadanRows) {
          assert(
            r.trAttrs.includes("is-fasting-obligatory") && hasDowName(r.dayLabel) && /^\d+\s+رمضان$/.test(r.hijriText) && /^\d{2}\/\d{2}$/.test(r.gregText),
            `Ramadan obligatory row must preserve weekday name and Hijri/numeric-Gregorian date cell (got "${r.dayLabel}", "${r.hijriText}", "${r.gregText}")`
          );
        }

        // 10f. Lazy-mounted Imsakiyah row DOM: regular rows omit hidden badge placeholders and patchMonthlyTimetableRows mounts/removes badges cleanly across months
        const domTbody = createMockElement("tbody");
        sheetMap.set("#imsakiyahTable tbody", domTbody);
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 7 }; // Rajab
        lazyHooks.renderMonthlyTimetableBody();
        assert(domTbody.children.length >= 29, `DOM Rajab tbody must mount >=29 rows (got ${domTbody.children.length})`);
        const domRegularRow = domTbody.children.find(tr => !tr.getAttribute("data-fasting") && !tr.classList.contains("is-today"));
        assert(
          Boolean(domRegularRow && domRegularRow._imsakiyahSlots && !domRegularRow._imsakiyahSlots.cueEl && !domRegularRow._imsakiyahSlots.todayBadgeEl && !domRegularRow._imsakiyahSlots.fastMetaEl),
          "Regular Imsakiyah rows must lazy-mount optional badges (no eager cueEl/todayBadgeEl/fastMetaEl placeholders)"
        );
        const domOccasionRow = domTbody.children.find(tr => tr._imsakiyahSlots?.fastMetaEl);
        assert(Boolean(domOccasionRow), "Rajab DOM rows must mount fastMetaEl on occasion days");
        // Switch to Ramadan (obligatory only, no occasion or weekly-only cue badges)
        state.activeModal = { isMonthlyTimetable: true, year: 1448, month: 9 };
        lazyHooks.renderMonthlyTimetableBody();
        assert(
          domTbody.children.every(tr => tr._imsakiyahSlots && !tr._imsakiyahSlots.cueEl && !tr._imsakiyahSlots.fastMetaEl),
          "Switching to Ramadan must unmount Rajab weekly cues and occasion badges in place"
        );
        sheetMap.set("#imsakiyahTable tbody", tbodyEl);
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

  // 1–4. Strict user preferences, removed widgets, DOM order & CSS rules
  assert(!existsSync(repoPath("search.html")), "Must NOT split out a separate search.html page");
  const removedIds = [
    "openCatsBtn", "catModalRoot", "catModalDialog", "filterTypeList", "mobileCatList",
    "filterResetBtn", "filterApplyBtn", "bodySearchToggle", "bodySearchStatus",
    "hijriConverterCard", "upcomingOccasionsCard", "upcomingOccExportIcsBtn",
    "tab-calendar", "calGrid", "dayOccList", "calendarJumpBtn", "calendarBackToSearchBtn"
  ];
  runSourceChecks(assert, [
    {
      file: "calendar.html",
      mustInclude: [
        ["<title>مفاتيح الجنان — بحث</title>", "calendar.html must keep title 'مفاتيح الجنان — بحث'"],
        ['id="searchAllActsLabel">جميع الأعمال</span>', "calendar.html must keep 'جميع الأعمال' section heading"],
        ['id="searchActsToggle"', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['aria-controls="searchActsPanel"', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['<span class="sidebar-cats-title">الأعمال</span>', "calendar.html must render accessible 'الأعمال' accordion toggle and panel"],
        ['id="searchCatsToggle"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ['aria-controls="searchCatsPanel"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ['class="search-cats-dropdown"', "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"],
        ["أصناف", "calendar.html must render accessible 'أصناف' dropdown trigger and panel beside #globalSearchInput"]
      ],
      mustExclude: [
        ...removedIds.map(id => [`id="${id}"`, `calendar.html must NOT include removed #${id}`]),
        ["البحث في النصوص المحفوظة", "calendar.html must NOT render 'البحث في النصوص المحفوظة'"],
        ["محوّل التاريخ الهجري والميلادي", "calendar.html must NOT render Hijri-Gregorian converter"],
        ["المناسبات القادمة", "calendar.html must NOT render 'المناسبات القادمة'"],
        ["search-page-title", "calendar.html must remove the 'بحث' heading/icon above #globalSearchInput"]
      ],
      mustMatch: [[/id="nav-calendar"[^>]*href="\/calendar"[\s\S]*?<span class="bottom-nav-label">بحث<\/span>/, "#nav-calendar must keep href='/calendar' and label 'بحث'"]],
      mustNotMatch: [[/class="[^"]*chip-bar[^"]*"|id="searchChipBar"|id="topFilterChips"/i, "calendar.html must NOT add a top multi-chip filter bar"]]
    },
    {
      file: "assets/js/pages/calendar.js",
      mustExclude: [
        ["renderCalendar(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"],
        ["openCatModal(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"],
        ["toggleBodyTextSearch(", "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers"]
      ]
    },
    {
      file: "assets/css/calendar.css",
      mustMatch: [
        [/body\[data-page="calendar"\]\s+\.shell-sidebar\{[^}]*order:0/, "calendar.css must keep controls stack at the top on mobile (natural DOM order)"],
        [/body\[data-page="calendar"\]\s+\.shell-main\{[^}]*order:0/, "calendar.css must keep controls stack at the top on mobile (natural DOM order)"],
        [/\.search-accordion-toggle\{[^}]*min-height:48px/, "calendar.css .search-accordion-toggle must enforce >=44px touch target"]
      ]
    }
  ]);

  const headerHtml = calendarHtml.match(/<header[^>]*id="appBar"[\s\S]*?<\/header>/)?.[0] || "";
  assert(!/ic-search|globalSearchBtn|headerSearch/i.test(headerHtml), "Top header must NOT add a Search button");

  const [searchCardStartIdx, searchInputIdx, catsIdx, actsIdx, sidebarCloseIdx, resultsIdx] = [
    'id="searchInputSection"', 'id="globalSearchInput"', 'id="searchCatsSection"',
    'id="searchActsSection"', "</aside>", 'id="globalSearchGrid"'
  ].map(s => calendarHtml.indexOf(s));
  assert(
    searchCardStartIdx !== -1 && searchCardStartIdx < searchInputIdx && searchInputIdx < catsIdx && catsIdx < actsIdx && actsIdx < sidebarCloseIdx && sidebarCloseIdx < resultsIdx,
    "calendar.html DOM order must be: Search card (#globalSearchInput + تصنيفات dropdown -> الأعمال) -> results"
  );
  const searchCardSlice = calendarHtml.slice(searchCardStartIdx, sidebarCloseIdx);
  const catsInSlice = searchCardSlice.indexOf('id="searchCatsSection"');
  const actsInSlice = searchCardSlice.indexOf('id="searchActsSection"');
  assert(
    !searchCardSlice.slice(0, actsInSlice).includes("</section>") && catsInSlice > 0 && actsInSlice > catsInSlice,
    "calendar.html must nest #searchCatsSection (dropdown) and #searchActsSection INSIDE #searchInputSection"
  );

  const desktopMediaIdx = calendarCss.indexOf("@media (min-width:1024px)");
  assert(desktopMediaIdx !== -1, "assets/css/calendar.css must have @media (min-width:1024px) block");
  const desktopCss = desktopMediaIdx !== -1 ? calendarCss.slice(desktopMediaIdx) : "";
  assert(/\.search-facet-panel\s+\.cat-list\{[^}]*max-height:none[^}]*overflow-y:visible/.test(desktopCss), "calendar.css desktop (>=1024px) .search-facet-panel .cat-list must expand in-flow with max-height:none and overflow-y:visible");
  assert(/\.gs-card\{[^}]*min-height:\s*(?:9[2-9]|1\d\d)px/.test(desktopCss), "calendar.css desktop (>=1024px) .gs-card must be taller/roomier (>=92px) to balance column height with the sidebar");
  const desktopPageSizeMatch = calendarJs.match(/const\s+GLOBAL_SEARCH_DESKTOP_PAGE_SIZE\s*=\s*(\d+)/);
  assert(Boolean(desktopPageSizeMatch) && Number(desktopPageSizeMatch[1]) >= 32, "calendar.js must define GLOBAL_SEARCH_DESKTOP_PAGE_SIZE >= 32 for desktop جميع الأعمال");

  // 5. Runtime accordion & categories dropdown checks
  const buildAccordionDoc = () => createMockDocument({
    elements: [
      ["searchActsSection", "section"], ["searchActsToggle", "button"], ["searchActsPanel", "div"],
      ["searchCatsSection", "div"], ["searchCatsToggle", "button"], ["searchCatsPanel", "div"]
    ]
  });
  const expectAccState = (byId, prefix, open, msg) => {
    assert(byId.get(`${prefix}Toggle`).getAttribute("aria-expanded") === String(open) && byId.get(`${prefix}Panel`).hidden === !open, msg);
  };

  // 5a. Mobile initial (< 1024px): الأعمال closed, تصنيفات dropdown closed; live resize to >= 1024px opens الأعمال while keeping تصنيفات dropdown closed
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: false });
    harness.initSearchAccordions();
    expectAccState(byId, "searchActs", false, "Mobile (<1024px): 'الأعمال' must be collapsed by default");
    expectAccState(byId, "searchCats", false, "Mobile (<1024px): 'تصنيفات' dropdown must be closed by default");
    assert(harness.listenerCount() === 1, "initSearchAccordions must register a matchMedia(min-width: 1024px) change listener");

    const catsClick = byId.get("searchCatsToggle").listeners.get("click")?.[0];
    assert(typeof catsClick === "function", "#searchCatsToggle must bind a click handler");
    catsClick({ stopPropagation() {} });
    expectAccState(byId, "searchCats", true, "Clicking #searchCatsToggle must open 'تصنيفات' dropdown");
    catsClick({ stopPropagation() {} });
    expectAccState(byId, "searchCats", false, "Clicking #searchCatsToggle again must close 'تصنيفات' dropdown");

    harness.fireViewportChange(true);
    expectAccState(byId, "searchActs", true, "Resize to >=1024px must auto-open untoggled 'الأعمال'");
    harness.fireViewportChange(false);
    expectAccState(byId, "searchActs", false, "Resize to <1024px must auto-close untoggled 'الأعمال'");

    const actsClick = byId.get("searchActsToggle").listeners.get("click")?.[0];
    assert(typeof actsClick === "function", "#searchActsToggle must bind a click handler");
    actsClick();
    expectAccState(byId, "searchActs", true, "Clicking #searchActsToggle must expand 'الأعمال'");
    harness.fireViewportChange(true);
    harness.fireViewportChange(false);
    expectAccState(byId, "searchActs", true, "Manual toggle on 'الأعمال' must be preserved across viewport resize");
  }

  // 5b. Desktop initial (>= 1024px): 'الأعمال' open by default, 'تصنيفات' dropdown closed by default
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: true });
    harness.initSearchAccordions();
    expectAccState(byId, "searchActs", true, "Desktop (>=1024px): 'الأعمال' must be open by default");
    expectAccState(byId, "searchCats", false, "Desktop (>=1024px): 'تصنيفات' dropdown must start closed by default");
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
  // Strict preference: NO "قرئ مؤخراً" / Recently Read / Continue Reading shelf
  const forbiddenRecent = [/قرئ\s*مؤخراً/, /أكمل\s*القراءة/, /recent-?reads/i, /recentReads/, /continue-?reading/i];
  runSourceChecks(assert, [
    {
      file: "library.html",
      mustInclude: [
        ["<title>مفاتيح الجنان — محفوظاتي</title>", "library.html must remain named 'محفوظاتي'"],
        ['aria-label="محفوظاتي"', "library.html #tab-library must keep aria-label='محفوظاتي'"],
        ['id="librarySearchInput"', "library.html must include RTL type='search' #librarySearchInput"],
        ['id="librarySearchClearBtn"', "library.html must include #librarySearchClearBtn"],
        ['id="libraryQuickAddBtn"', "library.html must include #libraryQuickAddBtn"]
      ],
      mustExclude: [['id="libraryTotalCount"', "library.html must NOT include top-left #libraryTotalCount counter pill"]],
      mustMatch: [
        [/<input[^>]*type="search"[^>]*id="librarySearchInput"/, "library.html must include RTL type='search' #librarySearchInput"],
        [/<div class="lib-head-actions">[\s\S]*?id="libraryNewColBtn"[\s\S]*?<\/div>/, "library.html must place static #libraryNewColBtn inside .lib-head-actions"],
        [/<div class="sbar lib-sbar"[^>]*role="search"/, "library.html must reuse shared .sbar (.sbar.lib-sbar) for the main search bar"]
      ],
      mustNotMatch: forbiddenRecent
    },
    {
      file: "assets/js/pages/library.js",
      mustInclude: [
        "normArSearch", "matchesAllTokens", "showModal", "resetSharedModalState", "toggleItemInCollection",
        ["initialFocusEl: input", "assets/js/pages/library.js must pass initialFocusEl to showModal in openCollectionNameModal"],
        ["initialFocusEl: searchInput", "assets/js/pages/library.js must pass initialFocusEl to showModal in openCollectionDeedPickerModal"]
      ],
      mustExclude: [
        ['addBtn.id = "libraryNewColBtn"', "assets/js/pages/library.js must bind static #libraryNewColBtn instead of appending it inside #libraryCollectionBar"],
        ["verify-badge", "assets/js/pages/library.js must not load verify-badge styles when library cards omit verification badges"]
      ],
      mustMatch: [
        [/renderLibraryTab\(\);\s*closeModal\(\);/, "assets/js/pages/library.js openCollectionNameModal must call renderLibraryTab() before closeModal()"],
        [/showModal\(triggerEl,\s*\{[\s\S]*?initialFocusEl:\s*input,[\s\S]*?fallbackFocusTarget:\s*\(\)\s*=>\s*\$\("#libraryRenameColBtn"\)\s*\|\|\s*\$\("#libraryQuickAddBtn"\)[\s\S]*?\}\);/, "assets/js/pages/library.js openCollectionNameModal must register open-time fallbackFocusTarget in showModal"],
        [/<div class="sbar lib-picker-search-wrap"[^>]*role="search"/, "assets/js/pages/library.js must reuse shared .sbar (.sbar.lib-picker-search-wrap) for the picker search bar"]
      ],
      mustNotMatch: forbiddenRecent
    },
    {
      file: "assets/css/library.css",
      mustInclude: [".lib-col-bar.is-overflow-start", ".lib-col-bar.is-overflow-end", "mask-image:"],
      mustExclude: [
        [".lib-counter-pill", "assets/css/library.css must NOT include unused .lib-counter-pill rule"],
        [".lib-col-add-btn", "assets/css/library.css must remove unused .lib-col-add-btn"]
      ],
      mustMatch: [
        [/\.lib-picker-list\{[^}]*contain:\s*layout style\b/, "assets/css/library.css must set contain:layout style on .lib-picker-list"],
        [/\.lib-picker-list\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/, "assets/css/library.css must set flex-shrink:0 on .lib-picker-list>* so wrapped picker rows never clip vertically"],
        [/\.lib-picker-item\{[^}]*min-height:44px[^}]*contain:\s*layout style[^}]*content-visibility:\s*auto/, ".lib-picker-item must enforce 44px minimum touch target with contain:layout style and content-visibility:auto"],
        [/\.lib-picker-more-btn\{[^}]*min-height:44px/, ".lib-picker-more-btn must enforce 44px minimum touch target"],
        [/\.lib-grouped-grid\s+\.two-col-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/, "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"],
        [/\.lib-grouped-grid\s+\.card-remove-btn\s*\{[^}]*width:\s*32px[^}]*height:\s*32px[^}]*overflow:\s*visible/, "assets/css/library.css must style .card-remove-btn as 32x32 with overflow:visible"],
        [/\.lib-grouped-grid\s+\.card-remove-btn::after\s*\{[^}]*inset:\s*-6px/, "assets/css/library.css must style .card-remove-btn::after with inset:-6px 44x44 touch target"],
        [/\.lib-grouped-grid\s+\.lib-card-wrap\s*\{[^}]*content-visibility:\s*auto[^}]*contain-intrinsic-size:\s*auto\s+108px/, "assets/css/library.css must set content-visibility:auto and contain-intrinsic-size:auto 108px on .lib-grouped-grid .lib-card-wrap"]
      ],
      mustNotMatch: [
        [/\.lib-search-/, "assets/css/library.css must not duplicate .lib-search-* rules"],
        [/media\s*\(max-width:\s*519px\)\s*\{[^}]*\.lib-grouped-grid\s+\.two-col-grid/, "assets/css/library.css must render .lib-grouped-grid .two-col-grid as full-width single column on all viewports"]
      ]
    },
    { file: "assets/js/core-app.js", mustInclude: [["options.initialFocusEl", "assets/js/core-app.js showModal() must support options.initialFocusEl"]] },
    {
      file: "assets/css/base.css",
      mustMatch: [
        [/\.sbar input\{[^}]*min-height:44px/, "assets/css/base.css .sbar input must enforce 44px minimum touch target"],
        [/\.icon-btn\{[^}]*width:44px[^}]*height:44px/, "assets/css/base.css .icon-btn must enforce 44px minimum touch target"]
      ]
    },
    { file: "assets/js/pages/library.js", mustInclude: [["renderProgressBadgeHtml(dateKey, itemId, totalSteps, prog)", "assets/js/pages/library.js must pass prog as progOverride to renderProgressBadgeHtml"]] },
    {
      file: "assets/css/calendar.css",
      mustExclude: [[".lib-grouped-grid", "assets/css/calendar.css must NOT contain orphaned .lib-grouped-grid selector"]],
      mustMatch: [[/@media\s*\(max-width:\s*520px\)\s*\{[^}]*\.gs-grid\s*\{\s*grid-template-columns:\s*1fr\s*\}/, "assets/css/calendar.css must retain .gs-grid{grid-template-columns:1fr} inside @media (max-width:520px)"]]
    }
  ]);
  assert(LIBRARY_GRID_PAGE_SIZE === 16, `LIBRARY_GRID_PAGE_SIZE must be 16 (got ${LIBRARY_GRID_PAGE_SIZE})`);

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
    presets: ["modal", "notif", "snack"],
    elements: [
      ["libraryQuickAddBtn", "button"],
      ["libraryNewColBtn", "button"],
      ["libraryCollectionBar", "div"],
      ["libraryCollectionManage", "div", { hidden: true }],
      ["librarySearchInput", "input"],
      ["librarySearchClearBtn", "button", { hidden: true }],
      ["libraryCollectionGrid", "div"],
      ["readerView", "div", { hidden: true }]
    ],
    treeRoots: ["libraryCollectionBar"],
    dynamicIds: [
      "libPickerSearchInput", "libPickerSearchClearBtn", "libPickerSelectedCount",
      "libPickerList", "libPickerFooter", "libPickerCount", "libPickerMoreBtn", "libPickerDoneBtn",
      "libraryRenameColBtn", "libraryDeleteColBtn", "libraryEmptyAddDeedsBtn",
      "libraryEmptyShowAllBtn", "libraryEmptyNewColBtn", "librarySearchResetBtn", "librarySearchPickerBtn"
    ],
    dynamicContainers: ["dlgBody", "libraryCollectionManage", "libraryCollectionGrid"],
    elementOptions: {
      querySelector: (_el, sel) => (sel === ".lib-picker-item-check" ? createMockElement("span") : undefined)
    }
  });
    const frames = createFakeFrameScheduler();
    const resizeObservers = [];
    class MockResizeObserver {
      constructor(cb) { this.cb = cb; this.observed = []; this.disconnected = false; resizeObservers.push(this); }
      observe(el) { this.observed.push(el); }
      disconnect() { this.disconnected = true; }
      trigger() { if (!this.disconnected) this.cb(); }
    }
    const windowListeners = new Map();
    const mkWin = map => ({ addEventListener(type, fn, opts) { if (!map.has(type)) map.set(type, []); map.get(type).push({ fn, opts }); } });
    setGlobal("localStorage", ls);
    setGlobal("document", doc);
    setGlobal("requestAnimationFrame", frames.requestAnimationFrame);
    setGlobal("cancelAnimationFrame", frames.cancelAnimationFrame);
    setGlobal("ResizeObserver", MockResizeObserver);
    setGlobal("window", mkWin(windowListeners));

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
    frames.flush();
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
    const geom = { scrollWidth: 520, clientWidth: 280, scrollLeft: 0 };
    let geomReadCount = 0;
    for (const prop of Object.keys(geom)) {
      Object.defineProperty(colBar, prop, {
        configurable: true,
        get() { geomReadCount += 1; return geom[prop]; },
        set(v) { geom[prop] = v; }
      });
    }

    geomReadCount = 0;
    renderLibraryTab();
    assert(
      geomReadCount === 0 && frames.queue.length === 1,
      `renderLibraryTab must finish all DOM writes before reading colBar geometry (reads=${geomReadCount}, raf=${frames.queue.length})`
    );
    const activeChipAfterRender = colBar.children.find(c => c.classList.contains("active"));
    assert(
      activeChipAfterRender && activeChipAfterRender.scrollIntoViewCalls === 0,
      "renderLibraryTab must defer activeChip.scrollIntoView until the post-render rAF callback"
    );
    frames.flush();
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
      geomReadCount === 0 && frames.queue.length === 1,
      `Scroll burst must coalesce to 1 rAF with 0 synchronous geometry reads (reads=${geomReadCount}, raf=${frames.queue.length})`
    );
    frames.flush();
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
      geomReadCount === 0 && frames.queue.length === 1,
      `ResizeObserver burst must coalesce to 1 rAF (reads=${geomReadCount}, raf=${frames.queue.length})`
    );
    frames.flush();
    assert(
      geomReadCount === 3 && colBar.classList.contains("is-overflow-start") && !colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must toggle only .is-overflow-start when scrolled to the trailing edge in RTL"
    );

    // Threshold check (offset <= 2 does not set is-overflow-start)
    colBar.scrollLeft = -2;
    resizeObservers[0].trigger();
    frames.flush();
    assert(
      !colBar.classList.contains("is-overflow-start") && colBar.classList.contains("is-overflow-end"),
      "#libraryCollectionBar must keep RTL 2px overflow threshold intact"
    );

    // Disconnected stale activeChip must be skipped on flush
    renderLibraryTab();
    const staleChip = colBar.children.find(c => c.classList.contains("active"));
    staleChip.remove();
    frames.flush();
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
    frames.flush();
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
    setGlobal("requestAnimationFrame", frames.requestAnimationFrame);
    setGlobal("ResizeObserver", MockResizeObserver);
    renderLibraryTab();
    frames.flush();

    // 2f. Inline Collection Deed Picker modal: pagination (15/page + عرض المزيد), search, and toggleItemInCollection
    const dlgCloseFocusBefore = byId.get("dlgCloseBtn").focusCalls;
    openCollectionDeedPickerModal(state.collections[1], byId.get("libraryQuickAddBtn"));
    assert(byId.get("modalRoot").hidden === false, "openCollectionDeedPickerModal must open shared modal via showModal");
    frames.flush();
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

    // Filtered picker search with >8 matches mounts 8 rows immediately, streams remaining on frame flush, and cancels stale batches on new input
    const origConnectedDesc = Object.getOwnPropertyDescriptor(pickerList, "isConnected");
    Object.defineProperty(pickerList, "isConnected", { value: true, configurable: true });
    pickerSearch.value = "دعاء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 8, `Expected filtered picker search (>8 matches) to mount 8 initial rows synchronously, got ${pickerList.children.length}`);
    // Typing a new query mid-batch cancels the stale chunked batch cleanly
    pickerSearch.value = "زياره عاشوراء";
    pickerSearch.oninput({ target: pickerSearch });
    frames.flush();
    assert(pickerList.children.length === 1, `Expected new input mid-batch to cancel stale rows and show 1 match, got ${pickerList.children.length}`);
    // Full frame flush on >8 filtered matches mounts the full page (15)
    pickerSearch.value = "دعاء";
    pickerSearch.oninput({ target: pickerSearch });
    assert(pickerList.children.length === 8, `Expected 8 initial rows before frame flush, got ${pickerList.children.length}`);
    frames.flush();
    assert(pickerList.children.length === DEED_PICKER_PAGE_SIZE, `Expected ${DEED_PICKER_PAGE_SIZE} filtered rows after frame flush, got ${pickerList.children.length}`);
    if (origConnectedDesc) Object.defineProperty(pickerList, "isConnected", origConnectedDesc);
    else delete pickerList.isConnected;
    // Source-level regression check for idle precomputation pause/debounced-resume and .lib-picker-wrap containment
    const libraryJsSrc = readText("assets/js/pages/library.js");
    const libraryCssSrc = readText("assets/css/library.css");
    assert(
      /const\s+scheduleIdleLibrarySearchResume\s*=\s*debounce\(/.test(libraryJsSrc) &&
      /searchInput\.oninput\s*=\s*e\s*=>\s*\{[\s\S]*?runIdleLibrarySearchPrecomputation\.pause\(\)[\s\S]*?scheduleIdleLibrarySearchResume\.cancel\(\)/.test(libraryJsSrc),
      "library.js must pause idle search precomputation on #libPickerSearchInput oninput and resume via debounced helper"
    );
    assert(
      /\.lib-picker-wrap\{[^}]*contain:layout style/.test(libraryCssSrc),
      "assets/css/library.css must declare contain:layout style on .lib-picker-wrap"
    );

    // 2g. Cross-tab storage sync preserves zero write-backs and updates library
    ls.resetWriteCount();
    ls.map.set(COLLECTIONS_KEY, JSON.stringify([
      { id: DEFAULT_COLLECTION_ID, name: "المفضلة", isDefault: true, items: [51, 52, 53] },
      { id: "col-friday", name: "ليلة الجمعة", isDefault: false, items: [51, 52, 53] }
    ]));
    handleCrossTabStorageEvent({ key: COLLECTIONS_KEY, storageArea: ls });
    frames.flush();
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
  const base = normArSearch(`${deed.name || ""} ${parts.join(" • ")}`);
  if (!deed.rawItem || typeof deed.rawItem !== "object") return base;
  const rawItem = deed.rawItem;
  const mainNorm = typeof rawItem.main === "string" && rawItem.main ? normArSearch(rawItem.main) : "";
  const safeMain = mainNorm ? getSafeMainSearchText(rawItem, mainNorm) : "";
  const shelf = normArSearch(getCanonicalShelf(rawItem) || "");
  const temporal = typeof rawItem.temporal === "string" && rawItem.temporal ? normArSearch(rawItem.temporal) : "";
  return [base, safeMain, shelf, temporal].filter(Boolean).join(" ");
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
  runSourceChecks(assert, [
    {
      file: "assets/js/pages/times.js",
      mustInclude: [
        "timesInteractionsMod.compileHomeDeedQuery",
        "timesInteractionsMod.matchesHomeDeedQuery",
        "WorshipSchedule.formatShelfDeedSearchMeta(deed)"
      ],
      mustExclude: [
        ["search-helpers.js", "times.js must NOT import search-helpers.js directly"],
        ["!hay.includes(shelfQuery)", "Home daily shelf search must not fall back to literal contiguous .includes(query)"],
        ['deed.isMonthly ? "شهري"', "times.js must not render recurrence pills in #dailyUntimedWrap"],
        ["shelf-deed-pill", "times.js must not render .shelf-deed-pill recurrence badges in #dailyUntimedWrap"]
      ],
      mustNotMatch: [[/import\s+[\s\S]*?search-helpers\.js/, "times.js must NOT import search-helpers.js directly"]]
    },
    {
      file: "assets/js/pages/times-interactions.js",
      mustInclude: [
        'import("../search-helpers.js")',
        "WorshipSchedule.formatShelfDeedSearchMeta(deed)"
      ],
      mustExclude: [["getDrawerDeedSearchHay(deed).includes(", "Home drawer search must not fall back to literal contiguous .includes(query)"]],
      mustMatch: [
        [/export function loadSearchHelpersModule\(\)[\s\S]*?searchHelpersModPromise = null;/, "times-interactions.js must lazily load ../search-helpers.js via cached loadSearchHelpersModule() that resets on rejection"],
        [/searchInput\.onfocus\s*=\s*\(\)\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/, "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on search input focus"],
        [/searchInput\.oninput\s*=\s*e\s*=>\s*\{[\s\S]*?loadSearchHelpersModule\(\)/, "syncDeedFilterToolbar() must warm loadSearchHelpersModule() on search input events"]
      ],
      mustNotMatch: [[/^\s*import\s+[^(\n]*search-helpers\.js/m, "times-interactions.js must NOT statically import search-helpers.js"]]
    },
    {
      file: "assets/js/pages/times-interactions.min.js",
      mustInclude: [['import("../search-helpers.min.js")', "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"]],
      mustExclude: [['import("../search-helpers.js")', "times-interactions.min.js must rewrite dynamic import('../search-helpers.js') to import('../search-helpers.min.js')"]]
    }
  ]);
  assert(
    typeof WorshipSchedule.getDailyUntimedSectionLabel === "function" &&
    typeof WorshipSchedule.formatShelfDeedSearchMeta === "function" &&
    WorshipSchedule.getShelfDeedRecurrencePill === undefined,
    "WorshipSchedule must export getDailyUntimedSectionLabel and formatShelfDeedSearchMeta without dead getShelfDeedRecurrencePill"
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
    { q: "قضاء الدين", expectMin: 1, label: "synonym debt -> أداء الدين" },
    // Shared search-helpers metadata recall (safe main, canonical shelf, temporal)
    { q: "الرزق", expectMin: 2, label: "shared metadata recall: sustenance" },
    { q: "القدر", expectMin: 12, label: "shared metadata recall: Qadr nights" },
    { q: "الفرج", expectMin: 5, label: "shared metadata recall: relief shelf" },
    { q: "صاحب الأمر", expectMin: 3, label: "shared metadata recall: Sahib al-Amr" }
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

  // Morning/evening composite chapter bleed guard on #549, #550, #551, #553
  {
    const homeDeedById = new Map(allDeeds.map(d => [d.rawItem.id, d]));
    const morningQuery = compileHomeDeedQuery("الصباح");
    const eveningQuery = compileHomeDeedQuery("المساء");
    for (const surface of ["drawer", "shelf"]) {
      for (const morningId of [549, 551, 553]) {
        const d = homeDeedById.get(morningId);
        assert(Boolean(d), `Fixture homeIndex must contain morning deed #${morningId}`);
        assert(matchesHomeDeedQuery(d, morningQuery, surface) === true, `Home ${surface} query "الصباح" must match morning deed #${morningId}`);
        assert(matchesHomeDeedQuery(d, eveningQuery, surface) === false, `Home ${surface} query "المساء" must NOT cross-bleed onto morning deed #${morningId}`);
      }
      const d550 = homeDeedById.get(550);
      assert(Boolean(d550), "Fixture homeIndex must contain evening deed #550");
      assert(matchesHomeDeedQuery(d550, eveningQuery, surface) === true, `Home ${surface} query "المساء" must match evening deed #550`);
      assert(matchesHomeDeedQuery(d550, morningQuery, surface) === false, `Home ${surface} query "الصباح" must NOT cross-bleed onto evening deed #550`);
    }

    // Occasion shelf search: "مناسبة" and "مناسبة اليوم" match occasion deeds via formatShelfDeedSearchMeta
    const sampleOccasion = { ...allDeeds[0], isOccasion: true };
    const sampleNonOccasion = { ...allDeeds[0], isOccasion: false };
    assert(
      WorshipSchedule.formatShelfDeedSearchMeta(sampleOccasion).includes("مناسبة اليوم"),
      "formatShelfDeedSearchMeta must include 'مناسبة اليوم' when deed.isOccasion === true"
    );
    assert(
      !WorshipSchedule.formatShelfDeedSearchMeta(sampleNonOccasion).includes("مناسبة اليوم"),
      "formatShelfDeedSearchMeta must omit 'مناسبة اليوم' when deed.isOccasion !== true"
    );
    for (const occQueryText of ["مناسبة", "مناسبة اليوم"]) {
      const occQuery = compileHomeDeedQuery(occQueryText);
      assert(matchesHomeDeedQuery(sampleOccasion, occQuery, "shelf") === true, `Home shelf query ${JSON.stringify(occQueryText)} must match occasion deeds`);
      assert(matchesHomeDeedQuery(sampleNonOccasion, occQuery, "shelf") === false, `Home shelf query ${JSON.stringify(occQueryText)} must not match non-occasion deeds`);
    }
    assert(
      WorshipSchedule.formatShelfDeedSearchMeta({ id: "occ-bare", isOccasion: true }).includes("مناسبة اليوم") &&
      WorshipSchedule.formatShelfDeedSearchMeta(null) === "",
      "formatShelfDeedSearchMeta must stay null-safe for occasion deeds without rawItem or execution_window"
    );
  }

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

    // Subsection headings by devotional type + purpose_specific + bedtime
    const sectionFixtures = [
      { deed: { id: "s-pr", name: "صلاة يوم الأحد", kind: "صلوات ركعتية", rawItem: { type: "صلوات ركعتية" } }, heading: "صلوات" },
      { deed: { id: "s-du", name: "دعاء يوم الأحد", kind: "أدعية", rawItem: { type: "أدعية", execution_window: { label_ar: "ليلة ١٥ شعبان" } } }, heading: "أدعية" },
      { deed: { id: "s-zi", name: "زيارة يوم الأحد", kind: "زيارات وإذن دخول ووداع", rawItem: { type: "زيارات وإذن دخول ووداع" } }, heading: "زيارات" },
      { deed: { id: "s-dh", name: "تسبيح يومي", kind: "تسبيحات وتهليلات واستغفار", rawItem: { type: "تسبيحات وتهليلات واستغفار" } }, heading: "أذكار وتسبيحات" },
      { deed: { id: "s-am", name: "عمل مناسبة", kind: "أعمال ومناسك", rawItem: { type: "أعمال ومناسك" } }, heading: "أعمال ومناسك" },
      { deed: { id: "s-ps", name: "دعاء للرزق", kind: "أدعية", rawItem: { home_section: "purpose_specific" } }, heading: "أدعية لحاجات وأغراض محددة" },
      { deed: { id: "s-bd", name: "ذكر خفيف", kind: "ذكر", rawItem: { home_section: "bedtime" } }, heading: "قبل النوم" }
    ];
    for (const fx of sectionFixtures) {
      assert(
        WorshipSchedule.getDailyUntimedSectionLabel(fx.deed) === fx.heading,
        `getDailyUntimedSectionLabel(${fx.deed.id}) expected ${fx.heading}, got ${WorshipSchedule.getDailyUntimedSectionLabel(fx.deed)}`
      );
      assert(
        matchesHomeDeedQuery(fx.deed, compileHomeDeedQuery(fx.heading), "shelf") === true,
        `Subsection heading query ${JSON.stringify(fx.heading)} must match ${fx.deed.id}`
      );
    }
    // Arabic-Indic digit normalization in execution_window.label_ar ("١٥" -> "15")
    assert(
      matchesHomeDeedQuery(sectionFixtures[1].deed, compileHomeDeedQuery("15 شعبان"), "shelf") === true,
      "Shelf search metadata must normalize Arabic-Indic digits in execution_window.label_ar"
    );

    // Defensive safety: deed without rawItem or execution_window must not throw and still index kind and section
    const minimalDeed = { id: "s-min", name: "تسبيح", kind: "ذكر" };
    const minimalMeta = WorshipSchedule.formatShelfDeedSearchMeta(minimalDeed);
    assert(
      minimalMeta.includes("ذكر") && minimalMeta.includes("أذكار وتسبيحات"),
      `formatShelfDeedSearchMeta must handle deeds without rawItem (got ${JSON.stringify(minimalMeta)})`
    );
    assert(
      WorshipSchedule.formatShelfDeedSearchMeta(null) === "",
      "Shelf metadata helper must safely return empty string for null deed"
    );
  }

  // 4. Grid containment, template cloning, synchronous shelf toolbar, and cancellable frame batching
  {
    const calendarJs = readText("assets/js/pages/calendar.js");
    // 4a–4d. CSS containment, template cloning, Load More O(1), and shelf toolbar/batching
    runSourceChecks(assert, [
      {
        file: "assets/css/times.css",
        mustMatch: [
          [/\.anytime-shelf-panel\{[^}]*contain\s*:\s*layout style\b/, "times.css must apply contain:layout style to .anytime-shelf-panel"],
          [/\.anytime-shelf-grid\{[^}]*contain\s*:\s*layout style\b/, "times.css must apply contain:layout style to .anytime-shelf-grid"],
          [/\.shelf-deed-btn\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 64px/, "times.css must preserve content-visibility:auto on .shelf-deed-btn"]
        ]
      },
      {
        file: "assets/css/calendar.css",
        mustMatch: [
          [/\.gs-grid\{[^}]*contain\s*:\s*layout style\b/, "calendar.css must apply contain:layout style to .gs-grid"],
          [/\.gs-card-wrap\{[^}]*content-visibility\s*:\s*auto[^}]*contain-intrinsic-size\s*:\s*auto 84px/, "calendar.css must apply content-visibility:auto (84px mobile) to .gs-card-wrap"],
          [/@media \(min-width:1024px\)\{[\s\S]*?\.gs-card-wrap\{[^}]*contain-intrinsic-size\s*:\s*auto 98px/, "calendar.css must apply contain-intrinsic-size:auto 98px on desktop"],
          [/@media print\{[\s\S]*?\.gs-card-wrap\{[^}]*content-visibility\s*:\s*visible!important[^}]*contain-intrinsic-size\s*:\s*auto!important/, "calendar.css must override content-visibility in @media print"]
        ]
      },
      {
        file: "assets/js/pages/calendar.js",
        mustInclude: ["const gsCardDisplayCache = new WeakMap()", "getGlobalSearchCardDisplay("]
      },
      {
        file: "assets/js/pages/times.js",
        mustInclude: ["StateMod.createDeedFilterToolbarShell", "StateMod.reconcileNodesInFrames", "cancelAnytimeShelfBatch("]
      },
      {
        file: "assets/js/state.js",
        mustInclude: ["export function cancelNodeBatch(", "export function reconcileNodesInFrames("],
        mustMatch: [[/useFragmentWhenEmpty[\s\S]*?container\.children\.length === 0[\s\S]*?createDocumentFragment\(\)[\s\S]*?container\.appendChild\(frag\)/, "state.js reconcileNodesInFrames must commit single-pass empty containers via DocumentFragment"]]
      }
    ]);

    const cardFnMatch = calendarJs.match(/function createGlobalSearchCard\(it\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(cardFnMatch), "calendar.js must define createGlobalSearchCard(it)");
    if (cardFnMatch) {
      assert(!cardFnMatch[0].includes(".innerHTML"), "createGlobalSearchCard must NOT use btn.innerHTML");
      assert(cardFnMatch[0].includes("cloneNode(true)"), "createGlobalSearchCard must clone a cached DOM template");
      assert(cardFnMatch[0].includes(".textContent"), "createGlobalSearchCard must set textContent on .lib-title and .lib-meta");
    }
    const appendFnMatch = calendarJs.match(/function appendNextGlobalSearchPage\(\)\s*\{[\s\S]*?\n\}/);
    assert(Boolean(appendFnMatch), "calendar.js must define appendNextGlobalSearchPage()");
    if (appendFnMatch) {
      assert(!appendFnMatch[0].includes('querySelectorAll(".gs-card")'), "appendNextGlobalSearchPage must NOT scan grid.querySelectorAll('.gs-card')");
      assert(appendFnMatch[0].includes("grid.childElementCount"), "appendNextGlobalSearchPage must use grid.childElementCount");
      assert(appendFnMatch[0].includes("appendNodesInFrames("), "appendNextGlobalSearchPage must use shared appendNodesInFrames helper");
    }
    const loadMoreBindMatch = calendarJs.match(/bindOnClick\("#globalSearchLoadMoreBtn"[\s\S]*?\n\}\);/);
    assert(Boolean(loadMoreBindMatch) && !loadMoreBindMatch[0].includes('querySelectorAll(".gs-card")'), "#globalSearchLoadMoreBtn handler must NOT scan grid.querySelectorAll('.gs-card')");

    const mobileBatchSize = Number(timesJs.match(/const SHELF_MOBILE_INITIAL_BATCH_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    const desktopBatchSize = Number(timesJs.match(/const SHELF_DESKTOP_INITIAL_BATCH_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    const shelfChunkSize = Number(timesJs.match(/const SHELF_CHUNK_SIZE\s*=\s*(\d+);/)?.[1] || 0);
    assert(
      mobileBatchSize >= 8 && mobileBatchSize <= 12 && desktopBatchSize >= 60 && shelfChunkSize >= 4 && shelfChunkSize <= 12,
      `times.js shelf batch thresholds must be 8-12 mobile / >=60 desktop / 4-12 chunk so mobile expansion streams via appendNodesInFrames (got ${mobileBatchSize}/${desktopBatchSize}/${shelfChunkSize})`
    );

    // 4e. Runtime check: pre-mounted synchronous toolbar hydrates in place without duplicating node & preserves early input
    await withMockEnv({ globals: { document: mockDoc } }, () => {
      const panel = mockDoc.createElement("div"), grid = mockDoc.createElement("div");
      panel.appendChild(grid);
      const toolbarCfg = { extraClass: "anytime-shelf-toolbar", placeholder: "بحث في اليوم...", ariaLabel: "البحث في أعمال ومناسبات اليوم" };
      const preBar = createDeedFilterToolbarShell(toolbarCfg);
      panel.insertBefore(preBar, grid);
      const earlyInput = preBar.querySelector(".w-drawer-search-input");
      if (earlyInput) earlyInput.value = "عهد";
      const shelfFilter = { query: "", remainingOnly: false };
      let changeCalls = 0;
      const hydratedBar = syncDeedFilterToolbar(panel, grid, true, shelfFilter, { ...toolbarCfg, toolbar: preBar, onChange: () => { changeCalls++; } });
      assert(hydratedBar === preBar, "syncDeedFilterToolbar must hydrate pre-mounted .anytime-shelf-toolbar in place");
      assert(panel.children.length === 2 && panel.children[0] === preBar && panel.children[1] === grid, "In-place toolbar hydration must not insert duplicate toolbar elements");
      assert(shelfFilter.query === "عهد", "In-place toolbar hydration must preserve early user input typed before times-interactions.js resolved");
      hydratedBar._debouncedNotify?.cancel?.();
      assert(changeCalls === 0, "Adopted early input must remain debounced");
    });

    // 4f. Runtime check: appendNodesInFrames synchronous initial slice, rAF chunks, and clean cancellation
    {
      const chunkFrames = createFakeFrameScheduler();
      const renderIdxNode = n => { const node = mockDoc.createElement("div"); node.dataset.idx = String(n); return node; };
      await withMockEnv(
        { globals: { document: mockDoc, requestAnimationFrame: chunkFrames.requestAnimationFrame, cancelAnimationFrame: chunkFrames.cancelAnimationFrame } },
        () => {
          const container = mockDoc.createElement("div");
          mockDoc.body.appendChild(container);
          const items = Array.from({ length: 10 }, (_, idx) => idx);
          let completed = 0;
          const cancel = appendNodesInFrames(container, items, { initialCount: 4, chunkSize: 3, renderNode: renderIdxNode, onComplete: () => { completed++; } });
          assert(container.children.length === 4, `appendNodesInFrames must insert initialCount (4) synchronously (got ${container.children.length})`);
          assert(completed === 0, "onComplete must not fire before remaining chunks finish");
          assert(chunkFrames.flushNext(), "First rAF chunk must be scheduled");
          assert(container.children.length === 7, `First rAF chunk must append chunkSize (3) nodes (got ${container.children.length})`);
          assert(chunkFrames.flushNext(), "Second rAF chunk must be scheduled");
          assert(container.children.length === 10 && completed === 1, "Final rAF chunk must complete all 10 nodes and fire onComplete once");
          const mountedOrder = container.children.map(c => Number(c.dataset.idx));
          assert(mountedOrder.join(",") === "0,1,2,3,4,5,6,7,8,9", `Mounted order must have 0 duplicates or gaps (got ${mountedOrder.join(",")})`);
          cancel();

          const container2 = mockDoc.createElement("div");
          mockDoc.body.appendChild(container2);
          let completed2 = 0;
          const cancel2 = appendNodesInFrames(container2, items, { initialCount: 3, chunkSize: 3, renderNode: renderIdxNode, onComplete: () => { completed2++; } });
          assert(container2.children.length === 3, "Initial slice of cancelled batch must mount 3 nodes");
          cancel2();
          assert(chunkFrames.getPendingCount() === 0, "cancel() must remove scheduled rAF frame via cancelAnimationFrame");
          while (chunkFrames.flushNext()) {}
          assert(container2.children.length === 3 && completed2 === 0, "Cancelled batch must not append any further nodes or fire onComplete");

          // 4g. Runtime check: cancelNodeBatch & reconcileNodesInFrames (empty, populated, mid-batch cancel, fragment fallback)
          const c3 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c3);
          let c3Cancelled = 0;
          reconcileNodesInFrames(c3, items, {
            initialCount: 4,
            chunkSize: 3,
            renderNode: renderIdxNode,
            onCancel: () => { c3Cancelled++; }
          });
          assert(c3.children.length === 4 && typeof c3._cancelBatch === "function", "reconcileNodesInFrames must mount initial slice and attach cancel handle");
          assert(cancelNodeBatch(c3) === true && c3._cancelBatch === null && c3Cancelled === 1, "cancelNodeBatch must clear handle, run onCancel mid-batch, and return true");
          assert(cancelNodeBatch(c3) === false, "cancelNodeBatch must return false when no batch is active");
          while (chunkFrames.flushNext()) {}
          assert(c3.children.length === 4, "Cancelled reconcileNodesInFrames batch must not append further nodes");

          const c4 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c4);
          c4.appendChild(renderIdxNode(99));
          let reconcileCalls = 0;
          const fakeReconcile = (el, nodes) => {
            reconcileCalls++;
            el.children.length = 0;
            for (const n of nodes) el.appendChild(n);
          };
          reconcileNodesInFrames(c4, items.slice(0, 7), {
            initialCount: 3,
            chunkSize: 2,
            renderNode: renderIdxNode,
            reconcile: fakeReconcile
          });
          assert(reconcileCalls === 1 && c4.children.length === 3, "Populated container must reconcile initial slice before streaming tail");
          while (chunkFrames.flushNext()) {}
          assert(c4.children.length === 7 && c4._cancelBatch === null, "Populated container must stream remaining tail items and clear cancel handle");

          const c5 = mockDoc.createElement("div");
          mockDoc.body.appendChild(c5);
          reconcileNodesInFrames(c5, items.slice(0, 3), {
            initialCount: 5,
            renderNode: renderIdxNode,
            useFragmentWhenEmpty: true
          });
          assert(c5.children.length === 3, "Empty container below initialCount with useFragmentWhenEmpty must commit via DocumentFragment");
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
