#!/usr/bin/env python3
"""End-to-end Playwright verification for Adaptive Tab Shell with Sticky Compact Clock on Scroll."""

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


class AdaptiveTabShellE2ETests(unittest.TestCase):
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

    def _new_page(self, viewport, reduced_motion=None, init_script=None):
        opts = {
            "viewport": viewport,
            "locale": "ar-IQ",
            "service_workers": "block",
        }
        if reduced_motion:
            opts["reduced_motion"] = reduced_motion
        context = self.browser.new_context(**opts)
        page = context.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page.route("https://nominatim.openstreetmap.org/**", lambda route: route.abort())
        page.add_init_script(
            """(() => {
                window.__geoCalls = 0;
                window.__geoBehavior = { mode: 'grant', lat: 51.5074, lng: -0.1278 };
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(success, error) {
                            window.__geoCalls += 1;
                            if (window.__geoBehavior.mode === 'grant') {
                                success({ coords: { latitude: window.__geoBehavior.lat, longitude: window.__geoBehavior.lng } });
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
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        return context, page, errors

    def test_mobile_390_above_fold_thresholds_compact_tabs_and_sticky_clock(self):
        ctx, page, errors = self._new_page({"width": 390, "height": 844})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")

            # 1. Default state: single-row app-bar, slim banner, first .w-card <= 390px
            default_metrics = page.evaluate(
                """() => {
                    const bar = document.getElementById('appBar').getBoundingClientRect();
                    const banner = document.getElementById('locUnconfirmedBanner').getBoundingClientRect();
                    const firstCard = document.querySelector('#worshipSections .w-card').getBoundingClientRect();
                    return {
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        hasCalcSettingsBtn: Boolean(document.getElementById('calcSettingsBtn')),
                        appBarHeight: Math.round(bar.height),
                        bannerHeight: Math.round(banner.height),
                        firstCardTop: Math.round(firstCard.top),
                    };
                }"""
            )
            self.assertFalse(default_metrics["overflow"])
            self.assertFalse(default_metrics["hasCalcSettingsBtn"])
            self.assertLessEqual(default_metrics["appBarHeight"], 60)
            self.assertLessEqual(default_metrics["bannerHeight"], 58)
            self.assertLessEqual(
                default_metrics["firstCardTop"],
                390,
                f"Default first .w-card top exceeded 390px: {default_metrics}",
            )

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_01_mobile_390_times_default.png"))

            # 2. Scroll past .hero-clock -> sticky compact countdown bar docks below .app-bar with live ticking
            page.evaluate("window.scrollTo(0, 420)")
            page.wait_for_function(
                "() => document.getElementById('stickyClockBar')?.classList.contains('is-visible')",
                timeout=3000,
            )
            sticky_before = page.evaluate(
                """() => {
                    const bar = document.getElementById('stickyClockBar');
                    const rect = bar.getBoundingClientRect();
                    const appBar = document.getElementById('appBar').getBoundingClientRect();
                    return {
                        top: Math.round(rect.top),
                        appBarBottom: Math.round(appBar.bottom),
                        height: Math.round(rect.height),
                        name: document.getElementById('stickyClockName').textContent.trim(),
                        cd: document.getElementById('stickyClockCd').textContent.trim(),
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    };
                }"""
            )
            self.assertLessEqual(abs(sticky_before["top"] - sticky_before["appBarBottom"]), 2)
            self.assertLessEqual(sticky_before["height"], 48)
            self.assertTrue(sticky_before["name"])
            self.assertTrue(sticky_before["cd"])
            self.assertFalse(sticky_before["overflow"])

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_02_mobile_390_sticky_scroll.png"))

            page.wait_for_timeout(1200)
            sticky_cd_after = page.locator("#stickyClockCd").text_content().strip()
            self.assertNotEqual(sticky_before["cd"], sticky_cd_after, "Sticky countdown must tick live")

            # Scroll back to top -> sticky bar hides cleanly
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_function(
                "() => !document.getElementById('stickyClockBar')?.classList.contains('is-visible')",
                timeout=3000,
            )

            # 3. Dismiss slim notice strip -> confirmed-equivalent layout with first .w-card <= 330px
            page.click("#locBannerDismissBtn")
            self.assertTrue(page.locator("#locUnconfirmedBanner").is_hidden())
            confirmed_top = page.evaluate(
                "() => Math.round(document.querySelector('#worshipSections .w-card').getBoundingClientRect().top)"
            )
            self.assertLessEqual(
                confirmed_top,
                330,
                f"Confirmed/dismissed first .w-card top exceeded 330px: {confirmed_top}",
            )

            # 4. Non-Times tabs collapse .hero-clock to 44px strip and start panel <= 180px
            for tab in ("calendar", "other", "library", "tracker"):
                page.click(f"#tab-btn-{tab}")
                page.wait_for_selector(f"#tab-{tab}:not([hidden])")
                tab_metrics = page.evaluate(
                    f"""() => {{
                        const sidebar = document.getElementById('shellSidebar');
                        const hero = document.querySelector('.hero-clock').getBoundingClientRect();
                        const panel = document.getElementById('tab-{tab}').getBoundingClientRect();
                        return {{
                            compact: sidebar.classList.contains('is-compact-hero'),
                            heroHeight: Math.round(hero.height),
                            panelTop: Math.round(panel.top),
                            overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        }};
                    }}"""
                )
                self.assertTrue(tab_metrics["compact"], f"Expected is-compact-hero on {tab}")
                self.assertLessEqual(tab_metrics["heroHeight"], 46, f"Compact hero too tall on {tab}: {tab_metrics}")
                self.assertLessEqual(tab_metrics["panelTop"], 180, f"Tab panel {tab} top > 180px: {tab_metrics}")
                self.assertFalse(tab_metrics["overflow"])
                if self.screenshot_dir and tab == "calendar":
                    page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_03_mobile_390_calendar_compact.png"))

            # Return to times tab -> full hero restored
            page.click("#tab-btn-times")
            self.assertFalse(
                page.evaluate("() => document.getElementById('shellSidebar').classList.contains('is-compact-hero')")
            )
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_options_sheet_toggles_qibla_gps_focus_return_and_320_fold(self):
        ctx, page, errors = self._new_page({"width": 320, "height": 568})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")

            # On 320x568 at least one prayer card is visible above the fold
            card_320 = page.evaluate(
                """() => {
                    const r = document.querySelector('#worshipSections .w-card').getBoundingClientRect();
                    return {
                        top: Math.round(r.top),
                        bottom: Math.round(r.bottom),
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    };
                }"""
            )
            self.assertFalse(card_320["overflow"])
            self.assertLess(card_320["top"], 568, f"First card below 568px fold at 320x568: {card_320}")
            self.assertLessEqual(card_320["bottom"], 568, f"First card clipped by 568px fold at 320x568: {card_320}")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_04_mobile_320x568.png"))

            # Open Prayer Times options sheet
            page.click("#timesOptionsBtn")
            page.wait_for_selector("#timesOptionsSheet")
            self.assertEqual(page.locator("#timesOptionsCountBadge").text_content().strip(), "0/3")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_05_options_sheet_320.png"))

            # Toggle Shuruq, Asr Fadila, and separate Isha
            for tid in ("#toggleShuruq", "#toggleAsrFadila", "#toggleIshaOpt"):
                page.locator(tid).click()
            self.assertEqual(page.locator("#timesOptionsCountBadge").text_content().strip(), "3/3")
            self.assertEqual(page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count(), 1)

            # Refresh Qibla via GPS inside options sheet
            page.click("#timesOptionsQiblaGpsBtn")
            page.wait_for_function(
                "() => document.getElementById('timesOptionsQiblaDeg')?.textContent === '119.0°'",
                timeout=3000,
            )
            self.assertEqual(page.locator("#timesOptionsQiblaSheetDeg").text_content().strip(), "119.0°")

            # Close sheet -> focus returns cleanly to #timesOptionsBtn
            page.click("#dlgCloseBtn")
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertEqual(page.evaluate("() => document.activeElement?.id"), "timesOptionsBtn")
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_desktop_1280_preserves_sticky_sidebar_and_reduced_motion(self):
        ctx, page, errors = self._new_page({"width": 1280, "height": 800}, reduced_motion="reduce")
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")

            # Switch to calendar on desktop -> full hero clock stays expanded in sticky sidebar
            page.click("#tab-btn-calendar")
            desktop_metrics = page.evaluate(
                """() => {
                    const sidebar = document.getElementById('shellSidebar');
                    const hero = document.querySelector('.hero-clock').getBoundingClientRect();
                    const stickyStyle = getComputedStyle(document.getElementById('stickyClockBar'));
                    return {
                        sidebarPos: getComputedStyle(sidebar).position,
                        heroHeight: Math.round(hero.height),
                        stickyDisplay: stickyStyle.display,
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    };
                }"""
            )
            self.assertEqual(desktop_metrics["sidebarPos"], "sticky")
            self.assertGreater(desktop_metrics["heroHeight"], 150, "Desktop hero clock must remain full-height")
            self.assertEqual(desktop_metrics["stickyDisplay"], "none")
            self.assertFalse(desktop_metrics["overflow"])

            if self.screenshot_dir:
                page.click("#tab-btn-times")
                page.screenshot(path=os.path.join(self.screenshot_dir, "adaptive_06_desktop_1280.png"))
            self.assertEqual(errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        os.makedirs(args.screenshot_dir, exist_ok=True)
        AdaptiveTabShellE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__, *remaining], verbosity=2)
