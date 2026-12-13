import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import calendarSchedule from "../data/calendar_schedule.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");

function loadOccasionHelpersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const start = html.indexOf("function matchesCalendarRule(");
  const end = html.indexOf("function getDayMatches(");
  assert.ok(start !== -1 && end !== -1 && end > start, "Could not locate calendar matchers in index.html");
  const code = html.slice(start, end) + "\nmoduleExports = { matchDayItems, hasDateSpecificOccasion, matchesDateSpecificCalendarRule };";
  const sandbox = { moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

function loadHijriHelpersFromIndexHtml(options = {}) {
  const { disableIntlUmmAlQura = false, customIntl = null } = options;
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = html.indexOf("function openHijriAdjustModal(");

  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(offsetStart !== -1 && offsetEnd > offsetStart, "Could not locate Hijri Offset Control");

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };

  const state = { hijriOffset: 0, hijri: null, viewHijri: null, selectedDay: null };
  const elements = {
    "#hijriDateLabel": { textContent: "" },
    "#hijriOffsetBadge": { textContent: "", hidden: true },
    "#hijriBarResetBtn": { hidden: true },
    "#hijriOffsetBtn": {
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; },
    },
  };

  const preamble = `
    const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
    const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
    const HIJRI_OFFSET_MIN = -2;
    const HIJRI_OFFSET_MAX = 2;
    const $ = (sel) => elements[sel] || null;
    function getBaseTimes(now) {
      return { pt: { maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 15, 0) } };
    }
  `;

  const code = [
    preamble,
    html.slice(configStart, configEnd),
    html.slice(utilStart, utilEnd),
    html.slice(offsetStart, offsetEnd),
    "moduleExports = { HIJRI_CONFIG, HIJRI_INTL, parseIntlDigits, createIntlUmmAlQuraEngine, applyHijriMonthsTable, isHijriLeapYear, tabularMonthLen, monthLen, compareHijriDates, diffHijriDays, addHijriDays, getSunsetBoundaryTime, getSunsetRollover, getMaghribRollover, getIslamicDayContext, hijriToGregorian, normalizeHijriOffset, readHijriOffset, migrateLegacyHijriOverride, computeAutoHijriDate, loadHijriDate, syncHijriDisplay };",
  ].join("\n");

  const sandbox = { localStorage, state, elements, moduleExports: null };
  if (customIntl) {
    sandbox.Intl = customIntl;
  } else if (disableIntlUmmAlQura) {
    sandbox.Intl = {
      DateTimeFormat: function MockDateTimeFormat() {
        return {
          resolvedOptions: () => ({ calendar: "gregory", numberingSystem: "latn", timeZone: "UTC" }),
          formatToParts: () => [],
        };
      },
    };
  }
  vm.runInNewContext(code, sandbox);
  return { ...sandbox.moduleExports, localStorage, state, elements };
}

test("normalizeHijriOffset and readHijriOffset clamp corrupt and out-of-range values to 0", () => {
  const { normalizeHijriOffset, readHijriOffset, localStorage } = loadHijriHelpersFromIndexHtml();

  for (const valid of [-2, -1, 0, 1, 2]) {
    assert.equal(normalizeHijriOffset(valid), valid);
    assert.equal(normalizeHijriOffset(String(valid)), valid);
  }
  assert.equal(normalizeHijriOffset("+2"), 2);

  for (const invalid of [-3, 3, 99, -100, "5", "-4", "abc", "1.5", "", null, undefined, NaN]) {
    assert.equal(normalizeHijriOffset(invalid), 0, `Expected ${String(invalid)} to normalize to 0`);
  }

  localStorage.setItem("mafatih_hijri_offset", "5");
  assert.equal(readHijriOffset(), 0);
  assert.equal(localStorage.getItem("mafatih_hijri_offset"), "0");

  localStorage.setItem("mafatih_hijri_offset", "not-a-number");
  assert.equal(readHijriOffset(), 0);
  assert.equal(localStorage.getItem("mafatih_hijri_offset"), "0");

  localStorage.setItem("mafatih_hijri_offset", "-2");
  assert.equal(readHijriOffset(), -2);
});

test("loadHijriDate uses Intl islamic-umalqura without reading HIJRI_CONFIG.monthLengths, applies relative offset, and advances daily", () => {
  const { HIJRI_CONFIG, HIJRI_INTL, loadHijriDate, localStorage, state, elements } = loadHijriHelpersFromIndexHtml();
  assert.equal(HIJRI_INTL.supported, true);
  assert.equal(HIJRI_CONFIG.calendarEngine, "islamic-umalqura");

  // Poison HIJRI_CONFIG.monthLengths to guarantee Intl mode never reads it
  HIJRI_CONFIG.monthLengths = new Proxy({}, {
    get() {
      throw new Error("HIJRI_CONFIG.monthLengths must not be read when islamic-umalqura is supported");
    },
  });

  // Legacy override should be deleted and ignored when modern offset exists
  localStorage.setItem("mafatih_hijri_override", JSON.stringify({ year: 1445, month: 1, day: 1 }));
  localStorage.setItem("mafatih_hijri_offset", "1");

  // Under Umm al-Qura: 2026-12-10 => 1 Rajab 1448 (before Maghrib), so +1 => 2 Rajab 1448
  loadHijriDate(new Date(2026, 11, 10, 12, 0, 0));
  assert.equal(localStorage.getItem("mafatih_hijri_override"), null);
  assert.equal(state.hijriOffset, 1);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  assert.equal(elements["#hijriDateLabel"].textContent, "2 رجب 1448");
  assert.equal(elements["#hijriOffsetBadge"].hidden, false);
  assert.equal(elements["#hijriOffsetBadge"].textContent, "+1");
  assert.equal(elements["#hijriBarResetBtn"].hidden, false);

  // Next day (2026-12-11 before Maghrib) advances automatically with the same +1 offset
  loadHijriDate(new Date(2026, 11, 11, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 3 });

  // After Maghrib on 2026-12-11 advances by another Hijri day
  loadHijriDate(new Date(2026, 11, 11, 18, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 4 });

  // Negative offset across month boundary (2026-12-10 is 1 Rajab 1448; Jumada II 1448 has 29 days in Umm al-Qura => -2 => 28 Jumada II 1448)
  localStorage.setItem("mafatih_hijri_offset", "-2");
  loadHijriDate(new Date(2026, 11, 10, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 6, day: 28 });
  assert.equal(elements["#hijriOffsetBadge"].textContent, "-2");

  // Resetting to 0 hides the offset badge and inline reset button
  localStorage.setItem("mafatih_hijri_offset", "0");
  loadHijriDate(new Date(2026, 11, 10, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });
  assert.equal(elements["#hijriOffsetBadge"].hidden, true);
  assert.equal(elements["#hijriBarResetBtn"].hidden, true);
});

test("hasDateSpecificOccasion marks date-specific annual and first-of-month days while excluding whole-month and weekly deeds", () => {
  const { hasDateSpecificOccasion, matchDayItems } = loadOccasionHelpersFromIndexHtml();

  // Rajab 1448 (month 7, 30 days). Use a non-Friday weekday (Tuesday=2) and non-solar-occasion date (Jan 1)
  const dottedDays = [];
  for (let d = 1; d <= 30; d++) {
    if (hasDateSpecificOccasion(fullDataset, 1448, 7, d, 30, 2, 1, 1, calendarSchedule)) {
      dottedDays.push(d);
    }
  }
  // Date-specific Rajab occasions: 1, 13, 15, 25, 27, 30 (last day) — NOT all 30 days
  assert.deepEqual(dottedDays, [1, 13, 15, 25, 27, 30]);

  // Verify day 2 of Rajab still has whole-month items in matchDayItems, but NO occasion dot
  const day2All = matchDayItems(fullDataset, 1448, 7, 2, 30, 5, 1, 1, calendarSchedule);
  assert.ok(day2All.length > 0, "Expected whole-month/weekly items on 2 Rajab in matchDayItems");
  assert.equal(
    hasDateSpecificOccasion(fullDataset, 1448, 7, 2, 30, 5, 1, 1, calendarSchedule),
    true,
    "First Friday of Rajab (Laylat al-Ragha'ib) is a date-specific annual occasion"
  );
  // Second Friday of Rajab (day 9, dow=5) has weekly Friday deeds in matchDayItems, but NO occasion dot
  assert.equal(
    hasDateSpecificOccasion(fullDataset, 1448, 7, 9, 30, 5, 1, 1, calendarSchedule),
    false,
    "Weekly Friday items and whole-month deeds must not produce an occasion dot on 9 Rajab"
  );

  // First-of-month (شهري (كل شهر)) marks day 1 even in a month without annual day-1 items (e.g. Jumada I = month 5)
  assert.equal(hasDateSpecificOccasion(fullDataset, 1448, 5, 1, 30, 2, 1, 1, calendarSchedule), true);
  assert.equal(hasDateSpecificOccasion(fullDataset, 1448, 5, 2, 30, 2, 1, 1, calendarSchedule), false);
});

test("tabular fallback monthLen implements 30-year leap-year cycle (11 leap, 19 common) and honors HIJRI_CONFIG overrides", () => {
  const { isHijriLeapYear, monthLen, HIJRI_CONFIG, HIJRI_INTL } = loadHijriHelpersFromIndexHtml({ disableIntlUmmAlQura: true });
  assert.equal(HIJRI_INTL.supported, false);
  assert.equal(HIJRI_CONFIG.calendarEngine, "tabular");

  let leapYears = 0;
  let commonYears = 0;
  let totalDays = 0;
  for (let y = 1449; y < 1479; y++) {
    let yearDays = 0;
    for (let m = 1; m <= 12; m++) {
      yearDays += monthLen(y, m);
    }
    totalDays += yearDays;
    if (yearDays === 355) {
      leapYears++;
      assert.equal(isHijriLeapYear(y), true);
      assert.equal(monthLen(y, 12), 30);
    } else if (yearDays === 354) {
      commonYears++;
      assert.equal(isHijriLeapYear(y), false);
      assert.equal(monthLen(y, 12), 29);
    } else {
      assert.fail(`Unexpected Hijri year length ${yearDays} for year ${y}`);
    }
  }

  assert.equal(leapYears, 11);
  assert.equal(commonYears, 19);
  assert.equal(totalDays, 10631);
  assert.ok(Math.abs(totalDays - 30 * 354.367) < 1, "30-year span must match mean synodic lunar year within 1 day");

  // Explicit override in HIJRI_CONFIG.monthLengths takes precedence in tabular fallback mode
  const leapYear = 1450;
  assert.equal(isHijriLeapYear(leapYear), true);
  assert.equal(monthLen(leapYear, 12), 30);
  HIJRI_CONFIG.monthLengths[`${leapYear}-12`] = 29;
  assert.equal(monthLen(leapYear, 12), 29);
});

test("diffHijriDays eliminates skipped/duplicated Gregorian dates and weekday mismatches across all 12 months of 1448 from 1 Sha'ban", () => {
  const { monthLen, diffHijriDays, addHijriDays, hijriToGregorian, loadHijriDate } = loadHijriHelpersFromIndexHtml();
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  assert.equal(html.includes("curDayOfYear"), false, "Approximate curDayOfYear formula must be removed");
  assert.equal(html.includes("approxOffset"), false, "Approximate approxOffset calculation must be removed");

  // Base date: even month 1 Sha'ban 1448 (2027-01-09 in Umm al-Qura)
  const baseHijri = { year: 1448, month: 8, day: 1 };
  const baseGreg = new Date(2027, 0, 9);
  loadHijriDate(new Date(2027, 0, 9, 12, 0, 0));

  // Verify all 12 months of 1448 produce continuous Gregorian dates with 0 skips, 0 duplicates, 0 weekday mismatches
  const seenGregDates = new Set();
  let prevTime = null;
  let totalDays = 0;

  for (let m = 1; m <= 12; m++) {
    const len = monthLen(1448, m);
    const firstGreg = hijriToGregorian(1448, m, 1, new Date(2027, 0, 9, 12, 0, 0));

    for (let d = 1; d <= len; d++) {
      // Calendar grid Gregorian date (from month start + (d - 1))
      const calGreg = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
      // getDayMatches Gregorian date (from hijriToGregorian)
      const matchGreg = hijriToGregorian(1448, m, d, new Date(2027, 0, 9, 12, 0, 0));
      // diffHijriDays consistency check
      const diffOffset = diffHijriDays(baseHijri, { year: 1448, month: m, day: d });
      const diffGreg = new Date(baseGreg.getFullYear(), baseGreg.getMonth(), baseGreg.getDate() + diffOffset);

      assert.equal(calGreg.getTime(), matchGreg.getTime(), `Calendar vs matchDayItems mismatch on 1448-${m}-${d}`);
      assert.equal(calGreg.getTime(), diffGreg.getTime(), `Calendar vs diffHijriDays mismatch on 1448-${m}-${d}`);
      assert.equal(calGreg.getDay(), matchGreg.getDay(), `Weekday mismatch on 1448-${m}-${d}`);

      const key = `${calGreg.getFullYear()}-${calGreg.getMonth() + 1}-${calGreg.getDate()}`;
      assert.equal(seenGregDates.has(key), false, `Duplicate Gregorian date ${key} on 1448-${m}-${d}`);
      seenGregDates.add(key);

      if (prevTime !== null) {
        const stepDays = Math.round((calGreg.getTime() - prevTime) / 86400000);
        assert.equal(stepDays, 1, `Non-consecutive Gregorian date step (${stepDays} days) on 1448-${m}-${d}`);
      }
      prevTime = calGreg.getTime();
      totalDays++;
    }
  }
  assert.ok(totalDays === 354 || totalDays === 355, `Expected 354 or 355 days in Hijri year 1448, got ${totalDays}`);

  // Round-trip diffHijriDays(a, addHijriDays(a, k)) === k across multi-year leap spans
  const origin = { year: 1448, month: 8, day: 15 };
  for (const delta of [-1100, -355, -354, -30, -29, -1, 0, 1, 29, 30, 354, 355, 1100]) {
    const shifted = addHijriDays(origin, delta);
    assert.equal(diffHijriDays(origin, shifted), delta, `Round-trip failed for delta=${delta}`);
  }
});

test("syncHijriRollover advances Hijri date, header, calendar, and occasions automatically across Maghrib", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = html.indexOf("function openHijriAdjustModal(");
  const rolloverStart = html.indexOf("function syncHijriRollover(");
  const rolloverEnd = html.indexOf("/* Offline City Catalog");

  assert.ok(rolloverStart !== -1 && rolloverEnd > rolloverStart, "Could not locate syncHijriRollover in index.html");

  const storageMap = new Map();
  const localStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };
  const state = {
    hijriOffset: 0,
    hijri: null,
    viewHijri: null,
    selectedDay: null,
    renderedTabs: { calendar: false },
    dirtyTabs: { calendar: true },
  };
  const elements = {
    "#hijriDateLabel": { textContent: "" },
    "#hijriOffsetBadge": { textContent: "", hidden: true },
    "#hijriBarResetBtn": { hidden: true },
    "#hijriOffsetBtn": { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } },
  };
  const calls = { clearCache: 0, cancelDebounce: 0, loadProgress: 0, renderCalendar: 0, renderDayOccasions: 0 };

  const preamble = `
    const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
    const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
    const HIJRI_OFFSET_MIN = -2;
    const HIJRI_OFFSET_MAX = 2;
    const $ = (sel) => elements[sel] || null;
    const dayMatchCache = { clear() { calls.clearCache++; } };
    const debouncedRenderDayOccasions = { cancel() { calls.cancelDebounce++; } };
    function getBaseTimes(now) {
      return { pt: { maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 15, 0) } };
    }
    function loadProgressStore() { calls.loadProgress++; }
    function renderCalendar() { calls.renderCalendar++; }
    function renderDayOccasions() { calls.renderDayOccasions++; }
  `;

  const code = [
    preamble,
    html.slice(configStart, configEnd),
    html.slice(utilStart, utilEnd),
    html.slice(offsetStart, offsetEnd),
    html.slice(rolloverStart, rolloverEnd),
    "moduleExports = { loadHijriDate, syncHijriRollover };",
  ].join("\n");

  const sandbox = { localStorage, state, elements, calls, moduleExports: null };
  vm.runInNewContext(code, sandbox);
  const { loadHijriDate, syncHijriRollover } = sandbox.moduleExports;

  // Before Maghrib on 2026-12-10 (1 Rajab 1448 in Umm al-Qura) with +1 offset => 2 Rajab 1448
  localStorage.setItem("mafatih_hijri_offset", "1");
  loadHijriDate(new Date(2026, 11, 10, 17, 14, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  assert.equal(elements["#hijriBarResetBtn"].hidden, false);

  // Still before Maghrib => no rollover
  assert.equal(syncHijriRollover(new Date(2026, 11, 10, 17, 14, 59)), false);
  assert.equal(calls.renderCalendar, 0);

  // Cross Maghrib (17:15:00) => automatic rollover to 3 Rajab 1448 while keeping +1 offset
  assert.equal(syncHijriRollover(new Date(2026, 11, 10, 17, 15, 0)), true);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 3 });
  assert.deepEqual({ ...state.viewHijri }, { year: 1448, month: 7, day: 3 });
  assert.deepEqual({ ...state.selectedDay }, { year: 1448, month: 7, day: 3 });
  assert.equal(elements["#hijriDateLabel"].textContent, "3 رجب 1448");
  assert.equal(calls.clearCache, 1);
  assert.equal(calls.loadProgress, 1);
  assert.equal(calls.renderCalendar, 1);
  assert.equal(calls.renderDayOccasions, 1);

  // Inline reset button hides when offset returns to 0
  localStorage.setItem("mafatih_hijri_offset", "0");
  loadHijriDate(new Date(2026, 11, 10, 17, 15, 0));
  assert.equal(elements["#hijriBarResetBtn"].hidden, true);
});

test("getMaghribRollover and hijriToGregorian share rollover and Gregorian offset logic across Maghrib, offsets, and multi-year spans", () => {
  const { getMaghribRollover, hijriToGregorian, loadHijriDate, addHijriDays, localStorage, state } = loadHijriHelpersFromIndexHtml();

  // Before, at, and after Maghrib (17:15:00 in test preamble) on 2026-12-10 (1 Rajab 1448 in Umm al-Qura)
  const beforeMaghrib = new Date(2026, 11, 10, 17, 14, 59);
  const atMaghrib = new Date(2026, 11, 10, 17, 15, 0);
  const afterMaghrib = new Date(2026, 11, 10, 20, 0, 0);
  assert.equal(getMaghribRollover(beforeMaghrib), 0);
  assert.equal(getMaghribRollover(atMaghrib), 1);
  assert.equal(getMaghribRollover(afterMaghrib), 1);

  // Automatic date on 2026-12-10 before Maghrib => 1 Rajab 1448
  localStorage.setItem("mafatih_hijri_offset", "0");
  loadHijriDate(beforeMaghrib);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });
  const sameDayBefore = hijriToGregorian(1448, 7, 1, beforeMaghrib);
  assert.equal(sameDayBefore.getFullYear(), 2026);
  assert.equal(sameDayBefore.getMonth(), 11);
  assert.equal(sameDayBefore.getDate(), 10);
  assert.equal(sameDayBefore.getDay(), new Date(2026, 11, 10).getDay());

  // After Maghrib on 2026-12-10 => 2 Rajab 1448 maps to 2026-12-11
  loadHijriDate(afterMaghrib);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  const sameDayAfter = hijriToGregorian(1448, 7, 2, afterMaghrib);
  assert.equal(sameDayAfter.getFullYear(), 2026);
  assert.equal(sameDayAfter.getMonth(), 11);
  assert.equal(sameDayAfter.getDate(), 11);
  assert.equal(sameDayAfter.getDay(), new Date(2026, 11, 11).getDay());

  // With non-zero mafatih_hijri_offset (+1) before Maghrib => 2 Rajab 1448 maps to 2026-12-10
  localStorage.setItem("mafatih_hijri_offset", "1");
  loadHijriDate(beforeMaghrib);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  const shiftedToday = hijriToGregorian(1448, 7, 2, beforeMaghrib);
  assert.equal(shiftedToday.getFullYear(), 2026);
  assert.equal(shiftedToday.getMonth(), 11);
  assert.equal(shiftedToday.getDate(), 10);

  // Negative and large multi-year offsets normalize cleanly in local time (00:00:00)
  for (const delta of [-730, -355, -30, -1, 0, 1, 30, 355, 730]) {
    const targetHijri = addHijriDays(state.hijri, delta);
    const actual = hijriToGregorian(targetHijri.year, targetHijri.month, targetHijri.day, beforeMaghrib);
    const expected = new Date(2026, 11, 10 + delta);
    assert.equal(actual.getTime(), expected.getTime(), `Mismatch for delta=${delta}`);
    assert.equal(actual.getHours(), 0, `Expected local midnight for delta=${delta}`);
  }

  // Ensure rollover check is centralized in getSunsetRollover (zero raw now >= pt.maghrib checks)
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const maghribMatches = html.match(/now\s*>=\s*pt\.maghrib/g) || [];
  assert.equal(maghribMatches.length, 0, "Expected zero direct now >= pt.maghrib rollover checks");
  assert.match(html, /function getSunsetRollover\(/, "Expected centralized getSunsetRollover helper");
  assert.match(html, /function getIslamicDayContext\(/, "Expected shared getIslamicDayContext resolver");
  assert.match(html, /بعد غروب الشمس/, "Expected Hijri adjustment dialog note to refer to sunset");
  assert.match(html, /\(بعد الغروب\)/, "Expected Hijri adjustment dialog preview suffix to refer to sunset");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v29 or newer", () => {
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 29, `Expected CACHE_NAME >= v29, got v${m[1]}`);
});

test("data/hijri_months.json is valid multi-year lunar table cached by sw.js under v31+", () => {
  const tablePath = path.join(ROOT, "data", "hijri_months.json");
  assert.ok(fs.existsSync(tablePath), "Expected data/hijri_months.json to exist");
  const table = JSON.parse(fs.readFileSync(tablePath, "utf8"));
  assert.ok(Number.isInteger(table.version) && table.version >= 1, "Table must declare integer version >= 1");
  assert.ok(table.years && typeof table.years === "object", "Table must include years object");
  const yearKeys = Object.keys(table.years);
  assert.ok(yearKeys.length >= 5, `Expected multi-year table (>= 5 years), got ${yearKeys.length}`);
  for (const y of yearKeys) {
    assert.match(y, /^\d{4}$/);
    const arr = table.years[y];
    assert.equal(arr.length, 12, `Year ${y} must define 12 month lengths`);
    for (const len of arr) {
      assert.ok(len === 29 || len === 30, `Invalid month length ${len} in year ${y}`);
    }
  }

  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  assert.doesNotMatch(sw, /['"]\.\/data\/hijri_months\.json['"]/, "sw.js should cache ./data/hijri_months.json on demand rather than precaching it");
  assert.match(sw, /url\.pathname\.includes\(['"]\/data\/['"]\)/);
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m && Number(m[1]) >= 36, `Expected CACHE_NAME >= v36, got ${m ? m[0] : "none"}`);
});

test("applyHijriMonthsTable merges external regional lengths, ignores invalid payloads, and preserves tabular fallback", () => {
  const { applyHijriMonthsTable, monthLen, HIJRI_CONFIG, isHijriLeapYear } = loadHijriHelpersFromIndexHtml({ disableIntlUmmAlQura: true });
  const table = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "hijri_months.json"), "utf8"));

  // Invalid payloads fail safely without corrupting embedded defaults
  assert.equal(applyHijriMonthsTable(null).applied, false);
  assert.equal(applyHijriMonthsTable([]).applied, false);
  assert.equal(applyHijriMonthsTable({ years: { "1448": [31, 29] } }).applied, false);
  assert.equal(HIJRI_CONFIG.tableSource, "embedded");

  // Valid external table applies cleanly
  const res = applyHijriMonthsTable(table);
  assert.equal(res.applied, true);
  assert.ok(res.count >= 60);
  assert.equal(HIJRI_CONFIG.tableSource, "external");
  assert.equal(HIJRI_CONFIG.tableVersion, table.version);

  // Regional override in external table takes precedence in tabular fallback mode
  const custom = {
    version: 2,
    years: {
      "1449": [30, 30, 29, 29, 30, 29, 30, 29, 30, 29, 30, 29]
    }
  };
  const res2 = applyHijriMonthsTable(custom);
  assert.equal(res2.applied, true);
  assert.equal(res2.changed, true);
  assert.equal(monthLen(1449, 2), 30);
  assert.equal(monthLen(1449, 3), 29);

  // Unlisted far-future year still uses 30-year tabular leap-year fallback
  assert.equal(monthLen(1460, 12), isHijriLeapYear(1460) ? 30 : 29);
});

test("migrateLegacyHijriOverride converts in-range legacy {year, month, day} to relative offset and clamps stale overrides to 0", () => {
  const { loadHijriDate, localStorage, state } = loadHijriHelpersFromIndexHtml();
  const baseNoon = new Date(2026, 11, 10, 12, 0, 0); // auto = 1448-07-01 in Umm al-Qura

  // In-range legacy static date (1448-07-02 => +1 day) migrates to relative offset +1
  localStorage.clear();
  localStorage.setItem("mafatih_hijri_override", JSON.stringify({ year: 1448, month: 7, day: 2 }));
  loadHijriDate(baseNoon);
  assert.equal(localStorage.getItem("mafatih_hijri_override"), null);
  assert.equal(localStorage.getItem("mafatih_hijri_offset"), "1");
  assert.equal(state.hijriOffset, 1);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });

  // Next day advances automatically instead of freezing on 1448-07-02
  loadHijriDate(new Date(2026, 11, 11, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 3 });

  // Stale legacy static date (year 1445) migrates safely to 0
  localStorage.clear();
  localStorage.setItem("mafatih_hijri_override", JSON.stringify({ year: 1445, month: 1, day: 1 }));
  loadHijriDate(baseNoon);
  assert.equal(localStorage.getItem("mafatih_hijri_override"), null);
  assert.equal(localStorage.getItem("mafatih_hijri_offset"), "0");
  assert.equal(state.hijriOffset, 0);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });
});

test("header Hijri button opens Material 3 dialog in #modalRoot and calendar continuity holds from both odd and even active months", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  assert.match(html, /id="hijriOffsetBtn"[^>]*aria-haspopup="dialog"[^>]*aria-controls="modalRoot"/);
  assert.equal(html.includes('id="hijriOffsetMenu"'), false, "Legacy dropdown menu #hijriOffsetMenu should be replaced by #modalRoot dialog");

  const { monthLen, diffHijriDays } = loadHijriHelpersFromIndexHtml();
  const activeMonths = [
    { label: "odd (1 Rajab 1448)", baseHijri: { year: 1448, month: 7, day: 1 }, baseGreg: new Date(2026, 11, 10) },
    { label: "even (1 Sha'ban 1448)", baseHijri: { year: 1448, month: 8, day: 1 }, baseGreg: new Date(2027, 0, 9) },
  ];

  for (const { label, baseHijri, baseGreg } of activeMonths) {
    const seen = new Set();
    let prev = null;
    for (let m = 1; m <= 12; m++) {
      const len = monthLen(1448, m);
      for (let d = 1; d <= len; d++) {
        const offset = diffHijriDays(baseHijri, { year: 1448, month: m, day: d });
        const g = new Date(baseGreg.getFullYear(), baseGreg.getMonth(), baseGreg.getDate() + offset);
        const key = `${g.getFullYear()}-${g.getMonth() + 1}-${g.getDate()}`;
        assert.equal(seen.has(key), false, `Duplicate Gregorian date ${key} from ${label}`);
        seen.add(key);
        if (prev !== null) {
          assert.equal(Math.round((g.getTime() - prev) / 86400000), 1, `Skipped Gregorian date on 1448-${m}-${d} from ${label}`);
        }
        prev = g.getTime();
      }
    }
    assert.ok(seen.size === 354 || seen.size === 355, `Expected 354 or 355 unique Gregorian dates from ${label}, got ${seen.size}`);
  }
});

test("multi-year navigation across 1448 through 1458 stays aligned with Intl islamic-umalqura with 0 skips, duplicates, or weekday mismatches", () => {
  const { HIJRI_INTL, monthLen, hijriToGregorian, loadHijriDate, localStorage } = loadHijriHelpersFromIndexHtml();
  assert.equal(HIJRI_INTL.supported, true);
  localStorage.setItem("mafatih_hijri_offset", "0");
  loadHijriDate(new Date(2026, 11, 10, 12, 0, 0));

  const seen = new Set();
  let prevTime = null;
  for (let y = 1448; y <= 1458; y++) {
    for (let m = 1; m <= 12; m++) {
      const len = monthLen(y, m);
      assert.ok(len === 29 || len === 30, `Invalid month length ${len} for ${y}-${m}`);
      const firstGreg = hijriToGregorian(y, m, 1);
      for (let d = 1; d <= len; d++) {
        const g = hijriToGregorian(y, m, d);
        const stepped = new Date(firstGreg.getFullYear(), firstGreg.getMonth(), firstGreg.getDate() + (d - 1));
        assert.equal(g.getTime(), stepped.getTime(), `Stepped date mismatch on ${y}-${m}-${d}`);
        assert.equal(g.getDay(), stepped.getDay(), `Weekday mismatch on ${y}-${m}-${d}`);

        const roundTrip = HIJRI_INTL.fromGregorian(g.getFullYear(), g.getMonth() + 1, g.getDate());
        assert.deepEqual({ ...roundTrip }, { year: y, month: m, day: d }, `Intl round-trip mismatch on ${y}-${m}-${d}`);

        const key = `${g.getFullYear()}-${g.getMonth() + 1}-${g.getDate()}`;
        assert.equal(seen.has(key), false, `Duplicate Gregorian date ${key} on ${y}-${m}-${d}`);
        seen.add(key);

        if (prevTime !== null) {
          assert.equal(Math.round((g.getTime() - prevTime) / 86400000), 1, `Skipped Gregorian date on ${y}-${m}-${d}`);
        }
        prevTime = g.getTime();
      }
    }
  }
  assert.ok(seen.size >= 3890 && seen.size <= 3905, `Expected ~3898 days across 11 Hijri years, got ${seen.size}`);
});

test("Intl Umm al-Qura parser handles localized Arabic-Indic and Extended Arabic-Indic digits safely", () => {
  const realFmt = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    timeZone: "UTC",
  });
  const toArabicIndic = (str) => String(str).replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)));
  const customIntl = {
    DateTimeFormat: function LocalizedDateTimeFormat() {
      return {
        resolvedOptions: () => ({ calendar: "islamic-umalqura", numberingSystem: "arab", timeZone: "UTC" }),
        formatToParts: (date) =>
          realFmt.formatToParts(date).map((p) =>
            ["year", "month", "day"].includes(p.type) ? { ...p, value: `\u200f${toArabicIndic(p.value)} هـ` } : p
          ),
      };
    },
  };

  const { HIJRI_INTL, parseIntlDigits, loadHijriDate, state } = loadHijriHelpersFromIndexHtml({ customIntl });
  assert.equal(HIJRI_INTL.supported, true);
  assert.equal(parseIntlDigits("١٤٤٨ هـ"), 1448);
  assert.equal(parseIntlDigits("۱۴۴۸"), 1448);

  loadHijriDate(new Date(2026, 11, 10, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });
});

test("fallback tabular engine produces continuous dates across 1448-1458 with 0 runtime errors when Intl throws or lacks islamic-umalqura", () => {
  const throwingIntl = {
    DateTimeFormat: function BrokenDateTimeFormat() {
      throw new RangeError("Unsupported calendar islamic-umalqura");
    },
  };
  const { HIJRI_INTL, HIJRI_CONFIG, monthLen, hijriToGregorian, loadHijriDate, state } = loadHijriHelpersFromIndexHtml({ customIntl: throwingIntl });
  assert.equal(HIJRI_INTL.supported, false);
  assert.equal(HIJRI_CONFIG.calendarEngine, "tabular");

  const now = new Date(2026, 11, 11, 12, 0, 0);
  loadHijriDate(now);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });

  const seen = new Set();
  let prevTime = null;
  for (let y = 1448; y <= 1458; y++) {
    for (let m = 1; m <= 12; m++) {
      const len = monthLen(y, m);
      for (let d = 1; d <= len; d++) {
        const g = hijriToGregorian(y, m, d, now);
        const key = `${g.getFullYear()}-${g.getMonth() + 1}-${g.getDate()}`;
        assert.equal(seen.has(key), false, `Fallback duplicate Gregorian date ${key} on ${y}-${m}-${d}`);
        seen.add(key);
        if (prevTime !== null) {
          assert.equal(Math.round((g.getTime() - prevTime) / 86400000), 1, `Fallback skipped Gregorian date on ${y}-${m}-${d}`);
        }
        prevTime = g.getTime();
      }
    }
  }
  assert.ok(seen.size >= 3890 && seen.size <= 3905);
});

test("shared sunset-anchored day context and sunset-to-sunset schedule align across winter, equinox, and summer dates (T-10m, T+10m, post-Maghrib, post-midnight)", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const adhanSrc = fs.readFileSync(path.join(ROOT, "adhan.umd.min.js"), "utf8");

  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = html.indexOf("function openHijriAdjustModal(");
  const schedStart = html.indexOf("function addMins(");
  const schedEnd = html.indexOf("/* Persistent Hero Clock");
  const partStart = html.indexOf("function partitionStations(");
  const partEnd = html.indexOf("function reconcileChildOrder(");

  const storageMap = new Map();
  const state = {
    coords: { lat: 31.8359, lng: 47.1448 },
    hijriOffset: 0,
    hijri: null,
    viewHijri: null,
    selectedDay: null,
    showShuruq: true,
    showAsrFadila: true,
    showIshaOpt: true,
    data: [],
  };

  const sandbox = {
    window: {},
    self: {},
    Date,
    Math,
    Array,
    Number,
    String,
    Boolean,
    Object,
    Set,
    Map,
    JSON,
    Intl,
    HIJRI_OFFSET_KEY: "mafatih_hijri_offset",
    LEGACY_HIJRI_OVERRIDE_KEY: "mafatih_hijri_override",
    HIJRI_OFFSET_MIN: -2,
    HIJRI_OFFSET_MAX: 2,
    DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    state,
    $: () => null,
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(configStart, configEnd)}
    ${html.slice(utilStart, utilEnd)}
    ${html.slice(offsetStart, offsetEnd)}
    ${html.slice(schedStart, schedEnd)}
    ${html.slice(partStart, partEnd)}
    moduleExports = {
      getBaseTimes,
      getIslamicDayContext,
      buildWorshipStations,
      partitionStations,
      invalidateWorshipCache,
      worshipCache,
      loadHijriDate,
    };
  `;
  vm.runInNewContext(code, sandbox);
  const rt = sandbox.moduleExports;

  const seasonalDates = [
    { label: "winter", date: new Date(2026, 11, 21, 12, 0, 0) },
    { label: "equinox", date: new Date(2026, 2, 20, 12, 0, 0) },
    { label: "summer", date: new Date(2026, 5, 21, 12, 0, 0) },
  ];

  for (const { label, date } of seasonalDates) {
    rt.invalidateWorshipCache();
    const { pt } = rt.getBaseTimes(date);
    const sunsetMs = pt.sunset.getTime();
    const maghribMs = pt.maghrib.getTime();
    assert.ok(maghribMs - sunsetMs >= 15 * 60 * 1000, `${label}: expected Jafari maghrib >= 15m after sunset`);

    const tMinus10 = new Date(sunsetMs - 10 * 60 * 1000);
    const tPlus10 = new Date(sunsetMs + 10 * 60 * 1000); // between sunset and maghrib
    const postMaghrib = new Date(maghribMs + 10 * 60 * 1000);
    const postMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 0, 30, 0);

    assert.ok(tPlus10 < pt.maghrib, `${label}: T+10m must be strictly before pt.maghrib`);

    const ctxBefore = rt.getIslamicDayContext(tMinus10);
    const ctxAfterSunset = rt.getIslamicDayContext(tPlus10);
    const ctxPostMaghrib = rt.getIslamicDayContext(postMaghrib);
    const ctxPostMidnight = rt.getIslamicDayContext(postMidnight);

    assert.equal(ctxBefore.isAfterSunset, false, `${label}: T-10m should be before sunset`);
    assert.equal(ctxAfterSunset.isAfterSunset, true, `${label}: T+10m should be after sunset`);
    assert.equal(ctxPostMaghrib.isAfterSunset, true, `${label}: post-Maghrib should be after sunset`);
    assert.equal(ctxPostMidnight.isAfterSunset, false, `${label}: 00:30 should be before next sunset`);

    // Islamic day advances at pt.sunset as a unified Hijri YYYY-MM-DD key across T+10m, post-Maghrib, and 00:30
    assert.match(ctxBefore.islamicDayKey, /^14\d{2}-\d{2}-\d{2}$/, `${label}: expected Hijri YYYY-MM-DD key`);
    assert.equal(ctxBefore.islamicDayKey, ctxBefore.hijriKey, `${label}: islamicDayKey must match hijriKey before sunset`);
    assert.equal(ctxAfterSunset.islamicDayKey, ctxAfterSunset.hijriKey, `${label}: islamicDayKey must match hijriKey after sunset`);
    assert.notEqual(ctxAfterSunset.islamicDayKey, ctxBefore.islamicDayKey, `${label}: islamicDayKey must advance at sunset`);
    assert.equal(ctxAfterSunset.islamicDayKey, ctxPostMaghrib.islamicDayKey, `${label}: islamicDayKey must match between T+10m and post-Maghrib`);
    assert.equal(ctxAfterSunset.islamicDayKey, ctxPostMidnight.islamicDayKey, `${label}: islamicDayKey must not reset at 00:00`);
    assert.deepEqual({ ...ctxAfterSunset.hijriDate }, { ...ctxPostMaghrib.hijriDate }, `${label}: hijriDate must match between T+10m and post-Maghrib`);
    assert.deepEqual({ ...ctxAfterSunset.hijriDate }, { ...ctxPostMidnight.hijriDate }, `${label}: hijriDate must not reset at 00:00`);

    // Sunset-to-sunset prayer schedule at T+10m pairs tonight's evening with tomorrow's daytime
    rt.invalidateWorshipCache();
    const stations = rt.buildWorshipStations(tPlus10);
    const core = rt.worshipCache.coreStations;
    const byId = new Map(core.map((s) => [s.id, s]));
    const { endedFixed, upcoming } = rt.partitionStations(tPlus10, core);

    assert.equal(endedFixed.length, 0, `${label}: no prior morning prayers should be ended at T+10m`);
    assert.ok(upcoming.some((s) => s.id === "maghrib"), `${label}: tonight's maghrib should be upcoming at T+10m`);
    assert.ok(byId.get("maghrib").time.getTime() === pt.maghrib.getTime(), `${label}: maghrib must be tonight's maghrib`);
    assert.ok(byId.get("fajr").time.getTime() > pt.sunset.getTime(), `${label}: fajr must be tomorrow morning's fajr`);
    assert.ok(byId.get("dhuhr").time.getTime() > byId.get("fajr").time.getTime(), `${label}: dhuhr must follow tomorrow's fajr`);
    assert.ok(byId.get("ghuroob").time.getTime() > byId.get("asr").time.getTime(), `${label}: ghuroob must be tomorrow evening`);
  }
});

test("syncHijriRollover invalidates worshipCache, refreshes active tab, and marks inactive tabs dirty across sunset", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = html.indexOf("function openHijriAdjustModal(");
  const rolloverStart = html.indexOf("function syncHijriRollover(");
  const rolloverEnd = html.indexOf("/* Offline City Catalog");

  const storageMap = new Map();
  const state = {
    activeTab: "other",
    hijriOffset: 0,
    hijri: null,
    viewHijri: null,
    selectedDay: null,
    renderedTabs: { times: true, calendar: true, other: true, tracker: true, library: true },
    dirtyTabs: { calendar: false, other: false, tracker: false, library: false },
  };
  const calls = { invalidate: 0, renderCalendar: 0, renderOther: 0, renderTracker: 0, renderLibrary: 0 };

  const preamble = `
    const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
    const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
    const HIJRI_OFFSET_MIN = -2;
    const HIJRI_OFFSET_MAX = 2;
    const $ = () => null;
    const dayMatchCache = { clear() {} };
    const debouncedRenderDayOccasions = { cancel() {} };
    function getBaseTimes(now) {
      return {
        pt: {
          sunset: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 0, 0),
          maghrib: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 19, 0),
        }
      };
    }
    function invalidateWorshipCache() { calls.invalidate++; }
    function loadProgressStore() {}
    function renderCalendar() { calls.renderCalendar++; }
    function renderDayOccasions() {}
    function renderOtherDeeds() { calls.renderOther++; }
    function renderTrackerTab() { calls.renderTracker++; }
    function renderLibraryTab() { calls.renderLibrary++; }
  `;

  const code = [
    preamble,
    html.slice(configStart, configEnd),
    html.slice(utilStart, utilEnd),
    html.slice(offsetStart, offsetEnd),
    html.slice(rolloverStart, rolloverEnd),
    "moduleExports = { loadHijriDate, syncHijriRollover };",
  ].join("\n");

  const sandbox = {
    localStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
      removeItem: (k) => storageMap.delete(k),
    },
    state,
    calls,
    moduleExports: null,
  };
  vm.runInNewContext(code, sandbox);
  const { loadHijriDate, syncHijriRollover } = sandbox.moduleExports;

  // Initialize before sunset (16:50)
  loadHijriDate(new Date(2026, 11, 10, 16, 50, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });

  // Cross sunset at 17:10 (still before maghrib at 17:19) while Other Deeds is active
  assert.equal(syncHijriRollover(new Date(2026, 11, 10, 17, 10, 0)), true);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  assert.equal(calls.invalidate, 1);
  assert.equal(calls.renderOther, 1);
  assert.equal(calls.renderCalendar, 0);
  assert.equal(calls.renderTracker, 0);
  assert.equal(calls.renderLibrary, 0);
  assert.equal(state.dirtyTabs.other, false);
  assert.equal(state.dirtyTabs.calendar, true);
  assert.equal(state.dirtyTabs.tracker, true);
  assert.equal(state.dirtyTabs.library, true);

  // When Prayer Times is active across the next sunset, Other Deeds must be marked dirty
  state.activeTab = "times";
  state.dirtyTabs = { calendar: false, other: false, tracker: false, library: false };
  assert.equal(syncHijriRollover(new Date(2026, 11, 11, 17, 10, 0)), true);
  assert.equal(state.dirtyTabs.other, true);
  assert.equal(state.dirtyTabs.calendar, true);
  assert.equal(state.dirtyTabs.tracker, true);
  assert.equal(state.dirtyTabs.library, true);
});
