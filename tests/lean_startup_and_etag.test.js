import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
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
  const initSrc = extractFunctionSource(INDEX_HTML, "init");
  const loadBgSrc = extractFunctionSource(INDEX_HTML, "loadCatalogInBackground");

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

  // Execute init() in a sandboxed VM and verify which loaders fire
  const calls = [];
  const ctx = {
    HIJRI_INTL: { supported: true },
    state: {
      locationNeedsMigration: false,
      renderedTabs: { times: false },
      calcSettings: null,
      firedToday: null
    },
    readCalcSettings: () => ({}),
    loadReaderPrefs: () => {},
    loadHijriDate: () => {},
    loadProgressStore: () => {},
    loadDailyLog: () => {},
    loadWorshipHistory: () => {},
    loadTasbihState: () => {},
    loadFiredAlerts: () => new Set(),
    hydratePushSubscriptionState: () => {},
    renderWorshipTimes: () => {},
    renderCalendar: () => {},
    renderDayOccasions: () => {},
    renderDataPending: () => {},
    syncLocationUI: () => {},
    syncCalcMethodSummary: () => {},
    loadHijriMonthsTable: () => calls.push("hijri_months"),
    ensureCitiesLoaded: () => calls.push("cities"),
    loadCatalogInBackground: () => calls.push("catalog"),
    tickWorshipClock: () => {},
    $: () => null,
    setInterval: () => 1,
    document: { hidden: false, addEventListener: () => {} },
    Date
  };
  vm.runInNewContext(initSrc, ctx);
  ctx.init();
  assert.deepEqual(calls, ["catalog"], "init() must only trigger core catalog loading on modern browsers without migration");

  // When HIJRI_INTL is unsupported and locationNeedsMigration is true, both guards open
  calls.length = 0;
  ctx.HIJRI_INTL.supported = false;
  ctx.state.locationNeedsMigration = true;
  ctx.init();
  assert.deepEqual(calls, ["hijri_months", "cities", "catalog"]);
});

test("loadCatalogIndex skips /api/mafatih/index when dataMode is static and sends conditional validators", async () => {
  const buildHeadersSrc = extractFunctionSource(INDEX_HTML, "buildConditionalHeaders");
  const loadIndexSrc = extractFunctionSource(INDEX_HTML, "loadCatalogIndex");

  const requests = [];
  const ctx = {
    state: { dataMode: "static" },
    fetch: async (url, opts) => {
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
    },
    Object
  };
  vm.runInNewContext(`${buildHeadersSrc}\n${loadIndexSrc}`, ctx);

  // When dataMode is "static", must NOT probe /api/mafatih/index
  const res304 = await ctx.loadCatalogIndex({
    dataMode: "static",
    etag: '"abc123"',
    lastModified: "Wed, 01 Jan 2025 00:00:00 GMT",
    withMeta: true
  });
  assert.equal(requests.length, 1, "Must issue only 1 request when dataMode is static");
  assert.equal(requests[0].url, "./data/mafatih_index.json", "Must skip /api/mafatih/index 404 probe");
  assert.equal(requests[0].headers["If-None-Match"], '"abc123"');
  assert.equal(requests[0].headers["If-Modified-Since"], "Wed, 01 Jan 2025 00:00:00 GMT");
  assert.equal(res304.notModified, true);
  assert.equal(res304.dataMode, "static");

  // When dataMode is "api" (or omitted), probes /api/mafatih/index first
  requests.length = 0;
  const resCold = await ctx.loadCatalogIndex({ withMeta: true });
  assert.equal(requests.length, 2, "Cold load on static host probes API once then falls back to static");
  assert.equal(requests[0].url, "/api/mafatih/index");
  assert.equal(requests[1].url, "./data/mafatih_index.json");
  assert.equal(resCold.notModified, false);
  assert.equal(resCold.etag, '"abc123"');
  assert.equal(resCold.dataMode, "static");
});

test("ensureCitationsLoaded deduplicates concurrent fetches and refreshes active .prov-box", async () => {
  const indexSrc = extractFunctionSource(INDEX_HTML, "indexSourcesCatalog");
  const refreshSrc = extractFunctionSource(INDEX_HTML, "refreshActiveProvenanceSection");
  const ensureSrc = extractFunctionSource(INDEX_HTML, "ensureCitationsLoaded");

  let sourcesFetches = 0;
  let citationsFetches = 0;
  const provEl = { outerHTML: '<section class="prov-box">old</section>' };

  const ctx = {
    state: {
      sourcesCatalog: [],
      sourcesById: new Map(),
      citationsById: null,
      citationsLoaded: false,
      citationsPromise: null,
      activeReader: { item: { id: 179, title: "دعاء كميل" } },
      activeModal: null
    },
    $: sel => {
      if (sel === "#readerView") return { hidden: false };
      if (sel === "#readerBody") return { querySelector: q => (q === ".prov-box" ? provEl : null) };
      return null;
    },
    loadSourcesCatalog: async () => {
      sourcesFetches++;
      return [{ source_id: "misbah", book_title: "مصباح المتهجد", author: "الشيخ الطوسي" }];
    },
    loadCitationsById: async () => {
      citationsFetches++;
      return { "179": { verification_status: "verified", citations: [{ source_id: "misbah" }] } };
    },
    renderProvenanceHtml: item => `<section class="prov-box">updated-${item.id}</section>`,
    Map,
    Promise,
    Array,
    Object
  };

  vm.runInNewContext(`${indexSrc}\n${refreshSrc}\n${ensureSrc}`, ctx);

  // Concurrent calls must deduplicate to 1 fetch each
  const [r1, r2] = await Promise.all([ctx.ensureCitationsLoaded(), ctx.ensureCitationsLoaded()]);
  assert.equal(sourcesFetches, 1);
  assert.equal(citationsFetches, 1);
  assert.equal(ctx.state.citationsLoaded, true);
  assert.equal(ctx.state.sourcesById.get("misbah").book_title, "مصباح المتهجد");
  assert.equal(r1.citationsById["179"].verification_status, "verified");
  assert.equal(r2.citationsById["179"].verification_status, "verified");
  assert.equal(provEl.outerHTML, '<section class="prov-box">updated-179</section>');

  // Subsequent call after loaded must not re-fetch
  await ctx.ensureCitationsLoaded();
  assert.equal(sourcesFetches, 1);
  assert.equal(citationsFetches, 1);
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
