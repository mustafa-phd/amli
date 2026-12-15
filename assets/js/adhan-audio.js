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

let alertAudioCtx = null;
let activeAdhanAudio = null;
let activeAdhanBlobUrl = null;
let activeAdhanClipId = null;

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
    const notes = mode === "tonal"
      ? [
          { freq: 587.33, start: 0.0, dur: 0.34, gain: 0.14, type: "triangle" },
          { freq: 622.25, start: 0.28, dur: 0.34, gain: 0.13, type: "sine" },
          { freq: 739.99, start: 0.58, dur: 0.44, gain: 0.14, type: "triangle" },
          { freq: 783.99, start: 0.96, dur: 0.42, gain: 0.13, type: "sine" },
          { freq: 587.33, start: 1.32, dur: 0.55, gain: 0.12, type: "sine" }
        ]
      : [
          { freq: 523.25, start: 0.0, dur: 0.42, gain: 0.12, type: "sine" },
          { freq: 659.25, start: 0.22, dur: 0.46, gain: 0.11, type: "sine" },
          { freq: 783.99, start: 0.46, dur: 0.62, gain: 0.10, type: "triangle" }
        ];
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

async function isAdhanClipCached(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const match = await cache.match(resolved);
    return Boolean(match);
  } catch {
    return false;
  }
}

async function pruneUnusedAdhanCache(keepClipIds) {
  if (typeof caches === "undefined" || typeof caches.open !== "function") return 0;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    if (!cache || typeof cache.keys !== "function" || typeof cache.delete !== "function") return 0;
    const keepUrls = new Set();
    if (keepClipIds === undefined) {
      const activeIds = getReferencedAdhanClipIds(
        typeof coreHooks.getEffectiveAlertPrefs === "function" ? coreHooks.getEffectiveAlertPrefs() : null
      );
      for (const id of activeIds) {
        const u = resolveAdhanClipUrl(id);
        if (u) keepUrls.add(u);
      }
    } else if (typeof keepClipIds === "string" && keepClipIds) {
      const u = resolveAdhanClipUrl(keepClipIds);
      if (u) keepUrls.add(u);
    } else if (keepClipIds && (Array.isArray(keepClipIds) || keepClipIds instanceof Set)) {
      for (const id of keepClipIds) {
        const u = resolveAdhanClipUrl(id);
        if (u) keepUrls.add(u);
      }
    }
    const keys = await cache.keys();
    let deleted = 0;
    for (const req of keys) {
      const reqUrl = typeof req === "string" ? req : (req && req.url ? req.url : "");
      if (!keepUrls.has(reqUrl)) {
        const ok = await cache.delete(req);
        if (ok) deleted++;
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

async function cacheAdhanClip(clipId) {
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved || typeof caches === "undefined" || typeof caches.open !== "function") return false;
  try {
    const cache = await caches.open(ADHAN_AUDIO_CACHE);
    const keepSet = getReferencedAdhanClipIds(
      typeof coreHooks.getEffectiveAlertPrefs === "function" ? coreHooks.getEffectiveAlertPrefs() : null
    );
    keepSet.add(clipId);
    const existing = await cache.match(resolved);
    if (existing) {
      await pruneUnusedAdhanCache(keepSet);
      return true;
    }
    if (typeof fetch !== "function") return false;
    const res = await fetch(resolved);
    if (!res || !res.ok || res.status !== 200) return false;
    await cache.put(resolved, typeof res.clone === "function" ? res.clone() : res);
    await pruneUnusedAdhanCache(keepSet);
    return true;
  } catch {
    return false;
  }
}

async function getCachedAdhanBlobUrl(clipId, opts = {}) {
  const allowNetwork = opts.allowNetwork !== false;
  const resolved = resolveAdhanClipUrl(clipId);
  if (!resolved) return { url: null, cached: false };
  if (typeof caches !== "undefined" && typeof caches.open === "function") {
    try {
      const cache = await caches.open(ADHAN_AUDIO_CACHE);
      let res = await cache.match(resolved);
      if (!res && allowNetwork) {
        const ok = await cacheAdhanClip(clipId);
        if (ok) res = await cache.match(resolved);
      }
      if (res && typeof res.blob === "function" && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        const blob = await res.blob();
        return { url: URL.createObjectURL(blob), cached: true, isBlob: true };
      }
      if (res) {
        return { url: resolved, cached: true, isBlob: false };
      }
    } catch {}
  }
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
  if (stopBtn) stopBtn.onclick = () => stopAdhanPlayback();
  const closeBtn = $("#adhanBannerCloseBtn");
  if (closeBtn) closeBtn.onclick = () => stopAdhanPlayback();
  const playBtn = $("#adhanBannerPlayBtn");
  if (playBtn) {
    playBtn.onclick = () => handleAdhanBannerPlayClick(playBtn);
  }
  return banner;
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
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.dataset.adhanBanner = "open";
    if (typeof banner.getBoundingClientRect === "function") {
      const h = Math.ceil(banner.getBoundingClientRect().height || 0);
      if (h > 0 && document.documentElement.style && typeof document.documentElement.style.setProperty === "function") {
        document.documentElement.style.setProperty("--adhan-banner-h", `${h + 12}px`);
      }
    }
  }
}

function hideAdhanBanner() {
  const banner = $("#adhanBanner");
  if (banner) banner.hidden = true;
  if (typeof document !== "undefined" && document.documentElement) {
    delete document.documentElement.dataset.adhanBanner;
    if (document.documentElement.style && typeof document.documentElement.style.removeProperty === "function") {
      document.documentElement.style.removeProperty("--adhan-banner-h");
    }
  }
}

function stopAdhanPlayback() {
  try {
    if (activeAdhanAudio) {
      if (typeof activeAdhanAudio.pause === "function") activeAdhanAudio.pause();
      try { activeAdhanAudio.currentTime = 0; } catch {}
      activeAdhanAudio.onended = null;
      activeAdhanAudio.onerror = null;
      activeAdhanAudio = null;
    }
    if (activeAdhanBlobUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(activeAdhanBlobUrl);
    }
  } catch {}
  activeAdhanBlobUrl = null;
  activeAdhanClipId = null;
  hideAdhanBanner();
}

async function playAdhanClip(clipIdOverride, opts = {}) {
  const prefs = coreHooks.getEffectiveAlertPrefs();
  const clipId = clipIdOverride || prefs.soundMode;
  if (!isAdhanClipMode(clipId)) return { played: false, cached: false, reason: "invalid" };
  const clip = ADHAN_CLIPS[clipId];
  const label = opts.stationName ? `الأذان — ${opts.stationName}` : clip.label;

  stopAdhanPlayback();

  const allowNetwork = opts.allowNetwork !== false;
  const { url, cached, isBlob } = await getCachedAdhanBlobUrl(clipId, { allowNetwork });
  if (!url) {
    hideAdhanBanner();
    return { played: false, cached: false, reason: "unavailable" };
  }

  const AudioCtor = (typeof window !== "undefined" && window.Audio) || (typeof globalThis !== "undefined" && globalThis.Audio);
  if (typeof AudioCtor !== "function") {
    if (isBlob && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url);
    }
    return { played: false, cached, reason: "no-audio-api" };
  }

  try {
    const audio = new AudioCtor(url);
    activeAdhanAudio = audio;
    activeAdhanBlobUrl = isBlob ? url : null;
    activeAdhanClipId = clipId;
    audio.onended = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    audio.onerror = () => {
      if (activeAdhanAudio === audio) stopAdhanPlayback();
    };
    showAdhanBanner(label, { needsGesture: false, clipId, stationName: opts.stationName || clip.label });
    const playResult = typeof audio.play === "function" ? audio.play() : null;
    await Promise.resolve(playResult);
    return { played: true, cached };
  } catch {
    showAdhanBanner(`اضغط لتشغيل ${label}`, { needsGesture: true, clipId, stationName: opts.stationName || clip.label });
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
  showAdhanBanner,
  hideAdhanBanner,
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
  showAdhanBanner,
  hideAdhanBanner,
  stopAdhanPlayback,
  playAdhanClip,
  handlePlayAdhanTrigger
};
