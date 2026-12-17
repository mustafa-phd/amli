import { existsSync } from "node:fs";
import vm from "node:vm";
import { runCli, readText, repoPath, createAssert } from "./lib/load-data.mjs";
import { createMockDocument } from "./lib/mock-dom.mjs";

function loadAccordionHelpers(calendarJsSource, { queryMap, initialDesktop }) {
  const startIdx = calendarJsSource.indexOf("/* Search Accordions");
  const endIdx = calendarJsSource.indexOf("/* Search Act Types");
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error("Could not locate Search Accordions helpers in assets/js/pages/calendar.js");
  }
  const snippet = calendarJsSource.slice(startIdx, endIdx);
  const mqListeners = [];
  let matchesDesktop = Boolean(initialDesktop);
  const mockWindow = {
    innerWidth: matchesDesktop ? 1280 : 390,
    matchMedia(query) {
      return {
        media: query,
        get matches() {
          return matchesDesktop;
        },
        addEventListener(ev, fn) {
          if (ev === "change") mqListeners.push(fn);
        }
      };
    }
  };
  const sandbox = {
    window: mockWindow,
    $: sel => queryMap.get(sel) || null
  };
  vm.createContext(sandbox);
  vm.runInContext(
    `${snippet}\nthis.__exports = { initSearchAccordions, applySearchAccordionState, syncSearchAccordionsToViewport, searchAccordionState };`,
    sandbox,
    { filename: "assets/js/pages/calendar.js#search-accordions" }
  );
  return {
    ...sandbox.__exports,
    fireViewportChange(nextDesktop) {
      matchesDesktop = Boolean(nextDesktop);
      mockWindow.innerWidth = matchesDesktop ? 1280 : 390;
      for (const fn of mqListeners) fn({ matches: matchesDesktop });
    },
    listenerCount: () => mqListeners.length
  };
}

export async function validateMobileCalendarJump() {
  const { errors, assert } = createAssert();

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
    /id="nav-calendar"[^>]*href="\/calendar"[\s\S]*?<span class="bottom-nav-label">بحث<\/span>/.test(calendarHtml),
    "#nav-calendar must keep href='/calendar' and label 'بحث'"
  );

  const headerMatch = calendarHtml.match(/<header[^>]*id="appBar"[\s\S]*?<\/header>/);
  const headerHtml = headerMatch ? headerMatch[0] : "";
  assert(!/ic-search|globalSearchBtn|headerSearch/i.test(headerHtml), "Top header must NOT add a Search button");
  assert(
    !/class="[^"]*chip-bar[^"]*"|id="searchChipBar"|id="topFilterChips"/i.test(calendarHtml),
    "calendar.html must NOT add a top multi-chip filter bar"
  );
  assert(calendarHtml.includes('id="searchAllActsLabel">جميع الأعمال</span>'), "calendar.html must keep 'جميع الأعمال' section heading");

  // 2. Complete absence of removed controls & sections
  const removedIds = [
    "openCatsBtn",
    "catModalRoot",
    "catModalDialog",
    "filterTypeList",
    "mobileCatList",
    "filterResetBtn",
    "filterApplyBtn",
    "bodySearchToggle",
    "bodySearchStatus",
    "hijriConverterCard",
    "upcomingOccasionsCard",
    "upcomingOccExportIcsBtn",
    "tab-calendar",
    "calGrid",
    "dayOccList",
    "calendarJumpBtn",
    "calendarBackToSearchBtn"
  ];
  for (const id of removedIds) {
    assert(!calendarHtml.includes(`id="${id}"`), `calendar.html must NOT include removed #${id}`);
  }
  assert(!calendarHtml.includes("البحث في النصوص المحفوظة"), "calendar.html must NOT render 'البحث في النصوص المحفوظة'");
  assert(!calendarHtml.includes("محوّل التاريخ الهجري والميلادي"), "calendar.html must NOT render Hijri-Gregorian converter");
  assert(!calendarHtml.includes("المناسبات القادمة"), "calendar.html must NOT render 'المناسبات القادمة'");
  assert(!calendarJs.includes("renderCalendar(") && !calendarJs.includes("openCatModal(") && !calendarJs.includes("toggleBodyTextSearch("), "calendar.js must remove dead calendar, filter modal, and body-search toggle handlers");

  // 3. Exact DOM order: Search input + تصنيفات dropdown -> الأعمال accordion (nested inside #searchInputSection) -> results (جميع الأعمال)
  assert(!calendarHtml.includes("search-page-title"), "calendar.html must remove the 'بحث' heading/icon above #globalSearchInput");
  const searchCardStartIdx = calendarHtml.indexOf('id="searchInputSection"');
  const searchInputIdx = calendarHtml.indexOf('id="globalSearchInput"');
  const catsIdx = calendarHtml.indexOf('id="searchCatsSection"');
  const actsIdx = calendarHtml.indexOf('id="searchActsSection"');
  const resultsIdx = calendarHtml.indexOf('id="globalSearchGrid"');
  const sidebarCloseIdx = calendarHtml.indexOf("</aside>");
  assert(searchCardStartIdx !== -1 && searchInputIdx !== -1, "calendar.html must include #searchInputSection and #globalSearchInput");
  assert(catsIdx !== -1, "calendar.html must include #searchCatsSection (تصنيفات dropdown)");
  assert(actsIdx !== -1, "calendar.html must include #searchActsSection (الأعمال)");
  assert(resultsIdx !== -1, "calendar.html must include #globalSearchGrid");
  assert(
    searchCardStartIdx < searchInputIdx && searchInputIdx < catsIdx && catsIdx < actsIdx && actsIdx < sidebarCloseIdx && sidebarCloseIdx < resultsIdx,
    "calendar.html DOM order must be: Search card (#globalSearchInput + تصنيفات dropdown -> الأعمال) -> results"
  );
  const searchCardSlice = calendarHtml.slice(searchCardStartIdx, sidebarCloseIdx);
  const catsInSlice = searchCardSlice.indexOf('id="searchCatsSection"');
  const actsInSlice = searchCardSlice.indexOf('id="searchActsSection"');
  const closeBeforeActs = searchCardSlice.slice(0, actsInSlice).includes("</section>");
  assert(
    !closeBeforeActs && catsInSlice > 0 && actsInSlice > catsInSlice,
    "calendar.html must nest #searchCatsSection (dropdown) and #searchActsSection INSIDE #searchInputSection"
  );
  assert(
    calendarHtml.includes('id="searchActsToggle"') &&
    calendarHtml.includes('aria-controls="searchActsPanel"') &&
    calendarHtml.includes('<span class="sidebar-cats-title">الأعمال</span>'),
    "calendar.html must render accessible 'الأعمال' accordion toggle and panel"
  );
  assert(
    calendarHtml.includes('id="searchCatsToggle"') &&
    calendarHtml.includes('aria-controls="searchCatsPanel"') &&
    calendarHtml.includes('class="search-cats-dropdown"') &&
    calendarHtml.includes('تصنيفات'),
    "calendar.html must render accessible 'تصنيفات' dropdown trigger and panel beside #globalSearchInput"
  );

  // 4. CSS checks: mobile controls stack at top, 44px+ touch targets, desktop 2-column grid
  assert(
    /body\[data-page="calendar"\]\s+\.shell-sidebar\{[^}]*order:0/.test(calendarCss) &&
    /body\[data-page="calendar"\]\s+\.shell-main\{[^}]*order:0/.test(calendarCss),
    "calendar.css must keep controls stack at the top on mobile (natural DOM order)"
  );
  assert(
    /\.search-accordion-toggle\{[^}]*min-height:48px/.test(calendarCss),
    "calendar.css .search-accordion-toggle must enforce >=44px touch target"
  );
  const desktopMediaIdx = calendarCss.indexOf("@media (min-width:1024px)");
  assert(desktopMediaIdx !== -1, "assets/css/calendar.css must have @media (min-width:1024px) block");
  const desktopCss = desktopMediaIdx !== -1 ? calendarCss.slice(desktopMediaIdx) : "";
  assert(
    /\.search-facet-panel\s+\.cat-list\{[^}]*max-height:none[^}]*overflow-y:visible/.test(desktopCss),
    "calendar.css desktop (>=1024px) .search-facet-panel .cat-list must expand in-flow with max-height:none and overflow-y:visible"
  );
  assert(
    /\.gs-card\{[^}]*min-height:\s*(?:9[2-9]|1\d\d)px/.test(desktopCss),
    "calendar.css desktop (>=1024px) .gs-card must be taller/roomier (>=92px) to balance column height with the sidebar"
  );
  const desktopPageSizeMatch = calendarJs.match(/const\s+GLOBAL_SEARCH_DESKTOP_PAGE_SIZE\s*=\s*(\d+)/);
  assert(
    Boolean(desktopPageSizeMatch) && Number(desktopPageSizeMatch[1]) >= 32,
    "calendar.js must define GLOBAL_SEARCH_DESKTOP_PAGE_SIZE >= 32 for desktop جميع الأعمال"
  );

  // 5. Runtime accordion & categories dropdown checks
  const buildAccordionDoc = () => createMockDocument({
    elements: [
      ["searchActsSection", "section"],
      ["searchActsToggle", "button"],
      ["searchActsPanel", "div"],
      ["searchCatsSection", "div"],
      ["searchCatsToggle", "button"],
      ["searchCatsPanel", "div"]
    ]
  });

  // 5a. Mobile initial (< 1024px): الأعمال closed, تصنيفات dropdown closed; live resize to >= 1024px opens الأعمال while keeping تصنيفات dropdown closed
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: false });
    harness.initSearchAccordions();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchActsPanel").hidden === true, "Mobile (<1024px): 'الأعمال' must be collapsed by default");
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Mobile (<1024px): 'تصنيفات' dropdown must be closed by default");
    assert(harness.listenerCount() === 1, "initSearchAccordions must register a matchMedia(min-width: 1024px) change listener");

    // User clicks 'تصنيفات' dropdown trigger -> opens; clicking again closes
    const catsClick = byId.get("searchCatsToggle").listeners.get("click")?.[0];
    assert(typeof catsClick === "function", "#searchCatsToggle must bind a click handler");
    catsClick({ stopPropagation() {} });
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchCatsPanel").hidden === false, "Clicking #searchCatsToggle must open 'تصنيفات' dropdown");
    catsClick({ stopPropagation() {} });
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Clicking #searchCatsToggle again must close 'تصنيفات' dropdown");

    // Resize to desktop -> untoggled 'الأعمال' auto-opens; resize back to mobile -> auto-closes
    harness.fireViewportChange(true);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Resize to >=1024px must auto-open untoggled 'الأعمال'");
    harness.fireViewportChange(false);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchActsPanel").hidden === true, "Resize to <1024px must auto-close untoggled 'الأعمال'");

    // User manually opens 'الأعمال', resize preserves manual toggle
    const actsClick = byId.get("searchActsToggle").listeners.get("click")?.[0];
    assert(typeof actsClick === "function", "#searchActsToggle must bind a click handler");
    actsClick();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Clicking #searchActsToggle must expand 'الأعمال'");
    harness.fireViewportChange(true);
    harness.fireViewportChange(false);
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Manual toggle on 'الأعمال' must be preserved across viewport resize");
  }

  // 5b. Desktop initial (>= 1024px): 'الأعمال' open by default, 'تصنيفات' dropdown closed by default
  {
    const { byId, bySelector } = buildAccordionDoc();
    const harness = loadAccordionHelpers(calendarJs, { queryMap: bySelector, initialDesktop: true });
    harness.initSearchAccordions();
    assert(byId.get("searchActsToggle").getAttribute("aria-expanded") === "true" && byId.get("searchActsPanel").hidden === false, "Desktop (>=1024px): 'الأعمال' must be open by default");
    assert(byId.get("searchCatsToggle").getAttribute("aria-expanded") === "false" && byId.get("searchCatsPanel").hidden === true, "Desktop (>=1024px): 'تصنيفات' dropdown must start closed by default");
  }

  return {
    ok: errors.length === 0,
    name: "mobile-calendar-jump",
    summary: "calendar.html Search layout verified: حقل بحث + تصنيفات dropdown -> الأعمال accordion -> results order, removed controls/calendar widgets absent, and responsive الأعمال accordion + accessible تصنيفات dropdown",
    errors
  };
}

await runCli(import.meta.url, validateMobileCalendarJump);
