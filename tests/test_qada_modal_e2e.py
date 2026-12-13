#!/usr/bin/env python3
"""Headless Chromium E2E verification for #trackerQadaSummaryCard, #qadaModalRoot, and opt-in auto-accrual."""

import functools
import http.server
import os
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class QadaModalE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(QuietHandler, directory=str(ROOT))
        cls.httpd = ThreadedHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.httpd.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.screenshot_dir = os.environ.get("QADA_SCREENSHOT_DIR", "")

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def test_qada_modal_steppers_calculator_focus_and_auto_accrual(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                viewport={"width": 360, "height": 780},
                locale="ar",
                service_workers="block",
            )
            page = context.new_page()
            console_errors = []
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            page.goto(f"{self.base_url}/tracker.html", wait_until="domcontentloaded")
            page.wait_for_selector("#trackerQadaSummaryCard")

            # 1. Default state: compact strip visible, auto-accrual banner hidden, zero horizontal overflow
            self.assertFalse(page.locator("#trackerQadaSummaryCard").is_hidden())
            self.assertTrue(page.locator("#qadaAccrualBanner").is_hidden())
            self.assertTrue(page.locator("#qadaModalRoot").is_hidden())
            overflow = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth")
            self.assertFalse(overflow, "Unexpected horizontal overflow on tracker.html at 360px")

            # 2. Open #qadaModalRoot from trigger button
            page.locator("#openQadaModalBtn").click()
            self.assertFalse(page.locator("#qadaModalRoot").is_hidden())
            self.assertEqual(page.locator("#qadaCategoryList .qada-row").count(), 7)

            # Increment all 7 categories once, then decrement subh once
            for cat_id in ["subh", "dhuhr", "asr", "maghrib", "isha", "ayat", "fasting"]:
                page.locator(f"#qadaCategoryList [data-qada-category='{cat_id}'][data-qada-action='inc']").click()
            page.locator("#qadaCategoryList [data-qada-category='subh'][data-qada-action='dec']").click()

            self.assertEqual(page.locator("#qadaCount-subh").text_content(), "0")
            self.assertEqual(page.locator("#qadaCount-ayat").text_content(), "1")
            self.assertEqual(page.locator("#qadaCount-fasting").text_content(), "1")
            self.assertEqual(page.locator("#qadaModalPrayersTotal").text_content(), "5")
            self.assertEqual(page.locator("#qadaModalFastingTotal").text_content(), "1")

            # 3. Bulk calculator: 0 years, 1 month, 2 days (32 days for 5 daily prayers + 32 days fasting)
            page.locator("#qadaCalcMonths").fill("1")
            page.locator("#qadaCalcDays").fill("2")
            page.locator("#qadaCalcIncludeFasting").check()
            self.assertIn("+32", page.locator("#qadaCalcPreview").text_content() or "")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "qada_modal_360_light.png"), full_page=False)

            page.locator("#qadaCalcApplyBtn").click()
            self.assertEqual(page.locator("#qadaCount-subh").text_content(), "32")
            self.assertEqual(page.locator("#qadaCount-dhuhr").text_content(), "33")
            self.assertEqual(page.locator("#qadaCount-fasting").text_content(), "33")

            # 4. Keyboard focus trap & Escape dismissal restoring focus to #openQadaModalBtn
            page.locator("#qadaDlgCloseBtn").focus()
            page.keyboard.press("Shift+Tab")
            inside_dialog = page.evaluate(
                "() => document.getElementById('qadaModalDialog').contains(document.activeElement)"
            )
            self.assertTrue(inside_dialog, "Shift+Tab escaped #qadaModalDialog focus trap")

            page.keyboard.press("Escape")
            self.assertTrue(page.locator("#qadaModalRoot").is_hidden())
            active_id = page.evaluate("() => document.activeElement && document.activeElement.id")
            self.assertEqual(active_id, "openQadaModalBtn", "Closing #qadaModalRoot must restore focus to trigger button")

            # 5. Reload persistence
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#qadaSummaryPrayersVal")
            self.assertEqual(page.locator("#qadaSummaryPrayersVal").text_content(), "الصلوات: 165")
            self.assertEqual(page.locator("#qadaSummaryFastingVal").text_content(), "الصيام: 33 يوم")

            # 6. Seed yesterday's worshipHistory with 4/5 obligatory prayers (isha missing)
            yesterday_key = page.evaluate(
                """() => {
                    const y = getHijriDateKey(addHijriDays(resolveHijriDate(new Date()), -1));
                    const hist = {};
                    hist[y] = {
                        stations: {
                            subh: { done: true, steps: [0] },
                            dhuhr: { done: true, steps: [0] },
                            asr: { done: true, steps: [0] },
                            maghrib: { done: true, steps: [0] }
                        },
                        dhikrTotal: 0,
                        tasbihSessions: 0
                    };
                    localStorage.setItem('mafatih_worship_history', JSON.stringify(hist));
                    return y;
                }"""
            )
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#trackerQadaSummaryCard")
            # Auto-accrual is still OFF -> banner stays hidden
            self.assertTrue(page.locator("#qadaAccrualBanner").is_hidden())

            # Enable opt-in auto-accrual inside modal
            page.locator("#openQadaModalBtn").click()
            page.locator("label[for='qadaAutoAccrualToggle']").click()
            page.keyboard.press("Escape")

            # Review banner now appears listing yesterday's unchecked Isha prayer
            self.assertFalse(page.locator("#qadaAccrualBanner").is_hidden())
            banner_text = page.locator("#qadaAccrualSummary").text_content() or ""
            self.assertIn("العشاء", banner_text)
            self.assertIn(yesterday_key, banner_text)

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "qada_tracker_banner_360_light.png"), full_page=False)

            # Confirm adds 1 to isha and hides banner
            page.locator("#qadaAccrualConfirmBtn").click()
            self.assertTrue(page.locator("#qadaAccrualBanner").is_hidden())
            self.assertEqual(page.locator("#qadaSummaryPrayersVal").text_content(), "الصلوات: 166")

            # Reloading does not double-count or reshow banner
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#trackerQadaSummaryCard")
            self.assertTrue(page.locator("#qadaAccrualBanner").is_hidden())
            self.assertEqual(page.locator("#qadaSummaryPrayersVal").text_content(), "الصلوات: 166")

            # Dark mode screenshot of modal
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
            page.locator("#openQadaModalBtn").click()
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "qada_modal_360_dark.png"), full_page=False)

            self.assertEqual(console_errors, [], f"Unexpected page errors: {console_errors}")
            browser.close()


if __name__ == "__main__":
    unittest.main()
