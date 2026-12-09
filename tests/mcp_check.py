"""MCP round trip against the live hord-mcp server, on the scratch collection only (R1 to R4).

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
check("six tools, no delete", sorted(tools) == ["create", "fetch", "list_collections", "query", "search", "update"], tools)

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

print("All checks passed.")
