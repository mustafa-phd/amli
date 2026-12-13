#!/usr/bin/env python3
"""Playwright E2E test for Other Deeds catalog-wide search scope toggle, temporal badges, and Calendar pagination."""

import http.server
import os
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


class TabSearchScopeE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        ss_env = os.environ.get("SCREENSHOT_DIR", "").strip()
        cls.screenshot_dir = Path(ss_env) if ss_env else None
        if cls.screenshot_dir:
            cls.screenshot_dir.mkdir(parents=True, exist_ok=True)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_other_deeds_scope_toggle_and_calendar_pagination(self):
        console_errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            # --- Part 1: Other Deeds global scope toggle + temporal badges ---
            page.goto(f"http://127.0.0.1:{self.port}/other.html", wait_until="networkidle")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)

            # Default empty search keeps scope toggle hidden
            self.assertTrue(page.locator("#otherScopeToggle").is_hidden())

            # Search دعاء كميل -> appears with أسبوعي badge and scope chip visible
            page.fill("#otherSearchInput", "دعاء كميل")
            page.wait_for_selector("#otherScopeToggle:not([hidden])", timeout=5000)
            page.wait_for_function(
                "() => document.querySelectorAll('#otherGrid .lib-card').length === 1",
                timeout=5000,
            )

            kumayl_info = page.evaluate(
                """() => {
                    const bar = document.getElementById('otherFilterBar');
                    const toggle = document.getElementById('otherScopeToggle');
                    const card = document.querySelector('#otherGrid .lib-card');
                    const badge = card ? card.querySelector('.temporal-pill') : null;
                    return {
                        barHeight: bar ? bar.getBoundingClientRect().height : 999,
                        toggleText: toggle ? toggle.textContent.trim() : '',
                        togglePressed: toggle ? toggle.getAttribute('aria-pressed') : null,
                        cardText: card ? card.textContent.trim() : '',
                        badgeText: badge ? badge.textContent.trim() : '',
                        resultCount: document.getElementById('otherResultCount')?.textContent?.trim() || '',
                    };
                }"""
            )
            self.assertLessEqual(kumayl_info["barHeight"], 48, f"Filter bar height {kumayl_info['barHeight']}px > 48px")
            self.assertEqual(kumayl_info["toggleText"], "كل مفاتيح الجنان")
            self.assertEqual(kumayl_info["togglePressed"], "true")
            self.assertIn("دعاء كميل", kumayl_info["cardText"])
            self.assertEqual(kumayl_info["badgeText"], "أسبوعي")
            self.assertEqual(kumayl_info["resultCount"], "1 عمل")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-search-kumayl-mobile.png"))

            # Toggle to الأعمال المطلقة فقط -> hides timed Dua Kumayl and updates count to 0 عمل
            page.click("#otherScopeToggle")
            page.wait_for_function(
                "() => document.getElementById('otherResultCount')?.textContent?.trim() === '0 عمل'",
                timeout=5000,
            )
            undated_only = page.evaluate(
                """() => ({
                    toggleText: document.getElementById('otherScopeToggle')?.textContent?.trim(),
                    togglePressed: document.getElementById('otherScopeToggle')?.getAttribute('aria-pressed'),
                    resultCount: document.getElementById('otherResultCount')?.textContent?.trim(),
                })"""
            )
            self.assertEqual(undated_only["toggleText"], "الأعمال المطلقة فقط")
            self.assertEqual(undated_only["togglePressed"], "false")
            self.assertEqual(undated_only["resultCount"], "0 عمل")

            # Toggle back and verify زيارة عاشوراء (سنوي) and دعاء العهد (يومي)
            page.click("#otherScopeToggle")
            page.fill("#otherSearchInput", "زيارة عاشوراء")
            page.wait_for_function(
                "() => Array.from(document.querySelectorAll('#otherGrid .temporal-pill')).some(el => el.textContent.trim() === 'سنوي')",
                timeout=5000,
            )
            page.fill("#otherSearchInput", "دعاء العهد")
            page.wait_for_function(
                "() => Array.from(document.querySelectorAll('#otherGrid .temporal-pill')).some(el => el.textContent.trim() === 'يومي')",
                timeout=5000,
            )

            # Clear search -> hides scope toggle
            page.click("#clearOtherSearch")
            page.wait_for_selector("#otherScopeToggle[hidden]", state="attached", timeout=5000)

            # --- Part 2: Calendar search pagination ---
            page.goto(f"http://127.0.0.1:{self.port}/calendar.html", wait_until="networkidle")
            page.wait_for_selector("#calSearchInput", timeout=5000)
            self.assertTrue(page.locator("#loadMoreCalBtn").is_hidden())

            page.fill("#calSearchInput", "زيارة")
            page.wait_for_selector("#loadMoreCalBtn:not([hidden])", timeout=5000)
            page.wait_for_function(
                "() => document.querySelectorAll('#dayOccList .lib-card').length >= 20",
                timeout=5000,
            )

            cal_initial = page.evaluate(
                """() => ({
                    cardCount: document.querySelectorAll('#dayOccList .lib-card').length,
                    titleText: document.getElementById('dayOccTitle')?.textContent?.trim() || '',
                    btnText: document.getElementById('loadMoreCalBtn')?.textContent?.trim() || '',
                    a11yStatus: document.getElementById('a11yStatus')?.textContent?.trim() || '',
                })"""
            )
            self.assertGreaterEqual(cal_initial["cardCount"], 20)
            self.assertIn("عرض المزيد", cal_initial["btnText"])
            self.assertIn("نتائج البحث", cal_initial["titleText"])
            self.assertIn("في التقويم", cal_initial["a11yStatus"])

            if self.screenshot_dir:
                page.locator("#loadMoreCalBtn").scroll_into_view_if_needed()
                page.screenshot(path=str(self.screenshot_dir / "cal-search-load-more-mobile.png"))

            # Click #loadMoreCalBtn until all matches are rendered
            clicks = 0
            while not page.locator("#loadMoreCalBtn").is_hidden() and clicks < 10:
                page.click("#loadMoreCalBtn")
                clicks += 1
            self.assertGreaterEqual(clicks, 1)
            final_count = page.evaluate("() => document.querySelectorAll('#dayOccList .lib-card').length")
            self.assertGreater(final_count, 20)
            self.assertTrue(page.locator("#loadMoreCalBtn").is_hidden())

            # Selecting another calendar day resets pagination back to initial page
            page.evaluate("() => window.scrollTo(0, 0)")
            other_day = page.locator("#calGrid button.cal-cell:not(.selected)").first
            other_day.click()
            page.wait_for_selector("#loadMoreCalBtn:not([hidden])", timeout=5000)
            reset_count = page.evaluate("() => document.querySelectorAll('#dayOccList .lib-card').length")
            self.assertGreaterEqual(reset_count, 20)
            self.assertLess(reset_count, final_count)

            # Clear search hides #loadMoreCalBtn
            page.click("#clearCalSearch")
            page.wait_for_selector("#loadMoreCalBtn[hidden]", state="attached", timeout=5000)

            self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
            browser.close()


if __name__ == "__main__":
    unittest.main()
