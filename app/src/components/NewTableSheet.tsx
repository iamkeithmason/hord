// Make a table from an area (HORD-20): a name and a starting shape. Its icon and columns can change afterwards,
// from the table's own stone and header. A CSV file (HORD-56) starts one too: Hord guesses each column's type and
// shows the guesses, with a sample, so Keith can change any before the table is made.
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { convert, IMPORT_TYPES, parseCsv, planColumns, retype, tooManyOptions, type ImportColumn, type ImportType } from "@/lib/csv";
import type { PropDef } from "@/lib/types";
import { Icon } from "./icons";
import { Need, refusal, useNeed } from "./Need";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

const SHAPES = [
  { shape: "blank", label: "Blank", icon: "table", says: "A name, and when each row was kept and changed." },
  { shape: "tasks", label: "Tasks", icon: "check-square", says: "Adds a status (To do, Doing, Done) and a due date, with a board." },
  { shape: "csv", label: "From a CSV file", icon: "file-csv", says: "A Notion export or a spreadsheet. Check the columns before it's made." },
];
const MAX_ROWS = 2000;
const BATCH = 20;

interface Parsed { file: string; header: string[]; rows: string[][]; title: number; cols: ImportColumn[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const sample = (rows: string[][], i: number) => rows.map((r) => (r[i] ?? "").trim()).filter(Boolean).slice(0, 2).join(" · ");

export function NewTableSheet({ open, onOpenChange, area }: { open: boolean; onOpenChange: (o: boolean) => void; area: { slug: string; name: string } }) {
  const { refreshOutline, toast, fail } = useApp();
  const { go } = useNav();
  const [name, setName] = useState("");
  const [shape, setShape] = useState("blank");
  const [busy, setBusy] = useState(false);
  const { need, ask, clear, mark } = useNeed(); // HORD-140
  const [csv, setCsv] = useState<Parsed | null>(null);
  const [problem, setProblem] = useState("");
  const [done, setDone] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setName(""); setShape("blank"); setBusy(false); setCsv(null); setProblem(""); setDone(0); clear(); } }, [open]);

  async function read(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setProblem("");
    const all = parseCsv(await f.text());
    if (all.length < 2) { setProblem(`${f.name} has no rows under its header.`); return; }
    const width = Math.max(...all.map((r) => r.length));
    const header = [...all[0], ...Array(width - all[0].length).fill("")];
    const rows = all.slice(1, MAX_ROWS + 1);
    if (all.length - 1 > MAX_ROWS) setProblem(`Only the first ${plural(MAX_ROWS, "row")} come in; the file has ${plural(all.length - 1, "row")}.`);
    const cols = planColumns(header, rows);
    setCsv({ file: f.name, header, rows, title: 0, cols });
    if (!name.trim()) setName(f.name.replace(/\.(csv|tsv|txt)$/i, "").replace(/ [0-9a-f]{32}$/i, "").slice(0, 80));
  }
  const setType = (i: number, t: ImportType) => setCsv((p) => p && { ...p, cols: p.cols.map((c) => (c.index === i ? retype(c, t, p.rows) : c)) });

  const kept = csv ? csv.cols.filter((c) => c.index !== csv.title && c.type !== "skip") : [];
  const crowded = kept.filter(tooManyOptions);
  const misfits = kept.reduce((n, c) => n + c.misfits, 0);

  async function importCsv(n: string) {
    if (!csv) return;
    const made = await api<{ slug: string; schema: PropDef[] }>("create_collection", {
      name: n, area: area.slug, shape: "blank", icon: "table", title_name: csv.header[csv.title].trim() || "Name",
      columns: kept.map((c) => ({ name: c.name, type: c.type, options: c.options })),
    });
    // The server keeps the columns in the order sent, after the title, and may number a name that clashes.
    const keys = made.schema.slice(1, kept.length + 1).map((p) => p.key);
    await refreshOutline();
    let at = 0;
    try {
      for (; at < csv.rows.length; at += BATCH) {
        const records = csv.rows.slice(at, at + BATCH).map((r) => {
          const properties: Record<string, unknown> = {};
          kept.forEach((c, i) => {
            const v = convert(c.type, r[c.index] ?? "");
            if (v !== undefined && v !== null && v !== false && !(Array.isArray(v) && !v.length)) properties[keys[i]] = v;
          });
          return { title: (r[csv.title] ?? "").trim().slice(0, 500) || "Untitled", properties };
        });
        await api("create", { collection: made.slug, records });
        setDone(Math.min(at + BATCH, csv.rows.length));
      }
    } catch (err) {
      onOpenChange(false);
      go(`/c/${made.slug}`);
      fail(new Error(`Made ${n} and brought in ${plural(at, "row")} of ${csv.rows.length.toLocaleString("en-GB")}. Row ${at + 1} onwards didn't come in: ${err instanceof Error ? err.message : String(err)}`));
      return;
    }
    onOpenChange(false);
    toast(`Made ${n} in ${area.name} with ${plural(csv.rows.length, "row")}.`);
    go(`/c/${made.slug}`);
  }

  async function make(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return ask("table-name", "Give the table a name.");
    if (shape === "csv" && (!csv || crowded.length)) return;
    setBusy(true);
    try {
      if (shape === "csv") { await importCsv(n); return; }
      const out = await api<{ slug: string }>("create_collection", { name: n, area: area.slug, shape });
      await refreshOutline();
      onOpenChange(false);
      toast(`Made ${n} in ${area.name}.`);
      go(`/c/${out.slug}`);
    } catch (err) { fail(err); setBusy(false); const m = refusal(err); if (m) ask("table-name", m); }
  }

  const label = !busy ? (shape === "csv" && csv ? `Make table with ${plural(csv.rows.length, "row")}` : "Make table")
    : shape === "csv" && csv ? `Bringing in ${done.toLocaleString("en-GB")} of ${csv.rows.length.toLocaleString("en-GB")}…` : "Making…";

  return (
    <Sheet open={open} onOpenChange={(o) => { if (!busy) onOpenChange(o); }}>
      <SheetContent side="right" id="new-table" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close" disabled={busy}><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">New table in {area.name}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={make}>
          <label className="field"><span className="k">Name</span>
            <input id="table-name" value={name} autoFocus maxLength={80} onChange={(e) => { setName(e.target.value); clear(); }} placeholder="e.g. Reading list"
              {...mark("table-name")} /></label>
          <Need need={need} at="table-name" />
          <fieldset className="field"><legend className="k">Start with</legend>
            <div className="shape-pick" role="radiogroup" aria-label="Start with">
              {SHAPES.map((s) => (
                <label key={s.shape} className="shape-opt">
                  <input type="radio" name="shape" value={s.shape} checked={shape === s.shape} disabled={busy}
                    onChange={() => { setShape(s.shape); if (s.shape === "csv" && !csv) requestAnimationFrame(() => file.current?.click()); }} />
                  <Icon name={s.icon} /><span className="tx"><span className="t">{s.label}</span><span className="w">{s.says}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <input ref={file} id="csv-file" type="file" accept=".csv,.tsv,.txt,text/csv" hidden onChange={read} />
          {shape === "csv" && <>
            <div className="csv-file">
              <span className="w">{csv ? `${csv.file}: ${plural(csv.rows.length, "row")}, ${plural(csv.header.length, "column")}` : "No file yet."}</span>
              <Button type="button" variant="secondary" id="csv-pick" disabled={busy} onClick={() => file.current?.click()}>{csv ? "Another file" : "Choose a file"}</Button>
            </div>
            {problem && <p className="w" role="status">{problem}</p>}
            {csv && <>
              <label className="field"><span className="k">Row titles come from</span>
                <select id="csv-title" value={csv.title} disabled={busy} onChange={(e) => setCsv({ ...csv, title: +e.target.value })}>
                  {csv.cols.map((c) => <option key={c.index} value={c.index}>{c.name}</option>)}
                </select></label>
              <fieldset className="field"><legend className="k">Columns, with Hord's guess at each type</legend>
                <ul className="csv-cols" id="csv-cols">
                  {csv.cols.filter((c) => c.index !== csv.title).map((c) => (
                    <li key={c.index} className="csv-col" data-type={c.type}>
                      <span className="tx"><span className="t">{c.name}</span>
                        <span className="w">{sample(csv.rows, c.index) || "Empty"}</span>
                        {c.type !== "skip" && tooManyOptions(c) && <span className="w warn">{plural(c.options.length, "different value")}: more than a {c.type === "select" ? "select" : "tags column"} takes. Make it text.</span>}
                        {c.type !== "skip" && c.misfits > 0 && <span className="w warn">{plural(c.misfits, "value")} won't fit and will be left empty.</span>}
                      </span>
                      <select aria-label={`Type of ${c.name}`} value={c.type} disabled={busy} onChange={(e) => setType(c.index, e.target.value as ImportType)}>
                        {IMPORT_TYPES.map((t) => <option key={t.type} value={t.type}>{t.label}{t.type === c.guess && t.type !== "skip" ? " (guess)" : ""}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              </fieldset>
              {misfits > 0 && !crowded.length && <p className="w">{plural(misfits, "value")} in all won't fit their column's type. Change a type to keep them, or go ahead and leave them empty.</p>}
            </>}
          </>}
          {shape !== "csv" && <p className="w">Change its icon and columns afterwards, from the table itself.</p>}
          <div className="actions"><Button type="submit" id="table-make" aria-busy={busy || undefined}
            disabled={busy || (shape === "csv" && (!csv || crowded.length > 0))}>{label}</Button></div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
