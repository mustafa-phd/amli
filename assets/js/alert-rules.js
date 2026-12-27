// Domain module: Alert scheduling, Hijri occasion payloads, Adhan/sound mode & timed-deed trigger rules (shared by browser & Worker).
import {
  isValidDateObj,
  HIJRI_MONTHS,
  OBLIGATORY_ALERT_SOUND_KEYS,
  VALID_PRE_ALERT_MINUTES,
  normalizeAlertPrefs,
  formatArCount,
  ADHAN_CLIPS,
  monthLen,
  normAr,
  resolveBaseAnchorDate,
  resolvePrayerTriggerStartOffset
} from "./state.js";

const OBLIGATORY_ALERT_SOUND_SET = new Set(OBLIGATORY_ALERT_SOUND_KEYS);
const OBLIGATORY_CLICK_ADHAN_SET = new Set(["subh", ...OBLIGATORY_ALERT_SOUND_KEYS]);
const EXCUSED_MUTE_STATION_IDS = new Set([...OBLIGATORY_CLICK_ADHAN_SET, "imsak", "iftar"]);
const DUA_ALERT_STATION_IDS = new Set(["eve_deeds", "morning_deeds", "sahar", "ghuroob", "iftar"]);
const VALID_PRE_ALERT_OFFSETS = Object.freeze(
  Array.from(VALID_PRE_ALERT_MINUTES).filter(n => n > 0).sort((a, b) => a - b)
);

const HIJRI_OCCASION_TITLE = "تذكير بمناسبة هجرية — إعمالي";

function formatNotificationTitle(title, fallback = "إعمالي") {
  const clean = typeof title === "string" ? title.trim() : "";
  if (!clean || clean === "إعمالي") return fallback;
  if (clean.endsWith("— إعمالي") || clean.endsWith("- إعمالي")) return clean;
  return `${clean} — إعمالي`;
}

function isClockStandaloneTimedDeed(item) {
  if (!item || typeof item !== "object") return false;
  if (item.isStandaloneTimed === true) return true;
  if (item.schedule_mode !== "timed" || !item.execution_window || !item.id || !item.title) return false;
  const ew = item.execution_window;
  if (ew.is_eve === true) return false;
  if (Number.isInteger(ew.day_hour) && ew.day_hour >= 1 && ew.day_hour <= 12) return true;
  if (normAr(item.title) === "صلاه الوصيه") return true;
  if (
    ew.start_anchor === "sunrise" &&
    typeof ew.end_anchor === "string" &&
    ew.end_anchor.trim() &&
    ew.end_anchor !== "sunrise"
  ) {
    return true;
  }
  return false;
}

const MAJOR_HIJRI_OCCASION_MAP = new Map([
  [1, 1, "day", "رأس السنة الهجرية"],
  [1, 10, "day", "يوم عاشوراء — شهادة الإمام الحسين عليه السلام"],
  [2, 20, "day", "أربعينية الإمام الحسين عليه السلام"],
  [3, 17, "day", "المولد النبوي الشريف ومولد الإمام الصادق عليه السلام"],
  [6, 20, "day", "ولادة السيدة فاطمة الزهراء عليها السلام"],
  [7, 13, "day", "ولادة الإمام علي بن أبي طالب عليه السلام"],
  [7, 27, "day", "يوم المبعث النبوي الشريف"],
  [8, 15, "eve", "ليلة النصف من شعبان — ولادة الإمام المهدي عجل الله فرجه"],
  [9, 1, "eve", "حلول شهر رمضان المبارك"],
  [9, 19, "eve", "ليلة القدر الأولى"],
  [9, 21, "eve", "ليلة القدر الثانية وشهادة الإمام علي عليه السلام"],
  [9, 23, "eve", "ليلة القدر الثالثة"],
  [10, 1, "day", "عيد الفطر المبارك"],
  [11, 25, "day", "يوم دحو الأرض"],
  [12, 9, "day", "يوم عرفة"],
  [12, 10, "day", "عيد الأضحى المبارك"],
  [12, 18, "day", "عيد الغدير الأغر"],
  [12, 24, "day", "يوم المباهلة"]
].map(([month, day, phase, name]) => [`${month}-${day}`, { month, day, phase, name }]));

function buildHijriOccasionFocusUrl(occasionKey, occasionPhase) {
  const key = typeof occasionKey === "string" ? occasionKey.trim() : "";
  const phase = occasionPhase === "eve" || occasionPhase === "day" ? occasionPhase : "";
  if (!key && !phase) return "/?focus=daily-deeds";
  const params = new URLSearchParams();
  params.set("focus", "occasion");
  if (key) params.set("occ", key);
  if (phase) params.set("phase", phase);
  return `/?${params.toString()}`;
}

function hasHijriOccasionForPair(dayHijri, nextNightHijri) {
  const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") return true;
  const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  return Boolean(eveOcc && eveOcc.phase === "eve");
}

function resolveHijriOccasionsForDay({ dayHijri = null, nextNightHijri = null, pt = null } = {}) {
  if (!pt) return [];
  const out = [];
  const dayOcc = dayHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${dayHijri.month}-${dayHijri.day}`);
  if (dayOcc && dayOcc.phase === "day") {
    const time = isValidDateObj(pt.sunrise)
      ? new Date(pt.sunrise.getTime() + 30 * 60000)
      : (isValidDateObj(pt.fajr) ? new Date(pt.fajr.getTime() + 60 * 60000) : null);
    if (isValidDateObj(time)) {
      out.push({
        id: `hijri_occ_${dayOcc.month}_${dayOcc.day}`,
        month: dayOcc.month,
        day: dayOcc.day,
        occasionKey: `${dayOcc.month}-${dayOcc.day}`,
        occasionPhase: "day",
        name: dayOcc.name,
        time,
        isEve: false,
        nightStart: null
      });
    }
  }
  const eveOcc = nextNightHijri && MAJOR_HIJRI_OCCASION_MAP.get(`${nextNightHijri.month}-${nextNightHijri.day}`);
  if (eveOcc && eveOcc.phase === "eve" && isValidDateObj(pt.maghrib)) {
    out.push({
      id: `hijri_occ_${eveOcc.month}_${eveOcc.day}`,
      month: eveOcc.month,
      day: eveOcc.day,
      occasionKey: `${eveOcc.month}-${eveOcc.day}`,
      occasionPhase: "eve",
      name: eveOcc.name,
      time: new Date(pt.maghrib.getTime() + 15 * 60000),
      isEve: true,
      nightStart: pt.maghrib
    });
  }
  return out;
}

function buildHijriOccasionNotificationPayload({
  stationId = "",
  stationName = "",
  month = 0,
  day = 0,
  occasionKey = "",
  occasionPhase = ""
} = {}) {
  let occMonth = Number(month) || 0;
  let occDay = Number(day) || 0;
  let occ = null;
  if ((!occMonth || !occDay) && typeof stationId === "string") {
    const m = /^hijri_occ_(\d+)_(\d+)$/.exec(stationId);
    if (m) {
      occMonth = Number(m[1]);
      occDay = Number(m[2]);
    }
  }
  if ((!occMonth || !occDay) && typeof occasionKey === "string") {
    const m = /^(\d+)-(\d+)$/.exec(occasionKey.trim());
    if (m) {
      occMonth = Number(m[1]);
      occDay = Number(m[2]);
    }
  }
  if (occMonth > 0 && occDay > 0) {
    occ = MAJOR_HIJRI_OCCASION_MAP.get(`${occMonth}-${occDay}`) || null;
    if (occ) {
      occMonth = occ.month;
      occDay = occ.day;
    }
  }
  const resolvedKey = (typeof occasionKey === "string" && occasionKey.trim())
    || (occMonth > 0 && occDay > 0 ? `${occMonth}-${occDay}` : "");
  const resolvedPhase = (occasionPhase === "eve" || occasionPhase === "day")
    ? occasionPhase
    : (occ?.phase || "day");
  const resolvedName = (typeof stationName === "string" && stationName.trim())
    ? stationName.trim()
    : (occ?.name || "");
  const monthName = occMonth >= 1 && occMonth <= 12 ? (HIJRI_MONTHS[occMonth - 1] || "") : "";
  const dateLabel = occDay > 0 && monthName ? `${occDay} ${monthName}` : "";
  const body = dateLabel
    ? `${resolvedName} (${dateLabel}) — اضغط لاستعراض الأعمال المستحبة`
    : `${resolvedName} — اضغط لاستعراض الأعمال المستحبة`;
  return {
    title: HIJRI_OCCASION_TITLE,
    body,
    url: buildHijriOccasionFocusUrl(resolvedKey, resolvedPhase),
    occasionKey: resolvedKey,
    occasionPhase: resolvedPhase,
    dateLabel,
    alertKind: "dua"
  };
}

const NAWAFIL_ALERT_STATION_IDS = Object.freeze(["nafila_fajr", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "watira"]);
const NAWAFIL_TIMED_DEED_IDS = Object.freeze([503]);
const NAWAFIL_TIMED_DEED_ID_SET = new Set(NAWAFIL_TIMED_DEED_IDS);
const REMOVED_PUSH_STATION_IDS = Object.freeze(["midnight", "ghufayla"]);

const NIGHT_PRAYER_TIMED_DEED_RE = /صلاه\s+(?:الليل|الوتر|وتر|الشفع|التهجد)(?=\s|$)|نافله\s+الليل(?=\s|$)|(?:في|بعد)\s+(?:سجده|قنوت|ركوع)\s+صلاه\s+(?:الليل|الوتر|وتر)(?=\s|$)/;
const NAFILAH_TIMED_DEED_RE = /(?:^|\s)(?:نافله|الوتيره|صلاه\s+الوصيه)(?=\s|$)/;

const TIMED_DEED_ALERT_TARGETS = Object.freeze({
  nightPrayer: Object.freeze({ prefKey: "nightPrayer", topicStationId: "layl", slotPrefix: "deeds_slot_layl_" }),
  nawafil: Object.freeze({ prefKey: "nawafil", topicStationId: "nawafil", slotPrefix: "deeds_slot_nawafil_" }),
  extraStations: Object.freeze({ prefKey: "extraStations", topicStationId: "deeds", slotPrefix: "deeds_slot_" })
});

function extractTimedDeedNumericId(item) {
  if (!item || typeof item !== "object") return NaN;
  for (const raw of [item.deedId, item.rawItem?.id, item.id]) {
    if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
    if (typeof raw === "string") {
      const m = raw.trim().match(/^(?:m-|deed_)?(\d+)(?:_|$)/);
      if (m) return Number(m[1]);
    }
  }
  return NaN;
}

function resolveTimedDeedAlertTarget(itemOrTitle) {
  if (NAWAFIL_TIMED_DEED_ID_SET.has(extractTimedDeedNumericId(itemOrTitle))) {
    return TIMED_DEED_ALERT_TARGETS.nawafil;
  }
  const title = typeof itemOrTitle === "string"
    ? itemOrTitle
    : (itemOrTitle?.title || itemOrTitle?.name || "");
  if (title) {
    const normalized = normAr(title);
    if (NIGHT_PRAYER_TIMED_DEED_RE.test(normalized)) return TIMED_DEED_ALERT_TARGETS.nightPrayer;
    if (NAFILAH_TIMED_DEED_RE.test(normalized)) return TIMED_DEED_ALERT_TARGETS.nawafil;
  }
  return TIMED_DEED_ALERT_TARGETS.extraStations;
}

const PUSH_STATIONS = Object.freeze([
  Object.freeze({ id: "subh", prefKey: "fajr", name: "صلاة الصبح", source: "pt", prop: "fajr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "shuruq", prefKey: "shuruq", name: "الشروق", source: "computed", prop: "shuruq", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "dhuhr", prefKey: "dhuhr", name: "صلاة الظهر", source: "pt", prop: "dhuhr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "asr", prefKey: "asr", name: "صلاة العصر", source: "pt", prop: "asr", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "maghrib", prefKey: "maghrib", name: "صلاة المغرب", source: "pt", prop: "maghrib", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "isha", prefKey: "isha", name: "صلاة العشاء", source: "pt", prop: "isha", isAdhan: true, supportsPreAlert: true }),
  Object.freeze({ id: "layl", prefKey: "nightPrayer", name: "صلاة الليل", source: "sunnah", prop: "nightPrayer", isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "imsak", prefKey: "imsak", recTopicStationId: "imsak_rec", name: "الإمساك", source: "fasting", prop: "fajr", offsetMinutes: -10, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "iftar", prefKey: "iftar", recTopicStationId: "iftar_rec", name: "الإفطار", source: "fasting", prop: "maghrib", offsetMinutes: 0, isAdhan: false, supportsPreAlert: true }),
  Object.freeze({ id: "nafila_fajr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة الفجر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_dhuhr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة الظهر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_asr", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة العصر", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "nafila_maghrib", prefKey: "nawafil", topicStationId: "nawafil", name: "نافلة المغرب", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "watira", prefKey: "nawafil", topicStationId: "nawafil", name: "صلاة الوتيرة", source: "nafila", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "deeds", prefKey: "extraStations", name: "الأعمال المستحبة", source: "deeds", isAdhan: false, supportsPreAlert: false }),
  Object.freeze({ id: "hijri_occasion", prefKey: "hijriOccasions", name: "المناسبات الهجرية", source: "hijri", isAdhan: false, supportsPreAlert: false })
]);

function getDeedSlotMinute(ms) {
  return Math.floor(Math.round(ms / 1000) / 60);
}

function getDeedSlotKey(fireDateOrMs) {
  const ms = fireDateOrMs instanceof Date ? fireDateOrMs.getTime() : Number(fireDateOrMs);
  if (!Number.isFinite(ms)) return "";
  return String(getDeedSlotMinute(ms));
}

function isNocturnalAnchor(anchor) {
  return anchor === "sunset" || anchor === "maghrib" || anchor === "last_third" || anchor === "midnight";
}

function isNocturnalWindowAnchor(startAnchor, endAnchor) {
  return startAnchor === "maghrib"
    || startAnchor === "isha"
    || startAnchor === "midnight"
    || startAnchor === "last_third"
    || (startAnchor === "sunset" && endAnchor === "next_fajr");
}

function matchesHijriDateSpec(spec, h, mLen, dow) {
  if (!spec || !h) return false;
  if (Number.isInteger(spec.hijri_month) && h.month !== spec.hijri_month) return false;
  if (Array.isArray(spec.weekdays)) {
    if (!Number.isInteger(dow) || !spec.weekdays.includes(dow)) return false;
    if (Number.isInteger(spec.weekday_occurrence)) {
      return Math.floor((h.day - 1) / 7) + 1 === spec.weekday_occurrence;
    }
    return true;
  }
  if (spec.all_month === true) return Number.isInteger(spec.hijri_month) && h.month === spec.hijri_month;
  if (spec.hijri_last_day === true) return Number.isInteger(mLen) && h.day === mLen;
  if (Number.isInteger(spec.hijri_day)) return h.day === spec.hijri_day;
  if (Array.isArray(spec.hijri_days)) return spec.hijri_days.includes(h.day);
  if (spec.hijri_day_range && typeof spec.hijri_day_range === "object") {
    const start = Number(spec.hijri_day_range.start);
    const end = Number(spec.hijri_day_range.end);
    return Number.isFinite(start) && Number.isFinite(end) && h.day >= start && h.day <= end;
  }
  return false;
}

function matchesHijriDateList(list, h, mLen, dow) {
  if (!Array.isArray(list) || !list.length || !h) return false;
  for (let i = 0; i < list.length; i++) {
    if (matchesHijriDateSpec(list[i], h, mLen, dow)) return true;
  }
  return false;
}

function resolveTimedDeedFireTimesForItem(it, pt, sunnah, { matchDay = true, matchNight = true, civilDow = null, nightDow = null } = {}) {
  const ew = it?.execution_window;
  if (!ew || !pt) return [];
  const out = [];
  visitTimedDeedFireTimesMs(
    it,
    ew,
    pt,
    sunnah,
    matchDay,
    matchNight,
    civilDow,
    nightDow,
    (_item, fireMs, slotMin, triggerKey, isNight) => {
      const date = new Date(fireMs);
      if (!isValidDateObj(date)) return;
      const slotKey = String(slotMin);
      out.push({ time: date, slotKey, triggerKey: String(triggerKey || slotKey), isNight: Boolean(isNight) });
    },
    true
  );
  return out;
}

function resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen) {
  if (!ew || typeof ew !== "object") return 0;
  let mask = 0;
  const rec = ew.recurrence;
  if (rec === "daily") {
    return 3;
  }
  if (rec === "weekly") {
    const ewPhase = ew.phase || (ew.is_eve === true ? "night" : (ew.include_eve === true ? "both" : "day"));
    const hasWeekdays = Array.isArray(ew.weekdays) && ew.weekdays.length > 0;
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    if (ewPhase === "day" || ewPhase === "both") {
      if (
        (Number.isInteger(civilDow) && hasWeekdays && ew.weekdays.includes(civilDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, dayHijri, resolvedDayMLen, civilDow))
      ) {
        mask |= 1;
      }
    }
    if (ewPhase === "night" || ewPhase === "both" || ew.is_eve === true) {
      if (
        (Number.isInteger(resolvedNightDow) && hasWeekdays && ew.weekdays.includes(resolvedNightDow)) ||
        (hasDates && matchesHijriDateList(ew.dates, nextNightHijri, resolvedNightMLen, resolvedNightDow))
      ) {
        mask |= 2;
      }
    }
    return mask;
  }
  if (rec === "monthly" || rec === "annual") {
    const hasDates = Array.isArray(ew.dates) && ew.dates.length > 0;
    const isEveOnly = ew.is_eve === true || ew.phase === "night" || (
      ew.include_eve !== true &&
      ew.phase !== "both" &&
      ew.phase !== "day" &&
      ew.is_eve !== false &&
      isNocturnalAnchor(ew.start_anchor)
    );
    const includeEve = !isEveOnly && (ew.include_eve === true || ew.phase === "both");
    const hasExplicitEveDates = Array.isArray(ew.eve_dates) && ew.eve_dates.length > 0;
    if (!isEveOnly) {
      const matchedDay = hasDates
        ? matchesHijriDateList(ew.dates, dayHijri, resolvedDayMLen, civilDow)
        : matchesHijriDateSpec(ew, dayHijri, resolvedDayMLen, civilDow);
      if (matchedDay) mask |= 1;
    }
    if (hasExplicitEveDates) {
      if (matchesHijriDateList(ew.eve_dates, nextNightHijri, resolvedNightMLen, resolvedNightDow)) {
        mask |= 2;
      }
    } else if (isEveOnly || includeEve) {
      const matchedNight = hasDates
        ? matchesHijriDateList(ew.dates, nextNightHijri, resolvedNightMLen, resolvedNightDow)
        : matchesHijriDateSpec(ew, nextNightHijri, resolvedNightMLen, resolvedNightDow);
      if (matchedNight) mask |= 2;
    }
  }
  return mask;
}

function resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen) {
  return [
    Number.isInteger(dayMonthLen) ? dayMonthLen : (dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30),
    Number.isInteger(nightMonthLen) ? nightMonthLen : (nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30)
  ];
}

function resolveTimedDeedPhaseMatch(ew, { dayHijri = null, nextNightHijri = null, civilDow = null, nightDow = null, dayMonthLen = null, nightMonthLen = null } = {}) {
  if (!ew || typeof ew !== "object") return { matchDay: false, matchNight: false };
  const resolvedNightDow = Number.isInteger(nightDow) ? nightDow : (Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null);
  const [resolvedDayMLen, resolvedNightMLen] = resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen);
  const mask = resolveTimedDeedPhaseMask(ew, dayHijri, nextNightHijri, civilDow, resolvedNightDow, resolvedDayMLen, resolvedNightMLen);
  return { matchDay: (mask & 1) !== 0, matchNight: (mask & 2) !== 0 };
}

function visitTimedDeedFireTimesMs(it, ew, pt, sunnah, matchDay, matchNight, civilDow, nightDow, onTrigger, includeMeta = false) {
  const emitTrigger = (fireMs, triggerKey, isNight) => {
    if (!Number.isFinite(fireMs)) return;
    const slotMin = getDeedSlotMinute(fireMs);
    if (includeMeta) onTrigger(it, fireMs, slotMin, triggerKey, isNight);
    else onTrigger(it, fireMs, slotMin);
  };

  if (ew.start_anchor === "day_hour" && Number.isInteger(ew.day_hour)) {
    if (matchDay && isValidDateObj(pt.sunrise) && isValidDateObj(pt.sunset)) {
      const sunriseMs = pt.sunrise.getTime();
      const daySpanMs = Math.max(3600000, pt.sunset.getTime() - sunriseMs);
      const hrIdx = Math.max(0, Math.min(11, ew.day_hour - 1));
      const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
      emitTrigger(sunriseMs + hrIdx * (daySpanMs / 12) + off * 60000, `dh${ew.day_hour}`, false);
    }
    return;
  }

  if (Array.isArray(ew.prayer_triggers) && ew.prayer_triggers.length > 0) {
    const offMs = resolvePrayerTriggerStartOffset(ew) * 60000;
    for (let i = 0; i < ew.prayer_triggers.length; i++) {
      const trig = ew.prayer_triggers[i];
      const isNightTrig = trig === "maghrib" || trig === "isha";
      if (isNightTrig ? !matchNight : !matchDay) continue;
      const base = resolveBaseAnchorDate(trig, pt, sunnah);
      if (base) emitTrigger(base.getTime() + offMs, trig, isNightTrig);
    }
    return;
  }

  if (Array.isArray(ew.windows) && ew.windows.length > 0) {
    for (let i = 0; i < ew.windows.length; i++) {
      const w = ew.windows[i];
      if (!w || !w.start_anchor) continue;
      if (w.phase === "night" && !matchNight) continue;
      if (w.phase === "day" && !matchDay) continue;
      const isNightWin = w.phase === "night" || isNocturnalWindowAnchor(w.start_anchor, w.end_anchor);
      if (Array.isArray(w.weekdays) && w.weekdays.length > 0) {
        const refDow = isNightWin ? nightDow : civilDow;
        if (Number.isInteger(refDow) && !w.weekdays.includes(refDow)) continue;
      }
      const base = resolveBaseAnchorDate(w.start_anchor, pt, sunnah);
      if (base) {
        const off = Number.isInteger(w.start_offset_mins) ? w.start_offset_mins : 0;
        emitTrigger(base.getTime() + off * 60000, `${w.start_anchor}_${i}`, isNightWin);
      }
    }
    return;
  }

  const isEveAnchor = ew.is_eve === true || ew.phase === "night";
  const isNightDefault = isEveAnchor || isNocturnalWindowAnchor(ew.start_anchor, ew.end_anchor);
  if (isNightDefault ? !matchNight : !matchDay) return;
  const anchor = (isEveAnchor && ew.start_anchor !== "last_third" && ew.start_anchor !== "maghrib" && ew.start_anchor !== "isha" && ew.start_anchor !== "midnight")
    ? "sunset"
    : ew.start_anchor;
  const base = resolveBaseAnchorDate(anchor, pt, sunnah);
  if (base) {
    const off = Number.isInteger(ew.start_offset_mins) ? ew.start_offset_mins : 0;
    emitTrigger(base.getTime() + off * 60000, anchor || "deed", isNightDefault);
  }
}

function traverseTimedDeedTriggersForDay(dayOpts, onTrigger, includeMeta = false, onItemDone = null) {
  if (!dayOpts || typeof onTrigger !== "function") return;
  const { items, schedule, dayHijri, nextNightHijri, civilDow, dayMonthLen, nightMonthLen } = dayOpts;
  if (!Array.isArray(items) || !items.length || !schedule?.pt) return;
  const pt = schedule.pt;
  const sunnah = schedule.sunnah || null;
  const nightDow = Number.isInteger(civilDow) ? (civilDow + 1) % 7 : null;
  const [resolvedDayMLen, resolvedNightMLen] = resolveMonthLengths(dayHijri, nextNightHijri, dayMonthLen, nightMonthLen);

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || it.schedule_mode !== "timed" || !it.execution_window || !it.id || !it.title) continue;
    const mask = resolveTimedDeedPhaseMask(
      it.execution_window,
      dayHijri,
      nextNightHijri,
      civilDow,
      nightDow,
      resolvedDayMLen,
      resolvedNightMLen
    );
    if (mask === 0) continue;
    visitTimedDeedFireTimesMs(
      it,
      it.execution_window,
      pt,
      sunnah,
      (mask & 1) !== 0,
      (mask & 2) !== 0,
      civilDow,
      nightDow,
      onTrigger,
      includeMeta
    );
    if (onItemDone) onItemDone(it);
  }
}

function visitTimedDeedTriggersForDay(dayOpts, onTrigger) {
  traverseTimedDeedTriggersForDay(dayOpts, onTrigger, false);
}

function resolveTimedDeedInstancesForDay(dayOpts) {
  const out = [];
  let itemStartIdx = 0;
  traverseTimedDeedTriggersForDay(
    dayOpts,
    (it, fireMs, slotMin, triggerKey, isNight) => {
      const date = new Date(fireMs);
      if (!isValidDateObj(date)) return;
      const slotKey = String(slotMin);
      out.push({
        id: it.id,
        title: it.title,
        time: date,
        slotKey,
        triggerKey: String(triggerKey || slotKey),
        isNight: Boolean(isNight),
        multiTrigger: false
      });
    },
    true,
    () => {
      if (out.length - itemStartIdx > 1) {
        for (let j = itemStartIdx; j < out.length; j++) out[j].multiTrigger = true;
      }
      itemStartIdx = out.length;
    }
  );
  return out;
}

const PUSH_SYNC_SCHEMA_VERSION = 5;
const PUSH_SYNC_SIG_PREFIX = `v${PUSH_SYNC_SCHEMA_VERSION}|`;

const DIRECT_ALERT_PREF_MAP = Object.freeze({
  subh: "fajr",
  shuruq: "shuruq",
  dhuhr: "dhuhr",
  asr: "asr",
  maghrib: "maghrib",
  isha: "isha",
  imsak: "imsak",
  iftar: "iftar",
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

function resolveAlertKind(stationId, { isPreAlert = false, isHijriOccasion = false, isDeedAlert = false, fastingType = "", alertKind = "" } = {}) {
  if (alertKind === "adhan" || alertKind === "prayer" || alertKind === "dua") return alertKind;
  const rawId = typeof stationId === "string" ? stationId.trim().toLowerCase() : "";
  if (isHijriOccasion || isDeedAlert || rawId.startsWith("hijri_occ_") || rawId.startsWith("deed_") || rawId.startsWith("deeds_slot_") || DUA_ALERT_STATION_IDS.has(rawId)) return "dua";
  if (isPreAlert) return "prayer";
  if (OBLIGATORY_CLICK_ADHAN_SET.has(rawId)) return "adhan";
  if (rawId === "imsak" && fastingType === "obligatory") return "adhan";
  return "prayer";
}

function buildStationNotificationCopy({ stationId, stationName, formattedTime, isPreAlert = false, preAlertMinutes = 0, fastingType = "", isHijriOccasion = false }) {
  const pre = Boolean(isPreAlert);
  const preMins = Number(preAlertMinutes) || 0;
  const cleanName = typeof stationName === "string" ? stationName.trim() : "";
  const alertKind = resolveAlertKind(stationId, { isPreAlert: pre, isHijriOccasion, fastingType });
  const title = pre
    ? formatNotificationTitle(cleanName ? `تذكير قبل ${cleanName}` : "تذكير قبل الصلاة")
    : formatNotificationTitle(cleanName);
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

function buildTimedDeedNotificationCopy({ deedId = "", deedTitle = "", formattedTime = "" } = {}) {
  const cleanTitle = typeof deedTitle === "string" ? deedTitle.trim() : "";
  const cleanId = deedId !== null && deedId !== undefined && String(deedId).trim() ? String(deedId).trim() : "";
  const cleanTime = typeof formattedTime === "string" ? formattedTime.trim() : "";
  return {
    title: formatNotificationTitle(cleanTitle || "الأعمال المستحبة"),
    body: cleanTitle
      ? (cleanTime ? `حان الآن وقت ${cleanTitle} (${cleanTime})` : `حان الآن وقت ${cleanTitle}`)
      : "حان الآن وقت الأعمال المستحبة",
    stationName: cleanTitle || "الأعمال المستحبة",
    url: cleanId ? `/aml?id=${cleanId}` : "/",
    alertKind: "dua"
  };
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
  EXCUSED_MUTE_STATION_IDS,
  VALID_PRE_ALERT_OFFSETS,
  HIJRI_OCCASION_TITLE,
  formatNotificationTitle,
  isClockStandaloneTimedDeed,
  MAJOR_HIJRI_OCCASION_MAP,
  buildHijriOccasionFocusUrl,
  hasHijriOccasionForPair,
  resolveHijriOccasionsForDay,
  buildHijriOccasionNotificationPayload,
  NAWAFIL_ALERT_STATION_IDS,
  NAWAFIL_TIMED_DEED_IDS,
  REMOVED_PUSH_STATION_IDS,
  resolveTimedDeedAlertTarget,
  PUSH_STATIONS,
  getDeedSlotKey,
  resolveTimedDeedPhaseMatch,
  resolveTimedDeedFireTimesForItem,
  resolveTimedDeedInstancesForDay,
  visitTimedDeedTriggersForDay,
  PUSH_SYNC_SCHEMA_VERSION,
  PUSH_SYNC_SIG_PREFIX,
  DIRECT_ALERT_PREF_MAP,
  resolveAlertKind,
  buildStationNotificationCopy,
  buildTimedDeedNotificationCopy,
  isAdhanClipMode,
  resolveStationSoundMode,
  getReferencedAdhanClipIds
};
