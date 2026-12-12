#!/usr/bin/env python3
"""Playwright E2E tests for the Material 3 moon-sighting dialog and external lunar month table."""

import argparse
import functools
import http.server
import os
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCREENSHOT_DIR = None


class QuietStaticHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, format, *args):
        pass


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


class HijriDialogE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(QuietStaticHandler, directory=str(ROOT))
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}/index.html"

        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-setuid-sandbox"],
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def _new_page(self, viewport=None, block_sw=False):
        ctx = self.browser.new_context(
            viewport=viewport or {"width": 390, "height": 844},
            service_workers="block" if block_sw else "allow",
        )
        page = ctx.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        return ctx, page, page_errors

    def test_dialog_presets_custom_offset_reset_and_screenshots(self):
        ctx, page, page_errors = self._new_page(viewport={"width": 390, "height": 844}, block_sw=True)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.hijri !== null", timeout=15000)

            initial_label = page.locator("#hijriDateLabel").inner_text().strip()
            self.assertTrue(page.locator("#hijriOffsetBadge").is_hidden())

            # Tap 1: open Material 3 moon-sighting dialog from header Hijri pill
            page.locator("#hijriOffsetBtn").click()
            page.wait_for_selector("#hijriAdjustDialog", state="visible", timeout=5000)
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#hijriDlgAutoDate").inner_text().strip(), initial_label)
            self.assertEqual(page.locator("#hijriDlgPreviewDate").inner_text().strip(), initial_label)

            # Tap 2: apply +1 day preset in 2 taps total
            page.locator('#hijriAdjustDialog [data-hijri-preset="1"]').click()
            shifted_label = page.locator("#hijriDateLabel").inner_text().strip()
            self.assertNotEqual(shifted_label, initial_label)
            self.assertEqual(page.locator("#hijriDlgPreviewDate").inner_text().strip(), shifted_label)
            self.assertFalse(page.locator("#hijriOffsetBadge").is_hidden())
            self.assertEqual(page.locator("#hijriOffsetBadge").inner_text().strip(), "+1")
            self.assertEqual(page.evaluate("() => localStorage.getItem('mafatih_hijri_offset')"), "1")
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_hijri_override')"))

            if SCREENSHOT_DIR:
                page.screenshot(path=str(Path(SCREENSHOT_DIR) / "hijri-dialog-mobile.png"), full_page=False)

            # Custom offset (+2) updates live preview before applying
            page.locator("#hijriCustomIncBtn").click()
            preview_plus2 = page.locator("#hijriDlgPreviewDate").inner_text().strip()
            self.assertNotEqual(preview_plus2, shifted_label)
            self.assertEqual(page.locator("#hijriCustomOffsetInput").input_value(), "2")

            # Confirm applies +2 and closes dialog
            page.locator("#hijriDlgApplyBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#hijriDateLabel").inner_text().strip(), preview_plus2)
            self.assertEqual(page.locator("#hijriOffsetBadge").inner_text().strip(), "+2")

            if SCREENSHOT_DIR:
                page.screenshot(path=str(Path(SCREENSHOT_DIR) / "hijri-header-active-mobile.png"), full_page=False)

            # Verify 1-tap inline reset button in .hijri-bar clears offset immediately
            self.assertFalse(page.locator("#hijriBarResetBtn").is_hidden())
            page.locator("#hijriBarResetBtn").click()
            self.assertEqual(page.locator("#hijriDateLabel").inner_text().strip(), initial_label)
            self.assertTrue(page.locator("#hijriOffsetBadge").is_hidden())
            self.assertTrue(page.locator("#hijriBarResetBtn").is_hidden())
            self.assertEqual(page.evaluate("() => localStorage.getItem('mafatih_hijri_offset')"), "0")
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_hijri_override')"))

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

    def test_failed_hijri_months_json_falls_back_cleanly_with_zero_errors(self):
        ctx, page, page_errors = self._new_page(viewport={"width": 1280, "height": 800}, block_sw=True)
        try:
            page.route("**/data/hijri_months.json", lambda route: route.abort("failed"))
            page.goto(self.base_url, wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.hijri !== null", timeout=15000)

            # Verify Intl Umm al-Qura engine resolves month lengths accurately even when hijri_months.json fails
            info = page.evaluate("""() => ({
                engine: HIJRI_CONFIG.calendarEngine,
                source: HIJRI_CONFIG.tableSource,
                len1448_7: monthLen(1448, 7),
                len1450_12: monthLen(1450, 12),
                len1451_12: monthLen(1451, 12),
                label: document.getElementById('hijriDateLabel').textContent.trim()
            })""")
            self.assertEqual(info["engine"], "islamic-umalqura")
            self.assertEqual(info["source"], "embedded")
            self.assertEqual(info["len1448_7"], 30)
            self.assertIn(info["len1450_12"], (29, 30))
            self.assertIn(info["len1451_12"], (29, 30))
            self.assertTrue(len(info["label"]) > 4)

            if SCREENSHOT_DIR:
                page.locator("#hijriOffsetBtn").click()
                page.wait_for_selector("#hijriAdjustDialog", state="visible", timeout=5000)
                page.screenshot(path=str(Path(SCREENSHOT_DIR) / "hijri-dialog-desktop.png"), full_page=False)

            self.assertEqual(page_errors, [], f"Unexpected page errors when hijri_months.json fails: {page_errors}")
        finally:
            ctx.close()

    def test_external_hijri_months_json_loads_successfully(self):
        ctx, page, page_errors = self._new_page(viewport={"width": 360, "height": 800}, block_sw=True)
        try:
            page.goto(self.base_url, wait_until="domcontentloaded")
            page.wait_for_function("() => typeof HIJRI_CONFIG !== 'undefined' && HIJRI_CONFIG.tableSource === 'external'", timeout=15000)
            info = page.evaluate("""() => ({
                engine: HIJRI_CONFIG.calendarEngine,
                version: HIJRI_CONFIG.tableVersion,
                source: HIJRI_CONFIG.tableSource,
                len1448_7: monthLen(1448, 7),
                len1450_12: monthLen(1450, 12),
                len1452_12: monthLen(1452, 12),
                overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
            })""")
            self.assertEqual(info["engine"], "islamic-umalqura")
            self.assertEqual(info["source"], "external")
            self.assertGreaterEqual(info["version"], 1)
            self.assertEqual(info["len1448_7"], 30)
            self.assertIn(info["len1450_12"], (29, 30))
            self.assertIn(info["len1452_12"], (29, 30))
            self.assertFalse(info["overflow"], "Header/page must not overflow horizontally at 360px")
            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()

    def test_fallback_engine_when_intl_umalqura_unsupported(self):
        ctx, page, page_errors = self._new_page(viewport={"width": 390, "height": 844}, block_sw=True)
        try:
            page.add_init_script("""
                const OrigDTF = Intl.DateTimeFormat;
                Intl.DateTimeFormat = function(locales, options) {
                  if (typeof locales === "string" && locales.includes("islamic-umalqura")) {
                    return {
                      resolvedOptions: () => ({ calendar: "gregory", numberingSystem: "latn", timeZone: "UTC" }),
                      formatToParts: () => []
                    };
                  }
                  return new OrigDTF(locales, options);
                };
            """)
            page.goto(self.base_url, wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.hijri !== null", timeout=15000)
            info = page.evaluate("""() => ({
                engine: HIJRI_CONFIG.calendarEngine,
                supported: HIJRI_INTL.supported,
                len1450_12: monthLen(1450, 12),
                len1451_12: monthLen(1451, 12),
                label: document.getElementById('hijriDateLabel').textContent.trim()
            })""")
            self.assertEqual(info["engine"], "tabular")
            self.assertFalse(info["supported"])
            self.assertEqual(info["len1450_12"], 30)
            self.assertEqual(info["len1451_12"], 29)
            self.assertTrue(len(info["label"]) > 4)
            self.assertEqual(page_errors, [], f"Unexpected page errors in fallback mode: {page_errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    SCREENSHOT_DIR = args.screenshot_dir
    if SCREENSHOT_DIR:
        os.makedirs(SCREENSHOT_DIR, exist_ok=True)
    unittest.main(argv=[os.path.basename(__file__)] + remaining, verbosity=2)
