import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import "./helpers/test_env.js";
import { state } from "../js/state.js";
import {
  loadCatalogIndex,
  ensureCitationsLoaded,
} from "../js/main.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const MAIN_JS = fs.readFileSync(path.join(ROOT, "js", "main.js"), "utf8");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

function extractFunctionSource(source, name) {
  const asyncNeedle = `async function ${name}(`;
  const syncNeedle = `function ${name}(`;
  let start = source.indexOf(asyncNeedle);
  if (start === -1) start = source.indexOf(syncNeedle);
  assert.ok(start !== -1, `Could not find function ${name}`);
  const paramsEnd = source.indexOf(")", start);
  let idx = source.indexOf("{", paramsEnd);
  let depth = 0;
  for (; idx < source.length; idx++) {
    if (source[idx] === "{") depth++;
    else if (source[idx] === "}") {
      depth--;
      if (depth === 0) return source.slice(start, idx + 1);
    }
  }
  throw new Error(`Unbalanced braces for function ${name}`);
}

test("init() does not fetch timing_windows.json or modal-only JSONs when HIJRI_INTL is supported and no location migration is needed", () => {
  const initSrc = extractFunctionSource(MAIN_JS, "init");
  const loadBgSrc = extractFunctionSource(MAIN_JS, "loadCatalogInBackground");

  // Regression guard: init() must guard hijri_months and cities
  assert.match(initSrc, /if\s*\(\s*!HIJRI_INTL\.supported\s*\)\s*loadHijriMonthsTable\(\)/);
  assert.match(initSrc, /if\s*\(\s*state\.locationNeedsMigration\s*\)\s*ensureCitiesLoaded\(\)/);

  // Regression guard: loadCatalogInBackground() must not fetch timing_windows or modal-only citation JSONs
  assert.doesNotMatch(loadBgSrc, /loadTimingWindows/);
  assert.doesNotMatch(loadBgSrc, /loadSourcesCatalog/);
  assert.doesNotMatch(loadBgSrc, /loadCitationsById/);
  assert.doesNotMatch(loadBgSrc, /timing_windows\.json/);
  assert.doesNotMatch(loadBgSrc, /citations_by_id\.json/);
  assert.doesNotMatch(loadBgSrc, /sources_catalog\.json/);
});

test("loadCatalogIndex loads ./data/mafatih_index.json directly without /api probes and sends conditional validators", async () => {
  const requests = [];
  const prevFetch = globalThis.fetch;
  state.dataMode = "static";
  globalThis.fetch = async (url, opts) => {
    requests.push({ url, headers: opts && opts.headers ? { ...opts.headers } : {} });
    if (url === "./data/mafatih_index.json") {
      if (opts && opts.headers && opts.headers["If-None-Match"] === '"abc123"') {
        return {
          status: 304,
          ok: false,
          headers: { get: k => (k.toLowerCase() === "etag" ? '"abc123"' : null) }
        };
      }
      return {
        status: 200,
        ok: true,
        headers: { get: k => (k.toLowerCase() === "etag" ? '"abc123"' : null) },
        json: async () => [{ id: 1, title: "اختبار" }]
      };
    }
    return { status: 404, ok: false, headers: { get: () => null } };
  };

  try {
    // Conditional request must fetch ./data/mafatih_index.json directly with validators
    const res304 = await loadCatalogIndex({
      etag: '"abc123"',
      lastModified: "Wed, 01 Jan 2025 00:00:00 GMT",
      withMeta: true
    });
    assert.equal(requests.length, 1, "Must issue only 1 static request");
    assert.equal(requests[0].url, "./data/mafatih_index.json", "Must fetch ./data/mafatih_index.json directly");
    assert.equal(requests[0].headers["If-None-Match"], '"abc123"');
    assert.equal(requests[0].headers["If-Modified-Since"], "Wed, 01 Jan 2025 00:00:00 GMT");
    assert.equal(res304.notModified, true);
    assert.equal(res304.dataMode, "static");

    // Cold load must also fetch ./data/mafatih_index.json directly with zero /api/ probes
    requests.length = 0;
    const resCold = await loadCatalogIndex({ withMeta: true });
    assert.equal(requests.length, 1, "Cold load must issue exactly 1 static request");
    assert.equal(requests[0].url, "./data/mafatih_index.json");
    assert.equal(resCold.notModified, false);
    assert.equal(resCold.etag, '"abc123"');
    assert.equal(resCold.dataMode, "static");
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("ensureCitationsLoaded deduplicates concurrent fetches and refreshes active .prov-box", async () => {
  let sourcesFetches = 0;
  let citationsFetches = 0;
  const provEl = { outerHTML: '<section class="prov-box">old</section>' };
  const prevFetch = globalThis.fetch;
  const prevDoc = globalThis.document;

  Object.assign(state, {
    catalogManifest: null,
    manifestHashes: {},
    sourcesCatalog: [],
    sourcesById: new Map(),
    citationsById: null,
    citationsLoaded: false,
    citationsPromise: null,
    activeReader: { item: { id: 179, title: "دعاء كميل" } },
    activeModal: null
  });

  globalThis.document = {
    getElementById: () => null,
    querySelector: sel => {
      if (sel === "#readerView") return { hidden: false };
      if (sel === "#readerBody") return { querySelector: q => (q === ".prov-box" ? provEl : null) };
      return null;
    },
    querySelectorAll: () => [],
  };

  globalThis.fetch = async url => {
    const u = String(url);
    if (u.includes("sources_catalog.json")) {
      sourcesFetches++;
      return {
        ok: true,
        json: async () => [{ source_id: "misbah", book_title: "مصباح المتهجد", author: "الشيخ الطوسي", edition: "طبعة" }]
      };
    }
    if (u.includes("citations_by_id.json")) {
      citationsFetches++;
      return {
        ok: true,
        json: async () => ({
          "179": {
            verification_status: "verified",
            citations: [{ source_id: "misbah", narrator: "الشيخ الطوسي", volume_page: "ص 1" }]
          }
        })
      };
    }
    return { ok: false, status: 404 };
  };

  try {
    // Concurrent calls must deduplicate to 1 fetch each
    const [r1, r2] = await Promise.all([ensureCitationsLoaded(), ensureCitationsLoaded()]);
    assert.equal(sourcesFetches, 1);
    assert.equal(citationsFetches, 1);
    assert.equal(state.citationsLoaded, true);
    assert.equal(state.sourcesById.get("misbah").book_title, "مصباح المتهجد");
    assert.equal(r1.citationsById["179"].verification_status, "verified");
    assert.equal(r2.citationsById["179"].verification_status, "verified");
    assert.match(provEl.outerHTML, /مصباح المتهجد/);

    // Subsequent call after loaded must not re-fetch
    await ensureCitationsLoaded();
    assert.equal(sourcesFetches, 1);
    assert.equal(citationsFetches, 1);
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.document = prevDoc;
  }
});

test("sw.js precaches only core catalog assets and avoids unconditional background fetch on cached data GETs", () => {
  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 36, "sw.js must bump CACHE_NAME to v36+");

  const coreBlock = SW_JS.slice(SW_JS.indexOf("const CORE_ASSETS"), SW_JS.indexOf("];") + 2);
  assert.match(coreBlock, /['"]\.\/data\/mafatih_index\.json['"]/);
  assert.match(coreBlock, /['"]\.\/data\/calendar_schedule\.json['"]/);
  assert.doesNotMatch(coreBlock, /timing_windows\.json/);
  assert.doesNotMatch(coreBlock, /cities\.json/);
  assert.doesNotMatch(coreBlock, /sources_catalog\.json/);
  assert.doesNotMatch(coreBlock, /citations_by_id\.json/);
  assert.doesNotMatch(coreBlock, /hijri_months\.json/);

  assert.match(SW_JS, /if-none-match/);
  assert.match(SW_JS, /if-modified-since/);
  assert.match(SW_JS, /isDataRequest/);
});
