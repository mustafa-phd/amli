import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

globalThis.__AMLI_TEST_MODE__ = true;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

let adhanLoaded = false;
export function ensureAdhanGlobal() {
  if (adhanLoaded && globalThis.adhan) return globalThis.adhan;
  const adhanSrc = fs.readFileSync(path.join(ROOT, "adhan.umd.min.js"), "utf8");
  vm.runInThisContext(adhanSrc, { filename: "adhan.umd.min.js" });
  adhanLoaded = true;
  return globalThis.adhan;
}

ensureAdhanGlobal();

export function createMockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
  return {
    _store: store,
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    },
    key(i) {
      return Array.from(store.keys())[i] ?? null;
    },
    get length() {
      return store.size;
    }
  };
}

export function installMockLocalStorage(initial = {}) {
  const mock = createMockLocalStorage(initial);
  globalThis.localStorage = mock;
  return mock;
}

export function readAppSources() {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
  const indexHtml = read("index.html");
  const stylesCss = read("styles.css");
  const swJs = read("sw.js");
  const stateJs = read("js/state.js");
  const mainJs = read("js/main.js");
  const locationHubJs = read("js/location-hub.js");
  const readerJs = read("js/reader.js");
  const qiblaJs = read("js/qibla.js");
  const trackerTasbihJs = read("js/tracker-tasbih.js");
  const otherDeedsJs = read("js/other-deeds.js");
  const allJs = [stateJs, mainJs, locationHubJs, readerJs, qiblaJs, trackerTasbihJs, otherDeedsJs].join("\n\n");
  return {
    indexHtml,
    stylesCss,
    swJs,
    stateJs,
    mainJs,
    locationHubJs,
    readerJs,
    qiblaJs,
    trackerTasbihJs,
    otherDeedsJs,
    allJs
  };
}
