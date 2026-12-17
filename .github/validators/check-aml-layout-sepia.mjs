/**
 * Zero-dependency regression validator for standalone Deed Reader (aml.html)
 * desktop rail padding reset, root sepia boot hydration, and #themeMeta sync.
 */
import vm from "node:vm";
import { runCli, readText, createAssert } from "./lib/load-data.mjs";

function runThemeBoot({ pathname, theme = "light", sepia = false }) {
  const attrs = new Map();
  const styleProps = new Map();
  const root = {
    style: {
      setProperty(k, v) { styleProps.set(k, v); }
    },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); }
  };
  const themeMeta = { content: "#F5FBF8" };
  const store = new Map();
  if (theme) store.set("mafatih_theme", theme);
  store.set("mafatih_reader_prefs", JSON.stringify({ fontSize: 17, lineHeight: 2.15, sepia }));

  const bootSrc = readText("assets/js/theme-boot.js");
  const ctx = vm.createContext({
    document: {
      documentElement: root,
      head: { appendChild() {} },
      getElementById(id) { return id === "themeMeta" ? themeMeta : null; },
      createElement() { return {}; }
    },
    localStorage: {
      getItem(k) { return store.has(k) ? store.get(k) : null; }
    },
    location: { pathname, search: "" },
    URLSearchParams,
    window: {},
    setTimeout: () => 0
  });
  vm.runInContext(bootSrc, ctx, { filename: "assets/js/theme-boot.js" });
  return {
    theme: root.getAttribute("data-theme"),
    readerSurface: root.getAttribute("data-reader-surface"),
    themeMeta: themeMeta.content
  };
}

export function validateAmlLayoutSepia() {
  const { errors, assert } = createAssert();

  const amlCss = readText("assets/css/aml.css");
  const coreJs = readText("assets/js/core-app.js");
  const prefsJs = readText("assets/js/collections-prefs.js");

  // 1. Desktop rail padding reset on body[data-page="aml"] at min-width:840px
  assert(
    /@media\s*\(min-width:840px\)\s*\{[\s\S]*?body\[data-page="aml"\]\{padding-inline-start:0\}/.test(amlCss),
    'assets/css/aml.css must reset body[data-page="aml"]{padding-inline-start:0} inside @media (min-width:840px)'
  );

  // 2. Root sepia surface tokens scoped to body[data-page="aml"] and .reader-view (light, dark, HC)
  assert(
    amlCss.includes('html[data-reader-surface="sepia"] body[data-page="aml"],html[data-reader-surface="sepia"] .reader-view'),
    'assets/css/aml.css must scope light sepia tokens to html[data-reader-surface="sepia"] body[data-page="aml"] and .reader-view'
  );
  assert(
    amlCss.includes('html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"],html[data-theme="dark"][data-reader-surface="sepia"] .reader-view'),
    'assets/css/aml.css must scope dark sepia tokens to html[data-theme="dark"][data-reader-surface="sepia"] body[data-page="aml"] and .reader-view'
  );
  assert(
    amlCss.includes('html[data-contrast="high"][data-reader-surface="sepia"] body[data-page="aml"]'),
    'assets/css/aml.css must preserve high-contrast sepia tokens on body[data-page="aml"]'
  );

  // 3. Synchronous boot hydration in theme-boot.js across routes & themes
  const amlLightSepia = runThemeBoot({ pathname: "/aml.html", theme: "light", sepia: true });
  assert(
    amlLightSepia.readerSurface === "sepia" && amlLightSepia.themeMeta === "#F6EFE0",
    `theme-boot.js on /aml.html (light+sepia) must set data-reader-surface="sepia" and #themeMeta="#F6EFE0" (got surface=${amlLightSepia.readerSurface}, meta=${amlLightSepia.themeMeta})`
  );

  const amlDarkSepia = runThemeBoot({ pathname: "/aml", theme: "dark", sepia: true });
  assert(
    amlDarkSepia.readerSurface === "sepia" && amlDarkSepia.themeMeta === "#211B14",
    `theme-boot.js on /aml (dark+sepia) must set data-reader-surface="sepia" and #themeMeta="#211B14" (got surface=${amlDarkSepia.readerSurface}, meta=${amlDarkSepia.themeMeta})`
  );

  const amlLightStd = runThemeBoot({ pathname: "/aml", theme: "light", sepia: false });
  assert(
    amlLightStd.readerSurface === null && amlLightStd.themeMeta === "#F5FBF8",
    `theme-boot.js on /aml (light, sepia off) must omit data-reader-surface and set #themeMeta="#F5FBF8" (got surface=${amlLightStd.readerSurface}, meta=${amlLightStd.themeMeta})`
  );

  for (const nonReaderPath of ["/", "/index.html", "/settings", "/calendar", "/library", "/tracker"]) {
    const res = runThemeBoot({ pathname: nonReaderPath, theme: "light", sepia: true });
    assert(
      res.readerSurface === null && res.themeMeta === "#F5FBF8",
      `theme-boot.js on non-reader route ${nonReaderPath} must not apply sepia surface or sepia #themeMeta (got surface=${res.readerSurface}, meta=${res.themeMeta})`
    );
  }

  // 4. core-app.js applyTheme & collections-prefs.js syncTypographyControlsUI keep #themeMeta & root synced
  assert(
    coreJs.includes('document.documentElement.getAttribute("data-reader-surface") === "sepia"') &&
    coreJs.includes('"#211B14"') && coreJs.includes('"#F6EFE0"'),
    "assets/js/core-app.js applyTheme() must preserve sepia #themeMeta colors (#F6EFE0 / #211B14) when data-reader-surface=\"sepia\" is active"
  );
  assert(
    prefsJs.includes('document.documentElement.setAttribute("data-reader-surface", "sepia")') &&
    prefsJs.includes('document.documentElement.removeAttribute("data-reader-surface")') &&
    prefsJs.includes('"#211B14"') && prefsJs.includes('"#F6EFE0"'),
    "assets/js/collections-prefs.js syncTypographyControlsUI() must keep documentElement[data-reader-surface] and #themeMeta synchronized"
  );

  return {
    name: "aml-layout-sepia",
    ok: errors.length === 0,
    errors,
    summary: "Standalone aml.html desktop 0px rail padding reset, synchronous root sepia boot hydration, and #themeMeta sync verified"
  };
}

await runCli(import.meta.url, validateAmlLayoutSepia);
