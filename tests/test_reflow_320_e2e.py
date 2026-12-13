#!/usr/bin/env python3
"""End-to-end Playwright reflow regression tests at 320x640 (WCAG 2.2 SC 1.4.10)."""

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
    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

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


class Reflow320E2ETests(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.server, cls.base_url = start_static_server(REPO_ROOT)
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            headless=True, args=["--no-sandbox", "--disable-setuid-sandbox"]
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def _new_page(self, viewport=None):
        context = self.browser.new_context(
            viewport=viewport or {"width": 320, "height": 640},
            locale="ar-IQ",
            service_workers="block",
        )
        page = context.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        page.route("https://nominatim.openstreetmap.org/**", lambda route: route.abort())
        page_errors = []
        console_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "console",
            lambda msg: console_errors.append(msg.text)
            if msg.type == "error"
            and "net::ERR_FAILED" not in msg.text
            and "status of 404" not in msg.text
            else None,
        )
        return context, page, page_errors, console_errors

    def _collect_reflow_metrics(self, page):
        return page.evaluate(
            """() => {
                const collect = (selector) => Array.from(document.querySelectorAll(selector))
                    .filter(el => el.offsetParent !== null)
                    .map(el => {
                        const rect = el.getBoundingClientRect();
                        return {
                            id: el.id || el.className,
                            text: (el.textContent || '').trim().slice(0, 40),
                            clientWidth: el.clientWidth,
                            scrollWidth: el.scrollWidth,
                            top: Math.round(rect.top),
                            width: Math.round(rect.width),
                            height: Math.round(rect.height),
                            clipped: el.scrollWidth > el.clientWidth + 1,
                        };
                    });

                return {
                    docScrollWidth: document.documentElement.scrollWidth,
                    docClientWidth: document.documentElement.clientWidth,
                    innerWidth: window.innerWidth,
                    tabs: collect('.tab-btn'),
                    tabLabels: collect('.tab-label'),
                    qibla: collect('#worshipOptionsToggle, .wo-qibla-label, #qiblaInlineDeg'),
                    swLabels: collect('.sw-label'),
                    appBarIcons: collect('.app-bar .icon-btn'),
                    hijriBar: collect('.hijri-bar, #hijriOffsetBtn, #hijriDateLabel'),
                };
            }"""
        )

    def _assert_no_reflow_clipping(self, metrics, context_label):
        self.assertLessEqual(
            metrics["docScrollWidth"],
            metrics["docClientWidth"],
            f"Horizontal document overflow in {context_label}: {metrics}",
        )
        for key in ("tabs", "tabLabels", "qibla", "swLabels", "appBarIcons", "hijriBar"):
            clipped = [item for item in metrics[key] if item["clipped"]]
            self.assertEqual(
                clipped,
                [],
                f"Horizontal clipping detected in {context_label} ({key}): {clipped}",
            )
        for btn in metrics["tabs"]:
            self.assertGreaterEqual(
                btn["height"],
                44,
                f"Tab button below 44px min-height in {context_label}: {btn}",
            )
        tab_tops = [btn["top"] for btn in metrics["tabs"]]
        self.assertLessEqual(
            max(tab_tops) - min(tab_tops),
            1,
            f"Tabs did not stay on a single horizontal row in {context_label}: {metrics['tabs']}",
        )
        tab_heights = [btn["height"] for btn in metrics["tabs"]]
        self.assertLessEqual(
            max(tab_heights) - min(tab_heights),
            1,
            f"Tabs did not stretch to matching height in {context_label}: {metrics['tabs']}",
        )
        for icon in metrics["appBarIcons"]:
            self.assertGreaterEqual(
                icon["width"],
                36,
                f"App bar icon button squeezed below 36px width in {context_label}: {icon}",
            )
            self.assertGreaterEqual(
                icon["height"],
                36,
                f"App bar icon button squeezed below 36px height in {context_label}: {icon}",
            )

    def test_reflow_320x640_across_all_five_tabs_and_ripples(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 320, "height": 640}
        )
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipOptionsToggle")
            page.wait_for_selector(".w-card")

            # Initial times view
            initial_metrics = self._collect_reflow_metrics(page)
            self.assertEqual(len(initial_metrics["tabs"]), 5)
            self.assertEqual(len(initial_metrics["appBarIcons"]), 5)
            self._assert_no_reflow_clipping(initial_metrics, "initial times")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reflow-320-times-light.png"))

            # Trigger ripple on #themeBtn and immediately verify no scrollWidth inflation
            page.click("#themeBtn")
            theme_metrics = self._collect_reflow_metrics(page)
            self._assert_no_reflow_clipping(theme_metrics, "after #themeBtn click")

            # Visit all five tabs, checking immediately after click while .rp ripple is active
            for tab in ("calendar", "other", "library", "tracker", "times"):
                page.click(f"#tab-btn-{tab}")
                page.wait_for_selector(f"#tab-{tab}:not([hidden])")
                metrics = self._collect_reflow_metrics(page)
                self._assert_no_reflow_clipping(metrics, f"tab {tab}")
                if self.screenshot_dir and tab in ("tracker", "times"):
                    page.screenshot(path=str(self.screenshot_dir / f"reflow-320-{tab}-dark.png"))

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Unexpected console errors: {console_errors}")
        finally:
            ctx.close()

    def test_reflow_320x640_hijri_reset_visible_and_text_spacing(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 320, "height": 640}
        )
        try:
            page.add_init_script(
                "localStorage.setItem('mafatih_hijri_offset', '1');"
            )
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipOptionsToggle")
            page.wait_for_selector("#hijriBarResetBtn:not([hidden])")

            metrics_with_reset = self._collect_reflow_metrics(page)
            self.assertEqual(len(metrics_with_reset["appBarIcons"]), 5)
            self._assert_no_reflow_clipping(metrics_with_reset, "hijri reset visible")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reflow-320-hijri-reset.png"))

            # Apply WCAG 1.4.12 text-spacing overrides at 320x640
            page.add_style_tag(
                content="""
                * {
                    line-height: 1.5 !important;
                    letter-spacing: 0.12em !important;
                    word-spacing: 0.16em !important;
                }
                """
            )
            metrics_spacing = self._collect_reflow_metrics(page)
            self._assert_no_reflow_clipping(metrics_spacing, "WCAG 1.4.12 text spacing")

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Unexpected console errors: {console_errors}")
        finally:
            ctx.close()

    def test_reflow_320x640_calendar_labels_and_fab_non_overlap(self):
        ctx, page, page_errors, console_errors = self._new_page(
            viewport={"width": 320, "height": 640}
        )
        try:
            # Seed 3-digit Tasbih count (100) to verify compact FAB badge readability at 320px
            page.add_init_script(
                """localStorage.setItem('mafatih_tasbih_state', JSON.stringify({
                    presetId: 'zahra', stage: 2, count: 33, completed: true, customTarget: null, haptic: true
                }));"""
            )
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .card-check-btn")

            # Verify 3-digit #tasbihFabBadge stays readable and inside 320px viewport
            badge_metrics = page.evaluate("""() => {
                const badge = document.getElementById('tasbihFabBadge');
                const r = badge.getBoundingClientRect();
                return {
                    text: (badge.textContent || '').trim(),
                    hidden: badge.hidden,
                    sw: badge.scrollWidth,
                    cw: badge.clientWidth,
                    left: r.left,
                    right: r.right,
                    docOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                };
            }""")
            self.assertFalse(badge_metrics["hidden"])
            self.assertEqual(badge_metrics["text"], "100")
            self.assertLessEqual(badge_metrics["sw"], badge_metrics["cw"], f"3-digit FAB badge clipped: {badge_metrics}")
            self.assertGreaterEqual(badge_metrics["left"], 0, f"FAB badge clipped past left edge: {badge_metrics}")
            self.assertLessEqual(badge_metrics["right"], 320, f"FAB badge clipped past right edge: {badge_metrics}")
            self.assertFalse(badge_metrics["docOverflow"], f"3-digit FAB badge caused overflow: {badge_metrics}")

            # Verify scrolled .card-check-btn targets on #tab-times have zero overlap with resting #tasbihFab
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
            self.assertEqual(check_overlaps, [], f"#tasbihFab overlapped scrolled .card-check-btn at 320x640: {check_overlaps}")

            # Switch to #tab-calendar and verify zero .g-num truncation, non-empty #calGregSpan, and unblocked #calSearchInput
            page.click("#tab-btn-calendar")
            page.wait_for_selector("#calGrid .cal-cell .g-num")

            cal_metrics = page.evaluate("""() => {
                const truncated = [];
                for (const el of document.querySelectorAll('#calGrid .cal-cell .g-num')) {
                    if (el.scrollWidth > el.clientWidth) {
                        truncated.push({ text: el.textContent, sw: el.scrollWidth, cw: el.clientWidth });
                    }
                }
                const spanText = (document.getElementById('calGregSpan')?.textContent || '').trim();
                return { truncated, spanText };
            }""")
            self.assertEqual(cal_metrics["truncated"], [], f"Truncated .g-num at 320x640: {cal_metrics['truncated'][:5]}")
            self.assertTrue(len(cal_metrics["spanText"]) > 0, "Expected non-empty #calGregSpan at 320x640")

            cal_input = page.locator("#globalSearchInput")
            cal_input.scroll_into_view_if_needed()
            cal_input.focus()
            self.assertTrue(page.locator("#tasbihFab").is_hidden(), "Expected #tasbihFab hidden while #globalSearchInput is focused at 320x640")
            input_unblocked = page.evaluate("""() => {
                const inp = document.getElementById('globalSearchInput');
                const r = inp.getBoundingClientRect();
                const cy = r.top + r.height / 2;
                for (const frac of [0.1, 0.5, 0.9]) {
                    const hit = document.elementFromPoint(r.left + r.width * frac, cy);
                    if (!hit || (hit !== inp && !inp.contains(hit))) return false;
                }
                return true;
            }""")
            self.assertTrue(input_unblocked, "Expected #globalSearchInput to be unblocked across its width at 320x640")

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
            self.assertEqual(console_errors, [], f"Unexpected console errors: {console_errors}")
        finally:
            ctx.close()

    def _audit_worship_card_wrapping(self, page):
        return page.evaluate(
            r"""() => {
                const brokenWords = [];
                const names = Array.from(document.querySelectorAll('#worshipSections .w-name'))
                    .filter(el => el.offsetParent !== null);
                for (const el of names) {
                    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
                    let node;
                    while ((node = walker.nextNode())) {
                        const text = node.nodeValue || '';
                        const re = /\S+/g;
                        let m;
                        while ((m = re.exec(text)) !== null) {
                            const range = document.createRange();
                            range.setStart(node, m.index);
                            range.setEnd(node, m.index + m[0].length);
                            const rects = Array.from(range.getClientRects())
                                .filter(r => r.width > 0.5 && r.height > 0.5);
                            const lines = [];
                            for (const r of rects) {
                                if (!lines.some(y => Math.abs(y - r.top) < 2)) lines.push(r.top);
                            }
                            if (lines.length > 1) {
                                brokenWords.push({
                                    title: (el.textContent || '').trim(),
                                    word: m[0],
                                    lines: lines.length,
                                });
                                break;
                            }
                        }
                    }
                }

                const smallCheckBtns = [];
                for (const btn of document.querySelectorAll('#worshipSections .card-check-btn')) {
                    if (btn.offsetParent === null) continue;
                    const rect = btn.getBoundingClientRect();
                    if (rect.width < 43.5 || rect.height < 43.5) {
                        smallCheckBtns.push({
                            label: btn.getAttribute('aria-label'),
                            width: Math.round(rect.width),
                            height: Math.round(rect.height),
                        });
                    }
                }

                const firstGrid = document.querySelector('#worshipSections .two-col-grid');
                const gridCols = firstGrid
                    ? getComputedStyle(firstGrid).gridTemplateColumns.trim().split(/\s+/).length
                    : 0;

                return {
                    docScrollWidth: document.documentElement.scrollWidth,
                    docClientWidth: document.documentElement.clientWidth,
                    cardCount: names.length,
                    brokenWords,
                    smallCheckBtns,
                    gridCols,
                };
            }"""
        )

    def test_worship_card_mobile_word_wrapping_and_check_targets(self):
        for width, height, expected_cols in ((390, 844, 2), (360, 800, 2), (320, 640, 1)):
            with self.subTest(viewport=f"{width}x{height}"):
                ctx, page, page_errors, console_errors = self._new_page(
                    viewport={"width": width, "height": height}
                )
                try:
                    page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
                    page.wait_for_selector("#worshipSections .w-card")

                    audit = self._audit_worship_card_wrapping(page)
                    self.assertGreater(audit["cardCount"], 0, f"Expected worship cards at {width}x{height}")
                    self.assertEqual(
                        audit["brokenWords"],
                        [],
                        f"Mid-word Arabic splits detected at {width}x{height}: {audit['brokenWords']}",
                    )
                    self.assertLessEqual(
                        audit["docScrollWidth"],
                        audit["docClientWidth"],
                        f"Horizontal overflow at {width}x{height}: {audit}",
                    )
                    self.assertEqual(
                        audit["smallCheckBtns"],
                        [],
                        f"Check button below 44px minimum at {width}x{height}: {audit['smallCheckBtns']}",
                    )
                    self.assertEqual(
                        audit["gridCols"],
                        expected_cols,
                        f"Unexpected .two-col-grid column count at {width}x{height}: {audit['gridCols']}",
                    )

                    if self.screenshot_dir:
                        page.screenshot(
                            path=str(self.screenshot_dir / f"worship-cards-{width}x{height}.png")
                        )

                    if width == 320:
                        page.add_style_tag(
                            content="""
                            * {
                                line-height: 1.5 !important;
                                letter-spacing: 0.12em !important;
                                word-spacing: 0.16em !important;
                            }
                            """
                        )
                        spacing_audit = self._audit_worship_card_wrapping(page)
                        self.assertEqual(
                            spacing_audit["brokenWords"],
                            [],
                            f"Mid-word Arabic splits under WCAG 1.4.12 text spacing at 320x640: {spacing_audit['brokenWords']}",
                        )
                        self.assertLessEqual(
                            spacing_audit["docScrollWidth"],
                            spacing_audit["docClientWidth"],
                            f"Horizontal overflow under WCAG 1.4.12 text spacing at 320x640: {spacing_audit}",
                        )
                        self.assertEqual(
                            spacing_audit["smallCheckBtns"],
                            [],
                            f"Check button below 44px under WCAG 1.4.12 text spacing at 320x640: {spacing_audit['smallCheckBtns']}",
                        )

                    self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
                    self.assertEqual(console_errors, [], f"Unexpected console errors: {console_errors}")
                finally:
                    ctx.close()

    def test_mobile_above_the_fold_prayer_cards_and_disclosure(self):
        # 1. 390x844 default unconfirmed: first .w-card <= 430px, single-row app-bar
        ctx, page, page_errors, console_errors = self._new_page(viewport={"width": 390, "height": 844})
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#worshipSections .w-card")
            unconfirmed = page.evaluate(
                """() => {
                    const card = document.querySelector('#worshipSections .w-card').getBoundingClientRect();
                    const bar = document.getElementById('appBar').getBoundingClientRect();
                    return {
                        cardTop: Math.round(card.top),
                        barHeight: Math.round(bar.height),
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
                        hasCalcSettingsBtn: Boolean(document.getElementById('calcSettingsBtn')),
                        hasCalcSummaryBtn: Boolean(document.getElementById('calcMethodSummaryBtn')),
                        hasBannerGpsBtn: Boolean(document.getElementById('locBannerGpsBtn'))
                    };
                }"""
            )
            self.assertLessEqual(unconfirmed["cardTop"], 430, f"Unconfirmed 390x844 first card too low: {unconfirmed}")
            self.assertLessEqual(unconfirmed["barHeight"], 60, f"Mobile app-bar wrapped onto 2 rows: {unconfirmed}")
            self.assertFalse(unconfirmed["overflow"])
            self.assertFalse(unconfirmed["hasCalcSettingsBtn"])
            self.assertFalse(unconfirmed["hasCalcSummaryBtn"])
            self.assertFalse(unconfirmed["hasBannerGpsBtn"])

            # Expand disclosure, toggle Shuruq, and verify immediate update + count badge
            page.click("#worshipOptionsToggle")
            self.assertFalse(page.is_hidden("#worshipOptionsPanel"))
            self.assertFalse(page.is_hidden("#qiblaInlineBar"))
            self.assertFalse(page.is_hidden("#toggleShuruq"))
            self.assertFalse(page.is_hidden("#toggleAsrFadila"))
            self.assertFalse(page.is_hidden("#toggleIshaOpt"))
            shuruq_before = page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count()
            page.locator("#toggleShuruq").click(force=True)
            self.assertNotEqual(page.locator('#worshipSections .w-card[data-station-id="shuruq"]').count(), shuruq_before)
            self.assertIn("1", page.locator("#worshipToggleCountBadge").text_content())
            self.assertEqual(page_errors, [])
            self.assertEqual(console_errors, [])
        finally:
            ctx.close()

        # 2. 390x844 confirmed: first .w-card <= 370px
        ctx2, page2, page_errors2, console_errors2 = self._new_page(viewport={"width": 390, "height": 844})
        try:
            page2.add_init_script(
                "localStorage.setItem('mafatih_location', JSON.stringify({cityAr:'النجف',countryAr:'العراق',lat:32.0,lng:44.33,source:'manual'}));"
            )
            page2.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page2.wait_for_selector("#worshipSections .w-card")
            confirmed_top = page2.evaluate(
                "() => Math.round(document.querySelector('#worshipSections .w-card').getBoundingClientRect().top)"
            )
            self.assertLessEqual(confirmed_top, 370, f"Confirmed 390x844 first card too low: {confirmed_top}px")
            self.assertEqual(page_errors2, [])
            self.assertEqual(console_errors2, [])
        finally:
            ctx2.close()

        # 3. 320x568 unconfirmed: first .w-card visible above the fold with zero horizontal overflow
        ctx3, page3, page_errors3, console_errors3 = self._new_page(viewport={"width": 320, "height": 568})
        try:
            page3.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page3.wait_for_selector("#worshipSections .w-card")
            small = page3.evaluate(
                """() => {
                    const card = document.querySelector('#worshipSections .w-card').getBoundingClientRect();
                    return {
                        cardTop: Math.round(card.top),
                        cardBottom: Math.round(card.bottom),
                        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth
                    };
                }"""
            )
            self.assertLess(small["cardTop"], 568, f"320x568 first card below fold: {small}")
            self.assertLessEqual(small["cardBottom"], 568, f"320x568 first card clipped by fold: {small}")
            self.assertFalse(small["overflow"], f"320x568 horizontal overflow: {small}")
            self.assertEqual(page_errors3, [])
            self.assertEqual(console_errors3, [])
        finally:
            ctx3.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", type=Path, default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        args.screenshot_dir.mkdir(parents=True, exist_ok=True)
        Reflow320E2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__, *remaining])
