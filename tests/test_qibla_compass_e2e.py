#!/usr/bin/env python3
"""End-to-end Playwright tests for the interactive Qibla compass dialog."""

import argparse
import functools
import http.server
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


class QiblaCompassE2ETests(unittest.TestCase):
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
        page.route("https://nominatim.openstreetmap.org/**", lambda route: route.abort())
        page_errors = []
        console_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text)
            if msg.type == "error"
            and "net::ERR_FAILED" not in msg.text
            and "status of 404" not in msg.text
            else None,
        )
        page.add_init_script(
            """(() => {
                window.__geoBehavior = { mode: 'denied', lat: 51.5074, lng: -0.1278 };
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(success, error) {
                            if (window.__geoBehavior.mode === 'grant') {
                                success({
                                    coords: {
                                        latitude: window.__geoBehavior.lat,
                                        longitude: window.__geoBehavior.lng
                                    }
                                });
                            } else if (typeof error === 'function') {
                                error({ code: 1, message: 'denied' });
                            }
                        }
                    }
                });
            })();"""
        )
        if init_script:
            page.add_init_script(init_script)
        return context, page, page_errors, console_errors

    def test_app_bar_360px_layout_and_tabs_open_qibla(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800}
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#qiblaBtn")

            # Verify standalone inline Qibla section is removed from page layout
            self.assertEqual(page.locator("#heroQiblaBtn").count(), 0, "#heroQiblaBtn must be removed")
            self.assertEqual(page.locator("#qiblaInlineBar").count(), 0, "#qiblaInlineBar must be removed")

            # Verify single-row top app bar with no horizontal overflow at 360px
            bar_metrics = page.evaluate(
                """() => {
                    const bar = document.getElementById('appBar');
                    const btns = Array.from(bar.querySelectorAll('.bar-actions .icon-btn'));
                    const barRect = bar.getBoundingClientRect();
                    const tops = btns.map(b => Math.round(b.getBoundingClientRect().top));
                    return {
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                        barHeight: Math.round(barRect.height),
                        buttonCount: btns.length,
                        maxTopDiff: Math.max(...tops) - Math.min(...tops),
                        allInBounds: btns.every(b => {
                            const r = b.getBoundingClientRect();
                            return r.left >= -1 && r.right <= window.innerWidth + 1;
                        })
                    };
                }"""
            )
            self.assertFalse(bar_metrics["docOverflow"], f"360px overflow: {bar_metrics}")
            self.assertEqual(bar_metrics["buttonCount"], 3)
            self.assertLessEqual(bar_metrics["maxTopDiff"], 4, f"Buttons wrapped: {bar_metrics}")
            self.assertTrue(bar_metrics["allInBounds"], f"Button clipped: {bar_metrics}")

            # Open Qibla dialog from multiple static pages: index, calendar, other, tracker
            for page_file in ("index.html", "calendar.html", "other.html", "tracker.html"):
                page.goto(f"{self.base_url}/{page_file}", wait_until="domcontentloaded")
                page.wait_for_selector("#qiblaBtn")
                self.assertEqual(page.locator("#heroQiblaBtn").count(), 0)
                page.click("#qiblaBtn")
                page.wait_for_selector("#qiblaDialogShell")
                self.assertEqual(page.text_content("#dlgTitle"), "بوصلة اتجاه القبلة")
                self.assertEqual(page.text_content("#qiblaDegreeVal"), "213.9°")
                self.assertEqual(page.text_content("#qiblaCardinalVal"), "الجنوب الغربي")
                self.assertEqual(page.text_content("#qiblaKaabaDegLabel"), "213.9°")
                self.assertEqual(page.text_content("#qiblaHeadingVal"), "0.0°")
                self.assertEqual(page.text_content("#qiblaHeadingCardinal"), "الشمال")
                self.assertEqual(page.locator("#qiblaKaabaMarker").count(), 1)
                self.assertEqual(page.locator("#qiblaHeadingArrow").count(), 1)
                self.assertEqual(page.get_attribute("#qiblaPointerGroup", "data-bearing"), "213.9")
                page.click("#dlgCloseBtn")
                self.assertTrue(page.is_hidden("#modalRoot"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_contextual_launchers_in_station_and_item_modals(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800}
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector(".w-card")

            # 1. Open a daily prayer station modal (openStationModal)
            page.locator(".w-card").first.click()
            page.wait_for_selector("#dlgQiblaBtn")
            self.assertEqual(page.locator("#dlgQiblaDeg").count(), 0, "#dlgQiblaDeg must not be rendered")
            self.assertNotIn("°", page.text_content("#dlgQiblaBtn") or "")
            page.click("#dlgQiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")
            self.assertEqual(page.text_content("#dlgTitle"), "بوصلة اتجاه القبلة")
            page.click("#dlgCloseBtn")
            self.assertTrue(page.is_hidden("#modalRoot"))

            # 2. Open a library item in other.html (opens #readerView or #modalRoot)
            page.goto(f"{self.base_url}/other.html", wait_until="domcontentloaded")
            page.wait_for_selector("#qiblaBtn")
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")
            self.assertEqual(page.text_content("#dlgTitle"), "بوصلة اتجاه القبلة")
            page.click("#modalScrim", position={"x": 5, "y": 5})
            self.assertTrue(page.is_hidden("#modalRoot"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_desktop_static_fallback_and_gps_refresh(self):
        no_ios_perm = """(() => {
            if (typeof window.DeviceOrientationEvent !== 'undefined') {
                Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
                    configurable: true,
                    value: undefined
                });
            }
        })();"""
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800},
            init_script=no_ios_perm,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")

            # Wait for static fallback after silent orientation sensor timeout
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.dataset.mode === 'static'",
                timeout=4000,
            )
            self.assertFalse(page.is_hidden("#qiblaNoticeBox"))
            self.assertFalse(page.is_hidden("#qiblaManualCtrl"))
            self.assertIn("موقع افتراضي", page.text_content("#qiblaLocSourceBadge"))

            # Verify interactive manual slider rotates dial, updates heading number, and highlights alignment
            page.evaluate(
                """() => {
                    const slider = document.getElementById('qiblaManualSlider');
                    slider.value = '90';
                    slider.dispatchEvent(new Event('input', { bubbles: true }));
                }"""
            )
            self.assertEqual(page.text_content("#qiblaHeadingVal"), "90.0°")
            self.assertEqual(page.text_content("#qiblaHeadingCardinal"), "الشرق")
            self.assertEqual(page.get_attribute("#qiblaDialGroup", "data-heading"), "90.0")
            self.assertIn("rotate(-90.00 150 150)", page.get_attribute("#qiblaDialGroup", "transform"))
            self.assertFalse(
                page.evaluate("() => document.getElementById('qiblaCompassWrap').classList.contains('is-aligned')")
            )

            page.evaluate(
                """() => {
                    const slider = document.getElementById('qiblaManualSlider');
                    slider.value = '214';
                    slider.dispatchEvent(new Event('input', { bubbles: true }));
                }"""
            )
            self.assertEqual(page.text_content("#qiblaHeadingVal"), "214.0°")
            self.assertEqual(page.get_attribute("#qiblaDialGroup", "data-heading"), "214.0")
            self.assertTrue(
                page.evaluate("() => document.getElementById('qiblaCompassWrap').classList.contains('is-aligned')")
            )
            page.click("#qiblaManualResetBtn")
            self.assertEqual(page.text_content("#qiblaHeadingVal"), "0.0°")
            self.assertEqual(page.get_attribute("#qiblaDialGroup", "data-heading"), "0.0")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-mobile-light-360.png"))

            # Grant GPS (London: 51.5074, -0.1278 -> ~119.0°, الجنوب الشرقي) and tap refresh
            page.evaluate("() => { window.__geoBehavior = { mode: 'grant', lat: 51.5074, lng: -0.1278 }; }")
            page.click("#qiblaGpsBtn")
            page.wait_for_function(
                "() => document.getElementById('qiblaDegreeVal')?.textContent === '119.0°'",
                timeout=3000,
            )
            self.assertEqual(page.text_content("#qiblaKaabaDegLabel"), "119.0°")
            self.assertEqual(page.text_content("#qiblaCardinalVal"), "الجنوب الشرقي")
            self.assertIn("موقع GPS", page.text_content("#qiblaLocSourceBadge"))

            # Switch to dark mode and capture mobile + desktop screenshots
            page.click("#dlgCloseBtn")
            page.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
            page.click("#qiblaBtn")
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.dataset.mode === 'static'",
                timeout=4000,
            )
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-mobile-dark-360.png"))

            # Desktop RTL light & dark screenshots
            page.set_viewport_size({"width": 1280, "height": 860})
            page.evaluate("() => { document.documentElement.dataset.theme = 'light'; }")
            page.wait_for_timeout(300)
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-desktop-light-1280.png"))
            page.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
            page.wait_for_timeout(300)
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-desktop-dark-1280.png"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_live_sensor_rotation_alignment_and_listener_cleanup(self):
        listener_tracker = """(() => {
            if (typeof window.DeviceOrientationEvent !== 'undefined') {
                Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
                    configurable: true,
                    value: undefined
                });
            }
            window.__orientationListeners = { added: 0, removed: 0, active: 0 };
            const origAdd = window.addEventListener.bind(window);
            const origRem = window.removeEventListener.bind(window);
            window.addEventListener = function(type, fn, opts) {
                if (type === 'deviceorientation' || type === 'deviceorientationabsolute') {
                    window.__orientationListeners.added += 1;
                    window.__orientationListeners.active += 1;
                }
                return origAdd(type, fn, opts);
            };
            window.removeEventListener = function(type, fn, opts) {
                if (type === 'deviceorientation' || type === 'deviceorientationabsolute') {
                    window.__orientationListeners.removed += 1;
                    window.__orientationListeners.active -= 1;
                }
                return origRem(type, fn, opts);
            };
        })();"""
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800},
            init_script=listener_tracker,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")

            # Verify orientation listeners attached
            stats_open = page.evaluate("() => window.__orientationListeners")
            self.assertEqual(stats_open["active"], 2)

            # Emit non-aligned heading (heading 90° => alpha 270°)
            page.evaluate(
                """() => {
                    const ev = new Event('deviceorientationabsolute');
                    ev.alpha = 270;
                    ev.absolute = true;
                    window.dispatchEvent(ev);
                }"""
            )
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.dataset.mode === 'live'"
            )
            self.assertEqual(page.text_content("#qiblaHeadingVal"), "90.0°")
            self.assertEqual(page.text_content("#qiblaHeadingCardinal"), "الشرق")
            self.assertEqual(page.get_attribute("#qiblaDialGroup", "data-heading"), "90.0")
            self.assertIn("rotate(-90.00 150 150)", page.get_attribute("#qiblaDialGroup", "transform"))
            self.assertTrue(page.is_hidden("#qiblaManualCtrl"))
            self.assertFalse(
                page.evaluate("() => document.getElementById('qiblaCompassWrap').classList.contains('is-aligned')")
            )

            # Emit aligned heading (~214° for Amarah Qibla 213.86° => alpha = 360 - 214 = 146)
            page.evaluate(
                """() => {
                    for (let i = 0; i < 30; i++) {
                        const ev = new Event('deviceorientationabsolute');
                        ev.alpha = 146;
                        ev.absolute = true;
                        window.dispatchEvent(ev);
                    }
                }"""
            )
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.classList.contains('is-aligned')",
                timeout=3000,
            )
            self.assertIn("متجه نحو القبلة", page.text_content("#qiblaModePill"))
            heading_num = float(page.get_attribute("#qiblaHeadingVal", "data-heading-exact"))
            self.assertLessEqual(abs(heading_num - 214.0), 5.0)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-live-aligned-360.png"))

            # Close via #dlgCloseBtn and verify all orientation listeners removed
            page.click("#dlgCloseBtn")
            stats_closed = page.evaluate("() => window.__orientationListeners")
            self.assertEqual(stats_closed["active"], 0, f"Leaked listeners: {stats_closed}")

            # Re-open and close via #modalScrim
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")
            self.assertEqual(page.evaluate("() => window.__orientationListeners.active"), 2)
            page.click("#modalScrim", position={"x": 5, "y": 5})
            self.assertEqual(page.evaluate("() => window.__orientationListeners.active"), 0)

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_ios_permission_only_on_user_tap_granted_and_denied(self):
        ios_mock = """(() => {
            window.__iosPermCalls = 0;
            window.__iosPermResult = 'granted';
            window.DeviceOrientationEvent = class MockDeviceOrientationEvent extends Event {
                static requestPermission() {
                    window.__iosPermCalls += 1;
                    return Promise.resolve(window.__iosPermResult);
                }
            };
        })();"""
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800},
            init_script=ios_mock,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#qiblaBtn")

            # Must NEVER call requestPermission on page load
            self.assertEqual(page.evaluate("() => window.__iosPermCalls"), 0)

            # Opening dialog shows notice above explicit enable button without auto-calling requestPermission
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaEnableSensorBtn")
            self.assertFalse(page.is_hidden("#qiblaNoticeBox"))
            self.assertFalse(page.is_hidden("#qiblaEnableSensorBtn"))
            self.assertEqual(page.evaluate("() => window.__iosPermCalls"), 0)

            order_check = page.evaluate(
                """() => {
                    const notice = document.getElementById('qiblaNoticeBox');
                    const btn = document.getElementById('qiblaEnableSensorBtn');
                    const nRect = notice.getBoundingClientRect();
                    const bRect = btn.getBoundingClientRect();
                    return {
                        noticePrecedesBtn: Boolean(notice.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING),
                        noticeBottom: nRect.bottom,
                        btnTop: bRect.top
                    };
                }"""
            )
            self.assertTrue(order_check["noticePrecedesBtn"], "#qiblaNoticeBox must precede #qiblaEnableSensorBtn in DOM")
            self.assertLessEqual(
                order_check["noticeBottom"],
                order_check["btnTop"] + 1,
                f"#qiblaNoticeBox must render visually above #qiblaEnableSensorBtn: {order_check}",
            )

            # Tap enable button -> denied transitions cleanly to static fallback
            page.evaluate("() => { window.__iosPermResult = 'denied'; }")
            page.click("#qiblaEnableSensorBtn")
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.dataset.mode === 'static'"
            )
            self.assertEqual(page.evaluate("() => window.__iosPermCalls"), 1)
            self.assertTrue(page.is_hidden("#qiblaEnableSensorBtn"))
            self.assertIn("تم رفض إذن", page.text_content("#qiblaNoticeText"))

            # Re-open and tap enable button -> granted transitions to live on webkitCompassHeading
            page.click("#dlgCloseBtn")
            page.evaluate("() => { window.__iosPermResult = 'granted'; }")
            page.click("#qiblaBtn")
            page.click("#qiblaEnableSensorBtn")
            page.wait_for_function("() => window.__iosPermCalls === 2")
            page.evaluate(
                """() => {
                    const ev = new Event('deviceorientation');
                    ev.webkitCompassHeading = 214;
                    window.dispatchEvent(ev);
                }"""
            )
            page.wait_for_function(
                "() => document.getElementById('qiblaCompassWrap')?.classList.contains('is-aligned')"
            )
            self.assertTrue(page.is_hidden("#qiblaEnableSensorBtn"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_manual_gps_failure_opens_location_dialog_and_cleans_up_compass(self):
        listener_tracker = """(() => {
            if (typeof window.DeviceOrientationEvent !== 'undefined') {
                Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
                    configurable: true,
                    value: undefined
                });
            }
            window.__orientationListeners = { active: 0 };
            const origAdd = window.addEventListener.bind(window);
            const origRemove = window.removeEventListener.bind(window);
            window.addEventListener = function(type, fn, opts) {
                if (type === 'deviceorientation' || type === 'deviceorientationabsolute') {
                    window.__orientationListeners.active += 1;
                }
                return origAdd(type, fn, opts);
            };
            window.removeEventListener = function(type, fn, opts) {
                if (type === 'deviceorientation' || type === 'deviceorientationabsolute') {
                    window.__orientationListeners.active = Math.max(0, window.__orientationListeners.active - 1);
                }
                return origRemove(type, fn, opts);
            };
        })();"""
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800},
            init_script=listener_tracker,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#locBannerGpsBtn")

            # 1. Non-manual requestGPS(false) failure must stay silent and not open modal
            page.evaluate("() => { requestGPS(false); }")
            page.wait_for_timeout(150)
            self.assertTrue(page.is_hidden("#modalRoot"))

            # 2. Manual GPS failure from #locBannerGpsBtn opens location modal with #locGpsError visible
            page.click("#locBannerGpsBtn")
            page.wait_for_selector("#locGpsError")
            self.assertFalse(page.is_hidden("#modalRoot"))
            self.assertFalse(page.is_hidden("#locGpsError"))
            self.assertIn("رفض إذن الموقع", page.text_content("#locGpsError"))
            self.assertEqual(page.evaluate("() => document.activeElement?.id"), "locSearchInput")

            # Closing location modal returns focus to #locBannerGpsBtn
            page.click("#dlgCloseBtn")
            self.assertTrue(page.is_hidden("#modalRoot"))
            self.assertEqual(page.evaluate("() => document.activeElement?.id"), "locBannerGpsBtn")

            # 3. Manual GPS failure from #qiblaGpsBtn inside Qibla dialog cleans up orientation listeners
            #    before switching to the location dialog with #locGpsError visible
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaGpsBtn")
            self.assertEqual(page.evaluate("() => window.__orientationListeners.active"), 2)

            page.click("#qiblaGpsBtn")
            page.wait_for_selector("#locGpsError")
            self.assertFalse(page.is_hidden("#locGpsError"))
            self.assertIn("رفض إذن الموقع", page.text_content("#locGpsError"))
            self.assertEqual(
                page.evaluate("() => window.__orientationListeners.active"),
                0,
                "Active Qibla orientation listeners must be cleaned up when GPS failure opens location modal",
            )

            # Closing returns focus to #qiblaBtn (original connected trigger)
            page.click("#dlgCloseBtn")
            self.assertTrue(page.is_hidden("#modalRoot"))
            self.assertEqual(page.evaluate("() => document.activeElement?.id"), "qiblaBtn")

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots", type=Path, default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
        QiblaCompassE2ETests.screenshot_dir = args.screenshots
    unittest.main(argv=[os.path.basename(__file__)] + remaining, verbosity=2)
