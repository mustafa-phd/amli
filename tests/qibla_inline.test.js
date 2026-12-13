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

test("standalone inline Qibla section (#heroQiblaBtn and #qiblaInlineBar) and degree numbers are removed in Phase 3", () => {
  const { html } = loadQiblaSummaryHelpers();

  assert.equal(html.indexOf('id="heroQiblaBtn"'), -1, "Standalone #heroQiblaBtn must be removed");
  assert.equal(html.indexOf('id="qiblaInlineArrow"'), -1, "Orphaned #qiblaInlineArrow must be removed");
  assert.equal(html.indexOf('id="qiblaInlineDeg"'), -1, "Orphaned #qiblaInlineDeg must be removed");
  assert.equal(html.indexOf('id="dlgQiblaDeg"'), -1, "Standalone Qibla degree number #dlgQiblaDeg must be removed");
  assert.equal(html.indexOf(".qibla-launch-deg"), -1, "Orphaned .qibla-launch-deg CSS must be removed");
  assert.equal(html.indexOf('id="qiblaInlineBar"'), -1, "Legacy #qiblaInlineBar must remain removed");
  assert.equal(html.indexOf(".hero-qibla-pill"), -1, "Orphaned .hero-qibla-pill CSS must be removed");

  assert.ok(html.includes('id="qiblaBtn"'), "Header compass trigger #qiblaBtn must remain accessible");
});

test("index.html wires syncQiblaInlineUI in syncLocationUI and preserves modal Qibla badge", () => {
  const { html } = loadQiblaSummaryHelpers();

  const syncLocIdx = html.indexOf("function syncLocationUI()");
  assert.ok(syncLocIdx !== -1, "Missing syncLocationUI()");
  const syncLocSlice = html.slice(syncLocIdx, syncLocIdx + 2400);
  assert.ok(syncLocSlice.includes("syncQiblaInlineUI()"), "syncLocationUI() must call syncQiblaInlineUI()");

  assert.ok(html.includes('id="dlgQiblaArrow"'), "Modal Qibla badge must include rotated arrow");
  assert.ok(html.includes('id="dlgQiblaCardinal"'), "Modal Qibla badge must include Arabic cardinal direction");
});

test("sw.js bumps CACHE_NAME to mafatih-m3-v53 or newer", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const m = sw.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  assert.ok(Number(m[1]) >= 53, `Expected CACHE_NAME >= v53, got v${m[1]}`);
});
