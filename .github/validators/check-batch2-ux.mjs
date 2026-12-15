import { isDirectExecution, readText } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument } from "./lib/mock-dom.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import AstroEngine from "../../assets/js/astro-engine.js";
import { state, coreHooks, lazyHooks, readSavedLocation } from "../../assets/js/state.js";

export async function validateBatch2Ux() {
  const errors = [];
  const assert = (cond, msg) => {
    if (!cond) errors.push(msg);
  };

  // 1. Static checks: Tasbih scrim, Qibla no Live button / no manual rotation / no coords section, Imsakiyah CSS, v145 lockstep
  const tasbihSrc = readText("assets/js/tracker-tasbih.js");
  assert(
    !/tasbihModalScrim["']?\)\s*\.onclick\s*=\s*closeTasbihModal/.test(tasbihSrc),
    "tracker-tasbih.js must NOT bind #tasbihModalScrim click to closeTasbihModal"
  );
  assert(
    /tasbihDlgCloseBtn["']?\)\.onclick\s*=\s*closeTasbihModal/.test(tasbihSrc),
    "tracker-tasbih.js must keep #tasbihDlgCloseBtn wired to closeTasbihModal"
  );

  const qiblaSrc = readText("assets/js/qibla.js");
  assert(
    !qiblaSrc.includes("qiblaEnableSensorBtn") && !qiblaSrc.includes("تفعيل البوصلة الحية"),
    "qibla.js must remove the manual Live ('تفعيل البوصلة الحية') toggle button"
  );
  assert(
    !qiblaSrc.includes('type="range"') && !qiblaSrc.includes("manualRotation"),
    "qibla.js must NOT add manual rotation controls"
  );
  assert(
    !qiblaSrc.includes("qiblaCoords") && !qiblaSrc.includes("qiblaLocationBox"),
    "qibla.js must NOT add a coordinates/location section in the Qibla modal"
  );
  assert(
    !qiblaSrc.includes("بوصلة حية") &&
    !readText("index.html").includes("بوصلة حية") &&
    !readText("settings.html").includes("بوصلة حية"),
    "Qibla compass UI must NOT contain the 'بوصلة حية' prefix"
  );

  const timesCss = readText("assets/css/times.css");
  assert(timesCss.includes(".imsakiyah-fast-legend"), "times.css missing .imsakiyah-fast-legend styles");
  assert(timesCss.includes(".is-fasting-obligatory"), "times.css missing .is-fasting-obligatory styles");
  assert(timesCss.includes(".is-fasting-recommended"), "times.css missing .is-fasting-recommended styles");

  // 2. Runtime checks: Qibla auto-live + iOS permission fallback, exact GPS coords, and Imsakiyah fasting classification
  const origDoc = globalThis.document;
  const origWin = globalThis.window;
  const origLS = globalThis.localStorage;
  const origNav = globalThis.navigator;
  const origDOE = globalThis.DeviceOrientationEvent;
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  const origRaf = globalThis.requestAnimationFrame;
  const origCancelRaf = globalThis.cancelAnimationFrame;
  const origLocation = state.location ? { ...state.location } : null;
  const origCoords = state.coords ? { ...state.coords } : null;
  const origCoordsSource = state.coordsSource;
  const origCities = state.cities;
  const origGpsLoading = state.gpsLoading;
  const origOnlineGeo = state.onlineGeocodingEnabled;
  const origQiblaOpen = state.qiblaDialogOpen;
  const origNeedsMigration = state.locationNeedsMigration;
  const origShowModal = coreHooks.showModal;
  const origResetModal = coreHooks.resetSharedModalState;

  try {
    await import("../../assets/js/pages/times.js");
    let nextTimerId = 1;
    globalThis.setTimeout = () => nextTimerId++;
    globalThis.clearTimeout = () => {};
    globalThis.requestAnimationFrame = () => nextTimerId++;
    globalThis.cancelAnimationFrame = () => {};

    const ls = createMockStorage();
    globalThis.localStorage = ls;

    const { doc, byId } = createMockDocument({
      page: "times",
      elements: [
        "modalRoot", "dlgTitle", "dlgBody", "qiblaCompassWrap", "qiblaDialGroup",
        "qiblaPointerGroup", "qiblaKaabaMarker", "qiblaKaabaDegLabel", "qiblaHeadingCard",
        "qiblaHeadingVal", "qiblaHeadingCardinal", "qiblaModePill", "qiblaNoticeBox",
        "qiblaNoticeText", "qiblaCtaBar", "qiblaDegreeVal", "qiblaCardinalVal",
        "qiblaCompassSvg", "snack", "snackIcon", "snackMsg", "snackActionBtn", "a11yStatus"
      ],
      elementOptions: {
        onInnerHTML(el, html) {
          if (!html.includes('id="qiblaPermissionBtn"')) el._permBtn = null;
        },
        querySelector(el, sel) {
          if (sel === "#qiblaPermissionBtn" && el.innerHTML.includes('id="qiblaPermissionBtn"')) {
            if (!el._permBtn) el._permBtn = createMockElement("button", "qiblaPermissionBtn");
            return el._permBtn;
          }
          return undefined;
        }
      }
    });
    byId.get("modalRoot").hidden = false;

    const listeners = new Map();
    globalThis.window = {
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        listeners.get(type)?.delete(fn);
      }
    };
    globalThis.document = doc;

    coreHooks.resetSharedModalState = key => {
      state.qiblaDialogOpen = key === "qiblaDialogOpen";
    };
    coreHooks.showModal = () => {
      byId.get("modalRoot").hidden = false;
    };

    // 2a. Qibla automatic live mode (non-iOS)
    state.coords = { lat: 31.891234, lng: 47.213456 };
    globalThis.DeviceOrientationEvent = function DeviceOrientationEvent() {};
    const qiblaMod = await import("../../assets/js/qibla.js");
    qiblaMod.openQiblaDialog();

    assert(
      (listeners.get("deviceorientationabsolute")?.size || 0) === 1 &&
      (listeners.get("deviceorientation")?.size || 0) === 1,
      "Qibla modal must automatically attach orientation listeners on open without pressing a Live button"
    );
    assert(byId.get("qiblaCtaBar").hidden === true, "Qibla CTA bar must stay hidden on non-iOS browsers");
    assert(byId.get("qiblaHeadingCard").hidden === true, "Qibla heading card must stay hidden before live sensor heading arrives");

    // Simulate incoming sensor heading
    const onAbs = Array.from(listeners.get("deviceorientationabsolute"))[0];
    onAbs({ absolute: true, alpha: 180 });
    assert(
      byId.get("qiblaCompassWrap").dataset.mode === "live",
      `Qibla compass must enter live mode automatically on sensor event (got ${byId.get("qiblaCompassWrap").dataset.mode})`
    );
    assert(
      byId.get("qiblaHeadingCard").hidden === false && byId.get("qiblaHeadingVal").textContent !== "—",
      "Qibla heading card must become visible with live heading in live mode"
    );
    assert(
      !byId.get("qiblaModePill").textContent.includes("بوصلة حية") &&
      byId.get("qiblaModePill").textContent === "وجّه السهم نحو الكعبة",
      `Live Qibla mode pill must not include 'بوصلة حية' prefix (got '${byId.get("qiblaModePill").textContent}')`
    );
    lazyHooks.stopQiblaCompass?.();

    // 2b. Qibla iOS permission granted automatically on open gesture
    const setNav = value => Object.defineProperty(globalThis, "navigator", { configurable: true, value });
    setNav({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
      maxTouchPoints: 5
    });
    let iosReqCalls = 0;
    globalThis.DeviceOrientationEvent = {
      requestPermission() {
        iosReqCalls++;
        return Promise.resolve("granted");
      }
    };
    qiblaMod.openQiblaDialog();
    await Promise.resolve();
    await Promise.resolve();
    assert(iosReqCalls === 1, "iOS Qibla open must automatically attempt DeviceOrientationEvent.requestPermission()");
    assert(
      (listeners.get("deviceorientation")?.size || 0) === 1 && byId.get("qiblaCtaBar").hidden === true,
      "Granted iOS permission must start live compass automatically with no button shown"
    );
    lazyHooks.stopQiblaCompass?.();

    // 2c. Qibla iOS permission rejected (no fresh gesture) -> minimal permission prompt button only
    globalThis.DeviceOrientationEvent = {
      requestPermission() {
        return Promise.reject(new Error("NotAllowedError: user gesture required"));
      }
    };
    qiblaMod.openQiblaDialog();
    await Promise.resolve();
    await Promise.resolve();
    assert(
      byId.get("qiblaCompassWrap").dataset.mode === "ios-permission" &&
      byId.get("qiblaCtaBar").hidden === false &&
      byId.get("qiblaCtaBar").innerHTML.includes('id="qiblaPermissionBtn"'),
      "Rejected iOS requestPermission must show minimal #qiblaPermissionBtn fallback"
    );
    lazyHooks.stopQiblaCompass?.();

    // 2c2. Non-iOS Chromium exposing DeviceOrientationEvent.requestPermission returning "denied"
    // must skip iOS permission flow, avoid ios-denied mode, and keep #qiblaCtaBar hidden
    setNav({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      maxTouchPoints: 0
    });
    let nonIosReqCalls = 0;
    globalThis.DeviceOrientationEvent = {
      requestPermission() {
        nonIosReqCalls++;
        return Promise.resolve("denied");
      }
    };
    qiblaMod.openQiblaDialog();
    await Promise.resolve();
    await Promise.resolve();
    assert(
      nonIosReqCalls === 0,
      `Non-iOS Chromium must NOT call DeviceOrientationEvent.requestPermission() (called ${nonIosReqCalls} times)`
    );
    assert(
      byId.get("qiblaCompassWrap").dataset.mode !== "ios-denied" &&
      byId.get("qiblaCtaBar").hidden === true,
      `Non-iOS Chromium must avoid ios-denied mode and keep #qiblaCtaBar hidden (mode=${byId.get("qiblaCompassWrap").dataset.mode}, ctaHidden=${byId.get("qiblaCtaBar").hidden})`
    );
    lazyHooks.stopQiblaCompass?.();
    setNav(origNav);

    // 2d. Exact GPS coordinates preserved end-to-end (never snapped to Amarah city center 31.8356, 47.1449)
    const EXACT_LAT = 31.891234;
    const EXACT_LNG = 47.213456;
    const AMARAH_CENTER = { lat: 31.8356, lng: 47.1449 };
    let geoOpts = null;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: {
        onLine: true,
        geolocation: {
          getCurrentPosition(success, _error, opts) {
            geoOpts = opts;
            success({ coords: { latitude: EXACT_LAT, longitude: EXACT_LNG } });
          }
        }
      }
    });

    state.gpsLoading = false;
    state.onlineGeocodingEnabled = false;
    state.cities = [
      { id: "amarah", cityAr: "العمارة", countryAr: "العراق", lat: AMARAH_CENTER.lat, lng: AMARAH_CENTER.lng, tz: "Asia/Baghdad" }
    ];
    const locMod = await import("../../assets/js/location-hub.js");
    locMod.requestGPS(true, { fromDialog: false });

    assert(geoOpts && geoOpts.enableHighAccuracy === true, "GPS request must enableHighAccuracy: true");
    assert(geoOpts && geoOpts.maximumAge === 0, "GPS request must set maximumAge: 0");
    assert(
      state.location.source === "gps" &&
      state.location.lat === EXACT_LAT &&
      state.location.lng === EXACT_LNG &&
      state.coords.lat === EXACT_LAT &&
      state.coords.lng === EXACT_LNG,
      `GPS must store exact coordinates (${EXACT_LAT}, ${EXACT_LNG}), got (${state.location.lat}, ${state.location.lng})`
    );
    assert(
      state.location.lat !== AMARAH_CENTER.lat && state.location.lng !== AMARAH_CENTER.lng,
      "GPS coordinates must NEVER snap to nearest city center"
    );

    const hydrated = readSavedLocation();
    assert(
      hydrated.source === "gps" && hydrated.lat === EXACT_LAT && hydrated.lng === EXACT_LNG,
      `Reload hydration must preserve exact GPS coords, got (${hydrated.lat}, ${hydrated.lng})`
    );

    state.locationNeedsMigration = true;
    coreHooks.migrateLegacyLocationIfNeeded();
    assert(
      state.location.lat === EXACT_LAT && state.location.lng === EXACT_LNG,
      "Legacy location migration must NEVER overwrite exact GPS lat/lng with city center"
    );

    const exactQibla = AstroEngine.computeQibla(EXACT_LAT, EXACT_LNG);
    const centerQibla = AstroEngine.computeQibla(AMARAH_CENTER.lat, AMARAH_CENTER.lng);
    assert(
      Math.abs(exactQibla - centerQibla) > 0.01,
      "Exact GPS Qibla bearing must differ from city center bearing"
    );

    // 2e. Monthly Imsakiyah fasting classification (Shia Ja'fari fiqh)
    assert(typeof coreHooks.getFastingDayInfo === "function", "coreHooks.getFastingDayInfo must be registered");
    const getFast = coreHooks.getFastingDayInfo;

    // Ramadan 1..30 obligatory (no 'واجب' badge text in v147)
    for (let d = 1; d <= 30; d++) {
      const info = getFast({ month: 9, day: d, dow: d % 7, daysInMonth: 30 });
      assert(info && info.type === "obligatory" && !info.badge && !info.occasion, `Ramadan day ${d} must be obligatory fasting without a 'واجب' badge`);
    }

    // Unconditionally prohibited / discouraged days NEVER marked as fasting even on Monday (1) or Thursday (4)
    for (const dow of [0, 1, 4]) {
      assert(getFast({ month: 10, day: 1, dow }) === null, `1 Shawwal (Eid al-Fitr, dow=${dow}) must NOT be marked as fasting`);
      assert(getFast({ month: 12, day: 10, dow }) === null, `10 Dhu al-Hijjah (Eid al-Adha, dow=${dow}) must NOT be marked as fasting`);
      assert(getFast({ month: 1, day: 10, dow }) === null, `10 Muharram (Ashura, dow=${dow}) must NOT be marked as fasting`);
    }

    // Dhu al-Hijjah 11-13 (Ayyam al-Tashriq): prohibition is Mina-only, so outside Mina:
    // 13 Dhu al-Hijjah is restored as Ayyam al-Bid, and Mon/Thu on 11-12 Dhu al-Hijjah are restored as weekly recommended.
    const dh13 = getFast({ month: 12, day: 13, dow: 2 });
    assert(
      dh13 && dh13.type === "recommended" && dh13.reasons.includes("الأيام البيض"),
      "13 Dhu al-Hijjah must be restored as recommended Ayyam al-Bid outside Mina"
    );
    assert(getFast({ month: 12, day: 11, dow: 1 })?.type === "recommended", "11 Dhu al-Hijjah on Monday must be recommended outside Mina");
    assert(getFast({ month: 12, day: 12, dow: 4 })?.type === "recommended", "12 Dhu al-Hijjah on Thursday must be recommended outside Mina");
    assert(getFast({ month: 12, day: 11, dow: 2 }) === null, "11 Dhu al-Hijjah on ordinary Tuesday must not be marked");

    // Verify Mina-scoped caveat is rendered in Dhu al-Hijjah timetable
    const timesPageSrc = readText("assets/js/pages/times.js");
    assert(
      timesPageSrc.includes("imsakiyahMinaNote") && timesPageSrc.includes("منى"),
      "assets/js/pages/times.js must render a Mina-scoped caveat for 11–13 Dhu al-Hijjah when month === 12"
    );

    // Ayyam al-Bid (13-15 of all months including Dhu al-Hijjah)
    for (const d of [13, 14, 15]) {
      const r = getFast({ month: 7, day: d, dow: 2 });
      assert(r && r.type === "recommended" && r.reasons.includes("الأيام البيض"), `Rajab ${d} must be recommended Ayyam al-Bid`);
    }
    assert(getFast({ month: 12, day: 14, dow: 2 })?.type === "recommended", "14 Dhu al-Hijjah must be recommended");
    assert(getFast({ month: 12, day: 15, dow: 3 })?.type === "recommended", "15 Dhu al-Hijjah must be recommended");

    // Weekly Mondays & Thursdays
    assert(getFast({ month: 2, day: 5, dow: 1 })?.type === "recommended", "Monday in Safar must be recommended");
    assert(getFast({ month: 2, day: 8, dow: 4 })?.type === "recommended", "Thursday in Safar must be recommended");
    assert(getFast({ month: 2, day: 6, dow: 2 }) === null, "Ordinary Tuesday in Safar must not be marked");

    // Key annual recommended days
    const annualChecks = [
      [{ month: 1, day: 9, dow: 2 }, "أول تسعة من محرم"],
      [{ month: 3, day: 17, dow: 2 }, "المولد النبوي"],
      [{ month: 7, day: 1, dow: 2 }, "أول رجب"],
      [{ month: 7, day: 27, dow: 2 }, "يوم المبعث"],
      [{ month: 8, day: 1, dow: 2 }, "أول شعبان"],
      [{ month: 8, day: 28, dow: 2, daysInMonth: 29 }, "أواخر شعبان"],
      [{ month: 11, day: 25, dow: 2 }, "دحو الأرض"],
      [{ month: 12, day: 9, dow: 2 }, "يوم عرفة"],
      [{ month: 12, day: 18, dow: 2 }, "عيد الغدير"],
      [{ month: 12, day: 24, dow: 2 }, "يوم المباهلة"]
    ];
    for (const [args, expectedReason] of annualChecks) {
      const res = getFast(args);
      assert(
        res && res.type === "recommended" && res.reason === expectedReason,
        `Expected recommended fasting '${expectedReason}' for ${args.month}/${args.day}, got ${JSON.stringify(res)}`
      );
    }

    return {
      name: "batch2-ux",
      ok: errors.length === 0,
      errors,
      summary: `Tasbih scrim locked, Qibla auto-live (+ iOS fallback), exact GPS coords preserved (${EXACT_LAT}, ${EXACT_LNG}), and Shia Ja'fari Imsakiyah fasting rules verified`
    };
  } finally {
    lazyHooks.stopQiblaCompass?.();
    globalThis.document = origDoc;
    globalThis.window = origWin;
    globalThis.localStorage = origLS;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: origNav });
    globalThis.DeviceOrientationEvent = origDOE;
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancelRaf;
    if (origLocation) state.location = origLocation;
    if (origCoords) state.coords = origCoords;
    state.coordsSource = origCoordsSource;
    state.cities = origCities;
    state.gpsLoading = origGpsLoading;
    state.onlineGeocodingEnabled = origOnlineGeo;
    state.qiblaDialogOpen = origQiblaOpen;
    state.locationNeedsMigration = origNeedsMigration;
    coreHooks.showModal = origShowModal;
    coreHooks.resetSharedModalState = origResetModal;
  }
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateBatch2Ux();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
