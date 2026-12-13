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
                    qibla: collect('#qiblaInlineBar, .qibla-inline-text, #qiblaInlineCardinal, #qiblaInlineSource'),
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
            page.wait_for_selector("#qiblaInlineBar")
            page.wait_for_selector(".w-card")

            # Initial times view
            initial_metrics = self._collect_reflow_metrics(page)
            self.assertEqual(len(initial_metrics["tabs"]), 5)
            self.assertEqual(len(initial_metrics["appBarIcons"]), 6)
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
            page.wait_for_selector("#qiblaInlineBar")
            page.wait_for_selector("#hijriBarResetBtn:not([hidden])")

            metrics_with_reset = self._collect_reflow_metrics(page)
            self.assertEqual(len(metrics_with_reset["appBarIcons"]), 6)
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", type=Path, default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        args.screenshot_dir.mkdir(parents=True, exist_ok=True)
        Reflow320E2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__, *remaining])
