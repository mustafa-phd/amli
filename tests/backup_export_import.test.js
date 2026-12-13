import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import {
  STATIC_HTML_PAGES,
  readAllHtmlPages,
  readAppJs,
  readHtmlPage,
} from "./helpers/app_sources.js";

const APP_JS = readAppJs();

function createBackupHarness(initialStorage = {}) {
  const storage = new Map(Object.entries(initialStorage));
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); },
    key(i) { return Array.from(storage.keys())[i] ?? null; },
    get length() { return storage.size; }
  };

  const configStart = APP_JS.indexOf("const HIJRI_CONFIG = {");
  const configEnd = APP_JS.indexOf("const DOW_NAMES =");
  const constStart = APP_JS.indexOf("const PROGRESS_KEY =");
  const constEnd = APP_JS.indexOf("const INITIAL_LOCATION =");
  const utilStart = APP_JS.indexOf("/* Hijri Date Utilities */");
  const utilEnd = APP_JS.indexOf("function getItemProgress(");
  const dailyStart = APP_JS.indexOf("/* Daily Worship Completion Log");
  const dailyEnd = APP_JS.indexOf("/* Hijri Offset Control");
  const calcStart = APP_JS.indexOf("const CALC_SETTINGS_KEY =");
  const calcEnd = APP_JS.indexOf("function getCalcSettingsKey(");
  const tasbihStart = APP_JS.indexOf("/* Contextual Tasbih Presets & Counter Engine */");
  const tasbihEnd = APP_JS.indexOf("function vibrateTasbih(");
  const readerStart = APP_JS.indexOf("function clampReaderFontSize(");
  const readerEnd = APP_JS.indexOf("function applyReaderPrefs(");
  const bookmarksStart = APP_JS.indexOf("function normalizeBookmarksList(");
  const bookmarksEnd = APP_JS.indexOf("function getDefaultCollection(");
  const readingProgStart = APP_JS.indexOf("function pruneReadingProgressMap(");
  const readingProgEnd = APP_JS.indexOf("function recordReadingProgress(");
  const backupStart = APP_JS.indexOf("/* Versioned Local JSON Backup & Restore Dialog */");
  const backupEnd = APP_JS.indexOf("function init() {");

  assert.ok(configStart !== -1 && configEnd > configStart, "HIJRI_CONFIG slice missing");
  assert.ok(constStart !== -1 && constEnd > constStart, "constants slice missing");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Hijri/Progress slice missing");
  assert.ok(dailyStart !== -1 && dailyEnd > dailyStart, "Daily/WorshipHistory slice missing");
  assert.ok(calcStart !== -1 && calcEnd > calcStart, "Calc settings slice missing");
  assert.ok(tasbihStart !== -1 && tasbihEnd > tasbihStart, "Tasbih slice missing");
  assert.ok(readerStart !== -1 && readerEnd > readerStart, "Reader clamp slice missing");
  assert.ok(bookmarksStart !== -1 && bookmarksEnd > bookmarksStart, "Bookmarks/Collections slice missing");
  assert.ok(readingProgStart !== -1 && readingProgEnd > readingProgStart, "Reading progress slice missing");
  assert.ok(backupStart !== -1 && backupEnd > backupStart, "Backup module slice missing");

  const sandbox = {
    localStorage: localStorageMock,
    Intl,
    Date,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    Error,
    Blob,
    console,
    $: () => null,
    $$: () => [],
    ic: () => "",
    document: {
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    WORSHIP_TOGGLES: [
      { selector: "#toggleShuruq", stateKey: "showShuruq", storageKey: "mafatih_shuruq" },
      { selector: "#toggleAsrFadila", stateKey: "showAsrFadila", storageKey: "mafatih_asr_fadila" },
      { selector: "#toggleIshaOpt", stateKey: "showIshaOpt", storageKey: "mafatih_isha_opt" }
    ],
    FIRED_ALERTS_KEY: "mafatih_fired_alerts_v1",
    GEOCODE_CACHE_KEY: "mafatih_geocode_cache_v1",
    MAFATIH_MANIFEST_HASHES_KEY: "mafatih_manifest_hashes_v1",
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 15 },
      viewHijri: { year: 1448, month: 7, day: 15 },
      selectedDay: { year: 1448, month: 7, day: 15 },
      progress: {},
      dailyLog: {},
      worshipHistory: {},
      bookmarks: [],
      collections: [],
      readingProgress: {},
      recentReads: [],
      renderedTabs: { times: true, calendar: false, other: false, tracker: false, library: false },
      dirtyTabs: { calendar: false, other: false, tracker: false, library: false },
      tasbih: { presetId: "zahra", stage: 0, count: 0, completed: false, customTarget: null, haptic: true },
      location: { lat: 31.8356, lng: 47.1449, cityAr: "العمارة", countryAr: "العراق", tz: "Asia/Baghdad", source: "default" },
      coords: { lat: 31.8356, lng: 47.1449 },
      coordsSource: "default",
    },
    getBaseTimes() { return null; },
    syncTasbihFabBadge() {},
    showModal() {},
    closeModal() {},
    resetSharedModalState() {},
    toast() {},
    announceStatus() {},
  };

  vm.createContext(sandbox);
  const combined = [
    APP_JS.slice(configStart, configEnd),
    APP_JS.slice(constStart, constEnd),
    APP_JS.slice(utilStart, utilEnd),
    APP_JS.slice(dailyStart, dailyEnd),
    APP_JS.slice(calcStart, calcEnd),
    APP_JS.slice(tasbihStart, tasbihEnd),
    APP_JS.slice(readerStart, readerEnd),
    APP_JS.slice(bookmarksStart, bookmarksEnd),
    APP_JS.slice(readingProgStart, readingProgEnd),
    APP_JS.slice(backupStart, backupEnd),
    "this.__backup = { BACKUP_SCHEMA_VERSION, BACKUP_APP_ID, BACKUP_MAX_FILE_BYTES, BACKUP_USER_DATA_KEYS, BACKUP_EXCLUDED_KEYS, buildBackupFilename, buildBackupPayload, validateBackupPayload, summarizeBackupKeys, applyBackupImport };"
  ].join("\n;\n");

  vm.runInContext(combined, sandbox, { filename: "backup_module.vm.js" });
  return { api: sandbox.__backup, storage, sandbox };
}

test("All static HTML pages expose #backupBtn in .bar-actions and tracker.html exposes #trackerResetExportBtn", () => {
  const pages = readAllHtmlPages();
  for (const file of STATIC_HTML_PAGES) {
    const html = pages[file];
    assert.match(html, /id="backupBtn"[^>]*aria-controls="modalRoot"/, `${file} missing #backupBtn`);
    assert.match(html, /id="ic-backup"/, `${file} missing #ic-backup symbol`);
    assert.match(html, /id="ic-upload"/, `${file} missing #ic-upload symbol`);
  }
  const trackerHtml = readHtmlPage("tracker.html");
  assert.match(trackerHtml, /id="trackerResetConfirmBox"[\s\S]*id="trackerResetExportBtn"[\s\S]*id="trackerResetConfirmBtn"/,
    "tracker.html must place #trackerResetExportBtn inside #trackerResetConfirmBox next to #trackerResetConfirmBtn");
});

test("buildBackupPayload exports active user-data keys in versioned envelope and excludes cache and legacy keys", () => {
  const seed = {
    mafatih_progress_v1: JSON.stringify({ "1448-07-15": { "12": { done: true, steps: [0, 1] } } }),
    mafatih_daily_log: JSON.stringify({ "1448-07-15": { subh: { done: true, steps: [] } } }),
    mafatih_worship_history: JSON.stringify({
      "1448-07-15": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 100, tasbihSessions: 1 }
    }),
    mafatih_tasbih_state: JSON.stringify({ presetId: "zahra", stage: 1, count: 12, completed: false, customTarget: null, haptic: true }),
    mafatih_hijri_offset: "1",
    mafatih_reader_font_size: "21",
    mafatih_reader_prefs: JSON.stringify({ fontSize: 21, lineHeight: 2.15, sepia: true }),
    mafatih_bookmarks: JSON.stringify([5, 19]),
    mafatih_collections: JSON.stringify([
      { id: "favorites", name: "المفضلة", isDefault: true, items: [5, 19] },
      { id: "col-night", name: "أعمال الليل", isDefault: false, items: [42] }
    ]),
    mafatih_reading_progress: JSON.stringify({ "42": { ratio: 0.5, updatedAt: 1700000000000 } }),
    mafatih_recent_reads: JSON.stringify([{ id: 42, updatedAt: 1700000000000 }]),
    mafatih_alert_prefs_v1: JSON.stringify({ fajr: true, maghrib: true, soundMode: "tonal" }),
    mafatih_location: JSON.stringify({ lat: 32.0, lng: 44.3, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" }),
    mafatih_location_settings: JSON.stringify({ onlineGeocodingEnabled: false }),
    mafatih_calc_settings: JSON.stringify({ version: 1, method: "Tehran", madhab: "Shafi", highLatitudeRule: "MiddleOfTheNight" }),
    mafatih_theme: "dark",
    mafatih_contrast: "high",
    mafatih_shuruq: "1",
    mafatih_asr_fadila: "1",
    mafatih_isha_opt: "0",
    // Cache & legacy keys that MUST be excluded
    mafatih_fired_alerts_v1: JSON.stringify({ day: "Sat", ids: ["fajr"] }),
    mafatih_geocode_cache_v1: JSON.stringify({ q: { ts: 1, results: [] } }),
    mafatih_manifest_hashes_v1: JSON.stringify({ index: "abc" }),
    mafatih_completions_v1: JSON.stringify({ "1448-07-01": { "1": true } }),
    mafatih_hijri_override: "1448-07-15",
    mafatih_coords: JSON.stringify({ lat: 32, lng: 44 }),
    mafatih_coords_source: "catalog",
    untrusted_extra_key: "should-not-export"
  };

  const { api } = createBackupHarness(seed);
  const now = new Date("2026-12-13T10:30:00.000Z");
  const filename = api.buildBackupFilename(now);
  assert.equal(filename, "amli-backup-2026-12-13.json");

  const payload = JSON.parse(JSON.stringify(api.buildBackupPayload(now)));
  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.app, "amli");
  assert.equal(payload.exportedAt, "2026-12-13T10:30:00.000Z");

  assert.equal(Object.keys(payload.keys).length, api.BACKUP_USER_DATA_KEYS.length);
  for (const activeKey of api.BACKUP_USER_DATA_KEYS) {
    assert.ok(Object.prototype.hasOwnProperty.call(payload.keys, activeKey), `Missing active key ${activeKey}`);
  }
  for (const excluded of [
    "mafatih_fired_alerts_v1",
    "mafatih_geocode_cache_v1",
    "mafatih_manifest_hashes_v1",
    "mafatih_completions_v1",
    "mafatih_hijri_override",
    "mafatih_coords",
    "mafatih_coords_source",
    "untrusted_extra_key"
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(payload.keys, excluded), false, `Excluded key leaked: ${excluded}`);
  }
});

test("validateBackupPayload rejects malformed JSON, wrong app, unsupported schemaVersion, oversized files, and invalid types without mutating localStorage", () => {
  const initial = { mafatih_theme: "dark" };
  const { api, storage } = createBackupHarness(initial);

  const malformed = api.validateBackupPayload("{not valid json");
  assert.equal(malformed.ok, false);
  assert.match(malformed.error, /JSON/);

  const wrongApp = api.validateBackupPayload(JSON.stringify({ schemaVersion: 1, app: "other", keys: {} }));
  assert.equal(wrongApp.ok, false);

  const badVersion = api.validateBackupPayload(JSON.stringify({ schemaVersion: 99, app: "amli", keys: {} }));
  assert.equal(badVersion.ok, false);
  assert.match(badVersion.error, /99/);

  const badType = api.validateBackupPayload(JSON.stringify({
    schemaVersion: 1,
    app: "amli",
    keys: { mafatih_theme: "purple" }
  }));
  assert.equal(badType.ok, false);

  const badBookmarks = api.validateBackupPayload(JSON.stringify({
    schemaVersion: 1,
    app: "amli",
    keys: { mafatih_bookmarks: "not-an-array" }
  }));
  assert.equal(badBookmarks.ok, false);

  const badOffset = api.validateBackupPayload(JSON.stringify({
    schemaVersion: 1,
    app: "amli",
    keys: { mafatih_hijri_offset: "5" }
  }));
  assert.equal(badOffset.ok, false);

  const oversized = api.validateBackupPayload(" ".repeat(2 * 1024 * 1024 + 10));
  assert.equal(oversized.ok, false);
  assert.match(oversized.error, /2 ميجابايت/);

  assert.equal(storage.get("mafatih_theme"), "dark");
  assert.equal(storage.size, 1);
});

test("validateBackupPayload ignores unknown, cache, and legacy keys and enforces retention limits", () => {
  const { api } = createBackupHarness();
  const now = new Date("2026-12-25T12:00:00Z");

  // Build oversized datasets exceeding retention limits
  const readingProgress = {};
  for (let i = 1; i <= 70; i++) {
    readingProgress[String(i)] = { ratio: 0.4, updatedAt: 1700000000000 + i };
  }
  const recentReads = [];
  for (let i = 1; i <= 40; i++) {
    recentReads.push({ id: i, updatedAt: 1700000000000 + i });
  }
  const progress = {};
  for (let d = 1; d <= 30; d++) {
    const dd = String(d).padStart(2, "0");
    progress[`1448-05-${dd}`] = { "1": { done: true, steps: [] } };
    progress[`1448-06-${dd}`] = { "1": { done: true, steps: [] } };
    progress[`1448-07-${dd}`] = { "1": { done: true, steps: [] } };
  }

  const res = api.validateBackupPayload(JSON.stringify({
    schemaVersion: 1,
    app: "amli",
    exportedAt: now.toISOString(),
    keys: {
      mafatih_progress_v1: progress,
      mafatih_reading_progress: readingProgress,
      mafatih_recent_reads: recentReads,
      mafatih_fired_alerts_v1: { day: "x", ids: [] },
      mafatih_geocode_cache_v1: {},
      mafatih_completions_v1: {},
      injected_xss_key: "<script>alert(1)</script>"
    }
  }), now);

  assert.equal(res.ok, true);
  assert.equal(Object.keys(res.keys.mafatih_progress_v1).length <= 60, true);
  assert.equal(Object.keys(res.keys.mafatih_reading_progress).length, 50);
  assert.equal(res.keys.mafatih_recent_reads.length, 24);
  assert.equal(Object.prototype.hasOwnProperty.call(res.keys, "injected_xss_key"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(res.keys, "mafatih_fired_alerts_v1"), false);
  assert.equal(res.ignoredKeys.length, 4);
});

test("Merge mode unions history dates, deduplicates bookmarks and collections by ID, and preserves existing settings when absent", () => {
  const { api, storage } = createBackupHarness({
    mafatih_theme: "dark",
    mafatih_contrast: "high",
    mafatih_worship_history: JSON.stringify({
      "1448-07-15": {
        stations: { subh: { done: true, steps: [] } },
        dhikrTotal: 100,
        tasbihSessions: 1
      }
    }),
    mafatih_bookmarks: JSON.stringify([5, 10]),
    mafatih_collections: JSON.stringify([
      { id: "favorites", name: "المفضلة", isDefault: true, items: [5, 10] },
      { id: "col-1", name: "مجموعتي", isDefault: false, items: [20] }
    ])
  });

  const incoming = api.validateBackupPayload(JSON.stringify({
    schemaVersion: 1,
    app: "amli",
    keys: {
      mafatih_worship_history: {
        "1448-07-14": { stations: { dhuhr: { done: true, steps: [] } }, dhikrTotal: 34, tasbihSessions: 0 },
        "1448-07-15": { stations: { dhuhr: { done: true, steps: [] } }, dhikrTotal: 150, tasbihSessions: 2 }
      },
      mafatih_bookmarks: [10, 30],
      mafatih_collections: [
        { id: "favorites", name: "المفضلة", isDefault: true, items: [10, 30] },
        { id: "col-1", name: "مجموعتي", isDefault: false, items: [20, 21] },
        { id: "col-2", name: "الزيارات", isDefault: false, items: [99] }
      ]
    }
  }));
  assert.equal(incoming.ok, true);

  const applied = api.applyBackupImport(incoming.keys, { mode: "merge", rehydrate: false });
  assert.equal(applied.ok, true);

  // Absent settings preserved
  assert.equal(storage.get("mafatih_theme"), "dark");
  assert.equal(storage.get("mafatih_contrast"), "high");

  // History dates unioned and colliding day merged
  const mergedHistory = JSON.parse(storage.get("mafatih_worship_history"));
  assert.ok(mergedHistory["1448-07-14"].stations.dhuhr.done);
  assert.ok(mergedHistory["1448-07-15"].stations.subh.done);
  assert.ok(mergedHistory["1448-07-15"].stations.dhuhr.done);
  assert.equal(mergedHistory["1448-07-15"].dhikrTotal, 150);
  assert.equal(mergedHistory["1448-07-15"].tasbihSessions, 2);

  // Bookmarks deduplicated
  const mergedBm = JSON.parse(storage.get("mafatih_bookmarks"));
  assert.deepEqual(mergedBm, [5, 10, 30]);

  // Collections merged by ID without duplicates
  const mergedCols = JSON.parse(storage.get("mafatih_collections"));
  assert.equal(mergedCols.length, 3);
  assert.deepEqual(mergedCols.find(c => c.id === "favorites").items, [5, 10, 30]);
  assert.deepEqual(mergedCols.find(c => c.id === "col-1").items, [20, 21]);
  assert.deepEqual(mergedCols.find(c => c.id === "col-2").items, [99]);
});

test("Replace mode round-trips exported payload accurately and clears omitted user keys", () => {
  const initial = {
    mafatih_theme: "dark",
    mafatih_hijri_offset: "-1",
    mafatih_bookmarks: JSON.stringify([7, 14]),
    mafatih_worship_history: JSON.stringify({
      "1448-07-15": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 100, tasbihSessions: 1 }
    }),
    mafatih_location: JSON.stringify({ lat: 32.6, lng: 44.0, cityAr: "كربلاء", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" })
  };

  const { api, storage } = createBackupHarness(initial);
  const exported = JSON.stringify(api.buildBackupPayload(new Date("2026-12-13T08:00:00Z")));

  // Simulate new device with different existing data
  storage.clear();
  storage.set("mafatih_theme", "light");
  storage.set("mafatih_contrast", "high");
  storage.set("mafatih_bookmarks", JSON.stringify([999]));

  const validated = api.validateBackupPayload(exported);
  assert.equal(validated.ok, true);

  const res = api.applyBackupImport(validated.keys, { mode: "replace", rehydrate: false });
  assert.equal(res.ok, true);

  assert.equal(storage.get("mafatih_theme"), "dark");
  assert.equal(storage.get("mafatih_hijri_offset"), "-1");
  assert.equal(storage.has("mafatih_contrast"), false, "Omitted key must be removed in replace mode");
  assert.deepEqual(JSON.parse(storage.get("mafatih_bookmarks")), [7, 14]);
  assert.equal(JSON.parse(storage.get("mafatih_location")).cityAr, "كربلاء");
});
