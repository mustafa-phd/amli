import { loadAppSources } from "./helpers/app_sources.js";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ADHAN_PATH = path.join(ROOT, "adhan.umd.min.js");
const SW_PATH = path.join(ROOT, "sw.js");

function loadQiblaSummaryHelpers() {
  const html = loadAppSources().combined;
  const adhanSrc = fs.readFileSync(ADHAN_PATH, "utf8");

  const startMarker = "/* Interactive Qibla Compass Helpers, Dialog & Orientation Lifecycle */";
  const endMarker = "const qiblaRuntime = {";
  const startIdx = html.indexOf(startMarker);
  const endIdx = html.indexOf(endMarker);
  assert.ok(startIdx !== -1 && endIdx > startIdx, "Could not locate Qibla helper block");

  const sandbox = {
    window: {},
    self: {},
    globalThis: {},
    moduleExports: null,
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const code = [
    adhanSrc,
    html.slice(startIdx, endIdx),
    `moduleExports = {
      computeQiblaBearing,
      getArabicCardinalDirection,
      formatQiblaDegreeText,
      formatQiblaBearingSummary
    };`,
  ].join("\n");

  vm.runInNewContext(code, sandbox);
  return { ...sandbox.moduleExports, html };
}

test("formatQiblaBearingSummary formats degrees, Arabic cardinal direction, and source label", () => {
  const { formatQiblaBearingSummary } = loadQiblaSummaryHelpers();

  const amarah = formatQiblaBearingSummary(31.8358, 47.1449, "default");
  assert.equal(amarah.degreeText, "213.9°");
  assert.equal(amarah.cardinal, "الجنوب الغربي");
  assert.equal(amarah.isDefault, true);
  assert.equal(amarah.isGps, false);
  assert.equal(amarah.sourceLabel, "موقع افتراضي");

  const london = formatQiblaBearingSummary(51.5074, -0.1278, "gps");
  assert.equal(london.degreeText, "119.0°");
  assert.equal(london.cardinal, "الجنوب الشرقي");
  assert.equal(london.isGps, true);
  assert.equal(london.isDefault, false);
  assert.equal(london.sourceLabel, "موقع GPS");

  const nyc = formatQiblaBearingSummary(40.7128, -74.006, "city");
  assert.equal(nyc.cardinal, "الشمال الشرقي");
  assert.equal(nyc.isGps, false);
  assert.equal(nyc.isDefault, false);
});

test("Qibla summary and #qiblaInlineBar are placed inside collapsible disclosure above #dailySummaryBar and outside #worshipSections", () => {
  const { html } = loadQiblaSummaryHelpers();

  const disclosureIdx = html.indexOf('id="worshipOptionsDisclosure"');
  const toggleIdx = html.indexOf('id="worshipOptionsToggle"');
  const panelIdx = html.indexOf('id="worshipOptionsPanel"');
  const qiblaBarIdx = html.indexOf('id="qiblaInlineBar"');
  const dailySummaryIdx = html.indexOf('id="dailySummaryBar"');
  const sectionsIdx = html.indexOf('id="worshipSections"');

  assert.ok(disclosureIdx !== -1, "Missing #worshipOptionsDisclosure");
  assert.ok(toggleIdx > disclosureIdx, "Missing #worshipOptionsToggle inside disclosure");
  assert.ok(panelIdx > toggleIdx, "Missing #worshipOptionsPanel after toggle");
  assert.ok(qiblaBarIdx > panelIdx, "#qiblaInlineBar must be inside #worshipOptionsPanel");
  assert.ok(qiblaBarIdx < dailySummaryIdx, "#qiblaInlineBar must appear above #dailySummaryBar");
  assert.ok(dailySummaryIdx < sectionsIdx, "#dailySummaryBar must appear before #worshipSections");
  assert.equal(html.indexOf('id="heroQiblaBtn"'), -1, "Duplicate #heroQiblaBtn should be removed from .hero-meta-row");

  assert.ok(html.includes('id="qiblaInlineArrow"'), "Missing rotated arrow element");
  assert.ok(html.includes('id="qiblaInlineDeg"'), "Missing degree display element");
  assert.ok(html.includes('id="qiblaInlineCardinal"'), "Missing cardinal direction element");
});

test("index.html wires syncQiblaInlineUI in syncLocationUI, #qiblaInlineBar click to requestGPS(true), and modal badge", () => {
  const { html } = loadQiblaSummaryHelpers();

  const syncLocIdx = html.indexOf("function syncLocationUI()");
  assert.ok(syncLocIdx !== -1, "Missing syncLocationUI()");
  const syncLocSlice = html.slice(syncLocIdx, syncLocIdx + 2400);
  assert.ok(syncLocSlice.includes("syncQiblaInlineUI()"), "syncLocationUI() must call syncQiblaInlineUI()");

  assert.ok(
    html.includes("qiblaInlineBarEl.onclick = () => requestGPS(true, { triggerEl: qiblaInlineBarEl });"),
    "Tapping #qiblaInlineBar must call requestGPS(true)"
  );
  assert.ok(html.includes('id="dlgQiblaArrow"'), "Modal Qibla badge must include rotated arrow");
  assert.ok(html.includes('id="dlgQiblaCardinal"'), "Modal Qibla badge must include Arabic cardinal direction");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v22 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 22, `Expected CACHE_NAME >= v22, got v${m[1]}`);
});
