#!/usr/bin/env python3
"""Playwright E2E test for Other Deeds compact filter toolbar, multi-facet bottom sheet, and empty-state recovery."""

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

    def test_mobile_filter_toolbar_sheet_live_counts_and_empty_state(self):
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
            page.wait_for_selector("#otherFilterBar", timeout=5000)
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)

            # 1. Compact single-row filter toolbar <= 48px and no #otherTagChips wall
            metrics = page.evaluate(
                """() => {
                    const bar = document.getElementById('otherFilterBar');
                    const chips = document.getElementById('otherTagChips');
                    const grid = document.getElementById('otherGrid');
                    const badge = document.getElementById('otherFilterCountBadge');
                    return {
                        hasChipWall: !!chips,
                        barHeight: bar ? bar.getBoundingClientRect().height : 999,
                        gridTop: grid ? grid.getBoundingClientRect().top : 999,
                        cardCount: grid ? grid.querySelectorAll('.lib-card').length : 0,
                        badgeHidden: badge ? badge.hidden : null,
                    };
                }"""
            )
            self.assertFalse(metrics["hasChipWall"], "Inline #otherTagChips wall should be removed")
            self.assertLessEqual(metrics["barHeight"], 48, f"Toolbar height {metrics['barHeight']}px > 48px")
            self.assertGreater(metrics["cardCount"], 0)
            self.assertTrue(metrics["badgeHidden"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-mobile.png"))

            # 2. Open filter bottom sheet and verify both Deed Type and Occasion sections with live counts
            page.click("#openCatsBtn")
            page.wait_for_selector("#catModalRoot:not([hidden])", timeout=5000)
            page.wait_for_selector("#filterTypeList .filter-opt", timeout=5000)
            page.wait_for_selector("#mobileCatList .filter-opt", timeout=5000)

            # Select Deed Type 'أحراز وعوذات' and verify live counts update & 0-match occasions disable
            page.locator('#filterTypeList .filter-opt[data-value="أحراز وعوذات"]').click()
            sheet_state = page.evaluate(
                """() => {
                    const occBtns = Array.from(document.querySelectorAll('#mobileCatList .filter-opt'));
                    const disabledOccs = occBtns.filter(b => b.disabled);
                    const applyText = document.getElementById('filterApplyBtn')?.textContent?.trim() || '';
                    return {
                        typeCount: document.querySelectorAll('#filterTypeList .filter-opt').length,
                        occCount: occBtns.length,
                        disabledOccCount: disabledOccs.length,
                        applyText,
                    };
                }"""
            )
            self.assertGreater(sheet_state["typeCount"], 2)
            self.assertGreater(sheet_state["occCount"], 2)
            self.assertGreater(sheet_state["disabledOccCount"], 0, "Expected 0-match occasions to be disabled")
            self.assertIn("عرض النتائج", sheet_state["applyText"])

            # Also select an enabled occasion ('الأحراز والعوذات')
            page.locator('#mobileCatList .filter-opt[data-value="الأحراز والعوذات"]').click()

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-filter-sheet.png"))

            # Apply filters
            page.click("#filterApplyBtn")
            page.wait_for_selector("#catModalRoot[hidden]", state="attached", timeout=5000)
            page.wait_for_selector("#otherActivePills .ofb-pill", timeout=5000)

            applied = page.evaluate(
                """() => ({
                    badgeText: document.getElementById('otherFilterCountBadge')?.textContent?.trim(),
                    badgeHidden: document.getElementById('otherFilterCountBadge')?.hidden,
                    pillCount: document.querySelectorAll('#otherActivePills .ofb-pill').length,
                    barHeight: document.getElementById('otherFilterBar')?.getBoundingClientRect().height,
                    cardCount: document.querySelectorAll('#otherGrid .lib-card').length,
                })"""
            )
            self.assertFalse(applied["badgeHidden"])
            self.assertEqual(applied["badgeText"], "2")
            self.assertEqual(applied["pillCount"], 2)
            self.assertLessEqual(applied["barHeight"], 48)
            self.assertGreater(applied["cardCount"], 0)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-filtered.png"))

            # 3. Enter a non-matching query -> contextual empty state with separate clear-filters / clear-search / reset-all
            page.fill("#otherSearchInput", "عبارةغيرموجودة123")
            page.wait_for_selector("#otherEmptyResetBtn", timeout=5000)
            empty_info = page.evaluate(
                """() => {
                    const card = document.querySelector('#otherGrid .other-empty');
                    return {
                        hasCard: !!card,
                        role: card ? card.getAttribute('role') : null,
                        text: card ? card.textContent.trim() : '',
                        hasClearFilters: !!document.getElementById('otherEmptyClearFiltersBtn'),
                        hasClearSearch: !!document.getElementById('otherEmptyClearSearchBtn'),
                        hasResetAll: !!document.getElementById('otherEmptyResetBtn'),
                    };
                }"""
            )
            self.assertTrue(empty_info["hasCard"])
            self.assertEqual(empty_info["role"], "status")
            self.assertIn("عبارةغيرموجودة123", empty_info["text"])
            self.assertIn("أحراز وعوذات", empty_info["text"])
            self.assertTrue(empty_info["hasClearFilters"])
            self.assertTrue(empty_info["hasClearSearch"])
            self.assertTrue(empty_info["hasResetAll"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "other-deeds-empty-state.png"))

            # Click clear filters -> keeps search query, removes active filters
            page.click("#otherEmptyClearFiltersBtn")
            after_clear_filters = page.evaluate(
                """() => ({
                    searchVal: document.getElementById('otherSearchInput').value,
                    badgeHidden: document.getElementById('otherFilterCountBadge').hidden,
                })"""
            )
            self.assertEqual(after_clear_filters["searchVal"], "عبارةغيرموجودة123")
            self.assertTrue(after_clear_filters["badgeHidden"])

            # Click reset button -> restores default deed list
            page.click("#otherEmptyResetBtn")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
            restored = page.evaluate(
                """() => ({
                    searchVal: document.getElementById('otherSearchInput').value,
                    badgeHidden: document.getElementById('otherFilterCountBadge').hidden,
                    cardCount: document.querySelectorAll('#otherGrid .lib-card').length,
                })"""
            )
            self.assertEqual(restored["searchVal"], "")
            self.assertTrue(restored["badgeHidden"])
            self.assertGreater(restored["cardCount"], 0)
            self.assertEqual(console_errors, [], f"Console errors: {console_errors}")

            browser.close()


if __name__ == "__main__":
    unittest.main()
