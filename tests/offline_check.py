"""Offline reading, end to end: the real app (not test mode) against the fake API answering at the real address.

Opens a table and a page with a signal, then reads them again with none, two ways: the browser offline (airplane
mode: navigator.onLine is false) and the network failing while the browser still thinks it is online (a dead
connection). Also checks that a page never opened says so instead of hanging on "Fetching...".

  python3 tests/offline_check.py              # builds app/dist first if missing
  HORD_CHROMIUM=/path/to/chrome ...
"""
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ui_check import fake_js, serve, build, PAGE1, DIST  # noqa: E402
from playwright.sync_api import sync_playwright

PAGE2 = PAGE1[:-1] + "2"
SESSION = json.dumps({"access_token": "test", "refresh_token": "test", "token_type": "bearer", "expires_in": 3600,
                      "expires_at": int(time.time()) + 86400, "user": {"id": "u1", "email": "owner@example.com"}})
SEED = """
if (!localStorage.getItem("hord-auth")) localStorage.setItem("hord-auth", %s);
""" % json.dumps(SESSION)

FAILS = []
def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok: FAILS.append(what)


def run():
    if not (DIST / "index.html").exists(): build()
    base = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        ctx.add_init_script(fake_js().replace("window.__HORD_TEST__", "window.__FAKE__") + SEED)
        page = ctx.new_page()
        dead = {"on": False}

        def answer(route):
            if dead["on"]: return route.abort("internetdisconnected")
            body = json.loads(route.request.post_data or "{}")
            action = body.pop("action")
            out = page.evaluate("([a, b]) => window.__FAKE__.api(a, b)", [action, body])
            route.fulfill(status=200, content_type="application/json", body=json.dumps(out))
        page.route("**/functions/v1/hord-api", answer)
        page.route("**/auth/v1/**", lambda r: r.abort())

        # With a signal: open a table and a page, so both are kept on the device.
        page.goto(base + "/c/parked-actions"); page.wait_for_selector(".card, .tr.row", timeout=10000)
        rows_online = page.locator(".card, .tr.row").count()
        page.goto(base + "/r/" + PAGE1); page.wait_for_selector(".reading", timeout=10000)
        page.evaluate("navigator.serviceWorker && navigator.serviceWorker.ready")
        page.wait_for_timeout(500)
        check(rows_online > 0, f"online: the table shows {rows_online} rows")

        # Airplane mode: the browser knows it is offline.
        ctx.set_offline(True)
        page.goto(base + "/c/parked-actions"); page.wait_for_timeout(1500)
        n = page.locator(".card, .tr.row").count()
        check(n == rows_online, f"airplane mode: the table opens from the kept copy ({n} rows)")
        page.goto(base + "/r/" + PAGE1); page.wait_for_timeout(1500)
        check(page.locator(".reading").count() == 1, "airplane mode: the page opens from the kept copy")
        check("Offline copy" in page.inner_text("body"), "airplane mode: the page says it is an offline copy")
        page.goto(base + "/r/" + PAGE2); page.wait_for_timeout(1500)
        text = page.inner_text("body")
        check("hasn't been opened on this device" in text, "airplane mode: a page never opened says so")

        # A dead connection: the browser thinks it is online, every request fails.
        ctx.set_offline(False); dead["on"] = True
        page.goto(base + "/c/parked-actions"); page.wait_for_timeout(2000)
        n = page.locator(".card, .tr.row").count()
        check(n == rows_online, f"dead connection: the table opens from the kept copy ({n} rows)")
        browser.close()
    print("\nAll checks pass." if not FAILS else f"\n{len(FAILS)} failed.")
    return 1 if FAILS else 0


if __name__ == "__main__":
    sys.exit(run())
