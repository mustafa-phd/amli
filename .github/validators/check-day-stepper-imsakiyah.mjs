import { performance } from "node:perf_hooks";
import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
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
      ["timesDateNav", "div"],
      ["timesPrevDayBtn", "button"],
      ["timesDateHijri", "span"],
      ["timesDateGreg", "span"],
      ["timesPreviewBadge", "span", { hidden: true }],
      ["timesNextDayBtn", "button"],
      ["timesReturnTodayBtn", "button", { hidden: true }],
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
    ["monthlyTimetableBtn", "button"],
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

export async function validateDayStepperImsakiyah() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origHTMLElement = globalThis.HTMLElement;
  const origLS = globalThis.localStorage;
  const origFetch = globalThis.fetch;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  const origCoords = state.coords ? { ...state.coords } : null;
  const origLocation = state.location ? { ...state.location } : null;
  const origCalc = state.calcSettings ? JSON.parse(JSON.stringify(state.calcSettings)) : null;
  const origHijri = state.hijri ? { ...state.hijri } : null;
  const origProgress = state.progress ? JSON.parse(JSON.stringify(state.progress)) : {};

  let fetchCalls = 0;
  let nextTimerId = 1;
  const activeTimers = new Set();
  try {
    await import("../../assets/js/pages/times.js");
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

    assert(typeof coreHooks.stepPreviewDate === "function", "coreHooks.stepPreviewDate must be registered");
    assert(typeof coreHooks.resetPreviewDate === "function", "coreHooks.resetPreviewDate must be registered");
    assert(typeof coreHooks.getPreviewDateState === "function", "coreHooks.getPreviewDateState must be registered");
    assert(typeof coreHooks.getPreviewDateContext === "function", "coreHooks.getPreviewDateContext must be registered");
    assert(typeof coreHooks.computeMonthlyTimetable === "function", "coreHooks.computeMonthlyTimetable must be registered");
    assert(typeof coreHooks.getRamadanTargetYear === "function", "coreHooks.getRamadanTargetYear must be registered");
    assert(typeof coreHooks.renderWorshipTimes === "function", "coreHooks.renderWorshipTimes must be registered");
    assert(typeof coreHooks.tickWorshipClock === "function", "coreHooks.tickWorshipClock must be registered");
    assert(typeof coreHooks.openStationModal === "function", "coreHooks.openStationModal must be registered");

    // 1. Initial live render
    coreHooks.renderWorshipTimes();
    const liveSubhBefore = state.stations.find(s => s.id === "subh");
    assert(Boolean(liveSubhBefore && liveSubhBefore.time), "Live stations must include subh prayer");
    const liveSubhKeyBefore = liveSubhBefore && liveSubhBefore.time
      ? TzDate.getCivilDateKey(liveSubhBefore.time, "Asia/Baghdad")
      : "";
    const liveSubhMsBefore = liveSubhBefore && liveSubhBefore.time ? liveSubhBefore.time.getTime() : NaN;
    assert(byId.get("timesReturnTodayBtn").hidden === true, "Return to Today button must be hidden on today");
    assert(byId.get("timesPreviewBadge").hidden === true, "Preview badge must be hidden on today");

    // 2. Step forward +1 day & verify tickWorshipClock does NOT reset preview date
    coreHooks.stepPreviewDate(1);
    assert(coreHooks.getPreviewDateState().offsetDays === 1, "Preview offset must be +1 after stepPreviewDate(1)");
    assert(byId.get("timesReturnTodayBtn").hidden === false, "Return to Today button must be visible in preview mode");
    assert(byId.get("timesPreviewBadge").hidden === false, "Preview badge must be visible in preview mode");

    for (let i = 0; i < 3; i++) {
      coreHooks.tickWorshipClock();
    }
    assert(coreHooks.getPreviewDateState().offsetDays === 1, "tickWorshipClock must NEVER reset selected preview date");
    assert(byId.get("timesReturnTodayBtn").hidden === false, "Return to Today button must stay visible after ticks");

    // 3. Live stations & alerts remain anchored to real today while previewing +3 days
    coreHooks.stepPreviewDate(2); // now offset = +3
    assert(coreHooks.getPreviewDateState().offsetDays === 3, "Preview offset must be +3");
    coreHooks.tickWorshipClock();
    const liveSubhDuringPreview = state.stations.find(s => s.id === "subh");
    assert(
      liveSubhDuringPreview &&
      TzDate.getCivilDateKey(liveSubhDuringPreview.time, "Asia/Baghdad") === liveSubhKeyBefore &&
      liveSubhDuringPreview.time.getTime() === liveSubhMsBefore,
      "state.stations must remain anchored to real today while previewing a future date"
    );

    // 4. Outer worship cards must NOT render .card-check-btn (completion is modal-only) and preview cards must be marked .is-preview
    const previewChecks = byId.get("worshipSections").querySelectorAll(".card-check-btn");
    assert(previewChecks.length === 0, "Outer worship cards must not render .card-check-btn (completion is inside modal only)");
    const previewWraps = byId.get("worshipSections").querySelectorAll(".w-card-wrap");
    assert(previewWraps.length > 0, "Preview mode must render prayer cards");
    assert(
      previewWraps.every(wrap => wrap.classList.contains("is-preview")),
      "All worship cards must have .is-preview class in preview mode"
    );
    const previewBadges = byId.get("worshipSections").querySelectorAll(".w-time-badge");
    const badgeHasSeconds = b => {
      const txt = [b.textContent || "", ...(b.children || []).map(c => c.nodeValue || c.textContent || "")].join(" ");
      return /\d{1,2}:\d{2}:\d{2}/.test(txt);
    };
    assert(
      previewBadges.length > 0 && previewBadges.every(badgeHasSeconds),
      "Worship card time badges must display time with seconds (HH:MM:SS)"
    );

    // 4b. Preview station modal disables .acc-check, removes .step-chk, and keeps .acc-toggle & .tasbih-launch-btn active
    if (liveSubhDuringPreview && typeof coreHooks.openStationModal === "function") {
      coreHooks.openStationModal(liveSubhDuringPreview, { previewMode: true });
      const modalBody = byId.get("dlgBody");
      const html = String(modalBody.innerHTML || "");
      assert(!html.includes("step-chk"), "Preview station modal must not render legacy .step-chk elements");
      const accCheckTags = html.match(/<button\b[^>]*class="[^"]*\bacc-check\b[^"]*"[^>]*>/g) || [];
      assert(
        accCheckTags.length > 0 && accCheckTags.every(tag => /\bdisabled\b/.test(tag) && /aria-disabled="true"/.test(tag)),
        "Preview station modal must disable all .acc-check buttons"
      );
      const accToggleTags = html.match(/<button\b[^>]*class="[^"]*\bacc-toggle\b[^"]*"[^>]*>/g) || [];
      assert(
        accToggleTags.length > 0 && accToggleTags.every(tag => !/\bdisabled\b/.test(tag) && !/aria-disabled="true"/.test(tag)),
        "Preview station modal must keep .acc-toggle buttons active for reading"
      );
    }

    // 5. Return to Today restores live mode & clears .is-preview
    coreHooks.resetPreviewDate();
    assert(coreHooks.getPreviewDateState().offsetDays === 0, "resetPreviewDate must restore offsetDays to 0");
    assert(byId.get("timesReturnTodayBtn").hidden === true, "Return to Today button must hide after reset");
    const liveChecks = byId.get("worshipSections").querySelectorAll(".card-check-btn");
    assert(liveChecks.length === 0, "Live worship cards must also keep completion inside modal only (0 outer .card-check-btn)");
    const liveWraps = byId.get("worshipSections").querySelectorAll(".w-card-wrap");
    assert(
      liveWraps.length > 0 && liveWraps.every(wrap => !wrap.classList.contains("is-preview")),
      "Returning to today must clear .is-preview from worship cards"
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

    // 9. Post-sunset regression check: preview dates stay anchored to resolved Hijri dates & match computeMonthlyTimetable
    const savedHijriForPostSunset = state.hijri ? { ...state.hijri } : null;
    try {
      const postSunsetNow = new Date("2026-12-10T20:00:00+03:00");
      state.hijri = { year: 1448, month: 7, day: 2 };
      const rajabTable = coreHooks.computeMonthlyTimetable({
        year: 1448,
        month: 7,
        coords: state.coords,
        calcSettings: state.calcSettings,
        timeZone: "Asia/Baghdad",
        todayHijri: { year: 1448, month: 7, day: 2 },
        now: postSunsetNow
      });

      const checkOffsetAgainstRow = (offset, expectedDay) => {
        coreHooks.resetPreviewDate();
        if (offset !== 0) coreHooks.stepPreviewDate(offset);
        const ctx = coreHooks.getPreviewDateContext(postSunsetNow);
        const row = rajabTable.rows[expectedDay - 1];
        assert(Boolean(row), `Missing Rajab 1448 timetable row for day ${expectedDay}`);
        assert(
          ctx.hijri.year === 1448 && ctx.hijri.month === 7 && ctx.hijri.day === expectedDay,
          `Post-sunset offset ${offset} expected Hijri 1448-07-${expectedDay}, got ${ctx.hijri.year}-${ctx.hijri.month}-${ctx.hijri.day}`
        );
        assert(
          ctx.civil.key === row.civil.key && ctx.civil.dow === row.civil.dow,
          `Post-sunset offset ${offset} expected civil ${row.civil.key} (dow=${row.civil.dow}), got ${ctx.civil.key} (dow=${ctx.civil.dow})`
        );
        assert(
          ctx.targetDate.getTime() === row.gregDate.getTime(),
          `Post-sunset offset ${offset} targetDate (${ctx.targetDate.toISOString()}) must match timetable gregDate (${row.gregDate.toISOString()})`
        );
      };

      checkOffsetAgainstRow(0, 2);
      checkOffsetAgainstRow(1, 3);
      checkOffsetAgainstRow(-1, 1);
      coreHooks.resetPreviewDate();

      // Fallback when state.hijri is unset must also be sunset-aware
      state.hijri = null;
      const fallbackCtx = coreHooks.getPreviewDateContext(postSunsetNow);
      const expectedFallbackHijri = computeAutoHijriDate(postSunsetNow, null, "Asia/Baghdad");
      const unrolledHijri = computeAutoHijriDate(postSunsetNow, 0, "Asia/Baghdad");
      assert(
        fallbackCtx.hijri.year === expectedFallbackHijri.year &&
        fallbackCtx.hijri.month === expectedFallbackHijri.month &&
        fallbackCtx.hijri.day === expectedFallbackHijri.day,
        `Post-sunset fallback expected Hijri ${expectedFallbackHijri.year}-${expectedFallbackHijri.month}-${expectedFallbackHijri.day}, got ${fallbackCtx.hijri.year}-${fallbackCtx.hijri.month}-${fallbackCtx.hijri.day}`
      );
      assert(
        fallbackCtx.hijri.day !== unrolledHijri.day || fallbackCtx.hijri.month !== unrolledHijri.month,
        "Post-sunset fallback must advance Hijri date past unrolled civil date"
      );
    } finally {
      state.hijri = savedHijriForPostSunset;
      coreHooks.resetPreviewDate();
    }

    // 10. Static checks: index.html (calendar stepper removed from home), times.css @media print, Imsakiyah focusability & focus preservation, sw.js & 5 HTML pages cache bust
    const indexHtml = readText("index.html");
    assert(!indexHtml.includes('id="timesDateNav"'), "index.html must not contain removed #timesDateNav calendar section");
    const timesJs = readText("assets/js/pages/times.js");
    assert(
      timesJs.includes("preserveFocusAcrossRender") && /preserveFocusAcrossRender\(\s*dlgBody\b/.test(timesJs),
      "assets/js/pages/times.js must wrap renderMonthlyTimetableBody dlgBody.innerHTML rebuild in preserveFocusAcrossRender"
    );
    assert(
      /<div\s+class="imsakiyah-table-wrap"\s+tabindex="0"\s+role="region"\s+aria-label="/.test(timesJs),
      "assets/js/pages/times.js .imsakiyah-table-wrap must have tabindex=\"0\", role=\"region\", and localized aria-label"
    );
    const timesCss = readText("assets/css/times.css");
    assert(timesCss.includes("@media print"), "assets/css/times.css missing @media print rules");
    assert(timesCss.includes("#appBar") && timesCss.includes("#bottomNav"), "assets/css/times.css print rules must hide #appBar and #bottomNav");
    assert(
      /\.imsakiyah-table-wrap:focus-visible\{[^}]*--focus-ring-width[^}]*--focus-ring-color[^}]*--focus-ring-offset[^}]*--focus-ring-inner/.test(timesCss),
      "assets/css/times.css must define .imsakiyah-table-wrap:focus-visible using shared --focus-ring-* tokens"
    );

    // 10b. Runtime focus-preservation check for preserveFocusAcrossRender (same-id retention, fallback, and no focus stealing)
    {
      const savedDoc = globalThis.document;
      try {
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
        globalThis.document = {
          body: bodyEl,
          documentElement: { tagName: "HTML" },
          get activeElement() { return activeEl; },
          getElementById(id) {
            if (currentBtn && currentBtn.id === id) return currentBtn;
            if (id === "dlgCloseBtn") return fallbackBtn;
            return null;
          }
        };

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
      } finally {
        globalThis.document = savedDoc;
      }
    }

    const swSrc = readText("sw.js");
    const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
    const cacheVer = swMatch ? Number(swMatch[1]) : 0;
    assert(cacheVer >= 132, `sw.js CACHE_NAME must be mafatih-m3-v132 or newer (got ${cacheVer})`);
    const expectedQuery = `?v=${cacheVer}`;
    assert(swSrc.includes(`./assets/css/times.css${expectedQuery}`), `sw.js missing times.css${expectedQuery}`);
    assert(swSrc.includes(`./assets/js/pages/times.js${expectedQuery}`), `sw.js missing times.js${expectedQuery}`);
    for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
      const htmlSrc = readText(htmlFile);
      assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
      assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
    }

    return {
      name: "day-stepper-imsakiyah",
      ok: errors.length === 0,
      errors,
      summary: `Day stepper decoupling, DST shift, live alert anchoring, disabled preview checkboxes, ${ramadanTable.daysCount}-day Ramadan Imsakiyah (${elapsedMs.toFixed(1)}ms, 0 network calls), print CSS, and v${cacheVer} cache bust verified`
    };
  } finally {
    if (typeof coreHooks.resetPreviewDate === "function") {
      try { coreHooks.resetPreviewDate(); } catch {}
    }
    globalThis.document = origDoc;
    globalThis.window = origWin;
    if (origHTMLElement === undefined) delete globalThis.HTMLElement;
    else globalThis.HTMLElement = origHTMLElement;
    globalThis.localStorage = origLS;
    globalThis.fetch = origFetch;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
    if (origCoords) state.coords = origCoords;
    if (origLocation) state.location = origLocation;
    if (origCalc) state.calcSettings = origCalc;
    if (origHijri) state.hijri = origHijri;
    state.progress = origProgress;
  }
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateDayStepperImsakiyah();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
