import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const SW_PATH = path.join(ROOT, "sw.js");

const CALENDAR_TEMPORALS = new Set([
  "سنوي / أشهر محددة",
  "شهري (كل شهر)",
  "أسبوعي / أيام الأسبوع",
]);

const VALID_RULE_TYPES = new Set([
  "hijri_date",
  "hijri_month",
  "hijri_last_day",
  "hijri_monthly",
  "weekday",
  "hijri_month_weekday",
  "solar_date",
]);

function loadMatchersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const start = html.indexOf("function matchesCalendarRule(");
  const end = html.indexOf("function getDayMatches(");
  assert.ok(start !== -1 && end !== -1 && end > start, "Could not locate matchesCalendarRule/matchDayItems in index.html");
  const code = html.slice(start, end) + "\nmoduleExports = { matchesCalendarRule, matchDayItems };";
  const sandbox = { moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

const { matchesCalendarRule, matchDayItems } = loadMatchersFromIndexHtml();

function validateRule(rule, itemId) {
  assert.equal(typeof rule, "object", `id=${itemId}: rule must be an object`);
  assert.ok(rule !== null && !Array.isArray(rule), `id=${itemId}: rule must be a plain object`);
  assert.ok(VALID_RULE_TYPES.has(rule.type), `id=${itemId}: invalid rule type '${rule.type}'`);

  switch (rule.type) {
    case "hijri_date": {
      assert.ok(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12, `id=${itemId}: invalid hijri_date.month`);
      const hasDays = Array.isArray(rule.days);
      const hasRange = Number.isInteger(rule.start_day) && Number.isInteger(rule.end_day);
      assert.ok(hasDays || hasRange, `id=${itemId}: hijri_date must specify days or start_day/end_day`);
      if (hasDays) {
        assert.ok(rule.days.length > 0, `id=${itemId}: hijri_date.days must be non-empty`);
        for (const d of rule.days) {
          assert.ok(Number.isInteger(d) && d >= 1 && d <= 30, `id=${itemId}: invalid day ${d}`);
        }
      }
      if (hasRange) {
        assert.ok(
          rule.start_day >= 1 && rule.start_day <= 30 && rule.end_day >= rule.start_day && rule.end_day <= 30,
          `id=${itemId}: invalid range ${rule.start_day}..${rule.end_day}`
        );
      }
      break;
    }
    case "hijri_month":
      assert.ok(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12, `id=${itemId}: invalid hijri_month.month`);
      break;
    case "hijri_last_day":
      assert.ok(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12, `id=${itemId}: invalid hijri_last_day.month`);
      break;
    case "hijri_monthly": {
      const hasDays = Array.isArray(rule.days);
      const hasLast = rule.last_day === true;
      assert.ok(hasDays || hasLast, `id=${itemId}: hijri_monthly must specify days or last_day: true`);
      if (hasDays) {
        assert.ok(rule.days.length > 0, `id=${itemId}: hijri_monthly.days must be non-empty`);
        for (const d of rule.days) {
          assert.ok(Number.isInteger(d) && d >= 1 && d <= 30, `id=${itemId}: invalid monthly day ${d}`);
        }
      }
      break;
    }
    case "weekday":
      assert.ok(Array.isArray(rule.days_of_week) && rule.days_of_week.length > 0, `id=${itemId}: weekday.days_of_week must be non-empty`);
      for (const dow of rule.days_of_week) {
        assert.ok(Number.isInteger(dow) && dow >= 0 && dow <= 6, `id=${itemId}: invalid day_of_week ${dow}`);
      }
      if (rule.is_eve !== undefined) {
        assert.equal(typeof rule.is_eve, "boolean", `id=${itemId}: weekday.is_eve must be boolean`);
      }
      if (rule.include_eve !== undefined) {
        assert.equal(typeof rule.include_eve, "boolean", `id=${itemId}: weekday.include_eve must be boolean`);
      }
      break;
    case "hijri_month_weekday":
      assert.ok(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12, `id=${itemId}: invalid hijri_month_weekday.month`);
      assert.ok(Number.isInteger(rule.day_of_week) && rule.day_of_week >= 0 && rule.day_of_week <= 6, `id=${itemId}: invalid day_of_week`);
      if (rule.occurrence !== undefined) {
        assert.ok(Number.isInteger(rule.occurrence) && rule.occurrence >= 1 && rule.occurrence <= 5, `id=${itemId}: invalid occurrence`);
      }
      break;
    case "solar_date":
      assert.ok(Number.isInteger(rule.month) && rule.month >= 1 && rule.month <= 12, `id=${itemId}: invalid solar_date.month`);
      if (rule.day !== undefined) {
        assert.ok(Number.isInteger(rule.day) && rule.day >= 1 && rule.day <= 31, `id=${itemId}: invalid solar_date.day`);
      }
      break;
  }
}

test("all 182 calendar-scoped entries have valid non-empty calendar_rules and 514 non-calendar entries omit them", () => {
  const calendarItems = fullDataset.filter((it) => CALENDAR_TEMPORALS.has(it.temporal));
  assert.equal(calendarItems.length, 182);

  for (const it of fullDataset) {
    if (CALENDAR_TEMPORALS.has(it.temporal)) {
      assert.ok(
        Array.isArray(it.calendar_rules) && it.calendar_rules.length > 0,
        `Calendar item id=${it.id} (${it.title}) missing non-empty calendar_rules`
      );
      for (const rule of it.calendar_rules) {
        validateRule(rule, it.id);
      }
    } else {
      assert.equal(
        it.calendar_rules,
        undefined,
        `Non-calendar item id=${it.id} should not define calendar_rules`
      );
    }
  }
});

test("data/mafatih_index.json calendar_rules match data/mafatih_full.json", () => {
  assert.equal(indexDataset.length, fullDataset.length);
  for (let i = 0; i < fullDataset.length; i++) {
    assert.equal(indexDataset[i].id, fullDataset[i].id);
    assert.deepEqual(indexDataset[i].calendar_rules, fullDataset[i].calendar_rules);
  }
});

test("full-year simulation across 12 Hijri months, 29/30-day endings, 7 weekdays, and solar dates yields 0 orphaned entries", () => {
  const matchedIds = new Set();

  // Simulate all 12 Hijri months x 29-day and 30-day lengths x all 7 weekdays
  for (let m = 1; m <= 12; m++) {
    for (const mLen of [29, 30]) {
      for (let d = 1; d <= mLen; d++) {
        for (let dow = 0; dow < 7; dow++) {
          const matches = matchDayItems(fullDataset, 1448, m, d, mLen, dow, 1, 1);
          for (const it of matches) {
            matchedIds.add(it.id);
          }
        }
      }
    }
  }

  // Simulate solar dates (Nowruz Mar 21 and April)
  for (const [gMonth, gDay] of [[3, 21], [4, 15]]) {
    const matches = matchDayItems(fullDataset, 1448, 4, 10, 29, 2, gMonth, gDay);
    for (const it of matches) {
      matchedIds.add(it.id);
    }
  }

  const calendarIds = new Set(fullDataset.filter((it) => CALENDAR_TEMPORALS.has(it.temporal)).map((it) => it.id));
  const orphaned = [...calendarIds].filter((id) => !matchedIds.has(id));
  assert.deepEqual(orphaned, [], `Found orphaned calendar entries: ${orphaned.join(", ")}`);
  assert.equal(matchedIds.size, 182);
});

test("month-end entries (ids 117, 128, 174, 372) resolve dynamically for 29-day and 30-day months", () => {
  const hasId = (m, d, mLen, id) => matchDayItems(fullDataset, 1448, m, d, mLen, 2, 1, 1).some((x) => x.id === id);

  // ID 117: last day of Rajab (month 7)
  assert.equal(hasId(7, 29, 29, 117), true);
  assert.equal(hasId(7, 29, 30, 117), false);
  assert.equal(hasId(7, 30, 30, 117), true);

  // ID 128: last night of Sha'ban (month 8) AND 1 Ramadan (month 9)
  assert.equal(hasId(8, 29, 29, 128), true);
  assert.equal(hasId(8, 29, 30, 128), false);
  assert.equal(hasId(8, 30, 30, 128), true);
  assert.equal(hasId(9, 1, 30, 128), true);
  assert.equal(hasId(9, 2, 30, 128), false);

  // IDs 174 & 372: last night / farewell of Ramadan (month 9)
  for (const id of [174, 372]) {
    assert.equal(hasId(9, 29, 29, id), true);
    assert.equal(hasId(9, 29, 30, id), false);
    assert.equal(hasId(9, 30, 30, id), true);
  }
});

test("exact date verification for previously misdated and orphaned entries (0 false positives)", () => {
  const daysMatchedInMonth = (id, m, mLen = 30, dow = 2, gMonth = 1, gDay = 1) => {
    const days = [];
    for (let d = 1; d <= mLen; d++) {
      if (matchDayItems(fullDataset, 1448, m, d, mLen, dow, gMonth, gDay).some((x) => x.id === id)) {
        days.push(d);
      }
    }
    return days;
  };

  // Rajab previously misdated entries (ids 109-116)
  assert.deepEqual(daysMatchedInMonth(109, 7), [13]);
  assert.deepEqual(daysMatchedInMonth(110, 7), [13]);
  assert.deepEqual(daysMatchedInMonth(111, 7), [15]);
  assert.deepEqual(daysMatchedInMonth(112, 7), [15]);
  assert.deepEqual(daysMatchedInMonth(113, 7), [15]);
  assert.deepEqual(daysMatchedInMonth(114, 7), [25]);
  assert.deepEqual(daysMatchedInMonth(115, 7), [27]);
  assert.deepEqual(daysMatchedInMonth(116, 7), [27]);

  // ID 106: Laylat al-Ragha'ib (first Friday / Laylat al-Jumu'ah of Rajab)
  assert.deepEqual(daysMatchedInMonth(106, 7, 30, 5), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(daysMatchedInMonth(106, 7, 30, 4), []);
  assert.deepEqual(daysMatchedInMonth(106, 8, 30, 5), []);

  // Sha'ban ID 125 (13 Sha'ban, NOT 3 Sha'ban)
  assert.deepEqual(daysMatchedInMonth(125, 8), [13]);
  assert.deepEqual(daysMatchedInMonth(124, 8), [3]);

  // Ramadan IDs 157-177 (no Laylat al-Qadr leakage onto wrong nights)
  assert.deepEqual(daysMatchedInMonth(157, 9), [15]);
  assert.deepEqual(daysMatchedInMonth(158, 9), [17]);
  assert.deepEqual(daysMatchedInMonth(159, 9), [19, 21, 23]);
  assert.deepEqual(daysMatchedInMonth(160, 9), [19]);
  assert.deepEqual(daysMatchedInMonth(161, 9), [21]);
  assert.deepEqual(daysMatchedInMonth(162, 9), [21]);
  assert.deepEqual(daysMatchedInMonth(163, 9), [22]);
  assert.deepEqual(daysMatchedInMonth(164, 9), [23]);
  assert.deepEqual(daysMatchedInMonth(165, 9), [24]);
  assert.deepEqual(daysMatchedInMonth(166, 9), [25]);
  assert.deepEqual(daysMatchedInMonth(167, 9), [26]);
  assert.deepEqual(daysMatchedInMonth(168, 9), [27]);
  assert.deepEqual(daysMatchedInMonth(169, 9), [28]);
  assert.deepEqual(daysMatchedInMonth(170, 9), [29]);
  assert.deepEqual(daysMatchedInMonth(171, 9), [30]);
  assert.deepEqual(daysMatchedInMonth(172, 9), [21]);
  assert.deepEqual(daysMatchedInMonth(173, 9), [23]);
  assert.deepEqual(daysMatchedInMonth(175, 9), [30]);
  assert.equal(daysMatchedInMonth(176, 9).length, 30);
  assert.equal(daysMatchedInMonth(177, 9).length, 30);

  // Dhu al-Qa'dah ID 179 (Sundays only) and ID 180 (25 Dhu al-Qa'dah)
  assert.equal(daysMatchedInMonth(179, 11, 30, 0).length, 30);
  assert.deepEqual(daysMatchedInMonth(179, 11, 30, 1), []);
  assert.deepEqual(daysMatchedInMonth(180, 11), [25]);

  // Dhu al-Hijjah ID 182 (days 1-9, NOT 10) and ID 189 (9 Dhu al-Hijjah)
  assert.deepEqual(daysMatchedInMonth(182, 12), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(daysMatchedInMonth(189, 12), [9]);

  // Multi-date ID 261 (1 Shawwal and 10 Dhu al-Hijjah ONLY)
  assert.deepEqual(daysMatchedInMonth(261, 10), [1]);
  assert.deepEqual(daysMatchedInMonth(261, 12), [10]);
  assert.deepEqual(daysMatchedInMonth(261, 9), []);

  // Previously orphaned Jumada, Rabi' I, Safar, and weekly entries
  assert.deepEqual(daysMatchedInMonth(199, 2), [28]);
  assert.deepEqual(daysMatchedInMonth(200, 3), [1]);
  assert.deepEqual(daysMatchedInMonth(201, 3), [17]);
  assert.deepEqual(daysMatchedInMonth(236, 3), [17]);
  assert.deepEqual(daysMatchedInMonth(204, 6), [3]);
  assert.deepEqual(daysMatchedInMonth(205, 6), [20]);

  // Weekly entries without weekday keywords:
  // Dua Kumayl (51) is Laylat al-Jumu'ah (Thursday eve, dow=4); Dua al-Simat (53) and Dua al-Nudbah (304) are Friday (dow=5)
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 4, 1, 1).some((x) => x.id === 51), true);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 5, 1, 1).some((x) => x.id === 51), false);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 1, 1).some((x) => x.id === 51), false);
  for (const id of [53, 304]) {
    assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 5, 1, 1).some((x) => x.id === id), true);
    assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 1, 1).some((x) => x.id === id), false);
  }

  // Solar-dated entries (ID 210 Nowruz = March 21; ID 211 Nisan = April)
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 3, 21).some((x) => x.id === 210), true);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 3, 20).some((x) => x.id === 210), false);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 4, 1).some((x) => x.id === 211), true);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 4, 30).some((x) => x.id === 211), true);
  assert.equal(matchDayItems(fullDataset, 1448, 4, 10, 29, 2, 5, 1).some((x) => x.id === 211), false);
});

test("matchesCalendarRule supports hijri_monthly last_day rule", () => {
  assert.equal(matchesCalendarRule({ type: "hijri_monthly", last_day: true }, 4, 29, 29, 2, 1, 1), true);
  assert.equal(matchesCalendarRule({ type: "hijri_monthly", last_day: true }, 4, 29, 30, 2, 1, 1), false);
  assert.equal(matchesCalendarRule({ type: "hijri_monthly", last_day: true }, 4, 30, 30, 2, 1, 1), true);
});

test("sw.js CACHE_NAME is bumped to mafatih-m3-v7 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v([7-9]|\d{2,})['"];/);
});
