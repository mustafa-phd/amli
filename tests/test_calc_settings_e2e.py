#!/usr/bin/env python3
"""End-to-end Playwright tests for the prayer calculation settings dialog."""

import argparse
import functools
import http.server
import json
import os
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


class CalcSettingsE2ETests(unittest.TestCase):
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

    def _new_page(self, viewport=None, init_script=None):
        context = self.browser.new_context(
            viewport=viewport or {"width": 360, "height": 800},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.add_init_script(
            """(() => {
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(_s, e) {
                            if (typeof e === 'function') e({ code: 1, message: 'denied' });
                        }
                    }
                });
            })();"""
        )
        if init_script:
            page.add_init_script(init_script)
        return context, page, page_errors

    def test_dialog_triggers_and_360px_layout_light_and_dark(self):
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#calcSettingsBtn")
            page.wait_for_selector("#heroMethodBtn")
            page.wait_for_selector("#worshipSections .w-card")
            self.assertEqual(page.locator("#calcMethodSummaryBtn").count(), 0)

            # Verify zero horizontal overflow at 360px on main view
            overflow_main = page.evaluate(
                """() => {
                    const bar = document.getElementById('appBar');
                    return {
                        doc: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        bar: bar.scrollWidth > bar.clientWidth
                    };
                }"""
            )
            self.assertFalse(overflow_main["doc"], f"Doc overflow at 360px: {overflow_main}")
            self.assertFalse(overflow_main["bar"], f"AppBar overflow at 360px: {overflow_main}")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "calc_01_main_360_light.png"))

            # Open from header button
            page.locator("#calcSettingsBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#calcMethodSelect option").count(), 14)
            self.assertEqual(page.locator("#calcHighLatSelect option").count(), 4)
            self.assertEqual(page.locator("#calcMadhabSelect option").count(), 2)
            self.assertEqual(page.locator("#calcPreviewGrid .calc-preview-item").count(), 6)

            overflow_dlg = page.evaluate(
                """() => {
                    const dlg = document.getElementById('modalDialog');
                    return {
                        doc: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        dlg: dlg.scrollWidth > dlg.clientWidth
                    };
                }"""
            )
            self.assertFalse(overflow_dlg["doc"], f"Dialog doc overflow at 360px: {overflow_dlg}")
            self.assertFalse(overflow_dlg["dlg"], f"Dialog overflow at 360px: {overflow_dlg}")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "calc_02_dialog_360_light.png"))

            # Close and switch to dark theme, then open from hero method pill
            page.locator("#calcCancelBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            page.locator("#themeBtn").click()
            self.assertEqual(page.locator("html").get_attribute("data-theme"), "dark")

            page.locator("#heroMethodBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            # Select Other so custom angle inputs are visible in dark screenshot too
            page.locator("#calcMethodSelect").select_option("Other")
            self.assertFalse(page.locator("#calcCustomAnglesSection").is_hidden())

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "calc_03_dialog_360_dark_custom.png"))
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_preset_offsets_live_preview_persist_and_reset(self):
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")

            fajr_default = page.locator('#worshipSections .w-card[data-station-id="subh"] .w-time-badge').text_content().strip()

            page.locator("#heroMethodBtn").click()
            preview_before = page.locator("#calcPreview_fajr").text_content().strip()

            # Switch to NorthAmerica (ISNA) and apply offsets fajr=-2, maghrib=+3
            page.locator("#calcMethodSelect").select_option("NorthAmerica")
            preview_isna = page.locator("#calcPreview_fajr").text_content().strip()
            self.assertNotEqual(preview_before, preview_isna)

            page.locator("#calcOffset_fajr").fill("-2")
            page.locator("#calcOffset_maghrib").fill("3")
            preview_after_offset = page.locator("#calcPreview_fajr").text_content().strip()
            self.assertNotEqual(preview_isna, preview_after_offset)

            page.locator("#calcSaveBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#snack").is_hidden())

            # Hero method pill and worship card updated immediately
            hero_method_text = page.locator("#heroMethodText").text_content()
            self.assertIn("ISNA", hero_method_text)
            self.assertIn("تعديل 2", hero_method_text)
            fajr_updated = page.locator('#worshipSections .w-card[data-station-id="subh"] .w-time-badge').text_content().strip()
            self.assertNotEqual(fajr_default, fajr_updated)

            # Reload and verify persistence
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")
            self.assertIn("ISNA", page.locator("#heroMethodText").text_content())
            fajr_reloaded = page.locator('#worshipSections .w-card[data-station-id="subh"] .w-time-badge').text_content().strip()
            self.assertEqual(fajr_updated, fajr_reloaded)

            # Open dialog and click Reset
            page.locator("#calcSettingsBtn").click()
            page.locator("#calcResetBtn").click()
            self.assertEqual(page.locator("#calcMethodSelect").input_value(), "Jafari")
            self.assertEqual(page.locator("#calcHighLatSelect").input_value(), "recommended")
            self.assertEqual(page.locator("#calcMadhabSelect").input_value(), "Shafi")
            self.assertEqual(page.locator("#calcOffset_fajr").input_value(), "0")
            self.assertEqual(page.locator("#calcOffset_maghrib").input_value(), "0")

            page.locator("#calcCancelBtn").click()
            fajr_reset = page.locator('#worshipSections .w-card[data-station-id="subh"] .w-time-badge').text_content().strip()
            self.assertEqual(fajr_reset, fajr_default)
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content())
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_corrupted_localstorage_and_high_latitude_recommended(self):
        init_js = """
            localStorage.setItem('mafatih_calc_settings', '{corrupted-json!!!');
            localStorage.setItem('mafatih_coords', JSON.stringify({
                lat: 59.3293,
                lng: 18.0686,
                cityAr: 'ستوكهولم',
                countryAr: 'السويد',
                source: 'manual'
            }));
        """
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800}, init_script=init_js)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")

            # Fallback to Jafari default with zero errors
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content())

            # Verify valid non-NaN prayer times at 59.33 deg latitude in June
            check = page.evaluate(
                """() => {
                    const june21 = new Date(2026, 5, 21, 12, 0, 0);
                    const { pt } = getBaseTimes(june21);
                    const coords = new adhan.Coordinates(59.3293, 18.0686);
                    const params = buildAdhanParameters(coords, state.calcSettings);
                    return {
                        rule: params.highLatitudeRule,
                        expectedRule: adhan.HighLatitudeRule.recommended(coords),
                        fajrValid: !isNaN(pt.fajr.getTime()),
                        ishaValid: !isNaN(pt.isha.getTime()),
                        maghribValid: !isNaN(pt.maghrib.getTime())
                    };
                }"""
            )
            self.assertEqual(check["rule"], check["expectedRule"])
            self.assertTrue(check["fajrValid"])
            self.assertTrue(check["ishaValid"])
            self.assertTrue(check["maghribValid"])
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_maghrib_offset_updates_post_maghrib_hijri_rollover(self):
        # Fix Date to 2 minutes before default Maghrib on 2026-12-12 in Amarah
        # so shifting Maghrib by -10 min triggers immediate Hijri date rollover!
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#hijriDateLabel")

            result = page.evaluate(
                """() => {
                    const baseDay = new Date(2026, 11, 12, 12, 0, 0);
                    const maghribDefault = getBaseTimes(baseDay).pt.maghrib;
                    const twoMinBefore = new Date(maghribDefault.getTime() - 2 * 60000);
                    const hijriBefore = computeAutoHijriDate(twoMinBefore);

                    applyCalcSettingsUpdate({
                        ...cloneDefaultCalcSettings(),
                        adjustments: { fajr: 0, sunrise: 0, dhuhr: 0, asr: 0, maghrib: -10, isha: 0 }
                    });
                    const hijriAfter = computeAutoHijriDate(twoMinBefore);
                    return { beforeDay: hijriBefore.day, afterDay: hijriAfter.day };
                }"""
            )
            self.assertEqual(result["afterDay"], result["beforeDay"] + 1)
        finally:
            self.assertEqual(errors, [])
            ctx.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    CalcSettingsE2ETests.screenshot_dir = args.screenshot_dir
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(CalcSettingsE2ETests)
    runner = unittest.TextTestRunner(verbosity=2)
    res = runner.run(suite)
    raise SystemExit(0 if res.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
