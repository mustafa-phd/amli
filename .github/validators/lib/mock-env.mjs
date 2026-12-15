/**
 * Zero-dependency mock environment helper for `.github/validators/*.mjs`.
 *
 * Snapshots exact `globalThis` property descriptors (preserving getter-only
 * Node 22 properties such as `navigator` and `crypto`), snapshots requested
 * `state` fields and `coreHooks` / `lazyHooks` entries, runs optional
 * `cleanup()` before restoring globals, and restores everything in `finally`.
 *
 * Supports both synchronous and asynchronous validator callbacks.
 */
import { state as defaultState, coreHooks as defaultCoreHooks, lazyHooks as defaultLazyHooks } from "../../../assets/js/state.js";

function cloneSmallSnapshot(val) {
  if (val === null || typeof val !== "object") return val;
  if (Array.isArray(val)) {
    return val.length <= 32 ? [...val] : val;
  }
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
      const had = Object.prototype.hasOwnProperty.call(target, key);
      saved.push([key, had, target[key]]);
    }
  } else if (typeof spec === "object") {
    for (const [key, val] of Object.entries(spec)) {
      const had = Object.prototype.hasOwnProperty.call(target, key);
      saved.push([key, had, target[key]]);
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

export function withMockEnv(config = {}, fn) {
  const savedGlobals = new Map();

  const snapshotGlobal = key => {
    if (savedGlobals.has(key)) return;
    const desc = Object.getOwnPropertyDescriptor(globalThis, key);
    savedGlobals.set(key, desc);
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

  // Snapshot and apply globalThis entries
  if (Array.isArray(config.globalKeys)) {
    for (const key of config.globalKeys) snapshotGlobal(key);
  }
  if (config.globals && typeof config.globals === "object") {
    for (const [key, val] of Object.entries(config.globals)) {
      setGlobal(key, val);
    }
  }

  // Snapshot and apply state fields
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

  // Snapshot and apply coreHooks / lazyHooks
  const coreHooksObj = config.coreHooksTarget || defaultCoreHooks;
  const lazyHooksObj = config.lazyHooksTarget || defaultLazyHooks;
  const savedCoreHooks = snapshotHooks(coreHooksObj, config.coreHooks);
  const savedLazyHooks = snapshotHooks(lazyHooksObj, config.lazyHooks);

  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    try {
      if (typeof config.cleanup === "function") {
        config.cleanup();
      }
    } finally {
      for (const [key, desc] of savedGlobals.entries()) {
        if (desc !== undefined) {
          Object.defineProperty(globalThis, key, desc);
        } else {
          delete globalThis[key];
        }
      }
      for (const [key, val] of savedState.entries()) {
        stateObj[key] = val;
      }
      restoreHooks(coreHooksObj, savedCoreHooks);
      restoreHooks(lazyHooksObj, savedLazyHooks);
    }
  };

  const ctx = { setGlobal, deleteGlobal };

  try {
    const res = fn(ctx);
    if (res && typeof res.then === "function") {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}
