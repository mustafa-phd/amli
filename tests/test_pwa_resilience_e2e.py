import functools
import http.server
import json
import os
import socketserver
import threading
import unittest

from playwright.sync_api import sync_playwright

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SCREENSHOT_DIR = "/tmp"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class PwaResilienceE2ETests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(QuietHandler, directory=REPO_ROOT)
        cls.server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def test_startup_decoupled_on_http_500_and_retry_recovers(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        fail_catalog = {"enabled": True}

        def handle_catalog(route):
            if fail_catalog["enabled"]:
                route.fulfill(status=500, content_type="text/plain", body="Internal Server Error")
            else:
                route.continue_()

        page.route("**/api/mafatih/index", handle_catalog)
        page.route("**/data/mafatih_index.json", handle_catalog)

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        page.wait_for_selector("#worshipSections .w-card-wrap", timeout=5000)

        # Verify prayer times and calendar grid are populated immediately even while catalog returns 500
        hero_text = page.locator("#heroClockWrap").inner_text().strip()
        worship_count = page.locator("#worshipSections .w-card-wrap").count()
        cal_cells = page.locator("#calGrid .cal-cell:not(.empty)").count()

        self.assertGreater(len(hero_text), 5, "Expected non-empty hero clock")
        self.assertGreater(worship_count, 0, "Expected non-empty worship cards")
        self.assertGreaterEqual(cal_cells, 28, "Expected #calGrid to render calendar cells immediately on startup")
        self.assertEqual(page_errors, [], f"Expected zero unhandled promise rejections, got: {page_errors}")

        # Switch to calendar tab and verify Arabic error card + retry button
        page.click("#tab-btn-calendar")
        page.wait_for_selector("#dayOccList .data-status-card.is-error", timeout=5000)
        cal_err_text = page.locator("#dayOccList .data-status-card.is-error").inner_text()
        self.assertIn("تعذر تحميل بيانات مفاتيح الجنان", cal_err_text)
        self.assertTrue(page.locator("#dayOccList button:has-text('إعادة المحاولة')").is_visible())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "pwa-error-recovery.png"), full_page=True)

        # Switch to other deeds tab and verify Arabic error card + retry button, then recover via retry
        page.click("#tab-btn-other")
        page.wait_for_selector("#otherGrid .data-status-card.is-error", timeout=5000)
        fail_catalog["enabled"] = False
        page.click("#otherGrid button:has-text('إعادة المحاولة')")
        page.wait_for_selector("#otherGrid .lib-card-wrap", timeout=8000)
        self.assertGreater(page.locator("#otherGrid .lib-card-wrap").count(), 0)
        self.assertEqual(page_errors, [], f"Expected zero page errors after retry, got: {page_errors}")

        context.close()

    def test_startup_decoupled_on_network_abort(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.route("**/api/mafatih/index", lambda r: r.abort("failed"))
        page.route("**/data/mafatih_index.json", lambda r: r.abort("failed"))

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        page.wait_for_selector("#worshipSections .w-card-wrap", timeout=5000)
        self.assertGreaterEqual(page.locator("#calGrid .cal-cell:not(.empty)").count(), 28)
        self.assertEqual(page_errors, [], f"Expected zero unhandled promise rejections on abort, got: {page_errors}")
        context.close()

    def test_default_sw_registration_manifest_icons_and_offline_reload(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()
        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")

        # Wait for sw.js to become active without granting notifications
        sw_info = page.evaluate("""async () => {
            await navigator.serviceWorker.ready;
            const regs = await navigator.serviceWorker.getRegistrations();
            const cacheNames = await caches.keys();
            const manifestRes = await fetch('./manifest.json');
            const manifest = await manifestRes.json();
            const iconStatuses = [];
            for (const ic of manifest.icons || []) {
                const r = await fetch(ic.src);
                iconStatuses.push({ src: ic.src, ok: r.ok, ct: r.headers.get('content-type') });
            }
            return {
                regCount: regs.length,
                activeScripts: regs.map(r => r.active && r.active.scriptURL).filter(Boolean),
                cacheNames,
                iconStatuses
            };
        }""")

        self.assertGreaterEqual(sw_info["regCount"], 1, "Expected active SW registration on default load")
        self.assertTrue(any("sw.js" in s for s in sw_info["activeScripts"]), f"Expected sw.js active, got {sw_info}")
        self.assertTrue(any(c.startswith("mafatih-m3-v24") for c in sw_info["cacheNames"]), f"Expected v24 cache, got {sw_info['cacheNames']}")
        self.assertGreaterEqual(len(sw_info["iconStatuses"]), 3)
        for st in sw_info["iconStatuses"]:
            self.assertTrue(st["ok"], f"Icon failed to load: {st}")
            self.assertIn("image/png", st["ct"] or "")

        # Now go offline and reload: index.html and data/mafatih_index.json must be served from SW cache
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        page.wait_for_selector("#worshipSections .w-card-wrap", timeout=5000)
        page.click("#tab-btn-other")
        page.wait_for_selector("#otherGrid .lib-card-wrap", timeout=8000)
        self.assertGreater(page.locator("#otherGrid .lib-card-wrap").count(), 0, "Expected deeds to load offline from SW cache")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.click("#tab-btn-times")
            page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "pwa-offline-loaded.png"), full_page=False)

        context.close()

    def test_denied_notification_toast_and_catchup_deduplication(self):
        # Part A: Denied notification click displays Arabic guidance toast
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()
        page.add_init_script("""
            window.Notification = function() {};
            window.Notification.permission = 'denied';
            window.Notification.requestPermission = async () => 'denied';
        """)
        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#notifBtn", timeout=5000)
        page.click("#notifBtn")
        page.wait_for_selector("#snack:not([hidden])", timeout=3000)
        snack_text = page.locator("#snackMsg").inner_text()
        self.assertIn("محظورة", snack_text)
        self.assertIn("إعدادات الموقع", snack_text)

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "pwa-denied-notif.png"), full_page=False)
        context.close()

        # Part B: 5-minute catch-up window fires once and persists across reload without duplicates
        context2 = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page2 = context2.new_page()
        page2.add_init_script("""
            window.__firedAlerts = [];
            window.Notification = function(title, opts) {
                window.__firedAlerts.push({ via: 'Notification', title, opts });
            };
            window.Notification.permission = 'granted';
            window.Notification.requestPermission = async () => 'granted';
            if (navigator.serviceWorker) {
                navigator.serviceWorker.getRegistration = async () => ({
                    active: {},
                    showNotification: async (title, opts) => {
                        window.__firedAlerts.push({ via: 'SW', title, opts });
                    }
                });
            }
        """)
        page2.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page2.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)

        first_run = page2.evaluate("""async () => {
            const now = new Date();
            const threeMinAgo = new Date(now.getTime() - 3 * 60 * 1000);
            checkStationNotifications(now, [{ id: 'test_dhuhr', name: 'الظهر', time: threeMinAgo }]);
            await new Promise(r => setTimeout(r, 30));
            return {
                fired: window.__firedAlerts,
                stored: JSON.parse(localStorage.getItem('mafatih_fired_alerts_v1') || '{}')
            };
        }""")
        self.assertEqual(len(first_run["fired"]), 1, f"Expected 1 catch-up alert, got {first_run}")
        self.assertEqual(first_run["fired"][0]["via"], "SW")
        self.assertTrue(any(k.endswith("-test_dhuhr") for k in first_run["stored"].keys()))

        # Reload and run checkStationNotifications again: must NOT fire duplicate
        page2.reload(wait_until="domcontentloaded")
        page2.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        second_run = page2.evaluate("""async () => {
            const now = new Date();
            const threeMinAgo = new Date(now.getTime() - 3 * 60 * 1000);
            checkStationNotifications(now, [{ id: 'test_dhuhr', name: 'الظهر', time: threeMinAgo }]);
            await new Promise(r => setTimeout(r, 30));
            return window.__firedAlerts;
        }""")
        self.assertEqual(len(second_run), 0, f"Expected zero duplicate alerts after reload, got {second_run}")
        context2.close()


if __name__ == "__main__":
    unittest.main()
