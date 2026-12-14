// HORD-103: the row panel's left edge drags to widen it, up to 60% of the window.
// The width is kept on this device; a double-click puts it back to the default.
import { useState, type KeyboardEvent, type PointerEvent } from "react";

const KEY = "hord-panel-w";
const MIN = 360;
const MAX = 0.6; // of the window
const STEP = 32;

const clamp = (px: number) => Math.round(Math.max(MIN, Math.min(px, window.innerWidth * MAX)));
const apply = (px: number | null) => {
  const root = document.documentElement.style;
  // min() keeps a saved width inside 60% when the window later narrows.
  if (px == null) root.removeProperty("--panel"); else root.setProperty("--panel", `min(${px}px, 60vw)`);
};
const saved = () => { const n = Number(localStorage.getItem(KEY)); return n > 0 ? n : null; };

/** Applies the saved width before the panel first draws. */
export function restorePanelWidth() { try { apply(saved()); } catch { /* storage off */ } }

const current = () => (document.getElementById("sheet")?.closest(".side-col") as HTMLElement | null)?.getBoundingClientRect().width ?? 520;

export function PanelEdge() {
  const [now, setNow] = useState<number>(() => Math.round(current()));
  const set = (px: number, keep: boolean) => {
    const w = clamp(px); apply(w); setNow(w);
    if (keep) try { localStorage.setItem(KEY, String(w)); } catch { /* storage off */ }
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget; el.setPointerCapture(e.pointerId);
    document.body.classList.add("panel-dragging");
    let last = current();
    const move = (m: globalThis.PointerEvent) => { last = window.innerWidth - m.clientX; set(last, false); };
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      document.body.classList.remove("panel-dragging");
      set(last, true);
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const reset = () => { try { localStorage.removeItem(KEY); } catch { /* storage off */ } apply(null); requestAnimationFrame(() => setNow(Math.round(current()))); };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") { e.preventDefault(); set(current() + STEP, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); set(current() - STEP, true); }
    else if (e.key === "Home" || e.key === "Enter") { e.preventDefault(); reset(); }
  };
  return (
    <div className="panel-edge" id="panel-edge" role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label="Panel width: drag, or use the arrow keys; double-click to reset" title="Drag to widen · double-click to reset"
      aria-valuemin={MIN} aria-valuemax={Math.round(window.innerWidth * MAX)} aria-valuenow={now}
      onPointerDown={down} onDoubleClick={reset} onKeyDown={keys} />
  );
}
