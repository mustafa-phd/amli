import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const INDEX_HTML = loadAppSources().combined;
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const MANIFEST_PATH = path.join(ROOT, "data", "catalog_manifest.json");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_catalog.py");

const EXPECTED_CATALOG_FILES = [
  "mafatih_index.json",
  "calendar_schedule.json",
  "hijri_day_buckets.json",
  "sources_catalog.json",
  "citations_by_id.json",
  "cities.json",
  "hijri_months.json",
];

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

test("data/catalog_manifest.json is under 500 B and matches SHA-256 hashes of all 7 runtime JSON catalogs", () => {
  assert.ok(fs.existsSync(MANIFEST_PATH), "data/catalog_manifest.json must exist");
  const rawBytes = fs.readFileSync(MANIFEST_PATH);
  assert.ok(rawBytes.length < 500, `Expected catalog_manifest.json < 500 B, got ${rawBytes.length} B`);

  const manifest = JSON.parse(rawBytes.toString("utf8"));
  assert.equal(manifest.version, 1);
  assert.deepEqual(Object.keys(manifest.files).sort(), [...EXPECTED_CATALOG_FILES].sort());

  for (const filename of EXPECTED_CATALOG_FILES) {
    const fileBytes = fs.readFileSync(path.join(ROOT, "data", filename));
    const expectedHash = crypto.createHash("sha256").update(fileBytes).digest("hex").slice(0, 32);
    assert.equal(manifest.files[filename], expectedHash, `Manifest hash mismatch for ${filename}`);
  }
});

test("validate_catalog.py --check-split rejects stale manifest hashes", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "amli-manifest-"));
  const badManifestPath = path.join(tmpDir, "catalog_manifest.json");
  try {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
    manifest.files["mafatih_index.json"] = "00000000000000000000000000000000";
    // Copy data files or symlink so manifest_path.parent has the files
    for (const filename of EXPECTED_CATALOG_FILES) {
      fs.symlinkSync(path.join(ROOT, "data", filename), path.join(tmpDir, filename));
    }
    fs.writeFileSync(badManifestPath, JSON.stringify(manifest), "utf8");

    const res = spawnSync(
      "python3",
      [VALIDATOR_SCRIPT, "--check-split", "--manifest", badManifestPath, "--json"],
      { cwd: ROOT, encoding: "utf8" }
    );
    assert.equal(res.status, 1, "Expected validate_catalog.py to fail on mismatched manifest hash");
    const report = JSON.parse(res.stdout);
    assert.equal(report.ok, false);
    assert.ok(
      report.errors.some(e => e.category === "manifest_sync" && e.message.includes("mafatih_index.json")),
      `Expected manifest_sync error for mafatih_index.json, got ${JSON.stringify(report.errors)}`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("loadCatalogManifest uses cache: no-cache and returns null cleanly offline", async () => {
  const loadManifestSrc = extractFunctionSource(INDEX_HTML, "loadCatalogManifest");
  const seen = [];
  const ctx = {
    CATALOG_MANIFEST_URL: "./data/catalog_manifest.json",
    fetch: async (url, opts) => {
      seen.push({ url, opts });
      return {
        ok: true,
        json: async () => ({ version: 1, files: { "mafatih_index.json": "abc" } })
      };
    },
    Array,
    Object
  };
  vm.runInNewContext(loadManifestSrc, ctx);
  const manifest = await ctx.loadCatalogManifest();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "./data/catalog_manifest.json");
  assert.equal(seen[0].opts.cache, "no-cache");
  assert.equal(manifest.files["mafatih_index.json"], "abc");

  // Offline error must degrade cleanly to null without throwing
  ctx.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const offlineManifest = await ctx.loadCatalogManifest();
  assert.equal(offlineManifest, null);
});

test("modal catalog loaders check manifest hashes and pass forceRefresh only when stale", async () => {
  const helpersSrc = [
    'const MAFATIH_MANIFEST_HASHES_KEY = "mafatih_manifest_hashes_v1";',
    extractFunctionSource(INDEX_HTML, "getManifestFileHash"),
    extractFunctionSource(INDEX_HTML, "readStoredManifestHashes"),
    extractFunctionSource(INDEX_HTML, "saveStoredManifestHashes"),
    extractFunctionSource(INDEX_HTML, "isManifestFileStale"),
    extractFunctionSource(INDEX_HTML, "recordManifestFileHash"),
    extractFunctionSource(INDEX_HTML, "indexSourcesCatalog"),
    extractFunctionSource(INDEX_HTML, "refreshActiveProvenanceSection"),
    extractFunctionSource(INDEX_HTML, "ensureCitationsLoaded"),
    extractFunctionSource(INDEX_HTML, "ensureCitiesLoaded"),
  ].join("\n\n");

  const storage = new Map();
  const sourceCalls = [];
  const citationCalls = [];
  const cityCalls = [];

  const ctx = {
    localStorage: {
      getItem: k => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v))
    },
    state: {
      catalogManifest: {
        version: 1,
        files: {
          "sources_catalog.json": "src-v1",
          "citations_by_id.json": "cit-v1",
          "cities.json": "cit-city-v1"
        }
      },
      manifestHashes: {},
      sourcesCatalog: [],
      sourcesById: new Map(),
      citationsById: null,
      citationsLoaded: false,
      citationsPromise: null,
      cities: [],
      citiesLoaded: false,
      citiesPromise: null,
      activeReader: null,
      activeModal: null,
      locationDialogOpen: false
    },
    $: () => ({ hidden: true }),
    loadSourcesCatalog: async opts => {
      sourceCalls.push(opts || null);
      return [{ source_id: "s1", book_title: "كتاب" }];
    },
    loadCitationsById: async opts => {
      citationCalls.push(opts || null);
      return { "1": { verification_status: "verified", citations: [] } };
    },
    loadCitiesCatalog: async opts => {
      cityCalls.push(opts || null);
      return [{ id: "najaf", cityAr: "النجف" }];
    },
    migrateLegacyLocationIfNeeded: () => {},
    renderLocationDialogLists: () => {},
    renderProvenanceHtml: () => "",
    Map,
    Promise,
    Array,
    Object,
    JSON
  };

  vm.runInNewContext(helpersSrc, ctx);

  // First load: not stale, loads with default cache-first options and records hashes
  await ctx.ensureCitationsLoaded();
  await ctx.ensureCitiesLoaded();
  assert.deepEqual(sourceCalls, [null]);
  assert.deepEqual(citationCalls, [null]);
  assert.deepEqual(cityCalls, [null]);
  assert.equal(ctx.state.manifestHashes["citations_by_id.json"], "cit-v1");
  assert.equal(ctx.state.manifestHashes["cities.json"], "cit-city-v1");

  // Second load with same manifest: 0 fetches
  await ctx.ensureCitationsLoaded();
  await ctx.ensureCitiesLoaded();
  assert.equal(sourceCalls.length, 1);
  assert.equal(citationCalls.length, 1);
  assert.equal(cityCalls.length, 1);

  // Manifest changes for citations_by_id.json and cities.json (sources_catalog.json unchanged)
  ctx.state.catalogManifest = {
    version: 1,
    files: {
      "sources_catalog.json": "src-v1",
      "citations_by_id.json": "cit-v2",
      "cities.json": "cit-city-v2"
    }
  };
  await ctx.ensureCitationsLoaded();
  await ctx.ensureCitiesLoaded();
  assert.equal(sourceCalls.length, 2);
  assert.equal(sourceCalls[1], null, "Unchanged sources_catalog.json should use cache-first");
  assert.equal(citationCalls[1]?.forceRefresh, true, "Changed citations_by_id.json must pass forceRefresh: true");
  assert.equal(cityCalls[1]?.forceRefresh, true, "Changed cities.json must pass forceRefresh: true");
  assert.equal(ctx.state.manifestHashes["citations_by_id.json"], "cit-v2");
  assert.equal(ctx.state.manifestHashes["cities.json"], "cit-city-v2");
});

test("sw.js bypasses caching for catalog_manifest.json and serves cached data strictly cache-first", () => {
  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 37, "sw.js must bump CACHE_NAME to v37+");
  assert.match(SW_JS, /url\.pathname\.endsWith\(['"]\/data\/catalog_manifest\.json['"]\)\)\s*return;/);
  assert.match(SW_JS, /e\.request\.cache === ['"]reload['"]/);
});
