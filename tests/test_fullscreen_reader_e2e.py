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
            page.click('#bottomNav a[href="other.html"]')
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

            # Verify zero accordion panels above .arabic-box and Arabic text visible near top
            reader_layout = page.evaluate(
                """() => {
                    const rv = document.getElementById('readerView');
                    const box = document.querySelector('#readerBody .arabic-box');
                    const accsInBody = document.querySelectorAll('#readerBody .acc-item').length;
                    return {
                        rvHeight: rv.getBoundingClientRect().height,
                        boxTop: box.getBoundingClientRect().top,
                        textLen: box.textContent.trim().length,
                        accsInBody
                    };
                }"""
            )
            self.assertEqual(reader_layout["accsInBody"], 0, "Zero accordion panels should exist in #readerBody")
            self.assertGreater(reader_layout["textLen"], 1000, "Expected long supplication > 1000 chars")
            self.assertLess(reader_layout["boxTop"], 220, f"Arabic box top should be near top of viewport, got {reader_layout['boxTop']}")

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
            self.assertEqual(typo_state["prefs"], {"fontSize": 21, "lineHeight": 2.5, "sepia": True, "keepAwake": True, "autoScrollSpeed": 30})

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reader-sepia-typo-360.png"))

            # Close typography popover
            page.click("#readerTypoBtn")
            self.assertTrue(page.locator("#readerTypoPopover").is_hidden())

            # 6. Scroll long supplication, open Guide bottom sheet, verify scroll position preserved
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
                    totalPanels: document.querySelectorAll('#readerGuideBody .acc-item').length
                })"""
            )
            self.assertFalse(guide_state["hasWudu"], "Non-prayer supplication guide sheet must omit WUDU_STEPS")
            self.assertEqual(guide_state["openPanels"], 0, "Accordion panels should start collapsed when arabic_text is present")
            self.assertGreater(guide_state["totalPanels"], 0)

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

            # 8. Press browser Back button -> closes #readerView and returns to active tab
            page.go_back()
            page.wait_for_timeout(200)
            self.assertTrue(page.locator("#readerView").is_hidden(), "Browser Back should close #readerView")
            self.assertFalse(page.locator("#tab-other").is_hidden(), "Should remain on active Other Deeds tab")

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

            # 10. Reload page and verify prefs, collections, and Library page (مكتبتي) persist
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector('#bottomNav a[href="library.html"]', timeout=5000)
            page.click('#bottomNav a[href="library.html"]')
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
            self.assertEqual(lib_state["prefs"], {"fontSize": 21, "lineHeight": 2.5, "sepia": True, "keepAwake": True, "autoScrollSpeed": 30})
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
        page.click('#bottomNav a[href="other.html"]')
        page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
        page.fill("#otherSearchInput", "مشلول")
        page.wait_for_timeout(300)
        page.locator("#otherGrid .lib-card").first.click()
        page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
        page.wait_for_selector("#readerBody .arabic-box", timeout=5000)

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
            page.locator("#readerAutoScrollSpeedGroup .typo-seg-btn[data-speed='48']").click()
            speed_state = page.evaluate(
                """() => ({
                    valText: document.getElementById('readerAutoScrollSpeedVal').textContent.trim(),
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}')
                })"""
            )
            self.assertEqual(speed_state["valText"], "سريع")
            self.assertEqual(speed_state["prefs"].get("autoScrollSpeed"), 48)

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
