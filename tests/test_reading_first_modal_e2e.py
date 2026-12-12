import argparse
import http.server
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
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, format, *args):
        pass


class ReadingFirstModalE2ETest(unittest.TestCase):
    screenshot_dir = None

    @classmethod
    def setUpClass(cls):
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.httpd.server_address[1]
        cls.server_thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}/index.html"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True, args=["--no-sandbox"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _new_mobile_page(self):
        ctx = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar-IQ",
            is_mobile=True,
            has_touch=True,
            service_workers="block",
        )
        page = ctx.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.route("https://**", lambda route: route.abort())
        page.goto(self.base_url, wait_until="domcontentloaded")
        page.wait_for_function(
            "() => typeof state !== 'undefined' && state.data && state.data.length > 0 && document.querySelectorAll('.w-card').length > 0",
            timeout=15000,
        )
        page.wait_for_timeout(300)
        return ctx, page, page_errors

    def test_reading_first_non_prayer_and_prayer_wudu_gating(self):
        ctx, page, page_errors = self._new_mobile_page()
        try:
            # 1. Open non-prayer supplication: دعاء مَشلُول
            page.click("#tab-btn-other")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
            page.fill("#otherSearchInput", "مشلول")
            page.wait_for_timeout(250)
            page.locator("#otherGrid .lib-card").first.click()
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_selector("#readerBody .arabic-box", timeout=5000)

            # Check body scroll lock, reading-first offset, zero Wudu panels, collapsed accordions
            supplication_metrics = page.evaluate(
                """() => {
                    const bodyOverflow = document.body.style.overflow;
                    const bodyRect = document.getElementById('readerScroll').getBoundingClientRect();
                    const boxRect = document.querySelector('#readerBody .arabic-box').getBoundingClientRect();
                    const guideText = document.getElementById('readerGuideBody').textContent || '';
                    const openAccs = document.querySelectorAll('#readerGuideBody .acc-item.open').length;
                    const copyVisible = !document.getElementById('readerCopyBtn').hidden;
                    return {
                        bodyOverflow,
                        offsetInBody: Math.round(boxRect.top - bodyRect.top),
                        hasWudu: guideText.includes('الوضوء الكامل خطوة بخطوة'),
                        openAccs,
                        copyVisible
                    };
                }"""
            )
            self.assertEqual(supplication_metrics["bodyOverflow"], "hidden")
            self.assertLessEqual(supplication_metrics["offsetInBody"], 140, f"Arabic box pushed down: {supplication_metrics}")
            self.assertFalse(supplication_metrics["hasWudu"], "Non-prayer supplication must have zero Wudu panels")
            self.assertEqual(supplication_metrics["openAccs"], 0, "Accordion panels must start collapsed when arabic_text is present")
            self.assertTrue(supplication_metrics["copyVisible"], "Copy button should be visible when arabic_text exists")

            # Test one-tap copy button with clipboard stub -> shows #snack toast
            copied_payload = page.evaluate(
                """async () => {
                    let written = null;
                    Object.defineProperty(navigator, 'clipboard', {
                        configurable: true,
                        value: { writeText: async (txt) => { written = txt; } }
                    });
                    document.getElementById('readerCopyBtn').click();
                    await new Promise(r => setTimeout(r, 80));
                    const snack = document.getElementById('snack');
                    return {
                        writtenLen: written ? written.length : 0,
                        snackVisible: !snack.hidden,
                        snackText: (document.getElementById('snackMsg')?.textContent || snack.textContent).trim()
                    };
                }"""
            )
            self.assertGreater(copied_payload["writtenLen"], 1000)
            self.assertTrue(copied_payload["snackVisible"], "Copy button should trigger #snack toast")
            self.assertIn("نسخ", copied_payload["snackText"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "reading-first-mashlul-390.png"))

            # Escape closes readerView and restores body overflow
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            self.assertTrue(page.locator("#readerView").is_hidden())
            self.assertEqual(page.evaluate("() => document.body.style.overflow"), "")

            # 2. Verify #modalRoot direct item modal: font controls, copy, conditional Wudu, Escape & focus trap
            modal_non_prayer = page.evaluate(
                """() => {
                    const it = state.data.find(x => x.id === 54);
                    const detail = itemDetailCache.get(54) || it;
                    const merged = { ...it, ...detail };
                    document.getElementById('dlgTitle').textContent = merged.title;
                    renderItemModalContent(merged, null, '1448-07-01');
                    showModal(document.querySelector('#otherGrid .lib-card'));
                    const bodyRect = document.getElementById('dlgBody').getBoundingClientRect();
                    const boxRect = document.querySelector('#dlgBody .arabic-box').getBoundingClientRect();
                    const guidePanel = document.getElementById('dlgPanelGuide');
                    return {
                        bodyOverflow: document.body.style.overflow,
                        offsetInDlgBody: Math.round(boxRect.top - bodyRect.top),
                        arabicAboveAcc: Boolean(guidePanel && guidePanel.hidden && document.querySelectorAll('#dlgPanelText .acc-item').length === 0),
                        hasWudu: document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                        openAccs: document.querySelectorAll('#dlgBody .acc-item.open').length,
                        fontDecHidden: document.getElementById('dlgFontDecBtn').hidden,
                        fontIncHidden: document.getElementById('dlgFontIncBtn').hidden,
                        copyHidden: document.getElementById('dlgCopyBtn').hidden,
                        activeInDialog: document.getElementById('modalDialog').contains(document.activeElement)
                    };
                }"""
            )
            self.assertEqual(modal_non_prayer["bodyOverflow"], "hidden")
            self.assertLessEqual(modal_non_prayer["offsetInDlgBody"], 140)
            self.assertTrue(modal_non_prayer["arabicAboveAcc"])
            self.assertFalse(modal_non_prayer["hasWudu"])
            self.assertEqual(modal_non_prayer["openAccs"], 0)
            self.assertFalse(modal_non_prayer["fontDecHidden"])
            self.assertFalse(modal_non_prayer["fontIncHidden"])
            self.assertFalse(modal_non_prayer["copyHidden"])
            self.assertTrue(modal_non_prayer["activeInDialog"])

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "modal-reading-first-390.png"))

            # Click font increase button in .dlg-actions and verify CSS var & persistence
            page.click("#dlgFontIncBtn")
            font_after_inc = page.evaluate(
                """() => ({
                    cssVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim(),
                    stored: localStorage.getItem('mafatih_reader_font_size')
                })"""
            )
            self.assertEqual(font_after_inc["cssVar"], "19px")
            self.assertEqual(font_after_inc["stored"], "19")

            # Verify Tab focus trap keeps focus inside #modalDialog
            for _ in range(10):
                page.keyboard.press("Tab")
                in_dlg = page.evaluate("() => document.getElementById('modalDialog').contains(document.activeElement)")
                self.assertTrue(in_dlg, "Tab focus escaped #modalDialog")

            # Escape closes #modalRoot, restores overflow, and returns focus to opener
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            after_esc = page.evaluate(
                """() => ({
                    hidden: document.getElementById('modalRoot').hidden,
                    overflow: document.body.style.overflow,
                    focusIsCard: Boolean(document.activeElement && document.activeElement.classList.contains('lib-card'))
                })"""
            )
            self.assertTrue(after_esc["hidden"])
            self.assertEqual(after_esc["overflow"], "")
            self.assertTrue(after_esc["focusIsCard"])

            # 3. Verify ritual prayer item (صلوات ركعتية) includes 7-step Wudu panel
            page.evaluate(
                """async () => {
                    const prayer = state.data.find(x => x.type === 'صلوات ركعتية');
                    await openItemModal(prayer, { dateObj: state.hijri });
                }"""
            )
            page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
            page.wait_for_timeout(350)
            page.click("#readerGuideBtn")
            page.wait_for_selector("#readerGuideSheet:not([hidden])", timeout=3000)
            prayer_guide = page.evaluate(
                """() => ({
                    hasWudu: document.getElementById('readerGuideBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    wuduSteps: document.querySelectorAll('#readerGuideBody ol li').length
                })"""
            )
            self.assertTrue(prayer_guide["hasWudu"], "Ritual prayer must include Wudu panel")
            self.assertEqual(prayer_guide["wuduSteps"], 7, "Wudu panel must have all 7 WUDU_STEPS")

            page.click("#readerGuideCloseBtn")
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)

            # 4. Verify Worship stations: mandatory prayer (صلاة الظهر) has 7-step Wudu; non-prayer (الفجر) has zero Wudu
            page.click("#tab-btn-times")
            page.wait_for_selector(".w-card", timeout=5000)

            # Open صلاة الظهر station card
            dhuhr_card = page.locator(".w-card", has_text="صلاة الظهر").first
            dhuhr_card.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            dhuhr_state = page.evaluate(
                """() => ({
                    hasWudu: document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    wuduSteps: document.querySelectorAll('#dlgBody ol li').length,
                    firstOpen: document.querySelector('#dlgBody .acc-item[data-step-index="0"]').classList.contains('open'),
                    itemActionsHidden: document.getElementById('dlgItemActions').hidden
                })"""
            )
            self.assertTrue(dhuhr_state["hasWudu"], "Mandatory prayer station must include Wudu")
            self.assertEqual(dhuhr_state["wuduSteps"], 7)
            self.assertTrue(dhuhr_state["firstOpen"], "Step-only prayer station should open first accordion panel")
            self.assertTrue(dhuhr_state["itemActionsHidden"], "Text controls must be hidden on step-only station modal")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "station-dhuhr-wudu-390.png"))

            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            self.assertTrue(page.locator("#modalRoot").is_hidden())

            # Open الفجر (non-prayer dhikr station) -> zero Wudu panels
            fajr_card = page.locator(".w-card", has_text="أذكار الفجر").first
            fajr_card.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            fajr_has_wudu = page.evaluate(
                "() => document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة')"
            )
            self.assertFalse(fajr_has_wudu, "Non-prayer station (الفجر) must omit Wudu")
            page.keyboard.press("Escape")

            # 5. Reload page and verify persisted font size (19px) survives reload
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.data && state.data.length > 0", timeout=15000)
            reloaded_font = page.evaluate(
                "() => getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim()"
            )
            self.assertEqual(reloaded_font, "19px")

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        ReadingFirstModalE2ETest.screenshot_dir = Path(args.screenshot_dir)
        ReadingFirstModalE2ETest.screenshot_dir.mkdir(parents=True, exist_ok=True)
    unittest.main(argv=[__file__] + remaining)
