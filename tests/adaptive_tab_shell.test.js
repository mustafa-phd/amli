import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STATIC_HTML_PAGES, readAllHtmlPages, loadAppSources } from "./helpers/app_sources.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SW_PATH = path.join(ROOT, "sw.js");

test("index.html includes #stickyClockBar without duplicate location, Qibla, or settings controls and preserves bottom-nav shell", () => {
  const { html } = loadAppSources();

  assert.ok(html.includes('id="stickyClockBar"'), "Missing #stickyClockBar on index.html");
  assert.ok(html.includes('id="stickyClockMainBtn"'), "Missing #stickyClockMainBtn");
  assert.ok(html.includes('id="stickyClockIcon"'), "Missing #stickyClockIcon");
  assert.ok(html.includes('id="stickyClockLabel"'), "Missing #stickyClockLabel");
  assert.ok(html.includes('id="stickyClockName"'), "Missing #stickyClockName");
  assert.ok(html.includes('id="stickyClockCd"'), "Missing #stickyClockCd");

  const stickyStart = html.indexOf('id="stickyClockBar"');
  const stickyEnd = html.indexOf('<main class="wrap">', stickyStart);
  assert.ok(stickyStart > -1 && stickyEnd > stickyStart, "#stickyClockBar must be placed between </header> and <main class=\"wrap\">");
  const stickyMarkup = html.slice(stickyStart, stickyEnd);

  // Per owner directive: no duplicate location chip, Qibla compass, or TT/book/settings icons in sticky bar
  assert.doesNotMatch(stickyMarkup, /id="stickyClockLocBtn"/, "#stickyClockBar must not contain a duplicate location button");
  assert.doesNotMatch(stickyMarkup, /#ic-location_on/, "#stickyClockBar must not contain a duplicate location icon");
  assert.doesNotMatch(stickyMarkup, /#ic-explore/, "#stickyClockBar must not contain a duplicate Qibla compass icon");
  assert.doesNotMatch(stickyMarkup, /#ic-text_fields|#ic-menu_book|#ic-settings/, "#stickyClockBar must not contain TT/book/settings icons");

  // Multi-page bottom nav & Phase 4 controls preserved
  assert.ok(html.includes('id="bottomNav"'), "index.html must preserve #bottomNav");
  assert.ok(html.includes('id="timerFilterBar"'), "index.html must preserve Phase 4 #timerFilterBar");
  assert.ok(html.includes('id="worshipOptionsDisclosure"'), "index.html must preserve #worshipOptionsDisclosure");
  assert.equal(html.indexOf('id="calcSettingsBtn"'), -1, "#calcSettingsBtn must remain removed");
  assert.equal(html.indexOf('id="timesOptionsBtn"'), -1, "Legacy #timesOptionsBtn must not replace #worshipOptionsDisclosure");
});

test("app.js wires #stickyClockBar with IntersectionObserver, dynamic --app-bar-h sync, and live countdown ticks", () => {
  const { js } = loadAppSources();

  assert.ok(js.includes("function initStickyClockObserver("), "Missing initStickyClockObserver()");
  assert.ok(js.includes("function syncStickyClockVisibility("), "Missing syncStickyClockVisibility()");
  assert.ok(js.includes("function syncAppBarHeight("), "Missing syncAppBarHeight()");
  assert.ok(js.includes("new IntersectionObserver("), "Sticky clock must use native IntersectionObserver");
  assert.ok(js.includes('matchMedia("(max-width: 1023px)")'), "Sticky clock must scope visibility to viewports < 1024px");

  const mountIdx = js.indexOf("function mountHeroClock(");
  const stickyStateIdx = js.indexOf("const stickyClockState =", mountIdx);
  assert.ok(mountIdx !== -1 && stickyStateIdx > mountIdx, "Missing mountHeroClock() / stickyClockState");
  const mountSlice = js.slice(mountIdx, stickyStateIdx);
  assert.ok(mountSlice.includes('$("#stickyClockMainBtn")'), "mountHeroClock must wire #stickyClockMainBtn");
  assert.ok(mountSlice.includes("initStickyClockObserver()"), "mountHeroClock must initialize sticky clock observer");

  const updateIdx = js.indexOf("function updateHeroClock(");
  assert.ok(updateIdx !== -1, "Missing updateHeroClock()");
  const updateSlice = js.slice(updateIdx, updateIdx + 3600);
  assert.ok(updateSlice.includes("refs.stickyCd"), "updateHeroClock must update #stickyClockCd in place");
  assert.ok(updateSlice.includes("refs.stickyName"), "updateHeroClock must update #stickyClockName");
});

test("styles.css aligns .sticky-clock-bar with M3 Expressive tokens, RTL Navigation Rail (>=840px), desktop hide (>=1024px), and reduced motion", () => {
  const { css } = loadAppSources();

  assert.ok(css.includes(".sticky-clock-bar.is-visible"), "Missing .sticky-clock-bar.is-visible rule");
  assert.ok(css.includes("var(--md-sys-elevation-level2)"), "Sticky clock card must use M3 elevation token");
  assert.ok(css.includes("var(--md-sys-shape-corner-large)"), "Sticky clock card must use M3 shape corner token");
  assert.ok(css.includes("inset-inline-start:var(--nav-rail-w)"), "Sticky clock bar must offset by --nav-rail-w at >=840px");
  assert.ok(css.includes("prefers-reduced-motion:reduce"), "Missing prefers-reduced-motion rule");
  assert.ok(css.includes("@media (min-width:1024px)"), "Desktop sticky sidebar media query must remain intact");
});

test("sw.js CACHE_NAME and content-hashed asset references are synchronized across sw.js and all 6 static HTML pages (>= v61)", () => {
  const sw = fs.readFileSync(SW_PATH, "utf8");
  const pages = readAllHtmlPages();
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  const hashedCss = manifest["styles.css"];
  const hashedMain = manifest["js/main.js"];
  const m = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(m, "Could not parse CACHE_NAME in sw.js");
  const ver = Number(m[1]);
  assert.ok(ver >= 61, `Expected CACHE_NAME >= v61, got v${ver}`);
  assert.ok(sw.includes(`'${hashedCss}'`), `sw.js must precache ${hashedCss}`);
  assert.ok(sw.includes(`'${hashedMain}'`), `sw.js must precache ${hashedMain}`);

  for (const file of STATIC_HTML_PAGES) {
    const html = pages[file];
    assert.ok(html.includes(`href="${hashedCss}"`), `${file} must reference ${hashedCss}`);
    assert.ok(html.includes(`src="${hashedMain}"`), `${file} must reference ${hashedMain}`);
  }
});
