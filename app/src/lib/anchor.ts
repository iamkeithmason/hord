// HORD-112: leaving the markdown box swaps it for formatted text, which sits at a different height, so the page used to
// land somewhere unrelated. Before the swap we note which source line held the caret and where on screen it was; after
// it we scroll so the formatted block made from that line sits at the same height. A stopgap until HORD-24 lets Keith
// write straight into the page.

// line: the caret's source line; part: how far along that line it sits (0 to 1); y: its height on screen.
export type Anchor = { line: number; part: number; y: number };

// Every rendered element remembers the source lines it came from (data-ls, data-le), so a line can find its block.
export function rehypeLines() {
  const walk = (node: any) => {
    for (const k of node.children ?? []) {
      if (k.type === "element" && k.position) {
        k.properties = { ...k.properties, dataLs: k.position.start.line, dataLe: k.position.end.line };
      }
      walk(k);
    }
  };
  return (tree: any) => walk(tree);
}

const COPY = ["boxSizing", "width", "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "textTransform",
  "wordSpacing", "textIndent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth",
  "borderBottomWidth", "borderLeftWidth", "tabSize"] as const;

// Where the caret sits: its source line, and its height on screen, measured with a hidden copy of the box.
export function caretAnchor(t: HTMLTextAreaElement | null): Anchor | null {
  if (!t || !t.isConnected) return null;
  const at = t.selectionStart ?? 0;
  const lines = t.value.slice(0, at).split("\n"), line = lines.length;
  const col = lines[line - 1].length, len = col + (t.value.slice(at).split("\n")[0] ?? "").length;
  const part = len ? col / len : 0;
  const s = getComputedStyle(t), m = document.createElement("div");
  for (const k of COPY) (m.style as any)[k] = (s as any)[k];
  Object.assign(m.style, { position: "absolute", visibility: "hidden", top: "0", left: "-9999px", whiteSpace: "pre-wrap", overflowWrap: "break-word", height: "auto" });
  m.textContent = t.value.slice(0, at);
  const mark = document.createElement("span");
  mark.textContent = "​";
  m.appendChild(mark);
  document.body.appendChild(m);
  const y = t.getBoundingClientRect().top - t.scrollTop + mark.offsetTop;
  m.remove();
  return { line, part, y };
}

function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

// Put the block made from the anchor's line back at the anchor's height.
export function restoreAnchor(root: HTMLElement | null, a: Anchor | null) {
  if (!root || !a) return;
  let best: HTMLElement | null = null, span = Infinity, before: HTMLElement | null = null;
  for (const el of root.querySelectorAll<HTMLElement>("[data-ls]")) {
    const ls = Number(el.dataset.ls), le = Number(el.dataset.le);
    if (ls <= a.line && a.line <= le && le - ls <= span) { best = el; span = le - ls; }
    if (ls <= a.line) before = el;
  }
  const el = best ?? before ?? root;
  // A block made of several source lines (a paragraph, a list) places the caret's line in proportion within it.
  const r = el.getBoundingClientRect();
  const ls = Number(el.dataset.ls ?? a.line), le = Number(el.dataset.le ?? a.line);
  const frac = best ? Math.min(1, (a.line - ls + a.part) / (le - ls + 1)) : 0;
  const delta = r.top + frac * r.height - a.y;
  if (Math.abs(delta) < 1) return;
  const box = scroller(el);
  if (box) box.scrollTop += delta; else window.scrollBy(0, delta);
}
