// Lazy ES module: adhan-audio
// Alert chime, Adhan audio playback, banner UI, and audio cache helpers (extracted from core-app.js)

import {
  $,
  coreHooks,
  lazyHooks,
  ADHAN_CLIPS,
  ADHAN_AUDIO_CACHE,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
} from "./state.js";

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
    if (!alertAudioCtx || alertAudioCtx.state === "closed") {
      alertAudioCtx = new AudioCtx();
    }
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

function playAlertChime(modeOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const mode = modeOverride || prefs.soundMode;
  if (mode === "off") return false;
  try {
    const ctx = getOrCreateAlertAudioContext();
    if (!ctx || typeof ctx.createOscillator !== "function" || typeof ctx.createGain !== "function") return false;
    if (ctx.state === "suspended") {
      if (opts && opts.fromUserGesture && typeof ctx.resume === "function") {
        Promise.resolve(ctx.resume()).catch(() => {});
      } else {
        const label = opts && opts.stationName ? `تنبيه ${opts.stationName}` : "تنبيه وقت الصلاة";
        showAdhanBanner(`اضغط لتشغيل ${label}`, {
          needsGesture: true,
          clipId: mode,
          stationName: (opts && opts.stationName) || ""
        });
        return false;
      }
    }
    const baseTime = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
    const notes = mode === "tonal" ? TONAL_NOTES : CHIME_NOTES;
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
  const { cached } = await fetchAndCacheAdhanClip(clipId);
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
  banner = document.createElement("div");
  banner.className = "adhan-banner";
  banner.id = "adhanBanner";
  banner.setAttribute("role", "status");
  banner.setAttribute("aria-live", "polite");
  banner.hidden = true;
  banner.innerHTML =
    '<div class="adhan-banner-info">' +
      '<svg class="ms s18" aria-hidden="true"><use href="#ic-mosque"/></svg>' +
      '<span class="adhan-banner-text" id="adhanBannerText">الأذان</span>' +
    '</div>' +
    '<div class="adhan-banner-actions">' +
      '<button type="button" class="btn sl adhan-banner-btn" id="adhanBannerPlayBtn" hidden><svg class="ms s16" aria-hidden="true"><use href="#ic-play_circle"/></svg><span>تشغيل</span></button>' +
      '<button type="button" class="btn tonal sl adhan-banner-btn" id="adhanStopBtn"><svg class="ms s16" aria-hidden="true"><use href="#ic-notifications_off"/></svg><span>إيقاف</span></button>' +
      '<button type="button" class="icon-btn sl adhan-banner-close" id="adhanBannerCloseBtn" aria-label="إغلاق شريط الأذان"><svg class="ms s16" aria-hidden="true"><use href="#ic-close"/></svg></button>' +
    '</div>';
  document.body.appendChild(banner);
  const stopBtn = $("#adhanStopBtn");
  if (stopBtn) stopBtn.onclick = stopAdhanPlayback;
  const closeBtn = $("#adhanBannerCloseBtn");
  if (closeBtn) closeBtn.onclick = stopAdhanPlayback;
  const playBtn = $("#adhanBannerPlayBtn");
  if (playBtn) playBtn.onclick = () => handleAdhanBannerPlayClick(playBtn);
  return banner;
}

function cancelAdhanBannerMeasure() {
  if (adhanBannerMeasureRafId !== null) {
    if (typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(adhanBannerMeasureRafId);
    }
    adhanBannerMeasureRafId = null;
  }
}

function showAdhanBanner(text, opts = {}) {
  coreHooks.ensureOverlaysCss?.();
  const banner = ensureAdhanBanner();
  if (!banner) return;
  const textEl = $("#adhanBannerText");
  const playBtn = $("#adhanBannerPlayBtn");
  const stopBtn = $("#adhanStopBtn");
  if (textEl) textEl.textContent = text || "الأذان";
  if (playBtn) {
    playBtn.hidden = !opts.needsGesture;
    playBtn.dataset.clipId = opts.clipId || "";
    playBtn.dataset.stationName = opts.stationName || "";
  }
  if (stopBtn) stopBtn.hidden = Boolean(opts.needsGesture);
  banner.hidden = false;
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
}

function hideAdhanBanner() {
  cancelAdhanBannerMeasure();
  const banner = $("#adhanBanner");
  if (banner) banner.hidden = true;
  const docEl = typeof document !== "undefined" ? document.documentElement : null;
  if (docEl) {
    delete docEl.dataset.adhanBanner;
    docEl.style?.removeProperty?.("--adhan-banner-h");
  }
}

function stopAdhanPlayback() {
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
  const label = opts.stationName ? `الأذان — ${opts.stationName}` : clip.label;
  const stationName = opts.stationName || clip.label;

  stopAdhanPlayback();

  const allowNetwork = opts.allowNetwork !== false;
  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);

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

    let audio = null;
    let cachePromise = null;
    try {
      audio = new AudioCtor(resolvedUrl);
      activeAdhanAudio = audio;
      activeAdhanBlobUrl = null;
      const cleanupOnDone = () => {
        if (activeAdhanAudio === audio) stopAdhanPlayback();
      };
      audio.onended = cleanupOnDone;
      audio.onerror = cleanupOnDone;
      showAdhanBanner(label, { needsGesture: false, clipId, stationName });
      const playResult = typeof audio.play === "function" ? audio.play() : null;
      cachePromise = cacheAdhanClip(clipId).catch(() => false);
      await Promise.resolve(playResult);
      const cached = await cachePromise;
      return { played: true, cached };
    } catch (err) {
      if (!cachePromise) cachePromise = cacheAdhanClip(clipId).catch(() => false);
      if (isAutoplayBlockedError(err)) {
        if (audio && activeAdhanAudio === audio) {
          activeAdhanAudio = null;
          audio.onended = null;
          audio.onerror = null;
        }
        showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName });
        const cached = await cachePromise;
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
    const audio = new AudioCtor(url);
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = isBlob ? url : null;
    const cleanupOnDone = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    audio.onended = cleanupOnDone;
    audio.onerror = cleanupOnDone;
    showAdhanBanner(label, { needsGesture: false, clipId, stationName });
    const playResult = typeof audio.play === "function" ? audio.play() : null;
    await Promise.resolve(playResult);
    return { played: true, cached };
  } catch {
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

async function handlePlayAdhanTrigger(prayerId, stationNameOverride) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const resolvedMode = resolveStationSoundMode(prayerId, prefs);
  if (resolvedMode === "off") return { played: false, reason: "muted" };
  const stationName = stationNameOverride || (typeof prayerId === "string" && Object.hasOwn(ADHAN_STATION_LABELS, prayerId) ? ADHAN_STATION_LABELS[prayerId] : "");
  if (isAdhanClipMode(resolvedMode)) {
    return playAdhanClip(resolvedMode, { fromUserGesture: true, stationId: prayerId, stationName });
  }
  const played = playAlertChime(resolvedMode, { fromUserGesture: true, stationName });
  return { played, reason: played ? "chime" : "blocked" };
}

Object.assign(lazyHooks, {
  unlockAlertAudio,
  playAlertChime,
  stopAdhanPlayback,
  handleAdhanBannerPlayClick
});

export {
  unlockAlertAudio,
  playAlertChime,
  isAdhanClipCached,
  pruneUnusedAdhanCache,
  cacheAdhanClip,
  handleAdhanBannerPlayClick,
  stopAdhanPlayback,
  playAdhanClip,
  handlePlayAdhanTrigger
};
