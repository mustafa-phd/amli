(() => {
  const r = typeof document !== "undefined" && document.documentElement;
  if (!r) return;
  const hasWin = typeof window !== "undefined";
  const hasLoc = typeof location !== "undefined";
  const isObj = v => Boolean(v && typeof v === "object");
  let ls = null, mode = "light", fs = 17, lh = 2.15, sepia = false, pathname = "", contrast = null;
  try { pathname = hasLoc && location.pathname || ""; } catch {}
  const route = (pathname.match(/\/(aml|index|calendar|library|tracker|settings)(?:\.html|\/)?$/) || [])[1] || (!pathname || pathname === "/" ? "index" : "");
  const get = k => ls?.getItem(k);
  const parseJson = k => { try { const v = get(k); return v ? JSON.parse(v) : null; } catch { return null; } };
  try {
    ls = localStorage;
    if (get("mafatih_theme") === "dark") mode = "dark";
    contrast = get("mafatih_contrast");
  } catch {}
  if (contrast === "high" || contrast === "normal") r.setAttribute("data-contrast", contrast);
  else if (hasWin && window.matchMedia?.("(prefers-contrast: more)")?.matches) r.setAttribute("data-contrast", "high");
  else r.removeAttribute("data-contrast");
  r.setAttribute("data-theme", mode);
  const clamp = v => { const n = Number(v); return Number.isFinite(n) ? Math.max(14, Math.min(30, Math.round(n))) : 17; };
  try {
    const p = parseJson("mafatih_reader_prefs");
    if (isObj(p)) {
      if (p.fontSize != null) fs = clamp(p.fontSize);
      const n = Number(p.lineHeight);
      if (p.lineHeight != null && Number.isFinite(n)) lh = [1.8, 2.15, 2.5].reduce((a, b) => Math.abs(b - n) < Math.abs(a - n) ? b : a);
      sepia = p.sepia === true;
    } else if (ls) {
      const lf = get("mafatih_reader_font_size");
      if (lf !== null && lf !== "") fs = clamp(lf);
    }
  } catch {}
  const useSepia = route === "aml" && sepia;
  useSepia ? r.setAttribute("data-reader-surface", "sepia") : r.removeAttribute("data-reader-surface");
  const m = document.getElementById("themeMeta");
  if (m) m.content = mode === "dark" ? (useSepia ? "#211B14" : "#0F1512") : (useSepia ? "#F6EFE0" : "#F5FBF8");
  const s = r.style;
  const appPx = Math.max(12, Math.min(16, Math.round((13 + (fs - 17) * 0.25) * 10) / 10));
  for (const [k, v] of [["--reader-font-size", `${fs}px`], ["--ui-font-scale", String(Math.round((appPx / 13) * 10000) / 10000)], ["--reader-line-height", String(lh)]]) s.setProperty(k, v);
  r.setAttribute("data-booting", "");
  const hasTimeout = typeof setTimeout === "function";
  if (hasTimeout) setTimeout(() => r.removeAttribute("data-booting"), 400);
  const hasFetch = typeof fetch === "function";
  const mkCtrl = () => (typeof AbortController === "function" ? new AbortController() : null);
  try {
    if (route === "aml" && hasFetch && typeof URLSearchParams === "function") {
      const sp = new URLSearchParams(hasLoc ? location.search : "");
      const raw = (sp.get("id") || sp.get("deed") || "").trim();
      const id = /^\d+$/.test(raw) ? Number(raw) : 0;
      if (id > 0) {
        const bucket = Math.floor(id / 5), ctrl = mkCtrl();
        const promise = fetch(`./data/details/chunk_${bucket}.json`, ctrl ? { signal: ctrl.signal } : undefined)
          .then(res => (res?.ok ? res.json() : null))
          .catch(() => null);
        if (hasWin) window.__amlChunkPrefetch = { bucket, promise, controller: ctrl };
      }
    } else if (/^(index|tracker|settings)$/.test(route)
      && hasFetch
      && (typeof navigator === "undefined" || navigator.onLine !== false)
      && hasLoc && /^https?:$/.test(location.protocol || "")) {
      let hasSavedLoc = false, locSettings = null;
      const toNum = v => (v != null && v !== "" ? Number(v) : NaN);
      for (const k of ["location_settings", "location", "coords"]) {
        const p = parseJson("mafatih_" + k);
        if (k === "location_settings") locSettings = p;
        if (!isObj(p) || p.source === "default" || p.source === "unset") continue;
        const la = toNum(p.lat ?? p.latitude), ln = toNum(p.lng ?? p.longitude);
        if (la >= -90 && la <= 90 && ln >= -180 && ln <= 180) { hasSavedLoc = true; break; }
      }
      if (!hasSavedLoc && locSettings?.onlineGeocodingEnabled !== false) {
        if (document.head) {
          const lk = document.createElement("link");
          lk.rel = "modulepreload";
          lk.href = "./assets/js/location-ip.min.js";
          document.head.appendChild(lk);
        }
        const ctrl = mkCtrl();
        const tid = ctrl && hasTimeout ? setTimeout(() => ctrl.abort(), 6000) : null;
        const promise = fetch("https://get.geojs.io/v1/ip/geo.json", {
          mode: "cors",
          credentials: "omit",
          headers: { Accept: "application/json" },
          ...(ctrl ? { signal: ctrl.signal } : {})
        }).finally(() => {
          if (tid != null && typeof clearTimeout === "function") clearTimeout(tid);
        });
        promise.catch(() => {});
        if (hasWin) window.__ipGeoPrefetch = { promise, controller: ctrl };
      }
    }
  } catch {}
})();
