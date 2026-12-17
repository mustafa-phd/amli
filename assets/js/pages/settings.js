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
  showModal,
  closeModal,
  resetSharedModalState,
  getRequiredDetailBuckets,
  getCachedDetailBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  loadCatalogInBackground,
  loadCatalogManifest
} from "../core-app.js";
import { syncNotifBtn } from "../notif-ui.js";
import {
  syncTypographyControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel,
  stepReaderFontSize
} from "../collections-prefs.js";

function bindEl(selector, prop, handler) {
  const el = $(selector);
  if (el) el[prop] = handler;
  return el;
}

function notifySettingsStatus(msg) {
  toast(msg);
  announceStatus(msg);
}

function isOfflineNow() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

bindEl("#settingsThemeToggle", "onchange", e => {
  const next = e.target.checked ? "dark" : "light";
  applyTheme(next);
  announceStatus(next === "dark" ? "تم تفعيل المظهر الداكن" : "تم تفعيل المظهر الفاتح");
});
bindEl("#settingsContrastToggle", "onchange", e => {
  const next = e.target.checked ? "high" : "normal";
  applyContrast(next, true);
  announceStatus(next === "high" ? "تم تفعيل وضع التباين العالي" : "تم إيقاف وضع التباين العالي");
});
const settingsOpenLocationBtnEl = bindEl("#settingsOpenLocationBtn", "onclick", () => openLocationModal(settingsOpenLocationBtnEl));
const settingsOpenCalcBtnEl = bindEl("#settingsOpenCalcBtn", "onclick", e => {
  e.stopPropagation();
  openCalcSettingsModal(settingsOpenCalcBtnEl);
});
const settingsCalcMethodRowEl = bindEl("#settingsCalcMethodRow", "onclick", e => {
  if (e.target && e.target.closest && e.target.closest("#settingsOpenCalcBtn")) return;
  openCalcSettingsModal(settingsOpenCalcBtnEl || settingsCalcMethodRowEl);
});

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

bindEl("#settingsFontDecBtn", "onclick", () => stepReaderFontSize(-READER_FONT_STEP));
bindEl("#settingsFontIncBtn", "onclick", () => stepReaderFontSize(READER_FONT_STEP));
bindEl("#settingsFontRange", "oninput", e => {
  applyReaderFontSize(Number(e.target.value), true);
});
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
bindEl("#settingsSepiaToggle", "onchange", e => {
  const on = applyReaderSepia(e.target.checked, true);
  announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
});
bindEl("#settingsTashkeelToggle", "onchange", e => {
  const on = applyReaderTashkeel(e.target.checked, true);
  announceStatus(on ? "تم تفعيل عرض التشكيل والحركات" : "تم إخفاء التشكيل والحركات");
});
function syncSettingsTasbihControls() {
  const hapticEl = $("#settingsTasbihHapticToggle");
  const soundEl = $("#settingsTasbihSoundToggle");
  const fullTapEl = $("#settingsTasbihFullTapToggle");
  if (hapticEl) hapticEl.checked = state.tasbih?.haptic !== false;
  if (soundEl) soundEl.checked = state.tasbih?.sound === true;
  if (fullTapEl) fullTapEl.checked = state.tasbih?.fullAreaTap === true;
}
bindEl("#settingsTasbihHapticToggle", "onchange", e => {
  const on = setTasbihHaptic(e.target.checked);
  announceStatus(on ? "تم تفعيل الاهتزاز عند التسبيح" : "تم إيقاف الاهتزاز عند التسبيح");
});
bindEl("#settingsTasbihSoundToggle", "onchange", e => {
  const on = setTasbihSound(e.target.checked);
  announceStatus(on ? "تم تفعيل صوت التسبيح" : "تم إيقاف صوت التسبيح");
});
bindEl("#settingsTasbihFullTapToggle", "onchange", e => {
  setTasbihFullAreaTap(e.target.checked);
});
function readNormalizedQadaLedger() {
  const raw = readLocalStorageJson(QADA_LEDGER_KEY, null);
  return normalizeQadaLedger(raw ?? state.qadaLedger);
}
function syncSettingsQadaControls() {
  state.qadaLedger = readNormalizedQadaLedger();
  const accrualEl = $("#qadaAutoAccrualToggle");
  if (accrualEl) {
    accrualEl.checked = Boolean(state.qadaLedger.autoAccrualEnabled);
  }
}
bindEl("#qadaAutoAccrualToggle", "onchange", e => {
  const ledger = readNormalizedQadaLedger();
  ledger.autoAccrualEnabled = Boolean(e.target.checked);
  state.qadaLedger = ledger;
  try {
    localStorage.setItem(QADA_LEDGER_KEY, JSON.stringify(ledger));
  } catch {}
  notifyBackupDataChanged();
  notifySettingsStatus(
    ledger.autoAccrualEnabled
      ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت"
      : "تم إيقاف الترحيل التلقائي للفوائت"
  );
});
bindEl("#settingsResetDisplayBtn", "onclick", () => {
  applyTheme("light");
  applyContrast("normal", true);
  applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true }, true);
  notifySettingsStatus("تمت إعادة ضبط إعدادات المظهر والخط");
});
const settingsOpenBackupBtnEl = bindEl("#settingsOpenBackupBtn", "onclick", () => openBackupModal(settingsOpenBackupBtnEl, { initialTab: "export" }));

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

const SETTINGS_RETURN_SECTIONS = Object.freeze({
  times: Object.freeze({ key: "times", href: "index.html", label: "أوقات" }),
  calendar: Object.freeze({ key: "calendar", href: "calendar.html", label: "بحث" }),
  library: Object.freeze({ key: "library", href: "library.html", label: "محفوظاتي" }),
  tracker: Object.freeze({ key: "tracker", href: "tracker.html", label: "عملي" })
});
const SETTINGS_RETURN_STORAGE_KEY = "mafatih_settings_return_from";

function normalizeSettingsReturnKey(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase();
  return Object.hasOwn(SETTINGS_RETURN_SECTIONS, key) ? key : null;
}

function resolveSectionKeyFromPathname(pathname) {
  if (typeof pathname !== "string") return null;
  const trimmed = pathname.replace(/\/+$/, "");
  if (trimmed === "" || trimmed === "/index" || trimmed === "/index.html") return "times";
  const lastSegment = trimmed.slice(trimmed.lastIndexOf("/") + 1).replace(/\.html$/i, "").toLowerCase();
  if (lastSegment === "index") return "times";
  return normalizeSettingsReturnKey(lastSegment);
}

function resolveSettingsReturnTarget() {
  if (typeof window !== "undefined" && window.location) {
    try {
      const fromParam = new URLSearchParams(window.location.search || "").get("from");
      const fromKey = normalizeSettingsReturnKey(fromParam);
      if (fromKey) return SETTINGS_RETURN_SECTIONS[fromKey];
    } catch {}
    try {
      if (typeof document !== "undefined" && document.referrer) {
        const refUrl = new URL(document.referrer);
        if (refUrl.origin === window.location.origin) {
          const refKey = resolveSectionKeyFromPathname(refUrl.pathname);
          if (refKey) return SETTINGS_RETURN_SECTIONS[refKey];
        }
      }
    } catch {}
  }
  try {
    if (typeof sessionStorage !== "undefined") {
      const storedKey = normalizeSettingsReturnKey(sessionStorage.getItem(SETTINGS_RETURN_STORAGE_KEY));
      if (storedKey) return SETTINGS_RETURN_SECTIONS[storedKey];
    }
  } catch {}
  return SETTINGS_RETURN_SECTIONS.times;
}

function syncSettingsReturnLinks() {
  if (typeof document === "undefined") return null;
  const target = resolveSettingsReturnTarget();
  const returnLabel = `العودة إلى ${target.label}`;
  const headerBtn = $("#settingsBtn");
  if (headerBtn) {
    headerBtn.setAttribute("href", target.href);
    headerBtn.setAttribute("title", returnLabel);
    headerBtn.setAttribute("aria-label", returnLabel);
  }
  const pageReturnBtn = $("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]");
  if (pageReturnBtn) {
    pageReturnBtn.setAttribute("href", target.href);
    pageReturnBtn.textContent = returnLabel;
    pageReturnBtn.setAttribute("title", returnLabel);
    pageReturnBtn.setAttribute("aria-label", returnLabel);
  }
  return target;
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
    progBar.style.transform = `scaleX(${Math.max(0, Math.min(1, pct / 100))})`;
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
    } else if ((pack.error || pack.cancelled || cachedCount < total) && cachedCount > 0) {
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
    } else {
      const totalText = formatArCount(total, { one: "حزمة واحدة", two: "حزمتين", few: "حزم", many: "حزمة", other: "حزمة" });
      if (pack.downloading) {
        statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${totalText} (~1.3 م.ب)...`;
      } else if (pack.cancelled) {
        statusEl.textContent = `تم إيقاف التحميل مؤقتاً عند ${cachedCount} من ${totalText}. يمكنك الاستئناف في أي وقت.`;
      } else if (pack.error) {
        statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${totalText}. أعد المحاولة للاستئناف عند توفر الاتصال.`;
      } else {
        statusEl.textContent = `تم حفظ ${cachedCount} من ${totalText} (~1.3 م.ب) لقراءة جميع الأعمال دون إنترنت.`;
      }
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

bindEl("#offlinePackDownloadBtn", "onclick", async () => {
  if (state.offlinePack.downloading) return;
  if (isOfflineNow()) {
    state.offlinePack.error = true;
    renderOfflineLibraryCard();
    toast("تعذر التحميل: لا يوجد اتصال بالإنترنت");
    return;
  }
  state.offlinePack.downloading = true;
  state.offlinePack.error = false;
  state.offlinePack.cancelled = false;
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
});
bindEl("#offlinePackCancelBtn", "onclick", () => {
  if (!state.offlinePack.downloading) return;
  state.offlinePack.cancelled = true;
  state.offlinePack.error = false;
  if (state.offlinePack.abortController) {
    try { state.offlinePack.abortController.abort(); } catch {}
  }
  notifySettingsStatus("تم إيقاف تحميل المكتبة مؤقتاً");
});
bindEl("#offlinePackReverifyBtn", "onclick", async () => {
  if (state.offlinePack.downloading) return;
  state.offlinePack.cancelled = false;
  state.offlinePack.error = false;
  await refreshOfflinePackStatus({ fetchManifest: true });
  toast("تم التحقق من حزم القراءة دون إنترنت");
  announceStatus("تم التحقق من حالة حزم القراءة دون إنترنت");
});
function openOfflinePackClearModal(triggerEl = null) {
  resetSharedModalState();
  const dlgTitle = $("#dlgTitle");
  const dlgBody = $("#dlgBody");
  if (!dlgTitle || !dlgBody) return;
  const msg = isOfflineNow()
    ? "تنبيه: أنت غير متصل بالإنترنت حالياً! سيؤدي مسح الذاكرة المؤقتة إلى تعذر قراءة النصوص حتى عودة الاتصال. هل تريد المتابعة؟"
    : "سيؤدي هذا إلى مسح حزم النصوص المحفوظة للقراءة دون إنترنت من جهازك، ويمكنك إعادة تحميلها لاحقاً. هل تريد المتابعة؟";
  dlgTitle.textContent = "تأكيد مسح المكتبة المحفوظة";
  dlgBody.innerHTML = `
    <div class="tasbih-submodal-body">
      <p class="tasbih-reset-confirm-text" id="offlinePackClearConfirmText"></p>
      <div class="tasbih-submodal-actions">
        <button type="button" class="btn outlined sl" id="offlinePackClearCancelBtn">إلغاء</button>
        <button type="button" class="btn btn-danger sl" id="offlinePackClearConfirmBtn">تأكيد المسح</button>
      </div>
    </div>
  `;
  const txtEl = $("#offlinePackClearConfirmText");
  if (txtEl) txtEl.textContent = msg;
  const cancelBtn = $("#offlinePackClearCancelBtn");
  const confirmBtn = $("#offlinePackClearConfirmBtn");
  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (confirmBtn) {
    confirmBtn.onclick = async () => {
      state.offlinePack.cancelled = false;
      state.offlinePack.error = false;
      await clearOfflineLibraryPack();
      renderOfflineLibraryCard();
      closeModal({
        fallbackFocusTarget: () => $("#offlinePackDownloadBtn") || $("#offlineLibraryCard")
      });
      toast("تم مسح الذاكرة المؤقتة للمكتبة");
      announceStatus("تم مسح الذاكرة المؤقتة لحزم القراءة دون إنترنت");
    };
  }
  showModal(triggerEl);
  if (cancelBtn && typeof cancelBtn.focus === "function") cancelBtn.focus();
}
const offlinePackClearBtnEl = bindEl("#offlinePackClearBtn", "onclick", () => openOfflinePackClearModal(offlinePackClearBtnEl));
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => {
    if (state.dataLoaded && !state.offlinePack.downloading) {
      renderOfflineLibraryCard();
    }
  });
  window.addEventListener("hashchange", handleSettingsAlertsHash);
}

Object.assign(coreHooks, {
  syncSettingsReturnLinks,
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
    syncTypographyControlsUI();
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
