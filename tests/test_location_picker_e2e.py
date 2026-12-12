#!/usr/bin/env python3
"""End-to-end Playwright tests for offline city catalog and manual coordinate picker."""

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


class LocationPickerE2ETests(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.server, cls.base_url = start_static_server(REPO_ROOT)
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def _new_page(self, viewport=None, denied_gps=True, init_script=None):
        context = self.browser.new_context(
            viewport=viewport or {"width": 375, "height": 812},
            locale="ar-IQ",
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        if denied_gps:
            page.add_init_script(
                """(() => {
                    Object.defineProperty(navigator, 'geolocation', {
                        configurable: true,
                        value: {
                            getCurrentPosition(_success, error) {
                                if (typeof error === 'function') {
                                    error({ code: 1, message: 'User denied Geolocation' });
                                }
                            }
                        }
                    });
                })();"""
            )
        if init_script:
            page.add_init_script(init_script)
        return context, page, page_errors

    def test_fresh_user_default_pill_and_375px_no_overflow(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            page.wait_for_selector("#worshipSections .w-card")

            pill_text = page.locator("#locationPillText").text_content().strip()
            self.assertEqual(pill_text, "العمارة (افتراضي)")

            # Check 375px top app bar does not overflow horizontally
            overflow = page.evaluate(
                """() => {
                    const bar = document.getElementById('appBar');
                    return {
                        docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        barOverflow: bar.scrollWidth > bar.clientWidth
                    };
                }"""
            )
            self.assertFalse(overflow["docOverflow"], f"Document overflow at 375px: {overflow}")
            self.assertFalse(overflow["barOverflow"], f"App bar overflow at 375px: {overflow}")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_01_default_mobile_375.png"))
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_search_select_city_updates_times_and_persists_reload(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            page.wait_for_function("() => state.citiesLoaded === true")

            dhuhr_before = page.locator('#worshipSections .w-card[data-station-id="dhuhr"] .w-time-badge').text_content()

            # Open dialog via location pill
            page.locator("#locationPillBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#dlgTitle").text_content().strip(), "اختيار الموقع الجغرافي")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_02_picker_dialog_light.png"))

            # Search with Arabic diacritics
            page.locator("#locSearchInput").fill("بَغْدَاد")
            self.assertGreaterEqual(page.locator('#locCityList .loc-item[data-city-id="baghdad"]').count(), 1)

            # Search with Latin alias
            page.locator("#locSearchInput").fill("London")
            london_item = page.locator('#locCityList .loc-item[data-city-id="london"]')
            self.assertEqual(london_item.count(), 1)

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_03_search_london.png"))

            # Select London
            london_item.click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "لندن")

            dhuhr_after = page.locator('#worshipSections .w-card[data-station-id="dhuhr"] .w-time-badge').text_content()
            self.assertNotEqual(dhuhr_before, dhuhr_after, "Expected prayer times to update after selecting London")

            # Verify structured persistence in localStorage
            saved = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_coords'))")
            self.assertEqual(saved["cityAr"], "لندن")
            self.assertEqual(saved["source"], "catalog")

            # Reload and verify persistence
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "لندن")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_04_selected_london_mobile.png"))
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_gps_button_opens_dialog_and_gps_failure_focuses_search(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812}, denied_gps=True)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#gpsBtn")

            # Tap #gpsBtn -> opens location picker dialog
            page.locator("#gpsBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#dlgTitle").text_content().strip(), "اختيار الموقع الجغرافي")

            # Trigger GPS inside dialog when denied -> inline error + focus search input + dialog stays open
            page.locator("#locGpsBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#locGpsError").is_hidden())
            self.assertTrue(page.locator("#locGpsError").text_content().strip())
            focused_id = page.evaluate("() => document.activeElement?.id")
            self.assertEqual(focused_id, "locSearchInput")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_manual_coordinates_validation_and_save_dark_mode(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")

            # Switch to dark mode for visual verification too
            page.locator("#themeBtn").click()
            page.locator("#locationPillBtn").click()

            # Expand manual coordinates
            page.locator("#locManualDetails summary").click()

            # Out-of-range latitude blocks save with inline Arabic error
            page.locator("#locLatInput").fill("95.5")
            page.locator("#locLngInput").fill("44.3")
            page.locator("#locManualSaveBtn").click()
            self.assertFalse(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#locManualError").is_hidden())
            self.assertEqual(page.locator("#locLatInput").get_attribute("aria-invalid"), "true")

            if self.screenshot_dir:
                page.locator("#locManualError").scroll_into_view_if_needed()
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_05_manual_validation_dark.png"))

            # Valid coordinates + custom Arabic label save cleanly
            page.locator("#locLatInput").fill("32.0298")
            page.locator("#locLngInput").fill("44.4008")
            page.locator("#locLabelInput").fill("قريتي")
            page.locator("#locManualSaveBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "قريتي")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_legacy_coords_migration_on_load(self):
        legacy_script = """(() => {
            localStorage.setItem('mafatih_coords', JSON.stringify({ lat: 33.3152, lng: 44.3661 }));
            localStorage.setItem('mafatih_coords_source', 'gps');
        })();"""
        ctx, page, errors = self._new_page(init_script=legacy_script)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_function("() => state.citiesLoaded === true")
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "بغداد")
            migrated = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_coords'))")
            self.assertEqual(migrated["cityAr"], "بغداد")
            self.assertEqual(migrated["countryAr"], "العراق")
            self.assertEqual(migrated["source"], "gps")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_location_change_updates_hijri_maghrib_rollover_and_calendar(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_function("() => state.citiesLoaded === true")

            # Set a fixed UTC time where Maghrib has passed in Amarah (47E) but NOT in London (0W)
            # On 2026-12-12, Amarah Maghrib is ~14:15 UTC, London Maghrib is ~16:15 UTC.
            result = page.evaluate(
                """() => {
                    const RealDate = Date;
                    const fixedMs = Date.UTC(2026, 11, 12, 15, 0, 0);
                    class FakeDate extends RealDate {
                        constructor(...args) {
                            if (args.length === 0) super(fixedMs);
                            else super(...args);
                        }
                        static now() { return fixedMs; }
                    }
                    window.Date = FakeDate;
                    try {
                        applyLocationUpdate({ lat: 31.8356, lng: 47.1449, cityAr: "العمارة", countryAr: "العراق", source: "catalog" });
                        const amarahHijri = document.getElementById("hijriDateLabel").textContent.trim();
                        const amarahCalToday = document.querySelector("#calGrid .cal-cell.today .h-num")?.textContent?.trim();

                        applyLocationUpdate({ lat: 51.5074, lng: -0.1278, cityAr: "لندن", countryAr: "المملكة المتحدة", source: "catalog" });
                        const londonHijri = document.getElementById("hijriDateLabel").textContent.trim();
                        const londonCalToday = document.querySelector("#calGrid .cal-cell.today .h-num")?.textContent?.trim();

                        return { amarahHijri, amarahCalToday, londonHijri, londonCalToday };
                    } finally {
                        window.Date = RealDate;
                    }
                }"""
            )
            self.assertNotEqual(
                result["amarahHijri"],
                result["londonHijri"],
                f"Expected Hijri date to differ across Maghrib rollover: {result}",
            )
            self.assertNotEqual(
                result["amarahCalToday"],
                result["londonCalToday"],
                f"Expected calendar today cell to update with Hijri rollover: {result}",
            )
        finally:
            self.assertEqual(errors, [])
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    LocationPickerE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
