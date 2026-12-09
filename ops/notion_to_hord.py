"""Turn a Notion view-mode export of Parked actions into Hord import records.

Run:  python3 ops/notion_to_hord.py <page1.json> [<page2.json> ...] > ops/parked-actions.json
Each input is a saved notion-query-data-sources result (view mode). The output is gitignored: it holds Keith's rows.

Cleans Notion's markdown: <br /> becomes a line break, escaped characters lose their backslash, and file
names Notion auto-linked to themselves ([x.md](http://x.md)) become plain text. Real links are kept.
"""
import json, re, sys

def load(path):
    raw = json.load(open(path))
    text = raw[0]["text"] if isinstance(raw, list) else json.dumps(raw)
    return json.loads(text)["results"]

SELF_LINK = re.compile(r"\[([^\]]+)\]\((?:https?://|mailto:)([^)]+)\)")

def clean(s):
    if not s:
        return ""
    s = s.replace("<br />", "\n").replace("<br/>", "\n").replace("<br>", "\n")
    s = re.sub(r"\\([\\_*$#\[\]()`~>|-])", r"\1", s)
    s = SELF_LINK.sub(lambda m: m.group(1) if m.group(1) == m.group(2).rstrip("/") else m.group(0), s)
    return s.strip()

def page_id(url):
    m = re.search(r"([0-9a-f]{32})", url)
    return m.group(1) if m else url

out = []
for path in sys.argv[1:]:
    for r in load(path):
        props = {}
        if r.get("Project"): props["Project"] = r["Project"]
        if r.get("Status"): props["Status"] = r["Status"]
        for k in ("Waiting on", "Resume note", "Kick-off prompt"):
            v = clean(r.get(k))
            if v: props[k] = v
        if r.get("Chat link"): props["Chat link"] = r["Chat link"]
        if r.get("date:Due:start"): props["Due"] = r["date:Due:start"][:10]
        if r.get("Pomodoros") is not None and r.get("Pomodoros") != "": props["Pomodoros"] = r["Pomodoros"]
        props["Notion link"] = f"https://app.notion.com/p/{page_id(r['url'])}"
        out.append({
            "source_ref": page_id(r["url"]),
            "title": clean(r.get("Action")) or "(untitled)",
            "properties": props,
            "created_at": r["Parked on"],
            "updated_at": r["Last touched"],
        })

ids = [x["source_ref"] for x in out]
assert len(ids) == len(set(ids)), "duplicate rows across pages"
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
