import dataset from "../data/mafatih_full.json" with { type: "json" };
import { dispatchScheduledPushes, handlePushRequest } from "./push-backend.js";

const SLIM_FIELDS = [
  "id",
  "title",
  "type",
  "temporal",
  "subtemporal",
  "book",
  "main",
  "about",
  "calendar_rules",
  "execution_window",
  "schedule_mode",
  "schedule_anchor",
  "hero_eligible",
  "verification_status",
  "entry_kind",
  "content_status",
  "requires_wudu",
];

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

const CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400";
const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
const textEncoder = new TextEncoder();

let slimIndexPromise = null;
let itemsById = null;
const itemPayloadCache = new Map();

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

function getItemsById() {
  if (!itemsById) {
    itemsById = new Map();
    for (const item of dataset) {
      itemsById.set(item.id, item);
    }
  }
  return itemsById;
}

async function getSlimIndexPayload() {
  if (!slimIndexPromise) {
    slimIndexPromise = (async () => {
      const slim = dataset.map((item) => pickFields(item, SLIM_FIELDS));
      const body = JSON.stringify(slim);
      const etag = await computeEtag(body);
      return { body, etag };
    })();
  }
  return slimIndexPromise;
}

async function getItemDetailPayload(id) {
  let cached = itemPayloadCache.get(id);
  if (!cached) {
    const item = getItemsById().get(id);
    if (!item) return null;
    const detail = pickFields(item, DETAIL_FIELDS);
    const body = JSON.stringify(detail);
    const etag = await computeEtag(body);
    cached = { body, etag };
    itemPayloadCache.set(id, cached);
  }
  return cached;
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

export async function handleApiRequest(request) {
  const url = new URL(request.url);
  const { pathname } = url;

  if (request.method !== "GET" && request.method !== "HEAD") {
    return buildErrorResponse(405, "Method not allowed", { Allow: "GET, HEAD" });
  }

  if (pathname === "/api/mafatih/index") {
    const payload = await getSlimIndexPayload();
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
    const payload = await getItemDetailPayload(id);
    if (!payload) {
      return buildErrorResponse(404, "Item not found");
    }
    return buildJsonResponse(request, payload);
  }

  return buildErrorResponse(404, "Not found");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/push/")) {
      return handlePushRequest(request, env);
    }
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request);
    }
    if (env && env.ASSETS && typeof env.ASSETS.fetch === "function") {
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
