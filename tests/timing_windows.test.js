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
import timingWindows from "../data/timing_windows.json" with { type: "json" };
import AstroEngine from "../src/astro-engine.js";
import WorshipSchedule from "../src/worship-schedule.js";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_PATH = path.join(ROOT, "data", "mafatih_full.json");
const TIMING_PATH = path.join(ROOT, "data", "timing_windows.json");
const SW_PATH = path.join(ROOT, "sw.js");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_timing_windows.py");

function runTimingValidator(extraArgs = []) {
  return spawnSync("python3", [VALIDATOR_SCRIPT, "--json", ...extraArgs], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

function withMutatedRegistry(mutateFn) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-tw-"));
  const tmpTiming = path.join(tmpDir, "timing_windows.json");
  try {
    const reg = JSON.parse(fs.readFileSync(TIMING_PATH, "utf8"));
    mutateFn(reg);
    fs.writeFileSync(tmpTiming, JSON.stringify(reg), "utf8");
    return runTimingValidator(["--data", DATA_PATH, "--timing", tmpTiming]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function stripExecutionWindow(items) {
  return items.map((it) => {
    const copy = { ...it };
    delete copy.execution_window;
    return copy;
  });
}

function loadRuntimeFromIndexHtml(items, timingMap = null) {
  const html = loadAppSources().combined;

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const matchStart = html.indexOf("function matchesCalendarRule(");
  const matchEnd = html.indexOf("function getDayMatches(");
  assert.ok(matchStart !== -1 && matchEnd > matchStart, "Could not locate matchDayItems in index.html");

  const accStart = html.indexOf("function getItemDesc(");
  const accEnd = html.indexOf("function buildModalProgressBarHtml(");
  const provStart = html.indexOf("function renderVerificationBadgeHtml(");
  const provEnd = html.indexOf("function openStationModal(");
  const readerStart = html.indexOf("function renderReaderItemContent(");
  const readerEnd = html.indexOf("async function openItemReader(");
  const mergeStart = html.indexOf("function mergeTimingWindows(");
  const mergeEnd = html.indexOf("function loadCatalogInBackground(");
  assert.ok(accStart !== -1 && accEnd > accStart);
  assert.ok(provStart !== -1 && provEnd > provStart);
  assert.ok(readerStart !== -1 && readerEnd > readerStart);
  assert.ok(mergeStart !== -1 && mergeEnd > mergeStart, "Could not locate mergeTimingWindows in index.html");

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
    WUDU_STEPS: ["النية", "غسل الوجه", "غسل اليدين", "مسح الرأس والقدمين"],
    itemDetailCache: new Map(),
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
    getMergedItem: (it) => it,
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
    state: {
      coords: { lat: 31.8359, lng: 47.1448 },
      showShuruq: true,
      showAsrFadila: true,
      showIshaOpt: true,
      data: items,
      timingWindows: timingMap,
      timingWindowsLoaded: Boolean(timingMap),
      calendarSchedule: null,
      activeReader: null,
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;

  const code = `
    ${html.slice(baseStart, baseEnd)}
    ${html.slice(matchStart, matchEnd)}
    ${html.slice(accStart, accEnd)}
    ${html.slice(provStart, provEnd)}
    ${html.slice(readerStart, readerEnd)}
    ${html.slice(mergeStart, mergeEnd)}
    moduleExports = {
      getBaseTimes,
      buildWorshipStations,
      invalidateWorshipCache,
      resolveExecutionWindow,
      matchesExecutionWindow,
      matchDayItems,
      mergeTimingWindows,
      renderTimingSummaryHtml,
      renderReaderItemContent,
      getLastBody: () => $("#readerBody").innerHTML,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("validate_timing_windows.py passes with 1-to-1 ID parity across all entries in mafatih_full.json", () => {
  const res = runTimingValidator();
  assert.equal(res.status, 0, `Expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const report = JSON.parse(res.stdout);
  assert.equal(report.ok, true);
  assert.equal(report.error_count, 0);
  assert.equal(report.summary.total_entries, fullDataset.length);
  assert.equal(report.summary.mapped_entries, fullDataset.length);
  assert.equal(Object.keys(timingWindows).length, fullDataset.length);
});

test("validate_timing_windows.py catches missing IDs, orphan IDs, invalid anchors, Persian/Latin labels, and override regressions", () => {
  const cases = [
    {
      name: "missing ID",
      expectedCategory: "missing_id",
      mutate: (reg) => {
        delete reg["238"];
      },
    },
    {
      name: "orphan ID",
      expectedCategory: "orphan_id",
      mutate: (reg) => {
        reg["99999"] = { recurrence: "anytime", label_ar: "في أي وقت" };
      },
    },
    {
      name: "invalid anchor",
      expectedCategory: "invalid_anchor",
      mutate: (reg) => {
        reg["306"].start_anchor = "midmorning";
      },
    },
    {
      name: "Persian character in label_ar",
      expectedCategory: "persian_label_ar",
      mutate: (reg) => {
        reg["306"].label_ar = "يومي • وقت نماز الصبح";
      },
    },
    {
      name: "Latin character in label_ar",
      expectedCategory: "latin_label_ar",
      mutate: (reg) => {
        reg["306"].label_ar = "يومي • Fajr";
      },
    },
    {
      name: "empty label_ar",
      expectedCategory: "invalid_label_ar",
      mutate: (reg) => {
        reg["306"].label_ar = "   ";
      },
    },
    {
      name: "invalid Hijri month",
      expectedCategory: "invalid_hijri_month",
      mutate: (reg) => {
        reg["238"].hijri_month = 13;
      },
    },
    {
      name: "override regression on id 238",
      expectedCategory: "override_mismatch",
      mutate: (reg) => {
        reg["238"] = { recurrence: "anytime", label_ar: "في أي وقت" };
      },
    },
    {
      name: "override regression on id 394 missing dual phase windows",
      expectedCategory: "override_mismatch",
      mutate: (reg) => {
        delete reg["394"].windows;
      },
    },
  ];

  for (const tc of cases) {
    const res = withMutatedRegistry(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});

test("mergeTimingWindows merges all sidecar records onto stripped items and degrades gracefully when null", () => {
  const stripped = stripExecutionWindow(fullDataset);
  const rt = loadRuntimeFromIndexHtml(stripped, timingWindows);

  const merged = rt.mergeTimingWindows(stripped, timingWindows);
  assert.equal(merged.length, fullDataset.length);
  for (const it of merged) {
    assert.ok(it.execution_window && typeof it.execution_window === "object", `Missing merged execution_window for id=${it.id}`);
    assert.equal(it.execution_window.label_ar, timingWindows[String(it.id)].label_ar);
  }

  // Sidecar overrides stale inline execution_window
  const stale = [{ id: 238, title: "test", execution_window: { recurrence: "anytime", label_ar: "قديم" } }];
  const overridden = rt.mergeTimingWindows(stale, timingWindows);
  assert.equal(overridden[0].execution_window.recurrence, "annual");
  assert.equal(overridden[0].execution_window.hijri_month, 7);
  assert.equal(overridden[0].execution_window.hijri_day, 27);

  // Graceful fallback when timingMap is null (e.g., offline embedded #mafatih-data)
  const fallback = rt.mergeTimingWindows(fullDataset, null);
  assert.equal(fallback.length, fullDataset.length);
  assert.equal(fallback.find((x) => x.id === 306).execution_window.start_anchor, "fajr");
});

test("buildWorshipStations schedules all daily and weekly acts deterministically from merged sidecar registry", () => {
  const stripped = stripExecutionWindow(fullDataset).map((it) => ({
    ...it,
    entry_kind: it.entry_kind === "structural_note" ? "structural_note" : "practice",
    content_status: "complete",
  }));
  const rt = loadRuntimeFromIndexHtml([], timingWindows);
  rt.state.data = rt.mergeTimingWindows(stripped, timingWindows);

  // Friday midday (2026-06-12, dow=5)
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0);
  const { pt, sunnah } = rt.getBaseTimes(fridayNoon);
  const stations = rt.buildWorshipStations(fridayNoon);
  const byId = new Map(stations.map((s) => [s.id, s]));

  // Required daily & weekly IDs from acceptance criteria
  for (const id of [3, 37, 306, 364, 391, 392, 393, 394, 395, 396, 397, 398, 399, 400, 413, 424, 571, 572, 574, 575]) {
    assert.ok(byId.has(`m-${id}`), `Expected id=${id} to be scheduled from sidecar registry on Friday`);
  }

  // Spot-check anchor accuracy
  const s306 = byId.get("m-306");
  assert.ok(s306.time >= pt.fajr && s306.time < pt.sunrise);
  assert.equal(s306.endTime.getTime(), pt.sunrise.getTime());

  const s364 = byId.get("m-364");
  assert.equal(s364.time.getTime(), sunnah.middleOfTheNight.getTime());

  const s37 = byId.get("m-37");
  assert.ok(s37.time >= pt.asr && s37.time < pt.sunset);
  assert.equal(s37.endTime.getTime(), pt.sunset.getTime());
});

test("matchDayItems matches id 238 on 27 Rajab and ids 387-389 on 23 Ramadan from merged sidecar registry", () => {
  const stripped = stripExecutionWindow(fullDataset);
  const rt = loadRuntimeFromIndexHtml([], timingWindows);
  const merged = rt.mergeTimingWindows(stripped, timingWindows);

  const rajab27 = rt.matchDayItems(merged, 1448, 7, 27, 30, 2, 1, 1, null).map((x) => x.id);
  assert.ok(rajab27.includes(238), "matchDayItems(y, 7, 27) must include id 238");

  const ramadan23 = rt.matchDayItems(merged, 1448, 9, 23, 30, 2, 1, 1, null).map((x) => x.id);
  for (const id of [387, 388, 389]) {
    assert.ok(ramadan23.includes(id), `matchDayItems(y, 9, 23) must include id ${id}`);
  }
});

test("renderReaderItemContent displays merged Arabic timing guidance for all entries", () => {
  const stripped = stripExecutionWindow(fullDataset);
  const rt = loadRuntimeFromIndexHtml([], timingWindows);
  const merged = rt.mergeTimingWindows(stripped, timingWindows);

  for (const it of merged) {
    rt.renderReaderItemContent(it, null, "1448-07-27");
    const body = rt.getLastBody();
    assert.match(body, /timing-box/, `id=${it.id} missing .timing-box`);
    assert.ok(
      body.includes(timingWindows[String(it.id)].label_ar),
      `id=${it.id} missing sidecar label_ar in reader`
    );
  }
});

test("sw.js bumps CACHE_NAME and drops timing_windows.json precache while index.html reads embedded execution_window without eager sidecar fetch", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  assert.match(sw, /const CACHE_NAME = ['"]mafatih-m3-v(3[7-9]|[4-9]\d+)['"];/);
  assert.doesNotMatch(sw, /['"]\.\/data\/timing_windows\.json['"]/);
  assert.match(sw, /\/data\/catalog_manifest\.json/);

  const html = loadAppSources().combined;
  assert.doesNotMatch(html, /fetch\(["']\.\/data\/timing_windows\.json["']\)/);
  assert.match(html, /function mergeTimingWindows\(/);
});

test("validate_timing_windows.py enforces anchor completeness and sunset/last_third eve anchors on annual and monthly entries", () => {
  const cases = [
    {
      name: "annual entry missing anchors",
      expectedCategory: "unhandled_annual_window",
      mutate: (reg) => {
        delete reg["116"].start_anchor;
        delete reg["116"].end_anchor;
      },
    },
    {
      name: "monthly entry missing anchors",
      expectedCategory: "unhandled_monthly_window",
      mutate: (reg) => {
        delete reg["207"].start_anchor;
        delete reg["207"].end_anchor;
      },
    },
    {
      name: "eve entry anchored at isha instead of sunset/last_third",
      expectedCategory: "invalid_eve_anchor",
      mutate: (reg) => {
        reg["51"].start_anchor = "isha";
      },
    },
  ];
  for (const tc of cases) {
    const res = withMutatedRegistry(tc.mutate);
    assert.notEqual(res.status, 0, `Expected non-zero exit for: ${tc.name}`);
    const report = JSON.parse(res.stdout);
    const categories = new Set(report.errors.map((e) => e.category));
    assert.ok(
      categories.has(tc.expectedCategory),
      `Expected '${tc.expectedCategory}' for ${tc.name}, got: ${[...categories].join(", ")}`
    );
  }
});
