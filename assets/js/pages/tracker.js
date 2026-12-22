// Page entry module: Worship Tracker & Qada Ledger (tracker.html).
import { isValidDateObj } from "../tz-date.js";
import { state } from "../state.js";
import { bootPage, getActiveTimeZone, DEFAULT_CALC_SETTINGS, MAX_TIMEOUT_MS } from "../core-app.js";
import { getSunsetBoundaries } from "../sunset-boundary.js";
import * as TrackerTasbihMod from "../tracker-tasbih.js";

const { loadQadaLedger, openQadaModal, renderTrackerChecklist, renderTrackerTab } = TrackerTasbihMod;
const isTrackerPrayerTimesFresh = (...args) => (
  typeof TrackerTasbihMod.isTrackerPrayerTimesFresh === "function"
    ? TrackerTasbihMod.isTrackerPrayerTimesFresh(...args)
    : false
);

let fajrRefreshTimerId = null;

function clearFajrRefreshTimer() {
  if (fajrRefreshTimerId !== null) {
    clearTimeout(fajrRefreshTimerId);
    fajrRefreshTimerId = null;
  }
}

function toValidDate(now) {
  return isValidDateObj(now) ? now : new Date();
}

function getNextFajrBoundary(now = new Date()) {
  const ref = toValidDate(now);
  const today = getSunsetBoundaries(
    ref,
    state.coords,
    state.calcSettings || DEFAULT_CALC_SETTINGS,
    getActiveTimeZone()
  );
  if (!today) return null;
  const refMs = ref.getTime();
  for (const candidate of [today.fajr, today.nextFajr]) {
    if (isValidDateObj(candidate) && candidate.getTime() > refMs) return candidate;
  }
  return null;
}

function refreshTrackerPrayerTimesIfStale(now = new Date()) {
  if (state.trackerSelectedDateKey !== null) return false;
  const ref = toValidDate(now);
  if (isTrackerPrayerTimesFresh(ref)) return false;
  renderTrackerChecklist(ref);
  return true;
}

function scheduleNextFajrRefresh(now = new Date()) {
  clearFajrRefreshTimer();
  if (typeof setTimeout !== "function") return null;
  const ref = toValidDate(now);
  const nextFajr = getNextFajrBoundary(ref);
  if (!nextFajr) return null;
  const delayMs = Math.max(1000, Math.min(nextFajr.getTime() - ref.getTime() + 1000, MAX_TIMEOUT_MS));
  fajrRefreshTimerId = setTimeout(() => {
    fajrRefreshTimerId = null;
    const tickNow = new Date();
    refreshTrackerPrayerTimesIfStale(tickNow);
    scheduleNextFajrRefresh(tickNow);
  }, delayMs);
  return fajrRefreshTimerId;
}

function handleTrackerHash() {
  if (typeof window !== "undefined" && window.location?.hash === "#trackerQadaCard") {
    openQadaModal();
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("hashchange", handleTrackerHash);
  window.addEventListener("pagehide", clearFajrRefreshTimer);
}

bootPage({
  pageId: "tracker",
  catalogNeeds: { index: false, schedule: false, buckets: false },
  onBeforeRender() {
    loadQadaLedger();
  },
  onRender() {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  },
  onAfterBoot() {
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(handleTrackerHash);
    } else {
      handleTrackerHash();
    }
    scheduleNextFajrRefresh();
  },
  onLocationUpdated() {
    scheduleNextFajrRefresh();
  },
  onVisible() {
    const persisted = Boolean(arguments[0]?.persisted);
    const now = new Date();
    if (persisted) {
      loadQadaLedger();
      renderTrackerTab();
    } else {
      refreshTrackerPrayerTimesIfStale(now);
    }
    scheduleNextFajrRefresh(now);
  },
  onHidden() {
    clearFajrRefreshTimer();
  }
});
