#!/usr/bin/env python3
"""End-to-end Playwright tests for the unified location & calculation settings hub."""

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

            # Open unified hub from #gpsBtn -> Location tab with privacy notice & Calc tab trigger
            page.locator("#gpsBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#hubTabLocation").get_attribute("aria-selected"), "true")
            self.assertEqual(page.locator("#hubTabCalc").get_attribute("aria-selected"), "false")
            self.assertFalse(page.locator("#locPrivacyNotice").is_hidden())
            self.assertTrue(page.locator("#locOnlineGeocodeToggle").is_checked())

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
            # Click location chip inside calc preview -> switches to Location tab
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
            page.wait_for_function("() => state.citiesLoaded === true")

            # Open hub, disable online geocoding toggle -> zero external requests sent
            page.locator("#locationPillBtn").click()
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
            page.locator("#themeBtn").click()
            page.locator("#locationPillBtn").click()
            self.assertEqual(page.locator("#locCurrentTz").text_content().strip(), "Europe/London")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "hub_04_location_tab_360_dark.png"))
        finally:
            self.assertEqual(errors, [])
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    LocationCalcHubE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
