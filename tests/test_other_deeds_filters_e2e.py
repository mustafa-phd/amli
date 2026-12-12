#!/usr/bin/env python3
"""Playwright E2E test for Other Deeds horizontal chip rail and empty-state reset."""

import http.server
import os
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path.split("?")[0] == "/api/mafatih/index":
            self.path = "/data/mafatih_index.json"
        return super().do_GET()

    def log_message(self, format, *args):
        pass


class OtherDeedsFiltersE2E(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        ss_env = os.environ.get("SCREENSHOT_DIR", "").strip()
        cls.screenshot_dir = Path(ss_env) if ss_env else None
        if cls.screenshot_dir:
            cls.screenshot_dir.mkdir(parents=True, exist_ok=True)

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_mobile_other_deeds_chips_and_empty_state_reset(self):
        console_errors = []
        with sync_playwright() as p:
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
            )
            page.on("pageerror", lambda err: console_errors.append(str(err)))

            page.goto(f"http://127.0.0.1:{self.port}/index.html", wait_until="networkidle")
            page.click("#tab-btn-other")
            page.wait_for_selector("#otherTagChips .chip", timeout=5000)
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)

            metrics = page.evaluate(
                """() => {
                    const rail = document.getElementById('otherTagChips');
                    const chips = Array.from(rail.querySelectorAll('.chip'));
                    const tops = [...new Set(chips.map(c => Math.round(c.getBoundingClientRect().top)))];
                    const grid = document.getElementById('otherGrid');
                    return {
                        chipCount: chips.length,
                        railHeight: rail.getBoundingClientRect().height,
                        rowCount: tops.length,
                        cardCount: grid.querySelectorAll('.lib-card').length,
                        firstActive: chips[0]?.getAttribute('aria-pressed'),
                    };
                }"""
            )
            self.assertLessEqual(metrics["chipCount"], 10, f"Too many chips: {metrics['chipCount']}")
            self.assertEqual(metrics["rowCount"], 1, f"Chips wrapped into {metrics['rowCount']} rows")
            self.assertLessEqual(metrics["railHeight"], 48, f"Rail height {metrics['railHeight']}px > 48px")
            self.assertGreater(metrics["cardCount"], 0)
            self.assertEqual(metrics["firstActive"], "true")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-mobile.png"))

            # Tap a category chip and verify aria-pressed + filtered cards
            ziyarat_chip = page.locator("#otherTagChips .chip", has_text="الزيارات")
            ziyarat_chip.click()
            self.assertEqual(ziyarat_chip.get_attribute("aria-pressed"), "true")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)

            # Enter a non-matching query and verify empty-state card + reset button
            page.fill("#otherSearchInput", "عبارةغيرموجودة123")
            page.wait_for_selector("#otherEmptyResetBtn", timeout=5000)
            empty_info = page.evaluate(
                """() => {
                    const card = document.querySelector('#otherGrid .other-empty');
                    const btn = document.getElementById('otherEmptyResetBtn');
                    return {
                        hasCard: !!card,
                        role: card ? card.getAttribute('role') : null,
                        text: card ? card.textContent.trim() : '',
                        btnVisible: !!btn && btn.getBoundingClientRect().height > 0,
                    };
                }"""
            )
            self.assertTrue(empty_info["hasCard"])
            self.assertEqual(empty_info["role"], "status")
            self.assertIn("لا توجد أعمال مطابقة", empty_info["text"])
            self.assertTrue(empty_info["btnVisible"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-empty-state.png"))

            # One-tap reset restores default deed list
            page.click("#otherEmptyResetBtn")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
            restored = page.evaluate(
                """() => ({
                    searchVal: document.getElementById('otherSearchInput').value,
                    allPressed: document.querySelector('#otherTagChips .chip')?.getAttribute('aria-pressed'),
                    cardCount: document.querySelectorAll('#otherGrid .lib-card').length,
                })"""
            )
            self.assertEqual(restored["searchVal"], "")
            self.assertEqual(restored["allPressed"], "true")
            self.assertGreater(restored["cardCount"], 0)
            self.assertEqual(console_errors, [], f"Console errors: {console_errors}")

            browser.close()


if __name__ == "__main__":
    unittest.main()
