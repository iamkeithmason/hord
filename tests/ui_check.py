#!/usr/bin/env python3
"""Hord app UI check (session 3; React port, areas and pages added in the Pages and design session).
Builds app/ with Vite, serves app/dist locally and drives it in Chromium against a fake API,
so it touches no real data. Rows below are invented; never put Keith's own rows here (public repo).

  python3 tests/ui_check.py            # build, then all checks; screenshots to tests/screens/ (gitignored)
  HORD_SKIP_BUILD=1 python3 tests/ui_check.py    # use the existing app/dist
  HORD_CHROMIUM=/path/to/chrome ...    # a preinstalled Chromium

Checks, at 360, 390, 412 and 1280 px, light and dark:
  no sideways scroll; tap targets at least 44 px; no red text (garnet is a stone, never an ink);
  fields in the view's order; the clerk's ranking; spans in weeks; a grid that swipes on a phone with
  the Action column pinned; lozenges only in the Status cell; the collection icon; board columns side by side;
  closed rows one tap away; autosave from the record sheet; Done; a new record; a deep link.
Pages and areas: home is search first, with pinned and recent; areas in a sidebar from 900 px and a drawer
on the phone; an area lists its tables and pages; a page reads in Newsreader, edits as markdown and autosaves;
a new page is kept once anything is written, as New page until named (HORD-96).
"""
import json, os, socket, subprocess, sys, threading, http.server, functools, re, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright
from playwright.sync_api import Browser, Page

# On some browser builds a full-page screenshot switches touch emulation off until the next navigation (local
# Chrome 158 with Playwright 1.63, 18 Dec 2026; CI's Headless Shell 161 with Playwright 1.66 keeps it). The page
# then reports a fine, hovering pointer and lays a phone out like a desktop, so later checks measured 24px folds
# and tickboxes and a ⋯ on gallery cards that a real phone never shows (HORD-120, HORD-121).
# So after a full-page shot in a touch context, switch touch back on, but only if the shot lost it: on a build
# that keeps it, switching it on again through CDP is what turns the pointer fine.
# The context says whether it has touch (the page can't: after the switch, navigator.maxTouchPoints reads 0).
_new_context = Browser.new_context
def _new_context_noting_touch(self, *args, **kwargs):
    ctx = _new_context(self, *args, **kwargs)
    ctx.hord_touch = bool(kwargs.get("has_touch"))
    return ctx
Browser.new_context = _new_context_noting_touch
_screenshot = Page.screenshot
FINE = "matchMedia('(pointer: fine)').matches"
def _screenshot_keeping_touch(self, *args, **kwargs):
    watch = kwargs.get("full_page") and getattr(self.context, "hord_touch", False) and not self.evaluate(FINE)
    out = _screenshot(self, *args, **kwargs)
    if watch and self.evaluate(FINE):  # the shot lost touch
        cdp = self.context.new_cdp_session(self)
        cdp.send("Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 1})
        cdp.detach()
    return out
Page.screenshot = _screenshot_keeping_touch

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
DIST = APP / "dist"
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
PAGE1 = "00000000-0000-4000-9000-000000000001"

# (title, status, project, due, last touched, extra)
ROWS = [
    ("Sketch the lantern bracket for the porch", "Parked", "Home & family", None, "2026-11-02", {}),
    ("Send the revised quote to the bakery", "Parked", "Consultancy", "2026-12-06", "2026-12-01", {"pomodoros": 0}),
    ("Read chapter four of the grammar and note the new endings", "Parked", "Latin", "2026-12-11", "2026-12-08", {}),
    ("Draft the opening paragraph for the river essay", "Parked", "Other", None, "2026-12-07", {}),
    ("Collect three reference maps for the coast", "Parked", "Lurûn", "2027-01-20", "2026-10-15", {}),
    ("Rewrite the onboarding screen copy with a much longer title that has to wrap over several lines on a small phone", "Doing", "Paideia", None, "2026-12-08", {"resume_note": "Stopped at the second screen.\nFind it: onboarding copy wrap\nSee <mention url=\"https://app.notion.com/p/413d9194805d81f5a647e91b7b11a5c7\">the old copy guide</mention> and https://example.com/a/very/long/address/without/any/spaces/that/must/break/on/a/small/phone/0123456789abcdef",
        "notion_link": "https://app.notion.com/p/413d9194805d81f5a647e91b7b11a5c7413d9194805d81f5a647e91b7b11a5c7"}),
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
  const col = { id: "c-parked", slug: "parked-actions", name: "Parked actions", description: "", icon: "push-pin", schema, records: seed.length };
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
      else if (p.type === "relation") { const l = (r.props[p.key] || []).map((id) => recs.find((x) => x.id === id)).filter(Boolean); if (l.length) properties[p.name] = l.map((x) => ({ id: x.id, title: x.title })); }
      else if (p.type === "rollup") {
        const l = (r.props[p.via] || []).map((id) => recs.find((x) => x.id === id)).filter(Boolean).map((x) => (p.prop === "title" ? x.title : x.props[p.prop])).filter((v) => v != null);
        const v = p.calc === "count_all" ? l.length : p.calc === "earliest" ? (l.sort()[0] ?? null) : l.length ? l : null;
        if (v !== null) properties[p.name] = v;
      }
      else if (p.type === "formula") {
        // HORD-105: the fake works a formula out with the browser itself, each prop("Name") swapped for its value.
        try { const src = p.formula.replace(/prop\("([^"]+)"\)/g, (_, n) => { const d = schema.find((x) => x.name === n); return JSON.stringify(d?.type === "title" ? r.title : r.props[d?.key] ?? null); });
          const v = Function(`return (${src})`)(); if (v !== null && v !== undefined) properties[p.name] = v; } catch { /* left empty, as the server does */ }
      }
      else if (r.props[p.key] !== undefined && r.props[p.key] !== null) properties[p.name] = r.props[p.key];
    }
    return { id: r.id, collection: "parked-actions", title: r.title, properties, body: r.body, link: "/r/" + r.id };
  };
  const groupOf = (s) => schema[2].options.find((o) => o.name === s)?.group;
  const keyOf = (k) => (schema.find((p) => p.key === k || p.name === k) || {}).key || k;
  const calls = [];
  window.__HORD_CALLS__ = calls;
  let n = 900;
  const areas = [
    { slug: "work", name: "Work", icon: "briefcase" }, { slug: "lurun", name: "Lurûn", icon: "mountains" },
    { slug: "hord", name: "Hord", icon: "diamond" }, { slug: "scratch", name: "Scratch", icon: "flask" }];
  const pid = (n) => "00000000-0000-4000-9000-" + String(n).padStart(12, "0");
  const pages = [
    { id: pid(1), area: "work", parent: null, title: "Lessons from the course", pinned: true, updated_at: "2026-12-08T10:00:00Z", created_at: "2026-12-01T10:00:00Z",
      body: "## Why this matters\n\nA calm page for **long reading**, kept to read again.\n\n- One point\n- Another point\n\n> A quoted line.\n\n| Week | Topic |\n| --- | --- |\n| 1 | Framing |\n\n```\npending → stage-1-done → stage-2-done → stage-3-done → stage-4-done → published\n```\n\nIt runs from `scripts/ingestion/prospect_pipeline_runner_with_a_long_name.py` each night.\n\nSee [the first lesson](/r/" + pid(2) + ")." },
    { id: pid(2), area: "work", parent: pid(1), title: "Lesson one: framing the problem", pinned: false, updated_at: "2026-12-07T10:00:00Z", created_at: "2026-12-01T10:00:00Z", body: "Start with the person, not the screen.\n\n[Parked actions](/c/parked-actions)" },
    { id: pid(3), area: "scratch", parent: null, title: "A scratch page", pinned: false, updated_at: "2026-12-07T10:00:00Z", created_at: "2026-12-01T10:00:00Z", body: "" },
  ];
  const pageOut = (p) => ({ id: p.id, collection: null, area: p.area, title: p.title, body: p.body, properties: {}, link: "/r/" + p.id, icon: p.icon ?? null, cover: p.cover ?? null,
    pinned: p.pinned, created_at: p.created_at, updated_at: p.updated_at,
    area_name: areas.find((a) => a.slug === p.area).name, area_icon: areas.find((a) => a.slug === p.area).icon,
    parent: p.parent ? { id: p.parent, title: pages.find((x) => x.id === p.parent).title } : null,
    parents: p.parent ? [{ id: p.parent, title: pages.find((x) => x.id === p.parent).title }] : [],
    children: pages.filter((k) => k.parent === p.id).map((k) => ({ id: k.id, title: k.title, icon: k.icon ?? null, children: pages.filter((g) => g.parent === k.id).length })),
    linked_from: pages.filter((k) => k.id !== p.id && (k.body ?? "").includes("/r/" + p.id))
      .map((k) => ({ id: k.id, title: k.title, icon: k.icon ?? null, kind: "page", where: areas.find((a) => a.slug === k.area).name })) });
  const photo = (i) => "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1000"><rect width="800" height="1000" fill="hsl(${i * 47} 45%% 45%%)"/><circle cx="400" cy="${200 + i * 20}" r="180" fill="hsl(${i * 47 + 160} 50%% 70%%)"/></svg>`);
  let colPinned = true;
  const movedRows = [];
  const shelfState = {}, summaries = { work: "Lessons, reviews and the roles in play." };
  let template = "", summariesOn = false;
  // HORD-104: Claude's summary of one row, shown only while the table has summaries on.
  const rowSummary = { gist: "The bracket needs two fixings and a drip edge, and brass will outlast steel by the sea.", next_step: "Measure the porch post before ordering.", hidden: false, written_at: "2026-12-08T07:00:00Z", stale: true };
  const outline = () => ({
    areas: areas.map((a) => ({ ...a, collections: a.made ?? [], pages: pages.filter((p) => p.area === a.slug && !p.parent)
      .map((p) => ({ id: p.id, title: p.title, children: pages.filter((k) => k.parent === p.id).length })) })),
    loose: [{ ...col, pinned: colPinned, views }, scratch],
    pinned: [...(colPinned ? [{ kind: "collection", id: "parked-actions", title: "Parked actions", icon: "push-pin" }] : []),
      ...pages.filter((p) => p.pinned).map((p) => ({ kind: "page", id: p.id, title: p.title, icon: p.icon ?? null, where: "Work" }))] });
  let pn = 900, bn = 0;
  const bin = [];
  // HORD-113: earlier versions, kept on every change of title or text (the real trigger keeps one per 10 minutes).
  const versions = []; let vn = 0;
  const keepVersion = (x, b) => { if ((b.title !== undefined && b.title !== x.title) || (b.body !== undefined && b.body !== x.body))
    versions.push({ id: String(++vn), record_id: x.id, title: x.title, body: x.body ?? "", saved_at: "2026-12-0" + Math.min(9, vn) + "T10:00:00Z" }); };
  // HORD-144: review notes. Claude's note beside a passage of the first page, one on a row, and one whose passage has gone.
  const notes = [
    { id: "n-1", record_id: pid(1), parent_id: null, quote: "long reading", text: "Long reading or slow reading? The next line says kept to read again, so slow may be the truer word.", author: "claude", created_at: "2026-12-08T11:00:00Z", resolved_at: null },
    { id: "n-2", record_id: pid(1), parent_id: null, quote: "A quoted line.", text: "Whose line is this? A name under it would help when you come back.", author: "claude", created_at: "2026-12-08T11:05:00Z", resolved_at: null },
    { id: "n-3", record_id: pid(1), parent_id: "n-1", quote: null, text: "Slow, I think. Leave it for now.", author: "keith", created_at: "2026-12-08T12:00:00Z", resolved_at: null },
    { id: "n-4", record_id: recs[1].id, parent_id: null, quote: "the old plumber's number", text: "This row named a number that isn't in it any more.", author: "claude", created_at: "2026-12-08T11:10:00Z", resolved_at: null },
  ];
  let nn = 10;
  const threadsOf = (id, body) => notes.filter((t) => t.record_id === id && !t.parent_id && !t.resolved_at).map(({ record_id, parent_id, ...t }) => ({ ...t,
    detached: !(body ?? "").includes(t.quote), replies: notes.filter((r) => r.parent_id === t.id).map(({ id, text, author, created_at }) => ({ id, text, author, created_at })) }));
  window.__HORD_TEST__ = { today: "%(today)s", api: async (action, b) => {
    calls.push({ action, ...b });
    await new Promise((r) => setTimeout(r, 20));
    if (window.__HORD_FAIL__ === action) { window.__HORD_FAIL__ = null; throw new TypeError("Failed to fetch"); }
    // HORD-139: a server refusal, in its own words, once.
    if (window.__HORD_REFUSE__ && window.__HORD_REFUSE__[0] === action) { const m = window.__HORD_REFUSE__[1]; window.__HORD_REFUSE__ = null; throw new Error(m); }
    if (action === "collections") return [col, scratch];
    if (action === "collection") return { ...col, views, template, summaries: summariesOn };
    if (action === "outline") return outline();
    if (action === "summaries") { summariesOn = b.on; return { collection: b.collection, summaries: b.on, long_rows: 3, ready: true }; }
    if (action === "hide_summary") { rowSummary.hidden = b.hidden !== false; return { id: b.id, summary: { ...rowSummary } }; }
    if (action === "link_facts") return { image: "https://img.test/lantern.jpg", price: 24.5 };
    if (action === "fetch") {
      const pg = pages.find((x) => x.id === b.id); if (pg) return { ...pageOut(pg), notes: threadsOf(pg.id, pg.body) };
      const r = recs.find((x) => x.id === b.id); if (!r) throw new Error("Record not found.");
      return { ...out(r), pinned: !!r.pinned, notes: threadsOf(r.id, r.body), summary: summariesOn && r.id === recs[0].id ? { ...rowSummary } : null, linked_from: pages.filter((k) => (k.body ?? "").includes("/r/" + r.id))
        .map((k) => ({ id: k.id, title: k.title, icon: k.icon ?? null, kind: "page", where: areas.find((a) => a.slug === k.area).name })) }; }
    if (action === "discard") { const i = recs.findIndex((x) => x.id === b.id); if (i >= 0) recs.splice(i, 1); return { deleted: b.id }; }
    // HORD-68: delete moves a row, a page (with the pages inside it) or a table to the bin; restore brings it back.
    if (action === "delete") {
      const id = "00000000-0000-4000-b000-" + String(++bn).padStart(12, "0"), at = new Date().toISOString();
      if (b.collection) { bin.push({ id, kind: "table", title: "Parked actions", deleted_at: at, count: recs.length, table_name: "Parked actions" }); return { binned: id, kind: "table", rows: recs.length }; }
      const ri = recs.findIndex((x) => x.id === b.id);
      if (ri >= 0) { const [r] = recs.splice(ri, 1); bin.push({ id, kind: "row", title: r.title, deleted_at: at, count: 1, table_name: "Parked actions", keep: [r] }); return { binned: id, kind: "row", inside: 0 }; }
      const tree = (pid) => [pid, ...pages.filter((k) => k.parent === pid).flatMap((k) => tree(k.id))];
      const ids = tree(b.id), gone = pages.filter((x) => ids.includes(x.id));
      if (!gone.length) throw new Error("Record not found.");
      for (const g of gone) pages.splice(pages.indexOf(g), 1);
      bin.push({ id, kind: "page", title: gone[0].title, deleted_at: at, count: gone.length, area_name: areas.find((a) => a.slug === gone[0].area).name, keep: gone });
      return { binned: id, kind: "page", inside: gone.length - 1 };
    }
    if (action === "bin") return [...bin].reverse().map(({ keep, ...x }) => x);
    if (action === "restore") {
      const i = bin.findIndex((x) => x.id === b.bin); if (i < 0) throw new Error("That's no longer in the bin.");
      const [x] = bin.splice(i, 1);
      if (x.kind === "table") return { restored: "table", collection: "parked-actions" };
      if (x.kind === "row") { recs.push(...x.keep); return { restored: "row", id: x.keep[0].id, collection: "parked-actions" }; }
      pages.push(...x.keep); return { restored: "page", id: x.keep[0].id, collection: null };
    }
    if (action === "add_note") {
      const t = { id: "n-" + ++nn, record_id: b.id, parent_id: null, quote: b.quote, text: b.text, author: "keith", created_at: new Date().toISOString(), resolved_at: null };
      notes.push(t); return { id: t.id, record: b.id, quote: t.quote, text: t.text, author: t.author, created_at: t.created_at, replies: [] };
    }
    if (action === "reply_note") {
      const t = notes.find((x) => x.id === b.note && !x.parent_id); if (!t) throw new Error("No note with that id.");
      t.resolved_at = null;
      const r = { id: "n-" + ++nn, record_id: t.record_id, parent_id: t.id, quote: null, text: b.text, author: "keith", created_at: new Date().toISOString(), resolved_at: null };
      notes.push(r); return { note: t.id, id: r.id, text: r.text, author: r.author, created_at: r.created_at };
    }
    if (action === "resolve_note") {
      const t = notes.find((x) => x.id === b.note && !x.parent_id); if (!t) throw new Error("No note with that id.");
      t.resolved_at = b.reopen ? null : new Date().toISOString(); return { note: t.id, resolved: !b.reopen };
    }
    if (action === "versions") return { id: b.id, versions: versions.filter((v) => v.record_id === b.id).reverse().map(({ body, ...v }) => ({ ...v, chars: body.length })) };
    if (action === "version") { const v = versions.find((x) => x.id === b.version && x.record_id === b.id); if (!v) throw new Error("That version isn't kept any more."); return v; }
    if (action === "restore_version") {
      const v = versions.find((x) => x.id === b.version && x.record_id === b.id);
      const x = pages.find((k) => k.id === b.id) || recs.find((k) => k.id === b.id);
      versions.push({ id: String(++vn), record_id: x.id, title: x.title, body: x.body ?? "", saved_at: "2026-12-09T11:00:00Z" });
      x.title = v.title || x.title; x.body = v.body;
      return pages.includes(x) ? pageOut(x) : out(x);
    }
    if (action === "mentions") {
      const me = pages.find((x) => x.id === b.id) || recs.find((x) => x.id === b.id); const t = (me && me.title || "").toLowerCase();
      if (t.length < 4) return { rows: [] };
      return { rows: pages.filter((k) => k.id !== b.id && (k.body ?? "").toLowerCase().includes(t) && !(k.body ?? "").includes("/r/" + b.id))
        .map((k) => ({ id: k.id, title: k.title, icon: k.icon ?? null, kind: "page", where: areas.find((a) => a.slug === k.area).name })) };
    }
    if (action === "search") {
      const ws = b.query.toLowerCase().split(/\s+/).filter(Boolean);
      const hit = (t) => ws.every((w) => t.toLowerCase().includes(w));
      const snip = (p) => { if (hit(p.title)) return undefined; const i = p.body.toLowerCase().indexOf(ws[0]); return i < 0 ? undefined : p.body.slice(Math.max(0, i - 20), i + 40); };
      return { rows: [...pages.filter((p) => hit(p.title + " " + p.body)).map((p) => ({ id: p.id, title: p.title, collection: null, area: p.area, snippet: snip(p) })),
        ...recs.filter((r) => hit(r.title)).map((r) => ({ ...out(r), body: undefined }))] };
    }
    if (action === "create_page") {
      const parent = b.parent ? pages.find((x) => x.id === b.parent) : null;
      const p = { id: pid(++pn), area: parent ? parent.area : b.area, parent: parent ? parent.id : null, title: b.title, body: b.body || "",
        pinned: false, created_at: "%(today)sT12:00:00Z", updated_at: "%(today)sT12:00:00Z" };
      pages.push(p); return pageOut(p);
    }
    if (action === "create_collection") {
      const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      areas.find((a) => a.slug === b.area).made = [{ slug, name: b.name, icon: b.shape === "tasks" ? "check-square" : "table", records: 0, area: b.area, views: [] }];
      const schema = [{ key: "title", name: b.title_name || "Name", type: "title" }, ...(b.columns || []).map((c, i) => ({ key: "c" + i, name: c.name, type: c.type }))];
      return { slug, name: b.name, area: b.area, schema };
    }
    if (action === "column") {
      const p = schema.find((x) => x.key === b.key);
      if (b.op === "icon") { const p = schema.find((x) => x.key === b.key); if (b.icon) p.icon = b.icon; else delete p.icon; return { column: p }; }
      if (b.op === "calc") { const v = views.find((x) => x.id === b.view); const c = { ...(v.config.calc || {}) }; delete c[b.key]; if (b.calc) c[b.key] = b.calc; v.config.calc = c; return { calc: c }; }
      if (b.op === "wrap" && b.key === "title") { const v = views.find((x) => x.id === b.view); v.config.title_line = b.on === false; return { title_line: v.config.title_line }; }
      if (b.op === "wrap") { const v = views.find((x) => x.id === b.view); const now = (v.config.wrap || []).filter((k) => k !== b.key); v.config.wrap = b.on === false ? now : [...now, b.key]; return { wrap: v.config.wrap }; }
      if (b.op === "infobox") { if (b.on === false) delete p.infobox; else p.infobox = true; return { column: p }; }
      if (b.op === "describe") { if (b.description) p.description = b.description; else delete p.description; return { column: p }; }
      if (b.op === "add" && b.type === "relation") {
        const key = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), def = { key, name: b.name, type: "relation", to: "c-parked" };
        schema.push(def);
        for (const v of views) if (v.config.columns) v.config.columns.push(key);
        if (b.both) { const back = { key: (b.back_name || "Back").toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: b.back_name || "Back", type: "relation", to: "c-parked", back: key };
          def.back = back.key; schema.push(back); for (const v of views) if (v.config.columns) v.config.columns.push(back.key); }
        return { column: def };
      }
      if (b.op === "add" && b.type === "formula") {
        const def = { key: b.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: b.name, type: "formula", formula: b.formula };
        schema.push(def); for (const v of views) if (v.config.columns) v.config.columns.push(def.key);
        return { column: def };
      }
      if (b.op === "formula") { p.formula = b.formula; return { column: p }; }
      if (b.op === "add" && b.type === "rollup") {
        const def = { key: b.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: b.name, type: "rollup", via: b.via, prop: b.prop, calc: b.calc };
        schema.push(def); for (const v of views) if (v.config.columns) v.config.columns.push(def.key);
        return { column: def };
      }
      if (b.op === "add") {
        // HORD-146: a taken name is numbered, and the reply says so.
        let name = b.name, said; for (let i = 2; schema.some((x) => x.name.toLowerCase() === name.toLowerCase()); i++) name = `${b.name} ${i}`;
        if (name !== b.name) said = `There was already a column called ${b.name}, so this one is ${name}.`;
        b = { ...b, name };
        const def = { key: b.name.toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: b.name, type: b.type, ...(b.options ? { options: b.options.map((o) => ({ name: o })) } : {}) };
        const at = b.beside ? schema.findIndex((x) => x.key === b.beside) : -1;
        schema.splice(at < 0 ? schema.length : b.side === "left" ? at : at + 1, 0, def);
        for (const v of views) if (v.config.columns) { const i = v.config.columns.indexOf(b.beside); v.config.columns.splice(i < 0 ? v.config.columns.length : b.side === "left" ? i : i + 1, 0, def.key); }
        return { ...(said ? { said } : {}), column: def };
      }
      if (b.op === "rename") { p.name = b.name; return { column: p }; }
      if (b.op === "option") { if (!p.options.some((o) => o.name === b.name)) p.options.push({ name: b.name, ...(b.group ? { group: b.group } : {}) }); return { column: p, option: b.name }; }
      // HORD-141: delete a column and put it back; take an option off and put it back.
      if (b.op === "delete") {
        const index = schema.indexOf(p), values = recs.filter((r) => r.props[p.key] !== undefined).map((r) => [r.id, r.props[p.key]]);
        schema.splice(index, 1); for (const r of recs) delete r.props[p.key];
        const vs = views.map((v) => [v.id, JSON.parse(JSON.stringify(v.config))]);
        const keep = (f) => (Array.isArray(f?.any) ? ((a) => (a.length ? { ...f, any: a } : null))(f.any.map(keep).filter(Boolean)) : f?.key === p.key ? null : f);
        for (const v of views) {
          const c = v.config;
          if (c.columns) c.columns = c.columns.filter((k) => k !== p.key);
          if (Array.isArray(c.filter)) c.filter = c.filter.map(keep).filter(Boolean);
          if (Array.isArray(c.sort)) c.sort = c.sort.filter((x) => x.key !== p.key);
          if (c.group_by === p.key) { delete c.group_by; delete c.group_order; }
        }
        return { deleted: p.key, name: p.name, removed: values.length, undo: { def: p, index, values, views: vs } };
      }
      if (b.op === "restore") {
        const u = b.undo; schema.splice(u.index, 0, u.def);
        for (const [id, v] of u.values) recs.find((r) => r.id === id).props[u.def.key] = v;
        for (const [id, cfg] of u.views) views.find((v) => v.id === id).config = cfg;
        return { column: u.def, restored: u.values.length };
      }
      if (b.op === "option_remove") {
        const o = p.options.find((x) => x.name === b.name), index = p.options.indexOf(o);
        const rows = recs.filter((r) => r.props[p.key] === b.name).map((r) => r.id);
        p.options = p.options.filter((x) => x !== o);
        // HORD-148: a status's rows move to the next option in its group, or to where new rows start.
        const to = p.type === "status" && rows.length ? (p.options.find((x) => x.group === o.group) ?? p.options[0]).name : undefined;
        for (const r of recs) if (r.props[p.key] === b.name) { if (to) r.props[p.key] = to; else delete r.props[p.key]; }
        return { column: p, removed: rows.length, to, undo: { option: o, index, rows } };
      }
      if (b.op === "option_restore") {
        p.options.splice(b.undo.index, 0, b.undo.option);
        for (const id of b.undo.rows) recs.find((r) => r.id === id).props[p.key] = b.undo.option.name;
        return { column: p, restored: b.undo.rows.length };
      }
      if (b.op === "option_order") { p.options = b.names.map((n) => p.options.find((o) => o.name === n)); return { column: p }; }
      if (b.op === "option_group") { p.options.find((o) => o.name === b.name).group = b.group; if (b.names) p.options = b.names.map((n) => p.options.find((o) => o.name === n)); return { column: p }; }
      if (b.op === "option_start") { p.start = b.name; return { column: p }; }
      if (b.op === "option_tint") { p.options.find((o) => o.name === b.name).tint = b.tint; return { column: p }; }
      if (b.op === "option_rename") {
        if (p.start === b.name) p.start = b.to;
        p.options.find((o) => o.name === b.name).name = b.to;
        for (const r of recs) { const v = r.props[p.key]; if (v === b.name) r.props[p.key] = b.to; else if (Array.isArray(v)) r.props[p.key] = v.map((n) => (n === b.name ? b.to : n)); }
        return { column: p, from: b.name, to: b.to };
      }
      if (b.op === "order") { const v = views.find((x) => x.id === b.view); v.config.columns = [...b.columns]; return { columns: v.config.columns }; }
      if (b.op === "width") {
        const v = views.find((x) => x.id === b.view), w = { ...(v.config.widths ?? {}) };
        if (b.width == null) delete w[b.key]; else w[b.key] = Math.min(640, Math.max(80, Math.round(b.width)));
        v.config.widths = w; return { widths: w };
      }
      if (b.op === "move") {
        const v = views.find((x) => x.id === b.view);
        const cols = [...(v.config.columns ?? schema.map((x) => x.key))], i = cols.indexOf(b.key), j = b.side === "left" ? i - 1 : i + 1;
        if (j < 1 || j >= cols.length) throw new Error("Can't move further.");
        [cols[i], cols[j]] = [cols[j], cols[i]]; v.config.columns = cols; return { columns: cols };
      }
      if (b.op === "hide" || b.op === "show") {
        const v = views.find((x) => x.id === b.view);
        const cols = (v.config.columns ?? schema.map((x) => x.key)).filter((k) => k !== b.key);
        if (b.op === "show") cols.push(b.key);
        v.config.columns = schema.map((x) => x.key).filter((k) => cols.includes(k));
        return { columns: v.config.columns };
      }
      if (b.op === "retype") {
        const vals = recs.map((r) => r.props[b.key]).filter((x) => x !== undefined && x !== null && x !== "");
        const fits = (x) => b.type === "number" ? Number.isFinite(Number(x)) : b.type === "date" ? /^\d{4}-\d{2}-\d{2}$/.test(x) : true;
        const keep = vals.filter(fits).length, lose = vals.length - keep;
        if (!b.confirm) return { keep, lose, dry_run: true };
        for (const r of recs) if (r.props[b.key] !== undefined && !fits(r.props[b.key])) delete r.props[b.key];
        p.type = b.type; delete p.options;
        return { column: p, keep, lose };
      }
      throw new Error("Unknown column op.");
    }
    if (action === "view") {
      if (b.op === "create" && (!b.name || !b.name.trim())) throw new Error("A view needs a name.");
      const cfg = { ...(b.filter !== undefined ? { filter: b.filter } : {}), ...(b.sort !== undefined ? { sort: b.sort } : {}), ...(b.group_by ? { group_by: b.group_by } : {}),
        ...(b.open_as === "centre" ? { open_as: "centre" } : {}), ...(b.date_by ? { date_by: b.date_by } : {}), ...(b.cover ? { cover: b.cover } : {}),
        ...(b.card_show ? { card_show: b.card_show } : {}), ...(b.card_size && b.card_size !== "medium" ? { card_size: b.card_size } : {}) };
      if (b.op === "create") {
        const v = { id: "v-" + (views.length + 1), name: b.name, kind: b.kind, position: views.length, config: cfg };
        views.push(v); return v;
      }
      if (b.op === "duplicate") {
        const at = views.findIndex((x) => x.id === b.view), src = views[at];
        const v = { id: "v-copy-" + views.length, name: src.name + " copy", kind: src.kind, config: JSON.parse(JSON.stringify(src.config)) };
        views.splice(at + 1, 0, v); views.forEach((x, i) => (x.position = i)); return v;
      }
      if (b.op === "remove") {
        if (views.length < 2) throw new Error("A table keeps at least one view.");
        const at = views.findIndex((x) => x.id === b.view); const [v] = views.splice(at, 1);
        views.forEach((x, i) => (x.position = i)); return v;
      }
      if (b.op === "restore") {
        const v = { id: b.view, name: b.name, kind: b.kind, config: b.config };
        views.splice(b.position, 0, v); views.forEach((x, i) => (x.position = i)); return v;
      }
      const v = views.find((x) => x.id === b.view);
      const keep = v.config.group_by === b.group_by ? { group_order: v.config.group_order } : {};
      Object.assign(v, { name: b.name ?? v.name, kind: b.kind ?? v.kind, config: { ...v.config, ...cfg, ...(b.group_by !== undefined ? keep : {}) } });
      if (b.group_by === null || b.group_by === "") { v.config.group_by = null; delete v.config.group_order; } // HORD-92: kept as an explicit none
      if (b.freeze_title !== undefined) { if (b.freeze_title) v.config.freeze_title = true; else delete v.config.freeze_title; }
      for (const k of ["cover", "card_show"]) if (b[k] === null) delete v.config[k]; // HORD-149
      if (b.card_size === "medium") delete v.config.card_size;
      if (b.open_as === "side" || b.open_as === null) delete v.config.open_as;
      return v;
    }
    if (action === "set_icon") {
      if (b.id) { const pg = pages.find((x) => x.id === b.id); pg.icon = b.icon; return { id: b.id, icon: b.icon }; }
      if (b.area) { areas.find((a) => a.slug === b.area).icon = b.icon; return { area: b.area, icon: b.icon }; }
      col.icon = b.icon; return { collection: col.slug, icon: b.icon };
    }
    // HORD-131: pictures from Hopper, drawn here; "broken" is one whose address has lapsed.
    if (action === "cover_pictures") {
      const all = Array.from({ length: 30 }, (_, i) => ({ id: "10000000-0000-4000-8000-" + String(i).padStart(12, "0"), thumb: photo(i), label: i %% 2 ? "Garden wall " + i : "Blue tiles " + i }))
        .filter((x) => x.label.toLowerCase().includes((b.q || "").toLowerCase()));
      return { pictures: all.slice(b.offset, b.offset + 24), ...(all.length > b.offset + 24 ? { next_offset: b.offset + 24 } : {}) };
    }
    if (action === "set_cover") {
      const pg = pages.find((x) => x.id === b.id), i = b.image && Number(b.image.slice(-4));
      pg.cover = b.image ? { from: "hopper", image: b.image, note: b.image, y: b.y ?? 50, url: i === 3 ? "/no-such-picture.jpg" : photo(i) } : null;
      return { id: b.id, cover: pg.cover };
    }
    if (action === "move_row") {
      if (!b.confirm) { const r = recs.find((x) => x.id === b.id); return { id: b.id, to: b.to, keep: ["Status"], drop: [{ name: "Project", value: r.props.project ?? "Home" }], dry_run: true }; }
      if (b.to === "parked-actions") { const r = movedRows.pop(); recs.push(r); return { id: r.id, collection: b.to, title: r.title, properties: {}, from: { collection: "scratch", props: {}, num: 1 }, dropped: [] }; }
      const i = recs.findIndex((x) => x.id === b.id), [r] = recs.splice(i, 1); movedRows.push(r);
      return { id: r.id, collection: b.to, title: r.title, properties: {}, from: { collection: "parked-actions", props: r.props, num: 9 }, dropped: [{ name: "Project", value: "Home" }] };
    }
    if (action === "pin" && b.id === "parked-actions") { colPinned = b.pinned; return { id: b.id, pinned: b.pinned }; }
    if (action === "move") {
      const pg = pages.find((x) => x.id === b.id);
      if (!pg) return { collection: b.id, area: b.area ?? null };
      if (b.parent) { const par = pages.find((x) => x.id === b.parent); pg.parent = par.id; pg.area = par.area; }
      else { pg.parent = null; if (b.area) pg.area = b.area; }
      return pageOut(pg);
    }
    if (action === "pin") { const pg = pages.find((x) => x.id === b.id); if (pg) pg.pinned = b.pinned; const r = recs.find((x) => x.id === b.id); if (r) r.pinned = b.pinned; return { id: b.id, pinned: b.pinned }; }
    if (action === "query") {
      const test = (r, f) => f.any ? f.any.some((g) => test(r, g))
        : f.op === "group_is" ? groupOf(r.props.status) === f.value : f.op === "group_is_not" ? groupOf(r.props.status) !== f.value
          : f.op === "is" ? r.props[keyOf(f.key)] === f.value : f.op === "is_not" ? r.props[keyOf(f.key)] !== f.value
          : f.op === "in" ? f.value.includes(r.props[keyOf(f.key)]) : f.op === "not_in" ? !f.value.includes(r.props[keyOf(f.key)])
          : f.op === "has_any" ? f.value.some((t) => (r.props[keyOf(f.key)] || []).includes(t)) : f.op === "has_all" ? f.value.every((t) => (r.props[keyOf(f.key)] || []).includes(t))
          : f.op === "contains" || f.op === "not_contains" ? String(keyOf(f.key) === "title" ? r.title : r.props[keyOf(f.key)] ?? "").toLowerCase().includes(f.value.toLowerCase()) === (f.op === "contains") : true;
      let rows = recs.filter((r) => (b.filter || []).every((f) => test(r, f)));
      rows.sort((a, c) => a.updated_at < c.updated_at ? -1 : 1);
      if (b.sort && b.sort[0] && b.sort[0].dir === "desc") rows.reverse();
      const off = b.offset || 0, lim = b.limit || 50, page = rows.slice(off, off + lim);
      return { total: rows.length, rows: page.map((r) => { const m = b.text_picture && (r.body || "").match(/!\[[^\]]*\]\(([^)]+)\)/); return m ? { ...out(r), picture: m[1] } : out(r); }), ...(off + page.length < rows.length ? { next_offset: off + page.length } : {}) };
    }
    if (action === "update" && pages.find((x) => x.id === b.id)) {
      const pg = pages.find((x) => x.id === b.id);
      keepVersion(pg, b);
      if (b.title !== undefined) pg.title = b.title;
      if (b.body !== undefined) pg.body = b.body;
      pg.updated_at = "%(today)sT12:00:00Z";
      return pageOut(pg);
    }
    if (action === "update") {
      const r = recs.find((x) => x.id === b.id);
      keepVersion(r, b);
      if (b.title !== undefined) r.title = b.title;
      if (b.body !== undefined) r.body = b.body;
      for (const [k, v0] of Object.entries(b.properties || {})) {
        const p = schema.find((x) => x.key === keyOf(k)), v = p && p.type === "relation" && Array.isArray(v0) ? v0.map((x) => x.id || x) : v0;
        if (p && p.type === "relation" && p.back) {
          const was = r.props[p.key] || [], now = v || [];
          for (const id of now) if (!was.includes(id)) { const t = recs.find((x) => x.id === id); t.props[p.back] = [...(t.props[p.back] || []), r.id]; }
          for (const id of was) if (!now.includes(id)) { const t = recs.find((x) => x.id === id); t.props[p.back] = (t.props[p.back] || []).filter((x) => x !== r.id); }
        }
        if (v === null) delete r.props[keyOf(k)]; else r.props[keyOf(k)] = v;
      }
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
    // HORD-67: the Kindle import. A book called "Known" is on the shelf; a highlight is new until it has been kept.
    if (action === "kindle") {
      const got = (window.__KINDLE__ ??= new Set());
      return { books: b.books.map((k) => {
        const refs = k.marks.map((m) => k.asin + m.loc + (m.text || m.note)), fresh = refs.filter((r) => !got.has(r));
        const known = k.title.startsWith("Known") || got.has(k.asin);
        if (!b.dry) { refs.forEach((r) => got.add(r)); got.add(k.asin); }
        return { asin: k.asin, title: k.title, book: known ? { id: "x", title: "Known" } : null, made: !known, added: fresh.length, had: refs.length - fresh.length };
      }) };
    }
    if (action === "home" || action === "shelf" || action === "suggested") {
      const where = (p) => areas.find((a) => a.slug === p.area).name;
      // Mirrors excerpt() in supabase/functions/_shared/shelves.ts: list items kept apart with " · ", cut on a whole word.
      const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
      const excerptOf = (body, max) => {
        let plain = "", prevItem = false;
        for (const raw of String(body ?? "").replace(/^#{1,6}\s.*$/gm, "").split("\n")) {
          const item = ITEM.test(raw);
          const line = raw.replace(ITEM, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]+/g, "")
            .replace(/^[#>\-+]+\s*/, "").replace(/[|]+/g, " ").replace(/\s+/g, " ").trim();
          if (!line) continue;
          if (plain) plain += (item || prevItem) && !(item && plain.endsWith(":")) ? " · " : " ";
          plain += line; prevItem = item;
        }
        if (plain.length <= max) return plain;
        const cut = plain.lastIndexOf(" ", max);
        return plain.slice(0, cut > max / 2 ? cut : max).replace(/[\s·,;:–-]+$/, "") + "…";
      };
      const pageItem = (p) => ({ kind: "page", id: p.id, title: p.title, excerpt: excerptOf(p.body, 80), where: where(p), icon: p.icon ?? null, updated_at: p.updated_at });
      const table = { kind: "table", id: "parked-actions", title: "Parked actions", excerpt: "", where: null, icon: "push-pin", updated_at: "%(today)sT09:00:00Z",
        rows: recs.length, new_today: 1, row_titles: recs.slice(0, 4).map((r) => r.title) };
      const live = pages.filter((p) => p.area !== "scratch");
      const shelfOf = (key) => {
        if (key === "pinned") { const items = [...(colPinned ? [table] : []), ...live.filter((p) => p.pinned).map(pageItem)]; return { key, title: "Pinned", kind: "kept", items, total: items.length }; }
        if (key === "mentions:Mil Beluir") { const items = live.map(pageItem); return { key, title: "Pages that mention Mil Beluir", kind: shelfState[key] === "kept" ? "kept" : "suggested", items, total: items.length }; }
        throw new Error("Unknown shelf " + key);
      };
      if (action === "shelf") return { ...shelfOf(b.shelf), state: shelfState[b.shelf] ?? null };
      const mil = shelfState["mentions:Mil Beluir"], named = mil === "hidden" ? [] : [shelfOf("mentions:Mil Beluir")];
      if (action === "suggested") return { shelves: mil === "kept" ? [] : named };
      const shelves = [shelfOf("pinned"), ...(b.quick && mil !== "kept" ? [] : named)]; // quick: the suggested come on their own
      return { areas: areas.filter((a) => a.slug !== "scratch").map((a) => ({ slug: a.slug, summary: summaries[a.slug] ?? "", pages: pages.filter((p) => p.area === a.slug).length, tables: (a.made ?? []).length })),
        shelves, recent: [{ ...table, area: null, change: "3 rows edited" },
          ...(recs.length ? [{ kind: "row", id: recs[0].id, title: recs[0].title, excerpt: "", where: "Parked actions", icon: "push-pin", updated_at: "%(today)sT08:00:00Z", area: null, change: "edited", image: "/icon-512.png" }] : []),
          ...live.map((p) => ({ ...pageItem(p), area: p.area, change: "edited" })),
          { ...table, area: null, change: "5 rows added", updated_at: "2026-11-30T08:00:00Z" }] };
    }
    if (action === "shelf_answer") { if (b.state === "clear") delete shelfState[b.shelf]; else shelfState[b.shelf] = b.state; return { shelf: b.shelf, state: b.state }; }
    if (action === "area_summary") { summaries[b.area] = b.summary; return { area: b.area, summary: b.summary }; }
    if (action === "create_area") { const slug = b.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"); areas.splice(areas.length - 1, 0, { slug, name: b.name, icon: "stack" }); return { slug, name: b.name, icon: "stack" }; }
    if (action === "template") { template = b.template; return { collection: b.collection, template }; }
    if (action === "area") {
      const activity = {};
      for (let i = 0; i < 150; i += 2) activity[new Date(Date.parse("%(today)sT12:00:00Z") - i * 864e5).toISOString().slice(0, 10)] = (i * 7) %% 13;
      return { area: b.area, summary: summaries[b.area] ?? "", activity, recent: pages.filter((p) => p.area === b.area)
        .map((p) => ({ id: p.id, title: p.title, kind: "page", icon: p.icon ?? null, where: null, updated_at: p.updated_at })) };
    }
    // HORD-134: Hord's copy of a picture whose own address fails; only addresses named kept-… have one here.
    // One kept in Hopper always comes this way, by its id; those ending 0 aren't in Hopper.
    if (action === "picture_copy") return { url: /\/kept-|^hopper:.*[^0]$/.test(b.src) ? "/icon-192.png" : null };
    throw new Error("Unknown action " + action);
  } };
})();
"""

def last_view(page):
    return page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")


def fake_js(schema=None, views=None, extra=None):
    rows = [[rid(i + 1), t, s, p, d, u, {**x, **(extra or {}).get(i, {})}] for i, (t, s, p, d, u, x) in enumerate(ROWS)]
    return FAKE % {"schema": json.dumps(schema or SCHEMA), "views": json.dumps(views or VIEWS), "rows": json.dumps(rows), "today": TODAY}

class SPA(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def send_head(self):
        last = self.path.split("?")[0].rstrip("/").split("/")[-1]
        if "." not in last: self.path = "/index.html"  # an app address, not a file
        return super().send_head()

def serve():
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(SPA, directory=str(DIST)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{port}"

FAILS = []
def check(ok, what):
    print(("  ok   " if ok else "  FAIL ") + what)
    if not ok: FAILS.append(what)

AUDIT = r"""() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  // Links inside a sentence of page or long-property text are exempt, as WCAG 2.5.8 allows; every other control is 44 px on touch.
  // With a mouse on a computer, rows are denser (as in Notion): there the floor is WCAG 2.5.8's 24 px.
  const floor = matchMedia("(min-width: 900px) and (pointer: fine)").matches ? 24 : 43.5;
  const small = [...document.querySelectorAll("a, button, select, input, textarea")].filter(vis).filter((el) => !el.closest(".reading, .long-v, .td.wrap .cv"))
    .filter((el) => el.getBoundingClientRect().height < floor).map((el) => (el.id || el.className || el.tagName) + ":" + Math.round(el.getBoundingClientRect().height));
  const red = [];
  for (const el of document.querySelectorAll("body *")) {
    if (!vis(el) || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const m = getComputedStyle(el).color.match(/[\d.]+/g); if (!m) continue;
    const [r, g, b] = m.map(Number);
    if (r - Math.max(g, b) > 40) red.push(el.textContent.trim().slice(0, 30));
  }
  // Anything drawn straight into the page over a modal sheet takes no presses (Keith, 22 Dec: Note, then the @ list, in an
  // open row on a phone). A sheet under another sheet is meant to be dead, so sheets and their scrims are left out.
  const dead = [...document.body.children].filter((el) => el.id !== "root" && !el.matches("[role=dialog], .scrim") && vis(el)
    && !el.querySelector("[role=dialog]")).filter((el) => { const c = [...el.querySelectorAll("a, button, input, [role=menuitem]")];
      return c.length && c.every((x) => getComputedStyle(x).pointerEvents === "none"); }).map((el) => el.id || el.className);
  return { overflow: document.documentElement.scrollWidth - innerWidth, small, red, dead };
}"""

# HORD-131: the foil panel, once drawn: its height, how many tones it holds (a blank canvas has one), and hidden from readers.
FOIL = r"""async () => {
  const b = document.querySelector(".foil"); if (!b) return null;
  const c = b.querySelector("canvas");
  for (let i = 0; i < 100 && !c.classList.contains("lit"); i++) await new Promise((r) => setTimeout(r, 50));
  const d = c.width ? c.getContext("2d").getImageData(0, 0, Math.min(200, c.width), Math.min(80, c.height)).data : [], tones = new Set();
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) { tones.add(d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3); sum = (sum * 31 + d[i] * 7 + d[i + 1] * 3 + d[i + 2]) % 1000003; }
  return { h: Math.round(b.getBoundingClientRect().height), w: Math.round(b.getBoundingClientRect().width), lit: c.classList.contains("lit"),
    tones: tones.size, tint: b.dataset.tint, hidden: b.getAttribute("aria-hidden") === "true", sum };
}"""

# Icon alignment (Keith, 19 Dec: a table's stone sat low beside its serif title). Every square icon set beside text (in its own
# button or link, or an icon button inside a heading) must centre on the middle of the text's capitals, read from the font's
# own metrics, within 8% of the icon's size (1.5 px at least). Centring on the line box is not enough: Newsreader's capitals
# sit 0.1em above its line's middle.
ALIGN = r"""async () => {
  await document.fonts.ready;
  const cv = document.createElement("canvas").getContext("2d");
  const metrics = {};
  const m = (font) => {
    if (!metrics[font]) { cv.font = font; const t = cv.measureText("H"); metrics[font] = { asc: t.fontBoundingBoxAscent, cap: t.actualBoundingBoxAscent }; }
    return metrics[font];
  };
  const bad = []; let n = 0;
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && r.bottom > 0 && r.top < innerHeight * 3; };
  for (const svg of document.querySelectorAll("svg")) {
    const r = svg.getBoundingClientRect();
    if (r.width < 8 || r.width > 48 || Math.abs(r.width - r.height) > 1 || !vis(svg)) continue;
    // the nearest ancestor (up to 3 up) that holds text of its own
    // Where to look for the icon's text: inside its own control, or, for an icon-only control set in a heading, in that heading.
    const ctl = svg.closest("button, a, label, [role=tab], [role=menuitem], li, .td");
    const own = ctl && [...ctl.querySelectorAll("*"), ctl].some((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    let hosts = [];
    if (own) hosts = [ctl];
    else if (ctl && ctl.parentElement && ctl.parentElement.matches("h1, h2, h3, .t")) hosts = [ctl.parentElement];
    else if (!ctl) hosts = [svg.parentElement, svg.parentElement?.parentElement].filter(Boolean);
    let tn = null;
    for (const host of hosts) {
      const w = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.textContent.trim() && !n.parentElement.closest("svg") && n.parentElement.closest("[aria-hidden=true]") === null ? 1 : 3 });
      let n; while ((n = w.nextNode())) {
        const rg = document.createRange(); rg.selectNodeContents(n); const rs = [...rg.getClientRects()].filter((x) => x.width > 0);
        if (!rs.length) continue;
        // a line beside the icon: overlaps it vertically and sits to its side
        const line = rs.find((x) => Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top) >= r.height / 2 && (x.left >= r.right - 2 || x.right <= r.left + 2));
        if (line) { tn = { n, line }; break; }
      }
      if (tn) break;
    }
    if (!tn) continue;
    const st = getComputedStyle(tn.n.parentElement);
    const f = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const mm = m(f);
    const capMid = tn.line.top + mm.asc - mm.cap / 2;
    const iconMid = r.top + r.height / 2;
    const d = iconMid - capMid; n++;
    const tol = Math.max(1.5, r.height * 0.08);
    if (Math.abs(d) > tol) {
      const path = (e) => { const p = []; for (let i = 0; i < 3 && e; i++, e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "")); return p.join(">"); };
      bad.push({ where: path(svg), text: tn.n.textContent.trim().slice(0, 24), d: Math.round(d * 10) / 10, size: Math.round(r.height), font: st.fontSize });
    }
  }
  return { bad, n };
}"""

# Nested corners (Keith, 19 Dec): a rounded thing set near a rounded parent's corner takes the parent's radius less its inset
# (outer = inner + gap: a tile 12 px in from a 16 px corner is 4 px), so the two curves run parallel. The parent is the nearest
# ancestor that draws a rounded box (a fill, a border or a shadow); a child is checked at a corner it shares with that box,
# that is, one closer to both of its edges than the box's radius. Pills and circles (radius half their height) and a child
# flush with an edge its parent clips are exempt. Within 1.5 px; where the inset is the radius or more, the child may be square.
CORNERS = r"""() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && r.bottom > 0 && r.top < innerHeight * 3; };
  const rad = (s, k) => parseFloat(s[k]) || 0;
  const drawn = (s) => (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent") || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderLeftWidth) > 0 || s.boxShadow !== "none";
  const path = (e) => { const p = []; for (let i = 0; i < 2 && e; i++, e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "")); return p.join(">"); };
  const corners = [["borderTopLeftRadius", "left", "top"], ["borderTopRightRadius", "right", "top"], ["borderBottomLeftRadius", "left", "bottom"], ["borderBottomRightRadius", "right", "bottom"]];
  const bad = []; let n = 0;
  for (const el of document.querySelectorAll("body *")) {
    if (el.parentElement.closest("svg") || el.closest(".reading, .live-body") || !vis(el)) continue;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    if (!drawn(s) || !corners.some(([k]) => rad(s, k) > 0)) continue;
    let par = el.parentElement, clipped = false;
    while (par && par !== document.body) {
      const ps = getComputedStyle(par);
      if (ps.overflow !== "visible" && corners.some(([k]) => rad(ps, k) > 0)) clipped = true;
      if (corners.some(([k]) => rad(ps, k) > 0) && drawn(ps)) break;
      par = par.parentElement;
    }
    if (!par || par === document.body) continue;
    const ps = getComputedStyle(par), pr = par.getBoundingClientRect();
    for (const [k, x, y] of corners) {
      const R = rad(ps, k), cr = rad(s, k);
      if (!R || cr >= Math.min(r.width, r.height) / 2 - 0.5) continue;
      const dx = Math.abs(r[x] - pr[x]), dy = Math.abs(r[y] - pr[y]);
      if (dx > R - 1 || dy > R - 1 || (clipped && Math.min(dx, dy) < 1)) continue; // less than a pixel of curve left to match
      const inset = Math.max(dx, dy), want = R - inset; n++;
      if (Math.abs(cr - want) > 1.5) bad.push({ where: path(el), in: path(par), corner: k.replace("border", "").replace("Radius", ""), r: cr, parent: R, inset: Math.round(inset), want: Math.round(want) });
    }
  }
  return { bad, n };
}"""

def audit(page, label):
    a = page.evaluate(AUDIT)
    al = page.evaluate(ALIGN)
    co = page.evaluate(CORNERS)
    check(not co["bad"], f"{label}: nested corners run parallel, outer = inner + inset ({co['n']} checked) {co['bad'][:3]}")
    check(not al["bad"], f"{label}: icons centre on their text's capitals ({al['n']} checked) {al['bad'][:3]}")
    check(a["overflow"] <= 0, f"{label}: no sideways scroll ({a['overflow']} px over)")
    check(not a["small"], f"{label}: tap targets 44 px on touch, 24 px with a mouse {a['small'][:5]}")
    check(not a["red"], f"{label}: no red text {a['red'][:3]}")
    check(not a["dead"], f"{label}: whatever floats over the page takes presses {a['dead'][:3]}")

def tick_lines(page):
    """Every row's tickbox centres on the first line of its title, in rows of one line and of two (1 Jan)."""
    rows = page.evaluate("""() => [...document.querySelectorAll('main .tr.row')].map((r) => {
      const i = r.querySelector('.row-tick input').getBoundingClientRect(), t = r.querySelector('.tl .clamp'), b = t.getBoundingClientRect(), lh = parseFloat(getComputedStyle(t).lineHeight);
      return { off: Math.abs(i.top + i.height / 2 - b.top - lh / 2), lines: Math.round(b.height / lh) }; })""")
    return max(r["lines"] for r in rows) > 1 and all(r["off"] <= 1 for r in rows)

def cells_off_line(page):
    """Cells whose value (a pill, a date, a word, a picture) isn't centred on the first line of its row's title (1 Jan)."""
    return page.evaluate("""() => [...document.querySelectorAll('main .tr.row')].flatMap((r) => {
      const t = r.querySelector('.tl .clamp'), lh = parseFloat(getComputedStyle(t).lineHeight), y = t.getBoundingClientRect().top + lh / 2;
      return [...r.querySelectorAll('.td:not(.t)')].flatMap((c) => {
        const el = c.querySelector('.pill, img, button > .ic'), w = document.createTreeWalker(c.querySelector('.cv') || c, NodeFilter.SHOW_TEXT), n = w.nextNode();
        let b = el && el.getBoundingClientRect();
        if (!b && n) { const g = document.createRange(); g.selectNodeContents(n); b = g.getClientRects()[0]; }
        const off = b && b.height ? b.top + b.height / 2 - y : 0;
        return Math.abs(off) > 1.5 ? [[c.className, c.textContent.slice(0, 20), +off.toFixed(1)]] : []; }); })""")

def field_names(page):
    return page.eval_on_selector_all("main .gh h2", "els => els.map(e => e.textContent)")

def build():
    if os.environ.get("HORD_SKIP_BUILD"): return
    if not (APP / "node_modules").exists(): subprocess.run(["npm", "ci"], cwd=APP, check=True)
    subprocess.run(["npm", "run", "build"], cwd=APP, check=True, stdout=subprocess.DEVNULL)

def tiny_pdf(lines, title="", author=""):
    """A one-page PDF whose text layer holds `lines` (y, text); no lines makes a page with no text, like a scan."""
    ops = "".join(f"BT /F1 12 Tf 72 {y} Td ({t}) Tj ET\n" for y, t in lines)
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            f"<< /Length {len(ops)} >>\nstream\n{ops}endstream",
            f"<< /Title ({title}) /Author ({author}) >>"]
    out, offs = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offs.append(len(out)); out += f"{i} 0 obj\n{o}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offs)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return out.encode("latin-1")


def run():
    build()
    base = serve()
    SHOTS.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)  # a preinstalled Chromium, if set
        for scheme in ("light", "dark"):
            for w in (360, 390, 412, 1280):
                label = f"{w} {scheme}"
                ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme=scheme,
                                          device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
                ctx.add_init_script(fake_js())
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(base + "/c/parked-actions")
                page.wait_for_selector("main .tr.row")
                check(field_names(page) == ["Doing", "Parked", "Waiting"], f"{label}: fields Doing, Parked, Waiting ({field_names(page)})")
                parked = page.eval_on_selector_all("section.grp[aria-label=Parked] a.tl", "els => els.map(e => e.textContent)")
                check(parked[:2] == ["Send the revised quote to the bakery", "Read chapter four of the grammar and note the new endings"],
                      f"{label}: clerk's ranking puts overdue, then due soon, first")
                check(parked[2] == "Collect three reference maps for the coast", f"{label}: then oldest Last touched (due far off counts by age)")
                check(page.locator("text=3 days over >> visible=true").count() > 0, f"{label}: overdue shows '3 days over'")
                check(page.locator("text=3 weeks over >> visible=true").count() > 0, f"{label}: a long overdue counts in weeks")
                check(page.locator("text=8 weeks >> visible=true").count() > 0, f"{label}: Last touched counts in weeks")
                # Keith (19 Dec): every table column reads in ink, like the title; pills are punchier, near-white text in dark.
                ink = page.evaluate("[...new Set([...document.querySelectorAll('main .tr.row .td:not(.t):not(.more)')].map((e) => getComputedStyle(e).color))]")
                tl = page.eval_on_selector("main .tr.row .td.t", "e => getComputedStyle(e).color")
                check(ink == [tl], f"{label}: every column's text in ink, as the title ({ink} vs {tl})")
                pc = page.eval_on_selector("main .tr.row .pill", "e => getComputedStyle(e).color")
                check((pc == "rgb(251, 250, 246)") == (scheme == "dark"), f"{label}: pill text {'near-white' if scheme == 'dark' else 'ink'} ({pc})")
                # Keith (19 Dec): garnet's hover goes deeper than garnet in both modes, never lighter.
                lum = page.evaluate("""(() => { const c = document.createElement('i'); document.body.append(c); const l = (v) => { c.style.color = `var(${v})`; const [r, g, b] = getComputedStyle(c).color.match(/[\\d.]+/g).map(Number); return r + g + b; }; const o = [l('--garnet'), l('--garnet-deep')]; c.remove(); return o; })()""")
                check(lum[1] < lum[0], f"{label}: garnet hover is darker than garnet ({lum})")
                sw = page.evaluate("(() => { const g = document.querySelector('.grid-wrap'); return [g.scrollWidth, g.clientWidth]; })()")
                check((sw[0] > sw[1]) == (w < 900), f"{label}: table {'swipes sideways' if w < 900 else 'fits without swiping'} {sw}")
                if w < 900:
                    # Critic loop round 1 (19 Dec): the name is never cut short, and the title column ends in a hairline.
                    nm = page.eval_on_selector("#col-name", "e => [e.scrollWidth, e.clientWidth, getComputedStyle(e).whiteSpace]")
                    check(nm[0] <= nm[1] and nm[2] == "normal", f"{label}: the table's name wraps rather than cuts ({nm})")
                    edge = page.eval_on_selector("main .tr.row .td.t", "e => getComputedStyle(e).boxShadow")
                    check(edge != "none", f"{label}: the title column ends in a hairline ({edge})")
                if w >= 900:
                    # Critic round 2 (Keith, 19 Dec): the title column takes the spare width; the others stop at half again.
                    tw = page.evaluate("[...document.querySelectorAll('main .tr.th > .td')].map((e) => Math.round(e.getBoundingClientRect().width))")
                    check(tw[0] > max(tw[1:-1]) and max(tw[1:-1]) <= 187, f"{label}: the title column takes the spare width ({tw})")
                if w < 900:
                    # The right edge fades while columns wait off screen, and clears at the last one (jury, 10 Dec).
                    more = page.evaluate("document.querySelector('.grid-wrap').hasAttribute('data-more')")
                    page.evaluate("(() => { const g = document.querySelector('.grid-wrap'); g.scrollLeft = g.scrollWidth; })()")
                    page.wait_for_timeout(100)
                    end = page.evaluate("document.querySelector('.grid-wrap').hasAttribute('data-more')")
                    page.evaluate("document.querySelector('.grid-wrap').scrollLeft = 0")
                    check(more and not end, f"{label}: the table fades at the right until its last column ({more}, {end})")
                else:
                    check(not page.evaluate("document.querySelector('.grid-wrap').hasAttribute('data-more')"), f"{label}: a table that fits has no fade")
                    if page.locator(".head-add").is_visible():
                        rest = page.eval_on_selector(".head-add", "e => getComputedStyle(e).backgroundColor")
                        page.hover(".head-add")
                        page.wait_for_timeout(250)
                        hov = page.eval_on_selector(".head-add", "e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).translate]")
                        page.mouse.move(0, 0)
                        check(hov[0] != rest and hov[1] != "none", f"{label}: the + deepens and lifts under the pointer ({rest} -> {hov})")
                if w < 900:
                    page.evaluate("document.querySelector('.grid-wrap').scrollLeft = 400")
                    x = page.evaluate("document.querySelector('a.tl').getBoundingClientRect().left")
                    check(x < -100, f"{label}: the Action column swipes away with the rest unless the view keeps it (HORD-101) ({round(x)})")
                    page.evaluate("document.querySelector('.grid').setAttribute('data-freeze', '')")
                    x = page.evaluate("document.querySelector('a.tl').getBoundingClientRect().left")
                    check(abs(x) < 20, f"{label}: a view that keeps it pins the Action column when swiped ({round(x)})")
                    page.evaluate("document.querySelector('.grid').removeAttribute('data-freeze')")
                    page.evaluate("document.querySelector('.grid-wrap').scrollLeft = 0")
                st = page.evaluate("(() => { const r = document.querySelector('#col-icon .st').getBoundingClientRect(); return r.width * r.height; })()")
                check(st > 50, f"{label}: the collection icon draws")
                if w >= 900:
                    check(page.locator("#tree .tree-view").count() == len(VIEWS), f"{label}: the tree lists the table's views beneath it")
                    # Keith's notes, 9 Dec: one active row; views sit a step in from their table; folding them makes the table active.
                    cur = page.eval_on_selector_all("#tree [aria-current]", "els => els.map(e => e.textContent.trim())")
                    check(cur == ["Open"], f"{label}: the tree marks one row, the open view ({cur})")
                    ix = page.evaluate("(() => { const x = (s) => document.querySelector(s).querySelector('svg').getBoundingClientRect().left; return [x('#tree .tree-row a[href=\"/c/parked-actions\"]'), x('#tree .tree-view')]; })()")
                    check(ix[1] - ix[0] >= 10, f"{label}: views sit a step in from their table ({ix})")
                    page.click('#tree .disc[aria-expanded="true"]')
                    cur = page.eval_on_selector_all("#tree [aria-current]", "els => els.map(e => e.textContent.trim())")
                    check(cur == ["Parked actions"] and page.locator("#tree .tree-view").count() == 0, f"{label}: with its views folded the table is the active row ({cur})")
                    page.click('#tree .disc[aria-expanded="false"]')
                    # Keith, 9 Dec: a group folds away from its heading, and the view remembers it.
                    before = page.locator("main .tr.row").count()
                    page.locator("main .grp").first.locator(".gh-fold").click()
                    folded = page.locator("main .grp").first.locator(".tr.row").count()
                    page.reload(); page.wait_for_selector("main .gh")
                    kept = page.locator("main .grp").first.locator(".gh-fold").get_attribute("aria-expanded")
                    check(folded == 0 and page.locator("main .tr.row").count() < before and kept == "false", f"{label}: a group folds away and stays folded ({before}, {folded}, {kept})")
                    page.locator("main .grp").first.locator(".gh-fold").click()
                    page.wait_for_function(f"document.querySelectorAll('main .tr.row').length === {before}")
                    # The title's icon buttons and the view tools share one size and one right edge.
                    rows = page.evaluate("""(() => { const r = (sel) => [...document.querySelectorAll(sel)].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.right)]; });
                      return [r('#pin-btn, #bar-more'), r('.views .view-tool:not(.chips-tool.set)'), r('#table-new-more')]; })()""")
                    # HORD-89: the toolbar now ends in New, which shares the title icons' right edge.
                    check(rows[0] and rows[1] and rows[2] and rows[0][-1][1] == rows[2][-1][1] and {w for w, _ in rows[0] + rows[1]} == {rows[0][0][0]}, f"{label}: the two rows of icons line up ({rows})")
                if w == 1280 and scheme == "light":
                    # HORD-20: the stone opens the picker; a word narrows it; a tap sets it.
                    page.click("#col-icon")
                    page.wait_for_selector("#icons .icon-pick")
                    groups = page.eval_on_selector_all("#icons .icon-tray section", "els => els.map(e => e.getAttribute('aria-label'))")
                    check(groups == ["Work", "Writing", "Home", "Nature", "Places", "Things"] and page.locator("#icons .icon-pick").count() == 48,
                          f"{label}: the picker opens on Keith's tray of 48 in six groups ({groups})")
                    check(page.locator("#icons use[href$='#t']").count() == 48, f"{label}: tray icons are Phosphor Light")
                    # HORD-27: on a computer the picker opens beside the icon it changes, not across the screen.
                    near = page.evaluate("""(() => { const t = document.querySelector('#col-icon').getBoundingClientRect(), p = document.querySelector('#icons').getBoundingClientRect();
                      return { dx: Math.round(p.left - t.left), dy: Math.round(p.top - t.bottom), scrim: !!document.querySelector('.scrim') }; })()""")
                    check(0 <= near["dy"] <= 16 and abs(near["dx"]) <= 16 and not near["scrim"], f"{label}: the icon picker opens as a popover under the icon ({near})")
                    page.screenshot(path=str(SHOTS / f"icons-open-{w}-{scheme}.png"), full_page=False)
                    page.fill("#icon-q", "push pin")
                    page.wait_for_selector('#icons .icon-pick[aria-label="push pin"]')
                    check(page.locator('#icons .icon-pick[aria-pressed="true"]').get_attribute("aria-label") == "push pin", f"{label}: the picker marks the current icon")
                    page.fill("#icon-q", "leaf")
                    page.wait_for_selector('#icons .icon-pick[aria-label="leaf"]')
                    check(page.locator("#icons .icon-pick").count() < 10, f"{label}: a word narrows the icons")
                    audit(page, f"{label} icon picker")
                    page.screenshot(path=str(SHOTS / f"icons-{w}-{scheme}.png"), full_page=False)
                    page.click('#icons .icon-pick[aria-label="leaf"]')
                    page.wait_for_selector("#icons", state="detached")
                    sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'set_icon')")
                    check(sent and sent[-1].get("collection") == "parked-actions" and sent[-1].get("icon") == "leaf", f"{label}: the pick is kept ({sent})")
                    page.click("#col-icon")
                    page.wait_for_selector('#icons section[aria-label="Recent"] .icon-pick[aria-label="leaf"]')
                    check(True, f"{label}: a picked icon joins the Recent row")
                    page.keyboard.press("Escape")
                    href = page.get_attribute("#col-icon use.st", "href")
                    check(href and "/leaf.svg" in href, f"{label}: the new icon shows at once ({href})")
                check(page.locator(".tr.row .gem").count() == 0 and page.locator(".tr.row .td.st .pill").count() == page.locator(".tr.row .td.st").count(), f"{label}: each status shows as a pill (HORD-45)")
                cut = page.eval_on_selector_all(".tr.row .pill-t", "els => els.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)")
                check(not cut, f"{label}: every pill shows its whole value ({cut[:3]})")
                same = page.evaluate("""[...document.querySelectorAll('main .grp')].every((g) => { const h = g.querySelector('.gh h2 .pill'), c = g.querySelector('.tr.row .td.st .pill');
                  return h && (!c || getComputedStyle(h).backgroundColor === getComputedStyle(c).backgroundColor); })""")
                check(same and page.locator("main .gh .gem").count() == 0, f"{label}: each group heading is its cells' pill alone, no stone")
                tones = page.eval_on_selector_all(".tr.row .td.st .pill", "els => [...new Set(els.map(e => getComputedStyle(e).backgroundColor))]")
                check(len(tones) >= 2, f"{label}: statuses wear different tints ({len(tones)})")
                if w >= 900:
                    bg = page.eval_on_selector("#table-new", "e => getComputedStyle(e).backgroundColor")
                    garnet = page.evaluate("(() => { const d = document.createElement('i'); d.style.color = 'var(--garnet)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; })()")
                    check(bg == garnet, f"{label}: the table's New is garnet ({bg})")
                    # HORD-89: on a table the header has no +; New sits at the right of the toolbar, and + after the tabs adds a view.
                    check(page.locator("#add").count() == 0, f"{label}: the header + steps aside on a table")
                    nb, vt, va = (page.eval_on_selector(s, "e => e.getBoundingClientRect().toJSON()") for s in ("#table-new-more", "#views", "#view-add"))
                    tabs = page.eval_on_selector_all("#views .view-tab-at", "els => Math.max(...els.map(e => e.getBoundingClientRect().right))")
                    check(abs(nb["right"] - vt["right"]) <= 2, f"{label}: New sits at the toolbar's right edge ({nb['right']:.0f} vs {vt['right']:.0f})")
                    check(0 <= va["left"] - tabs <= 40, f"{label}: the view + follows the last tab ({va['left'] - tabs:.0f}px)")
                else:
                    check(not page.locator("#table-new").is_visible(), f"{label}: the phone keeps its bar's New, not a second one")
                audit(page, f"{label} table")
                page.screenshot(path=str(SHOTS / f"table-{w}-{scheme}.png"), full_page=True)

                page.get_by_role("button", name="Closed (2)").click()
                page.wait_for_selector("section.grp[aria-label=Done]")
                check(field_names(page)[-2:] == ["Done", "Dropped"], f"{label}: closed rows one tap away")
                page.get_by_role("button", name="Hide closed").click()

                page.locator("#views button", has_text="Board").click()
                page.wait_for_selector(".board .card")
                tops = page.eval_on_selector_all(".board > .col", "els => els.map(e => Math.round(e.getBoundingClientRect().top))")
                check(len(set(tops)) == 1, f"{label}: board columns side by side")
                check(page.locator(".board .col .card .gem").count() == 0, f"{label}: board cards carry no lozenge")
                audit(page, f"{label} board")
                page.screenshot(path=str(SHOTS / f"board-{w}-{scheme}.png"), full_page=True)
                if w == 1280 and scheme == "light":
                    # HORD-137: a card dragged to another column takes its value, with undo; the card's menu does the same.
                    n0 = len([c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"])
                    page.locator(".board .card", has_text="Build the table view").drag_to(page.locator(".board .col[data-column='Waiting']"))
                    page.wait_for_function(f"window.__HORD_CALLS__.filter((c) => c.action === 'update').length > {n0}")
                    up = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"][-1]
                    check(up.get("properties") == {"status": "Waiting"}, f"{label}: a card dragged to another column takes its value ({up.get('properties')})")
                    page.wait_for_selector(".board .col[data-column='Waiting'] .card:has-text('Build the table view')")
                    page.wait_for_selector("#toast:has-text('Moved Build the table view to Waiting.')")
                    page.click("#toast-undo")
                    page.wait_for_selector(".board .col[data-column='Doing'] .card:has-text('Build the table view')")
                    check(True, f"{label}: Undo puts the card back")
                    page.locator(".board .card", has_text="Build the table view").click(button="right")
                    page.click("#row-menu-column")
                    page.locator("#row-menu-columns [role=menuitem]", has_text="Parked").click()
                    page.wait_for_selector(".board .col[data-column='Parked'] .card:has-text('Build the table view')")
                    check(True, f"{label}: the card's menu moves it to another column")
                    page.click("#toast-undo")
                    page.wait_for_selector(".board .col[data-column='Doing'] .card:has-text('Build the table view')")
                page.locator("#views").get_by_role("button", name="Open", exact=True).click()
                page.wait_for_selector(".grid .tr.row")

                if scheme == "light":
                    # Record sheet: autosave a field, then Done.
                    page.locator(".tr.row a.tl", has_text="Chase the plumber").click()
                    page.wait_for_selector("#props-toggle")
                    check(page.url.endswith("/r/" + rid(9)), f"{label}: record has its own address")
                    toggle = page.locator("#props-toggle").inner_text().strip()
                    check(toggle.endswith("empty properties") and not page.locator("#p-resume_note-read").is_visible(),
                          f"{label}: empty properties fold behind one line (HORD-37: {toggle!r})")
                    check(page.locator("#p-waiting_on-read").is_visible(), f"{label}: filled properties stay in view")
                    if w >= 900:
                        h = page.locator("#p-project").bounding_box()["height"]
                        fs = page.eval_on_selector("#p-project", "e => getComputedStyle(e).fontSize")
                        check(h <= 36 and fs == "15px", f"{label}: record fields at desktop density ({h}px, {fs})")
                        # Keith, 26 Dec: on its panel every field shows where it is, and one garnet button is in view.
                        faint = page.evaluate("""() => { const g = getComputedStyle(document.body).backgroundColor;
                          return [...document.querySelectorAll('#sheet .prop :is(input, .pick-btn)')].filter((e) => { const s = getComputedStyle(e);
                            return s.backgroundColor !== g || (s.boxShadow === 'none' && !parseFloat(s.borderBottomWidth)); }).map((e) => e.id); }""")
                        check(not faint, f"{label}: every field in an open row sits on the ground with a line under it {faint}")
                        # The line itself holds 3:1 on every fill it is drawn on, in both themes (WCAG 1.4.11).
                        for scheme2 in ("dark", "light"):
                            page.emulate_media(color_scheme=scheme2)
                            low = page.evaluate("""() => { const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
                              const e = document.body.appendChild(document.createElement('i'));
                              const lum = (t) => { e.style.color = `var(${t})`; cx.fillStyle = getComputedStyle(e).color; cx.fillRect(0, 0, 1, 1);
                                const [r, g, b] = [...cx.getImageData(0, 0, 1, 1).data].map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
                                return .2126 * r + .7152 * g + .0722 * b; };
                              const line = lum('--field-line');
                              const out = ['--ground', '--field', '--raised'].map((t) => { const f = lum(t); return [t, +((Math.max(f, line) + .05) / (Math.min(f, line) + .05)).toFixed(2)]; });
                              e.remove(); return out.filter(([, c]) => c < 3); }""")
                            check(not low, f"{label}: a field's line is 3:1 on the ground, a panel and a menu, {scheme2} {low}")
                        if page.locator("#table-new").count():
                            # Its garnet fades out as the row opens, so wait for it to settle rather than read it part way.
                            page.wait_for_function("getComputedStyle(document.querySelector('#table-new')).backgroundColor === 'rgba(0, 0, 0, 0)'", timeout=3000)
                            check(True, f"{label}: with a row open the table's New steps back to an outline")
                    if w < 500:
                        # HORD-125: on a touch screen a select opens for picking, the keyboard down until the field is tapped.
                        page.click("#p-project")
                        page.wait_for_selector("#p-project-pick [cmdk-input]")
                        ro = page.eval_on_selector("#p-project-pick [cmdk-input]", "e => e.readOnly")
                        check(ro, f"{label}: a select opens without the keyboard")
                        page.tap("#p-project-pick [cmdk-input]")
                        page.wait_for_function("!document.querySelector('#p-project-pick [cmdk-input]').readOnly && document.activeElement === document.querySelector('#p-project-pick [cmdk-input]')")
                        check(True, f"{label}: a tap on the field starts typing")
                        page.keyboard.press("Escape")
                        page.wait_for_selector("#p-project-pick", state="detached")
                    page.click("#props-toggle")
                    page.wait_for_selector("#p-resume_note-read")
                    check(page.locator("#props-toggle").inner_text().strip() == "Hide empty properties", f"{label}: the fold opens and says how to close it")
                    page.wait_for_function("document.getElementById('sheet').getAnimations().length === 0")
                    box = page.locator("#sheet").bounding_box()
                    if w >= 900:
                        grid = page.locator("main .grid-wrap").bounding_box()
                        check(page.eval_on_selector("#sheet", "e => e.tagName") == "ASIDE" and abs(box["x"] + box["width"] - w) < 2 and grid["x"] + grid["width"] <= box["x"] + 1,
                              f"{label}: a row opens as a panel beside the table, which stays in view (HORD-46)")
                    else:
                        check(box["width"] == w, f"{label}: a row opens full screen on a phone")
                    audit(page, f"{label} sheet")
                    page.screenshot(path=str(SHOTS / f"sheet-{w}.png"), full_page=False)
                    page.click("#p-resume_note-read")
                    page.fill("#p-resume_note", "Rang twice.\nFind it: plumber date")
                    page.locator("#p-resume_note").blur()
                    page.wait_for_selector("#saved:text('Kept.')")
                    upd = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"]
                    check(upd and upd[-1]["properties"] == {"resume_note": "Rang twice.\nFind it: plumber date"}, f"{label}: field autosaves on leaving it")
                    # A date in the dialog opens its picker beside the field (HORD-35).
                    page.click("#p-due")
                    page.wait_for_selector("#p-due-pick .day-in")
                    page.wait_for_function("document.getElementById('p-due-pick').getAnimations().length === 0")
                    audit(page, f"{label} sheet date")
                    if w == 1280: page.screenshot(path=str(SHOTS / f"sheet-date-{w}.png"))
                    page.locator("#p-due-pick .day-quick").get_by_role("button", name="Tomorrow").click()
                    page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.due")
                    check(page.get_attribute("#p-due", "data-value") == page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop().properties.due"),
                          f"{label}: a day picked in the dialog keeps and shows")
                    page.get_by_role("button", name="Done", exact=True).click()
                    page.wait_for_selector("#sheet", state="hidden")
                    check(page.locator("#toast .msg").inner_text() == "Kept. Marked Done." and page.locator("#toast-undo").count() == 1, f"{label}: Done says 'Kept. Marked Done.' and offers Undo")
                    page.wait_for_selector("button:has-text('Closed (3)')")
                    check(page.locator(".tr.row", has_text="Chase the plumber").count() == 0, f"{label}: a Done row leaves the open list")

                    # New record from the add button: it offers a row here, a page or a table in the area (HORD-38).
                    if w >= 900:
                        page.click("#table-new-more")
                        page.wait_for_selector("#table-new-menu")
                        items = page.eval_on_selector_all("#table-new-menu [role=menuitem]", "els => els.map(e => e.textContent)")
                        check(items[:3] == ["New row", "Row from a PDF", "Row template"], f"{label}: New's menu offers a row, a row from a PDF and the row template ({items})")
                        page.keyboard.press("Escape")
                        page.click("#table-new")
                    else:
                        page.click("#bar-add")
                        if page.locator("#add-menu").count():
                            items = page.eval_on_selector_all("#add-menu [role=menuitem]", "els => els.map(e => e.textContent)")
                            check(items[0].startswith("New row in"), f"{label}: the + offers a new row first ({items})")
                            page.click("#add-default")
                    page.wait_for_selector("#sheet-title")
                    page.wait_for_timeout(200)
                    check(page.evaluate("document.activeElement.id") == "sheet-title", f"{label}: a new row starts in its title (HORD-102)")
                    page.fill("#sheet-title", "Try the new board on the phone")
                    page.locator("#sheet-title").blur()
                    page.wait_for_selector("#saved:text('Kept.')")
                    made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"]
                    check(made and made[-1]["records"][0]["properties"].get("Status") == "Parked", f"{label}: a new record is kept as Parked")
                    page.locator("#sheet-close").click()
                    page.wait_for_selector("#sheet", state="hidden")
                    page.wait_for_selector(".tr.row:has-text('Try the new board')")
                    check(True, f"{label}: the new record shows in the list")
                    # HORD-96: a new row with text but no name is kept as "New row", not lost when left.
                    page.click("#table-new" if w >= 900 else "#bar-add")
                    if w < 900 and page.locator("#add-menu").count(): page.click("#add-default")
                    # 16 Dec: a row's text is written in place, with the pages' editor.
                    page.wait_for_selector("#sheet #body.live-body")
                    page.click("#sheet #body")
                    page.keyboard.type("Half a thought, written before the name")
                    page.keyboard.press("Escape")
                    check(page.locator("#sheet").count() == 1, f"{label}: Esc leaves the row's text first, not the row")
                    page.keyboard.press("Escape")  # and a second Esc closes the row, keeping it
                    page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'create').length >= 2")
                    made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"][-1]["records"][0]
                    check(made["title"] == "New row" and made["body"].startswith("Half a thought"), f"{label}: a row with no name is kept as New row ({made['title']})")
                    page.wait_for_selector("#sheet", state="hidden")

                    # Deep link.
                    page.goto(base + "/r/" + rid(1))
                    page.wait_for_selector("#sheet-title")
                    check(page.input_value("#sheet-title") == "Sketch the lantern bracket for the porch", f"{label}: deep link opens the record")

                    # A long title, a long link and a Notion mention: the row wraps, breaks and reads them in the width (11 Dec).
                    page.goto(base + "/r/" + rid(6))
                    page.wait_for_selector("#p-resume_note-read")
                    page.evaluate("document.fonts.ready")
                    t = page.eval_on_selector("#sheet-title", "e => [e.scrollHeight, e.clientHeight, e.getBoundingClientRect().right]")
                    check(t[0] <= t[1] + 2 and t[2] <= w, f"{label}: a long title wraps in full inside the screen ({t})")
                    note = page.locator("#p-resume_note-read")
                    check("<mention" not in note.inner_text() and note.locator("a", has_text="the old copy guide").count() == 1,
                          f"{label}: a Notion mention reads as a link ({note.inner_text()[-80:]!r})")
                    audit(page, f"{label} long row")
                    if scheme == "light": page.screenshot(path=str(SHOTS / f"long-row-{w}.png"), full_page=True)

                # Nothing kept here: an unknown address or a missing row says so, with the ways back (jury, 10 Dec).
                for gone in ["/nowhere", "/r/00000000-0000-4000-8000-0000000000ff"]:
                    page.goto(base + gone)
                    page.wait_for_selector("main.missing")
                    ways = page.eval_on_selector_all(".missing-ways a", "els => els.map((e) => e.getAttribute('href'))")
                    check(page.locator("h1", has_text="Nothing kept here").count() == 1 and ways == ["/", "/?find"], f"{label}: {gone} shows Nothing kept here with a way back ({ways})")
                audit(page, f"{label} missing")
                if scheme == "light": page.screenshot(path=str(SHOTS / f"missing-{w}.png"))
                page.click("#missing-home")
                page.wait_for_selector("#search")
                check(page.evaluate("location.pathname") == "/", f"{label}: Back to Home goes home")

                # Home (HORD-26 step 3, frame I): search on top, area cards with cuts, shelves, recent across Hord.
                page.goto(base + "/")
                page.wait_for_selector("#search")
                page.wait_for_selector("section[aria-label=Pinned] .item-card")
                page.wait_for_selector(".area-card .ac-sum", state="attached")
                cards = page.eval_on_selector_all("#home-areas .area-card .ac-name", "els => els.map((e) => e.textContent)")
                check(cards == ["Work", "Lurûn", "Hord"], f"{label}: home shows each area as a card, Scratch left out ({cards})")
                check(page.locator("#home-areas .area-card .cut").count() == 3, f"{label}: each area card carries its cut")
                tints = page.eval_on_selector_all("#home-areas .area-card .cut", "els => els.map(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).stroke])")
                check(len({t[0] for t in tints}) == 3 and len({t[1] for t in tints}) == 3 and all(t[0] != "rgba(0, 0, 0, 0)" and t[1] != t[0] for t in tints), f"{label}: each area's gem sits on its own tint, engraved in a deeper tone ({tints})")
                metas = page.eval_on_selector_all("#home-areas .ac-meta", "els => els.map((e) => e.innerText)")
                check(metas[0] == "no tables · 2 pages", f"{label}: an area shows its table and page counts ({metas[0]!r})")
                check(page.locator("#home-areas .area-card .ac-sum", has_text="Lessons, reviews and the roles in play.").count() == 1, f"{label}: an area card keeps its line")
                rcs = page.eval_on_selector_all("#recent .rc", "els => els.map((e) => [e.querySelector('.rc-k').innerText, getComputedStyle(e).backgroundColor])")
                work = [r for r in rcs if r[0] == "Work"]
                check(len(work) >= 1 and work[0][1] != rcs[0][1] and page.locator("#recent .rc .gem").count() >= 1,
                      f"{label}: Recent's cards wear their area's gem, name and colour ({rcs[:3]})")
                order = page.evaluate("[...document.querySelectorAll('#home-areas, #recent, section[aria-label=Pinned]')].map((e) => e.id || 'pinned')")
                check(order[:3] == ["home-areas", "pinned", "recent"], f"{label}: Pinned leads, Recent follows ({order})")
                # Keith (19 Dec): Pinned above Parked, and shelf cards dressed as Recent's: their area's wash, gem and name.
                po = page.evaluate("[...document.querySelectorAll('section[aria-label=Pinned], #parked, #recent')].map((e) => e.id || 'pinned')")
                check(po == ["pinned", "parked", "recent"], f"{label}: Pinned, then Parked, then Recent ({po})")
                dress = page.evaluate("""[...document.querySelectorAll('section[aria-label=Pinned] .item-card, #parked .item-card')].map((c) => [c.querySelector('.rc-k').innerText.trim(), c.dataset.tint, !!c.querySelector('.rc-k .gem'), getComputedStyle(c).backgroundColor])""")
                lesson = [d for d in dress if d[0] == "Work"]; hord = [d for d in dress if d[0] == "Hord"]; other = [d for d in dress if d[0] == "Other"]
                consult = [d for d in dress if d[0] == "Consultancy"]
                check(lesson and lesson[0][2] and lesson[0][1] != "stone" and hord and hord[0][2] and other and not other[0][2] and other[0][1] == "stone"
                      and consult and consult[0][2] and consult[0][1] == lesson[0][1]
                      and len({d[3] for d in dress}) > 1, f"{label}: Pinned and Parked cards wear their area's wash and gem; Consultancy takes Work's; Other takes stone ({dress[:4]})")
                # Keith (27 Dec): Recent sits back with Pinned and Parked, so the same area gives the same background in each.
                rw = page.evaluate("[...document.querySelectorAll('#recent .rc')].map((c) => [c.dataset.tint, getComputedStyle(c).backgroundColor])")
                washes = {d[1]: d[3] for d in dress}
                check(rw and any(t in washes for t, _ in rw) and all(washes.get(t, bg) == bg for t, bg in rw), f"{label}: Recent's cards take the same wash as Pinned's and Parked's ({rw[:3]})")
                pk = page.locator("#parked")
                check(pk.locator(".shelf-k").inner_text() == "10 open · 2 doing · 3 waiting" and pk.locator(".item-card").count() == 8
                      and page.evaluate("""(q) => { const cs = [...document.querySelectorAll(q + ' .cols2 > ul')];
                          if (!cs.length) return [...document.querySelectorAll(q + ' .item-card .t')].map((e) => e.innerText);
                          const cols = cs.map((u) => [...u.querySelectorAll('.item-card .t')].map((e) => e.innerText)), out = [];
                          for (let i = 0; i < Math.max(...cols.map((c) => c.length)); i++) cols.forEach((c) => { if (c[i] !== undefined) out.push(c[i]); });
                          return out; }""", "#parked")[:6] == ["File the autumn receipts", "Send the revised quote to the bakery",
                          "Read chapter four of the grammar and note the new endings", "Build the table view", "Collect three reference maps for the coast",
                          "Rewrite the onboarding screen copy with a much longer title that has to wrap over several lines on a small phone"]
                      and "over" in pk.locator(".item-card").first.inner_text()
                      and pk.locator(".shelf-more[href='/c/parked-actions']").count() == 1,
                      f"{label}: Parked actions shows its open actions under the areas by due date, overdue first, then Doing (HORD-94), with counts and a way into the table")
                # Critic round 2 (Keith, 19 Dec): each card takes its own height, titles stop at three lines, the far edge fades.
                cards = page.evaluate("""[...document.querySelectorAll('#parked .item-card')].map((c) => { const t = c.querySelector('.tt');
                  return [Math.round(c.getBoundingClientRect().height), Math.round(t.getBoundingClientRect().height), parseFloat(getComputedStyle(t).lineHeight)]; })""")
                check(len({h for h, _, _ in cards}) > 1 and all(th <= 3 * lh + 2 for _, th, lh in cards),
                      f"{label}: Parked cards size to their content, titles at most three lines ({cards[:6]})")
                if w >= 600:
                    check(page.eval_on_selector("#parked .shelf-row", "u => u.hasAttribute('data-more') && getComputedStyle(u).maskImage !== 'none'"),
                          f"{label}: the Parked row fades at its far edge while more cards wait")
                rrow = page.locator("#recent .rc[data-kind=row]").first
                pic = rrow.evaluate("""(e) => { const p = e.querySelector('.card-pic'); if (!p) return null; const a = p.getBoundingClientRect(), c = e.getBoundingClientRect();
                  return { top: Math.round(a.top - c.top), left: Math.round(a.left - c.left), right: Math.round(c.right - a.right), h: Math.round(a.height), ok: p.complete && p.naturalWidth > 0 }; }""")
                check(pic and pic["top"] == 0 and pic["left"] == 0 and pic["right"] == 0 and pic["h"] == 160,
                      f"{label}: a Recent card with a picture leads with it, edge to edge (Keith, 21 Dec: {pic})")
                check(page.locator("#recent .rc[data-kind=page] .card-pic").count() == 0, f"{label}: cards without a picture stay as they were")
                check(page.locator("#recent .rc", has_text="3 rows edited").count() == 1 and rrow.locator(".rc-k").inner_text().strip() == "Parked actions"
                      and rrow.locator(".rc-m").inner_text() == "Edited today", f"{label}: Recent says what changed and when, and shows a row under its table")
                ex = page.locator("#recent .rc[data-kind=page]", has_text="Lessons from the course").locator(".rc-x").inner_text()
                check(" · " in ex and not ex.rstrip("…").endswith(("·", " ")), f"{label}: Recent's excerpt keeps list items apart and ends on a whole word ({ex!r})")
                hs = page.evaluate("[parseFloat(getComputedStyle(document.querySelector('#parked .shelf-h h2')).fontSize), parseFloat(getComputedStyle(document.querySelector('#parked .item-card .tt')).fontSize)]")
                check(hs[0] > hs[1], f"{label}: a shelf's heading outranks its cards' titles ({hs})")
                rh = page.evaluate("[parseFloat(getComputedStyle(document.querySelector('section.recent .shelf-h h2')).fontSize), parseFloat(getComputedStyle(document.querySelector('#recent .rc-t')).fontSize)]")
                # HORD-131 (Keith, 22 Dec: "I'd go with large words") replaces his 19 Dec rule that these sit level with the heading.
                check(rh[1] > rh[0], f"{label}: Recent's titles are the picture on their cards, larger than its heading ({rh})")
                cut = page.eval_on_selector_all("#recent .words", "els => els.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)")
                check(not cut, f"{label}: no large word is cut off by its card {cut}")
                if w < 900:
                    sb = page.evaluate("[getComputedStyle(document.querySelector('.home .searchbox input')).backgroundColor, (() => { const t = document.createElement('i'); t.style.background = 'var(--ground)'; document.body.append(t); const c = getComputedStyle(t).backgroundColor; t.remove(); return c; })(), getComputedStyle(document.querySelector('.home .searchbox'), '::before').backgroundImage]")
                    check(sb[0] != sb[1] and "gradient" in sb[2], f"{label}: the floating search stands apart from the ground, with a fade behind it ({sb[:2]})")
                check(page.locator("#recent .rc-rows").count() == 0 and page.locator("#recent .rc[data-kind=table] .rc-x").count() == 0,
                      f"{label}: a table's card carries no list of rows (HORD-95)")
                check(page.locator("#home-areas .area-card .stone").count() == 0, f"{label}: an area's gem is its mark, with no line icon on its card")
                check(page.locator("#new-area").count() == 1 and page.locator(".head-add").is_hidden(), f"{label}: home's only way to make something is the New area card")
                pinned = page.eval_on_selector_all("section[aria-label=Pinned] .item-card .t", "els => els.map((e) => e.textContent)")
                check(pinned == ["Parked actions", "Lessons from the course"], f"{label}: Pinned is a shelf of cards ({pinned})")
                check(page.locator("section[aria-label=Pinned] .shelf-k", has_text="kept shelf · 2").count() == 1, f"{label}: a shelf says what kind it is and how many")
                sug = page.locator("section[data-shelf='mentions:Mil Beluir']")
                check(sug.locator(".item-card.dashed").count() >= 1 and sug.locator(".shelf-keep").count() == 1, f"{label}: a suggested shelf shows dashed cards with Keep and Hide")
                check(page.locator("#recent .rc[data-kind=table]", has_text="Parked actions").count() == 1 and page.locator("#recent .rc[data-kind=page]", has_text="Lessons from the course").count() == 1,
                      f"{label}: Recent across the Hord mixes tables, rows and pages")
                if w < 900:
                    sb = page.evaluate("[getComputedStyle(document.querySelector('.home .searchbox')).position, getComputedStyle(document.querySelector('#tabbar')).display]")
                    check(sb == ["fixed", "none"], f"{label}: on a phone home's search floats at the foot, with no bottom bar ({sb})")
                if w < 600:
                    # Keith (19 Dec, option B): on a phone home's cards sit in two columns, filled across, as in Keep.
                    two = page.evaluate("""['#parked', 'section[aria-label=Pinned]', 'section.recent', 'section[data-shelf="mentions:Mil Beluir"]'].map((q) => {
                      const cs = [...document.querySelectorAll(q + ' .cols2 > ul')]; const n = document.querySelectorAll(q + ' .item-card, ' + q + ' .rc').length;
                      if (cs.length !== 2 || n < 2) return [q, cs.length, n];
                      const cards = cs.map((u) => u.querySelector('.item-card, .rc'));
                      const [a, b] = [cards[0].getBoundingClientRect(), cards[1].getBoundingClientRect()];
                      return [q, cs.length, n, b.left > a.right && Math.abs(a.top - b.top) < 1, Math.round(a.width)]; })""")
                    second = page.eval_on_selector("#parked .cols2 > ul:last-child .item-card .tt", "e => e.textContent")
                    check(second == "Send the revised quote to the bakery", f"{label}: Parked fills across: its second action heads the right column ({second!r})")
                    check(all(len(t) == 5 and t[3] and t[4] > 140 for t in two) and page.evaluate("document.documentElement.scrollWidth <= innerWidth"),
                          f"{label}: on a phone home's cards sit in two columns, the second card beside the first ({two})")
                # Keith's Figma home (19 Dec): the areas are one compact list at every width, each led by its gem on a tile.
                if True:
                    cols = page.evaluate("getComputedStyle(document.querySelector('#home-areas')).gridTemplateColumns.split(' ').length")
                    check(cols == 1, f"{label}: the areas stack as one list ({cols})")
                    rows = page.evaluate("""[...document.querySelectorAll('#home-areas a.area-card')].map((a) => [Math.round(a.getBoundingClientRect().height),
                      a.querySelector('.ac-sum') ? getComputedStyle(a.querySelector('.ac-sum')).display : 'none', a.querySelector('.stone') ? 'present' : 'none', Math.round(a.querySelector('.ac-cut').getBoundingClientRect().width)])""")
                    check(all(h <= 66 and sum_ == "none" and st == "none" and 30 <= g <= 50 for h, sum_, st, g in rows),
                          f"{label}: the areas are a compact list, each led by its gem ({rows})")
                    room = page.evaluate("""[...document.querySelectorAll('#home-areas a.area-card')].map((a) => { const r = a.getBoundingClientRect(),
                      t = a.querySelector('.ac-cut').getBoundingClientRect(); return [t.top - r.top, r.bottom - t.bottom].map((x) => Math.round(x * 10) / 10); })""")
                    check(all(abs(over - under) <= 0.5 for over, under in room), f"{label}: an area's tile has the same room above and below it ({room})")
                    if w < 900:
                        hd = page.evaluate("""(() => { const h = document.querySelector('#top').getBoundingClientRect(), m = document.querySelector('#more-btn').getBoundingClientRect(),
                          s = document.querySelector('.home .searchbox').getBoundingClientRect(); return { h: Math.round(h.height), mb: Math.round(innerHeight - m.bottom), mr: Math.round(innerWidth - m.right), sr: Math.round(s.right), ml: Math.round(m.left), wm: !!document.querySelector('.wordmark.phone-only')?.offsetParent }; })()""")
                        check(hd["h"] <= 1 and not hd["wm"] and hd["mb"] < 60 and hd["mr"] <= 20 and hd["sr"] <= hd["ml"],
                              f"{label}: home on a phone has no header; its \u22ef sits at the foot beside the search (HORD-127: {hd})")
                        check(all(h <= 48 and g <= 32 for h, _, _, g in rows), f"{label}: phone rows draw tighter so Pinned starts on the first screen (HORD-130: {rows})")
                # Fills, not lines (Keith, 19 Dec): cards and the area list sit on a fill with no edge; the big search is rounded all
                # round with no underline.
                edges = page.evaluate("""[...document.querySelectorAll('#home-areas, #recent .rc, #parked .item-card, section[aria-label=Pinned] .item-card')].map((e) => {
                  const s = getComputedStyle(e); return [e.id || e.className, s.borderTopWidth, s.backgroundColor]; })""")
                check(all(b == "0px" and bg != "rgba(0, 0, 0, 0)" for _, b, bg in edges), f"{label}: cards sit on a fill with no edge ({[e for e in edges if e[1] != '0px' or e[2] == 'rgba(0, 0, 0, 0)'][:3]})")
                sbx = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('#search')); return [s.borderBottomWidth, s.borderTopLeftRadius, s.borderBottomRightRadius]; })()")
                check(sbx == ["0px", "16px", "16px"], f"{label}: the big search is rounded all round, with no underline ({sbx})")
                if w >= 900:
                    geo = page.evaluate("""(() => { const b = (q) => document.querySelector(q).getBoundingClientRect();
                      return [b('#search').right <= b('#recent').left, b('#home-areas').right <= b('#recent').left, Math.round(b('#home-areas').left - b('#search').left), Math.round(b('#home-areas').top - b('#search').bottom)]; })()""")
                    check(geo[0] and geo[1] and geo[2] == 0 and 0 < geo[3] <= 24, f"{label}: on a computer the search and the areas make a left column beside Recent ({geo})")
                audit(page, f"{label} home")
                page.screenshot(path=str(SHOTS / f"home-{w}-{scheme}.png"), full_page=True)
                page.fill("#search", "plumber")
                page.wait_for_selector("#hits .hit")
                check(page.locator("#hits .hit", has_text="Chase the plumber").count() == 1, f"{label}: search finds a row")
                page.fill("#search", "long reading")
                page.wait_for_selector("#hits .hit:has-text('Lessons from the course')")
                check(page.locator("#hits .hit .w", has_text="Work").count() == 1, f"{label}: search finds a page by its text, and says its area")
                check(page.locator("#hits .hit .snip mark").count() >= 1, f"{label}: a hit found by its text shows the words around them, marked")
                check(page.get_attribute("#hits .hit:has-text('Lessons from the course')", "data-tint") is not None, f"{label}: a result wears its area's colour")
                page.fill("#search", "wor")
                page.wait_for_selector("#hits .hit-area")
                check(page.locator("#hits li").first.locator(".hit-area", has_text="Work").count() == 1, f"{label}: an area is found by its name, first")
                if w == 1280 and scheme == "light":
                    page.fill("#search", "")
                    page.wait_for_selector("section[data-shelf='mentions:Mil Beluir'] .shelf-keep")
                    page.click("section[data-shelf='mentions:Mil Beluir'] .shelf-keep")
                    page.wait_for_selector("section[data-shelf='mentions:Mil Beluir'].kept")
                    check(any(c.get("action") == "shelf_answer" and c.get("state") == "kept" for c in page.evaluate("window.__HORD_CALLS__")), f"{label}: Keep keeps a suggested shelf")
                    page.click("section[aria-label=Pinned] .shelf-more")
                    page.wait_for_selector("main.shelf-all .shelf-grid .item-card")
                    check(page.locator("h1", has_text="Pinned").count() == 1 and page.evaluate("location.pathname") == "/s/pinned", f"{label}: See all opens the whole shelf")
                    page.goto(base + "/")
                    page.click("#new-area")
                    page.fill("#new-area-name", "Garden")
                    page.click("#new-area-make")
                    page.wait_for_url("**/a/garden")
                    check(True, f"{label}: New area makes an area and opens it")
                    page.wait_for_selector("#area-summary-btn")
                    page.click("#area-summary-btn")
                    page.fill("#area-summary", "Beds, seeds and the shed.")
                    page.press("#area-summary", "Enter")
                    page.wait_for_selector("#area-summary-btn:has-text('Beds, seeds and the shed.')")
                    check(True, f"{label}: an area's line is written on its index card")
                    page.goto(base + "/")
                    page.fill("#search", "long reading")
                    page.wait_for_selector("#hits .hit:has-text('Lessons from the course')")
                page.locator("#hits .hit", has_text="Lessons from the course").click()

                # Page: reading view in Newsreader.
                page.wait_for_selector("#reading h2")
                check(page.url.endswith("/r/" + PAGE1), f"{label}: a page has its own address")
                bq = page.eval_on_selector("#reading blockquote", "e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).borderLeftWidth]")
                check(bq[0] in ("rgba(0, 0, 0, 0)", "transparent") and bq[1] == "2px", f"{label}: a quote is a rule down the left, not a filled box ({bq})")
                gap = page.evaluate("(() => { const t = document.querySelector('.page-title, #page-title-read, #page-title'); const h = document.querySelector('#reading h2'); return Math.round(h.getBoundingClientRect().top - t.getBoundingClientRect().bottom); })()")
                check(gap >= 28, f"{label}: a heading that opens a page sits clear of the title ({gap}px)")
                font = page.eval_on_selector("#reading p", "e => getComputedStyle(e).fontFamily")
                check(font.startswith('"Newsreader"') or font.startswith("Newsreader"), f"{label}: page text set in Newsreader ({font})")
                size = page.eval_on_selector("#reading p", "e => parseFloat(getComputedStyle(e).fontSize)")
                check(size >= 18, f"{label}: page text at reading size ({size}px)")
                check(page.locator("#reading table").count() == 1 and page.locator("#reading blockquote").count() == 1, f"{label}: markdown tables and quotes render")
                check(page.locator("#area-switch", has_text="Work").count() == 1, f"{label}: the page says its area")
                if w >= 900:
                    check(page.locator("#area-switch", has_text="Work").is_visible() and page.locator("#trail-now").is_visible(), f"{label}: the header shows Hord / area / the page (HORD-26)")
                    check(page.locator("#rail").is_visible() and page.locator("#tree").is_visible(), f"{label}: the rail and the tree sit beneath the header on a page (HORD-26)")
                    # Every icon in the rail names a symbol its file holds (HORD-42: empty squares where #t was missing).
                    missing = page.evaluate("""(async () => { const out = [];
                      for (const u of document.querySelectorAll('#rail use')) { const [file, id] = u.getAttribute('href').split('#');
                        const t = await (await fetch(file)).text(); if (!t.includes(`id="${id}"`)) out.push(u.getAttribute('href')); }
                      return out; })()""")
                    check(not missing and page.locator("#rail use").count() >= 1 and page.locator("#rail .gem path").count() >= 3, f"{label}: every rail icon and gem draws ({missing})")
                    check(page.locator("#rail #rail-parked[href='/c/parked-actions']").count() == 1, f"{label}: Parked actions sits in the rail beside Home")
                    hb = page.locator("#top").bounding_box(); rb = page.locator("#rail").bounding_box()
                    check(hb["x"] == 0 and hb["width"] >= w - 1 and rb["y"] >= hb["y"] + hb["height"] - 1, f"{label}: the header runs the full width, the rail beneath it")
                else:
                    check(page.locator("#up-link", has_text="Work").is_visible() and page.locator("#tabbar").is_visible(), f"{label}: the header shows the way back up; the bottom bar sits below (HORD-26)")
                top0 = page.locator("#top").bounding_box()["y"]
                page.mouse.wheel(0, 600); page.wait_for_timeout(100)
                check(abs(page.locator("#top").bounding_box()["y"] - top0) < 1, f"{label}: the top bar stays put while the page scrolls")
                # Keith (26 Dec): on a laptop the header ends on a line, so it reads apart from the page.
                line = page.evaluate("(() => { const s = getComputedStyle(document.querySelector('#top')); return [s.borderBottomWidth, s.borderBottomColor, s.backgroundColor]; })()")
                check((line[0] == "1px" and line[1] != line[2]) if w >= 900 else line[0] == "0px", f"{label}: the header ends on a line from 900px, and has none on a phone ({line})")
                page.mouse.wheel(0, -600)
                check(page.locator(".inside .hit", has_text="Lesson one").count() == 1, f"{label}: pages inside are listed")
                audit(page, f"{label} page")
                page.screenshot(path=str(SHOTS / f"page-{w}-{scheme}.png"), full_page=True)
                if w == 1280 and scheme == "light":
                    # HORD-20 for pages: Add icon above the title; the stone then changes or removes it.
                    check(page.locator("#page-icon", has_text="Add icon").count() == 1, f"{label}: a page without an icon offers Add icon")
                    page.click("#page-icon")
                    page.fill("#icon-q", "compass")
                    page.click('#icons .icon-pick[aria-label="compass"]')
                    page.wait_for_selector('#page-icon use.st[href*="/compass.svg"]', timeout=5000)
                    check(True, f"{label}: the page shows its new stone")
                    page.screenshot(path=str(SHOTS / f"page-icon-{w}-{scheme}.png"), full_page=False)
                    page.click("#page-icon")
                    page.click("#icon-remove")
                    page.wait_for_selector("#page-icon:text('Add icon')", timeout=5000)
                    check(True, f"{label}: a page's icon can be removed")
                page.locator("#reading a", has_text="the first lesson").click()
                page.click("#link-open")
                page.wait_for_function("document.querySelector('#page-title')?.value === 'Lesson one: framing the problem'")
                check(page.locator("#trail .step a", has_text="Lessons from the course").count() == 1, f"{label}: a page link opens in the app, with its trail")
                # HORD-26 step 4: a line that is only a link to a table shows the table, with its own views.
                page.wait_for_selector("#reading .embed .embed-rows li")
                n_rows = page.locator("#reading .embed .embed-rows li").count()
                tabs = page.eval_on_selector_all("#reading .embed-tabs button", "els => els.map((e) => e.textContent)")
                check(n_rows == 8 and tabs == ["Open", "Board"] and page.locator("#reading .embed-more").count() == 1, f"{label}: a table sits inside the page with its views ({n_rows} rows, {tabs})")
                check(page.get_attribute("#reading .embed-open", "href").startswith("/c/parked-actions?view="), f"{label}: the embed opens the table in full")
                lh = page.evaluate("document.querySelector('#reading p a:not([class])').getBoundingClientRect().height")
                check(lh >= 24, f"{label}: a link in running text is at least 24px tall ({lh:.0f})")
                back = page.eval_on_selector_all("#linked-from a", "els => els.map((e) => [e.getAttribute('href'), e.querySelector('.t').textContent])")
                check(back == [["/r/" + PAGE1, "Lessons from the course"]], f"{label}: Linked from lists the page that links here ({back})")
                first = page.evaluate("(() => { const a = document.querySelector('a[href], button, input, [tabindex]:not([tabindex=\"-1\"])'); return [a.className, a.getAttribute('href')]; })()")
                check(first == ["skip", "#main"] and page.locator("main#main").count() == 1, f"{label}: the first focus stop skips to the content ({first})")
                page.click("#reading .embed-tabs button:has-text('Board')")
                page.wait_for_selector("#reading .embed-tabs button[aria-pressed=true]:has-text('Board')")
                check(True, f"{label}: the embed switches between the table's views")
                audit(page, f"{label} embed")
                if scheme == "light":
                    page.locator("#reading .embed").screenshot(path=str(SHOTS / f"embed-{w}.png"))

                # Areas: a rail and the area's tree from 900 px; on the phone, the bottom bar's Areas opens the drawer.
                if w < 900:
                    check(not page.locator("#rail").is_visible(), f"{label}: no rail on a phone")
                    # ← climbs the trail; at the top (an area, home) the header shows Hord.
                    page.click("#up-link")
                    page.wait_for_function("document.querySelector('#page-title')?.value === 'Lessons from the course'")
                    page.click("#up-link")
                    page.wait_for_selector("#area-pages .hit")
                    check(page.locator("#up-link").count() == 0, f"{label}: ← climbs to the area, where the trail ends (HORD-16)")
                    page.click("#areas-btn")
                    page.wait_for_selector("#drawer .nav")
                    check(page.locator("#drawer .nav a", has_text="Lurûn").count() == 1 and page.locator("#drawer .nav a", has_text="Scratch").count() == 0, f"{label}: the drawer lists the areas, scratch hidden")
                    audit(page, f"{label} drawer")
                    page.screenshot(path=str(SHOTS / f"drawer-{w}-{scheme}.png"), full_page=False)
                    page.locator("#drawer .nav a", has_text="Work").click()
                    page.wait_for_selector("#drawer", state="hidden")
                else:
                    check(page.locator("#rail a[aria-label='Lurûn']").count() == 1 and page.locator("#rail a[aria-label='Scratch']").count() == 0, f"{label}: the rail lists the areas, scratch hidden")
                    check(page.locator("#rail a[aria-label='Home']").count() == 1 and not page.locator("#tabbar").is_visible(), f"{label}: the rail starts with Home; no bottom bar on a computer")
                    check(page.locator("#tree .tree-row a", has_text="Lessons from the course").count() == 1, f"{label}: the tree lists the area's pages")
                    page.click("#tree .disc[aria-label='Open Lessons from the course']")
                    page.wait_for_selector("#tree .tree-row a:has-text('Lesson one')")
                    check(page.locator("#tree .tree-row a[aria-current=page]", has_text="Lesson one").count() == 1, f"{label}: the tree opens a page to the pages inside it and marks where you are")
                    audit(page, f"{label} tree")
                    page.screenshot(path=str(SHOTS / f"tree-{w}-{scheme}.png"), full_page=False)
                    page.click("#tree-fold")
                    page.wait_for_selector("#tree", state="detached")
                    page.reload(); page.wait_for_selector("#page-title")
                    check(page.locator("#tree").count() == 0, f"{label}: a folded tree stays folded (remembered)")
                    check(page.locator("#tree-btn").count() == 1, f"{label}: with the tree folded, the rail offers to open it")
                    page.click("#tree-btn")
                    page.wait_for_selector("#tree")
                    check(page.locator("#tree-btn").count() == 0, f"{label}: one fold control at a time")
                    check(page.get_attribute("#area-go", "href") == "/a/work", f"{label}: the area's name in the trail goes to the area (HORD-88)")
                    page.click("#area-switch-btn")
                    page.wait_for_selector("#area-menu")
                    check(page.locator("#area-menu a", has_text="Lurûn").count() == 1, f"{label}: the area switcher lists the areas")
                    names = page.eval_on_selector_all("#area-menu [role=menuitem]", "els => els.map(e => e.textContent)")
                    check(names[0] == "All areas" and page.locator("#area-menu [aria-current=true] .tick").count() == 1, f"{label}: the switcher starts with All areas and ticks this area ({names[:3]})")
                    page.keyboard.press("ArrowDown")
                    check(page.evaluate("document.activeElement.getAttribute('role')") == "menuitem", f"{label}: arrow keys move through the switcher")
                    page.keyboard.press("Escape")
                    page.locator("#rail a[aria-label='Work']").click()
                page.wait_for_selector("#area-pages .hit")
                check(page.locator("#area-pages .hit", has_text="Lessons from the course").count() == 1, f"{label}: the area lists its pages")
                # HORD-26 step 2: the index card, with 26 weeks of activity and what changed lately.
                page.wait_for_selector("#area-recent .hit")
                sq = page.eval_on_selector_all(".activity .sq", "els => ({ n: els.length, on: els.filter((e) => /l[1-4]/.test(e.className)).length, w: Math.round(els[0].getBoundingClientRect().width), h: Math.round(els[0].getBoundingClientRect().height) })")
                check(sq["n"] == 182 and sq["on"] > 20 and sq["w"] == sq["h"] and sq["w"] >= 6, f"{label}: the activity card shows 26 weeks, one square a day ({sq})")
                check(page.locator("#area-recent .hit", has_text="Lessons from the course").count() == 1, f"{label}: the index card lists recent changes")
                if w >= 1280:
                    cols = page.eval_on_selector_all(".idx-col", "els => els.map((e) => Math.round(e.getBoundingClientRect().left))")
                    check(len(cols) == 2 and cols[0] < cols[1], f"{label}: the index card sits in two columns ({cols})")
                    check(page.eval_on_selector(".idx-nav", "e => getComputedStyle(e).position") == "sticky", f"{label}: the tables and pages stay in view as the page scrolls (HORD-129)")
                    gw = page.eval_on_selector_all(".area.idx > .idx-col", "els => els.map((e) => Math.round(e.getBoundingClientRect().width))")
                    check(len(gw) == 2 and abs((gw[1] + 24) / (gw[0] + 24) - 2) < 0.05, f"{label}: the area sits on the 12-column grid, 4 and 8 (HORD-132: {gw})")
                order = page.eval_on_selector_all(".area.idx section.panel", "els => els.map((e) => [e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().left)])")
                foil = page.evaluate(FOIL)
                check(foil and foil["lit"] and foil["h"] == 84 and foil["tones"] > 20 and foil["hidden"] and page.locator("h1 .title-tile.cut").count() == 1,
                      f"{label}: the area opens on a band of its foil, and keeps its own gem (HORD-131: {foil})")
                check(page.locator("#area-empty").count() == 0, f"{label}: an area with pages has no empty note")
                first = sorted(order, key=lambda x: (x[2], x[1]))[0][0] if w >= 900 else sorted(order, key=lambda x: x[1])[0][0]
                check(first == "Tables", f"{label}: tables lead the area, Activity after (HORD-129: {order})")
                if scheme == "light":
                    page.screenshot(path=str(SHOTS / f"area-index-{w}.png"), full_page=True)
                audit(page, f"{label} area")
                rail = page.eval_on_selector_all("#rail .rail-btn .gem", "els => els.map((e) => getComputedStyle(e).stroke)") if w >= 900 else []
                # Keith, 15 Dec: the title leads with Home's tile (the full engraving on its tint), apart from the name.
                tile = page.evaluate("""() => { const t = document.querySelector('h1 .title-tile[data-tint]'); if (!t) return null;
                  const s = getComputedStyle(t); return { bg: s.backgroundColor, gap: parseFloat(s.marginRight) }; }""")
                check(tile is not None and tile["bg"] != "rgba(0, 0, 0, 0)" and tile["gap"] >= 8, f"{label}: the title's gem is Home's tinted tile, spaced from the name ({tile})")
                check(page.locator("h1 .title-tile").count() == 1 and (w < 900 or (len(rail) == 3 and len(set(rail)) == 3)),
                      f"{label}: an area's gem is its mark, in its title and in the rail, each in its own colour ({rail})")
                if w >= 900:
                    cur = page.eval_on_selector("#rail .rail-btn[aria-current=true]", "e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).getPropertyValue('--tint-wash').trim(), e.dataset.tint]")
                    probe = page.evaluate("v => { const d = document.createElement('div'); d.style.background = v; document.body.appendChild(d); const c = getComputedStyle(d).backgroundColor; d.remove(); return c; }", cur[1])
                    check(cur[2] and cur[0] == probe, f"{label}: the current area's rail button washes in its gem's colour ({cur}, {probe})")

                if scheme == "light":
                    # A new page in the area, kept once it has a name. The + offers New page first, then New table.
                    page.click("#add" if w >= 900 else "#bar-add")
                    page.wait_for_selector("#add-menu")
                    items = page.eval_on_selector_all("#add-menu [role=menuitem]", "els => els.map(e => e.textContent)")
                    check(items == ["New page", "New table"], f"{label}: in an area the + offers New page and New table ({items})")
                    page.click("#add-default")
                    page.wait_for_selector("#page-title")
                    page.wait_for_selector("#reading.live-body")
                    check(page.locator("#edit-btn").count() == 0, f"{label}: a page is written where it's read, with no Edit button (HORD-24)")
                    # HORD-96: text written before the name keeps the page, called New page until it has one.
                    page.click("#reading")
                    page.keyboard.type("A first line")
                    page.locator("#reading").blur()
                    page.wait_for_selector("#saved:text('Kept.')")
                    made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create_page"]
                    check(made and made[-1]["area"] == "work" and made[-1]["title"] == "New page", f"{label}: a new page with text but no name is kept in its area as New page")
                    page.fill("#page-title", "Notes on the second lesson")
                    page.locator("#page-title").blur()
                    page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update' && c.title === 'Notes on the second lesson')")
                    check(True, f"{label}: then its name keeps")
                    check("/r/" in page.url, f"{label}: a new page gets its address once kept")
                    last_body = lambda: ([c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update" and "body" in c] or [{}])[-1].get("body", "")
                    page.click("#reading")
                    page.keyboard.press("Control+a")
                    page.keyboard.type("# Heading")
                    page.keyboard.press("Enter")
                    page.keyboard.type("Some ")
                    page.keyboard.press("Control+i"); page.keyboard.type("thoughts"); page.keyboard.press("Control+i")
                    page.keyboard.type(".")
                    page.locator("#reading").blur()
                    page.wait_for_function("(window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body === '# Heading\\n\\nSome *thoughts*.'")
                    check(True, f"{label}: page text autosaves as markdown")
                    # HORD-107: a web page pastes with its shape, kept as markdown.
                    page.click("#reading p")
                    page.keyboard.press("End"); page.keyboard.press("Enter")
                    page.evaluate("""() => { const d = new DataTransfer();
                      d.setData('text/html', '<meta charset=utf-8><h2>From the web</h2><p>A <strong>bold</strong> and <em>quiet</em> line with <a href="https://example.com/a b">a link</a>.<br>Next line.</p><ul><li>One</li><li>Two<ul><li>Two and a half</li></ul></li></ul><ol start="3"><li>Third</li></ol><blockquote><p>Said once.</p></blockquote><p><img src="https://img.test/x.png" alt="A view"><img src="data:image/png;base64,AA"></p><p><span style="font-weight:700">Docs bold</span> <code>a_b</code></p><table><tr><th>Week</th><th>Topic</th></tr><tr><td>1</td><td>Framing</td></tr></table><script>x</script>');
                      d.setData('text/plain', 'From the web');
                      document.querySelector('#reading').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }""")
                    page.wait_for_selector("#reading h2:text('From the web')")
                    page.locator("#reading").blur()
                    page.wait_for_function("((window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body || '').includes('Framing')")
                    md = re.sub(r" +\|", " |", last_body())  # a table's cells may be padded to line up
                    for bit in ("## From the web", "A **bold** and *quiet* line with [a link](https://example.com/a%20b)", "- One", "  - Two and a half", "3. Third",
                                "> Said once.", "![A view](https://img.test/x.png)", "**Docs bold** `a_b`", "| Week | Topic |", "| 1 | Framing |"):
                        check(bit in md, f"{label}: a web page pastes as markdown: {bit!r}" + ("" if bit in md else f" ({md!r})"))
                    check("data:" not in md and "<script" not in md and "x</" not in md, f"{label}: pasting drops inline image data and scripts")
                    # HORD-87: the Image button takes a picture's address and puts it in at the caret.
                    page.click("#reading h1")
                    page.keyboard.press("End")
                    page.click("#image-btn")
                    page.wait_for_selector("#image-pop")
                    check(page.is_disabled("#image-add"), f"{label}: Add picture waits for an address")
                    page.fill("#image-url", "not a link")
                    check(page.is_disabled("#image-add"), f"{label}: Add picture needs a web address")
                    page.fill("#image-url", base + "/kept-lantern.png")  # gone from its site: Hord's copy stands in (HORD-134)
                    page.fill("#image-alt", "The hoard lantern")
                    page.wait_for_function("document.querySelector('#image-pop img.img-peek')?.complete")
                    check(page.get_attribute("#image-pop img.img-peek", "referrerpolicy") == "no-referrer", f"{label}: the form shows the picture before adding it")
                    if w == 1280: page.screenshot(path=str(SHOTS / f"image-insert-{w}.png"))
                    page.click("#image-add")
                    page.wait_for_selector("#image-pop", state="detached")
                    page.wait_for_function("document.querySelector('#reading img.md-img[alt=\"The hoard lantern\"]')?.complete")
                    check(page.get_attribute("#reading img.md-img", "referrerpolicy") == "no-referrer", f"{label}: the page shows the picture, asked without a referrer")
                    page.wait_for_function("(() => { const i = document.querySelector('#reading img.md-img'); return i.src.endsWith('/icon-192.png') && i.naturalWidth > 0; })()")
                    page.locator("#reading").blur()
                    page.wait_for_function("((window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body || '').includes('lantern')")
                    pic = f"![The hoard lantern]({base}/kept-lantern.png)"
                    md = last_body()
                    check(md.startswith("# Heading\n\n" + pic + "\n\n"), f"{label}: the picture goes in at the caret on its own line, under its own address ({md[:80]!r})")
                    # HORD-85: @ links a page or row; / Show a table puts a table in place. The list keeps the caret in the text.
                    page.click("#reading table td:has-text('Framing')")
                    page.keyboard.press("Control+End")
                    page.keyboard.press("Enter")
                    page.keyboard.type("See @plumb")
                    page.wait_for_selector("#assist .assist-item:has-text('Chase the plumber')")
                    check(page.evaluate("document.activeElement.id") == "reading", f"{label}: the @ list leaves the caret in the text")
                    mention_id = page.get_attribute("#assist .assist-item:has-text('Chase the plumber')", "id")[len("assist-"):]
                    if w == 1280: page.screenshot(path=str(SHOTS / f"mention-{w}.png"))
                    page.keyboard.press("Enter")
                    page.wait_for_selector("#assist", state="detached")
                    page.keyboard.type("and @")
                    page.wait_for_selector("#assist .assist-note:has-text('Type to find')")
                    page.keyboard.press("Escape")
                    page.wait_for_selector("#assist", state="detached")
                    check(page.evaluate("document.activeElement.id") == "reading", f"{label}: Esc closes the list and keeps writing")
                    if w < 500:
                        # HORD-133: on a phone the tap blurs the text before the item's click lands; the item must still run.
                        page.keyboard.press("Enter")
                        page.keyboard.type("/divid")
                        page.wait_for_selector("#assist-hr")
                        page.evaluate("document.activeElement.blur()")
                        page.tap("#assist-hr")
                        page.wait_for_selector("#reading hr")
                        page.wait_for_function("document.activeElement?.id === 'reading'")
                        page.wait_for_selector("#assist", state="detached")
                        check(True, f"{label}: a tapped / item still goes in after the text loses focus, and writing carries on")
                    page.keyboard.press("Enter")
                    page.keyboard.type("/show")
                    page.click("#assist-embed")
                    page.keyboard.type("park")
                    page.wait_for_selector("#assist-parked-actions[aria-selected=true]")
                    page.keyboard.press("Enter")
                    page.wait_for_selector("#reading .embed .embed-rows li")
                    page.locator("#reading").blur()
                    page.wait_for_function("((window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body || '').includes('/c/parked-actions')")
                    md = last_body()
                    check(f"](/r/{mention_id}) and @" in md and "[Parked actions](/c/parked-actions)" in md, f"{label}: the link and the table are kept as markdown links ({md[-120:]!r})")
                    # Following a link: the chip beside the caret opens it (a phone has no Cmd-click).
                    page.click(f"#reading p a[href='/r/{mention_id}']")
                    page.click("#link-open")
                    page.wait_for_selector("#row-linked-from .hit:has-text('Notes on the second lesson')")
                    check(True, f"{label}: the linked row lists the page under Linked from")
                    page.go_back()
                    page.wait_for_selector("#reading img.md-img")
                    check(True, f"{label}: back on the page, it shows as written")
                    # Move the new page to another area; the trail follows.
                    page.click("#bar-more"); page.click("#move-btn")
                    page.locator("#move .hit", has_text="Lurûn").click()
                    page.wait_for_selector("#area-switch:has-text('Lurûn')", state="attached")
                    mv = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "move"]
                    check(mv and mv[-1].get("area") == "lurun" and mv[-1].get("parent") is None, f"{label}: a page moves to another area")
                    check(page.locator("#move").count() == 0, f"{label}: the move sheet closes after moving")
                    # Pin and unpin a table from its own top bar.
                    page.goto(base + "/c/parked-actions")
                    page.wait_for_selector("#pin-btn[aria-pressed=true]")
                    page.click("#pin-btn")
                    page.wait_for_selector("#pin-btn[aria-pressed=false]")
                    pins = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "pin"]
                    check(pins and pins[-1] == {"action": "pin", "id": "parked-actions", "pinned": False}, f"{label}: a table unpins from its top bar")
                    page.click("#bar-more"); page.click("#move-btn")
                    check(page.locator("#move .hit", has_text="Outside the areas").is_disabled(), f"{label}: a table's move sheet marks where it is now")
                    page.keyboard.press("Escape")
                check(not errors, f"{label}: no script errors {errors[:2]}")
                ctx.close()
        # HORD-20: a new table from an area.
        for w in (1280, 390):
            label = f"{w} new table"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/a/work")
            page.wait_for_selector("#new-table-btn")
            if w < 900:  # Keith (21 Dec): an area's page drops the phone header too, as home does; ⋯ floats at the foot.
                hd = page.evaluate("""(() => { const h = document.querySelector('#top').getBoundingClientRect(), m = document.querySelector('#more-btn').getBoundingClientRect();
                  return { h: Math.round(h.height), mb: Math.round(innerHeight - m.bottom), mr: Math.round(innerWidth - m.right) }; })()""")
                check(hd["h"] <= 60 and hd["mr"] <= 20 and page.locator("#up-link, .wordmark.phone-only, #head-q").evaluate_all("els => els.every((e) => !e.offsetParent)")
                      and page.locator("#more-btn").is_visible() and page.locator("#tabbar").is_visible(),
                      f"{label}: an area on a phone has no header bar; \u22ef stays at the top right and the bottom bar keeps Home and New ({hd})")
                audit(page, f"{label} area")
                if w == 390: page.screenshot(path=str(SHOTS / f"area-noheader-{w}.png"))
            page.click("#new-table-btn")
            page.wait_for_selector("#new-table #table-name")
            page.click("#table-make")
            page.wait_for_selector("#table-name-need")
            try: page.wait_for_function("document.activeElement && document.activeElement.id === 'table-name'", timeout=3000)
            except Exception: pass
            foc = page.evaluate("document.activeElement.id")
            check(page.locator("#table-make").is_enabled() and foc == "table-name"
                  and "name" in page.inner_text("#table-name-need"), f"{label}: Make table says a table needs a name (HORD-140) (focus on {foc!r})")
            ph = page.evaluate("(() => { const i = document.querySelector('#table-name'); return [i.placeholder, getComputedStyle(i, '::placeholder').color, getComputedStyle(i).color]; })()")
            check(ph[0].startswith("e.g. ") and ph[1] != ph[2], f"{label}: the placeholder reads as a hint ({ph})")
            page.fill("#table-name", "Reading list")
            # HORD-139: a refusal looks like one (amber, a warning mark, stays) and shows beside the field that caused it too.
            page.evaluate("window.__HORD_REFUSE__ = ['create_collection', 'Work already has a table called Reading list. Pick another name.']")
            page.click("#table-make")
            page.wait_for_selector("#toast.err-toast[role=alert]")
            page.wait_for_selector("#table-name-need")
            look = page.evaluate("""(() => { const t = document.querySelector('#toast'), cs = getComputedStyle(t);
              return { bg: cs.backgroundColor, ink: cs.color, mark: !!t.querySelector('.ic-box use[href*="warning-circle"]'),
                       beside: document.querySelector('#table-name-need').textContent }; })()""")
            check(look["mark"] and "Reading list" in look["beside"] and look["bg"] != "rgb(51, 42, 33)",
                  f"{label}: a refusal is amber with a warning mark, and shows beside the name too ({look})")
            audit(page, f"{label} refusal")
            if w in (1280, 390):
                page.screenshot(path=str(SHOTS / f"refusal-{w}-light.png"))
                page.emulate_media(color_scheme="dark"); page.wait_for_timeout(100)
                page.screenshot(path=str(SHOTS / f"refusal-{w}-dark.png"))
                audit(page, f"{label} refusal dark")
                page.emulate_media(color_scheme="light")
            page.click("#toast-close")
            page.click('#new-table .shape-opt:has-text("Tasks")')
            audit(page, f"{label} sheet")
            if w == 1280: page.screenshot(path=str(SHOTS / f"new-table-{w}-light.png"))
            page.click("#table-make")
            page.wait_for_url("**/c/reading-list")
            made = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'create_collection').pop()")
            check(made.get("name") == "Reading list" and made.get("area") == "work" and made.get("shape") == "tasks", f"{label}: the table is made in its area with its shape")
            page.go_back()  # in the app, so the fake keeps the new table
            page.wait_for_selector('#main [aria-label="Tables"] a:has-text("Reading list")')
            check(True, f"{label}: the area lists the new table")
            # Keith (26 Dec): a sliver parts each table, and each page, from the next. The fake area is short, so its rows are doubled.
            parts = page.evaluate("""[...document.querySelectorAll('.idx-nav .list')].map((u) => { const twin = u.lastElementChild.cloneNode(true); u.append(twin);
              const w = [...u.children].map((li) => parseFloat(getComputedStyle(li).borderTopWidth)); twin.remove(); return w; })""")
            check(len(parts) == 2 and all(x > 0 for p in parts for x in p), f"{label}: tables and pages are parted from one another, and from their heading ({parts})")
            # Keith (27 Dec): the slivers run the panel's full width, and the heading sits midway between the panel's top and the first.
            runs = page.evaluate("""[...document.querySelectorAll('.idx-nav .list')].map((u) => { const p = u.closest('.panel').getBoundingClientRect(), r = u.firstElementChild.getBoundingClientRect(), h = u.closest('.panel').querySelector('h2').getBoundingClientRect();
              return [r.left - p.left, p.right - r.right, (h.top + h.height / 2) - (p.top + r.top) / 2].map((n) => Math.round(n * 10) / 10); })""")
            check(len(runs) == 2 and all(abs(x) <= 1 for p in runs for x in p), f"{label}: the slivers run edge to edge, the heading centred above the first ({runs})")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-56: a table from a CSV file, with the types guessed and checked first; any view downloads as CSV.
        CSV = ("\ufeffName,Status,Tags,Due,Done,Score,Link,Notes\r\n" + "".join(
            f'Book {i},{["To read", "Reading", "Read"][i % 3]},"{["fiction, loan", "fiction", "history, loan"][i % 3]}",'
            f'"December {i % 28 + 1}, 2026",{"Yes" if i % 2 else "No"},{i * 3},https://example.com/{i},"Said ""hi"", once {i}"\r\n'
            for i in range(25)))
        for w in (1280, 390):
            label = f"{w} csv import"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/a/work")
            page.click("#new-table-btn")
            page.wait_for_selector("#new-table #table-name")
            with page.expect_file_chooser() as fc:
                page.click('#new-table .shape-opt:has-text("From a CSV file")')
            fc.value.set_files(files=[{"name": "Books 0123456789abcdef0123456789abcdef.csv", "mimeType": "text/csv", "buffer": CSV.encode("utf-8")}])
            page.wait_for_selector("#csv-cols")
            check(page.input_value("#table-name") == "Books", f"{label}: the table takes the file's name, without Notion's id")
            types = page.eval_on_selector_all("#csv-cols select", "els => els.map((e) => e.value)")
            check(types == ["select", "multi_select", "date", "checkbox", "number", "url", "text"], f"{label}: each column's type is guessed {types}")
            check(page.input_value("#csv-title") == "0", f"{label}: row titles come from the first column")
            check("25 rows" in page.inner_text("#table-make"), f"{label}: the button says how many rows come in")
            page.select_option('#csv-cols select[aria-label="Type of Due"]', "number")
            check(page.locator("#csv-cols .warn", has_text="25 values won").count() == 1, f"{label}: a type that doesn't fit says how many values will be left empty")
            page.select_option('#csv-cols select[aria-label="Type of Due"]', "date")
            page.select_option('#csv-cols select[aria-label="Type of Notes"]', "skip")
            audit(page, f"{label} preview")
            if w == 1280: page.screenshot(path=str(SHOTS / f"csv-import-{w}-light.png"))
            page.click("#table-make")
            page.wait_for_url("**/c/books")
            calls = page.evaluate("window.__HORD_CALLS__")
            made = [c for c in calls if c["action"] == "create_collection"][-1]
            cols = [(c["name"], c["type"]) for c in made.get("columns", [])]
            check(made.get("title_name") == "Name" and made.get("shape") == "blank" and cols == [("Status", "select"), ("Tags", "multi_select"), ("Due", "date"), ("Done", "checkbox"), ("Score", "number"), ("Link", "url")],
                  f"{label}: the table is made with the checked columns, Notes left out {cols}")
            check(sorted(made["columns"][0].get("options", [])) == ["Read", "Reading", "To read"], f"{label}: a select brings its options")
            batches = [c for c in calls if c["action"] == "create" and c.get("collection") == "books"]
            check([len(b["records"]) for b in batches] == [20, 5], f"{label}: rows come in twenties")
            first = batches[0]["records"][1] if batches else {}
            check(first.get("title") == "Book 1" and first.get("properties") == {"c0": "Reading", "c1": ["fiction"], "c2": "2026-12-02", "c3": True, "c4": 3, "c5": "https://example.com/1"},
                  f"{label}: values are converted to their types {first}")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        ctx = browser.new_context(viewport={"width": 1280, "height": 860}, color_scheme="light", accept_downloads=True)
        ctx.add_init_script(fake_js())
        page = ctx.new_page()
        page.goto(base + "/c/parked-actions")
        page.wait_for_selector("main .tr.row")
        page.click("#views .view-tab[aria-current='true']")
        page.wait_for_selector("#view-menu-csv")
        with page.expect_download() as dl:
            page.click("#view-menu-csv")
        text = Path(dl.value.path()).read_text(encoding="utf-8-sig")
        lines = text.strip().splitlines()
        shown = page.locator("main .tr.row").count()
        heads = page.eval_on_selector_all("main .tr.th [role=columnheader]", "els => els.map((e) => e.textContent.trim())")
        check(lines[0].split(",")[:2] == heads[:2], f"1280 csv export: the header follows the table's columns {lines[0][:60]} {heads[:2]}")
        check(len(lines) - 1 == shown, f"1280 csv export: one line a row ({len(lines) - 1} lines, {shown} rows)")
        check(dl.value.suggested_filename.endswith(".csv"), f"1280 csv export: the file is a .csv {dl.value.suggested_filename}")
        ctx.close()
        # HORD-58: tick rows (Shift for a range); the bulk bar takes the toolbar's place: Set…, Move…, Pin, Clear.
        for w in (1280, 390):
            label = f"{w} bulk edit"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            rows = page.locator("main .tr.row")
            titles = [rows.nth(i).locator("a.tl").inner_text() for i in range(3)]
            if w > 500:
                check(not page.locator("main .tr.row .row-tick").first.is_visible() or page.eval_on_selector("main .tr.row .row-tick", "e => getComputedStyle(e).opacity") == "0", f"{label}: the tickbox waits for the row's hover")
                rows.nth(0).hover()
                # 15 Dec: the tickbox sits inside the title cell, in line with the header's type icon, never past the table's edge.
                band = rows.nth(0).evaluate("e => { const t = e.querySelector('.row-tick input'), r = t.getBoundingClientRect(), c = e.getBoundingClientRect(), cell = e.querySelector('.td.t'), icon = document.querySelector('main .th .td.t .ty').getBoundingClientRect(); return { cell: getComputedStyle(cell).backgroundColor, row: getComputedStyle(e).backgroundColor, inside: r.left >= c.left - 1, lined: Math.abs(r.left - icon.left) < 1 }; }")
                check(band["cell"] == band["row"] and band["inside"] and band["lined"], f"{label}: the hovered row's band holds its tickbox, in line with the header's icon ({band})")
                check(tick_lines(page), f"{label}: each tickbox sits level with its title's first line")
                off = cells_off_line(page)
                check(not off, f"{label}: every value sits level with its title's first line ({off[:4]})")
                rows.nth(0).locator(".row-tick input").click()
                rows.nth(2).hover()
                rows.nth(2).locator(".row-tick input").click(modifiers=["Shift"])
            else:
                check(not rows.nth(0).locator(".row-tick").is_visible(), f"{label}: on touch the tickbox stays hidden until Select")
                rows.nth(0).locator(".row-more").click()
                page.click("#row-menu-select")
                page.wait_for_selector("#bulk-bar")
                check(rows.nth(1).locator(".row-tick").is_visible(), f"{label}: once one row is ticked, every row shows its tickbox")
                check(tick_lines(page), f"{label}: each tickbox sits level with its title's first line")
                off = cells_off_line(page)
                check(not off, f"{label}: every value sits level with its title's first line ({off[:4]})")
                rows.nth(1).locator(".row-tick input").click()
                rows.nth(2).locator(".row-tick input").click()
            page.wait_for_selector("#bulk-bar")
            check(page.inner_text("#bulk-bar .bulk-n") == "3 selected", f"{label}: the bar counts the ticked rows {page.inner_text('#bulk-bar .bulk-n')}")
            check(page.locator("#views").count() == 0, f"{label}: the bulk bar takes the view toolbar's place")
            check(rows.nth(1).get_attribute("aria-selected") == "true", f"{label}: {'Shift ticks the rows between' if w > 500 else 'a tickbox ticks its row'}")
            audit(page, f"{label} bar")
            page.screenshot(path=str(SHOTS / f"bulk-bar-{w}-light.png"))
            page.click("#bulk-set-btn")
            page.wait_for_selector("#bulk-set #bulk-col")
            page.select_option("#bulk-col", "pomodoros")
            page.fill("#bulk-val", "2")
            audit(page, f"{label} set")
            page.click("#bulk-go")
            page.wait_for_selector("#bulk-set", state="detached")
            ups = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update')")
            check(len(ups) == 3 and all(u.get("properties") == {"pomodoros": 2} for u in ups), f"{label}: Set… sets the column on each ticked row {ups[:1]}")
            page.wait_for_selector("#toast:has-text('Set Pomodoros to 2 on 3 rows.')")
            check(page.locator("#toast-undo").count() == 1, f"{label}: a toast says what changed, with undo")
            page.click("#bulk-move-btn")
            page.wait_for_selector("#move-row")
            check("Move 3 rows to" in page.inner_text("#move-row .crumb"), f"{label}: Move… moves the ticked rows together")
            page.keyboard.press("Escape")
            page.wait_for_selector("#move-row", state="detached")
            page.click("#bulk-pin-btn")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'pin').length === 3")
            check(True, f"{label}: Pin pins each ticked row")
            page.click("#bulk-clear")
            page.wait_for_selector("#views")
            check(page.locator("main .tr.row[aria-selected]").count() == 0, f"{label}: Clear lets every row go and the toolbar comes back")
            if w > 500:
                rows.nth(0).locator("a.tl").focus()
                page.keyboard.press("x")
                page.wait_for_selector("#bulk-bar")
                page.keyboard.press("Escape")
                page.wait_for_selector("#views")
                check(True, f"{label}: X ticks the focused row and Escape lets it go")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-59: a calendar view. A month grid with drag on a computer; an agenda from a picked day on a phone.
        cal_views = VIEWS + [{"id": "v-cal", "name": "Calendar", "kind": "calendar", "position": 2, "config": {
            "date_by": "due", "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}]}}]
        for w in (1280, 390):
            label = f"{w} calendar"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(views=cal_views))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions?view=v-cal")
            calls = lambda a: page.evaluate(f"window.__HORD_CALLS__.filter((c) => c.action === '{a}')")
            if w > 500:
                page.wait_for_selector("#calendar")
                check(page.inner_text("#cv-month") == "December 2026", f"{label}: opens on this month ({page.inner_text('#cv-month')})")
                check("Read chapter four" in page.inner_text("[data-day='2026-12-11']"), f"{label}: a row sits on its day")
                check(page.inner_text(".cv-n.today") == "9", f"{label}: today is marked")
                check(page.inner_text("#cv-undated .n") == "5", f"{label}: rows with no date wait below ({page.inner_text('#cv-undated .n')})")
                check(page.locator(".cv-wd").first.inner_text() == "Mon", f"{label}: weeks start on Monday")
                audit(page, label)
                page.screenshot(path=str(SHOTS / f"calendar-{w}-light.png"))
                page.locator(".cv-row", has_text="Send the revised quote").drag_to(page.locator("[data-day='2026-12-18']"))
                page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update')")
                ups = calls("update")
                check(ups[-1].get("properties") == {"due": "2026-12-18"}, f"{label}: a row dragged to another day takes that date ({ups[-1].get('properties')})")
                page.wait_for_selector("#toast:has-text('Moved Send the revised quote to the bakery to 18 Dec 2026.')")
                check("Send the revised quote" in page.inner_text("[data-day='2026-12-18']"), f"{label}: the row shows on its new day")
                page.click("#cv-next")
                check(page.inner_text("#cv-month") == "January 2027", f"{label}: the next month")
                check("Collect three reference maps" in page.inner_text("[data-day='2027-01-20']"), f"{label}: next month's rows")
                day = page.locator("[data-day='2027-01-05']")
                day.hover()
                day.locator(".cv-add").click()
                day.locator(".cv-new").fill("Book the boiler service")
                page.keyboard.press("Enter")
                page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'create')")
                made = calls("create")[-1]["records"][0]
                check(made["title"] == "Book the boiler service" and made["properties"] == {"due": "2027-01-05"}, f"{label}: + on a day adds a row on it ({made})")
                page.wait_for_selector("[data-day='2027-01-05'] .cv-row")
                page.click("#cv-today")
                check(page.inner_text("#cv-month") == "December 2026", f"{label}: Today comes back to this month")
                # A new view can be a calendar, placed by a date column.
                page.click("#view-add")
                page.wait_for_selector("#view-sheet")
                page.locator("#view-sheet .type-opt", has_text="Calendar").click()
                check(page.locator("#view-date option").all_inner_texts() == ["Due"], f"{label}: the sheet offers the date columns")
                check(page.locator("#view-group").count() == 0, f"{label}: a calendar has no grouping")
                page.fill("#view-name", "Due dates")
                page.click("#view-save")
                page.wait_for_selector("#view-sheet", state="detached")
                made = [c for c in calls("view") if c.get("op") == "create"][-1]
                check(made["kind"] == "calendar" and made["date_by"] == "due", f"{label}: the view is kept as a calendar by Due ({made})")
            else:
                page.wait_for_selector("#agenda")
                check(page.locator("#calendar").count() == 0, f"{label}: a phone shows the agenda, not the grid")
                check(page.input_value("#cv-from") == "2026-12-09", f"{label}: the agenda starts today")
                heads = page.locator(".agenda-day h2").all_inner_texts()
                check(heads[:2] == ["Fri 11 Dec", "Wed 16 Dec"], f"{label}: days in order from today ({heads[:3]})")
                check("2 earlier rows" in page.inner_text("#cv-earlier"), f"{label}: earlier rows are counted")
                audit(page, label)
                page.screenshot(path=str(SHOTS / f"calendar-{w}-light.png"))
                page.fill("#cv-from", "2027-01-01")
                page.wait_for_function("document.querySelector('.agenda-day h2')?.textContent === 'Wed 20 Jan 2027'")
                check(page.locator(".agenda-day").count() == 1, f"{label}: the date picker moves the agenda")
                page.click("#cv-today")
                check(page.input_value("#cv-from") == "2026-12-09", f"{label}: Today comes back")
                page.locator(".agenda-day .card").first.click()
                page.wait_for_url("**/r/*")
                check(True, f"{label}: a row opens from the agenda")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-67: the Kindle reader, on a made-up notebook page shaped like Amazon's: two pages of books, one book over two
        # pages of highlights, a note on its own, one highlight held back, a book that won't open, and tokens with odd characters.
        def kbook(asin, title, author):
            return f'<div id="{asin}" class="a-row kp-notebook-library-each-book"><img src="https://img.test/{asin}.jpg"><h2 class="kp-notebook-searchable">{title}</h2><p class="kp-notebook-searchable">By: {author}</p></div>'
        def kmark(loc, text="", note="", head="Yellow highlight | Page: 1,012"):
            return (f'<div class="a-row a-spacing-base"><input type="hidden" id="kp-annotation-location" value="{loc}"><span id="annotationHighlightHeader">{head}</span>'
                    f'<div class="a-row"><span id="highlight">{text}</span></div><div><span id="note">{note}</span></div></div>')
        asked = []
        def notebook(route):
            q = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(route.request.url).query))
            asked.append(q)
            if q.get("library") == "list":
                html = kbook("B03", "Third &amp; last", "C. Writer") + kbook("B04", "Shut book", "D. Writer") if q.get("token") == "ab+/c=" else ""
            elif q.get("asin") == "B01":
                html = (kmark(300, "A later line.") if q.get("token") == "n+1=" and q.get("contentLimitState") == "lim=" else
                        kmark(120, "What is kept is loved.", "Yes.<br>Twice.") + kmark(150, "") + kmark(200, note="Only a note", head="Note | Page: xii")
                        + '<input class="kp-notebook-annotations-next-page-start" value="n+1="><input class="kp-notebook-content-limit-state" value="lim=">')
            elif q.get("asin") == "B03": html = "".join(kmark(n, f"Line {n} of the third.") for n in range(1, 251))
            elif q.get("asin") == "B04": return route.fulfill(status=500, body="no")
            elif q.get("asin"): html = ""
            else: html = '<div id="kp-notebook-library">' + kbook("B01", "Known: a subtitle", "A. Writer") + kbook("B02", "No highlights", "B. Writer") + '</div><input class="kp-notebook-library-next-page-start" value="ab%2B%2Fc%3D">'
            route.fulfill(status=200, content_type="text/html", body=f"<html><body>{html}</body></html>")
        for w in (1280, 390):
            label = f"{w} kindle"
            asked.clear()
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500, accept_downloads=True)
            ctx.add_init_script(fake_js())
            ctx.route("https://read.amazon.co.uk/**", notebook)
            page = ctx.new_page()
            errors = []
            ctx.on("weberror", lambda e: errors.append(str(e.error)))
            page.goto(base + "/kindle")
            page.wait_for_selector("#kindle-reader[href^='javascript:']")
            check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{label}: no sideways scroll")
            page.screenshot(path=str(SHOTS / f"kindle-start-{w}.png"), full_page=True)
            code = urllib.parse.unquote(page.get_attribute("#kindle-reader", "href")[len("javascript:"):]).replace("W=250", "W=5")
            page.goto("https://read.amazon.co.uk/notebook")
            page.evaluate("code => { (0, eval)(code); }", code)
            page.wait_for_selector("#hord-reader-send", timeout=30000)
            said = page.inner_text("#hord-reader-msg")
            check("253 highlights from 2 books" in said and "1 book would not open" in said, f"{label}: the reader goes through every book ({said})")
            check(sum(1 for q in asked if q.get("asin") == "B04") == 4, f"{label}: a book that won't open is tried four times, then passed over")
            page.screenshot(path=str(SHOTS / f"kindle-reader-{w}.png"))
            with page.expect_download() as dl: page.click("#hord-reader-file")
            saved = json.loads(Path(dl.value.path()).read_text())
            first = saved["books"][0]
            check([m["loc"] for m in first["marks"]] == [120, 200, 300] and first["author"] == "A. Writer" and first["marks"][0] == {"loc": 120, "page": "1012", "colour": "Yellow",
                  "text": "What is kept is loved.", "note": "Yes.\nTwice."} and first["marks"][1]["page"] == "xii" and saved["held"] == 1 and saved["failed"] == ["Shut book"],
                  f"{label}: it reads words, notes, pages and places, over every page ({first})")
            with ctx.expect_page() as pop: page.click("#hord-reader-send")
            hord = pop.value
            hord.wait_for_selector("#kindle-go")
            summed = hord.inner_text("#kindle-sum")
            check("253 new highlights from 2 books" in summed and "1 book will join" in summed, f"{label}: Hord says what would come in ({summed})")
            check(all(c["dry"] for c in hord.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'kindle')")), f"{label}: nothing is written before Bring in")
            check("Handed over" in page.inner_text("#hord-reader-msg"), f"{label}: the reader says it handed over")
            check(hord.evaluate("document.documentElement.scrollWidth <= innerWidth"), f"{label}: the check has no sideways scroll")
            hord.screenshot(path=str(SHOTS / f"kindle-check-{w}.png"), full_page=True)
            hord.click("#kindle-go")
            hord.wait_for_selector("#kindle-done")
            check("253 highlights came in. 1 book joined" in hord.inner_text("#kindle-done"), f"{label}: Bring in says what it did ({hord.inner_text('#kindle-done')})")
            sent = hord.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'kindle' && !c.dry).map((c) => c.books.reduce((n, b) => n + b.marks.length, 0))")
            check(sum(sent) == 253 and max(sent) <= 200, f"{label}: a long book goes over several calls ({sent})")
            # The file works too, a wrong file says so, and a message from anywhere but Amazon is ignored.
            page.goto(base + "/kindle")
            page.set_input_files("#kindle-file", files=[{"name": "x.json", "mimeType": "application/json", "buffer": b"{}"}])
            page.wait_for_selector("#kindle-problem")
            page.evaluate("d => window.postMessage(d, '*')", saved)
            page.wait_for_timeout(200)
            check(page.locator("#kindle-check").count() == 0, f"{label}: only Amazon's page may hand highlights over")
            page.set_input_files("#kindle-file", files=[{"name": "kindle-highlights.json", "mimeType": "application/json", "buffer": json.dumps(saved).encode()}])
            page.wait_for_selector("#kindle-go")
            check("Amazon held back the words of 1 highlight" in page.inner_text("#kindle-check") and "Shut book" in page.inner_text("#kindle-check"), f"{label}: what's missing is said")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-70: the Gift wishlist clipper. A bookmarklet reads a shop page in the browser and opens a filled-in New row.
        shop_ld = """<html><head><title>Lantern | Shop</title><link rel="canonical" href="https://shop.test/p/lantern">
          <meta property="og:title" content="Not this name"><meta property="og:image" content="https://shop.test/og.jpg">
          <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Shop"},
          {"@type":["Product"],"name":"Brass hand lantern","image":["/img/lantern.jpg"],"offers":{"@type":"Offer","price":"24.50","priceCurrency":"GBP"}}]}</script>
          </head><body>Lantern</body></html>"""
        shop_og = """<html><head><title>Fallback title</title><meta property="og:title" content="Linen apron">
          <meta property="product:price:amount" content="1,299.00"><meta name="twitter:image" content="https://cdn.shop.test/apron.png">
          </head><body><span itemprop="price">£9</span></body></html>"""
        article_html = """<html><head><title>On Hoards | Blog</title><link rel="canonical" href="https://blog.test/on-hoards">
          <script type="application/ld+json">{"@type":"BlogPosting","headline":"On Hoards","author":{"@type":"Person","name":"A. Writer"}}</script>
          </head><body><nav>Home · About</nav><main><article><h1>On Hoards</h1><p>What is <strong>kept</strong> is <a href="/kept">loved</a>.</p>
          <aside>Subscribe now</aside><script>alert(1)</script><button>Share</button><img src="/img/hoard.jpg" alt="A hoard"><h2>Second part</h2><p>More.</p></article></main>
          <footer>Footer</footer></body></html>"""
        for w in (1280, 390):
            label = f"{w} clipper"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            ctx.route("https://shop.test/**", lambda r: r.fulfill(status=200, content_type="text/html",
                      body=shop_ld if "/lantern" in r.request.url else shop_og))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/clip")
            page.wait_for_selector("#clipper[href^='javascript:']")
            href = page.get_attribute("#clipper", "href")
            check(page.locator("#clipper-copy").count() == 1, f"{label}: the clipper page offers the code to copy for an iPad")
            if w == 1280: page.screenshot(path=str(SHOTS / f"clip-{w}.png"))
            code = urllib.parse.unquote(href[len("javascript:"):])
            run_clip = "code => { const got = []; window.open = (u) => { got.push(u); return {}; }; (0, eval)(code); return got; }"
            page.goto("https://shop.test/p/lantern?ref=ad")
            got = page.evaluate(run_clip, code)
            q = urllib.parse.urlparse(got[0]) if got else None
            a = dict(urllib.parse.parse_qsl(q.query)) if q else {}
            check(q and f"{q.scheme}://{q.netloc}" == base and q.path == "/r/new", f"{label}: the clipper opens Hord's New row ({got})")
            check(a.get("in") == "gift-wishlist" and a.get("title") == "Brass hand lantern" and a.get("price") == "24.5"
                  and a.get("image") == "https://shop.test/img/lantern.jpg" and a.get("link") == "https://shop.test/p/lantern"
                  and re.fullmatch(r"\d{4}-\d{2}-\d{2}", a.get("added", "")), f"{label}: a shop's product data gives name, price, picture and link ({a})")
            page.goto("https://shop.test/p/apron")
            got = page.evaluate(run_clip, code)
            a = dict(urllib.parse.parse_qsl(urllib.parse.urlparse(got[0]).query)) if got else {}
            check(a.get("title") == "Linen apron" and a.get("price") == "1299" and a.get("image") == "https://cdn.shop.test/apron.png"
                  and a.get("link") == "https://shop.test/p/apron", f"{label}: without product data it reads the page's tags ({a})")
            # HORD-108: the article clipper takes the article's text in the address's #fragment, into the Reading library.
            page.goto(base + "/clip")
            page.wait_for_selector("#article-clipper[href^='javascript:']")
            acode = urllib.parse.unquote(page.get_attribute("#article-clipper", "href")[len("javascript:"):])
            page.route("https://blog.test/**", lambda r: r.fulfill(status=200, content_type="text/html", body=article_html))
            page.goto("https://blog.test/on-hoards?utm=x")
            got = page.evaluate(run_clip, acode)
            q = urllib.parse.urlparse(got[0]) if got else None
            a = dict(urllib.parse.parse_qsl(q.query)) if q else {}
            frag = urllib.parse.unquote(q.fragment[len("clip="):]) if q and q.fragment.startswith("clip=") else ""
            check(a.get("in") == "reading-library" and a.get("title") == "On Hoards" and a.get("author") == "A. Writer"
                  and a.get("kind") == "Article" and a.get("source") == "https://blog.test/on-hoards", f"{label}: the article clipper reads title, author and link ({a})")
            check("Second part" in frag and 'href="https://blog.test/kept"' in frag and 'src="https://blog.test/img/hoard.jpg"' in frag
                  and "Subscribe" not in frag and "alert" not in frag and "Share" not in frag and "Home" not in frag and "Footer" not in frag,
                  f"{label}: it takes the article's own text, with full links, and leaves menus, asides and scripts ({frag[:120]!r})")
            page.goto(base + "/r/new?in=parked-actions&title=On%20Hoards#clip=" + urllib.parse.quote(frag))
            page.wait_for_selector("#clip-keep")
            body = page.inner_text("#sheet #body")
            check("Second part" in body and "kept" in body and page.locator("#sheet #body h2").count() == 1, f"{label}: the article becomes the row's text, headings kept ({body[:80]!r})")
            check("Read from blog.test" not in page.inner_text("#clip-keep") and "words" in page.inner_text("#clip-keep"), f"{label}: the sheet says how much was read")
            check("#clip=" not in page.url, f"{label}: the text leaves the address once read")
            check(not [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"], f"{label}: an article is kept only on Keep")
            if w == 1280: page.screenshot(path=str(SHOTS / f"clip-article-{w}.png"))
            # The New row opens filled in, and is kept only when Keith presses Keep.
            fill = "/r/new?in=parked-actions&title=Brass%20hand%20lantern&pomodoros=24.5&chat_link=https%3A%2F%2Fshop.test%2Fp%2Flantern&due=2026-12-14&bogus=x&project=Nowhere"
            page.goto(base + fill)
            page.wait_for_selector("#clip-keep")
            check(page.input_value("#sheet-title") == "Brass hand lantern", f"{label}: the name comes in as the row's title")
            check(page.locator("#p-pomodoros").count() == 1 and page.locator("#p-chat_link").count() == 1, f"{label}: the given values fill their properties")
            check(not [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"], f"{label}: nothing is kept on arrival")
            if w == 1280: page.screenshot(path=str(SHOTS / f"clip-row-{w}.png"))
            page.click("#sheet-close")
            page.wait_for_selector("#sheet", state="detached")
            check(not [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"], f"{label}: closing without keeping drops it")
            page.goto(base + fill)
            page.wait_for_selector("#clip-keep-btn")
            page.click("#clip-keep-btn")
            page.wait_for_selector("#clip-keep", state="detached")
            made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"]
            rec = made[-1]["records"][0] if made else {}
            props = rec.get("properties", {})
            check(rec.get("title") == "Brass hand lantern" and props.get("Pomodoros") == 24.5 and props.get("Chat link") == "https://shop.test/p/lantern"
                  and props.get("Due") == "2026-12-14" and "Project" not in props and made[-1]["collection"] == "parked-actions",
                  f"{label}: Keep keeps the row with what came in, and drops what doesn't fit ({rec})")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-135: Android's share sheet sends a link (often in text) to /share; Keith picks a table, his last one first,
        # and a New row opens filled in: the title, and the link in the table's first link column. Kept only on Keep.
        for w in (390, 1280):
            label = f"{w} share"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(schema=SCHEMA + [{"key": "picture", "name": "Picture", "type": "image"}, {"key": "price", "name": "Price", "type": "number"}]))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/share?title=A%20lantern%20maker&text=" + urllib.parse.quote("Worth a look https://shop.test/p/lantern"))
            page.wait_for_selector("#share-tables .hit")
            check("A lantern maker" in page.inner_text("#share-what") and "https://shop.test/p/lantern" in page.inner_text("#share-what"),
                  f"{label}: the page shows what came in, the link read from the text")
            page.wait_for_selector("#share-found")
            check("a picture and a price, £24.50" in page.inner_text("#share-found"), f"{label}: the page says what it found ({page.inner_text('#share-found')!r})")
            names = page.locator("#share-tables .hit .t").all_inner_texts()
            check("Parked actions" in names and "Scratch" not in names, f"{label}: it lists Keith's tables, not Scratch ({names})")
            audit(page, label)
            if w == 390: page.screenshot(path=str(SHOTS / f"share-{w}.png"))
            page.locator("#share-tables .hit", has_text="Parked actions").click()
            page.wait_for_selector("#clip-keep")
            check(page.input_value("#sheet-title") == "A lantern maker", f"{label}: the shared title becomes the row's title")
            check(page.locator("#p-chat_link").count() == 1, f"{label}: the link column shows in the new row")
            check(not [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"], f"{label}: nothing is kept on arrival")
            page.click("#clip-keep-btn")
            page.wait_for_selector("#clip-keep", state="detached")
            made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"]
            rec = made[-1]["records"][0] if made else {}
            props = rec.get("properties", {})
            check(rec.get("title") == "A lantern maker" and props.get("Chat link") == "https://shop.test/p/lantern",
                  f"{label}: Keep keeps the shared link ({rec})")
            check(props.get("Picture") == "https://img.test/lantern.jpg" and props.get("Price") == 24.5,
                  f"{label}: the page's picture and price come in too (Keith, 21 Dec: {props})")
            asked = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "link_facts"]
            check(asked and asked[0].get("link") == "https://shop.test/p/lantern", f"{label}: Hord reads the shared page once ({asked})")
            page.goto(base + "/share?text=" + urllib.parse.quote("https://blog.test/on-hoards"))
            page.wait_for_selector("#share-tables .hit")
            first = page.locator("#share-tables .hit").first.inner_text()
            check(first.startswith("Parked actions") and "Last time" in first, f"{label}: the last table comes first ({first!r})")
            check("blog.test" in page.inner_text("#share-what"), f"{label}: a bare link gets its site as a title")
            page.goto(base + "/share")
            page.wait_for_selector("#share-empty")
            page.wait_for_selector("#share-tables .hit")
            live = page.evaluate("[...document.querySelectorAll('#share-tables .hit')].filter((b) => !b.disabled).length")
            check(live == 0, f"{label}: with nothing shared, nothing can be saved ({live} live)")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-86: a row from a PDF's own text, read in the browser; only the text is kept, and only on Keep.
        for w in (1280, 390):
            label = f"{w} pdf"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("#pdf-file", state="attached")
            if w >= 900:
                page.click("#table-new-more")
                check(page.locator("#new-pdf-item").count() == 1, f"{label}: New offers a row from a PDF")
                page.keyboard.press("Escape")
            pdf = tiny_pdf([(700, "The first line of a para-"), (686, "graph that runs on."), (640, "A second paragraph.")], title="On Hoards", author="A. Writer")
            page.set_input_files("#pdf-file", files=[{"name": "on-hoards.pdf", "mimeType": "application/pdf", "buffer": pdf}])
            page.wait_for_selector("#clip-keep", timeout=60000)
            check(page.input_value("#sheet-title") == "On Hoards", f"{label}: the PDF's title names the row")
            body = page.inner_text("#sheet #body")
            check(body == "The first line of a paragraph that runs on.\n\nA second paragraph.", f"{label}: its text becomes the body, in paragraphs ({body!r})")
            check("on-hoards.pdf: 1 page" in page.inner_text("#clip-keep"), f"{label}: the sheet says what was read")
            check(not [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"], f"{label}: nothing is kept until Keep")
            if w == 1280: page.screenshot(path=str(SHOTS / f"pdf-row-{w}.png"))
            page.click("#clip-keep-btn")
            page.wait_for_selector("#clip-keep", state="detached")
            made = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "create"]
            rec = made[-1]["records"][0] if made else {}
            check(rec.get("title") == "On Hoards" and rec.get("body", "").startswith("The first line"), f"{label}: Keep keeps the row with the text ({rec.get('title')!r})")
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("#pdf-file", state="attached")
            page.set_input_files("#pdf-file", files=[{"name": "scan.pdf", "mimeType": "application/pdf", "buffer": tiny_pdf([])}])
            page.wait_for_selector(".toast:has-text('no text in it')", timeout=60000)
            check(page.locator("#sheet").count() == 0, f"{label}: a scan with no text says so and opens nothing")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-22: a gallery view. Rows as masonry cards led by the picture their image column links to. HORD-134: when the
        # link fails, Hord's copy shows; with no copy, a quiet mark.
        gal_schema = SCHEMA + [{"key": "photo", "name": "Photo", "type": "image"}]
        gal_views = VIEWS + [{"id": "v-gal", "name": "Gallery", "kind": "gallery", "position": 2, "config": {
            "cover": "photo", "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}]}}]
        # HORD-124 (Keith, 21 Dec): a gallery on a table with no picture column draws text cards. HORD-131 (22 Dec): the words fill them.
        for w in (1280, 390):
            label = f"{w} foil"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light", has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            page.goto(base + "/r/" + PAGE1)
            page.wait_for_selector("#page-title")
            one = page.evaluate(FOIL)
            check(one and one["lit"] and one["h"] == 144 and one["tones"] > 20 and one["hidden"], f"{label}: a page opens on its area's foil ({one})")
            gap = page.evaluate("(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(); return [b('#page-icon').top >= b('.foil').bottom, b('#page-icon').right < b('#bar-more').left, Math.round(b('#page-title').top - b('.foil').bottom)]; })()")
            check(gap[0] and gap[1] and gap[2] <= 70, f"{label}: the page's icon and tools share one row, and its title follows ({gap})")
            page.click("#bar-more"); page.wait_for_selector("#bar-more-menu"); page.keyboard.press("Escape")
            page.emulate_media(media="print")
            check(page.locator(".foil").is_hidden(), f"{label}: the foil isn't printed")
            page.emulate_media(media="screen")
            page.goto(base + "/r/00000000-0000-4000-9000-000000000002")
            page.wait_for_selector("#page-title")
            two = page.evaluate(FOIL)
            check(two and two["tint"] == one["tint"] and two["sum"] != one["sum"], f"{label}: another page in the area shares its glass, lit differently")
            # A picture from Hopper as the cover: chosen, moved, taken off, and the foil when its address fails.
            y0 = page.evaluate("document.querySelector('#page-title').getBoundingClientRect().top")
            page.click("#bar-more"); page.click("#cover-btn")
            page.wait_for_selector("#cover-grid button.cover-pick")
            check(page.locator("#cover-grid button").count() == 24 and page.locator(".cover-now").count() == 0, f"{label}: Choose a cover lists Hopper's pictures, 24 at a time")
            audit(page, f"{label} choosing a cover")
            page.click("#cover-more"); page.wait_for_function("document.querySelectorAll('#cover-grid button').length === 30")
            check(page.locator("#cover-more").count() == 0, f"{label}: Show more brings the rest")
            page.fill("#cover-q", "garden"); page.wait_for_function("document.querySelectorAll('#cover-grid button').length === 15")
            page.fill("#cover-q", "zebra"); page.wait_for_selector("text=No picture in Hopper matches")
            page.fill("#cover-q", ""); page.wait_for_selector("#cover-grid button")
            page.locator("#cover-grid button").nth(1).click()
            page.wait_for_selector(".foil.photo img.lit", state="attached")
            got = page.evaluate("""() => { const b = document.querySelector('.foil.photo'), i = b.querySelector('img'), s = getComputedStyle(i);
              return { h: b.getBoundingClientRect().height, plain: s.filter === 'none' && s.mixBlendMode === 'normal' && !b.querySelector('canvas'), at: s.objectPosition,
                hidden: b.getAttribute('aria-hidden') === 'true', peek: !!document.querySelector('.cover-peek')?.offsetHeight }; }""")
            check(got["h"] == 144 and got["plain"] and got["hidden"] and got["at"] == "50% 50%", f"{label}: the picture is the cover, untinted, in the same space ({got})")
            check(got["peek"] == (w < 500) and page.locator("#cover-sheet").is_visible(), f"{label}: the sheet stays open, with a strip to see the cover where the page is hidden")
            check(page.locator("#cover-grid button[aria-pressed=true]").count() == 1, f"{label}: the chosen picture is marked")
            check(page.eval_on_selector("#page-title", "e => e.scrollHeight - e.clientHeight") <= 1, f"{label}: the title takes the lines it needs beside the sheet")
            page.fill("#cover-y", "20"); page.wait_for_timeout(700)
            call = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'set_cover').pop()")
            check(call.get("y") == 20 and page.eval_on_selector(".foil.photo img", "e => getComputedStyle(e).objectPosition") == "50% 20%", f"{label}: the slider moves the picture and keeps it ({call.get('y')})")
            audit(page, f"{label} cover chosen")
            page.screenshot(path=str(SHOTS / f"cover-sheet-{w}.png"))
            page.locator("#cover-grid button").nth(3).click()
            page.wait_for_selector(".foil:not(.photo) canvas.lit", state="attached")
            check(True, f"{label}: a picture that won't load leaves the page its foil")
            page.locator("#cover-grid button").nth(1).click(); page.wait_for_selector(".foil.photo img.lit", state="attached")
            page.click("#cover-foil"); page.wait_for_selector(".foil:not(.photo) canvas.lit", state="attached")
            check(page.locator(".cover-now").count() == 0, f"{label}: Use the foil instead takes the picture off")
            page.click("#toast >> text=Undo"); page.wait_for_selector(".foil.photo img.lit", state="attached")
            check(True, f"{label}: Undo puts the picture back")
            box = page.eval_on_selector("#cover-q", "e => [parseFloat(getComputedStyle(e).paddingLeft), parseFloat(getComputedStyle(e).borderBottomWidth)]")
            check(box[0] >= 8 and box[1] == 1 and "saved" in page.locator("#cover-how").inner_text(), f"{label}: the search box has its edge and padding, and the sheet says a tap saves ({box})")
            page.click("#cover-done"); page.wait_for_selector("#cover-sheet", state="detached")
            check(page.locator(".foil.photo").count() == 1, f"{label}: Done closes the sheet and the chosen cover stays")
            check(abs(page.evaluate("document.querySelector('#page-title').getBoundingClientRect().top") - y0) < 1, f"{label}: the title hasn't moved")
            page.screenshot(path=str(SHOTS / f"cover-page-{w}.png"))
            page.emulate_media(media="print")
            check(page.locator(".foil").is_hidden(), f"{label}: a picture cover isn't printed either")
            page.emulate_media(media="screen")
            page.goto(base + "/a/lurun")
            page.wait_for_selector("#area-empty")
            three = page.evaluate(FOIL)
            check(three["tint"] != one["tint"] and "Room to begin" in page.locator("#area-empty").inner_text(), f"{label}: an empty area says so in large words, under its own foil")
            audit(page, f"{label} empty area")
            ctx.close()
        txt_views = VIEWS + [{"id": "v-txt", "name": "Cards", "kind": "gallery", "position": 2, "config": {"filter": [{"key": "status", "op": "group_is_not", "value": "complete"}]}}]
        for w in (1280, 390):
            label = f"{w} text cards"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(views=txt_views))
            page = ctx.new_page()
            page.goto(base + "/c/parked-actions?view=v-txt")
            page.wait_for_selector("#gallery.text-cards .gcard")
            fs = page.eval_on_selector("#gallery .gcard .t", "e => [getComputedStyle(e).fontSize, getComputedStyle(e).fontFamily]")
            xs = sorted({round(b["x"]) for b in page.eval_on_selector_all("#gallery .gcard", "(els) => els.map((e) => e.getBoundingClientRect().toJSON())")})
            check(float(fs[0][:-2]) >= 22 and "Newsreader" in fs[1] and page.locator("#gallery img.gpic").count() == 0, f"{label}: no picture column gives text cards, their words large ({fs})")
            check((len(xs) == 3) if w > 500 else (len(xs) == 1), f"{label}: text cards sit in {'three columns' if w > 500 else 'one column'} ({len(xs)})")
            check(page.locator("#gallery-no-cover").count() == 0, f"{label}: no nudge to add a picture")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"text-cards-{w}-light.png"), full_page=True)
            ctx.close()
        # A picture kept in Hopper is written hopper:<id>. It shows from Hord's copy, both as read and as written in, and the
        # text keeps its address, never the short-lived one.
        kept, gone = "hopper:0a1b2c3d-1111-4222-8333-444455556661", "hopper:0a1b2c3d-1111-4222-8333-444455556660"
        text = f"First.\n\n![A horned helm]({kept})\n\nLast."
        blank = 'title: "A scratch page", pinned: false, updated_at: "2026-12-07T10:00:00Z", created_at: "2026-12-01T10:00:00Z", body: ""'
        assert blank in FAKE
        shown = "(() => { const i = document.querySelector('.reading img.md-img, #reading img.md-img'); return !!i && i.src.endsWith('/icon-192.png') && i.naturalWidth > 0; })()"
        for held in (True, False):
            label = "hopper picture, " + ("as read" if held else "written in")
            ctx = browser.new_context(viewport={"width": 390, "height": 800})
            ctx.add_init_script(fake_js().replace(blank, blank[:-2] + json.dumps(text + (f"\n\n![Not there]({gone})" if held else ""))))
            page = ctx.new_page()
            odd = []
            page.on("console", lambda m: odd.append(m.text) if m.type == "error" and "hopper:" in m.text else None)
            page.on("pageerror", lambda e: odd.append(str(e)))
            waiting = []
            if held: page.route("**/LiveEditor*.js", lambda route: waiting.append(route))  # the page as it reads, while the editor is still coming
            page.goto(base + "/r/00000000-0000-4000-9000-000000000003")
            page.wait_for_function(shown)
            if held:
                page.wait_for_selector(".reading .pic-broken")
                check(page.locator(".reading img.md-img").count() == 1, f"{label}: one that isn't in Hopper shows a quiet mark")
            else:
                page.click("#reading p >> nth=-1"); page.keyboard.press("End"); page.keyboard.type(" More.")
                page.locator("#reading").blur()
                page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update' && 'body' in c)")
                body = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop().body")
                check(body == text + " More.", f"{label}: the text keeps the picture's Hopper address ({body!r})")
                asks = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'picture_copy').length")
                page.reload(); page.wait_for_function(shown)
                again = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'picture_copy').length")
                check(asks == 1 and again == 0, f"{label}: this device keeps its address for the day ({asks}, {again})")
            check(not odd, f"{label}: no failed request for it ({odd})")
            for route in waiting: route.abort()
            ctx.close()
        pics = {0: {"photo": base + "/icon-512.png", "pomodoros": 3}, 1: {"photo": base + "/apple-touch-icon.png"}, 2: {"photo": base + "/missing-picture.png"}, 3: {"photo": base + "/kept-picture.png"}}
        # HORD-149: each board and gallery view picks its cards' values, their order, picture and size (Keith, 1 Jan 2027: pills).
        for w in (1280, 390):
            label = f"{w} cards"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(schema=gal_schema, views=gal_views, extra=pics).replace('title, body: "", created_at',
                'title, body: title.startsWith("Draft the opening") ? "Words.\\n\\n![A river](/icon-512.png)".replace("(/", "(" + location.origin + "/") : "", created_at'))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions?view=v-board")
            card = page.locator(".board .card", has_text="Hear back about the print proof")
            card.wait_for()
            check(card.locator(".pill").all_inner_texts() == ["Stromata"] and "Last touched" in card.inner_text() and page.locator(".board .cpic").count() == 0,
                  f"{label}: a board that chose nothing keeps Hord's pick, as pills ({card.inner_text()!r})")
            w0 = page.locator(".board .col").first.bounding_box()["width"]
            page.click("#view-edit"); page.wait_for_selector("#card-sample .card")
            check(page.locator("#card-sample").get_attribute("inert") is not None, f"{label}: the sample is only to look at")
            on = lambda: page.eval_on_selector_all("ul[aria-labelledby=card-on] li[data-key]", "els => els.map((e) => e.dataset.key)")
            check(on() == ["project", "due", "updated_at"], f"{label}: the sheet starts from what the cards show now ({on()})")
            check(page.locator("ul[aria-labelledby=card-off] li[data-key=photo]").count() == 0, f"{label}: a picture column is offered as the picture, not as a value")
            page.click("button[aria-label='Hide Last touched']"); page.click("button[aria-label='Hide Due']")
            page.click("button[aria-label='Show Waiting on']"); page.click("button[aria-label='Show Pomodoros']")
            page.click("button[aria-label='Move Waiting on up']")
            check(on() == ["waiting_on", "project", "pomodoros"], f"{label}: values are shown, hidden and moved up ({on()})")
            page.select_option("#view-cover", "photo"); page.locator("#view-sheet .type-opt", has_text="Small").click()
            page.wait_for_selector("#card-sample[data-size=small] .cpic")
            check(page.locator("#card-sample .val-k", has_text="Pomodoros").count() == 1, f"{label}: the sample follows the choices before they are saved")
            audit(page, f"{label} sheet")
            page.screenshot(path=str(SHOTS / f"cards-sheet-{w}.png"))
            page.click("#view-save"); page.wait_for_selector("#view-sheet", state="detached")
            sent = last_view(page)
            check([sent.get(k) for k in ("cover", "card_show", "card_size")] == ["photo", ["waiting_on", "project", "pomodoros"], "small"], f"{label}: the view keeps all three ({sent})")
            page.wait_for_selector(".board[data-size=small] .card .cpic")
            check(card.locator(".vals > *").all_inner_texts() == ["The printer", "Stromata"], f"{label}: cards show the chosen values in order ({card.inner_text()!r})")
            w1 = page.locator(".board .col").first.bounding_box()["width"]
            check(w1 < w0 * (.7 if w < 500 else .9), f"{label}: small cards make narrower columns ({w0} to {w1})")
            if w < 500:
                b = page.locator(".board .col").nth(1).bounding_box()
                check(b["x"] + b["width"] <= w, f"{label}: two small columns fit a phone ({b})")
            audit(page, f"{label} board")
            page.screenshot(path=str(SHOTS / f"cards-board-{w}.png"), full_page=True)
            # A gallery: the picture from the row's text, then none, which draws text cards.
            page.goto(base + "/c/parked-actions?view=v-gal"); page.wait_for_selector("#gallery .gcard")
            n0 = len({round(b["x"]) for b in page.eval_on_selector_all("#gallery .gcard", "(els) => els.map((e) => e.getBoundingClientRect().toJSON())")})
            page.click("#view-edit"); page.wait_for_selector("#sample-gallery .gcard")
            page.select_option("#view-cover", ":text"); page.locator("#view-sheet .type-opt", has_text="Large").click()
            page.click("#view-save"); page.wait_for_selector("#view-sheet", state="detached")
            page.wait_for_selector("#gallery[data-size=large] .gcard:has-text('Draft the opening') img.gpic")
            check(page.locator("#gallery img.gpic").count() == 1 and last_view(page)["card_show"] is None, f"{label}: the first picture in the text leads the card, and values nobody chose stay Hord's pick")
            n1 = len({round(b["x"]) for b in page.eval_on_selector_all("#gallery .gcard", "(els) => els.map((e) => e.getBoundingClientRect().toJSON())")})
            check(n1 < n0, f"{label}: large cards sit in fewer columns ({n0} to {n1})")
            audit(page, f"{label} gallery")
            page.click("#view-edit"); page.wait_for_selector("#sample-gallery .gcard")
            page.select_option("#view-cover", ":none"); page.wait_for_selector("#sample-gallery.text-cards")
            check(page.locator("#view-sheet input[name=card-size]").count() == 0, f"{label}: text cards size their own words, so no size is offered")
            page.click("button[aria-label='Show Waiting on']"); page.click("#view-save"); page.wait_for_selector("#gallery.text-cards .gcard")
            check("The printer" in page.locator("#gallery .gcard", has_text="Hear back").locator(".m").inner_text(), f"{label}: text cards keep one quiet line, with the chosen values")
            audit(page, f"{label} text")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        for w in (1280, 390):
            label = f"{w} gallery"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(schema=gal_schema, views=gal_views, extra=pics))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions?view=v-gal")
            page.wait_for_selector("#gallery .gcard")
            page.wait_for_function("[...document.querySelectorAll('#gallery img.gpic')].every((i) => i.complete) && document.querySelectorAll('#gallery .pic-broken').length === 1")
            n = page.locator("#gallery .gcard").count()
            check(n == 10, f"{label}: every open row is a card ({n})")
            check(page.locator("#gallery img.gpic").count() == 3, f"{label}: cards with a picture's link show it")
            page.wait_for_function("[...document.querySelectorAll('#gallery img.gpic')].some((i) => i.src.endsWith('/icon-192.png') && i.naturalWidth > 0)")
            asked = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'picture_copy').map((c) => c.src.split('/').pop()).sort()")
            check(asked == ["kept-picture.png", "missing-picture.png"], f"{label}: a copy is asked for only when a link fails ({asked})")
            check(page.locator("#gallery .pic-broken").count() == 1, f"{label}: a link that won't load shows a quiet mark")
            check(page.get_attribute("#gallery img.gpic >> nth=0", "referrerpolicy") == "no-referrer", f"{label}: pictures load without a referrer")
            first = page.locator("#gallery .gcard", has_text="Sketch the lantern bracket")
            check(first.locator("img.gpic").count() == 1 and first.locator(".vals .pill").all_inner_texts() == ["Home & family", "Parked"] and first.locator(".val").inner_text().split() == ["Pomodoros", "3"], f"{label}: a card shows its picture and a few values ({first.inner_text()!r})")
            xs = sorted({round(b["x"]) for b in page.eval_on_selector_all("#gallery .gcard", "(els) => els.map((e) => e.getBoundingClientRect().toJSON())")})
            check((len(xs) >= 4) if w > 500 else (len(xs) == 2), f"{label}: cards sit in {'columns' if w > 500 else 'two columns'} ({len(xs)})")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"gallery-{w}-light.png"), full_page=True)
            calls = lambda a: page.evaluate(f"window.__HORD_CALLS__.filter((c) => c.action === '{a}')")
            if w > 500:
                # A new view can be a gallery, taking its pictures from an image or link column.
                page.click("#view-add")
                page.wait_for_selector("#view-sheet")
                page.locator("#view-sheet .type-opt", has_text="Gallery").click()
                opts = page.locator("#view-cover option").all_inner_texts()
                check(opts == ["No picture", "Chat link", "Notion link", "Photo", "First picture in the row's text"], f"{label}: the sheet offers none, the image and link columns, and the text ({opts})")
                check(page.input_value("#view-cover") == "photo", f"{label}: the image column is the first choice")
                check(page.input_value("#view-group") == "", f"{label}: a new gallery starts ungrouped, with grouping on offer")
                page.fill("#view-name", "Pictures")
                page.click("#view-save")
                page.wait_for_selector("#view-sheet", state="detached")
                made = [c for c in calls("view") if c.get("op") == "create"][-1]
                check(made["kind"] == "gallery" and made["cover"] == "photo", f"{label}: the view is kept as a gallery of Photo ({made})")
                # Keith, 16 Dec: any view groups by a column from its tab's menu, a gallery included.
                if page.locator(".view-tab[aria-current=true]", has_text="Pictures").count() == 0:
                    page.locator(".view-tab", has_text="Pictures").click()
                page.wait_for_selector(".view-tab[aria-current=true]:has-text('Pictures')")
                page.click(".view-tab[aria-current=true]")
                page.click("#view-menu-group")
                page.wait_for_selector("#view-group-menu")
                items = page.locator("#view-group-menu [role=menuitemradio]").all_inner_texts()
                check(items[0].strip().startswith("None") and any("Project" in t for t in items) and not any("Action" in t for t in items),
                      f"{label}: Group by offers None and the groupable columns ({items})")
                page.locator("#view-group-menu [role=menuitemradio]", has_text="Project").click()
                page.wait_for_selector("#gallery .ggrp")
                check(page.locator(".view-tab[aria-current=true]", has_text="Pictures").count() == 1,
                      f"{label}: grouping a view keeps it open, though the address names another view")
                sent = [c for c in calls("view") if c.get("op") == "update"][-1]
                check(sent.get("group_by") == "project", f"{label}: the view keeps Project as its grouping ({sent})")
                heads = page.locator("#gallery .ggrp .gh h2").all_inner_texts()
                check(len(heads) >= 2 and "Home & family" in heads, f"{label}: the gallery shows a heading per project ({heads})")
                grp = page.locator("#gallery .ggrp", has_text="Home & family")
                n0 = grp.locator(".gcard").count()
                check(n0 >= 1 and grp.locator(".gh .n").inner_text() == str(n0), f"{label}: a group's heading counts its cards ({n0})")
                grp.locator(".gh-fold").click()
                check(grp.locator(".gcard").count() == 0, f"{label}: a group folds away from its heading")
                grp.locator(".gh-fold").click()
                audit(page, f"{label} grouped")
                page.screenshot(path=str(SHOTS / f"gallery-grouped-{w}-light.png"), full_page=True)
                page.click(".view-tab[aria-current=true]")
                page.click("#view-menu-group")
                page.locator("#view-group-menu [role=menuitemradio]", has_text="None").click()
                page.wait_for_selector("#gallery .ggrp", state="detached")
                sent = [c for c in calls("view") if c.get("op") == "update"][-1]
                check(sent.get("group_by") is None, f"{label}: None takes the grouping away ({sent})")
                # Keith, 16 Dec: a gallery card has the row's menu too, from a ⋯ on hover or a right-click.
                card = page.locator("#gallery .card-wrap", has=page.locator(".gcard", has_text="Sketch the lantern bracket"))
                check(card.locator(".card-more").evaluate("(b) => getComputedStyle(b).opacity") == "0", f"{label}: a card's ⋯ stays hidden until hovered")
                card.hover()
                page.wait_for_function("[...document.querySelectorAll('#gallery .card-more')].some((b) => getComputedStyle(b).opacity === '1')")
                page.screenshot(path=str(SHOTS / f"gallery-card-menu-{w}-light.png"))
                card.locator(".card-more").click()
                page.wait_for_selector("#row-menu #row-menu-bin")
                check(True, f"{label}: a card's ⋯ opens the row's menu")
                page.click("#row-menu-bin")
                page.wait_for_selector("#toast:has-text('to the bin')")
                page.wait_for_function("![...document.querySelectorAll('#gallery .gcard')].some((a) => a.textContent.includes('Sketch the lantern bracket'))")
                check(True, f"{label}: Move to bin takes the card away, with Undo")
                page.click("#toast-undo")
                page.wait_for_function("[...document.querySelectorAll('#gallery .gcard')].some((a) => a.textContent.includes('Sketch the lantern bracket'))")
                page.locator("#gallery .gcard", has_text="Sketch the lantern bracket").click(button="right")
                page.wait_for_selector("#row-menu #row-menu-bin")
                check(True, f"{label}: a right-click on a card opens the row's menu")
                page.keyboard.press("Escape")
            else:
                check(page.locator("#gallery .card-more").first.is_hidden(), f"{label}: a phone shows no ⋯ on cards")
                page.locator("#gallery .gcard", has_text="Sketch the lantern bracket").click()
                page.wait_for_url("**/r/*")
                page.wait_for_selector(".prop-img")
                check(True, f"{label}: a card opens its row, which shows the picture under its field")
                # An open row has its own bin, so a phone can delete from any view.
                page.screenshot(path=str(SHOTS / f"row-bin-{w}-light.png"))
                page.click("#row-bin")
                page.wait_for_selector("#toast:has-text('to the bin')")
                page.wait_for_function("!location.pathname.startsWith('/r/')")
                page.wait_for_function("![...document.querySelectorAll('#gallery .gcard')].some((a) => a.textContent.includes('Sketch the lantern bracket'))")
                check(any(c["action"] == "delete" for c in page.evaluate("window.__HORD_CALLS__")), f"{label}: the open row's bin moves it to the bin and closes it")
                page.click("#toast-undo")
                page.wait_for_function("[...document.querySelectorAll('#gallery .gcard')].some((a) => a.textContent.includes('Sketch the lantern bracket'))")
                check(True, f"{label}: Undo brings the card back")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # Keith (22 Dec): links open straight from the table, in a link column and in a text cell; a press beside them, or on
        # the pencil, edits the cell, and the title still opens the row. (Was HORD-73's icon beside a link column's value.)
        for w in (1280, 390):
            label = f"{w} link cells"
            ctx = browser.new_context(viewport={"width": w, "height": 900}, color_scheme="light", **({"has_touch": True, "is_mobile": True} if w < 900 else {}))
            ctx.add_init_script(fake_js(views=[{**VIEWS[0], "config": {**VIEWS[0]["config"], "columns": ["title", "notion_link", "waiting_on", "resume_note", "status"], "wrap": ["resume_note"]}}]))
            ctx.route("https://*.com/**", lambda r: r.fulfill(body="ok"))
            page = ctx.new_page()
            errors, opened = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("popup", lambda q: opened.append(q))
            def press(x, y):
                (page.mouse.click if w >= 900 else page.touchscreen.tap)(x, y)
            def middle(loc):
                press(*loc.evaluate("(e) => { const r = e.getClientRects()[0]; return [r.x + r.width / 2, r.y + r.height / 2]; }")) # its first line: a wrapped link has several
            def cell(name): return page.locator(f"main .td:has(> [data-cell^='{name} for Rewrite the onboarding'])")
            def write(name, text):
                page.locator(f"main [data-cell^='{name} for Rewrite the onboarding']").evaluate("(e) => e.click()")
                page.locator("main .td.editing input").fill(text)
                page.keyboard.press("Enter")
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            a = cell("Notion link").locator("a.cell-link")
            check(a.count() == 1 and a.inner_text() == "app.notion.com" and a.get_attribute("target") == "_blank" and "noopener" in (a.get_attribute("rel") or ""),
                  f"{label}: a link column's value is the link itself")
            check(page.locator("main .tr.row", has_text="Sketch the lantern").locator(".cell-link").count() == 0, f"{label}: an empty link cell has none")
            a.scroll_into_view_if_needed()
            middle(a)
            page.wait_for_timeout(400)
            check(len(opened) == 1 and opened[0].url.startswith("https://app.notion.com/") and page.locator("main .td.editing").count() == 0, f"{label}: a press on it opens the address, not the editor ({[q.url for q in opened]})")
            page.bring_to_front()
            b = cell("Notion link").bounding_box()
            press(b["x"] + b["width"] - 14, b["y"] + b["height"] / 2)
            page.wait_for_selector("main .td.editing input")
            check(len(opened) == 1, f"{label}: a press on the pencil edits the cell")
            page.keyboard.press("Escape")
            page.wait_for_selector("main .td.editing", state="detached")
            # A cell opened before the last one's focus has come back stays open (a slow frame, as on a busy phone).
            page.evaluate("(() => { const r = requestAnimationFrame; window.requestAnimationFrame = (f) => { window.requestAnimationFrame = r; return setTimeout(() => r(f), 150); }; })()")
            page.evaluate("""() => { const c = (n) => document.querySelector(`main [data-cell^='${n} for Rewrite the onboarding']`); c('Waiting on').click();
              setTimeout(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); setTimeout(() => c('Resume note').click(), 30); }, 100); }""")
            page.wait_for_timeout(600)
            check(page.locator("main .td.editing input").count() == 1, f"{label}: a cell opened straight after another stays open")
            page.keyboard.press("Escape")
            page.wait_for_selector("main .td.editing", state="detached")
            write("Waiting on", "Ask (https://example.com/a_(b)). Or [the plumber](/r/" + rid(9) + ")")
            write("Resume note", "Read https://example.com/one, then https://example.com/two.")
            # Wait for the last write's own link: the row already shows five links before that write lands.
            page.wait_for_selector("main .cell-link[href='https://example.com/two']")
            hrefs = page.eval_on_selector_all("main .cell-link", "els => els.map((e) => e.getAttribute('href'))")
            check(hrefs[1:] == ["https://example.com/a_(b)", "/r/" + rid(9), "https://example.com/one", "https://example.com/two"], f"{label}: a text cell's links are found, without the sentence's punctuation ({hrefs[1:]})")
            # Two cells of one row changed in quick succession: the first save's reply still holds the second cell's old value,
            # and must not put it back on screen; nor may a refused first save take the second cell with it.
            sent = page.evaluate("window.__HORD_CALLS__.length")
            page.evaluate("""() => { const t = window.__HORD_TEST__, real = t.api; let n = 0; window.__unslow = () => { t.api = real; };
              t.api = async (a, b) => { if (a !== 'update') return real(a, b); const k = n++; if (k === 1) await new Promise((r) => setTimeout(r, 900));
                const out = await real(a, b); if (k === 0) await new Promise((r) => setTimeout(r, 300)); if (k === 2) { await new Promise((r) => setTimeout(r, 300)); throw new Error('Not kept'); } return out; }; }""")
            write("Waiting on", "First cell"); write("Resume note", "Second cell")
            page.wait_for_function(f"window.__HORD_CALLS__.length > {sent}")
            says = lambda name: cell(name).inner_text().split("\n")[0].strip()
            seen = [(says("Waiting on"), says("Resume note"))]
            for _ in range(14):
                page.wait_for_timeout(100); seen.append((says("Waiting on"), says("Resume note")))
            check(all(s == ("First cell", "Second cell") for s in seen), f"{label}: two cells changed quickly both stay as written ({sorted(set(seen))})")
            write("Waiting on", "Refused"); write("Resume note", "Read https://example.com/one, then https://example.com/two.")
            page.wait_for_timeout(600)
            check(says("Waiting on") == "First cell" and page.locator("main .cell-link[href='https://example.com/two']").count() == 1,
                  f"{label}: a refused save puts back its own cell and leaves the next one ({says('Waiting on')!r})")
            page.evaluate("window.__unslow()")
            write("Waiting on", "Ask (https://example.com/a_(b)). Or [the plumber](/r/" + rid(9) + ")")
            page.wait_for_selector("main .cell-link[href='https://example.com/a_(b)']")
            cell("Waiting on").scroll_into_view_if_needed()
            b = cell("Waiting on").bounding_box()
            press(b["x"] + 14, b["y"] + b["height"] / 2)
            page.wait_for_selector("main .td.editing input")
            check(len(opened) == 1, f"{label}: a press on the words beside a link edits the cell")
            page.keyboard.press("Escape")
            page.wait_for_selector("main .td.editing", state="detached")
            two = page.locator("main .cell-link[href$='/two']")
            two.scroll_into_view_if_needed()
            middle(two)
            page.wait_for_timeout(400)
            check(len(opened) == 2 and opened[1].url.endswith("/two"), f"{label}: a link in a wrapped text cell opens ({[q.url for q in opened]})")
            page.bring_to_front()
            if w >= 900:
                page.mouse.move(5, 5)
                page.wait_for_function("getComputedStyle(document.querySelector('main .linked > button .ic')).opacity === '0'")
                page.locator("main .tr.row", has_text="Rewrite the onboarding").hover()
                page.wait_for_function("getComputedStyle(document.querySelector('main .linked > button .ic')).opacity === '1'")
                check(True, f"{label}: with a mouse the pencil waits for the row's hover")
            else:
                check(page.evaluate("getComputedStyle(document.querySelector('main .linked > button .ic')).opacity") == "1", f"{label}: on touch the pencil always shows")
            page.screenshot(path=str(SHOTS / f"link-cell-{w}.png"))
            audit(page, label)
            page.locator("main .cell-link[href^='/r/']").evaluate("(e) => e.click()")
            page.wait_for_url("**/r/" + rid(9))
            check(len(opened) == 2, f"{label}: a link to a row opens it here, not in a new tab")
            check(not errors, f"{label}: no script errors {errors}")
            ctx.close()

        # HORD-71: in a grouped table, each group shows the footer's calculations for its own rows.
        for w in (1280,):
            label = f"{w} group subtotals"
            ctx = browser.new_context(viewport={"width": w, "height": 900}, color_scheme="light")
            ctx.add_init_script(fake_js(views=[{**VIEWS[0], "config": {**VIEWS[0]["config"], "calc": {"title": "count_all"}}}]))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .grp-calc")
            subs = page.locator("main .grp-calc .td.t .calc-v").all_inner_texts()
            heads = page.locator("main .gh .n").all_inner_texts()
            check(len(subs) == len(heads) and subs == heads, f"{label}: each group counts its own rows ({subs} vs {heads})")
            foot = page.inner_text("main .calc-row:not(.grp-calc) .td.t .calc-v")
            check(foot == str(sum(int(x) for x in heads)), f"{label}: the footer still counts every row ({foot})")
            page.locator("main .gh-fold").first.click()
            check(page.locator("main .grp-calc").count() == len(heads) - 1, f"{label}: a folded group hides its subtotals")
            page.screenshot(path=str(SHOTS / f"group-subtotals-{w}.png"))
            audit(page, label)
            check(not errors, f"{label}: no script errors {errors}")
            ctx.close()

        # HORD-17: cells edit in place; the title still opens the row.
        for w in (1280, 390):
            label = f"{w} cells"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            updates = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update')")
            row = lambda t: page.locator(".tr.row", has_text=t)
            # A select keeps its pick at once.
            row("Chase the plumber").locator('button[data-cell^="Project for"]').click()
            page.wait_for_selector("#cell-pick [cmdk-input]")
            page.wait_for_function("document.getElementById('cell-pick').getAnimations().length === 0")
            audit(page, f"{label} select open")
            if w == 1280: page.screenshot(path=str(SHOTS / f"option-pick-{w}-light.png"))
            page.locator("#cell-pick").get_by_role("option", name="Hord").click()
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update')")
            u = updates()[-1]
            check(u.get("properties") == {"project": "Hord"}, f"{label}: a select cell keeps its pick ({u.get('properties')})")
            check(row("Chase the plumber").locator('button[data-cell^="Project for"] .cv').inner_text() == "Hord", f"{label}: the cell shows the new value")
            # A date: type, Enter keeps it. (Centred first: on a phone the sticky title and the tab bar sit at the edges.)
            row("Sketch the lantern").locator('button[data-cell^="Due for"]').evaluate("e => e.scrollIntoView({ block: 'center', inline: 'end' })")
            row("Sketch the lantern").locator('button[data-cell^="Due for"]').click()
            page.wait_for_selector("#cell-pick .day-in")
            page.fill("#cell-pick .day-in", "+7d")
            check(page.locator("#cell-pick .day-hint").inner_text() != "Not a day yet", f"{label}: a date takes words such as +7d")
            page.fill("#cell-pick .day-in", "2026-12-20")
            page.wait_for_function("document.getElementById('cell-pick').getAnimations().length === 0")
            audit(page, f"{label} date open")
            if w == 1280: page.screenshot(path=str(SHOTS / f"cells-{w}-light.png"))
            page.press("#cell-pick .day-in", "Enter")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').length === 2")
            check(updates()[-1].get("properties") == {"due": "2026-12-20"}, f"{label}: Enter keeps a date ({updates()[-1].get('properties')})")
            try:
                page.wait_for_function("(document.activeElement?.getAttribute('data-cell') || '').startsWith('Due for Sketch')", timeout=2000); back = True
            except Exception: back = False
            check(back, f"{label}: focus returns to the cell after Enter")
            # Escape puts it back.
            row("Draft the opening").locator('button[data-cell^="Due for"]').evaluate("e => e.scrollIntoView({ block: 'center', inline: 'end' })")
            row("Draft the opening").locator('button[data-cell^="Due for"]').click()
            page.wait_for_selector("#cell-pick .day-in")
            page.fill("#cell-pick .day-in", "2027-01-01")
            page.press("#cell-pick .day-in", "Escape")
            page.wait_for_timeout(150)
            check(len(updates()) == 2 and page.locator(".td.ec.editing").count() == 0, f"{label}: Escape changes nothing")
            check(page.locator("#sheet").count() == 0, f"{label}: Escape closes only the editor")
            # A status change moves the row to its new group.
            row("Build the table view").locator('button[data-cell^="Status for"]').click()
            check(page.locator("#cell-pick .pill").count() >= 3, f"{label}: each status shows its pill in the picker")
            page.locator("#cell-pick").get_by_role("option", name="Waiting").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').length === 3")
            page.wait_for_selector("section.grp[aria-label=Waiting] .tr.row:has-text('Build the table view')")
            check(True, f"{label}: a status change moves the row to its group")
            # A select takes a new option from what's typed (HORD-35).
            row("Chase the plumber").locator('button[data-cell^="Project for"]').press("Enter")  # the row may sit under the phone's bottom bar
            page.click("#cell-pick [cmdk-input]")  # on a touch screen the field types only once tapped (HORD-125)
            page.wait_for_function("!document.querySelector('#cell-pick [cmdk-input]').readOnly")
            page.fill("#cell-pick [cmdk-input]", "Garden")
            page.click("#cell-pick [data-create]")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').length === 4")
            opt = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'column').pop()")
            check(opt.get("op") == "option" and opt.get("name") == "Garden" and updates()[-1].get("properties") == {"project": "Garden"},
                  f"{label}: 'Create' adds the option and picks it")
            # Worked-out cells stay read-only; the title opens the row.
            check(row("Chase the plumber").locator('button[data-cell^="Last touched for"]').count() == 0, f"{label}: a worked-out cell is read-only")
            row("Chase the plumber").locator("a.tl").click()
            page.wait_for_selector("#sheet")
            check(True, f"{label}: the title still opens the row")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        for w in (1280,):
            label = f"{w} write in place"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light")
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            # HORD-24: a page is written where it's read; the text is kept as markdown.
            page.goto(base + "/r/00000000-0000-4000-9000-000000000003")
            page.wait_for_selector("#reading", timeout=15000)
            check(page.locator("#edit-btn").count() == 0, f"{label}: a Scratch page has no Edit button")
            page.click("#reading")
            page.keyboard.type("# Plan")
            page.keyboard.press("Enter")
            page.keyboard.type("Some ")
            page.keyboard.press("Control+b")
            page.keyboard.type("bold")
            page.keyboard.press("Control+b")
            page.keyboard.type(" words.")
            page.keyboard.press("Enter")
            page.keyboard.type("- one")
            check(page.locator("#reading h1").inner_text() == "Plan" and page.locator("#reading strong").count() == 1 and page.locator("#reading ul li").count() == 1,
                  f"{label}: typing formats in place")
            page.locator("#reading").blur()
            page.wait_for_function("(window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.body || '').includes('- one')")
            body = [c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"][-1]["body"]
            check(body.strip() == "# Plan\n\nSome **bold** words.\n\n- one", f"{label}: the page is kept as markdown ({body!r})")
            # A to-do's box sits level with its line (Keith, 15 Dec: it floated above the text on a phone).
            page.click("#reading ul li")
            page.keyboard.press("End")
            page.keyboard.press("Enter")
            page.keyboard.press("Enter")
            page.keyboard.type("[ ] Buy bread")
            page.wait_for_selector('#reading ul[data-type="taskList"] li')
            box = page.locator('#reading ul[data-type="taskList"] li input').bounding_box()
            line = page.evaluate("""() => { const p = document.querySelector('#reading ul[data-type="taskList"] li p');
              const r = document.createRange(); r.selectNodeContents(p); const b = r.getClientRects()[0]; return { top: b.top, bottom: b.bottom }; }""")
            mid = box["y"] + box["height"] / 2
            check(abs(mid - (line["top"] + line["bottom"]) / 2) <= 4, f"{label}: a to-do's box sits level with its text ({mid:.0f} vs {line})")
            # The markdown box's tools come along: @ links, / blocks (a table starts three wide), Image, tables shown in place.
            last_body = lambda: ([c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update"] or [{}])[-1].get("body", "")
            page.keyboard.press("Enter"); page.keyboard.press("Enter")
            page.keyboard.type("See @plumb")
            page.wait_for_selector("#assist .assist-item:has-text('Chase the plumber')")
            check(page.evaluate("document.activeElement.id") == "reading", f"{label}: the @ list leaves the caret in the page")
            mid_ = page.get_attribute("#assist .assist-item:has-text('Chase the plumber')", "id")[len("assist-"):]
            mt_ = page.inner_text("#assist .assist-item:has-text('Chase the plumber') .lbl")
            page.keyboard.press("Enter")
            page.wait_for_selector("#assist", state="detached")
            check(page.locator(f"#reading a[href='/r/{mid_}']").count() == 1, f"{label}: Enter drops in a link to the row")
            page.keyboard.type("today")
            check(page.locator(f"#reading a[href='/r/{mid_}']").inner_text() == mt_, f"{label}: writing after the link stays outside it")
            # The chip beside the caret follows the link (phones have no Cmd-click).
            page.locator(f"#reading a[href='/r/{mid_}']").click()
            page.wait_for_selector("#link-open")
            check(page.get_attribute("#link-open", "href") == f"/r/{mid_}", f"{label}: a caret in a link offers Open")
            page.keyboard.press("End")
            page.wait_for_selector("#link-open", state="detached")
            page.keyboard.press("Enter")
            page.keyboard.type("/sub")
            page.wait_for_selector("#assist-h2[aria-selected=true]")
            page.keyboard.press("Enter")
            page.keyboard.type("Next steps")
            check(page.locator("#reading h2").inner_text() == "Next steps", f"{label}: / turns the line into a subheading")
            page.keyboard.press("Enter")
            page.keyboard.type("/table")
            page.wait_for_selector("#assist-table[aria-selected=true]")
            page.keyboard.press("Enter")
            page.wait_for_selector("#reading table")
            dims = page.evaluate("() => { const t = document.querySelector('#reading table'); return [t.rows.length, t.rows[0].cells.length, t.rows[0].cells[0].tagName]; }")
            check(dims == [3, 3, "TH"], f"{label}: / Table starts three by three with a heading row ({dims})")
            page.click("#reading h2")
            page.keyboard.press("End"); page.keyboard.press("Enter")
            page.keyboard.type("/show")
            page.click("#assist-embed")
            page.keyboard.type("park")
            page.wait_for_selector("#assist-parked-actions[aria-selected=true]")
            page.keyboard.press("Enter")
            page.wait_for_selector("#reading .live-embed .embed .embed-rows li")
            check(page.locator("#reading .live-embed .embed").count() == 1, f"{label}: / Show a table shows the table in place")
            page.keyboard.type("After the table")
            page.wait_for_function("document.querySelector('#reading .live-embed + p, #reading p:has(+ .live-embed)') !== null")
            # Image: the picture goes in at the caret.
            page.click("#image-btn")
            page.fill("#image-url", base + "/icon-512.png")
            page.fill("#image-alt", "The hoard lantern")
            page.click("#image-add")
            page.wait_for_selector("#image-pop", state="detached")
            page.wait_for_selector("#reading img[alt='The hoard lantern']")
            page.locator("#reading").blur()
            page.wait_for_function("(window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.body || '').includes('lantern')")
            md = last_body()
            for want_, what in ((f"See [{mt_}](/r/{mid_}) today", "the @ link"), ("## Next steps", "the subheading"),
                                ("[Parked actions](/c/parked-actions)\n\nAfter the table", "the table's own line"),
                                (f"![The hoard lantern]({base}/icon-512.png)", "the picture"), ("| --- | --- | --- |", "a three-column table")):
                check(want_ in md, f"{label}: kept as markdown: {what} ({md[-200:]!r})" if want_ not in md else f"{label}: kept as markdown: {what}")
            # Pasting from a web page keeps its shape.
            page.click("#reading h2")
            page.keyboard.press("End"); page.keyboard.press("Enter")
            page.evaluate("""() => { const d = new DataTransfer(); d.setData('text/html', '<h3>Pasted</h3><ul><li>first</li><li><b>second</b></li></ul>'); d.setData('text/plain', 'Pasted first second');
              document.querySelector('#reading').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }""")
            page.wait_for_selector("#reading h3:text('Pasted')")
            check(page.locator("#reading h3 + ul strong:text('second')").count() == 1, f"{label}: a web page pastes with its headings, lists and bold")
            # HORD-115: a row named in a page's text, without a link, lists the page under Mentioned in.
            page.keyboard.press("Enter")
            page.keyboard.type("Remember: file the autumn receipts soon.")
            page.locator("#reading").blur()
            page.wait_for_function("((window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body || '').includes('autumn receipts soon')")
            page.keyboard.press("Control+k")
            page.wait_for_selector("#palette .cmd-input")
            page.keyboard.type("parked")
            page.keyboard.press("Enter")
            page.wait_for_selector("main .tr.row")
            page.locator("main a.tl", has_text="File the autumn receipts").click()
            page.wait_for_selector("#mentioned-in .hit")
            check(page.locator("#mentioned-in .hit", has_text="A scratch page").count() == 1, f"{label}: a row lists the page that names it under Mentioned in")
            page.locator("#mentioned-in .hit", has_text="A scratch page").click()
            page.wait_for_selector("#reading.live-body")
            audit(page, f"{label} live page")
            page.screenshot(path=str(SHOTS / f"live-page-{w}.png"))
            page.goto(base + "/r/00000000-0000-4000-9000-000000000001")
            page.wait_for_selector("#reading.live-body")
            check(page.locator("#edit-btn").count() == 0, f"{label}: every page is written in place now, not only Scratch")
            # HORD-114: a page goes out as Markdown, its name the heading and its links full addresses; or prints alone.
            page.click("#bar-more")
            with page.expect_download() as dl:
                page.click("#export-md")
            d = dl.value
            text = open(d.path(), encoding="utf-8").read()
            check(d.suggested_filename == "Lessons from the course.md" and text.startswith("# Lessons from the course\n\n## Why this matters")
                  and f"]({base}/r/" in text, f"{label}: Download as Markdown gives the page as a .md file ({d.suggested_filename}, {text[:60]!r})")
            page.emulate_media(media="print")
            hidden = page.evaluate("['#top', '#rail', '#screenbar', '#tree'].map((s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).display === 'none'; })")
            check(all(hidden) and page.locator("#reading").is_visible(), f"{label}: printing shows the page alone ({hidden})")
            page.screenshot(path=str(SHOTS / f"print-{w}.png"))
            page.emulate_media(media="screen")
            # HORD-113: earlier versions. Writing keeps the text it replaced; Earlier versions reads one and puts it back.
            page.click("#page-title")
            page.keyboard.press("End")
            page.keyboard.type(" (revised)")
            page.locator("#page-title").blur()
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update' && (c.title || '').endsWith('(revised)'))")
            page.click("#bar-more"); page.click("#history-btn")
            page.wait_for_selector("#history-list .hit")
            page.locator("#history-list .hit").first.click()
            page.wait_for_selector("#history-read")
            check("Lessons from the course" in page.inner_text("#history-read") and "(revised)" not in page.inner_text("#history-read .history-title"),
                  f"{label}: an earlier version shows as it was")
            if w == 1280: page.screenshot(path=str(SHOTS / f"history-{w}.png"))
            audit(page, f"{label} history")
            page.click("#history-restore")
            page.wait_for_selector("#history", state="detached")
            page.wait_for_function("document.querySelector('#page-title').value === 'Lessons from the course'")
            check(True, f"{label}: putting a version back brings back its title and text")
            page.click("#toast-undo")
            page.wait_for_function("document.querySelector('#page-title').value.endsWith('(revised)')")
            check(True, f"{label}: Undo brings back the text the restore replaced")
            # HORD-116: a page reopens where it was left, on this device.
            page.set_viewport_size({"width": w, "height": 320})
            page.evaluate("window.scrollTo(0, 240)")
            page.wait_for_timeout(450)
            page.goto(base + "/r/00000000-0000-4000-9000-000000000002")
            page.wait_for_selector("#reading.live-body")
            check(page.evaluate("scrollY") == 0, f"{label}: another page opens at its top")
            page.goto(base + "/r/00000000-0000-4000-9000-000000000001")
            page.wait_for_selector("#reading.live-body")
            page.wait_for_function("Math.abs(scrollY - 240) <= 2", timeout=3000)
            check(True, f"{label}: a page reopens where it was left")
            page.set_viewport_size({"width": w, "height": 860})
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-46: on a computer a row opens as a panel beside the live table; up and down step through the rows;
        # long text reads as markdown and edits in a growing box; ICE reads on one line; a view may open rows in the centre.
        ICE = SCHEMA + [{"key": "impact", "name": "Impact", "type": "number"}, {"key": "confidence", "name": "Confidence", "type": "number"},
                        {"key": "ease", "name": "Ease", "type": "number"}, {"key": "ice", "name": "ICE", "type": "product", "of": ["impact", "confidence", "ease"]}]
        for w in (1280,):
            label = f"{w} row panel"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light")
            ctx.add_init_script(fake_js(ICE))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            rowsel = lambda t: page.locator(".tr.row", has_text=t)
            rowsel("Chase the plumber").locator("a.tl").click()
            page.wait_for_selector("aside#sheet #sheet-title")
            check(page.locator(".scrim").count() == 0, f"{label}: no scrim, the table stays live")
            check("open" in (rowsel("Chase the plumber").get_attribute("class") or ""), f"{label}: the open row is marked in the table")
            at = page.locator("#row-at").inner_text()
            check(at.endswith(f" of {page.locator('.tr.row').count()}"), f"{label}: the bar says where the row sits ({at})")
            # Another row from the table swaps the panel; it never closes.
            rowsel("Sketch the lantern").locator("a.tl").click()
            page.wait_for_function("document.getElementById('sheet-title')?.value.startsWith('Sketch the lantern')")
            check(page.locator("aside#sheet").count() == 1 and "open" in (rowsel("Sketch the lantern").get_attribute("class") or ""), f"{label}: another row swaps the panel")
            first = page.input_value("#sheet-title")
            page.click("#row-next")
            page.wait_for_function(f"document.getElementById('sheet-title')?.value !== {json.dumps(first)}")
            second = page.input_value("#sheet-title")
            check(second != first, f"{label}: the down arrow steps to the next row ({second[:30]})")
            page.locator("#row-at").click()
            page.keyboard.press("k")
            page.wait_for_function(f"document.getElementById('sheet-title')?.value === {json.dumps(first)}")
            check(True, f"{label}: K steps back up from the keyboard")
            page.keyboard.press("j")
            page.wait_for_function(f"document.getElementById('sheet-title')?.value === {json.dumps(second)}")
            check(True, f"{label}: J steps down from the keyboard")
            # Long text: read in full as markdown; a press opens a growing box; Esc puts it back.
            rowsel("Rewrite the onboarding").locator("a.tl").click()
            page.wait_for_selector("#p-resume_note-read")
            title_h = page.locator("#sheet-title").bounding_box()["height"]
            check(title_h > 40 and page.eval_on_selector("#sheet-title", "e => e.scrollHeight <= e.clientHeight + 2"), f"{label}: a long title wraps in full ({title_h}px)")
            read = page.locator("#p-resume_note-read").inner_text()
            check("Find it: onboarding copy wrap" in read, f"{label}: long text shows in full ({read!r})")
            page.click("#p-resume_note-read", position={"x": 4, "y": 4})  # the first line is plain text; the middle may now be a link
            page.wait_for_selector("textarea#p-resume_note:focus")
            page.keyboard.type(" Extra words.")
            page.keyboard.press("Escape")
            page.wait_for_selector("#p-resume_note-read")
            check(page.locator("aside#sheet").count() == 1 and "Extra words" not in page.locator("#p-resume_note-read").inner_text(), f"{label}: Esc cancels the edit and keeps the row open")
            page.click("#p-resume_note-edit")
            page.fill("#p-resume_note", "Stopped at **the second screen**.")
            page.locator("#p-resume_note").blur()
            page.wait_for_selector("#p-resume_note-read strong")
            check(page.locator("#p-resume_note-read strong").inner_text() == "the second screen", f"{label}: markdown shows formatted after leaving the box")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.resume_note?.includes('**')")
            check(True, f"{label}: the edit is kept")
            # The body: one text under a hairline, no second Notes.
            check(page.locator("aside#sheet label", has_text="Notes").count() == 0 and page.locator("aside#sheet .row-rule").count() == 1, f"{label}: the body sits under a hairline with no label")
            # 16 Dec: the body is written where it's read, with the pages' editor: / blocks, a table with three columns.
            check(page.locator("#sheet #body.live-body.reading").count() == 1 and page.locator("#sheet textarea#body").count() == 0, f"{label}: the row's text is written in place in the reading face")
            last_row_body = lambda: ([c for c in page.evaluate("window.__HORD_CALLS__") if c["action"] == "update" and "body" in c] or [{}])[-1].get("body", "")
            page.click("#sheet #body")
            page.keyboard.press("Control+a")
            page.keyboard.type("## Plan")
            page.keyboard.press("Enter")
            page.keyboard.type("Ship the ")
            page.keyboard.press("Control+b"); page.keyboard.type("panel"); page.keyboard.press("Control+b")
            page.keyboard.type(".")
            page.keyboard.press("Enter")
            page.keyboard.type("/table")
            page.wait_for_selector("#assist")
            page.keyboard.press("Enter")
            page.wait_for_selector("#sheet #body table")
            cols = page.locator("#sheet #body table tr").first.locator("th, td").count()
            check(cols == 3, f"{label}: / Table in a row's text starts with three columns ({cols})")
            check(page.locator("#sheet #body h2").inner_text() == "Plan" and page.locator("#sheet #body strong").inner_text() == "panel", f"{label}: the row's text shows formatted as it's written")
            page.keyboard.press("Escape")
            page.wait_for_function("(window.__HORD_CALLS__.filter((c) => c.action === 'update' && 'body' in c).pop() || {}).body?.startsWith('## Plan\\n\\nShip the **panel**.')")
            check("|" in last_row_body(), f"{label}: the row's text autosaves as markdown, table and all")
            if w == 1280: page.screenshot(path=str(SHOTS / f"row-write-in-place-{w}.png"))
            check(page.locator("aside#sheet").count() == 1, f"{label}: Esc leaves the text and keeps the row open")
            # ICE on one line, its factors editable in place.
            line = page.locator(".prop.ice").inner_text().replace("\n", " ")
            check("=" in line and "impact" in line and "ease" in line and page.locator(".prop.ice input").count() == 3, f"{label}: ICE reads on one line ({line!r})")
            check(page.locator('.props label[for="p-impact"]').count() == 0, f"{label}: the factors don't repeat as rows")
            page.fill("#p-impact", "8")
            page.locator("#p-impact").blur()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.impact === 8")
            check(True, f"{label}: a factor edits where it sits")
            audit(page, f"{label}")
            page.screenshot(path=str(SHOTS / f"row-panel-{w}.png"))
            # Critic loop round 1 (19 Dec): with a row open, its bin is the only bin in sight, and the chips keep one line.
            check(page.locator("#table-bin").count() == 0 and page.locator("#row-bin").is_visible(), f"{label}: one bin in sight with a row open")
            tops = page.eval_on_selector_all(".chips > *", "els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().top)))]")
            check(len(tops) <= 1, f"{label}: the chips keep one line beside the open row ({tops})")
            # HORD-103: the panel's left edge drags it wider, up to 60% of the window; the width is kept; a double-click resets it.
            pw = lambda: page.locator(".side-col").bounding_box()["width"]
            before = pw()
            # 1 Jan: the open row is marked by its fill alone, with no bar at its left.
            mark = page.evaluate("() => { const o = document.querySelector('.tr.row.open .td.t'), x = document.querySelector('.tr.row:not(.open):not(:hover) .td.t'), f = (e) => getComputedStyle(e); return [f(o).boxShadow, f(o).backgroundColor, f(x).backgroundColor]; }")
            check(mark[0] == "none" and mark[1] != mark[2], f"{label}: the open row is marked by its fill, with no bar at its side ({mark})")
            # 1 Jan: a line parts the table from the open row at rest, the same line as the header's.
            line = page.evaluate("() => { const c = getComputedStyle(document.querySelector('.side-col')), h = getComputedStyle(document.querySelector('.apphead')); return [c.borderLeftWidth, c.borderLeftColor, h.borderBottomColor]; }")
            check(line[0] == "1px" and line[1] == line[2], f"{label}: a line parts the table from the open row ({line})")
            edge = page.locator("#panel-edge").bounding_box()
            page.mouse.move(edge["x"] + edge["width"] / 2, 400)
            page.mouse.down()
            page.mouse.move(edge["x"] - 200, 400, steps=5)
            page.mouse.up()
            wider = pw()
            check(wider > before + 150, f"{label}: dragging the edge widens the panel ({before:.0f} to {wider:.0f})")
            check(page.evaluate("localStorage.getItem('hord-panel-w')") is not None, f"{label}: the width is kept on this device")
            page.mouse.move(edge["x"] - 200, 400)
            page.mouse.down()
            page.mouse.move(20, 400, steps=5)
            page.mouse.up()
            check(abs(pw() - w * 0.6) < 4, f"{label}: the panel stops at 60% of the window ({pw():.0f})")
            page.locator("#panel-edge").dblclick()
            page.wait_for_timeout(100)
            check(abs(pw() - before) < 2 and page.evaluate("localStorage.getItem('hord-panel-w')") is None, f"{label}: a double-click puts it back ({pw():.0f})")
            page.focus("#panel-edge")
            page.keyboard.press("ArrowLeft")
            check(pw() > before + 20, f"{label}: the arrow keys widen it too")
            page.keyboard.press("Home")
            page.wait_for_timeout(100)
            # Centre for this view, then back to the side.
            page.click("#open-as")
            page.click("#open-centre")
            page.wait_for_selector('#sheet[data-side="centre"]')
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            check(sent.get("open_as") == "centre" and sent.get("view") == "v-open", f"{label}: Centre is kept on the view ({sent})")
            page.click("#open-as")
            page.click("#open-side")
            page.wait_for_selector("aside#sheet")
            check(True, f"{label}: and back to the side")
            page.click("#sheet-close")
            page.wait_for_selector("#sheet", state="detached")
            check(page.locator(".tr.row.open").count() == 0, f"{label}: closing unmarks the row")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-47 and 48: a tickbox ticks in one press; tags pick several options, kept when the list closes.
        TAGS = SCHEMA + [{"key": "tags", "name": "Tags", "type": "multi_select", "options": [{"name": n} for n in ["Garden", "Kitchen", "Writing"]]},
                         {"key": "done", "name": "Done", "type": "checkbox"}]
        TVIEWS = json.loads(json.dumps(VIEWS))
        TVIEWS[0]["config"]["columns"] = ["title", "tags", "done", "status", "due"]
        for w in (1280,):
            label = f"{w} tags and tickbox"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light")
            ctx.add_init_script(fake_js(TAGS, TVIEWS))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            updates = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update')")
            row = page.locator(".tr.row", has_text="Chase the plumber")
            tick = row.locator('[role="checkbox"]')
            check(tick.get_attribute("aria-checked") == "false", f"{label}: the tickbox starts empty")
            tick.click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.done === true")
            check(row.locator('[role="checkbox"]').get_attribute("aria-checked") == "true", f"{label}: one press ticks it and keeps it")
            row.locator('[role="checkbox"]').click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.done === false")
            check(True, f"{label}: a second press unticks it")
            row.locator('button[data-cell^="Tags for"]').click()
            page.wait_for_selector("#cell-pick [cmdk-item]")
            page.locator("#cell-pick [cmdk-item]", has_text="Garden").click()
            page.locator("#cell-pick [cmdk-item]", has_text="Writing").click()
            check(page.locator("#cell-pick").count() == 1, f"{label}: the tag list stays open while picking")
            n = len(updates())
            page.click("#cell-pick-done")
            page.wait_for_selector("#cell-pick", state="detached")
            u = updates()
            check(len(u) == n + 1 and u[-1].get("properties") == {"tags": ["Garden", "Writing"]}, f"{label}: Done keeps both tags ({u[-1].get('properties')})")
            check(row.locator(".tags .pill").count() == 2, f"{label}: the cell shows a pill per tag")
            row.locator('button[data-cell^="Tags for"]').click()
            page.locator("#cell-pick [cmdk-item]", has_text="Kitchen").click()
            page.keyboard.press("Escape")
            page.wait_for_selector("#cell-pick", state="detached")
            check(len(updates()) == n + 1 and row.locator(".tags .pill").count() == 2, f"{label}: Escape puts the tags back")
            row.locator('button[data-cell^="Tags for"]').click()
            page.click("#cell-pick input")  # HORD-125: a touch screen types once the field is tapped
            page.wait_for_function("!document.querySelector('#cell-pick input').readOnly")
            page.locator("#cell-pick input").fill("Shed")
            page.locator("#cell-pick [data-create]").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.tags?.includes('Shed')")
            check(updates()[-1].get("properties") == {"tags": ["Garden", "Writing", "Shed"]}, f"{label}: a new tag joins the ones picked ({updates()[-1].get('properties')})")
            # The row panel: the tickbox and the tags keep each change at once.
            row.locator("a.tl").click()
            page.wait_for_selector("aside#sheet #sheet-title")
            if page.locator("#props-toggle").count(): page.click("#props-toggle")
            page.click("#p-done")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.done === true")
            check(page.get_attribute("#p-done", "aria-checked") == "true", f"{label}: the panel's tickbox ticks")
            page.click("#p-tags")
            page.locator("#p-tags-pick [cmdk-item]", has_text="Garden").click()
            page.wait_for_function("JSON.stringify(window.__HORD_CALLS__.filter((c) => c.action === 'update').pop()?.properties?.tags) === JSON.stringify(['Writing','Shed'])")
            check(True, f"{label}: a tag comes off in the panel")
            page.keyboard.press("Escape")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"tags-{w}.png"))
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-49: a select's options renamed, recoloured and reordered from the picker, in a cell and in the row panel.
        for w in (1280,):
            label = f"{w} option editor"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light")
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            calls = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'column')")
            row = lambda t: page.locator(".tr.row", has_text=t)
            row("Chase the plumber").locator('button[data-cell^="Project for"]').click()
            page.wait_for_selector("#cell-pick [data-edit]")
            page.click("#cell-pick [data-edit]")
            page.wait_for_selector("#opt-edit")
            check(page.evaluate("document.activeElement?.id") == "opt-back", f"{label}: the editor opens with focus on its way back")
            page.click('#opt-edit button[aria-label="Edit Home & family"]')
            page.fill('#opt-edit input[aria-label="Name of Home & family"]', "Household")
            page.keyboard.press("Enter")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'option_rename')")
            c = [x for x in calls() if x.get("op") == "option_rename"][-1]
            check(c.get("name") == "Home & family" and c.get("to") == "Household", f"{label}: Enter renames the option ({c.get('to')})")
            page.wait_for_function("[...document.querySelectorAll('.tr.row')].filter((r) => r.textContent.includes('Household')).length === 2")
            check(row("Sketch the lantern").locator(".pill", has_text="Household").count() == 1, f"{label}: every row holding it shows the new name")
            page.click('#opt-edit button[aria-label="Edit Consultancy"]')
            page.click('#opt-edit [role="radio"][aria-label="Pine"]')
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'option_tint')")
            check([x for x in calls() if x.get("op") == "option_tint"][-1].get("tint") == "pine", f"{label}: a colour is kept")
            page.wait_for_function("document.querySelector('.tr.row .pill.tint-pine') !== null")
            check("tint-pine" in (row("Send the revised quote").locator(".pill").first.get_attribute("class") or ""), f"{label}: the table shows the new colour")
            page.focus('#opt-edit button[aria-label="Move Job Search"]')
            page.keyboard.press("Alt+ArrowUp")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'option_order')")
            names = [x for x in calls() if x.get("op") == "option_order"][-1].get("names")
            check(names[:2] == ["Job Search", "Consultancy"], f"{label}: Alt+Up moves an option up ({names[:2]})")
            page.wait_for_function("document.activeElement?.getAttribute('aria-label') === 'Move Job Search'")
            check(True, f"{label}: focus stays on the moved option")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"option-editor-{w}.png"))
            page.click("#opt-back")
            page.wait_for_selector("#cell-pick [cmdk-item]")
            first = page.locator("#cell-pick [cmdk-item]").first.inner_text()
            check(first.startswith("Job Search"), f"{label}: back in the list, in the new order ({first[:20]})")
            page.keyboard.press("Escape")
            page.wait_for_selector("#cell-pick", state="detached")
            # The row panel's picker edits the same options; the table loads them again.
            row("Chase the plumber").locator("a.tl").click()
            page.wait_for_selector("aside#sheet #p-project")
            page.click("#p-project")
            page.click("#p-project-pick [data-edit]")
            page.click('#opt-edit button[aria-label="Edit Household"]')
            page.fill('#opt-edit input[aria-label="Name of Household"]', "Home")
            page.locator('#opt-edit input[aria-label="Name of Household"]').blur()
            page.wait_for_function("document.getElementById('p-project')?.dataset.value === 'Home'")
            page.wait_for_function("[...document.querySelectorAll('main .tr.row')].filter((r) => r.querySelector('.pill')?.textContent === 'Home').length === 2")
            check(True, f"{label}: a rename in the panel reaches the panel and the table")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-148: options from the column header, a status's in their three groups: add, move by hand and by keys, choose
        # where new rows start, recolour, delete with Undo. The same on a phone, where a finger drags the handle.
        for w in (390, 1280):
            label = f"{w} status options"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light", has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            last = lambda op: page.evaluate("(op) => window.__HORD_CALLS__.filter((c) => c.op === op).pop()", op)
            under = lambda: page.evaluate("Object.fromEntries([...document.querySelectorAll('#opt-edit .opt-group')].map((g) => [g.dataset.group ?? 'all', [...g.querySelectorAll('li')].map((l) => l.dataset.opt)]))")
            def until(want, what):
                try: page.wait_for_function("(want) => JSON.stringify(Object.fromEntries([...document.querySelectorAll('#opt-edit .opt-group')].map((g) => [g.dataset.group ?? 'all', [...g.querySelectorAll('li')].map((l) => l.dataset.opt)]))) === want", arg=json.dumps(want, separators=(",", ":")), timeout=4000)
                except Exception: pass
                check(under() == want, f"{label}: {what} ({under()})")
            page.click('.th button[aria-label="Status, column options"]')
            page.click("#col-menu-options" if w > 500 else "#col-options")
            page.wait_for_selector("#opt-edit")
            until({"todo": ["Parked"], "in_progress": ["Doing", "Waiting"], "complete": ["Done", "Dropped"]}, "a status lists its options under its groups")
            page.click('#opt-edit button[aria-label="Add an option under To do"]')
            page.fill("#opt-new-todo", "Someday")
            page.press("#opt-new-todo", "Enter")
            until({"todo": ["Parked", "Someday"], "in_progress": ["Doing", "Waiting"], "complete": ["Done", "Dropped"]}, "a new option joins its group")
            check(last("option").get("group") == "todo", f"{label}: the group goes with it")
            grip = page.locator('#opt-edit button[aria-label="Move Waiting"]').bounding_box()
            goal = page.locator('#opt-edit [data-opt="Someday"]').bounding_box()
            x, y = grip["x"] + grip["width"] / 2, grip["y"] + grip["height"] / 2
            if w > 500:
                page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x, goal["y"] + 20, steps=4); page.mouse.move(x, goal["y"] + 4, steps=3); page.mouse.up()
            else:
                cdp = ctx.new_cdp_session(page)
                touch = lambda kind, ty: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [] if kind == "touchEnd" else [{"x": x, "y": ty}]})
                touch("touchStart", y)
                for i in range(1, 9): touch("touchMove", y + (goal["y"] + 4 - y) * i / 8)
                touch("touchEnd", 0)
            until({"todo": ["Parked", "Waiting", "Someday"], "in_progress": ["Doing"], "complete": ["Done", "Dropped"]}, "dragging the handle moves an option into another group")
            check((last("option_group") or {}).get("group") == "todo", f"{label}: the new group is kept")
            page.focus('#opt-edit button[aria-label="Move Someday"]')
            page.keyboard.press("Alt+ArrowDown")
            until({"todo": ["Parked", "Waiting"], "in_progress": ["Someday", "Doing"], "complete": ["Done", "Dropped"]}, "Alt+Down at the end of a group goes into the next")
            page.click('#opt-edit button[aria-label="Edit Waiting"]')
            page.locator("#opt-edit .opt-do button", has_text="Start new rows here").click()
            page.wait_for_function("document.querySelector('#opt-edit [data-opt=\"Waiting\"] .opt-open').textContent.includes('New rows start here')")
            check(page.locator("#opt-edit .opt-open", has_text="New rows start here").count() == 1, f"{label}: one option is where new rows start")
            page.click('#opt-edit [role="radio"][aria-label="Plum"]')
            page.wait_for_selector('#opt-edit [data-opt="Waiting"] .pill.tint-plum')
            check(page.locator("main .tr.row .pill.tint-plum", has_text="Waiting").count() > 0, f"{label}: a status wears the colour chosen for it in the table")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"status-options-{w}.png"))
            held = page.evaluate("[...document.querySelectorAll('main .tr.row .pill')].filter((e) => e.textContent === 'Waiting').length")
            page.click('#opt-edit button[aria-label="Delete Waiting"]')
            until({"todo": ["Parked"], "in_progress": ["Someday", "Doing"], "complete": ["Done", "Dropped"]}, "a status option is deleted")
            check("moved to Parked" in page.inner_text("#toast .msg"), f"{label}: the message says where its rows went ({page.inner_text('#toast .msg')})")
            page.locator("#toast button", has_text="Undo").click()
            page.wait_for_function("(n) => [...document.querySelectorAll('main .tr.row .pill')].filter((e) => e.textContent === 'Waiting').length === n", arg=held)
            check(held > 0, f"{label}: Undo puts the option and its {held} rows back")
            check(page.locator("#opt-edit").count() == 1, f"{label}: the editor stays open through Undo")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-61: a relation within the table, both ways, then a rollup through it; the open row links from its chips.
        for w in (1280,):
            label = f"{w} relations"
            ctx = browser.new_context(viewport={"width": w, "height": 900}, color_scheme="light")
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            row = lambda t: page.locator("main .tr.row", has_text=t)
            page.click("#col-plus")
            page.wait_for_selector("#column #col-new-name")
            check(page.locator("#side-slot #column").count() == 1 and page.locator(".scrim").count() == 0,
                  f"{label}: a new column opens in the side column, with no scrim (HORD-72)")
            page.fill("#col-new-name", "Blocked by")
            page.check('#column input[value="relation"]')
            # HORD-140: Add column stays pressable and says what's missing beside the field, which takes the focus.
            page.click("#col-add")
            page.wait_for_selector("#col-rel-to-need")
            try: page.wait_for_function("document.activeElement && document.activeElement.id === 'col-rel-to'", timeout=3000)
            except Exception: pass
            check("Pick the table" in page.inner_text("#col-rel-to-need") and page.evaluate("document.activeElement.id") == "col-rel-to"
                  and page.get_attribute("#col-rel-to", "aria-invalid") == "true", f"{label}: a relation with no table says so at its field")
            audit(page, f"{label} column need")
            if w == 1280: page.screenshot(path=str(SHOTS / f"column-need-{w}-light.png"))
            page.select_option("#col-rel-to", "parked-actions")
            check(page.locator("#col-rel-to-need").count() == 0, f"{label}: the line goes once the field changes")
            check(page.is_checked("#col-rel-both"), f"{label}: a new relation shows both ways unless untucked")
            box = page.eval_on_selector("#col-rel-both", "e => { const r = e.getBoundingClientRect(), t = e.nextElementSibling.getBoundingClientRect(); return { w: r.width, gap: t.left - r.right, accent: getComputedStyle(e).accentColor, ink: getComputedStyle(document.body).color }; }")
            check(box["w"] < 24 and 0 <= box["gap"] < 24 and box["accent"] == box["ink"], f"{label}: the both-ways tickbox is ink, text-sized, its label beside it (HORD-142, {box})")
            check(page.input_value("#col-rel-back") == "Blocked by of", f"{label}: the other side's name starts as a real value ({page.input_value('#col-rel-back')!r})")
            page.fill("#col-rel-back", "Blocks")
            page.click("#col-add")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'add' && c.type === 'relation')")
            # HORD-142: the sheet stays open after a column is added, cleared, with Name ready for the next one.
            page.wait_for_function("document.activeElement?.id === 'col-new-name' && document.activeElement.value === ''")
            check(page.is_checked('#column input[value="text"]'), f"{label}: after Add the sheet stays open, cleared, Name focused")
            page.click("#col-done")
            page.wait_for_selector("#column", state="hidden")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'add' && c.type === 'relation').pop()")
            check(sent.get("to") == "parked-actions" and sent.get("both") is True and sent.get("back_name") == "Blocks", f"{label}: the relation asks for both ways ({sent})")
            page.wait_for_selector('button[data-cell="Blocked by for Chase the plumber for a date"]')
            page.click('button[data-cell="Blocked by for Chase the plumber for a date"]')
            page.wait_for_selector("#cell-pick [cmdk-item]")
            check(page.locator("#cell-pick [cmdk-item]", has_text="Chase the plumber for a date").count() == 0, f"{label}: a row isn't offered as a link to itself")
            page.locator("#cell-pick [cmdk-item]", has_text="File the autumn receipts").click()
            check(page.locator("#cell-pick [cmdk-group-heading]", has_text="Linked").count() == 1, f"{label}: a picked row moves to Linked")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"relation-pick-{w}.png"))
            page.click("#cell-pick-done")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'update' && c.properties?.blocked_by)")
            up = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'update' && c.properties?.blocked_by).pop()")
            check([x.get("id") for x in up["properties"]["blocked_by"]] == [rid(10)], f"{label}: Done keeps the linked row ({up['properties']})")
            page.wait_for_function("[...document.querySelectorAll('main .tr.row')].some((r) => r.textContent.includes('Chase the plumber') && r.querySelector('.rel-chip')?.textContent.includes('File the autumn receipts'))")
            check(True, f"{label}: the cell shows the linked row as a chip")
            page.wait_for_function("[...document.querySelectorAll('main .tr.row')].some((r) => r.textContent.includes('File the autumn') && r.querySelector('.rel-chip')?.textContent.includes('Chase the plumber'))")
            check(True, f"{label}: the other side shows the link back")
            # HORD-119: grouping by a relation heads each group with the linked row's name.
            page.click(".view-tab[aria-current=true]")
            page.click("#view-menu-group")
            page.locator("#view-group-menu [role=menuitemradio]", has_text="Blocked by").click()
            page.wait_for_function("document.body.innerText.includes('No blocked by')")
            check("[object Object]" not in page.inner_text("main") and page.locator("main", has_text="File the autumn receipts").count() >= 1,
                  f"{label}: grouping by a relation names each group by its linked row")
            page.click(".view-tab[aria-current=true]")
            page.click("#view-menu-group")
            page.locator("#view-group-menu [role=menuitemradio]", has_text="Status").click()
            page.click("#col-plus")
            page.wait_for_selector("#column #col-new-name")
            page.fill("#col-new-name", "Blocker due")
            page.check('#column input[value="rollup"]')
            page.select_option("#col-roll-via", "blocked_by")
            page.wait_for_selector('#col-roll-prop option[value="due"]', state="attached")
            page.select_option("#col-roll-prop", "due")
            page.select_option("#col-roll-calc", "earliest")
            page.click("#col-add")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'add' && c.type === 'rollup')")
            page.click("#col-done")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'add' && c.type === 'rollup').pop()")
            check(sent.get("via") == "blocked_by" and sent.get("prop") == "due" and sent.get("calc") == "earliest", f"{label}: the rollup asks for its relation, column and calculation ({sent})")
            page.wait_for_function("[...document.querySelectorAll('main .tr.row')].some((r) => r.textContent.includes('Chase the plumber') && r.textContent.includes('16 Nov 2026'))")
            check(True, f"{label}: the rollup shows the linked row's earliest due date")
            # HORD-105: a formula column, its column names dropped in from chips, worked out on every row.
            page.click("#col-plus")
            page.wait_for_selector("#column #col-new-name")
            page.fill("#col-new-name", "Shout")
            page.check('#column input[value="formula"]')
            page.locator("#column .formula-cols .chip", has_text="Project").click()
            page.wait_for_function("document.activeElement?.id === 'col-formula' && document.activeElement.value === 'prop(\"Project\")' && document.activeElement.selectionStart === 15")
            page.locator("#col-formula").type(' + "!"')
            page.click("#col-add")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'add' && c.type === 'formula')")
            page.click("#col-done")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'add' && c.type === 'formula').pop()")
            check(sent.get("formula") == 'prop("Project") + "!"', f"{label}: the formula goes as written, the column dropped in ({sent})")
            page.wait_for_function("[...document.querySelectorAll('main .tr.row')].some((r) => r.textContent.includes('Chase the plumber') && r.textContent.includes('Home & family!'))")
            check(True, f"{label}: each row shows its formula's value")
            # HORD-122: use is logged as names and ids only: the table's screen and the controls pressed.
            lines = page.evaluate("window.__HORD_USAGE__ || []")
            check(any(l["event"] == "screen" and l.get("detail", {}).get("table") == "parked-actions" for l in lines)
                  and any(l["event"] == "click" and l.get("detail", {}).get("id") == "col-add" for l in lines),
                  f"{label}: the usage log names the screen and the Add column press ({len(lines)} lines)")
            check(not any("Chase" in json.dumps(l) or "Home & family" in json.dumps(l) for l in lines), f"{label}: the usage log holds no titles or values")
            page.locator("main a.tl", has_text="Chase the plumber").click()
            page.wait_for_selector("aside#sheet .rel-v a.rel-chip")
            href = page.get_attribute("aside#sheet .rel-v a.rel-chip", "href")
            check(href == f"/r/{rid(10)}", f"{label}: the open row's chip links to the linked row ({href})")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"relation-sheet-{w}.png"))
            page.click("#open-row-more"); page.click("#row-menu-copy")
            page.wait_for_selector("#toast:has-text('Duplicated')")
            kept = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'create').pop().records[0].properties['Blocked by']")
            check([x["id"] for x in kept or []] == [rid(10)], f"{label}: a duplicate keeps its links to other rows ({kept})")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-50: a new row from the foot of a group takes the group's value; Enter leaves the field open for the next.
        for w in (1280, 390):
            label = f"{w} new row"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            creates = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'create')")
            check(page.locator(".new-row-btn").count() == 3, f"{label}: each open group ends with New ({page.locator('.new-row-btn').count()})")
            page.click('button[aria-label="New row in Doing"]')
            page.wait_for_selector(".new-row-in:focus")
            page.keyboard.type("Plan the shed")
            page.keyboard.press("Enter")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'create')")
            made = creates()[-1]["records"][0]
            check(made["title"] == "Plan the shed" and made["properties"] == {"status": "Doing"}, f"{label}: the row takes its group's status ({made['properties']})")
            page.wait_for_selector('section[aria-label="Doing"] .tr.row:has-text("Plan the shed")')
            page.wait_for_selector(".new-row-in:focus")
            check(True, f"{label}: the field stays open for the next row")
            page.keyboard.press("Escape")
            page.wait_for_selector(".new-row-in", state="detached")
            check(len(creates()) == 1, f"{label}: Escape on an empty field makes nothing")
            audit(page, label)
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-51: find in this view narrows the rows as you type, on top of the view's filter; Escape puts them back.
        for w in (1280, 390):
            label = f"{w} find"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            before = page.locator("main .tr.row").count()
            page.click("#find-btn")
            page.wait_for_selector("#find-in:focus")
            page.keyboard.type("plumber")
            page.wait_for_function("document.querySelectorAll('main .tr.row').length === 1")
            check("Chase the plumber" in page.locator("main .tr.row").first.inner_text(), f"{label}: a word narrows the rows to those that hold it")
            check(page.locator(".find-n").inner_text().startswith("1 row matches"), f"{label}: it says how many match")
            page.fill("#find-in", "lurun")
            page.wait_for_function("document.querySelectorAll('main .tr.row').length === 1")
            check("reference maps" in page.locator("main .tr.row").first.inner_text(), f"{label}: values count too, ignoring accents")
            check(page.locator("main .grp").count() == 1, f"{label}: groups with no match step aside")
            page.fill("#find-in", "zzzz")
            page.wait_for_selector(".find-n:has-text('Nothing here matches')")
            check(True, f"{label}: no match says so")
            audit(page, label)
            page.keyboard.press("Escape")
            page.wait_for_selector("#find-btn:focus")
            check(page.locator("main .tr.row").count() == before, f"{label}: Escape puts every row back")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-141 (Keith, 21 Dec): a column is deleted from its menu (computer) or sheet (phone) at once, with Undo.
        for w in (1280, 390):
            label = f"{w} delete column"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            head = '.th button[aria-label="Due, column options"]'
            dues = lambda: page.evaluate("[...document.querySelectorAll('[data-cell^=\"Due for\"]')].filter((c) => c.textContent.trim() && !c.textContent.includes('Empty')).length")
            d0 = dues()
            page.click(head)
            page.click("#col-menu-delete" if w > 500 else "#col-delete")
            page.wait_for_selector("#toast:has-text('Deleted Due and its')")
            check(page.locator(head).count() == 0, f"{label}: the column goes at once, saying how many values went ({page.inner_text('#toast .msg')!r})")
            page.click("#toast-undo")
            page.wait_for_selector(head)
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'restore').pop()")
            check(sent and sent["undo"]["def"]["key"] == "due" and len(sent["undo"]["values"]) > 0, f"{label}: Undo sends the column and its values back")
            page.wait_for_function(f"[...document.querySelectorAll('[data-cell^=\"Due for\"]')].filter((c) => c.textContent.trim() && !c.textContent.includes('Empty')).length === {d0}")
            check(d0 > 0, f"{label}: the values are back in the table ({d0})")
            check(page.locator(".th button[aria-label='Action, column options']").count() == 1, f"{label}: the title column stays")
            if w > 500:
                page.click(".th button[aria-label='Action, column options']")
                check(page.locator("#col-menu-delete").count() == 0, f"{label}: the title column has no Delete")
                page.keyboard.press("Escape")
                # An option comes off its select, with its rows, and Undo puts both back.
                page.locator(".tr.row", has_text="Chase the plumber").locator('button[data-cell^="Project for"]').click()
                page.click("#cell-pick [data-edit]")
                page.wait_for_selector("#opt-edit")
                n0 = page.locator(".tr.row .pill", has_text="Consultancy").count()
                page.click('#opt-edit button[aria-label="Edit Consultancy"]')
                page.click('#opt-edit button[aria-label="Delete Consultancy"]')
                page.wait_for_selector("#toast:has-text('Deleted Consultancy from Project')")
                page.wait_for_function("[...document.querySelectorAll('.tr.row .pill')].every((p) => p.textContent !== 'Consultancy')")
                check(page.locator('#opt-edit input[aria-label="Name of Consultancy"]').count() == 0 and (f"from {n0} rows" if n0 != 1 else "from 1 row.") in page.inner_text("#toast .msg"),
                      f"{label}: the option and its rows let go of it ({page.inner_text('#toast .msg')!r})")
                audit(page, f"{label} options")
                page.click("#toast-undo")
                page.wait_for_function(f"[...document.querySelectorAll('.tr.row .pill')].filter((p) => p.textContent === 'Consultancy').length === {n0}")
                check(True, f"{label}: Undo puts the option back on its rows")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-62: a column takes its own icon from its menu (computer) or sheet (phone): header and open row show it.
        for w in (1280, 390):
            label = f"{w} column icon"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            page.click('.th button[aria-label="Project, column options"]')
            page.click("#col-menu-icon" if w > 500 else "#col-pick-icon")
            page.wait_for_selector("#icons .icon-pick")
            audit(page, label)
            page.click('#icons .icon-pick[aria-label="leaf"]')
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'icon')")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'icon').pop()")
            check(sent["key"] == "project" and sent["icon"] == "leaf", f"{label}: the icon is kept on the column ({sent})")
            if w > 500:
                page.wait_for_selector('.th button[aria-label="Project, column options"] use[href*="/leaf.svg"]')
                check(True, f"{label}: the header shows the new icon")
                check(page.locator('#col-menu-type use[href*="/leaf.svg"]').count() == 0, f"{label}: the Type item keeps the type's icon")
            page.locator("a.tl", has_text="Chase the plumber").first.click()
            page.wait_for_selector('.prop .pk-ic use[href*="/leaf.svg"]')
            check(True, f"{label}: the open row shows it beside the property's name")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-60: a filter chip can hold tests of which any may hold ("+ Or"), and goes back to one test.
        for w in (1280, 390):
            label = f"{w} or filters"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            last = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            # Keith (19 Dec): the funnel looks pressed while its chip row shows, and plain when it is hidden.
            fill = lambda: page.eval_on_selector("#chips-toggle", "e => [e.getAttribute('aria-pressed'), getComputedStyle(e).backgroundColor]")
            page.mouse.move(1, 1)
            # HORD-123 (Keith, 21 Dec): the chips start hidden; the funnel keeps its count either way.
            off = fill(); n_off = page.inner_text("#chips-toggle .tool-n") if page.locator("#chips-toggle .tool-n").count() else ""
            check(off[0] == "false" and page.locator("#view-chips").count() == 0, f"{label}: the chips start hidden ({off})")
            page.click("#chips-toggle"); page.mouse.move(1, 1); on = fill()
            n_on = page.inner_text("#chips-toggle .tool-n") if page.locator("#chips-toggle .tool-n").count() else ""
            check(on[0] == "true" and off[0] == "false" and on[1] != off[1] and off[1] in ("rgba(0, 0, 0, 0)", "transparent"),
                  f"{label}: the funnel looks pressed while its chips show ({on}, {off})")
            check(n_on and n_on == n_off, f"{label}: the funnel keeps its count with the chips open ({n_off!r}, {n_on!r})")
            page.click("#chip-add-filter")
            page.locator("#chip-pop-add-filter").get_by_role("option", name="Project").click()
            page.wait_for_selector('#chip-pop-f1 [aria-label="Project value"]')
            page.locator('#chip-pop-f1 [aria-label="Project value"]').get_by_role("checkbox", name="Hord").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[1]?.value?.[0] === 'Hord'")
            page.click("#chip-pop-f1 #chip-or")
            page.wait_for_function("document.querySelectorAll('#chip-pop-f1 .rule').length === 2")
            page.locator('#chip-pop-f1 .rule').nth(1).locator('[aria-label="Project value"]').get_by_role("checkbox", name="Stromata").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[1]?.any?.[1]?.value?.[0] === 'Stromata'")
            sent = last()
            check(sent["filter"][1] == {"any": [{"key": "project", "op": "in", "value": ["Hord"]}, {"key": "project", "op": "in", "value": ["Stromata"]}]},
                  f"{label}: + Or keeps both tests in one group ({sent['filter'][1]})")
            audit(page, label)
            page.keyboard.press("Escape")
            page.wait_for_function("[...document.querySelectorAll('.tr.row a.tl')].map((e) => e.textContent).sort().join('|') === 'Build the table view|Hear back about the print proof'")
            titles = page.eval_on_selector_all(".tr.row a.tl", "els => els.map(e => e.textContent)")
            check(sorted(titles) == ["Build the table view", "Hear back about the print proof"], f"{label}: rows that pass either test show ({titles})")
            chip = page.inner_text("#chip-f1")
            check(chip.strip() == "Project is Hord or Project is Stromata", f"{label}: the chip reads as one or the other ({chip})")
            page.click("#chip-f1")
            page.locator("#chip-pop-f1 .rule-x").nth(1).click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[1]?.key === 'project'")
            check(last()["filter"][1] == {"key": "project", "op": "in", "value": ["Hord"]}, f"{label}: removing a test leaves a plain filter")
            check(page.locator("#chip-pop-f1 .rule-x").count() == 0, f"{label}: a single test has no remove of its own")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-150: the wider tests. Two word filters on one column, several tags in one filter, a range, and a span of days.
        WIDE = SCHEMA + [{"key": "tags", "name": "Tags", "type": "multi_select", "options": [{"name": n} for n in ["Garden", "Kitchen", "Writing"]]}]
        WVIEWS = json.loads(json.dumps(VIEWS))
        WVIEWS[0]["config"]["filter"] = [{"key": "tags", "op": "has_none", "value": "Garden"}]  # as views kept one tag before
        for w in (1280, 390):
            label = f"{w} fuller filters"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js(WIDE, WVIEWS))
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            saves = lambda: page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').map((c) => c.filter)")
            def saved(want, what):
                try: page.wait_for_function("(w) => JSON.stringify(window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter) === w",
                                            arg=json.dumps(want, separators=(",", ":"), ensure_ascii=False), timeout=5000)
                except Exception: pass
                got = (saves() or [None])[-1]
                check(got == want, f"{label}: {what} ({got})")
            def add(col):
                page.click("#chip-add-filter")
                page.locator("#chip-pop-add-filter").get_by_role("option", name=col, exact=True).click()
            page.click("#chips-toggle")
            check(page.inner_text("#chip-f0").strip() == "Tags doesn't have Garden", f"{label}: a filter kept with one tag still reads")
            page.click("#chip-f0")
            page.select_option('#chip-pop-f0 [aria-label="Test"]', "has_all")
            page.locator('#chip-pop-f0 [aria-label="Tags value"]').get_by_role("checkbox", name="Writing").click()
            tags = {"key": "tags", "op": "has_all", "value": ["Garden", "Writing"]}
            saved([tags], "several tags sit in one filter")
            check(page.inner_text("#chip-f0").strip() == "Tags has Garden and Writing", f"{label}: the chip says both tags")
            page.screenshot(path=str(SHOTS / f"filters-tags-{w}.png")); audit(page, f"{label} tags")
            for t in ("Garden", "Writing"): page.locator('#chip-pop-f0 [aria-label="Tags value"]').get_by_role("checkbox", name=t).click()
            saved([], "a filter with nothing ticked is left out of the view")
            page.click("#chip-pop-f0 #chip-remove")
            n = len(saves()); add("Action")
            page.wait_for_selector('#chip-pop-f0 [aria-label="Action value"]')
            page.wait_for_timeout(700)
            check(len(saves()) == n, f"{label}: a blank filter saves nothing")
            page.fill('#chip-pop-f0 [aria-label="Action value"]', "the")
            has = {"key": "title", "op": "contains", "value": "the"}
            saved([has], "the first word filter")
            page.keyboard.press("Escape"); add("Action")
            page.select_option('#chip-pop-f1 [aria-label="Test"]', "not_contains")
            page.fill('#chip-pop-f1 [aria-label="Action value"]', "plumber")
            hasnt = {"key": "title", "op": "not_contains", "value": "plumber"}
            saved([has, hasnt], "the same column takes a second filter")
            page.keyboard.press("Escape")
            page.wait_for_function("![...document.querySelectorAll('main .tr.row')].some((r) => r.textContent.includes('plumber'))")
            check(page.inner_text("#chip-f1").strip() == "Action doesn't contain plumber", f"{label}: the chip says what it leaves out")
            add("Due")
            page.select_option('#chip-pop-f2 [aria-label="Test"]', "between")
            saved([has, hasnt, {"key": "due", "op": "between", "value": ["today", "+7d"]}], "between starts as the week ahead")
            page.fill('#chip-pop-f2 [aria-label="Due value, to"]', "+1")
            page.wait_for_timeout(700)
            check(saves()[-1][2]["value"] == ["today", "+7d"] and page.get_attribute('#chip-pop-f2 [aria-label="Due value, to"]', "aria-invalid") == "true",
                  f"{label}: a half-typed day waits, marked")
            page.fill('#chip-pop-f2 [aria-label="Due value, to"]', "+14d")
            saved([has, hasnt, {"key": "due", "op": "between", "value": ["today", "+14d"]}], "the far end changes")
            page.screenshot(path=str(SHOTS / f"filters-between-{w}.png")); audit(page, f"{label} between")
            page.select_option('#chip-pop-f2 [aria-label="Test"]', "within")
            check(page.inner_text("#chip-span-note") == "7 Dec 2026 to 13 Dec 2026", f"{label}: this week says its days ({page.inner_text('#chip-span-note')})")
            page.select_option('#chip-pop-f2 [aria-label="Due value"]', "past month")
            saved([has, hasnt, {"key": "due", "op": "within", "value": "past month"}], "a span is kept in words, so it moves with the days")
            check(page.inner_text("#chip-span-note") == "10 Nov 2026 to 9 Dec 2026" and page.inner_text("#chip-f2").strip() == "Due is in the past month",
                  f"{label}: the past month says its days and the chip reads ({page.inner_text('#chip-f2')})")
            page.screenshot(path=str(SHOTS / f"filters-span-{w}.png")); audit(page, f"{label} span")
            page.keyboard.press("Escape"); add("Pomodoros")
            page.select_option('#chip-pop-f3 [aria-label="Test"]', "on_or_after")
            page.fill('#chip-pop-f3 [aria-label="Pomodoros value"]', "2")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[3]?.value === 2")
            check(saves()[-1][3] == {"key": "pomodoros", "op": "on_or_after", "value": 2}, f"{label}: a number is at least")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-57, 64, 65: a footer under the table works out a count, a percent or a date span per column, per view.
        for w in (1280, 390):
            label = f"{w} calculations"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            rows = page.locator("main .tr.row").count()
            page.eval_on_selector("#calc-title", "e => e.scrollIntoView({ block: 'center' })")
            # Keith (27 Dec): Calculate sits in the middle of its row, and the row stands clear of the table.
            foot = page.evaluate("""(() => { const row = document.querySelector('.grid > .calc-row').getBoundingClientRect(), k = document.querySelector('#calc-title .calc-k').getBoundingClientRect(), g = [...document.querySelectorAll('.grid > .grp')].pop().getBoundingClientRect();
              return [(k.top + k.height / 2) - (row.top + row.height / 2), row.top - g.bottom]; })()""")
            check(abs(foot[0]) <= 1 and foot[1] >= 8, f"{label}: Calculate is centred in its row, clear of the table ({foot})")
            page.click("#calc-title")
            page.wait_for_selector("#calc-menu")
            check(page.locator("#calc-opt-sum").count() == 0 and page.locator("#calc-opt-earliest").count() == 0, f"{label}: a title offers counts only")
            page.click("#calc-opt-count_all")
            page.wait_for_selector(".td.calc.t.set")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'calc').pop()")
            check(sent["key"] == "title" and sent["calc"] == "count_all" and sent["view"] == "v-open", f"{label}: the choice is kept on the view ({sent})")
            got = page.inner_text(".calc-row:not(.grp-calc) .td.calc.t .calc-v")
            check(got == str(rows), f"{label}: Count all counts the rows shown ({got} of {rows})")
            page.eval_on_selector("#calc-due", "e => e.scrollIntoView({ block: 'center', inline: 'end' })")
            page.click("#calc-due")
            page.wait_for_selector("#calc-opt-earliest")
            check(page.locator("#calc-opt-sum").count() == 0, f"{label}: a date offers no sum")
            page.click("#calc-opt-earliest")
            page.wait_for_function("document.querySelector('#calc-due .calc-v')?.textContent.includes('2026')")
            check(True, f"{label}: a date column shows its earliest date")
            page.click("#calc-due")
            page.click("#calc-opt-percent_not_empty")
            page.wait_for_function("document.querySelector('#calc-due .calc-v')?.textContent.endsWith('%')")
            check(True, f"{label}: percent not empty reads as a percent")
            audit(page, label)
            page.click("#calc-title")
            page.click("#calc-menu [role=menuitemradio]:has-text('None')")
            page.wait_for_selector(".td.calc.t:not(.set)")
            check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'calc').pop().calc") is None, f"{label}: None clears it")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-55: wrap a column in one view, from its menu (computer) or sheet (phone); the row grows to show it all.
        for w in (1280, 390):
            label = f"{w} wrap"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            row = page.locator(".tr.row", has=page.locator("a.tl", has_text="Chase the plumber"))
            before = row.bounding_box()["height"]
            page.click('.th button[aria-label="Project, column options"]')
            page.click("#col-menu-wrap" if w > 500 else "#col-wrap")
            page.wait_for_selector(".tr.row .td.wrap")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'wrap').pop()")
            check(sent["key"] == "project" and sent["on"] is True and sent["view"] == "v-open", f"{label}: wrap is kept on the view ({sent})")
            ws = page.eval_on_selector(".tr.row .td.wrap .cv", "e => getComputedStyle(e).whiteSpace")
            off = cells_off_line(page)
            check(not off, f"{label}: beside a wrapped column, values stay level with the title's first line ({off[:4]})")
            check(ws == "normal", f"{label}: the wrapped column's text runs onto more lines ({ws})")
            row.locator(".td.wrap .cv").evaluate("e => { e.textContent = 'A long piece of text that needs more than one line to show in full in this column' }")
            after = row.bounding_box()["height"]
            check(after > before + 8, f"{label}: the row grows to show it all ({before} to {after})")
            audit(page, label)
            page.click('.th button[aria-label="Project, column options"]')
            page.click("#col-menu-wrap" if w > 500 else "#col-wrap")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.op === 'wrap').pop().on === false")
            check(True, f"{label}: the same item sets it back to one line")
            # Keith (19 Dec): the title wraps by default and can keep to one line too.
            page.click('.th button[aria-label="Action, column options"]')
            page.click("#col-menu-wrap" if w > 500 else "#col-wrap")
            page.wait_for_selector(".grid[data-title-line]")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'wrap').pop()")
            one = page.eval_on_selector(".tr.row .tl .clamp", "e => [getComputedStyle(e).whiteSpace, Math.round(e.getBoundingClientRect().height)]")
            check(sent["key"] == "title" and sent["on"] is False and one[0] == "nowrap" and one[1] <= 24, f"{label}: the title keeps to one line when asked ({sent}, {one})")
            page.click('.th button[aria-label="Action, column options"]')
            page.click("#col-menu-wrap" if w > 500 else "#col-wrap")
            page.wait_for_function("!document.querySelector('.grid[data-title-line]')")
            check(True, f"{label}: and wraps again")
            # HORD-99: the view's tab menu wraps every column at once, and puts them all back.
            page.click(".view-tab[aria-current=true]")
            item = page.locator("#view-menu-wrap")
            check(item.inner_text().strip() == "Wrap all text", f"{label}: the view menu offers Wrap all text ({item.inner_text()!r})")
            n0 = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'wrap').length")
            item.click()
            page.wait_for_function("document.querySelector('.tr.row').querySelectorAll('.td.wrap').length >= 2")
            sent = page.evaluate(f"window.__HORD_CALLS__.filter((c) => c.op === 'wrap').slice({n0})")
            check(len(sent) >= 2 and all(c["on"] is True and c["view"] == "v-open" for c in sent) and "project" in [c["key"] for c in sent],
                  f"{label}: every column wraps ({[c['key'] for c in sent]})")
            page.click(".view-tab[aria-current=true]")
            check(page.locator("#view-menu-wrap").inner_text().strip() == "Keep all to one line", f"{label}: then it offers Keep all to one line")
            page.click("#view-menu-wrap")
            page.wait_for_function("document.querySelectorAll('.tr.row .td.wrap').length === 0")
            check(True, f"{label}: and every column goes back to one line")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-100: with a mouse, resting on a cut-short cell shows its whole text in a card; a short cell shows none,
        # and a touch screen never shows one.
        for w in (1280, 390):
            label = f"{w} cell peek"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            row = page.locator(".tr.row", has=page.locator("a.tl", has_text="Chase the plumber"))
            long = "A long piece of text that runs well past the edge of its column, so the table cuts it short with an ellipsis"
            cell = row.locator('.td:has(.cv)').first
            cell.locator(".cv").evaluate("(e, t) => { e.textContent = t; e.setAttribute('title', t); }", long)
            if w > 500:
                page.mouse.move(5, 5)
                cell.hover()
                page.wait_for_selector(".peek", timeout=3000)
                check(page.inner_text(".peek").strip() == long, f"{label}: the card shows the whole text")
                check(cell.locator(".cv").get_attribute("title") is None, f"{label}: the browser's own tooltip steps aside while it shows")
                box, peek = cell.bounding_box(), page.locator(".peek").bounding_box()
                check(peek["y"] >= box["y"] + box["height"] - 1 and peek["height"] > box["height"], f"{label}: it sits under the cell, wrapped ({peek})")
                audit(page, label)
                page.mouse.move(5, 5)
                page.wait_for_selector(".peek", state="detached", timeout=2000)
                check(cell.locator(".cv").get_attribute("title") == long, f"{label}: it goes when the pointer leaves, and the title comes back")
                row.locator("a.tl").hover()
                page.wait_for_timeout(700)
                check(page.locator(".peek").count() == 0, f"{label}: a cell that fits shows no card")
            else:
                cell.hover()
                page.wait_for_timeout(700)
                check(page.locator(".peek").count() == 0, f"{label}: a touch screen shows no card")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-54: a row's menu, from its ⋯ or a right-click: open, new tab, copy link, duplicate (with Undo), pin.
        for w in (1280, 390):
            label = f"{w} row menu"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500,
                                      permissions=["clipboard-read", "clipboard-write"])
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            plumber = lambda: page.locator(".tr.row", has=page.locator("a.tl", has_text="Chase the plumber"))
            count = lambda: page.locator(".tr.row a.tl", has_text="Chase the plumber").count()
            if w > 500:
                plumber().locator(".td").nth(1).click(button="right")
            else:
                plumber().locator(".row-more").scroll_into_view_if_needed()
                plumber().locator(".row-more").click()
            page.wait_for_selector("#row-menu #row-menu-copy")
            check(True, f"{label}: {'a right-click' if w > 500 else 'the ⋯'} opens the row's menu")
            check(page.locator("#row-menu #row-menu-bin").count() == 1, f"{label}: the menu offers Move to bin (HORD-68)")
            audit(page, label)
            page.click("#row-menu-copy")
            page.wait_for_function("document.querySelectorAll('.tr.row a.tl').length && [...document.querySelectorAll('.tr.row a.tl')].filter((a) => a.textContent.startsWith('Chase the plumber')).length === 2")
            made = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'create').pop()")
            check(made["records"][0]["title"].startswith("Chase the plumber") and made["records"][0]["properties"].get("Status") == "Waiting" and "Last touched" not in made["records"][0]["properties"],
                  f"{label}: duplicate makes a copy with the row's values, not its times ({list(made['records'][0]['properties'])})")
            page.click("#toast-undo")
            page.wait_for_function("[...document.querySelectorAll('.tr.row a.tl')].filter((a) => a.textContent.startsWith('Chase the plumber')).length === 1")
            check(count() == 1, f"{label}: Undo takes the copy away")
            # HORD-54: move to another table, with a warning naming the values that won't fit, and Undo.
            plumber().locator(".row-more").click()
            page.click("#row-menu-move")
            page.wait_for_selector("#move-row #move-to-scratch")
            check(page.locator("#move-row #move-to-parked-actions").count() == 0, f"{label}: the move list leaves out the row's own table")
            page.click("#move-to-scratch")
            page.wait_for_selector("#move-check:has-text('Project')")
            check("won't fit" in page.inner_text("#move-check"), f"{label}: values that won't fit are named before the move")
            audit(page, label + " move")
            page.click("#move-row-go")
            page.wait_for_function("![...document.querySelectorAll('.tr.row a.tl')].some((a) => a.textContent.startsWith('Chase the plumber'))")
            mv = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'move_row').pop()")
            check(mv.get("confirm") is True and mv.get("to") == "scratch", f"{label}: moving after the warning drops them ({mv})")
            page.click("#toast-undo")
            page.wait_for_function("[...document.querySelectorAll('.tr.row a.tl')].filter((a) => a.textContent.startsWith('Chase the plumber')).length === 1")
            back = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'move_row').pop()")
            check(back.get("to") == "parked-actions" and back.get("props"), f"{label}: Undo moves the row back with its values")
            plumber().locator(".row-more").click()
            page.click("#row-menu-link")
            page.wait_for_selector("#toast:has-text('Copied a link')")
            clip = page.evaluate("navigator.clipboard.readText()")
            check(clip.endswith("/r/" + rid(9)), f"{label}: copy link gives the row's address ({clip})")
            plumber().locator(".row-more").click()
            page.wait_for_selector("#row-menu-pin:has-text('Pin to home')")
            page.click("#row-menu-pin")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'pin' && c.pinned === true)")
            check(True, f"{label}: pin keeps the row on home")
            plumber().locator(".row-more").click()
            page.wait_for_selector("#row-menu-pin:has-text('Unpin from home')")
            page.click("#row-menu-open")
            page.wait_for_url("**/r/" + rid(9))
            check(True, f"{label}: Open opens the row")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-155: an open row has the same actions in its own bar, so a phone needn't go back to the table for them.
        for w in (1280, 390):
            label = f"{w} open row menu"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500,
                                      permissions=["clipboard-read", "clipboard-write"])
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            calls = lambda a: page.evaluate("(a) => window.__HORD_CALLS__.filter((c) => c.action === a)", a)
            named = lambda n: f"[...document.querySelectorAll('.tr.row a.tl')].filter((a) => a.textContent.startsWith('Chase the plumber')).length === {n}"
            def menu(item):
                page.click("#open-row-more")
                page.wait_for_selector(f"#row-menu {item}")
                page.click(item)
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            page.locator(".tr.row a.tl", has_text="Chase the plumber").click()
            page.wait_for_selector("#sheet #open-row-more")
            page.wait_for_selector("#sheet #body.live-body")
            bar = page.eval_on_selector("#sheet .sheet-bar", "b => [b.scrollWidth - b.clientWidth, ...[...b.querySelectorAll('button')].map((x) => Math.round(innerWidth - x.getBoundingClientRect().right))]")
            check(bar[0] <= 0 and min(bar[1:]) >= 0, f"{label}: the row's bar fits its width ({bar})")
            page.click("#open-row-more")
            page.wait_for_selector("#row-menu #row-menu-move")
            items = page.locator("#row-menu [role=menuitem]").all_inner_texts()
            check(items == ["Copy link", "Duplicate", "Pin to home", "Move to another table", "Download as Markdown", "Earlier versions"], f"{label}: the row's own menu ({items})")
            audit(page, label)
            page.screenshot(path=str(SHOTS / f"open-row-menu-{w}.png"))
            page.keyboard.press("Escape")
            page.wait_for_selector("#row-menu", state="detached")
            check(page.locator("#sheet").count() == 1, f"{label}: Esc closes the menu, not the row")
            menu("#row-menu-link")
            page.wait_for_selector("#toast:has-text('Copied a link')")
            clip = page.evaluate("navigator.clipboard.readText()")
            check(clip.endswith("/r/" + rid(9)), f"{label}: copy link gives the row's address ({clip})")
            # Words still waiting for autosave go into the copy.
            page.fill("#sheet-title", "Chase the plumber today")
            menu("#row-menu-copy")
            page.wait_for_selector("#toast:has-text('Duplicated Chase the plumber today')")
            made = calls("create")[-1]["records"][0]
            check(made["title"] == "Chase the plumber today" and made["properties"].get("Status") == "Waiting", f"{label}: the copy has the words just written ({made['title']})")
            check(page.url.endswith("/r/" + rid(9)) and page.locator("#sheet").count() == 1, f"{label}: the row stays open after duplicating")
            if w > 500:
                page.wait_for_function(named(2))
                check(True, f"{label}: the copy shows in the table beside it")
            page.click("#toast-undo")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'discard')")
            menu("#row-history")
            page.wait_for_selector("#history")
            page.keyboard.press("Escape")
            page.wait_for_selector("#history", state="detached")
            check(page.locator("#sheet").count() == 1, f"{label}: Esc closes the earlier versions, not the row")
            # Esc at the first moment the sheet is there: it must already be the sheet's, not the row's under it.
            page.evaluate("""() => new MutationObserver((m, o) => { if (!document.getElementById('move-row')) return; o.disconnect();
              setTimeout(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))); })
              .observe(document, { childList: true, subtree: true })""")
            menu("#row-menu-move")
            page.wait_for_function("window.__HORD_CALLS__ && !document.getElementById('move-row') && !document.getElementById('row-menu')")
            check(page.locator("#sheet").is_visible(), f"{label}: Esc leaves the move and keeps the row open")
            menu("#row-menu-move")
            page.click("#move-to-scratch")
            page.wait_for_selector("#move-check:has-text('Project')")
            check(not any(c.get("confirm") for c in calls("move_row")), f"{label}: nothing moves before the values that won't fit are named")
            page.screenshot(path=str(SHOTS / f"open-row-move-{w}.png"))
            page.click("#move-row-go")
            page.wait_for_selector("#sheet", state="detached")
            page.wait_for_url("**/c/parked-actions")
            page.wait_for_function(named(0))
            check("Moved Chase the plumber today" in page.inner_text("#toast"), f"{label}: a moved row closes and leaves its table")
            page.click("#toast-undo")
            page.wait_for_function(named(1))
            check(calls("move_row")[-1].get("to") == "parked-actions", f"{label}: Undo moves it back")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-53: a column's description, set from its menu (computer) or sheet (phone), shows on the header and in the row.
        for w in (1280, 390):
            label = f"{w} column descriptions"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            about = "Which piece of work this belongs to."
            page.click('.th button[aria-label="Project, column options"]')
            if w > 500:
                page.wait_for_selector("#col-menu #col-menu-about")
                page.fill("#col-menu-about", about)
                page.press("#col-menu-about", "Enter")
            else:
                page.wait_for_selector("#column #col-about-input")
                page.fill("#col-about-input", about)
                page.click("#col-name-input")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'column' && c.op === 'describe')")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'describe').pop()")
            check(sent["key"] == "project" and sent["description"] == about, f"{label}: the description is kept on the column ({sent})")
            if w > 500:
                page.wait_for_selector(".th .colh button .about")
                page.mouse.move(5, 500)
                page.hover('.th button[aria-label="Project, column options"]')
                page.wait_for_selector(".tip", timeout=3000)
                check(about in page.locator(".tip").first.inner_text(), f"{label}: the header shows the description on hover")
                audit(page, label)
            else:
                page.wait_for_selector("#column", state="hidden")
                page.click('.th button[aria-label="Project, column options"]')
                page.wait_for_selector("#column #col-about-input")
                check(page.input_value("#col-about-input") == about, f"{label}: the column sheet shows the description again")
                audit(page, f"{label} sheet")
                page.keyboard.press("Escape")
                page.wait_for_selector("#column", state="hidden")
            page.locator(".tr.row a.tl", has_text="Chase the plumber").click()
            page.wait_for_selector("#p-project-d")
            check(page.locator("#p-project-d").inner_text() == about, f"{label}: the open row says what the column means")
            d, v = page.locator("#p-project-d").bounding_box(), page.locator("#p-project").bounding_box()
            check(abs(d["x"] - v["x"]) <= 10 and d["y"] >= v["y"] + v["height"] - 2, f"{label}: the description sits under the value ({d['x']}, {v['x']})")
            audit(page, f"{label} row")
            # HORD-117: a column marked for the infobox leaves the property list for a box beside the text.
            page.click("#sheet-close")
            page.wait_for_selector("#sheet", state="hidden")
            page.click('.th button[aria-label="Project, column options"]')
            page.click("#col-menu-infobox" if w > 500 else "#column #col-infobox")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'infobox' && c.key === 'project')")
            if w < 500: page.wait_for_selector("#column", state="hidden")
            page.locator(".tr.row a.tl", has_text="Chase the plumber").click()
            page.wait_for_selector("#infobox #p-project")
            check(page.locator("#p-project").count() == 1, f"{label}: the infobox column shows once, in the infobox")
            if w > 500: page.screenshot(path=str(SHOTS / f"infobox-{w}.png"))
            audit(page, f"{label} infobox")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-104: summaries are off until Keith turns them on for a table; then a row shows Claude's above its text.
        for w, scheme in ((1280, "light"), (390, "light"), (390, "dark")):
            label = f"{w} {scheme} summaries"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme=scheme,
                                      device_scale_factor=2, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            row = page.locator(".tr.row a.tl", has_text="Sketch the lantern")
            page.goto(base + "/c/parked-actions")
            row.click()
            page.wait_for_selector("#sheet .row-rule")
            check(page.locator("#summary, #summary-show").count() == 0, f"{label}: a table starts with no summaries")
            page.click("#sheet-close"); page.wait_for_selector("#sheet", state="hidden")
            page.click("#bar-more")
            check("Summarise long rows" in page.inner_text("#summaries-btn"), f"{label}: the table's menu offers them")
            page.click("#summaries-btn")
            page.wait_for_selector(".toast")
            check("3 rows" in page.inner_text(".toast"), f"{label}: turning them on says how many rows it covers")
            row.click()
            page.wait_for_selector("#summary")
            box = page.inner_text("#summary")
            check("two fixings" in box and "Measure the porch post" in box, f"{label}: the summary and what to do with it both show")
            check("Claude, 8 Dec 2026" in box and "changed since" in box, f"{label}: it says who wrote it, when, and that the text has moved on")
            s, b = page.locator("#summary").bounding_box(), page.locator(".row-live").bounding_box()
            check(s["y"] + s["height"] <= b["y"], f"{label}: it sits above the text")
            page.wait_for_timeout(400)
            page.locator("#summary").scroll_into_view_if_needed()
            page.screenshot(path=str(SHOTS / f"summary-{w}-{scheme}.png"))
            audit(page, label)
            page.click("#summary-hide")
            page.wait_for_selector("#summary-show")
            check(page.locator("#summary").count() == 0, f"{label}: Hide folds it away")
            audit(page, f"{label} hidden")
            page.click("#summary-show"); page.wait_for_selector("#summary")
            page.click("#sheet-close"); page.wait_for_selector("#sheet", state="hidden")
            page.click("#bar-more")
            check("Turn summaries off" in page.inner_text("#summaries-btn"), f"{label}: the menu turns them off again")
            page.click("#summaries-btn")
            row.click()
            page.wait_for_selector("#sheet .row-rule")
            check(page.locator("#summary, #summary-show").count() == 0, f"{label}: off, the row is as it was")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-52: the open view's tab opens its menu: rename, duplicate, copy link, remove (with Undo).
        for w in (1280, 390):
            label = f"{w} view menu"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500,
                                      permissions=["clipboard-read", "clipboard-write"])
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            tabs = lambda: page.eval_on_selector_all("#views .view-tab", "els => els.map(e => e.textContent)")
            cur = lambda: page.eval_on_selector("#views .view-tab[aria-current='true']", "e => e.textContent")
            page.locator("#views .view-tab", has_text="Open").click()
            page.wait_for_selector("#view-menu-name:focus")
            check(page.locator("#views .view-tab[aria-current='true']").get_attribute("aria-expanded") == "true", f"{label}: a press on the open tab opens its menu")
            audit(page, label)
            page.fill("#view-menu-name", "Open now")
            page.keyboard.press("Enter")
            page.wait_for_function("[...document.querySelectorAll('#views .view-tab')].some((e) => e.textContent === 'Open now')")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            check(sent["op"] == "update" and sent["name"] == "Open now", f"{label}: rename keeps the new name ({sent})")
            page.locator("#views .view-tab", has_text="Open now").click()
            page.click("#view-menu-copy")
            page.wait_for_function("document.querySelectorAll('#views .view-tab').length === 3")
            check(tabs() == ["Open now", "Open now copy", "Board"] and cur() == "Open now copy", f"{label}: duplicate sits after its source and opens ({tabs()}, {cur()})")
            check(page.locator("main .tr.row").count() > 0, f"{label}: the copy shows the same rows")
            page.locator("#views .view-tab", has_text="Open now copy").click()
            page.click("#view-menu-link")
            page.wait_for_selector("#toast:has-text('Copied a link')")
            clip = page.evaluate("navigator.clipboard.readText()")
            check(clip.endswith("/c/parked-actions?view=v-copy-2"), f"{label}: copy link gives the view's address ({clip})")
            page.locator("#views .view-tab", has_text="Open now copy").click()
            page.click("#view-menu-remove")
            page.wait_for_function("document.querySelectorAll('#views .view-tab').length === 2")
            check(tabs() == ["Open now", "Board"] and cur() == "Board", f"{label}: remove takes the tab away and opens its neighbour ({tabs()}, {cur()})")
            page.click("#toast-undo")
            page.wait_for_function("document.querySelectorAll('#views .view-tab').length === 3")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            check(tabs() == ["Open now", "Open now copy", "Board"] and sent["op"] == "restore" and sent["view"] == "v-copy-2" and sent["position"] == 1,
                  f"{label}: Undo puts the view back where it was, under the same id ({tabs()})")
            if w > 500:
                page.locator("#views .view-tab", has_text="Board").click(button="right")
                page.wait_for_selector("#view-menu-name:focus")
                check(cur() == "Board", f"{label}: a right-click on another tab opens that view and its menu")
                page.keyboard.press("Escape")
                page.wait_for_selector("#view-menu", state="detached")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # Keith (22 Dec, Android): links ignored taps on a phone, as Note had. The keyboard opens after the tap and the text
        # scrolls to clear it, so Open and the @ list must go with their words, and in a row they must sit inside its sheet.
        # The window shrinking stands in for the keyboard; the taps are real touches, at a point, on whatever is on top there.
        for where in ("row", "page"):
            label = f"390 links by touch, {where}"
            ctx = browser.new_context(viewport={"width": 390, "height": 800}, color_scheme="light", device_scale_factor=2, has_touch=True, is_mobile=True)
            ctx.add_init_script(fake_js())
            ctx.route("https://example.com/**", lambda r: r.fulfill(body="ok"))
            page = ctx.new_page()
            errors, opened = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("popup", lambda q: opened.append(q))
            def tap(sel):
                b = page.locator(sel).first.bounding_box()
                page.touchscreen.tap(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
            def beside(sel, link):
                c, l = page.locator(sel).first.bounding_box(), page.locator(link).first.bounding_box()
                gap = max(c["y"] - (l["y"] + l["height"]), l["y"] - (c["y"] + c["height"]))
                return c["y"] >= 0 and c["y"] + c["height"] <= page.viewport_size["height"] and gap <= 60, [round(c["y"]), round(l["y"]), page.viewport_size["height"]]
            if where == "row":
                page.goto(base + "/c/parked-actions")
                page.locator(".tr.row a.tl", has_text="Chase the plumber").tap()
                ed = ".row-live .live-body"
            else:
                page.goto(base + "/r/" + PAGE1)
                ed = "#reading.live-body"
            page.wait_for_selector(ed)
            page.locator(ed).tap(position={"x": 20, "y": 10})
            page.keyboard.press("Control+End")
            for i in range(14):
                page.keyboard.press("Enter")
                page.keyboard.type(f"Line {i}")
            page.keyboard.press("Enter")
            page.keyboard.type("See https://example.com/a/long/address now")
            page.keyboard.press("Enter")
            page.keyboard.type("@bakery")
            page.wait_for_selector("#assist .assist-item")
            page.set_viewport_size({"width": 390, "height": 440})
            page.evaluate("getSelection().focusNode.parentElement.scrollIntoView({ block: 'center' })")
            page.wait_for_timeout(200)
            box = page.locator("#assist").bounding_box()
            check(box["y"] >= 0 and box["y"] + box["height"] <= 440, f"{label}: the @ list stays above the keyboard ({box})")
            audit(page, f"{label} @ list")
            title = page.locator("#assist .assist-item .lbl").first.inner_text()
            tap("#assist .assist-item")
            page.wait_for_selector(f"{ed} a:has-text('{title}')")
            check(True, f"{label}: a tapped @ item goes into the text")
            page.evaluate("document.activeElement.blur()")
            page.set_viewport_size({"width": 390, "height": 800})
            web = f"{ed} a[href*='example.com']"
            page.locator(web).evaluate("(e) => e.scrollIntoView({ block: 'end' })")
            page.wait_for_selector("#link-open", state="detached")
            # Reading, one tap follows the link and leaves the keyboard down; writing, a tap puts the caret there and offers Open.
            tap(web)
            page.wait_for_timeout(500)
            check(len(opened) == 1 and opened[0].url.startswith("https://example.com/a/long/address"), f"{label}: one tap on a link opens it while reading ({[q.url for q in opened]})")
            check(page.locator("#link-open").count() == 0 and not page.evaluate("document.activeElement.isContentEditable"), f"{label}: and the text isn't being written in")
            opened.clear()
            page.bring_to_front()
            page.locator(f"{ed} p", has_text="Line 12").tap()
            check(page.evaluate("document.activeElement.isContentEditable"), f"{label}: a tap on plain words starts writing")
            tap(web)
            page.wait_for_selector("#link-open")
            check(not opened, f"{label}: while writing, a tap on a link doesn't leave")
            ok, at = beside("#link-open", web)
            check(ok, f"{label}: a tapped link at the foot of the screen shows Open where it can be seen ({at})")
            page.set_viewport_size({"width": 390, "height": 440})
            page.locator(web).evaluate("(e) => e.scrollIntoView({ block: 'center' })")
            page.wait_for_timeout(200)
            ok, at = beside("#link-open", web)
            check(ok, f"{label}: Open follows its link when the keyboard opens ({at})")
            audit(page, f"{label} Open")
            page.screenshot(path=str(SHOTS / f"link-open-{where}-390.png"))
            tap("#link-open")
            page.wait_for_timeout(500)
            check(len(opened) == 1 and opened[0].url.startswith("https://example.com/a/long/address"), f"{label}: a tap on Open opens the link ({[q.url for q in opened]})")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-144: review notes. On a wide screen each thread stands in the margin level with its passage; narrower, and in
        # a row, the threads list under the text. Keith replies and resolves; Undo reopens.
        for w in (1440, 390):
            label = f"{w} notes"
            ctx = browser.new_context(viewport={"width": w, "height": 900}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/r/" + PAGE1)
            page.wait_for_selector("#reading.live-body .noted")
            marks = page.evaluate("[...document.querySelectorAll('.noted')].map((e) => [e.dataset.note, e.textContent])")
            check(marks == [["n-1", "long reading"], ["n-2", "A quoted line."]], f"{label}: each note shades the passage it quotes ({marks})")
            if w >= 1320:
                page.wait_for_selector(".notes-margin[data-ready]", state="attached")
                check(not page.locator(".notes-list").is_visible(), f"{label}: the list under the text gives way to the margin")
                pos = page.evaluate("""['n-1', 'n-2'].map((id) => { const m = document.querySelector(`.noted[data-note="${id}"]`).getBoundingClientRect(),
                  c = document.querySelector(`.notes-margin .note-card[data-note="${id}"]`).getBoundingClientRect(),
                  t = document.querySelector('#reading').getBoundingClientRect(); return [Math.round(c.top - m.top), Math.round(c.left - t.right), Math.round(c.bottom)]; })""")
                check(abs(pos[0][0]) <= 2, f"{label}: a note stands level with its passage ({pos[0]})")
                check(pos[0][1] > 0 and pos[1][1] > 0, f"{label}: notes sit in the margin, clear of the text ({pos})")
                check(pos[1][0] >= -2, f"{label}: a later note is never above its passage ({pos[1]})")
                card = page.locator('.notes-margin .note-card[data-note="n-1"]')
                check(card.locator(".note-quote").count() == 0, f"{label}: a note beside its passage doesn't repeat it")
                card.hover()
                page.wait_for_selector('.noted.on[data-note="n-1"]')
                check(True, f"{label}: pointing at a note lights its passage")
                cards = ".notes-margin"
            else:
                page.wait_for_selector(".notes-list")
                check(page.evaluate("getComputedStyle(document.querySelector('.notes-margin')).display") == "none", f"{label}: no margin on a narrow screen")
                quotes = page.locator(".notes-list .note-quote").all_inner_texts()
                check(quotes == ["long reading", "A quoted line."], f"{label}: under the text, each note shows its passage ({quotes})")
                page.locator(".notes-list .note-quote", has_text="A quoted line.").click()
                page.wait_for_selector('.noted.on[data-note="n-2"]')
                check(True, f"{label}: a note's passage button finds and lights the passage")
                cards = ".notes-list"
            first = page.locator(f'{cards} .note-card[data-note="n-1"]')
            who = first.locator(".note-who > span:first-child").all_inner_texts()
            check(who == ["Claude", "You"], f"{label}: a thread shows Claude's note and Keith's reply in order ({who})")
            audit(page, f"{label} page")
            page.screenshot(path=str(SHOTS / f"notes-{w}.png"))
            # Reply, then resolve with Undo.
            n2 = page.locator(f'{cards} .note-card[data-note="n-2"]')
            n2.locator("button", has_text="Reply").click()
            n2.locator("textarea").fill("It's Seneca. I'll add his name.")
            n2.locator("button.primary", has_text="Reply").click()
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'reply_note' && c.note === 'n-2')")
            page.wait_for_selector(f'{cards} .note-card[data-note="n-2"] .note-text:has-text("Seneca")')
            check(n2.locator("textarea").count() == 0, f"{label}: a reply joins the thread and the box closes")
            n2.locator("button", has_text="Resolve").click()
            page.wait_for_selector("#toast:has-text('Note resolved.')")
            check(page.locator(f'{cards} .note-card[data-note="n-2"]').count() == 0 and page.locator('.noted[data-note="n-2"]').count() == 0,
                  f"{label}: resolving puts the note and its shading away")
            page.click("#toast-undo")
            page.wait_for_selector(f'{cards} .note-card[data-note="n-2"]')
            check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'resolve_note' && c.reopen).length") == 1, f"{label}: Undo reopens the note")
            # Keith starts a note on words he picks: Note appears under them, and the new note stands beside them.
            page.goto(base + "/r/00000000-0000-4000-9000-000000000002")
            page.wait_for_selector("#reading.live-body")
            page.locator("#reading.live-body p").first.click()
            page.keyboard.press("End")
            page.keyboard.press("Shift+Home")
            page.wait_for_selector("#note-start")
            if w < 500:
                # On a phone the words can be let go as the finger comes down (Keith, Android, 21 Dec): the button
                # lingers a moment and takes the tap, and stays clear of the selection's handles.
                gap = page.evaluate("document.querySelector('#note-start').getBoundingClientRect().top - getSelection().getRangeAt(0).getBoundingClientRect().bottom")
                check(gap >= 32, f"{label}: on touch the Note button sits clear of the selection handles ({gap:.0f} px)")
                page.keyboard.press("ArrowRight")
                page.tap("#note-start")
            else:
                page.click("#note-start")
            page.wait_for_selector(f'{cards} .note-card[data-note="draft"] textarea')
            check(page.locator('.noted[data-note="draft"]').inner_text() == "Start with the person, not the screen.", f"{label}: the picked words are shaded while the note is written")
            page.fill(f'{cards} .note-card[data-note="draft"] textarea', "Is this the whole lesson?")
            page.click(f"{cards} .note-add")
            page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'add_note')")
            made = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'add_note').pop()")
            check(made["quote"] == "Start with the person, not the screen." and made["text"] == "Is this the whole lesson?", f"{label}: Add note keeps the note on its words ({made})")
            page.wait_for_selector(f'{cards} .note-card[data-note="draft"]', state="detached")
            new = page.locator(f'{cards} .note-card', has_text="Is this the whole lesson?")
            check(new.count() == 1 and new.locator(".note-who > span:first-child").inner_text() == "You", f"{label}: the new note shows as yours")
            nid = new.get_attribute("data-note")
            check(page.locator(f'.noted[data-note="{nid}"]').count() == 1, f"{label}: its words stay shaded")
            if w >= 1320:
                d = page.evaluate(f"""document.querySelector('.notes-margin .note-card[data-note="{nid}"]').getBoundingClientRect().top - document.querySelector('.noted[data-note="{nid}"]').getBoundingClientRect().top""")
                check(abs(d) <= 2, f"{label}: a new note stands level with its words ({d})")
            page.screenshot(path=str(SHOTS / f"notes-new-{w}.png"))
            audit(page, f"{label} new note")
            # A row lists its notes under the text; one whose passage has gone says so.
            page.goto(base + "/r/" + rid(2))
            page.wait_for_selector(".row-live .notes-list .note-card")
            txt = page.inner_text(".row-live .notes-list")
            check("The passage it was beside has changed." in txt and "isn't in it any more" in txt, f"{label}: a row's notes list under its text, a lost passage said plainly")
            audit(page, f"{label} row")
            if w == 390: page.screenshot(path=str(SHOTS / f"notes-row-{w}.png"))
            # In a row the sheet is a modal dialog, so Note must sit inside it to take a press (Keith, 22 Dec, Android).
            page.locator(".row-live .live-body").click()
            page.keyboard.type("Ask the bakery first.")
            page.keyboard.press("Shift+Home")
            page.wait_for_selector("#note-start")
            inside = page.evaluate("!!document.querySelector('#note-start').closest('[role=dialog]') || !document.querySelector('[role=dialog]')")
            check(inside, f"{label}: in a row, Note sits where presses reach it")
            if w < 500: page.tap("#note-start")
            else: page.click("#note-start")
            page.wait_for_selector('.row-live .notes-list .note-card[data-note="draft"] textarea')
            check(True, f"{label}: in a row, Note opens a new note")
            page.keyboard.press("Escape")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-68: delete moves a row, a page or a table to the bin, with Undo; the bin restores it.
        for w in (1280,):
            label = f"{w} bin"
            ctx = browser.new_context(viewport={"width": w, "height": 860}, color_scheme="light")
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            n = lambda t: page.locator(".tr.row a.tl", has_text=t).count()
            row = lambda t: page.locator(".tr.row", has=page.locator("a.tl", has_text=t))
            row("Chase the plumber").locator(".td").nth(1).click(button="right")
            page.click("#row-menu-bin")
            page.wait_for_function("![...document.querySelectorAll('.tr.row a.tl')].some((a) => a.textContent.startsWith('Chase the plumber'))")
            page.wait_for_selector("#toast:has-text('to the bin')")
            msg = page.locator("#toast .msg").inner_text()
            check(msg.startswith("Moved Chase the plumber") and page.locator("#toast-undo").count() == 1, f"{label}: a row goes to the bin at once, with Undo ({msg})")
            page.click("#toast-undo")
            page.wait_for_function("[...document.querySelectorAll('.tr.row a.tl')].some((a) => a.textContent.startsWith('Chase the plumber'))")
            check(n("Chase the plumber") == 1, f"{label}: Undo brings the row back")
            row("Chase the plumber").locator(".td").nth(1).click(button="right")
            page.click("#row-menu-bin")
            page.wait_for_function("![...document.querySelectorAll('.tr.row a.tl')].some((a) => a.textContent.startsWith('Chase the plumber'))")
            page.click("#more-btn"); page.click("#open-bin")
            page.wait_for_selector("#bin-list .bin-item")
            check("Chase the plumber" in page.inner_text("#bin-list") and "Row in Parked actions" in page.inner_text("#bin-list"), f"{label}: the bin lists the row and where it lived")
            audit(page, f"{label} list")
            page.screenshot(path=str(SHOTS / f"bin-{w}.png"))
            page.locator(".bin-item", has_text="Chase the plumber").get_by_role("button", name="Restore").click()
            page.wait_for_selector("#bin-empty")
            check(any(c["action"] == "restore" for c in page.evaluate("window.__HORD_CALLS__")), f"{label}: Restore brings a row back from the bin")
            # A page goes with the pages inside it, and the bin brings it back.
            page.goto(base + "/r/" + "00000000-0000-4000-9000-000000000001")
            page.wait_for_selector("#bar-more")
            page.click("#bar-more"); page.click("#page-bin")
            page.wait_for_selector("#toast:has-text('Moved Lessons from the course and 1 page inside it to the bin.')")
            check(page.evaluate("location.pathname") == "/a/work", f"{label}: a binned page leaves for its area ({page.evaluate('location.pathname')})")
            page.click("#toast-undo")
            page.wait_for_function("document.querySelector('#page-title')?.value === 'Lessons from the course'")
            check(True, f"{label}: Undo brings the page back and opens it")
            # A table asks first, beside its button.
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            # On a busy machine the closing menu gives its focus back late. Held back 60 ms here, it must not close the question.
            page.evaluate("""() => { const st = window.setTimeout; window.__st = st;
              window.setTimeout = (f, t, ...a) => st(f, !t && !String(f).includes("(!0)") ? 60 : t, ...a); }""")
            page.click("#bar-more"); page.click("#table-bin")
            page.wait_for_selector("#table-bin-ask")
            page.wait_for_timeout(300)
            check(page.locator("#table-bin-ask").count() == 1, f"{label}: the question stays when the menu's focus comes back late")
            page.evaluate("window.setTimeout = window.__st")
            ask, btn = page.locator("#table-bin-ask").bounding_box(), page.locator("#bar-more").bounding_box()
            check("Move Parked actions to the bin" in page.inner_text("#table-bin-ask") and abs(ask["y"] - (btn["y"] + btn["height"])) < 16,
                  f"{label}: a table asks first, beside its button")
            audit(page, f"{label} ask")
            page.click("#table-bin-no")
            page.wait_for_selector("#table-bin-ask", state="detached")
            check(not any(c["action"] == "delete" and c.get("collection") for c in page.evaluate("window.__HORD_CALLS__")), f"{label}: Keep it leaves the table alone")
            page.click("#bar-more"); page.click("#table-bin"); page.click("#table-bin-yes")
            page.wait_for_selector("#toast:has-text('Moved Parked actions to the bin.')")
            check(page.evaluate("location.pathname") == "/", f"{label}: a binned table leaves for its area or home")
            page.click("#toast-undo")
            page.wait_for_function("location.pathname === '/c/parked-actions'")
            check(True, f"{label}: Undo restores the table and opens it")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-18: shape a view on screen (filter, order, group, table or board) and add a new one.
        for w in (1280, 390):
            label = f"{w} views"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            page.click("#chips-toggle"); page.wait_for_selector("#view-chips")  # hidden until opened (HORD-123)
            tabs = lambda: page.eval_on_selector_all("#views button:not(.view-tool):not(.primary)", "els => els.map(e => e.textContent)")
            check(tabs() == ["Open", "Board"], f"{label}: view tabs carry their names ({tabs()})")
            before = page.locator(".tr.row").count()
            # HORD-33: the view's filter and order show as chips that apply at once.
            chips = lambda: page.eval_on_selector_all("#view-chips .chip:not(.add)", "els => els.map(e => e.textContent)")
            check(chips()[:1] == ["Status is open"], f"{label}: the view's filter shows as a chip ({chips()})")
            page.click("#chip-add-filter")
            page.locator("#chip-pop-add-filter").get_by_role("option", name="Project").click()
            page.wait_for_selector('#chip-pop-f1 [aria-label="Project value"]')
            pop = page.locator("#chip-pop-f1").bounding_box(); chipbox = page.locator("#chip-f1").bounding_box()
            check(abs(pop["y"] - (chipbox["y"] + chipbox["height"])) < 16, f"{label}: the filter opens beside its chip")
            page.locator('#chip-pop-f1 [aria-label="Project value"]').get_by_role("checkbox", name="Hord").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[1]?.value?.[0] === 'Hord'")
            page.wait_for_function("document.getElementById('chip-pop-f1').getAnimations().length === 0")
            audit(page, f"{label} filter chip")
            page.screenshot(path=str(SHOTS / f"view-chips-{w}-light.png"))
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            check(sent["op"] == "update" and sent["view"] == "v-open" and len(sent["filter"]) == 2 and sent["filter"][1] == {"key": "project", "op": "in", "value": ["Hord"]},
                  f"{label}: a filter saves as soon as it changes ({sent.get('filter')})")
            page.keyboard.press("Escape")
            page.wait_for_function(f"document.querySelectorAll('.tr.row').length < {before}")
            check(all("Hord" in t for t in page.eval_on_selector_all(".tr.row .td:nth-child(2)", "els => els.map(e => e.textContent)")),
                  f"{label}: only Hord rows show after the filter")
            check("Project is Hord" in chips(), f"{label}: the new filter reads as a chip ({chips()})")
            # Keith, 18 Dec: a column already filtered opens its filter instead of adding a second; open says what it means;
            # a status ticks several options.
            n = len(last_view(page)["filter"])
            page.click("#chip-add-filter")
            check(page.locator('#chip-pop-add-filter [role="option"][data-used]', has_text="Status").count() == 1, f"{label}: a filtered column is marked in the list")
            page.locator("#chip-pop-add-filter").get_by_role("option", name="Status").click()
            page.wait_for_selector("#chip-pop-f0 #chip-group-note")
            note = page.inner_text("#chip-pop-f0 #chip-group-note")
            check(note == "Open means Parked, Doing or Waiting.", f"{label}: is open names the statuses it keeps ({note})")
            check(len(last_view(page)["filter"]) == n and page.locator("#view-chips .chip:not(.add)", has_text="Status").count() == 1, f"{label}: no second Status filter")
            # HORD-136 (Keith, 21 Dec): open, but leave a status out; the chip reads as one, and ticking it back undoes it.
            page.locator("#chip-group-ticks").get_by_role("checkbox", name="Waiting").click()
            page.wait_for_function("JSON.stringify(window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.slice(0, 2)) === JSON.stringify([{key: 'status', op: 'group_is_not', value: 'complete'}, {key: 'status', op: 'not_in', value: ['Waiting']}])")
            check(page.locator("#view-chips .chip:not(.add)", has_text="Status is open, except Waiting").count() == 1
                  and page.locator("#view-chips .chip:not(.add)", has_text="Status").count() == 1, f"{label}: open except Waiting is one chip ({chips()})")
            page.locator("#chip-group-ticks").get_by_role("checkbox", name="Waiting").click()
            page.wait_for_function(f"window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.length === {n}")
            check(True, f"{label}: ticking it back keeps open as it was")
            page.select_option('#chip-pop-f0 select[aria-label="Test"]', "in")
            ticks = page.locator('#chip-pop-f0 [aria-label="Status value"]')
            ticks.get_by_role("checkbox", name="Waiting").click()
            ticks.get_by_role("checkbox", name="Parked").click()
            page.wait_for_function("JSON.stringify(window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[0]) === JSON.stringify({key: 'status', op: 'in', value: ['Parked', 'Waiting']})")
            check(ticks.get_by_role("checkbox", name="Parked").get_attribute("aria-checked") == "true", f"{label}: a ticked status shows its tick")
            audit(page, f"{label} status ticks")
            page.screenshot(path=str(SHOTS / f"status-ticks-{w}-light.png"))
            page.keyboard.press("Escape")
            check("Status is Parked or Waiting" in chips(), f"{label}: ticked statuses read as one chip ({chips()})")
            page.click("#chip-f0")
            page.select_option('#chip-pop-f0 select[aria-label="Test"]', "group_is_not")
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.filter?.[0]?.op === 'group_is_not'")
            page.keyboard.press("Escape")
            # An order, added and removed from its chip.
            page.click("#chip-add-sort")
            page.locator("#chip-pop-add-sort").get_by_role("option", name="Project").click()
            page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.sort?.some((x) => x.key === 'project')")
            page.wait_for_selector('#view-chips .chip[aria-label^="Order: Project"]')
            page.click('#view-chips .chip[aria-label^="Order: Project"]')
            page.locator('[id^="chip-pop-s"] #chip-remove').click()
            page.wait_for_function("!window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()?.sort?.some((x) => x.key === 'project')")
            check(page.locator('#view-chips .chip[aria-label^="Order: Project"]').count() == 0, f"{label}: an order goes from its chip")
            # The sheet keeps the name, table or board, and grouping.
            page.click("#view-edit")
            page.wait_for_selector("#view-sheet #view-name")
            check(page.input_value("#view-name") == "Open" and page.locator("#view-filter").count() == 0, f"{label}: the sheet names and shapes the view; filters live in chips")
            # HORD-43: a table groups by any column; a date gathers rows into days around today.
            opts = page.eval_on_selector_all("#view-group option", "els => els.map(e => e.value)")
            check("due" in opts and "pomodoros" in opts and "title" not in opts, f"{label}: a table can group by any column but the title ({opts})")
            page.select_option("#view-group", "due")
            page.click("#view-save")
            page.wait_for_selector("#view-sheet", state="detached")
            page.wait_for_function("[...document.querySelectorAll('main .grp .gh h2')].some((e) => ['Earlier', 'Last 7 days', 'Today', 'Next 7 days', 'Later'].includes(e.textContent))")
            heads = page.eval_on_selector_all("main .grp .gh h2", "els => els.map(e => e.textContent)")
            order = ["Earlier", "Last 7 days", "Yesterday", "Today", "Tomorrow", "Next 7 days", "Later"]
            dated = [h for h in heads if h in order]
            check(dated and dated == sorted(dated, key=order.index) and all(h in order or h == "No due" for h in heads) and heads.index("No due") == len(heads) - 1 if "No due" in heads else dated, f"{label}: grouped by Due, in time order, undated last ({heads})")
            page.click("#view-edit")
            page.wait_for_selector("#view-sheet #view-name")
            page.click('#view-sheet .type-opt:has-text("Board")')
            opts = page.eval_on_selector_all("#view-group option", "els => els.map(e => e.value)")
            check(set(opts) <= {"project", "status"}, f"{label}: a board groups only by a column with options ({opts})")
            page.click('#view-sheet .type-opt:has-text("Table")')
            page.select_option("#view-group", "status")
            page.click("#view-save")
            page.wait_for_selector("#view-sheet", state="detached")
            page.wait_for_function("[...document.querySelectorAll('main .grp .gh h2')].some((e) => e.textContent === 'Doing')")
            # HORD-92: taking the grouping away keeps; the table reads as one list. HORD-101: the title column can be kept in place.
            page.click("#view-edit")
            page.wait_for_selector("#view-sheet #view-name")
            check(page.input_value("#view-group") == "status" and not page.is_checked("#view-freeze"), f"{label}: the sheet shows the grouping in use, and the title column not kept in place")
            page.select_option("#view-group", "")
            page.check("#view-freeze")
            page.click("#view-save")
            page.wait_for_selector("#view-sheet", state="detached")
            sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
            page.wait_for_function("document.querySelectorAll('main .gh').length === 0")
            check(sent.get("group_by") is None and sent.get("freeze_title") is True and page.locator("main .grid[data-freeze]").count() == 1,
                  f"{label}: No grouping saves and shows one list without headings; the title column keeps its place ({sent.get('group_by')}, {sent.get('freeze_title')})")
            page.click("#view-edit")
            page.wait_for_selector("#view-sheet #view-name")
            check(page.input_value("#view-group") == "", f"{label}: the sheet says No grouping once it's gone")
            page.select_option("#view-group", "status")
            page.uncheck("#view-freeze")
            page.click("#view-save")
            page.wait_for_selector("#view-sheet", state="detached")
            page.wait_for_function("[...document.querySelectorAll('main .grp .gh h2')].some((e) => e.textContent === 'Doing')")
            # A new view: a board grouped by Project.
            page.click("#view-add")
            page.wait_for_selector("#view-sheet #view-name")
            page.fill("#view-name", "By project")
            page.click('#view-sheet .type-opt:has-text("Board")')
            page.select_option("#view-group", "project")
            page.click("#view-save")
            page.wait_for_selector("#view-sheet", state="detached")
            page.wait_for_function("[...document.querySelectorAll('#views button')].some((e) => e.textContent === 'By project' && e.getAttribute('aria-current') === 'true')")
            check(tabs() == ["Open", "Board", "By project"], f"{label}: the new view joins the tabs and opens ({tabs()})")
            page.wait_for_selector(".board .col")
            heads = page.eval_on_selector_all(".board > .col .gh h2", "els => els.map(e => e.textContent)")
            check(any("Hord" in h for h in heads), f"{label}: the board groups by Project ({heads[:4]})")
            check(chips() == [], f"{label}: a new view starts with every row (no filter chips)")
            audit(page, f"{label} new board view")
            if w == 1280: page.screenshot(path=str(SHOTS / f"view-new-{w}-light.png"), full_page=True)
            check(page.evaluate("localStorage.getItem('hord.view.parked-actions')") == "v-3", f"{label}: the new view is remembered")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        # HORD-29: on a computer a header opens a small menu under it, not a sheet over the table.
        label = "1280 column menu"
        ctx = browser.new_context(viewport={"width": 1280, "height": 860}, color_scheme="light")
        ctx.add_init_script(fake_js())
        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto(base + "/c/parked-actions")
        page.wait_for_selector("main .tr.row")
        heads = lambda: page.eval_on_selector_all(".th .colh button .lbl", "els => els.map(e => e.textContent)")
        # HORD-34: Ctrl+K opens the command menu; typing narrows it and Enter goes there. ? lists the keys; / searches.
        page.keyboard.press("Control+k")
        page.wait_for_selector("#palette .cmd-input")
        groups = page.eval_on_selector_all("#palette [cmdk-group-heading]", "els => els.map(e => e.textContent)")
        check({"Make", "Tables", "Areas"} <= set(groups), f"{label}: the command menu offers make, tables and areas ({groups})")
        audit(page, f"{label} command menu")
        page.wait_for_function("document.getAnimations().length === 0")
        page.screenshot(path=str(SHOTS / "palette-1280-light.png"))
        page.keyboard.type("work")
        page.keyboard.press("Enter")
        page.wait_for_function("location.pathname === '/a/work'")
        check(page.locator("#palette").count() == 0, f"{label}: Enter on an area goes there and closes the menu")
        page.keyboard.press("Control+k")
        page.wait_for_selector("#palette .cmd-input")
        page.keyboard.type("lantern bracket")
        page.wait_for_selector('#palette [cmdk-item]:has-text("Search everything")')
        page.keyboard.press("Enter")
        page.wait_for_function("location.search.includes('q=lantern')")
        check(True, f"{label}: words with no match become a search")
        # HORD-118: lines say what they are, the keys are named at the foot, and New asks its questions in place.
        page.keyboard.press("Control+k")
        page.wait_for_selector("#palette .cmd-input")
        check(page.locator("#palette .pal-keys").is_visible() and page.locator('#palette [cmdk-item]:has-text("Parked actions") .where:text("Table")').count() == 1,
              f"{label}: each line says what it is, and the keys are named at the foot")
        page.keyboard.type("new page or")
        page.keyboard.press("Enter")
        page.wait_for_selector("#palette-back")
        page.keyboard.type("table")
        page.keyboard.press("Enter")
        page.wait_for_selector('#palette [cmdk-group-heading]:text("New table in")')
        page.keyboard.press("Backspace")
        page.wait_for_selector('#palette [cmdk-group-heading]:text("New")')
        check(True, f"{label}: Backspace in an empty box steps back")
        page.keyboard.type("page"); page.keyboard.press("Enter")
        page.keyboard.type("Lur")
        page.keyboard.press("Enter")
        page.wait_for_function("location.pathname === '/new-page' || location.pathname.startsWith('/r/')")
        check("area=lurun" in page.url or page.locator("#area-switch:has-text('Lurûn')").count() == 1, f"{label}: New → Page → an area starts a page there ({page.url})")
        page.goto(base + "/c/parked-actions")
        page.wait_for_selector("main .tr.row")
        page.keyboard.press("?")
        page.wait_for_selector("#shortcuts .keys")
        check(page.locator("#shortcuts dt").count() >= 9, f"{label}: ? lists the keys and how to write a page")
        page.keyboard.press("Escape")
        page.wait_for_selector("#shortcuts", state="detached")
        page.keyboard.press("/")
        check(page.evaluate("document.activeElement?.id") == "head-q", f"{label}: / puts the cursor in search")
        page.keyboard.press("Escape")
        page.evaluate("document.activeElement.blur()")
        # HORD-34: the table is one Tab stop; arrows move between cells; Enter opens what has focus.
        stops = page.evaluate("[...document.querySelectorAll('.grid .tr.row a.tl, .grid .tr.row .td.ec > button')].filter((e) => e.tabIndex === 0).length")
        check(stops == 1, f"{label}: the table is one Tab stop ({stops})")
        page.locator(".grid .tr.row a.tl").first.focus()
        page.keyboard.press("ArrowRight")
        first = page.evaluate("document.activeElement.closest('.td')?.className")
        page.keyboard.press("ArrowDown")
        second = page.evaluate("[document.activeElement.closest('.td')?.className, document.activeElement.closest('.tr') === document.querySelectorAll('.grid .tr.row')[1]]")
        page.keyboard.press("Home")
        home = page.evaluate("document.activeElement.matches('a.tl')")
        check(first and "ec" in first and second[0] == first and second[1] and home, f"{label}: arrows move between cells and rows; Home goes to the title ({first}, {second}, {home})")
        stops = page.evaluate("[...document.querySelectorAll('.grid .tr.row a.tl, .grid .tr.row .td.ec > button')].filter((e) => e.tabIndex === 0).length")
        check(stops == 1, f"{label}: still one Tab stop after moving ({stops})")
        page.keyboard.press("ArrowRight")
        page.keyboard.press("Enter")
        page.wait_for_selector("#cell-pick")
        check(True, f"{label}: Enter opens the cell's editor")
        page.keyboard.press("Escape")
        page.wait_for_selector("#cell-pick", state="detached")
        # HORD-44: one glyph size across the bar and the view tools; icon buttons name themselves on hover.
        sizes = page.eval_on_selector_all("#pin-btn svg, #bar-more svg, #props-btn svg, #view-add svg, #view-edit svg", "els => [...new Set(els.map(e => Math.round(e.getBoundingClientRect().width)))]")
        check(len(sizes) == 1, f"{label}: header and view tools share one icon size ({sizes})")
        page.hover("#bar-more")
        page.wait_for_selector(".tip", timeout=3000)
        check("More" in page.locator(".tip").first.inner_text(), f"{label}: an icon button shows a tooltip on hover")
        page.mouse.move(5, 500)
        # HORD-41: title, tabs and table share one left edge, and a table runs wider than 1180px on a wide screen.
        if page.get_attribute("#chips-toggle", "aria-pressed") != "true": page.click("#chips-toggle"); page.wait_for_selector("#view-chips")
        edges = page.evaluate("(() => ['.title-h', '#views', '#view-chips', '.th'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().left)))()")
        check(len(set(edges)) == 1, f"{label}: title, views, chips and table share a left edge ({edges})")
        page.click('.th button[aria-label="Due, column options"]')
        page.wait_for_selector("#col-menu #col-menu-name")
        box = page.evaluate("""(() => { const h = document.querySelector('.th button[aria-label="Due, column options"]').getBoundingClientRect(), m = document.querySelector('#col-menu').getBoundingClientRect();
          return { dx: Math.round(m.left - h.left), dy: Math.round(m.top - h.bottom), w: Math.round(m.width) }; })()""")
        check(abs(box["dx"]) <= 16 and 0 <= box["dy"] <= 12 and box["w"] < 400 and page.locator(".scrim").count() == 0, f"{label}: the menu opens under its header ({box})")
        check(page.locator(".th .colh button .ty").count() >= 5, f"{label}: each header shows its type icon")
        audit(page, label)
        page.screenshot(path=str(SHOTS / "column-menu-1280-light.png"))
        page.fill("#col-menu-name", "Due by")
        page.press("#col-menu-name", "Enter")
        page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Due by')")
        check("Due by" in heads(), f"{label}: a column renames from the menu")
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-move-right")
        page.wait_for_function("document.querySelectorAll('.th .colh .lbl')[2].textContent === 'Project'")
        check(heads()[1:3] == ["Status", "Project"], f"{label}: Move right swaps Project with Status ({heads()[1:3]})")
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-sort-desc")
        page.wait_for_function("window.__HORD_CALLS__.some((c) => c.action === 'view' && c.sort)")
        sent = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'view').pop()")
        check(sent["sort"] == [{"key": "project", "dir": "desc"}] and sent["view"] == "v-open", f"{label}: sort from the menu saves to the view ({sent.get('sort')})")
        page.wait_for_selector('.th .colh[aria-sort="descending"]')
        check(True, f"{label}: the sorted header says so")
        # A type change that would clear values hands over to the sheet, which asks first.
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-menu-type")
        page.get_by_role("menuitemradio", name="Number").click()
        page.wait_for_selector("#column #col-check")
        check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'retype' && c.confirm).length") == 0, f"{label}: nothing is cleared before the yes")
        page.keyboard.press("Escape")
        # HORD-36: Escape puts a half-typed name back where it can be seen; a second Escape closes the menu.
        n_rename = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'rename').length")
        page.click('.th button[aria-label="Project, column options"]')
        page.fill("#col-menu-name", "Projx")
        page.keyboard.press("Escape")
        check(page.input_value("#col-menu-name") == "Project" and page.locator("#col-menu").count() == 1, f"{label}: Escape reverts a column rename in view")
        page.keyboard.press("Escape")
        page.wait_for_selector("#col-menu", state="detached")
        check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'rename').length") == n_rename, f"{label}: an escaped rename isn't kept")
        # An error stays, in plain words, with Retry; the change then offers Undo.
        heads = lambda: page.eval_on_selector_all(".th .colh .lbl", "els => els.map((e) => e.textContent)")
        before = heads()
        page.evaluate("window.__HORD_FAIL__ = 'column'")
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-move-right")
        page.wait_for_selector("#toast[role=alert] #toast-retry")
        page.wait_for_timeout(3200)
        msg = page.locator("#toast .msg").inner_text()
        check(page.locator("#toast[role=alert]").is_visible() and "Failed to fetch" not in msg, f"{label}: an error stays, in plain words ({msg})")
        audit(page, f"{label} error toast")
        page.click("#toast-retry")
        page.wait_for_function(f"[...document.querySelectorAll('.th .colh .lbl')].map((e) => e.textContent).join() !== {json.dumps(','.join(before))}")
        page.click("#toast-undo")
        page.wait_for_function(f"[...document.querySelectorAll('.th .colh .lbl')].map((e) => e.textContent).join() === {json.dumps(','.join(before))}")
        check(heads() == before, f"{label}: Retry moves the column and Undo puts it back ({heads()})")
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-menu-hide")
        page.wait_for_function("![...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Project')")
        check(True, f"{label}: Hide in this view works from the menu")
        page.click("#toast-undo")
        page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Project')")
        check(heads() == before, f"{label}: Undo shows a hidden column again, in its place ({heads()})")
        page.click('.th button[aria-label="Project, column options"]')
        page.click("#col-menu-hide")
        page.wait_for_function("![...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Project')")
        # HORD-32: Properties lists every column; the eye shows a hidden one again; dragging reorders (HORD-28).
        page.click("#props-btn")
        page.wait_for_selector("#props .props-list")
        hidden = page.eval_on_selector_all("#props li.off .lbl", "els => els.map(e => e.textContent)")
        check("Project" in hidden, f"{label}: Properties lists the hidden column ({hidden})")
        audit(page, f"{label} properties")
        page.screenshot(path=str(SHOTS / "properties-1280-light.png"))
        page.click('#props button[aria-label="Show Project"]')
        page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Project')")
        check(True, f"{label}: the eye shows a hidden column again")
        page.wait_for_selector('#props li[draggable="true"]:has-text("Project")')
        before = heads()
        n_order = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'order').length")
        page.locator('#props li[draggable="true"]', has_text="Last touched").drag_to(page.locator('#props li[draggable="true"]', has_text="Status"))
        page.wait_for_function(f"window.__HORD_CALLS__.filter((c) => c.op === 'order').length === {n_order + 1}")
        page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].map((e) => e.textContent).indexOf('Last touched') < [...document.querySelectorAll('.th .colh .lbl')].map((e) => e.textContent).indexOf('Status')")
        check(True, f"{label}: dragging in Properties reorders the columns ({before} to {heads()})")
        page.keyboard.press("Escape")
        page.locator('.th .colh[draggable="true"]', has_text="Due by").drag_to(page.locator('.th .colh[draggable="true"]', has_text="Last touched"))
        page.wait_for_function(f"window.__HORD_CALLS__.filter((c) => c.op === 'order').length === {n_order + 2}")
        page.wait_for_function("(() => { const h = [...document.querySelectorAll('.th .colh .lbl')].map((e) => e.textContent); return h.indexOf('Due by') < h.indexOf('Last touched'); })()")
        check(True, f"{label}: dragging a header onto another puts it there ({heads()})")
        # HORD-40: drag a header's right edge to widen it; the width is kept for the view; a double click resets it.
        n_order = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'order').length")
        head = page.locator(".th .colh", has_text="Status")
        w0 = head.bounding_box()["width"]
        grip = head.locator(".col-resize").bounding_box()
        gx, gy = grip["x"] + grip["width"] - 2, grip["y"] + grip["height"] / 2
        page.mouse.move(gx, gy)
        page.mouse.down()
        page.mouse.move(gx + 60, gy, steps=6)
        page.mouse.up()
        page.wait_for_function("window.__HORD_CALLS__.some((c) => c.op === 'width' && c.width)")
        call = page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'width').pop()")
        w1 = head.bounding_box()["width"]
        check(abs(w1 - (w0 + 60)) < 4 and abs(call["width"] - w1) < 2, f"{label}: dragging a header's edge widens it and keeps the width ({round(w0)} to {round(w1)}, kept {call['width']})")
        check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'order').length") == n_order and page.locator("#col-menu").count() == 0,
              f"{label}: resizing neither moves the column nor opens its menu")
        rows_w = page.eval_on_selector_all(".tr.row", "rs => [...new Set(rs.map((r) => Math.round([...r.children][[...r.parentElement.closest('.grid').querySelector('.th').children].findIndex((c) => c.textContent.includes('Status'))].getBoundingClientRect().width)))]")
        check(rows_w == [round(w1)], f"{label}: the cells below follow the header's width ({rows_w})")
        page.screenshot(path=str(SHOTS / "resize-1280-light.png"))
        page.click('.th button[aria-label="Status, column options"]')
        check(page.locator("#col-menu-width").count() == 1, f"{label}: a resized column offers Reset width in its menu")
        page.keyboard.press("Escape")
        page.wait_for_selector("#col-menu", state="detached")
        head.locator(".col-resize").dblclick()
        page.wait_for_function("window.__HORD_CALLS__.filter((c) => c.op === 'width').pop().width === null")
        page.wait_for_function(f"Math.abs(document.evaluate('//div[contains(@class,\"th\")]//span[contains(@class,\"colh\")][.//span[text()=\"Status\"]]', document, null, 9, null).singleNodeValue.getBoundingClientRect().width - {w0}) < 2")
        check(True, f"{label}: a double click puts the usual width back")
        check(not errors, f"{label}: no script errors {errors[:2]}")
        ctx.close()
        # HORD-4: shape the table's columns from its header on a phone (a computer uses the menu above).
        for w in (390,):
            label = f"{w} columns"
            ctx = browser.new_context(viewport={"width": w, "height": 860 if w > 500 else 800}, color_scheme="light",
                                      device_scale_factor=2 if w < 500 else 1, has_touch=w < 500)
            ctx.add_init_script(fake_js())
            page = ctx.new_page()
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(base + "/c/parked-actions")
            page.wait_for_selector("main .tr.row")
            heads = lambda: page.eval_on_selector_all(".th .colh button .lbl", "els => els.map(e => e.textContent)")
            check(heads() == ["Action", "Project", "Status", "Due", "Last touched"], f"{label}: the header names are buttons ({heads()})")
            page.click('.th button[aria-label="Due, column options"]')
            page.wait_for_selector("#column #col-name-input")
            audit(page, f"{label} column sheet")
            if w == 1280: page.screenshot(path=str(SHOTS / f"column-{w}-light.png"))
            page.fill("#col-name-input", "Due by")
            page.press("#col-name-input", "Enter")
            page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Due by')")
            check("Due by" in heads(), f"{label}: a column renames")
            # HORD-140: a column left unnamed takes its type's name.
            page.click("#col-plus")
            page.wait_for_selector("#column #col-new-name")
            page.click('#column .type-opt:has-text("Select")')
            page.click("#col-add")
            page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Select')")
            check("Select" in heads(), f"{label}: an unnamed select is called Select")
            # HORD-146: a name that's taken is numbered by the server, and the toast says so. The sheet stayed open (HORD-142).
            page.wait_for_function("document.activeElement?.id === 'col-new-name' && !document.activeElement.value")
            page.fill("#col-new-name", "select")
            page.click("#col-add")
            page.wait_for_selector("#toast:has-text('There was already a column called select, so this one is select 2.')")
            check("select 2" in heads(), f"{label}: a taken name is numbered and Hord says so (HORD-146)")
            page.click("#col-done")
            page.wait_for_selector("#column", state="hidden")
            # Insert right of Project: a new select column lands beside it.
            page.click('.th button[aria-label="Project, column options"]')
            page.click("#col-right")
            page.fill("#col-new-name", "Size")
            page.click('#column .type-opt:has-text("Select")')
            check(page.locator("#col-add").is_enabled(), f"{label}: a select can be added before it has options (HORD-138)")
            page.fill("#col-options", "Small\nLarge")
            audit(page, f"{label} new column")
            if w == 1280: page.screenshot(path=str(SHOTS / f"column-new-{w}-light.png"))
            page.click("#col-add")
            page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Size')")
            page.click("#col-done")
            page.wait_for_selector("#column", state="hidden")
            check(heads()[:3] == ["Action", "Project", "Size"], f"{label}: insert right puts the column beside Project ({heads()[:3]})")
            added = page.evaluate("window.__HORD_CALLS__.filter((c) => c.action === 'column' && c.op === 'add').pop()")
            check(added.get("options") == ["Small", "Large"] and added.get("type") == "select", f"{label}: a select column sends its options")
            # Hide in this view, then show it again from +.
            page.click('.th button[aria-label="Size, column options"]')
            page.click("#col-hide")
            page.wait_for_function("![...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Size')")
            check("Size" not in heads(), f"{label}: a column hides in this view")
            page.click("#col-plus")
            page.click('#column .col-hidden summary')  # HORD-142: hidden columns fold under one line
            page.wait_for_selector('#column [aria-label="Hidden in this view"] button:has-text("Size")')
            check(True, f"{label}: + lists the hidden columns")
            page.click('#column [aria-label="Hidden in this view"] button:has-text("Size")')
            page.wait_for_function("[...document.querySelectorAll('.th .colh .lbl')].some((e) => e.textContent === 'Size')")
            check(heads()[:3] == ["Action", "Project", "Size"], f"{label}: a hidden column shows again in its place")
            # Retype Project (names) to a number: nothing fits, so Hord says so and waits for a yes.
            page.click('.th button[aria-label="Project, column options"]')
            page.click('#column .type-opt:has-text("Number")')
            page.wait_for_selector("#col-check")
            txt = page.inner_text("#col-check")
            check("won't fit" in txt and "cleared" in txt, f"{label}: a type change warns before clearing ({txt!r})")
            check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'retype' && c.confirm).length") == 0, f"{label}: nothing changes before the yes")
            if w == 1280: page.screenshot(path=str(SHOTS / f"column-retype-{w}-light.png"))
            page.click("#col-retype")
            page.wait_for_selector("#column", state="detached")
            check(page.evaluate("window.__HORD_CALLS__.filter((c) => c.op === 'retype' && c.confirm).length") == 1, f"{label}: the yes changes the type")
            # Worked-out columns can't change type.
            page.click('.th button[aria-label="Last touched, column options"]')
            page.wait_for_selector("#col-auto")
            check(page.locator("#column .type-opt").count() == 0, f"{label}: a worked-out column keeps its type")
            check(not errors, f"{label}: no script errors {errors[:2]}")
            ctx.close()
        browser.close()
    print(f"\n{'All checks pass.' if not FAILS else str(len(FAILS)) + ' failed.'}  Screens: {SHOTS}")
    return 1 if FAILS else 0

if __name__ == "__main__":
    sys.exit(run())
