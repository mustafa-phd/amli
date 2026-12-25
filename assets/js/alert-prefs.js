import {
  normalizeAlertPrefs,
  OBLIGATORY_ALERT_SOUND_KEYS
} from "./state.js";

const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});
const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.hasOwn(ADHAN_CLIPS, mode));
}

function resolveStationSoundMode(stationId, prefs, { isPreAlert = false } = {}) {
  const effective = normalizeAlertPrefs(prefs);
  if (!isPreAlert) {
    const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
    const canonicalId = rawId === "subh" ? "fajr" : rawId;
    if (OBLIGATORY_ALERT_SOUND_SET.has(canonicalId)) {
      return effective.stationSoundModes[canonicalId] || effective.soundMode;
    }
  }
  // Pre-alerts and non-prayer stations (shuruq, imsak, midnight, extra stations): clamp Adhan clips to soft chime
  if (effective.soundMode === "off") return "off";
  return isAdhanClipMode(effective.soundMode) ? "soft" : effective.soundMode;
}

function getReferencedAdhanClipIds(prefs) {
  const effective = normalizeAlertPrefs(prefs);
  const ids = new Set();
  if (isAdhanClipMode(effective.soundMode)) ids.add(effective.soundMode);
  for (const mode of Object.values(effective.stationSoundModes)) {
    if (isAdhanClipMode(mode)) ids.add(mode);
  }
  return ids;
}

export {
  ADHAN_AUDIO_CACHE,
  ADHAN_CLIPS,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
};
