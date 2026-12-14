// Long cells read in full (HORD-100). With a mouse, resting on a table cell whose text is cut short shows the whole
// text in a small card under the cell, wrapped. Touch keeps the cell as it is (a tap edits), a wrapped column needs no
// card, and the cell's own title stays for screen readers: it is only set aside while the card shows, so the browser's
// tooltip doesn't show the same text twice.
import { useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

type Peek = { text: string; left: number; top?: number; bottom?: number; width: number };

const cut = (el: Element) => el.scrollWidth > el.clientWidth + 1;

export function CellPeek({ root }: { root: RefObject<HTMLElement | null> }) {
  const [peek, setPeek] = useState<Peek | null>(null);

  useEffect(() => {
    const host = root.current;
    if (!host || !matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let timer = 0;
    let held: HTMLElement | null = null; // the element whose title is set aside

    const hide = () => {
      clearTimeout(timer);
      if (held) { const t = held.dataset.peekTitle; if (t !== undefined) held.setAttribute("title", t); delete held.dataset.peekTitle; held = null; }
      setPeek(null);
    };

    const over = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      const td = t.closest<HTMLElement>(".td");
      if (!td || !host.contains(td) || td.closest(".th, .calc-row") || td.classList.contains("wrap")) return;
      const box = td.querySelector<HTMLElement>(".cv") ?? td;
      if (held && held === box) return;
      hide();
      const long = cut(box) || [...box.children].some(cut);
      const text = (box.getAttribute("title") ?? box.textContent ?? "").trim();
      if (!long || !text) return;
      timer = window.setTimeout(() => {
        const r = td.getBoundingClientRect();
        const width = Math.min(Math.max(r.width, 320), 480, window.innerWidth - 16);
        const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
        const below = window.innerHeight - r.bottom > 200 || r.top < 200;
        held = box;
        if (box.hasAttribute("title")) { box.dataset.peekTitle = box.getAttribute("title")!; box.removeAttribute("title"); }
        setPeek(below ? { text, left, top: r.bottom + 4, width } : { text, left, bottom: window.innerHeight - r.top + 4, width });
      }, 450);
    };
    // A scroll moves the cell from under its card: the card goes. A card still waiting to show reads the cell's place
    // when it shows, so a scroll before then (the page settling) leaves it be.
    const scrolled = () => { if (held) hide(); };
    const out = (e: PointerEvent) => {
      const to = e.relatedTarget as Node | null;
      const td = (e.target as HTMLElement).closest(".td");
      if (td && to && td.contains(to)) return;
      hide();
    };

    host.addEventListener("pointerover", over);
    host.addEventListener("pointerout", out);
    host.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("keydown", hide);
    return () => {
      hide();
      host.removeEventListener("pointerover", over);
      host.removeEventListener("pointerout", out);
      host.removeEventListener("pointerdown", hide);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("keydown", hide);
    };
  }, [root]);

  if (!peek) return null;
  return createPortal(
    <div className="peek" role="tooltip" style={{ left: peek.left, top: peek.top, bottom: peek.bottom, width: peek.width }}>{peek.text}</div>,
    document.body,
  );
}
