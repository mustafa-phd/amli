import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import AstroEngine from "../src/astro-engine.js";
import WorshipSchedule from "../src/worship-schedule.js";
import { loadAppSources } from "./helpers/app_sources.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

/**
 * Independent Meeus Ch. 15 / Ch. 25 reference solver for golden-vector verification.
 * Uses Greenwich Apparent Sidereal Time (theta0) + apparent RA/Dec interpolation.
 */
function meeusReferenceEventUtcMs(lat, lng, year, month, day, altDeg, isMorning) {
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  function solarAt(jd) {
    const T = (jd - 2451545.0) / 36525.0;
    const L0 = ((280.4664567 + 36000.76982779 * T + 0.0003032028 * T * T) % 360 + 360) % 360;
    const M = ((357.5291092 + 35999.0502909 * T - 0.0001536 * T * T) % 360 + 360) % 360;
    const Mr = M * D2R;
    const C =
      (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mr) +
      (0.019993 - 0.000101 * T) * Math.sin(2 * Mr) +
      0.000289 * Math.sin(3 * Mr);
    const omega = (125.04452 - 1934.136261 * T) * D2R;
    const lambda = (L0 + C - 0.00569 - 0.00478 * Math.sin(omega)) * D2R;
    const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    const eps = (eps0 + 0.00256 * Math.cos(omega)) * D2R;
    const ra = ((Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) * R2D) % 360 + 360) % 360;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda)) * R2D;
    // Greenwich apparent sidereal time (Meeus Eq. 12.4)
    const gmst = ((280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - T * T * T / 38710000) % 360 + 360) % 360;
    const dPsi = -0.00478 * Math.sin(omega);
    const gast = ((gmst + dPsi * Math.cos(eps)) % 360 + 360) % 360;
    return { ra, dec, gast };
  }
  const jd0 = AstroEngine.julianDay(year, month, day, 0);
  // Solve iteratively for exact UTC fraction of day when altitude == altDeg (or HA == 0 if altDeg === null)
  let t = 12 - lng / 15;
  for (let i = 0; i < 6; i++) {
    const s = solarAt(jd0 + t / 24);
    let haDeg = s.gast + lng - s.ra;
    haDeg = ((haDeg + 180) % 360 + 360) % 360 - 180;
    if (altDeg === null) {
      t -= haDeg / 15;
    } else {
      const cosH = (Math.sin(altDeg * D2R) - Math.sin(lat * D2R) * Math.sin(s.dec * D2R)) / (Math.cos(lat * D2R) * Math.cos(s.dec * D2R));
      if (cosH < -1 || cosH > 1) return NaN;
      const targetHa = (isMorning ? -1 : 1) * Math.acos(cosH) * R2D;
      const deltaHa = ((haDeg - targetHa + 180) % 360 + 360) % 360 - 180;
      t -= deltaHa / 15;
    }
  }
  return Date.UTC(year, month - 1, day) + t * 3600000;
}

test("src/astro-engine.js bundle size stays <= 16 KB and zero legacy adhan.umd.min.js exists", () => {
  const enginePath = path.join(ROOT, "src", "astro-engine.js");
  const stat = fs.statSync(enginePath);
  assert.ok(stat.size <= 16384, `Expected src/astro-engine.js <= 16384 bytes, got ${stat.size}`);
  assert.equal(fs.existsSync(path.join(ROOT, "adhan.umd.min.js")), false, "Legacy adhan.umd.min.js must be deleted");
});

test("golden-vector tests match independent Meeus GAST reference within 1.0 second across low, mid, and high latitudes", () => {
  const cities = [
    { name: "Mecca", lat: 21.4225, lng: 39.8262 },
    { name: "Najaf", lat: 32.0259, lng: 44.3462 },
    { name: "Baghdad", lat: 33.3152, lng: 44.3661 },
    { name: "Qom", lat: 34.6416, lng: 50.8746 },
    { name: "New York", lat: 40.7128, lng: -74.006 },
    { name: "London", lat: 51.5074, lng: -0.1278 },
    { name: "Stockholm", lat: 59.3293, lng: 18.0686 },
    { name: "Sydney", lat: -33.8688, lng: 151.2093 },
    { name: "Jakarta", lat: -6.2088, lng: 106.8456 }
  ];
  const dates = [
    [2026, 3, 20],
    [2026, 6, 21],
    [2026, 9, 22],
    [2026, 12, 21]
  ];

  for (const c of cities) {
    for (const [y, m, d] of dates) {
      const probe = new Date(y, m - 1, d, 12, 0, 0);
      const { pt, sunnah, nextFajr } = AstroEngine.computeDaySchedule(c, probe, {
        method: "Jafari",
        highLatitudeRule: "recommended"
      });

      const refDhuhr = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, null, false);
      const refSunrise = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, -50 / 60, true);
      const refSunset = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, -50 / 60, false);

      assert.ok(Math.abs(pt.dhuhr.getTime() - refDhuhr) < 1000, `${c.name} ${y}-${m}-${d} Dhuhr diff >= 1s`);
      assert.ok(Math.abs(pt.sunrise.getTime() - refSunrise) < 1000, `${c.name} ${y}-${m}-${d} Sunrise diff >= 1s`);
      assert.ok(Math.abs(pt.sunset.getTime() - refSunset) < 1000, `${c.name} ${y}-${m}-${d} Sunset diff >= 1s`);

      // When astronomical twilight exists and is not clamped by high-latitude rule, verify < 1s
      if (Math.abs(c.lat) < 48) {
        const refFajr = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, -16, true);
        const refMaghrib = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, -4.5, false);
        const refIsha = meeusReferenceEventUtcMs(c.lat, c.lng, y, m, d, -14, false);
        assert.ok(Math.abs(pt.fajr.getTime() - refFajr) < 1000, `${c.name} ${y}-${m}-${d} Fajr diff >= 1s`);
        assert.ok(Math.abs(pt.maghrib.getTime() - refMaghrib) < 1000, `${c.name} ${y}-${m}-${d} Maghrib diff >= 1s`);
        assert.ok(Math.abs(pt.isha.getTime() - refIsha) < 1000, `${c.name} ${y}-${m}-${d} Isha diff >= 1s`);
      }

      // Jafari legal midnight must be exact midpoint between sunset and next Fajr (unrounded)
      const expectedMid = pt.sunset.getTime() + (nextFajr.getTime() - pt.sunset.getTime()) / 2;
      const expectedLastThird = nextFajr.getTime() - (nextFajr.getTime() - pt.sunset.getTime()) / 3;
      assert.equal(sunnah.middleOfTheNight.getTime(), Math.trunc(expectedMid), `${c.name} ${y}-${m}-${d} Jafari midnight mismatch`);
      assert.equal(sunnah.lastThirdOfTheNight.getTime(), Math.trunc(expectedLastThird), `${c.name} ${y}-${m}-${d} lastThird mismatch`);
    }
  }
});

test("numerical stability holds across polar circles, leap years, and DST transitions with zero NaN timestamps", () => {
  const extremeCases = [
    { name: "Tromso summer solstice (midnight sun)", lat: 69.6492, lng: 18.9553, date: new Date(2026, 5, 21, 12, 0, 0) },
    { name: "Tromso winter solstice (polar night)", lat: 69.6492, lng: 18.9553, date: new Date(2026, 11, 21, 12, 0, 0) },
    { name: "Utqiagvik summer solstice", lat: 71.2906, lng: -156.7886, date: new Date(2026, 5, 21, 12, 0, 0) },
    { name: "Leap day 2024-02-29", lat: 32.0259, lng: 44.3462, date: new Date(2024, 1, 29, 12, 0, 0) },
    { name: "Leap day 2028-02-29", lat: 51.5074, lng: -0.1278, date: new Date(2028, 1, 29, 12, 0, 0) },
    { name: "London spring DST 2026-03-29", lat: 51.5074, lng: -0.1278, date: new Date(2026, 2, 29, 12, 0, 0) },
    { name: "London fall DST 2026-10-25", lat: 51.5074, lng: -0.1278, date: new Date(2026, 9, 25, 12, 0, 0) },
    { name: "New York spring DST 2026-03-08", lat: 40.7128, lng: -74.006, date: new Date(2026, 2, 8, 12, 0, 0) },
    { name: "New York fall DST 2026-11-01", lat: 40.7128, lng: -74.006, date: new Date(2026, 10, 1, 12, 0, 0) }
  ];

  for (const tc of extremeCases) {
    const { pt, sunnah, ongoingNight } = AstroEngine.computeDaySchedule({ lat: tc.lat, lng: tc.lng }, tc.date, {
      method: "Jafari",
      highLatitudeRule: "recommended"
    });
    for (const key of ["fajr", "sunrise", "dhuhr", "asr", "sunset", "maghrib", "isha"]) {
      assert.ok(pt[key] instanceof Date && !Number.isNaN(pt[key].getTime()), `${tc.name}: ${key} is NaN`);
    }
    assert.ok(pt.fajr < pt.sunrise && pt.sunrise < pt.dhuhr && pt.dhuhr < pt.asr && pt.asr < pt.sunset && pt.sunset <= pt.maghrib && pt.maghrib <= pt.isha, `${tc.name}: prayer order broken`);
    assert.ok(!Number.isNaN(sunnah.middleOfTheNight.getTime()), `${tc.name}: sunnah.middleOfTheNight is NaN`);
    assert.ok(!Number.isNaN(ongoingNight.middleOfTheNight.getTime()), `${tc.name}: ongoingNight.middleOfTheNight is NaN`);
  }
});

test("post-00:00 worship station scheduling uses exact ongoingNight (yesterday-sunset to today-Fajr) with zero -180/-60 fallbacks", () => {
  const html = loadAppSources().combined;
  const baseStart = html.indexOf("function addMins(");
  const baseEnd = html.indexOf("/* Persistent Hero Clock");
  const sandbox = {
    window: {},
    self: {},
    AstroEngine,
    WorshipSchedule,
    Date, Math, Array, Number, String, Boolean, Object, Set, Map,
    DOW_NAMES: ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
    state: {
      coords: { lat: 31.8359, lng: 47.1448 },
      showShuruq: true,
      showAsrFadila: true,
      showIshaOpt: true,
      data: [],
    },
    moduleExports: null,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(`
    ${html.slice(baseStart, baseEnd)}
    moduleExports = { getBaseTimes, buildWorshipStations, resolveAnchorTime, getPrayerPeriodBucket };
  `, sandbox);
  const mod = sandbox.moduleExports;

  // Winter post-midnight (e.g. 2026-12-21 01:00 local in Amarah): night is ~12.5h, so midnight is ~23:15 prev day (NOT fajr - 180m!)
  const probePreFajr = new Date(2026, 11, 21, 1, 0, 0);
  const base = mod.getBaseTimes(probePreFajr);
  assert.ok(probePreFajr < base.pt.fajr, "Probe must be before today's Fajr");

  const expectedMidMs = base.prevSunset.getTime() + (base.pt.fajr.getTime() - base.prevSunset.getTime()) / 2;
  const expectedLastThirdMs = base.pt.fajr.getTime() - (base.pt.fajr.getTime() - base.prevSunset.getTime()) / 3;
  assert.equal(base.ongoingNight.middleOfTheNight.getTime(), Math.trunc(expectedMidMs));
  assert.equal(base.ongoingNight.lastThirdOfTheNight.getTime(), Math.trunc(expectedLastThirdMs));

  const stations = mod.buildWorshipStations(probePreFajr);
  const layl = stations.find(s => s.id === "layl");
  assert.equal(layl.time.getTime(), base.ongoingNight.middleOfTheNight.getTime(), "Salat al-Layl after 00:00 must start at exact ongoingNight.middleOfTheNight");
  assert.equal(layl.endTime.getTime(), base.pt.fajr.getTime(), "Salat al-Layl after 00:00 must end at today's Fajr");

  // Verify resolveAnchorTime uses ongoingNight for midnight (lateNightMode) and last_third
  const ctx = {
    pt: base.pt,
    sunnah: base.sunnah,
    ongoingNight: base.ongoingNight,
    asrStart: base.pt.asr,
    ishaStart: base.pt.isha,
    endOfNight: base.sunnah.middleOfTheNight,
    nextFajr: base.nextFajr,
    now: probePreFajr,
    isAfterSunset: false,
  };
  assert.equal(mod.resolveAnchorTime("midnight", ctx, false, true).getTime(), base.ongoingNight.middleOfTheNight.getTime());
  assert.equal(mod.resolveAnchorTime("last_third", ctx, false, true).getTime(), base.ongoingNight.lastThirdOfTheNight.getTime());

  // Verify getPrayerPeriodBucket distinguishes pre-midnight, post-midnight, and last-third before Fajr
  const beforeMid = new Date(base.ongoingNight.middleOfTheNight.getTime() - 60000);
  const afterMid = new Date(base.ongoingNight.middleOfTheNight.getTime() + 60000);
  const afterLastThird = new Date(base.ongoingNight.lastThirdOfTheNight.getTime() + 60000);
  if (beforeMid < base.pt.fajr) {
    assert.notEqual(mod.getPrayerPeriodBucket(beforeMid, base), mod.getPrayerPeriodBucket(afterMid, base));
  }
  assert.notEqual(mod.getPrayerPeriodBucket(afterMid, base), mod.getPrayerPeriodBucket(afterLastThird, base));

  // Source-level guard: zero -180 or -60 nocturnal fallbacks in app.js or src/worship-schedule.js
  const appJs = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const wsJs = fs.readFileSync(path.join(ROOT, "src", "worship-schedule.js"), "utf8");
  assert.doesNotMatch(appJs, /addMins\([^)]*fajr,\s*-180\)/);
  assert.doesNotMatch(appJs, /addMins\([^)]*fajr,\s*-60\)/);
  assert.doesNotMatch(wsJs, /addMins\([^)]*fajr,\s*-180\)/);
});
