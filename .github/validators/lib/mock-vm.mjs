import vm from "node:vm";
import { readText } from "./load-data.mjs";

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

function createMockCacheStore({ origin = "https://amli.mustafa-phd.workers.dev" } = {}) {
  const buckets = new Map();

  function getBucket(name) {
    if (!buckets.has(name)) buckets.set(name, new Map());
    return buckets.get(name);
  }

  function normalizeKey(reqOrUrl) {
    const raw = typeof reqOrUrl === "string" ? reqOrUrl : reqOrUrl.url;
    return new URL(raw, `${origin}/sw.js`).href;
  }

  function makeCache(name) {
    const map = getBucket(name);
    return {
      async put(reqOrUrl, response) {
        map.set(normalizeKey(reqOrUrl), response);
      },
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
      async delete(reqOrUrl) {
        return map.delete(normalizeKey(reqOrUrl));
      },
      async keys() {
        return Array.from(map.keys()).map(url => ({ url }));
      }
    };
  }

  return {
    buckets,
    caches: {
      async open(name) {
        return makeCache(name);
      },
      async keys() {
        return Array.from(buckets.keys());
      },
      async delete(name) {
        return buckets.delete(name);
      }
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
    skipWaiting() {
      return Promise.resolve();
    },
    clients: {
      claim() {
        return Promise.resolve();
      },
      matchAll() {
        return Promise.resolve(clients);
      },
      openWindow(url) {
        if (typeof onOpenWindow === "function") return onOpenWindow(url);
        return Promise.resolve({ url });
      }
    },
    caches: cacheStore.caches,
    registration: {
      showNotification(title, opts) {
        if (typeof onShowNotification === "function") {
          return Promise.resolve(onShowNotification(title, opts));
        }
        return Promise.resolve();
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
  const context = vm.createContext(sandbox);
  const code = evalSuffix ? `${swSrc}\n${evalSuffix}` : swSrc;
  const result = vm.runInContext(code, context, { filename: "sw.js" });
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
    style: {
      setProperty(k, v) { styleProps.set(k, v); }
    },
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
      head: {
        appendChild(el) {
          if (captureHeadAppends) appended.push(el);
        }
      },
      getElementById(id) { return id === "themeMeta" ? themeMeta : null; },
      createElement(tag) { return { tagName: String(tag || "").toUpperCase() }; }
    },
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; }
    },
    location: { pathname, search },
    setTimeout: () => 0
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  const src = typeof bootSrc === "string" ? bootSrc : readText("assets/js/theme-boot.js");
  vm.runInContext(src, ctx, { filename: "assets/js/theme-boot.js" });

  return {
    theme: root.getAttribute("data-theme"),
    readerSurface: root.getAttribute("data-reader-surface"),
    themeMeta: themeMeta.content,
    attrs,
    styleProps,
    appended
  };
}
