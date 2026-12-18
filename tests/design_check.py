#!/usr/bin/env python3
"""Hord design guardrail: reads what the app renders and fails on a design value that is neither a token
nor in tests/design-baseline.json. Mode B of the design-guardrails skill: existing drift warns, new drift fails,
and the baseline may only shrink.

  python3 tests/design_check.py                 # check (exit 0 clean, 1 new drift, 2 could not run)
  python3 tests/design_check.py --inventory     # also write tests/design-inventory.json (gitignored)
  python3 tests/design_check.py --selftest      # prove it fails: plants three off-token values, passes only if all are caught
  python3 tests/design_check.py --baseline      # write the baseline the first time; afterwards only drop entries
  HORD_SKIP_BUILD=1 / HORD_CHROMIUM=...         # as for ui_check.py

It drives the same fake API as ui_check.py, at 1440 and 390 px, light and dark, with reduced motion forced.
Families: type (treatments), icons (size in box, and how much of the box the ink fills), spacing, colour,
radius and motion. Tokens are the custom properties on :root in app/src/index.css; colours are compared as
painted pixels, so a token written with color-mix() or light-dark() matches its rendered value.
Source rules on index.css: every :hover sits inside @media (hover: hover), no raw ms or s in a transition
or animation outside a custom property, and nothing enters from scale(0).
"""
import json, re, sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ui_check as ui
from playwright.sync_api import sync_playwright
import os

ROOT = Path(__file__).resolve().parent.parent
CSS = ROOT / "app" / "src" / "index.css"
BASELINE = ROOT / "tests" / "design-baseline.json"
INVENTORY = ROOT / "tests" / "design-inventory.json"
FAMILIES = ["type", "icon", "spacing", "colour", "radius", "motion"]

ROUTES = [
    ("home", "/", None),
    ("table", "/c/parked-actions", None),
    ("board", "/c/parked-actions", "board"),
    ("area", "/a/work", None),
    ("page", "/r/" + ui.PAGE1, None),
    ("page-edit", "/r/" + ui.PAGE1, "edit"),
    ("sheet", "/r/" + ui.rid(7), None),
    ("new-page", "/new-page?area=work", None),
    ("search", "/", "search"),
    ("drawer", "/a/work", "drawer"),  # home has no tab bar on a phone, so open the drawer from an area
]

COLLECT = r"""() => {
  const root = getComputedStyle(document.documentElement);
  const names = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } })
    .flatMap((r) => r.cssRules ? [...r.cssRules] : [r]).filter((r) => r.selectorText === ":root")
    .flatMap((r) => [...r.style]).filter((n) => n.startsWith("--"));
  const tokens = [...new Set(names)];
  const cv = document.createElement("canvas"); cv.width = cv.height = 1;
  const cx = cv.getContext("2d", { willReadFrequently: true });
  const paint = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3]]; };
  const probe = document.createElement("div"); document.body.appendChild(probe);
  const tokColour = {}, tokLen = {}, tokType = {}, tokDur = {}, tokEase = {}, tokEm = {};
  for (const t of tokens) {
    probe.style.cssText = `color: var(${t}); width: var(${t}); position: absolute; visibility: hidden`;
    const s = getComputedStyle(probe), raw = root.getPropertyValue(t).trim();
    if (/^(#|rgb|light-dark|color|oklch|hsl)/.test(raw)) tokColour[t] = paint(s.color).slice(0, 3).join(",");
    else if (/(px|em)$/.test(raw) || /^calc\(/.test(raw)) {
      tokLen[t] = parseFloat(s.width);
      // An em token is a multiple of the element's own font size, not the probe's (18 Dec 2026).
      if (/^[\d.]+em$/.test(raw)) tokEm[t] = parseFloat(raw);
    }
    else if (t.startsWith("--dur-")) { probe.style.cssText = `transition-duration: var(${t})`; tokDur[t] = getComputedStyle(probe).transitionDuration; }
    else if (t.startsWith("--ease-")) { probe.style.cssText = `transition-timing-function: var(${t})`; tokEase[t] = getComputedStyle(probe).transitionTimingFunction; }
    else if (t.startsWith("--t-")) {
      probe.style.cssText = `font: var(${t}); position: absolute; visibility: hidden`;
      const f = getComputedStyle(probe);
      tokType[t] = { fam: f.fontFamily.split(",")[0].replace(/"/g, "").trim(), size: parseFloat(f.fontSize), lh: parseFloat(f.lineHeight), weight: f.fontWeight };
    }
  }
  probe.remove();
  const sel = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") +
    [...el.classList].slice(0, 2).map((c) => "." + c).join("");
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0"; };
  const out = [];
  const add = (family, value, el) => out.push({ family, value, sel: sel(el) });
  const colour = (c) => { if (!c || c === "transparent" || c === "rgba(0, 0, 0, 0)" || c === "none" || c.startsWith("url")) return null;
    const p = paint(c); if (p[3] === 0) return null;
    const rgb = p.slice(0, 3).join(","); const tok = Object.keys(tokColour).find((k) => tokColour[k] === rgb);
    return tok ? (p[3] < 255 ? tok + " at alpha" : tok) : `rgb(${rgb})` + (p[3] < 255 ? " alpha" : ""); };
  const len = (v, fs) => { const n = parseFloat(v); if (!n) return null; let tok = Object.keys(tokLen).find((k) => !k.startsWith("--icon") && !/^--r(-|$)/.test(k) && Math.abs(tokLen[k] - n) < 0.01);
    if (!tok && fs) tok = Object.keys(tokEm).find((k) => Math.abs(tokEm[k] * fs - Math.abs(n)) < 0.05);
    return tok || (Math.round(n * 100) / 100) + "px"; };
  for (const el of document.querySelectorAll("body *")) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el);
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (hasText) {
      const fam = s.fontFamily.split(",")[0].replace(/"/g, "").trim();
      const lh = s.lineHeight === "normal" ? "normal" : Math.round(parseFloat(s.lineHeight) * 10) / 10 + "px";
      const ls = s.letterSpacing === "normal" ? "" : " tracking " + s.letterSpacing;
      const tt = s.textTransform !== "none" ? " " + s.textTransform : "";
      // A named style: same family, size and line height as a --t- token; weight and italic may vary (Body strong, emphasis).
      const ttok = !ls && !tt && Object.keys(tokType).find((k) => tokType[k].fam === fam && tokType[k].size === parseFloat(s.fontSize)
        && Math.abs(tokType[k].lh - parseFloat(s.lineHeight)) < 0.05);
      add("type", ttok ? `${ttok}${s.fontWeight !== tokType[ttok].weight ? " " + s.fontWeight : ""}${s.fontStyle === "italic" ? " italic" : ""}`
        : `${fam} ${s.fontWeight} ${parseFloat(s.fontSize)}/${lh}${ls}${tt}${s.fontStyle === "italic" ? " italic" : ""}`, el);
      const c = colour(s.color); if (c) add("colour", "text " + c, el);
    }
    // An area's cut (HORD-26) is an engraved drawing that fills its half of the card, not an icon: only its line colour is checked.
    if (el.tagName.toLowerCase() === "svg" && el.classList.contains("cut")) {
      const c = colour(s.stroke); if (c) add("colour", "stroke " + c, el);
      continue;
    }
    if (el.tagName.toLowerCase() === "svg" && !el.closest("svg svg")) {
      const r = el.getBoundingClientRect(), box = el.parentElement.getBoundingClientRect();
      let ink = "";
      try { const vb = el.viewBox.baseVal, b = el.getBBox();
        if (vb && vb.width) ink = ` ink ${Math.round(100 * Math.max(b.width / vb.width, b.height / vb.height))}%`; } catch {}
      // HORD-66: an icon is 1em of the text it sits with, and that text is a size from the type scale.
      const fs = parseFloat(s.fontSize), sizes = Object.values(tokType).map((t) => t.size);
      const ok = Math.abs(r.width - fs) < 0.5 && Math.abs(r.height - fs) < 0.5 && sizes.some((z) => Math.abs(z - fs) < 0.01);
      add("icon", ok ? `--icon at ${fs}px` : `${Math.round(r.width)}x${Math.round(r.height)} at ${fs}px in ${Math.round(box.height)}${ink}`, el);
      for (const k of ["fill", "stroke"]) { const c = colour(s[k]); if (c && s[k] !== "currentcolor") add("colour", k + " " + c, el); }
      continue;
    }
    if (el.closest("svg")) continue;
    for (const k of ["backgroundColor", "borderTopColor", "borderBottomColor", "borderLeftColor", "outlineColor"]) {
      const w = k === "backgroundColor" ? 1 : parseFloat(s[k.replace("Color", "Width")]); if (!w) continue;
      if (k === "outlineColor" && s.outlineStyle === "none") continue;
      const c = colour(s[k]); if (c) add("colour", (k === "backgroundColor" ? "background " : "border ") + c, el);
    }
    if (s.boxShadow !== "none") add("colour", "shadow " + s.boxShadow.replace(/rgba?\([^)]*\)/g, (m) => colour(m) || "none"), el);
    for (const k of ["marginTop", "marginRight", "marginBottom", "marginLeft", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "rowGap", "columnGap"]) {
      // Auto margins come back as used pixels; the Typed OM still says auto (18 Dec 2026, from the shared checker).
      if (k.startsWith("margin")) { try { if (String(el.computedStyleMap().get(k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()))) === "auto") continue; } catch {} }
      // Older engines without the Typed OM: skip a centring pair (left and right within a pixel, over 40 px).
      if ((k === "marginLeft" || k === "marginRight") && Math.abs(parseFloat(s.marginLeft) - parseFloat(s.marginRight)) < 1 && parseFloat(s.marginLeft) > 40) continue;
      const v = len(s[k], parseFloat(s.fontSize)); if (v && !v.startsWith("-")) add("spacing", v, el);
    }
    const rad = s.borderTopLeftRadius; if (parseFloat(rad)) {
      const rtok = Object.keys(tokLen).find((k) => /^--r(-|$)/.test(k) && Math.abs(tokLen[k] - parseFloat(rad)) < 0.01);
      add("radius", parseFloat(rad) > 500 ? "full" : rtok || rad, el); }
    // A duration or easing that equals a --dur- or --ease- token is named; anything else stays raw and is drift.
    const named = (list, toks) => list.split(/,(?![^(]*\))/).map((x) => x.trim())
      .map((x) => Object.keys(toks).find((k) => toks[k] === x) || x).filter((x, i, a) => a.indexOf(x) === i).join(", ");
    if (s.transitionDuration.split(",").some((d) => parseFloat(d) > 0))
      add("motion", `transition ${named(s.transitionDuration, tokDur)} ${named(s.transitionTimingFunction, tokEase)}`, el);
    if (s.animationName !== "none") add("motion", `animation ${s.animationName} ${named(s.animationDuration, tokDur)} ${named(s.animationTimingFunction, tokEase)}`, el);
  }
  return { tokens, tokColour, tokLen, out };
}"""

MOVING = r"""() => [...document.querySelectorAll("body *")].filter((el) => {
  const s = getComputedStyle(el);
  return s.animationName !== "none" && parseFloat(s.animationDuration) > 0 && /scale|translate|rotate|transform/.test(
    [...document.styleSheets].flatMap((x) => { try { return [...x.cssRules]; } catch { return []; } })
      .filter((r) => r.name === s.animationName).map((r) => r.cssText).join(""));
}).map((el) => el.tagName.toLowerCase() + "." + [...el.classList].join("."))"""


# --selftest: plant one off-token colour, one off-scale margin and one 17 px icon; the check must fail on each.
MUTATE = """document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style");
  s.textContent = ".brand { color: #ff00aa !important; margin-top: 13px !important } #areas-btn svg, .nav svg { width: 17px !important; height: 17px !important }";
  document.head.appendChild(s); });""" if "--selftest" in sys.argv else None


def source_rules():
    """Rules the rendered check cannot see: hover guards, raw durations, scale(0)."""
    css = re.sub(r"/\*.*?\*/", "", CSS.read_text(), flags=re.S)  # a comment before a block would hide its @media
    problems = []
    depth, stack, buf, i = 0, [], "", 0
    # Walk the blocks, tracking which @media each rule sits in.
    for m in re.finditer(r"([^{};]*)\{|\}", css):
        if m.group(0) == "}":
            if stack: stack.pop()
            continue
        head = m.group(1).strip()
        stack.append(head)
        if ":hover" in head and not head.startswith("@"):
            if not any(h.startswith("@media") and "hover: hover" in h for h in stack[:-1]):
                problems.append(f"index.css: :hover outside @media (hover: hover): {head[:80]}")
    for m in re.finditer(r"(transition|animation)\s*:\s*([^;}]+)", css):
        if re.search(r"(?<![\w-])\d*\.?\d+m?s\b", m.group(2)):
            problems.append(f"index.css: raw duration in {m.group(1)}: {m.group(2).strip()[:60]}")
    if re.search(r"scale\(\s*0\s*\)", css):
        problems.append("index.css: something enters from scale(0)")
    return problems


def open_route(page, base, name, path, action):
    page.goto(base + path)
    page.wait_for_load_state("networkidle")
    page.wait_for_timeout(250)
    if action == "board":
        page.locator("#views button", has_text="Board").first.click()
    elif action == "edit":
        page.click("#reading")  # a page is written in place (HORD-24): focus it, as when writing
    elif action == "search":
        page.fill("#search", "lesson")
    elif action == "drawer":
        if page.locator("#areas-btn").is_visible(): page.click("#areas-btn")
        else: return False
    page.wait_for_timeout(300)
    return True


def collect():
    ui.build()
    base = ui.serve()
    inv = {f: defaultdict(lambda: {"count": 0, "where": set(), "examples": set()}) for f in FAMILIES}
    tokens, moving = None, []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get("HORD_CHROMIUM") or None)
        for width in (1440, 390):
            for scheme in ("light", "dark"):
                ctx = browser.new_context(viewport={"width": width, "height": 900}, color_scheme=scheme, reduced_motion="reduce")
                ctx.add_init_script(ui.fake_js())
                if MUTATE: ctx.add_init_script(MUTATE)
                page = ctx.new_page()
                for name, path, action in ROUTES:
                    if not open_route(page, base, name, path, action): continue
                    r = page.evaluate(COLLECT)
                    tokens = tokens or r
                    for e in r["out"]:
                        slot = inv[e["family"]][e["value"]]
                        slot["count"] += 1
                        slot["where"].add(f"{name}@{width}/{scheme}")
                        if len(slot["examples"]) < 4: slot["examples"].add(e["sel"])
                    moving += [f"{name}@{width}/{scheme}: {m}" for m in page.evaluate(MOVING)]
                ctx.close()
        browser.close()
    flat = {f: {v: {"count": d["count"], "where": sorted(d["where"]), "examples": sorted(d["examples"])}
                for v, d in sorted(inv[f].items(), key=lambda kv: -kv[1]["count"])} for f in FAMILIES}
    return flat, tokens, moving


def is_token(family, value):
    if family == "colour": return "rgb(" not in value
    if family == "spacing": return value.startswith("--")
    if family == "radius": return value.startswith("--r") or value in ("full", "50%")  # --r-xs, --r-sm, --r, --r-lg
    if family == "type": return value.startswith("--t-")  # a named style, weight or italic aside
    if family == "icon": return value.startswith("--icon")  # a square icon at 1em of a type-scale size (HORD-66)
    if family == "motion":  # every duration and easing named by a --dur- or --ease- token
        parts = value.split()[2 if value.startswith("animation") else 1:]
        return all(p.rstrip(",").startswith("--") for p in parts)
    return False


def main():
    try:
        inv, tokens, moving = collect()
    except Exception as e:
        print("design check could not run:", e); return 2
    off = {f: [v for v in inv[f] if not is_token(f, v)] for f in FAMILIES}
    src = source_rules() + [f"moves under reduced motion: {m}" for m in moving]
    if "--inventory" in sys.argv:
        INVENTORY.write_text(json.dumps({"tokens": {k: tokens[k] for k in ("tokColour", "tokLen")}, "families": inv,
                                         "source": src}, indent=1, ensure_ascii=False))
        print("inventory written to", INVENTORY.relative_to(ROOT))
    if "--baseline" in sys.argv:
        if BASELINE.exists():
            old = json.loads(BASELINE.read_text())
            new = {f: [v for v in old.get(f, []) if v in off[f]] for f in FAMILIES}
            new["source"] = [v for v in old.get("source", []) if v in src]
            new["exceptions"] = old.get("exceptions", {})
            dropped = sum(len(old.get(f, [])) - len(new[f]) for f in FAMILIES + ["source"])
            print(f"baseline shrunk by {dropped} entries (it never grows; add a value by hand with a reason)")
        else:
            new = {**off, "source": src, "exceptions": {}}
            print("baseline written")
        new["_note"] = "Design values today that are not tokens. This list may only shrink. See tests/design_check.py."
        BASELINE.write_text(json.dumps(new, indent=1, ensure_ascii=False) + "\n")
        return 0
    base = json.loads(BASELINE.read_text()) if BASELINE.exists() else {}
    allowed = lambda f: set(base.get(f, [])) | set(base.get("exceptions", {}).get(f, {}).keys())
    new = [(f, v) for f in FAMILIES for v in off[f] if v not in allowed(f)] + \
          [("source", v) for v in src if v not in set(base.get("source", []))]
    warn = sum(1 for f in FAMILIES for v in off[f] if v in set(base.get(f, []))) + sum(1 for v in src if v in set(base.get("source", [])))
    excused = sum(1 for f in FAMILIES for v in off[f] if v in base.get("exceptions", {}).get(f, {}))
    for f, v in new:
        d = inv.get(f, {}).get(v, {})
        print(f"  NEW  {f}: {v}  ({', '.join(d.get('where', [])[:2])} {', '.join(d.get('examples', [])[:2])})")
    if MUTATE:
        want = ["rgb(255,0,170)", "13px", "17x17"]
        caught = [w for w in want if any(w in v for _, v in new)]
        print(f"selftest: caught {len(caught)} of {len(want)} planted values {caught}")
        return 0 if len(caught) == len(want) else 1
    print(f"design check: {len(new)} new drift, {warn} baseline values still to fix, {excused} exceptions with reasons")
    return 1 if new else 0


if __name__ == "__main__":
    sys.exit(main())
