#!/usr/bin/env python3
"""End-to-end Playwright tests for the unified location & calculation settings hub."""

import argparse
import functools
import http.server
import json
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


class LocationCalcHubE2ETests(unittest.TestCase):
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
                window.__geoCalls = 0;
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(_s, e) {
                            window.__geoCalls += 1;
                            if (typeof e === 'function') e({ code: 1, message: 'denied' });
                        }
                    }
                });
            })();"""
        )
        if init_script:
            page.add_init_script(init_script)
        return context, page, page_errors

    def test_hero_displays_location_and_method_and_hub_tabs_switch_cleanly_at_360px(self):
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            page.wait_for_selector("#heroMethodBtn")
            page.wait_for_selector("#worshipSections .w-card")

            # Zero geolocation calls on startup
            self.assertEqual(page.evaluate("() => window.__geoCalls"), 0)

            # Hero always displays both active location and calculation method summary
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "العمارة (افتراضي)")
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content().strip())

            # Zero horizontal overflow at 360px
            overflow = page.evaluate(
                """() => ({
                    doc: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    hero: document.getElementById('heroClockWrap').scrollWidth > document.getElementById('heroClockWrap').clientWidth
                })"""
            )
            self.assertFalse(overflow["doc"], f"Document overflow at 360px: {overflow}")
            self.assertFalse(overflow["hero"], f"Hero overflow at 360px: {overflow}")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_01_hero_360_light.png"))

            # Open unified hub from #headerBrandLocBtn -> simplified Location tab with collapsed details disclosure
            page.locator("#headerBrandLocBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#hubTabLocation").get_attribute("aria-selected"), "true")
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "false")
            self.assertEqual(page.locator("#locCalcMethodInfo").count(), 0)
            self.assertEqual(page.locator("#locSwitchToCalcBtn").count(), 0)
            self.assertFalse(page.locator("#locDetailsDisclosure").evaluate("el => el.open"))
            self.assertTrue(page.locator("#locPrivacyNotice").is_hidden())
            self.assertTrue(page.locator("#locCurrentCoords").is_hidden())
            self.assertTrue(page.locator("#locCurrentTz").is_hidden())

            # Visible modal text contains no Nominatim, OpenStreetMap, Tehran, raw coords, or IANA timezone
            modal_visible_text = page.locator("#modalDialog").inner_text()
            self.assertNotIn("Nominatim", modal_visible_text)
            self.assertNotIn("OpenStreetMap", modal_visible_text)
            self.assertNotIn("Tehran", modal_visible_text)
            self.assertIsNone(re.search(r"-?\d+\.\d{2,},\s*-?\d+\.\d{2,}", modal_visible_text), f"Unexpected coords in default Location tab: {modal_visible_text}")
            self.assertIsNone(re.search(r"\b(?:Asia|Europe|America|Africa|Australia|Pacific|Etc)/[A-Za-z_+-]+\b", modal_visible_text), f"Unexpected IANA tz in default Location tab: {modal_visible_text}")

            # Expanding details disclosure reveals coords, timezone, privacy notice, and toggle
            page.locator("#locDetailsDisclosure > summary").click()
            self.assertTrue(page.locator("#locDetailsDisclosure").evaluate("el => el.open"))
            self.assertFalse(page.locator("#locPrivacyNotice").is_hidden())
            self.assertTrue(page.locator("#locOnlineGeocodeToggle").is_checked())
            self.assertFalse(page.locator("#locCurrentCoords").is_hidden())
            page.locator("#locDetailsDisclosure > summary").click()

            dlg_overflow = page.evaluate(
                """() => {
                    const dlg = document.getElementById('modalDialog');
                    return dlg.scrollWidth > dlg.clientWidth;
                }"""
            )
            self.assertFalse(dlg_overflow, "Location tab dialog overflow at 360px")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_02_location_tab_360_light.png"))

            # Switch to Calculation tab inside the same hub dialog
            page.locator("#hubTabCalc").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")
            self.assertEqual(page.locator("#hubTabLocation").get_attribute("aria-selected"), "false")
            self.assertEqual(page.locator("#dlgTitle").text_content().strip(), "إعدادات حساب أوقات الصلاة")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_03_calc_tab_360_light.png"))

            # Change method to NorthAmerica + SeventhOfTheNight and save
            page.locator("#calcMethodSelect").select_option("NorthAmerica")
            page.locator("#calcHighLatSelect").select_option("SeventhOfTheNight")
            page.locator("#calcSaveBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # Hero method badge updates immediately and persists in mafatih_location_settings
            self.assertIn("ISNA", page.locator("#heroMethodText").text_content())
            unified = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location_settings'))")
            self.assertEqual(unified["method"], "NorthAmerica")
            self.assertEqual(unified["highLatitudeRule"], "SeventhOfTheNight")

            # Click heroMethodBtn directly -> opens hub on Calculation tab
            page.locator("#heroMethodBtn").click()
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")
            # Click location chip inside calc preview -> switches to Location tab (when clean)
            page.locator("#calcSwitchToLocBtn").click()
            self.assertEqual(page.locator("#hubTabLocation").get_attribute("aria-selected"), "true")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_online_search_timezone_and_privacy_toggle_blocks_external_requests(self):
        ctx, page, errors = self._new_page(viewport={"width": 360, "height": 800})
        nominatim_calls = []

        def handle_nominatim(route):
            nominatim_calls.append(route.request.url)
            payload = [
                {
                    "place_id": 7701,
                    "lat": "53.4808",
                    "lon": "-2.2426",
                    "display_name": "مانشستر، المملكة المتحدة",
                    "address": {"city": "مانشستر", "country": "المملكة المتحدة"},
                }
            ]
            route.fulfill(
                status=200,
                content_type="application/json; charset=utf-8",
                body=json.dumps(payload, ensure_ascii=False),
            )

        page.route("https://nominatim.openstreetmap.org/search*", handle_nominatim)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")

            # Open hub, wait for lazy cities load, expand details disclosure, disable online geocoding toggle
            page.locator("#locationPillBtn").click()
            page.wait_for_function("() => state.citiesLoaded === true")
            page.locator("#locDetailsDisclosure > summary").click()
            page.locator('label[for="locOnlineGeocodeToggle"]').click()
            self.assertFalse(page.locator("#locOnlineGeocodeToggle").is_checked())
            page.locator("#locSearchInput").fill("Manchester")
            page.wait_for_timeout(700)
            self.assertEqual(len(nominatim_calls), 0, "Expected 0 Nominatim calls when privacy toggle is disabled")
            self.assertFalse(page.locator("#locOfflineNotice").is_hidden())

            # Re-enable online geocoding toggle -> remote search resolves Arabic label + coords + Europe/London tz
            page.locator('label[for="locOnlineGeocodeToggle"]').click()
            self.assertTrue(page.locator("#locOnlineGeocodeToggle").is_checked())
            page.wait_for_selector('#locRemoteList .loc-item[data-place-id="7701"]', timeout=4000)
            self.assertEqual(len(nominatim_calls), 1)
            item = page.locator('#locRemoteList .loc-item[data-place-id="7701"]')
            self.assertEqual(item.get_attribute("data-tz"), "Europe/London")
            self.assertIn("Europe/London", item.text_content())

            item.click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "مانشستر")

            unified = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location_settings'))")
            self.assertEqual(unified["cityAr"], "مانشستر")
            self.assertEqual(unified["tz"], "Europe/London")
            self.assertEqual(unified["source"], "nominatim")
            self.assertEqual(unified["onlineGeocodingEnabled"], True)

            # Reload and verify persistence + dark mode screenshot
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "مانشستر")
            page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'dark'); }")
            page.locator("#locationPillBtn").click()
            page.locator("#locDetailsDisclosure > summary").click()
            self.assertEqual(page.locator("#locCurrentTz").text_content().strip(), "Europe/London")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_04_location_tab_360_dark.png"))
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_mobile_390x844_search_position_dirty_guard_and_live_undo(self):
        ctx, page, errors = self._new_page(viewport={"width": 390, "height": 844})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            page.wait_for_selector("#heroMethodBtn")

            # 1. Location tab at 390x844: #locSearchInput above y=280px, collapsed details, no Nominatim jargon, no overflow
            page.locator("#locationPillBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            search_box = page.locator("#locSearchInput").bounding_box()
            self.assertIsNotNone(search_box)
            self.assertLess(search_box["y"], 280, f"Expected #locSearchInput above y=280px, got {search_box}")
            self.assertTrue(page.locator("#locCurrentCoords").is_hidden())
            self.assertTrue(page.locator("#locCurrentTz").is_hidden())
            self.assertNotIn("Nominatim", page.locator("#modalDialog").inner_text())
            self.assertFalse(
                page.evaluate("() => document.getElementById('modalDialog').scrollWidth > document.getElementById('modalDialog').clientWidth"),
                "Location tab dialog overflow at 390px"
            )

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_05_location_390x844.png"))

            # 2. Switch to Calc tab, make unsaved edits, verify dirty-state guard on #hubTabLocation, #calcSwitchToLocBtn, #dlgCloseBtn, #modalScrim, and Escape
            page.locator("#hubTabCalc").click()
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")
            page.locator("#calcMethodSelect").select_option("Egyptian")

            # Intercept #hubTabLocation
            page.locator("#hubTabLocation").click()
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")
            self.assertFalse(
                page.evaluate("() => document.getElementById('modalDialog').scrollWidth > document.getElementById('modalDialog').clientWidth"),
                "Dirty guard banner overflow at 390px"
            )

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_06_dirty_guard_390x844.png"))

            # Keep editing dismisses banner and stays on Calc tab
            page.locator("#calcDirtyKeepBtn").click()
            self.assertTrue(page.locator("#calcDirtyGuard").is_hidden())
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")

            # Intercept #calcSwitchToLocBtn, then Escape dismisses banner without closing modal
            page.locator("#calcSwitchToLocBtn").click()
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            page.keyboard.press("Escape")
            self.assertTrue(page.locator("#calcDirtyGuard").is_hidden())
            self.assertFalse(page.locator("#modalRoot").is_hidden())

            # Intercept #dlgCloseBtn
            page.locator("#dlgCloseBtn").click()
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            page.locator("#calcDirtyKeepBtn").click()

            # Intercept #modalScrim click -> Discard and continue closes modal without persisting
            page.locator("#modalScrim").click(position={"x": 5, "y": 5}, force=True)
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            page.locator("#calcDirtyDiscardBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content())

            # 3. Validation failure on Save and continue keeps user on Calculation tab with inline error
            page.locator("#heroMethodBtn").click()
            page.locator("#calcMethodSelect").select_option("Other")
            page.locator("#calcFajrAngle").fill("45")
            page.locator("#hubTabLocation").click()
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            page.locator("#calcDirtySaveBtn").click()
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "true")
            self.assertFalse(page.locator("#calcValidationError").is_hidden())
            self.assertEqual(page.locator("#calcFajrAngle").get_attribute("aria-invalid"), "true")

            # Fix angle, trigger guard via #hubTabLocation, select Save and continue -> persists and switches to Location tab
            page.locator("#calcFajrAngle").fill("17.5")
            page.locator("#hubTabLocation").click()
            self.assertFalse(page.locator("#calcDirtyGuard").is_hidden())
            page.locator("#calcDirtySaveBtn").click()
            self.assertEqual(page.locator("#hubTabLocation").get_attribute("aria-selected"), "true")
            unified = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location_settings'))")
            self.assertEqual(unified["method"], "Other")
            self.assertEqual(unified["customAngles"]["fajr"], 17.5)
            self.assertIn("17.5", page.locator("#heroMethodText").text_content())

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_07_undo_toast_390x844.png"))

            # 4. Click Undo in save toast -> restores Jafari immediately
            self.assertFalse(page.locator("#snack").is_hidden())
            self.assertFalse(page.locator("#snackActionBtn").is_hidden())
            page.locator("#snackActionBtn").click()
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content())
            restored = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location_settings'))")
            self.assertEqual(restored["method"], "Jafari")

            # 5. Save NorthAmerica, reopen Calc tab, click Reset, then Undo in reset toast -> restores NorthAmerica
            page.locator("#hubTabCalc").click()
            page.locator("#calcMethodSelect").select_option("NorthAmerica")
            page.locator("#calcSaveBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertIn("ISNA", page.locator("#heroMethodText").text_content())

            page.locator("#heroMethodBtn").click()
            page.locator("#calcResetBtn").click()
            self.assertIn("الجعفري", page.locator("#heroMethodText").text_content())
            self.assertFalse(page.locator("#snackActionBtn").is_hidden())
            page.locator("#snackActionBtn").click()
            self.assertIn("ISNA", page.locator("#heroMethodText").text_content())
            self.assertEqual(page.locator("#calcMethodSelect").input_value(), "NorthAmerica")
        finally:
            self.assertEqual(errors, [])
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    LocationCalcHubE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
