// Page entry module: Standalone Deed Reader (aml.html).
import { $, state, coreHooks, ic, normalizeUiDigits } from "../state.js";
import { bootPage, getRequestedDeedIdFromUrl } from "../core-app.js";
import { resolveDeedByIdForUrl } from "../catalog-store.js";
import "../deed-modal.js";
import "../collections-prefs.js";
import * as ReaderMod from "../reader.js";
import { openItemReader } from "../reader.js";

const refreshActiveReaderOnVisible = (...args) => (
  typeof ReaderMod.refreshActiveReaderOnVisible === "function"
    ? ReaderMod.refreshActiveReaderOnVisible(...args)
    : undefined
);

function renderMissingDeedState(notFound = false) {
  const titleEl = $("#readerTitle");
  const bodyEl = $("#readerBody");
  if (titleEl) {
    titleEl.textContent = notFound ? "العمل غير موجود" : "اختر عملاً للقراءة";
  }
  if (typeof document !== "undefined") {
    document.title = notFound ? "مفاتيح الجنان — العمل غير موجود" : "مفاتيح الجنان — قراءة العمل";
  }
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
          <a class="btn tonal sl" href="calendar.html">تصفح جميع الأعمال</a>
          <a class="btn outlined sl" href="index.html">العودة إلى أوقات</a>
        </div>
      </div>
    `;
  }
}

async function fetchPerDeedBundle(deedId) {
  let prefetched = null;
  if (typeof window !== "undefined" && window.__amlDeedPrefetch) {
    const slot = window.__amlDeedPrefetch;
    window.__amlDeedPrefetch = null;
    if (slot && Number(slot.id) === deedId && slot.promise) {
      prefetched = slot.promise;
    } else if (slot && slot.controller && typeof slot.controller.abort === "function") {
      try { slot.controller.abort(); } catch {}
    }
  }
  try {
    const bundle = prefetched
      ? await prefetched
      : (typeof fetch === "function"
        ? await fetch(`./data/deeds/${deedId}.json`).then(r => (r && r.ok ? r.json() : null))
        : null);
    if (bundle && typeof bundle === "object" && Number(bundle.id) === deedId) {
      return bundle;
    }
  } catch {}
  return null;
}

async function loadRequestedDeed() {
  const deedId = getRequestedDeedIdFromUrl();
  if (deedId === null) {
    renderMissingDeedState(false);
    return;
  }
  if (typeof window !== "undefined" && window.location && typeof URL === "function" && typeof history !== "undefined" && typeof history.replaceState === "function") {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("deed") && !url.searchParams.has("id")) {
        url.searchParams.delete("deed");
        url.searchParams.set("id", String(deedId));
        history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
  }
  const bundle = await fetchPerDeedBundle(deedId);
  if (bundle) {
    if (state.dataById instanceof Map) {
      state.dataById.set(deedId, bundle);
    }
    coreHooks.itemDetailCache?.set(deedId, bundle);
    if (typeof document !== "undefined" && bundle.title) {
      document.title = `${normalizeUiDigits(bundle.title)} — مفاتيح الجنان`;
    }
    await openItemReader(bundle, {
      dateObj: state.hijri,
      fromUrl: true
    });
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
    if (prefetchedDetailController) prefetchedDetailController.abort();
    renderMissingDeedState(true);
    return;
  }
  if (typeof document !== "undefined" && item.title) {
    document.title = `${normalizeUiDigits(item.title)} — مفاتيح الجنان`;
  }
  await openItemReader(item, {
    dateObj: state.hijri,
    fromUrl: true,
    prefetchedDetailPromise,
    prefetchedDetailController,
    prefetchedItemId: deedId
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
  onVisible() {
    refreshActiveReaderOnVisible({ dateObj: state.hijri });
  }
});
