import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..", "..");

export const STATIC_HTML_PAGES = [
  "index.html",
  "calendar.html",
  "other.html",
  "library.html",
  "tracker.html",
  "settings.html",
];

export const JS_MODULE_FILES = [
  "js/state.js",
  "js/main.js",
  "js/location-hub.js",
  "js/other-deeds.js",
  "js/qibla.js",
  "js/reader.js",
  "js/tracker-tasbih.js",
  "js/backup.js",
];

export function readHtmlPage(filename) {
  return fs.readFileSync(path.join(ROOT, filename), "utf8");
}

export function readAllHtmlPages() {
  const pages = {};
  for (const file of STATIC_HTML_PAGES) {
    pages[file] = readHtmlPage(file);
  }
  return pages;
}

export function readIndexHtml() {
  return readHtmlPage("index.html");
}

export function readStylesCss() {
  return fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
}

export function readAppJs() {
  const chunks = [];
  const chunkRe = /\/\/ @stitch-chunk:(\d+)\n([\s\S]*?)\n\/\/ @stitch-chunk-end/g;
  for (const rel of JS_MODULE_FILES) {
    const raw = fs.readFileSync(path.join(ROOT, rel), "utf8");
    let m;
    while ((m = chunkRe.exec(raw)) !== null) {
      chunks.push({ idx: Number(m[1]), code: m[2] });
    }
  }
  chunks.sort((a, b) => a.idx - b.idx);
  const combined = chunks.map(c => c.code).join("\n");
  return `const sharedRefs = { activeCalcHubGuard: null, modalRequestToken: 0, modalAbortController: null };\n${combined}`;
}

export function readAssetsManifest() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "assets", "manifest.json"), "utf8"));
}

export function readSwJs() {
  return fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
}

export function readAstroEngineJs() {
  return fs.readFileSync(path.join(ROOT, "src", "astro-engine.js"), "utf8");
}

export function loadAppSources() {
  const indexHtml = readIndexHtml();
  const pages = readAllHtmlPages();
  const html = STATIC_HTML_PAGES.map((file) => pages[file]).join("\n");
  const css = readStylesCss();
  const js = readAppJs();
  return {
    html,
    indexHtml,
    pages,
    css,
    js,
    combined: `${html}\n${css}\n${js}`,
  };
}
