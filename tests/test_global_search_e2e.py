#!/usr/bin/env python3
"""End-to-end Playwright tests for Global Search modal and Calendar search pagination."""

import argparse
import functools
import http.server
import os
import re
import socketserver
import threading
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def start_static_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{port}"


class GlobalSearchE2ETests(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.server, cls.base_url = start_static_server(REPO_ROOT)
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            headless=True, args=["--no-sandbox", "--disable-setuid-sandbox"]
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.context = self.browser.new_context(
            viewport={"width": 430, "height": 932},
            locale="ar-IQ",
            service_workers="block",
        )
        self.page = self.context.new_page()
        self.page_errors = []
        self.page.on("pageerror", lambda err: self.page_errors.append(str(err)))
        self.page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        self.page.wait_for_selector("#globalSearchBtn")
        self.page.wait_for_function("() => window.state ? window.state.dataLoaded : document.querySelectorAll('#worshipSections .w-card').length > 0")
        self.page.wait_for_timeout(300)

    def tearDown(self):
        self.assertEqual(self.page_errors, [], f"Unexpected page errors: {self.page_errors}")
        self.context.close()

    def test_open_from_all_tabs_via_button_and_ctrl_k_with_focus(self):
        for page_file in ["index.html", "calendar.html", "other.html", "library.html", "tracker.html", "settings.html"]:
            self.page.goto(f"{self.base_url}/{page_file}", wait_until="domcontentloaded")
            self.page.wait_for_selector("#globalSearchBtn")
            self.page.locator("#globalSearchBtn").click()
            self.page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
            active_id = self.page.evaluate("() => document.activeElement?.id || null")
            self.assertEqual(active_id, "globalSearchInput", f"Input should receive focus when opened from {page_file}")
            self.page.keyboard.press("Escape")
            self.page.wait_for_selector("#globalSearchModalRoot[hidden]", state="attached")
            restored_id = self.page.evaluate("() => document.activeElement?.id || null")
            self.assertEqual(restored_id, "globalSearchBtn")

        # Ctrl+K shortcut from index.html
        self.page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        self.page.wait_for_selector("#globalSearchBtn")
        self.page.keyboard.press("Control+k")
        self.page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id || null"), "globalSearchInput")
        self.page.keyboard.press("Escape")
        self.page.wait_for_selector("#globalSearchModalRoot[hidden]", state="attached")

    def test_primary_queries_temporal_badges_and_reader_escape_flow(self):
        self.page.locator("#globalSearchBtn").click()
        self.page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
        search_input = self.page.locator("#globalSearchInput")

        expected = [
            ("دعاء كميل", "دعاء كميل", "أسبوعي"),
            ("زيارة عاشوراء", "عاشوراء", "سنوي"),
            ("دعاء العهد", "دعاء العهد", "يومي"),
        ]
        for query, title_part, badge_text in expected:
            search_input.fill(query)
            self.page.wait_for_timeout(200)
            first_card = self.page.locator("#globalSearchGrid .gs-card").first
            self.assertIn(title_part, first_card.locator(".lib-title").text_content())
            self.assertEqual(first_card.locator(".gs-temporal-badge").text_content().strip(), badge_text)

        # Open Dua Kumayl directly into #readerView and capture screenshots
        search_input.fill("دعاء كميل")
        self.page.wait_for_timeout(200)
        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "global_search_kumayl.png"))

        first_card = self.page.locator("#globalSearchGrid .gs-card").first
        first_card.click()
        self.page.wait_for_selector("#readerView:not([hidden])")
        self.assertIn("دعاء كميل", self.page.locator("#readerTitle").text_content())

        # Pressing Escape closes top overlay (#readerView) first, restoring focus to the card
        self.page.keyboard.press("Escape")
        self.page.wait_for_selector("#readerView[hidden]", state="attached")
        self.assertTrue(self.page.locator("#globalSearchModalRoot").is_visible())
        self.assertEqual(self.page.evaluate("() => document.activeElement?.dataset?.itemId || null"), "51")

        # Pressing Escape again closes #globalSearchModalRoot and restores focus to #globalSearchBtn
        self.page.keyboard.press("Escape")
        self.page.wait_for_selector("#globalSearchModalRoot[hidden]", state="attached")
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id || null"), "globalSearchBtn")

    def test_temporal_chip_filtering_and_broad_query_pagination_in_global_and_calendar(self):
        self.page.locator("#globalSearchBtn").click()
        self.page.wait_for_selector("#globalSearchModalRoot:not([hidden])")
        search_input = self.page.locator("#globalSearchInput")

        # Broad query: زيارة -> paginated in batches of 25 with zero silent truncation
        search_input.fill("زيارة")
        self.page.wait_for_timeout(200)
        count_text = self.page.locator("#globalSearchCount").text_content()
        m = re.search(r"عرض 25 من (\d+) عمل", count_text)
        self.assertIsNotNone(m, f"Expected paginated count text, got: {count_text}")
        total_global = int(m.group(1))
        self.assertGreaterEqual(total_global, 29)
        self.assertEqual(self.page.locator("#globalSearchGrid .gs-card").count(), 25)
        self.assertTrue(self.page.locator("#globalSearchLoadMoreBtn").is_visible())

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "global_search_tawassul_paginated.png"))

        while self.page.locator("#globalSearchLoadMoreBtn").is_visible():
            self.page.locator("#globalSearchLoadMoreBtn").click()
            self.page.wait_for_timeout(100)

        self.assertEqual(self.page.locator("#globalSearchGrid .gs-card").count(), total_global)
        self.assertEqual(self.page.locator("#globalSearchCount").text_content().strip(), f"{total_global} عمل")

        # Filter زيارة by مطلق chip and verify narrowed count + #a11yStatus
        all_count_text = self.page.locator("#globalSearchCount").text_content()
        self.page.locator("#globalSearchChips .gs-chip[data-temporal='anytime']").click()
        self.page.wait_for_timeout(100)
        anytime_count_text = self.page.locator("#globalSearchCount").text_content()
        self.assertNotEqual(all_count_text, anytime_count_text)
        badges = self.page.locator("#globalSearchGrid .gs-temporal-badge").all_text_contents()
        self.assertTrue(len(badges) > 0)
        for b in badges:
            self.assertEqual(b.strip(), "مطلق")
        status_text = self.page.locator("#a11yStatus").text_content()
        self.assertIn("البحث الشامل", status_text)

        self.page.keyboard.press("Escape")
        self.page.wait_for_selector("#globalSearchModalRoot[hidden]", state="attached")

        # Calendar search pagination for زيارة (no silent 20-item cap)
        self.page.goto(f"{self.base_url}/calendar.html", wait_until="domcontentloaded")
        self.page.wait_for_selector("#calSearchInput")
        self.page.wait_for_timeout(300)
        self.page.locator("#calSearchInput").fill("زيارة")
        self.page.wait_for_timeout(250)
        cal_meta = self.page.locator("#calSearchMeta").text_content()
        cm = re.search(r"عرض (\d+) من (\d+) نتيجة", cal_meta)
        self.assertIsNotNone(cm, f"Expected paginated calendar meta, got: {cal_meta}")
        total_cal = int(cm.group(2))
        self.assertGreaterEqual(total_cal, 29)
        self.assertTrue(self.page.locator("#loadMoreCalBtn").is_visible())

        while self.page.locator("#loadMoreCalBtn").is_visible():
            self.page.locator("#loadMoreCalBtn").click()
            self.page.wait_for_timeout(100)

        self.assertEqual(self.page.locator("#dayOccList .lib-card-wrap").count(), total_cal)
        self.assertEqual(self.page.locator("#calSearchMeta").text_content().strip(), f"{total_cal} نتيجة")

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "calendar_search_tawassul_all.png"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        os.makedirs(args.screenshot_dir, exist_ok=True)
        GlobalSearchE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)


if __name__ == "__main__":
    main()
