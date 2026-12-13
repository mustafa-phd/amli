import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const INDEX_HTML_PATH = path.join(ROOT, "index.html");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadCoreTimelineRuntime(items) {
  const html = fs.readFileSync(INDEX_HTML_PATH, "utf8");
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const partStart = html.indexOf("function partitionStations(");
  const partEnd = html.indexOf("function reconcileChildOrder(");
  assert.ok(partStart !== -1 && partEnd > partStart, "Could not locate partitionStations in index.html");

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
    ${html.slice(partStart, partEnd)}
    moduleExports = {
      getBaseTimes,
      buildWorshipStations,
      getGroupedWorshipSchedule,
      resolveParentStationId,
      isOtherDeedsItem,
      getCanonicalShelf,
      invalidateWorshipCache,
      worshipCache,
      partitionStations,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return sandbox.moduleExports;
}

test("getGroupedWorshipSchedule separates curated core stations from Mafatih drawers and anytime shelf", () => {
  const rt = loadCoreTimelineRuntime(fullDataset);
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0); // Friday

  rt.state.showShuruq = true;
  const withShuruq = rt.getGroupedWorshipSchedule(fridayNoon);
  assert.equal(withShuruq.coreStations.length, 18, "Expected 18 curated core stations when showShuruq is on");
  assert.ok(withShuruq.coreStations.every((s) => s.isCore === true && !s.rawItem));

  rt.state.showShuruq = false;
  const withoutShuruq = rt.getGroupedWorshipSchedule(fridayNoon);
  assert.equal(withoutShuruq.coreStations.length, 17, "Expected 17 curated core stations when showShuruq is off");
  assert.equal(
    withoutShuruq.coreStations.some((s) => s.id === "shuruq"),
    false,
    "shuruq must be omitted when showShuruq is false"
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
    const { groupedMafatih, anytimeDeeds } = rt.getGroupedWorshipSchedule(day);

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

  // At Dhuhr when showAsrFadila is false, dhuhr (endTime === pt.dhuhr) and asr share pt.dhuhr
  const dhuhrProbe = new Date(pt.dhuhr.getTime());
  const { activeNow: dhuhrActive } = rt.partitionStations(dhuhrProbe, coreStations);
  const sameDhuhr = dhuhrActive.filter((s) => s.time.getTime() === pt.dhuhr.getTime()).map((s) => s.id);
  const baseSameDhuhr = coreStations.filter((s) => s.time && s.time.getTime() === pt.dhuhr.getTime()).map((s) => s.id);
  assert.ok(sameDhuhr.length >= 2, "Expected at least 2 stations sharing pt.dhuhr when showAsrFadila is false");
  assert.deepEqual(sameDhuhr, baseSameDhuhr, "Equal-timestamp active stations at Dhuhr must keep canonical base order");

  // At Maghrib when showIshaOpt is false, maghrib (endTime === pt.maghrib) and isha share pt.maghrib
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

test("sw.js bumps CACHE_NAME to mafatih-m3-v40 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 40, `Expected CACHE_NAME >= v40, got v${m[1]}`);
});
