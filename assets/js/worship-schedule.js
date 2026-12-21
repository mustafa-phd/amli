import { computeNightBoundaries } from "./prayer-timing.js";
import { isValidDateObj } from "./tz-date.js";
import SunsetBoundary from "./sunset-boundary.js";
import { lookupDayBucketIds } from "./day-buckets.js";
import { coreHooks, normAr, normalizeTimerFilters, OBLIGATORY_PRAYER_IDS as STATE_OBLIGATORY_PRAYER_IDS } from "./state.js";

const OBLIGATORY_PRAYER_IDS = typeof STATE_OBLIGATORY_PRAYER_IDS !== "undefined"
  ? STATE_OBLIGATORY_PRAYER_IDS
  : ["subh", "dhuhr", "asr", "maghrib", "isha"];

function addMins(d, m) {
  return new Date(d.getTime() + m * 60000);
}


function hasValidMidnight(sunnahObj) {
  return Boolean(sunnahObj && isValidDateObj(sunnahObj.middleOfTheNight));
}

function hasValidNightPrayer(sunnahObj) {
  return Boolean(sunnahObj && isValidDateObj(sunnahObj.nightPrayer));
}

function computeShuruqStart(dayPt) {
  if (!dayPt || !isValidDateObj(dayPt.sunrise)) return null;
  const raw = addMins(dayPt.sunrise, 15);
  if (isValidDateObj(dayPt.dhuhr)) {
    return new Date(Math.min(raw.getTime(), dayPt.dhuhr.getTime()));
  }
  return raw;
}

function firstValidDate(...candidates) {
  for (let i = 0; i < candidates.length; i++) {
    if (isValidDateObj(candidates[i])) return candidates[i];
  }
  return null;
}

function getSunsetBoundary(pt) {
  return SunsetBoundary.pickValidSunset(pt);
}

function resolveScheduleTimeContext({
  now = new Date(),
  baseTimes = null,
  prevBaseTimes = null,
  nextBaseTimes = null,
  ongoingSunnah = null,
  showAsrFadila = false,
  showIshaOpt = false
} = {}) {
  const ref = isValidDateObj(now) ? now : new Date(now);
  const calendarDayPt = (baseTimes && baseTimes.pt) || null;
  const calendarDaySunnah = (baseTimes && baseTimes.sunnah) || null;
  const boundary = getSunsetBoundary(calendarDayPt);
  const isAfterSunset = Boolean(boundary && ref >= boundary);
  const prevSunsetBoundary = getSunsetBoundary(prevBaseTimes && prevBaseTimes.pt)
    || (baseTimes && isValidDateObj(baseTimes.prevSunset) ? baseTimes.prevSunset : null);
  const isBeforePrevSunset = !isAfterSunset && Boolean(prevSunsetBoundary && ref < prevSunsetBoundary);
  const isPreFajr = !isAfterSunset && !isBeforePrevSunset && Boolean(calendarDayPt && isValidDateObj(calendarDayPt.fajr) && ref < calendarDayPt.fajr);

  const dayPt = (isAfterSunset && nextBaseTimes && nextBaseTimes.pt)
    ? nextBaseTimes.pt
    : ((isBeforePrevSunset && prevBaseTimes && prevBaseTimes.pt) ? prevBaseTimes.pt : calendarDayPt);
  const eveningPt = ((isPreFajr || isBeforePrevSunset) && prevBaseTimes && prevBaseTimes.pt)
    ? prevBaseTimes.pt
    : calendarDayPt;

  const prevSunset = isPreFajr ? prevSunsetBoundary : null;

  const computedOngoing = (isPreFajr && isValidDateObj(prevSunset) && dayPt && isValidDateObj(dayPt.fajr))
    ? computeNightBoundaries(prevSunset, dayPt.fajr)
    : null;

  const ongoingNight = isPreFajr
    ? ((hasValidMidnight(ongoingSunnah) && hasValidNightPrayer(ongoingSunnah)) ? ongoingSunnah
      : hasValidMidnight(baseTimes && baseTimes.ongoingNight) ? baseTimes.ongoingNight
      : hasValidMidnight(baseTimes && baseTimes.prevSunnah) ? baseTimes.prevSunnah
      : hasValidMidnight(ongoingSunnah) ? ongoingSunnah
      : hasValidMidnight(prevBaseTimes && prevBaseTimes.sunnah) ? prevBaseTimes.sunnah
      : hasValidMidnight(computedOngoing) ? computedOngoing
      : (prevBaseTimes && prevBaseTimes.sunnah) || calendarDaySunnah)
    : ((baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah))
      || (prevBaseTimes && prevBaseTimes.sunnah)
      || null);

  const eveningSunnah = isPreFajr
    ? (ongoingNight || calendarDaySunnah)
    : ((isBeforePrevSunset && prevBaseTimes && prevBaseTimes.sunnah) ? prevBaseTimes.sunnah : calendarDaySunnah);

  const fallbackDayFajr = dayPt && isValidDateObj(dayPt.fajr) ? addMins(dayPt.fajr, 1440) : null;
  const nextFajr = isBeforePrevSunset
    ? firstValidDate(prevBaseTimes?.nextFajr, calendarDayPt?.fajr, fallbackDayFajr)
    : firstValidDate(
      isAfterSunset && dayPt !== calendarDayPt ? dayPt?.fajr : null,
      baseTimes?.nextFajr,
      nextBaseTimes?.pt?.fajr,
      fallbackDayFajr
    );

  const schedulePt = ((isAfterSunset || isPreFajr) && dayPt && eveningPt)
    ? { ...dayPt, maghrib: eveningPt.maghrib, isha: eveningPt.isha }
    : (eveningPt || dayPt);

  const asrStart = dayPt ? (showAsrFadila ? dayPt.asr : dayPt.dhuhr) : null;
  const ishaStart = eveningPt ? (showIshaOpt ? eveningPt.isha : eveningPt.maghrib) : null;
  const endOfNight = eveningSunnah ? eveningSunnah.middleOfTheNight : null;
  const eveSunset = getSunsetBoundary(eveningPt);

  return {
    now: ref,
    isAfterSunset,
    isPreFajr,
    calendarDayPt,
    calendarDaySunnah,
    dayPt,
    eveningPt,
    eveningSunnah,
    upcomingEveningSunnah: calendarDaySunnah,
    ongoingNight,
    ongoingSunnah: ongoingNight,
    prevSunnah: ongoingNight,
    prevSunset,
    nextFajr,
    schedulePt,
    pt: schedulePt,
    sunnah: eveningSunnah,
    asrStart,
    ishaStart,
    endOfNight,
    eveSunset,
    eveningSunset: eveSunset
  };
}

function resolveIslamicDayContext(options = {}) {
  return SunsetBoundary.resolveIslamicDayContext(options);
}

function buildPrayerSteps2Rak(qiraah1, qiraah2, hasQunut = true, seated = false) {
  const startPosture = seated ? "الجلوس متجهاً للقبلة" : "الوقوف تجاه القبلة";
  const ruku1 = seated ? "الانحناء للركوع جالساً" : "الركوع";
  const rise1 = seated ? "الاعتدال جالساً" : "الاعتدال واقفاً";
  const nextRak = seated ? "الجلوس للركعة الثانية" : "القيام للركعة الثانية";
  const ruku2 = seated ? "الانحناء للركوع جالساً والاعتدال" : "الركوع والاعتدال";
  return [
    {
      title: "الركعة الأولى",
      text: `${startPosture}، تكبيرة الإحرام «الله أكبر»، ثم قراءة سورة الفاتحة، ثم ${qiraah1}، ثم ${ruku1} (سبحان ربي العظيم وبحمده)، ثم ${rise1}، ثم السجدة الأولى (سبحان ربي الأعلى وبحمده)، ثم الجلوس بين السجدتين، ثم السجدة الثانية، ثم ${nextRak}.`
    },
    {
      title: "الركعة الثانية والتشهد والتسليم",
      text: `قراءة سورة الفاتحة، ثم ${qiraah2}، ${hasQunut ? "ثم رفع اليدين للقنوت والدعاء قبل الركوع، " : ""}ثم ${ruku2}، ثم السجدة الأولى فالجلوس فالسجدة الثانية، ثم الجلوس لقراءة التشهد («أشهد أن لا إله إلا الله...») ثم التسليم («السلام عليك أيها النبي... السلام علينا... السلام عليكم ورحمة الله وبركاته»).`
    }
  ];
}

function spanOffset(startDate, startMs, endMs, spanMs, minSpanMins, offsetMins, ratio) {
  return spanMs > minSpanMins * 60000
    ? addMins(startDate, offsetMins)
    : new Date(Math.min(endMs, startMs + Math.floor(spanMs * ratio)));
}

function clampWindow(start, end) {
  return isValidDateObj(start) && isValidDateObj(end) && start.getTime() > end.getTime()
    ? { start: end, end }
    : { start, end };
}

function buildPrayerSteps4Rak(loudFirstTwo) {
  const mode = loudFirstTwo ? "جهراً" : "إخفاتاً";
  return [
    {
      title: "الركعة الأولى",
      text: `الوقوف تجاه القبلة، تكبيرة الإحرام، ثم قراءة الفاتحة وسورة كاملة ${mode}، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام.`
    },
    {
      title: "الركعة الثانية والتشهد الأوسط",
      text: `قراءة الفاتحة وسورة كاملة ${mode}، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأوسط (من دون تسليم)، ثم القيام للركعة الثالثة.`
    },
    {
      title: "الركعة الثالثة",
      text: "قراءة الفاتحة أو التسبيحات الأربع ثلاث مرات إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام للركعة الرابعة."
    },
    {
      title: "الركعة الرابعة والختام",
      text: "قراءة الفاتحة أو التسبيحات الأربع ثلاث مرات إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأخير والتسليم."
    }
  ];
}

const normArSafe = normAr;

function getItemNormField(it, cacheProp, rawProp) {
  if (!it || typeof it !== "object") return "";
  const sf = typeof coreHooks !== "undefined" && typeof coreHooks.getItemSearchFields === "function"
    ? coreHooks.getItemSearchFields(it)
    : null;
  return sf && typeof sf[cacheProp] === "string" ? sf[cacheProp] : normArSafe(it[rawProp]);
}

const arWordRegexCache = new Map();

function hasArWord(text, stem) {
  if (!text) return false;
  let re = arWordRegexCache.get(stem);
  if (!re) {
    re = new RegExp(`(?:^|[\\s،.:؛()«»\\-/])(?:و|ف|ب|ل|ك)?(?:ال)?${stem}(?=$|[\\s،.:؛()«»\\-/])`);
    arWordRegexCache.set(stem, re);
  }
  return re.test(text);
}

const KNOWN_EVE_PRACTICE_IDS = new Set([51]); // ID 51: دعاء كميل (lacks 'ليلة' in title)
const NOCTURNAL_EW_ANCHORS = new Set(["maghrib", "isha", "midnight", "last_third"]);
const NOCTURNAL_SCHEDULE_ANCHORS = new Set(["maghrib", "isha", "layl", "sahar"]);

function classifyNocturnalPractice(it) {
  if (!it || typeof it !== "object") {
    return { isNocturnal: false, isEveEligible: false, isEveOnly: false, isDualDayNight: false, reason: "none" };
  }
  const ew = it.execution_window && typeof it.execution_window === "object" ? it.execution_window : null;
  const titleNorm = getItemNormField(it, "_normTitle", "title");
  const hasLaylaTitle = hasArWord(titleNorm, "ليله") || hasArWord(titleNorm, "ليالي");
  const hasYawmTitle = hasArWord(titleNorm, "يوم");
  const isKnownException = KNOWN_EVE_PRACTICE_IDS.has(it.id);
  const isEwEve = Boolean(ew && ew.is_eve === true);
  const isEwIncludeEve = Boolean(ew && ew.include_eve === true);
  const isSunsetToFajr = Boolean(ew && ew.start_anchor === "sunset" && ew.end_anchor === "next_fajr");
  const isNocturnalAnchor = Boolean(ew && NOCTURNAL_EW_ANCHORS.has(ew.start_anchor));
  const isNocturnalScheduleAnchor = NOCTURNAL_SCHEDULE_ANCHORS.has(it.schedule_anchor);

  const isDualDayNight = Boolean(
    isEwIncludeEve ||
    (hasLaylaTitle && hasYawmTitle) ||
    (ew && ew.start_anchor === "maghrib" && ew.end_anchor === "sunset")
  );

  let reason = "none";
  if (isKnownException) reason = "known_id";
  else if (isEwEve) reason = "ew_is_eve";
  else if (isEwIncludeEve) reason = "ew_include_eve";
  else if (isSunsetToFajr) reason = "ew_sunset_to_fajr";
  else if (isNocturnalAnchor) reason = "ew_nocturnal_anchor";
  else if (hasLaylaTitle) reason = "title_layla";
  else if (isNocturnalScheduleAnchor) reason = "schedule_anchor";

  const isNocturnal = reason !== "none";
  const isEveEligible = isNocturnal;
  const isEveOnly = isNocturnal && !isDualDayNight;

  return {
    isNocturnal,
    isEveEligible,
    isEveOnly,
    isDualDayNight,
    reason
  };
}

function buildCoreWorshipStations({
  scheduleCtx = null,
  pt,
  sunnah,
  ongoingNight = null,
  dayPt = pt,
  eveningPt = pt,
  eveningSunnah = sunnah,
  ongoingSunnah = null,
  prevSunnah = null,
  prevSunset = null,
  nextFajr,
  now = new Date(),
  isAfterSunset = false,
  isPreFajr: isPreFajrArg,
  asrStart: asrStartArg,
  ishaStart: ishaStartArg,
  endOfNight: endOfNightArg,
  showShuruq = false,
  showAsrFadila = false,
  showIshaOpt = false,
  isRamadan = false
} = {}) {
  const ctx = scheduleCtx && typeof scheduleCtx === "object" ? scheduleCtx : null;
  const effectiveNow = now !== null ? now : (ctx ? ctx.now : new Date());
  const effectiveIsAfterSunset = typeof isAfterSunset === "boolean"
    ? (isAfterSunset || Boolean(ctx && ctx.isAfterSunset))
    : Boolean(ctx && ctx.isAfterSunset);
  const effectiveDayPt = dayPt || (ctx && ctx.dayPt) || eveningPt || (ctx && ctx.eveningPt);
  const effectiveEveningPt = eveningPt || (ctx && ctx.eveningPt) || effectiveDayPt;
  const effectiveEveningSunnah = eveningSunnah || (ctx && ctx.eveningSunnah) || sunnah || (ctx && ctx.sunnah);
  const effectivePrevSunset = prevSunset || (ctx && ctx.prevSunset) || null;
  const effectiveNextFajr = nextFajr || (ctx && ctx.nextFajr) || addMins(effectiveDayPt.fajr, 24 * 60);
  const effectiveOngoingSunnah = ongoingSunnah
    || ongoingNight
    || prevSunnah
    || (ctx && (ctx.ongoingSunnah || ctx.ongoingNight || ctx.prevSunnah))
    || (effectivePrevSunset ? computeNightBoundaries(effectivePrevSunset, effectiveDayPt.fajr) : null)
    || effectiveEveningSunnah;

  const asrStart = asrStartArg || (ctx && ctx.asrStart) || (showAsrFadila ? effectiveDayPt.asr : effectiveDayPt.dhuhr);
  const ishaStart = ishaStartArg || (ctx && ctx.ishaStart) || (showIshaOpt ? effectiveEveningPt.isha : effectiveEveningPt.maghrib);
  const endOfNight = endOfNightArg || (ctx && ctx.endOfNight) || effectiveEveningSunnah.middleOfTheNight;
  const nafilaAsrStart = showAsrFadila
    ? new Date(Math.max(effectiveDayPt.dhuhr.getTime(), addMins(effectiveDayPt.asr, -20).getTime()))
    : new Date(Math.min(addMins(effectiveDayPt.dhuhr, 15).getTime(), effectiveDayPt.sunset.getTime()));
  const fajrMs = effectiveDayPt.fajr.getTime();
  const sunriseMs = effectiveDayPt.sunrise.getTime();
  const fajrToSunriseMs = Math.max(0, sunriseMs - fajrMs);
  const fajrEndTime = new Date(Math.min(addMins(effectiveDayPt.fajr, 15).getTime(), sunriseMs));
  const nafilaFajrStart = spanOffset(effectiveDayPt.fajr, fajrMs, sunriseMs, fajrToSunriseMs, 2, 2, 0.1);
  const baynStart = spanOffset(effectiveDayPt.fajr, fajrMs, sunriseMs, fajrToSunriseMs, 22, 22, 0.4);
  const shuruqStart = computeShuruqStart(effectiveDayPt);
  const shuruqEnd = new Date(Math.min(addMins(effectiveDayPt.sunrise, 60).getTime(), effectiveDayPt.dhuhr.getTime()));

  const maghribMs = effectiveEveningPt.maghrib.getTime();
  const ishaMs = effectiveEveningPt.isha.getTime();
  const maghribToIshaMs = Math.max(0, ishaMs - maghribMs);
  const nafilaMaghribStart = spanOffset(effectiveEveningPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 12, 0.4);
  const ghufaylaStart = spanOffset(effectiveEveningPt.maghrib, maghribMs, ishaMs, maghribToIshaMs, 20, 20, 0.6);
  const ishaStartMs = ishaStart.getTime();
  const endOfNightMs = endOfNight.getTime();
  const ishaToEndOfNightMs = Math.max(0, endOfNightMs - ishaStartMs);
  const watiraStart = spanOffset(ishaStart, ishaStartMs, endOfNightMs, ishaToEndOfNightMs, 14, 14, 0.35);
  const isPreFajr = typeof isPreFajrArg === "boolean"
    ? isPreFajrArg
    : (ctx && typeof ctx.isPreFajr === "boolean"
      ? ctx.isPreFajr
      : (!effectiveIsAfterSunset && effectiveNow < effectiveDayPt.fajr));
  const ongoingMidnight = (isPreFajr && hasValidMidnight(effectiveOngoingSunnah))
    ? effectiveOngoingSunnah.middleOfTheNight
    : effectiveEveningSunnah.middleOfTheNight;
  const daySunsetBoundary = getSunsetBoundary(effectiveDayPt);
  const eveningSunsetBoundary = getSunsetBoundary(effectiveEveningPt);
  const eveDeedsStartRaw = isPreFajr
    ? (effectivePrevSunset
      || (effectiveEveningPt !== effectiveDayPt ? eveningSunsetBoundary : null)
      || (daySunsetBoundary ? addMins(daySunsetBoundary, -1440) : null))
    : (eveningSunsetBoundary || daySunsetBoundary);
  const eveDeedsEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;
  const eveDeedsStart = (isValidDateObj(eveDeedsStartRaw) && isValidDateObj(eveDeedsEnd) && eveDeedsStartRaw.getTime() > eveDeedsEnd.getTime())
    ? eveDeedsEnd
    : eveDeedsStartRaw;
  const ghuroobPt = (effectiveEveningPt && isValidDateObj(effectiveEveningPt.maghrib) && effectiveNow <= effectiveEveningPt.maghrib)
    ? effectiveEveningPt
    : effectiveDayPt;
  const ghuroobEnd = ghuroobPt.maghrib;
  const ghuroobStartRaw = addMins(ghuroobPt.sunset, -15);
  const ghuroobStart = (isValidDateObj(ghuroobStartRaw) && isValidDateObj(ghuroobEnd) && ghuroobStartRaw.getTime() > ghuroobEnd.getTime())
    ? ghuroobEnd
    : ghuroobStartRaw;
  const laylEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;
  const ongoingLayl = (isPreFajr && effectiveOngoingSunnah && isValidDateObj(effectiveOngoingSunnah.nightPrayer))
    ? effectiveOngoingSunnah.nightPrayer
    : ongoingMidnight;
  const eveningLayl = (effectiveEveningSunnah && isValidDateObj(effectiveEveningSunnah.nightPrayer))
    ? effectiveEveningSunnah.nightPrayer
    : effectiveEveningSunnah.middleOfTheNight;
  const laylStartRaw = isPreFajr ? ongoingLayl : eveningLayl;
  const nightFloorMs = isValidDateObj(eveDeedsStart) ? eveDeedsStart.getTime() : -Infinity;
  const laylStart = (isValidDateObj(laylStartRaw) && isValidDateObj(laylEnd))
    ? new Date(Math.min(laylEnd.getTime(), Math.max(nightFloorMs, laylStartRaw.getTime())))
    : laylStartRaw;
  const saharSunnah = isPreFajr ? effectiveOngoingSunnah : effectiveEveningSunnah;
  const saharFloorDate = isPreFajr ? ongoingMidnight : effectiveEveningSunnah.middleOfTheNight;
  const saharFloorMs = isValidDateObj(saharFloorDate) ? Math.max(nightFloorMs, saharFloorDate.getTime()) : nightFloorMs;
  const saharEnd = laylEnd;
  const saharStartRaw = (isRamadan && saharSunnah && isValidDateObj(saharSunnah.lastThirdOfTheNight))
    ? saharSunnah.lastThirdOfTheNight
    : addMins(saharEnd, -45);
  const saharStart = isValidDateObj(saharEnd)
    ? new Date(Math.min(saharEnd.getTime(), Math.max(saharFloorMs, saharStartRaw.getTime())))
    : saharStartRaw;

  const dayAnchorField = isValidDateObj(effectiveDayPt.dhuhr) ? { dayAnchor: effectiveDayPt.dhuhr } : {};

  return [
    {
      id: "fajr",
      desc: "أذكار الاستيقاظ والاستعداد الروحي قبل طلوع الفجر، تبدأ بالحمد والشكر على تجدد الحياة وطلب البركة في اليوم.",
      name: "الفجر",
      kind: "أذكار الفجر",
      category: "deed",
      isCore: true,
      time: effectiveDayPt.fajr,
      endTime: fajrEndTime,
      ...dayAnchorField,
      steps: [
        { title: "النهوض والاستعداد", text: "الاستيقاظ قبل أذان الفجر بنشاط، وقول: «الحمد لله الذي أحيانا بعد ما أماتنا وإليه النشور»، والسواك والمضمضة." },
        { title: "النية والذكر", text: "التوجه للقبلة وذكر الله بالاستغفار والتسبيح عند دخول وقت الفجر." }
      ]
    },
    {
      id: "nafila_fajr",
      desc: "ركعتان مستحبتان تُصلّيان بين أذان الفجر وصلاة الصبح تقرباً إلى الله وتمهيداً لفريضة الفجر.",
      name: "نافلة الفجر",
      kind: "ركعتان",
      category: "deed",
      isCore: true,
      time: nafilaFajrStart,
      endTime: effectiveDayPt.sunrise,
      ...dayAnchorField,
      steps: [
        { title: "النهوض والنية", text: "الوضوء الكامل واستقبال القبلة بنية أداء نافلة الفجر ركعتين قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true),
        { title: "الختام", text: "التعقيب بالاستغفار والتهيؤ لصلاة الصبح." }
      ]
    },
    {
      id: "subh",
      desc: "أولى الصلوات الخمس المفروضة؛ ركعتان جهريتان تُستفتح بهما الصحيفة اليومية بالخشوع والتعقيب.",
      name: "صلاة الصبح",
      kind: "فريضة • ركعتان",
      category: "prayer",
      isCore: true,
      time: effectiveDayPt.fajr,
      endTime: effectiveDayPt.sunrise,
      ...dayAnchorField,
      steps: [
        { title: "النهوض والأذان والإقامة", text: "الوقوف بخشوع وأداء الأذان والإقامة، ثم نية أداء فريضة صلاة الصبح ركعتين قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("سورة كاملة جهراً (كالقدر)", "سورة كاملة جهراً (كالتوحيد)", true),
        { title: "التعقيب والختام", text: "تسبيح السيدة الزهراء عليها السلام، وسجدة الشكر، وقراءة تعقيب صلاة الصبح." }
      ]
    },
    {
      id: "bayn",
      desc: "أشرف أوقات الصباح للذكر وتلاوة القرآن ودعاء العهد ودعاء الصباح قبل بزوغ الشمس.",
      name: "ما بين الطلوعين",
      kind: "أذكار الصباح",
      category: "deed",
      isCore: true,
      time: baynStart,
      endTime: effectiveDayPt.sunrise,
      ...dayAnchorField,
      steps: [
        { title: "الجلوس في المصلى", text: "البقاء في المصلى متجهاً للقبلة على طهارة الوضوء." },
        { title: "الأداء", text: "قراءة دعاء العهد، ودعاء الصباح، وسورة يس، والاستغفار والتسبيح حتى طلوع الشمس." }
      ]
    },
    {
      id: "morning_deeds",
      desc: "أذكار وأدعية الصباح وأعمال ساعات النهار الاثنتي عشرة من طلوع الشمس إلى غروبها، لكل ساعة عملها ووقتها.",
      name: "أعمال الصباح والنهار",
      kind: "أذكار وأعمال صباحية",
      category: "deed",
      isCore: true,
      time: effectiveDayPt.sunrise,
      endTime: isValidDateObj(effectiveDayPt.sunset) ? effectiveDayPt.sunset : effectiveDayPt.dhuhr,
      ...dayAnchorField,
      steps: [
        { title: "الاستقبال والذكر", text: "بدء ساعات النهار بعد طلوع الشمس بذكر الله وحمده، والصلاة على محمد وآل محمد، وقراءة أذكار الصباح المأثورة." },
        { title: "أعمال ساعات النهار", text: "المواظبة على أعمال كل ساعة من ساعات النهار المنسوبة للأئمة عليهم السلام في وقتها، من الساعة الأولى بعد الشروق إلى الثانية عشرة قبل الغروب، مع طلب الرزق الحلال والتوفيق." }
      ]
    },
    ...(showShuruq ? [{
      id: "shuruq",
      desc: "ركعتان مستحبتان بعد ارتفاع الشمس تُؤدّيان شكراً لله وطلباً للبركة والتوفيق في السعي.",
      name: "صلاة الشروق",
      kind: "ركعتان",
      category: "deed",
      isCore: true,
      time: shuruqStart,
      endTime: shuruqEnd,
      ...dayAnchorField,
      steps: [
        { title: "النية", text: "تجديد الوضوء واستقبال القبلة بنية صلاة الشروق ركعتين قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("سورة الشمس أو الأعلى", "سورة الضحى أو التوحيد", true),
        { title: "الختام", text: "سجدة الشكر والدعاء بالبركة في اليوم." }
      ]
    }] : []),
    {
      id: "nafila_dhuhr",
      desc: "ثماني ركعات نافلة (مثنى مثنى) تُصلّى بعد زوال الشمس وقبل فريضة الظهر تهيئةً للقلب وجبراً لنقص الفريضة.",
      name: "نافلة الظهر",
      kind: "8 ركعات",
      category: "deed",
      isCore: true,
      time: effectiveDayPt.dhuhr,
      fadilaEnd: effectiveDayPt.asr,
      endTime: endBeforeNextPrayer(effectiveDayPt.sunset, effectiveDayPt.dhuhr),
      ...dayAnchorField,
      steps: [
        { title: "النية", text: "تجديد الوضوء بعد زوال الشمس ونية أداء نافلة الظهر (أربع صلوات كل صلاة ركعتان) قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("سورة قصيرة", "سورة التوحيد", true),
        { title: "تكرار الصلوات", text: "تُكرر هذه الركعتان 4 مرات لإتمام 8 ركعات، ثم الاستغفار والتهيؤ لفريضة الظهر." }
      ]
    },
    {
      id: "dhuhr",
      desc: "الفريضة الثانية في اليوم (أربع ركعات إخفاتاً) عند زوال الشمس، تتوسط نهار المؤمن بالسكينة والذكر.",
      name: "صلاة الظهر",
      kind: "فريضة • 4 ركعات",
      category: "prayer",
      isCore: true,
      time: effectiveDayPt.dhuhr,
      ...(showAsrFadila ? { fadilaEnd: effectiveDayPt.asr } : {}),
      // الظهر تنتهي قبل العصر بمقدار أداء العصر، والعصر تنتهي بالغروب
      endTime: endBeforeNextPrayer(effectiveDayPt.sunset, effectiveDayPt.dhuhr),
      ...dayAnchorField,
      steps: [
        { title: "الأذان والإقامة والنية", text: "الوضوء وإقامة الأذان والإقامة، ثم نية أداء فريضة صلاة الظهر 4 ركعات قربةً إلى الله تعالى." },
        ...buildPrayerSteps4Rak(false),
        { title: "التعقيب والختام", text: "تسبيح السيدة الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة الظهر." }
      ]
    },
    {
      id: "nafila_asr",
      desc: "ثماني ركعات نافلة (مثنى مثنى) تُؤدّى بعد الزوال وقبل فريضة العصر للاستزادة من القرب والاستغفار.",
      name: "نافلة العصر",
      kind: "8 ركعات قبل العصر",
      category: "deed",
      isCore: true,
      time: nafilaAsrStart,
      fadilaEnd: effectiveDayPt.asr,
      endTime: effectiveDayPt.sunset,
      ...dayAnchorField,
      steps: [
        { title: "النية", text: "الحفاظ على الوضوء واستقبال القبلة بعد الزوال وقبل صلاة العصر بنية نافلة العصر (4 صلوات × ركعتين)." },
        ...buildPrayerSteps2Rak("سورة قصيرة", "سورة التوحيد", true),
        { title: "الختام", text: "تُتم 8 ركعات (ركعتين ركعتين)، ثم الاستغفار 70 مرة والاستعداد لفريضة العصر." }
      ]
    },
    {
      id: "asr",
      desc: "الفريضة الثالثة في اليوم (أربع ركعات إخفاتاً)، ختام صلوات النهار ومحط أنظار الملائكة.",
      name: showAsrFadila ? "صلاة العصر (فضيلة)" : "صلاة العصر",
      kind: "فريضة • 4 ركعات",
      category: "prayer",
      isCore: true,
      time: asrStart,
      endTime: effectiveDayPt.sunset,
      ...dayAnchorField,
      steps: [
        { title: "الأذان والإقامة والنية", text: "القيام بخشوع مع الطهارة والأذان والإقامة، ونية أداء فريضة صلاة العصر 4 ركعات قربةً إلى الله تعالى." },
        ...buildPrayerSteps4Rak(false),
        { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة العصر." }
      ]
    },
    {
      id: "ghuroob",
      desc: "أذكار وأدعية مسائية مأثورة عند اصفرار الشمس وقبيل الغروب للتحصين وختام النهار بالذكر.",
      name: "أذكار الغروب",
      kind: "أذكار مسائية",
      category: "deed",
      isCore: true,
      time: ghuroobStart,
      endTime: ghuroobEnd,
      ...dayAnchorField,
      steps: [
        { title: "الجلوس باستقبال القبلة", text: "الجلوس عند اصفرار الشمس وقرب الغروب على طهارة." },
        { title: "الأداء", text: "قراءة دعاء الغروب المأثور والاستغفار والصلاة على محمد وآل محمد." }
      ]
    },
    {
      id: "eve_deeds",
      desc: "الأدعية والأعمال الليلية المأثورة التي يبدأ وقتها بدخول الليلة عند غروب الشمس وتمتد حتى طلوع الفجر.",
      name: "أعمال الليلة",
      kind: "أعمال وأدعية ليلية",
      category: "deed",
      isCore: true,
      heroEligible: false,
      time: eveDeedsStart,
      endTime: eveDeedsEnd,
      nightStart: eveDeedsStart,
      steps: [
        { title: "الاستقبال والنية", text: "استقبال الليلة بعد غروب الشمس بالسكينة والذكر، واستحضار نية الإتيان بأعمال هذه الليلة قربةً إلى الله تعالى." },
        { title: "أعمال الليلة المأثورة", text: "المواظبة على الأدعية والزيارات والصلوات المأثورة الخاصة بهذه الليلة من غروب الشمس حتى طلوع الفجر." }
      ]
    },
    {
      id: "maghrib",
      desc: "أولى صلوات الليل المفروضة (ثلاث ركعات)، تُستقبل بها الليلة بالشكر والثناء على الله.",
      name: "صلاة المغرب",
      kind: "فريضة • 3 ركعات",
      category: "prayer",
      isCore: true,
      time: effectiveEveningPt.maghrib,
      ...(showIshaOpt ? { fadilaEnd: effectiveEveningPt.isha } : {}),
      // المغرب تنتهي قبل العشاء بمقدار أداء العشاء، والعشاء تنتهي بمنتصف الليل
      endTime: endBeforeNextPrayer(endOfNight, effectiveEveningPt.maghrib),
      nightStart: eveDeedsStart,
      steps: [
        { title: "الأذان والإقامة والنية", text: "الوضوء الكامل والأذان والإقامة، ثم نية أداء فريضة صلاة المغرب 3 ركعات قربةً إلى الله تعالى." },
        { title: "الركعة الأولى", text: "تكبيرة الإحرام، ثم قراءة الفاتحة وسورة كاملة جهراً، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام." },
        { title: "الركعة الثانية والتشهد الأوسط", text: "قراءة الفاتحة وسورة كاملة جهراً، ثم القنوت قبل الركوع، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأوسط (من دون تسليم)، ثم القيام للركعة الثالثة." },
        { title: "الركعة الثالثة والختام", text: "قراءة الفاتحة أو التسبيحات الأربع إخفاتاً، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد الأخير والتسليم." },
        { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة المغرب." }
      ]
    },
    {
      id: "nafila_maghrib",
      desc: "أربع ركعات نافلة (ركعتان ثم ركعتان) تُصلّى بعد فريضة المغرب وتُعدّ من آكد النوافل اليومية.",
      name: "نافلة المغرب",
      kind: "4 ركعات",
      category: "deed",
      isCore: true,
      time: nafilaMaghribStart,
      endTime: effectiveEveningPt.isha,
      nightStart: eveDeedsStart,
      steps: [
        { title: "النية", text: "القيام بعد تعقيب المغرب بنية نافلة المغرب (ركعتين + ركعتين) قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("سورة الكافرون", "سورة التوحيد", true),
        { title: "الختام", text: "تُصلى ركعتان أخريان بنفس الترتيب، ثم الدعاء بالقبول." }
      ]
    },
    {
      id: "ghufayla",
      desc: "ركعتان مستحبتان بين المغرب والعشاء بآيات وأدعية مخصوصة لطلب الحاجات ومغفرة الذنوب.",
      name: "صلاة الغفيلة",
      kind: "ركعتان",
      category: "deed",
      isCore: true,
      time: ghufaylaStart,
      endTime: effectiveEveningPt.isha,
      nightStart: eveDeedsStart,
      steps: [
        { title: "النية", text: "الوقوف بين المغرب والعشاء بنية صلاة الغفيلة ركعتين قربةً إلى الله تعالى." },
        { title: "الركعة الأولى", text: "تكبيرة الإحرام، الفاتحة، ثم آية «وذا النون إذ ذهب مغاضباً...»، ثم الركوع والاعتدال، ثم السجدتين، ثم القيام." },
        { title: "الركعة الثانية والقنوت", text: "الفاتحة، ثم آية «وعنده مفاتح الغيب...»، ثم القنوت بدعاء «اللهم إني أسألك بمفاتح الغيب...» وطلب الحاجة، ثم الركوع والاعتدال، ثم السجدتين، ثم الجلوس للتشهد والتسليم." }
      ]
    },
    {
      id: "isha",
      desc: "الفريضة الخامسة والأخيرة في اليوم (أربع ركعات)، يُختم بها يوم المسلم بالطاعة والاستقرار.",
      name: showIshaOpt ? "صلاة العشاء (منفصلة)" : "صلاة العشاء",
      kind: "فريضة • 4 ركعات",
      category: "prayer",
      isCore: true,
      time: ishaStart,
      endTime: endOfNight,
      nightStart: eveDeedsStart,
      steps: [
        { title: "الأذان والإقامة والنية", text: "الوضوء وأداء الأذان والإقامة، ثم نية أداء فريضة صلاة العشاء 4 ركعات قربةً إلى الله تعالى." },
        ...buildPrayerSteps4Rak(true),
        { title: "التعقيب والختام", text: "تسبيح الزهراء عليها السلام، وسجدة الشكر، وتعقيب صلاة العشاء." }
      ]
    },
    {
      id: "watira",
      desc: "ركعتان مستحبتان من جلوس بعد صلاة العشاء تعوضان نقص النوافل وتُختم بهما صلوات أول الليل.",
      name: "صلاة الوتيرة",
      kind: "ركعتان من جلوس",
      category: "deed",
      isCore: true,
      time: watiraStart,
      endTime: endOfNight,
      nightStart: eveDeedsStart,
      steps: [
        { title: "الجلوس والنية", text: "الجلوس متجهاً للقبلة بعد تعقيب العشاء بنية صلاة الوتيرة ركعتين من جلوس قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true, true),
        { title: "الختام", text: "الاستغفار والدعاء قبل النوم." }
      ]
    },
    {
      id: "layl",
      desc: "إحدى عشرة ركعة في جوف الليل (8 نافلة الليل + 2 الشفع + 1 الوتر)، من أعظم القربات ومناجاة الأسحار.",
      name: "صلاة الليل",
      kind: "11 ركعة",
      category: "deed",
      isCore: true,
      time: laylStart,
      endTime: laylEnd,
      nightStart: eveDeedsStart,
      steps: [
        { title: "النهوض والنية", text: "الاستيقاظ في الثلث الأخير من الليل، والسواك والوضوء، ونية أداء نافلة الليل (8 ركعات) ثم الشفع (ركعتان) ثم الوتر (ركعة واحدة)." },
        { title: "نافلة الليل (8 ركعات)", text: "تُصلى 8 ركعات مثنى مثنى (4 صلوات كل صلاة ركعتان: الفاتحة وسورة، ركوع، سجدتين، ثم في الثانية القنوت فالركوع فالسجدتين فالتشهد والتسليم)." },
        { title: "ركعتا الشفع", text: "ركعتان بنية الشفع: في الأولى الفاتحة والناس، وفي الثانية الفاتحة والفلق، ثم الركوع والسجدتان والتشهد والتسليم (من دون قنوت)." },
        { title: "ركعة الوتر والختام", text: "ركعة واحدة: الفاتحة والتوحيد 3 مرات والمعوذتان، ثم القنوت بالاستغفار 70 مرة والدعاء لـ 40 مؤمناً وقول «العفو» 300 مرة، ثم الركوع والاعتدال والسجدتان والتشهد والتسليم، ثم تسبيح الزهراء عليها السلام." }
      ]
    },
    {
      id: "sahar",
      desc: "أوقات الاستغفار والمناجاة الخالصة في السحر قبيل الفجر، وهي من أرجى ساعات استجابة الدعاء.",
      name: "أعمال السحر",
      kind: "أسحار وأدعية",
      category: "deed",
      isCore: true,
      time: saharStart,
      endTime: saharEnd,
      nightStart: eveDeedsStart,
      steps: [
        { title: "الاستعداد", text: "البقاء على طهارة بعد صلاة الليل أو الاستيقاظ قبل الفجر." },
        { title: "الأداء", text: "الاستغفار في الأسحار، وقراءة دعاء السحر أو المناجاة حتى أذان الفجر." }
      ]
    }
  ];
}

function resolveClassifiedWindow(anchor, ctx, isMatchedAsEve = false) {
  const { pt, sunnah, prevSunnah, asrStart, ishaStart, endOfNight, nextFajr, now } = ctx;
  const isPreFajr = typeof ctx.isPreFajr === "boolean"
    ? ctx.isPreFajr
    : (!ctx.isAfterSunset && now < pt.fajr);
  const effectiveOngoingSunnah = ctx.ongoingSunnah
    || ctx.ongoingNight
    || prevSunnah
    || (ctx.prevSunset ? computeNightBoundaries(ctx.prevSunset, pt.fajr) : null);
  const ongoingMidnight = (isPreFajr && hasValidMidnight(effectiveOngoingSunnah))
    ? effectiveOngoingSunnah.middleOfTheNight
    : sunnah.middleOfTheNight;
  const resolveNightSpan = () => {
    if (ctx.nightStart && ctx.nightEnd) return { start: ctx.nightStart, end: ctx.nightEnd };
    if (isPreFajr) {
      const start = ctx.prevSunset || ctx.eveSunset || ctx.eveningSunset || addMins(pt.sunset, -1440);
      return { start, end: pt.fajr };
    }
    return { start: ctx.eveSunset || ctx.eveningSunset || pt.sunset, end: nextFajr };
  };
  if (isMatchedAsEve) {
    return resolveNightSpan();
  }
  switch (anchor) {
    case "fajr":
      return clampWindow(addMins(pt.fajr, 14), pt.sunrise);
    case "sunrise": {
      const start = computeShuruqStart(pt) || addMins(pt.sunrise, 15);
      const rawEnd = addMins(pt.sunrise, 60);
      const end = isValidDateObj(pt.dhuhr) ? new Date(Math.min(rawEnd.getTime(), pt.dhuhr.getTime())) : rawEnd;
      return clampWindow(start, end);
    }
    case "dhuhr":
      return clampWindow(addMins(pt.dhuhr, 10), pt.sunset);
    case "asr":
      return clampWindow(addMins(asrStart, 10), pt.sunset);
    case "sunset": {
      const sunsetPt = (ctx.eveningPt && isValidDateObj(ctx.eveningPt.maghrib) && now <= ctx.eveningPt.maghrib)
        ? ctx.eveningPt
        : (ctx.dayPt || pt);
      const sunsetEnd = isValidDateObj(sunsetPt.maghrib) ? sunsetPt.maghrib : pt.maghrib;
      return clampWindow(addMins(sunsetPt.sunset || pt.sunset, -12), sunsetEnd);
    }
    case "maghrib":
      return clampWindow(addMins(pt.maghrib, 10), endOfNight);
    case "isha":
      return clampWindow(addMins(ishaStart, 12), endOfNight);
    case "eve_deeds": {
      const span = resolveNightSpan();
      return clampWindow(span.start, span.end);
    }
    case "layl": {
      const ongoingLayl = (isPreFajr && effectiveOngoingSunnah && isValidDateObj(effectiveOngoingSunnah.nightPrayer))
        ? effectiveOngoingSunnah.nightPrayer
        : ongoingMidnight;
      const eveningLayl = (sunnah && isValidDateObj(sunnah.nightPrayer))
        ? sunnah.nightPrayer
        : sunnah.middleOfTheNight;
      return clampWindow(
        isPreFajr ? ongoingLayl : eveningLayl,
        isPreFajr ? pt.fajr : nextFajr
      );
    }
    case "sahar": {
      const sEnd = isPreFajr ? pt.fajr : nextFajr;
      const sFloor = isPreFajr ? ongoingMidnight : sunnah.middleOfTheNight;
      const sRaw = addMins(sEnd, -45);
      const sStart = (isValidDateObj(sFloor) && isValidDateObj(sRaw) && sRaw.getTime() < sFloor.getTime()) ? sFloor : sRaw;
      return clampWindow(sStart, sEnd);
    }
    default:
      return null;
  }
}

const DYNAMIC_RESOLVED_ANCHOR_MAP = {
  fajr: "fajr",
  sunrise: "sunrise",
  dhuhr: "dhuhr",
  asr: "asr",
  sunset: "sunset",
  maghrib: "maghrib",
  isha: "isha",
  midnight: "layl",
  last_third: "sahar"
};

function findOverlappingCoreStationId(resolvedWindow, coreStations, nowMs) {
  if (!resolvedWindow || !Array.isArray(coreStations) || !Number.isFinite(nowMs)) return null;
  const winStartMs = getValidTimeMs(resolvedWindow.start);
  const winEndMs = getValidTimeMs(resolvedWindow.end);
  if (!Number.isFinite(winStartMs) || !Number.isFinite(winEndMs)) return null;

  let activePrayerId = null;
  let activePrayerStartMs = -Infinity;
  let activeVisibleOtherId = null;
  let activeVisibleOtherStartMs = -Infinity;
  let activeOptionalOtherId = null;
  let activeOptionalOtherStartMs = -Infinity;
  let earliestUpcomingId = null;
  let earliestUpcomingStart = Infinity;

  for (let i = 0; i < coreStations.length; i++) {
    const st = coreStations[i];
    if (!st || !st.id || st.id === "eve_deeds") continue;
    const stStartMs = getValidTimeMs(st.time);
    const stEndMs = getValidTimeMs(st.endTime);
    if (!Number.isFinite(stStartMs) || !Number.isFinite(stEndMs)) continue;
    if (!(stStartMs < winEndMs && stEndMs > winStartMs)) continue;

    if (nowMs >= stStartMs && nowMs <= stEndMs) {
      if (st.category === "prayer") {
        if (!activePrayerId || stStartMs > activePrayerStartMs) {
          activePrayerId = st.id;
          activePrayerStartMs = stStartMs;
        }
      } else {
        const filterCat = getStationFilterCategory(st);
        const isOptional = filterCat === "nightPrayer" || filterCat === "nawafil";
        if (!isOptional) {
          if (!activeVisibleOtherId || stStartMs > activeVisibleOtherStartMs) {
            activeVisibleOtherId = st.id;
            activeVisibleOtherStartMs = stStartMs;
          }
        } else if (!activeOptionalOtherId || stStartMs > activeOptionalOtherStartMs) {
          activeOptionalOtherId = st.id;
          activeOptionalOtherStartMs = stStartMs;
        }
      }
    } else if (nowMs < stStartMs && stStartMs < earliestUpcomingStart) {
      earliestUpcomingStart = stStartMs;
      earliestUpcomingId = st.id;
    }
  }

  return activePrayerId || activeVisibleOtherId || activeOptionalOtherId || earliestUpcomingId || null;
}

const ANCHOR_TO_STATION_ID = Object.freeze({
  dhuhr: "dhuhr",
  asr: "asr",
  sunset: "ghuroob",
  maghrib: "maghrib",
  isha: "isha",
  eve_deeds: "eve_deeds",
  layl: "layl",
  sahar: "sahar"
});

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false, options = null) {
  if (effectiveMode !== "timed") return "anytime_daily";
  if ((classified && (classified.isTalisman || classified.isAntiSihr)) && effectiveAnchor === "sahar") {
    return "anytime_daily";
  }
  const titleNorm = getItemNormField(it, "_normTitle", "title");
  const mainNorm = getItemNormField(it, "_normMain", "main");
  // نافلة الصبح تتبع محطة «نافلة الفجر» لا محطة صلاة الصبح
  if (titleNorm.includes("نافله صلاه الصبح") || titleNorm.includes("نافله الصبح")) return "nafila_fajr";
  const ew = it && it.execution_window;
  const opts = options && typeof options === "object" ? options : null;
  const resolvedWindow = opts && opts.resolvedWindow && typeof opts.resolvedWindow === "object" ? opts.resolvedWindow : null;
  const coreStations = opts && Array.isArray(opts.coreStations) ? opts.coreStations : null;
  const nowMs = opts && opts.now != null ? getValidTimeMs(opts.now) : NaN;

  const hasDynamicTrigger = Boolean(
    resolvedWindow &&
    typeof resolvedWindow.trigger === "string" &&
    DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.trigger]
  );

  let anchorToMap = effectiveAnchor;
  if (!hasDynamicTrigger && (isMatchedAsEve || (ew && ew.is_eve === true))) {
    const isExplicitMaghribToIsha = Boolean(
      (resolvedWindow && resolvedWindow.startAnchor === "maghrib" && resolvedWindow.endAnchor === "isha") ||
      (ew && ew.start_anchor === "maghrib" && ew.end_anchor === "isha")
    );
    if (isExplicitMaghribToIsha) {
      return "maghrib";
    }
    if ((ew && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr") || effectiveAnchor === "sahar") {
      anchorToMap = "sahar";
    } else {
      return "eve_deeds";
    }
  } else if (hasDynamicTrigger) {
    anchorToMap = DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.trigger];
  } else if (resolvedWindow && typeof resolvedWindow.startAnchor === "string") {
    if (resolvedWindow.startAnchor === "sunset" && resolvedWindow.endAnchor === "next_fajr") {
      anchorToMap = "eve_deeds";
    } else if (DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor]) {
      anchorToMap = DYNAMIC_RESOLVED_ANCHOR_MAP[resolvedWindow.startAnchor];
    }
  }
  if (
    anchorToMap === "layl" &&
    (
      (resolvedWindow && resolvedWindow.endAnchor === "midnight" && resolvedWindow.startAnchor !== "midnight" && resolvedWindow.startAnchor !== "last_third") ||
      (ew && ew.end_anchor === "midnight" && ew.start_anchor !== "midnight" && ew.start_anchor !== "last_third")
    )
  ) {
    anchorToMap = "isha";
  }

  let stationId;
  switch (anchorToMap) {
    case "fajr":
      if (
        !(ew && (ew.trigger_position === "before" || ew.trigger_position === "during")) &&
        !titleNorm.includes("تعقيب صلاه الصبح") &&
        (
          hasArWord(titleNorm, "عهد") ||
          hasArWord(titleNorm, "صباح") ||
          titleNorm.includes("بين الطلوعين") ||
          titleNorm.includes("قبل طلوع الشمس") ||
          mainNorm.includes("بين الطلوعين")
        )
      ) {
        stationId = "bayn";
      } else {
        stationId = "subh";
      }
      break;
    case "sunrise":
      stationId = showShuruq ? "shuruq" : "morning_deeds";
      break;
    case "day_hour":
        // ساعات النهار الاثنتا عشرة تُجمع في «أعمال الصباح والنهار» مرتبةً بوقت كل ساعة
        stationId = "morning_deeds";
        break;
    default:
      stationId = ANCHOR_TO_STATION_ID[anchorToMap] || "anytime_daily";
      break;
  }

  if (resolvedWindow && coreStations && Number.isFinite(nowMs) && stationId !== "anytime_daily") {
    const winStartMs = getValidTimeMs(resolvedWindow.start);
    const winEndMs = getValidTimeMs(resolvedWindow.end);
    const isWindowActive = Number.isFinite(winStartMs) && Number.isFinite(winEndMs) && nowMs >= winStartMs && nowMs <= winEndMs;
    if (isWindowActive) {
      const mappedStation = coreStations.find(st => st && st.id === stationId);
      const mappedStartMs = mappedStation ? getValidTimeMs(mappedStation.time) : NaN;
      const mappedEndMs = mappedStation ? getValidTimeMs(mappedStation.endTime) : NaN;
      const isBeforeMappedStart = Number.isFinite(mappedStartMs) && nowMs < mappedStartMs;
      const isAfterMappedEnd = Number.isFinite(mappedEndMs) && nowMs > mappedEndMs;
      if (mappedStation && (isBeforeMappedStart || isAfterMappedEnd)) {
        const overlappingId = findOverlappingCoreStationId(resolvedWindow, coreStations, nowMs);
        if (overlappingId) {
          const overlappingStation = coreStations.find(st => st && st.id === overlappingId);
          const ovStartMs = overlappingStation ? getValidTimeMs(overlappingStation.time) : NaN;
          const ovEndMs = overlappingStation ? getValidTimeMs(overlappingStation.endTime) : NaN;
          if (Number.isFinite(ovStartMs) && Number.isFinite(ovEndMs) && nowMs >= ovStartMs && nowMs <= ovEndMs) {
            stationId = overlappingId;
          }
        }
      }
    }
  }

  return stationId;
}

function getValidTimeMs(value) {
  if (value == null) return NaN;
  const ms = value instanceof Date
    ? value.getTime()
    : (typeof value === "number" ? value : new Date(value).getTime());
  return Number.isFinite(ms) ? ms : NaN;
}

const CORE_STATION_ORDER = Object.freeze({
  imsak: 0,
  fajr: 1,
  nafila_fajr: 2,
  subh: 3,
  bayn: 4,
  morning_deeds: 5,
  shuruq: 6,
  nafila_dhuhr: 7,
  dhuhr: 8,
  nafila_asr: 9,
  asr: 10,
  ghuroob: 11,
  eve_deeds: 12,
  iftar: 13.5,
  maghrib: 13,
  nafila_maghrib: 14,
  ghufayla: 15,
  isha: 16,
  watira: 17,
  layl: 18,
  sahar: 19
});

function hasDateSpecificSpec(spec) {
  if (!spec || typeof spec !== "object") return false;
  if (spec.all_month === true) return false;
  return Boolean(
    typeof spec.hijri_day === "number" ||
    (Array.isArray(spec.hijri_days) && spec.hijri_days.length > 0) ||
    (spec.hijri_day_range && typeof spec.hijri_day_range.start === "number") ||
    spec.hijri_last_day === true ||
    typeof spec.weekday_occurrence === "number" ||
    typeof spec.solar_day === "number"
  );
}

function getDeedSpecificityTier(st) {
  if (!st || typeof st !== "object") return 5;
  const raw = st.rawItem && typeof st.rawItem === "object" ? st.rawItem : st;
  const ew = raw && raw.execution_window && typeof raw.execution_window === "object" ? raw.execution_window : null;
  if (ew) {
    if (ew.recurrence === "daily" || ew.recurrence === "anytime") return 5;
    if (ew.recurrence === "monthly") return 2;
    if (ew.recurrence === "weekly") {
      if (st.isOccasion === true) return 1;
      return 3;
    }
    if (ew.recurrence === "annual" || typeof ew.hijri_month === "number" || typeof ew.solar_month === "number" || Boolean(ew.solar_range)) {
      if (Array.isArray(ew.dates) && ew.dates.length > 0) {
        if (ew.dates.some(hasDateSpecificSpec)) return 1;
      }
      if (hasDateSpecificSpec(ew)) return 1;
      if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) return 3;
      if (ew.solar_range || ew.all_month === true || typeof ew.hijri_month === "number" || typeof ew.solar_month === "number") return 4;
    }
    if (hasDateSpecificSpec(ew)) return 1;
    if (Array.isArray(ew.weekdays) && ew.weekdays.length > 0) return 3;
  }
  if (st.isWeekly === true || raw.temporal === "أسبوعي / أيام الأسبوع") return 3;
  if (st.isOccasion === true) return 1;
  return 5;
}

function parseNumericCatalogId(st) {
  if (!st || typeof st !== "object") return Infinity;
  if (st.rawItem && Number.isInteger(st.rawItem.id)) return st.rawItem.id;
  if (Number.isInteger(st.id)) return st.id;
  const m = /^m-(\d+)$/.exec(String(st.id || ""));
  return m ? Number(m[1]) : Infinity;
}

function compareStationIds(a, b) {
  const aId = a && a.id != null ? String(a.id) : "";
  const bId = b && b.id != null ? String(b.id) : "";
  if (aId < bId) return -1;
  if (aId > bId) return 1;
  return 0;
}

function compareDeedsBySpecificity(a, b) {
  const tierDiff = getDeedSpecificityTier(a) - getDeedSpecificityTier(b);
  if (tierDiff !== 0) return tierDiff;
  const numA = parseNumericCatalogId(a);
  const numB = parseNumericCatalogId(b);
  if (numA !== numB) return numA - numB;
  return compareStationIds(a, b);
}

function compareStationTieBreak(a, b) {
  const aRank = a && Object.hasOwn(CORE_STATION_ORDER, a.id) ? CORE_STATION_ORDER[a.id] : null;
  const bRank = b && Object.hasOwn(CORE_STATION_ORDER, b.id) ? CORE_STATION_ORDER[b.id] : null;
  if (aRank !== null && bRank !== null) {
    if (aRank !== bRank) return aRank - bRank;
    return compareStationIds(a, b);
  }
  if (aRank !== null) return -1;
  if (bRank !== null) return 1;
  return compareDeedsBySpecificity(a, b);
}

function partitionStations(now, stations) {
  const activeNow = [];
  const upcoming = [];
  const endedFixed = [];
  const anytime = [];
  const list = Array.isArray(stations) ? stations : [];
  const nowMs = getValidTimeMs(now);
  const effectiveNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  list.forEach(st => {
    if (!st) return;
    const startMs = getValidTimeMs(st.time);
    const endMs = getValidTimeMs(st.endTime);
    if (st.untimed || st.scheduleMode === "anytime" || !Number.isFinite(startMs)) {
      anytime.push(st);
    } else {
      const effectiveEndMs = Number.isFinite(endMs) ? endMs : startMs;
      if (effectiveNowMs >= startMs && effectiveNowMs <= effectiveEndMs) {
        activeNow.push(st);
      } else if (effectiveNowMs < startMs) {
        upcoming.push(st);
      } else {
        endedFixed.push(st);
      }
    }
  });
  const makeTimeComparator = dir => (a, b) => {
    const diff = (getValidTimeMs(a.time) - getValidTimeMs(b.time)) * dir;
    return (Number.isFinite(diff) && diff !== 0) ? diff : compareStationTieBreak(a, b);
  };
  activeNow.sort(makeTimeComparator(-1));
  const compareTimeAsc = makeTimeComparator(1);
  upcoming.sort(compareTimeAsc);
  endedFixed.sort(compareTimeAsc);
  anytime.sort(compareDeedsBySpecificity);
  return { activeNow, upcoming, endedFixed, anytime };
}

function sortDrawerDeeds(now, deeds) {
  if (!Array.isArray(deeds) || deeds.length === 0) return [];
  const { activeNow, upcoming, endedFixed, anytime } = partitionStations(now, deeds);
  return [...activeNow, ...upcoming, ...endedFixed, ...anytime];
}

function buildAlertSpecialStations(dayPt, eveningSunnah, ongoingSunnah = null, isPreFajr = false) {
  const activeNightSunnah = (isPreFajr && hasValidMidnight(ongoingSunnah)) ? ongoingSunnah : eveningSunnah;
  const midnightTime = activeNightSunnah.middleOfTheNight;
  const midnightNightStart = activeNightSunnah && isValidDateObj(activeNightSunnah.start)
    ? activeNightSunnah.start
    : null;
  const dayAnchorField = dayPt && isValidDateObj(dayPt.dhuhr) ? { dayAnchor: dayPt.dhuhr } : {};
  return {
    midnight: { id: "midnight", name: "منتصف الليل الشرعي", time: midnightTime, nightStart: midnightNightStart },
    shuruq: { id: "shuruq", name: "صلاة الشروق", time: computeShuruqStart(dayPt), ...dayAnchorField }
  };
}

const PRAYER_ASSOCIATED_STATION_MAP = {
  fajr: "subh",
  nafila_fajr: "subh",
  nafila_dhuhr: "dhuhr",
  nafila_asr: "asr",
  ghuroob: "maghrib",
  nafila_maghrib: "maghrib",
  ghufayla: "maghrib",
  watira: "isha"
};

const PRE_PRAYER_STATION_IDS = new Set([
  "fajr",
  "nafila_fajr",
  "nafila_dhuhr",
  "nafila_asr",
  "ghuroob"
]);

const NAWAFIL_STATION_IDS = new Set([
  "nafila_fajr",
  "nafila_dhuhr",
  "nafila_asr",
  "nafila_maghrib",
  "watira",
  "ghufayla"
]);

/**
 * الحكم الشرعي لصيام اليوم بحسب التاريخ الهجري (كائن أو مفتاح YYYY-MM-DD).
 * يرجع: "prohibited" (العيدان)، "discouraged" (عاشوراء)، "obligatory" (رمضان)، أو "allowed".
 */
function getFastingDayRuling(dateKeyOrObj) {
  let m = 0;
  let d = 0;
  if (typeof dateKeyOrObj === "string") {
    const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(dateKeyOrObj.trim());
    if (match) {
      m = Number(match[1]);
      d = Number(match[2]);
    }
  } else if (dateKeyOrObj && typeof dateKeyOrObj === "object") {
    m = Math.trunc(Number(dateKeyOrObj.month) || 0);
    d = Math.trunc(Number(dateKeyOrObj.day) || 0);
  }
  if (m < 1 || m > 12 || d < 1 || d > 30) return "allowed";
  if ((m === 10 && d === 1) || (m === 12 && d === 10)) return "prohibited";
  if (m === 1 && d === 10) return "discouraged";
  if (m === 9) return "obligatory";
  return "allowed";
}

/**
 * تصنيف يوم الصيام (واجب/مستحب) بحسب التاريخ الهجري ويوم الأسبوع.
 * مصدر واحد تستخدمه الصفحة الرئيسية والتنبيهات والإمساكية.
 */
function getFastingDayInfo({ month, day, dow = null, daysInMonth = 30 } = {}) {
  const m = Math.trunc(Number(month) || 0);
  const d = Math.trunc(Number(day) || 0);
  if (m < 1 || m > 12 || d < 1 || d > 30) return null;

  // أيام لا يُعدّ صيامها: 1 شوال (عيد الفطر)، 10 ذي الحجة (عيد الأضحى)، 10 محرم (عاشوراء).
  const ruling = getFastingDayRuling({ month: m, day: d });
  if (ruling === "prohibited" || ruling === "discouraged") return null;

  if (ruling === "obligatory") {
    return { type: "obligatory", occasion: "", reason: "شهر رمضان", reasons: ["شهر رمضان"] };
  }

  const distinctiveReasons = [];
  const addReason = txt => {
    if (txt && !distinctiveReasons.includes(txt)) distinctiveReasons.push(txt);
  };

  if (m === 1 && d >= 1 && d <= 9) {
    addReason("أول تسعة من محرم");
  } else if (m === 3) {
    if (d === 1) addReason("أول ربيع الأول");
    else if (d === 17) addReason("المولد النبوي");
  } else if (m === 7) {
    if (d === 1) addReason("أول رجب");
    else if (d === 27) addReason("يوم المبعث");
    else if (daysInMonth >= 29 && d === daysInMonth) addReason("آخر يوم من رجب");
  } else if (m === 8) {
    if (d === 1) addReason("أول شعبان");
    else if (daysInMonth >= 29 && d >= daysInMonth - 2) addReason("أواخر شعبان");
  } else if (m === 11 && d === 25) {
    addReason("دحو الأرض");
  } else if (m === 12) {
    if (d === 9) addReason("يوم عرفة");
    else if (d >= 1 && d <= 8) addReason("العشر من ذي الحجة");
    else if (d === 18) addReason("عيد الغدير");
    else if (d === 24) addReason("يوم المباهلة");
  }

  if (d === 13 || d === 14 || d === 15) addReason("الأيام البيض");

  const isWeekly = dow === 1 || dow === 4;
  if (!distinctiveReasons.length && !isWeekly) return null;

  return {
    type: "recommended",
    occasion: distinctiveReasons[0] || "",
    reason: distinctiveReasons[0] || "",
    reasons: distinctiveReasons,
    isWeekly
  };
}

/** محطتا الإمساك والإفطار ليوم الصيام (تظهران فقط في يوم صيام واجب أو مستحب). */
function buildFastingStations(dayPt, hijri, dow, daysInMonth = 30) {
  if (!dayPt || !hijri) return [];
  const fasting = getFastingDayInfo({ month: hijri.month, day: hijri.day, dow, daysInMonth });
  if (!fasting) return [];
  const isObligatory = fasting.type === "obligatory";
  const kind = isObligatory ? "الصيام الواجب" : "الصيام المستحب";
  const reason = fasting.reason || (fasting.isWeekly ? "صيام الاثنين والخميس" : "");
  const dayAnchorField = isValidDateObj(dayPt.dhuhr) ? { dayAnchor: dayPt.dhuhr } : {};
  const out = [];
  if (isValidDateObj(dayPt.fajr)) {
    out.push({
      id: "imsak",
      name: "الإمساك",
      kind,
      category: "fasting",
      fastingType: fasting.type,
      isCore: true,
      desc: `وقت الإمساك عن المفطرات قبل طلوع الفجر بعشر دقائق احتياطاً${reason ? ` — ${reason}` : ""}.`,
      time: addMins(dayPt.fajr, -10),
      endTime: dayPt.fajr,
      ...dayAnchorField,
      steps: [
        { title: "النية", text: `نيّة الصيام قربةً إلى الله تعالى${isObligatory ? " (صيام شهر رمضان)" : ""}.` },
        { title: "الإمساك", text: "الإمساك عن الأكل والشرب وسائر المفطرات من طلوع الفجر الصادق حتى دخول وقت المغرب." }
      ]
    });
  }
  if (isValidDateObj(dayPt.maghrib)) {
    out.push({
      id: "iftar",
      name: "الإفطار",
      kind,
      category: "fasting",
      fastingType: fasting.type,
      isCore: true,
      desc: `وقت الإفطار عند دخول المغرب${reason ? ` — ${reason}` : ""}.`,
      time: dayPt.maghrib,
      endTime: addMins(dayPt.maghrib, 20),
      ...dayAnchorField,
      steps: [
        { title: "دعاء الإفطار", text: "«اللهم لك صمتُ وعلى رزقك أفطرتُ وعليك توكلتُ»." },
        { title: "الإفطار", text: "الإفطار بعد دخول وقت المغرب، والبدء بتمر أو ماء، ثم أداء صلاة المغرب." }
      ]
    });
  }
  return out;
}

// مقدار أداء الفريضة اللاحقة (أربع ركعات تقريباً): آخر وقت الظهر والمغرب يسبق آخر وقت العصر والعشاء بهذا المقدار
const NEXT_PRAYER_RESERVE_MINUTES = 10;

function endBeforeNextPrayer(endTime, startTime) {
  if (!isValidDateObj(endTime) || !isValidDateObj(startTime)) return endTime;
  const earlier = addMins(endTime, -NEXT_PRAYER_RESERVE_MINUTES);
  return earlier.getTime() > startTime.getTime() ? earlier : endTime;
}

// أقسام الأعمال داخل بطاقات الصلوات (الواجبة والمستحبة): قبل الصلاة، أثناء الصلاة، بعد الصلاة، وأعمال هذا الوقت
const PRAYER_PHASE_STATION_IDS = new Set([
  "subh", "dhuhr", "asr", "maghrib", "isha",
  "nafila_fajr", "nafila_dhuhr", "nafila_asr", "nafila_maghrib", "ghufayla", "watira", "layl"
]);

const PRAYER_PHASES = Object.freeze([
  Object.freeze({ key: "before", label: "قبل الصلاة" }),
  Object.freeze({ key: "during", label: "أثناء الصلاة" }),
  Object.freeze({ key: "after", label: "بعد الصلاة" }),
  Object.freeze({ key: "general", label: "أعمال هذا الوقت" })
]);

function isPrayerPhaseStation(stationId) {
  return PRAYER_PHASE_STATION_IDS.has(stationId);
}

function getDeedPrayerPhase(deed) {
  const raw = deed && deed.rawItem ? deed.rawItem : deed;
  const ew = raw && raw.execution_window;
  const pos = ew && ew.trigger_position;
  if (pos === "before" || pos === "during" || pos === "after") return pos;
  const title = raw && typeof raw.title === "string" ? raw.title : (deed && typeof deed.name === "string" ? deed.name : "");
  if (/في (سجدة|سجود|ركوع|قنوت)|أثناء/.test(title) && !title.includes("سجدة الشكر")) return "during";
  return "general";
}

const DEFAULT_TIMER_FILTERS = Object.freeze({
  obligatory: true,
  nightPrayer: false,
  nawafil: false,
  taqibat: true,
  adhkar: true,
  fastObligatory: true,
  fastRecommended: false,
  nightPrayerBeforeNawafil: false
});

function isTimerFilterLocked(filters, key) {
  return key === "obligatory" || key === "fastObligatory" || (key === "nightPrayer" && normalizeTimerFilters(filters).nawafil);
}

function toggleTimerFilterState(current, key) {
  const f = normalizeTimerFilters(current);
  if (key === "obligatory" || key === "fastObligatory") return f;
  if (key === "nightPrayer") return f.nawafil ? f : { ...f, nightPrayer: !f.nightPrayer };
  if (key === "nawafil") {
    return f.nawafil
      ? { ...f, nawafil: false, nightPrayer: Boolean(f.nightPrayerBeforeNawafil) }
      : { ...f, nightPrayerBeforeNawafil: Boolean(f.nightPrayer), nawafil: true, nightPrayer: true };
  }
  if (key === "taqibat" || key === "adhkar" || key === "fastRecommended") return { ...f, [key]: !f[key] };
  return f;
}

function getStationFilterCategory(st) {
  if (!st || typeof st !== "object") return "adhkar";
  if (st.id === "imsak" || st.id === "iftar") return st.fastingType === "obligatory" ? "fastObligatory" : "fastRecommended";
  if (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)) return "obligatory";
  if (st.id === "shuruq") return "optIn";
  if (st.id === "layl") return "nightPrayer";
  if (st.id === "eve_deeds") return "adhkar";
  if (NAWAFIL_STATION_IDS.has(st.id)) return "nawafil";
  return "adhkar";
}

const taqibatDeedCache = new WeakMap();

function isTaqibatDeed(deed) {
  if (!deed || typeof deed !== "object") return false;
  const raw = deed.rawItem || deed;
  const cacheKey = raw && typeof raw === "object" ? raw : deed;
  if (taqibatDeedCache.has(cacheKey)) return taqibatDeedCache.get(cacheKey);
  const result = normArSafe(raw.type || deed.kind || "").includes("تعقيب")
    || (raw.title ? getItemNormField(raw, "_normTitle", "title") : normArSafe(deed.name || "")).includes("تعقيب")
    || getItemNormField(raw, "_normMain", "main").includes("تعقيب");
  taqibatDeedCache.set(cacheKey, result);
  return result;
}

const EMPTY_ARRAY_SENTINEL = Object.freeze([]);
const filterWorshipScheduleCache = [];
const FILTER_SCHEDULE_CACHE_MAX = 4;

function filterWorshipSchedule(coreStations = [], groupedMafatih = null, anytimeDeeds = [], filters = DEFAULT_TIMER_FILTERS) {
  const f = normalizeTimerFilters(filters);
  const coreKey = Array.isArray(coreStations)
    ? (coreStations.length === 0 ? EMPTY_ARRAY_SENTINEL : coreStations)
    : EMPTY_ARRAY_SENTINEL;
  const groupedKey = groupedMafatih && typeof groupedMafatih.forEach === "function" ? groupedMafatih : null;
  const anytimeKey = Array.isArray(anytimeDeeds)
    ? (anytimeDeeds.length === 0 ? EMPTY_ARRAY_SENTINEL : anytimeDeeds)
    : EMPTY_ARRAY_SENTINEL;
  const filterKey = `${f.nightPrayer ? 1 : 0}${f.nawafil ? 1 : 0}${f.taqibat ? 1 : 0}${f.adhkar ? 1 : 0}${f.fastObligatory ? 1 : 0}${f.fastRecommended ? 1 : 0}`;

  for (let i = 0; i < filterWorshipScheduleCache.length; i++) {
    const entry = filterWorshipScheduleCache[i];
    if (
      entry.coreKey === coreKey &&
      entry.groupedKey === groupedKey &&
      entry.anytimeKey === anytimeKey &&
      entry.filterKey === filterKey
    ) {
      return entry.result;
    }
  }

  const filteredGroupedMafatih = new Map();
  if (groupedKey) {
    groupedKey.forEach((deeds, stationId) => {
      if (!Array.isArray(deeds) || !deeds.length) return;
      const kept = deeds.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar));
      if (kept.length > 0) filteredGroupedMafatih.set(stationId, kept);
    });
  }

  const visibleCoreStations = coreKey !== EMPTY_ARRAY_SENTINEL
    ? coreKey.filter(st => {
      if (!st) return false;
      if (st.id === "eve_deeds") {
        const eveItems = filteredGroupedMafatih.get("eve_deeds");
        if (!Array.isArray(eveItems) || eveItems.length === 0) return false;
      }
      const cat = getStationFilterCategory(st);
      if (cat === "obligatory" || cat === "optIn") return true;
      return Boolean(f[cat]);
    })
    : [];

  const filteredAnytimeDeeds = anytimeKey !== EMPTY_ARRAY_SENTINEL
    ? anytimeKey.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar))
    : [];

  const result = {
    coreStations: visibleCoreStations,
    groupedMafatih: filteredGroupedMafatih,
    anytimeDeeds: filteredAnytimeDeeds
  };

  if (filterWorshipScheduleCache.length >= FILTER_SCHEDULE_CACHE_MAX) {
    filterWorshipScheduleCache.shift();
  }
  filterWorshipScheduleCache.push({ coreKey, groupedKey, anytimeKey, filterKey, result });
  return result;
}

function groupSectionStations(items = [], options = {}) {
  if (!Array.isArray(items) || !items.length) return [];
  if (options && options.mode === "active") {
    const filtered = items.filter(Boolean);
    return filtered.length ? [{ type: "standalone", items: filtered }] : [];
  }
  const obligatoryPresent = new Set();
  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (st && (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id))) {
      obligatoryPresent.add(st.id);
    }
  }

  const preByPrayer = new Map();
  const postByPrayer = new Map();
  const claimedIds = new Set();
  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (!st) continue;
    const parentPrayerId = PRAYER_ASSOCIATED_STATION_MAP[st.id];
    if (parentPrayerId && obligatoryPresent.has(parentPrayerId)) {
      const targetMap = PRE_PRAYER_STATION_IDS.has(st.id) ? preByPrayer : postByPrayer;
      if (!targetMap.has(parentPrayerId)) targetMap.set(parentPrayerId, []);
      targetMap.get(parentPrayerId).push(st);
      claimedIds.add(st.id);
    }
  }

  const blocks = [];
  let standaloneBuf = [];
  const flushStandalone = () => {
    if (standaloneBuf.length > 0) {
      blocks.push({ type: "standalone", items: standaloneBuf });
      standaloneBuf = [];
    }
  };

  for (let i = 0; i < items.length; i++) {
    const st = items[i];
    if (!st || claimedIds.has(st.id)) continue;
    if (obligatoryPresent.has(st.id)) {
      flushStandalone();
      const preAssociated = preByPrayer.get(st.id) || [];
      const postAssociated = postByPrayer.get(st.id) || [];
      blocks.push({
        type: "prayer-group",
        prayer: st,
        preAssociated,
        postAssociated,
        associated: [...preAssociated, ...postAssociated]
      });
    } else {
      standaloneBuf.push(st);
    }
  }
  flushStandalone();
  return blocks;
}

const WorshipSchedule = {
  addMins,
  resolveIslamicDayContext,
  resolveScheduleTimeContext,
  buildPrayerSteps2Rak,
  buildPrayerSteps4Rak,
  normArSafe,
  getItemNormField,
  hasArWord,
  classifyNocturnalPractice,
  buildCoreWorshipStations,
  buildAlertSpecialStations,
  resolveClassifiedWindow,
  resolveParentStationId,
  partitionStations,
  sortDrawerDeeds,
  CORE_STATION_ORDER,
  DYNAMIC_RESOLVED_ANCHOR_MAP,
  getDeedSpecificityTier,
  compareDeedsBySpecificity,
  OBLIGATORY_PRAYER_IDS,
  PRAYER_ASSOCIATED_STATION_MAP,
  PRE_PRAYER_STATION_IDS,
  NAWAFIL_STATION_IDS,
  DEFAULT_TIMER_FILTERS,
  normalizeTimerFilters,
  isTimerFilterLocked,
  toggleTimerFilterState,
  getStationFilterCategory,
  isTaqibatDeed,
  filterWorshipSchedule,
  getFastingDayRuling,
  getFastingDayInfo,
  buildFastingStations,
  getDeedPrayerPhase,
  isPrayerPhaseStation,
  PRAYER_PHASES,
  groupSectionStations,
  lookupDayBucketIds
};

if (typeof coreHooks !== "undefined" && coreHooks) {
  coreHooks.getFastingDayRuling = getFastingDayRuling;
}

export default WorshipSchedule;
