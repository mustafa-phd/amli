import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "..", "..");

export function readIndexHtml() {
  return fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
}

export function readStylesCss() {
  return fs.readFileSync(path.join(ROOT, "styles.css"), "utf8");
}

export function readAppJs() {
  return [
    "js/state.js",
    "js/main.js",
    "js/location-hub.js",
    "js/reader.js",
    "js/qibla.js",
    "js/tracker-tasbih.js",
    "js/other-deeds.js",
  ]
    .map(rel => fs.readFileSync(path.join(ROOT, rel), "utf8"))
    .join("\n\n");
}

export function readSwJs() {
  return fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
}

export function readAdhanJs() {
  return fs.readFileSync(path.join(ROOT, "adhan.umd.min.js"), "utf8");
}

export function loadAppSources() {
  const html = readIndexHtml();
  const css = readStylesCss();
  const js = readAppJs();
  return {
    html,
    css,
    js,
    combined: `${html}\n${css}\n${js}`,
  };
}
