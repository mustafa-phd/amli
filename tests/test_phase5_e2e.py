#!/usr/bin/env python3
"""End-to-end Playwright tests for Phase 5:
1. Responsive M3 RTL Navigation Rail (>=840px) vs Bottom Nav (<840px) across all 6 static pages
2. Qibla compass modal cleanup (no manual rotation, no coordinates/location section)
3. Automatic client-side IP geolocation on first load & automatic GPS-unavailable fallback
"""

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
ALL_PAGES = [
    ("index.html", "nav-times"),
    ("calendar.html", "nav-calendar"),
    ("other.html", "nav-other"),
    ("library.html", "nav-library"),
    ("tracker.html", "nav-tracker"),
    ("settings.html", None),
]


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


class Phase5E2ETests(unittest.TestCase):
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

    def _new_page(self, viewport=None, geo_mode="denied", ip_geo_payload=None, init_script=None):
        context = self.browser.new_context(
            viewport=viewport or {"width": 1280, "height": 860},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page.route("https://nominatim.openstreetmap.org/**", lambda route: route.abort())

        ip_requests = []

        def handle_ip_geo(route):
            ip_requests.append(route.request.url)
            if ip_geo_payload is None:
                route.abort()
            else:
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    body=json.dumps(ip_geo_payload),
                )

        page.route("https://get.geojs.io/**", handle_ip_geo)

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

        if geo_mode == "unavailable":
            page.add_init_script(
                "Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });"
            )
        else:
            page.add_init_script(
                f"""(() => {{
                    window.__geoBehavior = {{ mode: {json.dumps(geo_mode)}, lat: 51.5074, lng: -0.1278 }};
                    Object.defineProperty(navigator, 'geolocation', {{
                        configurable: true,
                        value: {{
                            getCurrentPosition(success, error) {{
                                if (window.__geoBehavior.mode === 'grant') {{
                                    success({{
                                        coords: {{
                                            latitude: window.__geoBehavior.lat,
                                            longitude: window.__geoBehavior.lng
                                        }}
                                    }});
                                }} else if (typeof error === 'function') {{
                                    error({{ code: 1, message: 'denied' }});
                                }}
                            }}
                        }}
                    }});
                }})();"""
            )

        if init_script:
            page.add_init_script(init_script)

        return context, page, page_errors, console_errors, ip_requests

    def test_responsive_navigation_rail_desktop_tablet_vs_bottom_nav_mobile(self):
        ctx, page, page_errors, console_errors, _ = self._new_page(
            viewport={"width": 1280, "height": 860},
            ip_geo_payload=None,
        )
        try:
            # 1. Desktop (1280x860) across all 6 pages: vertical RTL Navigation Rail on right edge
            for page_file, active_nav_id in ALL_PAGES:
                page.goto(f"{self.base_url}/{page_file}", wait_until="domcontentloaded")
                page.wait_for_selector("#bottomNav")
                metrics = page.evaluate(
                    """() => {
                        const nav = document.getElementById('bottomNav');
                        const bar = document.getElementById('appBar');
                        const wrap = document.querySelector('main.wrap');
                        const links = Array.from(nav.querySelectorAll('.bottom-nav-link'));
                        const navRect = nav.getBoundingClientRect();
                        const barRect = bar.getBoundingClientRect();
                        const wrapRect = wrap.getBoundingClientRect();
                        const tops = links.map(l => Math.round(l.getBoundingClientRect().top));
                        const stackedVertically = tops.every((t, i) => i === 0 || t > tops[i - 1] + 20);
                        return {
                            innerWidth: window.innerWidth,
                            innerHeight: window.innerHeight,
                            docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                            navLeft: Math.round(navRect.left),
                            navRight: Math.round(navRect.right),
                            navWidth: Math.round(navRect.width),
                            navHeight: Math.round(navRect.height),
                            barRight: Math.round(barRect.right),
                            wrapRight: Math.round(wrapRect.right),
                            linkCount: links.length,
                            stackedVertically,
                        };
                    }"""
                )
                self.assertFalse(metrics["docOverflow"], f"Desktop overflow on {page_file}: {metrics}")
                self.assertEqual(metrics["linkCount"], 5)
                self.assertTrue(metrics["stackedVertically"], f"Links not vertical on {page_file}: {metrics}")
                self.assertGreaterEqual(metrics["navRight"], metrics["innerWidth"] - 2, f"Rail not pinned to RTL right edge on {page_file}: {metrics}")
                self.assertGreaterEqual(metrics["navHeight"], metrics["innerHeight"] - 2, f"Rail not full height on {page_file}: {metrics}")
                self.assertLessEqual(metrics["navWidth"], 100, f"Rail too wide on {page_file}: {metrics}")
                self.assertLessEqual(metrics["barRight"], metrics["navLeft"] + 2, f"App bar overlaps rail on {page_file}: {metrics}")
                self.assertLessEqual(metrics["wrapRight"], metrics["navLeft"] + 2, f"Main content overlaps rail on {page_file}: {metrics}")
                if active_nav_id:
                    self.assertEqual(page.get_attribute(f"#{active_nav_id}", "aria-current"), "page")

            # Capture desktop light & dark screenshots on index.html
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector(".w-card")
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-desktop-rail-light-1280.png"))
            page.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
            page.wait_for_timeout(150)
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-desktop-rail-dark-1280.png"))

            # 2. Tablet (900x800): still vertical RTL Navigation Rail without overflow
            page.evaluate("() => { document.documentElement.dataset.theme = 'light'; }")
            page.set_viewport_size({"width": 900, "height": 800})
            page.wait_for_timeout(150)
            tablet_metrics = page.evaluate(
                """() => {
                    const nav = document.getElementById('bottomNav');
                    const wrap = document.querySelector('main.wrap');
                    const navRect = nav.getBoundingClientRect();
                    const wrapRect = wrap.getBoundingClientRect();
                    return {
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                        navRight: Math.round(navRect.right),
                        navLeft: Math.round(navRect.left),
                        navHeight: Math.round(navRect.height),
                        wrapRight: Math.round(wrapRect.right),
                        innerWidth: window.innerWidth,
                        innerHeight: window.innerHeight,
                    };
                }"""
            )
            self.assertFalse(tablet_metrics["docOverflow"], f"Tablet overflow: {tablet_metrics}")
            self.assertGreaterEqual(tablet_metrics["navRight"], tablet_metrics["innerWidth"] - 2)
            self.assertGreaterEqual(tablet_metrics["navHeight"], tablet_metrics["innerHeight"] - 2)
            self.assertLessEqual(tablet_metrics["wrapRight"], tablet_metrics["navLeft"] + 2)

            # 3. Mobile (360x800): horizontal bottom navigation bar at bottom
            page.set_viewport_size({"width": 360, "height": 800})
            page.wait_for_timeout(150)
            mobile_metrics = page.evaluate(
                """() => {
                    const nav = document.getElementById('bottomNav');
                    const links = Array.from(nav.querySelectorAll('.bottom-nav-link'));
                    const navRect = nav.getBoundingClientRect();
                    const tops = links.map(l => Math.round(l.getBoundingClientRect().top));
                    return {
                        docOverflow: document.documentElement.scrollWidth > window.innerWidth,
                        navBottom: Math.round(navRect.bottom),
                        navWidth: Math.round(navRect.width),
                        navHeight: Math.round(navRect.height),
                        innerWidth: window.innerWidth,
                        innerHeight: window.innerHeight,
                        maxTopDiff: Math.max(...tops) - Math.min(...tops),
                    };
                }"""
            )
            self.assertFalse(mobile_metrics["docOverflow"], f"Mobile overflow: {mobile_metrics}")
            self.assertGreaterEqual(mobile_metrics["navBottom"], mobile_metrics["innerHeight"] - 2)
            self.assertGreaterEqual(mobile_metrics["navWidth"], mobile_metrics["innerWidth"] - 2)
            self.assertLessEqual(mobile_metrics["navHeight"], 90)
            self.assertLessEqual(mobile_metrics["maxTopDiff"], 4)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-mobile-bottom-nav-light-360.png"))
            page.evaluate("() => { document.documentElement.dataset.theme = 'dark'; }")
            page.wait_for_timeout(150)
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-mobile-bottom-nav-dark-360.png"))

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_automatic_ip_geolocation_on_first_load_and_respects_saved_location(self):
        london_ip = {
            "latitude": "51.5074",
            "longitude": "-0.1278",
            "city": "London",
            "country": "United Kingdom",
            "timezone": "Europe/London",
        }
        ctx, page, page_errors, console_errors, ip_requests = self._new_page(
            viewport={"width": 1280, "height": 860},
            ip_geo_payload=london_ip,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_function(
                "() => document.getElementById('headerBrandLocText')?.textContent?.trim() === 'لندن'",
                timeout=4000,
            )
            self.assertGreaterEqual(len(ip_requests), 1, "Expected automatic IP geolocation fetch on first load")
            self.assertTrue(page.is_hidden("#locUnconfirmedBanner"))

            # Verify Qibla updated automatically for London (~119.0°) and Qibla modal is clean
            page.click("#qiblaBtn")
            page.wait_for_selector("#qiblaDialogShell")
            self.assertEqual(page.text_content("#qiblaDegreeVal"), "119.0°")
            self.assertEqual(page.text_content("#qiblaCardinalVal"), "الجنوب الشرقي")
            self.assertEqual(page.locator("#qiblaManualCtrl").count(), 0)
            self.assertEqual(page.locator("#qiblaLocCard").count(), 0)
            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-qibla-clean-desktop-1280.png"))
            page.click("#dlgCloseBtn")

            # Returning user with saved location: reload should NOT re-fetch IP geolocation
            req_count_before = len(ip_requests)
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#headerBrandLocText")
            page.wait_for_timeout(300)
            self.assertEqual(len(ip_requests), req_count_before, "Must not call IP geo when saved location exists")
            self.assertEqual(page.text_content("#headerBrandLocText").strip(), "لندن")

            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

    def test_gps_disabled_fallback_to_ip_in_location_modal_and_offline_resilience(self):
        baghdad_ip = {
            "latitude": "33.3152",
            "longitude": "44.3661",
            "city": "Baghdad",
            "country": "Iraq",
            "timezone": "Asia/Baghdad",
        }
        # Pre-seed a saved city (Najaf) so first-load IP does not run; then test GPS refresh fallback
        seed_najaf = """(() => {
            localStorage.setItem('mafatih_location', JSON.stringify({
                lat: 31.9996, lng: 44.3360, cityAr: 'النجف الأشرف', countryAr: 'العراق', tz: 'Asia/Baghdad', source: 'catalog'
            }));
        })();"""
        ctx, page, page_errors, console_errors, ip_requests = self._new_page(
            viewport={"width": 360, "height": 800},
            geo_mode="unavailable",
            ip_geo_payload=baghdad_ip,
            init_script=seed_najaf,
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#headerBrandLocBtn")
            self.assertEqual(len(ip_requests), 0, "Should not auto-fetch IP when saved location exists")

            # Open location modal -> verify NO dedicated IP button -> click GPS refresh
            page.click("#headerBrandLocBtn")
            page.wait_for_selector("#locGpsBtn")
            self.assertEqual(page.locator("#locIpBtn").count(), 0)

            page.click("#locGpsBtn")
            page.wait_for_function(
                "() => !document.getElementById('locIpStatus')?.hidden",
                timeout=4000,
            )
            self.assertEqual(len(ip_requests), 1, "GPS refresh failure must automatically fall back to IP geolocation")
            self.assertIn("IP", page.text_content("#locIpStatus") or "")
            self.assertIn("بغداد", page.text_content("#locIpStatus") or "")
            self.assertEqual(page.text_content("#headerBrandLocText").strip(), "بغداد")
            self.assertTrue(page.is_hidden("#locGpsError"))

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase5-location-ip-fallback-mobile-360.png"))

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
        Phase5E2ETests.screenshot_dir = args.screenshots
    unittest.main(argv=[os.path.basename(__file__)] + remaining, verbosity=2)
