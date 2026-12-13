#!/usr/bin/env python3
"""End-to-end Playwright tests for the inline Qibla bearing indicator."""

import argparse
import functools
import http.server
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


class QiblaInlineE2ETests(unittest.TestCase):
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

    def _new_page(self, viewport=None):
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
                window.__geoCalls = 0;
                window.__geoBehavior = { mode: 'denied', lat: 51.5074, lng: -0.1278 };
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(success, error) {
                            window.__geoCalls += 1;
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
        return context, page, page_errors, console_errors

    def test_inline_bar_layout_timer_stability_and_gps_update(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800}
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipOptionsToggle")
            page.wait_for_selector(".w-card")

            # Verify initial bearing, rotated arrow, cardinal/source metadata, and collapsed disclosure
            initial = page.evaluate(
                """() => {
                    const toggle = document.getElementById('worshipOptionsToggle');
                    const panel = document.getElementById('worshipOptionsPanel');
                    const bar = document.getElementById('qiblaInlineBar');
                    const arrow = document.getElementById('qiblaInlineArrow');
                    const rect = toggle.getBoundingClientRect();
                    const firstCard = document.querySelector('#worshipSections .w-card');
                    const cardRect = firstCard ? firstCard.getBoundingClientRect() : null;
                    window.__qiblaBarRef = bar;
                    return {
                        deg: document.getElementById('qiblaInlineDeg').textContent,
                        cardinal: document.getElementById('qiblaInlineCardinal').textContent,
                        barCardinal: bar.dataset.cardinal,
                        source: bar.dataset.source,
                        transform: arrow.style.transform,
                        toggleHeight: Math.round(rect.height),
                        expanded: toggle.getAttribute('aria-expanded'),
                        panelHidden: panel.hidden,
                        noHeroQiblaBtn: !document.getElementById('heroQiblaBtn'),
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                        cardVisibleInViewport: cardRect ? cardRect.top < window.innerHeight : false,
                        outsideSections: !document.getElementById('worshipSections').contains(bar)
                    };
                }"""
            )
            self.assertEqual(initial["deg"], "213.9°")
            self.assertEqual(initial["cardinal"], "الجنوب الغربي")
            self.assertEqual(initial["barCardinal"], "الجنوب الغربي")
            self.assertEqual(initial["source"], "موقع افتراضي")
            self.assertIn("rotate(213.9deg)", initial["transform"])
            self.assertGreaterEqual(initial["toggleHeight"], 44, f"Disclosure toggle below 44px: {initial}")
            self.assertEqual(initial["expanded"], "false")
            self.assertTrue(initial["panelHidden"])
            self.assertTrue(initial["noHeroQiblaBtn"])
            self.assertFalse(initial["docOverflow"], f"Horizontal overflow at 360px: {initial}")
            self.assertTrue(initial["cardVisibleInViewport"], f"First prayer card pushed off viewport: {initial}")
            self.assertTrue(initial["outsideSections"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-inline-light-360.png"))

            # Verify 1-second renderWorshipTimes timer does NOT recreate #qiblaInlineBar DOM node
            page.wait_for_timeout(1600)
            same_node = page.evaluate(
                "() => window.__qiblaBarRef === document.getElementById('qiblaInlineBar')"
            )
            self.assertTrue(same_node, "#qiblaInlineBar DOM node was recreated during renderWorshipTimes tick")

            # Expand disclosure -> reveals #qiblaInlineBar and toggles; tap #qiblaInlineBar -> invokes requestGPS(true)
            page.click("#worshipOptionsToggle")
            self.assertEqual(page.get_attribute("#worshipOptionsToggle", "aria-expanded"), "true")
            self.assertFalse(page.is_hidden("#worshipOptionsPanel"))
            self.assertFalse(page.is_hidden("#qiblaInlineBar"))
            page.evaluate(
                "() => { window.__geoBehavior = { mode: 'grant', lat: 51.5074, lng: -0.1278 }; }"
            )
            calls_before = page.evaluate("() => window.__geoCalls")
            page.click("#qiblaInlineBar")
            page.wait_for_function(
                "() => document.getElementById('qiblaInlineDeg')?.textContent === '119.0°'",
                timeout=3000,
            )
            updated = page.evaluate(
                """() => {
                    const bar = document.getElementById('qiblaInlineBar');
                    return {
                        calls: window.__geoCalls,
                        deg: document.getElementById('qiblaInlineDeg').textContent,
                        cardinal: document.getElementById('qiblaInlineCardinal').textContent,
                        source: bar.dataset.source,
                        transform: document.getElementById('qiblaInlineArrow').style.transform
                    };
                }"""
            )
            self.assertGreater(updated["calls"], calls_before)
            self.assertEqual(updated["deg"], "119.0°")
            self.assertEqual(updated["cardinal"], "الجنوب الشرقي")
            self.assertEqual(updated["source"], "موقع GPS")
            self.assertIn("rotate(119", updated["transform"])

            # Switch to dark mode and capture screenshot
            page.click("#themeBtn")
            page.wait_for_function(
                "() => document.documentElement.getAttribute('data-theme') === 'dark'"
            )
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-inline-dark-360.png"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_modal_badges_in_station_and_item_modals(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 360, "height": 800}
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector(".w-card")

            # 1. Station modal (openStationModal)
            page.locator(".w-card").first.click()
            page.wait_for_selector("#dlgQiblaBtn")
            station_badge = page.evaluate(
                """() => ({
                    deg: document.getElementById('dlgQiblaDeg')?.textContent,
                    cardinal: document.getElementById('dlgQiblaCardinal')?.textContent,
                    transform: document.getElementById('dlgQiblaArrow')?.style.transform
                })"""
            )
            self.assertEqual(station_badge["deg"], "213.9°")
            self.assertEqual(station_badge["cardinal"], "الجنوب الغربي")
            self.assertIn("rotate(213.9deg)", station_badge["transform"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "qibla-inline-modal-360.png"))

            page.click("#dlgCloseBtn")
            self.assertTrue(page.is_hidden("#modalRoot"))

            # 2. Devotional item modal (openItemModal)
            page.click("#tab-btn-other")
            page.wait_for_selector(".lib-card")
            page.locator(".lib-card").first.click()
            page.wait_for_selector("#dlgQiblaBtn", timeout=5000)
            item_badge = page.evaluate(
                """() => ({
                    deg: document.getElementById('dlgQiblaDeg')?.textContent,
                    cardinal: document.getElementById('dlgQiblaCardinal')?.textContent,
                    transform: document.getElementById('dlgQiblaArrow')?.style.transform
                })"""
            )
            self.assertEqual(item_badge["deg"], "213.9°")
            self.assertEqual(item_badge["cardinal"], "الجنوب الغربي")
            self.assertIn("rotate(213.9deg)", item_badge["transform"])

            page.click("#dlgCloseBtn")
            self.assertTrue(page.is_hidden("#modalRoot"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshots-dir", type=Path, default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshots_dir:
        args.screenshots_dir.mkdir(parents=True, exist_ok=True)
        QiblaInlineE2ETests.screenshot_dir = args.screenshots_dir
    unittest.main(argv=[__file__, *remaining])
