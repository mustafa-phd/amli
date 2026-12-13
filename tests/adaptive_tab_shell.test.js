import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAppSources } from "./helpers/app_sources.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "sw.js");

test("index.html removes #calcSettingsBtn, keeps slim dismissible #locUnconfirmedBanner, and adds #stickyClockBar and #timesOptionsBtn", () => {
  const { html } = loadAppSources();

  assert.equal(html.indexOf('id="calcSettingsBtn"'), -1, "#calcSettingsBtn must be removed from .bar-actions");
  assert.equal(html.indexOf('id="calcMethodSummaryBtn"'), -1, "#calcMethodSummaryBtn must remain removed");
  assert.equal(html.indexOf('id="qiblaInlineBar"'), -1, "#qiblaInlineBar must remain removed");
  assert.equal(html.indexOf('class="worship-controls"'), -1, "Inline .worship-controls must be moved out of #tab-times");

  assert.ok(html.includes('id="stickyClockBar"'), "Missing #stickyClockBar");
  assert.ok(html.includes('id="locBannerDismissBtn"'), "Missing #locBannerDismissBtn in #locUnconfirmedBanner");
  assert.ok(html.includes('id="timesToolbar"'), "Missing #timesToolbar");
  assert.ok(html.includes('id="timesOptionsBtn"'), "Missing #timesOptionsBtn");
  assert.ok(html.includes('id="timesOptionsCountBadge"'), "Missing #timesOptionsCountBadge");
  assert.ok(html.includes('id="timesOptionsQiblaDeg"'), "Missing #timesOptionsQiblaDeg");

  const toolbarIdx = html.indexOf('id="timesToolbar"');
  const summaryIdx = html.indexOf('id="dailySummaryBar"');
  assert.ok(toolbarIdx > -1 && summaryIdx > toolbarIdx, "#timesToolbar must appear above #dailySummaryBar");
});

test("app.js toggles #shellSidebar.is-compact-hero in switchTab, wires IntersectionObserver for #stickyClockBar, and renders Prayer Times options sheet", () => {
  const { js } = loadAppSources();

  const switchIdx = js.indexOf("function switchTab(");
  assert.ok(switchIdx !== -1, "Missing switchTab()");
  const switchSlice = js.slice(switchIdx, switchIdx + 1200);
  assert.ok(
    switchSlice.includes('classList.toggle("is-compact-hero", name !== "times")'),
    "switchTab must toggle is-compact-hero on #shellSidebar when activeTab !== 'times'"
  );
  assert.ok(
    switchSlice.includes("syncStickyClockVisibility()"),
    "switchTab must re-sync sticky clock visibility"
  );

  assert.ok(js.includes("function initStickyClockObserver("), "Missing initStickyClockObserver()");
  assert.ok(js.includes("new IntersectionObserver("), "Sticky clock must use native IntersectionObserver");
  assert.ok(js.includes("function openTimesOptionsModal("), "Missing openTimesOptionsModal()");
  assert.ok(
    js.includes('resetSharedModalState("timesOptionsDialogOpen")'),
    "openTimesOptionsModal must reset shared modal state"
  );
  assert.ok(
    js.includes('openLocationCalcHub(locBannerPickBtnEl, "location")'),
    "#locBannerPickBtn must open openLocationCalcHub on location tab"
  );
});

test("styles.css scopes compact hero and sticky bar to mobile (<1024px) and respects prefers-reduced-motion", () => {
  const { css } = loadAppSources();

  assert.ok(css.includes(".shell-sidebar.is-compact-hero .hero-clock"), "Missing compact hero CSS");
  assert.ok(css.includes(".sticky-clock-bar.is-visible"), "Missing sticky clock active CSS");
  assert.ok(css.includes("prefers-reduced-motion:reduce"), "Missing prefers-reduced-motion CSS");
  assert.ok(css.includes(".times-options-sheet"), "Missing Prayer Times options sheet CSS");
  assert.ok(css.includes("@media (min-width:1024px)"), "Desktop sticky sidebar media query must remain intact");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v52 or newer and matches versioned assets in index.html", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const { html } = loadAppSources();
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  const ver = Number(m[1]);
  assert.ok(ver >= 52, `Expected CACHE_NAME >= v52, got v${ver}`);
  assert.ok(sw.includes(`./styles.css?v=${ver}`), `sw.js must precache ./styles.css?v=${ver}`);
  assert.ok(sw.includes(`./app.js?v=${ver}`), `sw.js must precache ./app.js?v=${ver}`);
  assert.ok(html.includes(`./styles.css?v=${ver}`), `index.html must reference ./styles.css?v=${ver}`);
  assert.ok(html.includes(`./app.js?v=${ver}`), `index.html must reference ./app.js?v=${ver}`);
});
