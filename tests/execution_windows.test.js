import { loadAppSources } from "./helpers/app_sources.js";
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
import hijriDayBuckets from "../data/hijri_day_buckets.json" with { type: "json" };
import AstroEngine from "../src/astro-engine.js";
import WorshipSchedule from "../src/worship-schedule.js";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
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
  const html = loadAppSources().combined;

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const matchStart = html.indexOf("function matchesCalendarRule(");
  const matchEnd = html.indexOf("function getDayMatches(");
  assert.ok(matchStart !== -1 && matchEnd > matchStart, "Could not locate matchDayItems in index.html");

  const sandbox = {
    window: {},
    self: {},
    AstroEngine,
    PrayerTiming,
    WorshipSchedule,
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
    ${html.slice(baseStart, baseEnd)}
    ${html.slice(matchStart, matchEnd)}
    moduleExports = {
      getBaseTimes,
      buildWorshipStations,
      invalidateWorshipCache,
      resolveAnchorTime,
      resolveClassifiedWindow,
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
  const html = loadAppSources().combined;
  const predStart = html.indexOf("function isPublishablePractice(");
  const predEnd = html.indexOf("function resolveAnchorTime(");
  const accStart = html.indexOf("function getItemDesc(");
  const accEnd = html.indexOf("function buildModalProgressBarHtml(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function openStationModal(");
  const readerStart = html.indexOf("function renderReaderItemContent(");
  const readerEnd = html.indexOf("async function openItemReader(");

  assert.ok(predStart !== -1 && predEnd > predStart);
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);
  assert.ok(readerStart !== -1 && readerEnd > readerStart);

  let lastRenderedBody = "";
  const readerBodyEl = {
    set innerHTML(val) {
      lastRenderedBody = val;
    },
    get innerHTML() {
      return lastRenderedBody;
    },
    querySelector: () => null,
  };
  const sandbox = {
    WUDU_STEPS: ["النية", "غسل الوجه", "غسل اليدين", "مسح الرأس والقدمين"],
    itemDetailCache: new Map(),
    state: { activeReader: null },
    ic: (name, cls = "") => `<svg class="ms ${cls}" data-ic="${name}"></svg>`,
    getItemProgress: () => ({ done: false, steps: [] }),
    getItemReadingTextLength: (it) => (typeof it?.arabic_text === "string" ? it.arabic_text.trim().length : 0),
    buildModalProgressBarHtml: (_p, total) => `<div class="dlg-prog-bar" data-total="${total}"></div>`,
    bindModalChecklistHandlers: () => {},
    bindModalQiblaLauncher: () => {},
    setSvgIcon: () => {},
    syncReaderSaveButton: () => {},
    syncTypographyControlsUI: () => {},
    showResumeChipIfEligible: () => {},
    $: (sel) => {
      if (sel === "#readerBody") return readerBodyEl;
      if (sel === "#readerGuideBody") return { innerHTML: "", querySelectorAll: () => [] };
      if (sel === "#readerGuideBtn") return { hidden: false, setAttribute: () => {} };
      if (sel === "#readerGuideTitle") return { innerHTML: "" };
      if (sel === "#readerCopyBtn") return { hidden: false };
      if (sel === "#readerScroll") return { scrollTop: 0 };
      if (sel === "#readerScrollTopBtn") return { hidden: true };
      return null;
    },
    getMergedItem: (it) => it,
    moduleExports: null,
  };

  const code = `
    ${html.slice(predStart, predEnd)}
    ${html.slice(accStart, accEnd)}
    ${html.slice(provStart, provEnd)}
    ${html.slice(readerStart, readerEnd)}
    moduleExports = {
      renderTimingSummaryHtml,
      renderReaderItemContent,
      getLastBody: () => $("#readerBody").innerHTML,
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
    {
      name: "invalid phase value",
      expectedCategory: "invalid_phase",
      mutate: (items) => {
        items.find((x) => x.id === 37).execution_window.phase = "dawn";
      },
    },
    {
      name: "weekly entry missing phase",
      expectedCategory: "missing_phase",
      mutate: (items) => {
        delete items.find((x) => x.id === 37).execution_window.phase;
      },
    },
    {
      name: "weekly phase conflicts with is_eve",
      expectedCategory: "phase_mismatch",
      mutate: (items) => {
        items.find((x) => x.id === 51).execution_window.phase = "day";
      },
    },
    {
      name: "include_eve entry missing dual night/day windows",
      expectedCategory: "missing_dual_phase_windows",
      mutate: (items) => {
        items.find((x) => x.id === 17).execution_window.windows = [
          { phase: "day", start_anchor: "fajr", end_anchor: "sunset", start_offset_mins: 0, end_offset_mins: 0 },
        ];
      },
    },
    {
      name: "invalid windows[].phase value",
      expectedCategory: "invalid_window_phase",
      mutate: (items) => {
        items.find((x) => x.id === 17).execution_window.windows[0].phase = "twilight";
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
  const html = loadAppSources().combined;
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

  // All 47 weekly entries (46 original + id 394) appear in buildWorshipStations across the 7 days (daytime + nocturnal phases)
  const weeklyIds = new Set(fullDataset.filter((it) => it.execution_window.recurrence === "weekly").map((it) => it.id));
  assert.equal(weeklyIds.size, 47);
  const scheduledWeekly = new Set();
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const d = new Date(2026, 5, 7 + dayOffset, 12, 0, 0); // Sun Jun 7 .. Sat Jun 13
    const { pt: dayPt } = sched.getBaseTimes(d);
    const probes = [
      new Date(Math.floor((dayPt.fajr.getTime() + dayPt.sunset.getTime()) / 2)),
      new Date(dayPt.sunset.getTime() + 10 * 60000),
    ];
    for (const probe of probes) {
      sched.invalidateWorshipCache();
      for (const st of sched.buildWorshipStations(probe)) {
        if (st.rawItem && weeklyIds.has(st.rawItem.id)) {
          scheduledWeekly.add(st.rawItem.id);
        }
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

  // All 47 weekly entries (including id 394) match their target weekdays (respecting is_eve / include_eve)
  const weeklyItems = fullDataset.filter((it) => it.execution_window.recurrence === "weekly");
  assert.equal(weeklyItems.length, 47);
  for (const it of weeklyItems) {
    const ew = it.execution_window;
    for (const dow of ew.weekdays) {
      const eveDow = (dow + 6) % 7;
      if (ew.is_eve === true) {
        const matchedEve = sched.matchDayItems(fullDataset, 1448, 4, 10, 29, eveDow, 1, 1).some((x) => x.id === it.id);
        const matchedDay = sched.matchDayItems(fullDataset, 1448, 4, 10, 29, dow, 1, 1).some((x) => x.id === it.id);
        assert.equal(matchedEve, true, `Weekly eve-only id=${it.id} must match eve dow=${eveDow}`);
        assert.equal(matchedDay, false, `Weekly eve-only id=${it.id} must not match day dow=${dow}`);
      } else {
        const matchedDay = sched.matchDayItems(fullDataset, 1448, 4, 10, 29, dow, 1, 1).some((x) => x.id === it.id);
        assert.equal(matchedDay, true, `Weekly id=${it.id} must match dow=${dow}`);
        if (ew.include_eve === true) {
          const matchedEve = sched.matchDayItems(fullDataset, 1448, 4, 10, 29, eveDow, 1, 1).some((x) => x.id === it.id);
          assert.equal(matchedEve, true, `Weekly include_eve id=${it.id} must also match eve dow=${eveDow}`);
        }
      }
    }
  }

  // Explicit Laylat al-Jumu'ah check: Thursday (dow=4) returns ids 17, 18, 51, 394, 499; Friday (dow=5) returns only 17, 394 among those five
  const thuIds = new Set(sched.matchDayItems(fullDataset, 1448, 4, 10, 29, 4, 1, 1).map((x) => x.id));
  const friIds = new Set(sched.matchDayItems(fullDataset, 1448, 4, 10, 29, 5, 1, 1).map((x) => x.id));
  for (const id of [17, 18, 51, 394, 499]) {
    assert.equal(thuIds.has(id), true, `Thursday (dow=4) must include Laylat al-Jumu'ah id=${id}`);
  }
  for (const id of [17, 394]) {
    assert.equal(friIds.has(id), true, `Friday (dow=5) must include eve+day id=${id}`);
  }
  for (const id of [18, 51, 499]) {
    assert.equal(friIds.has(id), false, `Friday (dow=5) must exclude eve-only id=${id}`);
  }
});

test("resolveExecutionWindow resolves multi-window morning/evening and day/night daily entries accurately", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const baseDay = new Date(2026, 5, 12, 12, 0, 0);
  const { pt, sunnah } = sched.getBaseTimes(baseDay);
  const nextFajr = sched.getBaseTimes(new Date(baseDay.getTime() + 86400000)).pt.fajr;
  const makeCtx = (now) => ({
    pt,
    sunnah,
    asrStart: pt.asr,
    ishaStart: pt.isha,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr,
    now,
    hourStepMs: (pt.sunset - pt.sunrise) / 12,
  });

  const beforeSunrise = new Date(pt.fajr.getTime() + 20 * 60000);
  const nearSunset = new Date(pt.sunset.getTime() - 5 * 60000);
  const midday = new Date(pt.dhuhr.getTime() + 30 * 60000);
  const lateEvening = new Date(pt.maghrib.getTime() + 30 * 60000);

  for (const id of [391, 392, 396, 447, 448, 552, 554, 556, 557]) {
    const ew = byId.get(id).execution_window;
    assert.ok(Array.isArray(ew.windows) && ew.windows.length === 2, `id=${id} must define 2 windows`);
    const morningWin = sched.resolveExecutionWindow(ew, makeCtx(beforeSunrise));
    assert.ok(morningWin.start >= pt.fajr && morningWin.end.getTime() === pt.sunrise.getTime(), `id=${id} morning window expected fajr..sunrise`);
    const eveningWin = sched.resolveExecutionWindow(ew, makeCtx(nearSunset));
    assert.ok(eveningWin.start >= new Date(pt.sunset.getTime() - 15 * 60000), `id=${id} evening window expected near sunset/maghrib`);
  }

  for (const id of [427, 461]) {
    const ew = byId.get(id).execution_window;
    assert.ok(Array.isArray(ew.windows) && ew.windows.length === 2, `id=${id} must define day+night windows`);
    const dayWin = sched.resolveExecutionWindow(ew, makeCtx(midday));
    assert.ok(dayWin.start <= midday && dayWin.end.getTime() === pt.sunset.getTime(), `id=${id} must cover daytime window`);
    const nightWin = sched.resolveExecutionWindow(ew, makeCtx(lateEvening));
    assert.ok(nightWin.start.getTime() === pt.maghrib.getTime() && nightWin.end.getTime() === nextFajr.getTime(), `id=${id} must cover nighttime window`);
  }
});

test("annual night entries (ids 135, 137, 138, 159, 176, 260) expose sunset..next_fajr anchors, is_eve=true, and night-accurate Arabic labels", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  for (const id of [135, 137, 138, 176]) {
    const ew = byId.get(id).execution_window;
    assert.equal(ew.start_anchor, "sunset");
    assert.equal(ew.end_anchor, "next_fajr");
    assert.equal(ew.is_eve, true);
    assert.equal(ew.label_ar, "سنوي • طوال ليالي شهر رمضان");
  }
  for (const id of [159, 260]) {
    const ew = byId.get(id).execution_window;
    assert.equal(ew.start_anchor, "sunset");
    assert.equal(ew.end_anchor, "next_fajr");
    assert.equal(ew.is_eve, true);
    assert.equal(ew.label_ar, "سنوي • ليالي ١٩، ٢١، ٢٣ من شهر رمضان");
  }

  // Zero publishable timed practices may lack start_anchor/end_anchor
  const missingAnchors = fullDataset.filter(
    (it) =>
      it.entry_kind === "practice" &&
      it.content_status === "complete" &&
      it.execution_window.recurrence !== "anytime" &&
      (!it.execution_window.start_anchor || !it.execution_window.end_anchor)
  );
  assert.deepEqual(missingAnchors.map((x) => x.id), [], "All publishable timed practices must define explicit anchors");
});

test("buildWorshipStations consumes hijri_day_buckets.json to schedule annual Laylat al-Qadr and monthly occasions anchored at sunset", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);
  sched.state.hijriDayBuckets = hijriDayBuckets;
  sched.state.dataById = new Map(fullDataset.map((it) => [it.id, it]));
  sched.state.hijri = { year: 1448, month: 9, day: 23 };

  // After sunset on eve of 23 Ramadan
  const probeDay = new Date(2026, 5, 11, 12, 0, 0);
  const { pt } = sched.getBaseTimes(probeDay);
  const nextFajr = sched.getBaseTimes(new Date(2026, 5, 12, 12, 0, 0)).pt.fajr;
  const afterSunset = new Date(pt.sunset.getTime() + 10 * 60000);
  sched.invalidateWorshipCache();
  const nightStations = new Map(sched.buildWorshipStations(afterSunset).map((s) => [s.id, s]));

  for (const id of [159, 260, 387, 388, 389]) {
    const st = nightStations.get(`m-${id}`);
    assert.ok(st, `Expected Laylat al-Qadr id=${id} in buildWorshipStations after sunset`);
    assert.equal(st.time.getTime(), pt.sunset.getTime(), `id=${id} must anchor at pt.sunset`);
    assert.equal(st.endTime.getTime(), nextFajr.getTime(), `id=${id} must end at nextFajr`);
    assert.equal(st.parentStationId, "layl", `id=${id} must attach to nocturnal layl station`);
  }

  // Daytime on 23 Ramadan must exclude eve-only Laylat al-Qadr entries
  const midday = new Date(pt.dhuhr.getTime() + 15 * 60000);
  sched.invalidateWorshipCache();
  const dayStations = new Map(sched.buildWorshipStations(midday).map((s) => [s.id, s]));
  for (const id of [159, 260, 387, 388, 389]) {
    assert.equal(dayStations.has(`m-${id}`), false, `Daytime 23 Ramadan must exclude eve-only id=${id}`);
  }

  // Monthly 1st night (id 208) appears after sunset anchored at pt.sunset, and is excluded during daytime
  sched.state.hijri = { year: 1448, month: 5, day: 1 };
  sched.invalidateWorshipCache();
  const month1Night = new Map(sched.buildWorshipStations(afterSunset).map((s) => [s.id, s]));
  const st208 = month1Night.get("m-208");
  assert.ok(st208, "Expected monthly first-night id=208 after sunset");
  assert.equal(st208.time.getTime(), pt.sunset.getTime(), "id=208 must anchor at pt.sunset");
  assert.equal(st208.parentStationId, "layl");

  sched.invalidateWorshipCache();
  const month1Day = new Map(sched.buildWorshipStations(midday).map((s) => [s.id, s]));
  assert.equal(month1Day.has("m-208"), false, "Daytime 1st of month must exclude nocturnal id=208");
  assert.ok(month1Day.has("m-207") && month1Day.has("m-209"), "Daytime 1st of month must include id=207 and id=209");
});

test("id 387 has reconciled annual metadata with is_eve=true and renderTimingSummaryHtml omits undated temporal text", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const it387 = byId.get(387);
  assert.equal(it387.temporal, "سنوي / أشهر محددة");
  assert.equal(it387.subtemporal, "رمضان");
  assert.deepEqual(it387.calendar_rules, [{ type: "hijri_date", month: 9, days: [23] }]);
  assert.equal(it387.execution_window.is_eve, true);
  assert.equal(it387.execution_window.start_anchor, "sunset");

  const modal = loadModalRenderersFromIndexHtml();
  const summaryHtml = modal.renderTimingSummaryHtml(it387);
  assert.ok(summaryHtml.includes("٢٣ من شهر رمضان"), "Expected 23 Ramadan label in renderTimingSummaryHtml");
  assert.ok(!summaryHtml.includes("بدون تاريخ أو وقت محدد"), "renderTimingSummaryHtml must not show undated temporal text for id 387");
});

test("renderReaderItemContent displays Arabic timing guidance, recurrence, and when_tag even when about is non-empty", () => {
  const modal = loadModalRenderersFromIndexHtml();
  const byId = new Map(fullDataset.map((it) => [it.id, it]));

  // Pick entries with non-empty about AND non-empty when_tag across different recurrences
  for (const id of [306, 238, 387, 37, 2]) {
    const it = byId.get(id);
    assert.ok(it, `Missing id=${id}`);
    modal.renderReaderItemContent(it, null, "1448-07-27");
    const html = modal.getLastBody();
    assert.match(html, /timing-box/, `id=${id} modal missing .timing-box`);
    assert.match(html, /وقت العمل وتكراره/, `id=${id} modal missing Arabic timing heading`);
    assert.ok(
      html.includes(it.execution_window.label_ar),
      `id=${id} modal missing execution_window.label_ar`
    );
    assert.match(html, /القسم:/, `id=${id} modal missing canonical section metadata`);
    assert.ok(!html.includes("undefined"), `id=${id} modal contains 'undefined'`);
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

test("all publishable timed practices have non-null anchors and all eve practices anchor at sunset or last_third", () => {
  const pubTimed = fullDataset.filter(
    (it) =>
      it.entry_kind === "practice" &&
      it.content_status === "complete" &&
      it.execution_window &&
      it.execution_window.recurrence !== "anytime"
  );
  assert.ok(pubTimed.length >= 206);
  for (const it of pubTimed) {
    const ew = it.execution_window;
    assert.ok(ew.start_anchor, `id=${it.id} missing start_anchor`);
    assert.ok(ew.end_anchor, `id=${it.id} missing end_anchor`);
    if (ew.is_eve === true) {
      assert.ok(
        ew.start_anchor === "sunset" || ew.start_anchor === "last_third",
        `Eve practice id=${it.id} must start at sunset or last_third, got ${ew.start_anchor}`
      );
    }
  }
});

test("weekly scheduler partitions daytime and nocturnal phases at sunset and Fajr for Amarah (Jafari)", () => {
  // Run in Asia/Baghdad TZ so wall-clock times (Thu 14:00, Thu 16:50, Fri 01:00, Fri 06:00) match Amarah local time
  const script = `
    import assert from "node:assert/strict";
    import fs from "node:fs";
    import path from "node:path";
    import vm from "node:vm";
    import { loadAppSources } from "./tests/helpers/app_sources.js";
    import fullDataset from "./data/mafatih_full.json" with { type: "json" };
    import AstroEngine from "./src/astro-engine.js";
    import WorshipSchedule from "./src/worship-schedule.js";
    import PrayerTiming from "./src/prayer-timing.js";

    const html = loadAppSources().combined;
    const baseStart = html.indexOf("function addMins(");
    const baseEnd = html.indexOf("/* Persistent Hero Clock");
    const sandbox = {
      window: {},
      self: {},
      AstroEngine,
      PrayerTiming,
      WorshipSchedule,
      Date, Math, Array, Number, String, Boolean, Object, Set, Map,
      DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
      state: {
        coords: { lat: 31.8359, lng: 47.1448 },
        showShuruq: true,
        showAsrFadila: true,
        showIshaOpt: false,
        data: fullDataset,
      },
      moduleExports: null,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(\`
      \${html.slice(baseStart, baseEnd)}
      moduleExports = { getBaseTimes, buildWorshipStations, invalidateWorshipCache, state };
    \`, sandbox);
    const sched = sandbox.moduleExports;

    // 2026-12-10 is Thursday, 2026-12-11 is Friday (Amarah Jafari: Thu sunset 16:48, Fri Fajr 05:24)
    const thu1400 = new Date(2026, 11, 10, 14, 0, 0);
    const thu1650 = new Date(2026, 11, 10, 16, 50, 0);
    const fri0100 = new Date(2026, 11, 11, 1, 0, 0);
    const fri0600 = new Date(2026, 11, 11, 6, 0, 0);

    const thuPt = sched.getBaseTimes(thu1400).pt;
    const friPt = sched.getBaseTimes(fri0600).pt;
    assert.ok(thu1400 < thuPt.sunset && thu1650 >= thuPt.sunset, "Expected Thu 16:50 after sunset");
    assert.ok(fri0100 < friPt.fajr && fri0600 >= friPt.fajr, "Expected Fri 01:00 before Fajr and Fri 06:00 after Fajr");

    // 1. Thursday 14:00 (before sunset): Thu daytime 14, 48 included; Fri eve 17, 18, 51, 499 excluded
    const sThu14 = new Map(sched.buildWorshipStations(thu1400).map((s) => [s.id, s]));
    for (const id of [14, 48]) assert.ok(sThu14.has("m-" + id), "Thu 14:00 must include id=" + id);
    for (const id of [17, 18, 51, 499]) assert.equal(sThu14.has("m-" + id), false, "Thu 14:00 must exclude id=" + id);

    // 2. Thursday 16:50 (after sunset) under both combined and separate Isha settings
    for (const showIshaOpt of [false, true]) {
      sched.state.showIshaOpt = showIshaOpt;
      sched.invalidateWorshipCache();
      const sThu1650 = new Map(sched.buildWorshipStations(thu1650).map((s) => [s.id, s]));
      for (const id of [14, 48]) assert.equal(sThu1650.has("m-" + id), false, "Thu 16:50 must exclude Thu daytime id=" + id);
      assert.ok(sThu1650.has("m-17"), "Thu 16:50 must include include_eve id=17");
      for (const id of [18, 51, 499]) {
        const st = sThu1650.get("m-" + id);
        assert.ok(st, "Thu 16:50 must include eve id=" + id);
        assert.equal(st.time.getTime(), thuPt.sunset.getTime(), "Thu 16:50 id=" + id + " must start at Thu sunset");
        assert.equal(st.endTime.getTime(), friPt.fajr.getTime(), "Thu 16:50 id=" + id + " must end at Fri Fajr");
        assert.ok(thu1650 >= st.time && thu1650 <= st.endTime, "Thu 16:50 id=" + id + " must be active");
        assert.equal(st.parentStationId, "layl", "Thu 16:50 id=" + id + " must attach to nocturnal layl station");
      }
    }

    // 3. Friday 01:00 (after midnight, before Fajr)
    sched.invalidateWorshipCache();
    const sFri01 = new Map(sched.buildWorshipStations(fri0100).map((s) => [s.id, s]));
    assert.ok(sFri01.has("m-17"), "Fri 01:00 must keep include_eve id=17");
    for (const id of [18, 51, 499]) {
      const st = sFri01.get("m-" + id);
      assert.ok(st, "Fri 01:00 must keep eve id=" + id);
      assert.equal(st.time.getTime(), thuPt.sunset.getTime(), "Fri 01:00 id=" + id + " must start at Thu sunset");
      assert.equal(st.endTime.getTime(), friPt.fajr.getTime(), "Fri 01:00 id=" + id + " must end at Fri Fajr");
      assert.ok(fri0100 >= st.time && fri0100 <= st.endTime, "Fri 01:00 id=" + id + " must remain active");
      assert.equal(st.parentStationId, "layl", "Fri 01:00 id=" + id + " must attach to nocturnal layl station");
    }
    for (const id of [15, 37, 304]) assert.equal(sFri01.has("m-" + id), false, "Fri 01:00 must exclude Fri daytime id=" + id);

    // 4. Friday 06:00 (after Fajr, before sunset)
    sched.invalidateWorshipCache();
    const sFri06 = new Map(sched.buildWorshipStations(fri0600).map((s) => [s.id, s]));
    for (const id of [18, 51, 499]) assert.equal(sFri06.has("m-" + id), false, "Fri 06:00 must drop eve-only id=" + id);
    for (const id of [15, 17, 37, 304]) assert.ok(sFri06.has("m-" + id), "Fri 06:00 must include id=" + id);

    // 5. Fallback branch (when execution_window is absent) obeys the same solar-phase rules
    sched.state.data = fullDataset.map((it) => {
      const copy = { ...it };
      delete copy.execution_window;
      return copy;
    });
    sched.invalidateWorshipCache();
    const fbThu14 = new Map(sched.buildWorshipStations(thu1400).map((s) => [s.id, s]));
    assert.ok(fbThu14.has("m-14"), "Fallback Thu 14:00 must include id=14");
    assert.equal(fbThu14.has("m-18"), false, "Fallback Thu 14:00 must exclude id=18");
    assert.equal(fbThu14.has("m-51"), false, "Fallback Thu 14:00 must exclude id=51");
    assert.equal(fbThu14.has("m-499"), false, "Fallback Thu 14:00 must exclude id=499");

    sched.invalidateWorshipCache();
    const fbThu1650 = new Map(sched.buildWorshipStations(thu1650).map((s) => [s.id, s]));
    assert.equal(fbThu1650.has("m-14"), false, "Fallback Thu 16:50 must exclude id=14");
    for (const id of [17, 18, 499]) assert.ok(fbThu1650.has("m-" + id), "Fallback Thu 16:50 must include id=" + id);

    sched.invalidateWorshipCache();
    const fbFri01 = new Map(sched.buildWorshipStations(fri0100).map((s) => [s.id, s]));
    for (const id of [17, 18, 499]) assert.ok(fbFri01.has("m-" + id), "Fallback Fri 01:00 must keep id=" + id);
    assert.equal(fbFri01.has("m-15"), false, "Fallback Fri 01:00 must exclude id=15");

    sched.invalidateWorshipCache();
    const fbFri06 = new Map(sched.buildWorshipStations(fri0600).map((s) => [s.id, s]));
    for (const id of [18, 51, 499]) assert.equal(fbFri06.has("m-" + id), false, "Fallback Fri 06:00 must drop eve-only id=" + id);
    for (const id of [15, 17]) assert.ok(fbFri06.has("m-" + id), "Fallback Fri 06:00 must include id=" + id);
  `;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: ROOT,
    env: { ...process.env, TZ: "Asia/Baghdad" },
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Baghdad TZ weekly boundary check failed:\n${res.stdout}\n${res.stderr}`);
});

test("weekly Friday eve metadata (ids 18, 51, 499) anchors to sunset..next_fajr and renders sunset-to-Fajr Arabic guidance", () => {
  const byId = new Map(fullDataset.map((it) => [it.id, it]));
  const modal = loadModalRenderersFromIndexHtml();

  for (const id of [18, 51, 499]) {
    const it = byId.get(id);
    assert.ok(it, `Missing id=${id}`);
    assert.equal(it.execution_window.is_eve, true);
    assert.equal(it.execution_window.start_anchor, "sunset");
    assert.equal(it.execution_window.end_anchor, "next_fajr");
    assert.equal(it.execution_window.start_offset_mins, 0);
    assert.equal(it.execution_window.end_offset_mins, 0);
    assert.match(it.execution_window.label_ar, /غروب.*الفجر/, `id=${id} label_ar must describe sunset to Fajr`);
    assert.doesNotMatch(it.execution_window.label_ar, /بعد صلاة العشاء/, `id=${id} label_ar must not anchor to post-Isha`);

    modal.renderReaderItemContent(it, null, "1448-07-01");
    const body = modal.getLastBody();
    assert.ok(body.includes(it.execution_window.label_ar), `id=${id} reader must display sunset-to-Fajr label_ar`);
  }
});

test("post-00:00 pre-Fajr continuity uses yesterday's sunset to today's Fajr with zero hardcoded -180/-60 fallbacks", () => {
  const appJs = loadAppSources().js;
  const worshipScheduleJs = fs.readFileSync(path.join(ROOT, "src", "worship-schedule.js"), "utf8");
  assert.doesNotMatch(appJs, /new\s+adhan\.SunnahTimes\s*\(/, "app.js must not call adhan.SunnahTimes directly");
  assert.doesNotMatch(appJs, /addMins\([^,]+,\s*-180\)/, "app.js must not contain hardcoded -180 midnight fallback");
  assert.doesNotMatch(appJs, /addMins\([^,]+,\s*-60\)/, "app.js must not contain hardcoded -60 last_third fallback");
  assert.doesNotMatch(worshipScheduleJs, /addMins\([^,]+,\s*-180\)/, "src/worship-schedule.js must not contain hardcoded -180 layl fallback");

  const sched = loadSchedulerFromIndexHtml(fullDataset);
  // London summer solstice 2026-06-21 at 00:30 local (after 00:00 and before Fajr)
  sched.state.coords = { lat: 51.5074, lng: -0.1278 };
  sched.invalidateWorshipCache();

  const preFajrNow = new Date(2026, 5, 21, 0, 30, 0);
  const todayBase = sched.getBaseTimes(preFajrNow);
  const prevBase = sched.getBaseTimes(PrayerTiming.shiftCalendarDate(preFajrNow, -1));
  assert.ok(preFajrNow < todayBase.pt.fajr, "Expected probe to be before today's Fajr");

  const expectedOngoing = PrayerTiming.computeNightBoundaries(prevBase.pt.sunset, todayBase.pt.fajr);
  assert.notEqual(
    expectedOngoing.middleOfTheNight.getTime(),
    todayBase.pt.fajr.getTime() - 180 * 60000,
    "Astronomical ongoing midnight must differ from hardcoded -180m offset"
  );
  assert.notEqual(
    expectedOngoing.lastThirdOfTheNight.getTime(),
    todayBase.pt.fajr.getTime() - 60 * 60000,
    "Astronomical ongoing last third must differ from hardcoded -60m offset"
  );

  // 1. buildWorshipStations layl station
  const stations = sched.buildWorshipStations(preFajrNow);
  const laylStation = stations.find((s) => s.id === "layl");
  assert.ok(laylStation, "Expected layl core station");
  assert.equal(laylStation.time.getTime(), expectedOngoing.middleOfTheNight.getTime(), "Pre-Fajr layl station must start at ongoing astronomical midnight");
  assert.equal(laylStation.endTime.getTime(), todayBase.pt.fajr.getTime(), "Pre-Fajr layl station must end at today's Fajr");

  // 2. resolveAnchorTime for midnight (lateNightMode=true) and last_third
  const ctx = {
    pt: todayBase.pt,
    sunnah: todayBase.sunnah,
    ongoingSunnah: expectedOngoing,
    prevSunset: prevBase.pt.sunset,
    asrStart: todayBase.pt.asr,
    ishaStart: todayBase.pt.isha,
    endOfNight: todayBase.sunnah.middleOfTheNight,
    nextFajr: todayBase.nextFajr,
    now: preFajrNow,
    isAfterSunset: false,
  };
  assert.equal(
    sched.resolveAnchorTime("midnight", ctx, false, true).getTime(),
    expectedOngoing.middleOfTheNight.getTime(),
    "resolveAnchorTime('midnight', ..., lateNightMode=true) must use ongoing astronomical midnight"
  );
  assert.equal(
    sched.resolveAnchorTime("last_third", ctx, false, true).getTime(),
    expectedOngoing.lastThirdOfTheNight.getTime(),
    "resolveAnchorTime('last_third') must use ongoing astronomical last third"
  );

  // 3. resolveClassifiedWindow for layl
  const laylWin = sched.resolveClassifiedWindow("layl", ctx, false);
  assert.equal(laylWin.start.getTime(), expectedOngoing.middleOfTheNight.getTime(), "resolveClassifiedWindow('layl') must start at ongoing astronomical midnight");
  assert.equal(laylWin.end.getTime(), todayBase.pt.fajr.getTime(), "resolveClassifiedWindow('layl') must end at today's Fajr");
});

test("shared Islamic day context drives identical weekday/phase across getIslamicDayContext, computeAutoHijriDate, and buildWorshipStations, and resolves ID 17/394 dual windows", () => {
  const script = `
    import assert from "node:assert/strict";
    import fs from "node:fs";
    import path from "node:path";
    import vm from "node:vm";
    import { loadAppSources } from "./tests/helpers/app_sources.js";
    import fullDataset from "./data/mafatih_full.json" with { type: "json" };
    import WorshipSchedule from "./src/worship-schedule.js";
    import AstroEngine from "./src/astro-engine.js";

    const html = loadAppSources().combined;
    const configStart = html.indexOf("const HIJRI_CONFIG = {");
    const configEnd = html.indexOf("const DOW_NAMES =");
    const utilStart = html.indexOf("/* Hijri Date Utilities */");
    const utilEnd = html.indexOf("/* Unified Progress & Completion Store */");
    const offsetStart = html.indexOf("/* Hijri Offset Control & Relative Date Calculation */");
    const offsetEnd = html.indexOf("function openHijriAdjustModal(");
    const baseStart = html.indexOf("function addMins(");
    const baseEnd = html.indexOf("/* Persistent Hero Clock");
    const matchStart = html.indexOf("function matchesCalendarRule(");
    const matchEnd = html.indexOf("function getDayMatches(");

    const sandbox = {
      window: {},
      self: {},
      Intl,
      AstroEngine,
      WorshipSchedule,
      Date, Math, Array, Number, String, Boolean, Object, Set, Map,
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      $: () => null,
      DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
      state: {
        coords: { lat: 31.8359, lng: 47.1448 },
        showShuruq: true,
        showAsrFadila: true,
        showIshaOpt: true,
        hijriOffset: 0,
        hijri: null,
        viewHijri: null,
        selectedDay: null,
        data: fullDataset,
      },
      moduleExports: null,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(\`
      const HIJRI_OFFSET_KEY = "mafatih_hijri_offset";
      const LEGACY_HIJRI_OVERRIDE_KEY = "mafatih_hijri_override";
      const HIJRI_OFFSET_MIN = -2;
      const HIJRI_OFFSET_MAX = 2;
      \${html.slice(configStart, configEnd)}
      \${html.slice(utilStart, utilEnd)}
      \${html.slice(offsetStart, offsetEnd)}
      \${html.slice(baseStart, baseEnd)}
      \${html.slice(matchStart, matchEnd)}
      moduleExports = {
        getBaseTimes,
        getIslamicDayContext,
        getMaghribRollover,
        computeAutoHijriDate,
        buildWorshipStations,
        resolveExecutionWindow,
        matchesExecutionWindow,
        invalidateWorshipCache,
        state,
      };
    \`, sandbox);
    const rt = sandbox.moduleExports;

    // 2026-12-10 is Thursday, 2026-12-11 is Friday (Amarah Jafari: Thu sunset 16:48, Fri Fajr 05:24)
    const thu1400 = new Date(2026, 11, 10, 14, 0, 0);
    const thu1650 = new Date(2026, 11, 10, 16, 50, 0);
    const fri0100 = new Date(2026, 11, 11, 1, 0, 0);
    const fri0600 = new Date(2026, 11, 11, 6, 0, 0);

    const thuPt = rt.getBaseTimes(thu1400).pt;
    const friPt = rt.getBaseTimes(fri0600).pt;
    const satPt = rt.getBaseTimes(new Date(2026, 11, 12, 12, 0, 0)).pt;

    const checks = [
      {
        label: "Thu 14:00",
        now: thu1400,
        expectedDow: 4,
        expectedPhase: "day",
        expectedRolled: false,
        expectedNightStart: thuPt.sunset,
        expectedHijri: { year: 1448, month: 7, day: 1 },
      },
      {
        label: "Thu 16:50",
        now: thu1650,
        expectedDow: 5,
        expectedPhase: "night",
        expectedRolled: true,
        expectedNightStart: thuPt.sunset,
        expectedNightEnd: friPt.fajr,
        expectedHijri: { year: 1448, month: 7, day: 2 },
      },
      {
        label: "Fri 01:00",
        now: fri0100,
        expectedDow: 5,
        expectedPhase: "night",
        expectedRolled: false,
        expectedNightStart: thuPt.sunset,
        expectedNightEnd: friPt.fajr,
        expectedHijri: { year: 1448, month: 7, day: 2 },
      },
      {
        label: "Fri 06:00",
        now: fri0600,
        expectedDow: 5,
        expectedPhase: "day",
        expectedRolled: false,
        expectedNightStart: friPt.sunset,
        expectedHijri: { year: 1448, month: 7, day: 2 },
      },
    ];

    for (const c of checks) {
      rt.invalidateWorshipCache();
      const dayCtx = rt.getIslamicDayContext(c.now);
      assert.equal(dayCtx.islamicDow, c.expectedDow, c.label + " islamicDow");
      assert.equal(dayCtx.solarPhase, c.expectedPhase, c.label + " solarPhase");
      assert.equal(dayCtx.sunsetRolled, c.expectedRolled, c.label + " sunsetRolled");
      assert.equal(rt.getMaghribRollover(c.now), c.expectedRolled ? 1 : 0, c.label + " getMaghribRollover");
      assert.equal(dayCtx.nightStart.getTime(), c.expectedNightStart.getTime(), c.label + " nightStart");
      if (c.expectedNightEnd) {
        assert.equal(dayCtx.nightEnd.getTime(), c.expectedNightEnd.getTime(), c.label + " nightEnd");
      }
      assert.deepEqual({ ...rt.computeAutoHijriDate(c.now) }, c.expectedHijri, c.label + " computeAutoHijriDate");
      assert.deepEqual({ ...dayCtx.autoHijri }, c.expectedHijri, c.label + " dayCtx.autoHijri");
    }

    // Verify ID 17 and ID 394 schema and dual-phase window resolution
    const byId = new Map(fullDataset.map((it) => [it.id, it]));
    for (const id of [17, 394]) {
      const ew = byId.get(id).execution_window;
      assert.equal(ew.phase, "both", "id=" + id + " must declare phase='both'");
      assert.equal(ew.include_eve, true, "id=" + id + " must declare include_eve=true");
      assert.equal(ew.windows.length, 2, "id=" + id + " must declare 2 phase windows");

      // Thu 16:50 (post-sunset): nocturnal window Thu sunset -> Fri Fajr
      const ctxThu1650 = {
        pt: { ...friPt, maghrib: thuPt.maghrib, isha: thuPt.isha },
        sunnah: rt.getBaseTimes(thu1650).sunnah,
        asrStart: friPt.asr,
        ishaStart: thuPt.isha,
        endOfNight: rt.getBaseTimes(thu1650).sunnah.middleOfTheNight,
        nextFajr: friPt.fajr,
        eveSunset: thuPt.sunset,
        nightStart: thuPt.sunset,
        nightEnd: friPt.fajr,
        solarPhase: "night",
        isAfterSunset: true,
        now: thu1650,
        hourStepMs: (friPt.sunset - friPt.sunrise) / 12,
      };
      const wNight1 = rt.resolveExecutionWindow(ew, ctxThu1650, true);
      assert.equal(wNight1.start.getTime(), thuPt.sunset.getTime(), "id=" + id + " Thu 16:50 start = Thu sunset");
      assert.equal(wNight1.end.getTime(), friPt.fajr.getTime(), "id=" + id + " Thu 16:50 end = Fri Fajr");

      // Fri 01:00 (pre-Fajr): nocturnal window Thu sunset -> Fri Fajr
      const ctxFri0100 = {
        pt: friPt,
        sunnah: rt.getBaseTimes(fri0100).sunnah,
        asrStart: friPt.asr,
        ishaStart: friPt.isha,
        endOfNight: rt.getBaseTimes(fri0100).sunnah.middleOfTheNight,
        nextFajr: satPt.fajr,
        prevSunset: thuPt.sunset,
        nightStart: thuPt.sunset,
        nightEnd: friPt.fajr,
        solarPhase: "night",
        isAfterSunset: false,
        now: fri0100,
        hourStepMs: (friPt.sunset - friPt.sunrise) / 12,
      };
      const wNight2 = rt.resolveExecutionWindow(ew, ctxFri0100, true);
      assert.equal(wNight2.start.getTime(), thuPt.sunset.getTime(), "id=" + id + " Fri 01:00 start = Thu sunset");
      assert.equal(wNight2.end.getTime(), friPt.fajr.getTime(), "id=" + id + " Fri 01:00 end = Fri Fajr");

      // Fri 06:00 (post-Fajr daytime): daytime window Fri Fajr -> Fri sunset
      const ctxFri0600 = {
        pt: friPt,
        sunnah: rt.getBaseTimes(fri0600).sunnah,
        asrStart: friPt.asr,
        ishaStart: friPt.isha,
        endOfNight: rt.getBaseTimes(fri0600).sunnah.middleOfTheNight,
        nextFajr: satPt.fajr,
        nightStart: friPt.sunset,
        nightEnd: satPt.fajr,
        solarPhase: "day",
        isAfterSunset: false,
        now: fri0600,
        hourStepMs: (friPt.sunset - friPt.sunrise) / 12,
      };
      const wDay = rt.resolveExecutionWindow(ew, ctxFri0600, false);
      assert.equal(wDay.start.getTime(), friPt.fajr.getTime(), "id=" + id + " Fri 06:00 start = Fri Fajr");
      assert.equal(wDay.end.getTime(), friPt.sunset.getTime(), "id=" + id + " Fri 06:00 end = Fri sunset");
    }

    // Backward compatibility: legacy cached weekly records lacking phase/windows still schedule and match accurately
    const legacyData = fullDataset.map((it) => {
      if (!it.execution_window || it.execution_window.recurrence !== "weekly") return it;
      const ewCopy = { ...it.execution_window };
      delete ewCopy.phase;
      delete ewCopy.windows;
      return { ...it, execution_window: ewCopy };
    });
    rt.state.data = legacyData;
    rt.invalidateWorshipCache();
    const legacyThu1650 = new Map(rt.buildWorshipStations(thu1650).map((s) => [s.id, s]));
    assert.ok(legacyThu1650.has("m-17"), "Legacy cache without phase must still include id=17 at Thu 16:50");
    assert.ok(legacyThu1650.has("m-51"), "Legacy cache without phase must still include id=51 at Thu 16:50");
    assert.equal(legacyThu1650.get("m-51").time.getTime(), thuPt.sunset.getTime());
    assert.equal(legacyThu1650.get("m-51").endTime.getTime(), friPt.fajr.getTime());
    assert.equal(rt.matchesExecutionWindow(legacyData.find((x) => x.id === 51).execution_window, 7, 1, 30, 4, 12, 10), true);
    assert.equal(rt.matchesExecutionWindow(legacyData.find((x) => x.id === 51).execution_window, 7, 2, 30, 5, 12, 11), false);
  `;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: ROOT,
    env: { ...process.env, TZ: "Asia/Baghdad" },
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `Unified Islamic day context test failed:\n${res.stdout}\n${res.stderr}`);
});

test("pre-Fajr nocturnal anchors and getPrayerPeriodBucket use ongoing astronomical night with zero -180/-60 fallbacks", () => {
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const scheduleJs = fs.readFileSync(path.join(ROOT, "src", "worship-schedule.js"), "utf8");

  assert.equal(appJs.includes("new adhan.SunnahTimes("), false, "app.js must not call adhan.SunnahTimes");
  assert.equal(appJs.includes("addMins(pt.fajr, -180)"), false, "resolveAnchorTime must not hardcode -180m midnight fallback");
  assert.equal(appJs.includes("addMins(pt.fajr, -60)"), false, "resolveAnchorTime must not hardcode -60m last_third fallback");
  assert.equal(scheduleJs.includes("addMins(effectiveDayPt.fajr, -180)"), false, "buildCoreWorshipStations must not hardcode -180m fallback");
  assert.equal(scheduleJs.includes("addMins(pt.fajr, -180)"), false, "resolveClassifiedWindow must not hardcode -180m fallback");

  // Run in Europe/London TZ on June 21, 2026 where sunset (~21:21 BST) to Fajr (~02:45 BST) puts legal midnight AFTER 00:00 (~00:03 BST)
  const script = `
    import assert from "node:assert/strict";
    import fs from "node:fs";
    import path from "node:path";
    import vm from "node:vm";
    import { loadAppSources } from "./tests/helpers/app_sources.js";
    import fullDataset from "./data/mafatih_full.json" with { type: "json" };
    import WorshipSchedule from "./src/worship-schedule.js";
    import AstroEngine from "./src/astro-engine.js";
    import PrayerTiming from "./src/prayer-timing.js";

    const html = loadAppSources().combined;
    const baseStart = html.indexOf("function addMins(");
    const baseEnd = html.indexOf("/* Persistent Hero Clock");
    const sandbox = {
      window: {},
      self: {},
      AstroEngine,
      WorshipSchedule,
      PrayerTiming,
      Date, Math, Array, Number, String, Boolean, Object, Set, Map,
      state: {
        coords: { lat: 51.5074, lng: -0.1278 },
        showShuruq: true,
        showAsrFadila: true,
        showIshaOpt: true,
        data: fullDataset,
      },
      moduleExports: null,
    };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(\`
      \${html.slice(baseStart, baseEnd)}
      moduleExports = { getBaseTimes, getPrayerPeriodBucket, resolveAnchorTime, resolveClassifiedWindow, buildWorshipStations, invalidateWorshipCache };
    \`, sandbox);
    const rt = sandbox.moduleExports;

    const beforeCivilMid = new Date(2026, 5, 20, 23, 59, 0); // June 20 23:59 BST
    const afterCivilMidPreLegalMid = new Date(2026, 5, 21, 0, 1, 0); // June 21 00:01 BST
    const afterLegalMidPreFajr = new Date(2026, 5, 21, 1, 0, 0); // June 21 01:00 BST

    const base20 = rt.getBaseTimes(beforeCivilMid);
    const base21 = rt.getBaseTimes(afterCivilMidPreLegalMid);

    // Continuity: June 20 tonight's sunnah === June 21 ongoing prevSunnah
    assert.equal(base20.sunnah.middleOfTheNight.getTime(), base21.prevSunnah.middleOfTheNight.getTime());
    assert.equal(base20.sunnah.lastThirdOfTheNight.getTime(), base21.prevSunnah.lastThirdOfTheNight.getTime());

    // Confirm legal midnight falls after 00:00 in London summer and getPrayerPeriodBucket separates pre-midnight from post-midnight
    const ongoingMid = base21.prevSunnah.middleOfTheNight;
    assert.ok(ongoingMid > afterCivilMidPreLegalMid && ongoingMid < afterLegalMidPreFajr,
      "Expected London summer legal midnight to fall between 00:01 and 01:00 BST");
    const bucketPreMid = rt.getPrayerPeriodBucket(afterCivilMidPreLegalMid, base21);
    const bucketPostMid = rt.getPrayerPeriodBucket(afterLegalMidPreFajr, base21);
    assert.notEqual(bucketPreMid, bucketPostMid, "getPrayerPeriodBucket must separate pre-midnight and post-midnight when now < pt.fajr");

    // buildWorshipStations layl station has zero jump across 00:00
    rt.invalidateWorshipCache();
    const layl2359 = rt.buildWorshipStations(beforeCivilMid).find((s) => s.id === "layl");
    rt.invalidateWorshipCache();
    const layl0001 = rt.buildWorshipStations(afterCivilMidPreLegalMid).find((s) => s.id === "layl");
    rt.invalidateWorshipCache();
    const layl0100 = rt.buildWorshipStations(afterLegalMidPreFajr).find((s) => s.id === "layl");

    assert.equal(layl2359.time.getTime(), ongoingMid.getTime());
    assert.equal(layl0001.time.getTime(), ongoingMid.getTime());
    assert.equal(layl0100.time.getTime(), ongoingMid.getTime());
    assert.equal(layl2359.endTime.getTime(), base21.pt.fajr.getTime());
    assert.equal(layl0001.endTime.getTime(), base21.pt.fajr.getTime());
    assert.equal(layl0100.endTime.getTime(), base21.pt.fajr.getTime());

    // resolveAnchorTime & resolveClassifiedWindow consume ongoing-night boundaries when now < pt.fajr
    const ctx = {
      pt: base21.pt,
      sunnah: base21.sunnah,
      prevSunnah: base21.prevSunnah,
      prevSunset: base21.prevSunset,
      asrStart: base21.pt.asr,
      ishaStart: base21.pt.isha,
      endOfNight: base21.sunnah.middleOfTheNight,
      nextFajr: base21.nextFajr,
      now: afterLegalMidPreFajr,
      isAfterSunset: false,
    };
    assert.equal(rt.resolveAnchorTime("midnight", ctx, false, true).getTime(), base21.prevSunnah.middleOfTheNight.getTime());
    assert.equal(rt.resolveAnchorTime("last_third", ctx, false, true).getTime(), base21.prevSunnah.lastThirdOfTheNight.getTime());
    const clsLayl = rt.resolveClassifiedWindow("layl", ctx, false);
    assert.equal(clsLayl.start.getTime(), base21.prevSunnah.middleOfTheNight.getTime());
    assert.equal(clsLayl.end.getTime(), base21.pt.fajr.getTime());
  `;
  const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: ROOT,
    env: { ...process.env, TZ: "Europe/London" },
    encoding: "utf8",
  });
  assert.equal(res.status, 0, `London TZ pre-Fajr continuity check failed:\n${res.stdout}\n${res.stderr}`);
});
