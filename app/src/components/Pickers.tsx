// The pickers a select, a status and a date open (HORD-35), shared by table cells and the record dialog.
// OptionList is shadcn's Combobox body: type to narrow, arrows and Enter to pick, each option as its pill, and
// "Create …" for a select. DayPicker takes a day in words (today, +7d, 31/12) or from a month grid, British style.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { dayNum, londonToday, longDate, parseDay, ymd } from "@/lib/dates";
import { pillTone } from "@/lib/model";
import type { Collection, PropDef } from "@/lib/types";
import { Icon, Pill } from "./icons";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "./ui/command";

// For tags (HORD-48), pass picked: each option then toggles on or off, and the list stays open.
export function OptionList({ p, col, value, onPick, onCreate, picked }: {
  p: PropDef; col: Collection; value: string; onPick: (name: string | null) => void; onCreate?: (name: string) => void; picked?: string[];
}) {
  const [q, setQ] = useState("");
  const opts = p.options ?? [];
  const typed = q.trim();
  const exact = opts.some((o) => o.name.toLowerCase() === typed.toLowerCase());
  const creates = p.type === "select" || p.type === "multi_select";
  const canCreate = creates && !!onCreate && !!typed && !exact && opts.length < 50;
  const on = (name: string) => (picked ? picked.includes(name) : name === value);
  return (
    <Command className="opt-cmd" label={`${p.name} options`}>
      <CommandInput value={q} onValueChange={setQ} placeholder={creates && onCreate ? "Find or create an option" : "Find an option"} aria-label={`Find a ${p.name}`} />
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
      </CommandList>
    </Command>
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
