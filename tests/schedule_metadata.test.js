import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };
import indexDataset from "../data/mafatih_index.json" with { type: "json" };
import WorshipSchedule, { partitionStations } from "../src/worship-schedule.js";
import PrayerTiming from "../src/prayer-timing.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

const VALID_MODES = new Set(["timed", "anytime", "excluded"]);
const VALID_ANCHORS = new Set([
  "fajr",
  "sunrise",
  "dhuhr",
  "asr",
  "sunset",
  "maghrib",
  "isha",
  "layl",
  "sahar",
  "day_hour",
]);

function loadSchedulerFromIndexHtml(items) {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  assert.ok(baseStart !== -1 && baseEnd > baseStart, "Could not locate scheduler functions in index.html");

  const sandbox = {
    window: {},
    self: {},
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
    ${adhanSrc}
    const adhan = globalThis.adhan || window.adhan || self.adhan;
    ${html.slice(baseStart, baseEnd)}
    moduleExports = {
      getBaseTimes,
      getCachedBaseTimes,
      getPrayerPeriodBucket,
      buildWorshipStations,
      invalidateWorshipCache,
      getWorshipCacheKey,
      state,
    };
  `;
  vm.runInNewContext(code, sandbox);
  return {
    ...sandbox.moduleExports,
    partitionStations,
  };
}

test("all 110 daily and 47 weekly items in mafatih_full.json and mafatih_index.json have explicit schedule metadata", () => {
  const daily = fullDataset.filter((x) => x.temporal === "يومي / أوقات اليوم");
  const weekly = fullDataset.filter((x) => x.temporal === "أسبوعي / أيام الأسبوع");
  assert.equal(daily.length, 110, "Expected 110 daily items");
  assert.equal(weekly.length, 47, "Expected 47 weekly items");

  const indexById = new Map(indexDataset.map((x) => [x.id, x]));

  for (const item of [...daily, ...weekly]) {
    assert.ok(
      VALID_MODES.has(item.schedule_mode),
      `id=${item.id} has invalid schedule_mode: ${item.schedule_mode}`
    );
    assert.equal(
      typeof item.hero_eligible,
      "boolean",
      `id=${item.id} must define boolean hero_eligible`
    );
    if (item.schedule_mode === "timed") {
      assert.ok(
        VALID_ANCHORS.has(item.schedule_anchor),
        `Timed id=${item.id} has invalid schedule_anchor: ${item.schedule_anchor}`
      );
    } else {
      assert.equal(item.schedule_anchor, null, `Non-timed id=${item.id} must have null schedule_anchor`);
      assert.equal(item.hero_eligible, false, `Non-timed id=${item.id} must have hero_eligible=false`);
    }

    const idxItem = indexById.get(item.id);
    assert.ok(idxItem, `id=${item.id} missing from mafatih_index.json`);
    assert.equal(idxItem.schedule_mode, item.schedule_mode, `id=${item.id} schedule_mode out of sync in index`);
    assert.equal(idxItem.schedule_anchor, item.schedule_anchor, `id=${item.id} schedule_anchor out of sync in index`);
    assert.equal(idxItem.hero_eligible, item.hero_eligible, `id=${item.id} hero_eligible out of sync in index`);
  }
});

test("id=543 is excluded and ids 550, 306, 364, 37 are anchored to their exact worship windows", () => {
  const byId = new Map(fullDataset.map((x) => [x.id, x]));

  assert.equal(byId.get(543).schedule_mode, "excluded");
  assert.equal(byId.get(543).schedule_anchor, null);
  assert.equal(byId.get(543).hero_eligible, false);

  assert.equal(byId.get(550).schedule_mode, "timed");
  assert.equal(byId.get(550).schedule_anchor, "sunset");
  assert.equal(byId.get(550).hero_eligible, true);

  assert.equal(byId.get(306).schedule_mode, "timed");
  assert.equal(byId.get(306).schedule_anchor, "fajr");
  assert.equal(byId.get(306).hero_eligible, true);

  assert.equal(byId.get(364).schedule_mode, "timed");
  assert.equal(byId.get(364).schedule_anchor, "layl");
  assert.equal(byId.get(364).hero_eligible, true);

  assert.equal(byId.get(37).schedule_mode, "timed");
  assert.equal(byId.get(37).schedule_anchor, "asr");
  assert.equal(byId.get(37).hero_eligible, true);

  const sched = loadSchedulerFromIndexHtml(fullDataset);
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0); // Friday
  const { pt, sunnah } = sched.getBaseTimes(fridayNoon);
  const stations = sched.buildWorshipStations(fridayNoon);
  const stationById = new Map(stations.map((s) => [s.id, s]));

  // id=543 must never appear in stations
  assert.equal(stationById.has("m-543"), false, "Excluded talisman id=543 must not be scheduled");

  // id=550 (دعاء عند دخول المساء): evening/sunset window
  const s550 = stationById.get("m-550");
  assert.ok(s550 && !s550.untimed, "Expected timed station m-550");
  assert.ok(s550.time <= pt.sunset && s550.endTime >= pt.sunset, "m-550 must span sunset/evening");

  // id=306 (دعاء عهد): morning window (Fajr..Sunrise)
  const s306 = stationById.get("m-306");
  assert.ok(s306 && !s306.untimed, "Expected timed station m-306");
  assert.ok(s306.time >= pt.fajr && s306.time < pt.sunrise && s306.endTime.getTime() === pt.sunrise.getTime());

  // id=364 (دعاء صلاة وتر): night window
  const s364 = stationById.get("m-364");
  assert.ok(s364 && !s364.untimed, "Expected timed station m-364");
  assert.equal(s364.time.getTime(), sunnah.middleOfTheNight.getTime());

  // id=37 (أعمال عصر الجمعة): Friday afternoon window
  const s37 = stationById.get("m-37");
  assert.ok(s37 && !s37.untimed, "Expected timed station m-37 on Friday");
  assert.ok(s37.time >= pt.asr && s37.time < pt.sunset && s37.endTime.getTime() === pt.sunset.getTime());
});

test("untimed daily/weekly records and future records without schedule_mode route to anytime section with no timestamp", () => {
  const synthetic = {
    id: 9999,
    title: "دعاء مستقبلي بدون schedule_mode",
    type: "دعاء",
    temporal: "يومي / أوقات اليوم",
    entry_kind: "practice",
    content_status: "complete",
    execution_window: {
      recurrence: "daily",
      start_anchor: "sunrise",
      end_anchor: "sunset",
      label_ar: "يومي • في أي وقت",
    },
  };
  const sched = loadSchedulerFromIndexHtml([...fullDataset, synthetic]);
  const fridayNoon = new Date(2026, 5, 12, 12, 30, 0);
  const stations = sched.buildWorshipStations(fridayNoon);
  const { activeNow, upcoming, endedFixed, anytime } = sched.partitionStations(fridayNoon, stations);

  const anytimeIds = new Set(anytime.map((s) => s.id));
  assert.ok(anytimeIds.has("m-462"), "Anytime daily deed id=462 must route to anytime partition");
  assert.ok(anytimeIds.has("m-15"), "Anytime Friday deed id=15 must route to anytime partition");
  assert.ok(anytimeIds.has("m-9999"), "Future record without schedule_mode must safely route to anytime partition");

  for (const st of anytime) {
    assert.equal(st.time, null, `Untimed station ${st.id} must have null time`);
    assert.equal(st.heroEligible, false, `Untimed station ${st.id} must not be hero-eligible`);
  }

  // Ensure no timed partition contains any untimed station
  for (const st of [...activeNow, ...upcoming, ...endedFixed]) {
    assert.ok(st.time instanceof Date, `Timed station ${st.id} must have a Date time`);
    assert.notEqual(st.id, "m-9999");
    assert.notEqual(st.id, "m-462");
  }
});

test("buildWorshipStations caches results by date, coords, and toggles until invalidated", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);
  const probe = new Date(2026, 5, 12, 12, 30, 0);

  const first = sched.buildWorshipStations(probe);
  const second = sched.buildWorshipStations(new Date(2026, 5, 12, 12, 30, 5));
  assert.strictEqual(first, second, "Expected identical cached stations array during steady state");

  sched.state.showShuruq = false;
  const afterToggle = sched.buildWorshipStations(probe);
  assert.notStrictEqual(first, afterToggle, "Expected toggle change to invalidate cache");

  sched.state.coords = { lat: 33.3152, lng: 44.3661 };
  const afterGps = sched.buildWorshipStations(probe);
  assert.notStrictEqual(afterToggle, afterGps, "Expected GPS coordinate change to invalidate cache");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v27 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 27, `Expected CACHE_NAME >= v27, got v${m[1]}`);
});

test("getPrayerPeriodBucket and getWorshipCacheKey distinguish pre-midnight and post-midnight states when now < pt.fajr", () => {
  const sched = loadSchedulerFromIndexHtml(fullDataset);
  const probeDate = new Date(2026, 5, 21, 12, 0, 0);
  const baseTimes = sched.getBaseTimes(probeDate);
  const ongoingMidnight = new Date(baseTimes.pt.fajr.getTime() - 90 * 60000);
  const ongoingSunnah = {
    middleOfTheNight: ongoingMidnight,
    lastThirdOfTheNight: new Date(baseTimes.pt.fajr.getTime() - 60 * 60000),
  };

  const beforeOngoingMid = new Date(ongoingMidnight.getTime() - 1000);
  const afterOngoingMid = new Date(ongoingMidnight.getTime() + 1000);

  assert.ok(beforeOngoingMid < baseTimes.pt.fajr && afterOngoingMid < baseTimes.pt.fajr);
  const bucketBefore = sched.getPrayerPeriodBucket(beforeOngoingMid, baseTimes, ongoingSunnah);
  const bucketAfter = sched.getPrayerPeriodBucket(afterOngoingMid, baseTimes, ongoingSunnah);
  assert.notEqual(
    bucketBefore,
    bucketAfter,
    "getPrayerPeriodBucket must distinguish pre-midnight and post-midnight when now < pt.fajr"
  );
  assert.equal(bucketBefore, -1);
  assert.equal(bucketAfter, 0);

  // Also test real astronomical post-00:00 legal midnight via getWorshipCacheKey (15W -> solar midnight ~01:00 UTC)
  sched.state.coords = { lat: 35.6892, lng: -15.0 };
  sched.invalidateWorshipCache();
  const realPreFajr = new Date(Date.UTC(2026, 5, 21, 0, 5, 0));
  const cached = sched.getCachedBaseTimes(realPreFajr);
  assert.ok(cached.isPreFajr && cached.ongoingSunnah, "Expected pre-Fajr ongoingSunnah for 35.6892N 15W at 00:05 UTC");
  const midMs = cached.ongoingSunnah.middleOfTheNight.getTime();
  const justBefore = new Date(midMs - 1000);
  const justAfter = new Date(midMs + 1000);
  assert.ok(justAfter < cached.baseTimes.pt.fajr, "Expected ongoing midnight to fall before today's Fajr");
  const keyBefore = sched.getWorshipCacheKey(justBefore);
  const keyAfter = sched.getWorshipCacheKey(justAfter);
  assert.notEqual(keyBefore, keyAfter, "getWorshipCacheKey must invalidate when crossing ongoing legal midnight after 00:00");
});
