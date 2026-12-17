// Lazy ES module: backup

import * as StateMod from "./state.js";
import {
  $,
  coreHooks,
  lazyHooks,
  PROGRESS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY,
  LINKED_BACKUP_ACTIVE_KEY,
  notifyBackupDataChanged,
  HIJRI_OFFSET_KEY,
  HIJRI_OFFSET_MIN,
  HIJRI_OFFSET_MAX,
  PROGRESS_MAX_DAYS,
  QADA_LEDGER_KEY,
  QADA_CATEGORY_IDS,
  QADA_RECENT_LOG_MAX,
  QADA_MAX_RECONCILED_DATES,
  TASBIH_STATE_KEY,
  RECENT_SEARCHES_KEY,
  normalizeRecentSearchesList,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY,
  THEME_KEY,
  CONTRAST_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY,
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
  parseSavedLocationRecord,
  hydrateSavedLocationState,
  readLocalStorageJson,
  WORSHIP_TOGGLES,
  state,
  ic,
  announceStatus,
  bindTablistKeyboard,
  normalizeTasbihState,
  loadTasbihState,
  isSafeObjectKey,
  toPlainObject,
  formatArCount,
  formatGregorianTimestampAr,
  copyTextFallback,
  hideAndMoveFocus
} from "./state.js";

function clearFieldError(inputs, errorEl) {
  if (typeof StateMod.clearFieldError === "function") return StateMod.clearFieldError(inputs, errorEl);
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  const list = Array.isArray(inputs) ? inputs : (inputs ? [inputs] : []);
  for (const input of list) {
    if (input && typeof input.removeAttribute === "function") input.removeAttribute("aria-invalid");
  }
}

function setFieldError(inputs, errorEl, message, options = {}) {
  if (typeof StateMod.setFieldError === "function") return StateMod.setFieldError(inputs, errorEl, message, options);
  const msg = message == null ? "" : String(message);
  if (!msg) {
    clearFieldError(inputs, errorEl);
    return;
  }
  if (errorEl) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }
  const list = Array.isArray(inputs) ? inputs : (inputs ? [inputs] : []);
  for (const input of list) {
    if (input && typeof input.setAttribute === "function") input.setAttribute("aria-invalid", "true");
  }
  if (options && options.focus && list[0] && typeof list[0].focus === "function") {
    try { list[0].focus(); } catch {}
  }
  if (options && options.announce) announceStatus(msg);
}

const toast = (...args) => coreHooks.toast(...args);
const applyTheme = (...args) => coreHooks.applyTheme(...args);
const applyContrast = (...args) => coreHooks.applyContrast(...args);
const syncAlertPrefsUI = (...args) => coreHooks.syncAlertPrefsUI(...args);
const loadProgressStore = (...args) => coreHooks.loadProgressStore(...args);
const mergeStationRecord = (...args) => coreHooks.mergeStationRecord(...args);
const isValidHijriDateKey = (...args) => coreHooks.isValidHijriDateKey?.(...args);
const isLegacyGregorianDateKey = (...args) => coreHooks.isLegacyGregorianDateKey?.(...args);
const resolveLegacyDateKey = (...args) => coreHooks.resolveLegacyDateKey?.(...args);
const resolveHijriDate = (...args) => coreHooks.resolveHijriDate?.(...args);
const addHijriDays = (...args) => coreHooks.addHijriDays?.(...args);
const getHijriDateKey = (...args) => coreHooks.getHijriDateKey?.(...args);

const DAILY_LOG_MAX_DAYS = 7;

function migrateLegacyDailyLogKeys(rawLog) {
  if (!isPlainQadaObject(rawLog)) return {};
  const out = Object.create(null);
  Object.keys(rawLog).forEach(rawKey => {
    const dayObj = rawLog[rawKey];
    if (!isPlainQadaObject(dayObj)) return;
    const targetKey = resolveLegacyDateKey(rawKey);
    if (!targetKey) return;
    Object.keys(dayObj).forEach(stId => {
      if (!isSafeObjectKey(stId)) return;
      const existingDay = out[targetKey];
      const merged = mergeStationRecord(existingDay ? existingDay[stId] : undefined, dayObj[stId]);
      if (merged) {
        if (!out[targetKey]) out[targetKey] = Object.create(null);
        out[targetKey][stId] = merged;
      }
    });
  });
  const plain = {};
  for (const dateKey of Object.keys(out)) {
    plain[dateKey] = toPlainObject(out[dateKey]);
  }
  return plain;
}

function pruneDailyLog(log, now) {
  if (!isPlainQadaObject(log)) return {};
  const todayHijri = resolveHijriDate(now);
  const cutoffKey = todayHijri
    ? getHijriDateKey(addHijriDays(todayHijri, -DAILY_LOG_MAX_DAYS))
    : "";
  const cleaned = Object.create(null);
  Object.keys(log)
    .filter(k => isSafeObjectKey(k) && isValidHijriDateKey(k) && (!cutoffKey || k >= cutoffKey))
    .sort()
    .forEach(dateKey => {
      const dayObj = log[dateKey];
      if (!isPlainQadaObject(dayObj)) return;
      const nextDay = Object.create(null);
      Object.keys(dayObj).forEach(stId => {
        if (!isSafeObjectKey(stId)) return;
        const norm = mergeStationRecord(null, dayObj[stId]);
        if (norm) nextDay[stId] = norm;
      });
      if (Object.keys(nextDay).length > 0) {
        cleaned[dateKey] = toPlainObject(nextDay);
      }
    });
  return toPlainObject(cleaned);
}

function saveDailyLog(now) {
  state.dailyLog = pruneDailyLog(state.dailyLog, now);
  try {
    localStorage.setItem(DAILY_LOG_KEY, JSON.stringify(state.dailyLog));
  } catch {}
  notifyBackupDataChanged();
}

function loadDailyLog(now) {
  try {
    const raw = localStorage.getItem(DAILY_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    const migrated = migrateLegacyDailyLogKeys(parsed);
    state.dailyLog = pruneDailyLog(migrated, now);
    saveDailyLog(now);
  } catch {
    state.dailyLog = {};
  }
}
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
const BACKUP_FILE_MIME = "application/x-amli";
const BACKUP_SHARE_HEADER = "نسخة احتياطية من تطبيق عملي (مفاتيح الجنان) — احفظ هذه الرسالة أو الصقها في «استيراد واستعادة» داخل التطبيق:";
const QADA_BACKUP_SHARE_HEADER = "نسخة احتياطية لسجل القضاء وخطة السداد من تطبيق عملي (مفاتيح الجنان) — احفظ هذه الرسالة أو الصقها في «استيراد واستعادة» داخل التطبيق:";
const BACKUP_HANDLE_DB_NAME = "mafatih_backup_handles_v1";
const BACKUP_HANDLE_STORE_NAME = "handles";
const BACKUP_HANDLE_KEY = "linked_backup_file";
const BACKUP_ROLLBACK_SESSION_KEY = "mafatih_backup_rollback_v1";
const LINKED_BACKUP_AUTO_SYNC_DEBOUNCE_MS = 1500;
let lastRestoreRollbackSnapshot = null;
let linkedBackupAutoSyncTimerId = null;
let linkedBackupAutoSyncInFlight = false;
let linkedBackupAutoSyncPending = false;

const BACKUP_ALLOWED_KEYS = Object.freeze([
  PROGRESS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  EXCUSED_PAUSE_ACTIVE_KEY, // "mafatih_excused_pause_active"
  QADA_LEDGER_KEY,
  TASBIH_STATE_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  RECENT_SEARCHES_KEY,
  HIJRI_OFFSET_KEY,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY,
  THEME_KEY,
  CONTRAST_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY
]);

const BACKUP_ALLOWED_KEY_SET = new Set(BACKUP_ALLOWED_KEYS);
const BACKUP_JSON_KEY_SET = new Set([
  PROGRESS_KEY,
  DAILY_LOG_KEY,
  WORSHIP_HISTORY_KEY,
  QADA_LEDGER_KEY,
  TASBIH_STATE_KEY,
  TIMER_FILTERS_STORAGE_KEY,
  RECENT_SEARCHES_KEY,
  READER_PREFS_KEY,
  BOOKMARKS_KEY,
  COLLECTIONS_KEY,
  READING_PROGRESS_KEY,
  RECENT_READS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY
]);

const BACKUP_SETTINGS_KEY_SET = new Set([
  TIMER_FILTERS_STORAGE_KEY,
  HIJRI_OFFSET_KEY,
  READER_FONT_SIZE_KEY,
  READER_PREFS_KEY,
  ALERT_PREFS_KEY,
  LOCATION_STORAGE_KEY,
  LOCATION_SETTINGS_KEY,
  CALC_SETTINGS_KEY,
  THEME_KEY,
  CONTRAST_KEY,
  SHURUQ_TOGGLE_KEY,
  ASR_FADILA_TOGGLE_KEY,
  ISHA_OPT_TOGGLE_KEY
]);

function normalizeBackupDate(now = new Date()) {
  return now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
}

function formatBackupFilename(prefix, now = new Date()) {
  const d = normalizeBackupDate(now);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${prefix}-${yyyy}-${mm}-${dd}.amli`;
}

function getBackupFilename(now = new Date()) {
  return formatBackupFilename("amli-backup", now);
}

function getQadaBackupFilename(now = new Date()) {
  return formatBackupFilename("amli-qada", now);
}

function buildBackupEnvelope(now = new Date()) {
  if (typeof coreHooks.flushPendingTasbihPersistence === "function") {
    coreHooks.flushPendingTasbihPersistence(now);
  }
  const d = normalizeBackupDate(now);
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

function buildStandaloneQadaEnvelope(now = new Date()) {
  const d = normalizeBackupDate(now);
  const rawQada = typeof localStorage !== "undefined" ? readLocalStorageJson(QADA_LEDGER_KEY, null) : null;
  const ledger = normalizeQadaLedger(rawQada || state.qadaLedger);
  return {
    version: 1,
    exportedAt: d.toISOString(),
    counts: cloneQadaMap(ledger.counts),
    baselines: cloneQadaMap(ledger.baselines),
    dailyPace: ledger.dailyPace,
    recentLog: Array.isArray(ledger.recentLog) ? ledger.recentLog.slice(-QADA_RECENT_LOG_MAX) : [],
    autoAccrualEnabled: Boolean(ledger.autoAccrualEnabled),
    lastReconciledDate: ledger.lastReconciledDate || "",
    reconciledDates: Array.isArray(ledger.reconciledDates) ? ledger.reconciledDates.slice(-QADA_MAX_RECONCILED_DATES) : []
  };
}

function bytesToBase64Url(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunkSize = 0x4000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(str) {
  if (typeof str !== "string" || !str.length || !/^[A-Za-z0-9\-_]+$/.test(str)) {
    throw new Error("رمز النسخة الاحتياطية غير صالح أو تالف. لم يتم تعديل بياناتك.");
  }
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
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
    throw new Error("هذا المتصفح لا يدعم فك ضغط النسخة الاحتياطية على هذا الجهاز.");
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
  if (typeof crypto !== "undefined" && crypto.subtle && typeof crypto.getRandomValues === "function") {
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

function formatBackupShareText(code) {
  return `${BACKUP_SHARE_HEADER}\n\n${code}`;
}

function formatQadaBackupShareText(code) {
  return `${QADA_BACKUP_SHARE_HEADER}\n\n${code}`;
}

function extractPortableBackupCode(rawInput) {
  if (typeof rawInput !== "string") return "";
  const trimmed = rawInput.trim();
  if (!trimmed) return "";
  if (/^AMLI1:(?:GZ|RAW|ENC):/i.test(trimmed) && !/[^\x00-\x7F]/.test(trimmed)) {
    const compactDirect = trimmed.replace(/\s+/g, "");
    if (/^AMLI1:(?:GZ|RAW|ENC):[A-Za-z0-9_-]+$/.test(compactDirect)) {
      return compactDirect;
    }
    return "";
  }
  const match = trimmed.match(/(?:^|[\s«"'(])(AMLI1:(?:GZ|RAW|ENC):[A-Za-z0-9_-]+(?:[\r\n]+[A-Za-z0-9_-]+)*)(?=$|[\s»"')])/);
  return match ? match[1].replace(/\s+/g, "") : "";
}

async function decodePortableBackupCode(rawInput, passphrase = "") {
  if (typeof rawInput === "string" && rawInput.length > BACKUP_IMPORT_MAX_RAW_CHARS) {
    throw createBackupSizeLimitError(
      "حجم رمز أو ملف النسخة الاحتياطية يتجاوز الحد الأقصى المسموح به (2 ميجابايت). لم يتم تعديل بياناتك."
    );
  }
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";
  if (!trimmed) {
    throw new Error("يرجى لصق نص النسخة الاحتياطية أو اختيار ملف نسخة احتياطية أولاً.");
  }

  if (trimmed.startsWith("{")) {
    try {
      return { needsPassphrase: false, envelope: JSON.parse(trimmed) };
    } catch {
      throw new Error("تعذر قراءة ملف النسخة الاحتياطية؛ تأكد من سلامة الملف. لم يتم تعديل بياناتك.");
    }
  }

  const compact = extractPortableBackupCode(trimmed);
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
    throw new Error("صيغة النسخة الاحتياطية غير معروفة. يرجى اختيار ملف نسخة احتياطية صالح أو لصق نص النسخة الاحتياطية.");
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

function parsePlainObject(val) {
  const obj = parseJsonValueIfString(val);
  return isPlainQadaObject(obj) ? obj : null;
}

// Delegates to normalizeTasbihState so customPresets and customLabel are preserved consistently.
function normalizeTasbihBackupValue(raw) {
  const obj = parsePlainObject(raw);
  return obj ? normalizeTasbihState(obj) : null;
}

function normalizeLocationSettingsBackupValue(raw) {
  const obj = parsePlainObject(raw);
  if (!obj) return null;
  const out = { version: 1 };
  const loc = parseSavedLocationRecord(obj, obj.source);
  if (loc) {
    out.lat = loc.lat;
    out.lng = loc.lng;
    out.cityAr = loc.cityAr;
    out.countryAr = loc.countryAr;
    out.tz = loc.tz;
    out.source = loc.source;
  }
  if (typeof obj.onlineGeocodingEnabled === "boolean") {
    out.onlineGeocodingEnabled = obj.onlineGeocodingEnabled;
  }
  if (typeof obj.method === "string") {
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

function normalizeProgressSteps(steps) {
  if (!Array.isArray(steps)) return [];
  return Array.from(new Set(steps.map(Number).filter(n => Number.isInteger(n) && n >= 0))).sort((a, b) => a - b);
}

function pruneProgressStore(rawStore, maxDays = PROGRESS_MAX_DAYS) {
  if (!isPlainQadaObject(rawStore)) return {};
  const validKeys = Object.keys(rawStore).filter(isValidBackupDateKey).sort();
  const limit = Number.isInteger(maxDays) && maxDays > 0 ? maxDays : 60;
  const keptKeys = validKeys.length > limit ? validKeys.slice(-limit) : validKeys;
  const cleaned = Object.create(null);
  for (const dateKey of keptKeys) {
    const dayMap = rawStore[dateKey];
    if (!isPlainQadaObject(dayMap)) continue;
    const dayOut = Object.create(null);
    for (const itemId of Object.keys(dayMap)) {
      if (!isSafeObjectKey(itemId)) continue;
      const rec = dayMap[itemId];
      if (!isPlainQadaObject(rec)) continue;
      dayOut[itemId] = {
        done: Boolean(rec.done),
        steps: normalizeProgressSteps(rec.steps)
      };
    }
    if (Object.keys(dayOut).length > 0) {
      cleaned[dateKey] = toPlainObject(dayOut);
    }
  }
  return toPlainObject(cleaned);
}

function normalizeTimerFiltersBackupValue(raw) {
  const obj = parsePlainObject(raw);
  if (!obj) return undefined;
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

  if (key === PROGRESS_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? pruneProgressStore(obj) : undefined;
  }
  if (key === DAILY_LOG_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? pruneDailyLog(migrateLegacyDailyLogKeys(obj), now) : undefined;
  }
  if (key === WORSHIP_HISTORY_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? pruneWorshipHistory(migrateLegacyWorshipHistoryKeys(obj), now) : undefined;
  }
  if (key === QADA_LEDGER_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? normalizeQadaLedger(obj) : undefined;
  }
  if (key === TASBIH_STATE_KEY) {
    return normalizeTasbihBackupValue(rawVal) || undefined;
  }
  if (key === TIMER_FILTERS_STORAGE_KEY) {
    return normalizeTimerFiltersBackupValue(rawVal);
  }
  if (key === RECENT_SEARCHES_KEY) {
    const arr = parseJsonValueIfString(rawVal);
    return Array.isArray(arr) ? normalizeRecentSearchesList(arr) : undefined;
  }
  if (key === HIJRI_OFFSET_KEY) {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return undefined;
    return String(Math.max(HIJRI_OFFSET_MIN, Math.min(HIJRI_OFFSET_MAX, Math.round(num))));
  }
  if (key === READER_FONT_SIZE_KEY) {
    const num = Number(rawVal);
    return Number.isFinite(num) ? String(clampReaderFontSize(num)) : undefined;
  }
  if (key === READER_PREFS_KEY) {
    const obj = parsePlainObject(rawVal);
    if (!obj) return undefined;
    const out = {
      fontSize: clampReaderFontSize(obj.fontSize ?? 17),
      lineHeight: normalizeReaderLineHeight(obj.lineHeight ?? 2.15),
      sepia: Boolean(obj.sepia)
    };
    if (typeof obj.showTashkeel === "boolean") out.showTashkeel = obj.showTashkeel;
    return out;
  }
  if (key === BOOKMARKS_KEY) {
    const arr = parseJsonValueIfString(rawVal);
    return Array.isArray(arr) ? normalizeBookmarksList(arr) : undefined;
  }
  if (key === COLLECTIONS_KEY) {
    const arr = parseJsonValueIfString(rawVal);
    return Array.isArray(arr) ? normalizeCollectionsStore(arr, []) : undefined;
  }
  if (key === READING_PROGRESS_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? pruneReadingProgressMap(obj) : undefined;
  }
  if (key === RECENT_READS_KEY) {
    const arr = parseJsonValueIfString(rawVal);
    if (!Array.isArray(arr)) return undefined;
    const maxItems = RECENT_READS_MAX_ITEMS;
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
  if (key === ALERT_PREFS_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? normalizeAlertPrefs(obj) : undefined;
  }
  if (key === LOCATION_STORAGE_KEY) {
    const obj = parsePlainObject(rawVal);
    const rec = obj ? parseSavedLocationRecord(obj, obj.source) : null;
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
  if (key === LOCATION_SETTINGS_KEY) {
    return normalizeLocationSettingsBackupValue(rawVal) || undefined;
  }
  if (key === CALC_SETTINGS_KEY) {
    const obj = parsePlainObject(rawVal);
    return obj ? normalizeCalcSettings(obj) : undefined;
  }
  if (key === THEME_KEY) {
    const v = String(rawVal).trim();
    return v === "dark" || v === "light" ? v : undefined;
  }
  if (key === CONTRAST_KEY) {
    const v = String(rawVal).trim();
    return v === "high" || v === "normal" ? v : undefined;
  }
  if (key === SHURUQ_TOGGLE_KEY || key === ASR_FADILA_TOGGLE_KEY || key === ISHA_OPT_TOGGLE_KEY || key === EXCUSED_PAUSE_ACTIVE_KEY) {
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

  const qadaExcluded = sourceEnvelope.includeQada === false && !Object.hasOwn(normalizedData, QADA_LEDGER_KEY);

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: typeof sourceEnvelope.exportedAt === "string" ? sourceEnvelope.exportedAt : null,
    isStandaloneQada,
    qadaExcluded,
    data: normalizedData,
    counts: {
      worshipDays,
      dailyLogDays,
      progressDays,
      qadaRemainingTotal,
      hasQada: Boolean(qadaTotals),
      qadaExcluded,
      bookmarksCount: bookmarkIdSet.size,
      collectionsCount,
      readingProgressCount,
      settingsCount,
      totalKeys,
      ignoredKeysCount
    }
  };
}

function mergeProgressStores(existing, incoming) {
  const out = Object.create(null);
  const addStore = src => {
    if (!isPlainQadaObject(src)) return;
    for (const dateKey of Object.keys(src)) {
      if (!isValidBackupDateKey(dateKey)) continue;
      const dayMap = src[dateKey];
      if (!isPlainQadaObject(dayMap)) continue;
      for (const itemId of Object.keys(dayMap)) {
        if (!isSafeObjectKey(itemId)) continue;
        const rec = dayMap[itemId];
        if (!isPlainQadaObject(rec)) continue;
        if (!out[dateKey]) out[dateKey] = Object.create(null);
        const prev = out[dateKey][itemId];
        const nextSteps = normalizeProgressSteps(rec.steps);
        out[dateKey][itemId] = prev
          ? { done: Boolean(prev.done || rec.done), steps: normalizeProgressSteps([...prev.steps, ...nextSteps]) }
          : { done: Boolean(rec.done), steps: nextSteps };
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
        const merged = mergeStationRecord(existingDay ? existingDay[stId] : undefined, dayMap[stId]);
        if (merged) {
          if (!out[dateKey]) out[dateKey] = Object.create(null);
          out[dateKey][stId] = merged;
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
  return pruneDailyLog(plain, now);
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
    const merged = mergeWorshipDayEntries(prevVal, nextVal);
    if (merged) out[dateKey] = merged;
  }
  const plain = toPlainObject(out);
  return pruneWorshipHistory(plain, now);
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
  return normalizeCollectionsStore(combined, []);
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
  return pruneReadingProgressMap(plain);
}

function mergeRecentReadsLists(existing, incoming) {
  const maxItems = RECENT_READS_MAX_ITEMS;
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

  const refNow = normalizeBackupDate(now);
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
  const refNow = normalizeBackupDate(now);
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
    const prevVal = Object.hasOwn(snapshot.entries, key) ? snapshot.entries[key] : null;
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
  notifyBackupDataChanged();
  return true;
}

function writeBackupEntry(key, val) {
  localStorage.setItem(key, BACKUP_JSON_KEY_SET.has(key) ? JSON.stringify(val) : String(val));
}

function mergeBookmarksLists(existing, incoming) {
  const toPositiveIds = arr => (Array.isArray(arr) ? arr.map(Number).filter(n => Number.isInteger(n) && n > 0) : []);
  return Array.from(new Set([...toPositiveIds(existing), ...toPositiveIds(incoming)]));
}

const BACKUP_MERGE_HANDLERS = {
  [PROGRESS_KEY]: { fallback: {}, merge: (existing, val) => mergeProgressStores(existing, val) },
  [DAILY_LOG_KEY]: { fallback: {}, merge: (existing, val, now) => mergeDailyLogs(existing, val, now) },
  [WORSHIP_HISTORY_KEY]: { fallback: {}, merge: (existing, val, now) => mergeWorshipHistories(existing, val, now) },
  [QADA_LEDGER_KEY]: { fallback: null, merge: (existing, val, now) => mergeQadaLedgers(existing, val, now) },
  [RECENT_SEARCHES_KEY]: { fallback: [], merge: (existing, val) => mergeRecentSearchesLists(existing, val) },
  [BOOKMARKS_KEY]: { fallback: [], merge: (existing, val) => mergeBookmarksLists(existing, val) },
  [COLLECTIONS_KEY]: { fallback: [], merge: (existing, val) => mergeCollectionsLists(existing, val) },
  [READING_PROGRESS_KEY]: { fallback: {}, merge: (existing, val) => mergeReadingProgressMaps(existing, val) },
  [RECENT_READS_KEY]: { fallback: [], merge: (existing, val) => mergeRecentReadsLists(existing, val) }
};

function applyBackupRestore(validated, mode = "merge", now = new Date()) {
  if (!validated || !validated.data || typeof validated.data !== "object") {
    throw new Error("لا توجد بيانات صالحة للاستعادة.");
  }
  const restoreMode = mode === "replace" ? "replace" : "merge";
  const incoming = validated.data;

  capturePreRestoreSnapshot(now);

  const qadaExcluded = Boolean(validated.qadaExcluded);

  if (restoreMode === "replace") {
    const keysToClear = validated.isStandaloneQada ? [QADA_LEDGER_KEY] : BACKUP_ALLOWED_KEYS;
    for (const key of keysToClear) {
      if (qadaExcluded && key === QADA_LEDGER_KEY) continue;
      try {
        localStorage.removeItem(key);
      } catch {}
    }
    for (const key of Object.keys(incoming)) {
      try {
        writeBackupEntry(key, incoming[key]);
      } catch {}
    }
  } else {
    for (const key of Object.keys(incoming)) {
      const val = incoming[key];
      try {
        const handler = Object.hasOwn(BACKUP_MERGE_HANDLERS, key) ? BACKUP_MERGE_HANDLERS[key] : null;
        if (handler) {
          const existing = readLocalStorageJson(key, handler.fallback);
          localStorage.setItem(key, JSON.stringify(handler.merge(existing, val, now)));
        } else {
          writeBackupEntry(key, val);
        }
      } catch {}
    }
  }

  notifyBackupDataChanged();
  return {
    mode: restoreMode,
    restoredKeys: Object.keys(incoming).length
  };
}

function rehydrateAppStateAfterImport() {
  try {
    applyTheme(localStorage.getItem(THEME_KEY) || "light", false);
  } catch {}
  try {
    applyContrast(localStorage.getItem(CONTRAST_KEY), false);
  } catch {}
  try {
    WORSHIP_TOGGLES.forEach(({ selector, stateKey, storageKey }) => {
      const val = localStorage.getItem(storageKey) === "1";
      state[stateKey] = val;
      const el = $(selector);
      if (el) el.checked = val;
    });
  } catch {}
  try {
    hydrateSavedLocationState();
  } catch {}
  state.calcSettings = readCalcSettings();
  state.alertPrefs = loadAlertPrefs();
  state.timerFilters = loadTimerFilters();
  state.recentSearches = normalizeRecentSearchesList(readLocalStorageJson(RECENT_SEARCHES_KEY, []));
  if (typeof lazyHooks.loadQadaLedger === "function") {
    lazyHooks.loadQadaLedger();
  } else {
    state.qadaLedger = normalizeQadaLedger(readLocalStorageJson(QADA_LEDGER_KEY, null));
  }
  loadReaderPrefs();
  loadHijriDate();
  loadProgressStore();
  loadDailyLog();
  loadWorshipHistory();
  loadTasbihState();

  try { renderWorshipTimes(); } catch {}
  try { coreHooks.triggerBackgroundAlertSync?.({ force: true }); } catch {}
  try { syncLocationUI(); } catch {}
  try { syncAlertPrefsUI(); } catch {}
  try { coreHooks.syncSettingsQadaControls?.(); } catch {}
  try { coreHooks.syncSettingsTasbihControls?.(); } catch {}
  try { renderTasbihUI(); } catch {}
  const activePage = typeof document !== "undefined" ? document.body?.dataset?.page : "";
  try { if (state.activeTab === "tracker" || activePage === "tracker") renderTrackerTab(); } catch {}
  try { if (state.activeTab === "library" || activePage === "library") renderLibraryTab(); } catch {}
  if (state.activeTab === "calendar" || activePage === "calendar") {
    try { renderCalendar(); } catch {}
    try { renderDayOccasions(); } catch {}
    try { refreshCalendarTools(); } catch {}
  }
}

function canShareBackupText() {
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

async function downloadBackupBlob(envelope, now = new Date(), options = {}) {
  const rawName = typeof options?.filename === "string" && options.filename.trim()
    ? options.filename.trim()
    : (options?.standaloneQada ? getQadaBackupFilename(now) : getBackupFilename(now));
  const filename = rawName.endsWith(".amli") ? rawName : `${rawName}.amli`;
  const encoded = await encodePortableBackupCode(envelope);
  const blob = new Blob([encoded.code], { type: BACKUP_FILE_MIME });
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
  return { method: "download", filename, mimeType: BACKUP_FILE_MIME, code: encoded.code, encrypted: encoded.encrypted, compressed: encoded.compressed };
}

async function downloadQadaBackupBlob(now = new Date()) {
  const envelope = buildStandaloneQadaEnvelope(now);
  return downloadBackupBlob(envelope, now, { standaloneQada: true });
}

async function shareBackupText(envelope, options = {}) {
  const encoded = await encodePortableBackupCode(envelope);
  const isStandaloneQada = Boolean(options?.standaloneQada) || isStandaloneQadaPayload(envelope);
  const shareText = isStandaloneQada ? formatQadaBackupShareText(encoded.code) : formatBackupShareText(encoded.code);
  const shareTitle = isStandaloneQada
    ? "نسخة سجل القضاء وخطة السداد — عملي (مفاتيح الجنان)"
    : "نسخة احتياطية — عملي (مفاتيح الجنان)";
  if (canShareBackupText()) {
    try {
      await navigator.share({
        title: shareTitle,
        text: shareText
      });
      return { method: "share", code: encoded.code, shareText, encrypted: encoded.encrypted, compressed: encoded.compressed };
    } catch (err) {
      if (err && err.name === "AbortError") {
        return { method: "cancelled", code: encoded.code, shareText, encrypted: encoded.encrypted, compressed: encoded.compressed };
      }
    }
  }
  const copied = await copyTextFallback(shareText);
  if (copied) {
    return { method: "copy", code: encoded.code, shareText, encrypted: encoded.encrypted, compressed: encoded.compressed };
  }
  throw new Error(
    isStandaloneQada
      ? "تعذرت مشاركة أو نسخ نص سجل القضاء وخطة السداد."
      : "تعذرت مشاركة أو نسخ نص النسخة الاحتياطية."
  );
}

async function shareQadaBackupText(now = new Date()) {
  const envelope = buildStandaloneQadaEnvelope(now);
  return shareBackupText(envelope, { standaloneQada: true });
}

function supportsFileHandleSync() {
  return typeof window !== "undefined" && typeof window.showSaveFilePicker === "function";
}

function openBackupHandleDb() {
  return new Promise(resolve => {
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
          try {
            if (typeof localStorage !== "undefined") localStorage.setItem(LINKED_BACKUP_ACTIVE_KEY, "1");
          } catch {}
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

async function mutateBackupHandleStore(op) {
  const db = await openBackupHandleDb();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(BACKUP_HANDLE_STORE_NAME, "readwrite");
      op(tx.objectStore(BACKUP_HANDLE_STORE_NAME));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function storeBackupHandle(handle, updatedAt = new Date().toISOString()) {
  state.linkedBackupHandle = handle;
  state.linkedBackupUpdatedAt = updatedAt;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(LINKED_BACKUP_ACTIVE_KEY, "1");
  } catch {}
  return mutateBackupHandleStore(store => store.put({ handle, updatedAt }, BACKUP_HANDLE_KEY));
}

async function clearStoredBackupHandle() {
  cancelLinkedBackupAutoSync();
  state.linkedBackupHandle = null;
  state.linkedBackupUpdatedAt = null;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(LINKED_BACKUP_ACTIVE_KEY);
  } catch {}
  return mutateBackupHandleStore(store => store.delete(BACKUP_HANDLE_KEY));
}

async function writeBackupCodeToFileHandle(handle, envelope, { silent = false } = {}) {
  if (!handle || typeof handle.createWritable !== "function") {
    if (silent) return false;
    throw new Error("تعذر الوصول إلى الملف المرتبط.");
  }
  if (typeof handle.queryPermission === "function") {
    let perm = await handle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted" && !silent && typeof handle.requestPermission === "function") {
      perm = await handle.requestPermission({ mode: "readwrite" });
    }
    if (perm !== "granted") {
      if (silent) return false;
      throw new Error("لم يتم منح إذن الكتابة إلى الملف المرتبط.");
    }
  }
  const encoded = await encodePortableBackupCode(envelope);
  const writable = await handle.createWritable();
  await writable.write(encoded.code);
  await writable.close();
  return true;
}

async function linkBackupFile(now = new Date()) {
  if (!supportsFileHandleSync()) {
    throw new Error("هذا المتصفح لا يدعم ربط ملف محلي.");
  }
  const handle = await window.showSaveFilePicker({
    suggestedName: getBackupFilename(now),
    types: [
      {
        description: "ملف نسخة احتياطية",
        accept: { [BACKUP_FILE_MIME]: [".amli"] }
      }
    ]
  });
  const envelope = buildBackupEnvelope(now);
  await writeBackupCodeToFileHandle(handle, envelope);
  const updatedAt = now.toISOString();
  await storeBackupHandle(handle, updatedAt);
  return { name: handle.name || "amli-backup.amli", updatedAt };
}

function refreshLinkedBackupStatusEl(handle) {
  if (typeof document === "undefined" || !state.backupDialogOpen) return;
  const nameEl = $("#backupLinkedFileName");
  if (!nameEl || !handle) return;
  const ts = state.linkedBackupUpdatedAt ? ` • آخر تحديث تلقائي: ${formatGregorianTimestampAr(state.linkedBackupUpdatedAt)}` : "";
  nameEl.textContent = `${handle.name || "ملف النسخة الاحتياطية"}${ts}`;
}

async function syncLinkedBackupFileSilently(now = new Date()) {
  try {
    const handle = await readStoredBackupHandle();
    if (!handle || typeof handle.createWritable !== "function") {
      return { ok: false, reason: "no-handle" };
    }
    if (typeof handle.queryPermission === "function") {
      const perm = await handle.queryPermission({ mode: "readwrite" });
      if (perm !== "granted") {
        return { ok: false, reason: "permission-required" };
      }
    }
    const refNow = normalizeBackupDate(now);
    const envelope = buildBackupEnvelope(refNow);
    const wrote = await writeBackupCodeToFileHandle(handle, envelope, { silent: true });
    if (!wrote) {
      return { ok: false, reason: "write-skipped" };
    }
    const updatedAt = refNow.toISOString();
    await storeBackupHandle(handle, updatedAt);
    refreshLinkedBackupStatusEl(handle);
    return { ok: true, name: handle.name || "amli-backup.amli", updatedAt };
  } catch {
    return { ok: false, reason: "error" };
  }
}

function cancelLinkedBackupAutoSync() {
  if (linkedBackupAutoSyncTimerId !== null) {
    clearTimeout(linkedBackupAutoSyncTimerId);
    linkedBackupAutoSyncTimerId = null;
  }
  linkedBackupAutoSyncPending = false;
}

function scheduleLinkedBackupAutoSync(delayMs = LINKED_BACKUP_AUTO_SYNC_DEBOUNCE_MS) {
  if (linkedBackupAutoSyncInFlight) {
    linkedBackupAutoSyncPending = true;
    return;
  }
  if (linkedBackupAutoSyncTimerId !== null) {
    clearTimeout(linkedBackupAutoSyncTimerId);
    linkedBackupAutoSyncTimerId = null;
  }
  const wait = Number.isFinite(delayMs) && delayMs >= 0 ? delayMs : LINKED_BACKUP_AUTO_SYNC_DEBOUNCE_MS;
  linkedBackupAutoSyncTimerId = setTimeout(async () => {
    linkedBackupAutoSyncTimerId = null;
    if (linkedBackupAutoSyncInFlight) {
      linkedBackupAutoSyncPending = true;
      return;
    }
    linkedBackupAutoSyncInFlight = true;
    try {
      await syncLinkedBackupFileSilently();
    } finally {
      linkedBackupAutoSyncInFlight = false;
      if (linkedBackupAutoSyncPending) {
        linkedBackupAutoSyncPending = false;
        scheduleLinkedBackupAutoSync(wait);
      }
    }
  }, wait);
  if (linkedBackupAutoSyncTimerId && typeof linkedBackupAutoSyncTimerId.unref === "function") {
    linkedBackupAutoSyncTimerId.unref();
  }
}

lazyHooks.scheduleLinkedBackupAutoSync = scheduleLinkedBackupAutoSync;

function openBackupModal(triggerEl = null, options = {}) {
  resetSharedModalState("backupDialogOpen");
  const initialTab = options.initialTab === "import" ? "import" : "export";
  const hasFileHandleSync = supportsFileHandleSync();

  const currentEnv = buildBackupEnvelope();
  const currentWorshipDays = currentEnv.data.mafatih_worship_history
    ? Object.keys(currentEnv.data.mafatih_worship_history).length
    : 0;

  $("#dlgTitle").textContent = "النسخ الاحتياطي والاستعادة";
  $("#dlgBody").innerHTML = `
    <div class="backup-dlg-stack" id="backupDialog">
      <div class="backup-dlg-tabs" id="backupDlgTabs" role="tablist" aria-label="أقسام النسخ الاحتياطي">
        <button type="button" class="backup-dlg-tab sl" id="backupTabExport" role="tab" aria-selected="${String(initialTab === "export")}" aria-controls="backupPanelExport" tabindex="${initialTab === "export" ? "0" : "-1"}">تصدير ومشاركة</button>
        <button type="button" class="backup-dlg-tab sl" id="backupTabImport" role="tab" aria-selected="${String(initialTab === "import")}" aria-controls="backupPanelImport" tabindex="${initialTab === "import" ? "0" : "-1"}">استيراد واستعادة</button>
      </div>

      <div class="backup-panel" id="backupPanelExport" role="tabpanel" aria-labelledby="backupTabExport" ${initialTab === "export" ? "" : "hidden"}>
        ${hasFileHandleSync ? `
        <div class="backup-sec" id="backupLinkedFileSection">
          <div class="backup-sec-title">
            <span>مزامنة تلقائية مع ملف محلي مرتبط</span>
          </div>
          <p class="backup-sec-note">اربط ملف نسخة احتياطية داخل مجلد متزامن (مثل iCloud أو Google Drive أو OneDrive) ليتم تحديث النسخة الاحتياطية تلقائياً عند كل تغيير في بياناتك.</p>
          <div id="backupLinkedFileStatus" hidden>
            <span class="backup-file-pill" id="backupLinkedFileName"></span>
          </div>
          <div class="backup-btn-row">
            <button type="button" class="btn tonal sl" id="backupLinkFileBtn">ربط ملف نسخ احتياطي</button>
            <button type="button" class="btn outlined sl" id="backupUnlinkFileBtn" hidden>إلغاء الربط</button>
          </div>
        </div>` : ""}

        <div class="backup-sec" id="backupFullExportSection">
          <div class="backup-sec-title">
            <span>مشاركة أو تنزيل ملف النسخة الاحتياطية</span>
          </div>
          <p class="backup-sec-note">يشمل سجل المتابعة (${formatArCount(currentWorshipDays, { one: "يوم واحد", two: "يومان", few: "أيام", many: "يوماً", other: "يوم" })})، سجل القضاء وخطة السداد، التسبيح، المجموعات والمفضلة، والإعدادات. يتم الحفظ محلياً فقط دون أي خادم.</p>
          <div class="backup-btn-row">
            <button type="button" class="btn btn-primary sl" id="backupDownloadBtn" aria-label="${coreHooks.buildAccessibleButtonLabel("تصدير ملف", "النسخة الاحتياطية الكاملة")}">
              ${ic("download", "s16")}
              <span>تصدير ملف</span>
            </button>
            <button type="button" class="btn tonal sl" id="backupShareBtn" aria-label="${coreHooks.buildAccessibleButtonLabel("مشاركة", "النسخة الاحتياطية الكاملة")}">
              ${ic("share", "s16")}
              <span>مشاركة</span>
            </button>
          </div>
        </div>

        <div class="backup-sec" id="backupQadaSection">
          <div class="backup-sec-title">
            <span>سجل القضاء وخطة السداد</span>
          </div>
          <p class="backup-sec-note">تصدير أو مشاركة نسخة مستقلة لبيانات القضاء وخطة السداد فقط، علماً بأنها مشمولة تلقائياً ضمن النسخة الاحتياطية الكاملة أعلاه.</p>
          <div class="backup-btn-row">
            <button type="button" class="btn outlined sl" id="backupDownloadQadaBtn" aria-label="${coreHooks.buildAccessibleButtonLabel("تصدير ملف", "سجل القضاء وخطة السداد")}">
              ${ic("download", "s16")}
              <span>تصدير ملف</span>
            </button>
            <button type="button" class="btn tonal sl" id="backupShareQadaBtn" aria-label="${coreHooks.buildAccessibleButtonLabel("مشاركة", "سجل القضاء وخطة السداد")}">
              ${ic("share", "s16")}
              <span>مشاركة</span>
            </button>
          </div>
        </div>

        <div class="backup-error-box" id="backupExportError" role="alert" hidden></div>
      </div>

      <div class="backup-panel" id="backupPanelImport" role="tabpanel" aria-labelledby="backupTabImport" ${initialTab === "import" ? "" : "hidden"}>
        <div class="backup-sec">
          <div class="backup-sec-title">
            <span>استيراد من نص أو ملف نسخة احتياطية</span>
          </div>
          <p class="backup-sec-note">اختر ملف نسخة احتياطية أو الصق رسالة النسخة الاحتياطية لمعاينة البيانات قبل الاستعادة. يدعم أيضاً ملفات سجل القضاء وخطة السداد.</p>
          <div class="backup-btn-row backup-file-picker">
            <input type="file" class="sr-only backup-file-input" id="backupImportFileInput" accept=".amli">
            <label class="btn tonal sl backup-file-label" for="backupImportFileInput">
              ${ic("upload", "s16")}
              <span>استيراد ملف</span>
            </label>
          </div>
          <textarea class="backup-textarea" id="backupImportCodeInput" placeholder="الصق نص النسخة الاحتياطية أو محتوى ملف النسخة هنا..." aria-label="نص النسخة الاحتياطية للاستيراد"></textarea>
          <div class="backup-field" id="backupImportPassphraseWrap" hidden>
            <label class="backup-field-label" for="backupImportPassphrase">كلمة مرور فك التشفير</label>
            <input type="password" class="backup-input" id="backupImportPassphrase" autocomplete="off" placeholder="أدخل كلمة مرور فك التشفير..." hidden>
          </div>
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
    bindTablistKeyboard(tabsBar, () => [tabExport, tabImport], (_tab, idx) => {
      switchBackupTab(idx === 1 ? "import" : "export", { focusTab: true });
    });
  }

  const showExportErr = msg => {
    const el = $("#backupExportError");
    if (!el) return;
    el.textContent = msg || "";
    el.hidden = !msg;
  };

  const showImportErr = (msg, targetInput = null) => {
    const el = $("#backupImportError");
    const codeEl = $("#backupImportCodeInput");
    const pwdEl = $("#backupImportPassphrase");
    clearFieldError([codeEl, pwdEl], el);
    if (!msg) return;
    const field = targetInput || (pwdEl && !pwdEl.hidden ? pwdEl : codeEl);
    setFieldError(field, el, msg, { focus: Boolean(targetInput) });
  };

  const notifyAction = msg => {
    toast(msg);
    announceStatus(msg);
  };

  const bindExportAction = (sel, actionFn, fallbackErr) => {
    const btn = $(sel);
    if (!btn) return;
    btn.onclick = async () => {
      showExportErr("");
      try {
        await actionFn();
      } catch (err) {
        showExportErr(err && err.message ? err.message : fallbackErr);
      }
    };
  };

  bindExportAction("#backupShareBtn", async () => {
    const res = await shareBackupText(buildBackupEnvelope(new Date()));
    if (res.method === "share") notifyAction("تمت مشاركة نص النسخة الاحتياطية");
    else if (res.method === "copy") notifyAction("تم نسخ نص النسخة الاحتياطية إلى الحافظة");
  }, "تعذرت مشاركة النسخة الاحتياطية.");

  bindExportAction("#backupDownloadBtn", async () => {
    await downloadBackupBlob(buildBackupEnvelope(new Date()));
    notifyAction("تم تصدير ملف النسخة الاحتياطية");
  }, "تعذر تصدير ملف النسخة الاحتياطية.");

  bindExportAction("#backupDownloadQadaBtn", async () => {
    await downloadQadaBackupBlob(new Date());
    notifyAction("تم تصدير ملف سجل القضاء وخطة السداد");
  }, "تعذر تصدير ملف سجل القضاء وخطة السداد.");

  bindExportAction("#backupShareQadaBtn", async () => {
    const res = await shareQadaBackupText(new Date());
    if (res.method === "share") notifyAction("تمت مشاركة نص سجل القضاء وخطة السداد");
    else if (res.method === "copy") notifyAction("تم نسخ نص سجل القضاء وخطة السداد إلى الحافظة");
  }, "تعذرت مشاركة سجل القضاء وخطة السداد.");

  function syncLinkedFileUI(handle) {
    if (!hasFileHandleSync) return;
    const statusWrap = $("#backupLinkedFileStatus");
    const linkBtn = $("#backupLinkFileBtn");
    const unlinkBtn = $("#backupUnlinkFileBtn");
    const hasHandle = Boolean(handle);
    if (statusWrap) statusWrap.hidden = !hasHandle;
    if (unlinkBtn) {
      if (hasHandle) {
        unlinkBtn.hidden = false;
      } else {
        hideAndMoveFocus(unlinkBtn, [linkBtn, $("#dlgCloseBtn")]);
      }
    }
    if (linkBtn) linkBtn.textContent = hasHandle ? "تغيير الملف المرتبط" : "ربط ملف نسخ احتياطي";
    if (hasHandle) refreshLinkedBackupStatusEl(handle);
  }

  if (hasFileHandleSync) {
    readStoredBackupHandle().then(h => {
      if (state.backupDialogOpen) syncLinkedFileUI(h);
    });
    if ($("#backupLinkFileBtn")) {
      $("#backupLinkFileBtn").onclick = async () => {
        showExportErr("");
        try {
          const info = await linkBackupFile(new Date());
          syncLinkedFileUI(state.linkedBackupHandle);
          toast(`تم ربط الملف للتحديث التلقائي: ${info.name}`);
          announceStatus("تم ربط ملف النسخ الاحتياطي للتحديث التلقائي");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          showExportErr(err && err.message ? err.message : "تعذر ربط ملف النسخ الاحتياطي.");
        }
      };
    }
    if ($("#backupUnlinkFileBtn")) {
      $("#backupUnlinkFileBtn").onclick = async () => {
        await clearStoredBackupHandle();
        syncLinkedFileUI(null);
        toast("تم إلغاء ربط الملف");
        announceStatus("تم إلغاء ربط ملف النسخ الاحتياطي");
      };
    }
  }

  const codeInput = $("#backupImportCodeInput");
  const pwdInputImport = $("#backupImportPassphrase");
  const pwdWrapImport = $("#backupImportPassphraseWrap");
  const fileInput = $("#backupImportFileInput");
  const previewBox = $("#backupImportPreview");

  function syncImportPassphraseVisibility() {
    if (!codeInput || !pwdInputImport) return;
    const extracted = extractPortableBackupCode(codeInput.value);
    const isEnc = Boolean(extracted && extracted.startsWith(BACKUP_PREFIX_ENC));
    pwdInputImport.hidden = !isEnc;
    if (pwdWrapImport) pwdWrapImport.hidden = !isEnc;
  }

  if (codeInput) {
    codeInput.oninput = () => {
      syncImportPassphraseVisibility();
      pendingValidated = null;
      if (previewBox) previewBox.hidden = true;
      showImportErr("");
    };
  }
  if (pwdInputImport) {
    pwdInputImport.oninput = () => {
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
        if (pwdWrapImport) pwdWrapImport.hidden = false;
        if (pwdInputImport) {
          pwdInputImport.hidden = false;
        }
        showImportErr("هذه النسخة مشفرة؛ أدخل كلمة المرور ثم اضغط معاينة النسخة الاحتياطية.", pwdInputImport);
        return;
      }
      const validated = validateAndNormalizeBackupEnvelope(decoded.envelope);
      pendingValidated = validated;
      const statsEl = $("#backupPreviewStats");
      const dateEl = $("#backupPreviewDate");
      if (dateEl) dateEl.textContent = formatGregorianTimestampAr(validated.exportedAt);
      if (statsEl) {
        const c = validated.counts;
        const qadaPreviewVal = c.qadaExcluded ? "غير مشمول" : String(c.qadaRemainingTotal);
        statsEl.innerHTML = `
          <div class="backup-preview-stat"><span class="backup-preview-val">${c.worshipDays}</span><span class="backup-preview-lbl">أيام سجل المتابعة</span></div>
          <div class="backup-preview-stat"><span class="backup-preview-val">${qadaPreviewVal}</span><span class="backup-preview-lbl">متبقي سجل القضاء</span></div>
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
  BACKUP_FILE_MIME,
  BACKUP_SHARE_HEADER,
  QADA_BACKUP_SHARE_HEADER,
  BACKUP_ROLLBACK_SESSION_KEY,
  getBackupFilename,
  getQadaBackupFilename,
  buildBackupEnvelope,
  buildStandaloneQadaEnvelope,
  formatBackupShareText,
  formatQadaBackupShareText,
  extractPortableBackupCode,
  encodePortableBackupCode,
  decodePortableBackupCode,
  validateAndNormalizeBackupEnvelope,
  applyBackupRestore,
  rehydrateAppStateAfterImport,
  restorePreRestoreSnapshot,
  shareBackupText,
  shareQadaBackupText,
  syncLinkedBackupFileSilently,
  scheduleLinkedBackupAutoSync,
  cancelLinkedBackupAutoSync,
  openBackupModal
};
