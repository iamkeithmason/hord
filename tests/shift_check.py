#!/usr/bin/env python3
"""Hord layout-shift check (19 Dec 2026). Keith: "I go to tap something and the page loads, shifts, and I tap on the
wrong destination." So nothing on a screen may move once it is drawn, however its reads come back.

Runs the built app against ui_check's fake API with each read slowed to a realistic pace (and the editor's code held
back, as on a slow phone), and adds up the browser's own layout-shift score (CLS) while each screen loads, at 390 and
1280 px. Google counts under 0.1 as good; Hord wants none, so the bar is 0.01.

  python3 tests/shift_check.py            # build, then check
  HORD_SKIP_BUILD=1 python3 tests/shift_check.py
  HORD_CHROMIUM=/path/to/chrome ...       # a preinstalled Chromium
"""
import os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_check as U
from playwright.sync_api import sync_playwright

# Each read waits about as long as hord-api does from a phone; the outline comes back last, as on a cold start.
SLOW = r"""(() => {
  const wait = { outline: 700, home: 500, area: 500, collection: 400, query: 900, fetch: 600, mentions: 400 };
  const t = window.__HORD_TEST__, api = t.api;
  t.api = async (a, b) => { await new Promise((r) => setTimeout(r, wait[a] ?? 300)); return api(a, b); };
  window.__SHIFTS__ = [];
  const name = (n) => !n || !n.tagName ? String(n?.nodeName) : n.tagName.toLowerCase() + (n.id ? "#" + n.id : "")
    + (typeof n.className === "string" && n.className.trim() ? "." + n.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__SHIFTS__.push({ v: e.value,
    src: (e.sources || []).map((s) => `${name(s.node)} ${Math.round(s.previousRect.y)}→${Math.round(s.currentRect.y)}`) }); })
    .observe({ type: "layout-shift", buffered: true });
})();"""

SCREENS = [("home", "/"), ("area", "/a/work"), ("table", "/c/parked-actions"), ("page", "/r/" + U.PAGE1),
           ("empty page", "/r/00000000-0000-4000-9000-000000000003"), ("row", "/r/" + U.rid(2)), ("bin", "/bin")]
BAR = 0.01

def run():
    U.build()
    base = U.serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)
        for w in (390, 1280):
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, has_touch=w < 500)
            ctx.add_init_script(U.fake_js())
            ctx.add_init_script(SLOW)
            ctx.route("**/assets/LiveEditor-*", lambda r: (time.sleep(1.2), r.continue_()))  # the editor's code, late
            for what, path in SCREENS:
                page = ctx.new_page()
                page.goto(base + path)
                page.wait_for_timeout(3000)  # every read and the editor are in by now
                shifts = page.evaluate("window.__SHIFTS__")
                score = sum(s["v"] for s in shifts)
                moved = [x for s in shifts if s["v"] > 0.001 for x in s["src"]][:3]
                U.check(score < BAR, f"{w} {what}: nothing moves while it loads (CLS {score:.3f}) {moved if moved else ''}")
                page.close()
            # Coming back home after a visit draws it once too, not in stages.
            page = ctx.new_page()
            page.goto(base + "/")
            page.locator("#home-areas a.area-card").first.click()
            page.wait_for_selector("main.idx.is-ready")
            page.go_back()
            page.wait_for_selector(".shell.is-home")  # the rail going is the move to another screen, not a shift within one
            page.evaluate("window.__SHIFTS__.length = 0")
            page.wait_for_timeout(2500)
            score = sum(s["v"] for s in page.evaluate("window.__SHIFTS__"))
            U.check(score < BAR, f"{w} back to home: nothing moves while it loads (CLS {score:.3f})")
            # While a row or page is fetched, the screen being left takes no taps.
            page.evaluate("""new MutationObserver(() => { if (document.querySelector('.page-col')?.inert) window.__INERT__ = location.pathname; })
              .observe(document.body, { subtree: true, attributes: true, attributeFilter: ['inert'] })""")
            page.locator("#recent a[href^='/r/']").first.click()
            page.wait_for_timeout(1500)
            U.check(bool(page.evaluate("window.__INERT__")) and not page.evaluate("document.querySelector('.page-col').inert"),
                    f"{w}: the screen being left takes no taps while the next one is fetched, then the next one does")
            page.close()
            ctx.close()
        browser.close()
    print(f"\n{'All checks pass.' if not U.FAILS else str(len(U.FAILS)) + ' failed.'}")
    return 1 if U.FAILS else 0

if __name__ == "__main__":
    sys.exit(run())
