"""Post Hord import records to hord-api's import action (invoke token only).

Run:  HORD_INVOKE_TOKEN=... python3 ops/import_notion.py ops/parked-actions.json [--dry-run]
--dry-run prints counts by status and checks the records' shape without sending anything.
--plan also reads Hord and lists the rows newest-wins would leave alone, then stops without writing.
Matched on source_ref (the Notion page id), so running again updates changed rows and adds no duplicates.
Newest wins (added for the cutover): a row edited in Hord after its Notion Last touched is left as Hord has it,
so changes made in the app or through Claude since the first import aren't overwritten. --force turns this off.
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


def call(body):
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-hord-token": token})
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.loads(r.read())


if "--force" not in sys.argv:
    # Hord's own Last touched for every imported row, keyed by Notion page id (from its Notion link).
    hord, offset = {}, 0
    while offset is not None:
        page = call({"action": "query", "collection": "parked-actions", "limit": 100, "offset": offset})
        for row in page["rows"]:
            link = row["properties"].get("Notion link", "")
            pid = link.rsplit("/", 1)[-1].replace("-", "") if link else ""
            if pid:
                hord[pid] = (row["properties"]["Last touched"], row["title"])
        offset = page.get("next_offset")
    kept = []
    for r in records:
        h = hord.get(r["source_ref"].replace("-", ""))
        if h and h[0] > r["updated_at"]:
            kept.append(f"{h[1]} (Hord {h[0][:16]}, Notion {r['updated_at'][:16]})")
    records = [r for r in records if not (hord.get(r["source_ref"].replace("-", "")) and hord[r["source_ref"].replace("-", "")][0] > r["updated_at"])]
    print(f"{len(kept)} rows newer in Hord, left as they are:")
    for k in kept:
        print("  KEPT", k)
    if "--plan" in sys.argv:
        sys.exit(0)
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
