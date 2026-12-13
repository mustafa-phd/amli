import http.server
import os
import socketserver
import threading
import unittest
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCREENSHOT_DIR = Path(os.environ.get("ADAPTIVE_SCREENSHOT_DIR", "/tmp/adaptive_v61_screenshots"))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


class AdaptiveStickyClockShellE2ETest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
        cls.port = cls.httpd.server_address[1]
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-setuid-sandbox"],
        )
        if os.environ.get("SAVE_SCREENSHOTS") == "1":
            SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def _new_page(self, width, height, reduced_motion=False):
        ctx = self.browser.new_context(
            viewport={"width": width, "height": height},
            reduced_motion="reduce" if reduced_motion else "no-preference",
            service_workers="block",
        )
        page = ctx.new_page()
        page.set_default_timeout(15000)
        return ctx, page

    def _wait_ready(self, page):
        page.wait_for_function(
            "() => typeof state !== 'undefined' && state.dataLoaded === true && !!document.querySelector('#bigClockCard') && !!document.querySelector('#worshipSections .w-card')",
            timeout=15000,
        )

    def test_mobile_390_sticky_clock_scroll_live_tick_dark_mode_and_bottom_nav(self):
        ctx, page = self._new_page(390, 844)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            self._wait_ready(page)

            # Initially hidden above hero clock
            self.assertFalse(page.locator("#stickyClockBar").evaluate("el => el.classList.contains('is-visible')"))
            self.assertEqual(page.locator("#stickyClockBar").get_attribute("aria-hidden"), "true")
            self.assertEqual(page.locator("#stickyClockMainBtn").get_attribute("tabindex"), "-1")

            # Verify no duplicate location, Qibla, or settings controls inside #stickyClockBar
            dup_count = page.locator(
                "#stickyClockBar #stickyClockLocBtn, #stickyClockBar [href='#ic-location_on'], #stickyClockBar [href='#ic-explore'], #stickyClockBar [href='#ic-settings']"
            ).count()
            self.assertEqual(dup_count, 0, "#stickyClockBar must not contain duplicate location/Qibla/settings controls")

            # Zero horizontal overflow at 390px
            overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow, 1, f"Unexpected horizontal overflow at 390px: {overflow}px")

            # Scroll past hero clock -> sticky compact clock appears docked beneath #appBar
            page.evaluate("() => window.scrollTo(0, 520)")
            page.wait_for_function(
                "() => document.querySelector('#stickyClockBar')?.classList.contains('is-visible')",
                timeout=5000,
            )
            self.assertEqual(page.locator("#stickyClockBar").get_attribute("aria-hidden"), "false")
            self.assertEqual(page.locator("#stickyClockMainBtn").get_attribute("tabindex"), "0")

            sticky_metrics = page.evaluate("""() => {
                const appBar = document.querySelector('#appBar').getBoundingClientRect();
                const sticky = document.querySelector('#stickyClockBar').getBoundingClientRect();
                const card = document.querySelector('#stickyClockMainBtn').getBoundingClientRect();
                return {
                    appBarBottom: Math.round(appBar.bottom),
                    stickyTop: Math.round(sticky.top),
                    cardHeight: Math.round(card.height),
                    cardLeft: Math.round(card.left),
                    cardRight: Math.round(card.right),
                    innerWidth: window.innerWidth,
                    name: document.querySelector('#stickyClockName')?.textContent?.trim() || '',
                    cd: document.querySelector('#stickyClockCd')?.textContent?.trim() || '',
                    bigName: document.querySelector('#bigClockName')?.textContent?.trim() || ''
                };
            }""")
            self.assertGreaterEqual(sticky_metrics["stickyTop"], sticky_metrics["appBarBottom"] - 2)
            self.assertGreaterEqual(sticky_metrics["cardHeight"], 44)
            self.assertGreaterEqual(sticky_metrics["cardLeft"], 0)
            self.assertLessEqual(sticky_metrics["cardRight"], sticky_metrics["innerWidth"])
            self.assertEqual(sticky_metrics["name"], sticky_metrics["bigName"])
            self.assertTrue(len(sticky_metrics["cd"]) >= 4, f"Expected live countdown text, got: {sticky_metrics['cd']!r}")

            # Verify live countdown ticks in-place while scrolled
            cd_before = sticky_metrics["cd"]
            page.wait_for_timeout(1300)
            cd_after = page.locator("#stickyClockCd").inner_text().strip()
            self.assertNotEqual(cd_before, cd_after, f"Sticky countdown did not tick: {cd_before} -> {cd_after}")

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "01_mobile_390_sticky_light.png"))

            # Verify dark mode styling on scrolled sticky clock
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'dark')")
            page.wait_for_timeout(150)
            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "02_mobile_390_sticky_dark.png"))
            page.evaluate("() => document.documentElement.setAttribute('data-theme', 'light')")

            # Clicking sticky clock opens the active prayer/deed entry modal
            page.locator("#stickyClockMainBtn").click()
            page.wait_for_function("() => !document.querySelector('#modalRoot')?.hidden", timeout=5000)
            page.locator("#dlgCloseBtn").click()
            page.wait_for_function("() => document.querySelector('#modalRoot')?.hidden === true", timeout=5000)

            # Scrolling back to top hides sticky clock
            page.evaluate("() => window.scrollTo(0, 0)")
            page.wait_for_function(
                "() => !document.querySelector('#stickyClockBar')?.classList.contains('is-visible')",
                timeout=5000,
            )

            # Verify bottom nav links navigate cleanly to calendar.html
            page.locator("#nav-calendar").click()
            page.wait_for_load_state("domcontentloaded")
            self.assertEqual(page.locator("body").get_attribute("data-page"), "calendar")
        finally:
            ctx.close()

    def test_mobile_320_zero_overflow_and_bottom_nav_clearance(self):
        ctx, page = self._new_page(320, 568)
        try:
            page.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            self._wait_ready(page)

            overflow = page.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            self.assertLessEqual(overflow, 1, f"Horizontal overflow at 320px: {overflow}px")

            # Scroll down and confirm sticky clock fits cleanly within 320px with zero overflow
            page.evaluate("() => window.scrollTo(0, 520)")
            page.wait_for_function(
                "() => document.querySelector('#stickyClockBar')?.classList.contains('is-visible')",
                timeout=5000,
            )
            metrics = page.evaluate("""() => {
                const appBar = document.querySelector('#appBar').getBoundingClientRect();
                const sticky = document.querySelector('#stickyClockBar').getBoundingClientRect();
                const card = document.querySelector('#stickyClockMainBtn').getBoundingClientRect();
                const nav = document.querySelector('#bottomNav').getBoundingClientRect();
                const wrapStyle = getComputedStyle(document.querySelector('.wrap'));
                return {
                    overflow: document.documentElement.scrollWidth - window.innerWidth,
                    appBarBottom: Math.round(appBar.bottom),
                    stickyTop: Math.round(sticky.top),
                    cardLeft: Math.round(card.left),
                    cardRight: Math.round(card.right),
                    navHeight: Math.round(nav.height),
                    wrapPadBottom: Math.round(parseFloat(wrapStyle.paddingBottom) || 0)
                };
            }""")
            self.assertLessEqual(metrics["overflow"], 1)
            self.assertGreaterEqual(metrics["stickyTop"], metrics["appBarBottom"] - 2)
            self.assertGreaterEqual(metrics["cardLeft"], 0)
            self.assertLessEqual(metrics["cardRight"], 320)
            self.assertGreaterEqual(metrics["wrapPadBottom"], metrics["navHeight"] + 36)

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page.screenshot(path=str(SCREENSHOT_DIR / "03_mobile_320_sticky.png"))
        finally:
            ctx.close()

    def test_tablet_900_nav_rail_compatibility_and_desktop_1280_sticky_hidden(self):
        # Tablet 900x800: RTL Navigation Rail is active (>=840px) AND sticky clock is active (<1024px)
        ctx_t, page_t = self._new_page(900, 800)
        try:
            page_t.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            self._wait_ready(page_t)
            page_t.evaluate("() => window.scrollTo(0, 520)")
            page_t.wait_for_function(
                "() => document.querySelector('#stickyClockBar')?.classList.contains('is-visible')",
                timeout=5000,
            )
            rail_metrics = page_t.evaluate("""() => {
                const rail = document.querySelector('#bottomNav').getBoundingClientRect();
                const sticky = document.querySelector('#stickyClockBar').getBoundingClientRect();
                const card = document.querySelector('#stickyClockMainBtn').getBoundingClientRect();
                return {
                    railLeft: Math.round(rail.left),
                    railRight: Math.round(rail.right),
                    railWidth: Math.round(rail.width),
                    stickyRight: Math.round(sticky.right),
                    cardRight: Math.round(card.right),
                    overflow: document.documentElement.scrollWidth - window.innerWidth
                };
            }""")
            self.assertLessEqual(rail_metrics["overflow"], 1)
            # In RTL, the Navigation Rail is docked on the right (railLeft ~ 816, railRight == 900).
            # Sticky bar must stop before railLeft so it never overlaps the rail!
            self.assertLessEqual(rail_metrics["stickyRight"], rail_metrics["railLeft"] + 1)
            self.assertLessEqual(rail_metrics["cardRight"], rail_metrics["railLeft"] + 1)

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page_t.screenshot(path=str(SCREENSHOT_DIR / "04_tablet_900_rail_sticky.png"))
        finally:
            ctx_t.close()

        # Desktop 1280x800 with reduced motion: sticky sidebar is active, #stickyClockBar stays hidden
        ctx_d, page_d = self._new_page(1280, 800, reduced_motion=True)
        try:
            page_d.goto(f"{self.base_url}/index.html", wait_until="domcontentloaded")
            self._wait_ready(page_d)
            page_d.evaluate("() => window.scrollTo(0, 520)")
            page_d.wait_for_timeout(250)

            desktop = page_d.evaluate("""() => {
                const sidebarStyle = getComputedStyle(document.querySelector('#shellSidebar'));
                const stickyStyle = getComputedStyle(document.querySelector('#stickyClockBar'));
                return {
                    sidebarPosition: sidebarStyle.position,
                    stickyDisplay: stickyStyle.display,
                    stickyVisible: document.querySelector('#stickyClockBar').classList.contains('is-visible'),
                    stickyTransition: stickyStyle.transitionDuration
                };
            }""")
            self.assertEqual(desktop["sidebarPosition"], "sticky")
            self.assertEqual(desktop["stickyDisplay"], "none")
            self.assertFalse(desktop["stickyVisible"])

            if os.environ.get("SAVE_SCREENSHOTS") == "1":
                page_d.screenshot(path=str(SCREENSHOT_DIR / "05_desktop_1280_sidebar.png"))
        finally:
            ctx_d.close()


if __name__ == "__main__":
    unittest.main()
