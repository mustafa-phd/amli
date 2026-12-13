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

            # Reload and verify Tasbih state persisted in localStorage and both badges show 100
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")
            self.assertTrue(page.locator("#tasbihFab").is_visible())
            self.assertTrue(page.locator("#tasbihFabBadge").is_visible())
            self.assertEqual(page.locator("#tasbihFabBadge").text_content(), "100")
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "100")

            # Verify compact 48x48px circular FAB on mobile
            fab_box = page.locator("#tasbihFab").bounding_box()
            self.assertIsNotNone(fab_box)
            self.assertAlmostEqual(fab_box["width"], 48, delta=1.5)
            self.assertAlmostEqual(fab_box["height"], 48, delta=1.5)
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tasbih_fab_with_badge.png"))

            # Verify #tasbihFab remains visible across all non-tracker tabs and hidden on tracker
            for tab_id in ["tab-btn-calendar", "tab-btn-other", "tab-btn-library", "tab-btn-times"]:
                page.locator(f"#{tab_id}").click()
                self.assertTrue(page.locator("#tasbihFab").is_visible())
                self.assertTrue(page.locator("#tasbihFabBadge").is_visible())
                self.assertEqual(page.locator("#tasbihFabBadge").text_content(), "100")
                self.assertTrue(page.locator("#trackerTabBadge").is_visible())
                self.assertEqual(page.locator("#trackerTabBadge").text_content(), "100")

            # Switch to dark mode and launch Tasbih modal directly from #tasbihFab
            page.locator("#themeBtn").click()
            page.locator("#tasbihFab").click()
            page.wait_for_selector("#tasbihModalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tasbih_dark_mode.png"))
            page.locator("#tasbihDlgCloseBtn").click()
            self.assertTrue(page.locator("#tasbihModalRoot").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Navigate to #tab-tracker and verify #tasbihFab hides; resetting hides both badges
            page.locator("#tab-btn-tracker").click()
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            page.locator("#trackerTasbihResetBtn").click()
            self.assertTrue(page.locator("#trackerTabBadge").is_hidden())
            self.assertTrue(page.locator("#tasbihFabBadge").is_hidden())

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_fab_clearance_modal_hiding_input_focus_and_scroll_autohide(self):
        clearance_js = """(panelSelector) => {
            const panel = document.querySelector(panelSelector);
            const fab = document.getElementById('tasbihFab');
            if (!panel || !fab) return { ok: false, reason: 'missing panel or fab' };
            // Measure against resting (non-scroll-hidden) FAB position
            const wasScrollHidden = fab.classList.contains('is-scroll-hidden');
            fab.classList.remove('is-scroll-hidden');
            const fabRect = fab.getBoundingClientRect();
            const controls = Array.from(
                panel.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex="0"]')
            ).filter(el => {
                if (el.closest('[hidden]')) return false;
                const st = getComputedStyle(el);
                if (st.display === 'none' || st.visibility === 'hidden') return false;
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            });
            let maxBottom = -Infinity;
            let lastId = '';
            for (const el of controls) {
                const r = el.getBoundingClientRect();
                if (r.bottom > maxBottom) {
                    maxBottom = r.bottom;
                    lastId = el.id || el.className || el.tagName;
                }
            }
            if (wasScrollHidden) fab.classList.add('is-scroll-hidden');
            return {
                ok: controls.length > 0,
                fabTop: fabRect.top,
                fabWidth: fabRect.width,
                fabHeight: fabRect.height,
                maxBottom,
                clearance: fabRect.top - maxBottom,
                lastId,
            };
        }"""

        # 1. Verify >= 16px bottom clearance at max scroll on #tab-times, #tab-calendar, #tab-other
        # across 390x844, 360x800, and 1280x800
        for width, height in [(390, 844), (360, 800), (1280, 800)]:
            ctx, page, errors = self.new_mobile_page(width, height)
            try:
                page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
                page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")

                for tab_btn_id, panel_sel in [
                    ("tab-btn-times", "#tab-times"),
                    ("tab-btn-calendar", "#tab-calendar"),
                    ("tab-btn-other", "#tab-other"),
                ]:
                    page.locator(f"#{tab_btn_id}").click()
                    page.wait_for_timeout(120)
                    max_y = page.evaluate("() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)")
                    page.evaluate("(y) => window.scrollTo({ top: y, behavior: 'instant' })", max_y)
                    page.wait_for_timeout(120)
                    metrics = page.evaluate(clearance_js, panel_sel)
                    self.assertTrue(metrics["ok"], f"No controls found on {panel_sel} at {width}x{height}")
                    if width < 1024:
                        self.assertAlmostEqual(metrics["fabWidth"], 48, delta=1.5)
                        self.assertAlmostEqual(metrics["fabHeight"], 48, delta=1.5)
                    self.assertGreaterEqual(
                        metrics["clearance"],
                        16,
                        f"Expected >=16px clearance on {panel_sel} at {width}x{height}, got {metrics}",
                    )
                    if self.screenshot_dir and width == 390 and tab_btn_id == "tab-btn-times":
                        page.evaluate("() => document.getElementById('tasbihFab').classList.remove('is-scroll-hidden')")
                        page.wait_for_timeout(260)
                        page.screenshot(path=os.path.join(self.screenshot_dir, "amli_times_max_scroll_clearance.png"))

                self.assertEqual(errors, [])
            finally:
                ctx.close()

        # 2. Verify modal hiding, non-tracker restoration, input focus hiding, and scroll auto-hide on 390x844
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")

            # Opening #timesOptionsBtn hides #tasbihFab, closing restores it on #tab-times
            page.locator("#timesOptionsBtn").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#dlgCloseBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Opening #hijriOffsetBtn hides #tasbihFab, closing restores it on #tab-times
            page.locator("#hijriOffsetBtn").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#dlgCloseBtn").click()
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Opening a deed modal hides #tasbihFab, closing restores it
            page.locator("#worshipSections .w-card[data-station-id='dhuhr']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#dlgCloseBtn").click()
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Opening #openCatsBtn on #tab-other hides #tasbihFab, closing restores it
            page.locator("#tab-btn-other").click()
            page.locator("#openCatsBtn").click()
            page.wait_for_selector("#catModalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#catDlgCloseBtn").click()
            self.assertTrue(page.locator("#catModalRoot").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Closing a modal on #tab-tracker NEVER reveals #tasbihFab
            page.locator("#tab-btn-tracker").click()
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#hijriOffsetBtn").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            page.locator("#dlgCloseBtn").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_hidden())

            # Focusing #calSearchInput hides #tasbihFab and prevents tap interception across full input width
            page.locator("#tab-btn-calendar").click()
            self.assertTrue(page.locator("#tasbihFab").is_visible())
            cal_input = page.locator("#calSearchInput")
            cal_input.scroll_into_view_if_needed()
            cal_input.focus()
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            input_unblocked = page.evaluate("""() => {
                const inp = document.getElementById('calSearchInput');
                const r = inp.getBoundingClientRect();
                const cy = r.top + r.height / 2;
                for (const frac of [0.1, 0.5, 0.9]) {
                    const hit = document.elementFromPoint(r.left + r.width * frac, cy);
                    if (!hit || (hit !== inp && !inp.contains(hit))) return false;
                }
                return true;
            }""")
            self.assertTrue(input_unblocked, "Expected #calSearchInput to be unblocked across its full width")
            cal_input.blur()
            self.assertTrue(page.locator("#tasbihFab").is_visible())

            # Scrolling downward > 12px applies .is-scroll-hidden with pointer-events: none; scrolling up restores it
            page.locator("#tab-btn-times").click()
            page.evaluate("() => window.scrollTo({ top: 0, behavior: 'instant' })")
            page.wait_for_timeout(120)
            self.assertFalse(page.evaluate("() => document.getElementById('tasbihFab').classList.contains('is-scroll-hidden')"))

            page.evaluate("() => window.scrollTo({ top: 240, behavior: 'instant' })")
            page.wait_for_timeout(120)
            scroll_down_state = page.evaluate("""() => {
                const fab = document.getElementById('tasbihFab');
                const st = getComputedStyle(fab);
                return { hiddenClass: fab.classList.contains('is-scroll-hidden'), pointerEvents: st.pointerEvents, opacity: st.opacity };
            }""")
            self.assertTrue(scroll_down_state["hiddenClass"])
            self.assertEqual(scroll_down_state["pointerEvents"], "none")

            page.evaluate("() => window.scrollTo({ top: 120, behavior: 'instant' })")
            page.wait_for_timeout(120)
            self.assertFalse(page.evaluate("() => document.getElementById('tasbihFab').classList.contains('is-scroll-hidden')"))

            # Verify prefers-reduced-motion: reduce removes vertical transform and hides cleanly
            page.emulate_media(reduced_motion="reduce")
            page.evaluate("() => window.scrollTo({ top: 320, behavior: 'instant' })")
            page.wait_for_timeout(120)
            rm_state = page.evaluate("""() => {
                const fab = document.getElementById('tasbihFab');
                const st = getComputedStyle(fab);
                return {
                    hiddenClass: fab.classList.contains('is-scroll-hidden'),
                    transform: st.transform,
                    visibility: st.visibility,
                    pointerEvents: st.pointerEvents,
                };
            }""")
            self.assertTrue(rm_state["hiddenClass"])
            self.assertEqual(rm_state["transform"], "none")
            self.assertEqual(rm_state["visibility"], "hidden")
            self.assertEqual(rm_state["pointerEvents"], "none")

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_mobile_calendar_labels_and_fab_non_overlap(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card-wrap[data-station-id='dhuhr']")

            # Switch to Calendar tab and audit all 12 months of Hijri 1448 (5-row and 6-row months)
            page.locator("#tab-btn-calendar").click()
            page.wait_for_selector("#calGrid .cal-cell .g-num")

            cal_report = page.evaluate("""() => {
                const truncated = [];
                const badBidi = [];
                const emptySpans = [];
                const searchOverlaps = [];
                let rajabSpan = '';
                const fab = document.getElementById('tasbihFab');
                fab.classList.remove('is-scroll-hidden');

                for (let m = 1; m <= 12; m++) {
                    state.viewHijri = { year: 1448, month: m, day: 1 };
                    renderCalendar();
                    window.scrollTo({ top: 0, behavior: 'instant' });
                    const spanText = (document.getElementById('calGregSpan')?.textContent || '').trim();
                    if (!spanText) emptySpans.push(m);
                    if (m === 7) rajabSpan = spanText;

                    const gNums = document.querySelectorAll('#calGrid .cal-cell .g-num');
                    for (const el of gNums) {
                        if (el.scrollWidth > el.clientWidth) {
                            truncated.push({ month: m, text: el.textContent, sw: el.scrollWidth, cw: el.clientWidth });
                        }
                        const st = getComputedStyle(el);
                        if (st.direction !== 'ltr' || st.unicodeBidi !== 'isolate') {
                            badBidi.push({ month: m, dir: st.direction, bidi: st.unicodeBidi });
                        }
                    }

                    const fabRect = fab.getBoundingClientRect();
                    const inpRect = document.getElementById('calSearchInput').getBoundingClientRect();
                    const overlaps = !(
                        fabRect.right <= inpRect.left ||
                        fabRect.left >= inpRect.right ||
                        fabRect.bottom <= inpRect.top ||
                        fabRect.top >= inpRect.bottom
                    );
                    if (overlaps) {
                        searchOverlaps.push({
                            month: m,
                            fabTop: Math.round(fabRect.top),
                            inpTop: Math.round(inpRect.top),
                            inpBottom: Math.round(inpRect.bottom),
                        });
                    }
                }
                return { truncated, badBidi, emptySpans, searchOverlaps, rajabSpan };
            }""")

            self.assertEqual(cal_report["truncated"], [], f"Truncated .cal-cell .g-num labels: {cal_report['truncated'][:5]}")
            self.assertEqual(cal_report["badBidi"], [], f"Expected direction:ltr and unicode-bidi:isolate on .g-num: {cal_report['badBidi'][:5]}")
            self.assertEqual(cal_report["emptySpans"], [], f"Empty #calGregSpan for months: {cal_report['emptySpans']}")
            self.assertIn("2026", cal_report["rajabSpan"])
            self.assertIn("2027", cal_report["rajabSpan"])
            self.assertEqual(cal_report["searchOverlaps"], [], f"#tasbihFab overlapped #calSearchInput at 390x844: {cal_report['searchOverlaps']}")

            # Verify zero #tasbihFab overlap with scrolled .card-check-btn targets on #tab-times
            page.locator("#tab-btn-times").click()
            page.wait_for_selector("#worshipSections .card-check-btn")
            max_y = page.evaluate("() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight)")
            page.evaluate("(y) => window.scrollTo({ top: y, behavior: 'instant' })", max_y)
            page.wait_for_timeout(120)

            check_overlaps = page.evaluate("""() => {
                const fab = document.getElementById('tasbihFab');
                fab.classList.remove('is-scroll-hidden');
                const fabRect = fab.getBoundingClientRect();
                const hits = [];
                for (const btn of document.querySelectorAll('#tab-times .card-check-btn')) {
                    if (btn.closest('[hidden]')) continue;
                    const r = btn.getBoundingClientRect();
                    if (r.width === 0 || r.height === 0) continue;
                    const overlaps = !(
                        fabRect.right <= r.left ||
                        fabRect.left >= r.right ||
                        fabRect.bottom <= r.top ||
                        fabRect.top >= r.bottom
                    );
                    if (overlaps) hits.push({ label: btn.getAttribute('aria-label'), bottom: Math.round(r.bottom), fabTop: Math.round(fabRect.top) });
                }
                return hits;
            }""")
            self.assertEqual(check_overlaps, [], f"#tasbihFab overlapped scrolled .card-check-btn at 390x844: {check_overlaps}")
            self.assertEqual(errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    TasbihAndCompletionE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[os.path.basename(__file__)] + remaining)
