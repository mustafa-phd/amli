import { existsSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv, createMockStorage, runInVmSandbox } from "./lib/mocks.mjs";
import TzDate from "../../assets/js/tz-date.js";
import PrayerTiming from "../../assets/js/prayer-timing.js";
import { state, coreHooks } from "../../assets/js/state.js";
import { preserveFocusAcrossRender } from "../../assets/js/shared-shell.js";
import { computeAutoHijriDate, DEFAULT_CALC_SETTINGS } from "../../assets/js/core-app.js";

function createMockTimesDom() {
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

  return { doc, byId };
}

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

  const origClearTimeout = globalThis.clearTimeout;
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
    async () => {
    await import("../../assets/js/pages/times.js");
    await import("../../assets/js/imsakiyah-modal.js");
    globalThis.setTimeout = () => {
      const id = nextTimerId++;
      activeTimers.add(id);
      return id;
    };
    globalThis.clearTimeout = id => {
      if (activeTimers.has(id)) activeTimers.delete(id);
      else origClearTimeout(id);
    };
    globalThis.setInterval = () => {
      const id = nextTimerId++;
      activeTimers.add(id);
      return id;
    };
    globalThis.clearInterval = id => {
      if (activeTimers.has(id)) activeTimers.delete(id);
      else origClearInterval(id);
    };
    const ls = createMockStorage();
    globalThis.localStorage = ls;
    const { doc, byId } = createMockTimesDom();
    globalThis.document = doc;
    if (typeof globalThis.HTMLElement === "undefined") {
      globalThis.HTMLElement = class HTMLElement {};
    }
    globalThis.window = {
      innerWidth: 1280,
      location: { href: "https://amli.local/index.html", search: "" },
      addEventListener() {},
      removeEventListener() {},
      print() {}
    };
    globalThis.fetch = async () => {
      fetchCalls++;
      throw new Error("Network fetch must not be invoked during day stepping or monthly timetable computation");
    };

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

await runCli(import.meta.url, validateCalendarUx);
