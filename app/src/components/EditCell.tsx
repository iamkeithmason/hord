// A table cell that edits in place (HORD-17): a tap or Enter opens its editor, Enter or leaving keeps the change,
// Escape puts it back, Tab keeps it and moves on. Worked-out cells stay read-only. A select, a status or a date opens a
// picker beside the cell (HORD-35): an option list to type into, or a day field with a month grid.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { Collection, PropDef } from "@/lib/types";
import { DayPicker, OptionList } from "./Pickers";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";

export const EDITABLE = ["text", "number", "select", "status", "date", "url"];

export function EditCell({ p, col, value, label, className = "", onSave, onCreate, children }: {
  p: PropDef; col: Collection; value: unknown; label: string; className?: string; onSave: (v: unknown) => Promise<void>;
  onCreate?: (name: string) => Promise<void>; children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLInputElement | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!editing) return;
    done.current = false;
    if (PICKED.includes(p.type)) return; // the picker takes focus itself
    const f = field.current;
    f?.focus();
    f?.select();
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
        <button ref={btn} type="button" data-cell={label} onClick={() => setEditing(true)}>{children}<span className="sr-only">{raw ? "" : "Empty"}, {label}. Change</span></button>
      </span>
    );
  }

  if (PICKED.includes(p.type)) {
    const pick = async (v: string | null) => {
      if (done.current) return;
      done.current = true;
      setEditing(false);
      requestAnimationFrame(() => btn.current?.focus());
      if ((v ?? "") !== raw) await onSave(v);
    };
    return (
      <Popover open onOpenChange={(o) => { if (!o) cancel(); }}>
        <PopoverAnchor asChild>
          <span className={`td ec editing ${className}`} role="cell">
            <button ref={btn} type="button" data-cell={label} aria-expanded="true">{children}<span className="sr-only">{raw ? "" : "Empty"}, {label}</span></button>
          </span>
        </PopoverAnchor>
        <PopoverContent className={p.type === "date" ? "day-pop" : "opt-pop"} id="cell-pick" aria-label={label}
          onCloseAutoFocus={(e) => e.preventDefault()}>
          {p.type === "date"
            ? <DayPicker value={raw} label={label} onPick={pick} onCancel={cancel} />
            : <OptionList p={p} col={col} value={raw} onPick={pick} onCreate={onCreate && (async (name) => {
                done.current = true; setEditing(false); requestAnimationFrame(() => btn.current?.focus()); await onCreate(name);
              })} />}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <span className={`td ec editing ${className}`} role="cell">
      <input ref={field as RefObject<HTMLInputElement>} aria-label={label} defaultValue={raw} onKeyDown={keys} onBlur={() => keep(false)}
        type={p.type === "url" ? "url" : "text"}
        inputMode={p.type === "number" ? "decimal" : p.type === "url" ? "url" : undefined} />
    </span>
  );
}

const PICKED = ["select", "status", "date"];
