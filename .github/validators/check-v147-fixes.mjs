import { isDirectExecution, readText } from "./lib/load-data.mjs";
import {
  state,
  coreHooks,
  normalizeAlertPrefs,
  saveAlertPrefs,
  parseSavedLocationRecord
} from "../../assets/js/state.js";
import {
  handleNotifDisableClick,
  handleNotifEnableClick,
  fmtTimeWithSeconds
} from "../../assets/js/core-app.js";

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

export async function validateV147Fixes() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  // 1. Remove #heroLiveClock, keep deed completion inside modal ONLY, display HH:MM:SS in card slot
  const timesJs = readText("assets/js/pages/times.js");
  const timesCss = readText("assets/css/times.css");
  assert(
    !timesJs.includes("heroLiveClock") && !timesCss.includes(".hero-live-clock"),
    "#heroLiveClock must be completely removed from times.js and times.css"
  );
  assert(
    !timesJs.includes("card-check-btn") && !timesCss.includes(".card-check-btn"),
    "Outer .card-check-btn must be removed from times.js and times.css so completion exists inside modal only"
  );
  assert(
    timesJs.includes("fmtTimeWithSeconds(st.time)"),
    "Worship card time slot (.w-time-badge) must render time WITH seconds via fmtTimeWithSeconds(st.time)"
  );
  const formattedSec = fmtTimeWithSeconds(new Date("2026-06-15T14:05:09Z"), "UTC");
  assert(
    /\d{2}:\d{2}:\d{2}/.test(formattedSec),
    `fmtTimeWithSeconds must output HH:MM:SS (got "${formattedSec}")`
  );

  // 2. Notification status text removed + single #notifBtn in header wrapping #notifPopover (both buttons inside popover)
  const htmlFiles = ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"];
  for (const rel of htmlFiles) {
    const html = readText(rel);
    assert(
      html.includes('id="notifMenuWrap"') && html.includes('id="notifBtn"') && !html.includes('id="notifDisableBtn"'),
      `${rel} must keep only #notifBtn inside #notifMenuWrap (no 2nd #notifDisableBtn icon in .bar-actions)`
    );
  }
  const settingsHtml = readText("settings.html");
  assert(
    !settingsHtml.includes('id="settingsNotifStatusText"') && !settingsHtml.includes('id="settingsNotifAudioNote"'),
    "settings.html must remove verbose notification status text (#settingsNotifStatusText and #settingsNotifAudioNote)"
  );
  assert(
    settingsHtml.includes('id="settingsNotifDisableBtn"') && settingsHtml.includes("تعطيل الإشعارات"),
    "settings.html must include #settingsNotifDisableBtn ('تعطيل الإشعارات') next to #settingsNotifEnableBtn"
  );
  const coreAppSrc = readText("assets/js/core-app.js");
  for (const forbidden of [
    "إشعارات النظام غير مدعومة في هذا المتصفح",
    "صوت الأذان والنغمات يعمل أثناء بقاء التبويب مفتوحاً",
    "فعّل إشعارات النظام للتنبيه عند دخول وقت الصلاة",
    "إذن الإشعارات محظور في المتصفح"
  ]) {
    assert(
      !coreAppSrc.includes(forbidden),
      `core-app.js must NOT contain removed verbose notification status string: "${forbidden}"`
    );
  }

  // Runtime test for quick disable / re-enable
  const origLS = globalThis.localStorage;
  const origAlertPrefs = state.alertPrefs;
  const origStations = state.stations;
  const origDoc = globalThis.document;
  const makeEl = () => {
    const attrs = new Map();
    const cls = new Set();
    return {
      hidden: false,
      disabled: false,
      textContent: "",
      innerHTML: "",
      classList: {
        add(...ns) { ns.forEach(n => cls.add(n)); },
        remove(...ns) { ns.forEach(n => cls.delete(n)); },
        toggle(n, f) { if (f === undefined) { if (cls.has(n)) cls.delete(n); else cls.add(n); } else if (f) cls.add(n); else cls.delete(n); },
        contains(n) { return cls.has(n); }
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
  };
  const mockEls = new Map([
    ["#snack", makeEl()],
    ["#snackMsg", makeEl()],
    ["#snackIcon", makeEl()],
    ["#snackActionBtn", makeEl()],
    ["#a11yStatus", makeEl()],
    ["#notifBtn", makeEl()],
    ["#notifDisableBtn", makeEl()],
    ["#settingsNotifEnableBtn", makeEl()],
    ["#settingsNotifDisableBtn", makeEl()],
    ["#settingsNotifStateBadge", makeEl()]
  ]);
  try {
    globalThis.localStorage = createStorage();
    globalThis.document = {
      querySelector(sel) { return mockEls.get(sel) || null; },
      querySelectorAll() { return []; },
      getElementById(id) { return mockEls.get(`#${id}`) || null; }
    };
    await import("../../assets/js/pages/times.js");
    state.alertPrefs = saveAlertPrefs({ ...normalizeAlertPrefs({}), enabled: true, dhuhr: true, maghrib: true });
    assert(state.alertPrefs.enabled === true, "alertPrefs.enabled must default to true");

    // Disable via one-tap handler
    handleNotifDisableClick({ preventDefault() {}, stopPropagation() {} });
    assert(state.alertPrefs.enabled === false, "handleNotifDisableClick must set state.alertPrefs.enabled = false");
    assert(mockEls.get("#notifDisableBtn").getAttribute("aria-pressed") === "true", "#notifDisableBtn must have aria-pressed='true' when disabled");
    assert(mockEls.get("#settingsNotifDisableBtn").getAttribute("aria-pressed") === "true", "#settingsNotifDisableBtn must have aria-pressed='true' when disabled");
    const savedDisabled = JSON.parse(globalThis.localStorage.getItem("mafatih_alert_prefs_v1"));
    assert(savedDisabled.enabled === false, "handleNotifDisableClick must persist enabled: false");

    // When disabled, scheduleNextStationAlert must return null (no active alerts)
    const now = new Date("2026-06-15T09:00:00Z");
    const futureStations = [
      { id: "dhuhr", name: "صلاة الظهر", time: new Date("2026-06-15T10:00:00Z"), isCore: true }
    ];
    const scheduledWhenDisabled = coreHooks.scheduleNextStationAlert(now, futureStations);
    assert(scheduledWhenDisabled === null, "scheduleNextStationAlert must schedule nothing when alertPrefs.enabled === false");

    // Re-enable check
    state.alertPrefs = saveAlertPrefs({ ...state.alertPrefs, enabled: true });
    assert(state.alertPrefs.enabled === true, "Re-enabling alertPrefs must restore enabled: true");
  } finally {
    if (origLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = origLS;
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    state.alertPrefs = origAlertPrefs;
    state.stations = origStations;
  }

  // 3. Deep GPS audit: exact coordinates preserved, IP fallback never overwrites saved GPS/manual coords
  const locHubSrc = readText("assets/js/location-hub.js");
  assert(
    locHubSrc.includes("const hasExactSavedCoords = Boolean(") &&
    locHubSrc.includes('(state.location.source === "gps" || state.location.source === "manual")'),
    "location-hub.js handleGpsUnavailableWithIpFallback must refuse to overwrite existing exact GPS/manual coordinates"
  );
  const parsedExact = parseSavedLocationRecord({
    name: "العمارة (GPS)",
    lat: 31.874219,
    lng: 47.191643,
    tz: "Asia/Baghdad",
    source: "gps"
  });
  assert(
    parsedExact && parsedExact.lat === 31.874219 && parsedExact.lng === 47.191643 && parsedExact.source === "gps",
    "parseSavedLocationRecord must preserve exact full-precision GPS lat/lng without rounding"
  );

  // 4. Monthly Imsakiyah: distinct obligatory vs recommended fasting highlights with 4px accent line, no 'واجب'/'مستحب', no weekday names in badges
  const fastingCssLines = timesCss.split(/\r?\n/).filter(l => l.includes("is-fasting-"));
  assert(
    fastingCssLines.length >= 6 &&
    fastingCssLines.some(l => l.includes("is-fasting-obligatory") && l.includes("inset -4px 0 0")) &&
    fastingCssLines.some(l => l.includes("is-fasting-recommended") && l.includes("inset -4px 0 0")),
    "times.css must highlight obligatory and recommended fasting rows with 4px inline-start accent line and tinted background"
  );
  const getFast = coreHooks.getFastingDayInfo;
  assert(typeof getFast === "function", "coreHooks.getFastingDayInfo must be registered");

  // Obligatory Ramadan day: no 'واجب' badge or occasion
  const ramadan1 = getFast({ month: 9, day: 1, dow: 1, daysInMonth: 30 });
  assert(ramadan1 && ramadan1.type === "obligatory" && !ramadan1.badge && !ramadan1.occasion, "Ramadan row must not show 'واجب' badge");

  // Weekly-only Monday/Thursday: background highlight only, NO weekday name in occasion/reasons
  const safarMon = getFast({ month: 2, day: 5, dow: 1, daysInMonth: 29 });
  assert(
    safarMon && safarMon.type === "recommended" && safarMon.isWeekly === true && safarMon.occasion === "" && safarMon.reasons.length === 0,
    "Weekly-only Monday must have recommended background highlight with empty occasion (no 'الاثنين' badge)"
  );
  const safarThu = getFast({ month: 2, day: 8, dow: 4, daysInMonth: 29 });
  assert(
    safarThu && safarThu.type === "recommended" && safarThu.isWeekly === true && safarThu.occasion === "" && safarThu.reasons.length === 0,
    "Weekly-only Thursday must have recommended background highlight with empty occasion (no 'الخميس' badge)"
  );

  // Distinctive recommended occasion on a Monday: occasion must be ONLY the distinctive occasion (never 'الاثنين')
  const rajab1Mon = getFast({ month: 7, day: 1, dow: 1, daysInMonth: 30 });
  assert(
    rajab1Mon && rajab1Mon.type === "recommended" && rajab1Mon.occasion === "أول رجب" && !rajab1Mon.reasons.includes("الاثنين"),
    "1 Rajab on a Monday must show only 'أول رجب' in badge without 'الاثنين'"
  );
  const ghadirThu = getFast({ month: 12, day: 18, dow: 4, daysInMonth: 30 });
  assert(
    ghadirThu && ghadirThu.type === "recommended" && ghadirThu.occasion === "عيد الغدير" && !ghadirThu.reasons.includes("الخميس"),
    "18 Dhu al-Hijjah on a Thursday must show only 'عيد الغدير' in badge without 'الخميس'"
  );

  // Ensure 'واجب' and 'مستحب' badges are removed from Imsakiyah rendering & legend
  const imsakiyahBlockStart = timesJs.indexOf("function getFastingDayInfo");
  const imsakiyahBlockEnd = timesJs.indexOf("function openMonthlyTimetableModal");
  const imsakiyahCode = imsakiyahBlockStart !== -1 && imsakiyahBlockEnd !== -1
    ? timesJs.slice(imsakiyahBlockStart, imsakiyahBlockEnd)
    : "";
  assert(
    imsakiyahCode && !imsakiyahCode.includes('"واجب"') && !imsakiyahCode.includes('"مستحب"') && !imsakiyahCode.includes(">واجب<") && !imsakiyahCode.includes(">مستحب<"),
    "Imsakiyah fasting helper, table renderer, and legend must not emit 'واجب' or 'مستحب' badges"
  );

  // 5. Cache version lockstep v147+
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 147, `sw.js CACHE_NAME must be mafatih-m3-v147 or newer (got ${cacheVer})`);
  const expectedQuery = `?v=${cacheVer}`;
  for (const htmlFile of htmlFiles) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`theme-boot.js${expectedQuery}`), `${htmlFile} missing theme-boot.js${expectedQuery}`);
    assert(htmlSrc.includes(`base.css${expectedQuery}`), `${htmlFile} missing base.css${expectedQuery}`);
  }

  return {
    name: "v147-fixes",
    ok: errors.length === 0,
    errors,
    summary: `Modal-only completion & card HH:MM:SS time, clean notifications + quick disable button, exact GPS non-overwrite, background-only Imsakiyah with occasion badges, and v${cacheVer} lockstep verified`
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateV147Fixes();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
