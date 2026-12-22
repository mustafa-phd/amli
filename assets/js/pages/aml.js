// Page entry module: Standalone Deed Reader (aml.html).
import { $, state, coreHooks, ic, normalizeUiDigits, DETAIL_CHUNK_STEP } from "../state.js";
import { bootPage, getRequestedDeedIdFromUrl, resolveDeedByIdForUrl } from "../core-app.js";
import * as ReaderMod from "../reader.js";

const { openItemReader } = ReaderMod;
const refreshActiveReaderOnVisible = (...args) => (
  typeof ReaderMod.refreshActiveReaderOnVisible === "function"
    ? ReaderMod.refreshActiveReaderOnVisible(...args)
    : undefined
);
const resetTransientReaderUiOnLeave = (...args) => (
  typeof ReaderMod.resetTransientReaderUiOnLeave === "function"
    ? ReaderMod.resetTransientReaderUiOnLeave(...args)
    : undefined
);

function setPageTitle(title) {
  if (typeof document !== "undefined") document.title = title;
}

function setDeedDocumentTitle(item) {
  if (item?.title) setPageTitle(`${normalizeUiDigits(item.title)} — مفاتيح الجنان`);
}

function renderMissingDeedState(notFound = false) {
  const titleEl = $("#readerTitle");
  const bodyEl = $("#readerBody");
  if (titleEl) {
    titleEl.textContent = notFound ? "العمل غير موجود" : "اختر عملاً للقراءة";
  }
  setPageTitle(notFound ? "مفاتيح الجنان — العمل غير موجود" : "مفاتيح الجنان — قراءة العمل");
  for (const id of ["#readerSaveBtn", "#readerShareBtn", "#readerGuideBtn", "#readerAutoScrollBtn"]) {
    const btn = $(id);
    if (btn) btn.hidden = true;
  }
  if (bodyEl) {
    bodyEl.innerHTML = `
      <div class="dlg-state" role="status" aria-live="polite">
        ${ic("menu_book", "s20")}
        <p class="dlg-state-text">${notFound ? "تعذر العثور على هذا العمل في فهرس مفاتيح الجنان." : "لم يُحدَّد رقم عمل لعرضه في هذه الصفحة."}</p>
        <div class="aml-empty-actions">
          <a class="btn tonal sl" href="/calendar">تصفح جميع الأعمال</a>
          <a class="btn outlined sl" href="/">العودة إلى أوقات</a>
        </div>
      </div>
    `;
  }
}

const combinedChunkCache = new Map();

async function fetchCombinedChunk(bucket) {
  if (combinedChunkCache.has(bucket)) return combinedChunkCache.get(bucket);
  let prefetched = null;
  if (typeof window !== "undefined" && window.__amlChunkPrefetch) {
    const slot = window.__amlChunkPrefetch;
    window.__amlChunkPrefetch = null;
    if (Number(slot.bucket) === bucket && slot.promise) {
      prefetched = slot.promise;
    } else {
      try { slot.controller?.abort?.(); } catch {}
    }
  }
  try {
    const chunk = prefetched
      ? await prefetched
      : (typeof fetch === "function"
        ? await fetch(`./data/details/chunk_${bucket}.json`).then(r => (r?.ok ? r.json() : null))
        : null);
    if (chunk && typeof chunk === "object" && !Array.isArray(chunk)) {
      combinedChunkCache.set(bucket, chunk);
      return chunk;
    }
  } catch {}
  return null;
}

async function fetchCombinedDeedRecord(deedId) {
  const bucket = Math.floor(deedId / DETAIL_CHUNK_STEP);
  const chunk = await fetchCombinedChunk(bucket);
  const record = chunk && chunk[String(deedId)];
  if (record && typeof record === "object" && Number(record.id) === deedId) {
    return record;
  }
  return null;
}

function syncDeedUrlId(targetId, forceUpdate = false) {
  if (typeof window === "undefined" || !window.location || typeof URL !== "function" || typeof history?.replaceState !== "function") return;
  try {
    const url = new URL(window.location.href);
    const nextId = String(targetId);
    const hadLegacyDeed = url.searchParams.has("deed");
    const currentId = url.searchParams.get("id");
    if (forceUpdate ? (hadLegacyDeed || currentId !== nextId) : (hadLegacyDeed && !url.searchParams.has("id"))) {
      url.searchParams.delete("deed");
      url.searchParams.set("id", nextId);
      history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  } catch {}
}

async function resolveCanonicalDeed(initialItem, fetchNext = fetchCombinedDeedRecord) {
  let current = initialItem;
  if (!current || typeof current !== "object") return current;
  const visited = new Set();
  const startId = Number(current.id);
  if (Number.isInteger(startId) && startId > 0) visited.add(startId);
  while (current && typeof current === "object") {
    const canonicalId = Number(current.canonical_id);
    const currentId = Number(current.id);
    if (!Number.isInteger(canonicalId) || canonicalId <= 0 || canonicalId === currentId || visited.has(canonicalId)) {
      break;
    }
    visited.add(canonicalId);
    const nextBundle = await fetchNext(canonicalId);
    if (!nextBundle || typeof nextBundle !== "object") break;
    current = nextBundle;
  }
  return current;
}

async function loadRequestedDeed() {
  const deedId = getRequestedDeedIdFromUrl();
  if (deedId === null) {
    renderMissingDeedState(false);
    return;
  }
  syncDeedUrlId(deedId, false);
  const bundle = await fetchCombinedDeedRecord(deedId);
  if (bundle) {
    const resolvedBundle = await resolveCanonicalDeed(bundle, fetchCombinedDeedRecord);
    const resolvedId = Number(resolvedBundle?.id) || deedId;
    if (resolvedId !== deedId) {
      syncDeedUrlId(resolvedId, true);
    }
    if (state.dataById instanceof Map) {
      state.dataById.set(resolvedId, resolvedBundle);
    }
    coreHooks.itemDetailCache?.set(resolvedId, resolvedBundle);
    setDeedDocumentTitle(resolvedBundle);
    await openItemReader(resolvedBundle, { dateObj: state.hijri, fromUrl: true });
    return;
  }
  let prefetchedDetailController = null;
  let prefetchedDetailPromise = null;
  if (typeof coreHooks.fetchItemDetail === "function") {
    prefetchedDetailController = new AbortController();
    prefetchedDetailPromise = coreHooks.fetchItemDetail(deedId, prefetchedDetailController.signal);
    prefetchedDetailPromise.catch(() => {});
  }
  const item = await resolveDeedByIdForUrl(deedId);
  if (!item) {
    prefetchedDetailController?.abort();
    renderMissingDeedState(true);
    return;
  }
  const resolvedItem = await resolveCanonicalDeed(item, async nextId => (
    (await fetchCombinedDeedRecord(nextId)) || (await resolveDeedByIdForUrl(nextId))
  ));
  const resolvedId = Number(resolvedItem?.id) || deedId;
  if (resolvedId !== deedId) {
    prefetchedDetailController?.abort();
    prefetchedDetailController = null;
    prefetchedDetailPromise = null;
    syncDeedUrlId(resolvedId, true);
    if (state.dataById instanceof Map) {
      state.dataById.set(resolvedId, resolvedItem);
    }
    if (typeof resolvedItem?.arabic_text === "string") {
      coreHooks.itemDetailCache?.set(resolvedId, resolvedItem);
    }
  }
  setDeedDocumentTitle(resolvedItem);
  await openItemReader(resolvedItem, {
    dateObj: state.hijri,
    fromUrl: true,
    prefetchedDetailPromise,
    prefetchedDetailController,
    prefetchedItemId: resolvedId
  });
}

bootPage({
  pageId: "aml",
  catalogNeeds: { index: false, schedule: false, buckets: false, sources: true, timing: true },
  onRender() {
    loadRequestedDeed().catch(() => {
      renderMissingDeedState(true);
    });
  },
  onPageHide() {
    resetTransientReaderUiOnLeave();
  },
  onVisible({ persisted } = {}) {
    if (persisted) {
      resetTransientReaderUiOnLeave();
    }
    refreshActiveReaderOnVisible({ dateObj: state.hijri });
  }
});
