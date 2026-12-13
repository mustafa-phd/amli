#!/usr/bin/env python3
"""Headless Chromium E2E verification for Phase 4:
1. Timer filter chips with locked obligatory acts & exact Nawafil <-> Night Prayer lock logic + persistence.
2. Full-width obligatory prayer grouping with associated acts underneath and group divider lines.
3. Act source display on `!` icon in both #modalRoot and #readerView (light & dark, desktop 1280px & mobile 360px).
"""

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


class Phase4E2ETests(unittest.TestCase):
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

    def _open_page(self, width=1280, height=800, theme="light", path="/index.html"):
        context = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        page_errors = []
        console_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text) if msg.type == "error" else None,
        )
        if theme == "dark":
            page.add_init_script("localStorage.setItem('mafatih_theme', 'dark');")
        else:
            page.add_init_script("localStorage.setItem('mafatih_theme', 'light');")
        page.goto(f"{self.base_url}{path}", wait_until="domcontentloaded")
        return context, page, page_errors, console_errors

    def test_timer_filters_and_nawafil_night_prayer_lock_transitions(self):
        ctx, page, page_errors, console_errors = self._open_page(width=1280, height=800, theme="light")
        try:
            page.wait_for_selector("#timerFilterBar .timer-filter-chip")
            page.wait_for_selector("#worshipSections .w-card-wrap")

            oblig = page.locator('#timerFilterBar [data-filter-key="obligatory"]')
            night = page.locator('#timerFilterBar [data-filter-key="nightPrayer"]')
            nawafil = page.locator('#timerFilterBar [data-filter-key="nawafil"]')
            taqibat = page.locator('#timerFilterBar [data-filter-key="taqibat"]')
            adhkar = page.locator('#timerFilterBar [data-filter-key="adhkar"]')

            # 1. Obligatory is always enabled & locked
            self.assertEqual(oblig.get_attribute("aria-pressed"), "true")
            self.assertEqual(oblig.get_attribute("aria-disabled"), "true")
            oblig.click(force=True)
            self.assertEqual(oblig.get_attribute("aria-pressed"), "true")
            self.assertEqual(oblig.get_attribute("aria-disabled"), "true")

            # Default state: nawafil ON -> nightPrayer ON & locked
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-disabled"), "true")

            # Turn off Nawafil -> nightPrayer unlocks and stays ON (default nightPrayerBeforeNawafil === true)
            nawafil.click()
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "false")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertIsNone(night.get_attribute("aria-disabled"))
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="nafila_dhuhr"]').count(), 0)
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="layl"]').count(), 1)

            # Turn off Night Prayer
            night.click()
            self.assertEqual(night.get_attribute("aria-pressed"), "false")
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="layl"]').count(), 0)

            # Transition 1: Night Prayer OFF -> enable Nawafil -> Night Prayer auto-ON & locked
            nawafil.click()
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-disabled"), "true")
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="layl"]').count(), 1)
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="nafila_dhuhr"]').count(), 1)

            # Attempt to click locked Night Prayer -> stays ON & locked
            night.click(force=True)
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-disabled"), "true")

            # Reload -> persistence of both toggles and nightPrayerBeforeNawafil === false
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#timerFilterBar .timer-filter-chip")
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-disabled"), "true")

            # Disable Nawafil after reload -> Night Prayer auto-OFF & unlocked
            nawafil.click()
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "false")
            self.assertEqual(night.get_attribute("aria-pressed"), "false")
            self.assertIsNone(night.get_attribute("aria-disabled"))
            self.assertEqual(page.locator('#worshipSections .w-card-wrap[data-station-id="layl"]').count(), 0)

            # Transition 2: Night Prayer ON -> enable Nawafil -> stays ON & locked -> disable Nawafil -> stays ON & unlocked
            night.click()
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            nawafil.click()
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertEqual(night.get_attribute("aria-disabled"), "true")
            nawafil.click()
            self.assertEqual(nawafil.get_attribute("aria-pressed"), "false")
            self.assertEqual(night.get_attribute("aria-pressed"), "true")
            self.assertIsNone(night.get_attribute("aria-disabled"))

            # Toggle taqibat & adhkar off -> obligatory prayers remain
            taqibat.click()
            adhkar.click()
            self.assertEqual(taqibat.get_attribute("aria-pressed"), "false")
            self.assertEqual(adhkar.get_attribute("aria-pressed"), "false")
            for pid in ("subh", "dhuhr", "asr", "maghrib", "isha"):
                self.assertEqual(
                    page.locator(f'#worshipSections .w-card-wrap[data-station-id="{pid}"]').count(),
                    1,
                    f"Obligatory prayer {pid} must remain visible",
                )

            self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
        finally:
            ctx.close()

    def test_obligatory_prayer_grouping_and_responsive_rtl_light_dark(self):
        configs = [
            (1280, 800, "light", "phase4-desktop-light.png"),
            (1280, 800, "dark", "phase4-desktop-dark.png"),
            (360, 800, "light", "phase4-mobile-light.png"),
            (360, 800, "dark", "phase4-mobile-dark.png"),
        ]
        for width, height, theme, filename in configs:
            with self.subTest(viewport=f"{width}x{height}", theme=theme):
                ctx, page, page_errors, console_errors = self._open_page(width=width, height=height, theme=theme)
                try:
                    page.wait_for_selector("#worshipSections .prayer-group")
                    page.wait_for_selector("#timerFilterBar .timer-filter-chip")

                    audit = page.evaluate(
                        """() => {
                            const docScrollWidth = document.documentElement.scrollWidth;
                            const docClientWidth = document.documentElement.clientWidth;
                            const themeAttr = document.documentElement.getAttribute('data-theme');
                            const dirAttr = document.documentElement.getAttribute('dir');
                            const prayerGroups = Array.from(document.querySelectorAll('#worshipSections .prayer-group'));
                            const dividers = document.querySelectorAll('#worshipSections .worship-group-divider').length;
                            const fullWidthChecks = prayerGroups.map(grp => {
                                const grid = grp.closest('.two-col-grid');
                                const grpRect = grp.getBoundingClientRect();
                                const gridRect = grid ? grid.getBoundingClientRect() : grpRect;
                                const prayerCard = grp.querySelector(':scope > .w-card-wrap.is-obligatory-prayer');
                                const cardRect = prayerCard ? prayerCard.getBoundingClientRect() : null;
                                const acts = grp.querySelector(':scope > .prayer-group-acts');
                                const actsRect = acts ? acts.getBoundingClientRect() : null;
                                return {
                                    id: grp.dataset.prayerGroup,
                                    groupFullWidth: Math.abs(grpRect.width - gridRect.width) <= 2,
                                    cardFullWidth: cardRect ? Math.abs(cardRect.width - grpRect.width) <= 2 : false,
                                    actsBelowCard: actsRect && cardRect ? actsRect.top >= cardRect.bottom - 1 : true,
                                };
                            });
                            return {
                                docScrollWidth,
                                docClientWidth,
                                themeAttr,
                                dirAttr,
                                prayerGroupCount: prayerGroups.length,
                                dividers,
                                fullWidthChecks,
                            };
                        }"""
                    )

                    self.assertEqual(audit["themeAttr"], theme)
                    self.assertEqual(audit["dirAttr"], "rtl")
                    self.assertLessEqual(
                        audit["docScrollWidth"],
                        audit["docClientWidth"],
                        f"Horizontal overflow at {width}x{height} ({theme}): {audit}",
                    )
                    self.assertEqual(audit["prayerGroupCount"], 5, f"Expected 5 obligatory prayer groups: {audit}")
                    self.assertGreater(audit["dividers"], 0, "Expected divider lines between prayer groups")
                    for chk in audit["fullWidthChecks"]:
                        self.assertTrue(chk["groupFullWidth"], f"Prayer group not full width: {chk}")
                        self.assertTrue(chk["cardFullWidth"], f"Obligatory prayer card not full width: {chk}")
                        self.assertTrue(chk["actsBelowCard"], f"Associated acts not directly below prayer card: {chk}")

                    if self.screenshot_dir:
                        page.screenshot(path=str(self.screenshot_dir / filename))

                    self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
                    self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
                finally:
                    ctx.close()

    def test_act_source_bang_icon_in_modal_and_reader(self):
        ctx, page, page_errors, console_errors = self._open_page(width=1280, height=800, theme="light")
        try:
            page.wait_for_selector('#worshipSections .w-card[data-station-id="dhuhr"]')

            # 1. Core station modal (#modalRoot) -> ! button next to close button
            page.locator('#worshipSections .w-card[data-station-id="dhuhr"]').click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            dlg_src_btn = page.locator("#dlgSourceBtn")
            dlg_src_pop = page.locator("#dlgSourcePopover")
            self.assertTrue(dlg_src_btn.is_visible(), "#dlgSourceBtn must be visible for station modal")
            self.assertEqual(dlg_src_btn.get_attribute("aria-expanded"), "false")
            self.assertTrue(dlg_src_pop.is_hidden())

            dlg_src_btn.click()
            self.assertEqual(dlg_src_btn.get_attribute("aria-expanded"), "true")
            self.assertTrue(dlg_src_pop.is_visible())
            self.assertIn("مصدر العمل", dlg_src_pop.text_content())
            self.assertIn("المصدر غير محدد", dlg_src_pop.text_content())

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase4-source-popover-modal.png"))

            # Escape closes popover first, keeps modal open
            page.keyboard.press("Escape")
            self.assertTrue(dlg_src_pop.is_hidden())
            self.assertEqual(dlg_src_btn.get_attribute("aria-expanded"), "false")
            self.assertTrue(page.locator("#modalRoot").is_visible())

            # Second Escape closes modal
            page.keyboard.press("Escape")
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # 2. Mafatih item reader (#readerView) -> ! button toggles verified source metadata
            page.wait_for_selector("#worshipSections .w-drawer-toggle")
            page.locator("#worshipSections .w-drawer-toggle").first.click()
            page.wait_for_selector("#worshipSections .w-drawer-item")
            page.locator("#worshipSections .w-drawer-item").first.click()
            page.wait_for_selector("#readerView:not([hidden])")
            page.wait_for_function("() => typeof state !== 'undefined' && state.citationsLoaded === true", timeout=10000)

            reader_src_btn = page.locator("#readerSourceBtn")
            reader_src_pop = page.locator("#readerSourcePopover")
            self.assertTrue(reader_src_btn.is_visible())
            self.assertEqual(reader_src_btn.get_attribute("aria-expanded"), "false")

            reader_src_btn.click()
            self.assertEqual(reader_src_btn.get_attribute("aria-expanded"), "true")
            self.assertTrue(reader_src_pop.is_visible())
            pop_text = reader_src_pop.text_content() or ""
            self.assertIn("مصدر العمل", pop_text)
            self.assertTrue(len(pop_text.strip()) > 12, f"Expected real source metadata in popover: {pop_text}")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "phase4-source-popover-reader.png"))

            # Escape closes reader source popover first, keeps reader open
            page.keyboard.press("Escape")
            self.assertTrue(reader_src_pop.is_hidden())
            self.assertEqual(reader_src_btn.get_attribute("aria-expanded"), "false")
            self.assertTrue(page.locator("#readerView").is_visible())

            self.assertEqual(page_errors, [], f"Page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Console errors: {console_errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        Phase4E2ETests.screenshot_dir = Path(args.screenshot_dir)
        Phase4E2ETests.screenshot_dir.mkdir(parents=True, exist_ok=True)
    unittest.main(argv=[__file__] + remaining)
