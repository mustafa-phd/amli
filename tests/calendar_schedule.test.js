import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import calendarSchedule from "../data/calendar_schedule.json" with { type: "json" };
import hijriDayBuckets from "../data/hijri_day_buckets.json" with { type: "json" };
import WorshipSchedule from "../src/worship-schedule.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "sw.js");
const VALIDATOR_PATH = path.join(ROOT, "scripts", "validate_calendar_schedule.py");
const BUCKETS_VALIDATOR_PATH = path.join(ROOT, "scripts", "validate_hijri_day_buckets.py");

const CALENDAR_TEMPORALS = new Set([
  "سنوي / أشهر محددة",
  "شهري (كل شهر)",
  "أسبوعي / أيام الأسبوع",
]);

function loadMatchersFromIndexHtml() {
  const html = loadAppSources().combined;
  const start = html.indexOf("function matchesCalendarRule(");
  const end = html.indexOf("function getDayMatches(");
  assert.ok(start !== -1 && end !== -1 && end > start, "Could not locate matchesCalendarRule/matchDayItems in index.html");
  const code = html.slice(start, end) + "\nmoduleExports = { matchesCalendarRule, matchOccasionsForDate, matchDayItems };";
  const sandbox = { moduleExports: null };
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

const { matchOccasionsForDate, matchDayItems } = loadMatchersFromIndexHtml();

function runValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_PATH, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedSchedule(mutator) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-sched-"));
  const tmpPath = path.join(tmpDir, "calendar_schedule.json");
  const clone = structuredClone(calendarSchedule);
  mutator(clone);
  fs.writeFileSync(tmpPath, JSON.stringify(clone), "utf8");
  try {
    return runValidator(["--schedule", tmpPath]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

test("validate_calendar_schedule.py exits 0 with 100% ID parity, 0 orphaned, and 0 misdated entries", () => {
  const res = runValidator();
  assert.equal(res.status, 0, `Validator failed:\n${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.calendar_scoped_entries, 182);
  assert.equal(report.summary.schedule_entries, 182);
  assert.equal(report.summary.matched_entries, 182);
  assert.equal(report.summary.orphaned_entries, 0);
  assert.equal(report.summary.misdated_entries, 0);
  assert.equal(report.summary.missing_ids, 0);
});

test("validate_calendar_schedule.py fails clearly on missing calendar ID, unknown ID, non-calendar ID, and invalid rule", () => {
  const cases = [
    {
      name: "missing calendar entry ID",
      expectedCategory: "missing_calendar_id",
      mutate: (sched) => {
        delete sched["106"];
      },
    },
    {
      name: "unknown non-existent entry ID",
      expectedCategory: "unknown_schedule_id",
      mutate: (sched) => {
        sched["99999"] = [{ type: "hijri_month", month: 1 }];
      },
    },
    {
      name: "non-calendar entry ID",
      expectedCategory: "non_calendar_schedule_id",
      mutate: (sched) => {
        sched["2"] = [{ type: "hijri_month", month: 1 }];
      },
    },
    {
      name: "invalid rule type",
      expectedCategory: "invalid_rule_type",
      mutate: (sched) => {
        sched["106"] = [{ type: "lunar_phase", month: 7 }];
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedSchedule(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected category '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("decoupled calendar_schedule.json drives 100% accurate full-year matching even when items lack inline rules", () => {
  // Strip calendar_rules and execution_window from every item to prove decoupled schedule index works standalone
  const strippedDataset = fullDataset.map(({ calendar_rules, execution_window, ...rest }) => rest);

  const matchedIds = new Set();
  for (let m = 1; m <= 12; m++) {
    for (const mLen of [29, 30]) {
      for (let d = 1; d <= mLen; d++) {
        for (let dow = 0; dow < 7; dow++) {
          for (const it of matchDayItems(strippedDataset, 1448, m, d, mLen, dow, 1, 1, calendarSchedule)) {
            matchedIds.add(it.id);
          }
        }
      }
    }
  }
  for (const [gMonth, gDay] of [[3, 21], [4, 15]]) {
    for (const it of matchDayItems(strippedDataset, 1448, 4, 10, 29, 2, gMonth, gDay, calendarSchedule)) {
      matchedIds.add(it.id);
    }
  }

  const calendarIds = new Set(fullDataset.filter((it) => CALENDAR_TEMPORALS.has(it.temporal)).map((it) => it.id));
  const orphaned = [...calendarIds].filter((id) => !matchedIds.has(id));
  assert.deepEqual(orphaned, [], `Orphaned entries under decoupled schedule: ${orphaned.join(", ")}`);
  assert.equal(matchedIds.size, calendarIds.size);

  // Spot-check dynamic month-end, fixed dates, ranges, weekdays, and solar dates using stripped items
  const hasId = (m, d, mLen, dow, gMonth, gDay, id) =>
    matchDayItems(strippedDataset, 1448, m, d, mLen, dow, gMonth, gDay, calendarSchedule).some((x) => x.id === id);

  assert.equal(hasId(7, 29, 29, 2, 1, 1, 117), true);
  assert.equal(hasId(7, 29, 30, 2, 1, 1, 117), false);
  assert.equal(hasId(7, 30, 30, 2, 1, 1, 117), true);
  assert.equal(hasId(8, 13, 30, 2, 1, 1, 125), true);
  assert.equal(hasId(8, 3, 30, 2, 1, 1, 125), false);
  assert.equal(hasId(12, 9, 30, 2, 1, 1, 182), true);
  assert.equal(hasId(12, 10, 30, 2, 1, 1, 182), false);
  assert.equal(hasId(4, 10, 29, 4, 1, 1, 51), true);
  assert.equal(hasId(4, 10, 29, 5, 1, 1, 51), false);
  assert.equal(hasId(4, 10, 29, 2, 1, 1, 51), false);
  // Laylat al-Jumu'ah eve-only (18, 51, 499) match Thursday (dow=4) only; eve-and-day (17, 394) match both Thursday (4) and Friday (5)
  for (const id of [17, 18, 51, 394, 499]) {
    assert.equal(hasId(4, 10, 29, 4, 1, 1, id), true, `Expected id=${id} on Thursday (dow=4)`);
  }
  for (const id of [17, 394]) {
    assert.equal(hasId(4, 10, 29, 5, 1, 1, id), true, `Expected eve+day id=${id} on Friday (dow=5)`);
  }
  for (const id of [18, 51, 499]) {
    assert.equal(hasId(4, 10, 29, 5, 1, 1, id), false, `Expected eve-only id=${id} excluded on Friday (dow=5)`);
  }
  assert.equal(hasId(4, 10, 29, 2, 3, 21, 210), true);
  assert.equal(hasId(4, 10, 29, 2, 4, 15, 211), true);
});

test("matchDayItems falls back gracefully when scheduleMap is null (inline #mafatih-data mode)", () => {
  const matches = matchDayItems(fullDataset, 1448, 7, 27, 30, 2, 1, 1, null).map((x) => x.id);
  assert.ok(matches.includes(115), "Fallback should still match id 115 on 27 Rajab");
  assert.ok(matches.includes(238), "Fallback should still match id 238 on 27 Rajab");
});

test("index.html fetches data/calendar_schedule.json and data/hijri_day_buckets.json in parallel and stores them in state", () => {
  const html = loadAppSources().combined;
  assert.match(html, /calendarSchedule:\s*null/);
  assert.match(html, /hijriDayBuckets:\s*null/);
  assert.match(html, /fetch\(["']\.\/data\/calendar_schedule\.json["']\)/);
  assert.match(html, /fetch\(["']\.\/data\/hijri_day_buckets\.json["']\)/);
  assert.match(
    html,
    /Promise\.all\(\[\s*loadCatalogIndex\([\s\S]*?\),\s*loadCalendarSchedule\([\s\S]*?\),[\s\S]*?loadHijriDayBuckets\([\s\S]*?\)\s*\]\)/
  );
});

test("sw.js caches ./data/calendar_schedule.json and ./data/hijri_day_buckets.json under bumped CACHE_NAME mafatih-m3-v52 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/const CACHE_NAME = ['"]mafatih-m3-v(\d+)['"];/);
  assert.ok(m && Number(m[1]) >= 52, "sw.js must bump CACHE_NAME to v52+");
  assert.match(sw, /['"]\.\/data\/calendar_schedule\.json['"]/);
  assert.match(sw, /['"]\.\/data\/hijri_day_buckets\.json['"]/);
});

test("validate_hijri_day_buckets.py exits 0 with zero missing anchors and strict nocturnal eve_after_sunset separation", () => {
  const res = spawnSync("python3", [BUCKETS_VALIDATOR_PATH, "--json"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Buckets validator failed:\n${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.missing_anchors, 0);
  assert.ok(report.summary.sunset_anchored_nocturnal_practices >= 18);
  assert.equal(report.summary.bucketed_calendar_practices, 181);

  // Negative test: nocturnal practice placed in daytime bucket must fail validation
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-buckets-"));
  const tmpPath = path.join(tmpDir, "hijri_day_buckets.json");
  const bad = structuredClone(hijriDayBuckets);
  bad.hijri["9-23"].daytime.push(387);
  fs.writeFileSync(tmpPath, JSON.stringify(bad), "utf8");
  try {
    const badRes = spawnSync("python3", [BUCKETS_VALIDATOR_PATH, "--json", "--buckets", tmpPath], {
      cwd: ROOT,
      encoding: "utf8",
    });
    assert.notEqual(badRes.status, 0, "Expected validator to reject nocturnal ID in daytime bucket");
    const badReport = JSON.parse(badRes.stdout);
    const cats = new Set(badReport.errors.map((e) => e.category));
    assert.ok(cats.has("nocturnal_in_daytime_bucket"), `Expected nocturnal_in_daytime_bucket, got ${[...cats].join(", ")}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("WorshipSchedule.lookupDayBucketIds separates eve_after_sunset and daytime IDs in O(1) across annual, monthly, and weekly dates", () => {
  // 23 Ramadan (Laylat al-Qadr): 387, 388, 389, 159, 260 in eve_after_sunset only
  const qadr = WorshipSchedule.lookupDayBucketIds(hijriDayBuckets, 9, 23, 30, 2, 1, 1, { mode: "calendar" });
  for (const id of [159, 260, 387, 388, 389]) {
    assert.ok(qadr.eveIds.includes(id), `23 Ramadan eveIds must include id=${id}`);
    assert.ok(!qadr.dayIds.includes(id), `23 Ramadan dayIds must exclude nocturnal id=${id}`);
  }

  // 27 Rajab (Mab'ath): 115 is eve-only, 238 is both eve and day
  const mabath = WorshipSchedule.lookupDayBucketIds(hijriDayBuckets, 7, 27, 30, 2, 1, 1, { mode: "calendar" });
  assert.ok(mabath.eveIds.includes(115) && !mabath.dayIds.includes(115));
  assert.ok(mabath.eveIds.includes(238) && mabath.dayIds.includes(238));

  // Thursday (dow=4): Laylat al-Jumu'ah (18, 51, 499, 17, 394) in eveIds; Thursday daytime (14, 48) in dayIds
  const thu = WorshipSchedule.lookupDayBucketIds(hijriDayBuckets, 4, 10, 29, 4, 1, 1, { mode: "calendar" });
  for (const id of [17, 18, 51, 394, 499]) {
    assert.ok(thu.eveIds.includes(id), `Thursday eveIds must include Laylat al-Jumu'ah id=${id}`);
  }
  for (const id of [18, 51, 499]) {
    assert.ok(!thu.dayIds.includes(id), `Thursday dayIds must exclude eve-only id=${id}`);
  }
  assert.ok(thu.dayIds.includes(14) && thu.dayIds.includes(48));

  // 1st of month: 208 in eveIds only; 207, 209 in dayIds only
  const first = WorshipSchedule.lookupDayBucketIds(hijriDayBuckets, 5, 1, 30, 2, 1, 1, { mode: "calendar" });
  assert.ok(first.eveIds.includes(208) && !first.dayIds.includes(208));
  assert.ok(first.dayIds.includes(207) && first.dayIds.includes(209));
});

test("matchOccasionsForDate separates nocturnal and daytime deeds using decoupled calendar_schedule.json even when inline rules are stripped", () => {
  const strippedDataset = fullDataset.map(({ calendar_rules, execution_window, ...rest }) => rest);

  // 27 Rajab (115 night, 116 day, 238 night+day)
  const rajab27 = matchOccasionsForDate(strippedDataset, 1448, 7, 27, 30, 2, 1, 1, calendarSchedule);
  const rajab27Night = new Set(rajab27.nightItems.map((x) => x.id));
  const rajab27Day = new Set(rajab27.dayItems.map((x) => x.id));
  assert.equal(rajab27Night.has(115), true, "115 (Laylat al-Mab'ath) must be in nightItems");
  assert.equal(rajab27Day.has(115), false, "115 must not be in dayItems");
  assert.equal(rajab27Day.has(116), true, "116 (Yawm al-Mab'ath) must be in dayItems");
  assert.equal(rajab27Night.has(116), false, "116 must not be in nightItems");
  assert.equal(rajab27Night.has(238), true, "238 (include_eve) must be in nightItems");
  assert.equal(rajab27Day.has(238), true, "238 (include_eve) must be in dayItems");

  // 21 Ramadan (161 night, 159 Layali al-Qadr night, 146 daytime Ramadan dua)
  const ram21 = matchOccasionsForDate(strippedDataset, 1448, 9, 21, 30, 2, 1, 1, calendarSchedule);
  const ram21Night = new Set(ram21.nightItems.map((x) => x.id));
  const ram21Day = new Set(ram21.dayItems.map((x) => x.id));
  assert.equal(ram21Night.has(161), true, "161 (Night 21 Ramadan) must be in nightItems");
  assert.equal(ram21Night.has(159), true, "159 (Layali al-Qadr) must be in nightItems");
  assert.equal(ram21Day.has(161), false, "161 must not be in dayItems");
  assert.equal(ram21Day.has(146), true, "146 (Daily Ramadan dua) must be in dayItems");

  // Validator catches eve_flag_mismatch when is_eve is dropped from calendar_schedule.json
  const res = withMutatedSchedule((sched) => {
    delete sched["115"][0].is_eve;
  });
  assert.notEqual(res.status, 0);
  const report = JSON.parse(res.stdout);
  assert.ok(report.errors.some((e) => e.category === "eve_flag_mismatch"));
});
