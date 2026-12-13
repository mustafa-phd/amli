import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { readAppJs, readHtmlPage } from "./helpers/app_sources.js";

const APP_JS = readAppJs();
const SETTINGS_HTML = readHtmlPage("settings.html");
const TRACKER_HTML = readHtmlPage("tracker.html");

function createBackupHarness(options = {}) {
  const {
    disableCompressionStream = false,
    canShareFiles = false,
    shareError = null,
    supportFilePicker = false,
    pickerFileName = "amli-backup-linked.json"
  } = options;

  const storage = new Map();
  const localStorageMock = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
    removeItem(k) { storage.delete(k); },
    clear() { storage.clear(); }
  };

  const shareCalls = [];
  const downloadCalls = [];
  const writtenFiles = [];

  class MockBlob {
    constructor(parts, opts = {}) {
      this.parts = parts;
      this.type = opts.type || "";
      this.text = async () => parts.join("");
    }
  }

  class MockFile extends MockBlob {
    constructor(parts, name, opts = {}) {
      super(parts, opts);
      this.name = name;
    }
  }

  const createdAnchors = [];
  const documentMock = {
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        href: "",
        download: "",
        style: {},
        click() {
          downloadCalls.push({ href: this.href, download: this.download });
        },
        remove() {}
      };
      if (tag === "a") createdAnchors.push(el);
      return el;
    },
    body: {
      appendChild() {}
    }
  };

  const navigatorMock = {
    canShare: canShareFiles ? ({ files }) => Array.isArray(files) && files.length === 1 : undefined,
    share: canShareFiles
      ? async (payload) => {
          shareCalls.push(payload);
          if (shareError) throw shareError;
        }
      : undefined
  };

  const mockHandle = {
    name: pickerFileName,
    async queryPermission() { return "granted"; },
    async requestPermission() { return "granted"; },
    async createWritable() {
      let buf = "";
      return {
        async write(data) { buf += String(data); },
        async close() { writtenFiles.push({ name: pickerFileName, content: buf }); }
      };
    }
  };

  const windowMock = {};
  if (supportFilePicker) {
    windowMock.showSaveFilePicker = async (opts) => {
      windowMock.lastPickerOpts = opts;
      return mockHandle;
    };
  }

  const configStart = APP_JS.indexOf("const HIJRI_CONFIG = {");
  const configEnd = APP_JS.indexOf("const DOW_NAMES =");
  const utilStart = APP_JS.indexOf("/* Hijri Date Utilities */");
  const utilEnd = APP_JS.indexOf("/* Unified Progress & Completion Store */");
  const startProgress = APP_JS.indexOf("/* Unified Progress & Completion Store */");
  const endProgress = APP_JS.indexOf("function saveProgressStore()");
  const startDaily = APP_JS.indexOf("/* Daily Worship Completion Log");
  const endDaily = APP_JS.indexOf("/* Hijri Offset Control");
  const backupStart = APP_JS.indexOf("/* Portable Backup & Restore Engine */");
  const backupEnd = APP_JS.indexOf("/* End Portable Backup & Restore Engine */");

  assert.ok(configStart !== -1 && configEnd > configStart, "Could not locate HIJRI_CONFIG");
  assert.ok(utilStart !== -1 && utilEnd > utilStart, "Could not locate Hijri Date Utilities");
  assert.ok(startProgress !== -1 && endProgress > startProgress, "Could not locate Progress Store");
  assert.ok(startDaily !== -1 && endDaily > startDaily, "Could not locate Daily Log / Worship History");
  assert.ok(backupStart !== -1 && backupEnd > backupStart, "Could not locate Portable Backup & Restore Engine");

  const combinedCode = [
    APP_JS.slice(configStart, configEnd),
    APP_JS.slice(utilStart, utilEnd),
    APP_JS.slice(startProgress, endProgress),
    APP_JS.slice(startDaily, endDaily),
    APP_JS.slice(backupStart, backupEnd)
  ].join("\n\n");

  const sandbox = {
    console,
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
    Error,
    RegExp,
    Promise,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    Buffer,
    btoa,
    atob,
    setTimeout: (fn) => { fn(); return 0; },
    crypto: webcrypto,
    CompressionStream: disableCompressionStream ? undefined : globalThis.CompressionStream,
    DecompressionStream: disableCompressionStream ? undefined : globalThis.DecompressionStream,
    Blob: MockBlob,
    File: MockFile,
    URL: {
      createObjectURL(blob) { return `blob:mock/${blob.type}`; },
      revokeObjectURL() {}
    },
    document: documentMock,
    navigator: navigatorMock,
    window: windowMock,
    localStorage: localStorageMock,
    PROGRESS_KEY: "mafatih_progress_v1",
    PROGRESS_MAX_DAYS: 60,
    DAILY_LOG_KEY: "mafatih_daily_log",
    DAILY_LOG_MAX_DAYS: 7,
    WORSHIP_HISTORY_KEY: "mafatih_worship_history",
    WORSHIP_HISTORY_MAX_DAYS: 90,
    OBLIGATORY_PRAYER_IDS: ["subh", "dhuhr", "asr", "maghrib", "isha"],
    HIJRI_OFFSET_MIN: -2,
    HIJRI_OFFSET_MAX: 2,
    READER_FONT_MIN: 14,
    READER_FONT_MAX: 30,
    RECENT_READS_MAX_ITEMS: 24,
    READING_PROGRESS_MAX_ITEMS: 50,
    state: {
      hijriOffset: 0,
      hijri: { year: 1448, month: 7, day: 10 },
      linkedBackupHandle: null,
      linkedBackupUpdatedAt: null,
      activeTab: "settings"
    },
    pruneReadingProgressMap(map) {
      const entries = Object.entries(map || {}).filter(([, v]) => v && typeof v === "object");
      entries.sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0));
      return Object.fromEntries(entries.slice(0, 50));
    },
    normalizeBookmarksList(arr) {
      return Array.from(new Set((Array.isArray(arr) ? arr : []).map(Number).filter(n => Number.isInteger(n) && n > 0)));
    },
    normalizeCollectionsStore(cols) {
      return (Array.isArray(cols) ? cols : []).filter(c => c && typeof c === "object" && c.id).map(c => ({
        id: String(c.id),
        name: String(c.name || c.id),
        items: Array.from(new Set((Array.isArray(c.items) ? c.items : []).map(Number).filter(n => Number.isInteger(n) && n > 0))),
        createdAt: Number(c.createdAt) || 1
      }));
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(combinedCode, sandbox);

  return {
    sandbox,
    storage,
    shareCalls,
    downloadCalls,
    writtenFiles,
    windowMock
  };
}

test("buildBackupEnvelope serializes all active user-data keys into schemaVersion 1 and excludes internal caches & legacy keys", () => {
  const { sandbox, storage } = createBackupHarness();
  const activeFixtures = {
    mafatih_progress_v1: JSON.stringify({ "1448-07-10": { "12": { done: true, steps: [0] } } }),
    mafatih_daily_log: JSON.stringify({ "1448-07-10": { subh: { done: true, steps: [0, 1] } } }),
    mafatih_worship_history: JSON.stringify({ "1448-07-10": { stations: { subh: { done: true, steps: [0, 1] } }, dhikrTotal: 100, tasbihSessions: 1 } }),
    mafatih_tasbih_state: JSON.stringify({ presetId: "zahra", stage: 1, count: 12, completed: false, customTarget: null, haptic: true }),
    mafatih_hijri_offset: "1",
    mafatih_reader_font_size: "21",
    mafatih_reader_prefs: JSON.stringify({ fontSize: 21, lineHeight: 2.5, sepia: true }),
    mafatih_bookmarks: JSON.stringify([5, 12, 33]),
    mafatih_collections: JSON.stringify([{ id: "favorites", name: "المفضلة", items: [5, 12], createdAt: 1000 }]),
    mafatih_reading_progress: JSON.stringify({ "5": { scrollTop: 320, ratio: 0.4, updatedAt: 2000 } }),
    mafatih_recent_reads: JSON.stringify([{ id: 5, ts: 2000 }]),
    mafatih_alert_prefs_v1: JSON.stringify({ fajr: true, shuruq: false, dhuhr: true, asr: true, maghrib: true, isha: true, imsak: false, midnight: false, extraStations: true, preAlertMinutes: 5, soundMode: "soft" }),
    mafatih_location: JSON.stringify({ lat: 32.0, lng: 44.3, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" }),
    mafatih_location_settings: JSON.stringify({ version: 1, lat: 32.0, lng: 44.3, cityAr: "النجف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog", onlineGeocodingEnabled: false }),
    mafatih_calc_settings: JSON.stringify({ method: "Jafari", customAngles: { fajr: 16, maghrib: 4.5, isha: 14 }, highLatitudeRule: "recommended", madhab: "Shafi", adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 } }),
    mafatih_theme: "dark",
    mafatih_contrast: "more",
    mafatih_shuruq: "1",
    mafatih_asr_fadila: "1",
    mafatih_isha_opt: "0"
  };

  for (const [k, v] of Object.entries(activeFixtures)) storage.set(k, v);

  // Add internal caches and legacy keys that MUST be excluded
  storage.set("mafatih_fired_alerts_v1", JSON.stringify({ date: "2026-12-13", keys: ["fajr"] }));
  storage.set("mafatih_geocode_cache_v1", JSON.stringify({ q: [] }));
  storage.set("mafatih_manifest_hashes_v1", JSON.stringify({ "mafatih_index.json": "abc" }));
  storage.set("mafatih_completions_v1", JSON.stringify({ "2026-12-01": { "1": true } }));
  storage.set("mafatih_hijri_override", "1448-07-01");
  storage.set("mafatih_coords", JSON.stringify({ lat: 31.8, lng: 47.1 }));
  storage.set("mafatih_coords_source", "gps");

  const env = sandbox.buildBackupEnvelope(new Date("2026-12-13T10:00:00Z"));
  assert.equal(env.app, "amli");
  assert.equal(env.schemaVersion, 1);
  assert.equal(env.exportedAt, "2026-12-13T10:00:00.000Z");

  for (const key of Object.keys(activeFixtures)) {
    assert.ok(key in env.data, `Expected active key ${key} in backup envelope`);
  }
  for (const excluded of [
    "mafatih_fired_alerts_v1",
    "mafatih_geocode_cache_v1",
    "mafatih_manifest_hashes_v1",
    "mafatih_completions_v1",
    "mafatih_hijri_override",
    "mafatih_coords",
    "mafatih_coords_source"
  ]) {
    assert.equal(excluded in env.data, false, `Excluded key ${excluded} must not appear in backup envelope`);
  }
});

test("encodePortableBackupCode and decodePortableBackupCode round-trip gzip+base64url and raw fallback when CompressionStream is absent", async () => {
  const { sandbox } = createBackupHarness({ disableCompressionStream: false });
  const envelope = {
    app: "amli",
    schemaVersion: 1,
    exportedAt: "2026-12-13T10:00:00.000Z",
    data: {
      mafatih_theme: "dark",
      mafatih_bookmarks: [1, 2, 3, 42],
      mafatih_hijri_offset: "-1"
    }
  };

  const gzEncoded = await sandbox.encodePortableBackupCode(envelope, "");
  assert.ok(gzEncoded.code.startsWith("AMLI1:GZ:"), "Should use gzip prefix when CompressionStream is present");
  assert.equal(gzEncoded.compressed, true);
  assert.equal(gzEncoded.encrypted, false);
  assert.equal(gzEncoded.exceedsLimit, false);

  // Decode with pasted whitespace/newlines
  const spacedCode = gzEncoded.code.slice(0, 20) + "\n  " + gzEncoded.code.slice(20) + "\n";
  const gzDecoded = await sandbox.decodePortableBackupCode(spacedCode, "");
  assert.equal(gzDecoded.needsPassphrase, false);
  assert.deepEqual(gzDecoded.envelope, envelope);

  // Uncompressed fallback when CompressionStream is absent
  const { sandbox: rawSandbox } = createBackupHarness({ disableCompressionStream: true });
  const rawEncoded = await rawSandbox.encodePortableBackupCode(envelope, "");
  assert.ok(rawEncoded.code.startsWith("AMLI1:RAW:"), "Should fall back to AMLI1:RAW: without CompressionStream");
  assert.equal(rawEncoded.compressed, false);
  const rawDecoded = await rawSandbox.decodePortableBackupCode(rawEncoded.code, "");
  assert.deepEqual(rawDecoded.envelope, envelope);
});

test("PBKDF2 + AES-GCM passphrase encryption round-trips, rejects wrong passphrase/corrupted code with Arabic errors, and leaves localStorage untouched", async () => {
  const { sandbox, storage } = createBackupHarness();
  storage.set("mafatih_theme", "light");
  storage.set("mafatih_bookmarks", JSON.stringify([7]));

  const envelope = sandbox.buildBackupEnvelope(new Date("2026-12-13T10:00:00Z"));
  const enc = await sandbox.encodePortableBackupCode(envelope, "سري-1234");
  assert.ok(enc.code.startsWith("AMLI1:ENC:"), "Encrypted code must use AMLI1:ENC: prefix");
  assert.equal(enc.encrypted, true);

  // Omitting passphrase requests passphrase cleanly
  const promptRes = await sandbox.decodePortableBackupCode(enc.code, "");
  assert.equal(promptRes.needsPassphrase, true);
  assert.equal(promptRes.envelope, null);

  // Correct passphrase decrypts accurately
  const okRes = await sandbox.decodePortableBackupCode(enc.code, "سري-1234");
  assert.equal(okRes.needsPassphrase, false);
  assert.deepEqual(JSON.parse(JSON.stringify(okRes.envelope)), JSON.parse(JSON.stringify(envelope)));

  // Wrong passphrase throws clear Arabic error and leaves localStorage untouched
  await assert.rejects(
    () => sandbox.decodePortableBackupCode(enc.code, "كلمة-خاطئة"),
    (err) => /كلمة المرور غير صحيحة/.test(err.message)
  );
  assert.equal(storage.get("mafatih_theme"), "light");
  assert.equal(storage.get("mafatih_bookmarks"), JSON.stringify([7]));

  // Corrupted payload throws clear Arabic error and leaves localStorage untouched
  const corrupted = enc.code.slice(0, -8) + "AAAAAAAA";
  await assert.rejects(
    () => sandbox.decodePortableBackupCode(corrupted, "سري-1234"),
    (err) => /لم يتم تعديل بياناتك/.test(err.message)
  );
  assert.equal(storage.get("mafatih_theme"), "light");
});

test("encodePortableBackupCode flags exceedsLimit when compressed code exceeds 32 KB", async () => {
  const { sandbox } = createBackupHarness({ disableCompressionStream: true });
  const bigMap = {};
  for (let i = 0; i < 600; i++) {
    bigMap[`item_${i}`] = { scrollTop: i * 100, ratio: 0.5, note: `entry_${i}_${"x".repeat(50)}` };
  }
  const bigEnv = {
    app: "amli",
    schemaVersion: 1,
    exportedAt: "2026-12-13T10:00:00.000Z",
    data: { mafatih_reading_progress: bigMap }
  };
  const encoded = await sandbox.encodePortableBackupCode(bigEnv, "");
  assert.ok(encoded.byteLength > 32 * 1024, "Test payload should exceed 32 KB");
  assert.equal(encoded.exceedsLimit, true, "exceedsLimit must be true above 32 KB");
});

test("validateAndNormalizeBackupEnvelope enforces allow-list, schemaVersion, and retention limits", () => {
  const { sandbox } = createBackupHarness();
  const now = new Date("2026-12-13T10:00:00Z");

  // Unsupported schemaVersion rejected
  assert.throws(
    () => sandbox.validateAndNormalizeBackupEnvelope({ schemaVersion: 99, data: { mafatih_theme: "dark" } }, now),
    /غير مدعوم/
  );

  // Only unknown keys rejected
  assert.throws(
    () => sandbox.validateAndNormalizeBackupEnvelope({ schemaVersion: 1, data: { evil_key: "x", mafatih_geocode_cache_v1: {} } }, now),
    /لا تحتوي على بيانات صالحة/
  );

  // Build 110 days of worship history and 60 reading progress entries + disallowed key + out-of-range offsets
  const worshipHistory = {};
  for (let i = 0; i < 110; i++) {
    const h = sandbox.addHijriDays({ year: 1448, month: 7, day: 10 }, -i);
    const k = sandbox.getHijriDateKey(h);
    worshipHistory[k] = { stations: { subh: { done: true, steps: [0, 1] } }, dhikrTotal: 33, tasbihSessions: 1 };
  }
  const readingProgress = {};
  for (let i = 1; i <= 65; i++) {
    readingProgress[String(i)] = { scrollTop: i * 10, ratio: 0.3, updatedAt: 1000 + i };
  }
  const recentReads = Array.from({ length: 35 }, (_, i) => ({ id: i + 1, ts: 5000 - i }));

  const validated = sandbox.validateAndNormalizeBackupEnvelope({
    schemaVersion: 1,
    exportedAt: "2026-12-13T10:00:00.000Z",
    data: {
      mafatih_worship_history: worshipHistory,
      mafatih_reading_progress: readingProgress,
      mafatih_recent_reads: recentReads,
      mafatih_hijri_offset: "9",
      mafatih_reader_font_size: "99",
      mafatih_theme: "dark",
      mafatih_geocode_cache_v1: { shouldBeStripped: true },
      unknown_key: "strip_me"
    }
  }, now);

  assert.equal("unknown_key" in validated.data, false);
  assert.equal("mafatih_geocode_cache_v1" in validated.data, false);
  assert.equal(validated.counts.ignoredKeysCount, 2);
  assert.ok(Object.keys(validated.data.mafatih_worship_history).length <= 90, "Worship history must be pruned to <= 90 days");
  assert.equal(Object.keys(validated.data.mafatih_reading_progress).length, 50, "Reading progress must be pruned to 50 items");
  assert.equal(validated.data.mafatih_recent_reads.length, 24, "Recent reads must be capped at 24 items");
  assert.equal(validated.data.mafatih_hijri_offset, "2", "Hijri offset must be clamped to +2");
  assert.equal(validated.data.mafatih_reader_font_size, "30", "Font size must be clamped to 30");
});

test("applyBackupRestore supports Merge vs Replace modes accurately", () => {
  const { sandbox, storage } = createBackupHarness();
  const now = new Date("2026-12-13T10:00:00Z");

  // Seed existing local data
  storage.set("mafatih_theme", "light");
  storage.set("mafatih_contrast", "more");
  storage.set("mafatih_bookmarks", JSON.stringify([1, 2]));
  storage.set("mafatih_collections", JSON.stringify([
    { id: "favorites", name: "المفضلة", items: [1, 2], createdAt: 100 },
    { id: "custom_local", name: "مجموعتي المحلية", items: [99], createdAt: 200 }
  ]));
  storage.set("mafatih_worship_history", JSON.stringify({
    "1448-07-09": { stations: { subh: { done: true, steps: [0, 1] } }, dhikrTotal: 50, tasbihSessions: 1 },
    "1448-07-10": { stations: { subh: { done: true, steps: [0, 1] } }, dhikrTotal: 34, tasbihSessions: 1 }
  }));

  const incomingValidated = sandbox.validateAndNormalizeBackupEnvelope({
    schemaVersion: 1,
    exportedAt: "2026-12-13T10:00:00.000Z",
    data: {
      mafatih_theme: "dark",
      mafatih_bookmarks: [2, 3],
      mafatih_collections: [
        { id: "favorites", name: "المفضلة", items: [2, 3], createdAt: 100 },
        { id: "custom_imported", name: "مجموعة مستوردة", items: [50], createdAt: 300 }
      ],
      mafatih_worship_history: {
        "1448-07-10": { stations: { dhuhr: { done: true, steps: [0, 1, 2, 3] } }, dhikrTotal: 100, tasbihSessions: 2 }
      }
    }
  }, now);

  // Test MERGE mode
  sandbox.applyBackupRestore(incomingValidated, "merge", now);
  assert.equal(storage.get("mafatih_theme"), "dark");
  assert.equal(storage.get("mafatih_contrast"), "more", "Merge preserves unrelated existing settings");
  assert.deepEqual(JSON.parse(storage.get("mafatih_bookmarks")), [1, 2, 3]);
  const mergedCols = JSON.parse(storage.get("mafatih_collections"));
  assert.equal(mergedCols.length, 3, "Merge keeps local custom collection + adds imported collection");
  assert.deepEqual(mergedCols.find(c => c.id === "favorites").items, [1, 2, 3]);

  const mergedHist = JSON.parse(storage.get("mafatih_worship_history"));
  assert.ok(mergedHist["1448-07-09"], "Merge keeps older local day");
  assert.ok(mergedHist["1448-07-10"].stations.subh.done, "Merge keeps local station on overlapping day");
  assert.ok(mergedHist["1448-07-10"].stations.dhuhr.done, "Merge adds imported station on overlapping day");
  assert.equal(mergedHist["1448-07-10"].dhikrTotal, 100, "Merge takes max dhikrTotal");

  // Test REPLACE mode
  sandbox.applyBackupRestore(incomingValidated, "replace", now);
  assert.equal(storage.get("mafatih_theme"), "dark");
  assert.equal(storage.get("mafatih_contrast"), undefined, "Replace clears omitted keys");
  assert.deepEqual(JSON.parse(storage.get("mafatih_bookmarks")), [2, 3]);
  const replacedCols = JSON.parse(storage.get("mafatih_collections"));
  assert.equal(replacedCols.length, 2, "Replace removes local-only collections");
  const replacedHist = JSON.parse(storage.get("mafatih_worship_history"));
  assert.equal(Boolean(replacedHist["1448-07-09"]), false, "Replace removes local-only days");
  assert.ok(replacedHist["1448-07-10"].stations.dhuhr.done);
});

test("shareOrDownloadBackup uses navigator.share({ files }) when supported and falls back cleanly to Blob download", async () => {
  const now = new Date("2026-12-13T10:00:00Z");
  const env = { app: "amli", schemaVersion: 1, exportedAt: now.toISOString(), data: { mafatih_theme: "dark" } };

  // Supported Web Share
  const h1 = createBackupHarness({ canShareFiles: true });
  const res1 = await h1.sandbox.shareOrDownloadBackup(env, now);
  assert.equal(res1.method, "share");
  assert.equal(res1.filename, "amli-backup-2026-12-13.json");
  assert.equal(h1.shareCalls.length, 1);
  assert.equal(h1.shareCalls[0].files[0].name, "amli-backup-2026-12-13.json");
  assert.equal(h1.downloadCalls.length, 0);

  // User cancels share sheet (AbortError) -> does NOT download
  const abortErr = new Error("User cancelled");
  abortErr.name = "AbortError";
  const hCancel = createBackupHarness({ canShareFiles: true, shareError: abortErr });
  const resCancel = await hCancel.sandbox.shareOrDownloadBackup(env, now);
  assert.equal(resCancel.method, "cancelled");
  assert.equal(hCancel.downloadCalls.length, 0);

  // Unsupported Web Share -> falls back cleanly to Blob download
  const h2 = createBackupHarness({ canShareFiles: false });
  const res2 = await h2.sandbox.shareOrDownloadBackup(env, now);
  assert.equal(res2.method, "download");
  assert.equal(h2.downloadCalls.length, 1);
  assert.equal(h2.downloadCalls[0].download, "amli-backup-2026-12-13.json");
});

test("File System Access feature detection hides unsupported browsers and supports link + one-click update on Chromium", async () => {
  // Safari / Firefox (no showSaveFilePicker)
  const hUnsupported = createBackupHarness({ supportFilePicker: false });
  assert.equal(hUnsupported.sandbox.supportsFileHandleSync(), false);

  // Chromium desktop (showSaveFilePicker available)
  const hSupported = createBackupHarness({ supportFilePicker: true, pickerFileName: "my-cloud-backup.json" });
  assert.equal(hSupported.sandbox.supportsFileHandleSync(), true);
  hSupported.storage.set("mafatih_theme", "dark");

  const linked = await hSupported.sandbox.linkBackupFile(new Date("2026-12-13T10:00:00Z"));
  assert.equal(linked.name, "my-cloud-backup.json");
  assert.equal(hSupported.writtenFiles.length, 1);
  assert.equal(JSON.parse(hSupported.writtenFiles[0].content).data.mafatih_theme, "dark");

  // Update linked file in one click after state changes
  hSupported.storage.set("mafatih_theme", "light");
  const updated = await hSupported.sandbox.updateLinkedBackupFile(new Date("2026-12-13T12:00:00Z"));
  assert.equal(updated.name, "my-cloud-backup.json");
  assert.equal(hSupported.writtenFiles.length, 2);
  assert.equal(JSON.parse(hSupported.writtenFiles[1].content).data.mafatih_theme, "light");
});

test("settings.html and tracker.html expose Backup entry points including export shortcut in #trackerResetConfirmBox", () => {
  assert.match(SETTINGS_HTML, /id="settingsOpenBackupBtn"/, "settings.html must include #settingsOpenBackupBtn");
  const resetBoxMatch = TRACKER_HTML.match(/<div[^>]*id="trackerResetConfirmBox"[\s\S]*?<\/div>\s*<\/div>/);
  assert.ok(resetBoxMatch, "tracker.html must include #trackerResetConfirmBox");
  assert.match(resetBoxMatch[0], /id="trackerResetBackupBtn"/, "#trackerResetConfirmBox must include #trackerResetBackupBtn export shortcut");
});
