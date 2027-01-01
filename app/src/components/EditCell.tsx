// A table cell that edits in place (HORD-17): a tap or Enter opens its editor, Enter or leaving keeps the change,
// Escape puts it back, Tab keeps it and moves on. Worked-out cells stay read-only. A select, a status or a date opens a
// picker beside the cell (HORD-35): an option list to type into, or a day field with a month grid.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { Collection, Link, PropDef } from "@/lib/types";
import type { OnColumn } from "./OptionEditor";
import { DayPicker, OptionList } from "./Pickers";
import { links, RelationList, toggled } from "./RelationPicker";
import { Icon } from "./icons";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";

export const EDITABLE = ["text", "number", "select", "multi_select", "checkbox", "status", "date", "url", "image", "relation"];

// linked: the value holds links, which open; the button lies under them, so a press anywhere else in the cell edits it.
// after: a control beside the cell's button while it isn't being edited, such as a link's open-in-a-new-tab (HORD-73).
export function EditCell({ p, col, value, label, className = "", onSave, onCreate, onColumn, self, after, linked: hasLinks, children }: {
  p: PropDef; col: Collection; value: unknown; label: string; className?: string; onSave: (v: unknown) => Promise<void>; self?: string; after?: ReactNode; linked?: boolean;
  onCreate?: (name: string, picked?: string[]) => Promise<void>; onColumn?: OnColumn; children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [linked, setLinked] = useState<Link[]>([]);
  const escaped = useRef(false);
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

  // Focus goes back to the cell, unless another cell was opened before the frame came: that one keeps it.
  const refocusCell = () => requestAnimationFrame(() => { const at = document.activeElement; if (!at || at === document.body) btn.current?.focus(); });

  const raw = value === undefined || value === null ? "" : p.type === "relation" ? links(value).map((l) => l.title).join(", ")
    : Array.isArray(value) ? value.join(", ") : String(value);
  const tags = (Array.isArray(value) ? value : []) as string[];

  // A tickbox (HORD-47) ticks in one press, no editor.
  if (p.type === "checkbox") {
    const on = value === true;
    return (
      <span className={`td ec tick ${className}`} role="cell">
        <button ref={btn} type="button" data-cell={label} role="checkbox" aria-checked={on} onClick={() => onSave(!on)}>
          <Icon name={on ? "check-square" : "square"} solid={on} className={on ? "on" : ""} /><span className="sr-only">{label}</span></button>
      </span>
    );
  }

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
    if (refocus) refocusCell();
    if (next === undefined) return; // not a number: nothing changes
    if ((next ?? "") === raw || (p.type === "number" && next === value)) return;
    await onSave(next);
    // The kept value can move the row (a new due date re-ranks it), which drops focus: put it back on the cell.
    if (refocus && (!document.activeElement || document.activeElement === document.body)) btn.current?.focus();
  }

  function cancel() {
    done.current = true;
    setEditing(false);
    refocusCell();
  }

  function keys(e: KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
    else if (e.key === "Enter" && !(e.nativeEvent as any).isComposing) { e.preventDefault(); keep(true); }
    else if (e.key === "Tab") keep(false); // the browser moves on to the next cell
  }

  if (!editing) {
    const edit = () => { setPicked(tags); setLinked(links(value)); escaped.current = false; setEditing(true); };
    if (hasLinks) return (
      <span className={`td ec linked ${className}`} role="cell">
        <button ref={btn} type="button" data-cell={label} aria-label={`${label}. Change`} onClick={edit}><Icon name="pencil-simple" /></button>{children}
      </span>
    );
    return (
      <span className={`td ec ${className}`} role="cell">
        <button ref={btn} type="button" data-cell={label} onClick={edit}>{children}<span className="sr-only">{raw ? "" : "Empty"}, {label}. Change</span></button>{after}
      </span>
    );
  }

  // A relation (HORD-61): each row toggles; leaving the list keeps the set, Escape puts it back.
  if (p.type === "relation") {
    const was = links(value);
    const finish = async () => {
      if (done.current) return;
      done.current = true;
      setEditing(false);
      refocusCell();
      if (escaped.current) return;
      if (linked.map((l) => l.id).join() !== was.map((l) => l.id).join()) await onSave(linked.length ? linked : null);
    };
    return (
      <Popover open onOpenChange={(o) => { if (!o) finish(); }}>
        <PopoverAnchor asChild>
          <span className={`td ec editing ${className}`} role="cell">
            <button ref={btn} type="button" data-cell={label} aria-expanded="true">{children}<span className="sr-only">{raw ? "" : "Empty"}, {label}</span></button>
          </span>
        </PopoverAnchor>
        <PopoverContent className="opt-pop" id="cell-pick" aria-label={label} onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={() => { escaped.current = true; }}>
          <RelationList p={p} picked={linked} self={self} onToggle={(l) => setLinked((x) => toggled(x, l))} />
          <div className="opt-foot"><button type="button" className="word-btn" id="cell-pick-done" onClick={finish}>Done</button></div>
        </PopoverContent>
      </Popover>
    );
  }

  // Tags (HORD-48): each option toggles; leaving the list keeps the set, Escape puts it back.
  if (p.type === "multi_select") {
    const finish = async () => {
      if (done.current) return;
      done.current = true;
      setEditing(false);
      refocusCell();
      if (escaped.current) return;
      if (picked.join("\u0000") !== tags.join("\u0000")) await onSave(picked.length ? picked : null);
    };
    return (
      <Popover open onOpenChange={(o) => { if (!o) finish(); }}>
        <PopoverAnchor asChild>
          <span className={`td ec editing ${className}`} role="cell">
            <button ref={btn} type="button" data-cell={label} aria-expanded="true">{children}<span className="sr-only">{raw ? "" : "Empty"}, {label}</span></button>
          </span>
        </PopoverAnchor>
        <PopoverContent className="opt-pop" id="cell-pick" aria-label={label} onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={() => { escaped.current = true; }}>
          <OptionList p={p} col={col} value="" picked={picked}
            onColumn={onColumn && ((def, r) => { if (r) setPicked((x) => x.flatMap((n) => (n === r.from ? (r.to ? [r.to] : []) : [n]))); onColumn(def, r); })}
            onPick={(name) => name && setPicked((x) => (x.includes(name) ? x.filter((y) => y !== name) : [...x, name]))}
            onCreate={onCreate && (async (name) => {
              done.current = true; setEditing(false); refocusCell(); await onCreate(name, picked);
            })} />
          <div className="opt-foot"><button type="button" className="word-btn" id="cell-pick-done" onClick={finish}>Done</button></div>
        </PopoverContent>
      </Popover>
    );
  }

  if (PICKED.includes(p.type)) {
    const pick = async (v: string | null) => {
      if (done.current) return;
      done.current = true;
      setEditing(false);
      refocusCell();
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
            : <OptionList p={p} col={col} value={raw} onPick={pick} onColumn={onColumn} onCreate={onCreate && (async (name) => {
                done.current = true; setEditing(false); refocusCell(); await onCreate(name);
              })} />}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <span className={`td ec editing ${className}`} role="cell">
      <input ref={field as RefObject<HTMLInputElement>} aria-label={label} defaultValue={raw} onKeyDown={keys} onBlur={() => keep(false)}
        type={p.type === "url" || p.type === "image" ? "url" : "text"}
        inputMode={p.type === "number" ? "decimal" : p.type === "url" || p.type === "image" ? "url" : undefined} />
    </span>
  );
}

const PICKED = ["select", "status", "date"];
