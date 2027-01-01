// A view's filters and sorts as chips under the views (HORD-33), as in Notion. Each chip opens a small popover
// beside it; every change applies and saves at once. "Filter" and "Sort" add one, starting from a column picked
// from a list. Hord checks each filter on the server too, so a bad one comes back with a plain reason.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { canon, clauseText, firstValue, groupNames, once, opsFor, orList, SPANS, valueState } from "@/lib/filters";
import { longDate, spanOf } from "@/lib/dates";
import { pillTone } from "@/lib/model";
import type { Clause, Collection, FilterItem, PropDef, View } from "@/lib/types";
import { Icon, Pill } from "./icons";
import { typeIcon } from "./ColumnMenu";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type Sort = { key: string; dir?: string };
// A chip holds one test, or several of which one must hold (HORD-60: "+ Or" in its popover).
const testsOf = (f: FilterItem): Clause[] => ("any" in f ? f.any : [f]);
const pack = (list: Clause[]): FilterItem => (list.length === 1 ? list[0] : { any: list });

export function ViewChips({ col, view, onChanged }: { col: Collection; view: View; onChanged: (viewId?: string) => Promise<void> }) {
  const { fail } = useApp();
  const cfg = view.config ?? {};
  const [filter, setFilter] = useState<FilterItem[]>(cfg.filter ?? []);
  const [sort, setSort] = useState<Sort[]>(cfg.sort ?? []);
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const prop = (k: string) => col.schema.find((p) => p.key === k);
  const filterable = col.schema.filter((p) => opsFor(p).length);

  // The view as the server last kept it wins, unless a chip is open (it is being edited).
  const kept = JSON.stringify([cfg.filter ?? [], cfg.sort ?? []]);
  useEffect(() => { if (!open) { setFilter(cfg.filter ?? []); setSort(cfg.sort ?? []); } }, [view.id, kept]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // The filters last sent, so a chip that changes nothing yet (a blank one just added) saves nothing.
  const sent = useRef("");
  useEffect(() => { sent.current = JSON.stringify(cfg.filter ?? []); }, [view.id, kept]);

  function save(next: { filter?: FilterItem[]; sort?: Sort[] }, wait = 0) {
    window.clearTimeout(timer.current);
    const run = async () => {
      if (next.filter) sent.current = JSON.stringify(next.filter);
      try { await api("view", { op: "update", collection: col.slug, view: view.id, ...next }); await onChanged(view.id); }
      catch (e) { sent.current = JSON.stringify(cfg.filter ?? []); fail(e); }
    };
    if (wait) timer.current = window.setTimeout(run, wait); else void run();
  }

  const putFilter = (f: FilterItem[], wait = 0) => {
    setFilter(f);
    // A test with nothing in it yet is left out of the view until it has something (HORD-150); a half-typed one holds the save.
    const state = (c: Clause) => { const p = prop(c.key); return p ? valueState(p, c) : "ok"; };
    if (f.flatMap(testsOf).some((c) => state(c) === "wrong")) return;
    const full = f.map((x) => testsOf(x).filter((c) => state(c) === "ok")).filter((l) => l.length).map(pack);
    window.clearTimeout(timer.current);
    if (JSON.stringify(full) === sent.current) return;
    save({ filter: full }, wait);
  };
  const putSort = (s: Sort[]) => { setSort(s); save({ sort: s }); };
  const fresh = (p: PropDef): Clause => { const o = opsFor(p)[0]; return { key: p.key, op: o.op, ...(o.value ? { value: firstValue(o) } : {}) }; };

  // HORD-136 (Keith, 21 Dec): "is open" or "is closed" can leave statuses out. The view keeps it as two filters on the
  // status, the group and an "is not" list straight after it; the chips show the pair as one, "is open, except …".
  const single = (f?: FilterItem): Clause | null => (f && !("any" in f) ? f : null);
  const isGroup = (c: Clause | null) => !!c && (c.op === "group_is_not" || c.op === "group_is");
  const exceptOf = (i: number): Clause | null => {
    const g = single(filter[i]), n = single(filter[i + 1]);
    if (!isGroup(g) || !n || n.key !== g!.key) return null;
    const c = canon(prop(n.key), n);
    return c.op === "not_in" ? c : null;
  };
  const withExcept = (i: number, names: string[], head?: FilterItem) => {
    const had = exceptOf(i);
    const rest = filter.filter((_, j) => !(had && j === i + 1));
    const g = head ?? rest[i];
    const out = rest.map((x, j) => (j === i ? g : x));
    if (names.length && isGroup(single(g))) out.splice(i + 1, 0, { key: single(g)!.key, op: "not_in", value: names });
    return out;
  };

  const valueField = (c: Clause, put: (c: Clause, wait?: number) => void, group?: { except: string[]; set: (names: string[]) => void }) => {
    const p = prop(c.key); const o = opsFor(p).find((x) => x.op === c.op);
    if (!p || !o?.value) return null;
    // Open and closed come from the status's groups; say which statuses they stand for in this table.
    if (o.value === "group") {
      const names = groupNames(p, c.op === "group_is");
      const out = group?.except ?? [];
      return <>
        <p className="rule-note" id="chip-group-note">{names.length ? `${c.op === "group_is" ? "Closed" : "Open"} means ${orList(names)}.` : "No status here counts as done yet."}</p>
        {group && names.length > 1 && (
          <div className="tick-list" role="group" aria-label={`${p.name}: untick to leave out`} id="chip-group-ticks">
            {names.map((n) => {
              const ticked = !out.includes(n);
              return (
                <button key={n} type="button" role="checkbox" aria-checked={ticked} className="menu-item"
                  onClick={() => group.set(names.filter((x) => (x === n ? ticked : out.includes(x))))}>
                  <Icon name={ticked ? "check-square" : "square"} solid={ticked} className={ticked ? "on" : ""} />
                  <Pill tone={pillTone(col, p, n)}>{n}</Pill>
                </button>);
            })}
          </div>)}
      </>;
    }
    const label = `${p.name} value`;
    const set = (value: unknown, wait = 0) => put({ ...c, value }, wait);
    // A status, a select or tags tick any number of options (Keith, 18 Dec): kept in the column's own order.
    if (o.value === "options") {
      const on = Array.isArray(c.value) ? (c.value as string[]) : [];
      const opts = p.options ?? [];
      return (
        <div className="tick-list" role="group" aria-label={label}>
          {opts.map((x) => {
            const ticked = on.includes(x.name);
            return (
              <button key={x.name} type="button" role="checkbox" aria-checked={ticked} className="menu-item"
                onClick={() => set(opts.map((y) => y.name).filter((n) => (n === x.name ? !ticked : on.includes(n))))}>
                <Icon name={ticked ? "check-square" : "square"} solid={ticked} className={ticked ? "on" : ""} />
                <Pill tone={pillTone(col, p, x.name)}>{x.name}</Pill>
              </button>);
          })}
        </div>);
    }
    // HORD-150: a stretch of days counted from today, with the days it stands for now.
    if (o.value === "span") {
      const days = spanOf(String(c.value));
      return <>
        <select aria-label={label} value={String(c.value ?? "")} onChange={(e) => set(e.target.value)}>
          {SPANS.map(([k, said]) => <option key={k} value={k}>{said}</option>)}
        </select>
        {days && <p className="rule-note" id="chip-span-note">{days[0] === days[1] ? longDate(days[0]) : `${longDate(days[0])} to ${longDate(days[1])}`}</p>}
      </>;
    }
    // The box starts afresh when the column or the kind of value changes, since it keeps its own text while typing.
    const box = (value: unknown, put: (v: unknown) => void, aria: string, hint: string, kind: "number" | "date" | "text") => (
      <input key={`${c.key} ${o.value} ${aria}`} aria-label={aria} defaultValue={String(value ?? "")} placeholder={hint}
        inputMode={kind === "number" ? "decimal" : undefined}
        aria-invalid={kind !== "text" && valueState(p, { ...c, op: kind === "number" ? "is" : "before", value }) === "wrong" ? true : undefined}
        onChange={(e) => { const t = e.target.value; put(kind !== "number" ? t : t.trim() === "" ? "" : Number(t)); }} />);
    if (o.value === "numbers" || o.value === "dates") {
      const ends = Array.isArray(c.value) ? (c.value as unknown[]) : ["", ""], kind = o.value === "numbers" ? "number" : "date";
      return (
        <div className="range">
          {box(ends[0], (v) => set([v, ends[1]], 600), `${label}, from`, kind === "number" ? "From" : "today", kind)}
          <span>and</span>
          {box(ends[1], (v) => set([ends[0], v], 600), `${label}, to`, kind === "number" ? "To" : "+7d", kind)}
        </div>);
    }
    return box(c.value, (v) => set(v, 600), label, o.value === "date" ? "today, +7d or 2026-12-31" : o.value === "number" ? "A number" : "Type a word", o.value as "number" | "date" | "text");
  };

  const chip = (key: string, label: ReactNode, aria: string, body: ReactNode, cls = "chip") => (
    <Popover key={key} open={open === key} onOpenChange={(o) => setOpen(o ? key : null)}>
      <PopoverTrigger asChild><button type="button" className={cls} id={`chip-${key}`} aria-label={aria}>{label}</button></PopoverTrigger>
      <PopoverContent className="chip-pop" id={`chip-pop-${key}`} onCloseAutoFocus={(e) => { if (open && open !== key) e.preventDefault(); }}>{body}</PopoverContent>
    </Popover>
  );

  // used: a column that already has its filter, shown with a tick; picking it opens that filter.
  const pickList = (onPick: (p: PropDef) => void, list: PropDef[], used?: (p: PropDef) => boolean) => (
    <div className="pick-list" role="listbox" aria-label="Columns">
      {list.map((p) => (
        <button key={p.key} type="button" role="option" aria-selected="false" className="menu-item" onClick={() => onPick(p)}
          data-used={used?.(p) || undefined}>
          <Icon name={typeIcon(p)} />{p.name}{used?.(p) && <><Icon name="check" className="tick" /><span className="sr-only">, filtered: opens its filter</span></>}
        </button>
      ))}
    </div>
  );

  return (
    <div className="chips" id="view-chips" aria-label={`Filters and order for ${view.name}`} role="group">
      {filter.map((f, i) => {
        if (i > 0 && exceptOf(i - 1)) return null; // shown inside the "is open" chip before it
        const tests = testsOf(f).map((c) => canon(prop(c.key), c));
        const except = (exceptOf(i)?.value as string[] | undefined) ?? [];
        const words = tests.map((c) => clauseText(prop(c.key), c)).join(" or ") + (except.length ? `, except ${orList(except)}` : "");
        // Change one test in this chip; a group of one becomes a plain test again. A test that stops being a group
        // drops its exceptions.
        const put = (list: Clause[], wait = 0) => putFilter(withExcept(i, list.length === 1 && isGroup(list[0]) && list[0].op === tests[0].op ? except : [], pack(list)), wait);
        const group = tests.length === 1 && isGroup(tests[0]) ? { except, set: (names: string[]) => putFilter(withExcept(i, names)) } : undefined;
        const rule = (c: Clause, k: number) => {
          const p = prop(c.key);
          const swap = (n: Clause, wait = 0) => put(tests.map((x, m) => (m === k ? n : x)), wait);
          return (
            <div className="rule" key={k}>
              {tests.length > 1 && <div className="rule-head"><span className="rule-or">{k ? "or" : "Where"}</span>
                <button type="button" className="icon-btn rule-x" aria-label={`Remove “${clauseText(p, c)}”`}
                  onClick={() => put(tests.filter((_, m) => m !== k))}><Icon name="x" /></button></div>}
              <select aria-label="Column" value={c.key} onChange={(e) => swap(fresh(prop(e.target.value)!))}>
                {filterable.map((q) => <option key={q.key} value={q.key}>{q.name}</option>)}</select>
              <select aria-label="Test" value={c.op} onChange={(e) => {
                const o = opsFor(p).find((x) => x.op === e.target.value)!;
                const same = opsFor(p).find((x) => x.op === c.op)?.value === o.value;
                swap({ key: c.key, op: o.op, ...(o.value ? { value: same ? c.value : firstValue(o) } : {}) });
              }}>{opsFor(p).map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}</select>
              {valueField(c, swap, group)}
            </div>
          );
        };
        return chip(`f${i}`, <><Icon name="funnel" /><span>{words}</span></>, `Filter: ${words}`, <>
          {tests.map(rule)}
          {tests.length < 10 && <button type="button" className="menu-item" id="chip-or" onClick={() => put([...tests, fresh(prop(tests[tests.length - 1].key) ?? filterable[0])])}>
            <Icon name="plus" />Or…</button>}
          <button type="button" className="menu-item" id="chip-remove" onClick={() => { setOpen(null); putFilter(filter.filter((_, j) => j !== i && !(except.length && j === i + 1))); }}>
            <Icon name="trash" />Remove filter</button>
        </>);
      })}
      {sort.map((s, i) => {
        const p = prop(s.key);
        const words = `${p?.name ?? s.key}, ${s.dir === "desc" ? "last to first" : "first to last"}`;
        return chip(`s${i}`, <><Icon name={s.dir === "desc" ? "arrow-down" : "arrow-up"} /><span>{p?.name ?? s.key}</span></>, `Order: ${words}`, <>
          <div className="rule">
            <select aria-label="Sort column" value={s.key} onChange={(e) => putSort(sort.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))}>
              {col.schema.map((q) => <option key={q.key} value={q.key}>{q.name}</option>)}</select>
            <select aria-label="Direction" value={s.dir ?? "asc"} onChange={(e) => putSort(sort.map((x, j) => (j === i ? { ...x, dir: e.target.value } : x)))}>
              <option value="asc">first to last</option><option value="desc">last to first</option></select>
          </div>
          <button type="button" className="menu-item" id="chip-remove" onClick={() => { setOpen(null); putSort(sort.filter((_, j) => j !== i)); }}>
            <Icon name="trash" />Remove order</button>
        </>);
      })}
      {chip("add-filter", <><Icon name="plus" /><span>Filter</span></>, "Add a filter",
        pickList((p) => {
          // A column already filtered once opens that filter rather than adding a second (Keith, 18 Dec).
          const had = once(p) ? filter.findIndex((x) => testsOf(x).some((c) => c.key === p.key)) : -1;
          if (had >= 0) { setOpen(`f${had}`); return; }
          const f = [...filter, fresh(p)]; putFilter(f); setOpen(`f${f.length - 1}`);
        }, filterable, (p) => once(p) && filter.some((x) => testsOf(x).some((c) => c.key === p.key))), "chip add")}
      {chip("add-sort", <><Icon name="plus" /><span>Sort</span></>, "Sort: add an order",
        pickList((p) => { setOpen(null); putSort([...sort, { key: p.key, dir: "asc" }]); }, col.schema.filter((p) => !sort.some((s) => s.key === p.key))), "chip add")}
    </div>
  );
}
