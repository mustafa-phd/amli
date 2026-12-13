#!/usr/bin/env python3
"""Headless Chromium E2E verification for #tab-tracker, 360px 4-tab layout, streaks, history, and Tasbih deep-links."""

import argparse
import functools
import http.server
import os
import socketserver
import threading
import unittest
from datetime import date, timedelta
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


class WorshipTrackerE2ETests(unittest.TestCase):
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

    def new_mobile_page(self, width=360, height=800):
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

    def test_four_tabs_fit_360px_and_tracker_syncs_streaks_and_times(self):
        ctx, page, errors = self.new_mobile_page(360, 800)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")

            # Seed 2-day streak ending yesterday in localStorage
            today = date.today()
            d1 = (today - timedelta(days=1)).isoformat()
            d2 = (today - timedelta(days=2)).isoformat()
            page.evaluate(
                """([d1, d2]) => {
                    const completeDay = {
                        stations: {
                            subh: { done: true, steps: [0] },
                            dhuhr: { done: true, steps: [0] },
                            asr: { done: true, steps: [0] },
                            maghrib: { done: true, steps: [0] },
                            isha: { done: true, steps: [0] }
                        },
                        dhikrTotal: 100,
                        tasbihSessions: 1
                    };
                    localStorage.setItem('mafatih_worship_history', JSON.stringify({
                        [d2]: completeDay,
                        [d1]: completeDay
                    }));
                }""",
                [d1, d2],
            )
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")

            # Verify all 5 tabs fit in a single row at 360px with zero clipping or horizontal overflow
            tab_metrics = page.evaluate(
                """() => {
                    const btns = Array.from(document.querySelectorAll('.tabs .tab-btn'));
                    const rects = btns.map(b => {
                        const r = b.getBoundingClientRect();
                        const lbl = b.querySelector('.tab-label');
                        return {
                            id: b.id,
                            top: Math.round(r.top),
                            bottom: Math.round(r.bottom),
                            width: Math.round(r.width),
                            clipped: lbl ? lbl.scrollWidth > lbl.clientWidth + 1 : b.scrollWidth > b.clientWidth + 1
                        };
                    });
                    return {
                        count: btns.length,
                        rects,
                        overflow: document.documentElement.scrollWidth > window.innerWidth
                    };
                }"""
            )
            self.assertEqual(tab_metrics["count"], 5)
            self.assertFalse(tab_metrics["overflow"], "Unexpected horizontal overflow at 360px")
            tops = {r["top"] for r in tab_metrics["rects"]}
            self.assertEqual(len(tops), 1, f"Expected all 5 tabs on a single row at 360px: {tab_metrics['rects']}")
            for r in tab_metrics["rects"]:
                self.assertFalse(r["clipped"], f"Tab label clipped at 360px: {r}")

            # Switch to #tab-tracker
            page.locator("#tab-btn-tracker").click()
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertTrue(page.locator("#tab-times").is_hidden())
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            self.assertTrue(page.locator("#trackerTabBadge").is_hidden())

            # Before checking today's prayers, streak from yesterday+dayBefore is 2
            self.assertEqual(page.locator("#trackerCurrentStreakVal").text_content(), "2")
            self.assertEqual(page.locator("#trackerHistoryGrid .history-cell").count(), 7)

            # Check off all 5 obligatory prayers in #tab-tracker
            for pid in ["subh", "dhuhr", "asr", "maghrib", "isha"]:
                page.locator(f"#trackerObligatoryGrid .tracker-prayer-btn[data-station-id='{pid}']").click()

            self.assertEqual(page.locator("#trackerTodayObligatoryBadge").text_content(), "5/5 فرائض")
            self.assertEqual(page.locator("#trackerCurrentStreakVal").text_content(), "3")
            self.assertEqual(page.locator("#trackerLongestStreakVal").text_content(), "3")

            today_hijri_key = page.evaluate("() => getHijriDateKey(state.hijri)")
            self.assertRegex(today_hijri_key, r"^14\d{2}-\d{2}-\d{2}$")
            stored_keys = page.evaluate("() => Object.keys(JSON.parse(localStorage.getItem('mafatih_worship_history') || '{}'))")
            self.assertTrue(all(int(k[:4]) < 1900 for k in stored_keys), f"Expected all keys migrated to Hijri: {stored_keys}")
            today_cell = page.locator(f"#trackerHistoryGrid .history-cell[data-date-key='{today_hijri_key}']")
            self.assertIn("is-complete", today_cell.get_attribute("class") or "")
            self.assertIn("5/5", today_cell.text_content() or "")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tracker_360_light.png"), full_page=True)

            # Expand to 30-day view
            page.locator("#trackerHistoryRangeBtn").click()
            self.assertEqual(page.locator("#trackerHistoryGrid .history-cell").count(), 30)

            # Switch back to #tab-times and verify all 5 obligatory cards show completion badges
            page.locator("#tab-btn-times").click()
            self.assertFalse(page.locator("#tab-times").is_hidden())
            self.assertIn("5/5 فرائض", page.locator("#dailySummaryBar").text_content() or "")
            for pid in ["subh", "dhuhr", "asr", "maghrib", "isha"]:
                wrap = page.locator(f"#worshipSections .w-card-wrap[data-station-id='{pid}']")
                self.assertIn("is-done", wrap.get_attribute("class") or "")

            # Reload and verify multi-day history & streak persist
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")
            page.locator("#tab-btn-tracker").click()
            self.assertEqual(page.locator("#trackerCurrentStreakVal").text_content(), "3")
            self.assertEqual(page.locator("#trackerTodayObligatoryBadge").text_content(), "5/5 فرائض")

            # Confirmation-guarded reset clears history and streak
            page.locator("#trackerResetAskBtn").click()
            self.assertFalse(page.locator("#trackerResetConfirmBox").is_hidden())
            page.locator("#trackerResetConfirmBtn").click()
            self.assertTrue(page.locator("#trackerResetConfirmBox").is_hidden())
            self.assertEqual(page.locator("#trackerCurrentStreakVal").text_content(), "0")
            self.assertEqual(page.locator("#trackerTodayObligatoryBadge").text_content(), "0/5 فرائض")

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_modal_deep_links_and_zahra_completion_in_tracker_workspace(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card[data-station-id='subh']")

            # 1. Deep-link from subh -> Tasbih al-Zahra in #tab-tracker
            page.locator("#worshipSections .w-card[data-station-id='subh']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='zahra']").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الله أكبر")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 34")

            # 2. Deep-link from nafila_asr -> 70x Istighfar in #tab-tracker
            page.locator("#tab-btn-times").click()
            page.locator("#worshipSections .w-card[data-station-id='nafila_asr']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='istighfar70']").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "أستغفر الله ربي وأتوب إليه")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 70")

            # 3. Deep-link from layl -> 300x Al-Afw in #tab-tracker
            page.locator("#tab-btn-times").click()
            page.locator("#worshipSections .w-card[data-station-id='layl']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='afw300']").click()
            self.assertTrue(page.locator("#modalRoot").is_hidden())
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "العفو")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 300")

            # 4. Complete Tasbih al-Zahra (34 -> 33 -> 33) inside #tab-tracker
            page.locator("#trackerTasbihPresetList .tasbih-preset-btn[data-tasbih-preset='zahra']").click()
            page.evaluate(
                """() => {
                    const btn = document.getElementById('trackerTasbihTapBtn');
                    for (let i = 0; i < 34; i++) btn.click();
                }"""
            )
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الحمد لله")
            self.assertEqual(page.locator("#trackerTasbihCountMain").text_content(), "0")

            # Reload mid-way and confirm in-progress Tasbih state and tracker tab badge are preserved
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#tab-btn-tracker")
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "34")
            page.locator("#tab-btn-tracker").click()
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الحمد لله")
            self.assertEqual(page.locator("#trackerTasbihCountMain").text_content(), "0")

            # Finish remaining 66 taps -> completes at 100 and logs into today's daily total
            page.evaluate(
                """() => {
                    const btn = document.getElementById('trackerTasbihTapBtn');
                    for (let i = 0; i < 66; i++) btn.click();
                }"""
            )
            self.assertFalse(page.locator("#trackerTasbihCompleteBanner").is_hidden())
            self.assertIn("100/100", page.locator("#trackerTasbihCompleteMsg").text_content() or "")
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "100")
            self.assertEqual(page.locator("#trackerTodayDhikrVal").text_content(), "100")
            self.assertIn("100", page.locator("#trackerTasbihDailyTotal").text_content() or "")

            # Dark mode screenshot of #tab-tracker
            page.locator("#themeBtn").click()
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tracker_390_dark.png"), full_page=True)

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_tracker_nawafil_filter_and_bidirectional_store_sync(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            console_errors = []
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)

            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card[data-station-id='subh']")
            page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded === true")

            # Verify home #dailySummaryBar denominator equals 5 obligatory + core nawafil (16 default, 17 with Shuruq)
            core_total = page.evaluate("() => (worshipCache.coreStations || state.stations.filter(s => s.isCore)).length")
            expected_nawafil = core_total - 5
            self.assertIn(core_total, (16, 17))
            summary_text = page.locator("#dailySummaryBar").text_content() or ""
            self.assertIn("0/5 فرائض", summary_text)
            self.assertIn(f"0/{core_total}", summary_text)

            # Switch to #tab-tracker and expand #trackerNawafilDetails
            page.locator("#tab-btn-tracker").click()
            page.wait_for_selector("#trackerNawafilDetails summary")
            page.locator("#trackerNawafilDetails summary").click()

            nawafil_ids = page.evaluate(
                """() => Array.from(document.querySelectorAll('#trackerNawafilList .tracker-nafila-btn'))
                    .map(btn => btn.dataset.stationId || '')"""
            )
            self.assertEqual(len(nawafil_ids), expected_nawafil, f"Expected {expected_nawafil} core nawafil buttons, got {len(nawafil_ids)}: {nawafil_ids[:15]}")
            self.assertEqual(5 + len(nawafil_ids), core_total)
            self.assertFalse(any(sid.startswith("m-") for sid in nawafil_ids), f"Unexpected m-* Mafatih deeds in tracker nawafil: {nawafil_ids}")
            self.assertEqual(page.locator("#trackerTodayObligatoryBadge").text_content(), "0/5 فرائض")
            self.assertIn(f"(0/{expected_nawafil})", page.locator("#trackerNawafilSummaryLabel").text_content() or "")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tracker_nawafil_390.png"), full_page=True)

            # Toggle first core nawafil station in #tab-tracker -> updates dailyLog, worshipHistory, progress, and #dailySummaryBar
            first_nafila_id = nawafil_ids[0]
            page.locator(f"#trackerNawafilList .tracker-nafila-btn[data-station-id='{first_nafila_id}']").click()
            self.assertIn(f"(1/{expected_nawafil})", page.locator("#trackerNawafilSummaryLabel").text_content() or "")
            today_key = page.evaluate("() => getHijriDateKey(state.hijri)")
            tracker_sync = page.evaluate(
                """([key, sid]) => ({
                    dailyDone: Boolean(state.dailyLog[key]?.[sid]?.done),
                    histDone: Boolean(state.worshipHistory[key]?.stations?.[sid]?.done),
                    progDone: Boolean(state.progress[key]?.[sid]?.done)
                })""",
                [today_key, first_nafila_id],
            )
            self.assertTrue(tracker_sync["dailyDone"])
            self.assertTrue(tracker_sync["histDone"])
            self.assertTrue(tracker_sync["progDone"])

            page.locator("#tab-btn-times").click()
            self.assertIn(f"1/{core_total}", page.locator("#dailySummaryBar").text_content() or "")

            # Complete and uncheck a Mafatih deed (m-*) via createLibCard in #tab-other
            page.locator("#tab-btn-other").click()
            page.wait_for_selector("#otherGrid .lib-card-wrap .card-check-btn")
            first_card_wrap = page.locator("#otherGrid .lib-card-wrap").first
            first_card_wrap.locator(".card-check-btn").click()

            lib_item_id = page.evaluate(
                """(key) => Object.keys(state.progress[key] || {}).find(k => k.startsWith('m-')) || ''""",
                today_key,
            )
            self.assertTrue(lib_item_id.startswith("m-"), f"Expected m-* item in state.progress, got {lib_item_id!r}")
            lib_checked = page.evaluate(
                """([key, id]) => ({
                    progDone: Boolean(state.progress[key]?.[id]?.done),
                    dailyDone: Boolean(state.dailyLog[key]?.[id]?.done),
                    histDone: Boolean(state.worshipHistory[key]?.stations?.[id]?.done)
                })""",
                [today_key, lib_item_id],
            )
            self.assertTrue(lib_checked["progDone"])
            self.assertTrue(lib_checked["dailyDone"])
            self.assertTrue(lib_checked["histDone"])

            # Uncheck via #readerView and verify both stores clear with no stale state
            first_card_wrap.locator(".lib-card").click()
            page.wait_for_selector("#readerView:not([hidden])")
            page.locator("#readerGuideBtn").click()
            page.wait_for_selector("#readerGuideSheet:not([hidden])")
            complete_btn = page.locator("#readerGuideBody .dlg-complete-btn")
            self.assertEqual(complete_btn.get_attribute("aria-pressed"), "true")

            # Uncheck inside #readerView
            complete_btn.click()
            self.assertEqual(complete_btn.get_attribute("aria-pressed"), "false")
            reader_unchecked = page.evaluate(
                """([key, id]) => ({
                    prog: state.progress[key]?.[id] || null,
                    daily: state.dailyLog[key]?.[id] || null,
                    hist: state.worshipHistory[key]?.stations?.[id] || null
                })""",
                [today_key, lib_item_id],
            )
            self.assertIsNone(reader_unchecked["prog"])
            self.assertIsNone(reader_unchecked["daily"])
            self.assertIsNone(reader_unchecked["hist"])

            # Re-check inside #readerView -> updates both state.progress and state.dailyLog
            complete_btn.click()
            self.assertEqual(complete_btn.get_attribute("aria-pressed"), "true")
            reader_checked = page.evaluate(
                """([key, id]) => ({
                    progDone: Boolean(state.progress[key]?.[id]?.done),
                    dailyDone: Boolean(state.dailyLog[key]?.[id]?.done),
                    histDone: Boolean(state.worshipHistory[key]?.stations?.[id]?.done)
                })""",
                [today_key, lib_item_id],
            )
            self.assertTrue(reader_checked["progDone"])
            self.assertTrue(reader_checked["dailyDone"])
            self.assertTrue(reader_checked["histDone"])

            self.assertEqual(errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    WorshipTrackerE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[os.path.basename(__file__)] + remaining)
