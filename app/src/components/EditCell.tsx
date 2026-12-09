// A table cell that edits in place (HORD-17): a tap or Enter opens its editor, Enter or leaving keeps the change,
// Escape puts it back, Tab keeps it and moves on. A select or status keeps its pick at once. Worked-out cells stay read-only.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { PropDef } from "@/lib/types";

export const EDITABLE = ["text", "number", "select", "status", "date", "url"];

export function EditCell({ p, value, label, className = "", onSave, children }: {
  p: PropDef; value: unknown; label: string; className?: string; onSave: (v: unknown) => Promise<void>; children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement | HTMLSelectElement | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!editing) return;
    done.current = false;
    const f = field.current;
    f?.focus();
    if (f instanceof HTMLInputElement && f.type !== "date") f.select();
  }, [editing]);

  const raw = value === undefined || value === null ? "" : String(value);

  function read(): unknown {
    const s = field.current?.value ?? "";
    if (p.type === "number") { const t = s.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : undefined; }
    const t = p.type === "text" ? s : s.trim();
    return t === "" ? null : t;
  }

  async function keep(refocus: boolean) {
    if (done.current) return;
    done.current = true;
    const next = read();
    setEditing(false);
    if (refocus) requestAnimationFrame(() => btn.current?.focus());
    if (next === undefined) return; // not a number: nothing changes
    if ((next ?? "") === raw || (p.type === "number" && next === value)) return;
    await onSave(next);
    // The kept value can move the row (a new due date re-ranks it), which drops focus: put it back on the cell.
    if (refocus && (!document.activeElement || document.activeElement === document.body)) btn.current?.focus();
  }

  function cancel() {
    done.current = true;
    setEditing(false);
    requestAnimationFrame(() => btn.current?.focus());
  }

  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === "Enter" && !(e.nativeEvent as any).isComposing) { e.preventDefault(); keep(true); }
    else if (e.key === "Tab") keep(false); // the browser moves on to the next cell
  }

  if (!editing) {
    return (
      <span className={`td ec ${className}`} role="cell">
        <button ref={btn} type="button" aria-label={`${label}: ${raw || "empty"}. Change`} onClick={() => setEditing(true)}>{children}</button>
      </span>
    );
  }

  const opts = p.options ?? [];
  return (
    <span className={`td ec editing ${className}`} role="cell">
      {p.type === "select" || p.type === "status" ? (
        <select ref={field as RefObject<HTMLSelectElement>} defaultValue={raw} aria-label={label} onKeyDown={keys}
          onChange={() => keep(true)} onBlur={() => keep(false)}>
          {(p.type === "select" || !raw) && <option value="">{p.type === "select" ? "Empty" : "Pick one"}</option>}
          {opts.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
        </select>
      ) : (
        <input ref={field as RefObject<HTMLInputElement>} aria-label={label} defaultValue={raw} onKeyDown={keys} onBlur={() => keep(false)}
          type={p.type === "date" ? "date" : p.type === "url" ? "url" : "text"}
          inputMode={p.type === "number" ? "decimal" : p.type === "url" ? "url" : undefined} />
      )}
    </span>
  );
}
