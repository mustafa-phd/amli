// Page entry module: Display, Typography, Offline Library Pack & Data Settings (settings.html).
import {
  $,
  $$,
  coreHooks,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHT_DEFAULT,
  state,
  announceStatus,
  formatArCount
} from "../state.js";
import {
  bootPage,
  toast,
  applyTheme,
  applyContrast,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderPrefs,
  stepReaderFontSize,
  openBackupModal,
  openLocationModal,
  openCalcSettingsModal,
  syncSettingsCalcSummary,
  syncNotifBtn,
  syncSettingsReturnLinks,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  loadCatalogInBackground,
  loadCatalogManifest
} from "../core-app.js";

if ($("#settingsThemeToggle")) {
  $("#settingsThemeToggle").onchange = e => {
    const next = e.target.checked ? "dark" : "light";
    applyTheme(next);
    announceStatus(next === "dark" ? "تم تفعيل المظهر الداكن" : "تم تفعيل المظهر الفاتح");
  };
}
if ($("#settingsContrastToggle")) {
  $("#settingsContrastToggle").onchange = e => {
    const next = e.target.checked ? "high" : "normal";
    applyContrast(next, true);
    announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
  };
}
const settingsOpenLocationBtnEl = $("#settingsOpenLocationBtn");
if (settingsOpenLocationBtnEl) {
  settingsOpenLocationBtnEl.onclick = () => openLocationModal(settingsOpenLocationBtnEl);
}
const settingsOpenCalcBtnEl = $("#settingsOpenCalcBtn");
if (settingsOpenCalcBtnEl) {
  settingsOpenCalcBtnEl.onclick = e => {
    e.stopPropagation();
    openCalcSettingsModal(settingsOpenCalcBtnEl);
  };
}
const settingsCalcMethodRowEl = $("#settingsCalcMethodRow");
if (settingsCalcMethodRowEl) {
  settingsCalcMethodRowEl.onclick = e => {
    if (e.target && e.target.closest && e.target.closest("#settingsOpenCalcBtn")) return;
    openCalcSettingsModal(settingsOpenCalcBtnEl || settingsCalcMethodRowEl);
  };
}

let alertsHighlightTimer = null;
function focusSettingsAlertsCard({ updateHash = false } = {}) {
  const card = $("#settingsAlertsCard");
  if (!card) return;
  if (updateHash && typeof window !== "undefined" && window.location && window.location.hash !== "#settingsAlertsCard") {
    try {
      window.history.replaceState(null, "", "#settingsAlertsCard");
    } catch {}
  }
  const reducedMotion = typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }
  card.classList.remove("is-highlighted");
  if (alertsHighlightTimer) clearTimeout(alertsHighlightTimer);
  void card.offsetWidth;
  card.classList.add("is-highlighted");
  if (typeof card.focus === "function") {
    try { card.focus({ preventScroll: true }); } catch {}
  }
  announceStatus("تم الانتقال إلى إعدادات تنبيهات الصلاة والأذان");
  alertsHighlightTimer = setTimeout(() => {
    card.classList.remove("is-highlighted");
    alertsHighlightTimer = null;
  }, 2200);
}

function handleSettingsAlertsHash() {
  if (
    typeof window !== "undefined" &&
    window.location &&
    (window.location.hash === "#settingsAlertsCard" || window.location.hash === "#prayerAlerts")
  ) {
    focusSettingsAlertsCard();
  }
}

if ($("#settingsFontDecBtn")) $("#settingsFontDecBtn").onclick = () => stepReaderFontSize(-READER_FONT_STEP);
if ($("#settingsFontIncBtn")) $("#settingsFontIncBtn").onclick = () => stepReaderFontSize(READER_FONT_STEP);
if ($("#settingsFontRange")) {
  $("#settingsFontRange").oninput = e => {
    applyReaderFontSize(Number(e.target.value), true);
  };
}
$$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const size = applyReaderFontSize(Number(btn.dataset.fontSize), true);
    announceStatus(`حجم الخط ${size}`);
  };
});
$$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const lh = applyReaderLineHeight(Number(btn.dataset.lh), true);
    announceStatus(`تباعد الأسطر ${lh}`);
  };
});
if ($("#settingsSepiaToggle")) {
  $("#settingsSepiaToggle").onchange = e => {
    const on = applyReaderSepia(e.target.checked, true);
    announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
  };
}
if ($("#settingsResetDisplayBtn")) {
  $("#settingsResetDisplayBtn").onclick = () => {
    applyTheme("light");
    applyContrast("normal", true);
    applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false }, true);
    toast("تمت إعادة ضبط إعدادات المظهر والخط");
    announceStatus("تمت إعادة ضبط إعدادات المظهر والخط");
  };
}
if ($("#settingsOpenBackupBtn")) {
  $("#settingsOpenBackupBtn").onclick = () => openBackupModal($("#settingsOpenBackupBtn"), { initialTab: "export" });
}

const DEFAULT_DETAIL_BUCKET_COUNT = 15;

function getManifestDetailBuckets(manifest = state.catalogManifest) {
  if (!manifest || !manifest.files || typeof manifest.files !== "object") return [];
  const buckets = [];
  const re = /^details\/chunk_(\d+)\.json$/;
  for (const key of Object.keys(manifest.files)) {
    const m = re.exec(key);
    if (m) buckets.push(Number(m[1]));
  }
  return buckets.sort((a, b) => a - b);
}

function getKnownDetailBuckets() {
  const fromCatalog = getRequiredDetailBuckets();
  if (fromCatalog.length > 0) return fromCatalog;
  const fromManifest = getManifestDetailBuckets();
  if (fromManifest.length > 0) return fromManifest;
  const count = state.offlinePack && state.offlinePack.totalBuckets > 0
    ? state.offlinePack.totalBuckets
    : DEFAULT_DETAIL_BUCKET_COUNT;
  return Array.from({ length: count }, (_, i) => i);
}

function renderOfflineLibraryCard() {
  const card = $("#offlineLibraryCard");
  if (!card) return;
  const btn = $("#offlinePackDownloadBtn");
  const btnLabel = $("#offlinePackBtnLabel");
  const badge = $("#offlinePackReadyBadge");
  const statusEl = $("#offlinePackStatusText");
  const progWrap = $("#offlinePackProgressWrap");
  const progBar = $("#offlinePackProgressBar");

  const pack = state.offlinePack;
  const buckets = getKnownDetailBuckets();
  const total = buckets.length || pack.totalBuckets || DEFAULT_DETAIL_BUCKET_COUNT;
  const cachedCount = Math.min(total, pack.cachedBuckets ? pack.cachedBuckets.size : 0);
  const pct = total > 0 ? Math.round((cachedCount / total) * 100) : 0;
  const isReady = pack.probed && total > 0 && cachedCount >= total;

  if (progWrap) {
    progWrap.setAttribute("aria-valuemax", String(total));
    progWrap.setAttribute("aria-valuenow", String(cachedCount));
  }
  if (progBar) {
    progBar.style.width = `${pct}%`;
  }
  if (badge) {
    badge.hidden = !isReady;
  }
  if (btn) {
    btn.hidden = isReady;
    btn.disabled = Boolean(pack.downloading);
  }
  if (btnLabel) {
    if (pack.downloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if (pack.error && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else {
      btnLabel.textContent = "تحميل المكتبة (~1.3 م.ب)";
    }
  }
  if (statusEl) {
    if (!pack.probed && !state.dataLoaded) {
      statusEl.textContent = "جارٍ التحقق من الحزم المحفوظة محلياً...";
    } else if (isReady) {
      const totalItems = Array.isArray(state.data) && state.data.length > 0 ? state.data.length : 696;
      const itemsText = formatArCount(totalItems, { one: "عمل واحد", two: "عملان", few: "أعمال", many: "عملاً", other: "عمل" });
      statusEl.textContent = `تم حفظ جميع الحزم (${cachedCount} من ${total} • ${itemsText}) للقراءة دون إنترنت.`;
    } else if (pack.downloading) {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${totalText} (~1.3 م.ب)...`;
    } else if (pack.error) {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${totalText}. أعد المحاولة للاستئناف عند توفر الاتصال.`;
    } else {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `تم حفظ ${cachedCount} من ${totalText} (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
    }
  }
}

async function refreshOfflinePackStatus() {
  if (!state.dataLoaded && !state.catalogManifest && typeof loadCatalogManifest === "function") {
    const manifest = await loadCatalogManifest().catch(() => null);
    if (manifest) state.catalogManifest = manifest;
  }
  const buckets = getKnownDetailBuckets();
  const cachedSet = await getCachedDetailBuckets(buckets);
  state.offlinePack.totalBuckets = buckets.length;
  state.offlinePack.cachedBuckets = new Set(cachedSet);
  state.offlinePack.probed = true;
  renderOfflineLibraryCard();
}

if ($("#offlinePackDownloadBtn")) {
  $("#offlinePackDownloadBtn").onclick = async () => {
    if (state.offlinePack.downloading) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر التحميل: لا يوجد اتصال بالإنترنت");
      return;
    }
    state.offlinePack.downloading = true;
    state.offlinePack.error = false;
    const controller = new AbortController();
    state.offlinePack.abortController = controller;
    renderOfflineLibraryCard();
    try {
      if (!state.dataLoaded) {
        await loadCatalogInBackground({ index: true, schedule: false, buckets: false });
      }
      const res = await downloadOfflineLibraryPack({
        signal: controller.signal,
        onProgress: () => renderOfflineLibraryCard()
      });
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      if (res.complete) {
        state.offlinePack.error = false;
        renderOfflineLibraryCard();
        toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
        announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
      } else {
        state.offlinePack.error = res.failed.length > 0;
        renderOfflineLibraryCard();
        if (res.failed.length > 0) {
          toast("تعذر إكمال بعض الحزم. يمكنك الاستئناف لاحقاً");
        }
      }
    } catch {
      state.offlinePack.downloading = false;
      state.offlinePack.abortController = null;
      state.offlinePack.error = true;
      renderOfflineLibraryCard();
      toast("تعذر إكمال تحميل المكتبة دون إنترنت");
    }
  };
}
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => {
    if (state.dataLoaded && !state.offlinePack.downloading) {
      renderOfflineLibraryCard();
    }
  });
  window.addEventListener("hashchange", handleSettingsAlertsHash);
}

Object.assign(coreHooks, {
  renderOfflineLibraryCard,
  refreshOfflinePackStatus,
  focusSettingsAlertsCard
});

bootPage({
  pageId: "settings",
  catalogNeeds: { index: false, schedule: false, buckets: false },
  onRender() {
    syncSettingsReturnLinks();
    syncSettingsCalcSummary();
    syncNotifBtn();
    renderOfflineLibraryCard();
    if (!state.offlinePack.downloading) {
      refreshOfflinePackStatus();
    }
  },
  onAfterBoot() {
    handleSettingsAlertsHash();
  }
});
