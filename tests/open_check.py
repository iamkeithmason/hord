#!/usr/bin/env python3
"""Opening is not editing (1 Jan 2027: a page or row whose text ended in anything but a paragraph was saved by being
opened, so "last touched" went wrong).

  - opening a page or a row, and putting the caret in its text and leaving, saves nothing, whatever the text ends in
  - writing still saves, with the rest of the text as it was
  - writing undone before it is kept saves nothing; undone after, the text goes back exactly as it came

  python3 tests/open_check.py            # build, then check
  HORD_SKIP_BUILD=1 / HORD_CHROMIUM=...  # as for ui_check.py
"""
import json, os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_check as U
from playwright.sync_api import sync_playwright

ENDS = {"paragraph": "Just words.", "list": "Intro\n\n- one\n- two", "numbers": "1. one\n2. two", "tickboxes": "- [ ] one\n- [x] two",
        "heading": "Words\n\n## End", "quote": "> said", "code": "```\nx\n```", "line": "Words\n\n---",
        "table": "| a | b |\n| --- | --- |\n| 1 | 2 |", "picture": "Words\n\n![A hare](/no-such.png)",
        "table link": "[Parked actions](/c/parked-actions)", "address": "See https://example.com/x",
        "other markdown": "* star\n* two\n\n\n\n__bold__", "empty": ""}
# Every read of a page or row carries the text under test, until an update changes it.
BODY = r"""(() => { const t = window.__HORD_TEST__, api = t.api; let body = %s;
  t.api = async (a, b) => { if (a === "update" && b.body !== undefined) body = b.body;
    const out = await api(a, b); return a === "fetch" || a === "update" ? { ...out, body } : out; }; })();"""
TEXT = ".live-body"

def run():
    U.build()
    base = U.serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)
        ctx = browser.new_context(viewport={"width": 1280, "height": 844})

        def tab(path, body):
            page = ctx.new_page(); page.set_default_timeout(8000)
            page.add_init_script(U.fake_js() + BODY % json.dumps(body))
            page.goto(base + path)
            if path.startswith("/c/"): page.locator(".tr.row a.tl").first.click()
            return page
        def saves(page): return page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update')")

        for what, path in (("page", "/r/" + U.PAGE1), ("row", "/c/parked-actions")):
            # All open at once, so the autosave's pause is waited out once.
            tabs = {k: tab(path, b) for k, b in ENDS.items()}
            for page in tabs.values(): page.wait_for_selector(TEXT)
            page.wait_for_timeout(2000)
            for k, page in tabs.items():
                got = saves(page)
                page.bring_to_front(); page.locator(TEXT).focus(); page.wait_for_timeout(50)
                page.locator(TEXT).evaluate("(e) => e.blur()"); page.wait_for_timeout(100)
                got2 = saves(page)
                U.check(not got and not got2, f"{what} ending in {k}: opening it, and the caret in and out, saves nothing {got or got2 or ''}")
                page.close()

            page = tab(path, ENDS["list"]); page.wait_for_selector(TEXT)
            page.locator(TEXT + " li").last.click(); page.keyboard.press("End"); page.keyboard.type("!")
            page.wait_for_timeout(100); page.keyboard.press("Backspace")
            page.locator(TEXT).evaluate("(e) => e.blur()"); page.wait_for_timeout(300)
            U.check(not saves(page), f"{what}: a letter typed and taken out again saves nothing {saves(page) or ''}")
            page.locator(TEXT + " li").last.click(); page.keyboard.press("End"); page.keyboard.type("!")
            page.locator(TEXT).evaluate("(e) => e.blur()"); page.wait_for_timeout(300)
            got = [c.get("body") for c in saves(page)]
            U.check(got == [ENDS["list"] + "!"], f"{what}: writing saves once, the rest as it was ({got})")
            page.locator(TEXT + " li").last.click(); page.keyboard.press("End"); page.keyboard.press("Backspace")
            page.locator(TEXT).evaluate("(e) => e.blur()"); page.wait_for_timeout(300)
            got = [c.get("body") for c in saves(page)][1:]
            U.check(got == [ENDS["list"]], f"{what}: taken out after it was kept, the text goes back as it came ({got})")
            page.close()
        browser.close()
    print(f"\n{'All checks pass.' if not U.FAILS else str(len(U.FAILS)) + ' failed.'}")
    return 1 if U.FAILS else 0

if __name__ == "__main__":
    sys.exit(run())
