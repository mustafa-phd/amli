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
        self.assertTrue(any(c.startswith("mafatih-m3-v") for c in sw_info["cacheNames"]), f"Expected mafatih-m3-v* cache, got {sw_info['cacheNames']}")
        self.assertGreaterEqual(len(sw_info["iconStatuses"]), 3)
        for st in sw_info["iconStatuses"]:
            self.assertTrue(st["ok"], f"Icon failed to load: {st}")
            self.assertIn("image/png", st["ct"] or "")

        # Verify IndexedDB was populated and self-hosted fonts are loaded with zero external font requests
        idb_and_fonts = page.evaluate("""async () => {
            await document.fonts.ready;
            const loadedFamilies = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
            const idbCount = await new Promise(resolve => {
                const req = indexedDB.open('mafatih_library_db', 1);
                req.onsuccess = () => {
                    const db = req.result;
                    const tx = db.transaction('catalog', 'readonly');
                    const getReq = tx.objectStore('catalog').get('bundle_v1');
                    getReq.onsuccess = () => resolve(getReq.result && Array.isArray(getReq.result.data) ? getReq.result.data.length : 0);
                    getReq.onerror = () => resolve(0);
                };
                req.onerror = () => resolve(0);
            });
            return { loadedFamilies, idbCount };
        }""")
        self.assertGreater(idb_and_fonts["idbCount"], 500, f"Expected IndexedDB to store catalog records, got {idb_and_fonts}")
        self.assertTrue(
            any("Noto Kufi Arabic" in fam for fam in idb_and_fonts["loadedFamilies"]),
            f"Expected self-hosted Noto Kufi Arabic to load, got {idb_and_fonts['loadedFamilies']}"
        )

        # Now go offline and reload: index.html, fonts, and catalog must render from SW cache + IndexedDB
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        context.set_offline(True)
        page.reload(wait_until="domcontentloaded")
        page.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        page.wait_for_selector("#worshipSections .w-card-wrap", timeout=5000)
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded && state.data.length > 0", timeout=8000)
        data_source = page.evaluate("() => state.dataSource")
        self.assertEqual(data_source, "idb", f"Expected repeat offline reload to hydrate from IndexedDB, got {data_source}")

        page.click("#tab-btn-calendar")
        page.wait_for_selector("#calGrid .cal-cell:not(.empty)", timeout=5000)
        page.click("#tab-btn-other")
        page.wait_for_selector("#otherGrid .lib-card-wrap", timeout=8000)
        self.assertGreater(page.locator("#otherGrid .lib-card-wrap").count(), 0, "Expected deeds to load offline from IndexedDB")
        self.assertEqual(page_errors, [], f"Expected zero unhandled rejections offline, got {page_errors}")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.click("#tab-btn-times")
            page.wait_for_timeout(200)
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "pwa-offline-loaded.png"), full_page=False)

        context.close()

    def test_zero_external_google_fonts_requests_and_idb_resilience_on_repeat_visit(self):
        context = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar",
            service_workers="block"
        )
        page = context.new_page()
        external_font_requests = []
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        def block_google_fonts(route):
            external_font_requests.append(route.request.url)
            route.abort("blockedbyclient")

        page.route("https://fonts.googleapis.com/**", block_google_fonts)
        page.route("https://fonts.gstatic.com/**", block_google_fonts)

        page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
        page.wait_for_selector("#heroClockWrap .hero-clock", timeout=5000)
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded && state.data.length > 0", timeout=8000)

        # Wait briefly for IndexedDB write to commit
        page.wait_for_function("""() => new Promise(resolve => {
            const req = indexedDB.open('mafatih_library_db', 1);
            req.onsuccess = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('catalog')) return resolve(false);
                const tx = db.transaction('catalog', 'readonly');
                const g = tx.objectStore('catalog').get('bundle_v1');
                g.onsuccess = () => resolve(Boolean(g.result && g.result.data && g.result.data.length > 0));
                g.onerror = () => resolve(false);
            };
            req.onerror = () => resolve(false);
        })""", timeout=5000)

        self.assertEqual(external_font_requests, [], f"Expected zero requests to Google Fonts, got {external_font_requests}")

        # Now fail catalog network endpoints with HTTP 500 on repeat visit: IndexedDB must hydrate immediately
        page.route("**/data/mafatih_index.json", lambda r: r.fulfill(status=500, body="Error"))
        page.reload(wait_until="domcontentloaded")
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded && state.dataSource === 'idb'", timeout=5000)
        page.click("#tab-btn-other")
        page.wait_for_selector("#otherGrid .lib-card-wrap", timeout=5000)
        self.assertGreater(page.locator("#otherGrid .lib-card-wrap").count(), 0)
        self.assertEqual(external_font_requests, [], f"Expected zero Google Fonts requests on reload, got {external_font_requests}")
        self.assertEqual(page_errors, [], f"Expected zero page errors on IDB reload, got {page_errors}")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "pwa-selfhosted-fonts-idb.png"), full_page=False)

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

    def test_offline_pack_download_enables_unopened_prayer_offline(self):
        context = self.browser.new_context(
            viewport={"width": 390, "height": 844},
            locale="ar",
            service_workers="block"
        )
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        # Disable idle warming via saveData so we explicitly exercise the 1-tap download button
        page.add_init_script("""
            try {
                Object.defineProperty(navigator, 'connection', {
                    value: { saveData: true },
                    configurable: true
                });
            } catch {}
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded && state.data.length > 500", timeout=8000)

        # Navigate to My Library tab and verify compact offline library card
        page.click("#tab-btn-library")
        page.wait_for_selector("#offlineLibraryCard", timeout=5000)
        page.wait_for_selector("#offlinePackDownloadBtn:not([hidden])", timeout=5000)
        page.wait_for_function(
            "() => (document.getElementById('offlinePackStatusText')?.innerText || '').includes('15')",
            timeout=5000
        )

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "offline-pack-before.png"), full_page=False)

        # Trigger 1-tap offline library pack download and wait for ready badge
        page.click("#offlinePackDownloadBtn")
        page.wait_for_selector("#offlinePackReadyBadge:not([hidden])", timeout=20000)
        status_text = page.locator("#offlinePackStatusText").inner_text()
        self.assertIn("15", status_text, f"Expected all 15 chunks ready in status text, got: {status_text}")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "offline-pack-ready.png"), full_page=False)

        # Go offline and open an unopened prayer from a high detail chunk (e.g. id >= 500, bucket >= 10)
        context.set_offline(True)
        opened_id = page.evaluate("""() => {
            const target = state.data.find(it => it && Number(it.id) >= 500 && !itemDetailCache.has(it.id));
            if (!target) return null;
            openItemReader(target);
            return target.id;
        }""")
        self.assertIsNotNone(opened_id, "Expected an unopened prayer with id >= 500 in state.data")

        # Verify reader renders content cleanly offline with zero offline alert
        page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
        page.wait_for_function(
            "() => { const b = document.getElementById('readerBody'); return b && !b.querySelector('.dlg-state[role=\"status\"]') && b.innerText.trim().length > 20; }",
            timeout=8000
        )
        alert_count = page.locator("#readerBody .dlg-state[role='alert']").count()
        self.assertEqual(alert_count, 0, "Expected unopened prayer to open offline without error alert after pack download")
        reader_text = page.locator("#readerBody").inner_text().strip()
        self.assertGreater(len(reader_text), 20, "Expected prayer body content to render offline")
        self.assertEqual(page_errors, [], f"Expected zero page errors during offline pack flow, got: {page_errors}")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "offline-reader-unopened.png"), full_page=False)

        context.close()

    def test_sw_precaches_detail_chunks_and_opens_unopened_prayer_offline(self):
        context = self.browser.new_context(viewport={"width": 390, "height": 844}, locale="ar")
        page = context.new_page()
        page_errors = []
        page.on("pageerror", lambda err: page_errors.append(str(err)))

        # Disable page-side idle chunk warming so only sw.js activate warms the detail chunks
        page.add_init_script("""
            try {
                Object.defineProperty(navigator, 'connection', {
                    value: { saveData: true },
                    configurable: true
                });
            } catch {}
        """)

        page.goto(f"{self.base_url}/index.html", wait_until="networkidle")
        page.wait_for_function("() => typeof state !== 'undefined' && state.dataLoaded && state.data.length > 500", timeout=8000)

        # Wait for sw.js to activate and verify all 15 detail chunks are cached in mafatih-details-v1
        sw_detail_cache = page.evaluate("""async () => {
            await navigator.serviceWorker.ready;
            const cacheNames = await caches.keys();
            const hasDetailCache = cacheNames.includes('mafatih-details-v1');
            let detailKeys = [];
            if (hasDetailCache) {
                const c = await caches.open('mafatih-details-v1');
                detailKeys = (await c.keys()).map(req => new URL(req.url).pathname);
            }
            return { cacheNames, hasDetailCache, detailCount: detailKeys.length };
        }""")
        self.assertTrue(
            sw_detail_cache["hasDetailCache"],
            f"Expected mafatih-details-v1 cache after SW activation, got {sw_detail_cache}"
        )
        self.assertEqual(
            sw_detail_cache["detailCount"],
            15,
            f"Expected all 15 detail chunks precached in mafatih-details-v1, got {sw_detail_cache}"
        )

        # Go offline without clicking the manual download button and open an unopened prayer
        context.set_offline(True)
        opened_id = page.evaluate("""() => {
            const target = state.data.find(it => it && Number(it.id) >= 500 && !itemDetailCache.has(it.id));
            if (!target) return null;
            openItemReader(target);
            return target.id;
        }""")
        self.assertIsNotNone(opened_id, "Expected an unopened prayer with id >= 500 in state.data")

        # Verify reader renders content cleanly offline from sw.js detail cache with zero error alerts
        page.wait_for_selector("#readerView:not([hidden])", timeout=5000)
        page.wait_for_function(
            "() => { const b = document.getElementById('readerBody'); return b && !b.querySelector('.dlg-state[role=\"status\"]') && b.innerText.trim().length > 20; }",
            timeout=8000
        )
        alert_count = page.locator("#readerBody .dlg-state[role='alert']").count()
        self.assertEqual(alert_count, 0, "Expected unopened prayer to open offline from sw.js without error alert")
        reader_text = page.locator("#readerBody").inner_text().strip()
        self.assertGreater(len(reader_text), 20, "Expected prayer body content to render offline from sw.js")
        self.assertEqual(page_errors, [], f"Expected zero page errors during SW offline reader flow, got: {page_errors}")

        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            page.screenshot(path=os.path.join(SCREENSHOT_DIR, "sw-offline-unopened-reader.png"), full_page=False)

        context.close()


if __name__ == "__main__":
    unittest.main()
