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
            page.wait_for_selector("#nav-tracker")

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
            page.wait_for_selector("#nav-tracker")

            # Verify all 5 bottom nav links fit in a single row at 360px with zero clipping or horizontal overflow
            tab_metrics = page.evaluate(
                """() => {
                    const btns = Array.from(document.querySelectorAll('#bottomNav .bottom-nav-link'));
                    const rects = btns.map(b => {
                        const r = b.getBoundingClientRect();
                        const lbl = b.querySelector('.bottom-nav-label');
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
            self.assertEqual(len(tops), 1, f"Expected all 5 nav links on a single row at 360px: {tab_metrics['rects']}")
            for r in tab_metrics["rects"]:
                self.assertFalse(r["clipped"], f"Nav label clipped at 360px: {r}")

            # Navigate to tracker.html
            page.locator("#nav-tracker").click()
            page.wait_for_selector("#tab-tracker")
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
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

            # Navigate back to index.html and verify all 5 obligatory cards show completion badges
            page.locator("#nav-times").click()
            page.wait_for_selector("#tab-times")
            self.assertFalse(page.locator("#tab-times").is_hidden())
            self.assertIn("5/5 فرائض", page.locator("#dailySummaryBar").text_content() or "")
            for pid in ["subh", "dhuhr", "asr", "maghrib", "isha"]:
                wrap = page.locator(f"#worshipSections .w-card-wrap[data-station-id='{pid}']")
                self.assertIn("is-done", wrap.get_attribute("class") or "")

            # Reload tracker.html and verify multi-day history & streak persist
            page.goto(f"{self.base_url}/tracker.html", wait_until="domcontentloaded")
            page.wait_for_selector("#tab-tracker")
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

            # 1. Deep-link from subh -> Tasbih al-Zahra in tracker.html
            page.locator("#worshipSections .w-card[data-station-id='subh']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='zahra']").click()
            page.wait_for_selector("#tab-tracker")
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "الله أكبر")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 34")

            # 2. Deep-link from nafila_asr -> 70x Istighfar in tracker.html
            page.locator("#nav-times").click()
            page.wait_for_selector("#worshipSections .w-card[data-station-id='nafila_asr']")
            page.locator("#worshipSections .w-card[data-station-id='nafila_asr']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='istighfar70']").click()
            page.wait_for_selector("#tab-tracker")
            self.assertFalse(page.locator("#tab-tracker").is_hidden())
            self.assertEqual(page.locator("#trackerTasbihDhikrLabel").text_content(), "أستغفر الله ربي وأتوب إليه")
            self.assertEqual(page.locator("#trackerTasbihCountSub").text_content(), "من 70")

            # 3. Deep-link from layl -> 300x Al-Afw in tracker.html
            page.locator("#nav-times").click()
            page.wait_for_selector("#worshipSections .w-card[data-station-id='layl']")
            page.locator("#worshipSections .w-card[data-station-id='layl']").click()
            page.wait_for_selector("#modalRoot:not([hidden])")
            page.locator("#dlgBody .tasbih-launch-btn[data-tasbih-preset='afw300']").click()
            page.wait_for_selector("#tab-tracker")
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
            page.wait_for_selector("#tab-tracker")
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "34")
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
            page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'dark'); }")
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tracker_390_dark.png"), full_page=True)

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_legacy_migration_core_nawafil_filter_mafatih_search_and_cross_view_sync(self):
        ctx, page, errors = self.new_mobile_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#nav-tracker")
            page.wait_for_function("() => state.dataLoaded === true && state.stations.length > 20")

            # Pick a real non-core Mafatih deed present in today's stations so we can test cross-view sync
            sample_deed = page.evaluate(
                """() => {
                    const st = state.stations.find(s => !s.isCore && s.rawItem && s.id.startsWith('m-'));
                    return st ? { id: st.id, rawId: st.rawItem.id, name: st.name } : null;
                }"""
            )
            self.assertIsNotNone(sample_deed, "Expected at least one non-core m-* Mafatih deed in stations")

            # Seed legacy mafatih_progress_v1 + mafatih_daily_log (including yesterday's 5 prayers for a 1-day streak)
            today_hijri_key = page.evaluate("() => getHijriDateKey(state.hijri)")
            yesterday_greg = (date.today() - timedelta(days=1)).isoformat()
            page.evaluate(
                """([todayKey, yesterdayGreg, deedId]) => {
                    localStorage.removeItem('mafatih_worship_history');
                    localStorage.setItem('mafatih_daily_log', JSON.stringify({
                        [todayKey]: { subh: { done: true, steps: [0] } },
                        [yesterdayGreg]: {
                            subh: { done: true, steps: [0] },
                            dhuhr: { done: true, steps: [0] },
                            asr: { done: true, steps: [0] },
                            maghrib: { done: true, steps: [0] },
                            isha: { done: true, steps: [0] }
                        }
                    }));
                    localStorage.setItem('mafatih_progress_v1', JSON.stringify({
                        [todayKey]: { [deedId]: { done: true, steps: [0] } }
                    }));
                }""",
                [today_hijri_key, yesterday_greg, sample_deed["id"]],
            )

            # Reload and verify legacy migration preserved completions and streak, and cleaned up legacy keys
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => state.dataLoaded === true && state.stations.length > 20")

            storage_state = page.evaluate(
                """() => ({
                    history: JSON.parse(localStorage.getItem('mafatih_worship_history') || '{}'),
                    dailyLog: localStorage.getItem('mafatih_daily_log'),
                    progressV1: localStorage.getItem('mafatih_progress_v1')
                })"""
            )
            self.assertIsNone(storage_state["dailyLog"], "Legacy mafatih_daily_log should be cleaned up after migration")
            self.assertIsNone(storage_state["progressV1"], "Legacy mafatih_progress_v1 should be cleaned up after migration")
            self.assertTrue(storage_state["history"][today_hijri_key]["stations"]["subh"]["done"])
            self.assertTrue(storage_state["history"][today_hijri_key]["stations"][sample_deed["id"]]["done"])

            # Verify #dailySummaryBar core station count matches 5 obligatory + core nawafil in #trackerNawafilList
            core_total = page.evaluate("() => state.stations.filter(s => s.isCore).length")
            expected_nawafil = core_total - 5
            self.assertIn(core_total, (16, 17))
            summary_text = page.locator("#dailySummaryBar").text_content() or ""
            self.assertIn("1/5 فرائض", summary_text)
            self.assertIn(f"/{core_total}", summary_text)

            # Navigate to tracker.html
            page.locator("#nav-tracker").click()
            page.wait_for_url("**/tracker.html")
            page.wait_for_function("() => state.dataLoaded === true && state.stations.length > 20")
            self.assertEqual(page.locator("#trackerCurrentStreakVal").text_content(), "1")
            self.assertEqual(page.locator("#trackerTodayObligatoryBadge").text_content(), "1/5 فرائض")

            # #trackerNawafilList contains only core nawafil matching #dailySummaryBar (5 + expected_nawafil = core_total)
            self.assertEqual(page.locator("#trackerNawafilList .tracker-nafila-btn").count(), expected_nawafil)
            self.assertIn(f"/{expected_nawafil})", page.locator("#trackerNawafilSummaryLabel").text_content() or "")

            # #trackerMafatihDetails starts collapsed and page height stays bounded on 390x844
            self.assertFalse(page.locator("#trackerMafatihDetails").evaluate("el => el.open"))
            collapsed_height = page.evaluate("() => document.documentElement.scrollHeight")
            self.assertLess(collapsed_height, 2000, f"Expected compact collapsed tracker height on 390x844, got {collapsed_height}px")

            # Open #trackerMafatihDetails: initial list is capped at 15 items with show-more control
            page.locator("#trackerMafatihDetails summary").click()
            self.assertTrue(page.locator("#trackerMafatihDetails").evaluate("el => el.open"))
            initial_count = page.locator("#trackerMafatihList .tracker-nafila-btn").count()
            self.assertEqual(initial_count, 15)
            self.assertFalse(page.locator("#trackerMafatihMoreBtn").is_hidden())

            expanded_height = page.evaluate("() => document.documentElement.scrollHeight")
            self.assertLess(expanded_height, 2600, f"Expected bounded expanded tracker height on 390x844, got {expanded_height}px")

            # Click show-more -> expands by another page (up to 30)
            page.locator("#trackerMafatihMoreBtn").click()
            self.assertEqual(page.locator("#trackerMafatihList .tracker-nafila-btn").count(), 30)

            # Search by Arabic query text for our migrated sample deed -> shows it checked
            page.locator("#trackerMafatihSearch").fill(sample_deed["name"])
            matching_btn = page.locator(f"#trackerMafatihList .tracker-nafila-btn[data-station-id='{sample_deed['id']}']")
            self.assertEqual(matching_btn.count(), 1)
            self.assertEqual(matching_btn.get_attribute("aria-pressed"), "true")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_tracker_mafatih_search_390.png"), full_page=True)

            # Uncheck it from #trackerMafatihList -> updates canonical store with zero dual-store writes
            matching_btn.click()
            self.assertEqual(matching_btn.get_attribute("aria-pressed"), "false")
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_progress_v1')"))
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_daily_log')"))

            # Navigate to index.html, open the same deed in #readerView and mark it complete via the reader checklist sheet -> syncs back to tracker.html
            page.locator("#nav-times").click()
            page.wait_for_url("**/index.html")
            page.wait_for_function("() => state.dataLoaded === true && state.data.length > 0")
            page.evaluate(
                """(rawId) => {
                    const it = state.data.find(x => x.id === rawId);
                    if (it) openItemModal(it, { dateObj: state.hijri });
                }""",
                sample_deed["rawId"],
            )
            page.wait_for_selector("#readerView:not([hidden])")
            page.locator("#readerGuideBtn").click()
            page.wait_for_selector("#readerGuideSheet:not([hidden])")
            page.locator("#readerGuideBody .dlg-complete-btn").click()
            page.locator("#readerGuideCloseBtn").click()
            page.locator("#readerBackBtn").click()

            # Navigate back to tracker.html and verify the same deed is now marked complete from the single canonical store
            page.locator("#nav-tracker").click()
            page.wait_for_url("**/tracker.html")
            page.wait_for_function("() => state.dataLoaded === true && state.stations.length > 20")
            page.locator("#trackerMafatihDetails summary").click()
            page.locator("#trackerMafatihSearch").fill(sample_deed["name"])
            self.assertEqual(
                page.locator(f"#trackerMafatihList .tracker-nafila-btn[data-station-id='{sample_deed['id']}']").get_attribute("aria-pressed"),
                "true",
            )
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_progress_v1')"))
            self.assertIsNone(page.evaluate("() => localStorage.getItem('mafatih_daily_log')"))
            self.assertFalse(page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth"))

            # Clear search button restores full capped list
            page.locator("#trackerMafatihClearBtn").click()
            self.assertEqual(page.locator("#trackerMafatihSearch").input_value(), "")
            self.assertEqual(page.locator("#trackerMafatihList .tracker-nafila-btn").count(), 15)

            self.assertEqual(errors, [])
        finally:
            ctx.close()

    def test_qada_ledger_card_counters_bulk_calc_undo_and_isolation(self):
        ctx, page, errors = self.new_mobile_page(360, 800)
        try:
            # 1. Seed corrupted JSON before load to verify graceful fallback to zeros
            page.goto(f"{self.base_url}/tracker.html", wait_until="domcontentloaded")
            page.evaluate("() => localStorage.setItem('mafatih_qada_ledger', '{corrupted')")
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#trackerQadaCard")

            # Verify all 7 Twelver Shia categories render with Arabic labels and accessible aria-labels
            rows = page.locator("#trackerQadaList .qada-row")
            self.assertEqual(rows.count(), 7)
            expected_labels = [
                ("subh", "الصبح"),
                ("dhuhr", "الظهر"),
                ("asr", "العصر"),
                ("maghrib", "المغرب"),
                ("isha", "العشاء"),
                ("ayat", "صلاة الآيات"),
                ("fasting", "الصيام"),
            ]
            for cat_id, ar_label in expected_labels:
                row = page.locator(f"#trackerQadaList .qada-row[data-qada-row='{cat_id}']")
                self.assertIn(ar_label, row.text_content() or "")
                inp = row.locator(f"input[data-qada-input='{cat_id}']")
                self.assertEqual(inp.input_value(), "0")
                self.assertIn(ar_label, inp.get_attribute("aria-label") or "")

            # Verify zero horizontal overflow at 360px
            overflow = page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth")
            self.assertFalse(overflow, "Unexpected horizontal overflow on tracker.html with Qada card at 360px")

            # 2. Tap +1, -1, and direct numeric input
            page.locator("#trackerQadaList button[data-qada-action='inc'][data-qada-key='subh']").click()
            page.locator("#trackerQadaList button[data-qada-action='inc'][data-qada-key='subh']").click()
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "2")
            page.locator("#trackerQadaList button[data-qada-action='dec'][data-qada-key='subh']").click()
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "1")

            # Negative input clamps to 0
            ayat_input = page.locator("input[data-qada-input='ayat']")
            ayat_input.fill("-5")
            ayat_input.dispatch_event("change")
            self.assertEqual(ayat_input.input_value(), "0")

            ayat_input.fill("3")
            ayat_input.dispatch_event("change")
            self.assertEqual(ayat_input.input_value(), "3")

            # 3. Bulk calculator: 1 year + 1 month = 395 added to each of the 5 obligatory prayers + 5 fasting days
            page.locator("#trackerQadaCalcDetails summary").click()
            page.locator("#trackerQadaCalcYears").fill("1")
            page.locator("#trackerQadaCalcMonths").fill("1")
            page.locator("#trackerQadaCalcFasting").fill("5")
            self.assertIn("395", page.locator("#trackerQadaCalcPreview").text_content() or "")

            page.locator("#trackerQadaCalcApplyBtn").click()
            self.assertFalse(page.locator("#trackerQadaCalcConfirmBox").is_hidden())
            if self.screenshot_dir:
                page.locator("#trackerQadaCard").scroll_into_view_if_needed()
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_qada_calc_360_light.png"), full_page=False)
            page.locator("#trackerQadaCalcConfirmBtn").click()
            self.assertTrue(page.locator("#trackerQadaCalcConfirmBox").is_hidden())

            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "396")
            self.assertEqual(page.locator("input[data-qada-input='dhuhr']").input_value(), "395")
            self.assertEqual(page.locator("input[data-qada-input='asr']").input_value(), "395")
            self.assertEqual(page.locator("input[data-qada-input='maghrib']").input_value(), "395")
            self.assertEqual(page.locator("input[data-qada-input='isha']").input_value(), "395")
            self.assertEqual(page.locator("input[data-qada-input='ayat']").input_value(), "3")
            self.assertEqual(page.locator("input[data-qada-input='fasting']").input_value(), "5")

            # 4. Log 1 Qada Day decrements the 5 obligatory prayers by 1 only
            page.locator("#trackerQadaLogDayBtn").click()
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "395")
            self.assertEqual(page.locator("input[data-qada-input='dhuhr']").input_value(), "394")
            self.assertEqual(page.locator("input[data-qada-input='ayat']").input_value(), "3")
            self.assertEqual(page.locator("input[data-qada-input='fasting']").input_value(), "5")

            # 5. Undo restores counts from before Log 1 Qada Day
            page.locator("#trackerQadaUndoBtn").click()
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "396")
            self.assertEqual(page.locator("input[data-qada-input='dhuhr']").input_value(), "395")
            self.assertTrue(page.locator("#trackerQadaUndoBtn").is_disabled())

            # 6. Reload persistence & isolation from daily history reset
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#trackerQadaCard")
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "396")
            self.assertEqual(page.locator("input[data-qada-input='fasting']").input_value(), "5")

            page.locator("#trackerResetAskBtn").click()
            page.locator("#trackerResetConfirmBtn").click()
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "396")
            self.assertEqual(page.locator("input[data-qada-input='fasting']").input_value(), "5")

            if self.screenshot_dir:
                page.locator("#trackerQadaCard").scroll_into_view_if_needed()
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_qada_card_360_light.png"), full_page=False)
                page.evaluate("() => { document.documentElement.setAttribute('data-theme', 'dark'); }")
                page.screenshot(path=os.path.join(self.screenshot_dir, "amli_qada_card_360_dark.png"), full_page=False)

            # 7. Separate Qada reset panel clears Qada ledger
            page.locator("#trackerQadaResetAskBtn").click()
            self.assertFalse(page.locator("#trackerQadaResetConfirmBox").is_hidden())
            page.locator("#trackerQadaResetConfirmBtn").click()
            self.assertTrue(page.locator("#trackerQadaResetConfirmBox").is_hidden())
            self.assertEqual(page.locator("input[data-qada-input='subh']").input_value(), "0")
            self.assertEqual(page.locator("input[data-qada-input='fasting']").input_value(), "0")

            self.assertEqual(errors, [])
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    WorshipTrackerE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[os.path.basename(__file__)] + remaining)
