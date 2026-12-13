// Page entry module: Worship Tracker, Tasbih Workspace & Qada Ledger (tracker.html).
import { state } from "../state.js";
import { bootPage } from "../core-app.js";
import "../worship-engine.js";
import { loadQadaLedger, renderTrackerTab } from "../tracker-tasbih.js";

bootPage({
  pageId: "tracker",
  onBeforeRender() {
    loadQadaLedger();
  },
  onRender() {
    renderTrackerTab();
    state.renderedTabs.tracker = true;
    state.dirtyTabs.tracker = false;
  }
});
