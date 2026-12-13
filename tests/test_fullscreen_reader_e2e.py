import argparse
import http.server
import json
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


class FullscreenReaderE2ETest(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.httpd.server_address[1]
        cls.server_thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}/index.html"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _new_mobile_context(self):
        ctx = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
        )
        page = ctx.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.goto(self.base_url, wait_until="domcontentloaded")
        page.wait_for_function("() => window.state ? true : document.querySelectorAll('.w-card').length > 0", timeout=10000)
        page.wait_for_timeout(400)
        return ctx, page, page_errors

    def test_fullscreen_reader_typography_guide_collections_resume_and_back(self):
        ctx, page, page_errors = self._new_mobile_context()
        try:
            # 1. Verify 5 bottom nav links fit on 360px without horizontal overflow
            tabs_check = page.evaluate(
                """() => {
                    const nav = document.querySelector('#bottomNav');
                    const btns = Array.from(document.querySelectorAll('#bottomNav .bottom-nav-link'));
                    return {
                        count: btns.length,
                        navOverflow: nav.scrollWidth > nav.clientWidth + 1,
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
                        labels: btns.map(b => b.textContent.trim())
                    };
                }"""
            )
            self.assertEqual(tabs_check["count"], 5)
            self.assertFalse(tabs_check["navOverflow"], f"Bottom nav overflowed on 360px: {tabs_check}")
            self.assertFalse(tabs_check["docOverflow"], "Document overflowed horizontally on 360px")
            self.assertIn("مكتبتي", tabs_check["labels"])

            # 2. Verify prayer station modal still opens #modalRoot (not #readerView)
            page.locator(".w-card").first.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            self.assertTrue(page.locator("#readerView").is_hidden())
            page.click("#dlgCloseBtn")
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # 3. Verify Other Deeds #otherFilterBar is single row <= 48px tall
            page.click("#nav-other")
            page.wait_for_selector("#otherFilterBar", timeout=5000)
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
            chips_metrics = page.evaluate(
                """() => {
                    const el = document.getElementById('otherFilterBar');
                    const rect = el.getBoundingClientRect();
                    const firstCard = document.querySelector('#otherGrid .lib-card');
                    const cardRect = firstCard ? firstCard.getBoundingClientRect() : null;
                    return {
                        height: rect.height,
                        firstCardTop: cardRect ? cardRect.top : null
                    };
                }"""
            )
            self.assertLessEqual(chips_metrics["height"], 48, f"#otherFilterBar height was {chips_metrics['height']}px")
            self.assertIsNotNone(chips_metrics["firstCardTop"])
            self.assertLess(chips_metrics["firstCardTop"], 600, "First Other Deeds card should be above the fold")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-360.png"))

            # 4. Open a long supplication (>1000 chars) into #readerView
            # Search for دعاء مشلول (long well-known dua > 7000 chars in Other Deeds)
            page.fill("#otherSearchInput", "مشلول")
            page.wait_for_timeout(300)
            page.locator("#otherGrid .lib-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_selector("#readerBody .arabic-box", timeout=5000)
            self.assertTrue(page.locator("#modalRoot").is_hidden(), "Mafatih item should open #readerView, not #modalRoot")

            # Verify zero accordion panels above .arabic-box, body scroll lock, and Arabic text visible near top
            reader_layout = page.evaluate(
                """() => {
                    const rv = document.getElementById('readerView');
                    const box = document.querySelector('#readerBody .arabic-box');
                    const accsInBody = document.querySelectorAll('#readerBody .acc-item').length;
                    return {
                        rvHeight: rv.getBoundingClientRect().height,
                        boxTop: box.getBoundingClientRect().top,
                        textLen: box.textContent.trim().length,
                        accsInBody,
                        bodyOverflow: document.body.style.overflow
                    };
                }"""
            )
            self.assertEqual(reader_layout["accsInBody"], 0, "Zero accordion panels should exist in #readerBody")
            self.assertGreater(reader_layout["textLen"], 1000, "Expected long supplication > 1000 chars")
            self.assertLess(reader_layout["boxTop"], 220, f"Arabic box top should be near top of viewport, got {reader_layout['boxTop']}")
            self.assertEqual(reader_layout["bodyOverflow"], "hidden", "Body scroll must be locked while #readerView is open")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-fullscreen-360.png"))

            # 5. Typography popover: font size, line height, sepia surface + persistence
            page.click("#readerTypoBtn")
            page.wait_for_selector("#readerTypoPopover:not([hidden])", timeout=3000)
            page.click("#readerFontIncBtn")
            page.click("#readerFontIncBtn")
            page.locator("#readerLineHeightGroup .typo-seg-btn[data-lh='2.5']").click()
            page.locator("label.typo-sepia-row").click()

            typo_state = page.evaluate(
                """() => ({
                    fontVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim(),
                    lhVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-line-height').trim(),
                    surface: document.getElementById('readerView').getAttribute('data-reader-surface'),
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}')
                })"""
            )
            self.assertEqual(typo_state["fontVar"], "21px")
            self.assertEqual(typo_state["lhVar"], "2.5")
            self.assertEqual(typo_state["surface"], "sepia")
            self.assertEqual(typo_state["prefs"], {"fontSize": 21, "lineHeight": 2.5, "sepia": True, "keepAwake": True, "autoScrollSpeed": 28})

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-sepia-typo-360.png"))

            # Close typography popover
            page.click("#readerTypoBtn")
            self.assertTrue(page.locator("#readerTypoPopover").is_hidden())

            # 6. Scroll long supplication, open Guide bottom sheet, verify scroll position preserved & optional Wudu disclosure
            scrolled_top = page.evaluate(
                """() => {
                    const s = document.getElementById('readerScroll');
                    const target = Math.round((s.scrollHeight - s.clientHeight) * 0.45);
                    s.scrollTop = target;
                    s.dispatchEvent(new Event('scroll'));
                    return s.scrollTop;
                }"""
            )
            self.assertGreater(scrolled_top, 100)
            page.wait_for_timeout(550)  # Wait for >=400ms debounced localStorage save

            page.click("#readerGuideBtn")
            page.wait_for_selector("#readerGuideSheet:not([hidden])", timeout=3000)
            guide_state = page.evaluate(
                """() => ({
                    hasWudu: document.getElementById('readerGuideBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    openPanels: document.querySelectorAll('#readerGuideBody .acc-item.open').length,
                    totalPanels: document.querySelectorAll('#readerGuideBody .acc-item').length,
                    titles: Array.from(document.querySelectorAll('#readerGuideBody .acc-step-title')).map(el => el.textContent.trim()),
                    optWuduExpanded: document.querySelector('#readerGuideBody .wudu-opt-btn')?.getAttribute('aria-expanded'),
                    optWuduPanelHidden: document.getElementById('readerOptWuduPanel')?.hidden
                })"""
            )
            self.assertFalse(guide_state["hasWudu"], "Non-prayer supplication guide sheet must omit WUDU_STEPS")
            self.assertEqual(guide_state["openPanels"], 0, "Accordion panels should start collapsed when arabic_text is present")
            self.assertGreater(guide_state["totalPanels"], 0)
            self.assertFalse(any("النهوض والاستعداد" in t for t in guide_state["titles"]))
            self.assertFalse(any("التعقيب والختام" in t for t in guide_state["titles"]))
            self.assertEqual(guide_state["optWuduExpanded"], "false")
            self.assertTrue(guide_state["optWuduPanelHidden"])

            # Expand optional Wudu disclosure on demand
            page.click("#readerGuideBody .wudu-opt-btn")
            opt_wudu_after = page.evaluate(
                """() => ({
                    expanded: document.querySelector('#readerGuideBody .wudu-opt-btn').getAttribute('aria-expanded'),
                    panelHidden: document.getElementById('readerOptWuduPanel').hidden,
                    stepCount: document.querySelectorAll('#readerOptWuduPanel ol li').length
                })"""
            )
            self.assertEqual(opt_wudu_after["expanded"], "true")
            self.assertFalse(opt_wudu_after["panelHidden"])
            self.assertEqual(opt_wudu_after["stepCount"], 7)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-guide-sheet-360.png"))

            page.click("#readerGuideCloseBtn")
            self.assertTrue(page.locator("#readerGuideSheet").is_hidden())
            after_guide_scroll = page.evaluate("() => document.getElementById('readerScroll').scrollTop")
            self.assertAlmostEqual(after_guide_scroll, scrolled_top, delta=5, msg="Guide sheet must not reset reader scroll position")

            # 7. Save to Favorites and create a custom collection via Collection bottom sheet
            page.click("#readerSaveBtn")
            page.wait_for_selector("#readerCollectionSheet:not([hidden])", timeout=3000)
            page.locator("#readerCollectionList .col-pick-row[data-col-id='favorites']").click()
            page.fill("#readerNewColInput", "ليالي الجمعة")
            page.click("#readerNewColSubmitBtn")
            page.wait_for_timeout(150)
            page.click("#readerCollectionCloseBtn")
            self.assertTrue(page.locator("#readerCollectionSheet").is_hidden())

            # 8. Press browser Back button -> closes #readerView, unlocks body scroll, and returns to active page
            page.go_back()
            page.wait_for_timeout(200)
            self.assertTrue(page.locator("#readerView").is_hidden(), "Browser Back should close #readerView")
            self.assertEqual(page.evaluate("() => document.body.style.overflow"), "")
            self.assertFalse(page.locator("#otherGrid").is_hidden(), "Should remain on active Other Deeds page")

            # 9. Reopen long supplication -> verify resume chip appears and restores scroll position
            page.locator("#otherGrid .lib-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_selector("#readerResumeChip:not([hidden])", timeout=3000)
            page.click("#readerResumeBtn")
            page.wait_for_timeout(450)
            resumed_scroll = page.evaluate("() => document.getElementById('readerScroll').scrollTop")
            self.assertGreater(resumed_scroll, 80, "Resume chip should scroll back toward saved position")

            # Close via in-app back button
            page.click("#readerBackBtn")
            page.wait_for_timeout(200)
            self.assertTrue(page.locator("#readerView").is_hidden())

            # 9b. Ritual prayer item (صلوات ركعتية) via openItemModal includes 7-step Wudu in #readerGuideSheet
            page.evaluate(
                """async () => {
                    const prayer = state.data.find(x => x.type === 'صلوات ركعتية');
                    await openItemModal(prayer, { dateObj: state.hijri });
                }"""
            )
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_timeout(350)
            page.click("#readerGuideBtn")
            page.wait_for_selector("#readerGuideSheet:not([hidden])", timeout=3000)
            prayer_guide = page.evaluate(
                """() => ({
                    hasWudu: document.getElementById('readerGuideBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    wuduSteps: document.querySelectorAll('#readerGuideBody ol li').length
                })"""
            )
            self.assertTrue(prayer_guide["hasWudu"], "Ritual prayer must include Wudu panel")
            self.assertEqual(prayer_guide["wuduSteps"], 7, "Wudu panel must have all 7 WUDU_STEPS")
            page.click("#readerGuideCloseBtn")
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            self.assertTrue(page.locator("#readerView").is_hidden())
            self.assertEqual(page.evaluate("() => document.body.style.overflow"), "")

            # 9c. Worship station modals on #modalRoot: mandatory prayer has 7-step Wudu + focus trap; non-prayer omits Wudu
            page.click("#nav-times")
            page.wait_for_selector(".w-card", timeout=5000)
            page.locator(".w-card", has_text="صلاة الظهر").first.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            dhuhr_state = page.evaluate(
                """() => ({
                    hasWudu: document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    wuduSteps: document.querySelectorAll('#dlgBody ol li').length,
                    firstOpen: document.querySelector('#dlgBody .acc-item[data-step-index="0"]').classList.contains('open'),
                    ariaLabelledBy: document.getElementById('modalDialog').getAttribute('aria-labelledby'),
                    tabIndex: document.getElementById('modalDialog').getAttribute('tabindex')
                })"""
            )
            self.assertTrue(dhuhr_state["hasWudu"], "Mandatory prayer station must include Wudu")
            self.assertEqual(dhuhr_state["wuduSteps"], 7)
            self.assertTrue(dhuhr_state["firstOpen"], "Step-only prayer station should open first accordion panel")
            self.assertEqual(dhuhr_state["ariaLabelledBy"], "dlgTitle")
            self.assertEqual(dhuhr_state["tabIndex"], "-1")
            for _ in range(6):
                page.keyboard.press("Tab")
                in_dlg = page.evaluate("() => document.getElementById('modalDialog').contains(document.activeElement)")
                self.assertTrue(in_dlg, "Tab focus escaped #modalDialog")
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.evaluate("() => document.body.style.overflow"), "")

            page.locator(".w-card", has_text="أذكار الفجر").first.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            fajr_has_wudu = page.evaluate(
                "() => document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة')"
            )
            self.assertFalse(fajr_has_wudu, "Non-prayer station (الفجر) must omit Wudu")
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # 10. Navigate to Library page (مكتبتي) and verify prefs, collections persist
            page.click("#nav-library")
            page.wait_for_selector("#libraryCollectionChips .chip", timeout=5000)
            page.wait_for_selector("#libraryCollectionGrid .lib-card", timeout=5000)

            lib_state = page.evaluate(
                """() => ({
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}'),
                    cols: JSON.parse(localStorage.getItem('mafatih_collections') || '[]').map(c => ({ name: c.name, len: c.items.length })),
                    recentCards: document.querySelectorAll('#libraryRecentGrid .lib-card').length,
                    fontVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim()
                })"""
            )
            self.assertEqual(lib_state["prefs"], {"fontSize": 21, "lineHeight": 2.5, "sepia": True, "keepAwake": True, "autoScrollSpeed": 28})
            self.assertEqual(lib_state["fontVar"], "21px")
            self.assertEqual(len(lib_state["cols"]), 2)
            self.assertEqual(lib_state["cols"][0]["name"], "المفضلة")
            self.assertEqual(lib_state["cols"][0]["len"], 1)
            self.assertEqual(lib_state["cols"][1]["name"], "ليالي الجمعة")
            self.assertEqual(lib_state["cols"][1]["len"], 1)
            self.assertGreaterEqual(lib_state["recentCards"], 1)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "library-tab-360.png"))

            # Rename and delete custom collection in Library tab
            page.locator("#libraryCollectionChips .chip", has_text="ليالي الجمعة").click()
            page.wait_for_selector("#libraryCollectionManageBar:not([hidden])", timeout=3000)
            page.click("#libRenameColBtn")
            page.fill("#libRenameColInput", "أدعية الجمعة")
            page.click("#libRenameColSaveBtn")
            page.wait_for_timeout(150)
            self.assertTrue(page.locator("#libraryCollectionChips .chip", has_text="أدعية الجمعة").is_visible())

            page.click("#libDeleteColBtn")
            page.click("#libDeleteColConfirmBtn")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#libraryCollectionChips .chip").count(), 1)

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

    def _open_long_supplication(self, page):
        page.click("#nav-other")
        page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
        page.fill("#otherSearchInput", "مشلول")
        page.wait_for_timeout(300)
        page.locator("#otherGrid .lib-card").first.click()
        page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
        page.wait_for_selector("#readerBody .arabic-box", timeout=5000)

    def test_recite_dock_wakelock_autoscroll_reduced_motion_and_sheet_non_overlap(self):
        ctx = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
        )
        page = ctx.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.add_init_script(
            """
            window.__wlLog = { requests: 0, releases: 0, active: null };
            Object.defineProperty(navigator, 'wakeLock', {
                configurable: true,
                value: {
                    request: async (type) => {
                        window.__wlLog.requests += 1;
                        const listeners = [];
                        const sentinel = {
                            type,
                            released: false,
                            addEventListener: (ev, fn) => { if (ev === 'release') listeners.push(fn); },
                            release: async () => {
                                if (!sentinel.released) {
                                    sentinel.released = true;
                                    window.__wlLog.releases += 1;
                                    if (window.__wlLog.active === sentinel) window.__wlLog.active = null;
                                    listeners.forEach(fn => fn());
                                }
                            }
                        };
                        window.__wlLog.active = sentinel;
                        return sentinel;
                    }
                }
            });
            """
        )
        try:
            page.goto(f"http://127.0.0.1:{self.port}/other.html", wait_until="domcontentloaded")
            page.wait_for_selector("#otherGrid .lib-card", timeout=10000)
            page.wait_for_timeout(300)

            # Open long supplication (دعاء مشلول)
            page.fill("#otherSearchInput", "مشلول")
            page.wait_for_timeout(300)
            page.locator("#otherGrid .lib-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_selector("#readerBody .arabic-box", timeout=5000)
            page.wait_for_timeout(150)

            # Wake lock acquired on open
            wl = page.evaluate("() => ({ requests: window.__wlLog.requests, releases: window.__wlLog.releases, active: Boolean(window.__wlLog.active) })")
            self.assertEqual(wl["requests"], 1, f"Expected 1 wake lock request on open, got {wl}")
            self.assertTrue(wl["active"])

            # Open floating recitation dock
            page.click("#readerReciteDockBtn")
            page.wait_for_selector("#readerReciteDock:not([hidden])", timeout=3000)

            dock_metrics = page.evaluate(
                """() => {
                    const dock = document.getElementById('readerReciteDock');
                    const rect = dock.getBoundingClientRect();
                    const canvasPadBottom = parseFloat(getComputedStyle(document.querySelector('.reader-canvas')).paddingBottom);
                    return {
                        left: rect.left,
                        right: rect.right,
                        width: rect.width,
                        viewportWidth: window.innerWidth,
                        canvasPadBottom,
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth + 1
                    };
                }"""
            )
            self.assertGreaterEqual(dock_metrics["left"], 0, f"Dock clipped on left: {dock_metrics}")
            self.assertLessEqual(dock_metrics["right"], dock_metrics["viewportWidth"] + 1, f"Dock clipped on right: {dock_metrics}")
            self.assertGreaterEqual(dock_metrics["canvasPadBottom"], 96, f"Expected extra bottom padding when dock open: {dock_metrics}")
            self.assertFalse(dock_metrics["docOverflow"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-dock-light-360.png"))

            # Speed stepping
            self.assertEqual(page.locator("#readerSpeedVal").text_content().strip(), "2×")
            page.click("#readerSpeedIncBtn")
            page.click("#readerSpeedIncBtn")
            self.assertEqual(page.locator("#readerSpeedVal").text_content().strip(), "4×")

            # Start auto-scroll and confirm scrollTop advances
            page.click("#readerAutoScrollToggleBtn")
            self.assertEqual(page.locator("#readerAutoScrollToggleBtn").get_attribute("aria-pressed"), "true")
            page.wait_for_timeout(500)
            scrolled_pos = page.evaluate("() => document.getElementById('readerScroll').scrollTop")
            self.assertGreater(scrolled_pos, 10, f"Expected auto-scroll to advance scrollTop, got {scrolled_pos}")

            # Pause on wheel event
            page.evaluate("() => document.getElementById('readerScroll').dispatchEvent(new WheelEvent('wheel', { deltaY: 20 }))")
            page.wait_for_timeout(80)
            self.assertEqual(page.locator("#readerAutoScrollToggleBtn").get_attribute("aria-pressed"), "false")

            # Restart and pause on touchstart event
            page.click("#readerAutoScrollToggleBtn")
            self.assertEqual(page.locator("#readerAutoScrollToggleBtn").get_attribute("aria-pressed"), "true")
            page.evaluate("() => document.getElementById('readerScroll').dispatchEvent(new Event('touchstart'))")
            page.wait_for_timeout(80)
            self.assertEqual(page.locator("#readerAutoScrollToggleBtn").get_attribute("aria-pressed"), "false")

            # Sepia and dark mode screenshots with dock open
            if self.screenshot_dir:
                page.click("#readerTypoBtn")
                page.locator("label.typo-sepia-row").click()
                page.click("#readerTypoBtn")
                page.screenshot(path=str(self.screenshot_dir / "reader-dock-sepia-360.png"))
                page.click("#readerTypoBtn")
                page.locator("label.typo-sepia-row").click()
                page.click("#readerTypoBtn")
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
                page.wait_for_timeout(100)
                page.screenshot(path=str(self.screenshot_dir / "reader-dock-dark-360.png"))
                page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

            # Non-overlap: opening Guide sheet hides dock
            page.click("#readerGuideBtn")
            page.wait_for_selector("#readerGuideSheet:not([hidden])", timeout=3000)
            self.assertTrue(page.locator("#readerReciteDock").is_hidden(), "Dock must hide when Guide sheet opens")
            page.click("#readerGuideCloseBtn")

            # Non-overlap: opening Collection sheet hides dock
            page.click("#readerReciteDockBtn")
            page.wait_for_selector("#readerReciteDock:not([hidden])", timeout=3000)
            page.click("#readerSaveBtn")
            page.wait_for_selector("#readerCollectionSheet:not([hidden])", timeout=3000)
            self.assertTrue(page.locator("#readerReciteDock").is_hidden(), "Dock must hide when Collection sheet opens")
            page.click("#readerCollectionCloseBtn")

            # Visibilitychange re-acquires wake lock after OS release
            page.evaluate(
                """async () => {
                    if (window.__wlLog.active) await window.__wlLog.active.release();
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
                    document.dispatchEvent(new Event('visibilitychange'));
                }"""
            )
            page.wait_for_timeout(150)
            wl_after_vis = page.evaluate("() => ({ requests: window.__wlLog.requests, active: Boolean(window.__wlLog.active) })")
            self.assertEqual(wl_after_vis["requests"], 2, f"Expected wake lock re-acquisition on visibilitychange: {wl_after_vis}")
            self.assertTrue(wl_after_vis["active"])

            # Close reader releases wake lock
            page.click("#readerBackBtn")
            page.wait_for_timeout(200)
            self.assertTrue(page.locator("#readerView").is_hidden())
            wl_closed = page.evaluate("() => ({ releases: window.__wlLog.releases, active: Boolean(window.__wlLog.active) })")
            self.assertFalse(wl_closed["active"])
            self.assertGreaterEqual(wl_closed["releases"], 2)

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

        # Verify prefers-reduced-motion disables auto-scroll & missing wakeLock degrades gracefully
        rm_ctx = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
        )
        rm_page = rm_ctx.new_page()
        rm_errors = []
        rm_page.on("pageerror", lambda err: rm_errors.append(str(err)))
        rm_page.add_init_script("Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined });")
        try:
            rm_page.goto(f"http://127.0.0.1:{self.port}/other.html", wait_until="domcontentloaded")
            rm_page.wait_for_selector("#otherGrid .lib-card", timeout=10000)
            rm_page.fill("#otherSearchInput", "مشلول")
            rm_page.wait_for_timeout(300)
            rm_page.locator("#otherGrid .lib-card").first.click()
            rm_page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            rm_page.click("#readerReciteDockBtn")
            rm_page.wait_for_selector("#readerReciteDock:not([hidden])", timeout=3000)

            self.assertTrue(rm_page.locator("#readerAutoScrollToggleBtn").is_disabled())
            self.assertTrue(rm_page.locator("#readerKeepAwakeBtn").is_disabled())
            self.assertEqual(rm_errors, [], f"Unexpected errors in reduced-motion/no-wakeLock context: {rm_errors}")
        finally:
            rm_ctx.close()

    def test_reader_wake_lock_lifecycle_and_unsupported_fallback(self):
        ctx = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
        )
        page = ctx.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.add_init_script(
            """(() => {
                window.__wlLog = { requests: 0, releases: 0 };
                Object.defineProperty(navigator, 'wakeLock', {
                    configurable: true,
                    value: {
                        request: async (type) => {
                            window.__wlLog.requests += 1;
                            const sentinel = {
                                type,
                                released: false,
                                addEventListener: () => {},
                                release: async () => {
                                    if (!sentinel.released) {
                                        sentinel.released = true;
                                        window.__wlLog.releases += 1;
                                    }
                                }
                            };
                            return sentinel;
                        }
                    }
                });
            })();"""
        )
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            page.wait_for_function("() => document.querySelectorAll('.w-card').length > 0", timeout=10000)
            self._open_long_supplication(page)
            page.wait_for_timeout(150)

            wl = page.evaluate("() => window.__wlLog")
            self.assertEqual(wl["requests"], 1, f"Expected wakeLock.request on open, got {wl}")

            # Simulate visibilitychange hidden -> visible
            page.evaluate(
                """() => {
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
                    document.dispatchEvent(new Event('visibilitychange'));
                }"""
            )
            page.wait_for_timeout(100)
            page.evaluate(
                """() => {
                    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
                    document.dispatchEvent(new Event('visibilitychange'));
                }"""
            )
            page.wait_for_timeout(150)
            wl_vis = page.evaluate("() => window.__wlLog")
            self.assertEqual(wl_vis["releases"], 1)
            self.assertEqual(wl_vis["requests"], 2, f"Expected re-acquire on visibilitychange, got {wl_vis}")

            # Toggle keep-awake off in popover -> releases wake lock & persists
            page.click("#readerTypoBtn")
            page.wait_for_selector("#readerTypoPopover:not([hidden])", timeout=3000)
            self.assertFalse(page.locator("#readerKeepAwakeRow").is_hidden())
            page.locator("#readerKeepAwakeRow").click()
            page.wait_for_timeout(100)
            wl_off = page.evaluate(
                """() => ({
                    wl: window.__wlLog,
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}')
                })"""
            )
            self.assertEqual(wl_off["wl"]["releases"], 2)
            self.assertFalse(wl_off["prefs"].get("keepAwake"))

            # Toggle keep-awake back on -> acquires wake lock
            page.locator("#readerKeepAwakeRow").click()
            page.wait_for_timeout(100)
            wl_on = page.evaluate("() => window.__wlLog")
            self.assertEqual(wl_on["requests"], 3)

            # Close reader -> releases wake lock
            page.click("#readerBackBtn")
            page.wait_for_timeout(150)
            wl_closed = page.evaluate("() => window.__wlLog")
            self.assertEqual(wl_closed["releases"], 3)
            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

        # Verify unsupported wakeLock hides & disables toggle gracefully
        ctx2 = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
        )
        page2 = ctx2.new_page()
        page2_errors = []
        page2.on("pageerror", lambda err: page2_errors.append(str(err)))
        page2.add_init_script(
            """(() => {
                Object.defineProperty(navigator, 'wakeLock', {
                    configurable: true,
                    value: undefined
                });
            })();"""
        )
        try:
            page2.goto(self.base_url, wait_until="domcontentloaded")
            page2.wait_for_function("() => document.querySelectorAll('.w-card').length > 0", timeout=10000)
            self._open_long_supplication(page2)
            page2.click("#readerTypoBtn")
            page2.wait_for_selector("#readerTypoPopover:not([hidden])", timeout=3000)
            self.assertTrue(page2.locator("#readerKeepAwakeRow").is_hidden())
            self.assertTrue(page2.locator("#readerKeepAwakeToggle").is_disabled())
            self.assertEqual(page2_errors, [], f"Unexpected page errors: {page2_errors}")
        finally:
            ctx2.close()

    def test_reader_auto_scroll_controls_user_pause_and_reduced_motion(self):
        ctx, page, page_errors = self._new_mobile_context()
        try:
            self._open_long_supplication(page)

            # Select fast speed preset in popover and verify layout/persistence
            page.click("#readerTypoBtn")
            page.wait_for_selector("#readerTypoPopover:not([hidden])", timeout=3000)
            page.locator("#readerAutoScrollSpeedGroup .typo-seg-btn[data-speed='44']").click()
            speed_state = page.evaluate(
                """() => ({
                    valText: document.getElementById('readerAutoScrollSpeedVal').textContent.trim(),
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}')
                })"""
            )
            self.assertEqual(speed_state["valText"], "سريع")
            self.assertEqual(speed_state["prefs"].get("autoScrollSpeed"), 44)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-popover-wakelock-autoscroll-360.png"))

            # Close popover and start auto-scroll from toolbar
            page.click("#readerTypoBtn")
            page.click("#readerAutoScrollBtn")
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "true")
            page.wait_for_timeout(450)
            scrolled = page.evaluate("() => document.getElementById('readerScroll').scrollTop")
            self.assertGreater(scrolled, 5, f"Expected auto-scroll to advance scrollTop, got {scrolled}")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-autoscroll-active-360.png"))

            # User wheel interaction pauses auto-scroll immediately
            page.evaluate("() => document.getElementById('readerScroll').dispatchEvent(new Event('wheel'))")
            page.wait_for_timeout(100)
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "false")

            # Restart and verify pointerdown also pauses
            page.click("#readerAutoScrollBtn")
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "true")
            page.evaluate("() => document.getElementById('readerScroll').dispatchEvent(new Event('pointerdown'))")
            page.wait_for_timeout(100)
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "false")

            # Restart and verify closeReader cancels auto-scroll
            page.click("#readerAutoScrollBtn")
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "true")
            page.click("#readerBackBtn")
            page.wait_for_timeout(150)
            self.assertEqual(page.locator("#readerAutoScrollBtn").get_attribute("aria-pressed"), "false")
            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

        # Verify prefers-reduced-motion blocks auto-scroll
        ctx_rm = self.browser.new_context(
            viewport={"width": 360, "height": 780},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
            reduced_motion="reduce",
        )
        page_rm = ctx_rm.new_page()
        page_rm_errors = []
        page_rm.on("pageerror", lambda err: page_rm_errors.append(str(err)))
        try:
            page_rm.goto(self.base_url, wait_until="domcontentloaded")
            page_rm.wait_for_function("() => document.querySelectorAll('.w-card').length > 0", timeout=10000)
            self._open_long_supplication(page_rm)
            page_rm.click("#readerAutoScrollBtn")
            page_rm.wait_for_timeout(200)
            rm_state = page_rm.evaluate(
                """() => ({
                    pressed: document.getElementById('readerAutoScrollBtn').getAttribute('aria-pressed'),
                    scrollTop: document.getElementById('readerScroll').scrollTop,
                    status: document.getElementById('a11yStatus').textContent.trim()
                })"""
            )
            self.assertEqual(rm_state["pressed"], "false")
            self.assertEqual(rm_state["scrollTop"], 0)
            self.assertIn("تقليل الحركة", rm_state["status"])
            self.assertEqual(page_rm_errors, [], f"Unexpected page errors: {page_rm_errors}")
        finally:
            ctx_rm.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots-dir", type=Path, default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshots_dir:
        args.screenshots_dir.mkdir(parents=True, exist_ok=True)
        FullscreenReaderE2ETest.screenshot_dir = args.screenshots_dir
    unittest.main(argv=[__file__, *remaining])
