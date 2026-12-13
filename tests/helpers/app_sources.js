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
  return fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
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
