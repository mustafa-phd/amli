// Lazy ES module: adhan-audio
// Alert chime, Adhan audio playback, banner UI, and audio cache helpers (extracted from core-app.js)

import { showTopLayerPopover, hideTopLayerPopover, announceStatus, $, el, coreHooks, lazyHooks, ic, cancelRaf, ADHAN_CLIPS, ADHAN_AUDIO_CACHE, isAdhanClipMode, resolveStationSoundMode, getReferencedAdhanClipIds } from "./state.js";
import { isSwControlledPage } from "./catalog-sync.js";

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
const ALERT_TONE_PATTERNS = Object.freeze({
  soft: CHIME_NOTES,
  tonal: TONAL_NOTES,
  prayer: PRAYER_ALERT_NOTES,
  dua: DUA_ALERT_NOTES
});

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

let alertAudioCtx = null;
let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let adhanCacheHandleSource = null;
let adhanCachePromise = null;
let adhanBannerMeasureRafId = null;
const inflightAdhanCacheFetches = new Map();

function getOrCreateAlertAudioContext() {
  try {
    const AudioCtx = (typeof window !== "undefined" && window.AudioContext)
      || (typeof globalThis !== "undefined" && globalThis.AudioContext);
    if (!AudioCtx) return null;
    const shared = lazyHooks._sharedAudioCtx;
    if (shared && shared.state !== "closed" && (shared instanceof AudioCtx)) {
      alertAudioCtx = shared;
    }
    if (!alertAudioCtx || alertAudioCtx.state === "closed" || !(alertAudioCtx instanceof AudioCtx)) {
      alertAudioCtx = new AudioCtx();
    }
    lazyHooks._sharedAudioCtx = alertAudioCtx;
    return alertAudioCtx;
  } catch {
    return null;
  }
}

function unlockAlertAudio() {
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended" && typeof ctx.resume === "function") {
      Promise.resolve(ctx.resume()).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

function showChimeFallbackBanner(mode, opts = {}) {
  const defaultLabel = (mode === "dua" || opts?.alertKind === "dua") ? "تنبيه الدعاء" : "تنبيه وقت الصلاة";
  const label = opts && opts.stationName ? `تنبيه ${opts.stationName}` : defaultLabel;
  showAdhanBanner(`اضغط لتشغيل ${label}`, {
    needsGesture: true,
    clipId: mode,
    stationName: (opts && opts.stationName) || ""
  });
}

function scheduleChimeNotes(ctx, mode, alertKind = "") {
  const baseTime = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
  const notes = getAlertToneNotes(mode, alertKind);
  notes.forEach(n => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = n.type;
    if (osc.frequency && typeof osc.frequency.setValueAtTime === "function") {
      osc.frequency.setValueAtTime(n.freq, baseTime + n.start);
    }
    if (gain.gain && typeof gain.gain.setValueAtTime === "function") {
      gain.gain.setValueAtTime(0.0001, baseTime + n.start);
      if (typeof gain.gain.linearRampToValueAtTime === "function") {
        gain.gain.linearRampToValueAtTime(n.gain, baseTime + n.start + 0.03);
      }
      if (typeof gain.gain.exponentialRampToValueAtTime === "function") {
        gain.gain.exponentialRampToValueAtTime(0.0001, baseTime + n.start + n.dur);
      }
    }
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(baseTime + n.start);
    osc.stop(baseTime + n.start + n.dur + 0.02);
  });
  return true;
}

function playAlertChime(modeOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const mode = modeOverride || prefs.soundMode;
  if (mode === "off") return false;
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") return false;
    if (ctx.state === "suspended") {
      if (opts && opts.fromUserGesture && typeof ctx.resume === "function") {
        return Promise.resolve(ctx.resume())
          .then(() => {
            if (ctx.state === "suspended") {
              showChimeFallbackBanner(mode, opts);
              return false;
            }
            return scheduleChimeNotes(ctx, mode, opts?.alertKind || "");
          })
          .catch(() => {
            showChimeFallbackBanner(mode, opts);
            return false;
          });
      }
      showChimeFallbackBanner(mode, opts);
      return false;
    }
    return scheduleChimeNotes(ctx, mode, opts?.alertKind || "");
  } catch {
    return false;
  }
}

function resolveAdhanClipUrl(clipId) {
  const clip = ADHAN_CLIPS[clipId] || null;
  if (!clip || !clip.url) return null;
  try {
    const base = (typeof window !== "undefined" && window.location && window.location.href)
      ? window.location.href
      : "https://amli.local/";
    return new URL(clip.url, base).href;
  } catch {
    return clip.url;
  }
}

function openAdhanAudioCache() {
  const cachesApi = typeof caches !== "undefined" ? caches : null;
  if (!cachesApi || typeof cachesApi.open !== "function") {
    adhanCacheHandleSource = null;
    adhanCachePromise = null;
    return Promise.resolve(null);
  }
  if (adhanCacheHandleSource !== cachesApi || !adhanCachePromise) {
    adhanCacheHandleSource = cachesApi;
    try {
      const pending = Promise.resolve(cachesApi.open(ADHAN_AUDIO_CACHE))
        .then(cache => {
          if (!cache && adhanCacheHandleSource === cachesApi && adhanCachePromise === pending) {
            adhanCacheHandleSource = null;
            adhanCachePromise = null;
          }
          return cache || null;
        })
        .catch(() => {
          if (adhanCacheHandleSource === cachesApi && adhanCachePromise === pending) {
            adhanCacheHandleSource = null;
            adhanCachePromise = null;
          }
          return null;
        });
      adhanCachePromise = pending;
    } catch {
      adhanCacheHandleSource = null;
      adhanCachePromise = null;
      return Promise.resolve(null);
    }
  }
  return adhanCachePromise;
}

async function isAdhanClipCached(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  const cache = resolved ? await openAdhanAudioCache() : null;
  if (!cache) return false;
  try {
    return Boolean(await cache.match(resolved));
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
  const run = () => { pruneUnusedAdhanCache(keepSet, cache).catch(() => {}); };
  if (typeof queueMicrotask === "function") {
    queueMicrotask(run);
  } else {
    Promise.resolve().then(run);
  }
}

function fetchAndCacheAdhanClip(clipId, cacheHandle = null, opts = {}) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved) return Promise.resolve({ cached: false, response: null });
  const existingInflight = inflightAdhanCacheFetches.get(clipId);
  if (existingInflight) return existingInflight;

  const work = (async () => {
    const cache = cacheHandle || await openAdhanAudioCache();
    if (!cache) return { cached: false, response: null };
    try {
      const keepSet = getReferencedAdhanClipIds(coreHooks.getEffectiveAlertPrefs?.() ?? null);
      keepSet.add(clipId);
      if (!opts.skipMatch) {
        const existing = await cache.match(resolved);
        if (existing) {
          schedulePruneUnusedAdhanCache(keepSet, cache);
          return { cached: true, response: existing };
        }
      }
      if (typeof fetch !== "function") return { cached: false, response: null };
      const res = await fetch(resolved);
      if (!res || !res.ok || res.status !== 200) return { cached: false, response: null };
      if (isSwControlledPage()) {
        if (opts.cacheOnly) {
          try {
            if (res.body && typeof res.body.cancel === "function") {
              await res.body.cancel().catch(() => {});
            }
          } catch {}
          schedulePruneUnusedAdhanCache(keepSet, cache);
          return { cached: true, response: null };
        }
        schedulePruneUnusedAdhanCache(keepSet, cache);
        return { cached: true, response: res };
      }
      await cache.put(resolved, typeof res.clone === "function" ? res.clone() : res);
      schedulePruneUnusedAdhanCache(keepSet, cache);
      return { cached: true, response: res };
    } catch {
      return { cached: false, response: null };
    } finally {
      if (inflightAdhanCacheFetches.get(clipId) === work) {
        inflightAdhanCacheFetches.delete(clipId);
      }
    }
  })();

  inflightAdhanCacheFetches.set(clipId, work);
  return work;
}

async function cacheAdhanClip(clipId) {
  const { cached } = await fetchAndCacheAdhanClip(clipId, null, { cacheOnly: true });
  return cached;
}

async function getCachedAdhanBlobUrl(clipId, opts = {}) {
  const allowNetwork = opts.allowNetwork !== false;
  const resolved = resolveAdhanClipUrl(clipId);
  const cache = resolved ? await openAdhanAudioCache() : null;
  if (!cache) return { url: null, cached: false };
  try {
    let res = await cache.match(resolved);
    if (!res && allowNetwork) {
      const fetched = await fetchAndCacheAdhanClip(clipId, cache, { skipMatch: true });
      if (fetched.cached) res = fetched.response || await cache.match(resolved);
    }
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
  if (isAdhanClipMode(soundMode)) {
    playAdhanClip(soundMode, { fromUserGesture: true, stationName: label });
  } else if (soundMode && soundMode !== "off") {
    unlockAlertAudio();
    playAlertChime(soundMode, { fromUserGesture: true, stationName: label });
    hideAdhanBanner();
  } else {
    hideAdhanBanner();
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
  coreHooks.ensureOverlaysCss?.();
  const banner = ensureAdhanBanner();
  if (!banner) return;
  const textEl = $("#adhanBannerText");
  const playBtn = $("#adhanBannerPlayBtn");
  const stopBtn = $("#adhanStopBtn");
  const msg = text || "الأذان";
  if (textEl) textEl.textContent = msg;
  if (playBtn) {
    const playLabel = opts.playLabel || (isAdhanClipMode(opts.clipId) ? "تشغيل الأذان" : "تشغيل التنبيه");
    playBtn.hidden = !opts.needsGesture;
    playBtn.dataset.clipId = opts.clipId || "";
    playBtn.dataset.stationName = opts.stationName || "";
    const playLabelEl = playBtn.querySelector?.("span");
    if (playLabelEl) playLabelEl.textContent = playLabel;
    else playBtn.textContent = playLabel;
  }
  if (stopBtn) stopBtn.hidden = Boolean(opts.needsGesture);
  showTopLayerPopover(banner);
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

function stopAdhanPlayback(opts = {}) {
  const banner = $("#adhanBanner");
  const wasActive = Boolean(activeAdhanAudio || (banner && !banner.hidden));
  try {
    if (activeAdhanAudio) {
      activeAdhanAudio.pause?.();
      try { activeAdhanAudio.currentTime = 0; } catch {}
      activeAdhanAudio.onended = null;
      activeAdhanAudio.onerror = null;
      activeAdhanAudio = null;
    }
    revokeBlobUrl(activeAdhanBlobUrl);
  } catch {}
  activeAdhanBlobUrl = null;
  hideAdhanBanner();
  if (wasActive && !(opts && opts.silent === true)) {
    announceStatus("تم إيقاف الأذان");
  }
}

function cleanupFailedAdhanAudio(audio) {
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
  }
  if (!audio || activeAdhanAudio === audio) {
    activeAdhanAudio = null;
  }
  revokeBlobUrl(activeAdhanBlobUrl);
  activeAdhanBlobUrl = null;
}

function isAutoplayBlockedError(err) {
  if (!err) return false;
  const name = typeof err.name === "string" ? err.name : "";
  const msg = typeof err.message === "string" ? err.message : "";
  return name === "NotAllowedError" || msg.includes("NotAllowedError");
}

async function playAdhanClip(clipIdOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const clipId = clipIdOverride || prefs.soundMode;
  if (!isAdhanClipMode(clipId)) return { played: false, cached: false, reason: "invalid" };
  const clip = ADHAN_CLIPS[clipId];
  const rawName = typeof opts.stationName === "string" ? opts.stationName.trim() : "";
  const label = rawName ? (/^(?:ال)?أذان/.test(rawName) ? rawName : `الأذان — ${rawName}`) : clip.label;
  const stationName = rawName || clip.label;

  stopAdhanPlayback({ silent: true });

  const allowNetwork = opts.allowNetwork !== false;
  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);

  const startAudio = async (srcUrl, blobUrl) => {
    const audio = new AudioCtor(srcUrl);
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = blobUrl;
    const cleanupOnDone = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    audio.onended = cleanupOnDone;
    audio.onerror = cleanupOnDone;
    showAdhanBanner(label, { needsGesture: false, clipId, stationName });
    try {
      await Promise.resolve(typeof audio.play === "function" ? audio.play() : null);
    } catch (err) {
      if (err && typeof err === "object") err._audio = audio;
      throw err;
    }
  };

  if (allowNetwork) {
    const resolvedUrl = resolveAdhanClipUrl(clipId);
    if (!resolvedUrl) {
      hideAdhanBanner();
      return { played: false, cached: false, reason: "unavailable" };
    }
    if (typeof AudioCtor !== "function") {
      const cached = await cacheAdhanClip(clipId).catch(() => false);
      return { played: false, cached, reason: "no-audio-api" };
    }

    try {
      await startAudio(resolvedUrl, null);
      if (isSwControlledPage()) {
        const keepSet = getReferencedAdhanClipIds(coreHooks.getEffectiveAlertPrefs?.() ?? null);
        keepSet.add(clipId);
        schedulePruneUnusedAdhanCache(keepSet);
        return { played: true, cached: true };
      }
      const cached = await cacheAdhanClip(clipId).catch(() => false);
      return { played: true, cached };
    } catch (err) {
      const audio = err && err._audio;
      if (isAutoplayBlockedError(err)) {
        cleanupFailedAdhanAudio(audio);
        showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName });
        const cached = await cacheAdhanClip(clipId).catch(() => false);
        return { played: false, cached, reason: "autoplay-blocked" };
      }
      if (audio && activeAdhanAudio === audio) stopAdhanPlayback();
    }
  }

  const { url, cached, isBlob } = await getCachedAdhanBlobUrl(clipId, { allowNetwork: false });
  if (!url) {
    hideAdhanBanner();
    return { played: false, cached: false, reason: "unavailable" };
  }

  if (typeof AudioCtor !== "function") {
    if (isBlob) revokeBlobUrl(url);
    return { played: false, cached, reason: "no-audio-api" };
  }

  try {
    await startAudio(url, isBlob ? url : null);
    return { played: true, cached };
  } catch (err) {
    cleanupFailedAdhanAudio(err && err._audio);
    showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName });
    return { played: false, cached, reason: "autoplay-blocked" };
  }
}

const ADHAN_STATION_LABELS = Object.freeze({
  subh: "صلاة الصبح",
  shuruq: "صلاة الشروق",
  dhuhr: "صلاة الظهر",
  asr: "صلاة العصر",
  maghrib: "صلاة المغرب",
  isha: "صلاة العشاء",
  imsak: "الإمساك",
  iftar: "الإفطار",
  midnight: "منتصف الليل الشرعي"
});

async function handlePlayAdhanTrigger(prayerId, stationNameOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const triggerOpts = {
    fastingType: typeof opts?.fastingType === "string" ? opts.fastingType : "",
    alertKind: typeof opts?.alertKind === "string" ? opts.alertKind : ""
  };
  const resolvedMode = resolveStationSoundMode(prayerId, prefs, triggerOpts);
  if (resolvedMode === "off") return { played: false, reason: "muted" };
  const defaultLabel = prayerId === "imsak" && triggerOpts.fastingType === "obligatory"
    ? "إمساك الصيام الواجب"
    : (typeof prayerId === "string" && Object.hasOwn(ADHAN_STATION_LABELS, prayerId) ? ADHAN_STATION_LABELS[prayerId] : "");
  const stationName = stationNameOverride || defaultLabel;
  const fromUserGesture = Boolean(opts?.fromUserGesture);
  if (isAdhanClipMode(resolvedMode)) {
    return playAdhanClip(resolvedMode, { fromUserGesture, stationId: prayerId, stationName });
  }
  const played = Boolean(await playAlertChime(resolvedMode, { fromUserGesture, stationName, alertKind: triggerOpts.alertKind }));
  return { played, reason: played ? "chime" : "blocked" };
}

Object.assign(lazyHooks, {
  unlockAlertAudio,
  playAlertChime,
  stopAdhanPlayback,
  handleAdhanBannerPlayClick
});

export {
  ALERT_TONE_PATTERNS,
  getAlertToneNotes,
  unlockAlertAudio,
  playAlertChime,
  isAdhanClipCached,
  pruneUnusedAdhanCache,
  cacheAdhanClip,
  handleAdhanBannerPlayClick,
  isAdhanPlaying,
  stopAdhanPlayback,
  playAdhanClip,
  handlePlayAdhanTrigger
};
