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

function loadHijriHelpersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const configStart = html.indexOf("const HIJRI_CONFIG = {");
  const configEnd = html.indexOf("const DOW_NAMES =");
  const utilStart = html.indexOf("/* Hijri Date Utilities */");
  const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
  const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
  const offsetEnd = html.indexOf("function buildHijriOffsetMenu(");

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
    "moduleExports = { HIJRI_CONFIG, monthLen, addHijriDays, normalizeHijriOffset, readHijriOffset, computeAutoHijriDate, loadHijriDate, syncHijriDisplay };",
  ].join("\n");

  const sandbox = { localStorage, state, elements, moduleExports: null };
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

test("loadHijriDate removes legacy mafatih_hijri_override, applies relative offset, and advances daily", () => {
  const { loadHijriDate, localStorage, state, elements } = loadHijriHelpersFromIndexHtml();

  // Legacy override should be deleted and ignored
  localStorage.setItem("mafatih_hijri_override", JSON.stringify({ year: 1445, month: 1, day: 1 }));
  localStorage.setItem("mafatih_hijri_offset", "1");

  // Anchor is 2026-12-11 => 1 Rajab 1448 (before Maghrib)
  loadHijriDate(new Date(2026, 11, 11, 12, 0, 0));
  assert.equal(localStorage.getItem("mafatih_hijri_override"), null);
  assert.equal(state.hijriOffset, 1);
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 2 });
  assert.equal(elements["#hijriDateLabel"].textContent, "2 رجب 1448");
  assert.equal(elements["#hijriOffsetBadge"].hidden, false);
  assert.equal(elements["#hijriOffsetBadge"].textContent, "+1");

  // Next day (2026-12-12 before Maghrib) advances automatically with the same +1 offset
  loadHijriDate(new Date(2026, 11, 12, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 3 });

  // After Maghrib on 2026-12-12 advances by another Hijri day
  loadHijriDate(new Date(2026, 11, 12, 18, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 4 });

  // Negative offset across month boundary (2026-12-11 is 1 Rajab 1448; -2 => 28 Jumada II 1448)
  localStorage.setItem("mafatih_hijri_offset", "-2");
  loadHijriDate(new Date(2026, 11, 11, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 6, day: 28 });
  assert.equal(elements["#hijriOffsetBadge"].textContent, "-2");

  // Resetting to 0 hides the offset badge
  localStorage.setItem("mafatih_hijri_offset", "0");
  loadHijriDate(new Date(2026, 11, 11, 12, 0, 0));
  assert.deepEqual({ ...state.hijri }, { year: 1448, month: 7, day: 1 });
  assert.equal(elements["#hijriOffsetBadge"].hidden, true);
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
