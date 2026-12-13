import functools
import http.server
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


class StaticAlertsE2ETests(unittest.TestCase):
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

    def test_notif_btn_permission_popover_and_zero_push_network_calls(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()

        requests_seen = []
        failed_requests = []
        page_errors = []

        page.on("request", lambda req: requests_seen.append(req.url))
        page.on("requestfailed", lambda req: failed_requests.append(req.url))
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.add_init_script("""
            window.__notifCalls = [];
            window.__swMessages = [];
            window.__permState = 'default';
            window.Notification = function(title, opts) {
                window.__notifCalls.push({ via: 'window', title, opts });
            };
            Object.defineProperty(window.Notification, 'permission', {
                get: () => window.__permState
            });
            window.Notification.requestPermission = async () => {
                window.__permState = 'granted';
                return 'granted';
            };
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        page.wait_for_selector("#notifBtn", timeout=5000)

        # Ensure no legacy subscribe/unsubscribe buttons exist in DOM
        self.assertEqual(page.locator("#notifSubscribeBtn").count(), 0)
        self.assertEqual(page.locator("#notifUnsubscribeBtn").count(), 0)

        # First click in 'default' state requests permission and enables local alerts
        page.click("#notifBtn")
        page.wait_for_function("() => document.getElementById('notifStateBadge').textContent.trim() === 'مفعّلة'", timeout=5000)

        # Second click opens #notifPopover showing clear on-device Arabic status
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        popover_text = page.locator("#notifPopover").inner_text()
        self.assertIn("إشعارات الأوقات", popover_text)
        self.assertIn("مفعّلة", popover_text)
        self.assertIn("أثناء بقاء التطبيق مفتوحاً", popover_text)
        self.assertNotIn("الخادم", popover_text)

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "static-alerts-popover.png"), full_page=False)

        # Verify in-browser calculation uses adhan.Rounding.None and checkStationNotifications matches buildWorshipStations
        check = page.evaluate("""() => {
            const coords = new adhan.Coordinates(33.3152, 44.3661);
            const params = buildAdhanParameters(coords, null);
            const probe = new Date(2026, 4, 15, 12, 0, 0);
            state.coords = { lat: 33.3152, lng: 44.3661 };
            state.location = { tz: 'Asia/Baghdad' };
            state.showShuruq = true;
            state.showIshaOpt = true;
            invalidateWorshipCache();
            const stations = buildWorshipStations(probe);
            const pt = worshipCache.baseTimes.pt;
            const byId = Object.fromEntries(stations.map(s => [s.id, s]));
            return {
                rounding: params.rounding,
                expectedRounding: adhan.Rounding.None,
                subhOffsetMin: (byId.subh.time.getTime() - pt.fajr.getTime()) / 60000,
                shuruqOffsetMin: (byId.shuruq.time.getTime() - pt.sunrise.getTime()) / 60000,
                ishaName: byId.isha.name,
                subhFmt: fmtTime(byId.subh.time, 'Asia/Baghdad'),
            };
        }""")

        self.assertEqual(check["rounding"], check["expectedRounding"])
        self.assertEqual(check["subhOffsetMin"], 8)
        self.assertEqual(check["shuruqOffsetMin"], 15)
        self.assertEqual(check["ishaName"], "صلاة العشاء (منفصلة)")
        self.assertRegex(check["subhFmt"], r"[٠-٩]")
        self.assertNotRegex(check["subhFmt"], r"[0-9]")

        # Assert zero /api/push/ requests, zero external requests, zero failed requests, zero page errors
        push_reqs = [u for u in requests_seen if "/api/push" in u]
        external_reqs = [u for u in requests_seen if not u.startswith(self.base_url) and not u.startswith("data:")]
        self.assertEqual(push_reqs, [], f"Expected zero /api/push requests, got {push_reqs}")
        self.assertEqual(external_reqs, [], f"Expected zero external network requests, got {external_reqs}")
        self.assertEqual(failed_requests, [], f"Expected zero failed requests, got {failed_requests}")
        self.assertEqual(page_errors, [], f"Expected zero page errors, got {page_errors}")

        context.close()


if __name__ == "__main__":
    unittest.main()
