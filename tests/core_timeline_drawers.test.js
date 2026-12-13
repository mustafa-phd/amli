import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import AstroEngine from "../src/astro-engine.js";
import WorshipSchedule, {
  buildCoreWorshipStations,
  resolveParentStationId,
  resolveClassifiedWindow,
  partitionStations,
} from "../src/worship-schedule.js";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "sw.js");

function loadCoreTimelineRuntime(items) {
  const html = loadAppSources().combined;

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const matchStart = html.indexOf("function matchesCalendarRule(");
  const matchEnd = html.indexOf("function getDayMatches(");
  assert.ok(matchStart !== -1 && matchEnd > matchStart, "Could not locate occasion matchers in index.html");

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
    monthLen: () => 30,
    addHijriDays: (h, delta) => {
      let { year, month, day } = h;
      day += delta;
      while (day > 30) { day -= 30; month++; if (month > 12) { month = 1; year++; } }
      while (day < 1) { month--; if (month < 1) { month = 12; year--; } day += 30; }
      return { year, month, day };
    },
    state: {
      coords: { lat: 31.8359, lng: 47.1448 },
      showShuruq: true,
      showAsrFadila: true,
      showIshaOpt: true,
      hijri: null,
      hijriOffset: 0,
      calendarSchedule: null,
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
      getWorshipCacheKey,
      buildWorshipStations,
      getGroupedWorshipSchedule,
      resolveParentStationId,
      resolveClassifiedWindow,
      isOtherDeedsItem,
      getCanonicalShelf,
      invalidateWorshipCache,
      worshipCache,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return {
    ...sandbox.moduleExports,
    buildCoreWorshipStations,
    partitionStations,
  };
}

test("getGroupedWorshipSchedule separates curated core stations from Mafatih drawers and anytime shelf", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0); // Friday

  rt.state.showShuruq = true;
  const withShuruq = rt.getGroupedWorshipSchedule(fridayNoon);
  assert.equal(withShuruq.coreStations.length, 18, "Expected 18 curated core stations when showShuruq is on");
  assert.ok(withShuruq.coreStations.every((s) => s.isCore === true && !s.rawItem));
  assert.equal(withShuruq.coreStations.some((s) => s.id === "morning_deeds"), true, "morning_deeds must be present in core stations");
  assert.equal(withShuruq.coreStations.some((s) => s.id === "duha"), false, "duha must be omitted from core stations");

  rt.state.showShuruq = false;
  const withoutShuruq = rt.getGroupedWorshipSchedule(fridayNoon);
  assert.equal(withoutShuruq.coreStations.length, 17, "Expected 17 curated core stations when showShuruq is off");
  assert.equal(
    withoutShuruq.coreStations.some((s) => s.id === "morning_deeds"),
    true,
    "morning_deeds must remain present when showShuruq is false"
  );
  assert.equal(
    withoutShuruq.coreStations.some((s) => s.id === "shuruq"),
    false,
    "shuruq must be omitted when showShuruq is false"
  );
  assert.equal(
    withoutShuruq.coreStations.some((s) => s.id === "duha"),
    false,
    "duha must be omitted when showShuruq is false"
  );

  // Every grouped Mafatih entry must attach to a valid core station ID present in coreStations
  const coreIds = new Set(withoutShuruq.coreStations.map((s) => s.id));
  for (const [stationId, deeds] of withoutShuruq.groupedMafatih.entries()) {
    assert.ok(coreIds.has(stationId), `Drawer stationId '${stationId}' must exist in active coreStations`);
    assert.ok(deeds.length > 0);
    for (const d of deeds) {
      assert.equal(d.isCore, false);
      assert.equal(d.parentStationId, stationId);
    }
  }
});

test("all 100 publishable daily items and 46 weekly items across the week are reachable via core drawers or anytime shelf, and id=543 routes to Other Deeds", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);

  // id=543 must be routed to Other Deeds under protective shelf and excluded from Prayer Times
  const item543 = fullDataset.find((x) => x.id === 543);
  assert.ok(item543, "Expected id=543 in dataset");
  assert.equal(rt.isOtherDeedsItem(item543), true, "id=543 must be reachable in Other Deeds tab");
  assert.ok(rt.getCanonicalShelf(item543), "id=543 must land in a canonical Other Deeds shelf");

  const seenIds = new Set();
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(2026, 5, 7 + offset, 12, 0, 0); // Sun..Sat
    const { pt } = rt.getBaseTimes(day);
    const probes = [
      new Date(Math.floor((pt.fajr.getTime() + pt.sunset.getTime()) / 2)),
      new Date(pt.sunset.getTime() + 10 * 60000),
    ];
    for (const probe of probes) {
      const { groupedMafatih, anytimeDeeds } = rt.getGroupedWorshipSchedule(probe);

      for (const deeds of groupedMafatih.values()) {
        for (const d of deeds) {
          assert.notEqual(d.rawItem.id, 543, "id=543 must never appear in any station drawer");
          seenIds.add(d.rawItem.id);
        }
      }
      for (const d of anytimeDeeds) {
        assert.notEqual(d.rawItem.id, 543, "id=543 must never appear in anytime shelf");
        assert.equal(d.time, null, `Anytime deed m-${d.rawItem.id} must have null time`);
        seenIds.add(d.rawItem.id);
      }
    }
  }

  const expectedDailyWeekly = fullDataset.filter(
    (x) =>
      (x.temporal === "يومي / أوقات اليوم" || x.temporal === "أسبوعي / أيام الأسبوع") &&
      x.entry_kind === "practice" &&
      x.content_status === "complete" &&
      x.id !== 543
  );
  const missing = expectedDailyWeekly.filter((x) => !seenIds.has(x.id)).map((x) => x.id);
  assert.deepEqual(missing, [], `Daily/weekly Mafatih items missing from drawers and anytime shelf: ${missing.join(", ")}`);
});

test("worshipCache caches coreStations, groupedMafatih, and anytimeDeeds per date, GPS coords, and toggles", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const t1 = new Date(2026, 5, 12, 12, 30, 0);
  const t2 = new Date(2026, 5, 12, 12, 30, 10);

  const first = rt.getGroupedWorshipSchedule(t1);
  const second = rt.getGroupedWorshipSchedule(t2);
  assert.strictEqual(first.coreStations, second.coreStations);
  assert.strictEqual(first.groupedMafatih, second.groupedMafatih);
  assert.strictEqual(first.anytimeDeeds, second.anytimeDeeds);

  rt.state.showAsrFadila = false;
  const afterToggle = rt.getGroupedWorshipSchedule(t1);
  assert.notStrictEqual(first.coreStations, afterToggle.coreStations);

  rt.state.coords = { lat: 33.3152, lng: 44.3661 };
  const afterCoords = rt.getGroupedWorshipSchedule(t1);
  assert.notStrictEqual(afterToggle.coreStations, afterCoords.coreStations);
});

test("partitionStations sorts activeNow newest first across overlapping windows while keeping upcoming and endedFixed ascending", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const day = new Date(2026, 5, 12, 12, 0, 0);
  const { coreStations } = rt.getGroupedWorshipSchedule(day);

  // Sample every station start time (plus 1 minute) to hit all overlapping daily windows
  let overlapWindowsChecked = 0;
  for (const st of coreStations) {
    if (!st.time) continue;
    const probe = new Date(st.time.getTime() + 60 * 1000);
    const { activeNow, upcoming, endedFixed } = rt.partitionStations(probe, coreStations);

    if (activeNow.length >= 2) {
      overlapWindowsChecked++;
      for (let i = 1; i < activeNow.length; i++) {
        assert.ok(
          activeNow[i - 1].time.getTime() >= activeNow[i].time.getTime(),
          `activeNow must be newest-first at ${probe.toISOString()}: ${activeNow[i - 1].id} (${activeNow[i - 1].time.toISOString()}) before ${activeNow[i].id} (${activeNow[i].time.toISOString()})`
        );
      }
      // Verify the newly started station (latest start time) appears first
      const maxStartMs = Math.max(...activeNow.map((s) => s.time.getTime()));
      assert.equal(activeNow[0].time.getTime(), maxStartMs, "Newest active station must be first in activeNow");
    }

    for (let i = 1; i < upcoming.length; i++) {
      assert.ok(
        upcoming[i - 1].time.getTime() <= upcoming[i].time.getTime(),
        `upcoming must remain ascending at ${probe.toISOString()}`
      );
    }
    for (let i = 1; i < endedFixed.length; i++) {
      assert.ok(
        endedFixed[i - 1].time.getTime() <= endedFixed[i].time.getTime(),
        `endedFixed must remain ascending at ${probe.toISOString()}`
      );
    }
  }
  assert.ok(overlapWindowsChecked >= 8, `Expected at least 8 overlapping windows checked, got ${overlapWindowsChecked}`);
});

test("partitionStations preserves canonical base order when active stations share the exact same start time", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  rt.state.showAsrFadila = false;
  rt.state.showIshaOpt = false;
  const day = new Date(2026, 5, 12, 12, 0, 0);
  const { coreStations } = rt.getGroupedWorshipSchedule(day);
  const { pt } = rt.getBaseTimes(day);

  // At Dhuhr when showAsrFadila is false, nafila_dhuhr, dhuhr, and asr share pt.dhuhr
  const dhuhrProbe = new Date(pt.dhuhr.getTime());
  const { activeNow: dhuhrActive } = rt.partitionStations(dhuhrProbe, coreStations);
  const sameDhuhr = dhuhrActive.filter((s) => s.time.getTime() === pt.dhuhr.getTime()).map((s) => s.id);
  const baseSameDhuhr = coreStations.filter((s) => s.time && s.time.getTime() === pt.dhuhr.getTime()).map((s) => s.id);
  assert.ok(sameDhuhr.length >= 2, "Expected at least 2 stations sharing pt.dhuhr when showAsrFadila is false");
  assert.deepEqual(sameDhuhr, baseSameDhuhr, "Equal-timestamp active stations at Dhuhr must keep canonical base order");

  // At Maghrib when showIshaOpt is false, maghrib and isha share pt.maghrib
  const maghribProbe = new Date(pt.maghrib.getTime());
  const { activeNow: maghribActive } = rt.partitionStations(maghribProbe, coreStations);
  const sameMaghrib = maghribActive.filter((s) => s.time.getTime() === pt.maghrib.getTime()).map((s) => s.id);
  const baseSameMaghrib = coreStations.filter((s) => s.time && s.time.getTime() === pt.maghrib.getTime()).map((s) => s.id);
  assert.ok(sameMaghrib.length >= 2, "Expected at least 2 stations sharing pt.maghrib when showIshaOpt is false");
  assert.deepEqual(sameMaghrib, baseSameMaghrib, "Equal-timestamp active stations at Maghrib must keep canonical base order");
});

test("buildWorshipStations sorts groupedMafatih attached deeds newest first and preserves insertion order on ties", () => {
  // 1. Verify full dataset drawers are all sorted descending by start time
  const rtFull = loadCoreTimelineRuntime(fullDataset);
  const day = new Date(2026, 5, 12, 12, 30, 0);
  const { groupedMafatih } = rtFull.getGroupedWorshipSchedule(day);
  let checkedGroups = 0;
  for (const [stationId, deeds] of groupedMafatih.entries()) {
    checkedGroups++;
    for (let i = 1; i < deeds.length; i++) {
      assert.ok(
        deeds[i - 1].time.getTime() >= deeds[i].time.getTime(),
        `groupedMafatih['${stationId}'] must be sorted newest-first`
      );
    }
  }
  assert.ok(checkedGroups > 0, "Expected non-empty groupedMafatih drawers");

  // 2. Verify synthetic out-of-order timed deeds attached to the same station sort descending and preserve tie order
  const syntheticItems = [
    {
      id: 90001,
      title: "عمل أبكر",
      type: "دعاء",
      temporal: "يومي / أوقات اليوم",
      entry_kind: "practice",
      content_status: "complete",
      schedule_mode: "timed",
      schedule_anchor: "dhuhr",
      execution_window: { recurrence: "daily", start_anchor: "dhuhr", end_anchor: "asr", start_offset_mins: 0, end_offset_mins: 0 },
    },
    {
      id: 90002,
      title: "عمل متأخر أول",
      type: "دعاء",
      temporal: "يومي / أوقات اليوم",
      entry_kind: "practice",
      content_status: "complete",
      schedule_mode: "timed",
      schedule_anchor: "dhuhr",
      execution_window: { recurrence: "daily", start_anchor: "dhuhr", end_anchor: "asr", start_offset_mins: 20, end_offset_mins: 0 },
    },
    {
      id: 90003,
      title: "عمل متأخر ثانٍ بنفس الوقت",
      type: "دعاء",
      temporal: "يومي / أوقات اليوم",
      entry_kind: "practice",
      content_status: "complete",
      schedule_mode: "timed",
      schedule_anchor: "dhuhr",
      execution_window: { recurrence: "daily", start_anchor: "dhuhr", end_anchor: "asr", start_offset_mins: 20, end_offset_mins: 0 },
    },
    {
      id: 90004,
      title: "عمل أحدث",
      type: "دعاء",
      temporal: "يومي / أوقات اليوم",
      entry_kind: "practice",
      content_status: "complete",
      schedule_mode: "timed",
      schedule_anchor: "dhuhr",
      execution_window: { recurrence: "daily", start_anchor: "dhuhr", end_anchor: "asr", start_offset_mins: 35, end_offset_mins: 0 },
    },
  ];
  const rtSynth = loadCoreTimelineRuntime(syntheticItems);
  const { groupedMafatih: synthGrouped } = rtSynth.getGroupedWorshipSchedule(day);
  const dhuhrDeeds = synthGrouped.get("dhuhr");
  assert.ok(dhuhrDeeds && dhuhrDeeds.length === 4, "Expected all 4 synthetic deeds attached to dhuhr");
  assert.deepEqual(
    Array.from(dhuhrDeeds, (d) => d.id),
    ["m-90004", "m-90002", "m-90003", "m-90001"],
    "Expected descending start-time order with stable insertion order on equal timestamps"
  );
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v52 or newer and precaches ./src/worship-schedule.js", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 52, `Expected CACHE_NAME >= v52, got v${m[1]}`);
  assert.match(sw, /['"]\.\/src\/worship-schedule\.js['"]/, "sw.js CORE_ASSETS must precache ./src/worship-schedule.js");
});

test("src/worship-schedule.js exports pure Ja'fari scheduler functions matching index.html output with zero divergence", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const auditDate = new Date(2026, 11, 13, 12, 0, 0);
  rt.state.coords = { lat: 32.0259, lng: 44.3462 }; // Najaf
  const { pt, sunnah } = rt.getBaseTimes(auditDate);
  const nextFajr = rt.getBaseTimes(new Date(2026, 11, 14, 12, 0, 0)).pt.fajr;

  for (const cfg of [
    { showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    { showShuruq: true, showAsrFadila: true, showIshaOpt: true },
  ]) {
    rt.state.showShuruq = cfg.showShuruq;
    rt.state.showAsrFadila = cfg.showAsrFadila;
    rt.state.showIshaOpt = cfg.showIshaOpt;

    const directCore = buildCoreWorshipStations({
      pt,
      sunnah,
      nextFajr,
      now: auditDate,
      isAfterSunset: false,
      ...cfg,
    });
    const { coreStations } = rt.getGroupedWorshipSchedule(auditDate);

    assert.equal(directCore.length, coreStations.length);
    for (let i = 0; i < directCore.length; i++) {
      assert.equal(directCore[i].id, coreStations[i].id);
      assert.equal(directCore[i].time.getTime(), coreStations[i].time.getTime());
      assert.equal(directCore[i].endTime.getTime(), coreStations[i].endTime.getTime());
      assert.equal(
        directCore[i].fadilaEnd ? directCore[i].fadilaEnd.getTime() : null,
        coreStations[i].fadilaEnd ? coreStations[i].fadilaEnd.getTime() : null
      );
    }
  }

  assert.equal(resolveParentStationId({ title: "دعاء الشروق" }, "timed", "sunrise", null, false), "morning_deeds");
  assert.equal(resolveParentStationId({ title: "دعاء الشروق" }, "timed", "sunrise", null, true), "shuruq");
  const cls = resolveClassifiedWindow("dhuhr", {
    pt,
    sunnah,
    asrStart: pt.asr,
    ishaStart: pt.isha,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr,
    now: auditDate,
    isAfterSunset: false,
  });
  assert.equal(cls.end.getTime(), pt.sunset.getTime());
  const clsMaghrib = resolveClassifiedWindow("maghrib", {
    pt,
    sunnah,
    asrStart: pt.asr,
    ishaStart: pt.isha,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr,
    now: auditDate,
    isAfterSunset: false,
  });
  assert.equal(clsMaghrib.end.getTime(), sunnah.middleOfTheNight.getTime());
});

test("Ja'fari juristic invariants hold across default and enabled toggle states for Najaf and multi-city audits", () => {
  const cities = [
    { name: "Najaf", lat: 32.0259, lng: 44.3462 },
    { name: "Baghdad", lat: 33.3152, lng: 44.3661 },
    { name: "Qom", lat: 34.6416, lng: 50.8746 },
    { name: "London", lat: 51.5074, lng: -0.1278 },
  ];
  const toggleConfigs = [
    { label: "default", showShuruq: false, showAsrFadila: false, showIshaOpt: false },
    { label: "enabled", showShuruq: true, showAsrFadila: true, showIshaOpt: true },
    { label: "asrOnly", showShuruq: false, showAsrFadila: true, showIshaOpt: false },
    { label: "ishaOnly", showShuruq: false, showAsrFadila: false, showIshaOpt: true },
  ];
  const auditDate = new Date(2026, 11, 13, 12, 0, 0); // 2026-12-13

  for (const city of cities) {
    const rt = loadCoreTimelineRuntime(fullDataset);
    rt.state.coords = { lat: city.lat, lng: city.lng };
    const { pt, sunnah } = rt.getBaseTimes(auditDate);
    const endOfNight = sunnah.middleOfTheNight;

    for (const cfg of toggleConfigs) {
      rt.state.showShuruq = cfg.showShuruq;
      rt.state.showAsrFadila = cfg.showAsrFadila;
      rt.state.showIshaOpt = cfg.showIshaOpt;
      const { coreStations } = rt.getGroupedWorshipSchedule(auditDate);
      const byId = new Map(coreStations.map((s) => [s.id, s]));

      assert.equal(byId.has("duha"), false, `${city.name} (${cfg.label}): duha must not exist`);

      // 1. Subh starts at True Dawn (pt.fajr) and ends at sunrise
      const subh = byId.get("subh");
      assert.equal(subh.time.getTime(), pt.fajr.getTime(), `${city.name} (${cfg.label}): subh must start at pt.fajr`);
      assert.equal(subh.endTime.getTime(), pt.sunrise.getTime(), `${city.name} (${cfg.label}): subh must end at pt.sunrise`);

      // 1b. Non-prayer morning_deeds station spans pt.sunrise..pt.dhuhr with zero Duha references
      const morningDeeds = byId.get("morning_deeds");
      assert.ok(morningDeeds, `${city.name} (${cfg.label}): morning_deeds must exist`);
      assert.equal(morningDeeds.name, "أعمال الصباح والنهار");
      assert.equal(morningDeeds.category, "deed");
      assert.equal(morningDeeds.isCore, true);
      assert.equal(morningDeeds.time.getTime(), pt.sunrise.getTime(), `${city.name} (${cfg.label}): morning_deeds must start at pt.sunrise`);
      assert.equal(morningDeeds.endTime.getTime(), pt.dhuhr.getTime(), `${city.name} (${cfg.label}): morning_deeds must end at pt.dhuhr`);
      assert.equal(
        /ضحى|duha/i.test(JSON.stringify(morningDeeds)),
        false,
        "morning_deeds must contain zero references to Salat al-Duha"
      );

      // 2. Nafila Dhuhr and Nafila Asr must begin at or after Zawal (pt.dhuhr), track fadilaEnd=pt.asr, and remain valid until pt.sunset
      const nafilaDhuhr = byId.get("nafila_dhuhr");
      const nafilaAsr = byId.get("nafila_asr");
      assert.ok(nafilaDhuhr.time.getTime() >= pt.dhuhr.getTime(), `${city.name} (${cfg.label}): nafila_dhuhr must start >= Zawal`);
      assert.equal(nafilaDhuhr.fadilaEnd.getTime(), pt.asr.getTime(), `${city.name} (${cfg.label}): nafila_dhuhr fadilaEnd must equal pt.asr`);
      assert.equal(nafilaDhuhr.endTime.getTime(), pt.sunset.getTime(), `${city.name} (${cfg.label}): nafila_dhuhr endTime must equal pt.sunset`);
      assert.ok(nafilaAsr.time.getTime() >= pt.dhuhr.getTime(), `${city.name} (${cfg.label}): nafila_asr must start >= Zawal`);
      assert.equal(nafilaAsr.fadilaEnd.getTime(), pt.asr.getTime(), `${city.name} (${cfg.label}): nafila_asr fadilaEnd must equal pt.asr`);
      assert.equal(nafilaAsr.endTime.getTime(), pt.sunset.getTime(), `${city.name} (${cfg.label}): nafila_asr endTime must equal pt.sunset`);
      assert.equal(
        JSON.stringify(nafilaDhuhr).includes("قبل الزوال"),
        false,
        "nafila_dhuhr guidance must not contain pre-Zawal instructions"
      );

      // 3. Obligatory Dhuhr and Maghrib keep full Ja'fari validity deadlines (pt.sunset / endOfNight) while tracking optional fadilaEnd
      const dhuhr = byId.get("dhuhr");
      assert.equal(dhuhr.time.getTime(), pt.dhuhr.getTime());
      assert.equal(dhuhr.endTime.getTime(), pt.sunset.getTime(), `${city.name} (${cfg.label}): dhuhr endTime must always equal pt.sunset`);
      if (cfg.showAsrFadila) {
        assert.equal(dhuhr.fadilaEnd.getTime(), pt.asr.getTime(), `${city.name} (${cfg.label}): dhuhr.fadilaEnd must equal pt.asr when showAsrFadila is true`);
      } else {
        assert.equal(dhuhr.fadilaEnd, undefined, `${city.name} (${cfg.label}): dhuhr.fadilaEnd should be omitted when showAsrFadila is false`);
      }
      assert.ok(dhuhr.endTime.getTime() > dhuhr.time.getTime(), `${city.name} (${cfg.label}): dhuhr must not have zero duration`);

      const maghrib = byId.get("maghrib");
      assert.equal(maghrib.time.getTime(), pt.maghrib.getTime());
      assert.equal(maghrib.endTime.getTime(), endOfNight.getTime(), `${city.name} (${cfg.label}): maghrib endTime must always equal endOfNight`);
      if (cfg.showIshaOpt) {
        assert.equal(maghrib.fadilaEnd.getTime(), pt.isha.getTime(), `${city.name} (${cfg.label}): maghrib.fadilaEnd must equal pt.isha when showIshaOpt is true`);
      } else {
        assert.equal(maghrib.fadilaEnd, undefined, `${city.name} (${cfg.label}): maghrib.fadilaEnd should be omitted when showIshaOpt is false`);
      }
      assert.ok(maghrib.endTime.getTime() > maghrib.time.getTime(), `${city.name} (${cfg.label}): maghrib must not have zero duration`);

      // 4. partitionStations activeNow / endedFixed checks (including after Asr fadila & after Isha fadila)
      const oneMinAfterFajr = new Date(pt.fajr.getTime() + 60 * 1000);
      const afterFajr = rt.partitionStations(oneMinAfterFajr, coreStations);
      assert.ok(afterFajr.activeNow.some((s) => s.id === "subh"), `${city.name} (${cfg.label}): subh must be activeNow 1m after pt.fajr`);

      const tenMinBeforeDhuhr = new Date(pt.dhuhr.getTime() - 10 * 60 * 1000);
      const beforeDhuhr = rt.partitionStations(tenMinBeforeDhuhr, coreStations);
      assert.equal(beforeDhuhr.activeNow.some((s) => s.id === "nafila_dhuhr"), false, `${city.name} (${cfg.label}): nafila_dhuhr must not be active 10m before Zawal`);
      assert.equal(beforeDhuhr.activeNow.some((s) => s.id === "nafila_asr"), false, `${city.name} (${cfg.label}): nafila_asr must not be active 10m before Zawal`);
      assert.ok(beforeDhuhr.activeNow.some((s) => s.id === "morning_deeds"), `${city.name} (${cfg.label}): morning_deeds must be activeNow 10m before Zawal`);

      const oneMinAfterDhuhr = new Date(pt.dhuhr.getTime() + 60 * 1000);
      const afterDhuhr = rt.partitionStations(oneMinAfterDhuhr, coreStations);
      assert.ok(afterDhuhr.activeNow.some((s) => s.id === "dhuhr"), `${city.name} (${cfg.label}): dhuhr must be activeNow 1m after pt.dhuhr`);
      assert.equal(afterDhuhr.endedFixed.some((s) => s.id === "dhuhr"), false, `${city.name} (${cfg.label}): dhuhr must not be endedFixed 1m after pt.dhuhr`);

      const fiveMinAfterAsr = new Date(Math.min(pt.asr.getTime() + 5 * 60 * 1000, pt.sunset.getTime() - 60 * 1000));
      const afterAsr = rt.partitionStations(fiveMinAfterAsr, coreStations);
      assert.ok(afterAsr.activeNow.some((s) => s.id === "dhuhr"), `${city.name} (${cfg.label}): dhuhr must stay activeNow after Asr virtue time until sunset`);
      assert.equal(afterAsr.endedFixed.some((s) => s.id === "dhuhr"), false, `${city.name} (${cfg.label}): dhuhr must not transition to endedFixed before pt.sunset`);

      const oneMinAfterMaghrib = new Date(pt.maghrib.getTime() + 60 * 1000);
      const afterMaghrib = rt.partitionStations(oneMinAfterMaghrib, coreStations);
      assert.ok(afterMaghrib.activeNow.some((s) => s.id === "maghrib"), `${city.name} (${cfg.label}): maghrib must be activeNow 1m after pt.maghrib`);
      assert.equal(afterMaghrib.endedFixed.some((s) => s.id === "maghrib"), false, `${city.name} (${cfg.label}): maghrib must not be endedFixed 1m after pt.maghrib`);

      const fiveMinAfterIsha = new Date(Math.min(pt.isha.getTime() + 5 * 60 * 1000, endOfNight.getTime() - 60 * 1000));
      const afterIsha = rt.partitionStations(fiveMinAfterIsha, coreStations);
      assert.ok(afterIsha.activeNow.some((s) => s.id === "maghrib"), `${city.name} (${cfg.label}): maghrib must stay activeNow after Isha virtue time until endOfNight`);
      assert.equal(afterIsha.endedFixed.some((s) => s.id === "maghrib"), false, `${city.name} (${cfg.label}): maghrib must not transition to endedFixed before endOfNight`);

      // 5. resolveClassifiedWindow returns full validity windows for dhuhr & maghrib under default and enabled toggles
      const ctx = {
        pt,
        sunnah,
        asrStart: cfg.showAsrFadila ? pt.asr : pt.dhuhr,
        ishaStart: cfg.showIshaOpt ? pt.isha : pt.maghrib,
        endOfNight,
        nextFajr: new Date(pt.fajr.getTime() + 24 * 3600 * 1000),
        now: auditDate,
        isAfterSunset: false,
      };
      const clsDhuhr = rt.resolveClassifiedWindow("dhuhr", ctx);
      const clsMaghrib = rt.resolveClassifiedWindow("maghrib", ctx);
      assert.equal(clsDhuhr.end.getTime(), pt.sunset.getTime());
      assert.ok(clsDhuhr.end.getTime() > clsDhuhr.start.getTime());
      assert.equal(clsMaghrib.end.getTime(), endOfNight.getTime());
      assert.ok(clsMaghrib.end.getTime() > clsMaghrib.start.getTime());
    }
  }
});

test("resolveParentStationId routes sunrise and day_hour 1-4 deeds to morning_deeds/shuruq with zero orphaned items under default toggles", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);

  assert.equal(rt.resolveParentStationId({ title: "دعاء الشروق" }, "timed", "sunrise", null, false), "morning_deeds");
  assert.equal(rt.resolveParentStationId({ title: "دعاء الشروق" }, "timed", "sunrise", null, true), "shuruq");

  for (let hr = 1; hr <= 4; hr++) {
    const item = { title: `عمل الساعة ${hr}`, execution_window: { day_hour: hr } };
    assert.equal(rt.resolveParentStationId(item, "timed", "day_hour", null, false), "morning_deeds");
    assert.equal(rt.resolveParentStationId(item, "timed", "day_hour", null, true), "morning_deeds");
  }

  // Verify items 9, 304 (Friday, showShuruq=false), and 449-452 attach to morning_deeds and stay inside pt.sunrise..pt.dhuhr
  rt.state.showShuruq = false;
  rt.state.showAsrFadila = false;
  rt.state.showIshaOpt = false;
  const fridayMorning = new Date(2026, 5, 12, 9, 0, 0); // Friday 09:00
  const { pt: friPt } = rt.getBaseTimes(fridayMorning);
  const friSched = rt.getGroupedWorshipSchedule(fridayMorning);
  const morningDeedsList = friSched.groupedMafatih.get("morning_deeds") || [];
  const morningById = new Map(morningDeedsList.map((d) => [d.rawItem.id, d]));
  for (const id of [9, 304, 449, 450, 451, 452]) {
    const entry = morningById.get(id);
    assert.ok(entry, `Item ${id} must attach to morning_deeds when showShuruq is false`);
    assert.ok(entry.time.getTime() >= friPt.sunrise.getTime(), `Item ${id} must start at or after pt.sunrise`);
    assert.ok(entry.endTime.getTime() <= friPt.dhuhr.getTime(), `Item ${id} must end at or before pt.dhuhr`);
  }

  // Verify full 7-day reachability under default toggles (showShuruq: false, showAsrFadila: false, showIshaOpt: false)
  rt.state.showShuruq = false;
  rt.state.showAsrFadila = false;
  rt.state.showIshaOpt = false;
  const seenIds = new Set();
  for (let offset = 0; offset < 7; offset++) {
    const day = new Date(2026, 5, 7 + offset, 12, 0, 0);
    const { pt } = rt.getBaseTimes(day);
    const probes = [
      new Date(Math.floor((pt.fajr.getTime() + pt.sunset.getTime()) / 2)),
      new Date(pt.sunset.getTime() + 10 * 60000),
    ];
    for (const probe of probes) {
      const { coreStations, groupedMafatih, anytimeDeeds } = rt.getGroupedWorshipSchedule(probe);
      const coreIds = new Set(coreStations.map((s) => s.id));
      assert.equal(coreIds.has("duha"), false);
      for (const [stationId, deeds] of groupedMafatih.entries()) {
        assert.ok(coreIds.has(stationId), `Drawer '${stationId}' must map to an active core station`);
        for (const d of deeds) seenIds.add(d.rawItem.id);
      }
      for (const d of anytimeDeeds) seenIds.add(d.rawItem.id);
    }
  }
  const expectedDailyWeekly = fullDataset.filter(
    (x) =>
      (x.temporal === "يومي / أوقات اليوم" || x.temporal === "أسبوعي / أيام الأسبوع") &&
      x.entry_kind === "practice" &&
      x.content_status === "complete" &&
      x.id !== 543
  );
  assert.ok(expectedDailyWeekly.length >= 146, `Expected at least 146 publishable daily/weekly items, got ${expectedDailyWeekly.length}`);
  const missing = expectedDailyWeekly.filter((x) => !seenIds.has(x.id)).map((x) => x.id);
  assert.deepEqual(missing, [], `Missing items under default toggles: ${missing.join(", ")}`);
});

test("resolveClassifiedWindow anchors eve matches at pt.sunset and getWorshipCacheKey tracks state.hijri and state.hijriOffset", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const probe = new Date(2026, 5, 11, 21, 0, 0);
  const { pt, sunnah } = rt.getBaseTimes(probe);

  const nextFajr = new Date(pt.fajr.getTime() + 86400000);
  const eveWin = resolveClassifiedWindow("isha", {
    pt,
    eveningSunset: pt.sunset,
    sunnah,
    asrStart: pt.asr,
    ishaStart: pt.isha,
    endOfNight: sunnah.middleOfTheNight,
    nextFajr,
    now: probe,
    isAfterSunset: true,
  }, true);
  assert.equal(eveWin.start.getTime(), pt.sunset.getTime(), "resolveClassifiedWindow eve match must start at pt.sunset");
  assert.equal(eveWin.end.getTime(), nextFajr.getTime());

  rt.state.hijri = { year: 1448, month: 9, day: 20 };
  rt.state.hijriOffset = 0;
  const k1 = rt.getWorshipCacheKey(probe);
  rt.state.hijriOffset = 1;
  const k2 = rt.getWorshipCacheKey(probe);
  rt.state.hijri = { year: 1448, month: 9, day: 21 };
  const k3 = rt.getWorshipCacheKey(probe);
  assert.notEqual(k1, k2, "getWorshipCacheKey must change when hijriOffset changes");
  assert.notEqual(k2, k3, "getWorshipCacheKey must change when state.hijri changes");
});

test("buildWorshipStations surfaces annual and monthly occasions for 1 Ramadan, 21 Ramadan, and 27 Rajab in stations and anytime shelf", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const midday = new Date(2026, 5, 12, 12, 30, 0);
  const afterSunset = new Date(2026, 5, 12, 21, 0, 0);
  const { pt: evePt } = rt.getBaseTimes(afterSunset);

  // After sunset on 30 Sha'ban -> rolls over to Laylat 1 Ramadan (monthly IDs 207, 208, 209 + annual 1 Ramadan IDs 149, 153)
  rt.state.hijri = { year: 1448, month: 8, day: 30 };
  const ram1 = rt.getGroupedWorshipSchedule(afterSunset);
  const ram1Ids = new Set(ram1.stations.filter((s) => s.rawItem).map((s) => s.rawItem.id));
  assert.equal(ram1Ids.has(149), true, "1 Ramadan after sunset must include Laylat 1 Ramadan (id 149)");
  assert.equal(ram1Ids.has(153), true, "1 Ramadan must include Day 1 Ramadan (id 153)");
  assert.equal(ram1Ids.has(208), true, "1 Ramadan after sunset must include monthly first-night prayer (id 208)");
  const s149 = ram1.stations.find((s) => s.id === "m-149");
  assert.equal(s149.time.getTime(), evePt.sunset.getTime(), "id 149 must start at evening sunset");

  // After sunset on 20 Ramadan -> rolls over to Laylat 21 Ramadan (Laylat al-Qadr id 161, 159)
  rt.state.hijri = { year: 1448, month: 9, day: 20 };
  const ram21 = rt.getGroupedWorshipSchedule(afterSunset);
  const ram21Ids = new Set(ram21.stations.filter((s) => s.rawItem).map((s) => s.rawItem.id));
  assert.equal(ram21Ids.has(161), true, "21 Ramadan after sunset must include id 161");
  assert.equal(ram21Ids.has(159), true, "21 Ramadan after sunset must include Layali al-Qadr id 159");

  // 27 Rajab midday (daytime Mab'ath id 116 in anytime shelf, 238 present)
  rt.state.hijri = { year: 1448, month: 7, day: 27 };
  const rajab27 = rt.getGroupedWorshipSchedule(midday);
  const rajab27Ids = new Set(rajab27.stations.filter((s) => s.rawItem).map((s) => s.rawItem.id));
  assert.equal(rajab27Ids.has(116), true, "27 Rajab must surface daytime Mab'ath (id 116)");
  assert.equal(rajab27Ids.has(238), true, "27 Rajab must surface Mab'ath Ziyarah (id 238)");
  assert.ok(rajab27.anytimeDeeds.some((d) => d.rawItem.id === 116), "Untimed annual deed id 116 must land in anytime shelf");
});
