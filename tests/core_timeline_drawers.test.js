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

test("sw.js bumps CACHE_NAME to mafatih-m3-v28 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 28, `Expected CACHE_NAME >= v28, got v${m[1]}`);
});
