#!/usr/bin/env python3
"""Headless Chromium E2E verification for curated core timeline, contextual Mafatih drawers,
collapsible untimed shelf, zero-DOM-replacement steady-state ticks, focus retention, and responsive layout.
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

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def start_static_server(directory: Path):
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, f"http://127.0.0.1:{port}"


class CoreTimelineDrawersE2ETests(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.server, cls.base_url = start_static_server(REPO_ROOT)
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(headless=True, args=["--no-sandbox"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def _open_page(self, width=390, height=844):
        context = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.route("https://**", lambda route: route.abort())
        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#bigClockCard")
        page.wait_for_selector("#worshipSections .w-card")
        page.wait_for_function("() => typeof state !== 'undefined' && state.data && state.data.length > 0 && state.dataLoaded")
        page.wait_for_selector("#worshipSections .w-drawer-toggle")
        page.wait_for_selector("#anytimeShelfToggle")
        return context, page, page_errors

    def test_core_timeline_count_hero_restriction_and_drawers_mobile_and_desktop(self):
        context, page, page_errors = self._open_page(390, 844)
        try:
            # 1. Verify timeline renders only curated core stations (17 when showShuruq is off, 18 when on)
            page.locator("#timesOptionsBtn").click()
            page.wait_for_selector("#toggleShuruq")
            shuruq_on = page.locator("#toggleShuruq").is_checked()
            expected_count = 18 if shuruq_on else 17
            cards_count = page.locator("#worshipSections .w-card").count()
            self.assertEqual(cards_count, expected_count, f"Expected {expected_count} core .w-card items, got {cards_count}")
            self.assertEqual(page.locator('#worshipSections .w-card[data-station-id="morning_deeds"]').count(), 1, "morning_deeds must be rendered")
            self.assertEqual(page.locator('#worshipSections .w-card[data-station-id="duha"]').count(), 0, "duha must be omitted")

            # Toggle showShuruq inside options sheet and verify count updates by 1
            page.locator("#toggleShuruq").click(force=True)
            toggled_count = page.locator("#worshipSections .w-card").count()
            self.assertEqual(toggled_count, 17 if shuruq_on else 18)
            page.locator("#toggleShuruq").click(force=True)
            self.assertEqual(page.locator("#worshipSections .w-card").count(), expected_count)
            page.locator("#dlgCloseBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # 2. Verify Hero Countdown Card tracks ONLY core stations and never shows id=543
            hero_audit = page.evaluate(
                """() => {
                    const big = worshipRenderState.big?.item;
                    const small = worshipRenderState.small?.item;
                    const heroText = document.getElementById('heroClockWrap')?.textContent || '';
                    const secText = document.getElementById('worshipSections')?.textContent || '';
                    return {
                        bigIsCore: Boolean(big && big.isCore && !big.rawItem),
                        smallIsCore: Boolean(small && small.isCore && !small.rawItem),
                        heroHasSihr: heroText.includes('السحر'),
                        secHasSihr: secText.includes('تعويذ لإبطال السحر'),
                        has543Card: Boolean(document.querySelector('[data-station-id="m-543"]')),
                        overflowX: document.documentElement.scrollWidth > window.innerWidth,
                    };
                }"""
            )
            self.assertTrue(hero_audit["bigIsCore"], "Hero primary countdown must be a core station")
            self.assertTrue(hero_audit["smallIsCore"], "Hero secondary countdown must be a core station")
            self.assertFalse(hero_audit["heroHasSihr"], "Sorcery talisman must never appear in Hero Countdown")
            self.assertFalse(hero_audit["secHasSihr"], "Sorcery talisman must never appear in #worshipSections")
            self.assertFalse(hero_audit["has543Card"])
            self.assertFalse(hero_audit["overflowX"], "No horizontal overflow on 390px mobile")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_core_timeline_mobile.png"))

            # 3. Expand a core station drawer (subh) and verify ARIA, deed modal opening, and state persistence across 1s ticks
            subh_toggle = page.locator('#worshipSections .w-drawer-toggle[data-drawer-station="subh"]')
            self.assertEqual(subh_toggle.get_attribute("aria-expanded"), "false")
            subh_toggle.scroll_into_view_if_needed()
            subh_toggle.click()
            self.assertEqual(subh_toggle.get_attribute("aria-expanded"), "true")
            self.assertFalse(page.locator("#drawer-subh").is_hidden())
            self.assertGreater(page.locator("#drawer-subh .w-drawer-item").count(), 0)

            # Check no horizontal overflow with drawer open on 390px mobile
            self.assertFalse(page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"))

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_core_drawer_open_mobile.png"))

            # Expand untimed daily shelf and verify ARIA, no fake clock badges, and persistence
            shelf_toggle = page.locator("#anytimeShelfToggle")
            self.assertEqual(shelf_toggle.get_attribute("aria-expanded"), "false")
            shelf_toggle.scroll_into_view_if_needed()
            shelf_toggle.click()
            self.assertEqual(shelf_toggle.get_attribute("aria-expanded"), "true")
            self.assertFalse(page.locator("#anytimeShelfPanel").is_hidden())
            self.assertGreater(page.locator("#anytimeShelfPanel .shelf-deed-btn").count(), 0)
            self.assertEqual(page.locator("#anytimeShelfPanel .w-time-badge").count(), 0)

            if self.screenshot_dir:
                page.locator("#anytimeShelfPanel .shelf-deed-btn").first.scroll_into_view_if_needed()
                page.wait_for_timeout(150)
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_anytime_shelf_open_mobile.png"))

            # Wait for Material click ripple elements inside #worshipSections to finish cleanup before observing steady-state 1s ticks
            page.wait_for_timeout(700)

            # 4. Observe 0 DOM node replacements in #heroClockWrap and #worshipSections across 3.2s
            #    while both subh drawer and anytime shelf remain open and keyboard focus stays intact
            page.evaluate(
                """() => {
                    window.__mut = { heroAdded: 0, heroRemoved: 0, secAdded: 0, secRemoved: 0 };
                    const o1 = new MutationObserver(rs => rs.forEach(r => {
                        window.__mut.heroAdded += r.addedNodes.length;
                        window.__mut.heroRemoved += r.removedNodes.length;
                    }));
                    const o2 = new MutationObserver(rs => rs.forEach(r => {
                        window.__mut.secAdded += r.addedNodes.length;
                        window.__mut.secRemoved += r.removedNodes.length;
                    }));
                    o1.observe(document.getElementById('heroClockWrap'), { childList: true, subtree: true });
                    o2.observe(document.getElementById('worshipSections'), { childList: true, subtree: true });
                    window.__o1 = o1;
                    window.__o2 = o2;
                    window.__focusRef = document.getElementById('anytimeShelfToggle');
                    window.__focusRef.focus();
                }"""
            )
            cd_before = page.locator(".hc-cd").text_content()
            page.wait_for_timeout(3200)
            cd_after = page.locator(".hc-cd").text_content()
            tick_check = page.evaluate(
                """() => {
                    window.__o1.disconnect();
                    window.__o2.disconnect();
                    return {
                        mut: window.__mut,
                        sameFocus: document.activeElement === window.__focusRef,
                        subhStillOpen: !document.getElementById('drawer-subh').hidden,
                        shelfStillOpen: !document.getElementById('anytimeShelfPanel').hidden,
                    };
                }"""
            )
            self.assertNotEqual(cd_before, cd_after, "Expected hero countdown to tick over 3.2s")
            self.assertEqual(tick_check["mut"]["heroAdded"], 0)
            self.assertEqual(tick_check["mut"]["heroRemoved"], 0)
            self.assertEqual(tick_check["mut"]["secAdded"], 0)
            self.assertEqual(tick_check["mut"]["secRemoved"], 0)
            self.assertTrue(tick_check["sameFocus"], "Keyboard focus must persist across 3.2s of ticks")
            self.assertTrue(tick_check["subhStillOpen"], "Open station drawer must persist across 1s ticks")
            self.assertTrue(tick_check["shelfStillOpen"], "Open untimed shelf must persist across 1s ticks")

            # 5. Click a deed inside the drawer -> opens openItemModal (full-screen reader view)
            drawer_deed = page.locator("#drawer-subh .w-drawer-item").first
            drawer_deed.scroll_into_view_if_needed()
            drawer_deed.click()
            page.locator("#readerView").wait_for(state="visible", timeout=5000)
            self.assertTrue(page.locator("#readerTitle").text_content().strip())
            page.locator("#readerBackBtn").click()
            page.locator("#readerView").wait_for(state="hidden", timeout=5000)

            # 6. Click a deed inside the untimed shelf -> opens openItemModal (full-screen reader view)
            shelf_deed = page.locator("#anytimeShelfPanel .shelf-deed-btn").first
            shelf_deed.scroll_into_view_if_needed()
            shelf_deed.click()
            page.locator("#readerView").wait_for(state="visible", timeout=5000)
            self.assertTrue(page.locator("#readerTitle").text_content().strip())
            page.locator("#readerBackBtn").click()
            page.locator("#readerView").wait_for(state="hidden", timeout=5000)

            self.assertEqual(page_errors, [])
        finally:
            context.close()

        # 7. Desktop 1280x800 layout and screenshot check
        d_ctx, d_page, d_errors = self._open_page(1280, 800)
        try:
            self.assertFalse(d_page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"))
            d_page.locator('#worshipSections .w-drawer-toggle[data-drawer-station="subh"]').click()
            self.assertFalse(d_page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"))
            if self.screenshot_dir:
                d_page.screenshot(path=os.path.join(self.screenshot_dir, "amli_core_timeline_desktop.png"))
            self.assertEqual(d_errors, [])
        finally:
            d_ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    CoreTimelineDrawersE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
