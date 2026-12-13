#!/usr/bin/env python3
"""Headless Chromium verification for countdown in-place updates and focus retention."""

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


class FocusRetentionTests(unittest.TestCase):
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
        self.page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        self.page.wait_for_selector("#bigClockCard")
        self.page.wait_for_selector("#worshipSections .w-card")

    def tearDown(self):
        self.assertEqual(self.page_errors, [], f"Unexpected page errors: {self.page_errors}")
        self.context.close()

    def test_focus_persists_on_hero_and_cards_past_2500ms(self):
        # Verify no aria-live on 1-second countdowns
        live_attrs = self.page.evaluate(
            """() => ({
                big: document.querySelector('.hc-cd')?.getAttribute('aria-live'),
                small: document.querySelector('.mc-cd')?.getAttribute('aria-live')
            })"""
        )
        self.assertIsNone(live_attrs["big"])
        self.assertIsNone(live_attrs["small"])

        # 1. Focus #bigClockCard and verify focus + DOM identity persist >2500ms while .hc-cd ticks
        self.page.evaluate(
            """() => {
                window.__bigCardRef = document.getElementById('bigClockCard');
                window.__bigCardRef.focus();
            }"""
        )
        big_cd_before = self.page.locator(".hc-cd").text_content()
        self.page.wait_for_timeout(2600)
        big_cd_after = self.page.locator(".hc-cd").text_content()
        big_check = self.page.evaluate(
            """() => ({
                activeId: document.activeElement?.id || null,
                sameNode: document.activeElement === window.__bigCardRef
            })"""
        )
        self.assertEqual(big_check["activeId"], "bigClockCard")
        self.assertTrue(big_check["sameNode"])
        self.assertNotEqual(big_cd_before, big_cd_after, "Expected .hc-cd to update over 2.6s")

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "amli_focus_big_clock.png"))

        # 2. Focus #miniClockBtn and verify focus + DOM identity persist >2500ms while .mc-cd ticks
        self.page.evaluate(
            """() => {
                window.__miniBtnRef = document.getElementById('miniClockBtn');
                window.__miniBtnRef.focus();
            }"""
        )
        mini_cd_before = self.page.locator(".mc-cd").text_content()
        self.page.wait_for_timeout(2600)
        mini_cd_after = self.page.locator(".mc-cd").text_content()
        mini_check = self.page.evaluate(
            """() => ({
                activeId: document.activeElement?.id || null,
                sameNode: document.activeElement === window.__miniBtnRef
            })"""
        )
        self.assertEqual(mini_check["activeId"], "miniClockBtn")
        self.assertTrue(mini_check["sameNode"])
        self.assertNotEqual(mini_cd_before, mini_cd_after, "Expected .mc-cd to update over 2.6s")

        # 3. Focus a .w-card and verify focus + DOM identity persist >2500ms while countdowns tick
        card_station_id = self.page.evaluate(
            """() => {
                const card = document.querySelector('#worshipSections .w-card');
                window.__cardRef = card;
                card.focus();
                return card.dataset.stationId;
            }"""
        )
        self.assertTrue(card_station_id)
        cd_before = self.page.locator(".hc-cd").text_content()
        self.page.wait_for_timeout(2600)
        cd_after = self.page.locator(".hc-cd").text_content()
        card_check = self.page.evaluate(
            """() => ({
                activeStationId: document.activeElement?.dataset?.stationId || null,
                sameNode: document.activeElement === window.__cardRef
            })"""
        )
        self.assertEqual(card_check["activeStationId"], card_station_id)
        self.assertTrue(card_check["sameNode"])
        self.assertNotEqual(cd_before, cd_after)

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "amli_focus_w_card.png"))

    def test_persistent_handlers_open_modals(self):
        # Click #bigClockCard
        self.page.locator("#bigClockCard").click(position={"x": 20, "y": 20})
        self.assertFalse(self.page.locator("#modalRoot").is_hidden())
        self.assertTrue(self.page.locator("#dlgTitle").text_content().strip())
        self.page.locator("#dlgCloseBtn").click()
        self.assertTrue(self.page.locator("#modalRoot").is_hidden())

        # Keyboard Enter on #bigClockCard
        self.page.locator("#bigClockCard").focus()
        self.page.keyboard.press("Enter")
        self.assertFalse(self.page.locator("#modalRoot").is_hidden())
        self.page.locator("#dlgCloseBtn").click()

        # Click #miniClockBtn
        self.page.locator("#miniClockBtn").click()
        self.assertFalse(self.page.locator("#modalRoot").is_hidden())
        self.assertTrue(self.page.locator("#dlgTitle").text_content().strip())
        self.page.locator("#dlgCloseBtn").click()

        # Click a .w-card
        self.page.locator("#worshipSections .w-card").first.click()
        self.assertFalse(self.page.locator("#modalRoot").is_hidden())
        self.assertTrue(self.page.locator("#dlgTitle").text_content().strip())
        self.page.locator("#dlgCloseBtn").click()

    def test_toggles_update_cards_and_preserve_focus(self):
        # Open Prayer Times options sheet to access display toggles
        self.page.locator("#timesOptionsBtn").click()
        self.page.wait_for_selector("#toggleShuruq")

        # 1. #toggleShuruq adds/removes shuruq card and preserves focus on checkbox
        shuruq_before = self.page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count()
        self.page.locator("#toggleShuruq").focus()
        self.page.locator("#toggleShuruq").click()
        shuruq_after = self.page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count()
        self.assertNotEqual(shuruq_before, shuruq_after)
        self.page.wait_for_timeout(1200)
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id"), "toggleShuruq")

        # 2. #toggleAsrFadila updates asr card time and preserves focus
        asr_time_before = self.page.locator('#worshipSections .w-card[data-station-id="asr"] .w-time-badge').text_content()
        self.page.locator("#toggleAsrFadila").focus()
        self.page.locator("#toggleAsrFadila").click()
        asr_time_after = self.page.locator('#worshipSections .w-card[data-station-id="asr"] .w-time-badge').text_content()
        self.assertNotEqual(asr_time_before, asr_time_after)
        self.page.wait_for_timeout(1200)
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id"), "toggleAsrFadila")

        # 3. #toggleIshaOpt updates isha card time and preserves focus
        isha_time_before = self.page.locator('#worshipSections .w-card[data-station-id="isha"] .w-time-badge').text_content()
        self.page.locator("#toggleIshaOpt").focus()
        self.page.locator("#toggleIshaOpt").click()
        isha_time_after = self.page.locator('#worshipSections .w-card[data-station-id="isha"] .w-time-badge').text_content()
        self.assertNotEqual(isha_time_before, isha_time_after)
        self.page.wait_for_timeout(1200)
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id"), "toggleIshaOpt")

        # Closing options sheet returns focus to #timesOptionsBtn
        self.page.locator("#dlgCloseBtn").click()
        self.assertEqual(self.page.evaluate("() => document.activeElement?.id"), "timesOptionsBtn")

    def test_request_gps_updates_times_and_preserves_focus(self):
        # Focus a specific station card and trigger requestGPS with distant coordinates
        target_id = "dhuhr"
        time_before = self.page.locator(f'#worshipSections .w-card[data-station-id="{target_id}"] .w-time-badge').text_content()
        self.page.locator(f'#worshipSections .w-card[data-station-id="{target_id}"]').focus()

        self.page.evaluate(
            """() => {
                Object.defineProperty(navigator, 'geolocation', {
                    configurable: true,
                    value: {
                        getCurrentPosition(success) {
                            success({ coords: { latitude: 51.5074, longitude: -0.1278 } });
                        }
                    }
                });
                requestGPS(false);
            }"""
        )

        time_after = self.page.locator(f'#worshipSections .w-card[data-station-id="{target_id}"] .w-time-badge').text_content()
        self.assertNotEqual(time_before, time_after, "Expected prayer times to update after GPS change")
        active_station = self.page.evaluate("() => document.activeElement?.dataset?.stationId || null")
        self.assertEqual(active_station, target_id, "Expected focus to remain on the same station card after GPS rebuild")

    def test_station_transition_and_removal_focus_restoration(self):
        # Enable shuruq via options sheet so we can focus it and then remove it programmatically
        self.page.locator("#timesOptionsBtn").click()
        self.page.wait_for_selector("#toggleShuruq")
        if not self.page.locator("#toggleShuruq").is_checked():
            self.page.locator("#toggleShuruq").click()
        self.page.locator("#dlgCloseBtn").click()
        self.assertEqual(self.page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count(), 1)

        # Focus shuruq card, then disable showShuruq and re-render -> focus should fall back to first .w-card
        self.page.locator('#worshipSections .w-card[data-station-id="shuruq"]').focus()
        fallback_check = self.page.evaluate(
            """() => {
                state.showShuruq = false;
                renderWorshipTimes();
                const firstCard = document.querySelector('#worshipSections .w-card');
                return {
                    isFirstCardFocused: document.activeElement === firstCard,
                    activeStationId: document.activeElement?.dataset?.stationId || null
                };
            }"""
        )
        self.assertTrue(fallback_check["isFirstCardFocused"])
        self.assertIsNotNone(fallback_check["activeStationId"])

    def test_mobile_390_no_clipping_and_default_sw_registration(self):
        self.page.set_viewport_size({"width": 390, "height": 844})
        self.page.wait_for_timeout(300)

        layout_and_sw = self.page.evaluate(
            """async () => {
                if ("serviceWorker" in navigator) {
                    await navigator.serviceWorker.ready;
                }
                const hijriLabel = document.getElementById("hijriDateLabel");
                const hijriBtn = document.getElementById("hijriOffsetBtn");
                const swLabels = Array.from(document.querySelectorAll(".sw-label")).map(el => ({
                    text: el.textContent.trim(),
                    scrollWidth: el.scrollWidth,
                    clientWidth: el.clientWidth,
                }));
                const regs = "serviceWorker" in navigator
                    ? (await navigator.serviceWorker.getRegistrations()).map(r => ({
                        scope: r.scope,
                        active: Boolean(r.active),
                    }))
                    : [];
                const notifHandlerSrc = document.getElementById("notifBtn")?.onclick?.toString() || "";
                return {
                    hijriText: hijriLabel?.textContent?.trim() || "",
                    hijriLabelClipped: hijriLabel ? hijriLabel.scrollWidth > hijriLabel.clientWidth : true,
                    hijriBtnClipped: hijriBtn ? hijriBtn.scrollWidth > hijriBtn.clientWidth : true,
                    swLabels,
                    regs,
                    notifHasDuplicateSwRegister: notifHandlerSrc.includes("serviceWorker.register"),
                };
            }"""
        )

        self.assertRegex(layout_and_sw["hijriText"], r"\b\d{4}\b")
        self.assertFalse(layout_and_sw["hijriLabelClipped"], "Expected #hijriDateLabel not to clip at 390px")
        self.assertFalse(layout_and_sw["hijriBtnClipped"], "Expected #hijriOffsetBtn not to clip at 390px")
        # Open Prayer Times options sheet to verify its 3 switch labels do not clip at 390px
        self.page.locator("#timesOptionsBtn").click()
        self.page.wait_for_selector("#timesOptionsSheet")
        sw_labels = self.page.evaluate(
            """() => Array.from(document.querySelectorAll("#timesOptionsSheet .sw-label")).map(el => ({
                text: el.textContent.trim(),
                scrollWidth: el.scrollWidth,
                clientWidth: el.clientWidth,
            }))"""
        )
        self.assertEqual(len(sw_labels), 3)
        for lbl in sw_labels:
            self.assertLessEqual(
                lbl["scrollWidth"],
                lbl["clientWidth"],
                f"Expected switch label '{lbl['text']}' not to clip at 390px ({lbl})",
            )
        self.page.locator("#dlgCloseBtn").click()
        self.assertEqual(len(layout_and_sw["regs"]), 1, f"Expected 1 SW registration on default load: {layout_and_sw['regs']}")
        self.assertTrue(layout_and_sw["regs"][0]["active"], "Expected active service worker on default load")
        self.assertFalse(layout_and_sw["notifHasDuplicateSwRegister"], "Expected #notifBtn onclick not to duplicate sw.js registration")

        if self.screenshot_dir:
            self.page.screenshot(path=os.path.join(self.screenshot_dir, "amli_mobile_390.png"))

    def test_mobile_touch_targets_44px_across_all_tabs(self):
        audit_js = """() => {
            const sel = [
                'button',
                'a[href]',
                'input:not([type="hidden"])',
                'select',
                'textarea',
                'summary',
                '[role="button"]',
                '[role="tab"]',
                '[role="switch"]',
                '[role="checkbox"]',
                'label.sw-row',
                'label.tracker-haptic-chip'
            ].join(', ');
            const undersized = [];
            for (const el of document.querySelectorAll(sel)) {
                if (el.closest('[hidden]')) continue;
                const det = el.closest('details');
                if (det && !det.open && !el.closest('summary')) continue;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                const r = el.getBoundingClientRect();
                if (r.width === 0 || r.height === 0) continue;
                if (r.width < 43.5 || r.height < 43.5) {
                    undersized.push({
                        tag: el.tagName.toLowerCase(),
                        id: el.id || '',
                        cls: typeof el.className === 'string' ? el.className.trim() : '',
                        width: Math.round(r.width * 10) / 10,
                        height: Math.round(r.height * 10) / 10,
                        text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 32),
                    });
                }
            }

            const clippedLabels = [];
            const labelSelectors = ['#hijriDateLabel', '#hijriOffsetBtn', '.sw-label', '.tab-label'];
            for (const el of document.querySelectorAll(labelSelectors.join(', '))) {
                if (el.closest('[hidden]')) continue;
                const cs = getComputedStyle(el);
                if (cs.display === 'none' || cs.visibility === 'hidden') continue;
                if (el.scrollWidth > el.clientWidth + 1) {
                    clippedLabels.push({
                        id: el.id || el.className,
                        text: (el.textContent || '').trim(),
                        scrollWidth: el.scrollWidth,
                        clientWidth: el.clientWidth,
                    });
                }
            }

            const barBtns = Array.from(document.querySelectorAll('#appBar .bar-actions .icon-btn'));
            const barTops = barBtns.map(b => Math.round(b.getBoundingClientRect().top));

            return {
                docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                undersized,
                clippedLabels,
                barBtnCount: barBtns.length,
                barMaxTopDiff: barTops.length ? Math.max(...barTops) - Math.min(...barTops) : 0,
            };
        }"""

        for viewport in ({"width": 390, "height": 844}, {"width": 360, "height": 800}):
            self.page.set_viewport_size(viewport)
            self.page.wait_for_timeout(200)
            vp_label = f"{viewport['width']}x{viewport['height']}"

            for tab in ("times", "calendar", "other", "library", "tracker"):
                self.page.click(f"#tab-btn-{tab}")
                self.page.wait_for_timeout(150)

                if tab == "tracker":
                    if not self.page.locator("#trackerNawafilDetails").evaluate("el => el.open"):
                        self.page.click("#trackerNawafilDetails summary")
                    if self.page.locator("#trackerResetConfirmBox").is_hidden():
                        self.page.click("#trackerResetAskBtn")
                    self.page.wait_for_timeout(100)

                metrics = self.page.evaluate(audit_js)
                self.assertFalse(
                    metrics["docOverflow"],
                    f"Horizontal overflow at {vp_label} on tab '{tab}'",
                )
                self.assertEqual(
                    metrics["undersized"],
                    [],
                    f"Undersized controls (<44x44px) at {vp_label} on tab '{tab}': {metrics['undersized']}",
                )
                self.assertEqual(
                    metrics["clippedLabels"],
                    [],
                    f"Clipped Arabic labels at {vp_label} on tab '{tab}': {metrics['clippedLabels']}",
                )
                self.assertEqual(metrics["barBtnCount"], 5)
                self.assertLessEqual(
                    metrics["barMaxTopDiff"],
                    4,
                    f"Header action buttons wrapped onto multiple rows at {vp_label} on tab '{tab}'",
                )

            # Verify high-contrast mode keeps #otherFilterBar <= 48px with 44px #openCatsBtn
            # and active Hijri reset button stays >= 44x44px without clipping #hijriDateLabel
            self.page.click("#tab-btn-other")
            self.page.evaluate(
                """() => {
                    document.documentElement.setAttribute('data-contrast', 'high');
                    document.getElementById('hijriBarResetBtn').hidden = false;
                    const badge = document.getElementById('hijriOffsetBadge');
                    badge.hidden = false;
                    badge.textContent = '+1';
                }"""
            )
            self.page.wait_for_timeout(100)
            hc = self.page.evaluate(
                """() => {
                    const bar = document.getElementById('otherFilterBar').getBoundingClientRect();
                    const trigger = document.getElementById('openCatsBtn').getBoundingClientRect();
                    const reset = document.getElementById('hijriBarResetBtn').getBoundingClientRect();
                    const hijriLabel = document.getElementById('hijriDateLabel');
                    return {
                        barHeight: bar.height,
                        triggerHeight: trigger.height,
                        triggerWidth: trigger.width,
                        resetWidth: reset.width,
                        resetHeight: reset.height,
                        hijriLabelClipped: hijriLabel.scrollWidth > hijriLabel.clientWidth + 1,
                        docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                    };
                }"""
            )
            self.assertLessEqual(hc["barHeight"], 48, f"#otherFilterBar exceeded 48px in high contrast at {vp_label}: {hc}")
            self.assertGreaterEqual(hc["triggerHeight"], 44, f"#openCatsBtn height < 44px at {vp_label}: {hc}")
            self.assertGreaterEqual(hc["triggerWidth"], 44, f"#openCatsBtn width < 44px at {vp_label}: {hc}")
            self.assertGreaterEqual(hc["resetWidth"], 44, f"#hijriBarResetBtn width < 44px at {vp_label}: {hc}")
            self.assertGreaterEqual(hc["resetHeight"], 44, f"#hijriBarResetBtn height < 44px at {vp_label}: {hc}")
            self.assertFalse(hc["hijriLabelClipped"], f"#hijriDateLabel clipped with reset button at {vp_label}: {hc}")
            self.assertFalse(hc["docOverflow"], f"Document overflow in high contrast at {vp_label}: {hc}")

            self.page.evaluate(
                """() => {
                    document.documentElement.removeAttribute('data-contrast');
                    document.getElementById('hijriBarResetBtn').hidden = true;
                    document.getElementById('hijriOffsetBadge').hidden = true;
                }"""
            )

    def test_fajr_phase_transition_rebuilds_layl_and_sahar(self):
        result = self.page.evaluate(
            """() => {
                const RealDate = Date;
                const todayBase = getBaseTimes(new RealDate());
                const fajrMs = todayBase.pt.fajr.getTime();
                let fakeNowMs = fajrMs - 10 * 60 * 1000;

                class FakeDate extends RealDate {
                    constructor(...args) {
                        if (args.length === 0) super(fakeNowMs);
                        else super(...args);
                    }
                    static now() { return fakeNowMs; }
                }

                window.Date = FakeDate;
                try {
                    invalidateWorshipCache();
                    renderWorshipTimes();
                    const beforeLayl = state.stations.find(s => s.id === "layl");
                    const beforeSahar = state.stations.find(s => s.id === "sahar");
                    const beforeDayKey = state.stationsDayKey;
                    const beforeLaylEnd = beforeLayl.endTime.getTime();
                    const beforeSaharEnd = beforeSahar.endTime.getTime();

                    // Advance past Fajr on the same calendar day and invoke tickWorshipClock()
                    fakeNowMs = fajrMs + 10 * 60 * 1000;
                    tickWorshipClock();

                    const afterLayl = state.stations.find(s => s.id === "layl");
                    const afterSahar = state.stations.find(s => s.id === "sahar");
                    return {
                        sameCalendarDay: beforeDayKey === state.stationsDayKey && beforeDayKey === getIslamicDayKey(new FakeDate()),
                        fajrMs,
                        beforeLaylEnd,
                        beforeSaharEnd,
                        afterLaylEnd: afterLayl.endTime.getTime(),
                        afterSaharEnd: afterSahar.endTime.getTime(),
                    };
                } finally {
                    window.Date = RealDate;
                }
            }"""
        )

        self.assertTrue(result["sameCalendarDay"])
        self.assertEqual(result["beforeLaylEnd"], result["fajrMs"])
        self.assertEqual(result["beforeSaharEnd"], result["fajrMs"])
        self.assertGreater(result["afterLaylEnd"], result["fajrMs"], "Expected layl endTime to advance to nextFajr after Fajr")
        self.assertGreater(result["afterSaharEnd"], result["fajrMs"], "Expected sahar endTime to advance to nextFajr after Fajr")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    FocusRetentionTests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining, verbosity=2)
