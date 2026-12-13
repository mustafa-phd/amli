#!/usr/bin/env python3
"""Headless Chromium E2E regression tests for WCAG 2.2 SC 2.5.3 (Label in Name)
across the Times tab, Tracker tab, and Tasbih modal.
"""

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


AUDIT_BUTTONS_JS = """(scopeSelector) => {
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
  const root = document.querySelector(scopeSelector) || document.body;
  const audited = [];
  const violations = [];

  const isVisible = (el) => {
    if (!el || el.closest('[hidden]')) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const getVisibleText = (btn) => {
    const parts = [];
    const walk = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = norm(node.textContent);
        if (t) parts.push(t);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.getAttribute('aria-hidden') === 'true') return;
        if (node.classList.contains('sr-only')) return;
        if (node.hasAttribute('hidden')) return;
        const st = getComputedStyle(node);
        if (st.display === 'none' || st.visibility === 'hidden') return;
        for (const child of node.childNodes) walk(child);
      }
    };
    walk(btn);
    return norm(parts.join(' '));
  };

  for (const btn of root.querySelectorAll('button')) {
    if (!isVisible(btn)) continue;
    const visibleText = getVisibleText(btn);
    if (!visibleText) continue;
    const rawAriaLabel = btn.getAttribute('aria-label');
    if (rawAriaLabel === null) continue;
    const ariaLabel = norm(rawAriaLabel);
    const containsVisible = ariaLabel.includes(visibleText);
    const startsWithVisible = ariaLabel.startsWith(visibleText);
    const entry = {
      id: btn.id || '',
      className: btn.className || '',
      visibleText,
      ariaLabel,
      containsVisible,
      startsWithVisible,
    };
    audited.push(entry);
    if (!containsVisible) {
      violations.push(entry);
    }
  }
  return { audited, violations };
}"""


class LabelInNameE2ETests(unittest.TestCase):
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

    def _open_page(self, width=390, height=844, color_scheme="light"):
        context = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            color_scheme=color_scheme,
            service_workers="block",
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.route("https://**", lambda route: route.abort())
        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#worshipSections .w-drawer-toggle")
        page.wait_for_function("() => typeof state !== 'undefined' && state.data && state.data.length > 0")
        return context, page, page_errors

    def test_times_tracker_and_tasbih_modal_buttons_satisfy_sc_2_5_3(self):
        context, page, page_errors = self._open_page(390, 844, "light")
        try:
            # 1. Times tab: every visible text-labeled button with aria-label passes SC 2.5.3
            times_audit = page.evaluate(AUDIT_BUTTONS_JS, "body")
            self.assertEqual(
                times_audit["violations"],
                [],
                f"SC 2.5.3 violations on Times tab: {times_audit['violations']}",
            )
            drawer_entries = [
                e for e in times_audit["audited"] if "w-drawer-toggle" in e["className"]
            ]
            self.assertGreaterEqual(len(drawer_entries), 1, "Expected .w-drawer-toggle buttons on Times tab")
            for entry in drawer_entries:
                self.assertTrue(
                    entry["startsWithVisible"],
                    f"Expected .w-drawer-toggle aria-label to start with visible text: {entry}",
                )

            if self.screenshot_dir:
                os.makedirs(self.screenshot_dir, exist_ok=True)
                page.screenshot(path=os.path.join(self.screenshot_dir, "times_mobile_light.png"))

            # 2. Tracker tab: obligatory prayer buttons, tasbih preset buttons, tap button, and nawafil
            page.locator("#tab-btn-tracker").click()
            page.wait_for_selector("#trackerObligatoryGrid .tracker-prayer-btn")
            page.wait_for_selector("#trackerTasbihPresetList .tasbih-preset-btn")

            tracker_audit = page.evaluate(AUDIT_BUTTONS_JS, "body")
            self.assertEqual(
                tracker_audit["violations"],
                [],
                f"SC 2.5.3 violations on Tracker tab: {tracker_audit['violations']}",
            )
            prayer_entries = [
                e for e in tracker_audit["audited"] if "tracker-prayer-btn" in e["className"]
            ]
            self.assertEqual(len(prayer_entries), 5, f"Expected 5 .tracker-prayer-btn buttons, got {len(prayer_entries)}")
            for entry in prayer_entries:
                self.assertTrue(
                    entry["startsWithVisible"],
                    f"Expected .tracker-prayer-btn aria-label to start with visible text: {entry}",
                )

            preset_entries = [
                e for e in tracker_audit["audited"] if "tasbih-preset-btn" in e["className"]
            ]
            self.assertEqual(len(preset_entries), 4, f"Expected 4 .tasbih-preset-btn buttons, got {len(preset_entries)}")
            for entry in preset_entries:
                self.assertTrue(
                    entry["startsWithVisible"],
                    f"Expected .tasbih-preset-btn aria-label to start with visible text: {entry}",
                )

            # Toggle first obligatory prayer and verify aria-pressed + updated aria-label still satisfy SC 2.5.3
            first_prayer = page.locator("#trackerObligatoryGrid .tracker-prayer-btn").first
            self.assertEqual(first_prayer.get_attribute("aria-pressed"), "false")
            first_prayer.click()
            self.assertEqual(first_prayer.get_attribute("aria-pressed"), "true")
            toggled_label = first_prayer.get_attribute("aria-label") or ""
            self.assertIn("إلغاء الإكمال", toggled_label)
            toggled_audit = page.evaluate(AUDIT_BUTTONS_JS, "#trackerObligatoryGrid")
            self.assertEqual(toggled_audit["violations"], [])
            self.assertTrue(toggled_audit["audited"][0]["startsWithVisible"])
            first_prayer.click()
            self.assertEqual(first_prayer.get_attribute("aria-pressed"), "false")

            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "tracker_mobile_light.png"))

            # 3. Verify compact #tasbihFab and #tasbihModalRoot preserve SC 2.5.3 with active count badge
            page.locator("#trackerTasbihTapBtn").click()
            self.assertTrue(page.locator("#tasbihFab").is_hidden())
            self.assertTrue(page.locator("#trackerTabBadge").is_visible())
            self.assertEqual(page.locator("#trackerTabBadge").text_content(), "1")
            page.locator("#tab-btn-times").click()
            self.assertTrue(page.locator("#tasbihFab").is_visible())
            self.assertTrue(page.locator("#tasbihFabBadge").is_visible())
            self.assertEqual(page.locator("#tasbihFabBadge").text_content(), "1")
            times_with_badge_audit = page.evaluate(AUDIT_BUTTONS_JS, "body")
            self.assertEqual(
                times_with_badge_audit["violations"],
                [],
                f"SC 2.5.3 violations with active tasbih badge: {times_with_badge_audit['violations']}",
            )
            page.locator("#tasbihFab").click()
            page.wait_for_selector("#tasbihModalRoot:not([hidden])")
            tasbih_modal_audit = page.evaluate(AUDIT_BUTTONS_JS, "#tasbihModalRoot")
            self.assertEqual(
                tasbih_modal_audit["violations"],
                [],
                f"SC 2.5.3 violations inside #tasbihModalRoot: {tasbih_modal_audit['violations']}",
            )
            page.locator("#tasbihDlgCloseBtn").click()

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            context.close()

    def test_injected_mismatched_aria_label_fails_sc_2_5_3_audit(self):
        context, page, page_errors = self._open_page(390, 844, "light")
        try:
            page.evaluate(
                """() => {
                    const btn = document.querySelector('#worshipSections .w-drawer-toggle');
                    btn.setAttribute('aria-label', 'تسمية مكسورة لا تحتوي النص الظاهر');
                }"""
            )
            audit = page.evaluate(AUDIT_BUTTONS_JS, "#worshipSections")
            self.assertEqual(
                len(audit["violations"]),
                1,
                f"Expected injected mismatched aria-label to trigger exactly 1 SC 2.5.3 violation, got {audit['violations']}",
            )
            self.assertIn("w-drawer-toggle", audit["violations"][0]["className"])
            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            context.close()

    def test_desktop_dark_theme_preserves_sc_2_5_3_and_layout(self):
        context, page, page_errors = self._open_page(1280, 800, "dark")
        try:
            if page.evaluate("() => document.documentElement.getAttribute('data-theme')") != "dark":
                page.locator("#themeBtn").click()
            self.assertEqual(page.evaluate("() => document.documentElement.getAttribute('data-theme')"), "dark")
            times_audit = page.evaluate(AUDIT_BUTTONS_JS, "body")
            self.assertEqual(times_audit["violations"], [])
            if self.screenshot_dir:
                os.makedirs(self.screenshot_dir, exist_ok=True)
                page.screenshot(path=os.path.join(self.screenshot_dir, "times_desktop_dark.png"))

            page.locator("#tab-btn-tracker").click()
            page.wait_for_selector("#trackerObligatoryGrid .tracker-prayer-btn")
            tracker_audit = page.evaluate(AUDIT_BUTTONS_JS, "body")
            self.assertEqual(tracker_audit["violations"], [])
            if self.screenshot_dir:
                page.screenshot(path=os.path.join(self.screenshot_dir, "tracker_desktop_dark.png"))

            self.assertEqual(page_errors, [], f"Unexpected page errors: {page_errors}")
        finally:
            context.close()


def main():
    parser = argparse.ArgumentParser(description="Run WCAG 2.2 SC 2.5.3 Label in Name E2E tests.")
    parser.add_argument("--screenshots", default=None, help="Optional directory to save verification screenshots.")
    args, remaining = parser.parse_known_args()
    LabelInNameE2ETests.screenshot_dir = args.screenshots
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(LabelInNameE2ETests)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    raise SystemExit(0 if result.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
