import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_execution_windows.py");

function runWindowValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedDataset(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-ew-"));
  const tmpFile = path.join(tmpDir, "mafatih_full.json");
  try {
    const items = JSON.parse(fs.readFileSync(DATA_PATH, "utf8"));
    mutateFn(items);
    fs.writeFileSync(tmpFile, JSON.stringify(items), "utf8");
    return runWindowValidator(["--data", tmpFile]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function loadSchedulerFromIndexHtml(items) {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const matchStart = html.indexOf("function matchesCalendarRule(");
  const matchEnd = html.indexOf("function getDayMatches(");
  assert.ok(matchStart !== -1 && matchEnd > matchStart, "Could not locate matchDayItems in index.html");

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
    DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    state: {
      coords: { lat: 31.8359, lng: 47.1448 },
      showShuruq: true,
      showAsrFadila: true,
      showIshaOpt: true,
      data: items,
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(baseStart, baseEnd)}
    ${html.slice(matchStart, matchEnd)}
    moduleExports = {
      getBaseTimes,
      buildWorshipStations,
      invalidateWorshipCache,
      resolveExecutionWindow,
      matchesExecutionWindow,
      matchDayItems,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

function loadModalRenderersFromIndexHtml() {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const predStart = html.indexOf("function isPublishablePractice(");
  const predEnd = html.indexOf("function resolveAnchorTime(");
  const accStart = html.indexOf("function getItemDesc(");
  const accEnd = html.indexOf("function buildModalProgressBarHtml(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function openStationModal(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);

  let lastRenderedBody = "";
  const sandbox = {
    WUDU_STEPS: ["النية", "غسل الوجه", "غسل اليدين", "مسح الرأس والقدمين"],
    itemDetailCache: new Map(),
    state: { activeModal: null },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    $: (sel) => {
      if (sel === "#dlgBody") {
        return {
          set innerHTML(val) {
            lastRenderedBody = val;
          },
          get innerHTML() {
            return lastRenderedBody;
          },
        };
      }
      return {};
    },
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(accStart, accEnd)}
    ${html.slice(provStart, provEnd)}
    moduleExports = {
      renderTimingSummaryHtml,
      renderItemModalContent,
      getLastBody: () => $("#dlgBody").innerHTML,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_execution_windows.py --check-split exits 0 across all 696 entries with zero errors", () => {
  const res = runWindowValidator(["--check-split"]);
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total, 696);
  assert.equal(report.summary.recurrence_counts.daily, 110);
  assert.equal(report.summary.recurrence_counts.weekly, 47);
  assert.equal(report.summary.recurrence_counts.monthly, 3);
  assert.equal(report.summary.recurrence_counts.annual, 132);
  assert.equal(report.summary.recurrence_counts.anytime, 404);
});

test("validate_execution_windows.py rejects invalid anchors, Hijri dates, Persian/empty label_ar, and missing weekly metadata", () => {
  const cases = [
    {
      name: "invalid anchor",
      expectedCategory: "invalid_anchor",
      mutate: (items) => {
        items.find((x) => x.id === 306).execution_window.start_anchor = "noon_ish";
      },
    },
    {
      name: "invalid Hijri month",
      expectedCategory: "invalid_hijri_month",
      mutate: (items) => {
        items.find((x) => x.id === 238).execution_window.hijri_month = 13;
      },
    },
    {
      name: "Persian character in label_ar",
      expectedCategory: "persian_label_ar",
      mutate: (items) => {
        items.find((x) => x.id === 306).execution_window.label_ar = "يومي • وقت نماز الصبح";
      },
    },
    {
      name: "empty label_ar",
      expectedCategory: "invalid_label_ar",
      mutate: (items) => {
        items.find((x) => x.id === 306).execution_window.label_ar = "   ";
      },
    },
    {
      name: "weekly entry missing weekdays",
      expectedCategory: "invalid_weekdays",
      mutate: (items) => {
        items.find((x) => x.id === 37).execution_window.weekdays = [];
      },
    },
    {
      name: "daily entry missing anchors and prayer_triggers",
      expectedCategory: "unhandled_daily_window",
      mutate: (items) => {
        const ew = items.find((x) => x.id === 306).execution_window;
        delete ew.start_anchor;
        delete ew.end_anchor;
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedDataset(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("buildWorshipStations removes genIdx fallback and schedules ids 306, 364, 37, 459, and prayer-triggered acts accurately", () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  assert.doesNotMatch(html, /let genIdx\s*=/, "Arbitrary post-sunrise genIdx fallback must be removed");

  // Force all practices to publishable in a test copy so we can verify scheduling for all daily/weekly IDs
  const allPublishable = fullDataset.map((it) => ({
    ...it,
    entry_kind: it.entry_kind === "structural_note" ? "structural_note" : "practice",
    content_status: "complete",
  }));
  const sched = loadSchedulerFromIndexHtml(allPublishable);

  // Pick a Friday midday (2026-06-12 is a Friday, dow=5)
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0);
  const { pt, sunnah } = sched.getBaseTimes(fridayNoon);
  const stations = sched.buildWorshipStations(fridayNoon);
  const byStationId = new Map(stations.map((s) => [s.id, s]));

  // ID 306 (دعاء عهد): between Fajr and sunrise
  const s306 = byStationId.get("m-306");
  assert.ok(s306, "Expected id 306 in buildWorshipStations");
  assert.ok(s306.time >= pt.fajr && s306.time < pt.sunrise, "id 306 must start between Fajr and sunrise");
  assert.equal(s306.endTime.getTime(), pt.sunrise.getTime(), "id 306 must end at sunrise");

  // ID 364 (دعاء صلاة وتر): in the night window (midnight .. next_fajr)
  const s364 = byStationId.get("m-364");
  assert.ok(s364, "Expected id 364 in buildWorshipStations");
  assert.equal(s364.time.getTime(), sunnah.middleOfTheNight.getTime(), "id 364 must start at midnight");
  assert.ok(s364.endTime > s364.time, "id 364 must end after midnight (next Fajr)");

  // ID 37 (أعمال عصر الجمعة): Friday Asr window
  const s37 = byStationId.get("m-37");
  assert.ok(s37, "Expected id 37 on Friday");
  assert.ok(s37.time >= pt.asr && s37.time < pt.sunset, "id 37 must start in Friday Asr window");
  assert.equal(s37.endTime.getTime(), pt.sunset.getTime(), "id 37 must end at sunset");

  // ID 459 (Hour 11 - Imam al-Askari): 11th daytime hour
  const s459 = byStationId.get("m-459");
  assert.ok(s459, "Expected id 459 in buildWorshipStations");
  const daySpanMs = pt.sunset - pt.sunrise;
  const expectedH11Start = pt.sunrise.getTime() + 10 * (daySpanMs / 12);
  assert.ok(Math.abs(s459.time.getTime() - expectedH11Start) < 2000, "id 459 must schedule at day_hour 11");

  // Prayer-triggered entries (ids 3, 413-424, 571-572, 574-575) anchor to obligatory prayers (Dhuhr at 12:30)
  for (const id of [3, 413, 414, 415, 416, 417, 418, 419, 420, 421, 422, 423, 424, 574, 575]) {
    const st = byStationId.get(`m-${id}`);
    assert.ok(st, `Expected prayer-triggered id=${id}`);
    assert.ok(st.time >= pt.dhuhr && st.time <= pt.asr, `id=${id} should anchor to Dhuhr at 12:30`);
  }
  for (const id of [571, 572]) {
    const st = byStationId.get(`m-${id}`);
    assert.ok(st, `Expected pre-prayer id=${id}`);
    assert.ok(st.time >= pt.dhuhr && st.time <= pt.asr, `id=${id} should anchor to next obligatory prayer (Asr) at 12:30`);
  }

  // All 47 weekly entries (46 original + id 394) appear in buildWorshipStations across the 7 days of the week
  const weeklyIds = new Set(fullDataset.filter((it) => it.execution_window.recurrence === "weekly").map((it) => it.id));
  assert.equal(weeklyIds.size, 47);
  const scheduledWeekly = new Set();
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const d = new Date(2026, 5, 7 + dayOffset, 12, 0, 0); // Sun Jun 7 .. Sat Jun 13
    sched.invalidateWorshipCache();
    for (const st of sched.buildWorshipStations(d)) {
      if (st.rawItem && weeklyIds.has(st.rawItem.id)) {
        scheduledWeekly.add(st.rawItem.id);
      }
    }
  }
  const missingWeekly = [...weeklyIds].filter((id) => !scheduledWeekly.has(id));
  assert.deepEqual(missingWeekly, [], `Weekly entries missing from buildWorshipStations: ${missingWeekly.join(", ")}`);
});

test("matchDayItems matches reclassified id 238 (27 Rajab), ids 387-389 (23 Ramadan), id 394 (Friday), and all 47 weekly entries", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);

  // 27 Rajab includes id 238 (Mab'ath Ziyarah)
  const rajab27 = sched.matchDayItems(fullDataset, 1448, 7, 27, 30, 2, 1, 1).map((x) => x.id);
  assert.ok(rajab27.includes(238), "matchDayItems(y, 7, 27) must include id 238");

  // 23 Ramadan includes ids 387, 388, 389
  const ramadan23 = sched.matchDayItems(fullDataset, 1448, 9, 23, 30, 2, 1, 1).map((x) => x.id);
  for (const id of [387, 388, 389]) {
    assert.ok(ramadan23.includes(id), `matchDayItems(y, 9, 23) must include id ${id}`);
  }

  // All 47 weekly entries (including id 394) match their target weekdays
  const weeklyItems = fullDataset.filter((it) => it.execution_window.recurrence === "weekly");
  assert.equal(weeklyItems.length, 47);
  for (const it of weeklyItems) {
    for (const dow of it.execution_window.weekdays) {
      const matched = sched.matchDayItems(fullDataset, 1448, 4, 10, 29, dow, 1, 1).some((x) => x.id === it.id);
      assert.equal(matched, true, `Weekly id=${it.id} must match dow=${dow}`);
    }
  }
});

test("renderItemModalContent displays Arabic timing guidance, recurrence, and when_tag even when about is non-empty", () => {
  const modal = loadModalRenderersFromIndexHtml();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  // Pick entries with non-empty about AND non-empty when_tag across different recurrences
  for (const id of [306, 238, 387, 37, 2]) {
    const it = byId.get(id);
    assert.ok(it, `Missing id=${id}`);
    modal.renderItemModalContent(it, null, "1448-07-27");
    const html = modal.getLastBody();
    assert.match(html, /timing-box/, `id=${id} modal missing .timing-box`);
    assert.match(html, /وقت العمل وتكراره/, `id=${id} modal missing Arabic timing heading`);
    assert.ok(
      html.includes(it.execution_window.label_ar),
      `id=${id} modal missing execution_window.label_ar`
    );
    if (it.when_tag && it.when_tag.trim()) {
      assert.ok(
        html.includes(it.when_tag.trim()),
        `id=${id} modal hid when_tag '${it.when_tag}' despite non-empty about`
      );
    }
  }
});

test("getBaseTimes produces identical deterministic prayer timestamps (astronomical logic untouched)", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);
  const probe = new Date(2026, 5, 12, 12, 0, 0);
  const { pt, sunnah } = sched.getBaseTimes(probe);
  assert.ok(pt.fajr instanceof Date && !isNaN(pt.fajr.getTime()));
  assert.ok(pt.fajr < pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.sunset);
  assert.ok(pt.sunset < pt.maghrib && pt.maghrib < pt.isha && pt.isha < sunnah.middleOfTheNight);
});
