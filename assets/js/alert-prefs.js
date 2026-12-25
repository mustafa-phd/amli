import {
  formatArCount,
  normalizeAlertPrefs,
  OBLIGATORY_ALERT_SOUND_KEYS,
  VALID_PRE_ALERT_MINUTES
} from "./state.js";

const ADHAN_AUDIO_CACHE = "amli-audio-v2";
const ADHAN_CLIPS = Object.freeze({
  adhan_najaf: Object.freeze({ id: "adhan_najaf", label: "أذان النجف (مقام البيات)", url: "./assets/audio/adhan-najaf.mp3" }),
  adhan_hijaz: Object.freeze({ id: "adhan_hijaz", label: "أذان الحجاز (مقام الحجاز)", url: "./assets/audio/adhan-hijaz.mp3" }),
  adhan_mashhad: Object.freeze({ id: "adhan_mashhad", label: "أذان مشهد (مقام الصبا)", url: "./assets/audio/adhan-mashhad.mp3" })
});
const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const VALID_PRE_ALERT_OFFSETS = Object.freeze(
  Array.from(VALID_PRE_ALERT_MINUTES).filter(n => n > 0).sort((a, b) => a - b)
);

const PUSH_STATIONS = Object.freeze([
  Object.freeze({ id: "subh", prefKey: "fajr", name: "صلاة الصبح", source: "pt", prop: "fajr", isAdhan: true }),
  Object.freeze({ id: "shuruq", prefKey: "shuruq", name: "الشروق", source: "pt", prop: "sunrise", isAdhan: false }),
  Object.freeze({ id: "dhuhr", prefKey: "dhuhr", name: "صلاة الظهر", source: "pt", prop: "dhuhr", isAdhan: true }),
  Object.freeze({ id: "asr", prefKey: "asr", name: "صلاة العصر", source: "pt", prop: "asr", isAdhan: true }),
  Object.freeze({ id: "maghrib", prefKey: "maghrib", name: "صلاة المغرب", source: "pt", prop: "maghrib", isAdhan: true }),
  Object.freeze({ id: "isha", prefKey: "isha", name: "صلاة العشاء", source: "pt", prop: "isha", isAdhan: true }),
  Object.freeze({ id: "midnight", prefKey: "midnight", name: "منتصف الليل الشرعي", source: "sunnah", prop: "middleOfTheNight", isAdhan: false }),
  Object.freeze({ id: "layl", prefKey: "nightPrayer", name: "صلاة الليل", source: "sunnah", prop: "nightPrayer", isAdhan: false })
]);

const PUSH_STATION_BY_ID = new Map(PUSH_STATIONS.map(st => [st.id, st]));

const DIRECT_ALERT_PREF_MAP = Object.freeze({
  subh: "fajr",
  shuruq: "shuruq",
  dhuhr: "dhuhr",
  asr: "asr",
  maghrib: "maghrib",
  isha: "isha",
  imsak: "imsak",
  iftar: "iftar",
  midnight: "midnight",
  layl: "nightPrayer"
});

const PRE_ALERT_MINUTE_FORMS = Object.freeze({
  one: "دقيقة واحدة",
  two: "دقيقتين",
  few: "دقائق",
  many: "دقيقة",
  other: "دقيقة"
});

function formatPreAlertBody(preAlertMinutes, stationName, formattedTime) {
  return `بعد ${formatArCount(preAlertMinutes, PRE_ALERT_MINUTE_FORMS)} يحين وقت ${stationName} (${formattedTime})`;
}

function buildStationNotificationCopy({ stationId, stationName, formattedTime, isPreAlert = false, preAlertMinutes = 0 }) {
  const pre = Boolean(isPreAlert);
  const preMins = Number(preAlertMinutes) || 0;
  const title = pre
    ? `مفاتيح الجنان — تذكير قبل ${stationName}`
    : `مفاتيح الجنان — ${stationName}`;
  const body = pre
    ? formatPreAlertBody(preMins, stationName, formattedTime)
    : `حان الآن وقت ${stationName} (${formattedTime})`;
  const url = !pre && OBLIGATORY_CLICK_ADHAN_SET.has(stationId)
    ? `/?playAdhan=${encodeURIComponent(stationId)}`
    : "/";
  return { title, body, url };
}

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
  PUSH_STATIONS,
  PUSH_STATION_BY_ID,
  DIRECT_ALERT_PREF_MAP,
  OBLIGATORY_CLICK_ADHAN_SET,
  VALID_PRE_ALERT_OFFSETS,
  formatPreAlertBody,
  buildStationNotificationCopy,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
};
