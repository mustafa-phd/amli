/**
 * Dynamically imported schedule precomputation module for amli Cloudflare Worker.
 * Loaded on demand only when a new/stale bucket needs schedule rows (`handlePushSubscribe`)
 * or during daily replenishment (`replenishAndCleanupSchedules`), keeping `assets/js/astro-engine.js`
 * and `worker/timed-deeds-manifest.json` off cold hot-path Worker invocations.
 */
import AstroEngine from "../assets/js/astro-engine.js";
import timedDeedsManifest from "./timed-deeds-manifest.json" with { type: "json" };
import TzDate, { normalizeCalcSettings, monthLen, normalizeHijriOffset, addHijriDays, resolveShiftedHijriCivilDate, computeShuruqStart, resolveCombinedPrayerStarts, computeNafilahStartTimes } from "../assets/js/tz-calc.js";
import { getFastingDayInfo } from "../assets/js/state.js";
import {
  isClockStandaloneTimedDeed,
  resolveHijriOccasionsForDay,
  resolveTimedDeedAlertTarget,
  PUSH_STATIONS,
  visitTimedDeedTriggersForDay
} from "../assets/js/alert-rules.js";
import {
  PRECOMPUTE_HORIZON_DAYS,
  buildTopicName,
  formatLocalTimeArabic,
  normalizePreOffsetsList
} from "./core.js";

const DEED_SLOT_MAX_JSON_BYTES = 2400;
const utf8Encoder = new TextEncoder();

const TIMED_DEEDS_CATALOG = Object.freeze(
  (Array.isArray(timedDeedsManifest) ? timedDeedsManifest : [])
    .filter(it => it && it.execution_window && it.id && it.title && isClockStandaloneTimedDeed({ ...it, schedule_mode: "timed" }))
    .map(it => {
      const slotJson = JSON.stringify({ id: it.id, t: it.title });
      return Object.freeze({
        id: it.id,
        title: it.title,
        schedule_mode: "timed",
        execution_window: it.execution_window,
        _slotJson: slotJson,
        _slotJsonBytes: utf8Encoder.encode(slotJson).length
      });
    })
);

const TIMED_DEEDS_INDEX = (() => {
  const daily = [];
  const weeklyByDow = Array.from({ length: 7 }, () => []);
  const weeklyOther = [];
  const monthly = [];
  const annualByMonth = Array.from({ length: 13 }, () => []);
  const annualOther = [];
  const other = [];

  for (let i = 0; i < TIMED_DEEDS_CATALOG.length; i++) {
    const it = TIMED_DEEDS_CATALOG[i];
    const ew = it.execution_window;
    const rec = ew?.recurrence;
    if (rec === "daily") {
      daily.push(it);
    } else if (rec === "weekly") {
      let indexedByDow = false;
      if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) {
        for (let w = 0; w < ew.weekdays.length; w++) {
          const d = ew.weekdays[w];
          if (Number.isInteger(d) && d >= 0 && d <= 6) {
            weeklyByDow[d].push(it);
            indexedByDow = true;
          }
        }
      }
      if (!indexedByDow || (Array.isArray(ew.dates) && ew.dates.length > 0)) {
        weeklyOther.push(it);
      }
    } else if (rec === "monthly") {
      monthly.push(it);
    } else if (rec === "annual") {
      const months = new Set();
      let hasUnscopedDate = false;
      const ewMonth = Number.isInteger(ew.hijri_month) ? ew.hijri_month : ew.month;
      if (Number.isInteger(ewMonth) && ewMonth >= 1 && ewMonth <= 12) {
        months.add(ewMonth);
      }
      const collectDateMonths = list => {
        if (!Array.isArray(list)) return;
        for (let k = 0; k < list.length; k++) {
          const entry = list[k];
          const m = Number.isInteger(entry?.hijri_month) ? entry.hijri_month : entry?.month;
          if (Number.isInteger(m) && m >= 1 && m <= 12) months.add(m);
          else hasUnscopedDate = true;
        }
      };
      collectDateMonths(ew.dates);
      collectDateMonths(ew.eve_dates);
      if (months.size > 0 && !hasUnscopedDate) {
        for (const m of months) annualByMonth[m].push(it);
      } else {
        annualOther.push(it);
      }
    } else {
      other.push(it);
    }
  }

  return { daily, weeklyByDow, weeklyOther, monthly, annualByMonth, annualOther, other };
})();

function selectCandidateTimedDeeds(dayHijri, nextNightHijri, civilDow) {
  const out = TIMED_DEEDS_INDEX.daily.slice();
  const seen = new Set();
  const pushUnique = list => {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      if (!seen.has(it)) {
        seen.add(it);
        out.push(it);
      }
    }
  };
  if (Number.isInteger(civilDow) && civilDow >= 0 && civilDow <= 6) {
    pushUnique(TIMED_DEEDS_INDEX.weeklyByDow[civilDow]);
    pushUnique(TIMED_DEEDS_INDEX.weeklyByDow[(civilDow + 1) % 7]);
  }
  if (TIMED_DEEDS_INDEX.weeklyOther.length > 0) pushUnique(TIMED_DEEDS_INDEX.weeklyOther);
  if (TIMED_DEEDS_INDEX.monthly.length > 0) {
    for (let i = 0; i < TIMED_DEEDS_INDEX.monthly.length; i++) out.push(TIMED_DEEDS_INDEX.monthly[i]);
  }
  const dayM = dayHijri?.month;
  const nightM = nextNightHijri?.month;
  if (Number.isInteger(dayM) && dayM >= 1 && dayM <= 12) {
    pushUnique(TIMED_DEEDS_INDEX.annualByMonth[dayM]);
  }
  if (Number.isInteger(nightM) && nightM >= 1 && nightM <= 12 && nightM !== dayM) {
    pushUnique(TIMED_DEEDS_INDEX.annualByMonth[nightM]);
  }
  if (TIMED_DEEDS_INDEX.annualOther.length > 0) pushUnique(TIMED_DEEDS_INDEX.annualOther);
  if (TIMED_DEEDS_INDEX.other.length > 0) pushUnique(TIMED_DEEDS_INDEX.other);
  return out;
}

function serializeDeedSlotChunks(deeds, maxBytes = DEED_SLOT_MAX_JSON_BYTES) {
  if (!Array.isArray(deeds) || !deeds.length) return [];
  const chunks = [];
  let current = [];
  let currentBytes = 2; // "[]"
  for (let i = 0; i < deeds.length; i++) {
    const deed = deeds[i];
    const frag = typeof deed._slotJson === "string"
      ? deed._slotJson
      : JSON.stringify({ id: deed.id, t: deed.title });
    const fragBytes = Number.isInteger(deed._slotJsonBytes)
      ? deed._slotJsonBytes
      : utf8Encoder.encode(frag).length;
    const nextBytes = currentBytes + (current.length ? 1 : 0) + fragBytes;
    if (current.length > 0 && nextBytes > maxBytes) {
      chunks.push(`[${current.join(",")}]`);
      current = [frag];
      currentBytes = 2 + fragBytes;
    } else {
      current.push(frag);
      currentBytes = nextBytes;
    }
  }
  if (current.length > 0) chunks.push(`[${current.join(",")}]`);
  return chunks;
}

/**
 * Precomputes upcoming prayer, deed, Hijri occasion, and pre-alert notification rows in UTC (exact second precision)
 * for a single bucket over `horizonDays` days starting from `startDayOffset` (default `0`).
 * When `startDayOffset === 0`, starts at `dayOffset = -1` so post-midnight subscriptions
 * include remaining ongoing-night stations (`layl`, etc.) from the prior civil day.
 */
function precomputeBucketSchedules({
  bucketId,
  lat,
  lng,
  timezone,
  calcSettings,
  hijriOffset = 0,
  showAsrFadila = false,
  showIshaOpt = false,
  preOffsets = [],
  startDate = new Date(),
  startDayOffset = 0,
  horizonDays = PRECOMPUTE_HORIZON_DAYS
}) {
  const normalizedCalc = normalizeCalcSettings(calcSettings);
  const normalizedHijriOffset = normalizeHijriOffset(hijriOffset);
  const effectiveShowAsrFadila = Boolean(showAsrFadila || calcSettings?.showAsrFadila);
  const effectiveShowIshaOpt = Boolean(showIshaOpt || calcSettings?.showIshaOpt);
  const params = AstroEngine.buildCalcParameters({ lat, lng }, normalizedCalc);
  const activePreOffsets = normalizePreOffsetsList(preOffsets);
  const rows = [];
  const startMs = startDate.getTime();
  const minFireSec = Math.floor(startMs / 1000) - 60;
  const normalizedStartOffset = Math.max(0, Math.trunc(Number(startDayOffset) || 0));
  let lastCivilDateKey = startDate.toISOString().slice(0, 10);

  if (normalizedStartOffset < horizonDays) {
    const firstDayOffset = normalizedStartOffset === 0 ? -1 : normalizedStartOffset;
    const targetDates = [];
    const civilDates = [];
    const civilDateKeys = [];
    for (let dayOffset = firstDayOffset; dayOffset < horizonDays; dayOffset++) {
      const targetDate = TzDate.shiftCalendarDate(startDate, dayOffset, timezone);
      const civil = TzDate.getCivilDate(targetDate, timezone);
      targetDates.push(targetDate);
      civilDates.push(civil);
      civilDateKeys.push(civil.key);
    }

    if (civilDateKeys.length > 0) {
      lastCivilDateKey = civilDateKeys[civilDateKeys.length - 1];
      const schedules = AstroEngine.computeMonthSchedules(
        { lat, lng },
        targetDates,
        params,
        timezone ? { timeZone: timezone } : undefined
      );

      let prevNextNightHijri = null;
      for (let i = 0; i < schedules.length; i++) {
        const schedule = schedules[i];
        const civil = civilDates[i];
        const dayHijri = prevNextNightHijri || resolveShiftedHijriCivilDate(civil.year, civil.month, civil.day, normalizedHijriOffset);
        const nextNightHijri = dayHijri ? addHijriDays(dayHijri, 1) : null;
        prevNextNightHijri = nextNightHijri;
        if (!schedule?.pt) continue;
        const civilDateKey = civilDateKeys[i];
        const dayMonthLen = dayHijri ? monthLen(dayHijri.year, dayHijri.month) : 30;
        const nightMonthLen = nextNightHijri ? monthLen(nextNightHijri.year, nextNightHijri.month) : 30;
        const fastingInfo = dayHijri
          ? getFastingDayInfo({ month: dayHijri.month, day: dayHijri.day, dow: civil.dow, daysInMonth: dayMonthLen })
          : null;
        const { asrStart, ishaStart } = resolveCombinedPrayerStarts({
          dayPt: schedule.pt,
          eveningPt: schedule.pt,
          showAsrFadila: effectiveShowAsrFadila,
          showIshaOpt: effectiveShowIshaOpt
        });
        const endOfNight = schedule.sunnah?.middleOfTheNight || null;
        const nafilahStarts = computeNafilahStartTimes({
          dayPt: schedule.pt,
          eveningPt: schedule.pt,
          eveningSunnah: schedule.sunnah,
          showAsrFadila: effectiveShowAsrFadila,
          showIshaOpt: effectiveShowIshaOpt,
          ishaStart,
          endOfNight
        });

        for (const st of PUSH_STATIONS) {
          if (st.source === "hijri" || st.source === "deeds") continue;
          if (st.source === "fasting" && !fastingInfo) continue;

          let rawTime = null;
          if (st.source === "computed" && st.prop === "shuruq") {
            rawTime = computeShuruqStart(schedule.pt);
          } else if (st.source === "nafila") {
            rawTime = nafilahStarts[st.id] || null;
          } else if (st.id === "asr") {
            rawTime = asrStart;
          } else if (st.id === "isha") {
            rawTime = ishaStart;
          } else {
            const baseTime = (st.source === "pt" || st.source === "fasting")
              ? schedule.pt?.[st.prop]
              : schedule.sunnah?.[st.prop];
            if (TzDate.isValidDateObj(baseTime)) {
              const offsetMinutes = Number(st.offsetMinutes) || 0;
              rawTime = offsetMinutes !== 0
                ? new Date(baseTime.getTime() + offsetMinutes * 60_000)
                : baseTime;
            }
          }
          if (!TzDate.isValidDateObj(rawTime)) continue;

          const exactFireSec = Math.round(rawTime.getTime() / 1000);
          const formattedTime = formatLocalTimeArabic(rawTime, timezone);
          const fastingType = st.source === "fasting" ? (fastingInfo?.type || "") : "";
          const topicStationId = (st.source === "fasting" && fastingType === "recommended" && st.recTopicStationId)
            ? st.recTopicStationId
            : (st.topicStationId || st.id);

          if (exactFireSec >= minFireSec) {
            rows.push({
              bucket_id: bucketId,
              topic: buildTopicName(bucketId, topicStationId, 0),
              station_id: st.id,
              station_name: st.name,
              is_pre_alert: 0,
              pre_alert_minutes: 0,
              formatted_time: formattedTime,
              tag: `${civilDateKey}-${st.id}`,
              fire_at_utc: exactFireSec,
              fasting_type: fastingType
            });
          }

          if (st.supportsPreAlert !== false) {
            for (const preMins of activePreOffsets) {
              const preFireSec = exactFireSec - preMins * 60;
              if (preFireSec < minFireSec) continue;
              rows.push({
                bucket_id: bucketId,
                topic: buildTopicName(bucketId, topicStationId, preMins),
                station_id: st.id,
                station_name: st.name,
                is_pre_alert: 1,
                pre_alert_minutes: preMins,
                formatted_time: formattedTime,
                tag: `${civilDateKey}-${st.id}-pre-${preMins}`,
                fire_at_utc: preFireSec,
                fasting_type: fastingType
              });
            }
          }
        }

        const dayOccasions = resolveHijriOccasionsForDay({ dayHijri, nextNightHijri, pt: schedule.pt });
        for (let o = 0; o < dayOccasions.length; o++) {
          const occ = dayOccasions[o];
          const exactFireSec = Math.round(occ.time.getTime() / 1000);
          if (exactFireSec < minFireSec) continue;
          rows.push({
            bucket_id: bucketId,
            topic: buildTopicName(bucketId, "hijri_occasion", 0),
            station_id: occ.id,
            station_name: occ.name,
            is_pre_alert: 0,
            pre_alert_minutes: 0,
            formatted_time: formatLocalTimeArabic(occ.time, timezone),
            tag: `${civilDateKey}-${occ.id}`,
            fire_at_utc: exactFireSec,
            fasting_type: ""
          });
        }

        if (TIMED_DEEDS_CATALOG.length > 0) {
          const candidateDeeds = selectCandidateTimedDeeds(dayHijri, nextNightHijri, civil.dow);
          let slots = null;
          visitTimedDeedTriggersForDay(
            {
              items: candidateDeeds,
              schedule,
              dayHijri,
              nextNightHijri,
              civilDow: civil.dow,
              dayMonthLen,
              nightMonthLen
            },
            (item, fireMs, slotKeyInt) => {
              const exactFireSec = Math.round(fireMs / 1000);
              if (exactFireSec < minFireSec) return;
              const target = resolveTimedDeedAlertTarget(item);
              const compositeKey = `${target.topicStationId}:${slotKeyInt}`;
              if (!slots) slots = new Map();
              let slot = slots.get(compositeKey);
              if (!slot) {
                slot = {
                  slotKeyInt,
                  topicStationId: target.topicStationId,
                  slotPrefix: target.slotPrefix,
                  fireSec: exactFireSec,
                  fireMs,
                  seenIds: new Set([item.id]),
                  deeds: [item]
                };
                slots.set(compositeKey, slot);
              } else {
                if (exactFireSec < slot.fireSec) {
                  slot.fireSec = exactFireSec;
                  slot.fireMs = fireMs;
                }
                if (!slot.seenIds.has(item.id)) {
                  slot.seenIds.add(item.id);
                  slot.deeds.push(item);
                }
              }
            }
          );
          if (slots) {
            for (const slot of slots.values()) {
              const slotTopic = buildTopicName(bucketId, slot.topicStationId, 0);
              const chunks = serializeDeedSlotChunks(slot.deeds);
              const formattedTime = formatLocalTimeArabic(new Date(slot.fireMs), timezone);
              for (let c = 0; c < chunks.length; c++) {
                const slotStationId = c === 0
                  ? `${slot.slotPrefix}${slot.slotKeyInt}`
                  : `${slot.slotPrefix}${slot.slotKeyInt}_p${c + 1}`;
                rows.push({
                  bucket_id: bucketId,
                  topic: slotTopic,
                  station_id: slotStationId,
                  station_name: chunks[c],
                  is_pre_alert: 0,
                  pre_alert_minutes: 0,
                  formatted_time: formattedTime,
                  tag: `${civilDateKey}-${slotStationId}`,
                  fire_at_utc: slot.fireSec,
                  fasting_type: ""
                });
              }
            }
          }
        }
      }
    }
  }

  return {
    rows,
    scheduleThroughUtc: lastCivilDateKey
  };
}

export {
  TIMED_DEEDS_CATALOG,
  serializeDeedSlotChunks,
  precomputeBucketSchedules
};
