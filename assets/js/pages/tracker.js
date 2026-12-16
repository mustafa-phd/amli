// Page entry module: Worship Tracker & Qada Ledger (tracker.html).
import { state } from "../state.js";
import { bootPage, getActiveTimeZone, DEFAULT_CALC_SETTINGS } from "../core-app.js";
import { getSunsetBoundaries } from "../sunset-boundary.js";
import { isWorshipCacheValid } from "../worship-engine.js";
import { loadQadaLedger, openQadaModal, renderTrackerChecklist, renderTrackerTab } from "../tracker-tasbih.js";

const MAX_TIMEOUT_MS = 2147483647;
let fajrRefreshTimerId = null;

function clearFajrRefreshTimer() {
  if (fajrRefreshTimerId !== null) {
    clearTimeout(fajrRefreshTimerId);
    fajrRefreshTimerId = null;
  }
}

function getNextFajrBoundary(now = new Date()) {
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const today = getSunsetBoundaries(
    ref,
    state.coords,
    state.calcSettings || DEFAULT_CALC_SETTINGS,
    getActiveTimeZone()
  );
  if (!today) return null;
  const refMs = ref.getTime();
  if (today.fajr instanceof Date && !Number.isNaN(today.fajr.getTime()) && today.fajr.getTime() > refMs) {
    return today.fajr;
  }
  if (today.nextFajr instanceof Date && !Number.isNaN(today.nextFajr.getTime()) && today.nextFajr.getTime() > refMs) {
    return today.nextFajr;
  }
  return null;
}

function refreshTrackerPrayerTimesIfStale(now = new Date()) {
  if (state.trackerSelectedDateKey !== null) return false;
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  if (isWorshipCacheValid(ref)) return false;
  renderTrackerChecklist(ref);
  return true;
}

function scheduleNextFajrRefresh(now = new Date()) {
  clearFajrRefreshTimer();
  if (typeof setTimeout !== "function") return null;
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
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
  if (typeof window === "undefined" || !window.location) return;
  if (window.location.hash === "#trackerQadaCard") {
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
      requestAnimationFrame(() => handleTrackerHash());
    } else {
      handleTrackerHash();
    }
    scheduleNextFajrRefresh();
  },
  onVisible() {
    const now = new Date();
    refreshTrackerPrayerTimesIfStale(now);
    scheduleNextFajrRefresh(now);
  },
  onHidden() {
    clearFajrRefreshTimer();
  }
});
