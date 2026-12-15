// Lazy ES module: backup

import {
  $,
  coreHooks,
  lazyHooks,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  PROGRESS_MAX_DAYS,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  RECENT_SEARCHES_KEY,
  RECENT_SEARCHES_MAX_ITEMS,
  isPlainQadaObject,
  cloneQadaMap,
  normalizeQadaLedger,
  getQadaTotals,
  TIMER_FILTERS_STORAGE_KEY,
  normalizeTimerFilters,
  loadTimerFilters,
  normalizeAlertPrefs,
  loadAlertPrefs,
  RECENT_READS_MAX_ITEMS,
  readOnlineGeocodingEnabled,
  parseSavedLocationRecord,
  readSavedLocation,
  WORSHIP_TOGGLES,
  state,
  ic,
  announceStatus,
  TASBIH_PRESETS,
  loadTasbihState,
  isSafeObjectKey,
  toPlainObject,
  formatArCount,
  formatGregorianTimestampAr,
  copyTextFallback
} from "./state.js";

const toast = (...args) => coreHooks.toast(...args);
const applyTheme = (...args) => coreHooks.applyTheme(...args);
const applyContrast = (...args) => coreHooks.applyContrast(...args);
const syncAlertPrefsUI = (...args) => coreHooks.syncAlertPrefsUI(...args);
const loadProgressStore = (...args) => coreHooks.loadProgressStore(...args);
const mergeStationRecord = (...args) => coreHooks.mergeStationRecord(...args);
const migrateLegacyDailyLogKeys = (...args) => coreHooks.migrateLegacyDailyLogKeys(...args);
const pruneDailyLog = (...args) => coreHooks.pruneDailyLog(...args);
const loadDailyLog = (...args) => coreHooks.loadDailyLog(...args);
const isValidHijriDateKey = (...args) => coreHooks.isValidHijriDateKey?.(...args);
const isLegacyGregorianDateKey = (...args) => coreHooks.isLegacyGregorianDateKey?.(...args);
const mergeWorshipDayEntries = (...args) => coreHooks.mergeWorshipDayEntries(...args);
const migrateLegacyWorshipHistoryKeys = (...args) => coreHooks.migrateLegacyWorshipHistoryKeys(...args);
const pruneWorshipHistory = (...args) => coreHooks.pruneWorshipHistory(...args);
const loadWorshipHistory = (...args) => coreHooks.loadWorshipHistory(...args);
const loadHijriDate = (...args) => coreHooks.loadHijriDate(...args);
const syncLocationUI = (...args) => coreHooks.syncLocationUI(...args);
const normalizeCalcSettings = (...args) => coreHooks.normalizeCalcSettings(...args);
const readCalcSettings = (...args) => coreHooks.readCalcSettings(...args);
const renderWorshipTimes = (...args) => coreHooks.renderWorshipTimes(...args);
const renderCalendar = (...args) => coreHooks.renderCalendar(...args);
const renderDayOccasions = (...args) => coreHooks.renderDayOccasions(...args);
const refreshCalendarTools = (...args) => coreHooks.refreshCalendarTools?.(...args);
const showModal = (...args) => coreHooks.showModal(...args);
const resetSharedModalState = (...args) => coreHooks.resetSharedModalState(...args);
const closeModal = (...args) => coreHooks.closeModal(...args);
const clampReaderFontSize = (...args) => coreHooks.clampReaderFontSize(...args);
const normalizeReaderLineHeight = (...args) => coreHooks.normalizeReaderLineHeight(...args);
const normalizeBookmarksList = (...args) => coreHooks.normalizeBookmarksList(...args);
const normalizeCollectionsStore = (...args) => coreHooks.normalizeCollectionsStore(...args);
const pruneReadingProgressMap = (...args) => coreHooks.pruneReadingProgressMap(...args);
const loadReaderPrefs = (...args) => coreHooks.loadReaderPrefs(...args);
const renderTasbihUI = (...args) => coreHooks.renderTasbihUI(...args);
const renderTrackerTab = (...args) => coreHooks.renderTrackerTab(...args);
const renderLibraryTab = (...args) => coreHooks.renderLibraryTab(...args);

/* Portable Backup & Restore Engine */
const BACKUP_SCHEMA_VERSION = 1;
const BACKUP_CODE_MAX_BYTES = 32 * 1024;
const BACKUP_IMPORT_MAX_RAW_CHARS = 2 * 1024 * 1024;
const BACKUP_DECOMPRESSED_MAX_BYTES = 4 * 1024 * 1024;
const BACKUP_SIZE_LIMIT_ERROR_CODE = "BACKUP_SIZE_LIMIT_EXCEEDED";
const BACKUP_ENC_VERSION_V1 = 1;
const BACKUP_ENC_VERSION_V2 = 2;
const BACKUP_PBKDF2_ITERATIONS_V1 = 100000;
const BACKUP_PBKDF2_ITERATIONS_V2 = 600000;

function createBackupSizeLimitError(message) {
  const err = new Error(message || "حجم النسخة الاحتياطية يتجاوز الحد الأقصى المسموح به. لم يتم تعديل بياناتك.");
  err.code = BACKUP_SIZE_LIMIT_ERROR_CODE;
  return err;
}
const BACKUP_PREFIX_GZ = "AMLI1:GZ:";
const BACKUP_PREFIX_RAW = "AMLI1:RAW:";
const BACKUP_PREFIX_ENC = "AMLI1:ENC:";
const BACKUP_HANDLE_DB_NAME = "mafatih_backup_handles_v1";
const BACKUP_HANDLE_STORE_NAME = "handles";
const BACKUP_HANDLE_KEY = "linked_backup_file";
const BACKUP_ROLLBACK_SESSION_KEY = "mafatih_backup_rollback_v1";
let lastRestoreRollbackSnapshot = null;

const BACKUP_ALLOWED_KEYS = Object.freeze([
  "mafatih_progress_v1",
  "mafatih_daily_log",
  "mafatih_worship_history",
  "mafatih_excused_pause_active",
  "mafatih_qada_ledger",
  "mafatih_tasbih_state",
  "mafatih_timer_filters_v1",
  "mafatih_recent_searches_v1",
  "mafatih_hijri_offset",
  "mafatih_reader_font_size",
  "mafatih_reader_prefs",
  "mafatih_bookmarks",
  "mafatih_collections",
  "mafatih_reading_progress",
  "mafatih_recent_reads",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings",
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);

const BACKUP_ALLOWED_KEY_SET = new Set(BACKUP_ALLOWED_KEYS);
const BACKUP_JSON_KEY_SET = new Set([
  "mafatih_progress_v1",
  "mafatih_daily_log",
  "mafatih_worship_history",
  "mafatih_qada_ledger",
  "mafatih_tasbih_state",
  "mafatih_timer_filters_v1",
  "mafatih_recent_searches_v1",
  "mafatih_reader_prefs",
  "mafatih_bookmarks",
  "mafatih_collections",
  "mafatih_reading_progress",
  "mafatih_recent_reads",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings"
]);

const BACKUP_SETTINGS_KEY_SET = new Set([
  "mafatih_timer_filters_v1",
  "mafatih_hijri_offset",
  "mafatih_reader_font_size",
  "mafatih_reader_prefs",
  "mafatih_alert_prefs_v1",
  "mafatih_location",
  "mafatih_location_settings",
  "mafatih_calc_settings",
  "mafatih_theme",
  "mafatih_contrast",
  "mafatih_shuruq",
  "mafatih_asr_fadila",
  "mafatih_isha_opt"
]);

function getBackupFilename(now = new Date()) {
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `amli-backup-${yyyy}-${mm}-${dd}.json`;
}

function buildBackupEnvelope(now = new Date()) {
  if (typeof coreHooks.flushPendingTasbihPersistence === "function") {
    coreHooks.flushPendingTasbihPersistence(now);
  }
  const d = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const data = {};
  if (typeof localStorage !== "undefined") {
    for (const key of BACKUP_ALLOWED_KEYS) {
      let raw = null;
      try {
        raw = localStorage.getItem(key);
      } catch {
        raw = null;
      }
      if (raw === null || raw === undefined) continue;
      if (BACKUP_JSON_KEY_SET.has(key)) {
        try {
          data[key] = JSON.parse(raw);
        } catch {}
      } else {
        data[key] = String(raw);
      }
    }
  }
  return {
    app: "amli",
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: d.toISOString(),
    data
  };
}

function bytesToBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  const b64 = typeof btoa === "function"
    ? btoa(binary)
    : Buffer.from(arr).toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str) {
  if (typeof str !== "string" || !str.length || !/^[A-Za-z0-9\-_]+$/.test(str)) {
    throw new Error("رمز النسخة الاحتياطية غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  if (typeof atob === "function") {
    let binary;
    try {
      binary = atob(padded);
    } catch {
      throw new Error("رمز النسخة الاحتياطية غير صالح أو تالف. لم يتم تعديل بياناتك.");
    }
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(padded, "base64"));
}

async function transformBytesWithStream(bytes, stream, maxOutputBytes = Infinity) {
  const limit = Number.isFinite(maxOutputBytes) && maxOutputBytes > 0 ? maxOutputBytes : Infinity;
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  let writeError = null;
  const writePromise = writer.write(bytes)
    .then(() => writer.close())
    .catch(err => {
      writeError = err;
    });
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > limit) {
          throw createBackupSizeLimitError(
            "حجم بيانات النسخة الاحتياطية بعد فك الضغط يتجاوز الحد الأقصى المسموح به (4 ميجابايت). لم يتم تعديل بياناتك."
          );
        }
        chunks.push(value);
      }
    }
    await writePromise;
    if (writeError) throw writeError;
  } catch (err) {
    writePromise.catch(() => {});
    await Promise.allSettled([
      reader.cancel(),
      writer.abort()
    ]);
    throw err;
  } finally {
    try { reader.releaseLock(); } catch {}
    try { writer.releaseLock(); } catch {}
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function gzipBytes(bytes) {
  if (typeof CompressionStream !== "function") return null;
  const cs = new CompressionStream("gzip");
  return transformBytesWithStream(bytes, cs);
}

async function gunzipBytes(bytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("هذا المتصفح لا يدعم فك ضغط رمز النسخة الاحتياطية؛ يرجى استيراد ملف JSON بدلاً من ذلك.");
  }
  try {
    const ds = new DecompressionStream("gzip");
    return await transformBytesWithStream(bytes, ds, BACKUP_DECOMPRESSED_MAX_BYTES);
  } catch (err) {
    if (err && err.code === BACKUP_SIZE_LIMIT_ERROR_CODE) {
      throw err;
    }
    throw new Error("تعذر فك ضغط رمز النسخة الاحتياطية؛ قد يكون الرمز ناقصاً أو تالفاً. لم يتم تعديل بياناتك.");
  }
}

function getBackupCrypto() {
  if (typeof crypto !== "undefined" && crypto && crypto.subtle && typeof crypto.getRandomValues === "function") {
    return crypto;
  }
  return null;
}

async function deriveBackupAesKey(cryptoApi, passphrase, salt, usages, iterations = BACKUP_PBKDF2_ITERATIONS_V2) {
  const enc = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoApi.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256"
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    usages
  );
}

async function encryptBackupBytes(payloadBytes, isCompressed, passphrase) {
  const cryptoApi = getBackupCrypto();
  if (!cryptoApi) {
    throw new Error("التشفير بكلمة مرور يتطلب اتصالاً آمناً (HTTPS).");
  }
  const salt = cryptoApi.getRandomValues(new Uint8Array(16));
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const headerBytes = new Uint8Array(18);
  headerBytes[0] = BACKUP_ENC_VERSION_V2;
  headerBytes[1] = isCompressed ? 1 : 0;
  headerBytes.set(salt, 2);
  const aesKey = await deriveBackupAesKey(cryptoApi, passphrase, salt, ["encrypt"], BACKUP_PBKDF2_ITERATIONS_V2);
  const cipherBuf = await cryptoApi.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: headerBytes },
    aesKey,
    payloadBytes
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const packed = new Uint8Array(headerBytes.length + iv.length + cipherBytes.length);
  packed.set(headerBytes, 0);
  packed.set(iv, 18);
  packed.set(cipherBytes, 30);
  return packed;
}

async function decryptBackupBytes(packedBytes, passphrase) {
  const cryptoApi = getBackupCrypto();
  if (!cryptoApi) {
    throw new Error("فك التشفير بكلمة مرور يتطلب اتصالاً آمناً (HTTPS).");
  }
  if (!(packedBytes instanceof Uint8Array) || packedBytes.length < 46) {
    throw new Error("رمز النسخة الاحتياطية المشفر غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const version = packedBytes[0];
  if (version !== BACKUP_ENC_VERSION_V1 && version !== BACKUP_ENC_VERSION_V2) {
    throw new Error("رمز النسخة الاحتياطية المشفر غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  if (version === BACKUP_ENC_VERSION_V2 && (packedBytes[1] & ~1) !== 0) {
    throw new Error("رمز النسخة الاحتياطية المشفر غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const isCompressed = (packedBytes[1] & 1) === 1;
  const salt = packedBytes.subarray(2, 18);
  const iv = packedBytes.subarray(18, 30);
  const ciphertext = packedBytes.subarray(30);
  const iterations = version === BACKUP_ENC_VERSION_V2 ? BACKUP_PBKDF2_ITERATIONS_V2 : BACKUP_PBKDF2_ITERATIONS_V1;
  const decryptParams = version === BACKUP_ENC_VERSION_V2
    ? { name: "AES-GCM", iv, additionalData: packedBytes.subarray(0, 18) }
    : { name: "AES-GCM", iv };
  try {
    const aesKey = await deriveBackupAesKey(cryptoApi, passphrase, salt, ["decrypt"], iterations);
    const plainBuf = await cryptoApi.subtle.decrypt(
      decryptParams,
      aesKey,
      ciphertext
    );
    return {
      bytes: new Uint8Array(plainBuf),
      compressed: isCompressed
    };
  } catch {
    throw new Error("كلمة المرور غير صحيحة أو رمز النسخة الاحتياطية تالف. لم يتم تعديل بياناتك.");
  }
}

async function encodePortableBackupCode(envelope, passphrase = "") {
  const jsonStr = JSON.stringify(envelope);
  const rawBytes = new TextEncoder().encode(jsonStr);
  let payloadBytes = rawBytes;
  let compressed = false;
  try {
    const gz = await gzipBytes(rawBytes);
    if (gz && gz.length > 0) {
      payloadBytes = gz;
      compressed = true;
    }
  } catch {
    payloadBytes = rawBytes;
    compressed = false;
  }

  const pwd = typeof passphrase === "string" ? passphrase : "";
  let code = "";
  let encrypted = false;
  if (pwd.length > 0) {
    const packed = await encryptBackupBytes(payloadBytes, compressed, pwd);
    code = BACKUP_PREFIX_ENC + bytesToBase64Url(packed);
    encrypted = true;
  } else {
    code = (compressed ? BACKUP_PREFIX_GZ : BACKUP_PREFIX_RAW) + bytesToBase64Url(payloadBytes);
  }

  const byteLength = code.length;
  return {
    code,
    byteLength,
    exceedsLimit: byteLength > BACKUP_CODE_MAX_BYTES,
    compressed,
    encrypted
  };
}

async function decodePortableBackupCode(rawInput, passphrase = "") {
  if (typeof rawInput === "string" && rawInput.length > BACKUP_IMPORT_MAX_RAW_CHARS) {
    throw createBackupSizeLimitError(
      "حجم رمز أو ملف النسخة الاحتياطية يتجاوز الحد الأقصى المسموح به (2 ميجابايت). لم يتم تعديل بياناتك."
    );
  }
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    throw new Error("يرجى لصق رمز النسخة الاحتياطية أو اختيار ملف JSON أولاً.");
  }

  if (trimmed.startsWith("{")) {
    try {
      return { needsPassphrase: false, envelope: JSON.parse(trimmed) };
    } catch {
      throw new Error("تعذر قراءة ملف JSON؛ تأكد من سلامة الملف. لم يتم تعديل بياناتك.");
    }
  }

  const compact = trimmed.replace(/\s+/g, "");
  let payloadBytes = null;
  let compressed = false;

  if (compact.startsWith(BACKUP_PREFIX_ENC)) {
    const pwd = typeof passphrase === "string" ? passphrase : "";
    if (!pwd.length) {
      return { needsPassphrase: true, envelope: null };
    }
    const packed = base64UrlToBytes(compact.slice(BACKUP_PREFIX_ENC.length));
    const decrypted = await decryptBackupBytes(packed, pwd);
    payloadBytes = decrypted.bytes;
    compressed = decrypted.compressed;
  } else if (compact.startsWith(BACKUP_PREFIX_GZ)) {
    payloadBytes = base64UrlToBytes(compact.slice(BACKUP_PREFIX_GZ.length));
    compressed = true;
  } else if (compact.startsWith(BACKUP_PREFIX_RAW)) {
    payloadBytes = base64UrlToBytes(compact.slice(BACKUP_PREFIX_RAW.length));
    compressed = false;
  } else {
    throw new Error("صيغة رمز النسخة الاحتياطية غير معروفة. يجب أن يبدأ الرمز بـ AMLI1 أو يكون ملف JSON صالحاً.");
  }

  const jsonBytes = compressed ? await gunzipBytes(payloadBytes) : payloadBytes;
  let jsonText = "";
  try {
    jsonText = new TextDecoder("utf-8", { fatal: true }).decode(jsonBytes);
  } catch {
    throw new Error("بيانات النسخة الاحتياطية تالفة ولا يمكن قراءتها. لم يتم تعديل بياناتك.");
  }
  try {
    return { needsPassphrase: false, envelope: JSON.parse(jsonText) };
  } catch {
    throw new Error("تعذر تحليل بيانات النسخة الاحتياطية؛ قد يكون الرمز تالفاً. لم يتم تعديل بياناتك.");
  }
}

function parseJsonValueIfString(val) {
  if (typeof val === "string") {
    try {
      return JSON.parse(val);
    } catch {
      return null;
    }
  }
  return val;
}

function normalizeTasbihBackupValue(raw) {
  const obj = parseJsonValueIfString(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const presets = typeof TASBIH_PRESETS === "object" && TASBIH_PRESETS ? TASBIH_PRESETS : null;
  const customPresets = [];
  if (Array.isArray(obj.customPresets)) {
    const seen = new Set();
    for (let i = 0; i < obj.customPresets.length && customPresets.length < 20; i++) {
      const item = obj.customPresets[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const label = typeof item.label === "string" ? item.label.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      if (!label) continue;
      const target = Number.isInteger(item.target) && item.target >= 1 && item.target <= 10000 ? item.target : null;
      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      const id = /^custom:[a-z0-9_-]{1,40}$/i.test(rawId) ? rawId : `custom:dhikr_${customPresets.length + 1}`;
      if (seen.has(id)) continue;
      seen.add(id);
      customPresets.push({ id, label, target });
    }
  }
  const isSavedCustom = typeof obj.presetId === "string" && customPresets.some(p => p.id === obj.presetId);
  const presetId = typeof obj.presetId === "string" && (!presets || Object.hasOwn(presets, obj.presetId) || isSavedCustom)
    ? obj.presetId
    : "zahra";
  const stage = Number.isInteger(obj.stage) && obj.stage >= 0 ? obj.stage : 0;
  const count = Number.isInteger(obj.count) && obj.count >= 0 ? obj.count : 0;
  const completed = Boolean(obj.completed);
  const customTarget = Number.isInteger(obj.customTarget) && obj.customTarget > 0 && obj.customTarget <= 10000 ? obj.customTarget : null;
  const haptic = typeof obj.haptic === "boolean" ? obj.haptic : true;
  const sound = obj.sound === true;
  const fullAreaTap = obj.fullAreaTap === true;
  const customLabel = typeof obj.customLabel === "string" ? obj.customLabel.replace(/\s+/g, " ").trim().slice(0, 60) : "";
  const presetProgress = {};
  if (obj.presetProgress && typeof obj.presetProgress === "object" && !Array.isArray(obj.presetProgress)) {
    const validCustomIds = new Set(customPresets.map(p => p.id));
    for (const key of Object.keys(obj.presetProgress)) {
      if (!isSafeObjectKey(key)) continue;
      if ((presets && !Object.hasOwn(presets, key)) && !validCustomIds.has(key)) continue;
      const entry = obj.presetProgress[key];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      presetProgress[key] = {
        stage: Number.isInteger(entry.stage) && entry.stage >= 0 ? entry.stage : 0,
        count: Number.isInteger(entry.count) && entry.count >= 0 ? entry.count : 0,
        completed: Boolean(entry.completed)
      };
    }
  }
  presetProgress[presetId] = { stage, count, completed };
  return { presetId, stage, count, completed, customTarget, haptic, sound, fullAreaTap, customLabel, customPresets, presetProgress };
}

function normalizeLocationSettingsBackupValue(raw) {
  const obj = parseJsonValueIfString(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const out = { version: 1 };
  if (typeof parseSavedLocationRecord === "function") {
    const loc = parseSavedLocationRecord(obj, obj.source);
    if (loc) {
      out.lat = loc.lat;
      out.lng = loc.lng;
      out.cityAr = loc.cityAr;
      out.countryAr = loc.countryAr;
      out.tz = loc.tz;
      out.source = loc.source;
    }
  }
  if (typeof obj.onlineGeocodingEnabled === "boolean") {
    out.onlineGeocodingEnabled = obj.onlineGeocodingEnabled;
  }
  if (typeof obj.method === "string" && typeof normalizeCalcSettings === "function") {
    const calc = normalizeCalcSettings(obj);
    out.method = calc.method;
    out.customAngles = calc.customAngles;
    out.highLatitudeRule = calc.highLatitudeRule;
    out.madhab = calc.madhab;
    out.adjustments = calc.adjustments;
  }
  return Object.keys(out).length > 1 ? out : null;
}

function isValidBackupDateKey(dateKey) {
  if (!isSafeObjectKey(dateKey)) return false;
  if (typeof coreHooks.isValidHijriDateKey === "function" && isValidHijriDateKey(dateKey)) {
    return true;
  }
  if (typeof coreHooks.isLegacyGregorianDateKey === "function" && isLegacyGregorianDateKey(dateKey)) {
    return true;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  if (year >= 1300 && year < 1900) return day <= 30;
  if (year >= 1900) return day <= 31;
  return false;
}

function pruneProgressStore(rawStore, maxDays = PROGRESS_MAX_DAYS) {
  if (!rawStore || typeof rawStore !== "object" || Array.isArray(rawStore)) return {};
  const validKeys = Object.keys(rawStore).filter(isValidBackupDateKey).sort();
  const limit = Number.isInteger(maxDays) && maxDays > 0 ? maxDays : 60;
  const keptKeys = validKeys.length > limit ? validKeys.slice(-limit) : validKeys;
  const cleaned = Object.create(null);
  for (const dateKey of keptKeys) {
    const dayMap = rawStore[dateKey];
    if (!dayMap || typeof dayMap !== "object" || Array.isArray(dayMap)) continue;
    const dayOut = Object.create(null);
    for (const itemId of Object.keys(dayMap)) {
      if (!isSafeObjectKey(itemId)) continue;
      const rec = dayMap[itemId];
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
      const steps = Array.isArray(rec.steps)
        ? Array.from(new Set(rec.steps.map(Number).filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b)
        : [];
      dayOut[itemId] = {
        done: Boolean(rec.done),
        steps
      };
    }
    if (Object.keys(dayOut).length > 0) {
      cleaned[dateKey] = toPlainObject(dayOut);
    }
  }
  return toPlainObject(cleaned);
}

function normalizeRecentSearchesList(rawArr) {
  if (!Array.isArray(rawArr)) return [];
  const normFn = typeof coreHooks.normArSearch === "function"
    ? coreHooks.normArSearch
    : s => String(s || "").trim().toLowerCase();
  const seen = new Set();
  const out = [];
  for (let i = 0; i < rawArr.length; i++) {
    const q = typeof rawArr[i] === "string" ? rawArr[i].trim() : "";
    const norm = normFn(q);
    if (!q || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(q);
    if (out.length >= RECENT_SEARCHES_MAX_ITEMS) break;
  }
  return out;
}

function normalizeTimerFiltersBackupValue(raw) {
  const obj = parseJsonValueIfString(raw);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
  const norm = normalizeTimerFilters(obj);
  return {
    nightPrayer: Boolean(norm.nightPrayer),
    nawafil: Boolean(norm.nawafil),
    taqibat: Boolean(norm.taqibat),
    adhkar: Boolean(norm.adhkar),
    nightPrayerBeforeNawafil: Boolean(norm.nightPrayerBeforeNawafil)
  };
}

function isStandaloneQadaPayload(obj) {
  if (!isPlainQadaObject(obj)) return false;
  if (obj.schemaVersion !== undefined) return false;
  if (obj.version !== 1) return false;
  return isPlainQadaObject(obj.counts) && isPlainQadaObject(obj.baselines);
}

function normalizeBackupKeyValue(key, rawVal, now = new Date()) {
  if (!BACKUP_ALLOWED_KEY_SET.has(key) || rawVal === null || rawVal === undefined) return undefined;

  if (key === "mafatih_progress_v1") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return pruneProgressStore(obj);
  }
  if (key === "mafatih_daily_log") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const migrated = typeof migrateLegacyDailyLogKeys === "function" ? migrateLegacyDailyLogKeys(obj) : obj;
    return typeof pruneDailyLog === "function" ? pruneDailyLog(migrated, now) : migrated;
  }
  if (key === "mafatih_worship_history") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const migrated = typeof migrateLegacyWorshipHistoryKeys === "function" ? migrateLegacyWorshipHistoryKeys(obj) : obj;
    return typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(migrated, now) : migrated;
  }
  if (key === QADA_LEDGER_KEY) {
    const obj = parseJsonValueIfString(rawVal);
    if (!isPlainQadaObject(obj)) return undefined;
    return normalizeQadaLedger(obj);
  }
  if (key === "mafatih_tasbih_state") {
    const norm = normalizeTasbihBackupValue(rawVal);
    return norm || undefined;
  }
  if (key === TIMER_FILTERS_STORAGE_KEY) {
    return normalizeTimerFiltersBackupValue(rawVal);
  }
  if (key === RECENT_SEARCHES_KEY) {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    return normalizeRecentSearchesList(arr);
  }
  if (key === "mafatih_hijri_offset") {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    const min = typeof HIJRI_OFFSET_MIN === "number" ? HIJRI_OFFSET_MIN : -36500;
    const max = typeof HIJRI_OFFSET_MAX === "number" ? HIJRI_OFFSET_MAX : 36500;
    const clamped = Math.max(min, Math.min(max, Math.round(num)));
    return String(clamped);
  }
  if (key === "mafatih_reader_font_size") {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    const clamped = typeof clampReaderFontSize === "function"
      ? clampReaderFontSize(num)
      : Math.max(14, Math.min(30, Math.round(num)));
    return String(clamped);
  }
  if (key === "mafatih_reader_prefs") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    const fontSize = typeof clampReaderFontSize === "function"
      ? clampReaderFontSize(obj.fontSize ?? 17)
      : Math.max(14, Math.min(30, Math.round(Number(obj.fontSize) || 17)));
    const lineHeight = typeof normalizeReaderLineHeight === "function"
      ? normalizeReaderLineHeight(obj.lineHeight ?? 2.15)
      : ([1.8, 2.15, 2.5].includes(Number(obj.lineHeight)) ? Number(obj.lineHeight) : 2.15);
    const out = { fontSize, lineHeight, sepia: Boolean(obj.sepia) };
    if (typeof obj.showTashkeel === "boolean") out.showTashkeel = obj.showTashkeel;
    return out;
  }
  if (key === "mafatih_bookmarks") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    return typeof normalizeBookmarksList === "function"
      ? normalizeBookmarksList(arr)
      : Array.from(new Set(arr.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  }
  if (key === "mafatih_collections") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    return typeof normalizeCollectionsStore === "function"
      ? normalizeCollectionsStore(arr, [])
      : arr;
  }
  if (key === "mafatih_reading_progress") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof pruneReadingProgressMap === "function"
      ? pruneReadingProgressMap(obj)
      : mergeReadingProgressMaps(null, obj);
  }
  if (key === "mafatih_recent_reads") {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    const maxItems = typeof RECENT_READS_MAX_ITEMS === "number" ? RECENT_READS_MAX_ITEMS : 24;
    const seen = new Set();
    const cleaned = [];
    for (const r of arr) {
      if (!r || typeof r !== "object") continue;
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
      seen.add(id);
      const rawTs = r.updatedAt !== undefined ? r.updatedAt : r.ts;
      const parsedTs = rawTs !== null && rawTs !== "" ? Number(rawTs) : NaN;
      const updatedAt = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : Date.now();
      cleaned.push({ id, updatedAt });
      if (cleaned.length >= maxItems) break;
    }
    return cleaned;
  }
  if (key === "mafatih_alert_prefs_v1") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof normalizeAlertPrefs === "function" ? normalizeAlertPrefs(obj) : obj;
  }
  if (key === "mafatih_location") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    if (typeof parseSavedLocationRecord === "function") {
      const rec = parseSavedLocationRecord(obj, obj.source);
      if (!rec) return undefined;
      return {
        lat: rec.lat,
        lng: rec.lng,
        cityAr: rec.cityAr,
        countryAr: rec.countryAr,
        tz: rec.tz,
        source: rec.source
      };
    }
    return obj;
  }
  if (key === "mafatih_location_settings") {
    const norm = normalizeLocationSettingsBackupValue(rawVal);
    return norm || undefined;
  }
  if (key === "mafatih_calc_settings") {
    const obj = parseJsonValueIfString(rawVal);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return undefined;
    return typeof normalizeCalcSettings === "function" ? normalizeCalcSettings(obj) : obj;
  }
  if (key === "mafatih_theme") {
    const v = String(rawVal).trim();
    return v === "dark" || v === "light" ? v : undefined;
  }
  if (key === "mafatih_contrast") {
    const v = String(rawVal).trim();
    return v === "high" || v === "normal" ? v : undefined;
  }
  if (key === "mafatih_shuruq" || key === "mafatih_asr_fadila" || key === "mafatih_isha_opt" || key === "mafatih_excused_pause_active") {
    const v = String(rawVal).trim();
    return v === "1" || v === "0" || v === "true" || v === "false" ? (v === "1" || v === "true" ? "1" : "0") : undefined;
  }
  return undefined;
}

function validateAndNormalizeBackupEnvelope(envelope, now = new Date()) {
  if (!envelope || typeof envelope !== "object" || Array.isArray(envelope)) {
    throw new Error("بنية النسخة الاحتياطية غير صالحة. لم يتم تعديل بياناتك.");
  }
  let sourceEnvelope = envelope;
  let isStandaloneQada = false;
  if (isStandaloneQadaPayload(envelope)) {
    isStandaloneQada = true;
    sourceEnvelope = {
      app: "amli",
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: typeof envelope.exportedAt === "string" ? envelope.exportedAt : null,
      data: {
        [QADA_LEDGER_KEY]: envelope
      }
    };
  }
  if (sourceEnvelope.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error("إصدار النسخة الاحتياطية غير مدعوم. لم يتم تعديل بياناتك.");
  }
  const hasData = sourceEnvelope.data !== undefined && sourceEnvelope.data !== null;
  const rawPayload = hasData
    ? (typeof sourceEnvelope.data === "object" && !Array.isArray(sourceEnvelope.data) ? sourceEnvelope.data : null)
    : (sourceEnvelope.keys && typeof sourceEnvelope.keys === "object" && !Array.isArray(sourceEnvelope.keys) ? sourceEnvelope.keys : null);
  if (!rawPayload) {
    throw new Error("النسخة الاحتياطية لا تحتوي على قسم البيانات المطلوب. لم يتم تعديل بياناتك.");
  }

  const normalizedData = {};
  let ignoredKeysCount = 0;
  for (const key of Object.keys(rawPayload)) {
    if (!BACKUP_ALLOWED_KEY_SET.has(key)) {
      ignoredKeysCount += 1;
      continue;
    }
    const normalizedVal = normalizeBackupKeyValue(key, rawPayload[key], now);
    if (normalizedVal !== undefined) {
      normalizedData[key] = normalizedVal;
    }
  }

  const totalKeys = Object.keys(normalizedData).length;
  if (totalKeys === 0) {
    throw new Error("النسخة الاحتياطية لا تحتوي على بيانات صالحة للاستعادة. لم يتم تعديل بياناتك.");
  }

  const worshipDays = normalizedData.mafatih_worship_history
    ? Object.keys(normalizedData.mafatih_worship_history).length
    : 0;
  const dailyLogDays = normalizedData.mafatih_daily_log
    ? Object.keys(normalizedData.mafatih_daily_log).length
    : 0;
  const progressDays = normalizedData.mafatih_progress_v1
    ? Object.keys(normalizedData.mafatih_progress_v1).length
    : 0;
  const qadaTotals = normalizedData[QADA_LEDGER_KEY]
    ? getQadaTotals(normalizedData[QADA_LEDGER_KEY])
    : null;
  const qadaRemainingTotal = qadaTotals ? qadaTotals.grandTotal : 0;
  const bookmarkIdSet = new Set();
  if (Array.isArray(normalizedData.mafatih_bookmarks)) {
    normalizedData.mafatih_bookmarks.forEach(id => bookmarkIdSet.add(Number(id)));
  }
  if (Array.isArray(normalizedData.mafatih_collections)) {
    normalizedData.mafatih_collections.forEach(col => {
      if (col && Array.isArray(col.items)) col.items.forEach(id => bookmarkIdSet.add(Number(id)));
    });
  }
  const collectionsCount = Array.isArray(normalizedData.mafatih_collections)
    ? normalizedData.mafatih_collections.length
    : 0;
  const readingProgressCount = normalizedData.mafatih_reading_progress
    ? Object.keys(normalizedData.mafatih_reading_progress).length
    : 0;
  let settingsCount = 0;
  for (const k of Object.keys(normalizedData)) {
    if (BACKUP_SETTINGS_KEY_SET.has(k)) settingsCount += 1;
  }

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof sourceEnvelope.exportedAt === "string" ? sourceEnvelope.exportedAt : null,
    isStandaloneQada,
    data: normalizedData,
    counts: {
      worshipDays,
      dailyLogDays,
      progressDays,
      qadaRemainingTotal,
      hasQada: Boolean(qadaTotals),
      bookmarksCount: bookmarkIdSet.size,
      collectionsCount,
      readingProgressCount,
      settingsCount,
      totalKeys,
      ignoredKeysCount
    }
  };
}

function readLocalJsonForMerge(key, fallback) {
  if (typeof localStorage === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function mergeProgressStores(existing, incoming) {
  const out = Object.create(null);
  const addStore = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const dateKey of Object.keys(src)) {
      if (!isValidBackupDateKey(dateKey)) continue;
      const dayMap = src[dateKey];
      if (!dayMap || typeof dayMap !== "object" || Array.isArray(dayMap)) continue;
      for (const itemId of Object.keys(dayMap)) {
        if (!isSafeObjectKey(itemId)) continue;
        const rec = dayMap[itemId];
        if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
        if (!out[dateKey]) out[dateKey] = Object.create(null);
        const prev = out[dateKey][itemId];
        if (!prev) {
          out[dateKey][itemId] = {
            done: Boolean(rec.done),
            steps: Array.isArray(rec.steps) ? Array.from(new Set(rec.steps.map(Number).filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b) : []
          };
        } else {
          const stepSet = new Set([
            ...(Array.isArray(prev.steps) ? prev.steps : []),
            ...(Array.isArray(rec.steps) ? rec.steps.map(Number).filter(n => Number.isInteger(n) && n >= 0) : [])
          ]);
          out[dateKey][itemId] = {
            done: Boolean(prev.done || rec.done),
            steps: Array.from(stepSet).sort((a, b) => a - b)
          };
        }
      }
    }
  };
  addStore(existing);
  addStore(incoming);
  return pruneProgressStore(out);
}

function mergeDailyLogs(existing, incoming, now = new Date()) {
  const out = Object.create(null);
  const addLog = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const dateKey of Object.keys(src)) {
      if (!isValidBackupDateKey(dateKey)) continue;
      const dayMap = src[dateKey];
      if (!dayMap || typeof dayMap !== "object" || Array.isArray(dayMap)) continue;
      for (const stId of Object.keys(dayMap)) {
        if (!isSafeObjectKey(stId)) continue;
        const existingDay = out[dateKey];
        if (typeof mergeStationRecord === "function") {
          const merged = mergeStationRecord(existingDay ? existingDay[stId] : undefined, dayMap[stId]);
          if (merged) {
            if (!out[dateKey]) out[dateKey] = Object.create(null);
            out[dateKey][stId] = merged;
          }
        } else if (dayMap[stId]) {
          if (!out[dateKey]) out[dateKey] = Object.create(null);
          out[dateKey][stId] = dayMap[stId];
        }
      }
    }
  };
  addLog(existing);
  addLog(incoming);
  const plain = {};
  for (const dateKey of Object.keys(out)) {
    if (!isSafeObjectKey(dateKey)) continue;
    plain[dateKey] = toPlainObject(out[dateKey]);
  }
  return typeof pruneDailyLog === "function" ? pruneDailyLog(plain, now) : plain;
}

function mergeWorshipHistories(existing, incoming, now = new Date()) {
  const out = Object.create(null);
  const allKeys = new Set([
    ...(existing && typeof existing === "object" && !Array.isArray(existing) ? Object.keys(existing) : []),
    ...(incoming && typeof incoming === "object" && !Array.isArray(incoming) ? Object.keys(incoming) : [])
  ]);
  for (const dateKey of allKeys) {
    if (!isValidBackupDateKey(dateKey)) continue;
    const prevVal = existing && typeof existing === "object" && Object.hasOwn(existing, dateKey) ? existing[dateKey] : undefined;
    const nextVal = incoming && typeof incoming === "object" && Object.hasOwn(incoming, dateKey) ? incoming[dateKey] : undefined;
    if (typeof mergeWorshipDayEntries === "function") {
      const merged = mergeWorshipDayEntries(prevVal, nextVal);
      if (merged) out[dateKey] = merged;
    } else if (nextVal || prevVal) {
      out[dateKey] = nextVal || prevVal;
    }
  }
  const plain = toPlainObject(out);
  return typeof pruneWorshipHistory === "function" ? pruneWorshipHistory(plain, now) : plain;
}

function mergeCollectionsLists(existing, incoming) {
  const byId = new Map();
  const order = [];
  const addList = list => {
    if (!Array.isArray(list)) return;
    for (const col of list) {
      if (!col || typeof col !== "object" || !col.id) continue;
      const id = String(col.id);
      const items = Array.isArray(col.items) ? col.items.map(Number).filter(n => Number.isInteger(n) && n > 0) : [];
      if (!byId.has(id)) {
        const entry = {
          id,
          name: typeof col.name === "string" && col.name.trim() ? col.name.trim() : id,
          items: Array.from(new Set(items)),
          createdAt: Number(col.createdAt) || Date.now()
        };
        byId.set(id, entry);
        order.push(id);
      } else {
        const prev = byId.get(id);
        prev.items = Array.from(new Set([...prev.items, ...items]));
      }
    }
  };
  addList(existing);
  addList(incoming);
  const combined = order.map(id => byId.get(id));
  return typeof normalizeCollectionsStore === "function"
    ? normalizeCollectionsStore(combined, [])
    : combined;
}

function mergeReadingProgressMaps(existing, incoming) {
  const out = Object.create(null);
  const addMap = src => {
    if (!src || typeof src !== "object" || Array.isArray(src)) return;
    for (const key of Object.keys(src)) {
      if (!isSafeObjectKey(key)) continue;
      const rec = src[key];
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
      const prev = out[key];
      const recTs = Number(rec.updatedAt) || 0;
      const prevTs = prev ? (Number(prev.updatedAt) || 0) : -1;
      if (!prev || recTs >= prevTs) {
        out[key] = rec;
      }
    }
  };
  addMap(existing);
  addMap(incoming);
  const plain = toPlainObject(out);
  return typeof pruneReadingProgressMap === "function" ? pruneReadingProgressMap(plain) : plain;
}

function mergeRecentReadsLists(existing, incoming) {
  const maxItems = typeof RECENT_READS_MAX_ITEMS === "number" ? RECENT_READS_MAX_ITEMS : 24;
  const byId = new Map();
  const addList = list => {
    if (!Array.isArray(list)) return;
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const id = Number(r.id);
      if (!Number.isInteger(id) || id <= 0) continue;
      const rawTs = r.updatedAt !== undefined ? r.updatedAt : r.ts;
      const parsedTs = rawTs !== null && rawTs !== "" ? Number(rawTs) : NaN;
      const updatedAt = Number.isFinite(parsedTs) ? parsedTs : 0;
      const prev = byId.get(id);
      if (!prev || updatedAt >= prev.updatedAt) {
        byId.set(id, { id, updatedAt });
      }
    }
  };
  addList(existing);
  addList(incoming);
  return Array.from(byId.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, maxItems);
}

function mergeQadaLedgers(existingRaw, incomingRaw, now = new Date()) {
  const existing = normalizeQadaLedger(existingRaw);
  const incoming = normalizeQadaLedger(incomingRaw);
  const existingTotal = getQadaTotals(existing).grandTotal;
  const incomingTotal = getQadaTotals(incoming).grandTotal;
  const existingBaselineTotal = QADA_CATEGORY_IDS.reduce((s, id) => s + (existing.baselines[id] || 0), 0);
  const incomingBaselineTotal = QADA_CATEGORY_IDS.reduce((s, id) => s + (incoming.baselines[id] || 0), 0);

  const incomingIsEmpty = incomingTotal === 0 && incomingBaselineTotal === 0;
  const existingHasData = existingTotal > 0 || existingBaselineTotal > 0;

  const counts = cloneQadaMap(incomingIsEmpty && existingHasData ? existing.counts : incoming.counts);
  const baselines = cloneQadaMap(incomingIsEmpty && existingHasData ? existing.baselines : incoming.baselines);
  const dailyPace = incomingIsEmpty && existingHasData ? existing.dailyPace : incoming.dailyPace;

  for (const id of QADA_CATEGORY_IDS) {
    if (baselines[id] < counts[id] && existing.baselines[id] >= counts[id]) {
      baselines[id] = existing.baselines[id];
    }
  }

  const reconciledSet = new Set([
    ...(Array.isArray(existing.reconciledDates) ? existing.reconciledDates : []),
    ...(Array.isArray(incoming.reconciledDates) ? incoming.reconciledDates : [])
  ]);
  if (existing.lastReconciledDate) reconciledSet.add(existing.lastReconciledDate);
  if (incoming.lastReconciledDate) reconciledSet.add(incoming.lastReconciledDate);
  const reconciledDates = Array.from(reconciledSet).sort().slice(-QADA_MAX_RECONCILED_DATES);
  const lastReconciledDate = reconciledDates.length ? reconciledDates[reconciledDates.length - 1] : "";

  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const combinedLog = [
    ...(Array.isArray(existing.recentLog) ? existing.recentLog : []),
    ...(Array.isArray(incoming.recentLog) ? incoming.recentLog : [])
  ];
  if (existingHasData && !incomingIsEmpty) {
    combinedLog.push({
      type: "backup_merge",
      at: refNow.toISOString(),
      prevCounts: cloneQadaMap(existing.counts),
      prevBaselines: cloneQadaMap(existing.baselines),
      prevDailyPace: existing.dailyPace
    });
  }
  const recentLog = combinedLog.slice(-QADA_RECENT_LOG_MAX);

  return normalizeQadaLedger({
    counts,
    baselines,
    dailyPace,
    recentLog,
    autoAccrualEnabled: Boolean(existing.autoAccrualEnabled || incoming.autoAccrualEnabled),
    lastReconciledDate,
    reconciledDates
  });
}

function mergeRecentSearchesLists(existing, incoming) {
  const combined = [
    ...(Array.isArray(existing) ? existing : []),
    ...(Array.isArray(incoming) ? incoming : [])
  ];
  return normalizeRecentSearchesList(combined);
}

function capturePreRestoreSnapshot(now = new Date()) {
  const refNow = (now instanceof Date && !Number.isNaN(now.getTime())) ? now : new Date();
  const entries = {};
  if (typeof localStorage !== "undefined") {
    for (const key of BACKUP_ALLOWED_KEYS) {
      try {
        entries[key] = localStorage.getItem(key);
      } catch {
        entries[key] = null;
      }
    }
  }
  const snapshot = {
    savedAt: refNow.toISOString(),
    entries
  };
  lastRestoreRollbackSnapshot = snapshot;
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(BACKUP_ROLLBACK_SESSION_KEY, JSON.stringify(snapshot));
    } catch {}
  }
  return snapshot;
}

function readPreRestoreSnapshot() {
  if (typeof sessionStorage !== "undefined") {
    try {
      const raw = sessionStorage.getItem(BACKUP_ROLLBACK_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && parsed.entries && typeof parsed.entries === "object") {
          return parsed;
        }
      }
    } catch {}
  }
  return lastRestoreRollbackSnapshot;
}

function restorePreRestoreSnapshot() {
  const snapshot = readPreRestoreSnapshot();
  if (!snapshot || !snapshot.entries || typeof localStorage === "undefined") return false;
  for (const key of BACKUP_ALLOWED_KEYS) {
    const prevVal = Object.prototype.hasOwnProperty.call(snapshot.entries, key) ? snapshot.entries[key] : null;
    try {
      if (prevVal === null || prevVal === undefined) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, String(prevVal));
      }
    } catch {}
  }
  lastRestoreRollbackSnapshot = null;
  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.removeItem(BACKUP_ROLLBACK_SESSION_KEY);
    } catch {}
  }
  rehydrateAppStateAfterImport();
  return true;
}

function applyBackupRestore(validated, mode = "merge", now = new Date()) {
  if (!validated || !validated.data || typeof validated.data !== "object") {
    throw new Error("لا توجد بيانات صالحة للاستعادة.");
  }
  const restoreMode = mode === "replace" ? "replace" : "merge";
  const incoming = validated.data;

  capturePreRestoreSnapshot(now);

  if (restoreMode === "replace") {
    for (const key of BACKUP_ALLOWED_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {}
    }
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      try {
        if (BACKUP_JSON_KEY_SET.has(key)) {
          localStorage.setItem(key, JSON.stringify(val));
        } else {
          localStorage.setItem(key, String(val));
        }
      } catch {}
    }
  } else {
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      try {
        if (key === "mafatih_progress_v1") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeProgressStores(existing, val)));
        } else if (key === "mafatih_daily_log") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeDailyLogs(existing, val, now)));
        } else if (key === "mafatih_worship_history") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeWorshipHistories(existing, val, now)));
        } else if (key === QADA_LEDGER_KEY) {
          const existing = readLocalJsonForMerge(key, null);
          localStorage.setItem(key, JSON.stringify(mergeQadaLedgers(existing, val, now)));
        } else if (key === RECENT_SEARCHES_KEY) {
          const existing = readLocalJsonForMerge(key, []);
          localStorage.setItem(key, JSON.stringify(mergeRecentSearchesLists(existing, val)));
        } else if (key === "mafatih_bookmarks") {
          const existing = readLocalJsonForMerge(key, []);
          const merged = Array.from(new Set([
            ...(Array.isArray(existing) ? existing.map(Number).filter(n => Number.isInteger(n) && n > 0) : []),
            ...(Array.isArray(val) ? val.map(Number).filter(n => Number.isInteger(n) && n > 0) : [])
          ]));
          localStorage.setItem(key, JSON.stringify(merged));
        } else if (key === "mafatih_collections") {
          const existing = readLocalJsonForMerge(key, []);
          localStorage.setItem(key, JSON.stringify(mergeCollectionsLists(existing, val)));
        } else if (key === "mafatih_reading_progress") {
          const existing = readLocalJsonForMerge(key, {});
          localStorage.setItem(key, JSON.stringify(mergeReadingProgressMaps(existing, val)));
        } else if (key === "mafatih_recent_reads") {
          const existing = readLocalJsonForMerge(key, []);
          localStorage.setItem(key, JSON.stringify(mergeRecentReadsLists(existing, val)));
        } else if (BACKUP_JSON_KEY_SET.has(key)) {
          localStorage.setItem(key, JSON.stringify(val));
        } else {
          localStorage.setItem(key, String(val));
        }
      } catch {}
    }
  }

  return {
    mode: restoreMode,
    restoredKeys: Object.keys(incoming).length
  };
}

function rehydrateAppStateAfterImport() {
  try {
    if (typeof applyTheme === "function") {
      applyTheme(localStorage.getItem("mafatih_theme") || "light", false);
    }
  } catch {}
  try {
    if (typeof applyContrast === "function") {
      applyContrast(localStorage.getItem("mafatih_contrast"), false);
    }
  } catch {}
  try {
    if (typeof WORSHIP_TOGGLES !== "undefined" && Array.isArray(WORSHIP_TOGGLES)) {
      WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
        const val = localStorage.getItem(storageKey) === "1";
        state[stateKey] = val;
        const el = typeof $ === "function" ? $(selector) : null;
        if (el) el.checked = val;
      });
    }
  } catch {}
  try {
    if (typeof readSavedLocation === "function") {
      const loc = readSavedLocation();
      state.location = {
        lat: loc.lat,
        lng: loc.lng,
        cityAr: loc.cityAr,
        countryAr: loc.countryAr,
        tz: loc.tz || "",
        source: loc.source
      };
      state.coords = { lat: loc.lat, lng: loc.lng };
      state.coordsSource = loc.source;
    }
    if (typeof readOnlineGeocodingEnabled === "function") {
      state.onlineGeocodingEnabled = readOnlineGeocodingEnabled();
    }
  } catch {}
  if (typeof readCalcSettings === "function") state.calcSettings = readCalcSettings();
  if (typeof loadAlertPrefs === "function") state.alertPrefs = loadAlertPrefs();
  if (typeof loadTimerFilters === "function") state.timerFilters = loadTimerFilters();
  try {
    const rawRecent = typeof localStorage !== "undefined" ? localStorage.getItem(RECENT_SEARCHES_KEY) : null;
    state.recentSearches = rawRecent ? normalizeRecentSearchesList(JSON.parse(rawRecent)) : [];
  } catch {
    state.recentSearches = [];
  }
  if (typeof lazyHooks.loadQadaLedger === "function") {
    lazyHooks.loadQadaLedger();
  } else {
    try {
      const rawQada = typeof localStorage !== "undefined" ? localStorage.getItem(QADA_LEDGER_KEY) : null;
      state.qadaLedger = normalizeQadaLedger(rawQada ? JSON.parse(rawQada) : null);
    } catch {
      state.qadaLedger = normalizeQadaLedger(null);
    }
  }
  if (typeof loadReaderPrefs === "function") loadReaderPrefs();
  if (typeof loadHijriDate === "function") loadHijriDate();
  if (typeof loadProgressStore === "function") loadProgressStore();
  if (typeof loadDailyLog === "function") loadDailyLog();
  if (typeof loadWorshipHistory === "function") loadWorshipHistory();
  if (typeof loadTasbihState === "function") loadTasbihState();

  try { if (typeof renderWorshipTimes === "function") renderWorshipTimes(); } catch {}
  try { coreHooks.triggerBackgroundAlertSync?.({ force: true }); } catch {}
  try { if (typeof syncLocationUI === "function") syncLocationUI(); } catch {}
  try { if (typeof syncAlertPrefsUI === "function") syncAlertPrefsUI(); } catch {}
  try { if (typeof renderTasbihUI === "function") renderTasbihUI(); } catch {}
  const activePage = typeof document !== "undefined" ? document.body?.dataset?.page : "";
  try { if ((state.activeTab === "tracker" || activePage === "tracker") && typeof renderTrackerTab === "function") renderTrackerTab(); } catch {}
  try { if ((state.activeTab === "library" || activePage === "library") && typeof renderLibraryTab === "function") renderLibraryTab(); } catch {}
  if (state.activeTab === "calendar" || activePage === "calendar") {
    try { if (typeof renderCalendar === "function") renderCalendar(); } catch {}
    try { if (typeof renderDayOccasions === "function") renderDayOccasions(); } catch {}
    try { if (typeof refreshCalendarTools === "function") refreshCalendarTools(); } catch {}
  }
}

function canShareBackupFile(filename = getBackupFilename()) {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function" || typeof navigator.canShare !== "function" || typeof File !== "function") {
    return false;
  }
  try {
    const probe = new File(["{}"], filename, { type: "application/json" });
    return Boolean(navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

function downloadBackupBlob(envelope, now = new Date()) {
  const filename = getBackupFilename(now);
  const jsonStr = JSON.stringify(envelope, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 100);
  return { method: "download", filename };
}

function exportBackupToFile(now = new Date()) {
  const envelope = buildBackupEnvelope(now);
  const res = downloadBackupBlob(envelope, now);
  const msg = `تم تصدير النسخة الاحتياطية (${res.filename})`;
  if (typeof toast === "function") toast(msg);
  if (typeof announceStatus === "function") announceStatus(msg);
  return { ok: true, filename: res.filename, envelope, keyCount: Object.keys(envelope.data).length };
}

async function shareOrDownloadBackup(envelope, now = new Date()) {
  const filename = getBackupFilename(now);
  const jsonStr = JSON.stringify(envelope, null, 2);
  if (canShareBackupFile(filename)) {
    const file = new File([jsonStr], filename, { type: "application/json" });
    try {
      await navigator.share({
        files: [file],
        title: "نسخة احتياطية — مفاتيح الجنان",
        text: "ملف النسخة الاحتياطية لبيانات تطبيق مفاتيح الجنان"
      });
      return { method: "share", filename };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { method: "cancelled", filename };
      }
    }
  }
  return downloadBackupBlob(envelope, now);
}

function supportsFileHandleSync() {
  return typeof window !== "undefined" && typeof window.showSaveFilePicker === "function";
}

function openBackupHandleDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(BACKUP_HANDLE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(BACKUP_HANDLE_STORE_NAME)) {
          db.createObjectStore(BACKUP_HANDLE_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readStoredBackupHandle() {
  if (state.linkedBackupHandle) return state.linkedBackupHandle;
  const db = await openBackupHandleDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readonly");
      const req = tx.objectStore(BACKUP_HANDLE_STORE_NAME).get(BACKUP_HANDLE_KEY);
      req.onsuccess = () => {
        const rec = req.result;
        if (rec && rec.handle) {
          state.linkedBackupHandle = rec.handle;
          state.linkedBackupUpdatedAt = rec.updatedAt || null;
          resolve(rec.handle);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function storeBackupHandle(handle, updatedAt = new Date().toISOString()) {
  state.linkedBackupHandle = handle;
  state.linkedBackupUpdatedAt = updatedAt;
  const db = await openBackupHandleDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readwrite");
      tx.objectStore(BACKUP_HANDLE_STORE_NAME).put({ handle, updatedAt }, BACKUP_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearStoredBackupHandle() {
  state.linkedBackupHandle = null;
  state.linkedBackupUpdatedAt = null;
  const db = await openBackupHandleDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readwrite");
      tx.objectStore(BACKUP_HANDLE_STORE_NAME).delete(BACKUP_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function writeEnvelopeToFileHandle(handle, envelope) {
  if (!handle || typeof handle.createWritable !== "function") {
    throw new Error("تعذر الوصول إلى الملف المرتبط.");
  }
  if (typeof handle.queryPermission === "function") {
    let perm = await handle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted" && typeof handle.requestPermission === "function") {
      perm = await handle.requestPermission({ mode: "readwrite" });
    }
    if (perm !== "granted") {
      throw new Error("لم يتم منح إذن الكتابة إلى الملف المرتبط.");
    }
  }
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(envelope, null, 2));
  await writable.close();
}

async function linkBackupFile(now = new Date()) {
  if (!supportsFileHandleSync()) {
    throw new Error("هذا المتصفح لا يدعم ربط ملف محلي.");
  }
  const handle = await window.showSaveFilePicker({
    suggestedName: getBackupFilename(now),
    types: [
      {
        description: "ملف نسخة احتياطية JSON",
        accept: { "application/json": [".json"] }
      }
    ]
  });
  const envelope = buildBackupEnvelope(now);
  await writeEnvelopeToFileHandle(handle, envelope);
  const updatedAt = now.toISOString();
  await storeBackupHandle(handle, updatedAt);
  return { name: handle.name || "amli-backup.json", updatedAt };
}

async function updateLinkedBackupFile(now = new Date()) {
  const handle = await readStoredBackupHandle();
  if (!handle) {
    throw new Error("لا يوجد ملف نسخ احتياطي مرتبط حالياً.");
  }
  const envelope = buildBackupEnvelope(now);
  await writeEnvelopeToFileHandle(handle, envelope);
  const updatedAt = now.toISOString();
  await storeBackupHandle(handle, updatedAt);
  return { name: handle.name || "amli-backup.json", updatedAt };
}

function formatBackupTimestamp(isoStr) {
  return formatGregorianTimestampAr(isoStr);
}

function openBackupModal(triggerEl = null, options = {}) {
  resetSharedModalState("backupDialogOpen");
  const initialTab = options.initialTab === "import" ? "import" : "export";
  const canShare = canShareBackupFile();
  const hasFileHandleSync = supportsFileHandleSync();

  const currentEnv = buildBackupEnvelope();
  const currentWorshipDays = currentEnv.data.mafatih_worship_history
    ? Object.keys(currentEnv.data.mafatih_worship_history).length
    : 0;
  const currentKeysCount = Object.keys(currentEnv.data).length;

  $("#dlgTitle").textContent = "النسخ الاحتياطي والاستعادة";
  $("#dlgBody").innerHTML = `
    <div class="backup-dlg-stack" id="backupDialog">
      <div class="backup-dlg-tabs" id="backupDlgTabs" role="tablist" aria-label="أقسام النسخ الاحتياطي">
        <button type="button" class="backup-dlg-tab sl" id="backupTabExport" role="tab" aria-selected="${String(initialTab === "export")}" aria-controls="backupPanelExport" tabindex="${initialTab === "export" ? "0" : "-1"}">تصدير ومشاركة</button>
        <button type="button" class="backup-dlg-tab sl" id="backupTabImport" role="tab" aria-selected="${String(initialTab === "import")}" aria-controls="backupPanelImport" tabindex="${initialTab === "import" ? "0" : "-1"}">استيراد واستعادة</button>
      </div>

      <div class="backup-panel" id="backupPanelExport" role="tabpanel" aria-labelledby="backupTabExport" ${initialTab === "export" ? "" : "hidden"}>
        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>${canShare ? "مشاركة أو تنزيل ملف النسخة الاحتياطية" : "تنزيل ملف النسخة الاحتياطية"}</span>
            <span class="pop-badge">${formatArCount(currentKeysCount, { one: "عنصر واحد", two: "عنصران", few: "عناصر", many: "عنصراً", other: "عنصر" })}</span>
          </div>
          <p class="backup-sec-note">يشمل سجل المتابعة (${formatArCount(currentWorshipDays, { one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" })})، سجل القضاء، التسبيح، المجموعات والمفضلة، والإعدادات. يتم الحفظ محلياً فقط دون أي خادم.</p>
          <div class="backup-btn-row">
            ${canShare ? `<button type="button" class="btn btn-primary sl" id="backupShareBtn">
              ${ic("share", "s16")}
              <span>مشاركة النسخة الاحتياطية</span>
            </button>` : ""}
            <button type="button" class="btn ${canShare ? "outlined" : "btn-primary"} sl" id="backupDownloadBtn">
              ${ic("download", "s16")}
              <span>تنزيل ملف النسخة</span>
            </button>
          </div>
        </div>

        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>رمز النسخ الاحتياطي المحمول</span>
          </div>
          <p class="backup-sec-note">أنشئ رمزاً نصياً مضغوطاً للصقه في الملاحظات أو مدير كلمات المرور ونقله بسهولة بين أجهزتك.</p>
          <input type="password" class="backup-input" id="backupExportPassphrase" autocomplete="new-password" placeholder="كلمة مرور اختيارية لحماية الرمز...">
          <div class="backup-btn-row">
            <button type="button" class="btn tonal sl" id="backupGenerateCodeBtn">إنشاء رمز النسخ الاحتياطي</button>
            <button type="button" class="btn outlined sl" id="backupCopyCodeBtn" hidden>نسخ الرمز</button>
          </div>
          <div class="backup-warn-box" id="backupCodeSizeWarn" role="status" hidden>حجم رمز النسخ الاحتياطي يتجاوز 32 كيلوبايت؛ يُفضّل مشاركة الملف أو تنزيله مباشرة لضمان عدم اقتطاع النص.</div>
          <div id="backupCodeWrap" hidden>
            <div class="backup-meta-row">
              <span id="backupCodeMeta"></span>
            </div>
            <textarea class="backup-textarea" id="backupCodeOutput" readonly aria-label="رمز النسخ الاحتياطي المحمول"></textarea>
          </div>
          <div class="backup-error-box" id="backupExportError" role="alert" hidden></div>
        </div>

        ${hasFileHandleSync ? `
        <div class="backup-sec" id="backupLinkedFileSection">
          <div class="backup-sec-title">
            <span>مزامنة ملف محلي مرتبط</span>
          </div>
          <p class="backup-sec-note">اربط ملفاً داخل مجلد متزامن (مثل iCloud أو Google Drive أو OneDrive) لتحديث النسخة الاحتياطية بنقرة واحدة.</p>
          <div id="backupLinkedFileStatus" hidden>
            <span class="backup-file-pill" id="backupLinkedFileName"></span>
          </div>
          <div class="backup-btn-row">
            <button type="button" class="btn tonal sl" id="backupLinkFileBtn">ربط ملف نسخ احتياطي</button>
            <button type="button" class="btn btn-primary sl" id="backupUpdateLinkedBtn" hidden>تحديث الملف المرتبط</button>
            <button type="button" class="btn outlined sl" id="backupUnlinkFileBtn" hidden>إلغاء الربط</button>
          </div>
        </div>` : ""}
      </div>

      <div class="backup-panel" id="backupPanelImport" role="tabpanel" aria-labelledby="backupTabImport" ${initialTab === "import" ? "" : "hidden"}>
        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>استيراد من رمز محمول أو ملف نسخة احتياطية</span>
          </div>
          <p class="backup-sec-note">اختر ملف نسخة احتياطية أو الصق رمز النسخ الاحتياطي لمعاينة البيانات قبل الاستعادة. يدعم أيضاً ملفات سجل القضاء.</p>
          <div class="backup-btn-row">
            <label class="btn tonal sl backup-file-label" for="backupImportFileInput">
              ${ic("upload", "s16")}
              <span>اختيار ملف النسخة</span>
            </label>
            <input type="file" id="backupImportFileInput" accept=".json,application/json" hidden>
          </div>
          <textarea class="backup-textarea" id="backupImportCodeInput" placeholder="الصق رمز النسخة الاحتياطية أو محتوى ملف النسخة هنا..." aria-label="رمز النسخة الاحتياطية للاستيراد"></textarea>
          <input type="password" class="backup-input" id="backupImportPassphrase" autocomplete="off" placeholder="كلمة مرور فك التشفير (إذا كان الرمز مشفراً)..." hidden>
          <div class="backup-btn-row">
            <button type="button" class="btn btn-primary sl" id="backupPreviewImportBtn">معاينة النسخة الاحتياطية</button>
          </div>
          <div class="backup-error-box" id="backupImportError" role="alert" hidden></div>
        </div>

        <div class="backup-preview-box" id="backupImportPreview" hidden>
          <div class="backup-sec-title">
            <span>معاينة البيانات الجاهزة للاستعادة</span>
            <span class="pop-badge" id="backupPreviewDate"></span>
          </div>
          <div class="backup-preview-grid" id="backupPreviewStats"></div>
          <div class="backup-mode-group" role="radiogroup" aria-label="وضع الاستعادة">
            <label class="backup-mode-opt">
              <input type="radio" name="backupRestoreMode" value="merge" checked>
              <span class="backup-mode-copy"><span class="backup-mode-title">دمج مع البيانات الحالية</span><span class="backup-mode-sub">يحتفظ بسجلاتك ومجموعاتك الحالية ويضيف إليها بيانات النسخة الاحتياطية.</span></span>
            </label>
            <label class="backup-mode-opt">
              <input type="radio" name="backupRestoreMode" value="replace">
              <span class="backup-mode-copy"><span class="backup-mode-title">استبدال كامل</span><span class="backup-mode-sub">يمسح البيانات الحالية ويستبدلها بالكامل بمحتوى النسخة الاحتياطية.</span></span>
            </label>
          </div>
          <button type="button" class="btn btn-primary sl" id="backupConfirmRestoreBtn">تأكيد الاستعادة</button>
        </div>
      </div>
    </div>
  `;

  let activeTab = initialTab;
  let pendingValidated = null;

  const tabExport = $("#backupTabExport");
  const tabImport = $("#backupTabImport");
  const panelExport = $("#backupPanelExport");
  const panelImport = $("#backupPanelImport");

  function switchBackupTab(nextTab, { focusTab = false } = {}) {
    activeTab = nextTab === "import" ? "import" : "export";
    const isExport = activeTab === "export";
    if (tabExport) {
      tabExport.setAttribute("aria-selected", String(isExport));
      tabExport.tabIndex = isExport ? 0 : -1;
    }
    if (tabImport) {
      tabImport.setAttribute("aria-selected", String(!isExport));
      tabImport.tabIndex = !isExport ? 0 : -1;
    }
    if (panelExport) panelExport.hidden = !isExport;
    if (panelImport) panelImport.hidden = isExport;
    if (focusTab) {
      const target = isExport ? tabExport : tabImport;
      if (target) target.focus();
    }
  }

  if (tabExport) tabExport.onclick = () => switchBackupTab("export");
  if (tabImport) tabImport.onclick = () => switchBackupTab("import");
  const tabsBar = $("#backupDlgTabs");
  if (tabsBar) {
    tabsBar.addEventListener("keydown", e => {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        switchBackupTab(activeTab === "export" ? "import" : "export", { focusTab: true });
      } else if (e.key === "Home") {
        e.preventDefault();
        switchBackupTab("export", { focusTab: true });
      } else if (e.key === "End") {
        e.preventDefault();
        switchBackupTab("import", { focusTab: true });
      }
    });
  }

  const showExportErr = msg => {
    const el = $("#backupExportError");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  };

  const showImportErr = msg => {
    const el = $("#backupImportError");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  };

  if ($("#backupShareBtn")) {
    $("#backupShareBtn").onclick = async () => {
      showExportErr("");
      try {
        const res = await shareOrDownloadBackup(buildBackupEnvelope());
        if (res.method === "share") {
          toast("تمت مشاركة النسخة الاحتياطية");
          announceStatus("تمت مشاركة ملف النسخة الاحتياطية");
        } else if (res.method === "download") {
          toast("تم تنزيل ملف النسخة الاحتياطية");
          announceStatus("تم تنزيل ملف النسخة الاحتياطية");
        }
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذرت مشاركة النسخة الاحتياطية.");
      }
    };
  }

  if ($("#backupDownloadBtn")) {
    $("#backupDownloadBtn").onclick = () => {
      showExportErr("");
      try {
        downloadBackupBlob(buildBackupEnvelope());
        toast("تم تنزيل ملف النسخة الاحتياطية");
        announceStatus("تم تنزيل ملف النسخة الاحتياطية");
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذر تنزيل ملف النسخة الاحتياطية.");
      }
    };
  }

  if ($("#backupGenerateCodeBtn")) {
    $("#backupGenerateCodeBtn").onclick = async () => {
      showExportErr("");
      const pwdInput = $("#backupExportPassphrase");
      const passphrase = pwdInput ? pwdInput.value : "";
      try {
        const res = await encodePortableBackupCode(buildBackupEnvelope(), passphrase);
        const wrap = $("#backupCodeWrap");
        const out = $("#backupCodeOutput");
        const meta = $("#backupCodeMeta");
        const warn = $("#backupCodeSizeWarn");
        const copyBtn = $("#backupCopyCodeBtn");
        if (out) out.value = res.code;
        if (wrap) wrap.hidden = false;
        if (copyBtn) copyBtn.hidden = false;
        if (warn) warn.hidden = !res.exceedsLimit;
        if (meta) {
          const kb = (res.byteLength / 1024).toFixed(1);
          const flags = [
            res.compressed ? "مضغوط" : "غير مضغوط",
            res.encrypted ? "مشفر" : "غير مشفر"
          ].join(" • ");
          meta.textContent = `الحجم: ${kb} كيلوبايت (${flags})`;
        }
        announceStatus("تم إنشاء رمز النسخ الاحتياطي");
      } catch (err) {
        showExportErr(err && err.message ? err.message : "تعذر إنشاء رمز النسخ الاحتياطي.");
      }
    };
  }

  if ($("#backupCopyCodeBtn")) {
    $("#backupCopyCodeBtn").onclick = async () => {
      const out = $("#backupCodeOutput");
      const code = out ? out.value : "";
      if (!code) return;
      try {
        const copied = await copyTextFallback(code);
        if (copied) {
          toast("تم نسخ رمز النسخة الاحتياطية");
          announceStatus("تم نسخ رمز النسخة الاحتياطية إلى الحافظة");
        } else {
          toast("تعذر نسخ رمز النسخة الاحتياطية");
        }
      } catch {
        toast("تعذر نسخ رمز النسخة الاحتياطية");
      }
    };
  }

  function syncLinkedFileUI(handle) {
    if (!hasFileHandleSync) return;
    const statusWrap = $("#backupLinkedFileStatus");
    const nameEl = $("#backupLinkedFileName");
    const updateBtn = $("#backupUpdateLinkedBtn");
    const unlinkBtn = $("#backupUnlinkFileBtn");
    const hasHandle = Boolean(handle);
    if (statusWrap) statusWrap.hidden = !hasHandle;
    if (updateBtn) updateBtn.hidden = !hasHandle;
    if (unlinkBtn) unlinkBtn.hidden = !hasHandle;
    if (hasHandle && nameEl) {
      const ts = state.linkedBackupUpdatedAt ? ` • آخر تحديث: ${formatBackupTimestamp(state.linkedBackupUpdatedAt)}` : "";
      nameEl.textContent = `${handle.name || "amli-backup.json"}${ts}`;
    }
  }

  if (hasFileHandleSync) {
    readStoredBackupHandle().then(h => {
      if (state.backupDialogOpen) syncLinkedFileUI(h);
    });
    if ($("#backupLinkFileBtn")) {
      $("#backupLinkFileBtn").onclick = async () => {
        showExportErr("");
        try {
          const info = await linkBackupFile();
          syncLinkedFileUI(state.linkedBackupHandle);
          toast(`تم ربط وحفظ الملف: ${info.name}`);
          announceStatus("تم ربط ملف النسخ الاحتياطي وحفظه");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showExportErr(err && err.message ? err.message : "تعذر ربط ملف النسخ الاحتياطي.");
        }
      };
    }
    if ($("#backupUpdateLinkedBtn")) {
      $("#backupUpdateLinkedBtn").onclick = async () => {
        showExportErr("");
        try {
          const info = await updateLinkedBackupFile();
          syncLinkedFileUI(state.linkedBackupHandle);
          toast(`تم تحديث الملف المرتبط: ${info.name}`);
          announceStatus("تم تحديث ملف النسخ الاحتياطي المرتبط");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showExportErr(err && err.message ? err.message : "تعذر تحديث الملف المرتبط.");
        }
      };
    }
    if ($("#backupUnlinkFileBtn")) {
      $("#backupUnlinkFileBtn").onclick = async () => {
        await clearStoredBackupHandle();
        syncLinkedFileUI(null);
        toast("تم إلغاء ربط الملف");
      };
    }
  }

  const codeInput = $("#backupImportCodeInput");
  const pwdInputImport = $("#backupImportPassphrase");
  const fileInput = $("#backupImportFileInput");
  const previewBox = $("#backupImportPreview");

  function syncImportPassphraseVisibility() {
    if (!codeInput || !pwdInputImport) return;
    const compact = codeInput.value.replace(/\s+/g, "");
    const isEnc = compact.startsWith(BACKUP_PREFIX_ENC);
    pwdInputImport.hidden = !isEnc;
  }

  if (codeInput) {
    codeInput.oninput = () => {
      syncImportPassphraseVisibility();
      pendingValidated = null;
      if (previewBox) previewBox.hidden = true;
      showImportErr("");
    };
  }

  if (fileInput) {
    fileInput.onchange = async e => {
      const file = e.target && e.target.files && e.target.files[0];
      if (!file) return;
      showImportErr("");
      try {
        if (typeof file.size === "number" && file.size > BACKUP_IMPORT_MAX_RAW_CHARS) {
          pendingValidated = null;
          if (previewBox) previewBox.hidden = true;
          showImportErr("حجم ملف النسخة الاحتياطية يتجاوز الحد الأقصى المسموح به (2 ميجابايت). لم يتم تعديل بياناتك.");
          return;
        }
        const text = await file.text();
        if (codeInput) codeInput.value = text;
        syncImportPassphraseVisibility();
        await runImportPreview();
      } catch {
        showImportErr("تعذرت قراءة الملف المختار. لم يتم تعديل بياناتك.");
      } finally {
        fileInput.value = "";
      }
    };
  }

  async function runImportPreview() {
    showImportErr("");
    pendingValidated = null;
    if (previewBox) previewBox.hidden = true;
    const raw = codeInput ? codeInput.value : "";
    const pwd = pwdInputImport && !pwdInputImport.hidden ? pwdInputImport.value : "";
    try {
      const decoded = await decodePortableBackupCode(raw, pwd);
      if (decoded.needsPassphrase) {
        if (pwdInputImport) {
          pwdInputImport.hidden = false;
          pwdInputImport.focus();
        }
        showImportErr("هذا الرمز مشفر؛ أدخل كلمة المرور ثم اضغط معاينة النسخة الاحتياطية.");
        return;
      }
      const validated = validateAndNormalizeBackupEnvelope(decoded.envelope);
      pendingValidated = validated;
      const statsEl = $("#backupPreviewStats");
      const dateEl = $("#backupPreviewDate");
      if (dateEl) dateEl.textContent = formatBackupTimestamp(validated.exportedAt);
      if (statsEl) {
        const c = validated.counts;
        statsEl.innerHTML = `
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.worshipDays}</span><span class="backup-preview-lbl">أيام سجل المتابعة</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.qadaRemainingTotal}</span><span class="backup-preview-lbl">متبقي سجل القضاء</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.bookmarksCount}</span><span class="backup-preview-lbl">الأعمال المحفوظة</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.collectionsCount}</span><span class="backup-preview-lbl">المجموعات</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.settingsCount}</span><span class="backup-preview-lbl">الإعدادات والتفضيلات</span></div>
        `;
      }
      if (previewBox) previewBox.hidden = false;
      announceStatus("تمت معاينة النسخة الاحتياطية بنجاح");
    } catch (err) {
      showImportErr(err && err.message ? err.message : "تعذرت قراءة النسخة الاحتياطية. لم يتم تعديل بياناتك.");
    }
  }

  if ($("#backupPreviewImportBtn")) {
    $("#backupPreviewImportBtn").onclick = () => runImportPreview();
  }

  if ($("#backupConfirmRestoreBtn")) {
    $("#backupConfirmRestoreBtn").onclick = () => {
      if (!pendingValidated) return;
      showImportErr("");
      const modeInput = document.querySelector('input[name="backupRestoreMode"]:checked');
      const mode = modeInput ? modeInput.value : "merge";
      try {
        applyBackupRestore(pendingValidated, mode);
        rehydrateAppStateAfterImport();
        closeModal();
        toast(
          mode === "replace" ? "تمت استعادة النسخة الاحتياطية (استبدال كامل)" : "تم دمج النسخة الاحتياطية بنجاح",
          {
            variant: "success",
            duration: 8000,
            actionLabel: "تراجع",
            onAction: () => {
              if (restorePreRestoreSnapshot()) {
                toast("تم التراجع عن الاستعادة وإرجاع بياناتك السابقة");
                announceStatus("تم التراجع عن استعادة النسخة الاحتياطية");
              }
            }
          }
        );
        announceStatus("تمت استعادة النسخة الاحتياطية وتحديث البيانات");
      } catch (err) {
        showImportErr(err && err.message ? err.message : "تعذر تطبيق الاستعادة.");
      }
    };
  }

  showModal(triggerEl);
}
/* End Portable Backup & Restore Engine */

export {
  BACKUP_ALLOWED_KEYS,
  BACKUP_ROLLBACK_SESSION_KEY,
  buildBackupEnvelope,
  encodePortableBackupCode,
  decodePortableBackupCode,
  validateAndNormalizeBackupEnvelope,
  applyBackupRestore,
  rehydrateAppStateAfterImport,
  restorePreRestoreSnapshot,
  exportBackupToFile,
  openBackupModal
};
