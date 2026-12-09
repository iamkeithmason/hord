"""Post Hord import records to hord-api's import action (invoke token only).

Run:  HORD_INVOKE_TOKEN=... python3 ops/import_notion.py ops/parked-actions.json [--dry-run]
--dry-run prints counts by status and checks the records' shape without sending anything.
Matched on source_ref (the Notion page id), so running again updates changed rows and adds no duplicates.
"""
import collections, json, os, sys, urllib.request

URL = os.environ.get("HORD_API_URL", "https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/hord-api")
path = sys.argv[1]
dry = "--dry-run" in sys.argv
records = json.load(open(path))

print(f"{len(records)} records")
print("by status:", dict(sorted(collections.Counter(r["properties"].get("Status", "(none)") for r in records).items())))
missing = [r["source_ref"] for r in records if not r.get("title") or not r.get("created_at") or not r.get("updated_at")]
if missing:
    sys.exit(f"Records missing a title or times: {missing[:5]}")
if dry:
    sys.exit(0)

token = os.environ.get("HORD_INVOKE_TOKEN") or sys.exit("Set HORD_INVOKE_TOKEN (from Vault: hord_invoke_token).")
total = collections.Counter()
problems = []
for i in range(0, len(records), 50):
    body = json.dumps({"action": "import", "collection": "parked-actions", "records": records[i:i + 50]}).encode()
    req = urllib.request.Request(URL, data=body, headers={"content-type": "application/json", "x-hord-token": token})
    with urllib.request.urlopen(req, timeout=120) as r:
        res = json.loads(r.read())
    for k in ("inserted", "updated", "unchanged"):
        total[k] += res[k]
    problems += res["problems"]
    counts = res["counts_by_status"]
print("result:", dict(total))
print("in Hord by status:", counts)
for p in problems:
    print("PROBLEM", p)
sys.exit(1 if problems else 0)
