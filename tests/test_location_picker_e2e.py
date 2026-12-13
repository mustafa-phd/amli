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
                    window.__geoCalls = 0;
                    Object.defineProperty(navigator, 'geolocation', {
                        configurable: true,
                        value: {
                            getCurrentPosition(_success, error) {
                                window.__geoCalls += 1;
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

            # Clean load must trigger zero automatic geolocation calls
            geo_calls = page.evaluate("() => window.__geoCalls")
            self.assertEqual(geo_calls, 0, f"Expected 0 geolocation calls on clean load, got {geo_calls}")

            pill_text = page.locator("#locationPillText").text_content().strip()
            self.assertEqual(pill_text, "العمارة (افتراضي)")

            # Unconfirmed-location banner is visible with single primary CTA button
            self.assertFalse(page.locator("#locUnconfirmedBanner").is_hidden())
            self.assertFalse(page.locator("#locBannerPickBtn").is_hidden())
            self.assertEqual(page.locator("#locBannerGpsBtn").count(), 0)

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

        # Also verify desktop viewport shows unconfirmed-location banner with no overflow
        ctx_d, page_d, errors_d = self._new_page(viewport={"width": 1280, "height": 800})
        try:
            page_d.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page_d.wait_for_selector("#locationPillBtn")
            page_d.wait_for_selector("#worshipSections .w-card")
            self.assertEqual(page_d.evaluate("() => window.__geoCalls"), 0)
            self.assertFalse(page_d.locator("#locUnconfirmedBanner").is_hidden())
            doc_overflow = page_d.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth")
            self.assertFalse(doc_overflow, "Document overflow on desktop 1280px")
            if self.screenshot_dir:
                page_d.screenshot(path=os.path.join(self.screenshot_dir, "loc_01b_default_desktop_1280.png"))
        finally:
            self.assertEqual(errors_d, [])
            ctx_d.close()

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

            # Verify active calculation method & angles are shown in plain Arabic
            calc_info = page.locator("#locCalcMethodInfo").text_content()
            self.assertIn("16°", calc_info)
            self.assertIn("4.5°", calc_info)
            self.assertIn("14°", calc_info)
            self.assertIn("طهران", calc_info)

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
            # Unconfirmed-location banner disappears after city selection
            self.assertTrue(page.locator("#locUnconfirmedBanner").is_hidden())

            dhuhr_after = page.locator('#worshipSections .w-card[data-station-id="dhuhr"] .w-time-badge').text_content()
            self.assertNotEqual(dhuhr_before, dhuhr_after, "Expected prayer times to update after selecting London")

            # Verify structured persistence in localStorage under mafatih_location (with IANA tz) and legacy mafatih_coords
            saved = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location'))")
            self.assertEqual(saved["cityAr"], "لندن")
            self.assertEqual(saved["source"], "catalog")
            self.assertEqual(saved["tz"], "Europe/London")

            # Reload and verify persistence
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#locationPillBtn")
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "لندن")
            self.assertTrue(page.locator("#locUnconfirmedBanner").is_hidden())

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

    def test_nominatim_online_search_debounce_throttle_cache_and_select(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        search_calls = []

        def handle_nominatim(route):
            import time
            url = route.request.url
            search_calls.append({"url": url, "ts": time.monotonic()})
            if "q=" in url and ("%D8%B9%D9%84%D9%8A" in url or "ali" in url.lower()):
                payload = [
                    {
                        "place_id": 9001,
                        "lat": "32.4631",
                        "lon": "46.6875",
                        "display_name": "علي الغربي، محافظة ميسان، العراق",
                        "address": {"town": "علي الغربي", "state": "ميسان", "country": "العراق"},
                    }
                ]
            else:
                payload = [
                    {
                        "place_id": 9002,
                        "lat": "32.1667",
                        "lon": "46.0333",
                        "display_name": "الحي، محافظة واسط، العراق",
                        "address": {"town": "الحي", "state": "واسط", "country": "العراق"},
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
            page.locator("#locationPillBtn").click()
            self.assertFalse(page.locator("#locAttribution").is_hidden())

            # Type rapidly: should debounce (400ms) and only fire once for final query
            page.locator("#locSearchInput").fill("عل")
            page.wait_for_timeout(150)
            page.locator("#locSearchInput").fill("علي الغربي")
            self.assertEqual(len(search_calls), 0, "Should wait 400ms debounce before querying Nominatim")

            page.wait_for_selector('#locRemoteList .loc-item[data-place-id="9001"]', timeout=4000)
            self.assertEqual(len(search_calls), 1)
            self.assertIn("format=jsonv2", search_calls[0]["url"])
            self.assertIn("accept-language=ar", search_calls[0]["url"])
            self.assertIn("limit=8", search_calls[0]["url"])

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_06_nominatim_search_results.png"))

            # Second distinct search immediately after -> client-side 1-req/sec throttle
            page.locator("#locSearchInput").fill("قضاء الحي")
            page.wait_for_selector('#locRemoteList .loc-item[data-place-id="9002"]', timeout=4000)
            self.assertEqual(len(search_calls), 2)
            elapsed_ms = (search_calls[1]["ts"] - search_calls[0]["ts"]) * 1000
            self.assertGreaterEqual(elapsed_ms, 950, f"Expected >= 1s throttle between calls, got {elapsed_ms:.0f}ms")

            # Searching "علي الغربي" again -> served from localStorage cache with 0 new network calls
            page.locator("#locSearchInput").fill("علي الغربي")
            page.wait_for_selector('#locRemoteList .loc-item[data-place-id="9001"]', timeout=2000)
            self.assertEqual(len(search_calls), 2, "Expected cached forward search to skip network")

            # Select remote town -> updates pill, closes modal, persists source=nominatim
            page.locator('#locRemoteList .loc-item[data-place-id="9001"]').click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "علي الغربي")
            saved = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_coords'))")
            self.assertEqual(saved["cityAr"], "علي الغربي")
            self.assertEqual(saved["countryAr"], "العراق")
            self.assertEqual(saved["source"], "nominatim")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_nominatim_error_shows_offline_notice_and_uses_embedded_fallback(self):
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812})
        page.route("**/data/cities.json", lambda route: route.abort("failed"))
        page.route(
            "https://nominatim.openstreetmap.org/search*",
            lambda route: route.fulfill(status=429, body="Too Many Requests"),
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_function("() => state.citiesLoaded === true")
            fallback_len = page.evaluate("() => state.cities.length")
            self.assertEqual(fallback_len, 50, "Expected 50-city embedded fallback when cities.json is unavailable")

            page.locator("#locationPillBtn").click()
            page.locator("#locSearchInput").fill("النجف")
            page.wait_for_selector("#locOfflineNotice:not([hidden])", timeout=4000)
            self.assertTrue(page.locator("#locRemoteLoading").is_hidden())

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "loc_07_offline_fallback_notice.png"))

            # Fallback city is still selectable immediately
            najaf_btn = page.locator('#locCityList .loc-item[data-city-id="najaf"]')
            self.assertEqual(najaf_btn.count(), 1)
            najaf_btn.click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.locator("#locationPillText").text_content().strip(), "النجف الأشرف")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

    def test_gps_online_reverse_geocode_and_offline_coord_fallback(self):
        gps_online_script = """(() => {
            Object.defineProperty(navigator, 'geolocation', {
                configurable: true,
                value: {
                    getCurrentPosition(success) {
                        success({ coords: { latitude: 32.4631, longitude: 46.6875 } });
                    }
                }
            });
        })();"""
        ctx, page, errors = self._new_page(viewport={"width": 375, "height": 812}, denied_gps=False, init_script=gps_online_script)
        reverse_calls = []

        def handle_reverse_ok(route):
            reverse_calls.append(route.request.url)
            route.fulfill(
                status=200,
                content_type="application/json; charset=utf-8",
                body=json.dumps(
                    {
                        "place_id": 9100,
                        "lat": "32.4631",
                        "lon": "46.6875",
                        "display_name": "علي الغربي، محافظة ميسان، العراق",
                        "address": {"town": "علي الغربي", "state": "ميسان", "country": "العراق"},
                    },
                    ensure_ascii=False,
                ),
            )

        page.route("https://nominatim.openstreetmap.org/reverse*", handle_reverse_ok)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipOptionsToggle")
            page.locator("#worshipOptionsToggle").click()
            page.wait_for_selector("#qiblaInlineBar")
            page.locator("#qiblaInlineBar").click()
            page.wait_for_function("() => document.getElementById('locationPillText')?.textContent?.trim() === 'علي الغربي'", timeout=5000)
            self.assertGreaterEqual(len(reverse_calls), 1)
            self.assertTrue(page.locator("#locUnconfirmedBanner").is_hidden())
            saved = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location'))")
            self.assertEqual(saved["cityAr"], "علي الغربي")
            self.assertEqual(saved["countryAr"], "العراق")
            self.assertEqual(saved["source"], "gps")
        finally:
            self.assertEqual(errors, [])
            ctx.close()

        # Now verify offline/error reverse geocode degrades to readable coordinate fallback label
        gps_offline_script = """(() => {
            Object.defineProperty(navigator, 'geolocation', {
                configurable: true,
                value: {
                    getCurrentPosition(success) {
                        success({ coords: { latitude: 35.1234, longitude: 44.5678 } });
                    }
                }
            });
        })();"""
        ctx2, page2, errors2 = self._new_page(viewport={"width": 375, "height": 812}, denied_gps=False, init_script=gps_offline_script)
        page2.route("https://nominatim.openstreetmap.org/reverse*", lambda route: route.abort("failed"))
        try:
            page2.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page2.wait_for_selector("#worshipOptionsToggle")
            page2.locator("#worshipOptionsToggle").click()
            page2.wait_for_selector("#qiblaInlineBar")
            page2.locator("#qiblaInlineBar").click()
            page2.wait_for_function(
                "() => document.getElementById('locationPillText')?.textContent?.includes('35.12')",
                timeout=5000,
            )
            pill = page2.locator("#locationPillText").text_content().strip()
            self.assertEqual(pill, "إحداثيات (35.12، 44.57)")
            saved2 = page2.evaluate("() => JSON.parse(localStorage.getItem('mafatih_location'))")
            self.assertEqual(saved2["source"], "gps")
            self.assertAlmostEqual(saved2["lat"], 35.1234, places=3)
            self.assertAlmostEqual(saved2["lng"], 44.5678, places=3)
        finally:
            self.assertEqual(errors2, [])
            ctx2.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    LocationPickerE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
