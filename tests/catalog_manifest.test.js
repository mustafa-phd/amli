import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { installMockLocalStorage } from "./helpers/test_env.js";
import { state } from "../js/state.js";
import {
  loadCatalogManifest,
  ensureCitationsLoaded,
} from "../js/main.js";
import { ensureCitiesLoaded } from "../js/location-hub.js";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SW_JS = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const MANIFEST_PATH = path.join(ROOT, "data", "catalog_manifest.json");
const VALIDATOR_SCRIPT = path.join(ROOT, "scripts", "validate_catalog.py");

const EXPECTED_CATALOG_FILES = [
  "mafatih_index.json",
  "calendar_schedule.json",
  "sources_catalog.json",
  "citations_by_id.json",
  "cities.json",
  "hijri_months.json",
];

test("data/catalog_manifest.json is under 500 B and matches SHA-256 hashes of all 6 runtime JSON catalogs", () => {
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
  const seen = [];
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, opts) => {
      seen.push({ url, opts });
      return {
        ok: true,
        json: async () => ({ version: 1, files: { "mafatih_index.json": "abc" } })
      };
    };
    const manifest = await loadCatalogManifest();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "./data/catalog_manifest.json");
    assert.equal(seen[0].opts.cache, "no-cache");
    assert.equal(manifest.files["mafatih_index.json"], "abc");

    // Offline error must degrade cleanly to null without throwing
    globalThis.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const offlineManifest = await loadCatalogManifest();
    assert.equal(offlineManifest, null);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("modal catalog loaders check manifest hashes and pass forceRefresh only when stale", async () => {
  installMockLocalStorage();
  const prevFetch = globalThis.fetch;
  const prevDoc = globalThis.document;
  const sourceCalls = [];
  const citationCalls = [];
  const cityCalls = [];

  globalThis.document = {
    getElementById: () => null,
    querySelector: () => ({ hidden: true }),
    querySelectorAll: () => [],
  };
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes("sources_catalog.json")) {
      sourceCalls.push(opts || null);
      return { ok: true, json: async () => [{ source_id: "s1", book_title: "كتاب" }] };
    }
    if (String(url).includes("citations_by_id.json")) {
      citationCalls.push(opts || null);
      return { ok: true, json: async () => ({ "1": { verification_status: "verified", citations: [] } }) };
    }
    if (String(url).includes("cities.json")) {
      cityCalls.push(opts || null);
      return { ok: true, json: async () => [{ id: "najaf", cityAr: "النجف" }] };
    }
    return { ok: false, status: 404 };
  };

  Object.assign(state, {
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
  });

  try {
    // First load: not stale, loads with default cache-first options and records hashes
    await ensureCitationsLoaded();
    await ensureCitiesLoaded();
    assert.deepEqual(sourceCalls, [null]);
    assert.deepEqual(citationCalls, [null]);
    assert.deepEqual(cityCalls, [null]);
    assert.equal(state.manifestHashes["citations_by_id.json"], "cit-v1");
    assert.equal(state.manifestHashes["cities.json"], "cit-city-v1");

    // Second load with same manifest: 0 fetches
    await ensureCitationsLoaded();
    await ensureCitiesLoaded();
    assert.equal(sourceCalls.length, 1);
    assert.equal(citationCalls.length, 1);
    assert.equal(cityCalls.length, 1);

    // Manifest changes for citations_by_id.json and cities.json (sources_catalog.json unchanged)
    state.catalogManifest = {
      version: 1,
      files: {
        "sources_catalog.json": "src-v1",
        "citations_by_id.json": "cit-v2",
        "cities.json": "cit-city-v2"
      }
    };
    await ensureCitationsLoaded();
    await ensureCitiesLoaded();
    assert.equal(sourceCalls.length, 2);
    assert.equal(sourceCalls[1], null, "Unchanged sources_catalog.json should use cache-first");
    assert.equal(citationCalls[1]?.cache, "reload", "Changed citations_by_id.json must pass cache: reload");
    assert.equal(cityCalls[1]?.cache, "reload", "Changed cities.json must pass cache: reload");
    assert.equal(state.manifestHashes["citations_by_id.json"], "cit-v2");
    assert.equal(state.manifestHashes["cities.json"], "cit-city-v2");
  } finally {
    globalThis.fetch = prevFetch;
    globalThis.document = prevDoc;
  }
});

test("sw.js bypasses caching for catalog_manifest.json and serves cached data strictly cache-first", () => {
  const cacheMatch = SW_JS.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheMatch && Number(cacheMatch[1]) >= 37, "sw.js must bump CACHE_NAME to v37+");
  assert.match(SW_JS, /url\.pathname\.endsWith\(['"]\/data\/catalog_manifest\.json['"]\)\)\s*return;/);
  assert.match(SW_JS, /e\.request\.cache === ['"]reload['"]/);
});
