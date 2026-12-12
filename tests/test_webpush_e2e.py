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

# Valid 65-byte uncompressed P-256 public key (base64url) for client pushManager.subscribe test
TEST_VAPID_PUBLIC_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


class ThreadedHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class WebPushE2ETests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        handler = functools.partial(QuietHandler, directory=REPO_ROOT)
        cls.server = ThreadedHTTPServer(("127.0.0.1", 0), handler)
        cls.port = cls.server.server_address[1]
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(headless=True, args=["--no-sandbox"])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def test_subscribe_sync_preferences_and_unsubscribe_flow(self):
        context = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar",
            service_workers="block",
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        subscribe_payloads = []
        unsubscribe_payloads = []

        def handle_vapid(route):
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"publicKey": TEST_VAPID_PUBLIC_KEY}),
            )

        def handle_subscribe(route):
            body = json.loads(route.request.post_data or "{}")
            subscribe_payloads.append(body)
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"ok": True}),
            )

        def handle_unsubscribe(route):
            body = json.loads(route.request.post_data or "{}")
            unsubscribe_payloads.append(body)
            route.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({"ok": True, "removed": True}),
            )

        page.route("**/api/push/vapid-public-key", handle_vapid)
        page.route("**/api/push/subscribe", handle_subscribe)
        page.route("**/api/push/unsubscribe", handle_unsubscribe)

        # Mock Notification + PushManager + SW registration cleanly in headless browser
        page.add_init_script("""
            window.__mockSub = null;
            window.PushManager = function() {};
            window.Notification = function() {};
            window.Notification.permission = 'default';
            window.Notification.requestPermission = async () => {
                window.Notification.permission = 'granted';
                return 'granted';
            };
            const mockReg = {
                active: {},
                pushManager: {
                    getSubscription: async () => window.__mockSub,
                    subscribe: async (opts) => {
                        window.__lastSubscribeOpts = {
                            userVisibleOnly: opts.userVisibleOnly,
                            keyLen: opts.applicationServerKey ? opts.applicationServerKey.length : 0
                        };
                        window.__mockSub = {
                            endpoint: 'https://push.example.com/sub/e2e-1',
                            toJSON: () => ({
                                endpoint: 'https://push.example.com/sub/e2e-1',
                                keys: {
                                    p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
                                    auth: 'AAAAAAAAAAAAAAAAAAAAAA'
                                }
                            }),
                            unsubscribe: async () => {
                                window.__mockSub = null;
                                return true;
                            }
                        };
                        return window.__mockSub;
                    }
                },
                showNotification: async () => {}
            };
            Object.defineProperty(navigator, 'serviceWorker', {
                configurable: true,
                value: {
                    register: async () => mockReg,
                    getRegistration: async () => mockReg,
                    ready: Promise.resolve(mockReg)
                }
            });
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#notifBtn", timeout=5000)

        # 1. Click #notifBtn -> grants permission & subscribes to Web Push
        page.click("#notifBtn")
        page.wait_for_function("() => window.__mockSub !== null", timeout=5000)
        page.wait_for_timeout(150)

        self.assertEqual(len(subscribe_payloads), 1, f"Expected initial subscribe POST, got {subscribe_payloads}")
        self.assertEqual(subscribe_payloads[0]["subscription"]["endpoint"], "https://push.example.com/sub/e2e-1")
        self.assertIn("lat", subscribe_payloads[0]["coords"])
        self.assertIn("lng", subscribe_payloads[0]["coords"])

        # Open popover to verify subscribed badge and unsubscribe button
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=3000)
        badge_text = page.locator("#notifStateBadge").inner_text()
        self.assertIn("خلفية", badge_text)
        self.assertTrue(page.locator("#notifUnsubscribeBtn").is_visible())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "webpush-popover-subscribed.png"), full_page=False)

        # Close popover
        page.click("#notifBtn")

        # 2. Toggle Shuruq -> triggers preference sync to /api/push/subscribe
        page.click("label:has(#toggleShuruq)")
        page.wait_for_timeout(200)
        self.assertGreaterEqual(len(subscribe_payloads), 2, "Toggling #toggleShuruq must sync preferences")
        self.assertTrue(subscribe_payloads[-1]["prefs"]["showShuruq"])

        # 3. Update coordinates via applyLocationUpdate -> triggers preference sync
        page.evaluate("""() => {
            applyLocationUpdate({ lat: 31.99, lng: 44.33, cityAr: 'النجف الأشرف', countryAr: 'العراق', source: 'manual' });
        }""")
        page.wait_for_timeout(200)
        self.assertGreaterEqual(len(subscribe_payloads), 3, "Updating location must sync preferences")
        self.assertAlmostEqual(subscribe_payloads[-1]["coords"]["lat"], 31.99, places=2)
        self.assertAlmostEqual(subscribe_payloads[-1]["coords"]["lng"], 44.33, places=2)

        # 4. Open popover and click unsubscribe -> calls /api/push/unsubscribe & shows re-subscribe button
        page.click("#notifBtn")
        page.wait_for_selector("#notifUnsubscribeBtn:not([hidden])", timeout=3000)
        page.click("#notifUnsubscribeBtn")
        page.wait_for_timeout(200)

        self.assertEqual(len(unsubscribe_payloads), 1)
        self.assertEqual(unsubscribe_payloads[0]["endpoint"], "https://push.example.com/sub/e2e-1")
        self.assertTrue(page.locator("#notifSubscribeBtn").is_visible())
        self.assertFalse(page.locator("#notifUnsubscribeBtn").is_visible())
        self.assertEqual(page_errors, [], f"Expected zero page errors, got {page_errors}")

        context.close()

    def test_graceful_degradation_when_push_backend_unreachable(self):
        context = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar",
            service_workers="block",
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.route("**/api/push/**", lambda r: r.fulfill(status=503, body="Service Unavailable"))

        page.add_init_script("""
            window.PushManager = function() {};
            window.Notification = function() {};
            window.Notification.permission = 'default';
            window.Notification.requestPermission = async () => {
                window.Notification.permission = 'granted';
                return 'granted';
            };
            const mockReg = {
                active: {},
                pushManager: {
                    getSubscription: async () => null,
                    subscribe: async () => { throw new Error('Should not subscribe without VAPID key'); }
                },
                showNotification: async () => {}
            };
            Object.defineProperty(navigator, 'serviceWorker', {
                configurable: true,
                value: {
                    register: async () => mockReg,
                    getRegistration: async () => mockReg,
                    ready: Promise.resolve(mockReg)
                }
            });
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#notifBtn", timeout=5000)
        page.click("#notifBtn")
        page.wait_for_selector("#snack:not([hidden])", timeout=3000)
        snack_text = page.locator("#snackMsg").inner_text()
        self.assertIn("أثناء بقاء التطبيق مفتوحاً", snack_text)

        # Open popover and verify fallback status + retry button
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=3000)
        status_text = page.locator("#notifStatusText").inner_text()
        self.assertIn("أثناء بقاء التطبيق مفتوحاً", status_text)
        self.assertTrue(page.locator("#notifSubscribeBtn").is_visible())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "webpush-popover-degraded.png"), full_page=False)

        self.assertEqual(page_errors, [], f"Expected zero page errors on backend 503, got {page_errors}")
        context.close()


if __name__ == "__main__":
    unittest.main()
