/**
 * Unified zero-dependency mock, VM sandbox, and isolated subprocess helpers
 * for `.github/validators/*.mjs`.
 */
import vm from "node:vm";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { state as defaultState, coreHooks as defaultCoreHooks, lazyHooks as defaultLazyHooks } from "../../../assets/js/state.js";
import { REPO_ROOT, readText } from "./load-data.mjs";

const execFileAsync = promisify(execFile);

// --- Environment & Worship state snapshotting (from mock-env.mjs) ---

function cloneSmallSnapshot(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) return val.length <= 32 ? [...val] : val;
  if (Object.getPrototypeOf(val) === Object.prototype) {
    return Object.keys(val).length <= 32 ? { ...val } : val;
  }
  return val;
}

function snapshotHooks(target, spec) {
  const saved = [];
  if (!target || !spec) return saved;
  if (Array.isArray(spec)) {
    for (const key of spec) {
      saved.push([key, Object.hasOwn(target, key), target[key]]);
    }
  } else if (typeof spec === "object") {
    for (const [key, val] of Object.entries(spec)) {
      saved.push([key, Object.hasOwn(target, key), target[key]]);
      target[key] = val;
    }
  }
  return saved;
}

function restoreHooks(target, saved) {
  for (const [key, had, val] of saved) {
    if (had) target[key] = val;
    else delete target[key];
  }
}

export const BAGHDAD_COORDS = Object.freeze({ lat: 33.3152, lng: 44.3661 });
export const BAGHDAD_TZ = "Asia/Baghdad";
export const BAGHDAD_LOCATION = Object.freeze({
  lat: BAGHDAD_COORDS.lat,
  lng: BAGHDAD_COORDS.lng,
  cityAr: "بغداد",
  countryAr: "العراق",
  tz: BAGHDAD_TZ,
  source: "manual"
});

export function withWorshipEnv(options = {}, fn) {
  const {
    coords,
    location,
    cityTimeZone,
    calcSettings,
    data,
    dataById,
    dailyItems,
    hijriDayBuckets,
    calendarSchedule,
    state,
    stateOverrides,
    cleanup,
    ...rest
  } = options;

  const worshipState = {
    coords: { ...(coords || BAGHDAD_COORDS) },
    location: { ...(location || BAGHDAD_LOCATION) },
    cityTimeZone: cityTimeZone ?? BAGHDAD_TZ
  };

  if (calcSettings !== undefined) worshipState.calcSettings = calcSettings;
  if (data !== undefined) worshipState.data = data;
  if (dataById !== undefined) {
    worshipState.dataById = dataById;
  } else if (Array.isArray(data)) {
    worshipState.dataById = new Map(data.map(item => [item.id, item]));
  }
  if (dailyItems !== undefined) worshipState.dailyItems = dailyItems;
  if (hijriDayBuckets !== undefined) worshipState.hijriDayBuckets = hijriDayBuckets;
  if (calendarSchedule !== undefined) worshipState.calendarSchedule = calendarSchedule;
  if (state && typeof state === "object" && !Array.isArray(state)) Object.assign(worshipState, state);
  if (stateOverrides && typeof stateOverrides === "object") Object.assign(worshipState, stateOverrides);

  const coreHooksObj = rest.coreHooksTarget || defaultCoreHooks;
  return withMockEnv(
    {
      ...rest,
      state: worshipState,
      cleanup() {
        try {
          if (typeof cleanup === "function") cleanup();
        } finally {
          coreHooksObj.invalidateWorshipCache?.();
        }
      }
    },
    fn
  );
}

export function withMockEnv(config = {}, fn) {
  const savedGlobals = new Map();

  const snapshotGlobal = key => {
    if (savedGlobals.has(key)) return;
    savedGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  };

  const setGlobal = (key, value) => {
    snapshotGlobal(key);
    const origDesc = savedGlobals.get(key);
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: origDesc ? origDesc.enumerable : true
    });
  };

  const deleteGlobal = key => {
    snapshotGlobal(key);
    delete globalThis[key];
  };

  if (Array.isArray(config.globalKeys)) {
    for (const key of config.globalKeys) snapshotGlobal(key);
  }
  if (config.globals && typeof config.globals === "object") {
    for (const [key, val] of Object.entries(config.globals)) setGlobal(key, val);
  }

  const stateObj = config.stateTarget || defaultState;
  const savedState = new Map();
  const snapshotStateKey = key => {
    if (savedState.has(key)) return;
    savedState.set(key, cloneSmallSnapshot(stateObj[key]));
  };
  if (Array.isArray(config.stateKeys)) {
    for (const key of config.stateKeys) snapshotStateKey(key);
  }
  if (Array.isArray(config.state)) {
    for (const key of config.state) snapshotStateKey(key);
  } else if (config.state && typeof config.state === "object") {
    for (const [key, val] of Object.entries(config.state)) {
      snapshotStateKey(key);
      stateObj[key] = val;
    }
  }

  const coreHooksObj = config.coreHooksTarget || defaultCoreHooks;
  const lazyHooksObj = config.lazyHooksTarget || defaultLazyHooks;
  const savedCoreHooks = snapshotHooks(coreHooksObj, config.coreHooks);
  const savedLazyHooks = snapshotHooks(lazyHooksObj, config.lazyHooks);

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    try {
      if (typeof config.cleanup === "function") config.cleanup();
    } finally {
      for (const [key, desc] of savedGlobals.entries()) {
        if (desc !== undefined) Object.defineProperty(globalThis, key, desc);
        else delete globalThis[key];
      }
      for (const [key, val] of savedState.entries()) stateObj[key] = val;
      restoreHooks(coreHooksObj, savedCoreHooks);
      restoreHooks(lazyHooksObj, savedLazyHooks);
    }
  };

  try {
    const res = fn({ setGlobal, deleteGlobal });
    if (res && typeof res.then === "function") return res.finally(restore);
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

// --- Web Storage mock (from mock-storage.mjs) ---

export function createMockStorage(options = {}) {
  const map = new Map();
  const readCounts = new Map();
  const writeCounts = new Map();
  let readCount = 0;
  let writeCount = 0;
  let removeCount = 0;
  let throwOnGet = Boolean(options.throwOnGet);

  if (options.initial) {
    const entries = options.initial instanceof Map
      ? options.initial.entries()
      : Array.isArray(options.initial)
        ? options.initial
        : Object.entries(options.initial);
    for (const [k, v] of entries) map.set(String(k), String(v));
  }

  const resetCounters = () => {
    readCount = 0;
    writeCount = 0;
    removeCount = 0;
    readCounts.clear();
    writeCounts.clear();
  };

  return {
    map,
    setThrowOnGet(flag) { throwOnGet = Boolean(flag); },
    resetCounters,
    resetReadCount() { readCount = 0; readCounts.clear(); },
    resetWriteCount() { writeCount = 0; writeCounts.clear(); },
    getReadCount(key) { return key !== undefined ? (readCounts.get(key) || 0) : readCount; },
    getWriteCount(key) { return key !== undefined ? (writeCounts.get(key) || 0) : writeCount; },
    getRemoveCount() { return removeCount; },
    getItem(key) {
      readCount += 1;
      readCounts.set(key, (readCounts.get(key) || 0) + 1);
      if (throwOnGet) {
        const err = new Error("SecurityError");
        err.name = "SecurityError";
        throw err;
      }
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
      writeCount += 1;
      writeCounts.set(key, (writeCounts.get(key) || 0) + 1);
    },
    removeItem(key) {
      map.delete(key);
      removeCount += 1;
    },
    clear() {
      map.clear();
      writeCounts.clear();
    },
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index] ?? null; }
  };
}

// --- Web Audio & HTMLAudioElement mocks (from mock-audio.mjs) ---

export function createMockAudioClass(options = {}) {
  const { onPlay, onPause } = options;
  return class MockAudio {
    constructor(url) { this.src = url; }
    play() { return typeof onPlay === "function" ? onPlay(this) : Promise.resolve(); }
    pause() { if (typeof onPause === "function") onPause(this); }
  };
}

export function createMockAudioContextClass(options = {}) {
  const { initialState, onResume, onOscillatorStart } = options;
  return class MockAudioContext {
    constructor() {
      if (initialState !== undefined) this.state = initialState;
      this.currentTime = 0;
      this.destination = {};
    }
    resume() {
      if (typeof onResume === "function") onResume(this);
      if (this.state === "suspended") this.state = "running";
      return Promise.resolve();
    }
    createOscillator() {
      return {
        type: "sine",
        frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        start() { if (typeof onOscillatorStart === "function") onOscillatorStart(); },
        stop() {}
      };
    }
    createGain() {
      return {
        gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {}
      };
    }
  };
}

// --- Notification & Cache API mocks (from mock-notifications.mjs) ---

export function installMockNotification({
  permission = "granted",
  onConstruct = null,
  requestPermission = null,
  windowObj = null,
  href = "https://amli.local/"
} = {}) {
  const MockNotification = function MockNotification(...args) {
    if (typeof onConstruct === "function") onConstruct(...args);
  };
  MockNotification.permission = permission;
  if (typeof requestPermission === "function") {
    MockNotification.requestPermission = (...args) => requestPermission(MockNotification, ...args);
  }
  globalThis.Notification = MockNotification;
  if (windowObj && typeof windowObj === "object") {
    windowObj.Notification = MockNotification;
    globalThis.window = windowObj;
  } else {
    globalThis.window = { location: { href }, Notification: MockNotification };
  }
  return MockNotification;
}

export function createMockCaches(options = {}) {
  const hitUrl = typeof options === "boolean" ? options : (options.hitUrl !== false);
  const fakeCache = {
    async match() { return hitUrl ? { ok: true, status: 200 } : undefined; },
    async put() {},
    async keys() { return []; },
    async delete() { return true; }
  };
  return { async open() { return fakeCache; } };
}

// --- Unified VM Sandbox helpers (from mock-vm.mjs + custom VM loaders) ---

export const STANDARD_VM_GLOBALS = {
  URL,
  URLSearchParams,
  Response,
  Headers,
  Set,
  Map,
  Promise,
  Object,
  Array,
  Number,
  String,
  Boolean,
  Date,
  Error,
  Math,
  JSON,
  RegExp,
  encodeURIComponent,
  console,
  setTimeout,
  clearTimeout
};

export function runInVmSandbox(code, sandbox = {}, { filename, bare = false } = {}) {
  const ctxObj = bare ? Object.assign(Object.create(null), sandbox) : sandbox;
  const ctx = vm.createContext(ctxObj);
  const result = vm.runInContext(code, ctx, filename ? { filename } : undefined);
  return { result, context: ctx, sandbox: ctxObj };
}

function createMockCacheStore({ origin = "https://amli.mustafa-phd.workers.dev" } = {}) {
  const buckets = new Map();
  const getBucket = name => {
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name);
  };
  const normalizeKey = reqOrUrl => new URL(typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url, `${origin}/sw.js`).href;

  function makeCache(name) {
    const map = getBucket(name);
    return {
      async put(reqOrUrl, response) { map.set(normalizeKey(reqOrUrl), response); },
      async match(reqOrUrl, opts = {}) {
        const key = normalizeKey(reqOrUrl);
        if (map.has(key)) return map.get(key);
        if (opts && opts.ignoreSearch) {
          const targetPath = new URL(key).pathname;
          for (const [k, v] of map.entries()) {
            if (new URL(k).pathname === targetPath) return v;
          }
        }
        return undefined;
      },
      async delete(reqOrUrl) { return map.delete(normalizeKey(reqOrUrl)); },
      async keys() { return Array.from(map.keys()).map(url => ({ url })); }
    };
  }

  return {
    buckets,
    caches: {
      async open(name) { return makeCache(name); },
      async keys() { return Array.from(buckets.keys()); },
      async delete(name) { return buckets.delete(name); }
    }
  };
}

export function loadSwSandbox(
  swSrc,
  {
    origin = "https://amli.mustafa-phd.workers.dev",
    fetchImpl = null,
    clients = [],
    onOpenWindow = null,
    onShowNotification = null,
    store = null,
    ResponseCtor = Response,
    evalSuffix = ""
  } = {}
) {
  const listeners = new Map();
  const cacheStore = store || createMockCacheStore({ origin });
  const selfObj = {
    location: new URL(`${origin}/sw.js`),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    skipWaiting() { return Promise.resolve(); },
    clients: {
      claim() { return Promise.resolve(); },
      matchAll() { return Promise.resolve(clients); },
      openWindow(url) { return typeof onOpenWindow === "function" ? onOpenWindow(url) : Promise.resolve({ url }); }
    },
    caches: cacheStore.caches,
    registration: {
      showNotification(title, opts) {
        return Promise.resolve(typeof onShowNotification === "function" ? onShowNotification(title, opts) : undefined);
      }
    }
  };

  const sandbox = {
    ...STANDARD_VM_GLOBALS,
    Response: ResponseCtor,
    self: selfObj,
    caches: cacheStore.caches,
    fetch: fetchImpl
  };
  sandbox.globalThis = sandbox;
  const code = evalSuffix ? `${swSrc}\n${evalSuffix}` : swSrc;
  const { result, context } = runInVmSandbox(code, sandbox, { filename: "sw.js" });
  return { listeners, store: cacheStore, context, result };
}

export function runThemeBootSandbox({
  pathname = "/",
  search = "",
  storageEntries = null,
  themeMetaContent = "#F5FBF8",
  captureHeadAppends = false,
  bootSrc = null
} = {}) {
  const attrs = new Map();
  const styleProps = new Map();
  const appended = [];
  const root = {
    style: { setProperty(k, v) { styleProps.set(k, v); } },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); }
  };
  const themeMeta = { content: themeMetaContent };
  const store = storageEntries instanceof Map
    ? new Map(storageEntries)
    : new Map(Object.entries(storageEntries || {}));

  const sandbox = {
    ...STANDARD_VM_GLOBALS,
    document: {
      documentElement: root,
      head: { appendChild(el) { if (captureHeadAppends) appended.push(el); } },
      getElementById(id) { return id === "themeMeta" ? themeMeta : null; },
      createElement(tag) { return { tagName: String(tag || "").toUpperCase() }; }
    },
    localStorage: { getItem(k) { return store.has(k) ? store.get(k) : null; } },
    location: { pathname, search },
    setTimeout: () => 0
  };
  sandbox.window = sandbox;
  const src = typeof bootSrc === "string" ? bootSrc : readText("assets/js/theme-boot.js");
  runInVmSandbox(src, sandbox, { filename: "assets/js/theme-boot.js" });

  return {
    theme: root.getAttribute("data-theme"),
    readerSurface: root.getAttribute("data-reader-surface"),
    themeMeta: themeMeta.content,
    attrs,
    styleProps,
    appended
  };
}

// --- Isolated subprocess runner for cold-boot harnesses ---

export async function runIsolatedScript(code, { args = [], timeout = 15000, cwd = REPO_ROOT } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", code, ...args],
      { cwd, timeout }
    );
    return { ok: true, error: "", stdout, stderr };
  } catch (err) {
    const detail = (err && (err.stderr || err.stdout || err.message)) || String(err);
    return { ok: false, error: String(detail).trim(), stdout: err?.stdout || "", stderr: err?.stderr || "" };
  }
}

export function runIsolatedScriptSync(code, { args = [], timeout = 15000, cwd = REPO_ROOT } = {}) {
  try {
    const stdout = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", code, ...args],
      { cwd, stdio: "pipe", timeout, encoding: "utf8" }
    );
    return { ok: true, error: "", stdout };
  } catch (err) {
    const detail = (err?.stderr && err.stderr.toString()) || (err?.stdout && err.stdout.toString()) || err?.message || String(err);
    return { ok: false, error: String(detail).trim(), stdout: "" };
  }
}
