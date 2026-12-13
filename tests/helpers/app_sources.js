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
  return fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
}

export function readSwJs() {
  return fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
}

export function readAstroEngineJs() {
  return fs.readFileSync(path.join(ROOT, "src", "astro-engine.js"), "utf8");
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
