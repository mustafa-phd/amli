import { computeNightBoundaries } from "./prayer-timing.js";
import TzDate from "./tz-date.js";

function addMins(d, m) {
  return new Date(d.getTime() + m * 60000);
}

function isValidDate(d) {
  return Boolean(d && typeof d.getTime === "function" && !Number.isNaN(d.getTime()));
}

function hasValidMidnight(sunnahObj) {
  return Boolean(sunnahObj && isValidDate(sunnahObj.middleOfTheNight));
}

function getSunsetBoundary(pt) {
  if (!pt || typeof pt !== "object") return null;
  if (isValidDate(pt.sunset)) return pt.sunset;
  if (isValidDate(pt.maghrib)) return pt.maghrib;
  return null;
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
  const ref = isValidDate(now) ? now : new Date(now);
  const calendarDayPt = (baseTimes && baseTimes.pt) || null;
  const calendarDaySunnah = (baseTimes && baseTimes.sunnah) || null;
  const boundary = getSunsetBoundary(calendarDayPt);
  const isAfterSunset = Boolean(boundary && ref >= boundary);
  const isPreFajr = !isAfterSunset && Boolean(calendarDayPt && isValidDate(calendarDayPt.fajr) && ref < calendarDayPt.fajr);

  const dayPt = (isAfterSunset && nextBaseTimes && nextBaseTimes.pt)
    ? nextBaseTimes.pt
    : calendarDayPt;
  const eveningPt = (isPreFajr && prevBaseTimes && prevBaseTimes.pt)
    ? prevBaseTimes.pt
    : calendarDayPt;

  const prevSunset = isPreFajr
    ? (getSunsetBoundary(prevBaseTimes && prevBaseTimes.pt)
      || (baseTimes && isValidDate(baseTimes.prevSunset) ? baseTimes.prevSunset : null))
    : null;

  const computedOngoing = (isPreFajr && isValidDate(prevSunset) && dayPt && isValidDate(dayPt.fajr))
    ? computeNightBoundaries(prevSunset, dayPt.fajr)
    : null;

  const ongoingNight = isPreFajr
    ? (hasValidMidnight(ongoingSunnah) ? ongoingSunnah
      : hasValidMidnight(computedOngoing) ? computedOngoing
      : hasValidMidnight(baseTimes && baseTimes.ongoingNight) ? baseTimes.ongoingNight
      : hasValidMidnight(baseTimes && baseTimes.prevSunnah) ? baseTimes.prevSunnah
      : (prevBaseTimes && prevBaseTimes.sunnah) || calendarDaySunnah)
    : ((baseTimes && (baseTimes.ongoingNight || baseTimes.prevSunnah))
      || (prevBaseTimes && prevBaseTimes.sunnah)
      || null);

  const eveningSunnah = isPreFajr
    ? (ongoingNight || calendarDaySunnah)
    : calendarDaySunnah;

  const nextFajr = isAfterSunset
    ? ((dayPt && dayPt !== calendarDayPt && isValidDate(dayPt.fajr))
      ? dayPt.fajr
      : ((baseTimes && isValidDate(baseTimes.nextFajr))
        ? baseTimes.nextFajr
        : (nextBaseTimes && nextBaseTimes.pt && isValidDate(nextBaseTimes.pt.fajr)
          ? nextBaseTimes.pt.fajr
          : (dayPt && isValidDate(dayPt.fajr) ? addMins(dayPt.fajr, 1440) : null))))
    : ((baseTimes && isValidDate(baseTimes.nextFajr))
      ? baseTimes.nextFajr
      : (nextBaseTimes && nextBaseTimes.pt && isValidDate(nextBaseTimes.pt.fajr)
        ? nextBaseTimes.pt.fajr
        : (dayPt && isValidDate(dayPt.fajr) ? addMins(dayPt.fajr, 1440) : null)));

  const schedulePt = ((isAfterSunset || isPreFajr) && dayPt && eveningPt)
    ? {
        ...dayPt,
        fajr: dayPt.fajr,
        sunrise: dayPt.sunrise,
        dhuhr: dayPt.dhuhr,
        asr: dayPt.asr,
        sunset: dayPt.sunset,
        maghrib: eveningPt.maghrib,
        isha: eveningPt.isha
      }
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

function resolveIslamicDayContext({ now = new Date(), pt = null, prevPt = null, nextPt = null, timeZone = "" } = {}) {
  const ref = now instanceof Date ? now : new Date(now);
  const boundary = getSunsetBoundary(pt);
  const sunsetRolled = Boolean(boundary && ref >= boundary);
  const rollover = sunsetRolled ? 1 : 0;
  const isPreFajr = !sunsetRolled && Boolean(pt && isValidDate(pt.fajr) && ref < pt.fajr);
  const solarPhase = (sunsetRolled || isPreFajr) ? "night" : "day";
  const civilDate = TzDate.getCivilDate(ref, timeZone);
  const shiftedCivilDate = TzDate.shiftCivilDate(civilDate, rollover);
  const shiftedGreg = TzDate.civilDateToUtcNoon(shiftedCivilDate);
  const islamicDow = shiftedCivilDate.dow;

  let nightStart = null;
  let nightEnd = null;
  if (isPreFajr) {
    const prevBoundary = getSunsetBoundary(prevPt);
    nightStart = prevBoundary || (boundary ? addMins(boundary, -1440) : null);
    nightEnd = pt && isValidDate(pt.fajr) ? pt.fajr : null;
  } else {
    nightStart = boundary;
    nightEnd = (nextPt && isValidDate(nextPt.fajr))
      ? nextPt.fajr
      : (pt && isValidDate(pt.fajr) ? addMins(pt.fajr, 1440) : null);
  }

  return {
    islamicDow,
    solarPhase,
    nightStart,
    nightEnd,
    sunsetRolled,
    isAfterSunset: sunsetRolled,
    isPreFajr,
    rollover,
    shiftedGreg,
    civilDate,
    shiftedCivilDate
  };
}

function buildPrayerSteps2Rak(qiraah1, qiraah2, hasQunut = true) {
  return [
    {
      title: "الركعة الأولى",
      text: `الوقوف تجاه القبلة، تكبيرة الإحرام «الله أكبر»، ثم قراءة سورة الفاتحة، ثم ${qiraah1}، ثم الركوع (سبحان ربي العظيم وبحمده)، ثم الاعتدال واقفاً، ثم السجدة الأولى (سبحان ربي الأعلى وبحمده)، ثم الجلوس بين السجدتين، ثم السجدة الثانية، ثم القيام للركعة الثانية.`
    },
    {
      title: "الركعة الثانية والتشهد والتسليم",
      text: `قراءة سورة الفاتحة، ثم ${qiraah2}، ${hasQunut ? "ثم رفع اليدين للقنوت والدعاء قبل الركوع، " : ""}ثم الركوع والاعتدال، ثم السجدة الأولى فالجلوس فالسجدة الثانية، ثم الجلوس لقراءة التشهد («أشهد أن لا إله إلا الله...») ثم التسليم («السلام عليك أيها النبي... السلام علينا... السلام عليكم ورحمة الله وبركاته»).`
    }
  ];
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

function normArSafe(s) {
  return (s || "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/[ىی]/g, "ي")
    .replace(/ک/g, "ك")
    .replace(/ة/g, "ه")
    .replace(/ذو القعده/g, "ذي القعده")
    .replace(/ذو الحجه/g, "ذي الحجه");
}

function hasArWord(text, stem) {
  if (!text) return false;
  const re = new RegExp(`(?:^|[\\s،.:؛()«»\\-/])(?:و|ف|ب|ل|ك)?(?:ال)?${stem}(?=$|[\\s،.:؛()«»\\-/])`);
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
  const titleNorm = normArSafe(it.title);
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

function partitionNocturnalItems(items) {
  const nightItems = [];
  const dayItems = [];
  if (!Array.isArray(items)) return { nightItems, dayItems };
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (classifyNocturnalPractice(it).isNocturnal) {
      nightItems.push(it);
    } else {
      dayItems.push(it);
    }
  }
  return { nightItems, dayItems };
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
  showIshaOpt = false
} = {}) {
  const ctx = scheduleCtx && typeof scheduleCtx === "object" ? scheduleCtx : null;
  const effectiveNow = (now !== undefined && now !== null) ? now : (ctx ? ctx.now : new Date());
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
  const isPreFajr = typeof isPreFajrArg === "boolean"
    ? isPreFajrArg
    : (ctx && typeof ctx.isPreFajr === "boolean"
      ? ctx.isPreFajr
      : (!effectiveIsAfterSunset && effectiveNow < effectiveDayPt.fajr));
  const ongoingMidnight = (isPreFajr && effectiveOngoingSunnah && effectiveOngoingSunnah.middleOfTheNight && !Number.isNaN(effectiveOngoingSunnah.middleOfTheNight.getTime()))
    ? effectiveOngoingSunnah.middleOfTheNight
    : effectiveEveningSunnah.middleOfTheNight;
  const daySunsetBoundary = getSunsetBoundary(effectiveDayPt);
  const eveningSunsetBoundary = getSunsetBoundary(effectiveEveningPt);
  const eveDeedsStart = isPreFajr
    ? (effectivePrevSunset
      || (effectiveEveningPt !== effectiveDayPt ? eveningSunsetBoundary : null)
      || (daySunsetBoundary ? addMins(daySunsetBoundary, -1440) : null))
    : (eveningSunsetBoundary || daySunsetBoundary);
  const eveDeedsEnd = isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr;

  return [
    {
      id: "fajr",
      desc: "أذكار الاستيقاظ والاستعداد الروحي قبل طلوع الفجر، تبدأ بالحمد والشكر على تجدد الحياة وطلب البركة في اليوم.",
      name: "الفجر",
      kind: "أذكار الفجر",
      category: "deed",
      isCore: true,
      time: effectiveDayPt.fajr,
      endTime: addMins(effectiveDayPt.fajr, 15),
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
      time: addMins(effectiveDayPt.fajr, 2),
      endTime: effectiveDayPt.sunrise,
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
      time: addMins(effectiveDayPt.fajr, 22),
      endTime: effectiveDayPt.sunrise,
      steps: [
        { title: "الجلوس في المصلى", text: "البقاء في المصلى متجهاً للقبلة على طهارة الوضوء." },
        { title: "الأداء", text: "قراءة دعاء العهد، ودعاء الصباح، وسورة يس، والاستغفار والتسبيح حتى طلوع الشمس." }
      ]
    },
    {
      id: "morning_deeds",
      desc: "أذكار وأدعية الصباح وساعات النهار الأولى بعد طلوع الشمس حتى زوالها، للاستعانة بالله وطلب البركة والتوفيق في السعي اليومي.",
      name: "أعمال الصباح والنهار",
      kind: "أذكار وأعمال صباحية",
      category: "deed",
      isCore: true,
      time: effectiveDayPt.sunrise,
      endTime: effectiveDayPt.dhuhr,
      steps: [
        { title: "الاستقبال والذكر", text: "بدء ساعات النهار بعد طلوع الشمس بذكر الله وحمده، والصلاة على محمد وآل محمد، وقراءة أذكار الصباح المأثورة." },
        { title: "أعمال ساعات النهار", text: "المواظبة على الأدعية والأعمال المنسوبة للأئمة عليهم السلام في الساعات الأولى من النهار وطلب الرزق الحلال والتوفيق حتى وقت الزوال." }
      ]
    },
    ...(showShuruq ? [{
      id: "shuruq",
      desc: "ركعتان مستحبتان بعد ارتفاع الشمس تُؤدّيان شكراً لله وطلباً للبركة والتوفيق في السعي.",
      name: "صلاة الشروق",
      kind: "ركعتان",
      category: "deed",
      isCore: true,
      time: addMins(effectiveDayPt.sunrise, 15),
      endTime: addMins(effectiveDayPt.sunrise, 60),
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
      endTime: effectiveDayPt.sunset,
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
      endTime: effectiveDayPt.sunset,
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
      time: addMins(effectiveDayPt.sunset, -15),
      endTime: effectiveDayPt.maghrib,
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
      endTime: endOfNight,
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
      time: addMins(effectiveEveningPt.maghrib, 12),
      endTime: effectiveEveningPt.isha,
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
      time: addMins(effectiveEveningPt.maghrib, 20),
      endTime: effectiveEveningPt.isha,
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
      time: addMins(ishaStart, 14),
      endTime: endOfNight,
      steps: [
        { title: "الجلوس والنية", text: "الجلوس متجهاً للقبلة بعد تعقيب العشاء بنية صلاة الوتيرة ركعتين من جلوس قربةً إلى الله تعالى." },
        ...buildPrayerSteps2Rak("ما تيسر من القرآن", "سورة التوحيد", true),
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
      time: isPreFajr ? ongoingMidnight : effectiveEveningSunnah.middleOfTheNight,
      endTime: isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr,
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
      time: isPreFajr ? addMins(effectiveDayPt.fajr, -45) : addMins(effectiveNextFajr, -45),
      endTime: isPreFajr ? effectiveDayPt.fajr : effectiveNextFajr,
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
  const ongoingMidnight = (isPreFajr && effectiveOngoingSunnah && effectiveOngoingSunnah.middleOfTheNight && !Number.isNaN(effectiveOngoingSunnah.middleOfTheNight.getTime()))
    ? effectiveOngoingSunnah.middleOfTheNight
    : sunnah.middleOfTheNight;
  if (isMatchedAsEve) {
    if (ctx.nightStart && ctx.nightEnd) {
      return { start: ctx.nightStart, end: ctx.nightEnd };
    }
    if (isPreFajr) {
      const start = ctx.prevSunset || ctx.eveSunset || ctx.eveningSunset || addMins(pt.sunset, -1440);
      return { start, end: pt.fajr };
    }
    const start = ctx.eveSunset || ctx.eveningSunset || pt.sunset;
    return { start, end: nextFajr };
  }
  switch (anchor) {
    case "fajr":
      return { start: addMins(pt.fajr, 14), end: pt.sunrise };
    case "sunrise":
      return { start: addMins(pt.sunrise, 15), end: addMins(pt.sunrise, 60) };
    case "dhuhr":
      return { start: addMins(pt.dhuhr, 10), end: pt.sunset };
    case "asr":
      return { start: addMins(asrStart, 10), end: pt.sunset };
    case "sunset": {
      const sunsetEnd = (ctx.dayPt && isValidDate(ctx.dayPt.maghrib)) ? ctx.dayPt.maghrib : pt.maghrib;
      return { start: addMins(pt.sunset, -12), end: sunsetEnd };
    }
    case "maghrib":
      return { start: addMins(pt.maghrib, 10), end: endOfNight };
    case "isha":
      return { start: addMins(ishaStart, 12), end: endOfNight };
    case "eve_deeds":
      if (ctx.nightStart && ctx.nightEnd) {
        return { start: ctx.nightStart, end: ctx.nightEnd };
      }
      if (isPreFajr) {
        const start = ctx.prevSunset || ctx.eveSunset || ctx.eveningSunset || addMins(pt.sunset, -1440);
        return { start, end: pt.fajr };
      }
      return { start: ctx.eveSunset || ctx.eveningSunset || pt.sunset, end: nextFajr };
    case "layl":
      return {
        start: isPreFajr ? ongoingMidnight : sunnah.middleOfTheNight,
        end: isPreFajr ? pt.fajr : nextFajr
      };
    case "sahar":
      return {
        start: isPreFajr ? addMins(pt.fajr, -45) : addMins(nextFajr, -45),
        end: isPreFajr ? pt.fajr : nextFajr
      };
    default:
      return null;
  }
}

function resolveParentStationId(it, effectiveMode, effectiveAnchor, classified, showShuruq, isMatchedAsEve = false) {
  if (effectiveMode !== "timed") return "anytime_daily";
  if ((classified && (classified.isTalisman || classified.isAntiSihr)) && effectiveAnchor === "sahar") {
    return "anytime_daily";
  }
  const titleNorm = normArSafe(it && it.title);
  const mainNorm = normArSafe(it && it.main);
  const ew = it && it.execution_window;
  if (isMatchedAsEve || (ew && ew.is_eve === true)) {
    if ((ew && ew.start_anchor === "last_third" && ew.end_anchor === "next_fajr") || effectiveAnchor === "sahar") {
      return "sahar";
    }
    return "eve_deeds";
  }
  switch (effectiveAnchor) {
    case "fajr":
      if (
        !titleNorm.includes("تعقيب صلاه الصبح") &&
        (
          hasArWord(titleNorm, "عهد") ||
          hasArWord(titleNorm, "صباح") ||
          titleNorm.includes("بين الطلوعين") ||
          titleNorm.includes("قبل طلوع الشمس") ||
          mainNorm.includes("بين الطلوعين")
        )
      ) {
        return "bayn";
      }
      return "subh";
    case "sunrise":
      return showShuruq ? "shuruq" : "morning_deeds";
    case "day_hour": {
      const hr = ew && Number.isInteger(ew.day_hour) ? ew.day_hour : 1;
      if (hr <= 4) return "morning_deeds";
      if (hr <= 8) return "dhuhr";
      return "asr";
    }
    case "dhuhr":
      return "dhuhr";
    case "asr":
      return "asr";
    case "sunset":
      return "ghuroob";
    case "maghrib":
      return "maghrib";
    case "isha":
      return "isha";
    case "eve_deeds":
      return "eve_deeds";
    case "layl":
      return "layl";
    case "sahar":
      return "sahar";
    default:
      return "anytime_daily";
  }
}

function partitionStations(now, stations) {
  const activeNow = [];
  const upcoming = [];
  const endedFixed = [];
  const anytime = [];
  stations.forEach(st => {
    if (st.untimed || st.scheduleMode === "anytime" || !st.time) {
      anytime.push(st);
    } else if (now >= st.time && now <= st.endTime) {
      activeNow.push(st);
    } else if (now < st.time) {
      upcoming.push(st);
    } else {
      endedFixed.push(st);
    }
  });
  activeNow.sort((a, b) => b.time - a.time);
  upcoming.sort((a, b) => a.time - b.time);
  endedFixed.sort((a, b) => a.time - b.time);
  return { activeNow, upcoming, endedFixed, anytime };
}

function buildAlertSpecialStations(dayPt, eveningSunnah, ongoingSunnah = null, isPreFajr = false) {
  const midnightTime = (isPreFajr && ongoingSunnah && ongoingSunnah.middleOfTheNight && !Number.isNaN(ongoingSunnah.middleOfTheNight.getTime()))
    ? ongoingSunnah.middleOfTheNight
    : eveningSunnah.middleOfTheNight;
  return {
    imsak: { id: "imsak", name: "الإمساك", time: addMins(dayPt.fajr, -10) },
    midnight: { id: "midnight", name: "منتصف الليل الشرعي", time: midnightTime },
    shuruq: { id: "shuruq", name: "صلاة الشروق", time: addMins(dayPt.sunrise, 15) }
  };
}

const OBLIGATORY_PRAYER_IDS = ["subh", "dhuhr", "asr", "maghrib", "isha"];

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
  "ghufayla",
  "shuruq"
]);

const DEFAULT_TIMER_FILTERS = Object.freeze({
  obligatory: true,
  nightPrayer: true,
  nawafil: true,
  taqibat: true,
  adhkar: true,
  nightPrayerBeforeNawafil: true
});

function normalizeTimerFilters(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const nawafil = typeof src.nawafil === "boolean" ? src.nawafil : DEFAULT_TIMER_FILTERS.nawafil;
  const nightPrayerRaw = typeof src.nightPrayer === "boolean" ? src.nightPrayer : DEFAULT_TIMER_FILTERS.nightPrayer;
  const nightPrayerBeforeNawafil = typeof src.nightPrayerBeforeNawafil === "boolean"
    ? src.nightPrayerBeforeNawafil
    : (nawafil ? true : nightPrayerRaw);
  return {
    obligatory: true,
    nightPrayer: nawafil ? true : nightPrayerRaw,
    nawafil,
    taqibat: typeof src.taqibat === "boolean" ? src.taqibat : DEFAULT_TIMER_FILTERS.taqibat,
    adhkar: typeof src.adhkar === "boolean" ? src.adhkar : DEFAULT_TIMER_FILTERS.adhkar,
    nightPrayerBeforeNawafil
  };
}

function isTimerFilterLocked(filters, key) {
  const f = normalizeTimerFilters(filters);
  if (key === "obligatory") return true;
  if (key === "nightPrayer" && f.nawafil) return true;
  return false;
}

function toggleTimerFilterState(current, key) {
  const f = normalizeTimerFilters(current);
  if (key === "obligatory") {
    return f;
  }
  if (key === "nightPrayer") {
    if (f.nawafil) return f;
    return { ...f, nightPrayer: !f.nightPrayer };
  }
  if (key === "nawafil") {
    if (!f.nawafil) {
      return {
        ...f,
        nightPrayerBeforeNawafil: Boolean(f.nightPrayer),
        nawafil: true,
        nightPrayer: true
      };
    }
    return {
      ...f,
      nawafil: false,
      nightPrayer: Boolean(f.nightPrayerBeforeNawafil)
    };
  }
  if (key === "taqibat") {
    return { ...f, taqibat: !f.taqibat };
  }
  if (key === "adhkar") {
    return { ...f, adhkar: !f.adhkar };
  }
  return f;
}

function getStationFilterCategory(st) {
  if (!st || typeof st !== "object") return "adhkar";
  if (st.category === "prayer" || OBLIGATORY_PRAYER_IDS.includes(st.id)) return "obligatory";
  if (st.id === "layl") return "nightPrayer";
  if (st.id === "eve_deeds") return "adhkar";
  if (NAWAFIL_STATION_IDS.has(st.id)) return "nawafil";
  return "adhkar";
}

function isTaqibatDeed(deed) {
  if (!deed || typeof deed !== "object") return false;
  const raw = deed.rawItem || deed;
  const typeNorm = normArSafe(raw.type || deed.kind || "");
  if (typeNorm.includes("تعقيب")) return true;
  const titleNorm = normArSafe(raw.title || deed.name || "");
  if (titleNorm.includes("تعقيب")) return true;
  const mainNorm = normArSafe(raw.main || "");
  if (mainNorm.includes("تعقيب")) return true;
  return false;
}

function filterWorshipSchedule(coreStations = [], groupedMafatih = null, anytimeDeeds = [], filters = DEFAULT_TIMER_FILTERS) {
  const f = normalizeTimerFilters(filters);
  const filteredGroupedMafatih = new Map();
  if (groupedMafatih && typeof groupedMafatih.forEach === "function") {
    groupedMafatih.forEach((deeds, stationId) => {
      if (!Array.isArray(deeds) || !deeds.length) return;
      const kept = deeds.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar));
      if (kept.length > 0) filteredGroupedMafatih.set(stationId, kept);
    });
  }

  const visibleCoreStations = Array.isArray(coreStations)
    ? coreStations.filter(st => {
      if (!st) return false;
      if (st.id === "eve_deeds") {
        const eveItems = filteredGroupedMafatih.get("eve_deeds");
        if (!Array.isArray(eveItems) || eveItems.length === 0) return false;
      }
      const cat = getStationFilterCategory(st);
      if (cat === "obligatory") return true;
      return Boolean(f[cat]);
    })
    : [];

  const filteredAnytimeDeeds = Array.isArray(anytimeDeeds)
    ? anytimeDeeds.filter(d => (isTaqibatDeed(d) ? f.taqibat : f.adhkar))
    : [];

  return {
    coreStations: visibleCoreStations,
    groupedMafatih: filteredGroupedMafatih,
    anytimeDeeds: filteredAnytimeDeeds
  };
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

function appendUniqueIds(target, seen, ids) {
  if (!Array.isArray(ids)) return;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (!seen.has(id)) {
      seen.add(id);
      target.push(id);
    }
  }
}

function resolveBucketEveContext(m, d, mLen, dow, gMonth, gDay, options = {}) {
  const mode = options && options.mode === "prayer_times" ? "prayer_times" : "calendar";
  const hasDayHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const hasDaySolar = Number.isInteger(gMonth) && Number.isInteger(gDay);
  const explicitEveDow = Number.isInteger(options && options.eveDow) ? options.eveDow : null;

  if (mode === "prayer_times") {
    return {
      mode,
      month: m,
      day: d,
      mLen,
      dow: explicitEveDow !== null ? explicitEveDow : dow,
      gMonth,
      gDay
    };
  }

  const eveOpt = options && (options.eveDate || options.eveContext);
  let eveM = hasDayHijri ? m : null;
  let eveD = hasDayHijri ? d : null;
  let eveMLen = mLen;

  if (eveOpt && typeof eveOpt === "object" && Number.isInteger(eveOpt.month) && Number.isInteger(eveOpt.day)) {
    eveM = eveOpt.month;
    eveD = eveOpt.day;
    eveMLen = Number.isInteger(eveOpt.mLen) ? eveOpt.mLen : mLen;
  } else if (hasDayHijri) {
    if (Number.isInteger(mLen) && d >= mLen) {
      eveM = m === 12 ? 1 : m + 1;
      eveD = 1;
      eveMLen = 30;
    } else {
      eveM = m;
      eveD = d + 1;
      eveMLen = mLen;
    }
  }

  const eveDow = (eveOpt && typeof eveOpt === "object" && Number.isInteger(eveOpt.dow))
    ? eveOpt.dow
    : (explicitEveDow !== null ? explicitEveDow : (Number.isInteger(dow) ? (dow + 1) % 7 : dow));

  let eveGMonth = gMonth;
  let eveGDay = gDay;
  if (eveOpt && typeof eveOpt === "object" && Number.isInteger(eveOpt.gMonth) && Number.isInteger(eveOpt.gDay)) {
    eveGMonth = eveOpt.gMonth;
    eveGDay = eveOpt.gDay;
  } else if (hasDaySolar) {
    const nextSolar = new Date(Date.UTC(2001, gMonth - 1, gDay + 1));
    eveGMonth = nextSolar.getUTCMonth() + 1;
    eveGDay = nextSolar.getUTCDate();
  }

  return {
    mode,
    month: eveM,
    day: eveD,
    mLen: eveMLen,
    dow: eveDow,
    gMonth: eveGMonth,
    gDay: eveGDay
  };
}

function lookupDayBucketIds(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  const eveIds = [];
  const dayIds = [];
  if (!buckets || typeof buckets !== "object") {
    return { eveIds, dayIds };
  }
  const eveSeen = new Set();
  const daySeen = new Set();
  const eveCtx = resolveBucketEveContext(m, d, mLen, dow, gMonth, gDay, options);

  const hasDayHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const dayIsLastDay = hasDayHijri && Number.isInteger(mLen) && d === mLen;
  const dayOcc = hasDayHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const hasEveHijri = Number.isInteger(eveCtx.month) && Number.isInteger(eveCtx.day) && eveCtx.month >= 1 && eveCtx.month <= 12 && eveCtx.day >= 1 && eveCtx.day <= 30;
  const eveIsLastDay = hasEveHijri && Number.isInteger(eveCtx.mLen) && eveCtx.day === eveCtx.mLen;
  const eveOcc = hasEveHijri ? Math.floor((eveCtx.day - 1) / 7) + 1 : null;

  const collect = (bucketObj, intoEve, intoDay) => {
    if (!bucketObj || typeof bucketObj !== "object") return;
    if (intoEve) appendUniqueIds(eveIds, eveSeen, bucketObj.eve_after_sunset);
    if (intoDay) appendUniqueIds(dayIds, daySeen, bucketObj.daytime);
  };

  if (hasEveHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${eveCtx.month}-${eveCtx.day}`], true, false);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(eveCtx.month)], true, false);
    if (eveIsLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(eveCtx.month)], true, false);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(eveCtx.day)], true, false);
    if (eveIsLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, true, false);
  }
  if (hasDayHijri) {
    if (buckets.hijri) collect(buckets.hijri[`${m}-${d}`], false, true);
    if (buckets.hijri_month) collect(buckets.hijri_month[String(m)], false, true);
    if (dayIsLastDay && buckets.hijri_last_day) collect(buckets.hijri_last_day[String(m)], false, true);
    if (buckets.monthly_day) collect(buckets.monthly_day[String(d)], false, true);
    if (dayIsLastDay && buckets.monthly_last_day) collect(buckets.monthly_last_day, false, true);
  }

  if (buckets.weekday) {
    if (Number.isInteger(eveCtx.dow)) collect(buckets.weekday[String(eveCtx.dow)], true, false);
    if (Number.isInteger(dow)) collect(buckets.weekday[String(dow)], false, true);
  }

  if (hasEveHijri) {
    if (buckets.hijri_month_weekday && Number.isInteger(eveCtx.dow)) {
      collect(buckets.hijri_month_weekday[`${eveCtx.month}-${eveCtx.dow}`], true, false);
    }
    if (buckets.hijri_month_weekday_occ && eveOcc != null && Number.isInteger(eveCtx.dow)) {
      collect(buckets.hijri_month_weekday_occ[`${eveCtx.month}-${eveCtx.dow}-${eveOcc}`], true, false);
    }
  }
  if (hasDayHijri) {
    if (buckets.hijri_month_weekday && Number.isInteger(dow)) {
      collect(buckets.hijri_month_weekday[`${m}-${dow}`], false, true);
    }
    if (buckets.hijri_month_weekday_occ && dayOcc != null && Number.isInteger(dow)) {
      collect(buckets.hijri_month_weekday_occ[`${m}-${dow}-${dayOcc}`], false, true);
    }
  }

  if (Number.isInteger(eveCtx.gMonth) && Number.isInteger(eveCtx.gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${eveCtx.gMonth}-${eveCtx.gDay}`], true, false);
    if (buckets.solar_month) collect(buckets.solar_month[String(eveCtx.gMonth)], true, false);
  }
  if (Number.isInteger(gMonth) && Number.isInteger(gDay)) {
    if (buckets.solar_date) collect(buckets.solar_date[`${gMonth}-${gDay}`], false, true);
    if (buckets.solar_month) collect(buckets.solar_month[String(gMonth)], false, true);
  }

  return { eveIds, dayIds };
}

function hasDateSpecificOccasionFromBuckets(buckets, m, d, mLen, dow, gMonth, gDay, options = {}) {
  if (!buckets || typeof buckets !== "object") return false;
  const eveCtx = resolveBucketEveContext(m, d, mLen, dow, gMonth, gDay, options);
  const hasDay = bucket => Boolean(bucket && Array.isArray(bucket.daytime) && bucket.daytime.length > 0);
  const hasEve = bucket => Boolean(bucket && Array.isArray(bucket.eve_after_sunset) && bucket.eve_after_sunset.length > 0);

  const hasDayHijri = Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= 30;
  const dayIsLastDay = hasDayHijri && Number.isInteger(mLen) && d === mLen;
  const dayOcc = hasDayHijri ? Math.floor((d - 1) / 7) + 1 : null;

  const hasEveHijri = Number.isInteger(eveCtx.month) && Number.isInteger(eveCtx.day) && eveCtx.month >= 1 && eveCtx.month <= 12 && eveCtx.day >= 1 && eveCtx.day <= 30;
  const eveIsLastDay = hasEveHijri && Number.isInteger(eveCtx.mLen) && eveCtx.day === eveCtx.mLen;
  const eveOcc = hasEveHijri ? Math.floor((eveCtx.day - 1) / 7) + 1 : null;

  if (hasDayHijri) {
    if (buckets.hijri && hasDay(buckets.hijri[`${m}-${d}`])) return true;
    if (dayIsLastDay && buckets.hijri_last_day && hasDay(buckets.hijri_last_day[String(m)])) return true;
    if (d === 1 && buckets.monthly_day && hasDay(buckets.monthly_day["1"])) return true;
    if (buckets.hijri_month_weekday_occ && dayOcc != null && Number.isInteger(dow) && hasDay(buckets.hijri_month_weekday_occ[`${m}-${dow}-${dayOcc}`])) {
      return true;
    }
  }
  if (Number.isInteger(gMonth) && Number.isInteger(gDay) && buckets.solar_date && hasDay(buckets.solar_date[`${gMonth}-${gDay}`])) {
    return true;
  }

  if (hasEveHijri) {
    if (buckets.hijri && hasEve(buckets.hijri[`${eveCtx.month}-${eveCtx.day}`])) return true;
    if (eveIsLastDay && buckets.hijri_last_day && hasEve(buckets.hijri_last_day[String(eveCtx.month)])) return true;
    if (eveCtx.day === 1 && buckets.monthly_day && hasEve(buckets.monthly_day["1"])) return true;
    if (buckets.hijri_month_weekday_occ && eveOcc != null && Number.isInteger(eveCtx.dow) && hasEve(buckets.hijri_month_weekday_occ[`${eveCtx.month}-${eveCtx.dow}-${eveOcc}`])) {
      return true;
    }
  }
  if (Number.isInteger(eveCtx.gMonth) && Number.isInteger(eveCtx.gDay) && buckets.solar_date && hasEve(buckets.solar_date[`${eveCtx.gMonth}-${eveCtx.gDay}`])) {
    return true;
  }

  return false;
}

const WorshipSchedule = {
  addMins,
  resolveIslamicDayContext,
  resolveScheduleTimeContext,
  buildPrayerSteps2Rak,
  buildPrayerSteps4Rak,
  normArSafe,
  hasArWord,
  classifyNocturnalPractice,
  partitionNocturnalItems,
  buildCoreWorshipStations,
  buildAlertSpecialStations,
  resolveClassifiedWindow,
  resolveParentStationId,
  partitionStations,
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
  groupSectionStations,
  lookupDayBucketIds,
  hasDateSpecificOccasionFromBuckets
};

if (typeof globalThis !== "undefined") {
  globalThis.WorshipSchedule = WorshipSchedule;
}

export default WorshipSchedule;
