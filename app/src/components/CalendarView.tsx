// A calendar view (HORD-59, Keith's call on 10 Dec): on a computer, a month grid whose rows can be dragged to another
// day; on a phone, an agenda list from a day picked with a date picker. Rows sit on the day their date column holds.
import { useEffect, useRef, useState, type DragEvent, type MouseEvent } from "react";
import { dayNum, londonToday, ymd } from "@/lib/dates";
import { valueOf } from "@/lib/model";
import type { Collection, PropDef, Rec, View } from "@/lib/types";
import { Icon } from "./icons";
import { CardMenu } from "./RowMenu";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const at = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { ...o, timeZone: "UTC" });
const monthOf = (d: string) => d.slice(0, 7);
function shiftMonth(ym: string, by: number) {
  const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + by, 1));
  return d.toISOString().slice(0, 7);
}

// The date column a calendar places rows by: the view's own, or the table's first date column.
export function dateProp(col: Collection, view: View): PropDef | undefined {
  return col.schema.find((p) => p.key === view.config?.date_by && p.type === "date") ?? col.schema.find((p) => p.type === "date");
}

// A day in words for the agenda: Today, Tomorrow, Yesterday, or "Thu 11 Dec" (with the year when it isn't this one).
function dayWords(d: string, today: string) {
  const n = dayNum(d) - dayNum(today);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  return `${at(d, { weekday: "short" })} ${+d.slice(8)} ${at(d, { month: "short" })}${d.slice(0, 4) === today.slice(0, 4) ? "" : ` ${d.slice(0, 4)}`}`;
}

// A day's "+" on a computer: a title field in the cell; Enter keeps the row on that day.
function AddOnDay({ day, onAdd }: { day: string; onAdd: (day: string, title: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) field.current?.focus(); }, [open]);
  const add = async () => {
    const t = field.current?.value.trim() ?? "";
    if (!t || busy) { setOpen(false); return; }
    setBusy(true);
    const ok = await onAdd(day, t.slice(0, 500));
    setBusy(false);
    if (ok) setOpen(false);
  };
  const label = at(day, { day: "numeric", month: "long" });
  if (!open) return <button type="button" className="cv-add" aria-label={`New row on ${label}`} onClick={() => setOpen(true)}><Icon name="plus" /></button>;
  return <input ref={field} className="cv-new" aria-label={`Title of a new row on ${label}`} placeholder="Title, then Enter" readOnly={busy}
    onKeyDown={(e) => {
      if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(); }
      else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    }} onBlur={() => { if (!busy) add(); }} />;
}

export function CalendarView({ col, view, rows, wide, openId, onOpen, onMove, onAdd }: {
  col: Collection; view: View; rows: Rec[]; wide: boolean; openId: string | null;
  onOpen: (e: MouseEvent, id: string) => void;
  onMove: (rec: Rec, p: PropDef, day: string) => void;
  onAdd: (p: PropDef, day: string, title: string) => Promise<boolean>;
}) {
  const today = londonToday();
  const [month, setMonth] = useState(monthOf(today));
  const [from, setFrom] = useState(today);
  const [over, setOver] = useState<string | null>(null);
  const p = dateProp(col, view);
  if (!p) return <p className="empty" id="cv-none">This calendar needs a date column. Add one to the table, then pick it in the view's settings.</p>;

  const byDay = new Map<string, Rec[]>();
  const undated: Rec[] = [];
  for (const r of rows) {
    const v = valueOf(r, p);
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
      const d = v.slice(0, 10);
      byDay.set(d, [...(byDay.get(d) ?? []), r]);
    } else undated.push(r);
  }

  const chip = (r: Rec) => (<CardMenu key={r.id} rec={r} col={col}>
    <a className={`cv-row${r.id === openId ? " open" : ""}`} href={`/r/${r.id}`} draggable={wide} title={r.title}
      aria-current={r.id === openId ? "true" : undefined} onClick={(e) => onOpen(e, r.id)}
      onDragStart={(e) => { e.dataTransfer.setData("text/hord-row", r.id); e.dataTransfer.effectAllowed = "move"; }}>
      {r.title}</a>
  </CardMenu>);
  const undatedList = undated.length > 0 && (
    <details className="cv-undated" id="cv-undated">
      <summary><Icon name="caret-right" solid className="cv-caret" />No {p.name} <span className="n">{undated.length}</span></summary>
      <div className={wide ? "cv-undated-rows" : ""}>{undated.map((r) => wide ? chip(r) : card(r))}</div>
    </details>
  );
  function card(r: Rec) {
    return <CardMenu key={r.id} rec={r} col={col}><a className={`card${r.id === openId ? " open" : ""}`} href={`/r/${r.id}`} aria-current={r.id === openId ? "true" : undefined}
      onClick={(e) => onOpen(e, r.id)}><span className="t">{r.title}</span></a></CardMenu>;
  }

  // A phone: the agenda, from the picked day on. Earlier rows are a tap away.
  if (!wide) {
    const days = [...byDay.keys()].filter((d) => d >= from).sort();
    const earlier = [...byDay.keys()].filter((d) => d < from).reduce((n, d) => n + byDay.get(d)!.length, 0);
    return (
      <div className="agenda" id="agenda">
        <div className="cv-bar">
          <label className="cv-from"><span className="k">From</span>
            <input type="date" id="cv-from" value={from} onChange={(e) => e.currentTarget.value && setFrom(e.currentTarget.value)} /></label>
          {from !== today && <button type="button" className="quiet" id="cv-today" onClick={() => setFrom(today)}>Today</button>}
        </div>
        {earlier > 0 && <button type="button" className="quiet more" id="cv-earlier" onClick={() => setFrom(ymd(dayNum(from) - 30))}>
          {earlier} earlier {earlier === 1 ? "row" : "rows"}: show 30 days before</button>}
        {days.length ? days.map((d) => (
          <section key={d} className="agenda-day" aria-label={at(d, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}>
            <h2 className={d === today ? "today" : undefined}>{dayWords(d, today)}</h2>
            {byDay.get(d)!.map(card)}
          </section>
        )) : <p className="empty">Nothing from {dayWords(from, today).replace(/^[A-Z]/, (c) => c.toLowerCase())} on.</p>}
        {undatedList}
      </div>
    );
  }

  // A computer: the month, Monday first, as in Britain.
  const first = `${month}-01`;
  const lead = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const len = dayNum(`${shiftMonth(month, 1)}-01`) - dayNum(first);
  const start = dayNum(first) - lead;
  const cells = Array.from({ length: Math.ceil((lead + len) / 7) * 7 }, (_, i) => ymd(start + i));
  const drop = (day: string) => (e: DragEvent) => {
    e.preventDefault();
    setOver(null);
    const id = e.dataTransfer.getData("text/hord-row");
    const rec = rows.find((r) => r.id === id);
    if (rec && valueOf(rec, p) !== day) onMove(rec, p, day);
  };
  return (
    <div className="cv" id="calendar">
      <div className="cv-bar">
        <h2 id="cv-month" aria-live="polite">{at(first, { month: "long", year: "numeric" })}</h2>
        <span className="cv-nav">
          <button type="button" className="icon-btn" id="cv-prev" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="caret-left" /></button>
          <button type="button" className="quiet" id="cv-today" disabled={month === monthOf(today)} onClick={() => setMonth(monthOf(today))}>Today</button>
          <button type="button" className="icon-btn" id="cv-next" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="caret-right" /></button>
        </span>
      </div>
      <div className="cv-grid" role="grid" aria-labelledby="cv-month">
        <div className="cv-week" role="row">{WEEKDAYS.map((w) => <span key={w} className="cv-wd" role="columnheader">{w}</span>)}</div>
        {Array.from({ length: cells.length / 7 }, (_, w) => (
          <div key={w} className="cv-week" role="row">
            {cells.slice(w * 7, w * 7 + 7).map((d) => (
              <div key={d} role="gridcell" data-day={d} aria-label={at(d, { weekday: "long", day: "numeric", month: "long" })}
                className={`cv-day${monthOf(d) === month ? "" : " out"}${over === d ? " drop" : ""}`}
                onDragOver={(e) => { if (e.dataTransfer.types.includes("text/hord-row")) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== d) setOver(d); } }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === d ? null : o)); }}
                onDrop={drop(d)}>
                <span className="cv-h"><span className={`cv-n${d === today ? " today" : ""}`}>{+d.slice(8)}{d.slice(8) === "01" ? ` ${at(d, { month: "short" })}` : ""}</span>
                  <AddOnDay day={d} onAdd={(day, t) => onAdd(p, day, t)} /></span>
                {(byDay.get(d) ?? []).map(chip)}
              </div>
            ))}
          </div>
        ))}
      </div>
      {undatedList}
    </div>
  );
}
