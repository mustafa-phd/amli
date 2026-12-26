(() => {
  const r = typeof document !== "undefined" && document.documentElement;
  if (!r) return;
  let ls = null, mode = "light", fs = 17, lh = 2.15, sepia = false, pathname = "", contrast = null;
  try { pathname = typeof location !== "undefined" && location.pathname || ""; } catch {}
  const isAml = /\/aml(?:\.html|\/)?$/.test(pathname);
  const get = k => ls?.getItem(k);
  try {
    ls = localStorage;
    if (get("mafatih_theme") === "dark") mode = "dark";
    contrast = get("mafatih_contrast");
  } catch {}
  if (contrast === "high" || contrast === "normal") r.setAttribute("data-contrast", contrast);
  else if (typeof window !== "undefined" && window.matchMedia?.("(prefers-contrast: more)")?.matches) r.setAttribute("data-contrast", "high");
  else r.removeAttribute("data-contrast");
  r.setAttribute("data-theme", mode);
  const clamp = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(14, Math.min(30, Math.round(n))) : 17; };
  try {
    const rawPrefs = get("mafatih_reader_prefs");
    const p = rawPrefs ? JSON.parse(rawPrefs) : null;
    if (p && typeof p === "object") {
      if (p.fontSize != null) fs = clamp(p.fontSize);
      const n = Number(p.lineHeight);
      if (p.lineHeight != null && Number.isFinite(n)) lh = [1.8, 2.15, 2.5].reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a);
      if (p.sepia === true) sepia = true;
    } else if (ls) {
      const lf = get("mafatih_reader_font_size");
      if (lf !== null && lf !== "") fs = clamp(lf);
    }
  } catch {}
  const useSepia = isAml && sepia;
  if (useSepia) r.setAttribute("data-reader-surface", "sepia");
  else r.removeAttribute("data-reader-surface");
  const m = document.getElementById("themeMeta");
  if (m) m.content = mode === "dark" ? (useSepia ? "#211B14" : "#0F1512") : (useSepia ? "#F6EFE0" : "#F5FBF8");
  const s = r.style;
  const appPx = Math.max(12, Math.min(16, Math.round((13 + (fs - 17) * 0.25) * 10) / 10));
  s.setProperty("--reader-font-size", `${fs}px`);
  s.setProperty("--ui-font-scale", String(Math.round((appPx / 13) * 10000) / 10000));
  s.setProperty("--reader-line-height", String(lh));
  r.setAttribute("data-booting", "");
  if (typeof setTimeout === "function") setTimeout(() => r.removeAttribute("data-booting"), 400);
})();
