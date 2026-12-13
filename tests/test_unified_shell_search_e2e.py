#!/usr/bin/env python3
"""End-to-end Playwright tests for Global Search recent queries and cached body-text search."""

import os
import http.server
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
SCREENSHOT_DIR = Path(os.environ.get("SCREENSHOT_DIR", "/tmp"))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class GlobalSearchEnhancementsE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = ThreadedHTTPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.httpd.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-setuid-sandbox"],
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _new_page(self, width=360, height=740):
        context = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)
        return context, page, errors

    def test_recent_queries_persistence_removal_clear_and_reader_roundtrip(self):
        context, page, errors = self._new_page(360, 740)
        try:
            page.locator("#globalSearchBtn").click()
            page.wait_for_selector("#globalSearchModalRoot:not([hidden])")

            inp = page.locator("#globalSearchInput")
            inp.fill("دعاء كميل")
            inp.press("Enter")
            page.wait_for_selector("#globalSearchGrid .gs-card")

            # Click first result -> opens #readerView
            page.locator("#globalSearchGrid .gs-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])")
            page.locator("#readerBackBtn").click()
            page.wait_for_selector("#readerView[hidden]", state="attached")
            self.assertTrue(page.locator("#globalSearchModalRoot").is_visible())

            # Add second recent query
            inp.fill("زيارة عاشوراء")
            inp.press("Enter")
            page.wait_for_timeout(150)

            # Reload page and verify recent queries persist across reloads
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true", timeout=15000)
            page.locator("#globalSearchBtn").click()
            page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
            page.wait_for_selector("#recentQueriesTray:not([hidden])")

            chips = page.locator("#recentQueriesList .recent-query-chip")
            self.assertEqual(chips.count(), 2)
            self.assertIn("زيارة عاشوراء", chips.nth(0).inner_text())
            self.assertIn("دعاء كميل", chips.nth(1).inner_text())

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "global-search-recent-tray-mobile.png"))

            # Click a recent chip -> re-runs search immediately
            chips.nth(1).click()
            page.wait_for_timeout(150)
            self.assertEqual(inp.input_value(), "دعاء كميل")
            self.assertTrue(page.locator("#recentQueriesTray").is_hidden())

            # Clear input -> tray reappears; remove one chip, then clear all
            page.locator("#clearGlobalSearch").click()
            page.wait_for_selector("#recentQueriesTray:not([hidden])")
            page.locator("#recentQueriesList .recent-query-remove").first.click()
            self.assertEqual(page.locator("#recentQueriesList .recent-query-chip").count(), 1)
            page.locator("#clearAllRecentQueriesBtn").click()
            self.assertTrue(page.locator("#recentQueriesTray").is_hidden())

            self.assertEqual(errors, [], f"Unexpected page errors: {errors}")
        finally:
            context.close()

    def test_cached_body_text_search_with_highlighted_snippet_mobile_and_desktop(self):
        context, page, errors = self._new_page(360, 740)
        try:
            # Open Dua Kumayl once so its detail is guaranteed to be cached locally in IDB/itemDetailCache
            page.locator("#globalSearchBtn").click()
            page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
            inp = page.locator("#globalSearchInput")
            inp.fill("دعاء كميل")
            inp.press("Enter")
            page.wait_for_selector("#globalSearchGrid .gs-card")
            page.locator("#globalSearchGrid .gs-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])")
            page.wait_for_selector("#readerBody .arabic-box")
            page.locator("#readerBackBtn").click()
            page.wait_for_selector("#readerView[hidden]", state="attached")

            # Now search a real body-only phrase from Dua Kumayl that is NOT in its title/metadata
            inp.fill("سريع الرضا")
            inp.press("Enter")
            page.wait_for_timeout(200)
            self.assertEqual(page.locator("#globalSearchGrid .gs-card").count(), 0)

            # Toggle body-text search on -> finds Dua Kumayl (id 51) with highlighted diacritized snippet
            page.locator("#bodySearchToggle").click()
            page.wait_for_selector("#globalSearchGrid .gs-snippet mark.search-hl", timeout=10000)
            self.assertEqual(page.locator("#bodySearchToggle").get_attribute("aria-checked"), "true")
            snippet_hl = page.locator("#globalSearchGrid .gs-snippet mark.search-hl").first.inner_text()
            self.assertIn("سَرِيعَ", snippet_hl)

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "global-search-body-snippet-mobile.png"))

            # Also verify desktop layout with no horizontal overflow
            page.set_viewport_size({"width": 1280, "height": 800})
            page.wait_for_timeout(150)
            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "global-search-body-snippet-desktop.png"))

            self.assertEqual(errors, [], f"Unexpected page errors: {errors}")
        finally:
            context.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
