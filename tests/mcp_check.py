"""MCP round trip against the live hord-mcp server, on the scratch collection and the hidden Scratch area only
(R1 to R4, then areas and pages).

Run:  HORD_MCP_TOKEN=... python3 tests/mcp_check.py
The token is in Supabase Vault ('hord_mcp_token'). Never print it or commit it.
Creates scratch rows tagged with a run id and closes them as Done; it never touches real collections.
Exit 0 when every check passes, 1 on the first failure.
"""
import json, os, sys, urllib.request, urllib.error, uuid

URL = os.environ.get("HORD_MCP_URL", "https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/hord-mcp")
TOKEN = os.environ.get("HORD_MCP_TOKEN")
if not TOKEN:
    sys.exit("Set HORD_MCP_TOKEN (from Vault: hord_mcp_token).")

n = 0
def rpc(method, params=None):
    global n
    n += 1
    req = urllib.request.Request(URL, data=json.dumps({"jsonrpc": "2.0", "id": n, "method": method, "params": params or {}}).encode(),
                                 headers={"content-type": "application/json", "authorization": f"Bearer {TOKEN}"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())

def call(name, args):
    res = rpc("tools/call", {"name": name, "arguments": args})["result"]
    body = res["content"][0]["text"]
    return res.get("isError", False), (body if res.get("isError") else json.loads(body))

def check(label, cond, detail=""):
    print(("PASS " if cond else "FAIL ") + label + (f": {detail}" if detail and not cond else ""))
    if not cond:
        sys.exit(1)

run = uuid.uuid4().hex[:8]
tools = [t["name"] for t in rpc("tools/list")["result"]["tools"]]
check("nineteen tools, no delete", sorted(tools) == ["add_note", "create", "create_page", "create_table", "duplicate", "edit_column", "edit_view", "fetch",
    "history", "list_areas", "list_collections", "move", "query", "reply_note", "resolve_note", "restore_version", "search", "update", "update_many"], tools)

# R1: create, with a refusal that writes nothing.
err, out = call("create", {"collection": "scratch", "records": [{"title": f"bad {run}", "properties": {"Tag": "Gamma"}}]})
check("unknown select value refused with options", err and "Alpha" in out and "Beta" in out, out)
err, out = call("search", {"query": f"bad {run}", "collection": "scratch"})
check("refused create wrote nothing", not err and out["total"] == 0, out)
err, out = call("create", {"collection": "scratch", "records": [
    {"title": f"Check run {run} first", "properties": {"Status": "open", "tag": "alpha", "Note": f"Where I stopped.\nFind it: run {run}", "due": "2026-12-18", "Number": 2}},
    {"title": f"Check run {run} second", "properties": {"Status": "Doing", "Note": "nothing to find"}, "body": "First paragraph."},
]})
check("create returns ids and links", not err and len(out) == 2 and all(r["link"].endswith(r["id"]) for r in out), out)
first, second = out[0]["id"], out[1]["id"]
check("options come back canonical", out[0]["properties"].get("Status") == "Open" and out[0]["properties"].get("Tag") == "Alpha", out[0])

# R2: query open rows in pages.
err, out = call("query", {"collection": "scratch", "filter": [{"key": "Status", "op": "group_is_not", "value": "complete"}, {"key": "Title", "op": "contains", "value": run}], "limit": 1})
check("query pages with next_offset", not err and out["total"] == 2 and len(out["rows"]) == 1 and out.get("next_offset") == 1, out)
err, out2 = call("query", {"collection": "scratch", "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}, {"key": "title", "op": "contains", "value": run}], "offset": 1})
check("second page holds the other row", not err and len(out2["rows"]) == 1 and out2["rows"][0]["id"] != out["rows"][0]["id"], out2)
err, out = call("query", {"collection": "scratch", "filter": [{"key": "due", "op": "on_or_before", "value": "+400d"}, {"key": "title", "op": "contains", "value": run}]})
check("date words filter", not err and [r["id"] for r in out["rows"]] == [first], out)

# R4: words find rows, by property text.
err, out = call("search", {"query": f"\"find it: run {run}\"", "collection": "scratch"})
check("search finds the row by its note", not err and [r["id"] for r in out["rows"]] == [first], out)

# R3: update and close; append to the body; unknown id refused.
err, out = call("update", {"id": second, "body": "Second paragraph.", "body_mode": "append", "properties": {"Status": "Done"}})
check("update closes and appends", not err and out["properties"]["Status"] == "Done", out)
err, out = call("fetch", {"id": second})
check("body appended", not err and out["body"] == "First paragraph.\n\nSecond paragraph.", out)
check("edited time moved", not err and out["updated_at"] > out["created_at"], out)
err, out = call("update", {"id": first, "properties": {"due": None, "Status": "Done"}})
check("null clears a value", not err and "Due" not in out["properties"], out)
err, out = call("update", {"id": str(uuid.uuid4()), "properties": {"Status": "Done"}})
check("unknown id is not found", err and "not found" in out, out)

# Areas and pages, in the hidden Scratch area only. Pages are never deleted through MCP; they stay as test litter
# in Scratch, titled with the run id, which the app hides.
err, out = call("list_areas", {})
check("list_areas has the Scratch area", not err and any(a["slug"] == "scratch" for a in out["areas"]), out)
err, out = call("create_page", {"title": f"Page run {run}", "area": "scratch", "body": f"# Top\n\nFind it: page {run}"})
check("create_page in an area", not err and out["collection"] is None and out["area"] == "scratch" and out["parents"] == [], out)
top = out["id"]
err, out = call("create_page", {"title": f"Child run {run}", "parent": top})
check("a page inside a page takes its area", not err and out["area"] == "scratch" and [p["id"] for p in out["parents"]] == [top], out)
child = out["id"]
err, out = call("fetch", {"id": top})
check("fetch lists the pages inside", not err and [c["id"] for c in out["children"]] == [child], out)
err, out = call("update", {"id": top, "properties": {"Status": "Done"}})
check("a page refuses properties", err and "no properties" in out, out)
err, out = call("move", {"id": top, "parent": child})
check("a page can't go inside its own page", err and "inside itself" in out, out)
err, out = call("move", {"id": child, "parent": None})
check("move brings a page to the top of its area", not err and out["parents"] == [], out)
err, out = call("move", {"id": first, "area": "scratch"})
check("a row doesn't go into an area", err and "give table" in out, out)
err, out = call("search", {"query": f"\"find it: page {run}\""})
check("search finds a page by its body", not err and [r["id"] for r in out["rows"]] == [top] and out["rows"][0]["collection"] is None, out)
err, out = call("create_page", {"title": "No home"})
check("a page needs an area or a parent", err and "which area" in out, out)

# 2.2 (21 Dec 2026): the Notion gaps. Scratch rows and the Scratch area only.
err, out = call("fetch", {"id": "hord://docs/markdown"})
check("the writing guide is there", not err and "/r/<id>" in out and "/c/<slug>" in out, out)
err, out = call("query", {"collection": "scratch", "filter": [{"key": "title", "op": "contains", "value": run},
    {"any": [{"key": "Tag", "op": "is", "value": "Alpha"}, {"key": "Note", "op": "contains", "value": "nothing to find"}]}]})
check("an or-group holds either test", not err and sorted(r["id"] for r in out["rows"]) == sorted([first, second]), out)
err, out = call("fetch", {"id": "scratch"})
check("a collection gives its default body", not err and "default_body" in out and out["views"], out)
view = out["views"][0]["name"]
err, out = call("query", {"collection": "scratch", "view": view, "filter": [{"key": "title", "op": "contains", "value": run}]})
check("query runs a saved view", not err and out["view"] == view, out)
err, out = call("query", {"collection": "scratch", "view": f"no view {run}"})
check("an unknown view lists the views", err and view in out, out)

err, out = call("update", {"id": second, "edits": [{"find": "First paragraph.", "replace": "First, edited."}], "insert": {"text": "Middle.", "after": "First, edited."}})
check("edits and insert change part of a body", not err, out)
err, out = call("fetch", {"id": second})
check("only the edited part changed", not err and out["body"] == "First, edited.\n\nMiddle.\n\nSecond paragraph.", out)
err, out = call("update", {"id": second, "edits": [{"find": "Middle.", "replace": "x"}, {"find": f"absent {run}", "replace": "y"}]})
check("an edit that misses saves nothing", err and "isn't in the text" in out, out)
err, out = call("fetch", {"id": second})
check("body untouched after the miss", not err and "Middle." in out["body"], out)
err, out = call("history", {"id": second})
check("history lists earlier versions", not err and len(out["versions"]) >= 1, out)
oldest = out["versions"][-1]["id"]
err, out = call("history", {"id": second, "version": oldest})
check("history reads one version", not err and "body" in out, out)
err, out = call("restore_version", {"id": second, "version": oldest})
check("restore_version puts it back", not err and out["id"] == second, out)

err, out = call("update_many", {"updates": [{"id": first, "properties": {"Number": 3}}, {"id": first, "properties": {"Tag": f"Nope {run}"}}]})
check("update_many does what it can and says why the rest failed", not err and out["done"] == 1 and not out["results"][1]["ok"], out)
err, out = call("update", {"id": first, "properties": {"Tag": "Delta"}, "add_options": True})
check("add_options grows a select", not err and out["properties"].get("Tag") == "Delta", out)
err, out = call("update", {"id": first, "icon": "star"})
check("a row takes no icon", err and "carry an icon" in out, out)

err, out = call("duplicate", {"id": first, "title": f"Copy run {run}"})
check("duplicate copies a row's values", not err and out["id"] != first and out["properties"].get("Number") == 3, out)
call("update", {"id": out["id"], "properties": {"Status": "Done"}})
err, out = call("move", {"id": first, "table": "scratch"})
check("a row can't move to its own table", err and "already in" in out, out)

err, out = call("create_page", {"title": f"Icon run {run}", "area": "scratch", "icon": "lightbulb", "body": f"Scoped {run}"})
check("create_page sets an icon", not err and out["icon"] == "lightbulb", out)
err, out = call("search", {"query": f"scoped {run}", "area": "scratch", "edited_after": "today"})
check("search by area and date", not err and out["total"] == 1 and out["rows"][0]["title"] == f"Icon run {run}", out)
err, out = call("search", {"query": f"page {run}", "within": top})
check("search within a page tree", not err and [r["id"] for r in out["rows"]] == [top], out)

# HORD-144: review notes on a scratch page: open one on a passage, reply, resolve; fetch lists the open ones.
pid = out["rows"][0]["id"]
err, out = call("add_note", {"id": pid, "quote": "nowhere in it", "text": "Lost."})
check("a note must quote the text", err and "isn't in the text" in out, out)
err, out = call("add_note", {"id": pid, "quote": f"Scoped {run}", "text": "Is this the right word?"})
check("add_note opens a thread on a passage", not err and out["quote"] == f"Scoped {run}", out)
note = out["id"]
err, out = call("reply_note", {"note": note, "text": "A reply."})
check("reply_note answers under it", not err and out["note"] == note, out)
err, out = call("fetch", {"id": pid})
check("fetch lists open notes with replies", not err and [n["id"] for n in out.get("notes", [])] == [note] and len(out["notes"][0]["replies"]) == 1, out.get("notes"))
err, out = call("resolve_note", {"note": note})
check("resolve_note puts it away", not err and out["resolved_at"], out)
err, out = call("fetch", {"id": pid})
check("a resolved note leaves fetch", not err and not out.get("notes"), out.get("notes"))

# HORD-143: shaping a table. Always the same column, option and view on scratch, so runs don't pile them up; nothing removed.
err, out = call("create_table", {"name": f"Never made {run}", "shape": "nope"})
check("create_table refuses an unknown shape, making nothing", err and "starts as one of" in out, out)
err, out = call("edit_column", {"table": "scratch", "op": "remove", "column": "Tag"})
check("no column remove through MCP", err and "never removed" in out, out)
err, out = call("edit_view", {"table": "scratch", "op": "remove", "view": "All"})
check("no view remove through MCP", err and "never removed" in out, out)
err, out = call("edit_column", {"table": "scratch", "op": "add", "name": "MCP check", "type": "text"})
check("edit_column adds a column (or finds it from a past run)", (not err and out["column"]["name"] == "MCP check") or (err and "already a column" in out), out)
err, out = call("edit_column", {"table": "scratch", "op": "rename", "column": "MCP check", "name": "MCP check renamed"})
check("edit_column renames by name", not err and out["column"]["name"] == "MCP check renamed", out)
err, out = call("edit_column", {"table": "scratch", "op": "rename", "column": "MCP check renamed", "name": "MCP check"})
check("and back", not err and out["column"]["name"] == "MCP check", out)
err, out = call("edit_column", {"table": "scratch", "op": "describe", "column": "MCP check", "description": f"Left by mcp_check, run {run}."})
check("edit_column describes", not err, out)
err, out = call("edit_column", {"table": "scratch", "op": "retype", "column": "MCP check", "type": "number"})
check("an empty column changes type", not err and out["column"]["type"] == "number", out)
err, out = call("edit_column", {"table": "scratch", "op": "retype", "column": "MCP check", "type": "text"})
check("and back", not err and out["column"]["type"] == "text", out)
err, out = call("edit_column", {"table": "scratch", "op": "retype", "column": "Tag", "type": "number"})
check("a retype that would clear values is left to Keith", err and "wouldn't fit" in out, out)
err, out = call("edit_column", {"table": "scratch", "op": "add_options", "column": "Tag", "options": ["Echo"]})
check("add_options grows a select", not err and any(o["name"] == "Echo" for o in out["column"]["options"]), out)
err, out = call("edit_column", {"table": "scratch", "op": "rename_option", "column": "Tag", "name": "Echo", "to": "Foxtrot"})
check("rename_option", not err and any(o["name"] == "Foxtrot" for o in out["column"]["options"]), out)
call("edit_column", {"table": "scratch", "op": "rename_option", "column": "Tag", "name": "Foxtrot", "to": "Echo"})
# HORD-148: a status's options too, and the option editor's other changes. Blocked stays in scratch, since nothing is deleted here.
opts = lambda out: [(o["name"], o.get("group")) for o in out["column"]["options"]]
err, out = call("edit_column", {"table": "scratch", "op": "add_options", "column": "Status", "options": ["Blocked"], "group": "in_progress"})
check("add_options on a status takes a group", not err and any(n == "Blocked" for n, _ in opts(out)), out)
err, out = call("edit_column", {"table": "scratch", "op": "group_option", "column": "Status", "name": "Blocked", "group": "todo"})
check("group_option moves it", not err and ("Blocked", "todo") in opts(out), out)
err, out = call("edit_column", {"table": "scratch", "op": "recolour_option", "column": "Status", "name": "Blocked", "colour": "plum"})
check("recolour_option", not err and any(o["name"] == "Blocked" and o.get("tint") == "plum" for o in out["column"]["options"]), out)
err, out = call("edit_column", {"table": "scratch", "op": "start_option", "column": "Status", "name": "Open"})
check("start_option", not err and out["column"].get("start") == "Open", out)
err, out = call("fetch", {"id": "scratch"})
if not any(v["name"] == "MCP check" for v in out["views"]):
    err, out = call("edit_view", {"table": "scratch", "op": "create", "name": "MCP check", "kind": "table"})
    check("edit_view makes a view", not err and out["name"] == "MCP check", out)
err, out = call("edit_view", {"table": "scratch", "op": "update", "view": "MCP check", "sort": [{"key": "Number", "dir": "desc"}], "group_by": None})
check("edit_view changes a view by name", not err and out["config"]["sort"][0]["dir"] == "desc", out)
err, out = call("edit_view", {"table": "scratch", "op": "update", "view": "MCP check", "cover": "none", "card_show": ["Number"], "card_size": "small"})
check("edit_view says what cards show", not err and [out["config"].get(k) for k in ("cover", "card_size")] == [":none", "small"] and len(out["config"]["card_show"]) == 1, out)

print("All checks passed.")
