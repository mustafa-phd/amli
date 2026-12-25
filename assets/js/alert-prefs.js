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
const DUA_ALERT_STATION_IDS = new Set(["eve_deeds", "morning_deeds", "sahar", "ghuroob", "iftar"]);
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

function resolveAlertKind(stationId, { isPreAlert = false, isHijriOccasion = false, fastingType = "", alertKind = "" } = {}) {
  if (alertKind === "adhan" || alertKind === "prayer" || alertKind === "dua") return alertKind;
  const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
  if (isHijriOccasion || rawId.startsWith("hijri_occ_") || DUA_ALERT_STATION_IDS.has(rawId)) return "dua";
  if (isPreAlert) return "prayer";
  if (OBLIGATORY_CLICK_ADHAN_SET.has(rawId)) return "adhan";
  if (rawId === "imsak" && fastingType === "obligatory") return "adhan";
  return "prayer";
}

function buildStationNotificationCopy({ stationId, stationName, formattedTime, isPreAlert = false, preAlertMinutes = 0, fastingType = "", isHijriOccasion = false }) {
  const pre = Boolean(isPreAlert);
  const preMins = Number(preAlertMinutes) || 0;
  const alertKind = resolveAlertKind(stationId, { isPreAlert: pre, isHijriOccasion, fastingType });
  const title = pre
    ? `إعمالي — تذكير قبل ${stationName}`
    : `إعمالي — ${stationName}`;
  const body = pre
    ? formatPreAlertBody(preMins, stationName, formattedTime)
    : `حان الآن وقت ${stationName} (${formattedTime})`;
  let url = "/";
  if (alertKind === "adhan" && stationId) {
    const qs = stationId === "imsak" && fastingType === "obligatory" ? "&fastingType=obligatory" : "";
    url = `/?playAdhan=${encodeURIComponent(stationId)}${qs}`;
  }
  return { title, body, url, alertKind };
}

function isAdhanClipMode(mode) {
  return Boolean(mode && Object.hasOwn(ADHAN_CLIPS, mode));
}

function resolveStationSoundMode(stationId, prefs, opts = {}) {
  const effective = normalizeAlertPrefs(prefs);
  const kind = resolveAlertKind(stationId, opts);
  if (kind === "adhan") {
    const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
    const canonicalId = rawId === "subh" ? "fajr" : rawId;
    if (OBLIGATORY_ALERT_SOUND_SET.has(canonicalId)) {
      return effective.stationSoundModes[canonicalId] || effective.soundMode;
    }
    return effective.soundMode;
  }
  if (effective.soundMode === "off") return "off";
  if (kind === "dua") return "dua";
  return isAdhanClipMode(effective.soundMode) ? "prayer" : effective.soundMode;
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
  DUA_ALERT_STATION_IDS,
  VALID_PRE_ALERT_OFFSETS,
  formatPreAlertBody,
  resolveAlertKind,
  buildStationNotificationCopy,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
};
