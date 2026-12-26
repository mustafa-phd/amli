// Page entry module: Display, Typography, Offline Library Pack & Data Settings (settings.html).
import { $, coreHooks, READER_FONT_DEFAULT, READER_FONT_STEP, READER_LINE_HEIGHT_DEFAULT, QADA_LEDGER_KEY, readLocalStorageJson, writeLocalStorageJson, notifyBackupDataChanged, state, announceStatus, formatArCount, isolateLtr, cancelRaf, clearTimer, normalizeQadaLedger, getRequiredDetailBuckets } from "../state.js";
import { $$, isOfflineNow, prefersReducedMotion, relocateFocusBeforeStateChange } from "../ui-helpers.js";
import "../astro-engine.js";
import {
  loadTasbihState,
  setTasbihHaptic,
  setTasbihSound,
  setTasbihFullAreaTap
} from "../tasbih-state.js";
import {
  bootPage,
  toast,
  applyTheme,
  applyContrast,
  applyReaderPrefs,
  clampReaderFontSize,
  computeUiFontScale,
  normalizeReaderLineHeight,
  bindModalWarmup,
  openBackupModal,
  openLocationModal,
  openCalcSettingsModal,
  syncSettingsCalcSummary,
  closeModal,
  inspectCachedBuckets,
  downloadOfflineLibraryPack,
  clearOfflineLibraryPack,
  loadCatalogInBackground,
  loadCatalogManifest,
  SETTINGS_RETURN_STORAGE_KEY
} from "../core-app.js";
import { syncNotifBtn } from "../notif-ui.js";
import {
  syncTypographyControlsUI,
  syncFontSizeControlsUI,
  syncLineHeightControlsUI,
  applyReaderFontSize,
  applyReaderLineHeight,
  applyReaderSepia,
  applyReaderTashkeel
} from "../collections-prefs.js";

function bindEl(selector, prop, handler) {
  const el = $(selector);
  if (el) el[prop] = handler;
  return el;
}

function notifySettingsStatus(msg) {
  toast(msg);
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
  if (e.target?.closest?.("#settingsOpenCalcBtn")) return;
  openCalcSettingsModal(settingsOpenCalcBtnEl || settingsCalcMethodRowEl);
});
bindModalWarmup(settingsOpenLocationBtnEl, "location");
bindModalWarmup(settingsOpenCalcBtnEl, "calc");
bindModalWarmup(settingsCalcMethodRowEl, "calc");

const cardHighlightTimers = new Map();
function focusSettingsCard(selector, hash, statusMessage, { updateHash = false } = {}) {
  const card = $(selector);
  if (!card) return;
  if (updateHash && typeof window !== "undefined" && window.location?.hash !== hash) {
    try { window.history.replaceState(null, "", hash); } catch {}
  }
  card.scrollIntoView?.({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
  card.classList.remove("is-highlighted");
  clearTimer(cardHighlightTimers.get(selector));
  void card.offsetWidth;
  card.classList.add("is-highlighted");
  try { card.focus?.({ preventScroll: true }); } catch {}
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
    if (!state.offlinePack.downloading && !state.offlinePack.probed) {
      refreshOfflinePackStatus();
    }
  }
}

let typoPreviewRafId = null;
let typoPersistTimerId = null;
let pendingFontSize = null;
let pendingLineHeight = null;
const TYPO_PERSIST_DEBOUNCE_MS = 250;

function hasPendingTypography() {
  return pendingFontSize !== null || pendingLineHeight !== null;
}

function applyTypographyPreview() {
  const readerPreview = $(".settings-font-preview.arabic-box");
  if (pendingFontSize !== null) {
    if (readerPreview) {
      const readerPx = `${pendingFontSize}px`;
      if (readerPreview.style.getPropertyValue("--preview-reader-font-size") !== readerPx) {
        readerPreview.style.setProperty("--preview-reader-font-size", readerPx);
      }
    }
    const uiPreview = $(".settings-ui-preview");
    if (uiPreview) {
      const uiScale = String(computeUiFontScale(pendingFontSize));
      if (uiPreview.style.getPropertyValue("--preview-ui-font-scale") !== uiScale) {
        uiPreview.style.setProperty("--preview-ui-font-scale", uiScale);
      }
    }
  }
  if (pendingLineHeight !== null && readerPreview) {
    const lhStr = String(pendingLineHeight);
    if (readerPreview.style.getPropertyValue("--preview-reader-line-height") !== lhStr) {
      readerPreview.style.setProperty("--preview-reader-line-height", lhStr);
    }
  }
}

function clearTypographyPreview() {
  const readerPreview = $(".settings-font-preview.arabic-box");
  if (readerPreview) {
    readerPreview.style.removeProperty("--preview-reader-font-size");
    readerPreview.style.removeProperty("--preview-reader-line-height");
  }
  const uiPreview = $(".settings-ui-preview");
  if (uiPreview) {
    uiPreview.style.removeProperty("--preview-ui-font-scale");
  }
}

function clearPendingTypographyTimers() {
  typoPreviewRafId = cancelRaf(typoPreviewRafId);
  typoPersistTimerId = clearTimer(typoPersistTimerId);
}

function cancelPendingTypographyWork() {
  clearPendingTypographyTimers();
  pendingFontSize = null;
  pendingLineHeight = null;
  clearTypographyPreview();
}

function scheduleTypographyPreviewAndCommit() {
  if (typeof requestAnimationFrame === "function") {
    if (typoPreviewRafId === null) {
      typoPreviewRafId = requestAnimationFrame(() => {
        typoPreviewRafId = null;
        if (hasPendingTypography()) {
          applyTypographyPreview();
        }
      });
    }
  } else {
    applyTypographyPreview();
  }
  typoPersistTimerId = clearTimer(typoPersistTimerId);
  typoPersistTimerId = setTimeout(() => {
    typoPersistTimerId = null;
    if (hasPendingTypography()) flushTypographyCommit();
  }, TYPO_PERSIST_DEBOUNCE_MS);
}

function previewFontSize(size, { announce = false } = {}) {
  const clamped = clampReaderFontSize(size);
  if (pendingFontSize === clamped && !announce) return clamped;
  pendingFontSize = clamped;
  syncFontSizeControlsUI(clamped);
  if (announce) announceStatus(`حجم الخط ${clamped}`);
  scheduleTypographyPreviewAndCommit();
  return clamped;
}

function previewLineHeight(lh, { announce = false } = {}) {
  const normalized = normalizeReaderLineHeight(lh);
  if (pendingLineHeight === normalized && !announce) return normalized;
  pendingLineHeight = normalized;
  syncLineHeightControlsUI(normalized);
  if (announce) announceStatus(`تباعد الأسطر ${normalized}`);
  scheduleTypographyPreviewAndCommit();
  return normalized;
}

function flushTypographyCommit() {
  clearPendingTypographyTimers();
  const fontSize = pendingFontSize;
  const lineHeight = pendingLineHeight;
  pendingFontSize = null;
  pendingLineHeight = null;
  if (fontSize === null && lineHeight === null) {
    clearTypographyPreview();
    return;
  }
  const docStyle = typeof document !== "undefined" ? document.documentElement?.style : null;
  const needFontCommit = fontSize !== null && (
    state.readerFontSize !== fontSize ||
    (docStyle && docStyle.getPropertyValue("--ui-font-scale") !== String(computeUiFontScale(fontSize)))
  );
  const needLineHeightCommit = lineHeight !== null && (
    state.readerLineHeight !== lineHeight ||
    (docStyle && docStyle.getPropertyValue("--reader-line-height") !== String(lineHeight))
  );
  if (needFontCommit && needLineHeightCommit) {
    applyReaderPrefs({ fontSize, lineHeight }, true);
  } else if (needFontCommit) {
    applyReaderFontSize(fontSize, true, { lightUI: true });
  } else if (needLineHeightCommit) {
    applyReaderLineHeight(lineHeight, true, { lightUI: true });
  }
  clearTypographyPreview();
}

function stepSettingsFontSize(delta) {
  const current = pendingFontSize !== null ? pendingFontSize : Number(state.readerFontSize);
  const base = Number.isFinite(current) ? current : READER_FONT_DEFAULT;
  return previewFontSize(base + Number(delta), { announce: true });
}

bindEl("#settingsFontDecBtn", "onclick", () => stepSettingsFontSize(-READER_FONT_STEP));
bindEl("#settingsFontIncBtn", "onclick", () => stepSettingsFontSize(READER_FONT_STEP));
const settingsFontRangeEl = bindEl("#settingsFontRange", "oninput", e => {
  const nextSize = Number(e.target.value);
  if (!Number.isFinite(nextSize)) return;
  previewFontSize(nextSize);
});
if (settingsFontRangeEl) {
  const commitRangeValue = rawVal => {
    const nextSize = Number(rawVal);
    if (Number.isFinite(nextSize)) {
      const clamped = clampReaderFontSize(nextSize);
      if (clamped === state.readerFontSize && !hasPendingTypography()) return;
      pendingFontSize = clamped;
    }
    if (hasPendingTypography()) flushTypographyCommit();
  };
  settingsFontRangeEl.onchange = e => commitRangeValue(e.target.value);
  if (typeof settingsFontRangeEl.addEventListener === "function") {
    const commitDrag = () => {
      if (hasPendingTypography()) flushTypographyCommit();
    };
    settingsFontRangeEl.addEventListener("pointerup", commitDrag, { passive: true });
    settingsFontRangeEl.addEventListener("touchend", commitDrag, { passive: true });
  }
}
$$("#settingsFontPresets .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const nextSize = Number(btn.dataset.fontSize);
    if (!Number.isFinite(nextSize)) return;
    previewFontSize(nextSize, { announce: true });
  };
});
$$("#settingsLineHeightGroup .typo-seg-btn").forEach(btn => {
  btn.onclick = () => {
    const nextLh = Number(btn.dataset.lh);
    if (!Number.isFinite(nextLh)) return;
    previewLineHeight(nextLh, { announce: true });
  };
});
bindEl("#settingsSepiaToggle", "onchange", e => {
  if (hasPendingTypography()) flushTypographyCommit();
  const on = applyReaderSepia(e.target.checked, true);
  announceStatus(on ? "تم تفعيل خلفية القراءة الدافئة" : "تم إيقاف خلفية القراءة الدافئة");
});
bindEl("#settingsTashkeelToggle", "onchange", e => {
  if (hasPendingTypography()) flushTypographyCommit();
  const on = applyReaderTashkeel(e.target.checked, true);
  announceStatus(on ? "تم تفعيل عرض التشكيل والحركات" : "تم إخفاء التشكيل والحركات");
});
function syncSettingsTasbihControls() {
  loadTasbihState();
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
function readNormalizedQadaLedger({ fresh = false } = {}) {
  const raw = readLocalStorageJson(QADA_LEDGER_KEY, null, { fresh });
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
  const ledger = readNormalizedQadaLedger({ fresh: true });
  ledger.autoAccrualEnabled = Boolean(e.target.checked);
  state.qadaLedger = ledger;
  writeLocalStorageJson(QADA_LEDGER_KEY, ledger);
  notifyBackupDataChanged();
  notifySettingsStatus(
    ledger.autoAccrualEnabled
      ? "تم تفعيل الترحيل التلقائي الاختياري للفوائت"
      : "تم إيقاف الترحيل التلقائي للفوائت"
  );
});
bindEl("#settingsResetDisplayBtn", "onclick", () => {
  cancelPendingTypographyWork();
  applyTheme("light");
  applyContrast("normal", true);
  applyReaderPrefs({ fontSize: READER_FONT_DEFAULT, lineHeight: READER_LINE_HEIGHT_DEFAULT, sepia: false, showTashkeel: true }, true);
  notifySettingsStatus("تمت إعادة ضبط إعدادات المظهر والخط");
});
const settingsOpenBackupBtnEl = bindEl("#settingsOpenBackupBtn", "onclick", () => openBackupModal(settingsOpenBackupBtnEl, { initialTab: "export" }));

const DEFAULT_DETAIL_BUCKET_COUNT = 29;

function getManifestDetailBuckets(manifest = state.catalogManifest) {
  if (!manifest?.files || typeof manifest.files !== "object") return [];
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
  const count = state.offlinePack?.totalBuckets > 0 ? state.offlinePack.totalBuckets : DEFAULT_DETAIL_BUCKET_COUNT;
  return Array.from({ length: count }, (_, i) => i);
}

const SETTINGS_RETURN_SECTIONS = Object.freeze({
  times: Object.freeze({ key: "times", href: "/", label: "أوقات" }),
  calendar: Object.freeze({ key: "calendar", href: "/calendar", label: "بحث" }),
  library: Object.freeze({ key: "library", href: "/library", label: "محفوظاتي" }),
  tracker: Object.freeze({ key: "tracker", href: "/tracker", label: "عملي" })
});

function normalizeSettingsReturnKey(raw) {
  if (typeof raw !== "string") return null;
  const key = raw.trim().toLowerCase();
  return Object.hasOwn(SETTINGS_RETURN_SECTIONS, key) ? key : null;
}

function resolveSectionKeyFromPathname(pathname) {
  if (typeof pathname !== "string") return null;
  const trimmed = pathname.replace(/\/+$/, "");
  const lastSegment = trimmed.slice(trimmed.lastIndexOf("/") + 1).replace(/\.html$/i, "").toLowerCase();
  return (!lastSegment || lastSegment === "index") ? "times" : normalizeSettingsReturnKey(lastSegment);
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
  const settingsBtnAriaLabel = `الإعدادات، ${returnLabel}`;
  const applyLink = (el, withText, ariaLabel = returnLabel) => {
    if (!el) return;
    el.setAttribute("href", target.href);
    el.setAttribute("title", returnLabel);
    el.setAttribute("aria-label", ariaLabel);
    if (withText) el.textContent = returnLabel;
  };
  applyLink($("#settingsBtn"), false, settingsBtnAriaLabel);
  applyLink($("#settingsReturnBtn") || document.querySelector(".settings-page-head a[href]"), true, returnLabel);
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
  const isDownloading = Boolean(pack.downloading);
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
  if (badge) badge.hidden = !isReady;
  const nextBtnHidden = isReady;
  const nextBtnDisabled = isDownloading;
  const nextCancelHidden = !isDownloading;
  const nextReverifyHidden = isDownloading || !pack.probed || cachedCount === 0;
  const nextClearHidden = isDownloading || cachedCount === 0;

  // Reveal/enable newly active controls first so focus relocation can land on them.
  if (btn) {
    if (!nextBtnHidden) btn.hidden = false;
    if (!nextBtnDisabled) btn.disabled = false;
  }
  if (cancelBtn && !nextCancelHidden) cancelBtn.hidden = false;
  if (reverifyBtn && !nextReverifyHidden) reverifyBtn.hidden = false;
  if (clearBtn && !nextClearHidden) clearBtn.hidden = false;

  const fallbackTargets = [
    ...(btn && !nextBtnHidden && !nextBtnDisabled ? [btn] : []),
    ...(cancelBtn && !nextCancelHidden ? [cancelBtn] : []),
    ...(reverifyBtn && !nextReverifyHidden ? [reverifyBtn] : []),
    ...(clearBtn && !nextClearHidden ? [clearBtn] : []),
    card
  ];

  if (btn && (nextBtnHidden || nextBtnDisabled)) {
    relocateFocusBeforeStateChange(btn, fallbackTargets);
    btn.hidden = nextBtnHidden;
    btn.disabled = nextBtnDisabled;
  }
  if (cancelBtn && nextCancelHidden) {
    relocateFocusBeforeStateChange(cancelBtn, fallbackTargets);
    cancelBtn.hidden = true;
  }
  if (reverifyBtn && nextReverifyHidden) {
    relocateFocusBeforeStateChange(reverifyBtn, fallbackTargets);
    reverifyBtn.hidden = true;
  }
  if (clearBtn && nextClearHidden) {
    relocateFocusBeforeStateChange(clearBtn, fallbackTargets);
    clearBtn.hidden = true;
  }
  if (btnLabel) {
    if (isDownloading) {
      btnLabel.textContent = `جارٍ التحميل (${cachedCount}/${total})...`;
    } else if ((pack.error || pack.cancelled || cachedCount < total) && cachedCount > 0) {
      btnLabel.textContent = `استئناف التحميل (${cachedCount}/${total})`;
    } else {
      btnLabel.textContent = `تحميل المكتبة (${isolateLtr("~1.3")} م.ب)`;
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
      if (isDownloading) {
        statusEl.textContent = `جارٍ تنزيل حزم القراءة دون إنترنت: ${cachedCount} من ${totalText} (${isolateLtr("~1.3")} م.ب)...`;
      } else if (pack.cancelled) {
        statusEl.textContent = `تم إيقاف التحميل مؤقتاً عند ${cachedCount} من ${totalText}. يمكنك الاستئناف في أي وقت.`;
      } else if (pack.error) {
        statusEl.textContent = `توقف التحميل عند ${cachedCount} من ${totalText}. أعد المحاولة للاستئناف عند توفر الاتصال.`;
      } else {
        statusEl.textContent = `تم حفظ ${cachedCount} من ${totalText} (${isolateLtr("~1.3")} م.ب) لقراءة جميع الأعمال دون إنترنت.`;
      }
    }
  }
}

let offlinePackProbePromise = null;
let cleanupDeferredOfflineProbe = null;
let offlinePackInspectionSnapshot = null;

function teardownDeferredOfflineProbe() {
  if (typeof cleanupDeferredOfflineProbe === "function") {
    const fn = cleanupDeferredOfflineProbe;
    cleanupDeferredOfflineProbe = null;
    fn();
  }
}

async function refreshOfflinePackStatus({ fetchManifest = false } = {}) {
  teardownDeferredOfflineProbe();
  if (fetchManifest) {
    offlinePackInspectionSnapshot = null;
  }
  if (offlinePackProbePromise && !fetchManifest) {
    return offlinePackProbePromise;
  }
  const run = (async () => {
    if (fetchManifest && !state.dataLoaded && !state.catalogManifest) {
      const manifest = await loadCatalogManifest().catch(() => null);
      if (manifest) state.catalogManifest = manifest;
    }
    const buckets = getKnownDetailBuckets();
    const inspected = await inspectCachedBuckets(buckets);
    offlinePackInspectionSnapshot = {
      buckets: [...buckets],
      cachedBuckets: new Set(inspected.cachedBuckets),
      missingDetailBuckets: [...inspected.missingDetailBuckets],
      indexCached: inspected.indexCached === true,
      manifest: state.catalogManifest || null
    };
    state.offlinePack.totalBuckets = buckets.length;
    state.offlinePack.cachedBuckets = new Set(inspected.cachedBuckets);
    state.offlinePack.probed = true;
    renderOfflineLibraryCard();
  })();
  offlinePackProbePromise = run;
  try {
    return await run;
  } finally {
    if (offlinePackProbePromise === run) {
      offlinePackProbePromise = null;
    }
  }
}

function scheduleOfflinePackProbe() {
  if (state.offlinePack.downloading || state.offlinePack.probed || offlinePackProbePromise) return;
  const card = $("#offlineLibraryCard");
  const isHashTarget = typeof window !== "undefined" && window.location?.hash === "#offlineLibraryCard";
  if (isHashTarget || !card || typeof IntersectionObserver !== "function") {
    refreshOfflinePackStatus();
    return;
  }
  if (typeof cleanupDeferredOfflineProbe === "function") return;
  const trigger = () => {
    teardownDeferredOfflineProbe();
    if (!state.offlinePack.downloading && !state.offlinePack.probed) {
      refreshOfflinePackStatus();
    }
  };
  const observer = new IntersectionObserver(
    entries => {
      if (entries && entries.some(entry => entry && entry.isIntersecting)) {
        trigger();
      }
    },
    { rootMargin: "200px" }
  );
  observer.observe(card);
  card.addEventListener("pointerdown", trigger, { passive: true, once: true });
  card.addEventListener("focusin", trigger, { passive: true, once: true });
  cleanupDeferredOfflineProbe = () => {
    observer.disconnect();
    card.removeEventListener("pointerdown", trigger);
    card.removeEventListener("focusin", trigger);
  };
}

bindEl("#offlinePackDownloadBtn", "onclick", async () => {
  const pack = state.offlinePack;
  if (pack.downloading) return;
  if (isOfflineNow()) {
    pack.error = true;
    renderOfflineLibraryCard();
    toast("تعذر التحميل: لا يوجد اتصال بالإنترنت", "error");
    return;
  }
  pack.downloading = true;
  pack.error = false;
  pack.cancelled = false;
  const controller = new AbortController();
  pack.abortController = controller;
  renderOfflineLibraryCard();
  try {
    const initialBuckets = getKnownDetailBuckets();
    let preInspected = null;
    if (
      offlinePackInspectionSnapshot &&
      offlinePackInspectionSnapshot.manifest === (state.catalogManifest || null) &&
      offlinePackInspectionSnapshot.buckets.length === initialBuckets.length &&
      offlinePackInspectionSnapshot.buckets.every((b, i) => b === initialBuckets[i]) &&
      Array.from(offlinePackInspectionSnapshot.cachedBuckets).every(b =>
        pack.cachedBuckets?.has(b) &&
        !coreHooks.isManifestFileStale?.(`details/chunk_${b}.json`)
      )
    ) {
      preInspected = offlinePackInspectionSnapshot;
    }
    offlinePackInspectionSnapshot = null;

    let res;
    if (!state.dataLoaded) {
      const [, packRes] = await Promise.all([
        loadCatalogInBackground({ index: true, schedule: false, buckets: false }),
        downloadOfflineLibraryPack({
          buckets: initialBuckets,
          preInspected,
          signal: controller.signal,
          onProgress: renderOfflineLibraryCard
        })
      ]);
      res = packRes;
      if (!res.aborted && !controller.signal.aborted) {
        const finalBuckets = getRequiredDetailBuckets();
        const initialSet = new Set(initialBuckets);
        const needDelta = finalBuckets.some(b =>
          !initialSet.has(b) ||
          !pack.cachedBuckets?.has(b) ||
          coreHooks.isManifestFileStale?.(`details/chunk_${b}.json`)
        );
        if (needDelta) {
          const deltaRes = await downloadOfflineLibraryPack({
            buckets: finalBuckets,
            signal: controller.signal,
            onProgress: renderOfflineLibraryCard
          });
          res = {
            ...deltaRes,
            downloaded: (res.downloaded || 0) + (deltaRes.downloaded || 0)
          };
        }
      }
    } else {
      res = await downloadOfflineLibraryPack({
        buckets: initialBuckets,
        preInspected,
        signal: controller.signal,
        onProgress: renderOfflineLibraryCard
      });
    }
    pack.downloading = false;
    pack.abortController = null;
    if (res.complete) {
      pack.error = false;
      pack.cancelled = false;
      renderOfflineLibraryCard();
      toast("أصبحت المكتبة كاملة جاهزة للقراءة دون إنترنت");
      announceStatus("تم تحميل جميع حزم المكتبة للقراءة دون إنترنت");
    } else if (res.aborted) {
      pack.error = false;
      pack.cancelled = true;
      renderOfflineLibraryCard();
    } else {
      pack.error = res.failed.length > 0;
      pack.cancelled = false;
      renderOfflineLibraryCard();
      if (res.failed.length > 0) {
        toast("تعذر إكمال بعض الحزم. يمكنك الاستئناف لاحقاً");
      }
    }
  } catch {
    try { controller.abort(); } catch {}
    pack.downloading = false;
    pack.abortController = null;
    pack.error = true;
    renderOfflineLibraryCard();
    toast("تعذر إكمال تحميل المكتبة دون إنترنت");
  }
});
bindEl("#offlinePackCancelBtn", "onclick", () => {
  const pack = state.offlinePack;
  if (!pack.downloading) return;
  pack.cancelled = true;
  pack.error = false;
  try { pack.abortController?.abort?.(); } catch {}
  notifySettingsStatus("تم إيقاف تحميل المكتبة مؤقتاً");
});
bindEl("#offlinePackReverifyBtn", "onclick", async () => {
  const pack = state.offlinePack;
  if (pack.downloading) return;
  pack.cancelled = false;
  pack.error = false;
  try {
    await refreshOfflinePackStatus({ fetchManifest: true });
    toast("تم التحقق من حزم القراءة دون إنترنت");
    announceStatus("تم التحقق من حالة حزم القراءة دون إنترنت");
  } catch {
    renderOfflineLibraryCard();
    toast("تعذر التحقق من حزم القراءة دون إنترنت", "error");
    announceStatus("تعذر التحقق من حالة حزم القراءة دون إنترنت");
  }
});
function openOfflinePackClearModal(triggerEl = null) {
  const msg = isOfflineNow()
    ? "تنبيه: أنت غير متصل بالإنترنت حالياً! سيؤدي مسح الذاكرة المؤقتة إلى تعذر قراءة النصوص حتى عودة الاتصال. هل تريد المتابعة؟"
    : "سيؤدي هذا إلى مسح حزم النصوص المحفوظة للقراءة دون إنترنت من جهازك، ويمكنك إعادة تحميلها لاحقاً. هل تريد المتابعة؟";
  coreHooks.openConfirmModal({
    title: "تأكيد مسح المكتبة المحفوظة",
    messageText: msg,
    messageId: "offlinePackClearConfirmText",
    cancelId: "offlinePackClearCancelBtn",
    cancelLabel: "إلغاء",
    confirmId: "offlinePackClearConfirmBtn",
    confirmLabel: "تأكيد المسح",
    triggerEl,
    fallbackFocusTarget: () => $("#offlinePackDownloadBtn") || $("#offlineLibraryCard"),
    onConfirm: async () => {
      offlinePackInspectionSnapshot = null;
      state.offlinePack.cancelled = false;
      state.offlinePack.error = false;
      await clearOfflineLibraryPack();
      renderOfflineLibraryCard();
      closeModal();
      toast("تم مسح الذاكرة المؤقتة للمكتبة");
      announceStatus("تم مسح الذاكرة المؤقتة لحزم القراءة دون إنترنت");
    }
  });
}
const offlinePackClearBtnEl = bindEl("#offlinePackClearBtn", "onclick", () => openOfflinePackClearModal(offlinePackClearBtnEl));
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => {
    if (state.dataLoaded && !state.offlinePack.downloading) {
      renderOfflineLibraryCard();
    }
  });
  window.addEventListener("hashchange", handleSettingsAlertsHash);
  window.addEventListener("pagehide", () => {
    if (hasPendingTypography()) {
      flushTypographyCommit();
    }
  });
}
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && hasPendingTypography()) {
      flushTypographyCommit();
    }
  });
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
  parallelIpGeo: true,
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
      scheduleOfflinePackProbe();
    }
  },
  onAfterBoot() {
    handleSettingsAlertsHash();
  },
  onVisible({ persisted } = {}) {
    if (persisted) {
      syncSettingsReturnLinks();
      syncTypographyControlsUI();
      syncSettingsCalcSummary();
      syncSettingsTasbihControls();
      syncSettingsQadaControls();
      syncNotifBtn();
    }
  }
});
