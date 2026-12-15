// Page entry module: Worship Tracker, Tasbih Workspace & Qada Ledger (tracker.html).
import { state } from "../state.js";
import { bootPage } from "../core-app.js";
import "../worship-engine.js";
import { loadQadaLedger, openQadaModal, openTasbihInTracker, renderTrackerTab } from "../tracker-tasbih.js";

function handleTrackerHash() {
  if (typeof window === "undefined" || !window.location) return;
  if (window.location.hash === "#trackerQadaCard") {
    openQadaModal();
  } else if (window.location.hash === "#trackerTasbihCard") {
    openTasbihInTracker();
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("hashchange", handleTrackerHash);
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
  }
});
