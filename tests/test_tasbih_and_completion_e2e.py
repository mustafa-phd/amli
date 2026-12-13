#!/usr/bin/env python3
"""Headless Chromium E2E verification for inline completion toggles, daily log, and Tasbih modal."""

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


class TasbihAndCompletionE2ETests(unittest.TestCase):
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

    def new_mobile_page(self, width=390, height=844):
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            service_workers="block",
        )
        page = ctx.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        return ctx, page, errors

    def test_inline_checkoff_persistence_and_pruning(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")

            # Seed an old >7-day entry and reload to verify pruning on startup
            page.evaluate("""() => {
                localStorage.setItem('mafatih_daily_log', JSON.stringify({
                    '2020-01-01': { subh: true }
                }));
            }""")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")

            pruned_log = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_daily_log') || '{}')")
            self.assertNotIn("2020-01-01", pruned_log)

            # Tap Dhuhr card check-off button without opening detail modal
            dhuhr_chk = page.locator("#worshipSections .w-card-wrap[data-station-id='dhuhr'] .card-check-btn")
            dhuhr_chk.click()
            self.assertEqual(dhuhr_chk.get_attribute("aria-pressed"), "true")
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            summary_text = page.locator("#dailySummaryBar").text_content()
            self.assertIn("1/5 فرائض", summary_text)

            # Verify no horizontal overflow on 390px mobile
            overflow = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth")
            self.assertFalse(overflow, "Unexpected horizontal overflow on #tab-times")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_times_checked_and_fab.png"))

            # Reload and verify persistence
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")
            self.assertEqual(
                page.locator("#worshipSections .w-card-wrap[data-station-id='dhuhr'] .card-check-btn").get_attribute("aria-pressed"),
                "true",
            )
            self.assertIn("1/5 فرائض", page.locator("#dailySummaryBar").text_content())
            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_contextual_launch_buttons_and_zahra_flow(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card[data-station-id='layl']")

            # Open Salat al-Layl modal and verify all 3 contextual launch buttons
            page.locator("#worshipSections .w-card[data-station-id='layl']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            launch_btns = page.locator("#dlgBody .tasbih-launch-btn")
            self.assertEqual(launch_btns.count(), 3)

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_layl_modal_tasbih_links.png"))

            # Launch 300x Al-Afw from Layl modal -> closes modal and jumps to #tab-tracker
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='afw300']").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "العفو")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 300")

            # Launch Tasbih al-Zahra from Layl modal and complete 34 -> 33 -> 33 in #tab-tracker
            page.locator("#tab-btn-times").click()
            page.locator("#worshipSections .w-card[data-station-id='layl']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='zahra']").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الله أكبر")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 34")

            # Tap 34 times -> stage 2 (الحمد لله)
            page.evaluate("""() => {
                const btn = document.getElementById('trackerTasbihTapBtn');
                for (let i = 0; i < 34; i++) btn.click();
            }""")
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الحمد لله")
            self.assertEqual(page.locator("#trackerTasbihCountMain").text_content(), "0")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tasbih_zahra_stage2.png"))

            # Tap 66 more times -> completes at 100
            page.evaluate("""() => {
                const btn = document.getElementById('trackerTasbihTapBtn');
                for (let i = 0; i < 66; i++) btn.click();
            }""")
            self.assertFalse(page.locator("#trackerTasbihCompleteBanner").is_hidden())
            self.assertIn("100/100", page.locator("#trackerTasbihCompleteMsg").text_content())

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tasbih_zahra_complete.png"))

            # Reload and verify Tasbih state persisted in localStorage and tracker tab badge shows 100
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")
            self.assertEqual(page.locator("#tasbihFab").count(), 0)
            self.assertEqual(page.locator("#tasbihModalRoot").count(), 0)
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "100")

            # Verify tracker tab badge remains visible across all non-tracker tabs and #tasbihFab is absent
            for tab_id in ["tab-btn-calendar", "tab-btn-other", "tab-btn-library", "tab-btn-times"]:
                page.locator(f"#{tab_id}").click()
                self.assertEqual(page.locator("#tasbihFab").count(), 0)
                self.assertTrue(page.locator("#trackerTabBadge").is_visible())
                self.assertEqual(page.locator("#trackerTabBadge").text_content(), "100")

            # Switch to dark mode and navigate directly to #tab-tracker in one tap
            page.locator("#themeBtn").click()
            page.locator("#tab-btn-tracker").click()
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tasbih_dark_mode.png"))

            # Resetting Tasbih hides the tracker tab badge
            page.locator("#trackerTasbihResetBtn").click()
            self.assertTrue(page.locator("#trackerTabBadge").is_hidden())

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_zero_tap_interception_on_mobile_viewports(self):
        overlap_js = """(selectors) => {
            const blocked = [];
            for (const sel of selectors) {
                const els = Array.from(document.querySelectorAll(sel)).filter(el => {
                    if (el.closest('[hidden]')) return false;
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
                });
                for (const el of els) {
                    const r = el.getBoundingClientRect();
                    const cx = r.left + r.width / 2;
                    const cy = r.top + r.height / 2;
                    const hit = document.elementFromPoint(cx, cy);
                    if (!hit || (!el.contains(hit) && !hit.contains(el))) {
                        blocked.push({
                            selector: sel,
                            id: el.id || '',
                            hitTag: hit ? hit.tagName : null,
                            hitId: hit ? hit.id : null,
                            hitClass: hit ? hit.className : null,
                        });
                    }
                }
            }
            return blocked;
        }"""

        tab_checks = [
            ("tab-btn-times", [".card-check-btn", ".w-card", "#anytimeShelfToggle"]),
            ("tab-btn-calendar", ["#calSearchInput"]),
            ("tab-btn-other", [".lib-card"]),
            ("tab-btn-library", [".lib-card"]),
            ("tab-btn-tracker", ["#trackerTasbihTapBtn"]),
        ]

        for width, height in [(390, 844), (360, 800)]:
            ctx, page, errors = self.new_mobile_page(width, height)
            try:
                page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
                page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")
                self.assertEqual(page.locator("#tasbihFab").count(), 0)
                self.assertEqual(page.locator("#tasbihModalRoot").count(), 0)

                for tab_btn_id, selectors in tab_checks:
                    page.locator(f"#{tab_btn_id}").click()
                    max_y = page.evaluate("() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)")
                    for scroll_y in [0, max_y // 2, max_y]:
                        page.evaluate("(y) => window.scrollTo(0, y)", scroll_y)
                        blocked = page.evaluate(overlap_js, selectors)
                        self.assertEqual(
                            blocked,
                            [],
                            f"Tap interception detected on {tab_btn_id} at {width}x{height} scroll={scroll_y}: {blocked}",
                        )
                self.assertEqual(errors, [])
            finally:
                ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    TasbihAndCompletionE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[os.path.basename(__file__)] + remaining)
