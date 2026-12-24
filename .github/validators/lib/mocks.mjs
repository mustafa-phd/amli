/**
 * Unified zero-dependency mock DOM, environment, storage, audio, notification,
 * and VM sandbox helpers for `.github/validators/*.mjs`.
 */
import vm from "node:vm";
import { state as defaultState, coreHooks as defaultCoreHooks, lazyHooks as defaultLazyHooks, invalidateStorageCacheKey, clearStorageCache } from "../../../assets/js/state.js";
import { readText } from "./load-data.mjs";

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

export const NOOP_IDB_DETAIL_HOOKS = Object.freeze({
  readCachedDetailKeysFromIdb: async () => [],
  deleteDetailKeysFromIdb: async () => {}
});

export function createMockServiceWorker(options = {}) {
  const { reg, target, onPostMessage, controller, includeGetRegistration = Boolean(reg) } = options;
  const worker = target ?? (typeof onPostMessage === "function" ? { postMessage: onPostMessage } : { postMessage() {} });
  if (reg) {
    const sw = {
      controller: controller !== undefined ? controller : reg.active,
      ready: Promise.resolve(reg)
    };
    if (includeGetRegistration) sw.getRegistration = () => Promise.resolve(reg);
    return sw;
  }
  const sw = {
    controller: controller !== undefined ? controller : worker,
    ready: Promise.resolve({ active: worker })
  };
  if (includeGetRegistration) sw.getRegistration = () => Promise.resolve({ active: worker });
  return sw;
}

const EMPTY_QADA_COUNTS = Object.freeze({
  subh: 0,
  dhuhr: 0,
  asr: 0,
  maghrib: 0,
  isha: 0,
  ayat: 0,
  fasting: 0
});

export function createEmptyQadaLedger(overrides = {}) {
  const { counts, baselines, sameBaselines = false, ...rest } = overrides || {};
  const mergedCounts = { ...EMPTY_QADA_COUNTS, ...(counts || {}) };
  const mergedBaselines = baselines
    ? { ...EMPTY_QADA_COUNTS, ...baselines }
    : (sameBaselines ? { ...mergedCounts } : { ...EMPTY_QADA_COUNTS });
  return {
    counts: mergedCounts,
    baselines: mergedBaselines,
    dailyPace: 1,
    autoAccrualEnabled: false,
    lastReconciledDate: "",
    reconciledDates: [],
    recentLog: [],
    ...rest
  };
}

export function withFullCatalogWorshipEnv(options = {}, fn) {
  const { full, datasets, includeDailyItems = true, ...rest } = options;
  const ds = datasets || (full ? { full } : null);
  const items = ds?.full ?? options.data;
  const dailyItems = rest.dailyItems !== undefined
    ? rest.dailyItems
    : (includeDailyItems && Array.isArray(items)
      ? items.filter(it => it.execution_window?.recurrence === "daily")
      : []);
  return withWorshipEnv(
    {
      ...(ds?.buckets !== undefined ? { hijriDayBuckets: ds.buckets } : {}),
      ...(ds?.schedule !== undefined ? { calendarSchedule: ds.schedule } : {}),
      ...rest,
      ...(items !== undefined ? { data: items } : {}),
      dailyItems
    },
    fn
  );
}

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

  const storage = {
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
      if (globalThis.localStorage === storage) invalidateStorageCacheKey(key);
    },
    removeItem(key) {
      map.delete(key);
      removeCount += 1;
      if (globalThis.localStorage === storage) invalidateStorageCacheKey(key);
    },
    clear() {
      map.clear();
      writeCounts.clear();
      if (globalThis.localStorage === storage) clearStorageCache();
    },
    get length() { return map.size; },
    key(index) { return Array.from(map.keys())[index] ?? null; }
  };
  return storage;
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
  if (options && typeof options === "object" && options.stateful) {
    const { origin = null } = options;
    const store = new Map();
    const stats = { has: 0, open: 0, match: 0, put: 0, delete: 0 };
    const normalizeKey = reqOrUrl => {
      const raw = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl?.url;
      return origin ? new URL(raw, `${origin}/sw.js`).href : raw;
    };
    const cacheApi = {
      async has(name) {
        stats.has += 1;
        return store.has(name);
      },
      async open(name) {
        stats.open += 1;
        if (!store.has(name)) store.set(name, new Map());
        const entries = store.get(name);
        return {
          async keys() { return Array.from(entries.keys(), url => ({ url })); },
          async match(req, opts = {}) {
            stats.match += 1;
            const key = normalizeKey(req);
            if (entries.has(key)) return entries.get(key);
            if (origin && opts && opts.ignoreSearch) {
              const targetPath = new URL(key).pathname;
              for (const [k, v] of entries.entries()) {
                if (new URL(k).pathname === targetPath) return v;
              }
            }
            return undefined;
          },
          async put(req, res) {
            stats.put += 1;
            entries.set(normalizeKey(req), res);
          },
          async delete(req) {
            stats.delete += 1;
            return entries.delete(normalizeKey(req));
          }
        };
      },
      async keys() { return Array.from(store.keys()); },
      async delete(name) {
        stats.delete += 1;
        return store.delete(name);
      }
    };
    return { cacheApi, caches: cacheApi, store, buckets: store, stats };
  }
  const hitUrl = typeof options === "boolean" ? options : (options.hitUrl !== false);
  const fakeCache = {
    async match() { return hitUrl ? { ok: true, status: 200 } : undefined; },
    async put() {},
    async keys() { return []; },
    async delete() { return true; }
  };
  return { async open() { return fakeCache; } };
}

// --- IndexedDB & Animation Frame mocks ---

export function createMockIndexedDB(options = {}) {
  const {
    backingStore = new Map(),
    stagedReadwrite = false,
    trackStores = false,
    autoCompleteTx = false,
    waitForReads = false
  } = options;
  const createdStores = [];
  const stateObj = {
    openMode: options.openMode || "ok",
    abortNextReadwrite: false,
    throwOnNextTransaction: false,
    openCount: 0,
    closeCount: 0,
    putCount: 0,
    deleteCount: 0,
    readwriteTxCount: 0,
    lastDb: null,
    createdStores,
    backingStore
  };

  const indexedDB = {
    open() {
      stateObj.openCount += 1;
      if (stateObj.openMode === "throw") {
        throw new Error("sync open failure");
      }
      const req = {};
      queueMicrotask(() => {
        if (stateObj.openMode === "error") {
          req.onerror?.();
          return;
        }
        if (stateObj.openMode === "blocked") {
          req.onblocked?.();
          return;
        }
        const storeSet = new Set(createdStores);
        const db = {
          objectStoreNames: { contains: name => (trackStores ? storeSet.has(name) : true) },
          createObjectStore(name) {
            storeSet.add(name);
            createdStores.push(name);
          },
          close() {
            stateObj.closeCount += 1;
          },
          onversionchange: null,
          onclose: null,
          transaction(_storeName, mode) {
            if (stateObj.throwOnNextTransaction) {
              stateObj.throwOnNextTransaction = false;
              throw new Error("InvalidStateError: database connection is closing");
            }
            if (mode === "readwrite") stateObj.readwriteTxCount += 1;
            const staged = stagedReadwrite && mode === "readwrite" ? new Map(backingStore) : null;
            const shouldAbort = mode === "readwrite" && stateObj.abortNextReadwrite;
            if (shouldAbort) stateObj.abortNextReadwrite = false;
            let pendingGets = 0;
            let completionQueued = false;
            const tx = { oncomplete: null, onerror: null, onabort: null };
            const store = {
              get(key) {
                if (waitForReads) pendingGets += 1;
                const r = {};
                queueMicrotask(() => {
                  r.result = backingStore.has(key) ? backingStore.get(key) : undefined;
                  r.onsuccess?.();
                  if (waitForReads) {
                    pendingGets -= 1;
                    if (pendingGets === 0 && !completionQueued) {
                      completionQueued = true;
                      queueMicrotask(() => {
                        if (pendingGets === 0) tx.oncomplete?.();
                      });
                    }
                  }
                });
                return r;
              },
              put(val, key) {
                stateObj.putCount += 1;
                if (staged) {
                  staged.set(key, val);
                } else {
                  backingStore.set(key, val);
                  if (!autoCompleteTx) queueMicrotask(() => tx.oncomplete?.());
                }
              },
              delete(key) {
                stateObj.deleteCount += 1;
                if (staged) {
                  staged.delete(key);
                } else {
                  backingStore.delete(key);
                  if (!autoCompleteTx) queueMicrotask(() => tx.oncomplete?.());
                }
              }
            };
            tx.objectStore = () => store;
            if (autoCompleteTx) {
              queueMicrotask(() => {
                if (mode === "readwrite") {
                  if (shouldAbort) {
                    tx.onabort?.();
                  } else {
                    if (staged) {
                      backingStore.clear();
                      for (const [k, v] of staged.entries()) backingStore.set(k, v);
                    }
                    tx.oncomplete?.();
                  }
                } else {
                  tx.oncomplete?.();
                }
              });
            }
            return tx;
          }
        };
        stateObj.lastDb = db;
        req.result = db;
        if (trackStores) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }
  };

  const closeLastDb = () => {
    if (stateObj.lastDb && typeof stateObj.lastDb.onclose === "function") {
      stateObj.lastDb.onclose();
    }
    stateObj.lastDb = null;
  };

  return { indexedDB, state: stateObj, closeLastDb };
}

export function createFakeFrameScheduler({ maxIterations = 50 } = {}) {
  const queue = [];
  const canceledIds = [];
  let nextId = 1;
  let scheduledCount = 0;

  const requestAnimationFrame = cb => {
    const id = nextId++;
    scheduledCount += 1;
    queue.push({ id, cb });
    return id;
  };

  const cancelAnimationFrame = id => {
    canceledIds.push(id);
    const idx = queue.findIndex(item => item.id === id);
    if (idx !== -1) queue.splice(idx, 1);
  };

  const flush = () => {
    let guard = 0;
    while (queue.length > 0 && guard++ < maxIterations) {
      const batch = queue.splice(0, queue.length);
      for (const entry of batch) entry.cb();
    }
  };

  const flushNext = (ts = 16) => {
    if (queue.length === 0) return false;
    const entry = queue.shift();
    entry.cb(ts);
    return true;
  };

  return {
    queue,
    canceledIds,
    requestAnimationFrame,
    cancelAnimationFrame,
    flush,
    flushNext,
    clear: () => { queue.length = 0; },
    getScheduledCount: () => scheduledCount,
    resetScheduledCount: () => { scheduledCount = 0; },
    getPendingCount: () => queue.length
  };
}

export function createFakeTimerScheduler({ fallbackClearTimeout = null, fallbackClearInterval = null } = {}) {
  const timers = new Map();
  const canceledIds = [];
  let nextId = 1;

  const schedule = (fn, ms = 0, interval = false) => {
    const id = nextId++;
    timers.set(id, { fn, ms, delay: ms, interval });
    return id;
  };

  const cancel = (id, fallback) => {
    if (timers.delete(id)) {
      canceledIds.push(id);
    } else if (typeof fallback === "function") {
      fallback(id);
    }
  };

  const setTimeout = (fn, ms = 0) => schedule(fn, ms, false);
  const clearTimeout = id => cancel(id, fallbackClearTimeout);
  const setInterval = (fn, ms = 0) => schedule(fn, ms, true);
  const clearInterval = id => cancel(id, fallbackClearInterval);

  const flushUpTo = maxMs => {
    const due = Array.from(timers.entries()).filter(([, t]) => t.ms <= maxMs);
    for (const [id, t] of due) {
      if (!t.interval) timers.delete(id);
    }
    for (const [, t] of due) t.fn();
    return due.length;
  };

  const flushAll = () => {
    const pending = Array.from(timers.entries());
    timers.clear();
    for (const [, t] of pending) t.fn();
    return pending.length;
  };

  return {
    timers,
    canceledIds,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    flushUpTo,
    flushAll,
    clear: () => timers.clear()
  };
}

// --- Unified VM Sandbox helpers (from mock-vm.mjs + custom VM loaders) ---

const STANDARD_VM_GLOBALS = {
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
  const cacheStore = store || createMockCaches({ stateful: true, origin });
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

// --- Composable DOM mock primitives ---

function dataAttrToCamel(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function hasOrMatchesAttr(el, attrName, expectedValue) {
  let actual = el.getAttribute(attrName);
  if (actual === null && attrName.startsWith("data-") && el.dataset) {
    const camel = dataAttrToCamel(attrName);
    if (el.dataset[camel] !== undefined) {
      actual = String(el.dataset[camel]);
    }
  }
  if (expectedValue === undefined) {
    return actual !== null && actual !== "";
  }
  return actual === expectedValue;
}

function defaultMatchSelector(el, selector) {
  if (!el || el.nodeType !== 1 || typeof selector !== "string") return false;
  let s = selector.trim();
  if (!s) return false;
  if (s.startsWith(":scope > ")) {
    s = s.slice(9).trim();
  }
  if (s.startsWith("#")) {
    const idPart = s.slice(1).split(/[\s[.#:]/)[0];
    return el.id === idPart;
  }

  // Parse optional tag, optional .class tokens, and optional [attr] / [attr="val"] predicates
  let rest = s;
  const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }

  let matchedAny = Boolean(tagMatch);
  while (rest.length > 0) {
    if (rest.startsWith(".")) {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) return false;
      if (!el.classList || !el.classList.contains(m[1])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else if (rest.startsWith("[")) {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:=["']([^"']*)["'])?\]/);
      if (!m) return false;
      if (!hasOrMatchesAttr(el, m[1], m[2])) return false;
      matchedAny = true;
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }
  return matchedAny;
}

function createMockTextNode(txt) {
  const node = {
    nodeType: 3,
    nodeValue: String(txt ?? ""),
    parentNode: null,
    remove() {
      if (node.parentNode && Array.isArray(node.parentNode.children)) {
        const idx = node.parentNode.children.indexOf(node);
        if (idx !== -1) node.parentNode.children.splice(idx, 1);
      }
      node.parentNode = null;
    },
    cloneNode() {
      return createMockTextNode(node.nodeValue);
    }
  };
  return node;
}

const VOID_HTML_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

function parseMockHtmlFragment(html, baseOptions = {}) {
  const frag = createDocumentFragment();
  const str = String(html || "");
  if (!str) return frag;
  const stack = [frag];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[^>"'/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>|([^<]+)/g;
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = tokenRe.exec(str)) !== null) {
    const parent = stack[stack.length - 1];
    if (m[1]) {
      const closing = m[1].toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2];
      const attrStr = m[3] || "";
      const selfClosing = Boolean(m[4]) || VOID_HTML_TAGS.has(tag.toLowerCase());
      const node = createMockElement(tag, "", baseOptions);
      if (attrStr) {
        attrRe.lastIndex = 0;
        let am;
        while ((am = attrRe.exec(attrStr)) !== null) {
          const attrName = am[1];
          const attrVal = am[2] ?? am[3] ?? am[4] ?? "";
          node.setAttribute(attrName, attrVal);
        }
      }
      parent.appendChild(node);
      if (!selfClosing) stack.push(node);
    } else if (m[5]) {
      if (parent.nodeType === 1) {
        parent.textContent = (parent.textContent || "") + m[5];
      } else {
        parent.appendChild(createMockTextNode(m[5]));
      }
    }
  }
  return frag;
}

function createDocumentFragment() {
  const children = [];
  const frag = {
    nodeType: 11,
    __isFragment: true,
    children,
    appendChild(child) {
      if (!child) return child;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of [...child.children]) {
          children.push(c);
          if (c && typeof c === "object") c.parentNode = frag;
        }
        child.children.length = 0;
      } else {
        if (child.parentNode && child.parentNode !== frag && typeof child.remove === "function") {
          child.remove();
        }
        children.push(child);
        if (typeof child === "object") child.parentNode = frag;
      }
      return child;
    },
    get firstElementChild() {
      return children.find(c => c && c.nodeType === 1) || null;
    },
    get lastElementChild() {
      for (let i = children.length - 1; i >= 0; i--) {
        if (children[i] && children[i].nodeType === 1) return children[i];
      }
      return null;
    },
    cloneNode(deep = false) {
      const copy = createDocumentFragment();
      if (deep) {
        for (const ch of children) {
          if (ch && typeof ch.cloneNode === "function") copy.appendChild(ch.cloneNode(true));
        }
      }
      return copy;
    }
  };
  return frag;
}

export function createMockElement(tagName = "div", id = "", options = {}) {
  const classes = new Set(
    Array.isArray(options.classes)
      ? options.classes.filter(Boolean)
      : typeof options.classes === "string"
        ? options.classes.split(/\s+/).filter(Boolean)
        : []
  );
  const attrs = new Map();
  const styles = new Map();
  const listeners = new Map();
  const children = [];
  let _innerHTML = "";
  let _textContent = "";

  const matchNode = (node, sel) => {
    if (typeof options.matchSelector === "function") {
      const custom = options.matchSelector(node, sel);
      if (typeof custom === "boolean") return custom;
    }
    return defaultMatchSelector(node, sel);
  };

  const style = {
    setProperty(k, v) {
      styles.set(k, String(v));
    },
    getPropertyValue(k) {
      return styles.get(k) || "";
    }
  };

  const upperTag = String(tagName || "div").toUpperCase();
  const isTemplate = upperTag === "TEMPLATE";

  const el = {
    tagName: upperTag,
    nodeType: 1,
    id: String(id || ""),
    type: "",
    hidden: false,
    disabled: false,
    inert: false,
    open: false,
    checked: false,
    tabIndex: 0,
    value: "",
    title: "",
    content: isTemplate ? createDocumentFragment() : "",
    dataset: {},
    style,
    children,
    listeners,
    parentNode: null,
    onclick: null,
    onchange: null,
    oninput: null,
    innerHTMLWrites: 0,
    focusCalls: 0,
    scrollIntoViewCalls: 0,
    classList: {
      add(...names) {
        for (const n of names) {
          if (n) classes.add(n);
        }
      },
      remove(...names) {
        for (const n of names) classes.delete(n);
      },
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) {
          classes.add(name);
          return true;
        }
        classes.delete(name);
        return false;
      },
      contains(name) {
        return classes.has(name);
      }
    },
    setAttribute(name, val) {
      const strVal = String(val);
      attrs.set(name, strVal);
      if (name === "class") {
        classes.clear();
        strVal.split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
      } else if (name === "id") {
        el.id = strVal;
      } else if (name.startsWith("data-")) {
        el.dataset[dataAttrToCamel(name)] = strVal;
      }
    },
    getAttribute(name) {
      return attrs.has(name) ? attrs.get(name) : null;
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === "class") {
        classes.clear();
      } else if (name.startsWith("data-")) {
        delete el.dataset[dataAttrToCamel(name)];
      }
    },
    hasAttribute(name) {
      return attrs.has(name);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt.type) || [];
      for (const fn of list) fn(evt);
    },
    remove() {
      if (el.parentNode && Array.isArray(el.parentNode.children)) {
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) el.parentNode.children.splice(idx, 1);
      }
      el.parentNode = null;
    },
    appendChild(child) {
      if (!child) return child;
      const list = el.children;
      if (child.__isFragment || child.nodeType === 11) {
        for (const c of [...child.children]) {
          if (c && c.parentNode && c.parentNode !== el && c.parentNode !== child && typeof c.remove === "function") {
            c.remove();
          }
          list.push(c);
          if (c && typeof c === "object") c.parentNode = el;
        }
        child.children.length = 0;
        return child;
      }
      if (child.parentNode && child.parentNode !== el && typeof child.remove === "function") {
        child.remove();
      }
      list.push(child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    replaceChildren(...nodes) {
      const list = el.children;
      for (const ch of list) {
        if (ch && typeof ch === "object") ch.parentNode = null;
      }
      list.length = 0;
      for (const node of nodes) {
        if (node === null || node === undefined) continue;
        if (typeof node === "string") {
          el.appendChild(createMockTextNode(node));
        } else {
          el.appendChild(node);
        }
      }
    },
    cloneNode(deep = false) {
      const clone = createMockElement(el.tagName, el.id, options);
      clone.type = el.type;
      clone.hidden = el.hidden;
      clone.disabled = el.disabled;
      clone.inert = el.inert;
      clone.open = el.open;
      clone.checked = el.checked;
      clone.tabIndex = el.tabIndex;
      clone.value = el.value;
      clone.title = el.title;
      for (const [k, v] of attrs.entries()) clone.setAttribute(k, v);
      for (const c of classes) clone.classList.add(c);
      for (const [k, v] of styles.entries()) clone.style.setProperty(k, v);
      for (const [k, v] of Object.entries(el.dataset)) clone.dataset[k] = v;
      if (_textContent) clone.textContent = _textContent;
      if (isTemplate && el.content && deep) {
        for (const ch of el.content.children) {
          if (ch && typeof ch.cloneNode === "function") clone.content.appendChild(ch.cloneNode(true));
        }
      } else if (deep) {
        for (const ch of el.children) {
          if (ch && typeof ch.cloneNode === "function") {
            clone.appendChild(ch.cloneNode(true));
          } else if (ch && ch.nodeType === 3) {
            clone.appendChild(createMockTextNode(ch.nodeValue));
          }
        }
      }
      return clone;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      const list = el.children;
      if (child.parentNode && typeof child.remove === "function") child.remove();
      const idx = ref ? list.indexOf(ref) : -1;
      if (idx === -1) list.push(child);
      else list.splice(idx, 0, child);
      if (typeof child === "object") child.parentNode = el;
      return child;
    },
    insertAdjacentElement(pos, target) {
      if (!target) return target;
      if (pos === "afterend" && el.parentNode && Array.isArray(el.parentNode.children)) {
        if (target.parentNode && typeof target.remove === "function") target.remove();
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) {
          el.parentNode.children.splice(idx + 1, 0, target);
          target.parentNode = el.parentNode;
        }
      } else if (pos === "beforebegin" && el.parentNode && Array.isArray(el.parentNode.children)) {
        if (target.parentNode && typeof target.remove === "function") target.remove();
        const idx = el.parentNode.children.indexOf(el);
        if (idx !== -1) {
          el.parentNode.children.splice(idx, 0, target);
          target.parentNode = el.parentNode;
        }
      } else if (pos === "afterbegin") {
        el.insertBefore(target, children[0] || null);
      } else if (pos === "beforeend") {
        el.appendChild(target);
      }
      return target;
    },
    insertAdjacentHTML() {},
    contains(node) {
      if (node === el) return true;
      for (const ch of children) {
        if (ch === node) return true;
        if (ch && typeof ch.contains === "function" && ch.contains(node)) return true;
      }
      return false;
    },
    closest(selector) {
      if (typeof options.closest === "function") {
        return options.closest(el, selector);
      }
      if (matchNode(el, selector)) return el;
      return el.parentNode && typeof el.parentNode.closest === "function"
        ? el.parentNode.closest(selector)
        : null;
    },
    focus() {
      el.focusCalls += 1;
    },
    blur() {},
    select() {},
    showModal() {
      el.open = true;
    },
    close() {
      el.open = false;
    },
    showPopover() {
      el._popoverOpen = true;
    },
    hidePopover() {
      el._popoverOpen = false;
    },
    matches(sel) {
      if (sel === ":popover-open") return Boolean(el._popoverOpen);
      return matchNode(el, sel);
    },
    click() {
      if (typeof el.onclick === "function") el.onclick();
    },
    scrollIntoView() {
      el.scrollIntoViewCalls += 1;
    },
    querySelector(sel) {
      if (typeof options.querySelector === "function") {
        const custom = options.querySelector(el, sel);
        if (custom !== undefined) return custom;
      }
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const isDirectScope = typeof sel === "string" && sel.trim().startsWith(":scope > ");
      const walk = node => {
        if (!node || !Array.isArray(node.children)) return;
        for (const ch of node.children) {
          if (matchNode(ch, sel)) out.push(ch);
          if (!isDirectScope) walk(ch);
        }
      };
      walk(el);
      return out;
    },
    get childElementCount() {
      return el.children.length;
    },
    get firstElementChild() {
      return el.children.find(c => c && c.nodeType === 1) || null;
    },
    get lastElementChild() {
      for (let i = el.children.length - 1; i >= 0; i--) {
        if (el.children[i] && el.children[i].nodeType === 1) return el.children[i];
      }
      return null;
    },
    get firstChild() {
      return el.children[0] || null;
    },
    get previousElementSibling() {
      if (!el.parentNode || !Array.isArray(el.parentNode.children)) return null;
      const idx = el.parentNode.children.indexOf(el);
      for (let i = idx - 1; i >= 0; i--) {
        const sib = el.parentNode.children[i];
        if (sib && sib.nodeType === 1) return sib;
      }
      return null;
    },
    get nextElementSibling() {
      if (!el.parentNode || !Array.isArray(el.parentNode.children)) return null;
      const idx = el.parentNode.children.indexOf(el);
      if (idx === -1) return null;
      for (let i = idx + 1; i < el.parentNode.children.length; i++) {
        const sib = el.parentNode.children[i];
        if (sib && sib.nodeType === 1) return sib;
      }
      return null;
    },
    get isConnected() {
      return Boolean(el.parentNode);
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      el.innerHTMLWrites += 1;
      _innerHTML = String(val ?? "");
      children.length = 0;
      if (isTemplate && el.content && Array.isArray(el.content.children) && typeof el.content.appendChild === "function") {
        el.content.children.length = 0;
        const parsed = parseMockHtmlFragment(_innerHTML, options);
        el.content.appendChild(parsed);
      }
      if (typeof options.onInnerHTML === "function") {
        options.onInnerHTML(el, _innerHTML);
      }
    },
    get textContent() {
      return _textContent;
    },
    set textContent(val) {
      _textContent = String(val ?? "");
    }
  };

  Object.defineProperty(el, "className", {
    get() {
      return Array.from(classes).join(" ");
    },
    set(v) {
      classes.clear();
      String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c));
    }
  });

  if (options.props && typeof options.props === "object") {
    Object.assign(el, options.props);
  }

  return el;
}

function findInSubtree(root, id) {
  if (!root || !Array.isArray(root.children)) return null;
  for (const ch of root.children) {
    if (ch && ch.id === id) return ch;
    const found = findInSubtree(ch, id);
    if (found) return found;
  }
  return null;
}

const SHARED_CHROME_PRESETS = Object.freeze({
  snack: Object.freeze([
    ["snack", "div", { hidden: true }],
    ["snackIcon", "svg"],
    ["snackMsg", "span"],
    ["snackActionBtn", "button", { hidden: true }],
    ["a11yStatus", "div"]
  ]),
  modal: Object.freeze([
    ["modalRoot", "dialog", { hidden: true }],
    ["modalDialog", "div"],
    ["dlgTitle", "h3"],
    ["dlgBody", "div"],
    ["dlgCloseBtn", "button"],
    ["dlgSourceBtn", "button", { hidden: true }],
    ["dlgSourcePopover", "div", { hidden: true }]
  ]),
  hijri: Object.freeze([
    ["hijriOffsetBtn", "button"],
    ["hijriDateLabel", "span"],
    ["hijriOffsetBadge", "span"],
    ["hijriDlgPreviewDate", "div"],
    ["hijriDlgPreviewGreg", "div"],
    ["hijriDlgPreviewBadge", "span"],
    ["hijriCustomDecBtn", "button"],
    ["hijriCustomIncBtn", "button"],
    ["hijriCustomOffsetInput", "input"],
    ["hijriDlgResetBtn", "button"],
    ["hijriDlgApplyBtn", "button"]
  ]),
  notif: Object.freeze([
    ["notifBtn", "button"],
    ["notifBtnLabel", "span"],
    ["notifBtnDot", "span"],
    ["notifIcon", "svg"],
    ["notifStateBadge", "span"],
    ["notifStatusText", "p"],
    ["notifRecoverySteps", "ol", { hidden: true }],
    ["notifDefaultLocWarn", "div", { hidden: true }],
    ["notifEnableBtn", "button", { hidden: true }],
    ["notifDisableBtn", "button"],
    ["adhanBanner", "div", { hidden: true }],
    ["adhanBannerText", "span"],
    ["adhanBannerPlayBtn", "button", { hidden: true }],
    ["adhanStopBtn", "button"],
    ["adhanBannerCloseBtn", "button"]
  ]),
  tracker: Object.freeze([
    ["trackerChecklistCard", "section"],
    ["trackerChecklistTitleText", "span"],
    ["trackerSelectedDateLabel", "span"],
    ["trackerPastDayBadge", "span", { hidden: true }],
    ["trackerPrevDayBtn", "button"],
    ["trackerNextDayBtn", "button"],
    ["trackerReturnTodayBtn", "button", { hidden: true }],
    ["trackerExcusedBanner", "div", { hidden: true }],
    ["trackerObligatoryGrid", "div"],
    ["trackerTodayObligatoryBadge", "span"],
    ["qadaLedgerCategoryList", "div"]
  ])
});

export function createMockDocument(options = {}) {
  const byId = new Map();
  const bySelector = new Map();
  const dynamicEls = new Map();
  const listeners = new Map();
  const baseElOpts = options.elementOptions || {};

  const make = (tagName = "div", id = "", elOpts = {}) => {
    const mergedOpts = { ...baseElOpts, ...elOpts };
    const el = createMockElement(tagName, id, mergedOpts);
    if (id) {
      byId.set(id, el);
      bySelector.set(`#${id}`, el);
    }
    return el;
  };

  const addSpecs = (specs) => {
    if (!Array.isArray(specs)) return;
    for (const spec of specs) {
      if (typeof spec === "string") {
        make("div", spec);
      } else if (Array.isArray(spec)) {
        const [id, tag = "div", props] = spec;
        make(tag, id, props ? { props } : {});
      }
    }
  };

  const presetList = typeof options.presets === "string"
    ? [options.presets]
    : (Array.isArray(options.presets) ? options.presets : []);
  for (const presetName of presetList) {
    if (SHARED_CHROME_PRESETS[presetName]) addSpecs(SHARED_CHROME_PRESETS[presetName]);
  }
  addSpecs(options.elements);

  const docEl = options.documentElement || createMockElement("html", "html", baseElOpts);
  const body = options.body || createMockElement("body", "body", baseElOpts);
  if (options.page) {
    body.dataset.page = options.page;
  }

  const dynamicIdSet = options.dynamicIds ? new Set(options.dynamicIds) : null;
  const dynamicContainers = Array.isArray(options.dynamicContainers) ? options.dynamicContainers : [];
  const treeRoots = Array.isArray(options.treeRoots) ? options.treeRoots : [];

  const lookupById = id => {
    if (byId.has(id)) return byId.get(id);
    for (const rootId of treeRoots) {
      const root = byId.get(rootId);
      const found = findInSubtree(root, id);
      if (found) return found;
    }
    if (dynamicIdSet && dynamicIdSet.has(id)) {
      const html = dynamicContainers
        .map(cid => byId.get(cid)?.innerHTML || "")
        .join("\n");
      if (html.includes(`id="${id}"`)) {
        if (!dynamicEls.has(id)) {
          dynamicEls.set(id, createMockElement("div", id, baseElOpts));
        }
        return dynamicEls.get(id);
      }
    }
    return null;
  };

  const doc = {
    hidden: Boolean(options.hidden),
    visibilityState: options.visibilityState ?? (options.hidden ? "hidden" : "visible"),
    ...(options.readyState !== undefined ? { readyState: options.readyState } : {}),
    activeElement: null,
    documentElement: docEl,
    body,
    getElementById(id) {
      return lookupById(id);
    },
    querySelector(sel) {
      if (typeof sel === "string" && sel.startsWith("#")) {
        const spaceIdx = sel.indexOf(" ");
        if (spaceIdx === -1) {
          const hit = lookupById(sel.slice(1));
          if (hit) return hit;
        } else {
          const root = lookupById(sel.slice(1, spaceIdx));
          if (root) return root.querySelector(sel.slice(spaceIdx + 1));
          return null;
        }
      }
      if (typeof options.querySelector === "function") {
        return options.querySelector(sel, { byId, bySelector, dynamicEls, doc });
      }
      return null;
    },
    querySelectorAll(sel) {
      if (typeof sel === "string" && sel.startsWith("#")) {
        const spaceIdx = sel.indexOf(" ");
        if (spaceIdx === -1) {
          const el = lookupById(sel.slice(1));
          return el ? [el] : [];
        }
        const root = lookupById(sel.slice(1, spaceIdx));
        return root ? root.querySelectorAll(sel.slice(spaceIdx + 1)) : [];
      }
      if (typeof options.querySelectorAll === "function") {
        return options.querySelectorAll(sel, { byId, bySelector, dynamicEls, doc });
      }
      return [];
    },
    createElement(tag) {
      return createMockElement(tag, "", baseElOpts);
    },
    createTextNode(txt) {
      return createMockTextNode(txt);
    },
    createDocumentFragment() {
      return createDocumentFragment();
    },
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.findIndex(entry => entry.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatch(type, ev = {}) {
      const list = [...(listeners.get(type) || [])];
      for (const entry of list) {
        if (entry.opts && entry.opts.once) {
          this.removeEventListener(type, entry.fn);
        }
        entry.fn(ev);
      }
    },
    listenerCount(type) {
      if (type) return (listeners.get(type) || []).length;
      let total = 0;
      for (const list of listeners.values()) total += list.length;
      return total;
    }
  };

  return { doc, byId, bySelector, docEl, body, dynamicEls, make };
}

export function createNotificationMockDocument(options = {}) {
  const {
    page = "times",
    extraElements = [],
    ...rest
  } = options;

  return createMockDocument({
    ...rest,
    page,
    presets: ["notif"],
    elements: extraElements
  });
}

export function createTasbihMockDocument(options = {}) {
  const {
    page = "times",
    modalHidden = true,
    extraElements = [],
    ...rest
  } = options;

  const baseElements = [
    ["tasbihModalRoot", "dialog", { hidden: modalHidden }],
    ["tasbihModalDialog", "div"],
    ["tasbihResetModalRoot", "dialog", { hidden: true }],
    ["tasbihResetModalDialog", "div"],
    ["tasbihResetConfirmText", "p"],
    ["tasbihResetCancelBtn", "button"],
    ["tasbihResetConfirmBtn", "button"],
    ["tasbihCustomModalRoot", "dialog", { hidden: true }],
    ["tasbihCustomModalDialog", "div"],
    ["tasbihCustomDlgTitle", "h3"],
    ["tasbihCustomSaveLabel", "span"],
    ["tasbihCustomLabelInput", "input"],
    ["tasbihCustomTargetInput", "input"],
    ["tasbihCustomTargetGroup", "div"],
    ["tasbihCustomStagesList", "div", { hidden: true }],
    ["tasbihCustomAddStageBtn", "button"],
    ["tasbihPresetSelect", "button"],
    ["tasbihPresetLabel", "span"],
    ["tasbihPresetMenu", "div", { hidden: true }],
    ["tasbihSavedList", "div", { hidden: true }],
    ["tasbihStages", "div", { hidden: true }],
    ["tasbihCompleteBanner", "div", { hidden: true }],
    ["tasbihCompleteMsg", "span"],
    ["tasbihDhikrLabel", "div"],
    ["tasbihTapBtn", "button"],
    ["tasbihCountMain", "span"],
    ["tasbihCountSub", "span"],
    ["tasbihTotalLine", "div", { hidden: true }],
    ["tasbihRingFill", "circle"],
    ["tasbihUndoBtn", "button"],
    ["tasbihResetBtn", "button"],
    ["tasbihAddCustomBtn", "button"],
    ["tasbihDailyTotal", "span"],
    ["a11yStatus", "div"]
  ];

  return createMockDocument({
    ...rest,
    page,
    elements: [...baseElements, ...extraElements]
  });
}

export function withAlertEnv(options = {}, fn) {
  const {
    storage = createMockStorage(),
    dom: domOpts = null,
    timers: useTimers = false,
    frames: useFrames = false,
    notification = null,
    serviceWorker = null,
    globals = {},
    globalKeys = [],
    cleanup: userCleanup = null,
    ...rest
  } = options;

  const dom = domOpts && typeof domOpts === "object" && "doc" in domOpts
    ? domOpts
    : (domOpts ? createMockDocument(domOpts) : null);
  const timers = useTimers ? createFakeTimerScheduler(typeof useTimers === "object" ? useTimers : {}) : null;
  const frames = useFrames ? createFakeFrameScheduler(typeof useFrames === "object" ? useFrames : {}) : null;

  const mergedGlobals = {
    localStorage: storage,
    ...(dom ? { document: dom.doc } : {}),
    ...(timers ? {
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      setInterval: timers.setInterval,
      clearInterval: timers.clearInterval
    } : {}),
    ...(frames ? {
      requestAnimationFrame: frames.requestAnimationFrame,
      cancelAnimationFrame: frames.cancelAnimationFrame
    } : {}),
    ...(serviceWorker ? { navigator: { serviceWorker } } : {}),
    ...globals
  };

  const mergedGlobalKeys = [...globalKeys];
  if (notification && !mergedGlobalKeys.includes("Notification")) {
    mergedGlobalKeys.push("Notification");
  }

  return withMockEnv(
    {
      ...rest,
      globals: mergedGlobals,
      globalKeys: mergedGlobalKeys,
      cleanup() {
        if (typeof userCleanup === "function") userCleanup();
      }
    },
    ctx => {
      const notif = notification ? installMockNotification(notification) : null;
      return fn({ ...ctx, storage, dom, timers, frames, notif });
    }
  );
}
