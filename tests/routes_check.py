"""Every address App.tsx answers must reach index.html on Vercel, or a reload (or Android's share sheet) gets Vercel's 404.

python3 tests/routes_check.py   (no browser, no network)"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
app = (ROOT / "app/src/App.tsx").read_text()
rewrites = [r["source"] for r in json.loads((ROOT / "app/vercel.json").read_text())["rewrites"]]
# Exact routes (p === "/x") and pattern routes (p.match(/^\/x\/.../)).
routes = set(re.findall(r'p === "(/[^"]*)"', app)) | {"/" + m for m in re.findall(r"p\.match\(/\^\\/([a-z-]+)\\/", app)}
def covered(route: str) -> bool:
    if route == "/": return True
    for src in rewrites:
        if src == route or src.split("/:")[0] == route or (src.startswith(route + "/:") ): return True
        if route.count("/") > 1 and src.split("/:")[0] == "/" + route.split("/")[1]: return True
    return False
missing = sorted(r for r in routes if not covered(r))
print("routes:", ", ".join(sorted(routes)))
if missing:
    print("FAIL: no Vercel rewrite for", ", ".join(missing)); sys.exit(1)
print("All routes reach the app.")
