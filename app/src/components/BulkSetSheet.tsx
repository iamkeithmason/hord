// Set one column on every ticked row (HORD-58): pick the column, then its value; empty clears it. Undo puts each row's
// own value back. Worked-out columns (times, short ids, rollups) and links can't be set this way.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { longDate, parseDay } from "@/lib/dates";
import { valueOf } from "@/lib/model";
import type { Collection, PropDef, Rec } from "@/lib/types";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export const SETTABLE = ["status", "select", "multi_select", "checkbox", "date", "number", "text", "url", "image"];
const rowsWord = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

// A few calls at a time, so a long selection doesn't queue a hundred requests at once.
export async function eachRow<T>(list: T[], run: (x: T) => Promise<unknown>, width = 4) {
  for (let i = 0; i < list.length; i += width) await Promise.all(list.slice(i, i + width).map(run));
}

export function BulkSetSheet({ open, onOpenChange, col, rows, onDone }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; rows: Rec[]; onDone: () => Promise<void>;
}) {
  const { toast, fail } = useApp();
  const props = col.schema.filter((p) => SETTABLE.includes(p.type));
  const [key, setKey] = useState("");
  const [text, setText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tick, setTick] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setKey(props[0]?.key ?? ""); setText(""); setTags([]); setTick(true); setBusy(false); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = props.find((x) => x.key === key);

  // The value the rows take; undefined while what's typed isn't one yet.
  const value = (q: PropDef | undefined): unknown => {
    if (!q) return undefined;
    const t = text.trim();
    if (q.type === "checkbox") return tick ? true : null;
    if (q.type === "multi_select") return tags.length ? tags : null;
    if (!t) return null;
    if (q.type === "date") return parseDay(t) ?? undefined;
    if (q.type === "number") return Number.isFinite(Number(t)) ? Number(t) : undefined;
    if (q.type === "url" || q.type === "image") return /^https?:\/\/\S+$/i.test(t) ? t : undefined;
    return t;
  };
  const v = value(p);
  const said = v === null ? "empty" : p?.type === "date" ? longDate(String(v)) : Array.isArray(v) ? v.join(", ") : v === true ? "ticked" : String(v ?? "");

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!p || v === undefined) return;
    setBusy(true);
    const before = rows.map((r) => ({ id: r.id, was: valueOf(r, p) ?? null }));
    try {
      await eachRow(rows, (r) => api("update", { id: r.id, properties: { [p.key]: v } }));
      onOpenChange(false);
      await onDone();
      toast(v === null ? `Cleared ${p.name} on ${rowsWord(rows.length)}.` : `Set ${p.name} to ${said} on ${rowsWord(rows.length)}.`, {
        undo: async () => { await eachRow(before, (b) => api("update", { id: b.id, properties: { [p.key]: b.was } })); await onDone(); },
      });
    } catch (err) { setBusy(false); await onDone(); fail(err); }
  }

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <SheetContent side="right" id="bulk-set" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close" disabled={busy}><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">Set on {rowsWord(rows.length)}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={save}>
          {props.length ? <>
            <label className="field"><span className="k">Column</span>
              <select id="bulk-col" value={key} onChange={(e) => { setKey(e.target.value); setText(""); setTags([]); }}>
                {props.map((q) => <option key={q.key} value={q.key}>{q.name}</option>)}
              </select></label>
            {p && (p.type === "status" || p.type === "select") && (
              <label className="field"><span className="k">Value</span>
                <select id="bulk-val" value={text} onChange={(e) => setText(e.target.value)}>
                  <option value="">Empty</option>
                  {(p.options ?? []).map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
                </select></label>)}
            {p?.type === "multi_select" && (
              <fieldset className="field"><legend className="k">Tags</legend>
                {(p.options ?? []).map((o) => (
                  <label key={o.name} className="check-field"><input type="checkbox" checked={tags.includes(o.name)}
                    onChange={(e) => setTags((t) => (e.target.checked ? [...t, o.name] : t.filter((x) => x !== o.name)))} /><span>{o.name}</span></label>))}
                <p className="w">Each row's tags become exactly these.</p>
              </fieldset>)}
            {p?.type === "checkbox" && (
              <fieldset className="field"><legend className="k">Value</legend>
                <label className="check-field"><input type="radio" name="bulk-tick" checked={tick} onChange={() => setTick(true)} /><span>Ticked</span></label>
                <label className="check-field"><input type="radio" name="bulk-tick" checked={!tick} onChange={() => setTick(false)} /><span>Not ticked</span></label>
              </fieldset>)}
            {p && ["date", "number", "text", "url", "image"].includes(p.type) && (
              <label className="field"><span className="k">Value</span>
                <input id="bulk-val" value={text} autoFocus inputMode={p.type === "number" ? "decimal" : undefined}
                  placeholder={p.type === "date" ? "31 Dec, today, +7d" : p.type === "url" || p.type === "image" ? "https://" : "Empty clears it"} onChange={(e) => setText(e.target.value)} />
                {p.type === "date" && text.trim() && <span className="w">{v ? longDate(String(v)) : "That isn't a day Hord knows."}</span>}
              </label>)}
            <div className="actions"><Button type="submit" id="bulk-go" disabled={busy || v === undefined}>
              {busy ? "Setting…" : v === null ? `Clear on ${rowsWord(rows.length)}` : `Set on ${rowsWord(rows.length)}`}</Button></div>
          </> : <p className="w">This table has no column that can be set on several rows at once.</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
