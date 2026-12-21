/**
 * Zero-dependency in-memory Web Storage mock for `.github/validators/*.mjs`.
 *
 * Supports:
 * - Standard Storage API: getItem, setItem, removeItem, clear, length, key(i)
 * - Direct Map access via `map` for out-of-band cross-tab seeding without bumping write counters
 * - Total and per-key write/remove instrumentation (`getWriteCount(key?)`, `getRemoveCount()`, `resetCounters()`)
 * - Error injection via `setThrowOnGet(flag)` (throws SecurityError on `getItem`)
 */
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
    for (const [k, v] of entries) {
      map.set(String(k), String(v));
    }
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
    setThrowOnGet(flag) {
      throwOnGet = Boolean(flag);
    },
    resetCounters,
    resetReadCount() {
      readCount = 0;
      readCounts.clear();
    },
    resetWriteCount() {
      writeCount = 0;
      writeCounts.clear();
    },
    getReadCount(key) {
      if (key !== undefined) return readCounts.get(key) || 0;
      return readCount;
    },
    getWriteCount(key) {
      if (key !== undefined) return writeCounts.get(key) || 0;
      return writeCount;
    },
    getRemoveCount() {
      return removeCount;
    },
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
    get length() {
      return map.size;
    },
    key(index) {
      return Array.from(map.keys())[index] ?? null;
    }
  };
}
