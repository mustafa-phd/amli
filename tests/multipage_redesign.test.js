import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  ROOT,
  STATIC_HTML_PAGES,
  readHtmlPage,
  readAllHtmlPages,
  readAppJs,
  readStylesCss,
  readSwJs,
} from "./helpers/app_sources.js";

const EXPECTED_PAGE_IDS = {
  "index.html": "times",
  "calendar.html": "calendar",
  "other.html": "other",
  "library.html": "library",
  "tracker.html": "tracker",
  "settings.html": "settings",
};

test("Phase 2 multi-page static HTML architecture maintains 100% Cloudflare Static Assets parity", () => {
  const wrangler = fs.readFileSync(path.join(ROOT, "wrangler.jsonc"), "utf8");
  assert.doesNotMatch(wrangler, /"main"\s*:/, "wrangler.jsonc must not declare a Worker main entrypoint");
  assert.match(wrangler, /"assets"\s*:/, "wrangler.jsonc must remain Static Assets only");

  const headers = fs.readFileSync(path.join(ROOT, "_headers"), "utf8");
  const sw = readSwJs();
  const cacheVerMatch = sw.match(/const\s+CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  assert.ok(cacheVerMatch, "sw.js must declare CACHE_NAME = 'mafatih-m3-vN'");
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
  const hashedCss = manifest["styles.css"];
  const hashedMain = manifest["js/main.js"];
  assert.match(hashedCss, /^\.\/assets\/styles\.[0-9a-f]{8}\.css$/, "manifest must map styles.css to content-hashed asset");
  assert.match(hashedMain, /^\.\/assets\/main\.[0-9a-f]{8}\.js$/, "manifest must map js/main.js to content-hashed asset");

  const coreBlock = sw.slice(sw.indexOf("const CORE_ASSETS"), sw.indexOf("];") + 2);
  for (const [logical, hashed] of Object.entries(manifest)) {
    assert.ok(coreBlock.includes(`'${hashed}'`), `sw.js CORE_ASSETS must precache ${hashed} (${logical})`);
  }
  const pages = readAllHtmlPages();

  for (const file of STATIC_HTML_PAGES) {
    const html = pages[file];
    const pageId = EXPECTED_PAGE_IDS[file];
    assert.ok(html.length > 0, `Missing static page ${file}`);
    assert.match(html, new RegExp(`<body\\s+data-page="${pageId}"`), `${file} must declare data-page="${pageId}"`);
    assert.doesNotMatch(html, /\/api\//, `${file} must not reference /api/ endpoints`);
    assert.doesNotMatch(html, /<style\b/, `${file} must not contain inline <style> blocks`);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/, `${file} must not contain inline <script> blocks`);
    assert.ok(html.includes(`<link rel="stylesheet" href="${hashedCss}">`), `${file} must link ${hashedCss}`);
    assert.ok(html.includes(`<script type="module" src="${hashedMain}"></script>`), `${file} must load ${hashedMain}`);
    assert.ok(coreBlock.includes(`'./${file}'`), `sw.js CORE_ASSETS must precache ./${file}`);
    assert.ok(headers.includes(`/${file}`), `_headers must configure cache revalidation for /${file}`);
  }
});

test("Every page renders shared header without duplicate location/Qibla chips, Settings button, and responsive RTL bottom nav", () => {
  const pages = readAllHtmlPages();
  for (const file of STATIC_HTML_PAGES) {
    const html = pages[file];
    assert.doesNotMatch(html, /id="headerBrandLocBtn"/, `${file} must not duplicate #headerBrandLocBtn in top header`);
    assert.doesNotMatch(html, /id="headerBrandLocText"/, `${file} must not duplicate #headerBrandLocText in top header`);
    assert.doesNotMatch(html, /id="qiblaBtn"/, `${file} must not duplicate #qiblaBtn in top header`);
    assert.match(html, /id="settingsBtn"/, `${file} missing #settingsBtn`);
    assert.match(html, /<nav\s+class="bottom-nav"\s+id="bottomNav"/, `${file} missing #bottomNav`);

    // Removed header controls must not reappear on any page
    assert.doesNotMatch(html, /id="gpsBtn"/, `${file} must not contain removed #gpsBtn`);
    assert.doesNotMatch(html, /id="calcSettingsBtn"/, `${file} must not contain removed #calcSettingsBtn`);
    assert.doesNotMatch(html, /id="themeBtn"/, `${file} must not contain removed header #themeBtn`);

    // Copy buttons must be removed from all pages
    assert.doesNotMatch(html, /id="dlgCopyBtn"/, `${file} must not contain removed #dlgCopyBtn`);
    assert.doesNotMatch(html, /id="readerCopyBtn"/, `${file} must not contain removed #readerCopyBtn`);
    assert.doesNotMatch(html, /id="ic-content_copy"/, `${file} must not contain removed #ic-content_copy`);

    if (file === "settings.html") {
      assert.match(html, /id="settingsBtn"[^>]*aria-current="page"/, "settings.html #settingsBtn should have aria-current=\"page\"");
    } else {
      assert.match(html, /id="settingsBtn"[^>]*href="settings\.html"/, `${file} #settingsBtn must link to settings.html`);
      const activeTagMatch = html.match(/<a\s+class="bottom-nav-link sl active"[^>]*>/);
      assert.ok(activeTagMatch, `${file} #bottomNav must have an active bottom-nav-link`);
      assert.ok(activeTagMatch[0].includes(`href="${file}"`), `${file} active bottom-nav-link must point to ${file}`);
      assert.ok(activeTagMatch[0].includes('aria-current="page"'), `${file} active bottom-nav-link must set aria-current="page"`);
    }
  }
});

test("index.html keeps Clock section calculation method button (#heroMethodBtn) and clickable banner brand button", () => {
  const indexHtml = readHtmlPage("index.html");
  const appJs = readAppJs();
  assert.match(appJs, /id="heroMethodBtn"/, "app.js must retain #heroMethodBtn in the Clock section");
  assert.match(indexHtml, /id="locBannerBrandBtn"/, "index.html must make the location banner brand clickable");
  assert.match(appJs, /function openCalcSettingsModal\(/, "app.js must retain openCalcSettingsModal()");
  assert.doesNotMatch(appJs, /function copyActiveArabicText\(/, "app.js must remove orphaned copyActiveArabicText()");
  assert.doesNotMatch(appJs, /id="dlgToolbarCopy"/, "app.js must remove #dlgToolbarCopy");
  assert.match(appJs, /function copyTextFallback\(/, "app.js must retain copyTextFallback() for shareActiveItem()");
});

test("settings.html houses Dark Mode, High Contrast, Font Size, Line Height, Sepia, Offline Pack, and Location controls", () => {
  const settingsHtml = readHtmlPage("settings.html");
  const css = readStylesCss();
  assert.match(settingsHtml, /id="settingsThemeToggle"/, "settings.html missing Dark Mode switch");
  assert.match(settingsHtml, /id="settingsContrastToggle"/, "settings.html missing High Contrast switch");
  assert.match(settingsHtml, /id="settingsFontDecBtn"/, "settings.html missing Font Size decrease button");
  assert.match(settingsHtml, /id="settingsFontIncBtn"/, "settings.html missing Font Size increase button");
  assert.match(settingsHtml, /id="settingsFontSizeVal"/, "settings.html missing Font Size value readout");
  assert.match(settingsHtml, /id="settingsLineHeightGroup"/, "settings.html missing Line Height control");
  assert.match(settingsHtml, /id="settingsSepiaToggle"/, "settings.html missing Sepia control");
  assert.match(settingsHtml, /id="offlineLibraryCard"/, "settings.html missing Offline Library Pack card");
  assert.match(settingsHtml, /id="settingsOpenLocationBtn"/, "settings.html missing Location settings button");
  assert.match(css, /\.bottom-nav\b/, "styles.css must style .bottom-nav");
  assert.match(css, /@media\s*\(min-width:\s*840px\)/, "styles.css must define responsive Navigation Rail breakpoint at >=840px");
  assert.match(css, /padding-inline-start:\s*var\(--nav-rail-w\)/, "styles.css must offset body content for RTL Navigation Rail");
  assert.match(css, /env\(safe-area-inset-bottom/, "styles.css must handle env(safe-area-inset-bottom)");
  assert.match(css, /body\{[^}]*var\(--app-font-size/, "styles.css must apply --app-font-size to body");
});
