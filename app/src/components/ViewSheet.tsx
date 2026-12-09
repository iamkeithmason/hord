// Shape a view on screen (HORD-18): its name, table or board, which rows it shows (filter), their order (sort),
// how they're grouped, and which columns show. A new view starts here too. Hord checks filters and sorts the same
// way it checks Claude's queries, so a bad one comes back with a plain reason.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { Clause, Collection, PropDef, View } from "@/lib/types";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

type Op = { op: string; label: string; value?: "option" | "text" | "number" | "date" | "group" };
const OPS: Record<string, Op[]> = {
  status: [{ op: "group_is_not", label: "is open", value: "group" }, { op: "group_is", label: "is closed", value: "group" },
    { op: "is", label: "is", value: "option" }, { op: "is_not", label: "is not", value: "option" }],
  select: [{ op: "is", label: "is", value: "option" }, { op: "is_not", label: "is not", value: "option" },
    { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  text: [{ op: "contains", label: "contains", value: "text" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  title: [{ op: "contains", label: "contains", value: "text" }],
  url: [{ op: "contains", label: "contains", value: "text" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  number: [{ op: "is", label: "is", value: "number" }, { op: "after", label: "is more than", value: "number" },
    { op: "before", label: "is less than", value: "number" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  date: [{ op: "before", label: "is before", value: "date" }, { op: "after", label: "is after", value: "date" },
    { op: "on_or_before", label: "is on or before", value: "date" }, { op: "on_or_after", label: "is on or after", value: "date" },
    { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
};
OPS.product = OPS.number.filter((o) => o.op !== "is_not_empty");
OPS.created_time = OPS.last_edited_time = OPS.date.filter((o) => o.value);
OPS.unique_id = [{ op: "is", label: "is", value: "number" }, { op: "after", label: "is after", value: "number" }, { op: "before", label: "is before", value: "number" }];

const opsFor = (p?: PropDef) => (p ? OPS[p.type] ?? [] : []);
const firstValue = (p: PropDef, o: Op): unknown =>
  o.value === "group" ? "complete" : o.value === "option" ? p.options?.[0]?.name ?? "" : o.value === "date" ? "today" : o.value === "number" ? 0 : o.value ? "" : undefined;

export function ViewSheet({ open, onOpenChange, col, view, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View | null; onSaved: (viewId: string) => Promise<void>;
}) {
  const { toast, fail } = useApp();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"table" | "board">("table");
  const [filter, setFilter] = useState<Clause[]>([]);
  const [sort, setSort] = useState<{ key: string; dir?: string }[]>([]);
  const [groupBy, setGroupBy] = useState("");
  const [busy, setBusy] = useState(false);
  const groupable = col.schema.filter((p) => p.type === "status" || p.type === "select");
  const filterable = col.schema.filter((p) => opsFor(p).length);
  const prop = (k: string) => col.schema.find((p) => p.key === k);

  useEffect(() => {
    if (!open) return;
    const cfg = view?.config ?? {};
    setName(view?.name ?? (col.views.some((v) => v.name === "Table") ? `View ${col.views.length + 1}` : "Table"));
    setKind(view?.kind ?? "table");
    setFilter(cfg.filter ?? []);
    setSort(cfg.sort ?? []);
    setGroupBy(cfg.group_by ?? "");
    setBusy(false);
  }, [open, view]);

  const setClause = (i: number, c: Partial<Clause>) => setFilter((f) => f.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const addFilter = () => {
    const p = filterable[0]; if (!p) return;
    const o = opsFor(p)[0];
    setFilter((f) => [...f, { key: p.key, op: o.op, ...(o.value ? { value: firstValue(p, o) } : {}) }]);
  };
  const pickProp = (i: number, key: string) => {
    const p = prop(key)!; const o = opsFor(p)[0];
    setFilter((f) => f.map((x, j) => (j === i ? { key, op: o.op, ...(o.value ? { value: firstValue(p, o) } : {}) } : x)));
  };
  const pickOp = (i: number, opName: string) => {
    const c = filter[i]; const p = prop(c.key)!; const o = opsFor(p).find((x) => x.op === opName)!;
    const keep = opsFor(p).find((x) => x.op === c.op)?.value === o.value;
    setFilter((f) => f.map((x, j) => (j === i ? { key: c.key, op: opName, ...(o.value ? { value: keep ? c.value : firstValue(p, o) } : {}) } : x)));
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (kind === "board" && !groupBy && !groupable.length) { toast("A board needs a status or select column. Add one first."); return; }
    setBusy(true);
    try {
      const body = { collection: col.slug, name: name.trim(), kind, filter, sort, group_by: groupBy || (kind === "board" ? groupable[0]?.key : null) };
      const out = await api<View>("view", view ? { op: "update", view: view.id, ...body } : { op: "create", ...body });
      await onSaved(out.id);
      onOpenChange(false);
      toast(view ? `Saved ${out.name}.` : `Added ${out.name}.`);
    } catch (err) { fail(err); setBusy(false); }
  }

  const valueField = (c: Clause, i: number) => {
    const p = prop(c.key); const o = opsFor(p).find((x) => x.op === c.op);
    if (!p || !o?.value || o.value === "group") return null;
    const label = `${p.name} value`;
    if (o.value === "option") return (
      <select aria-label={label} value={String(c.value ?? "")} onChange={(e) => setClause(i, { value: e.target.value })}>
        {(p.options ?? []).map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
      </select>);
    if (o.value === "number") return <input aria-label={label} inputMode="decimal" value={String(c.value ?? "")}
      onChange={(e) => setClause(i, { value: e.target.value.trim() === "" ? "" : Number(e.target.value) })} />;
    return <input aria-label={label} value={String(c.value ?? "")} placeholder={o.value === "date" ? "today, +7d or 2026-12-31" : ""}
      onChange={(e) => setClause(i, { value: e.target.value })} />;
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="view-sheet" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">{view ? "View" : "New view"}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={save}>
          <label className="field"><span className="k">Name</span>
            <input id="view-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <fieldset className="field"><legend className="k">Show as</legend>
            <div className="type-pick" role="radiogroup" aria-label="Show as">
              {(["table", "board"] as const).map((k) => (
                <label key={k} className="type-opt"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  <Icon name={k === "board" ? "kanban" : "table"} /><span>{k === "board" ? "Board" : "Table"}</span></label>
              ))}
            </div>
          </fieldset>

          <fieldset className="field" id="view-filter"><legend className="k">Show rows where</legend>
            {filter.map((c, i) => (
              <div className="rule" key={i}>
                <select aria-label="Column" value={c.key} onChange={(e) => pickProp(i, e.target.value)}>
                  {filterable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
                <select aria-label="Test" value={c.op} onChange={(e) => pickOp(i, e.target.value)}>
                  {opsFor(prop(c.key)).map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}</select>
                {valueField(c, i)}
                <button type="button" className="icon-btn" aria-label="Remove this filter" onClick={() => setFilter((f) => f.filter((_, j) => j !== i))}><Icon name="x" /></button>
              </div>
            ))}
            {!filter.length && <p className="w">Every row shows.</p>}
            <button type="button" className="hit quiet-hit" id="add-filter" onClick={addFilter}><Icon name="funnel" /><span className="tx"><span className="t">Add a filter</span></span></button>
          </fieldset>

          <fieldset className="field" id="view-sort"><legend className="k">Order by</legend>
            {sort.map((s, i) => (
              <div className="rule" key={i}>
                <select aria-label="Sort column" value={s.key} onChange={(e) => setSort((x) => x.map((y, j) => (j === i ? { ...y, key: e.target.value } : y)))}>
                  {col.schema.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</select>
                <select aria-label="Direction" value={s.dir ?? "asc"} onChange={(e) => setSort((x) => x.map((y, j) => (j === i ? { ...y, dir: e.target.value } : y)))}>
                  <option value="asc">first to last</option><option value="desc">last to first</option></select>
                <button type="button" className="icon-btn" aria-label="Remove this order" onClick={() => setSort((x) => x.filter((_, j) => j !== i))}><Icon name="x" /></button>
              </div>
            ))}
            {!sort.length && <p className="w">Last changed first.</p>}
            <button type="button" className="hit quiet-hit" id="add-sort" onClick={() => setSort((x) => [...x, { key: col.schema[0].key, dir: "asc" }])}>
              <Icon name="arrows-down-up" /><span className="tx"><span className="t">Add an order</span></span></button>
          </fieldset>

          <label className="field"><span className="k">Group by</span>
            <select id="view-group" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
              {kind === "table" && <option value="">No grouping</option>}
              {groupable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select></label>

          <div className="actions"><Button type="submit" id="view-save" disabled={busy || !name.trim()}>{view ? "Save view" : "Add view"}</Button></div>
          {view && <p className="w">Show or hide columns from the table's header.</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
