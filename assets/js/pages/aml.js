// Page entry module: Standalone Deed Reader (aml.html).
import { $, state, coreHooks, ic, normalizeUiDigits } from "../state.js";
import { bootPage, getRequestedDeedIdFromUrl, resolveDeedByIdForUrl } from "../core-app.js";
import "../deed-modal.js";
import "../collections-prefs.js";
import { openItemReader } from "../reader.js";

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
    const active = state.activeReader;
    if (active && active.item) {
      openItemReader(active.item, { dateObj: state.hijri, fromUrl: true }).catch(() => {});
    }
  }
});
