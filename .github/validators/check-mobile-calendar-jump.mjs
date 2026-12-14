import { existsSync } from "node:fs";
import vm from "node:vm";
import { isDirectExecution, readText, repoPath } from "./lib/load-data.mjs";

function createMockElement(id) {
  const attrs = new Map();
  return {
    id,
    scrollCalls: [],
    focusCalls: [],
    scrollIntoView(opts) { this.scrollCalls.push(opts); },
    focus(opts) { this.focusCalls.push(opts); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    hasAttribute(k) { return attrs.has(k); }
  };
}

function loadJumpHelpers(calendarJsSource, { queryMap, reducedMotion, announcements }) {
  const startIdx = calendarJsSource.indexOf("function prefersReducedMotion()");
  const endIdx = calendarJsSource.indexOf("function renderCalendarPage()");
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error("Could not locate mobile calendar jump helpers in assets/js/pages/calendar.js");
  }
  const snippet = calendarJsSource.slice(startIdx, endIdx);
  const sandbox = {
    $: sel => queryMap.get(sel) || null,
    announceStatus: msg => announcements.push(msg),
    window: {
      matchMedia: () => ({ matches: Boolean(reducedMotion) })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(
    `${snippet}\nthis.__exports = { jumpToHijriCalendar, jumpBackToSearch };`,
    sandbox,
    { filename: "assets/js/pages/calendar.js#jump-helpers" }
  );
  return sandbox.__exports;
}

export async function validateMobileCalendarJump() {
  const errors = [];
  const assert = (cond, msg) => { if (!cond) errors.push(msg); };

  const calendarHtml = readText("calendar.html");
  const calendarCss = readText("assets/css/calendar.css");
  const calendarJs = readText("assets/js/pages/calendar.js");

  // 1. Strict user preferences on calendar.html
  assert(!existsSync(repoPath("search.html")), "Must NOT split out a separate search.html page");
  assert(
    calendarHtml.includes("<title>مفاتيح الجنان — بحث</title>"),
    "calendar.html must keep title 'مفاتيح الجنان — بحث'"
  );
  assert(
    /id="nav-calendar"[^>]*href="calendar\.html"[\s\S]*?<span class="bottom-nav-label">بحث<\/span>/.test(calendarHtml),
    "#nav-calendar must keep href='calendar.html' and label 'بحث'"
  );

  // Categories (#searchCatsSection) must remain before Calendar (#tab-calendar) in DOM order
  const catsIdx = calendarHtml.indexOf('id="searchCatsSection"');
  const calIdx = calendarHtml.indexOf('id="tab-calendar"');
  assert(catsIdx !== -1, "calendar.html must keep #searchCatsSection (تصنيفات)");
  assert(calIdx !== -1, "calendar.html must keep #tab-calendar (التقويم الهجري)");
  assert(catsIdx < calIdx, "Categories (#searchCatsSection) must stay before Calendar (#tab-calendar)");
  assert(calendarHtml.includes('<h2 class="sidebar-cats-title">تصنيفات</h2>'), "Categories heading 'تصنيفات' must remain intact");

  // No top filter chip bar & no header search button; keep "جميع الأعمال" + filter button (#openCatsBtn)
  const headerMatch = calendarHtml.match(/<header[^>]*id="appBar"[\s\S]*?<\/header>/);
  const headerHtml = headerMatch ? headerMatch[0] : "";
  assert(!/ic-search|globalSearchBtn|headerSearch/i.test(headerHtml), "Top header must NOT add a Search button");
  assert(
    !/class="[^"]*chip-bar[^"]*"|id="searchChipBar"|id="topFilterChips"/i.test(calendarHtml),
    "calendar.html must NOT add a top multi-chip filter bar"
  );
  assert(calendarHtml.includes('id="openCatsBtn"'), "calendar.html must keep filter trigger button (#openCatsBtn)");
  assert(calendarHtml.includes('id="searchAllActsLabel">جميع الأعمال</span>'), "calendar.html must keep 'جميع الأعمال' section heading");

  // 2. Mobile-only jump button & back-to-search link markup
  assert(
    /<a[^>]*id="calendarJumpBtn"[^>]*href="#tab-calendar"[\s\S]*?التقويم الهجري[\s\S]*?<\/a>/.test(calendarHtml),
    "calendar.html must include #calendarJumpBtn anchor linking to #tab-calendar labeled 'التقويم الهجري'"
  );
  assert(
    /<a[^>]*id="calendarBackToSearchBtn"[^>]*href="#tab-search"[\s\S]*?العودة للبحث[\s\S]*?<\/a>/.test(calendarHtml),
    "calendar.html must include #calendarBackToSearchBtn anchor linking to #tab-search labeled 'العودة للبحث'"
  );
  assert(
    /<h3[^>]*id="calMonthTitle"[^>]*tabindex="-1"/.test(calendarHtml),
    "#calMonthTitle must have tabindex='-1' for accessible programmatic focus"
  );

  // 3. CSS checks: 44px touch targets, scroll-margin-top, and hidden on desktop >= 1024px
  assert(
    /\.cal-jump-btn\{[^}]*min-height:44px/.test(calendarCss),
    ".cal-jump-btn must enforce 44px minimum touch target"
  );
  assert(
    /\.cal-back-search-btn\{[^}]*min-height:44px/.test(calendarCss),
    ".cal-back-search-btn must enforce 44px minimum touch target"
  );
  assert(
    /\.cal-secondary-widget\{[^}]*scroll-margin-top:/.test(calendarCss),
    ".cal-secondary-widget (#tab-calendar) must set scroll-margin-top to clear sticky header"
  );
  const desktopMediaIdx = calendarCss.indexOf("@media (min-width:1024px)");
  assert(desktopMediaIdx !== -1, "assets/css/calendar.css must have @media (min-width:1024px) block");
  const desktopCss = desktopMediaIdx !== -1 ? calendarCss.slice(desktopMediaIdx) : "";
  assert(
    /\.cal-jump-btn[^{]*\{[^}]*display:none/.test(desktopCss),
    ".cal-jump-btn must be hidden on desktop (>= 1024px)"
  );
  assert(
    /\.cal-back-search-btn[^{]*\{[^}]*display:none/.test(desktopCss),
    ".cal-back-search-btn must be hidden on desktop (>= 1024px)"
  );

  // 4. JS wiring & runtime behavior checks (smooth vs reduced-motion + focus transfer)
  assert(calendarJs.includes('$("#calendarJumpBtn")'), "assets/js/pages/calendar.js must wire #calendarJumpBtn");
  assert(calendarJs.includes('$("#calendarBackToSearchBtn")'), "assets/js/pages/calendar.js must wire #calendarBackToSearchBtn");
  assert(calendarJs.includes("prefers-reduced-motion: reduce"), "assets/js/pages/calendar.js must respect prefers-reduced-motion: reduce");

  const tabCalendar = createMockElement("tab-calendar");
  const calMonthTitle = createMockElement("calMonthTitle");
  const tabSearch = createMockElement("tab-search");
  const globalSearchInput = createMockElement("globalSearchInput");
  const jumpBtnListeners = new Map();
  const backBtnListeners = new Map();
  const calendarJumpBtn = { addEventListener(ev, fn) { jumpBtnListeners.set(ev, fn); } };
  const calendarBackToSearchBtn = { addEventListener(ev, fn) { backBtnListeners.set(ev, fn); } };
  const queryMap = new Map([
    ["#tab-calendar", tabCalendar],
    ["#calMonthTitle", calMonthTitle],
    ["#tab-search", tabSearch],
    ["#globalSearchInput", globalSearchInput],
    ["#calendarJumpBtn", calendarJumpBtn],
    ["#calendarBackToSearchBtn", calendarBackToSearchBtn]
  ]);
  const announcements = [];

  // Normal motion -> smooth scroll + focus on #calMonthTitle
  loadJumpHelpers(calendarJs, { queryMap, reducedMotion: false, announcements });
  assert(typeof jumpBtnListeners.get("click") === "function", "#calendarJumpBtn click listener must be registered");
  assert(typeof backBtnListeners.get("click") === "function", "#calendarBackToSearchBtn click listener must be registered");

  let prevented = false;
  const jumped = jumpBtnListeners.get("click")({ preventDefault() { prevented = true; } });
  assert(jumped === true, "jumpToHijriCalendar() must return true when #tab-calendar exists");
  assert(prevented === true, "jumpToHijriCalendar() must call event.preventDefault()");
  assert(
    tabCalendar.scrollCalls.length === 1 && tabCalendar.scrollCalls[0]?.behavior === "smooth" && tabCalendar.scrollCalls[0]?.block === "start",
    "jumpToHijriCalendar() must smooth-scroll #tab-calendar when reduced motion is off"
  );
  assert(
    calMonthTitle.focusCalls.length === 1 && calMonthTitle.focusCalls[0]?.preventScroll === true,
    "jumpToHijriCalendar() must move focus to #calMonthTitle with preventScroll: true"
  );
  assert(announcements.includes("تم الانتقال إلى التقويم الهجري"), "jumpToHijriCalendar() must announce status");

  // Reduced motion -> auto scroll + focus on #globalSearchInput for back-to-search
  const reducedHelpers = loadJumpHelpers(calendarJs, { queryMap, reducedMotion: true, announcements });
  reducedHelpers.jumpToHijriCalendar();
  assert(
    tabCalendar.scrollCalls.length === 2 && tabCalendar.scrollCalls[1]?.behavior === "auto",
    "jumpToHijriCalendar() must use behavior: 'auto' when prefers-reduced-motion: reduce is active"
  );
  const backed = reducedHelpers.jumpBackToSearch();
  assert(backed === true, "jumpBackToSearch() must return true when #tab-search exists");
  assert(
    tabSearch.scrollCalls.length === 1 && tabSearch.scrollCalls[0]?.behavior === "auto",
    "jumpBackToSearch() must respect prefers-reduced-motion: reduce"
  );
  assert(
    globalSearchInput.focusCalls.length === 1 && globalSearchInput.focusCalls[0]?.preventScroll === true,
    "jumpBackToSearch() must move focus to #globalSearchInput with preventScroll: true"
  );
  assert(announcements.includes("تمت العودة إلى البحث"), "jumpBackToSearch() must announce status");

  // 5. Cache bust consistency (v136+)
  const swSrc = readText("sw.js");
  const swMatch = swSrc.match(/CACHE_NAME\s*=\s*['"]mafatih-m3-v(\d+)['"]/);
  const cacheVer = swMatch ? Number(swMatch[1]) : 0;
  assert(cacheVer >= 136, `sw.js CACHE_NAME must be mafatih-m3-v136 or newer (got ${cacheVer})`);
  const prevVer = cacheVer - 1;
  assert(!swSrc.includes(`?v=${prevVer}`), `sw.js must not contain stale ?v=${prevVer}`);
  for (const htmlFile of ["index.html", "calendar.html", "library.html", "tracker.html", "settings.html"]) {
    const htmlSrc = readText(htmlFile);
    assert(htmlSrc.includes(`?v=${cacheVer}`), `${htmlFile} must reference ?v=${cacheVer}`);
    assert(!htmlSrc.includes(`?v=${prevVer}`), `${htmlFile} must not contain stale ?v=${prevVer}`);
  }

  return {
    ok: errors.length === 0,
    name: "mobile-calendar-jump",
    summary: "calendar.html preserves 'بحث' nav, Categories-before-Calendar order, no chip bar; mobile-only #calendarJumpBtn & #calendarBackToSearchBtn wired with reduced-motion, focus management, desktop hiding, and v136 cache bust verified",
    errors
  };
}

if (isDirectExecution(import.meta.url)) {
  const res = await validateMobileCalendarJump();
  if (res.ok) {
    console.log(`[PASS] ${res.name}: ${res.summary}`);
  } else {
    console.error(`[FAIL] ${res.name}:\n - ${res.errors.join("\n - ")}`);
    process.exit(1);
  }
}
