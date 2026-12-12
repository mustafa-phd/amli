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


class TabbedDetailModalE2ETest(unittest.TestCase):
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

    def test_tabbed_modal_toolbar_keyboard_and_wudu_gating(self):
        ctx, page, page_errors = self._new_mobile_page()
        try:
            # 1. Navigate to Other Deeds and open دعاء مَشلُول (id 54) in #modalRoot
            page.click("#tab-btn-other")
            page.wait_for_selector("#otherGrid .lib-card", timeout=5000)
            page.fill("#otherSearchInput", "مشلول")
            page.wait_for_timeout(250)

            open_metrics = page.evaluate(
                """async () => {
                    const it = state.data.find(x => x.id === 54);
                    const detail = await fetchItemDetail(54);
                    const merged = { ...it, ...(detail || {}) };
                    document.getElementById('dlgTitle').textContent = merged.title;
                    renderItemModalContent(merged, null, '1448-07-01');
                    showModal(document.querySelector('#otherGrid .lib-card'));
                    const dlgRect = document.getElementById('modalDialog').getBoundingClientRect();
                    const headRect = document.querySelector('#modalDialog .dlg-head').getBoundingClientRect();
                    const tabsRect = document.getElementById('dlgTabs').getBoundingClientRect();
                    const boxRect = document.querySelector('#dlgPanelText .arabic-box').getBoundingClientRect();
                    const toolbarRect = document.getElementById('dlgReadingToolbar').getBoundingClientRect();
                    return {
                        tabsHidden: document.getElementById('dlgTabs').hidden,
                        textSelected: document.getElementById('dlgTabText').getAttribute('aria-selected'),
                        guideSelected: document.getElementById('dlgTabGuide').getAttribute('aria-selected'),
                        textPanelHidden: document.getElementById('dlgPanelText').hidden,
                        guidePanelHidden: document.getElementById('dlgPanelGuide').hidden,
                        accordionsInTextPanel: document.querySelectorAll('#dlgPanelText .acc-item').length,
                        toolbarAboveArabic: toolbarRect.bottom <= boxRect.top + 2,
                        headerAndTabsRatio: Number(((headRect.height + tabsRect.height) / dlgRect.height).toFixed(3)),
                        availableForArabicRatio: Number(((dlgRect.bottom - boxRect.top) / dlgRect.height).toFixed(3)),
                        bodyOverflow: document.body.style.overflow,
                        ariaLabelledBy: document.getElementById('modalDialog').getAttribute('aria-labelledby'),
                        tabIndex: document.getElementById('modalDialog').getAttribute('tabindex'),
                    };
                }"""
            )
            self.assertFalse(open_metrics["tabsHidden"])
            self.assertEqual(open_metrics["textSelected"], "true")
            self.assertEqual(open_metrics["guideSelected"], "false")
            self.assertFalse(open_metrics["textPanelHidden"])
            self.assertTrue(open_metrics["guidePanelHidden"])
            self.assertEqual(open_metrics["accordionsInTextPanel"], 0)
            self.assertTrue(open_metrics["toolbarAboveArabic"])
            self.assertGreaterEqual(
                open_metrics["availableForArabicRatio"],
                0.75,
                f"Expected >= 75% of dialog height available for .arabic-box, got {open_metrics}",
            )
            self.assertEqual(open_metrics["bodyOverflow"], "hidden")
            self.assertEqual(open_metrics["ariaLabelledBy"], "dlgTitle")
            self.assertEqual(open_metrics["tabIndex"], "-1")

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "tabbed-modal-text-390.png"))

            # 2. Reading toolbar: font-size increase, line-height cycle, and copy text
            page.click("#dlgToolbarFontInc")
            page.click("#dlgToolbarLineHeight")
            typo_state = page.evaluate(
                """() => ({
                    fontVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim(),
                    lhVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-line-height').trim(),
                    prefs: JSON.parse(localStorage.getItem('mafatih_reader_prefs') || '{}')
                })"""
            )
            self.assertEqual(typo_state["fontVar"], "19px")
            self.assertEqual(typo_state["lhVar"], "2.5")
            self.assertEqual(typo_state["prefs"].get("fontSize"), 19)
            self.assertEqual(typo_state["prefs"].get("lineHeight"), 2.5)

            copy_res = page.evaluate(
                """async () => {
                    let copied = '';
                    Object.defineProperty(navigator, 'clipboard', {
                        configurable: true,
                        value: { writeText: async (t) => { copied = t; } }
                    });
                    document.getElementById('dlgToolbarCopy').click();
                    await new Promise(r => setTimeout(r, 80));
                    const snack = document.getElementById('snack');
                    return {
                        len: copied.length,
                        snackVisible: !snack.hidden,
                        snackText: (document.getElementById('snackMsg')?.textContent || snack.textContent).trim()
                    };
                }"""
            )
            self.assertGreater(copy_res["len"], 1000)
            self.assertTrue(copy_res["snackVisible"])
            self.assertIn("نسخ", copy_res["snackText"])

            # 3. Switch to Guide tab using RTL ArrowLeft keyboard navigation
            page.focus("#dlgTabText")
            page.keyboard.press("ArrowLeft")
            guide_state = page.evaluate(
                """() => {
                    const titles = Array.from(document.querySelectorAll('#dlgPanelGuide .acc-step-title')).map(el => el.textContent.trim());
                    return {
                        activeId: document.activeElement?.id,
                        guideSelected: document.getElementById('dlgTabGuide').getAttribute('aria-selected'),
                        guideHidden: document.getElementById('dlgPanelGuide').hidden,
                        textHidden: document.getElementById('dlgPanelText').hidden,
                        titles,
                        hasForcedWudu: document.getElementById('dlgPanelGuide').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                        optWuduExpanded: document.querySelector('#dlgPanelGuide .wudu-opt-btn')?.getAttribute('aria-expanded'),
                        optWuduPanelHidden: document.getElementById('dlgOptWuduPanel')?.hidden,
                    };
                }"""
            )
            self.assertEqual(guide_state["activeId"], "dlgTabGuide")
            self.assertEqual(guide_state["guideSelected"], "true")
            self.assertFalse(guide_state["guideHidden"])
            self.assertTrue(guide_state["textHidden"])
            self.assertFalse(guide_state["hasForcedWudu"])
            self.assertFalse(any("النهوض والاستعداد" in t for t in guide_state["titles"]))
            self.assertFalse(any("التعقيب والختام" in t for t in guide_state["titles"]))
            self.assertEqual(guide_state["optWuduExpanded"], "false")
            self.assertTrue(guide_state["optWuduPanelHidden"])

            # Expand optional Wudu disclosure on demand
            page.click("#dlgPanelGuide .wudu-opt-btn")
            opt_wudu_after = page.evaluate(
                """() => ({
                    expanded: document.querySelector('#dlgPanelGuide .wudu-opt-btn').getAttribute('aria-expanded'),
                    panelHidden: document.getElementById('dlgOptWuduPanel').hidden,
                    stepCount: document.querySelectorAll('#dlgOptWuduPanel ol li').length
                })"""
            )
            self.assertEqual(opt_wudu_after["expanded"], "true")
            self.assertFalse(opt_wudu_after["panelHidden"])
            self.assertEqual(opt_wudu_after["stepCount"], 7)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "tabbed-modal-guide-wudu-390.png"))

            # ArrowRight returns to Text tab in RTL
            page.focus("#dlgTabGuide")
            page.keyboard.press("ArrowRight")
            self.assertEqual(page.evaluate("() => document.activeElement?.id"), "dlgTabText")
            self.assertFalse(page.evaluate("() => document.getElementById('dlgPanelText').hidden"))

            # Escape closes modal, unlocks body scroll, and restores focus to opener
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

            # 4. Step-only item without arabic_text hides tab bar and opens directly to Guide view
            step_only_state = page.evaluate(
                """async () => {
                    const it = state.data.find(x => x.entry_kind !== 'structural_note' && x.content_status !== 'complete');
                    const detail = await fetchItemDetail(it.id);
                    const merged = { ...it, ...(detail || {}) };
                    document.getElementById('dlgTitle').textContent = merged.title;
                    renderItemModalContent(merged, null, '1448-07-01');
                    showModal();
                    return {
                        tabsHidden: document.getElementById('dlgTabs').hidden,
                        hasTextPanel: Boolean(document.getElementById('dlgPanelText')),
                        firstAccOpen: Boolean(document.querySelector('#dlgBody .acc-item[data-step-index="0"].open'))
                    };
                }"""
            )
            self.assertTrue(step_only_state["tabsHidden"])
            self.assertFalse(step_only_state["hasTextPanel"])
            self.assertTrue(step_only_state["firstAccOpen"])
            page.keyboard.press("Escape")

            # 5. Prayer station (صلاة الظهر) hides tab bar and shows 7-step Wudu
            page.click("#tab-btn-times")
            page.wait_for_selector(".w-card", timeout=5000)
            page.locator(".w-card", has_text="صلاة الظهر").first.click()
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            dhuhr = page.evaluate(
                """() => ({
                    tabsHidden: document.getElementById('dlgTabs').hidden,
                    hasWudu: document.getElementById('dlgBody').textContent.includes('الوضوء الكامل خطوة بخطوة'),
                    wuduSteps: document.querySelectorAll('#dlgBody ol li').length
                })"""
            )
            self.assertTrue(dhuhr["tabsHidden"])
            self.assertTrue(dhuhr["hasWudu"])
            self.assertEqual(dhuhr["wuduSteps"], 7)

            if self.screenshot_dir:
                page.screenshot(path=str(self.screenshot_dir / "tabbed-modal-station-dhuhr-390.png"))

            page.keyboard.press("Escape")

            # 6. Reload and confirm font size (19px) & line height (2.5) persisted in localStorage
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => typeof state !== 'undefined' && state.data && state.data.length > 0", timeout=15000)
            persisted = page.evaluate(
                """() => ({
                    fontVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-font-size').trim(),
                    lhVar: getComputedStyle(document.documentElement).getPropertyValue('--reader-line-height').trim()
                })"""
            )
            self.assertEqual(persisted["fontVar"], "19px")
            self.assertEqual(persisted["lhVar"], "2.5")

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        TabbedDetailModalE2ETest.screenshot_dir = Path(args.screenshot_dir)
        TabbedDetailModalE2ETest.screenshot_dir.mkdir(parents=True, exist_ok=True)
    unittest.main(argv=[__file__] + remaining)
