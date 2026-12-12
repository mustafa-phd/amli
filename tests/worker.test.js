import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import worker from "../src/worker.js";
import fullDataset from "../data/mafatih_full.json" with { type: "json" };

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

async function callWorker(path, init = {}, env = {}) {
  const req = new Request(`${BASE_URL}${path}`, init);
  return worker.fetch(req, env);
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
  assert.equal(rawBytes, 530025);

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
  assert.equal(rawSizes[Math.floor(rawSizes.length / 2)], 915);
  assert.equal(rawSizes[rawSizes.length - 1], 22268);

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
