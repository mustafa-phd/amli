/**
 * Dynamically imported schedule precomputation module for amli Cloudflare Worker.
 * Loaded on demand only when a new/stale bucket needs schedule rows (`handlePushSubscribe`)
 * or during daily replenishment (`replenishAndCleanupSchedules`), keeping `assets/js/astro-engine.js`
 * and `worker/timed-deeds-manifest.json` off cold hot-path Worker invocations.
 */
import AstroEngine from "../assets/js/astro-engine.js";
import timedDeedsManifest from "./timed-deeds-manifest.json" with { type: "json" };
import TzDate, { normalizeCalcSettings, monthLen, addHijriDays, resolveShiftedHijriCivilDate, computeShuruqStart, resolveCombinedPrayerStarts, computeNafilahStartTimes } from "../assets/js/tz-calc.js";
import { getFastingDayInfo } from "../assets/js/state.js";
import {
  isClockStandaloneTimedDeed,
  resolveHijriOccasionsForDay,
  resolveTimedDeedAlertTarget,
  PUSH_STATIONS,
  normalizePushHijriOffset,
  visitTimedDeedTriggersForDay
} from "../assets/js/alert-rules.js";
import {
  PRECOMPUTE_HORIZON_DAYS,
  buildTopicName,
  chunkJsonArrayRows,
  formatLocalTimeArabic,
  normalizePreOffsetsList,
  utf8ByteLength
} from "./core.js";

const DEED_SLOT_MAX_JSON_BYTES = 2400;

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
        _alertTarget: Object.freeze(resolveTimedDeedAlertTarget(it)),
        _slotJson: slotJson,
        _slotJsonBytes: utf8ByteLength(slotJson)
      });
    })
);

function serializeDeedSlotChunks(deeds, maxBytes = DEED_SLOT_MAX_JSON_BYTES) {
  return chunkJsonArrayRows(
    deeds,
    deed => (typeof deed._slotJson === "string" ? deed._slotJson : JSON.stringify({ id: deed.id, t: deed.title })),
    { maxRows: Infinity, maxBytes, measureItemBytes: deed => deed._slotJsonBytes }
  );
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
  const normalizedHijriOffset = normalizePushHijriOffset(hijriOffset);
  const effectiveShowAsrFadila = Boolean(showAsrFadila || calcSettings?.showAsrFadila);
  const effectiveShowIshaOpt = Boolean(showIshaOpt || calcSettings?.showIshaOpt);
  const params = AstroEngine.buildCalcParameters({ lat, lng }, normalizedCalc);
  const activePreOffsets = normalizePreOffsetsList(preOffsets);
  const rows = [];
  const pushRow = (topic, stationId, stationName, formattedTime, tag, fireAtUtc, preAlertMinutes = 0, fastingType = "") => {
    rows.push({
      bucket_id: bucketId,
      topic,
      station_id: stationId,
      station_name: stationName,
      is_pre_alert: preAlertMinutes > 0 ? 1 : 0,
      pre_alert_minutes: preAlertMinutes,
      formatted_time: formattedTime,
      tag,
      fire_at_utc: fireAtUtc,
      fasting_type: fastingType
    });
  };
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
          let formattedTime = null;
          let fastingType = "";
          let topicStationId = "";
          const ensureStationMeta = () => {
            if (formattedTime !== null) return;
            formattedTime = formatLocalTimeArabic(rawTime, timezone);
            fastingType = st.source === "fasting" ? (fastingInfo?.type || "") : "";
            topicStationId = (st.source === "fasting" && fastingType === "recommended" && st.recTopicStationId)
              ? st.recTopicStationId
              : (st.topicStationId || st.id);
          };

          if (exactFireSec >= minFireSec) {
            ensureStationMeta();
            pushRow(buildTopicName(bucketId, topicStationId, 0), st.id, st.name, formattedTime, `${civilDateKey}-${st.id}`, exactFireSec, 0, fastingType);
          }

          if (st.supportsPreAlert !== false && activePreOffsets.length > 0) {
            for (const preMins of activePreOffsets) {
              const preFireSec = exactFireSec - preMins * 60;
              if (preFireSec < minFireSec) continue;
              ensureStationMeta();
              pushRow(buildTopicName(bucketId, topicStationId, preMins), st.id, st.name, formattedTime, `${civilDateKey}-${st.id}-pre-${preMins}`, preFireSec, preMins, fastingType);
            }
          }
        }

        const dayOccasions = resolveHijriOccasionsForDay({ dayHijri, nextNightHijri, pt: schedule.pt });
        for (let o = 0; o < dayOccasions.length; o++) {
          const occ = dayOccasions[o];
          const exactFireSec = Math.round(occ.time.getTime() / 1000);
          if (exactFireSec < minFireSec) continue;
          pushRow(buildTopicName(bucketId, "hijri_occasion", 0), occ.id, occ.name, formatLocalTimeArabic(occ.time, timezone), `${civilDateKey}-${occ.id}`, exactFireSec);
        }

        if (TIMED_DEEDS_CATALOG.length > 0) {
          let slots = null;
          visitTimedDeedTriggersForDay(
            {
              items: TIMED_DEEDS_CATALOG,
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
              const target = item._alertTarget || resolveTimedDeedAlertTarget(item);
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
                pushRow(slotTopic, slotStationId, chunks[c], formattedTime, `${civilDateKey}-${slotStationId}`, slot.fireSec);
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
