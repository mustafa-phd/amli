#!/usr/bin/env python3
"""Headless Chromium E2E verification for Versioned Local JSON Export & Import Dialog."""

import argparse
import functools
import http.server
import json
import os
import socketserver
import tempfile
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


class BackupDialogE2ETests(unittest.TestCase):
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

    def new_page(self, width=1280, height=800):
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            locale="ar-IQ",
            accept_downloads=True,
            service_workers="block",
        )
        page = ctx.new_page()
        page.route("https://fonts.googleapis.com/**", lambda route: route.abort())
        page.route("https://fonts.gstatic.com/**", lambda route: route.abort())
        errors = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        return ctx, page, errors

    def test_header_backup_dialog_export_import_merge_replace_and_errors(self):
        ctx, page, errors = self.new_page(1280, 800)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            page.wait_for_selector("#backupBtn")

            # Seed local data including cache/legacy keys that must be excluded
            page.evaluate("""() => {
                localStorage.setItem("mafatih_theme", "light");
                localStorage.setItem("mafatih_bookmarks", JSON.stringify([5]));
                localStorage.setItem("mafatih_collections", JSON.stringify([
                    { id: "favorites", name: "المفضلة", isDefault: true, items: [5] },
                    { id: "col-local", name: "محلي", isDefault: false, items: [12] }
                ]));
                localStorage.setItem("mafatih_worship_history", JSON.stringify({
                    "1448-07-01": { stations: { subh: { done: true, steps: [] } }, dhikrTotal: 100, tasbihSessions: 1 }
                }));
                localStorage.setItem("mafatih_fired_alerts_v1", JSON.stringify({ day: "x", ids: ["fajr"] }));
                localStorage.setItem("mafatih_geocode_cache_v1", JSON.stringify({ q: [] }));
                localStorage.setItem("mafatih_completions_v1", JSON.stringify({ "1448-07-01": { "1": true } }));
            }""")

            # Open backup dialog from header
            page.click("#backupBtn")
            page.wait_for_selector("#backupDialogShell")
            self.assertEqual(page.locator("#modalRoot").get_attribute("hidden"), None)
            self.assertEqual(page.locator("#dlgTitle").text_content(), "النسخ الاحتياطي والاستعادة")
            self.assertEqual(page.locator("#backupDialogShell").get_attribute("dir"), "rtl")

            if self.screenshot_dir:
                page.screenshot(path=str(Path(self.screenshot_dir) / "backup-dialog-desktop.png"))

            # Test Export download
            with page.expect_download() as dl_info:
                page.click("#backupExportBtn")
            download = dl_info.value
            self.assertRegex(download.suggested_filename, r"^amli-backup-\d{4}-\d{2}-\d{2}\.json$")
            dl_path = download.path()
            exported = json.loads(Path(dl_path).read_text(encoding="utf-8"))
            self.assertEqual(exported["schemaVersion"], 1)
            self.assertEqual(exported["app"], "amli")
            self.assertIn("mafatih_worship_history", exported["keys"])
            self.assertNotIn("mafatih_fired_alerts_v1", exported["keys"])
            self.assertNotIn("mafatih_geocode_cache_v1", exported["keys"])
            self.assertNotIn("mafatih_completions_v1", exported["keys"])

            # Test malformed JSON shows Arabic error and leaves localStorage untouched
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as bad_f:
                bad_f.write("{broken json")
                bad_path = bad_f.name
            try:
                page.set_input_files("#backupFileInput", bad_path)
                page.wait_for_selector("#backupErrorBox:not([hidden])")
                err_txt = page.locator("#backupErrorText").text_content()
                self.assertIn("JSON", err_txt)
                self.assertEqual(page.evaluate("() => localStorage.getItem('mafatih_theme')"), "light")
            finally:
                os.unlink(bad_path)

            # Test valid backup preview + Merge mode
            backup_payload = {
                "schemaVersion": 1,
                "app": "amli",
                "exportedAt": "2026-12-13T10:00:00.000Z",
                "keys": {
                    "mafatih_theme": "dark",
                    "mafatih_location": {
                        "lat": 32.0,
                        "lng": 44.33,
                        "cityAr": "النجف",
                        "countryAr": "العراق",
                        "tz": "Asia/Baghdad",
                        "source": "catalog"
                    },
                    "mafatih_worship_history": {
                        "1448-07-02": {
                            "stations": {"dhuhr": {"done": True, "steps": []}},
                            "dhikrTotal": 34,
                            "tasbihSessions": 0
                        }
                    },
                    "mafatih_bookmarks": [5, 25],
                    "mafatih_collections": [
                        {"id": "favorites", "name": "المفضلة", "isDefault": True, "items": [5, 25]},
                        {"id": "col-imported", "name": "الأدعية", "isDefault": False, "items": [77]}
                    ],
                    "injected_bad_key": "nope"
                }
            }
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as ok_f:
                json.dump(backup_payload, ok_f, ensure_ascii=False)
                ok_path = ok_f.name
            try:
                page.set_input_files("#backupFileInput", ok_path)
                page.wait_for_selector("#backupImportSummary:not([hidden])")
                self.assertEqual(page.locator("#backupImpDaysVal").text_content(), "1")
                self.assertEqual(page.locator("#backupImpColsVal").text_content(), "2")
                self.assertEqual(page.locator("#backupImpBmVal").text_content(), "2")

                if self.screenshot_dir:
                    page.screenshot(path=str(Path(self.screenshot_dir) / "backup-import-preview.png"))

                # Confirm Merge mode (default)
                page.click("#backupConfirmImportBtn")
                page.wait_for_selector("#modalRoot[hidden]", state="attached")

                # Verify live UI rehydrated without reload
                self.assertEqual(page.evaluate("() => document.documentElement.getAttribute('data-theme')"), "dark")
                self.assertIn("النجف", page.locator("#headerBrandLocText").text_content())
                self.assertIsNone(page.evaluate("() => localStorage.getItem('injected_bad_key')"))

                merged_cols = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_collections'))")
                col_ids = [c["id"] for c in merged_cols]
                self.assertIn("col-local", col_ids)
                self.assertIn("col-imported", col_ids)

                # Now test Replace mode removes col-local
                page.click("#backupBtn")
                page.wait_for_selector("#backupDialogShell")
                page.set_input_files("#backupFileInput", ok_path)
                page.wait_for_selector("#backupImportSummary:not([hidden])")
                page.click("label[for='backupModeReplace']")
                page.click("#backupConfirmImportBtn")
                page.wait_for_selector("#modalRoot[hidden]", state="attached")

                replaced_cols = page.evaluate("() => JSON.parse(localStorage.getItem('mafatih_collections'))")
                replaced_ids = [c["id"] for c in replaced_cols]
                self.assertNotIn("col-local", replaced_ids)
                self.assertIn("col-imported", replaced_ids)
            finally:
                os.unlink(ok_path)

            self.assertEqual(errors, [], f"Unexpected page errors: {errors}")
        finally:
            ctx.close()

    def test_tracker_reset_confirm_box_export_without_dismissing_flow(self):
        ctx, page, errors = self.new_page(390, 844)
        try:
            page.goto(f"{self.base_url}/tracker.html", wait_until="domcontentloaded")
            page.wait_for_selector("#trackerResetAskBtn")

            page.click("#trackerResetAskBtn")
            page.wait_for_selector("#trackerResetConfirmBox:not([hidden])")
            page.wait_for_selector("#trackerResetExportBtn")

            if self.screenshot_dir:
                page.screenshot(path=str(Path(self.screenshot_dir) / "tracker-reset-backup-prompt.png"))

            # Clicking export downloads backup AND keeps #trackerResetConfirmBox open
            with page.expect_download() as dl_info:
                page.click("#trackerResetExportBtn")
            download = dl_info.value
            self.assertRegex(download.suggested_filename, r"^amli-backup-\d{4}-\d{2}-\d{2}\.json$")
            self.assertEqual(page.locator("#trackerResetConfirmBox").get_attribute("hidden"), None)

            # Check mobile backup dialog layout too (no horizontal overflow)
            page.click("#backupBtn")
            page.wait_for_selector("#backupDialogShell")
            overflow = page.evaluate("() => document.documentElement.scrollWidth > document.documentElement.clientWidth")
            self.assertFalse(overflow, "Mobile page should not have horizontal overflow")

            if self.screenshot_dir:
                page.screenshot(path=str(Path(self.screenshot_dir) / "backup-dialog-mobile.png"))

            self.assertEqual(errors, [], f"Unexpected page errors: {errors}")
        finally:
            ctx.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--screenshot-dir", default=None)
    args, remaining = parser.parse_known_args()
    if args.screenshot_dir:
        BackupDialogE2ETests.screenshot_dir = args.screenshot_dir
    unittest.main(argv=[__file__] + remaining)
