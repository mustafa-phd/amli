import http.server
import os
import pathlib
import socketserver
import threading
import unittest
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class UnifiedShellSearchE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadedHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.screenshot_dir = pathlib.Path(os.environ.get("SCREENSHOT_DIR", "/tmp")) if os.environ.get("SAVE_SCREENSHOTS") else None

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_persistent_shell_search_all_tabs_recent_queries_body_text_and_reader_roundtrip(self):
        console_errors = []
        page_errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 360, "height": 740}, service_workers="block")
            page = context.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(self.base_url + "/index.html", wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)

            # 1. Persistent search bar is compact (44px) and visible on all 5 tabs; prayer countdowns stay above the fold on #tab-times
            times_metrics = page.evaluate("""() => {
                const bar = document.querySelector('#globalShellSearch .global-search-bar');
                const hero = document.querySelector('#heroClockWrap');
                const barRect = bar ? bar.getBoundingClientRect() : null;
                const heroRect = hero ? hero.getBoundingClientRect() : null;
                return {
                    barHeight: barRect ? barRect.height : null,
                    barTop: barRect ? barRect.top : null,
                    heroBottom: heroRect ? heroRect.bottom : null,
                    hasCalInput: !!document.getElementById('calSearchInput'),
                    hasOtherInput: !!document.getElementById('otherSearchInput'),
                };
            }""")
            self.assertIsNotNone(times_metrics["barHeight"])
            self.assertLessEqual(times_metrics["barHeight"], 46, f"Expected compact ~44px search bar, got {times_metrics['barHeight']}px")
            self.assertLess(times_metrics["heroBottom"], 500, "Expected prayer countdown hero above the fold")
            self.assertFalse(times_metrics["hasCalInput"], "#calSearchInput must be consolidated")
            self.assertFalse(times_metrics["hasOtherInput"], "#otherSearchInput must be consolidated")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "unified-search-mobile-times.png"))

            for page_file in ["index.html", "calendar.html", "other.html", "library.html", "tracker.html"]:
                page.goto(self.base_url + "/" + page_file, wait_until="domcontentloaded")
                page.wait_for_selector("#globalSearchInput", timeout=5000)
                self.assertTrue(page.locator("#globalSearchInput").is_visible(), f"#globalSearchInput must be visible on {page_file}")
                has_legacy = page.evaluate("() => ({ cal: !!document.getElementById('calSearchInput'), other: !!document.getElementById('otherSearchInput') })")
                self.assertFalse(has_legacy["cal"], f"#calSearchInput must not exist on {page_file}")
                self.assertFalse(has_legacy["other"], f"#otherSearchInput must not exist on {page_file}")

            # 2. Return to index.html, search دعاء -> grouped results with per-section load-more (zero silent truncation)
            page.goto(self.base_url + "/index.html", wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)
            page.fill("#globalSearchInput", "دعاء")
            page.press("#globalSearchInput", "Enter")
            page.wait_for_selector("#unifiedSearchPanel:not([hidden])", timeout=5000)
            page.wait_for_selector('#unifiedSearchGroups .unified-search-section[data-group="undated"]', timeout=5000)

            broad_info = page.evaluate("""() => {
                const summary = document.getElementById('unifiedSearchSummary').textContent;
                const cardsBefore = document.querySelectorAll('#unifiedSearchGroups .lib-card').length;
                const moreBtn = document.querySelector('#unifiedSearchGroups .unified-load-more-btn[data-group="undated"]');
                return { summary, cardsBefore, hasMoreBtn: !!moreBtn, moreText: moreBtn ? moreBtn.textContent : '' };
            }""")
            self.assertTrue(broad_info["hasMoreBtn"], "Expected per-section load-more button for >20 matches")
            page.click('#unifiedSearchGroups .unified-load-more-btn[data-group="undated"]')
            cards_after = page.locator("#unifiedSearchGroups .lib-card").count()
            self.assertGreater(cards_after, broad_info["cardsBefore"], "Load more must reveal additional results")

            # 3. Search دعاء كميل, open #readerView, close #readerView -> returns to preserved #unifiedSearchPanel
            page.fill("#globalSearchInput", "دعاء كميل")
            page.press("#globalSearchInput", "Enter")
            page.wait_for_selector("#unifiedSearchGroups .lib-card", timeout=5000)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "unified-search-results.png"))

            page.locator("#unifiedSearchGroups .lib-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_selector("#readerBody .arabic-box", timeout=8000)
            page.click("#readerBackBtn")
            page.wait_for_selector("#readerView[hidden]", state="attached", timeout=5000)
            self.assertTrue(page.locator("#unifiedSearchPanel").is_visible(), "Closing #readerView must return to preserved #unifiedSearchPanel")
            self.assertEqual(page.locator("#globalSearchInput").input_value(), "دعاء كميل")

            # 4. Reload page -> recent queries persisted in localStorage, appear on focus, re-run on click, single remove & clear all
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)
            page.click("#globalSearchInput")
            page.wait_for_selector("#recentQueriesTray:not([hidden])", timeout=5000)
            recents = page.locator("#recentQueriesList .recent-query-chip").all_text_contents()
            self.assertIn("دعاء كميل", recents)
            self.assertIn("دعاء", recents)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "unified-search-recent-tray.png"))

            # Click recent query chip -> immediately runs search
            page.locator('#recentQueriesList .recent-query-chip[data-query="دعاء كميل"]').click()
            page.wait_for_selector("#unifiedSearchPanel:not([hidden])", timeout=5000)
            self.assertEqual(page.locator("#globalSearchInput").input_value(), "دعاء كميل")

            # Clear search -> recent tray reappears; remove one chip; then clear all
            page.click("#clearGlobalSearch")
            page.wait_for_selector("#recentQueriesTray:not([hidden])", timeout=5000)
            page.locator('#recentQueriesList .recent-query-item').first.locator(".recent-query-remove").click()
            remaining_recents = page.locator("#recentQueriesList .recent-query-chip").count()
            self.assertEqual(remaining_recents, 1)
            page.click("#clearAllRecentQueriesBtn")
            self.assertTrue(page.locator("#recentQueriesTray").is_hidden())

            # 5. Optional body-text search finds prayer by phrase inside cached IndexedDB detail chunk
            page.evaluate("""async () => {
                await writeDetailToIdb("433", {
                    arabic_text: "اللَّهُمَّ رَبَّ النُّورِ الْعَظِيمِ وَرَبَّ الْكُرْسِيِّ الرَّفِيعِ"
                });
            }""")
            page.fill("#globalSearchInput", "رب الكرسي الرفيع")
            page.press("#globalSearchInput", "Enter")
            page.wait_for_selector("#unifiedSearchPanel:not([hidden])", timeout=5000)
            # Before enabling body search, no title match
            self.assertEqual(page.locator("#unifiedSearchGroups .lib-card").count(), 0)
            # Enable body-text search toggle -> finds id 433 with highlighted snippet
            page.click("#bodySearchToggle")
            page.wait_for_selector("#unifiedSearchGroups .unified-snippet mark.search-hl", timeout=5000)
            snippet_text = page.locator("#unifiedSearchGroups .unified-snippet").first.inner_text()
            self.assertIn("الْكُرْسِي", snippet_text)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "unified-search-body-snippet.png"))

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Unexpected console errors: {console_errors}")
            context.close()

            # 6. Desktop 1280x800 screenshot check
            if self.screenshot_dir:
                dctx = browser.new_context(viewport={"width": 1280, "height": 800}, service_workers="block")
                dpage = dctx.new_page()
                dpage.goto(self.base_url + "/index.html", wait_until="domcontentloaded")
                dpage.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)
                dpage.fill("#globalSearchInput", "زيارة عاشوراء")
                dpage.press("#globalSearchInput", "Enter")
                dpage.wait_for_selector("#unifiedSearchGroups .lib-card", timeout=5000)
                dpage.screenshot(path=str(self.screenshot_dir / "unified-search-desktop.png"))
                dctx.close()

            browser.close()


if __name__ == "__main__":
    unittest.main()
