import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import worker, { CACHE_LIMITS, getCacheStats, resetCachesForTesting } from "../src/worker.js";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");

const BASE_SLIM_FIELDS = new Set([
  "id",
  "title",
  "type",
  "temporal",
  "subtemporal",
  "book",
  "main",
  "about",
  "execution_window",
  "verification_status",
  "entry_kind",
  "content_status",
  "requires_wudu",
]);
const SLIM_FIELDS = new Set([
  ...BASE_SLIM_FIELDS,
  "calendar_rules",
  "schedule_mode",
  "schedule_anchor",
  "hero_eligible",
]);

const DETAIL_FIELDS = new Set([
  "id",
  "arabic_text",
  "guide",
  "fadila",
  "after_ziyarah",
  "book",
  "part",
  "citations",
]);

const BASE_URL = "https://amli.mustafa-phd.workers.dev";

function createLocalAssetsBinding(rootDir = ROOT_DIR) {
  const resolvedRoot = path.resolve(rootDir);
  return {
    async fetch(input) {
      const req = input instanceof Request ? input : new Request(input);
      const url = new URL(req.url);
      const relPath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      const filePath = path.resolve(resolvedRoot, relPath);
      if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${path.sep}`)) {
        return new Response("Not found", { status: 404 });
      }
      let stat;
      try {
        stat = fs.statSync(filePath);
      } catch {
        return new Response("Not found", { status: 404 });
      }
      if (!stat.isFile()) {
        return new Response("Not found", { status: 404 });
      }
      const body = fs.readFileSync(filePath);
      const contentType = filePath.endsWith(".json")
        ? "application/json; charset=utf-8"
        : "application/octet-stream";
      return new Response(body, {
        status: 200,
        headers: { "Content-Type": contentType },
      });
    },
  };
}

const DEFAULT_ASSETS = createLocalAssetsBinding();

async function callWorker(pathName, init = {}, env) {
  const req = new Request(`${BASE_URL}${pathName}`, init);
  const resolvedEnv =
    env === undefined
      ? { ASSETS: DEFAULT_ASSETS }
      : Object.prototype.hasOwnProperty.call(env, "ASSETS")
        ? env
        : { ...env, ASSETS: DEFAULT_ASSETS };
  return worker.fetch(req, resolvedEnv);
}

test("GET /api/mafatih/index returns 696 slim items with calendar_rules, entry_kind, content_status, and caching headers", async () => {
  const res = await callWorker("/api/mafatih/index");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/json/);

  const cacheControl = res.headers.get("cache-control");
  assert.ok(cacheControl && cacheControl.includes("public"), "Expected public Cache-Control");

  const etag = res.headers.get("etag");
  assert.ok(etag && /^"[0-9a-f]+"$/.test(etag), `Expected strong ETag, got ${etag}`);

  const bodyText = await res.text();
  const rawBytes = Buffer.byteLength(bodyText, "utf8");
  const expectedIndexBytes = fs.statSync(path.join(ROOT_DIR, "data", "mafatih_index.json")).size;
  assert.equal(rawBytes, expectedIndexBytes);
  assert.equal(rawBytes, 529041);

  const gzipBytes = zlib.gzipSync(Buffer.from(bodyText, "utf8"), { level: 9 }).length;
  assert.ok(gzipBytes <= 28000, `Expected gzip size <= 28 KB, got ${gzipBytes}`);

  const items = JSON.parse(bodyText);
  assert.equal(items.length, 696);
  let calendarRuleCount = 0;
  for (const item of items) {
    const keys = Object.keys(item);
    for (const k of BASE_SLIM_FIELDS) {
      assert.ok(Object.prototype.hasOwnProperty.call(item, k), `Missing base slim field: ${k}`);
    }
    for (const k of keys) {
      assert.ok(SLIM_FIELDS.has(k), `Unexpected slim field: ${k}`);
    }
    if (Object.prototype.hasOwnProperty.call(item, "calendar_rules")) {
      calendarRuleCount++;
    }
  }
  assert.equal(calendarRuleCount, 177);

  // Conditional requests with If-None-Match
  const res304 = await callWorker("/api/mafatih/index", {
    headers: { "If-None-Match": etag },
  });
  assert.equal(res304.status, 304);
  assert.equal(res304.headers.get("etag"), etag);
  assert.equal(await res304.text(), "");

  const res304Weak = await callWorker("/api/mafatih/index", {
    headers: { "If-None-Match": `W/${etag}` },
  });
  assert.equal(res304Weak.status, 304);

  const res304List = await callWorker("/api/mafatih/index", {
    headers: { "If-None-Match": `"other", ${etag}` },
  });
  assert.equal(res304List.status, 304);

  const resHead = await callWorker("/api/mafatih/index", { method: "HEAD" });
  assert.equal(resHead.status, 200);
  assert.equal(resHead.headers.get("etag"), etag);
  assert.equal(await resHead.text(), "");
});

test("GET /api/mafatih/items/:id returns exact modal-only fields for all 696 retained IDs", async () => {
  const byId = new Map(fullDataset.map((item) => [item.id, item]));
  const rawSizes = [];

  for (const source of fullDataset) {
    const id = source.id;
    const res = await callWorker(`/api/mafatih/items/${id}`);
    assert.equal(res.status, 200, `Expected 200 for id=${id}`);
    assert.ok(res.headers.get("cache-control")?.includes("public"));
    const etag = res.headers.get("etag");
    assert.ok(etag && /^"[0-9a-f]+"$/.test(etag));

    const text = await res.text();
    rawSizes.push(Buffer.byteLength(text, "utf8"));
    const payload = JSON.parse(text);

    assert.equal(payload.id, id);
    for (const key of Object.keys(payload)) {
      assert.ok(DETAIL_FIELDS.has(key), `Unexpected detail field ${key} for id=${id}`);
      assert.deepEqual(payload[key], source[key]);
    }
    for (const key of DETAIL_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        assert.ok(Object.prototype.hasOwnProperty.call(payload, key), `Missing detail field ${key} for id=${id}`);
      }
    }
  }

  rawSizes.sort((a, b) => a - b);
  const medianBytes = rawSizes[Math.floor(rawSizes.length / 2)];
  const maxBytes = rawSizes[rawSizes.length - 1];
  assert.equal(medianBytes, 1511);
  assert.ok(medianBytes >= 1000 && medianBytes <= 4000, `Expected median detail size in 1-4 KB, got ${medianBytes}`);
  assert.equal(maxBytes, 22268);
  assert.ok(maxBytes <= 32768, `Expected max detail size <= 32 KB, got ${maxBytes}`);

  // Conditional request on an item endpoint
  const first = await callWorker("/api/mafatih/items/42");
  const etag = first.headers.get("etag");
  const notModified = await callWorker("/api/mafatih/items/42", {
    headers: { "If-None-Match": etag },
  });
  assert.equal(notModified.status, 304);
  assert.equal(notModified.headers.get("etag"), etag);
  assert.equal(await notModified.text(), "");
});

test("GET /api/mafatih/items/:id returns 404 for unknown IDs and 400 for non-numeric IDs", async () => {
  for (const unknownId of ["0", "1", "202", "203", "206", "298", "702", "9999", "999999999999999999999999"]) {
    const res = await callWorker(`/api/mafatih/items/${unknownId}`);
    assert.equal(res.status, 404, `Expected 404 for id=${unknownId}`);
  }

  for (const invalidId of ["abc", "2.5", "-1", "2a", ""]) {
    const res = await callWorker(`/api/mafatih/items/${invalidId}`);
    assert.equal(res.status, 400, `Expected 400 for id=${invalidId}`);
  }
});

test("API enforces read-only methods and delegates non-API routes to ASSETS", async () => {
  const postRes = await callWorker("/api/mafatih/index", { method: "POST" });
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get("allow"), "GET, HEAD");

  const unknownApi = await callWorker("/api/mafatih/unknown");
  assert.equal(unknownApi.status, 404);

  let delegatedUrl = null;
  const assetRes = await callWorker(
    "/index.html",
    {},
    {
      ASSETS: {
        async fetch(req) {
          delegatedUrl = req.url;
          return new Response("<html>ok</html>", { status: 200 });
        },
      },
    }
  );
  assert.equal(assetRes.status, 200);
  assert.equal(delegatedUrl, `${BASE_URL}/index.html`);
});

test("Worker does not statically import mafatih_full.json and mafatih_meta.json matches index ETag", async () => {
  const workerSource = fs.readFileSync(path.join(ROOT_DIR, "src", "worker.js"), "utf8");
  assert.doesNotMatch(workerSource, /mafatih_full\.json/, "src/worker.js must not import mafatih_full.json");
  assert.doesNotMatch(workerSource, /getSlimIndexPayload/, "src/worker.js must not retain getSlimIndexPayload recomputation");

  const indexBytes = fs.readFileSync(path.join(ROOT_DIR, "data", "mafatih_index.json"));
  const expectedEtag = `"${crypto.createHash("sha256").update(indexBytes).digest("hex").slice(0, 32)}"`;
  const meta = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "data", "mafatih_meta.json"), "utf8"));
  assert.equal(meta.index_etag, expectedEtag);
  assert.equal(meta.chunk_size, 50);
  assert.equal(meta.item_count, 696);

  const res = await callWorker("/api/mafatih/index");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("etag"), expectedEtag);
});

test("GET /api/mafatih/items/:id omits primary_source_note even when present in detail chunks", async () => {
  for (const id of [142, 265, 333]) {
    const bucket = Math.floor(id / 50);
    const chunk = JSON.parse(
      fs.readFileSync(path.join(ROOT_DIR, "data", "details", `chunk_${bucket}.json`), "utf8")
    );
    assert.ok(
      typeof chunk[String(id)]?.primary_source_note === "string" && chunk[String(id)].primary_source_note.length > 0,
      `Expected chunk_${bucket}.json to retain primary_source_note for id=${id}`
    );

    const res = await callWorker(`/api/mafatih/items/${id}`);
    assert.equal(res.status, 200);
    const payload = await res.json();
    assert.equal(payload.id, id);
    assert.equal(Object.prototype.hasOwnProperty.call(payload, "primary_source_note"), false);
  }
});

test("Detail item and chunk LRU caches stay bounded and evict oldest entries past their caps", async () => {
  resetCachesForTesting();
  const fetchedPaths = [];
  const baseAssets = createLocalAssetsBinding();
  const countingEnv = {
    ASSETS: {
      async fetch(input) {
        const req = input instanceof Request ? input : new Request(input);
        fetchedPaths.push(new URL(req.url).pathname);
        return baseAssets.fetch(req);
      },
    },
  };

  // Request more than maxItems across more than maxChunks (50 items/chunk -> >200 items spans >=5 chunks)
  const crawlCount = Math.max(CACHE_LIMITS.maxItems + 30, CACHE_LIMITS.maxChunks * 50 + 10);
  const sampleIds = fullDataset.slice(0, crawlCount).map((item) => item.id);
  const firstId = sampleIds[0];
  const firstBucket = Math.floor(firstId / 50);

  for (const id of sampleIds) {
    const res = await callWorker(`/api/mafatih/items/${id}`, {}, countingEnv);
    assert.equal(res.status, 200);
    const stats = getCacheStats();
    assert.ok(stats.itemCount <= CACHE_LIMITS.maxItems, `itemCount ${stats.itemCount} exceeded ${CACHE_LIMITS.maxItems}`);
    assert.ok(stats.chunkCount <= CACHE_LIMITS.maxChunks, `chunkCount ${stats.chunkCount} exceeded ${CACHE_LIMITS.maxChunks}`);
  }

  const statsAfterCrawl = getCacheStats();
  assert.equal(statsAfterCrawl.itemCount, CACHE_LIMITS.maxItems);
  assert.ok(statsAfterCrawl.chunkCount <= CACHE_LIMITS.maxChunks);

  // Re-fetching the oldest evicted item (from an evicted chunk) must re-fetch its chunk from ASSETS
  const fetchesBefore = fetchedPaths.length;
  const evictedRes = await callWorker(`/api/mafatih/items/${firstId}`, {}, countingEnv);
  assert.equal(evictedRes.status, 200);
  const newFetches = fetchedPaths.slice(fetchesBefore);
  assert.ok(
    newFetches.includes(`/data/details/chunk_${firstBucket}.json`),
    `Expected evicted chunk_${firstBucket}.json to be re-fetched, got ${JSON.stringify(newFetches)}`
  );
});

test("Catalog API returns clean 503 with Cache-Control: no-store when ASSETS is missing or fails", async () => {
  resetCachesForTesting();

  const missingIndexRes = await callWorker("/api/mafatih/index", {}, { ASSETS: undefined });
  assert.equal(missingIndexRes.status, 503);
  assert.equal(missingIndexRes.headers.get("cache-control"), "no-store");
  assert.match(missingIndexRes.headers.get("content-type"), /application\/json/);

  const missingItemRes = await callWorker("/api/mafatih/items/42", {}, { ASSETS: null });
  assert.equal(missingItemRes.status, 503);
  assert.equal(missingItemRes.headers.get("cache-control"), "no-store");

  const failingAssets = {
    async fetch() {
      return new Response("Internal error", { status: 500 });
    },
  };
  const failedIndexRes = await callWorker("/api/mafatih/index", {}, { ASSETS: failingAssets });
  assert.equal(failedIndexRes.status, 503);
  assert.equal(failedIndexRes.headers.get("cache-control"), "no-store");

  const failedItemRes = await callWorker("/api/mafatih/items/42", {}, { ASSETS: failingAssets });
  assert.equal(failedItemRes.status, 503);
  assert.equal(failedItemRes.headers.get("cache-control"), "no-store");

  // Ensure transient failure did not poison the cache for subsequent valid requests
  const recoveredIndexRes = await callWorker("/api/mafatih/index");
  assert.equal(recoveredIndexRes.status, 200);
});

test("GET /data/catalog_manifest.json is served via ASSETS with Cache-Control: no-cache", async () => {
  const res = await callWorker("/data/catalog_manifest.json");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-cache");
  assert.match(res.headers.get("content-type"), /application\/json/);

  const bodyText = await res.text();
  assert.ok(Buffer.byteLength(bodyText, "utf8") < 500, "catalog_manifest.json must stay under 500 bytes");
  const manifest = JSON.parse(bodyText);
  assert.equal(manifest.version, 1);
  assert.ok(manifest.files && typeof manifest.files === "object");
  for (const filename of [
    "mafatih_index.json",
    "calendar_schedule.json",
    "sources_catalog.json",
    "citations_by_id.json",
    "cities.json",
    "hijri_months.json",
  ]) {
    assert.match(manifest.files[filename], /^[0-9a-f]{32}$/, `Expected 32-hex SHA-256 hash for ${filename}`);
  }
});
