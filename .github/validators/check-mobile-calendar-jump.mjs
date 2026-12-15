import { existsSync } from "node:fs";
import vm from "node:vm";
import { isDirectExecution, readText, repoPath } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";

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

  const { byId, bySelector: queryMap } = createMockDocument({
    elements: [
      ["tab-calendar", "section"],
      ["calMonthTitle", "h3"],
      ["tab-search", "section"],
      ["globalSearchInput", "input"],
      ["calendarJumpBtn", "a"],
      ["calendarBackToSearchBtn", "a"]
    ]
  });
  const tabCalendar = byId.get("tab-calendar");
  const calMonthTitle = byId.get("calMonthTitle");
  const tabSearch = byId.get("tab-search");
  const globalSearchInput = byId.get("globalSearchInput");
  const calendarJumpBtn = byId.get("calendarJumpBtn");
  const calendarBackToSearchBtn = byId.get("calendarBackToSearchBtn");
  const announcements = [];

  // Normal motion -> smooth scroll + focus on #calMonthTitle
  loadJumpHelpers(calendarJs, { queryMap, reducedMotion: false, announcements });
  const jumpClickFn = calendarJumpBtn.listeners.get("click")?.[0];
  const backClickFn = calendarBackToSearchBtn.listeners.get("click")?.[0];
  assert(typeof jumpClickFn === "function", "#calendarJumpBtn click listener must be registered");
  assert(typeof backClickFn === "function", "#calendarBackToSearchBtn click listener must be registered");

  let prevented = false;
  const jumped = jumpClickFn({ preventDefault() { prevented = true; } });
  assert(jumped === true, "jumpToHijriCalendar() must return true when #tab-calendar exists");
  assert(prevented === true, "jumpToHijriCalendar() must call event.preventDefault()");
  assert(
    tabCalendar.scrollIntoViewArgs.length === 1 && tabCalendar.scrollIntoViewArgs[0]?.behavior === "smooth" && tabCalendar.scrollIntoViewArgs[0]?.block === "start",
    "jumpToHijriCalendar() must smooth-scroll #tab-calendar when reduced motion is off"
  );
  assert(
    calMonthTitle.focusArgs.length === 1 && calMonthTitle.focusArgs[0]?.preventScroll === true,
    "jumpToHijriCalendar() must move focus to #calMonthTitle with preventScroll: true"
  );
  assert(announcements.includes("تم الانتقال إلى التقويم الهجري"), "jumpToHijriCalendar() must announce status");

  // Reduced motion -> auto scroll + focus on #globalSearchInput for back-to-search
  const reducedHelpers = loadJumpHelpers(calendarJs, { queryMap, reducedMotion: true, announcements });
  reducedHelpers.jumpToHijriCalendar();
  assert(
    tabCalendar.scrollIntoViewArgs.length === 2 && tabCalendar.scrollIntoViewArgs[1]?.behavior === "auto",
    "jumpToHijriCalendar() must use behavior: 'auto' when prefers-reduced-motion: reduce is active"
  );
  const backed = reducedHelpers.jumpBackToSearch();
  assert(backed === true, "jumpBackToSearch() must return true when #tab-search exists");
  assert(
    tabSearch.scrollIntoViewArgs.length === 1 && tabSearch.scrollIntoViewArgs[0]?.behavior === "auto",
    "jumpBackToSearch() must respect prefers-reduced-motion: reduce"
  );
  assert(
    globalSearchInput.focusArgs.length === 1 && globalSearchInput.focusArgs[0]?.preventScroll === true,
    "jumpBackToSearch() must move focus to #globalSearchInput with preventScroll: true"
  );
  assert(announcements.includes("تمت العودة إلى البحث"), "jumpBackToSearch() must announce status");

  // 4. WCAG 1.4.4 Resize Text (200%) CSS regression assertions for 7-column Hijri calendar grid
  assert(
    /\.cal-grid\{[^}]*grid-template-columns:repeat\(7,minmax\(0,1fr\)\)/.test(calendarCss),
    "assets/css/calendar.css .cal-grid must use grid-template-columns:repeat(7,minmax(0,1fr)) to prevent 200% text overflow"
  );
  assert(
    /\.cal-dow\{[^}]*min-width:0[^}]*overflow-wrap:anywhere/.test(calendarCss),
    "assets/css/calendar.css .cal-dow must set min-width:0 and overflow-wrap:anywhere"
  );
  assert(
    /\.cal-head-center\{[^}]*min-width:0/.test(calendarCss),
    "assets/css/calendar.css .cal-head-center must set min-width:0 so month titles wrap cleanly"
  );
  const gNumRule = calendarCss.match(/\.cal-cell \.g-num\{([^}]*)\}/)?.[1] || "";
  assert(
    gNumRule.includes("overflow-wrap:anywhere") &&
    !gNumRule.includes("white-space:nowrap") &&
    !gNumRule.includes("text-overflow:ellipsis"),
    "assets/css/calendar.css .cal-cell .g-num must wrap via overflow-wrap:anywhere without white-space:nowrap or text-overflow:ellipsis"
  );
  assert(
    /\.cal-prog\{[^}]*max-width:100%[^}]*overflow-wrap:anywhere/.test(calendarCss),
    "assets/css/calendar.css .cal-prog must set max-width:100% and overflow-wrap:anywhere"
  );
  const baseCalCellMinH = Number(calendarCss.match(/\.cal-cell\{[^}]*min-height:(\d+)px/)?.[1] || 0);
  const mobileCalCellMinH = Number(calendarCss.match(/@media\s*\(max-width:640px\)\{\.cal-cell\{min-height:(\d+)px\}\}/)?.[1] || 0);
  assert(
    baseCalCellMinH >= 44 && mobileCalCellMinH >= 44,
    `assets/css/calendar.css .cal-cell must preserve >=44px touch target height (got base=${baseCalCellMinH}px, mobile=${mobileCalCellMinH}px)`
  );

  return {
    ok: errors.length === 0,
    name: "mobile-calendar-jump",
    summary: "calendar.html preserves 'بحث' nav, Categories-before-Calendar order, no chip bar; mobile-only #calendarJumpBtn & #calendarBackToSearchBtn wired with reduced-motion, focus management, and desktop hiding verified",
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
