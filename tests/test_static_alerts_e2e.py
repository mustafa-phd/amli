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
            window.__permRequests = 0;
            window.__audioOscCount = 0;
            window.Notification = function(title, opts) {
                window.__notifCalls.push({ via: 'window', title, opts });
            };
            Object.defineProperty(window.Notification, 'permission', {
                get: () => window.__permState
            });
            window.Notification.requestPermission = async () => {
                window.__permRequests++;
                window.__permState = 'granted';
                return 'granted';
            };
            window.AudioContext = class FakeAudioContext {
                constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
                async resume() { this.state = 'running'; }
                createOscillator() {
                    window.__audioOscCount++;
                    return { type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} };
                }
                createGain() {
                    return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
                }
            };
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        page.wait_for_selector("#notifBtn", timeout=5000)

        # Ensure no legacy subscribe/unsubscribe buttons exist in DOM
        self.assertEqual(page.locator("#notifSubscribeBtn").count(), 0)
        self.assertEqual(page.locator("#notifUnsubscribeBtn").count(), 0)

        # Clicking #notifBtn in 'default' state opens #notifPopover WITHOUT calling requestPermission()
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        self.assertEqual(page.evaluate("() => window.__permRequests"), 0)
        self.assertTrue(page.locator("#notifEnableBtn").is_visible())

        popover_text = page.locator("#notifPopover").inner_text()
        self.assertIn("إشعارات الأوقات", popover_text)
        self.assertIn("النغمة المخصصة تعمل أثناء بقاء تبويب التطبيق مفتوحاً فقط", popover_text)
        self.assertNotIn("الخادم", popover_text)

        # Configure per-prayer toggles (enable Imsak & Midnight, mute Shuruq), select tonal chime, and preview
        page.check("#alertToggleImsak")
        page.check("#alertToggleMidnight")
        page.uncheck("#alertToggleShuruq")
        page.select_option("#alertSoundSelect", "tonal")
        page.click("#alertSoundPreviewBtn")
        self.assertGreaterEqual(page.evaluate("() => window.__audioOscCount"), 5)

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "notif-popover-default-preview.png"), full_page=False)

        # Click explicit enable CTA inside #notifPopover -> triggers requestPermission() and updates badge
        page.click("#notifEnableBtn")
        page.wait_for_function("() => document.getElementById('notifStateBadge').textContent.trim() === 'مفعّلة'", timeout=5000)
        self.assertEqual(page.evaluate("() => window.__permRequests"), 1)
        self.assertTrue(page.locator("#notifEnableBtn").is_hidden())

        # Verify persisted alert prefs in dedicated localStorage key and matching SW schedule payload
        synced = page.evaluate("""() => {
            const raw = JSON.parse(localStorage.getItem('mafatih_alert_prefs_v1') || '{}');
            const now = new Date();
            const core = worshipCache.coreStations || state.stations.filter(s => s.isCore);
            const payload = buildSwSchedulePayload(now, core);
            return { raw, ids: payload.stations.map(s => s.id) };
        }""")
        self.assertEqual(synced["raw"]["imsak"], True)
        self.assertEqual(synced["raw"]["midnight"], True)
        self.assertEqual(synced["raw"]["shuruq"], False)
        self.assertEqual(synced["raw"]["extraStations"], False)
        self.assertEqual(synced["raw"]["soundMode"], "tonal")
        self.assertIn("imsak", synced["ids"])
        self.assertIn("midnight", synced["ids"])
        self.assertNotIn("shuruq", synced["ids"])
        self.assertNotIn("nafila_fajr", synced["ids"])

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
        self.assertEqual(check["subhOffsetMin"], 0)
        self.assertEqual(check["shuruqOffsetMin"], 15)
        self.assertEqual(check["ishaName"], "صلاة العشاء (منفصلة)")
        self.assertRegex(check["subhFmt"], r"[0-9]")
        self.assertNotRegex(check["subhFmt"], r"[٠-٩]")

        # Assert zero /api/push/ requests, zero external requests, zero failed requests, zero page errors
        push_reqs = [u for u in requests_seen if "/api/push" in u]
        external_reqs = [u for u in requests_seen if not u.startswith(self.base_url) and not u.startswith("data:")]
        self.assertEqual(push_reqs, [], f"Expected zero /api/push requests, got {push_reqs}")
        self.assertEqual(external_reqs, [], f"Expected zero external network requests, got {external_reqs}")
        self.assertEqual(failed_requests, [], f"Expected zero failed requests, got {failed_requests}")
        self.assertEqual(page_errors, [], f"Expected zero page errors, got {page_errors}")

        context.close()

    def test_city_timezone_schedule_and_default_location_warning_under_new_york_tz(self):
        context = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar",
            timezone_id="America/New_York",
        )
        page = context.new_page()

        requests_seen = []
        failed_requests = []
        page_errors = []

        page.on("request", lambda req: requests_seen.append(req.url))
        page.on("requestfailed", lambda req: failed_requests.append(req.url))
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.add_init_script("""
            window.__permState = 'default';
            window.Notification = function() {};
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

        # Grant notifications while still on unconfirmed default location (Al-Amarah / Asia/Baghdad)
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        page.click("#notifEnableBtn")
        page.wait_for_function("() => document.getElementById('notifStateBadge').textContent.trim() === 'مفعّلة'", timeout=5000)

        toast_text = page.locator("#snackMsg").inner_text()
        self.assertIn("الموقع الافتراضي", toast_text)

        # Verify SW schedule payload uses selected city timezone (Asia/Baghdad), not browser America/New_York
        default_payload = page.evaluate("""() => {
            const now = new Date();
            const core = worshipCache.coreStations || state.stations.filter(s => s.isCore);
            const payload = buildSwSchedulePayload(now, core);
            const subhStation = core.find(s => s.id === 'subh');
            const subhItem = payload.stations.find(s => s.id === 'subh');
            return {
                tz: payload.timezone,
                subhFormatted: subhItem ? subhItem.formattedTime : '',
                expectedBaghdad: subhStation ? fmtTime(subhStation.time, 'Asia/Baghdad') : '',
                browserNewYork: subhStation ? fmtTime(subhStation.time, 'America/New_York') : '',
            };
        }""")
        self.assertEqual(default_payload["tz"], "Asia/Baghdad")
        self.assertEqual(default_payload["subhFormatted"], default_payload["expectedBaghdad"])
        self.assertNotEqual(default_payload["subhFormatted"], default_payload["browserNewYork"])

        # Popover stays open after enabling; confirm inline default-location warning + city picker button are visible
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        page.wait_for_selector("#notifDefaultLocWarn:not([hidden])", timeout=5000)
        self.assertTrue(page.locator("#notifPickCityBtn").is_visible())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "notif-popover-default-loc-warn.png"), full_page=False)

        # Click the inline city picker button to open the location modal and choose Mecca (Asia/Riyadh)
        page.evaluate("() => { state.onlineGeocodingEnabled = false; }")
        page.click("#notifPickCityBtn")
        page.wait_for_selector("#locSearchInput", timeout=5000)
        page.wait_for_function("() => state.citiesLoaded === true", timeout=5000)
        page.fill("#locSearchInput", "مكة")
        mecca_btn = page.locator("#locCityList button:has-text('مكة المكرمة')").first
        mecca_btn.wait_for(state="visible", timeout=5000)
        mecca_btn.click()
        page.wait_for_function("() => state.location && state.location.tz === 'Asia/Riyadh' && state.location.source === 'catalog'", timeout=5000)

        # Warning inside #notifPopover must be hidden automatically after confirming a city
        self.assertTrue(page.locator("#notifDefaultLocWarn").is_hidden())
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        self.assertTrue(page.locator("#notifDefaultLocWarn").is_hidden())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "notif-popover-city-confirmed.png"), full_page=False)

        # Verify SW schedule payload now uses Asia/Riyadh
        mecca_payload = page.evaluate("""() => {
            const now = new Date();
            const core = worshipCache.coreStations || state.stations.filter(s => s.isCore);
            const payload = buildSwSchedulePayload(now, core);
            const subhStation = core.find(s => s.id === 'subh');
            const subhItem = payload.stations.find(s => s.id === 'subh');
            return {
                tz: payload.timezone,
                subhFormatted: subhItem ? subhItem.formattedTime : '',
                expectedRiyadh: subhStation ? fmtTime(subhStation.time, 'Asia/Riyadh') : '',
            };
        }""")
        self.assertEqual(mecca_payload["tz"], "Asia/Riyadh")
        self.assertEqual(mecca_payload["subhFormatted"], mecca_payload["expectedRiyadh"])

        push_reqs = [u for u in requests_seen if "/api/push" in u]
        external_reqs = [u for u in requests_seen if not u.startswith(self.base_url) and not u.startswith("data:")]
        self.assertEqual(push_reqs, [], f"Expected zero /api/push requests, got {push_reqs}")
        self.assertEqual(external_reqs, [], f"Expected zero external network requests, got {external_reqs}")
        self.assertEqual(failed_requests, [], f"Expected zero failed requests, got {failed_requests}")
        self.assertEqual(page_errors, [], f"Expected zero page errors, got {page_errors}")

        context.close()

    def test_cached_adhan_clips_pre_offset_stop_banner_and_playadhan_query(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()

        requests_seen = []
        failed_requests = []
        page_errors = []

        page.on("request", lambda req: requests_seen.append(req.url))
        page.on("requestfailed", lambda req: failed_requests.append(req.url))
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        page.add_init_script("""
            window.__permState = 'granted';
            window.Notification = function() {};
            Object.defineProperty(window.Notification, 'permission', {
                get: () => window.__permState
            });
            window.Notification.requestPermission = async () => 'granted';
            window.__adhanAudioPlayed = 0;
            window.__adhanAudioPaused = 0;
            const NativeAudio = window.Audio;
            window.Audio = class MockPlayableAudio {
                constructor(src) {
                    this.src = src;
                    this.currentTime = 0;
                }
                play() {
                    window.__adhanAudioPlayed++;
                    return Promise.resolve();
                }
                pause() {
                    window.__adhanAudioPaused++;
                }
            };
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#notifBtn", timeout=5000)

        # Open #notifPopover, choose 10-minute pre-prayer offset and Adhan Najaf voice
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        page.select_option("#alertPreOffsetSelect", "10")
        page.select_option("#alertSoundSelect", "adhan_najaf")

        # Wait for mafatih-audio-v1 to cache adhan-najaf.mp3
        page.wait_for_function("""async () => {
            const c = await caches.open('mafatih-audio-v1');
            const keys = await c.keys();
            return keys.some(r => r.url.includes('adhan-najaf.mp3'));
        }""", timeout=5000)

        # Click preview -> starts <audio> playback and displays dismissible #adhanBanner with working Stop button
        page.click("#alertSoundPreviewBtn")
        page.wait_for_selector("#adhanBanner:not([hidden])", timeout=5000)
        self.assertGreaterEqual(page.evaluate("() => window.__adhanAudioPlayed"), 1)
        self.assertTrue(page.locator("#adhanStopBtn").is_visible())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "adhan-banner-and-popover.png"), full_page=False)

        # Click Stop -> pauses audio and hides banner
        page.click("#adhanStopBtn")
        page.wait_for_selector("#adhanBanner[hidden]", state="attached", timeout=5000)
        self.assertGreaterEqual(page.evaluate("() => window.__adhanAudioPaused"), 1)

        # Switch to adhan_hijaz -> prunes unused adhan-najaf.mp3 from mafatih-audio-v1
        page.click("#notifBtn")
        page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
        page.select_option("#alertSoundSelect", "adhan_hijaz")
        page.wait_for_function("""async () => {
            const c = await caches.open('mafatih-audio-v1');
            const keys = await c.keys();
            return keys.length === 1 && keys[0].url.includes('adhan-hijaz.mp3');
        }""", timeout=5000)

        # Verify persisted preAlertMinutes=10 and soundMode=adhan_hijaz in localStorage and SW schedule payload
        synced = page.evaluate("""() => {
            const raw = JSON.parse(localStorage.getItem('mafatih_alert_prefs_v1') || '{}');
            const now = new Date();
            const core = worshipCache.coreStations || state.stations.filter(s => s.isCore);
            const payload = buildSwSchedulePayload(now, core);
            return {
                preAlertMinutes: raw.preAlertMinutes,
                soundMode: raw.soundMode,
                payloadPreMins: payload.preAlertMinutes,
                hasSubhPre: payload.stations.some(s => s.id === 'subh-pre-10' && s.isPreAlert === true),
            };
        }""")
        self.assertEqual(synced["preAlertMinutes"], 10)
        self.assertEqual(synced["soundMode"], "adhan_hijaz")
        self.assertEqual(synced["payloadPreMins"], 10)
        self.assertTrue(synced["hasSubhPre"])

        # Navigate with ?playAdhan=subh (simulating notificationclick openWindow) -> strips query & plays cached clip
        page.goto(f"{self.base_url}/index.html?playAdhan=subh", wait_until="domcontentloaded")
        page.wait_for_selector("#adhanBanner:not([hidden])", timeout=5000)
        self.assertNotIn("playAdhan", page.url)
        self.assertIn("صلاة الصبح", page.locator("#adhanBannerText").inner_text())

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "adhan-play-query-banner.png"), full_page=False)

        push_reqs = [u for u in requests_seen if "/api/push" in u]
        external_reqs = [u for u in requests_seen if not u.startswith(self.base_url) and not u.startswith("data:") and not u.startswith("blob:")]
        self.assertEqual(push_reqs, [], f"Expected zero /api/push requests, got {push_reqs}")
        self.assertEqual(external_reqs, [], f"Expected zero external network requests, got {external_reqs}")
        self.assertEqual(failed_requests, [], f"Expected zero failed requests, got {failed_requests}")
        self.assertEqual(page_errors, [], f"Expected zero page errors, got {page_errors}")

        context.close()

    def test_mobile_notif_popover_bounds_no_duplicate_toast_icon_variants_and_modal_dismiss(self):
        for width, height, tag in [(390, 844, "390x844"), (320, 568, "320x568")]:
            context = self.browser.new_context(
                viewport={"width": width, "height": height},
                locale="ar",
            )
            page = context.new_page()
            page_errors = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.add_init_script("""
                window.__permState = 'denied';
                window.Notification = function() {};
                Object.defineProperty(window.Notification, 'permission', {
                    get: () => window.__permState
                });
                window.Notification.requestPermission = async () => window.__permState;
            """)

            page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
            page.wait_for_selector("#notifBtn", timeout=5000)

            # Open #notifPopover in denied state: must NOT fire #snack
            page.click("#notifBtn")
            page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
            self.assertTrue(
                page.locator("#snack").is_hidden(),
                f"[{tag}] Clicking #notifBtn in denied state must not show #snack",
            )

            # Verify #notifPopover stays within [0, window.innerWidth] with unclipped RTL recovery steps
            bounds = page.evaluate("""() => {
                const pop = document.getElementById('notifPopover');
                const bar = document.getElementById('appBar');
                const steps = document.getElementById('notifRecoverySteps');
                const r = pop.getBoundingClientRect();
                const br = bar.getBoundingClientRect();
                return {
                    left: r.left,
                    right: r.right,
                    top: r.top,
                    barBottom: br.bottom,
                    innerWidth: window.innerWidth,
                    docScrollWidth: document.documentElement.scrollWidth,
                    docClientWidth: document.documentElement.clientWidth,
                    stepsVisible: !steps.hidden && steps.children.length > 0,
                    stepsClipped: steps.scrollWidth > steps.clientWidth + 1,
                };
            }""")
            self.assertGreaterEqual(bounds["left"], 0, f"[{tag}] Popover clipped on left: {bounds}")
            self.assertLessEqual(bounds["right"], bounds["innerWidth"], f"[{tag}] Popover clipped on right: {bounds}")
            self.assertGreaterEqual(bounds["top"], bounds["barBottom"], f"[{tag}] Popover overlapped appBar: {bounds}")
            self.assertLessEqual(bounds["docScrollWidth"], bounds["docClientWidth"], f"[{tag}] Horizontal overflow: {bounds}")
            self.assertTrue(bounds["stepsVisible"], f"[{tag}] Recovery steps should be visible in denied state")
            self.assertFalse(bounds["stepsClipped"], f"[{tag}] Recovery steps clipped horizontally: {bounds}")

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.wait_for_timeout(220)
                page.screenshot(path=os.path.join(SCREENSHOT_DIR, f"notif-popover-denied-{tag}.png"), full_page=False)

            # Close #notifPopover via second click: must still NOT fire #snack
            page.click("#notifBtn")
            page.wait_for_selector("#notifPopover[hidden]", state="attached", timeout=5000)
            self.assertTrue(
                page.locator("#snack").is_hidden(),
                f"[{tag}] Closing #notifPopover in denied state must not show #snack",
            )

            # Verify unsupported state also toggles popover without firing #snack
            page.evaluate("() => { delete window.Notification; }")
            page.click("#notifBtn")
            page.wait_for_selector("#notifPopover:not([hidden])", timeout=5000)
            self.assertTrue(
                page.locator("#snack").is_hidden(),
                f"[{tag}] Clicking #notifBtn when Notification is unsupported must not show #snack",
            )
            page.click("#notifBtn")
            page.wait_for_selector("#notifPopover[hidden]", state="attached", timeout=5000)
            self.assertTrue(
                page.locator("#snack").is_hidden(),
                f"[{tag}] Closing #notifPopover when Notification is unsupported must not show #snack",
            )

            # Verify error/warn/info/success toast icon switching
            icons = page.evaluate("""() => {
                const href = () => document.querySelector('#snackIcon use').getAttribute('href');
                toast('خطأ تجريبي', 'error');
                const errIcon = href();
                toast('تحذير تجريبي', 'warn');
                const warnIcon = href();
                toast('معلومة تجريبية', 'info');
                const infoIcon = href();
                toast('تم بنجاح');
                const okIcon = href();
                return { errIcon, warnIcon, infoIcon, okIcon };
            }""")
            self.assertEqual(icons["errIcon"], "#ic-error")
            self.assertEqual(icons["warnIcon"], "#ic-error")
            self.assertEqual(icons["infoIcon"], "#ic-info")
            self.assertEqual(icons["okIcon"], "#ic-check_circle")

            # Verify opening #gpsBtn modal dismisses an active #snack
            page.evaluate("() => { toast('تنبيه نشط قبل فتح النافذة', 'error'); }")
            page.wait_for_selector("#snack:not([hidden])", timeout=5000)
            if os.environ.get("SAVE_SCREENSHOTS") == "1" and tag == "390x844":
                page.screenshot(path=os.path.join(SCREENSHOT_DIR, "snack-error-icon-390x844.png"), full_page=False)
            page.click("#gpsBtn")
            page.wait_for_selector("#modalRoot:not([hidden])", timeout=5000)
            self.assertTrue(
                page.locator("#snack").is_hidden(),
                f"[{tag}] Opening #gpsBtn modal must dismiss active #snack",
            )

            # Verify in-modal toast still works while modal is already open
            page.evaluate("() => { toast('تم النسخ داخل النافذة'); }")
            page.wait_for_selector("#snack:not([hidden])", timeout=5000)
            self.assertEqual(
                page.evaluate("() => document.querySelector('#snackIcon use').getAttribute('href')"),
                "#ic-check_circle",
            )

            self.assertEqual(page_errors, [], f"[{tag}] Expected zero page errors, got {page_errors}")
            context.close()


if __name__ == "__main__":
    unittest.main()
