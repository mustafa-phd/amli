#!/usr/bin/env python3
"""Headless Chromium E2E verification for explicit schedule metadata, untimed section,
zero-DOM-replacement steady-state countdown ticks, focus retention, and cache invalidation.
"""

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


class ScheduleMetadataE2ETests(unittest.TestCase):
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

    def setUp(self):
        self.context = self.browser.new_context(
            viewport={"width": 430, "height": 932},
            locale="ar-IQ",
        )
        self.page = self.context.new_page()
        self.page_errors = []
        self.page.on("pageerror", lambda err: self.page_errors.append(str(err)))
        self.page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        self.page.wait_for_selector("#bigClockCard")
        self.page.wait_for_selector('#worshipSections [data-section-mode="anytime"] .w-card')

    def tearDown(self):
        self.assertEqual(self.page_errors, [], f"Unexpected page errors: {self.page_errors}")
        self.context.close()

    def test_zero_dom_mutations_and_focus_retention_across_3s(self):
        # Observe childList mutations on #heroClockWrap and #worshipSections across 3.2 seconds
        self.page.evaluate(
            """() => {
                window.__domMutations = { heroAdded: 0, heroRemoved: 0, secAdded: 0, secRemoved: 0 };
                const obsHero = new MutationObserver(records => {
                    for (const r of records) {
                        window.__domMutations.heroAdded += r.addedNodes.length;
                        window.__domMutations.heroRemoved += r.removedNodes.length;
                    }
                });
                const obsSec = new MutationObserver(records => {
                    for (const r of records) {
                        window.__domMutations.secAdded += r.addedNodes.length;
                        window.__domMutations.secRemoved += r.removedNodes.length;
                    }
                });
                obsHero.observe(document.getElementById('heroClockWrap'), { childList: true, subtree: true });
                obsSec.observe(document.getElementById('worshipSections'), { childList: true, subtree: true });
                window.__obsHero = obsHero;
                window.__obsSec = obsSec;
            }"""
        )

        # Focus #bigClockCard and wait 3.2s
        self.page.evaluate(
            """() => {
                window.__bigRef = document.getElementById('bigClockCard');
                window.__bigRef.focus();
            }"""
        )
        cd_before = self.page.locator(".hc-cd").text_content()
        self.page.wait_for_timeout(3200)
        cd_after = self.page.locator(".hc-cd").text_content()

        result = self.page.evaluate(
            """() => {
                window.__obsHero.disconnect();
                window.__obsSec.disconnect();
                return {
                    mutations: window.__domMutations,
                    sameBigNode: document.activeElement === window.__bigRef,
                    activeId: document.activeElement?.id || null
                };
            }"""
        )
        self.assertNotEqual(cd_before, cd_after, "Expected .hc-cd to tick over 3.2s")
        self.assertEqual(result["mutations"]["heroAdded"], 0)
        self.assertEqual(result["mutations"]["heroRemoved"], 0)
        self.assertEqual(result["mutations"]["secAdded"], 0)
        self.assertEqual(result["mutations"]["secRemoved"], 0)
        self.assertTrue(result["sameBigNode"], "Expected focus to remain on exact #bigClockCard node")

        # Focus #miniClockBtn and wait 3.1s
        self.page.evaluate(
            """() => {
                window.__miniRef = document.getElementById('miniClockBtn');
                window.__miniRef.focus();
            }"""
        )
        self.page.wait_for_timeout(3100)
        self.assertTrue(self.page.evaluate("() => document.activeElement === window.__miniRef"))

        # Focus first .w-card and wait 3.1s
        self.page.evaluate(
            """() => {
                window.__cardRef = document.querySelector('#worshipSections .w-card');
                window.__cardRef.focus();
            }"""
        )
        self.page.wait_for_timeout(3100)
        self.assertTrue(self.page.evaluate("() => document.activeElement === window.__cardRef"))

    def test_excluded_talisman_absent_and_untimed_section_has_no_clock_badges(self):
        audit = self.page.evaluate(
            """() => {
                const heroText = document.getElementById('heroClockWrap')?.textContent || '';
                const secText = document.getElementById('worshipSections')?.textContent || '';
                const has543Card = Boolean(document.querySelector('[data-station-id="m-543"]'));
                const anytimeGrid = document.querySelector('#worshipSections [data-section-mode="anytime"]');
                const anytimeCards = anytimeGrid ? anytimeGrid.querySelectorAll('.w-card').length : 0;
                const anytimeBadges = anytimeGrid ? anytimeGrid.querySelectorAll('.w-time-badge').length : -1;
                return {
                    heroHasSihr: heroText.includes('السحر'),
                    secHasSihr: secText.includes('تعويذ لإبطال السحر'),
                    has543Card,
                    anytimeCards,
                    anytimeBadges,
                };
            }"""
        )
        self.assertFalse(audit["heroHasSihr"], "Sorcery talisman must never appear in Hero Countdown")
        self.assertFalse(audit["secHasSihr"], "Sorcery talisman id=543 must not appear in #worshipSections")
        self.assertFalse(audit["has543Card"], "Station m-543 must not be rendered")
        self.assertGreater(audit["anytimeCards"], 0, "Expected untimed daily/weekly cards in anytime section")
        self.assertEqual(audit["anytimeBadges"], 0, "Untimed section cards must have 0 fabricated clock badges")

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "amli_prayer_times_hero.png"))
            anytime_grid = self.page.locator('#worshipSections [data-section-mode="anytime"]')
            anytime_grid.scroll_into_view_if_needed()
            self.page.wait_for_timeout(200)
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "amli_prayer_times_untimed.png"))

    def test_toggles_and_gps_invalidate_cache_immediately(self):
        if self.page.locator("#worshipOptionsPanel").is_hidden():
            self.page.locator("#worshipOptionsToggle").click()
        for toggle_id in ("#toggleShuruq", "#toggleAsrFadila", "#toggleIshaOpt"):
            key_before = self.page.evaluate("() => worshipCache.key")
            self.page.locator(toggle_id).click()
            key_after = self.page.evaluate("() => worshipCache.key")
            self.assertNotEqual(key_before, key_after, f"Expected {toggle_id} to invalidate worshipCache")

        key_before_gps = self.page.evaluate("() => worshipCache.key")
        self.page.evaluate(
            """() => {
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(success) {
                            success({ coords: { latitude: 35.6892, longitude: 51.3890 } });
                        }
                    }
                });
                requestGPS(false);
            }"""
        )
        key_after_gps = self.page.evaluate("() => worshipCache.key")
        self.assertNotEqual(key_before_gps, key_after_gps, "Expected GPS update to invalidate worshipCache")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    ScheduleMetadataE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
