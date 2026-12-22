// The pickers a select, a status and a date open (HORD-35), shared by table cells and the record dialog.
// OptionList is shadcn's Combobox body: type to narrow, arrows and Enter to pick, each option as its pill, and
// "Create …" for a select. DayPicker takes a day in words (today, +7d, 31/12) or from a month grid, British style.
import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { dayNum, londonToday, longDate, parseDay, ymd } from "@/lib/dates";
import { pillTone, TINTS } from "@/lib/model";
import { moveBefore } from "@/lib/order";
import { optionsChanged } from "@/lib/rows";
import type { Collection, PropDef } from "@/lib/types";
import { Icon, Pill } from "./icons";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";

// An option renamed in the editor: rows and views holding it follow on the server; callers swap what they show.
export type Renamed = { from: string; to: string | null }; // to null: the option was removed (HORD-141)
export type OnColumn = (def: PropDef, renamed?: Renamed) => void;

// For tags (HORD-48), pass picked: each option then toggles on or off, and the list stays open.
// Pass onColumn to offer "Edit options" (HORD-49): rename, recolour and reorder a select's or tags column's options.
export function OptionList({ p, col, value, onPick, onCreate, picked, onColumn }: {
  p: PropDef; col: Collection; value: string; onPick: (name: string | null) => void; onCreate?: (name: string) => void; picked?: string[];
  onColumn?: OnColumn;
}) {
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);
  // HORD-125: on a touch screen the list opens for picking, without the keyboard; a tap on the field starts typing.
  const [typing, setTyping] = useState(() => !matchMedia("(pointer: coarse)").matches);
  const opts = p.options ?? [];
  const typed = q.trim();
  const exact = opts.some((o) => o.name.toLowerCase() === typed.toLowerCase());
  const creates = p.type === "select" || p.type === "multi_select";
  const canCreate = creates && !!onCreate && !!typed && !exact && opts.length < 50;
  const on = (name: string) => (picked ? picked.includes(name) : name === value);
  if (editing && onColumn) return <OptionEditor p={p} col={col} onColumn={onColumn} onBack={() => setEditing(false)} />;
  return (
    <Command className="opt-cmd" label={`${p.name} options`}>
      <CommandInput value={q} onValueChange={setQ} aria-label={`Find a ${p.name}`} readOnly={!typing}
        placeholder={`${typing ? "" : "Tap to "}${typing ? "Find" : "find"}${creates && onCreate ? " or create" : ""} an option`}
        onPointerDown={(e) => {
          if (typing) return;
          const el = e.currentTarget; setTyping(true);
          setTimeout(() => { el.blur(); el.focus(); }, 0); // focus again once writable, so the keyboard comes up
        }} />
      <CommandList aria-multiselectable={picked ? true : undefined}>
        {!canCreate && <CommandEmpty>No option matches.</CommandEmpty>}
        {opts.map((o) => (
          <CommandItem key={o.name} value={o.name} onSelect={() => { onPick(o.name); if (picked) setQ(""); }} data-current={on(o.name) || undefined}>
            <span className="lbl"><Pill tone={pillTone(col, p, o.name)}>{o.name}</Pill>{picked && on(o.name) && <span className="sr-only">, picked</span>}</span>
            {on(o.name) && <Icon name="check" className="tick" />}
          </CommandItem>
        ))}
        {p.type === "select" && value && !typed && (
          <CommandItem value="__empty" onSelect={() => onPick(null)}><Icon name="x" /><span className="lbl">Clear {p.name}</span></CommandItem>
        )}
        {canCreate && (
          <CommandItem value={`__create ${typed}`} forceMount onSelect={() => onCreate!(typed.slice(0, 60))} data-create="">
            <Icon name="plus" /><span className="lbl">Create “{typed}”</span>
          </CommandItem>
        )}
        {creates && onColumn && !typed && opts.length > 0 && (
          <CommandItem value="__edit" onSelect={() => setEditing(true)} data-edit="" className="opt-edit-item">
            <Icon name="pencil-simple" /><span className="lbl">Edit options</span>
          </CommandItem>
        )}
      </CommandList>
    </Command>
  );
}

const TINT_NAMES: Record<string, string> = { rose: "Rose", amber: "Amber", moss: "Moss", clay: "Clay", plum: "Plum", ochre: "Ochre", pine: "Pine", stone: "Stone" };

// A select's or tags column's options, shaped where they're picked (HORD-49): each one renamed in place (Enter or
// leaving keeps it, Escape puts it back), given one of the earth tints, or dragged to a new place (Alt with the
// arrows from the handle). Every change is kept at once; a rename reaches the rows and views that hold the option.
export function OptionEditor({ p, col, onColumn, onBack }: { p: PropDef; col: Collection; onColumn: OnColumn; onBack: () => void }) {
  const { fail, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [colour, setColour] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);
  const opts = p.options ?? [];
  const names = opts.map((o) => o.name);

  async function call(body: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      const out = await api<{ column: PropDef; from?: string; to?: string }>("column", { collection: col.slug, key: p.key, ...body });
      onColumn(out.column, out.from && out.to ? { from: out.from, to: out.to } : undefined);
      toast(done);
      return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); }
  }
  const order = async (next: string[], keep?: string) => {
    if (next.join("\u0000") === names.join("\u0000")) return;
    if (await call({ op: "option_order", names: next }, "Options reordered.") && keep)
      requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`#opt-edit [data-opt="${CSS.escape(keep)}"] .grip-btn`)?.focus());
  };
  // HORD-141: remove an option. Rows that held it lose it; Undo in the toast puts it and them back.
  async function remove(name: string) {
    setBusy(true);
    try {
      const out = await api<{ column: PropDef; removed: number; undo: unknown }>("column", { collection: col.slug, key: p.key, op: "option_remove", name });
      onColumn(out.column, { from: name, to: null });
      optionsChanged(col.slug);
      toast(out.removed ? `Removed ${name} from ${p.name} and from ${out.removed} ${out.removed === 1 ? "row" : "rows"}.` : `Removed ${name} from ${p.name}.`, { undo: async () => {
        const back = await api<{ column: PropDef }>("column", { collection: col.slug, key: p.key, op: "option_restore", undo: out.undo });
        onColumn(back.column);
        optionsChanged(col.slug);
      } });
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  const rename = (from: string, to: string) => {
    const t = to.trim().slice(0, 60);
    if (t && t !== from) call({ op: "option_rename", name: from, to: t }, `Renamed ${from} to ${t}.`);
  };
  const drop = (e: DragEvent, before: string | null) => {
    e.preventDefault();
    const name = dragging; setDragging(null); setOver(null);
    if (name && name !== before) order(moveBefore(names, name, before));
  };
  const step = (e: KeyboardEvent, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (j < 0 || j >= names.length) return;
    const next = [...names]; [next[i], next[j]] = [next[j], next[i]];
    order(next, names[i]);
  };

  return (
    <div className="opt-edit" id="opt-edit" aria-busy={busy || undefined}>
      <div className="opt-edit-head">
        <button ref={back} type="button" className="icon-btn" id="opt-back" aria-label="Back to the options" onClick={onBack}><Icon name="arrow-left" /></button>
        <span className="k">{p.name} options</span>
      </div>
      <ul onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, null)}>
        {opts.map((o, i) => {
          const tone = pillTone(col, p, o.name);
          return (
            <li key={o.name} data-opt={o.name} draggable={!busy} className={`${dragging === o.name ? "dragging" : ""}${over === o.name ? " over" : ""}`}
              onDragStart={(e) => { setDragging(o.name); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", o.name); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(o.name); }}
              onDrop={(e) => { e.stopPropagation(); drop(e, o.name); }}>
              <div className="opt-row">
                <button type="button" className="grip-btn" aria-label={`Move ${o.name}`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  onKeyDown={(e) => step(e, i)}><Icon name="dots-six-vertical" /></button>
                <input className="opt-name" defaultValue={o.name} maxLength={60} aria-label={`Name of ${o.name}`} disabled={busy}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                    else if (e.key === "Escape") e.currentTarget.value = o.name; // the popover closes; nothing is kept
                  }}
                  onBlur={(e) => rename(o.name, e.currentTarget.value)} />
                <button type="button" className="swatch-btn" aria-label={`Colour of ${o.name}: ${TINT_NAMES[tone] ?? tone}`} aria-expanded={colour === o.name}
                  onClick={() => setColour(colour === o.name ? null : o.name)}><span className={`swatch tint-${tone}`} /></button>
                <button type="button" className="icon-btn opt-remove" aria-label={`Remove ${o.name}`} disabled={busy}
                  onClick={() => remove(o.name)}><Icon name="trash" /></button>
              </div>
              {colour === o.name && (
                <div className="swatches" role="radiogroup" aria-label={`Colour of ${o.name}`}>
                  {TINTS.map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={tone === t} aria-label={TINT_NAMES[t]} className="swatch-btn" disabled={busy}
                      onClick={async () => { if (tone !== t) await call({ op: "option_tint", name: o.name, tint: t }, `${o.name} is ${TINT_NAMES[t].toLowerCase()} now.`); setColour(null); }}>
                      <span className={`swatch tint-${t}`} />
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="w">Drag to reorder, or Alt with the arrow keys.</p>
    </div>
  );
}

// The day field and the month grid under it. Enter keeps what's typed; a click on a day keeps that day.
export function DayPicker({ value, label, onPick, onCancel, autoFocus = true }: {
  value: string; label: string; onPick: (ymd: string | null) => void; onCancel?: () => void; autoFocus?: boolean;
}) {
  const today = londonToday();
  const [text, setText] = useState(value ? longDate(value) : "");
  const typed = text.trim() ? parseDay(text, today) : null;
  const [month, setMonth] = useState(() => (value || today).slice(0, 7));
  const [focus, setFocus] = useState(value || today);
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => { if (autoFocus) { field.current?.focus(); field.current?.select(); } }, []);
  useEffect(() => { if (typed) { setMonth(typed.slice(0, 7)); setFocus(typed); } }, [typed]);

  const days = useMemo(() => {
    const first = dayNum(`${month}-01`);
    const lead = (new Date(first * 864e5).getUTCDay() + 6) % 7; // Monday first
    const out: string[] = [];
    for (let i = -lead; out.length < 42; i++) out.push(ymd(first + i));
    return out.slice(0, 7 * Math.ceil((lead + daysIn(month)) / 7));
  }, [month]);
  const shift = (n: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(d.toISOString().slice(0, 7)); };
  const title = new Date(`${month}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  function fieldKeys(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      if (!text.trim()) onPick(null);
      else if (typed) onPick(typed);
    } else if (e.key === "Escape" && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus(); }
  }
  function gridKeys(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step) {
      e.preventDefault();
      const next = ymd(dayNum(focus) + step);
      setFocus(next); if (next.slice(0, 7) !== month) setMonth(next.slice(0, 7));
      requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus());
    } else if (e.key === "Escape" && onCancel) { e.preventDefault(); e.stopPropagation(); onCancel(); }
  }

  return (
    <div className="day-pick">
      <input ref={field} className="day-in" aria-label={label} value={text} placeholder="today, +7d or 31/12/2026"
        aria-invalid={text.trim() && !typed ? true : undefined} onChange={(e) => setText(e.target.value)} onKeyDown={fieldKeys} />
      <p className="day-hint" aria-live="polite">{text.trim() ? (typed ? longDate(typed) : "Not a day yet") : "Empty"}</p>
      <div className="cal-head">
        <button type="button" className="icon-btn" aria-label="Previous month" onClick={() => shift(-1)}><Icon name="caret-left" /></button>
        <span className="cal-title">{title}</span>
        <button type="button" className="icon-btn" aria-label="Next month" onClick={() => shift(1)}><Icon name="caret-right" /></button>
      </div>
      <div className="cal" role="group" aria-label={title} ref={grid} onKeyDown={gridKeys}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i} className="cal-wd" aria-hidden="true">{d}</span>)}
        {days.map((d) => (
          <button key={d} type="button" data-day={d} tabIndex={d === focus ? 0 : -1}
            className={`cal-day${d.slice(0, 7) !== month ? " out" : ""}${d === today ? " today" : ""}${d === (typed ?? value) ? " on" : ""}`}
            aria-label={longDate(d)} aria-pressed={d === (typed ?? value)} onClick={() => onPick(d)}>{+d.slice(8)}</button>
        ))}
      </div>
      <div className="day-quick">
        <button type="button" className="word-btn" onClick={() => onPick(today)}>Today</button>
        <button type="button" className="word-btn" onClick={() => onPick(ymd(dayNum(today) + 1))}>Tomorrow</button>
        <button type="button" className="word-btn" onClick={() => onPick(ymd(dayNum(today) + 7))}>In a week</button>
        {value && <button type="button" className="word-btn" onClick={() => onPick(null)}>Clear</button>}
      </div>
    </div>
  );
}

function daysIn(month: string) { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
