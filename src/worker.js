import { dispatchScheduledPushes, handlePushRequest } from "./push-backend.js";

const DETAIL_FIELDS = [
  "id",
  "arabic_text",
  "guide",
  "fadila",
  "after_ziyarah",
  "book",
  "part",
  "citations",
];

const CHUNK_SIZE = 50;
const MAX_CACHED_CHUNKS = 4;
const MAX_CACHED_ITEMS = 128;

export const CACHE_LIMITS = Object.freeze({
  maxChunks: MAX_CACHED_CHUNKS,
  maxItems: MAX_CACHED_ITEMS,
});

const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const INDEX_ASSET_PATH = "/data/mafatih_index.json";
const META_ASSET_PATH = "/data/mafatih_meta.json";
const textEncoder = new TextEncoder();

let indexPayloadPromise = null;
const chunkCache = new Map();
const itemPayloadCache = new Map();

class AssetsUnavailableError extends Error {
  constructor(message = "Catalog assets unavailable") {
    super(message);
    this.name = "AssetsUnavailableError";
  }
}

export function getCacheStats() {
  return {
    hasIndex: indexPayloadPromise !== null,
    chunkCount: chunkCache.size,
    itemCount: itemPayloadCache.size,
  };
}

export function resetCachesForTesting() {
  indexPayloadPromise = null;
  chunkCache.clear();
  itemPayloadCache.clear();
}

function lruGet(cache, key) {
  if (!cache.has(key)) return undefined;
  const value = cache.get(key);
  cache.delete(key);
  cache.set(key, value);
  return value;
}

function lruSet(cache, key, value, maxEntries) {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
}

function pickFields(record, fields) {
  const out = {};
  for (const field of fields) {
    if (Object.prototype.hasOwnProperty.call(record, field)) {
      out[field] = record[field];
    }
  }
  return out;
}

async function computeEtag(body) {
  const bytes = textEncoder.encode(body);
  const hashBuffer = await crypto.subtle.digest("SHA-256", bytes);
  const hashBytes = new Uint8Array(hashBuffer);
  let hex = "";
  for (let i = 0; i < 16; i++) {
    hex += hashBytes[i].toString(16).padStart(2, "0");
  }
  return `"${hex}"`;
}

function assertAssetsBinding(env) {
  if (!env || !env.ASSETS || typeof env.ASSETS.fetch !== "function") {
    throw new AssetsUnavailableError("Static ASSETS binding is not configured");
  }
}

async function fetchAsset(env, requestUrl, assetPath) {
  assertAssetsBinding(env);
  try {
    return await env.ASSETS.fetch(new Request(new URL(assetPath, requestUrl)));
  } catch {
    throw new AssetsUnavailableError(`Failed to fetch asset ${assetPath}`);
  }
}

async function getIndexPayload(requestUrl, env) {
  assertAssetsBinding(env);
  if (!indexPayloadPromise) {
    indexPayloadPromise = (async () => {
      const [indexRes, metaRes] = await Promise.all([
        fetchAsset(env, requestUrl, INDEX_ASSET_PATH),
        fetchAsset(env, requestUrl, META_ASSET_PATH),
      ]);
      if (!indexRes.ok || !metaRes.ok) {
        throw new AssetsUnavailableError("Failed to load catalog index assets");
      }
      const [body, metaText] = await Promise.all([indexRes.text(), metaRes.text()]);
      let meta;
      try {
        meta = JSON.parse(metaText);
      } catch {
        throw new AssetsUnavailableError("Invalid catalog metadata JSON");
      }
      const etag =
        typeof meta?.index_etag === "string" && /^"[0-9a-f]+"$/.test(meta.index_etag)
          ? meta.index_etag
          : await computeEtag(body);
      return { body, etag };
    })().catch((err) => {
      indexPayloadPromise = null;
      throw err;
    });
  }
  return indexPayloadPromise;
}

async function getDetailChunk(bucket, requestUrl, env) {
  const cached = lruGet(chunkCache, bucket);
  if (cached) return cached;

  const res = await fetchAsset(env, requestUrl, `/data/details/chunk_${bucket}.json`);
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw new AssetsUnavailableError(`Failed to load detail chunk ${bucket}`);
  }

  let parsed;
  try {
    parsed = await res.json();
  } catch {
    throw new AssetsUnavailableError(`Invalid detail chunk JSON for bucket ${bucket}`);
  }

  lruSet(chunkCache, bucket, parsed, MAX_CACHED_CHUNKS);
  return parsed;
}

async function getItemDetailPayload(id, requestUrl, env) {
  assertAssetsBinding(env);
  const cached = lruGet(itemPayloadCache, id);
  if (cached) return cached;

  const bucket = Math.floor(id / CHUNK_SIZE);
  const chunk = await getDetailChunk(bucket, requestUrl, env);
  if (!chunk) return null;

  const rawItem = chunk[String(id)];
  if (!rawItem) return null;

  const detail = pickFields({ id, ...rawItem }, DETAIL_FIELDS);
  const body = JSON.stringify(detail);
  const etag = await computeEtag(body);
  const payload = { body, etag };
  lruSet(itemPayloadCache, id, payload, MAX_CACHED_ITEMS);
  return payload;
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false;
  const trimmed = ifNoneMatch.trim();
  if (trimmed === "*") return true;
  const normalizedTarget = etag.replace(/^W\//, "");
  return trimmed.split(",").some((part) => {
    const candidate = part.trim().replace(/^W\//, "");
    return candidate === normalizedTarget;
  });
}

function buildJsonResponse(request, payload) {
  const headers = new Headers({
    "Content-Type": JSON_CONTENT_TYPE,
    "Cache-Control": CACHE_CONTROL,
    ETag: payload.etag,
  });

  if (etagMatches(request.headers.get("If-None-Match"), payload.etag)) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(request.method === "HEAD" ? null : payload.body, {
    status: 200,
    headers,
  });
}

function buildErrorResponse(status, message, extraHeaders = {}) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": JSON_CONTENT_TYPE,
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

export async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return buildErrorResponse(405, "Method not allowed", { Allow: "GET, HEAD" });
  }

  try {
    if (pathname === "/api/mafatih/index") {
      const payload = await getIndexPayload(request.url, env);
      return buildJsonResponse(request, payload);
    }

    if (pathname === "/api/mafatih/items" || pathname === "/api/mafatih/items/") {
      return buildErrorResponse(400, "Invalid item ID");
    }

    if (pathname.startsWith("/api/mafatih/items/")) {
      const rawId = pathname.slice("/api/mafatih/items/".length);
      if (rawId.includes("/")) {
        return buildErrorResponse(404, "Not found");
      }
      if (!/^\d+$/.test(rawId)) {
        return buildErrorResponse(400, "Invalid item ID");
      }
      const id = Number(rawId);
      if (!Number.isSafeInteger(id)) {
        return buildErrorResponse(404, "Item not found");
      }
      const payload = await getItemDetailPayload(id, request.url, env);
      if (!payload) {
        return buildErrorResponse(404, "Item not found");
      }
      return buildJsonResponse(request, payload);
    }

    return buildErrorResponse(404, "Not found");
  } catch (err) {
    if (err instanceof AssetsUnavailableError) {
      return buildErrorResponse(503, err.message);
    }
    throw err;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/push/")) {
      return handlePushRequest(request, env);
    }
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env);
    }
    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
      if (url.pathname === "/data/catalog_manifest.json") {
        const res = await env.ASSETS.fetch(request);
        if (!res.ok) return res;
        const headers = new Headers(res.headers);
        headers.set("Cache-Control", "no-cache");
        if (!headers.has("Content-Type")) {
          headers.set("Content-Type", JSON_CONTENT_TYPE);
        }
        return new Response(res.body, {
          status: res.status,
          statusText: res.statusText,
          headers,
        });
      }
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
  async scheduled(controller, env, ctx) {
    const now = new Date(controller?.scheduledTime || Date.now());
    const task = dispatchScheduledPushes(env, now);
    if (ctx && typeof ctx.waitUntil === "function") {
      ctx.waitUntil(task);
    }
    return task;
  },
};
