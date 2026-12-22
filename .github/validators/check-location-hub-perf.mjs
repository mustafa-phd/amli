import { runCli, readText, readJson, createAssert } from "./lib/load-data.mjs";
import { createMockElement, createMockDocument } from "./lib/mock-dom.mjs";
import { withMockEnv } from "./lib/mock-env.mjs";
import { createMockStorage } from "./lib/mock-storage.mjs";
import { state, coreHooks, lazyHooks } from "../../assets/js/state.js";
import "../../assets/js/core-app.js";
import {
  ensureCitiesLoaded,
  openLocationModal,
  openCalcSettingsModal
} from "../../assets/js/location-hub.js";

function createLocationHubMockDom() {
  const dom = createMockDocument({
    page: "settings",
    elements: [
      ["modalRoot", "div", { hidden: true }],
      ["modalDialog", "div"],
      ["dlgTitle", "h3"],
      ["dlgBody", "div"],
      ["dlgCloseBtn", "button"],
      ["dlgSourceBtn", "button", { hidden: true }],
      ["dlgSourcePopover", "div", { hidden: true }],
      ["notifPopover", "div", { hidden: true }],
      ["notifBtn", "button"],
      ["snack", "div", { hidden: true }],
      ["snackIcon", "svg"],
      ["snackMsg", "span"],
      ["snackActionBtn", "button", { hidden: true }],
      ["a11yStatus", "div"]
    ],
    treeRoots: ["dlgBody"],
    dynamicIds: [
      "locCurrentCard",
      "locCurrentCity",
      "locCurrentBadge",
      "locCurrentCoords",
      "locSearchInput",
      "locSearchClear",
      "locGpsBtn",
      "locGpsLabel",
      "locGpsError",
      "locIpStatus",
      "locOfflineNotice",
      "locOfflineNoticeText",
      "locSearchResultsSection",
      "locSearchResultsLabel",
      "locRemoteLoading",
      "locCityStatus",
      "locCityList",
      "locRemoteList",
      "locManualDetails",
      "locManualForm",
      "locLatInput",
      "locLngInput",
      "locLabelInput",
      "locManualError",
      "locManualSaveBtn",
      "calcDirtyGuard",
      "calcDirtySaveBtn",
      "calcDirtyDiscardBtn",
      "calcDirtyKeepBtn",
      "calcSettingsForm",
      "calcLivePreview",
      "calcSwitchToLocBtn",
      "calcPreviewGrid",
      "calcPreviewStatus",
      "calcMethodSelect",
      "calcMethodAnglesHint",
      "calcCustomAnglesSection",
      "calcFajrAngle",
      "calcMaghribAngle",
      "calcIshaAngle",
      "calcHighLatSelect",
      "calcMadhabSelect",
      "calcValidationError",
      "calcSaveBtn",
      "calcResetBtn",
      "calcCancelBtn",
      "calcOffset_fajr",
      "calcOffset_sunrise",
      "calcOffset_dhuhr",
      "calcOffset_asr",
      "calcOffset_maghrib",
      "calcOffset_isha",
      "calcOffset_nightPrayer"
    ],
    dynamicContainers: ["dlgBody"]
  });

  // Wire dynamic elements so form controls have sensible defaults
  const origQuerySelector = dom.doc.querySelector.bind(dom.doc);
  dom.doc.querySelector = sel => {
    const found = origQuerySelector(sel);
    if (found && sel === "#calcMethodSelect" && !found.value) found.value = "Jafari";
    if (found && sel === "#calcHighLatSelect" && !found.value) found.value = "recommended";
    if (found && sel === "#calcMadhabSelect" && !found.value) found.value = "Shafi";
    if (found && sel === "#calcFajrAngle" && !found.value) found.value = "16";
    if (found && sel === "#calcMaghribAngle" && !found.value) found.value = "4.5";
    if (found && sel === "#calcIshaAngle" && !found.value) found.value = "14";
    if (found && sel.startsWith("#calcOffset_") && !found.value) found.value = "0";
    return found;
  };
  return dom;
}

export async function validateLocationHubPerf() {
  const { errors, assert } = createAssert();

  // 1. Static source & architecture contract checks
  const src = readText("assets/js/location-hub.js");
  assert(
    !/btn\.innerHTML\s*=/.test(src),
    "assets/js/location-hub.js must build location list items with DOM nodes and textContent instead of btn.innerHTML"
  );
  assert(
    /function appendCatalogCityItems[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?listWrap\.appendChild\(frag\)/.test(src),
    "appendCatalogCityItems must batch items in a single DocumentFragment before appending to #locCityList"
  );
  assert(
    /function renderRemoteSearchResults[\s\S]*?document\.createDocumentFragment\(\)[\s\S]*?remoteList\.appendChild\(frag\)/.test(src),
    "renderRemoteSearchResults must batch items in a single DocumentFragment before appending to #locRemoteList"
  );
  assert(
    /typeof coreHooks\.isManifestFileStale === "function"/.test(src) &&
    /typeof coreHooks\.recordManifestFileHash === "function"/.test(src),
    "location-hub.js must guard coreHooks.isManifestFileStale and coreHooks.recordManifestFileHash with typeof function checks"
  );
  assert(
    !src.includes("المدن الشائعة"),
    "location-hub.js must keep Popular Cities (المدن الشائعة) absent"
  );
  assert(
    !/previewGrid\.innerHTML\s*=/.test(src),
    "openCalcSettingsModal must reuse .calc-preview-item rows and update #calcPreview_<key> via textContent instead of previewGrid.innerHTML"
  );

  // 2. Runtime behavior checks
  await withMockEnv(
    {
      globalKeys: ["document", "localStorage", "requestAnimationFrame", "cancelAnimationFrame", "fetch"],
      state: [
        "cities", "citiesLoaded", "citiesPromise",
        "location", "coords", "locationStatus", "locationDialogOpen",
        "calcDialogOpen", "calcSettings", "calcSettingsDraft",
        "onlineGeocodingEnabled"
      ]
    },
    async () => {
      const ls = createMockStorage();
      const { byId, dynamicEls, doc } = createLocationHubMockDom();
      const rafCallbacks = new Map();
      let nextRafId = 1;
      const canceledRafIds = [];

      globalThis.localStorage = ls;
      globalThis.document = doc;
      globalThis.requestAnimationFrame = cb => {
        const id = nextRafId++;
        rafCallbacks.set(id, cb);
        return id;
      };
      globalThis.cancelAnimationFrame = id => {
        canceledRafIds.push(id);
        rafCallbacks.delete(id);
      };
      const flushNextRaf = () => {
        const entries = Array.from(rafCallbacks.entries());
        rafCallbacks.clear();
        for (const [, cb] of entries) cb();
      };

      const origIsStale = coreHooks.isManifestFileStale;
      const origRecordHash = coreHooks.recordManifestFileHash;
      const origNormArSearch = coreHooks.normArSearch;
      const origGetBaseTimes = coreHooks.getBaseTimes;

      try {
        // 2a. Guarded manifest hooks allow ensureCitiesLoaded() to succeed on settings.html
        coreHooks.isManifestFileStale = undefined;
        coreHooks.recordManifestFileHash = undefined;
        state.cities = [];
        state.citiesLoaded = false;
        state.citiesPromise = null;
        globalThis.fetch = async () => ({
          ok: true,
          json: async () => [
            { id: "najaf", cityAr: "النجف الأشرف", countryAr: "العراق", lat: 32.0259, lng: 44.3462, tz: "Asia/Baghdad", aliases: ["Najaf"] },
            { id: "karbala", cityAr: "كربلاء المقدسة", countryAr: "العراق", lat: 32.616, lng: 44.0249, tz: "Asia/Baghdad", aliases: ["Karbala"] }
          ]
        });
        const loadedCities = await ensureCitiesLoaded();
        assert(
          Array.isArray(loadedCities) && loadedCities.length === 2 && loadedCities[0]._search,
          "ensureCitiesLoaded() must load and index cities.json cleanly when manifest hooks are absent (settings.html)"
        );

        // 2b. Memoized pre-indexed offline_fallback_cities.json + rAF coalesced search + DocumentFragment batching
        state.cities = [];
        state.citiesLoaded = false;
        state.citiesPromise = null;
        state.onlineGeocodingEnabled = false;
        state.location = { lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" };
        state.coords = { lat: 32.0259, lng: 44.3462 };
        const fallbackCitiesFixture = readJson("data/offline_fallback_cities.json");
        let fallbackFetchCount = 0;
        // Fail cities.json while serving SW-cached offline_fallback_cities.json so fallback catalog stays active
        globalThis.fetch = async url => {
          if (String(url).includes("offline_fallback_cities.json")) {
            fallbackFetchCount += 1;
            return { ok: true, json: async () => fallbackCitiesFixture };
          }
          return { ok: false };
        };

        let normCalls = 0;
        coreHooks.normArSearch = (...args) => {
          normCalls += 1;
          return origNormArSearch(...args);
        };

        openLocationModal(createMockElement("button"));
        // Drain modal open/focus rAFs
        while (rafCallbacks.size) flushNextRaf();
        // Wait for failed cities.json + lazy offline_fallback_cities.json load to settle
        for (let i = 0; i < 8; i++) await Promise.resolve();
        while (rafCallbacks.size) flushNextRaf();
        assert(
          fallbackFetchCount === 1,
          `Fallback cities JSON must be fetched lazily once when cities.json fails (got ${fallbackFetchCount})`
        );

        const searchInput = dynamicEls.get("locSearchInput");
        const clearBtn = dynamicEls.get("locSearchClear");
        const cityList = dynamicEls.get("locCityList");
        assert(Boolean(searchInput && clearBtn && cityList), "Location modal must render #locSearchInput, #locSearchClear, and #locCityList");

        // Instrument cityList.appendChild to verify single DocumentFragment insert
        let listAppendCalls = 0;
        let lastAppendWasFragment = false;
        const origAppendChild = cityList.appendChild.bind(cityList);
        cityList.appendChild = child => {
          listAppendCalls += 1;
          lastAppendWasFragment = Boolean(child && (child.__isFragment || child.nodeType === 11));
          return origAppendChild(child);
        };

        // Rapid keystrokes coalesce into a single rAF render while clearBtn.hidden updates immediately
        searchInput.value = "ب";
        searchInput.oninput();
        assert(clearBtn.hidden === false, "clearBtn.hidden must update immediately on searchInput.oninput");
        searchInput.value = "بغ";
        searchInput.oninput();
        searchInput.value = "ال";
        searchInput.oninput();
        assert(
          listAppendCalls === 0 && rafCallbacks.size === 1,
          `Rapid typing must coalesce to 1 pending rAF with 0 synchronous list inserts (appends=${listAppendCalls}, rafs=${rafCallbacks.size})`
        );

        normCalls = 0;
        flushNextRaf();
        assert(
          listAppendCalls === 1 && lastAppendWasFragment,
          `appendCatalogCityItems must insert all items in 1 DocumentFragment call (calls=${listAppendCalls}, isFragment=${lastAppendWasFragment})`
        );
        assert(cityList.children.length > 1, `Expected multiple matching cities for 'ال', got ${cityList.children.length}`);
        const firstLi = cityList.children[0];
        const firstBtn = firstLi && firstLi.children[0];
        assert(
          firstBtn && firstBtn.innerHTMLWrites === 0 && firstBtn.classList.contains("loc-item"),
          "Location list buttons must be built with DOM nodes/textContent without btn.innerHTML"
        );
        // Second search must reuse memoized indexed fallback cities (only 1 normArSearch for query, not 50+ per city)
        const normCallsFirstSearch = normCalls;
        searchInput.value = "بغداد";
        searchInput.oninput();
        normCalls = 0;
        flushNextRaf();
        assert(
          normCalls <= 2,
          `Second search on fallback catalog must reuse pre-indexed fields instead of re-normalizing all cities (first=${normCallsFirstSearch}, second=${normCalls})`
        );

        // Clear button cancels pending rAF
        searchInput.value = "النجف";
        searchInput.oninput();
        assert(rafCallbacks.size === 1, "Expected pending search rAF before clear");
        clearBtn.onclick();
        assert(
          rafCallbacks.size === 0 && canceledRafIds.length > 0 && cityList.hidden === true,
          "#locSearchClear must cancel pending search rAF and clear results immediately"
        );

        // Modal close (cancelPendingNominatimSearch) cancels pending rAF
        searchInput.value = "كربلاء";
        searchInput.oninput();
        const prevCanceled = canceledRafIds.length;
        state.locationDialogOpen = false;
        byId.get("modalRoot").hidden = true;
        lazyHooks.cancelPendingNominatimSearch();
        assert(
          rafCallbacks.size === 0 && canceledRafIds.length > prevCanceled,
          "Modal close must cancel pending search rAF so stale results never render after close"
        );

        // 2c. Calculation settings modal: single-fire deduplicated preview + reused DOM rows
        let baseTimesCalls = 0;
        coreHooks.getBaseTimes = (...args) => {
          baseTimesCalls += 1;
          return origGetBaseTimes(...args);
        };
        state.calcSettings = coreHooks.cloneDefaultCalcSettings();
        state.calcSettingsDraft = null;

        openCalcSettingsModal(createMockElement("button"));
        flushNextRaf();
        const previewGrid = dynamicEls.get("calcPreviewGrid");
        const formEl = dynamicEls.get("calcSettingsForm");
        const methodEl = dynamicEls.get("calcMethodSelect");
        const resetBtn = dynamicEls.get("calcResetBtn");
        assert(Boolean(previewGrid && formEl && methodEl && resetBtn), "Calc modal must render preview grid, form, method select, and reset button");
        assert(
          previewGrid.innerHTMLWrites === 0 && previewGrid.children.length === 7,
          `openCalcSettingsModal must build 7 preview rows via DOM nodes with 0 innerHTML writes (writes=${previewGrid.innerHTMLWrites}, rows=${previewGrid.children.length})`
        );
        const initialFajrRow = previewGrid.children[0];
        const initialFajrTimeEl = initialFajrRow.children[1];
        assert(
          initialFajrTimeEl && initialFajrTimeEl.id === "calcPreview_fajr" && Boolean(initialFajrTimeEl.textContent),
          "Preview row must preserve #calcPreview_fajr ID and formatted time textContent"
        );

        // Consecutive input + change events for the same edit must run getBaseTimes() only ONCE
        baseTimesCalls = 0;
        methodEl.value = "Tehran";
        formEl.dispatchEvent({ type: "input" });
        formEl.dispatchEvent({ type: "change" });
        assert(
          baseTimesCalls === 1,
          `Consecutive input+change events for identical draft must call getBaseTimes once (got ${baseTimesCalls})`
        );
        assert(
          previewGrid.innerHTMLWrites === 0 && previewGrid.children[0] === initialFajrRow && previewGrid.children[0].children[1] === initialFajrTimeEl,
          "Updating preview must reuse existing .calc-preview-item and #calcPreview_<key> DOM nodes"
        );

        // Reset button must force-refresh preview
        baseTimesCalls = 0;
        resetBtn.onclick();
        assert(
          baseTimesCalls === 1 && methodEl.value === "Jafari",
          `#calcResetBtn must reset to defaults and refresh preview once (calls=${baseTimesCalls}, method=${methodEl.value})`
        );

        // 2d. Unresolved preview states (resolving shimmer -> unset placeholders -> live refresh on resolution)
        previewGrid.children.length = 0;
        state.coords = null;
        state.location = { lat: null, lng: null, cityAr: "", countryAr: "", tz: "", source: "unset" };
        state.locationStatus = "resolving";
        openCalcSettingsModal(createMockElement("button"));
        flushNextRaf();
        const unresolvedGrid = dynamicEls.get("calcPreviewGrid");
        const unresolvedStatus = dynamicEls.get("calcPreviewStatus");
        assert(
          Boolean(unresolvedGrid && unresolvedStatus) && unresolvedGrid.innerHTMLWrites === 0 && unresolvedGrid.children.length === 7,
          "Calc modal must render 7 preview rows and #calcPreviewStatus with 0 innerHTML writes while location resolves"
        );
        const unresolvedRows = unresolvedGrid.children.map(row => row.children[1]);
        assert(
          unresolvedRows.every(el => el.getAttribute("data-sk") === "" && el.getAttribute("aria-hidden") === "true" && el.textContent === "\u00A0" && !el.classList.contains("is-placeholder")),
          "Resolving location state must render [data-sk] shimmer spans with aria-hidden='true' and non-breaking space"
        );
        assert(
          unresolvedStatus.hidden === false && unresolvedStatus.textContent === "جارٍ تحديد الموقع لمعاينة الأوقات...",
          `Resolving state must show Arabic loading status in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );

        // Transition to unset/failed location while modal remains open
        state.locationStatus = "unset";
        coreHooks.syncLocationUI();
        assert(
          unresolvedGrid.innerHTMLWrites === 0 &&
          unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && el.classList.contains("is-placeholder") && el.textContent === "--:--"),
          "Unset location state must render '--:--' placeholders with .is-placeholder and clear [data-sk]/aria-hidden"
        );
        assert(
          unresolvedStatus.hidden === false && unresolvedStatus.textContent === "اختر مدينتك لمعاينة أوقات الصلاة اليوم.",
          `Unset state must show Arabic guidance in #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );

        // Live refresh when location resolves while modal stays open
        state.coords = { lat: 32.0259, lng: 44.3462 };
        state.location = { lat: 32.0259, lng: 44.3462, cityAr: "النجف الأشرف", countryAr: "العراق", tz: "Asia/Baghdad", source: "catalog" };
        state.locationStatus = "ready";
        coreHooks.syncLocationUI();
        assert(
          unresolvedGrid.innerHTMLWrites === 0 &&
          unresolvedRows.every(el => el.getAttribute("data-sk") === null && el.getAttribute("aria-hidden") === null && !el.classList.contains("is-placeholder") && Boolean(el.textContent) && el.textContent !== "--:--" && el.textContent !== "\u00A0"),
          "Resolving location while calc modal is open must refresh all 7 preview spans with formatted times and reuse DOM rows"
        );
        assert(
          unresolvedStatus.hidden === true && unresolvedStatus.textContent === "",
          `Resolved location must hide #calcPreviewStatus (hidden=${unresolvedStatus.hidden}, text=${unresolvedStatus.textContent})`
        );
      } finally {
        coreHooks.isManifestFileStale = origIsStale;
        coreHooks.recordManifestFileHash = origRecordHash;
        coreHooks.normArSearch = origNormArSearch;
        coreHooks.getBaseTimes = origGetBaseTimes;
        lazyHooks.cancelPendingNominatimSearch?.();
      }
    }
  );

  return {
    ok: errors.length === 0,
    name: "location-hub-perf",
    summary: "DocumentFragment city list batching (0 btn.innerHTML), rAF search coalescing + cancel on clear/close, memoized indexed fallback catalog, guarded manifest hooks, and deduplicated calc preview row reuse verified",
    errors
  };
}

await runCli(import.meta.url, validateLocationHubPerf);
