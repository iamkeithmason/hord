#!/usr/bin/env python3
"""Hord app UI check (session 3). Serves app/ locally and drives it in Chromium against a fake API,
so it touches no real data. Rows below are invented; never put Keith's own rows here (public repo).

  python3 tests/ui_check.py            # all checks, screenshots to tests/screens/ (gitignored)

Checks, at 360, 390, 412 and 1280 px, light and dark:
  no sideways scroll; tap targets at least 44 px; no red text (garnet is a stone, never an ink);
  fields in the view's order; the clerk's ranking; spans in weeks; a grid that swipes on a phone with
  the Action column pinned; lozenges only in the Status cell; the collection icon; board columns side by side;
  closed rows one tap away; autosave from the record sheet; Done; a new record; a deep link.
"""
import json, socket, sys, threading, http.server, functools
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
SHOTS = ROOT / "tests" / "screens"
TODAY = "2026-12-09"

SCHEMA = [
    {"key": "title", "name": "Action", "type": "title"},
    {"key": "project", "name": "Project", "type": "select", "options": [{"name": n} for n in
        ["Consultancy", "Job Search", "Portfolio", "Paideia", "Lurûn", "Stromata", "Pilgrimage", "Personal domain",
         "Latin", "Home & family", "Coracle", "Hopper", "Hord", "Other"]]},
    {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Parked", "group": "todo"}, {"name": "Doing", "group": "in_progress"},
        {"name": "Waiting", "group": "in_progress"}, {"name": "Done", "group": "complete"},
        {"name": "Dropped", "group": "complete"}]},
    {"key": "waiting_on", "name": "Waiting on", "type": "text"},
    {"key": "resume_note", "name": "Resume note", "type": "text"},
    {"key": "chat_link", "name": "Chat link", "type": "url"},
    {"key": "due", "name": "Due", "type": "date"},
    {"key": "pomodoros", "name": "Pomodoros", "type": "number"},
    {"key": "kickoff_prompt", "name": "Kick-off prompt", "type": "text"},
    {"key": "created_at", "name": "Parked on", "type": "created_time"},
    {"key": "updated_at", "name": "Last touched", "type": "last_edited_time"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
]
VIEWS = [
    {"id": "v-open", "name": "Open", "kind": "table", "position": 0, "config": {
        "columns": ["title", "project", "status", "due", "updated_at"],
        "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}],
        "sort": [{"key": "due", "dir": "asc"}, {"key": "updated_at", "dir": "asc"}],
        "group_by": "status", "group_order": ["Doing", "Parked", "Waiting"], "rank": "clerk"}},
    {"id": "v-board", "name": "Board", "kind": "board", "position": 1, "config": {
        "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}],
        "sort": [{"key": "updated_at", "dir": "asc"}],
        "group_by": "status", "group_order": ["Doing", "Parked", "Waiting"], "rank": "clerk"}},
]

def rid(n): return f"00000000-0000-4000-8000-{n:012d}"

# (title, status, project, due, last touched, extra)
ROWS = [
    ("Sketch the lantern bracket for the porch", "Parked", "Home & family", None, "2026-11-02", {}),
    ("Send the revised quote to the bakery", "Parked", "Consultancy", "2026-12-06", "2026-12-01", {"pomodoros": 0}),
    ("Read chapter four of the grammar and note the new endings", "Parked", "Latin", "2026-12-11", "2026-12-08", {}),
    ("Draft the opening paragraph for the river essay", "Parked", "Other", None, "2026-12-07", {}),
    ("Collect three reference maps for the coast", "Parked", "Lurûn", "2027-01-20", "2026-10-15", {}),
    ("Rewrite the onboarding screen copy with a much longer title that has to wrap over several lines on a small phone", "Doing", "Paideia", None, "2026-12-08", {"resume_note": "Stopped at the second screen.\nFind it: onboarding copy wrap"}),
    ("Build the table view", "Doing", "Hord", "2026-12-16", "2026-12-09", {}),
    ("Hear back about the print proof", "Waiting", "Stromata", None, "2026-11-20", {"waiting_on": "The printer"}),
    ("Chase the plumber for a date", "Waiting", "Home & family", None, "2026-12-05", {"waiting_on": "Plumber"}),
    ("File the autumn receipts", "Waiting", "Other", "2026-11-16", "2026-10-20", {"waiting_on": "The accountant"}),
    ("Tidy the old bookmarks folder", "Done", "Hopper", None, "2026-12-04", {}),
    ("Order more index cards", "Dropped", "Other", None, "2026-11-28", {}),
]

FAKE = r"""
(() => {
  const schema = %(schema)s, views = %(views)s, seed = %(rows)s;
  const col = { slug: "parked-actions", name: "Parked actions", description: "", icon: "push-pin", schema, records: seed.length };
  const scratch = { slug: "scratch", name: "Scratch", description: "", icon: "flask", schema, records: 0 };
  const byName = Object.fromEntries(schema.map((p) => [p.name, p]));
  const recs = seed.map(([id, title, status, project, due, touched, extra]) => ({
    id, title, body: "", created_at: touched + "T09:00:00Z", updated_at: touched + "T10:00:00Z",
    props: { status, project, ...(due ? { due } : {}), ...extra } }));
  const out = (r) => {
    const properties = {};
    for (const p of schema) {
      if (p.type === "title") continue;
      if (p.type === "created_time") properties[p.name] = r.created_at;
      else if (p.type === "last_edited_time") properties[p.name] = r.updated_at;
      else if (r.props[p.key] !== undefined && r.props[p.key] !== null) properties[p.name] = r.props[p.key];
    }
    return { id: r.id, collection: "parked-actions", title: r.title, properties, body: r.body, link: "/r/" + r.id };
  };
  const groupOf = (s) => schema[2].options.find((o) => o.name === s)?.group;
  const keyOf = (k) => (schema.find((p) => p.key === k || p.name === k) || {}).key || k;
  const calls = [];
  window.__HORD_CALLS__ = calls;
  let n = 900;
  window.__HORD_TEST__ = { today: "%(today)s", api: async (action, b) => {
    calls.push({ action, ...b });
    await new Promise((r) => setTimeout(r, 20));
    if (action === "collections") return [col, scratch];
    if (action === "collection") return { ...col, views };
    if (action === "fetch") { const r = recs.find((x) => x.id === b.id); if (!r) throw new Error("Record not found."); return out(r); }
    if (action === "query") {
      let rows = recs.filter((r) => (b.filter || []).every((f) =>
        f.op === "group_is" ? groupOf(r.props.status) === f.value : f.op === "group_is_not" ? groupOf(r.props.status) !== f.value : true));
      rows.sort((a, c) => a.updated_at < c.updated_at ? -1 : 1);
      if (b.sort && b.sort[0] && b.sort[0].dir === "desc") rows.reverse();
      const off = b.offset || 0, lim = b.limit || 50, page = rows.slice(off, off + lim);
      return { total: rows.length, rows: page.map(out), ...(off + page.length < rows.length ? { next_offset: off + page.length } : {}) };
    }
    if (action === "update") {
      const r = recs.find((x) => x.id === b.id);
      if (b.title !== undefined) r.title = b.title;
      if (b.body !== undefined) r.body = b.body;
      for (const [k, v] of Object.entries(b.properties || {})) { if (v === null) delete r.props[keyOf(k)]; else r.props[keyOf(k)] = v; }
      r.updated_at = "%(today)sT12:00:00Z";
      return out(r);
    }
    if (action === "create") {
      return b.records.map((x) => {
        const props = {}; for (const [k, v] of Object.entries(x.properties || {})) props[keyOf(k)] = v;
        const r = { id: "00000000-0000-4000-8000-" + String(++n).padStart(12, "0"), title: x.title, body: x.body || "",
          created_at: "%(today)sT12:00:00Z", updated_at: "%(today)sT12:00:00Z", props };
        recs.push(r); return out(r);
      });
    }
    throw new Error("Unknown action " + action);
  } };
})();
"""

def fake_js():
    rows = [[rid(i + 1), t, s, p, d, u, x] for i, (t, s, p, d, u, x) in enumerate(ROWS)]
    return FAKE % {"schema": json.dumps(SCHEMA), "views": json.dumps(VIEWS), "rows": json.dumps(rows), "today": TODAY}

class SPA(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_head(self):
        if self.path.split("?")[0].startswith("/r/"): self.path = "/index.html"
        return super().send_head()

def serve():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(SPA, directory=str(APP)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{port}"

FAILS = []
def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok: FAILS.append(what)

AUDIT = r"""() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const small = [...document.querySelectorAll("a, button, select, input, textarea")].filter(vis)
    .filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => (el.id || el.className || el.tagName) + ":" + Math.round(el.getBoundingClientRect().height));
  const red = [];
  for (const el of document.querySelectorAll("body *")) {
    if (!vis(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const m = getComputedStyle(el).color.match(/[\d.]+/g); if (!m) continue;
    const [r, g, b] = m.map(Number);
    if (r - Math.max(g, b) > 40) red.push(el.textContent.trim().slice(0, 30));
  }
  return { overflow: document.documentElement.scrollWidth - innerWidth, small, red };
}"""

def audit(page, label):
    a = page.evaluate(AUDIT)
    check(a["overflow"] <= 0, f"{label}: no sideways scroll ({a['overflow']} px over)")
    check(not a["small"], f"{label}: tap targets 44 px or more {a['small'][:5]}")
    check(not a["red"], f"{label}: no red text {a['red'][:3]}")

def field_names(page):
    return page.eval_on_selector_all("main .gh h2", "els => els.map(e => e.textContent)")

def run():
    base = serve()
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for scheme in ("light", "dark"):
            for w in (360, 390, 412, 1280):
                label = f"{w} {scheme}"
                ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme=scheme,
                                          device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
                ctx.add_init_script(fake_js())
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(base + "/")
                page.wait_for_selector("main a.tr")
                check(field_names(page) == ["Doing", "Parked", "Waiting"], f"{label}: fields Doing, Parked, Waiting ({field_names(page)})")
                parked = page.eval_on_selector_all("section.grp[aria-label=Parked] a.tr .td.t", "els => els.map(e => e.textContent)")
                check(parked[:2] == ["Send the revised quote to the bakery", "Read chapter four of the grammar and note the new endings"],
                      f"{label}: clerk's ranking puts overdue, then due soon, first")
                check(parked[2] == "Collect three reference maps for the coast", f"{label}: then oldest Last touched (due far off counts by age)")
                check(page.locator("text=3 days over >> visible=true").count() > 0, f"{label}: overdue shows '3 days over'")
                check(page.locator("text=3 weeks over >> visible=true").count() > 0, f"{label}: a long overdue counts in weeks")
                check(page.locator("text=8 weeks >> visible=true").count() > 0, f"{label}: Last touched counts in weeks")
                sw = page.evaluate("(() => { const g = document.querySelector('.grid-wrap'); return [g.scrollWidth, g.clientWidth]; })()")
                check((sw[0] > sw[1]) == (w < 900), f"{label}: table {'swipes sideways' if w < 900 else 'fits without swiping'} {sw}")
                if w < 900:
                    page.evaluate("document.querySelector('.grid-wrap').scrollLeft = 400")
                    x = page.evaluate("document.querySelector('a.tr .td.t').getBoundingClientRect().left")
                    check(abs(x) < 20, f"{label}: the Action column stays pinned when swiped ({round(x)})")
                    page.evaluate("document.querySelector('.grid-wrap').scrollLeft = 0")
                st = page.evaluate("(() => { const r = document.querySelector('#col-icon .sf').getBoundingClientRect(); return r.width * r.height; })()")
                check(st > 50, f"{label}: the collection icon draws")
                check(page.locator("a.tr .gem").count() == page.locator("a.tr .td.st").count() and page.locator("a.tr > .gem").count() == 0, f"{label}: lozenges only in the Status cell")
                audit(page, f"{label} table")
                page.screenshot(path=str(SHOTS / f"table-{w}-{scheme}.png"), full_page=True)

                page.get_by_role("button", name="Closed (2)").click()
                page.wait_for_selector("section.grp[aria-label=Done]")
                check(field_names(page)[-2:] == ["Done", "Dropped"], f"{label}: closed rows one tap away")
                page.get_by_role("button", name="Hide closed").click()

                page.get_by_role("button", name="Board").click()
                page.wait_for_selector(".board .card")
                tops = page.eval_on_selector_all(".board > .col", "els => els.map(e => Math.round(e.getBoundingClientRect().top))")
                check(len(set(tops)) == 1, f"{label}: board columns side by side")
                check(page.locator(".board .col .card .gem").count() == 0, f"{label}: board cards carry no lozenge")
                audit(page, f"{label} board")
                page.screenshot(path=str(SHOTS / f"board-{w}-{scheme}.png"), full_page=True)
                page.get_by_role("button", name="Table").click()
                page.wait_for_selector(".grid a.tr")

                if scheme == "light":
                    # Record sheet: autosave a field, then Done.
                    page.locator("a.tr", has_text="Chase the plumber").click()
                    page.wait_for_selector("#p-resume_note")
                    check(page.url.endswith("/r/" + rid(9)), f"{label}: record has its own address")
                    audit(page, f"{label} sheet")
                    page.screenshot(path=str(SHOTS / f"sheet-{w}.png"), full_page=False)
                    page.fill("#p-resume_note", "Rang twice.\nFind it: plumber date")
                    page.locator("#p-resume_note").blur()
                    page.wait_for_selector("#saved:text('Kept.')")
                    upd = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"]
                    check(upd and upd[-1]["properties"] == {"resume_note": "Rang twice.\nFind it: plumber date"}, f"{label}: field autosaves on leaving it")
                    page.get_by_role("button", name="Done", exact=True).click()
                    page.wait_for_selector("#sheet", state="hidden")
                    check(page.locator("#toast").inner_text() == "Kept. Marked Done.", f"{label}: Done says 'Kept. Marked Done.'")
                    page.wait_for_selector("button:has-text('Closed (3)')")
                    check(page.locator("a.tr", has_text="Chase the plumber").count() == 0, f"{label}: a Done row leaves the open list")

                    # New record from the add button.
                    page.click("#add")
                    page.wait_for_selector("#sheet-title")
                    page.fill("#sheet-title", "Try the new board on the phone")
                    page.locator("#sheet-title").blur()
                    page.wait_for_selector("#saved:text('Kept.')")
                    made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"]
                    check(made and made[-1]["records"][0]["properties"].get("Status") == "Parked", f"{label}: a new record is kept as Parked")
                    page.locator("#sheet .sheet-bar .icon-btn").click()
                    page.wait_for_selector("#sheet", state="hidden")
                    page.wait_for_selector("a.tr:has-text('Try the new board')")
                    check(True, f"{label}: the new record shows in the list")

                    # Deep link.
                    page.goto(base + "/r/" + rid(1))
                    page.wait_for_selector("#sheet-title")
                    check(page.input_value("#sheet-title") == "Sketch the lantern bracket for the porch", f"{label}: deep link opens the record")
                check(not errors, f"{label}: no script errors {errors[:2]}")
                ctx.close()
        browser.close()
    print(f"\n{'All checks pass.' if not FAILS else str(len(FAILS)) + ' failed.'}  Screens: {SHOTS}")
    return 1 if FAILS else 0

if __name__ == "__main__":
    sys.exit(run())
