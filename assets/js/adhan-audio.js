// Lazy ES module: adhan-audio
// Alert chime, Adhan audio playback, banner UI, and audio cache helpers (extracted from core-app.js)

import { showTopLayerPopover, hideTopLayerPopover, unlockGestureAudio, getSharedAudioContext, playAudioToneNotes, focusElementSafely, isNodeInsideContainer } from "./shell-dom.js";
import { announceStatus, $, el, state, coreHooks, lazyHooks, ic, cancelRaf, isSwControlledPage, readAdhanLease, isExcusedPauseActiveCached } from "./state.js";
import { ADHAN_CLIPS, resolveAdhanClipUrl, openAdhanAudioCache, isAdhanClipCached, PUSH_STATIONS, DIRECT_ALERT_PREF_MAP, EXCUSED_MUTE_STATION_IDS, isAdhanClipMode, resolveStationSoundMode, getReferencedAdhanClipIds } from "./alert-rules.js";

const TONAL_NOTES = [
  { freq: 587.33, start: 0.0, dur: 0.34, gain: 0.14, type: "triangle" },
  { freq: 622.25, start: 0.28, dur: 0.34, gain: 0.13, type: "sine" },
  { freq: 739.99, start: 0.58, dur: 0.44, gain: 0.14, type: "triangle" },
  { freq: 783.99, start: 0.96, dur: 0.42, gain: 0.13, type: "sine" },
  { freq: 587.33, start: 1.32, dur: 0.55, gain: 0.12, type: "sine" }
];
const CHIME_NOTES = [
  { freq: 523.25, start: 0.0, dur: 0.42, gain: 0.12, type: "sine" },
  { freq: 659.25, start: 0.22, dur: 0.46, gain: 0.11, type: "sine" },
  { freq: 783.99, start: 0.46, dur: 0.62, gain: 0.10, type: "triangle" }
];
// تنبيه مختلف للصلاة (تذكير قبل الصلاة ومحطات الصلاة غير الأذان): إيقاع صاعد واضح ومميز
const PRAYER_ALERT_NOTES = Object.freeze([
  Object.freeze({ freq: 659.25, start: 0.0, dur: 0.24, gain: 0.13, type: "triangle" }),
  Object.freeze({ freq: 880.0, start: 0.20, dur: 0.28, gain: 0.14, type: "triangle" }),
  Object.freeze({ freq: 783.99, start: 0.52, dur: 0.24, gain: 0.12, type: "sine" }),
  Object.freeze({ freq: 987.77, start: 0.72, dur: 0.48, gain: 0.13, type: "triangle" })
]);
// تنبيه للدعاء والمناسبات والأعمال المستحبة: نغمة دافئة هادئة وتأملية
const DUA_ALERT_NOTES = Object.freeze([
  Object.freeze({ freq: 392.0, start: 0.0, dur: 0.55, gain: 0.11, type: "sine" }),
  Object.freeze({ freq: 493.88, start: 0.26, dur: 0.60, gain: 0.10, type: "sine" }),
  Object.freeze({ freq: 587.33, start: 0.54, dur: 0.70, gain: 0.09, type: "triangle" }),
  Object.freeze({ freq: 493.88, start: 0.92, dur: 0.85, gain: 0.08, type: "sine" })
]);

function getAlertToneNotes(mode, alertKind = "") {
  if (mode === "dua" || alertKind === "dua") return DUA_ALERT_NOTES;
  if (mode === "prayer") return PRAYER_ALERT_NOTES;
  if (mode === "tonal") return TONAL_NOTES;
  return CHIME_NOTES;
}

function revokeBlobUrl(url) {
  if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
    URL.revokeObjectURL(url);
  }
}

let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let activePlaybackId = "";
let adhanBannerOwner = "";
let adhanBannerMeasureRafId = null;
let suppressSwReloadFlush = false;
const CHIME_RESUME_TIMEOUT_MS = 250;
const inflightAdhanCacheFetches = new Map();

function setAdhanLifecycle(nextState, gen = null, opts) {
  if (typeof coreHooks.setAdhanLifecycleState === "function") {
    coreHooks.setAdhanLifecycleState(nextState, gen, opts);
  } else if (nextState === "idle" && opts?.flush !== false) {
    coreHooks.flushPendingSwReload?.();
  }
}

function emitAdhanBusEvent(msg) {
  if (typeof coreHooks.emitAdhanBus === "function") {
    coreHooks.emitAdhanBus(msg);
  } else if (msg?.type === "STOP_ADHAN" && typeof navigator !== "undefined") {
    try {
      navigator.serviceWorker?.controller?.postMessage?.({
        type: "STOP_ADHAN",
        playbackId: typeof msg.playbackId === "string" ? msg.playbackId : "",
        stoppedAt: Number.isFinite(msg.stoppedAt) ? msg.stoppedAt : Date.now(),
        tabId: coreHooks.adhanTabId || ""
      });
    } catch {}
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", () => {
    if (activeAdhanAudio) {
      const pid = activePlaybackId;
      clearLocalAdhanPlayback({ silent: true });
      emitAdhanBusEvent({ type: "STOP_ADHAN", playbackId: pid });
    }
  });
}

function unlockAlertAudio() {
  return unlockGestureAudio();
}

function showChimeFallbackBanner(mode, opts = {}, gen = null) {
  if (Number.isInteger(gen) && gen !== (lazyHooks._adhanGen || 0)) return;
  const defaultLabel = (mode === "dua" || opts?.alertKind === "dua") ? "تنبيه الدعاء" : "تنبيه وقت الصلاة";
  const label = opts && opts.stationName ? `تنبيه ${opts.stationName}` : defaultLabel;
  setAdhanLifecycle("awaiting_gesture", gen);
  showAdhanBanner(`اضغط لتشغيل ${label}`, {
    needsGesture: true,
    owner: "gesture",
    clipId: mode,
    stationName: (opts && opts.stationName) || "",
    alertKind: (opts && opts.alertKind) || ""
  });
}

function scheduleChimeNotes(ctx, mode, alertKind = "") {
  return playAudioToneNotes(ctx, getAlertToneNotes(mode, alertKind));
}

function playAlertChime(modeOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const mode = modeOverride || prefs.soundMode;
  if (mode === "off") return false;
  const gen = Number.isInteger(opts?.generation) ? opts.generation : (lazyHooks._adhanGen || 0);
  if (gen !== (lazyHooks._adhanGen || 0)) return false;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") return false;
    if (ctx.state === "suspended") {
      if (typeof ctx.resume === "function") {
        let tid = null;
        const resumePromise = Promise.resolve(ctx.resume());
        const bounded = opts?.fromUserGesture
          ? resumePromise
          : Promise.race([
              resumePromise,
              new Promise((_, reject) => {
                tid = setTimeout(() => reject(new Error("chime-resume-timeout")), CHIME_RESUME_TIMEOUT_MS);
              })
            ]);
        return bounded
          .then(() => {
            if (tid !== null) clearTimeout(tid);
            if (gen !== (lazyHooks._adhanGen || 0)) return false;
            if (ctx.state === "suspended") {
              showChimeFallbackBanner(mode, opts, gen);
              return false;
            }
            return scheduleChimeNotes(ctx, mode, opts?.alertKind || "");
          })
          .catch(() => {
            if (tid !== null) clearTimeout(tid);
            if (gen !== (lazyHooks._adhanGen || 0)) return false;
            showChimeFallbackBanner(mode, opts, gen);
            return false;
          });
      }
      showChimeFallbackBanner(mode, opts, gen);
      return false;
    }
    return scheduleChimeNotes(ctx, mode, opts?.alertKind || "");
  } catch {
    return false;
  }
}

async function pruneUnusedAdhanCache(keepClipIds, cacheHandle = null) {
  const cache = cacheHandle || await openAdhanAudioCache();
  if (!cache || typeof cache.keys !== "function" || typeof cache.delete !== "function") return 0;
  try {
    const ids = keepClipIds === undefined
      ? getReferencedAdhanClipIds(coreHooks.getEffectiveAlertPrefs?.() ?? null)
      : (typeof keepClipIds === "string"
        ? (keepClipIds ? [keepClipIds] : [])
        : ((Array.isArray(keepClipIds) || keepClipIds instanceof Set) ? keepClipIds : []));
    const keepUrls = new Set();
    for (const id of ids) {
      const u = resolveAdhanClipUrl(id);
      if (u) keepUrls.add(u);
    }
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      const reqUrl = typeof req === "string" ? req : (req?.url || "");
      if (!keepUrls.has(reqUrl)) {
        if (await cache.delete(req)) deleted++;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

function schedulePruneUnusedAdhanCache(keepSet, cache) {
  queueMicrotask(() => { pruneUnusedAdhanCache(keepSet, cache).catch(() => {}); });
}

function cacheAdhanClip(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved) return Promise.resolve(false);
  const existingInflight = inflightAdhanCacheFetches.get(clipId);
  if (existingInflight) return existingInflight;

  const work = (async () => {
    try {
      const cache = await openAdhanAudioCache();
      if (!cache) return false;
      const keepSet = getReferencedAdhanClipIds(coreHooks.getEffectiveAlertPrefs?.() ?? null);
      keepSet.add(clipId);
      if (await cache.match(resolved)) {
        schedulePruneUnusedAdhanCache(keepSet, cache);
        return true;
      }
      if (typeof fetch !== "function") return false;
      const res = await fetch(resolved);
      if (!res || !res.ok || res.status !== 200) return false;
      if (isSwControlledPage()) {
        try {
          if (res.body && typeof res.body.cancel === "function") {
            await res.body.cancel().catch(() => {});
          }
        } catch {}
        const verified = Boolean(await cache.match(resolved).catch(() => null));
        if (verified) schedulePruneUnusedAdhanCache(keepSet, cache);
        return verified;
      }
      await cache.put(resolved, typeof res.clone === "function" ? res.clone() : res);
      schedulePruneUnusedAdhanCache(keepSet, cache);
      return true;
    } catch {
      return false;
    } finally {
      if (inflightAdhanCacheFetches.get(clipId) === work) {
        inflightAdhanCacheFetches.delete(clipId);
      }
    }
  })();

  inflightAdhanCacheFetches.set(clipId, work);
  return work;
}

async function getCachedAdhanBlobUrl(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  const cache = resolved ? await openAdhanAudioCache() : null;
  if (!cache) return { url: null, cached: false };
  try {
    const res = await cache.match(resolved);
    if (res && typeof res.blob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const blobRes = typeof res.clone === "function" ? res.clone() : res;
      return { url: URL.createObjectURL(await blobRes.blob()), cached: true, isBlob: true };
    }
    if (res) {
      return { url: resolved, cached: true, isBlob: false };
    }
  } catch {}
  return { url: null, cached: false };
}

function handleAdhanBannerPlayClick(playBtn) {
  if (!playBtn) return;
  const soundMode = playBtn.dataset.clipId || coreHooks.getEffectiveAlertPrefs().soundMode;
  const label = playBtn.dataset.stationName || "";
  const alertKind = playBtn.dataset.alertKind || "";
  if (isAdhanClipMode(soundMode)) {
    playAdhanClip(soundMode, { fromUserGesture: true, stationName: label });
  } else if (soundMode && soundMode !== "off") {
    const gen = resolvePlaybackGeneration();
    unlockAlertAudio();
    hideAdhanBanner();
    Promise.resolve(playAlertChime(soundMode, { fromUserGesture: true, stationName: label, alertKind, generation: gen }))
      .then(played => { if (played) setAdhanLifecycle("idle", gen); })
      .catch(() => setAdhanLifecycle("idle", gen));
  } else {
    hideAdhanBanner();
    setAdhanLifecycle("idle");
  }
}

function ensureAdhanBanner() {
  let banner = $("#adhanBanner");
  if (banner || typeof document === "undefined" || !document.body) return banner;
  banner = el("div", {
    class: "adhan-banner",
    id: "adhanBanner",
    role: "region",
    "aria-label": "شريط الأذان",
    popover: "manual",
    hidden: true
  });
  banner.innerHTML =
    '<div class="adhan-banner-info">' +
      ic("mosque", "s18") +
      '<span class="adhan-banner-text" id="adhanBannerText">الأذان</span>' +
    '</div>' +
    '<div class="adhan-banner-actions">' +
      `<button type="button" class="btn sl adhan-banner-btn" id="adhanBannerPlayBtn" hidden>${ic("play_circle", "s16")}<span>تشغيل الأذان</span></button>` +
      `<button type="button" class="btn btn-danger sl adhan-banner-btn" id="adhanStopBtn" aria-label="إيقاف الأذان">${ic("notifications_off", "s16")}<span>إيقاف الأذان</span></button>` +
      `<button type="button" class="icon-btn sl adhan-banner-close" id="adhanBannerCloseBtn" aria-label="إغلاق شريط الأذان">${ic("close", "s16")}</button>` +
    '</div>';
  document.body.appendChild(banner);
  const stopBtn = $("#adhanStopBtn");
  if (stopBtn) stopBtn.onclick = stopAdhanPlayback;
  const closeBtn = $("#adhanBannerCloseBtn");
  if (closeBtn) closeBtn.onclick = stopAdhanPlayback;
  const playBtn = $("#adhanBannerPlayBtn");
  if (playBtn) playBtn.onclick = () => handleAdhanBannerPlayClick(playBtn);
  banner.addEventListener?.("keydown", e => {
    if (e?.key !== "Escape" || banner.hidden) return;
    e.preventDefault?.();
    e.stopPropagation?.();
    stopAdhanPlayback();
  });
  return banner;
}

function cancelAdhanBannerMeasure() {
  cancelRaf(adhanBannerMeasureRafId);
  adhanBannerMeasureRafId = null;
}

function showAdhanBanner(text, opts = {}) {
  const banner = ensureAdhanBanner();
  if (!banner) return;
  adhanBannerOwner = opts.owner || (opts.needsGesture ? "gesture" : "local");
  const textEl = $("#adhanBannerText");
  const playBtn = $("#adhanBannerPlayBtn");
  const stopBtn = $("#adhanStopBtn");
  const closeBtn = $("#adhanBannerCloseBtn");
  const activeEl = typeof document !== "undefined" ? document.activeElement : null;
  const focusWasOnPlay = Boolean(activeEl && playBtn && isNodeInsideContainer(playBtn, activeEl));
  const focusWasOnStop = Boolean(activeEl && stopBtn && isNodeInsideContainer(stopBtn, activeEl));
  const msg = text || "الأذان";
  if (textEl) textEl.textContent = msg;
  if (playBtn) {
    const playLabel = opts.playLabel || (isAdhanClipMode(opts.clipId) ? "تشغيل الأذان" : "تشغيل التنبيه");
    playBtn.hidden = !opts.needsGesture;
    playBtn.dataset.clipId = opts.clipId || "";
    playBtn.dataset.stationName = opts.stationName || "";
    playBtn.dataset.alertKind = opts.alertKind || "";
    const playLabelEl = playBtn.querySelector?.("span");
    if (playLabelEl) playLabelEl.textContent = playLabel;
    else playBtn.textContent = playLabel;
  }
  if (stopBtn) stopBtn.hidden = Boolean(opts.needsGesture);
  showTopLayerPopover(banner);
  if (focusWasOnPlay && !opts.needsGesture) {
    const target = stopBtn && !stopBtn.hidden && !stopBtn.disabled ? stopBtn : closeBtn;
    if (target) focusElementSafely(target);
  } else if (focusWasOnStop && opts.needsGesture) {
    const target = playBtn && !playBtn.hidden && !playBtn.disabled ? playBtn : closeBtn;
    if (target) focusElementSafely(target);
  }
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  if (docEl) {
    docEl.dataset.adhanBanner = "open";
    cancelAdhanBannerMeasure();
    if (typeof banner.getBoundingClientRect === "function" && typeof requestAnimationFrame === "function") {
      adhanBannerMeasureRafId = requestAnimationFrame(() => {
        adhanBannerMeasureRafId = null;
        if (banner.hidden) return;
        const h = Math.ceil(banner.getBoundingClientRect().height || 0);
        if (h > 0) docEl.style?.setProperty?.("--adhan-banner-h", `${h + 12}px`);
      });
    }
  }
  announceStatus(msg);
}

function hideAdhanBanner() {
  adhanBannerOwner = "";
  cancelAdhanBannerMeasure();
  const banner = $("#adhanBanner");
  if (banner) hideTopLayerPopover(banner);
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  if (docEl) {
    delete docEl.dataset.adhanBanner;
    docEl.style?.removeProperty?.("--adhan-banner-h");
  }
}

function isAdhanPlaying() {
  return Boolean(activeAdhanAudio && !activeAdhanAudio.paused);
}

function resetAdhanAudioElement(audio) {
  if (!audio) return;
  try { audio.pause?.(); } catch {}
  try { audio.currentTime = 0; } catch {}
  audio.onended = null;
  audio.onerror = null;
}

function clearLocalAdhanPlayback(opts = {}) {
  const banner = $("#adhanBanner");
  const wasActive = Boolean(activeAdhanAudio || (banner && !banner.hidden));
  resetAdhanAudioElement(activeAdhanAudio);
  activeAdhanAudio = null;
  try { revokeBlobUrl(activeAdhanBlobUrl); } catch {}
  activeAdhanBlobUrl = null;
  activePlaybackId = "";
  if (!(opts && opts.keepBanner === true)) hideAdhanBanner();
  if (wasActive && !(opts && opts.silent === true)) {
    announceStatus("تم إيقاف الأذان");
  }
}

function stopAdhanPlayback(opts = {}) {
  const prevPlaybackId = activePlaybackId;
  lazyHooks._adhanGen = (lazyHooks._adhanGen || 0) + 1;
  clearLocalAdhanPlayback(opts);
  if (opts?.broadcast !== false) {
    emitAdhanBusEvent({ type: "STOP_ADHAN", playbackId: prevPlaybackId });
  }
  if (!suppressSwReloadFlush) setAdhanLifecycle("idle");
}

function getAdhanBannerOwner() {
  return adhanBannerOwner;
}

function reconcileClearedAdhanLease() {
  if (adhanBannerOwner !== "remote" || activeAdhanAudio) return false;
  const lifecycle = coreHooks.getAdhanLifecycleState?.();
  if (lifecycle === "playing" || lifecycle === "awaiting_gesture") return false;
  hideAdhanBanner();
  setAdhanLifecycle("idle");
  return true;
}

function handleRemoteAdhanPlaying(msg = {}) {
  if (Number.isInteger(msg?.generation) && msg.generation !== lazyHooks._adhanGen) return;
  const lease = readAdhanLease();
  const localTabId = coreHooks.adhanTabId || "";
  if (!lease || (localTabId && lease.tabId === localTabId)) return;
  if (msg?.playbackId && lease.playbackId && lease.playbackId !== msg.playbackId) return;
  lazyHooks._adhanGen = (lazyHooks._adhanGen || 0) + 1;
  const gen = lazyHooks._adhanGen;
  const banner = $("#adhanBanner");
  clearLocalAdhanPlayback({ silent: true, keepBanner: Boolean(banner && !banner.hidden) });
  showAdhanBanner(msg.label || lease.label || "الأذان", {
    needsGesture: false,
    owner: "remote",
    clipId: msg.clipId || lease.clipId || "",
    stationName: msg.stationName || lease.stationName || ""
  });
  setAdhanLifecycle("idle", gen);
}

function cleanupFailedAdhanAudio(audio, blobUrl = null) {
  resetAdhanAudioElement(audio);
  if (!audio || activeAdhanAudio === audio) {
    activeAdhanAudio = null;
  }
  if (blobUrl && blobUrl !== activeAdhanBlobUrl) {
    revokeBlobUrl(blobUrl);
  }
  if (!audio || activeAdhanBlobUrl === blobUrl || !activeAdhanAudio) {
    revokeBlobUrl(activeAdhanBlobUrl);
    activeAdhanBlobUrl = null;
  }
}

function resolvePlaybackGeneration(opts) {
  if (Number.isInteger(opts?.generation)) {
    return opts.generation === lazyHooks._adhanGen ? opts.generation : null;
  }
  lazyHooks._adhanGen = (lazyHooks._adhanGen || 0) + 1;
  return lazyHooks._adhanGen;
}

function isAutoplayBlockedError(err) {
  if (!err) return false;
  const name = typeof err.name === "string" ? err.name : "";
  const msg = typeof err.message === "string" ? err.message : "";
  return name === "NotAllowedError" || msg.includes("NotAllowedError");
}

async function playAdhanClip(clipIdOverride, opts = {}) {
  const cancelledResult = () => ({ played: false, cached: false, reason: "cancelled" });

  if (Number.isInteger(opts?.generation) && opts.generation !== lazyHooks._adhanGen) {
    return cancelledResult();
  }
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const clipId = clipIdOverride || prefs.soundMode;
  if (!isAdhanClipMode(clipId)) {
    setAdhanLifecycle("idle", Number.isInteger(opts?.generation) ? opts.generation : null);
    return { played: false, cached: false, reason: "invalid" };
  }
  const clip = ADHAN_CLIPS[clipId];
  const rawName = typeof opts.stationName === "string" ? opts.stationName.trim() : "";
  const label = rawName ? (/^(?:ال)?أذان/.test(rawName) ? rawName : `الأذان — ${rawName}`) : clip.label;
  const stationName = rawName || clip.label;

  const existingBanner = $("#adhanBanner");
  const keepBanner = Boolean(existingBanner && !existingBanner.hidden);
  const shouldBroadcastStop = Boolean(activeAdhanAudio || (adhanBannerOwner === "remote" && keepBanner));
  suppressSwReloadFlush = true;
  try { stopAdhanPlayback({ silent: true, keepBanner, broadcast: shouldBroadcastStop }); } finally { suppressSwReloadFlush = false; }
  const gen = lazyHooks._adhanGen;
  const isStale = () => gen !== lazyHooks._adhanGen;
  const finishIdle = (reason, cached = false) => {
    if (!isStale()) {
      hideAdhanBanner();
      setAdhanLifecycle("idle", gen);
    }
    return { played: false, cached, reason };
  };
  setAdhanLifecycle("loading", gen);

  const showAutoplayBlockedBanner = (cached = false) => {
    if (isStale()) return cancelledResult();
    setAdhanLifecycle("awaiting_gesture", gen);
    showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, owner: "gesture", clipId, stationName });
    return { played: false, cached, reason: "autoplay-blocked" };
  };

  const allowNetwork = opts.allowNetwork !== false;
  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);
  if (typeof AudioCtor !== "function") {
    if (allowNetwork && !resolveAdhanClipUrl(clipId)) return finishIdle("unavailable");
    const cached = allowNetwork
      ? await cacheAdhanClip(clipId).catch(() => false)
      : await isAdhanClipCached(clipId);
    if (isStale()) return cancelledResult();
    if (!allowNetwork && !cached) return finishIdle("unavailable");
    return finishIdle("no-audio-api", cached);
  }

  const startAudio = async (srcUrl, blobUrl) => {
    if (isStale()) {
      revokeBlobUrl(blobUrl);
      return { cancelled: true };
    }
    const playbackId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const reusable = lazyHooks._unlockedAudioEl;
    let audio;
    const shouldPromoteUnlocked = Boolean(opts.fromUserGesture && !reusable);
    if (reusable && reusable instanceof AudioCtor && reusable !== activeAdhanAudio) {
      audio = reusable;
      try { audio.pause?.(); } catch {}
      try { audio.muted = false; } catch {}
      audio.src = srcUrl;
      try { audio.currentTime = 0; } catch {}
    } else {
      audio = new AudioCtor(srcUrl);
    }
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = blobUrl;
    activePlaybackId = playbackId;
    const cleanupOnDone = () => {
      if (activeAdhanAudio === audio) {
        clearLocalAdhanPlayback();
        emitAdhanBusEvent({ type: "STOP_ADHAN", playbackId });
        setAdhanLifecycle("idle", gen);
      }
    };
    audio.onended = cleanupOnDone;
    audio.onerror = cleanupOnDone;
    showAdhanBanner(label, { needsGesture: false, owner: "local", clipId, stationName });
    try {
      await Promise.resolve(typeof audio.play === "function" ? audio.play() : null);
    } catch (err) {
      if (isStale()) {
        cleanupFailedAdhanAudio(audio, blobUrl);
        return { cancelled: true };
      }
      if (err && typeof err === "object") err._audio = audio;
      throw err;
    }
    if (isStale()) {
      cleanupFailedAdhanAudio(audio, blobUrl);
      return { cancelled: true };
    }
    if (shouldPromoteUnlocked && (!lazyHooks._unlockedAudioEl || !(lazyHooks._unlockedAudioEl instanceof AudioCtor))) {
      lazyHooks._unlockedAudioEl = audio;
    }
    setAdhanLifecycle("playing", gen);
    emitAdhanBusEvent({
      type: "ADHAN_PLAYING",
      playbackId,
      label,
      clipId,
      stationName,
      startedAt: Date.now()
    });
    return { cancelled: false };
  };

  const attemptStartAudio = async (srcUrl, blobUrl, { cachedOnAutoplay = false, cleanupOnError = false } = {}) => {
    try {
      const started = await startAudio(srcUrl, blobUrl);
      if (started.cancelled || isStale()) return { ok: false, result: cancelledResult() };
      return { ok: true };
    } catch (err) {
      const audio = err && err._audio;
      if (isStale()) {
        cleanupFailedAdhanAudio(audio, blobUrl);
        return { ok: false, result: cancelledResult() };
      }
      if (isAutoplayBlockedError(err)) {
        cleanupFailedAdhanAudio(audio, blobUrl);
        return { ok: false, result: showAutoplayBlockedBanner(cachedOnAutoplay) };
      }
      if (cleanupOnError) {
        cleanupFailedAdhanAudio(audio, blobUrl);
      } else if (audio && activeAdhanAudio === audio) {
        clearLocalAdhanPlayback({ silent: true });
      }
      return { ok: false, result: null };
    }
  };

  if (allowNetwork) {
    const resolvedUrl = resolveAdhanClipUrl(clipId);
    if (!resolvedUrl) return finishIdle("unavailable");
    const attempt = await attemptStartAudio(resolvedUrl, null);
    if (attempt.ok) {
      if (isSwControlledPage()) {
        const keepSet = getReferencedAdhanClipIds(coreHooks.getEffectiveAlertPrefs?.() ?? null);
        keepSet.add(clipId);
        schedulePruneUnusedAdhanCache(keepSet);
        const cached = await isAdhanClipCached(clipId).catch(() => false);
        if (isStale()) return cancelledResult();
        return { played: true, cached, cachingPending: !cached, clipUrl: resolvedUrl };
      }
      const cached = await cacheAdhanClip(clipId).catch(() => false);
      if (isStale()) return cancelledResult();
      return { played: true, cached };
    }
    if (attempt.result) return attempt.result;
  }

  if (isStale()) return cancelledResult();
  const { url, cached, isBlob } = await getCachedAdhanBlobUrl(clipId);
  if (isStale()) {
    if (isBlob && url) revokeBlobUrl(url);
    return cancelledResult();
  }
  if (!url) return finishIdle("unavailable");

  const attempt = await attemptStartAudio(url, isBlob ? url : null, { cachedOnAutoplay: cached, cleanupOnError: true });
  if (attempt.ok) return { played: true, cached };
  if (attempt.result) return attempt.result;
  const corruptUrl = resolveAdhanClipUrl(clipId);
  if (corruptUrl) {
    openAdhanAudioCache().then(c => c?.delete?.(corruptUrl)).catch(() => {});
  }
  return finishIdle("decode-error");
}

const ADHAN_STATION_LABELS = Object.freeze({
  ...Object.fromEntries(PUSH_STATIONS.filter(st => st.supportsPreAlert && st.id !== "layl").map(st => [st.id, st.name])),
  shuruq: "صلاة الشروق"
});

async function handlePlayAdhanTrigger(prayerId, stationNameOverride, opts = {}) {
  const gen = resolvePlaybackGeneration(opts);
  if (gen === null) return { played: false, reason: "cancelled" };
  const settleMuted = () => {
    setAdhanLifecycle("idle", gen);
    return { played: false, reason: "muted" };
  };
  const prefs = coreHooks.getEffectiveAlertPrefs();
  if (prefs?.enabled === false) return settleMuted();
  const rawId = typeof prayerId === "string" ? prayerId.trim().toLowerCase() : "";
  const prefKey = rawId === "fajr"
    ? "fajr"
    : (Object.hasOwn(DIRECT_ALERT_PREF_MAP, rawId) ? DIRECT_ALERT_PREF_MAP[rawId] : "");
  if (prefKey && prefs?.[prefKey] === false) return settleMuted();
  if (rawId && EXCUSED_MUTE_STATION_IDS.has(rawId) && (state.excusedPauseActive || isExcusedPauseActiveCached())) {
    return settleMuted();
  }
  const triggerOpts = {
    fastingType: typeof opts?.fastingType === "string" ? opts.fastingType : "",
    alertKind: typeof opts?.alertKind === "string" ? opts.alertKind : ""
  };
  const resolvedMode = resolveStationSoundMode(prayerId, prefs, triggerOpts);
  if (resolvedMode === "off") return settleMuted();
  const defaultLabel = prayerId === "imsak" && triggerOpts.fastingType === "obligatory"
    ? "إمساك الصيام الواجب"
    : (typeof prayerId === "string" && Object.hasOwn(ADHAN_STATION_LABELS, prayerId) ? ADHAN_STATION_LABELS[prayerId] : "");
  const stationName = stationNameOverride || defaultLabel;
  const fromUserGesture = Boolean(opts?.fromUserGesture);
  if (isAdhanClipMode(resolvedMode)) {
    return playAdhanClip(resolvedMode, { fromUserGesture, stationId: prayerId, stationName, generation: gen });
  }
  setAdhanLifecycle("loading", gen);
  const played = Boolean(await playAlertChime(resolvedMode, { fromUserGesture, stationName, alertKind: triggerOpts.alertKind, generation: gen }));
  if (gen !== lazyHooks._adhanGen) return { played: false, reason: "cancelled" };
  if (played || coreHooks.getAdhanLifecycleState?.() !== "awaiting_gesture") {
    setAdhanLifecycle("idle", gen);
  }
  return { played, reason: played ? "chime" : "blocked" };
}

Object.assign(lazyHooks, {
  unlockAlertAudio,
  playAlertChime,
  stopAdhanPlayback,
  isAdhanPlaying,
  reconcileClearedAdhanLease,
  handleAdhanBannerPlayClick,
  handleRemoteAdhanPlaying
});

export {
  getAlertToneNotes,
  unlockAlertAudio,
  playAlertChime,
  isAdhanClipCached,
  pruneUnusedAdhanCache,
  cacheAdhanClip,
  getAdhanBannerOwner,
  reconcileClearedAdhanLease,
  handleAdhanBannerPlayClick,
  handleRemoteAdhanPlaying,
  isAdhanPlaying,
  stopAdhanPlayback,
  playAdhanClip,
  handlePlayAdhanTrigger
};
