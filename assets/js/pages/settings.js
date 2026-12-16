// Page entry module: Display, Typography, Offline Library Pack & Data Settings (settings.html).
import {
  $,
  $$,
  coreHooks,
  READER_FONT_DEFAULT,
  READER_FONT_STEP,
  READER_LINE_HEIGHT_DEFAULT,
  QADA_LEDGER_KEY,
  normalizeQadaLedger,
  readLocalStorageJson,
  notifyBackupDataChanged,
  state,
  announceStatus,
  formatArCount,
  setTasbihHaptic,
  setTasbihSound,
  setTasbihFullAreaTap,
  prefersReducedMotion
} from "../state.js";
import {
  bootPage,
  toast,
  applyTheme,
  applyContrast,
  applyReaderPrefs,
  openBackupModal,
  openLocationModal,
  openCalcSettingsModal,
  syncSettingsCalcSummary,
  syncSettingsReturnLinks,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  loadCatalogInBackground,
  loadCatalogManifest
} from "../core-app.js";
import { syncNotifBtn } from "../notif-ui.js";
import {
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel,
  stepReaderFontSize
} from "../collections-prefs.js";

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

const cardHighlightTimers = new Map();
function focusSettingsCard(selector, hash, statusMessage, { updateHash = false } = {}) {
  const card = $(selector);
  if (!card) return;
  if (updateHash && typeof window !== "undefined" && window.location && window.location.hash !== hash) {
    try {
      window.history.replaceState(null, "", hash);
    } catch {}
  }
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  }
  card.classList.remove("is-highlighted");
  const prevTimer = cardHighlightTimers.get(selector);
  if (prevTimer) clearTimeout(prevTimer);
  void card.offsetWidth;
  card.classList.add("is-highlighted");
  if (typeof card.focus === "function") {
    try { card.focus({ preventScroll: true }); } catch {}
  }
  announceStatus(statusMessage);
  cardHighlightTimers.set(selector, setTimeout(() => {
    card.classList.remove("is-highlighted");
    cardHighlightTimers.delete(selector);
  }, 2200));
}

function focusSettingsAlertsCard(opts = {}) {
  focusSettingsCard("#settingsAlertsCard", "#settingsAlertsCard", "تم الانتقال إلى إعدادات تنبيهات الصلاة والأذان", opts);
}

function focusOfflineLibraryCard(opts = {}) {
  focusSettingsCard("#offlineLibraryCard", "#offlineLibraryCard", "تم الانتقال إلى بطاقة القراءة دون إنترنت", opts);
}

function handleSettingsAlertsHash() {
  if (typeof window === "undefined" || !window.location) return;
  const hash = window.location.hash;
  if (hash === "#settingsAlertsCard" || hash === "#prayerAlerts") {
    focusSettingsAlertsCard();
  } else if (hash === "#offlineLibraryCard") {
    focusOfflineLibraryCard();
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
if ($("#settingsTashkeelToggle")) {
  $("#settingsTashkeelToggle").onchange = e => {
    const on = applyReaderTashkeel(e.target.checked, true);
    announceStatus(on ? "تم تفعيل عرض التشكيل والحركات" : "تم إخفاء التشكيل والحركات");
  };
}
function syncSettingsTasbihControls() {
  const hapticEl = $("#settingsTasbihHapticToggle");
  const soundEl = $("#settingsTasbihSoundToggle");
  const fullTapEl = $("#settingsTasbihFullTapToggle");
  if (hapticEl) hapticEl.checked = state.tasbih?.haptic !== false;
  if (soundEl) soundEl.checked = state.tasbih?.sound === true;
  if (fullTapEl) fullTapEl.checked = state.tasbih?.fullAreaTap === true;
}
if ($("#settingsTasbihHapticToggle")) {
  $("#settingsTasbihHapticToggle").onchange = e => {
    const on = setTasbihHaptic(e.target.checked);
    announceStatus(on ? "تم تفعيل الاهتزاز عند التسبيح" : "تم إيقاف الاهتزاز عند التسبيح");
  };
}
if ($("#settingsTasbihSoundToggle")) {
  $("#settingsTasbihSoundToggle").onchange = e => {
    const on = setTasbihSound(e.target.checked);
    announceStatus(on ? "تم تفعيل صوت التسبيح" : "تم إيقاف صوت التسبيح");
  };
}
if ($("#settingsTasbihFullTapToggle")) {
  $("#settingsTasbihFullTapToggle").onchange = e => {
    setTasbihFullAreaTap(e.target.checked);
  };
}
function syncSettingsQadaControls() {
  const raw = readLocalStorageJson(QADA_LEDGER_KEY, null);
  state.qadaLedger = normalizeQadaLedger(raw ?? state.qadaLedger);
  const accrualEl = $("#qadaAutoAccrualToggle");
  if (accrualEl) {
    accrualEl.checked = Boolean(state.qadaLedger.autoAccrualEnabled);
  }
}
if ($("#qadaAutoAccrualToggle")) {
  $("#qadaAutoAccrualToggle").onchange = e => {
    const raw = readLocalStorageJson(QADA_LEDGER_KEY, null);
    const ledger = normalizeQadaLedger(raw ?? state.qadaLedger);
    ledger.autoAccrualEnabled = Boolean(e.target.checked);
    state.qadaLedger = ledger;
    try {
      localStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(ledger));
    } catch {}
    notifyBackupDataChanged();
    const msg = ledger.autoAccrualEnabled
      ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت"
      : "تم إيقاف الترحيل التلقائي للفوائت";
    toast(msg);
    announceStatus(msg);
  };
}
if ($("#settingsResetDisplayBtn")) {
  $("#settingsResetDisplayBtn").onclick = () => {
    applyTheme("light");
    applyContrast("normal", true);
    applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true }, true);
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
  const cancelBtn = $("#offlinePackCancelBtn");
  const reverifyBtn = $("#offlinePackReverifyBtn");
  const clearBtn = $("#offlinePackClearBtn");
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
  if (cancelBtn) {
    cancelBtn.hidden = !pack.downloading;
  }
  if (reverifyBtn) {
    reverifyBtn.hidden = Boolean(pack.downloading) || !pack.probed || cachedCount === 0;
  }
  if (clearBtn) {
    clearBtn.hidden = Boolean(pack.downloading) || cachedCount === 0;
  }
  if (btnLabel) {
    if (pack.downloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if ((pack.error || pack.cancelled) && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else if (cachedCount > 0 && cachedCount < total) {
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
    } else if (pack.cancelled) {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `تم إيقاف التحميل مؤقتاً عند ${cachedCount} من ${totalText}. يمكنك الاستئناف في أي وقت.`;
    } else if (pack.error) {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${totalText}. أعد المحاولة للاستئناف عند توفر الاتصال.`;
    } else {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      statusEl.textContent = `تم حفظ ${cachedCount} من ${totalText} (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
    }
  }
}

async function refreshOfflinePackStatus({ fetchManifest = false } = {}) {
  if (fetchManifest && !state.dataLoaded && !state.catalogManifest) {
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
    state.offlinePack.cancelled = false;
    const confirmBox = $("#offlinePackClearConfirmBox");
    if (confirmBox) confirmBox.hidden = true;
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
        state.offlinePack.cancelled = false;
        renderOfflineLibraryCard();
        toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
        announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
      } else if (res.aborted) {
        state.offlinePack.error = false;
        state.offlinePack.cancelled = true;
        renderOfflineLibraryCard();
      } else {
        state.offlinePack.error = res.failed.length > 0;
        state.offlinePack.cancelled = false;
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
if ($("#offlinePackCancelBtn")) {
  $("#offlinePackCancelBtn").onclick = () => {
    if (!state.offlinePack.downloading) return;
    state.offlinePack.cancelled = true;
    state.offlinePack.error = false;
    if (state.offlinePack.abortController) {
      try { state.offlinePack.abortController.abort(); } catch {}
    }
    toast("تم إيقاف تحميل المكتبة مؤقتاً");
    announceStatus("تم إيقاف تحميل المكتبة مؤقتاً");
  };
}
if ($("#offlinePackReverifyBtn")) {
  $("#offlinePackReverifyBtn").onclick = async () => {
    if (state.offlinePack.downloading) return;
    state.offlinePack.cancelled = false;
    state.offlinePack.error = false;
    await refreshOfflinePackStatus({ fetchManifest: true });
    toast("تم التحقق من حزم القراءة دون إنترنت");
    announceStatus("تم التحقق من حالة حزم القراءة دون إنترنت");
  };
}
if ($("#offlinePackClearBtn")) {
  $("#offlinePackClearBtn").onclick = () => {
    const box = $("#offlinePackClearConfirmBox");
    const txt = $("#offlinePackClearConfirmText");
    if (!box) return;
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (txt) {
      txt.textContent = isOffline
        ? "تنبيه: أنت غير متصل بالإنترنت حالياً! سيؤدي مسح الذاكرة المؤقتة إلى تعذر قراءة النصوص حتى عودة الاتصال. هل تريد المتابعة؟"
        : "سيؤدي هذا إلى مسح حزم النصوص المحفوظة للقراءة دون إنترنت من جهازك، ويمكنك إعادة تحميلها لاحقاً. هل تريد المتابعة؟";
    }
    box.hidden = false;
    const cancelBtn = $("#offlinePackClearCancelBtn");
    if (cancelBtn) cancelBtn.focus();
  };
}
if ($("#offlinePackClearCancelBtn")) {
  $("#offlinePackClearCancelBtn").onclick = () => {
    const box = $("#offlinePackClearConfirmBox");
    if (box) box.hidden = true;
    const clearBtn = $("#offlinePackClearBtn");
    if (clearBtn && !clearBtn.hidden) clearBtn.focus();
  };
}
if ($("#offlinePackClearConfirmBtn")) {
  $("#offlinePackClearConfirmBtn").onclick = async () => {
    const box = $("#offlinePackClearConfirmBox");
    if (box) box.hidden = true;
    state.offlinePack.cancelled = false;
    state.offlinePack.error = false;
    await clearOfflineLibraryPack();
    renderOfflineLibraryCard();
    toast("تم مسح الذاكرة المؤقتة للمكتبة");
    announceStatus("تم مسح الذاكرة المؤقتة لحزم القراءة دون إنترنت");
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
  focusSettingsAlertsCard,
  syncSettingsTasbihControls,
  syncSettingsQadaControls
});

bootPage({
  pageId: "settings",
  catalogNeeds: { index: false, schedule: false, buckets: false },
  onRender() {
    syncSettingsReturnLinks();
    syncSettingsCalcSummary();
    syncSettingsTasbihControls();
    syncSettingsQadaControls();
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
