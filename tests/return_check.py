#!/usr/bin/env python3
"""Opening a row and coming back, on a weak signal (Keith, 26 Dec 2026: he changed a gift's status on his phone, swiped
back and got a black screen; reopened, the list still showed the gift until he refreshed; and nothing showed it was loading).

  - the text editor's file gone (Hord released while the app was open) or an error while drawing never empties the app
  - a changed row leaves a filtered list by the time the swipe back is done, with no refresh; beside a table it waits
  - a second tap on a slow row adds no extra step back, and a row left before it arrives never opens over the list
  - a filter changed from its chip shows its rows after one wait, and a failed save puts the rows back
  - every screen shows its skeleton while its reads are on their way

  python3 tests/return_check.py            # build, then check
  HORD_SKIP_BUILD=1 / HORD_CHROMIUM=... / HORD_SHOTS=<folder>   # as for ui_check.py; screenshots only if asked
"""
import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_check as U
from playwright.sync_api import sync_playwright

SLOW = r"""(() => { const t = window.__HORD_TEST__, api = t.api;
  t.api = async (a, b) => { await new Promise((r) => setTimeout(r, window.__WAIT__ ?? %d)); return api(a, b); }; })();"""
BAD_ROW = r"""(() => { const t = window.__HORD_TEST__, api = t.api;
  t.api = async (a, b) => { const out = await api(a, b); return a === "fetch" ? { ...out, title: { not: "words" } } : out; }; })();"""
ROW = ".tr.row a.tl"

def run():
    U.build()
    base, shots = U.serve(), os.environ.get("HORD_SHOTS")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)

        def open_at(path, w=390, wait=0, extra="", editor=True):
            ctx = browser.new_context(viewport={"width": w, "height": 844}, has_touch=w < 500, color_scheme="dark", device_scale_factor=2 if shots else 1)
            ctx.add_init_script(U.fake_js() + (SLOW % wait if wait else "") + extra)
            if not editor: ctx.route("**/assets/LiveEditor-*", lambda r: r.fulfill(status=404, body="gone"))
            page = ctx.new_page(); page.set_default_timeout(8000)
            page.goto(base + path)
            return page

        def enter(page, path="/c/parked-actions"):  # a step inside the app, so there is somewhere to go back to
            page.wait_for_selector("#home-areas")
            page.evaluate("(p) => { history.pushState({}, '', p); dispatchEvent(new PopStateEvent('popstate')); }", path)
            page.wait_for_selector(ROW)

        def where(page): return page.evaluate("location.pathname")
        def drawn(page): return page.evaluate("document.getElementById('root').childElementCount > 0 && document.body.innerText.trim().length > 0")

        # The editor's file is gone: the row stays, says so, and going back shows the table.
        page = open_at("/", editor=False); enter(page)
        page.locator(ROW).first.click(); page.wait_for_selector("#sheet")
        page.wait_for_timeout(2500)
        U.check(drawn(page) and page.locator("#sheet #p-status").count() == 1, "editor's file gone: the row stays open, not a blank screen")
        U.check(page.locator("#editor-reload").count() == 1, "editor's file gone: a line says so and offers a reload")
        if drawn(page):
            if shots: page.locator("#editor-gone").scroll_into_view_if_needed(); page.screenshot(path=f"{shots}/editor-gone-390.png")
            page.go_back(); page.wait_for_timeout(400)
        U.check(where(page) == "/c/parked-actions" and page.locator(ROW).count() > 0, "editor's file gone: going back shows the table")
        page.context.close()

        # An error while drawing says so instead of emptying the page.
        page = open_at("/", extra=BAD_ROW); enter(page)
        page.locator(ROW).first.click(); page.wait_for_timeout(600)
        U.check(page.locator("#crash-reload").count() == 1, "an error while drawing: a message and a way out, not a blank screen")
        if shots: page.screenshot(path=f"{shots}/crash-390.png")
        page.context.close()

        # A row marked done in a view of open rows is gone after going back, however quick the swipe.
        for pause in (0, 1200):
            page = open_at("/", wait=300); enter(page)
            title = page.locator(ROW).first.inner_text()
            page.locator(ROW).first.click(); page.click("#p-status")
            page.locator("[role=option]", has_text="Done").first.click()
            page.wait_for_timeout(pause); page.go_back()
            page.wait_for_selector("#sheet", state="detached")
            if not pause: page.wait_for_timeout(1500)  # the save and the read are still to come
            U.check(title not in page.locator(ROW).all_inner_texts() and page.locator(ROW).count() > 0,
                f"back {pause} ms after a status change: the row has left the open list")
            page.context.close()

        # Beside the table it stays put while its panel is open, and goes when it closes.
        page = open_at("/", w=1280); enter(page)
        title = page.locator(ROW).first.inner_text()
        page.locator(ROW).first.click(); page.click("#p-status")
        page.locator("[role=option]", has_text="Done").first.click(); page.wait_for_timeout(500)
        U.check(title in page.locator(ROW).all_inner_texts(), "beside the table: a changed row stays while it's open")
        page.go_back(); page.wait_for_timeout(500)
        U.check(title not in page.locator(ROW).all_inner_texts(), "beside the table: it leaves once closed")
        page.context.close()

        # Two taps on a slow row, then one step back.
        page = open_at("/", wait=700); enter(page)
        before = page.evaluate("history.length")
        page.locator(ROW).first.evaluate("(a) => { a.click(); setTimeout(() => a.click(), 100); }")
        page.wait_for_selector("#opening .bones")
        if shots: page.wait_for_timeout(200); page.screenshot(path=f"{shots}/row-opening-390.png")
        page.wait_for_selector("#sheet")
        U.check(page.evaluate("history.length") == before + 1, "two taps on a slow row: one step back, not two")
        U.check(page.locator("#opening").count() == 0, "the row's skeleton goes when the row is in")
        page.context.close()

        # Left before it arrives.
        page = open_at("/", wait=700); enter(page)
        page.locator(ROW).first.click(); page.wait_for_timeout(250); page.go_back(); page.wait_for_timeout(1800)
        U.check(page.locator("#sheet, #opening").count() == 0 and where(page) == "/c/parked-actions", "a row left before it arrives never opens over the list")
        page.context.close()

        # A filter shows its rows after one wait, not one for each call (Keith, 1 Jan 2027: a delay on his phone), even where
        # the view comes in several pages; and a filter Hord couldn't keep puts the rows back.
        PAGED = r"""(() => { const t = window.__HORD_TEST__, api = t.api;
          t.api = async (a, b) => { if (a === "view" && window.__REFUSE__) { await api("query", b).catch(() => {}); throw new Error("Not kept"); }
            return api(a, a === "query" && b.limit > 1 ? { ...b, limit: 2 } : b); }; })();"""
        page = open_at("/", extra=PAGED + SLOW % 20); enter(page)
        n = page.locator(ROW).count()
        U.check(n == 10 and len(set(page.locator(ROW).all_inner_texts())) == n, f"a view in pages of two shows every open row once ({n})")
        def tick():  # adds Project is Home & family, and times the tick to the rows changing
            page.click("#chip-add-filter"); page.locator("#chip-pop-add-filter").get_by_role("option", name="Project").click()
            return page.evaluate("""() => new Promise((ok) => { const n0 = document.querySelectorAll(".tr.row").length, t0 = performance.now();
              window.__WAIT__ = 400;
              [...document.querySelectorAll("[aria-label='Project value'] [role=checkbox]")].find((b) => b.textContent.includes("Home")).click();
              const look = () => { const n = document.querySelectorAll(".tr.row").length, ms = Math.round(performance.now() - t0);
                if (n !== n0 || ms > 5000) ok([n, ms]); else requestAnimationFrame(look); }; look(); })""")
        page.click("#chips-toggle")
        left, ms = tick()
        U.check(left == 2 and ms < 750, f"a ticked filter shows its rows within one wait of 400 ms ({left} rows, {ms} ms)")
        page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'view')")
        page.evaluate("window.__WAIT__ = 20"); page.click("#chip-remove")
        page.wait_for_function("(n) => document.querySelectorAll('.tr.row').length === n", arg=n)
        page.evaluate("window.__REFUSE__ = true"); tick(); page.evaluate("window.__WAIT__ = 20")
        page.keyboard.press("Escape"); page.wait_for_timeout(1600)
        U.check(page.locator(ROW).count() == n, f"a filter Hord couldn't keep: the rows come back ({page.locator(ROW).count()} of {n})")
        page.context.close()

        # Skeletons.
        for w in (390, 1280):
            for what, path, at in (("home", "/", 500), ("area", "/a/work", 500), ("table", "/c/parked-actions", 1100), ("page", "/r/" + U.PAGE1, 500), ("bin", "/bin", 500)):
                page = open_at(path, w=w, wait=900)
                page.wait_for_timeout(at)  # home and an area read beside the outline, so one wait brings both; a table reads its rows after its columns
                U.check(page.locator(".bones:visible").count() > 0, f"{w} {what}: a skeleton while it loads")
                over = page.evaluate("document.documentElement.scrollWidth - innerWidth")
                U.check(over <= 0, f"{w} {what}: the skeleton fits the screen ({over} px over)")
                if shots: page.screenshot(path=f"{shots}/bones-{what}-{w}.png")
                page.wait_for_timeout(3200)
                U.check(page.locator(".bones").count() == 0, f"{w} {what}: the skeleton goes once it's in")
                page.context.close()
        browser.close()
    print(f"\n{'All checks pass.' if not U.FAILS else str(len(U.FAILS)) + ' failed.'}")
    return 1 if U.FAILS else 0

if __name__ == "__main__":
    sys.exit(run())
