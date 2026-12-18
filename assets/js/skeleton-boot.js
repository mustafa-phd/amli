/* skeleton-boot.js v2
 * 1) [data-sk]        text placeholder (shimmer) that disappears the instant real text is written.
 *    [data-sk-cache]  also restores the last known value from localStorage before first paint (no flash, no shift).
 * 2) list hosts       get a shimmer block until their first child is rendered.
 * Safety net: every skeleton is released after 4s, so nothing can shimmer forever. */
(() => {
  const KEY = "amli_sk_v2", TIMEOUT = 4000;
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch {} };
  const hasText = el => /[^\s\u00a0\u200b]/.test(el.textContent || "");
  const release = el => { el.removeAttribute("data-sk"); el.removeAttribute("aria-hidden"); };

  for (const el of document.querySelectorAll("[data-sk]")) {
    const id = el.id, keep = el.hasAttribute("data-sk-cache") && id;
    if (keep && typeof cache[id] === "string" && cache[id]) { el.textContent = cache[id]; release(el); }
    new MutationObserver(() => {
      if (!hasText(el)) return;
      if (el.hasAttribute("data-sk")) release(el);
      if (keep) { const v = el.textContent.trim(); if (cache[id] !== v) { cache[id] = v; save(); } }
    }).observe(el, { childList: true, characterData: true, subtree: true });
    if (el.hasAttribute("data-sk")) setTimeout(() => release(el), TIMEOUT);
  }

  for (const id of ["globalSearchGrid", "libraryCollectionGrid", "trackerSummaryGrid", "trackerHistoryGrid", "trackerObligatoryGrid", "readerCollectionList"]) {
    const el = document.getElementById(id);
    if (!el || el.childElementCount) continue;
    el.classList.add("sk-host"); el.setAttribute("aria-busy", "true");
    let t = 0;
    const mo = new MutationObserver(() => { if (el.childElementCount) done(); });
    const done = () => { el.classList.remove("sk-host"); el.removeAttribute("aria-busy"); mo.disconnect(); clearTimeout(t); };
    mo.observe(el, { childList: true });
    t = setTimeout(done, TIMEOUT);
  }
})();
