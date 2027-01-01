// Shape a table's columns from its header (HORD-4): add one (at the end or beside another), rename, change its type,
// hide it from this view or show a hidden one again. A type change first shows how many values carry over and how many
// won't fit; those are cleared only once Keith confirms.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { allCollections, HIDDEN, useApp } from "@/lib/app";
import { calcChoice, calcGroups, ROLLUP_SHOW } from "@/lib/calc";
import type { Collection, PropDef, View } from "@/lib/types";
import { Icon, Pill } from "./icons";
import { IconSheet } from "./IconSheet";
import { Need, refusal, useNeed } from "./Need";
import { hasOptions, OptionEditor } from "./OptionEditor";
import { pillTone } from "@/lib/model";
import { deleteColumn, typeIcon } from "./ColumnMenu";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export const TYPES: { type: string; label: string; icon: string }[] = [
  { type: "text", label: "Text", icon: "text-t" },
  { type: "number", label: "Number", icon: "hash" },
  { type: "select", label: "Select", icon: "caret-circle-down" },
  { type: "multi_select", label: "Tags", icon: "tag" },
  { type: "checkbox", label: "Tickbox", icon: "check-square" },
  { type: "date", label: "Date", icon: "calendar-blank" },
  { type: "url", label: "Web link", icon: "link" },
  { type: "image", label: "Image", icon: "image" },
];
// HORD-61: a new column may also link to another table's rows, or roll up a column of the linked rows. Neither can be
// changed into or out of afterwards.
const LINK_TYPES = [{ type: "relation", label: "Relation", icon: "arrow-up-right" }, { type: "rollup", label: "Rollup", icon: "sigma" },
  { type: "formula", label: "Formula", icon: "function" }]; // HORD-105
const ROLL_FROM = ["title", "text", "number", "select", "status", "date", "url", "image", "checkbox", "multi_select", "product", "unique_id", "created_time", "last_edited_time"];
const WITH_OPTIONS = ["select", "multi_select"];
const AUTO: Record<string, string> = {
  title: "The row's title", status: "Status", created_time: "Set when kept", last_edited_time: "Set when changed",
  product: "Worked out from other columns", unique_id: "Numbered automatically",
  relation: "Links to rows of a table", rollup: "Worked out from linked rows", formula: "Worked out by a formula",
};
// HORD-142: one line under the picker says what the chosen type holds.
const SAYS: Record<string, string> = {
  text: "Words: a note, a name, a sentence.", number: "A number, with sums and averages in the footer.",
  select: "One choice from a list you grow as you go.", multi_select: "Several choices from a list you grow as you go.",
  checkbox: "Ticked or not.", date: "A day, shown as 3 days over, Fri or 20 Jan.", url: "A web address, opened from the cell.",
  image: "A picture, shown on gallery cards.", relation: "Links each row to rows of a table, this one or another.",
  rollup: "Shows a column of the linked rows, or a count or sum of it.", formula: "Works out a value from other columns.",
};
const calcLabel = (id?: string) => (!id || id === "show" ? ROLLUP_SHOW.label : calcChoice(id)?.label ?? id);

export type ColumnTarget = { kind: "edit"; prop: PropDef; retype?: { type: string; keep: number; lose: number; views?: string } } | { kind: "add"; beside?: string; side?: "left" | "right" };

export function ColumnSheet({ open, onOpenChange, col, view, target, hidden, order, onChanged }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View; target: ColumnTarget | null;
  hidden: PropDef[]; order: string[]; onChanged: () => Promise<void>;
}) {
  const moveAt = (k: string) => { const i = order.indexOf(k); return i < 0 ? -1 : i; };
  const { toast, fail, outline } = useApp();
  const [mode, setMode] = useState<ColumnTarget | null>(target);
  const [name, setName] = useState("");
  const [type, setType] = useState("text");
  const [options, setOptions] = useState("");
  const [about, setAbout] = useState("");
  const [check, setCheck] = useState<{ type: string; keep: number; lose: number; views?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false); // HORD-62
  const [shaping, setShaping] = useState(false); // HORD-148: the sheet shows the column's options instead
  // HORD-61: a relation's table and whether it shows both ways; a rollup's relation, column and calculation.
  const [to, setTo] = useState("");
  const [both, setBoth] = useState(true);
  const [backName, setBackName] = useState<string | null>(null); // null: still the name Hord suggests
  const [via, setVia] = useState("");
  const [rollProp, setRollProp] = useState("");
  const [rollCalc, setRollCalc] = useState("show");
  const [linked, setLinked] = useState<Collection | null>(null); // the table a rollup reads, with its columns
  const [formula, setFormula] = useState(""); // HORD-105

  useEffect(() => {
    if (!open) return;
    setMode(target); setShaping(false);
    setName(target?.kind === "edit" ? target.prop.name : "");
    setType(target?.kind === "edit" ? target.prop.type : "text");
    setAbout(target?.kind === "edit" ? target.prop.description ?? "" : "");
    setOptions(""); setCheck(target?.kind === "edit" ? target.retype ?? null : null); setBusy(false);
    setFormula(target?.kind === "edit" ? target.prop.formula ?? "" : "");
    setTo(""); setBoth(true); setBackName(null); clear(); setRollProp(""); setRollCalc(target?.kind === "edit" ? target.prop.calc ?? "show" : "show");
    setVia(target?.kind === "edit" ? target.prop.via ?? "" : col.schema.find((p) => p.type === "relation")?.key ?? "");
  }, [open, target]);

  // A rollup reads the columns of the table its relation links to.
  const relations = col.schema.filter((p) => p.type === "relation");
  const viaTo = relations.find((p) => p.key === via)?.to;
  useEffect(() => {
    if (!open || !viaTo) { setLinked(null); return; }
    let live = true;
    api<Collection>("collection", { collection: viaTo }).then((c) => { if (live) setLinked(c); }).catch(() => { if (live) setLinked(null); });
    return () => { live = false; };
  }, [open, viaTo]);
  const rollable = (linked?.schema ?? []).filter((p) => ROLL_FROM.includes(p.type));
  const rollSource = rollable.find((p) => p.key === rollProp);
  const rollChoices = [ROLLUP_SHOW, ...(rollSource ? calcGroups(rollSource).flat() : [])];
  const tables = allCollections(outline).filter((c) => !HIDDEN.has(c.area ?? "") && c.slug !== "scratch");
  const toName = to === col.slug ? col.name : tables.find((c) => c.slug === to)?.name ?? "";

  const { need, ask, clear, mark } = useNeed();
  // HORD-140: the relation's other side starts with a real name, Hord's suggestion, which Keith can change.
  const back = backName ?? (to === col.slug ? `${name.trim() || "Parent"} of` : col.name);
  // HORD-140: a column left unnamed takes its type's name, as Notion does: Select, then Select 2.
  const autoName = (t: string) => {
    const base = [...TYPES, ...LINK_TYPES].find((x) => x.type === t)?.label ?? "Column";
    const taken = new Set(col.schema.map((p) => p.name.toLowerCase()));
    let n = base, i = 2;
    while (taken.has(n.toLowerCase())) n = `${base} ${i++}`;
    return n;
  };

  const prop = mode?.kind === "edit" ? mode.prop : null;
  const live = prop ? col.schema.find((p) => p.key === prop.key) ?? prop : null; // its options as they stand now
  const insert = (side: "left" | "right") => { if (prop) { setMode({ kind: "add", beside: prop.key, side }); setName(""); setType("text"); setCheck(null); } };
  const canRetype = !!prop && TYPES.some((t) => t.type === prop.type);
  const optionList = () => options.split(/\n|,/).map((o) => o.trim()).filter(Boolean);

  async function run(body: Record<string, unknown>, done?: string, at?: string, stay = false) {
    setBusy(true);
    try {
      const out = await api("column", { collection: col.slug, ...body });
      if (out?.dry_run) { setBusy(false); return out; }
      await onChanged();
      if (stay) again(); else onOpenChange(false);
      if (done || out?.said) toast(out?.said ?? done); // HORD-146: Hord says what it did instead
      return out;
    } catch (e) { fail(e); setBusy(false); if (at) askAbout(at, e); }
  }
  // HORD-142: after a column is added the sheet stays open, cleared, for the next one; Done closes it.
  const nameBox = useRef<HTMLInputElement>(null);
  function again() {
    setName(""); setType("text"); setOptions(""); setFormula(""); setTo(""); setBoth(true); setBackName(null);
    setRollProp(""); setRollCalc("show"); setBusy(false); clear();
    requestAnimationFrame(() => nameBox.current?.focus());
  }
  // HORD-139: a refusal also shows beside the field that caused it, not only in the message at the foot.
  const askAbout = (at: string, e: unknown) => { const m = refusal(e); if (m) ask(at, m); };

  function add(e: FormEvent) {
    e.preventDefault();
    if (mode?.kind !== "add") return;
    if (type === "relation" && !to) return ask("col-rel-to", "Pick the table this column links to.");
    if (type === "rollup" && !rollProp) return ask("col-roll-prop", "Pick the column of the linked rows to show.");
    if (type === "formula" && !formula.trim()) return ask("col-formula", "Write the formula first. Press a column below to start.");
    const n = name.trim() || autoName(type);
    const at = mode.beside ? { beside: mode.beside, side: mode.side } : {};
    if (type === "relation") return void run({ op: "add", name: n, type, to, both, back_name: back.trim() || undefined, ...at },
      both ? `Added ${n}, linked both ways with ${toName}.` : `Added ${n}.`, "col-new-name", true);
    if (type === "rollup") return void run({ op: "add", name: n, type, via, prop: rollProp, calc: rollCalc, ...at }, `Added ${n}.`, "col-new-name", true);
    if (type === "formula") return void run({ op: "add", name: n, type, formula, ...at, view: view.id }, `Added ${n}.`, "col-formula", true);
    run({ op: "add", name: n, type, ...(WITH_OPTIONS.includes(type) ? { options: optionList() } : {}),
      ...(mode.beside ? { beside: mode.beside, side: mode.side } : {}), view: view.id }, `Added ${n}.`, "col-new-name", true);
  }

  function rename(e?: FormEvent) {
    e?.preventDefault();
    if (!prop) return;
    const n = name.trim();
    if (!n || n === prop.name) return;
    run({ op: "rename", key: prop.key, name: n }, `Renamed to ${n}.`, "col-name-input");
  }

  async function retype(t: string) {
    if (!prop || t === prop.type) { setCheck(null); return; }
    setType(t);
    const out = await run({ op: "retype", key: prop.key, type: t }, undefined, "edit-type");
    if (out) setCheck({ type: t, keep: out.keep, lose: out.lose, views: out.views });
  }

  const typeLabel = (t: string) => TYPES.find((x) => x.type === t)?.label ?? t;
  const typePicker = (current: string, pick: (t: string) => void, name: string, list = TYPES, off?: (t: string) => boolean) => (
    <div className="type-pick" role="radiogroup" aria-label={list === LINK_TYPES ? "Linked and worked out" : "Type"}>
      {list.map((t) => (
        <label key={t.type} className="type-opt">
          <input type="radio" name={name} value={t.type} checked={current === t.type} disabled={busy || !!off?.(t.type)} onChange={() => pick(t.type)} />
          <Icon name={t.icon} /><span>{t.label}</span>
        </label>
      ))}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="column" aria-describedby={undefined}>
        <div className="sheet-bar">
          {shaping ? <button type="button" className="icon-btn" id="opt-back" aria-label="Back to the column" onClick={() => setShaping(false)}><Icon name="arrow-left" /></button>
            : <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>}
          <SheetTitle className="crumb">{shaping && prop ? `${prop.name} options` : mode?.kind === "add" ? "New column" : "Column"}</SheetTitle>
        </div>
        {mode?.kind === "add" && (
          <form className="sheet-body col-form" onSubmit={add}>
            <label className="field"><span className="k">Name</span>
              <input id="col-new-name" ref={nameBox} value={name} autoFocus maxLength={60} {...mark("col-new-name")} onChange={(e) => { setName(e.target.value); clear(); }} placeholder={`e.g. Due date, or leave it as ${autoName(type)}`} /></label>
            <Need need={need} at="col-new-name" />
            <fieldset className="field" id="col-types"><legend className="k">Type</legend>
              {typePicker(type, setType, "new-type")}
              <span className="k sub">Linked and worked out</span>
              {typePicker(type, setType, "new-type", LINK_TYPES, (t) => t === "rollup" && !relations.length)}
              <p className="w" id="col-says">{type === "rollup" && !relations.length ? "A rollup reads through a relation. Add a relation column first."
                : SAYS[type]}{LINK_TYPES.some((t) => t.type === type) && !(type === "rollup" && !relations.length) ? " Can't be changed to another type later." : ""}</p>
            </fieldset>
            {type === "relation" && <>
              <label className="field"><span className="k">Links to</span>
                <select id="col-rel-to" value={to} {...mark("col-rel-to")} onChange={(e) => { setTo(e.target.value); clear(); }}>
                  <option value="">Pick a table</option>
                  <option value={col.slug}>This table ({col.name})</option>
                  {tables.filter((c) => c.slug !== col.slug).map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                </select></label>
              <Need need={need} at="col-rel-to" />
              {to && <label className="check-field"><input type="checkbox" id="col-rel-both" checked={both} onChange={(e) => setBoth(e.target.checked)} />
                <span>{to === col.slug ? "Show the other side as its own column" : `Show on ${toName} too`}</span></label>}
              {to && both && <label className="field"><span className="k">{to === col.slug ? "Other side's name" : `Name in ${toName}`}</span>
                <input id="col-rel-back" value={back} maxLength={60} onChange={(e) => setBackName(e.target.value)} /></label>}
            </>}
            {type === "rollup" && (relations.length ? <>
              <label className="field"><span className="k">Through</span>
                <select id="col-roll-via" value={via} onChange={(e) => { setVia(e.target.value); setRollProp(""); setRollCalc("show"); }}>
                  {relations.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                </select></label>
              <label className="field"><span className="k">Column of the linked rows</span>
                <select id="col-roll-prop" value={rollProp} {...mark("col-roll-prop")} onChange={(e) => { setRollProp(e.target.value); setRollCalc("show"); clear(); }}>
                  <option value="">{linked ? "Pick a column" : "Loading columns…"}</option>
                  {rollable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                </select></label>
              <Need need={need} at="col-roll-prop" />
              {rollSource && <label className="field"><span className="k">Show</span>
                <select id="col-roll-calc" value={rollCalc} onChange={(e) => setRollCalc(e.target.value)}>
                  {rollChoices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select></label>}
            </> : null)}
            {type === "formula" && <FormulaField value={formula} onChange={(v) => { setFormula(v); clear(); }} columns={col.schema.filter((p) => p.name !== name.trim())} id="col-formula"
              need={need} mark={mark} />}
            {WITH_OPTIONS.includes(type) && (
              <label className="field"><span className="k">Options, one a line (optional)</span>
                <textarea id="col-options" rows={4} value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Or add them later, from any cell" /></label>
            )}
            <div className="actions"><Button type="submit" id="col-add" disabled={busy || (type === "rollup" && !relations.length)}>Add column</Button>
              <SheetClose asChild><Button type="button" variant="secondary" id="col-done">Done</Button></SheetClose></div>
            {!mode.beside && hidden.length > 0 && (
              <details className="col-hidden" aria-label="Hidden in this view">
                <summary className="k">{hidden.length === 1 ? "1 column hidden in this view" : `${hidden.length} columns hidden in this view`}</summary>
                <ul className="list">
                  {hidden.map((p) => (
                    <li key={p.key}><button type="button" className="hit" disabled={busy}
                      onClick={() => run({ op: "show", key: p.key, view: view.id }, `${p.name} is showing again.`)}>
                      <Icon name="eye" /><span className="tx"><span className="t">{p.name}</span><span className="w">Show</span></span></button></li>
                  ))}
                </ul>
              </details>
            )}
          </form>
        )}
        {shaping && live && (
          <div className="sheet-body opt-sheet"><OptionEditor p={live} col={col} bare onColumn={() => { onChanged().catch(fail); }} /></div>
        )}
        {prop && !shaping && (
          <div className="sheet-body col-form">
            <form onSubmit={rename}>
              <label className="field"><span className="k">Name</span>
                <input id="col-name-input" value={name} maxLength={60} {...mark("col-name-input")} onChange={(e) => { setName(e.target.value); clear(); }} onBlur={() => rename()} /></label>
              <Need need={need} at="col-name-input" />
            </form>
            {/* HORD-53: what the column means, kept on leaving the field. */}
            <label className="field"><span className="k">Description</span>
              <textarea id="col-about-input" rows={2} value={about} maxLength={280} placeholder="What this column means"
                onChange={(e) => setAbout(e.target.value)}
                onBlur={() => { const t = about.trim(); if (t !== (prop.description ?? "")) run({ op: "describe", key: prop.key, description: t }, t ? `Described ${prop.name}.` : `Cleared ${prop.name}'s description.`); }} /></label>
            <fieldset className="field"><legend className="k">Type</legend>
              {canRetype ? typePicker(check?.type ?? prop.type, (t) => { clear(); retype(t); }, "edit-type") : <p className="w" id="col-auto">{AUTO[prop.type] ?? typeLabel(prop.type)}</p>}
            </fieldset>
            <Need need={need} at="edit-type" />
            {live && hasOptions(live) && !check && (
              <div className="field"><span className="k">Options</span>
                <button type="button" className="opt-go" id="col-options" onClick={() => setShaping(true)}>
                  <span className="opt-few">{(live.options ?? []).length ? live.options!.map((o) => <Pill key={o.name} tone={pillTone(col, live, o.name)}>{o.name}</Pill>) : "None yet"}</span>
                  <span className="do">Edit</span><Icon name="caret-right" />
                </button></div>
            )}
            {prop.type === "formula" && <>
              <FormulaField value={formula} onChange={(v) => { setFormula(v); clear(); }} columns={col.schema.filter((p) => p.key !== prop.key)} id="col-formula-edit"
                need={need} mark={mark} />
              <div className="actions"><Button type="button" id="col-formula-save" disabled={busy || (!!formula.trim() && formula.trim() === (prop.formula ?? ""))}
                onClick={() => formula.trim() ? run({ op: "formula", key: prop.key, formula }, `${prop.name} works from the new formula.`, "col-formula-edit")
                  : ask("col-formula-edit", "The formula is empty. Write one, or press a column below to start.")}>Save formula</Button></div>
            </>}
            {prop.type === "rollup" && linked && (() => {
              const src = linked.schema.find((p) => p.key === prop.prop);
              return src ? <label className="field"><span className="k">Reads {src.name} of {relations.find((p) => p.key === prop.via)?.name}; shows</span>
                <select id="col-roll-calc-edit" value={rollCalc} disabled={busy} onChange={(e) => { setRollCalc(e.target.value);
                  run({ op: "rollup", key: prop.key, calc: e.target.value }, `${prop.name} now shows ${calcLabel(e.target.value)?.toLowerCase()}.`); }}>
                  {[ROLLUP_SHOW, ...calcGroups(src).flat()].map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select></label> : null;
            })()}
            {check && (
              <div className="col-check" id="col-check" role="alert">
                <p>{check.keep === 1 ? "1 value carries over" : `${check.keep} values carry over`} as {typeLabel(check.type).toLowerCase()}.
                  {check.lose > 0 && <> <strong>{check.lose === 1 ? "1 value won't fit" : `${check.lose} values won't fit`}</strong> and will be cleared.</>}
                  {check.views && <> {check.views}</>}</p>
                <div className="actions">
                  <Button type="button" id="col-retype" disabled={busy}
                    onClick={() => run({ op: "retype", key: prop.key, type: check.type, confirm: true }, `${prop.name} is now ${typeLabel(check.type).toLowerCase()}.`)}>
                    {check.lose > 0 ? `Change type and clear ${check.lose}` : "Change type"}</Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => { setCheck(null); setType(prop.type); }}>Keep {typeLabel(prop.type).toLowerCase()}</Button>
                </div>
              </div>
            )}
            <ul className="list" aria-label="Column actions">
              <li><button type="button" className="hit" id="col-left" onClick={() => insert("left")}>
                <Icon name="arrow-line-left" /><span className="tx"><span className="t">Insert left</span></span></button></li>
              <li><button type="button" className="hit" id="col-right" onClick={() => insert("right")}>
                <Icon name="arrow-line-right" /><span className="tx"><span className="t">Insert right</span></span></button></li>
              {prop.type !== "title" && view.id !== "all" && <>
                <li><button type="button" className="hit" id="col-move-l" disabled={busy || moveAt(prop.key) <= 0}
                  onClick={() => run({ op: "move", key: prop.key, view: view.id, side: "left" }, `Moved ${prop.name} left.`)}>
                  <Icon name="arrow-left" /><span className="tx"><span className="t">Move left</span></span></button></li>
                <li><button type="button" className="hit" id="col-move-r" disabled={busy || moveAt(prop.key) >= order.length - 1}
                  onClick={() => run({ op: "move", key: prop.key, view: view.id, side: "right" }, `Moved ${prop.name} right.`)}>
                  <Icon name="arrow-right" /><span className="tx"><span className="t">Move right</span></span></button></li>
              </>}
              <li><IconSheet open={picking} onOpenChange={setPicking} target={{ collection: col.slug }} current={prop.icon ?? null} removeLabel="Use the type's icon"
                save={(icon) => api("column", { collection: col.slug, op: "icon", key: prop.key, icon })} onPicked={() => { onChanged(); onOpenChange(false); }}
                trigger={<button type="button" className="hit" id="col-pick-icon" disabled={busy}><Icon name={typeIcon(prop)} /><span className="tx"><span className="t">{prop.icon ? "Change icon" : "Choose an icon"}</span></span></button>} /></li>
              {prop.type !== "title" && <li><button type="button" className="hit" id="col-infobox" disabled={busy}
                onClick={() => run({ op: "infobox", key: prop.key, on: !prop.infobox }, prop.infobox ? `${prop.name} is back with the other properties.` : `${prop.name} shows in each row's infobox.`)}>
                <Icon name="identification-card" /><span className="tx"><span className="t">{prop.infobox ? "Take out of the infobox" : "Show in the infobox"}</span></span></button></li>}
              {view.id !== "all" && (() => {
                const wrap = prop.type === "title" ? !view.config?.title_line : !!view.config?.wrap?.includes(prop.key); // HORD-55; titles wrap by default
                return <li><button type="button" className="hit" id="col-wrap" disabled={busy}
                  onClick={() => run({ op: "wrap", key: prop.key, view: view.id, on: !wrap }, wrap ? `${prop.name} keeps to one line.` : `${prop.name} wraps in this view.`)}>
                  <Icon name={wrap ? "text-align-justify" : "arrows-in-line-horizontal"} /><span className="tx"><span className="t">{wrap ? "Keep to one line" : "Wrap text"}</span></span></button></li>;
              })()}
              {prop.type !== "title" && (
                <li><button type="button" className="hit" id="col-hide" disabled={busy}
                  onClick={() => run({ op: "hide", key: prop.key, view: view.id }, `${prop.name} is hidden in this view. Show it again from Properties.`)}>
                  <Icon name="eye-slash" /><span className="tx"><span className="t">Hide in this view</span></span></button></li>
              )}
              {prop.type !== "title" && (
                <li><button type="button" className="hit" id="col-delete" disabled={busy}
                  onClick={async () => { setBusy(true); try { await deleteColumn(col, prop, onChanged, toast); onOpenChange(false); } catch (e) { fail(e); setBusy(false); } }}>
                  <Icon name="trash" /><span className="tx"><span className="t">Delete column</span><span className="w">For every view. Undo is in the message that follows.</span></span></button></li>
              )}
            </ul>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

// HORD-105: where a formula is written. A column's name goes in as prop("Name") at the caret; the functions are listed.
function FormulaField({ value, onChange, columns, id, need, mark }: { value: string; onChange: (v: string) => void; columns: PropDef[]; id: string;
  need: ReturnType<typeof useNeed>["need"]; mark: ReturnType<typeof useNeed>["mark"] }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const put = (name: string) => {
    const t = box.current, bit = `prop("${name}")`;
    if (!t) { onChange(value + bit); return; }
    const a = t.selectionStart, b = t.selectionEnd;
    onChange(value.slice(0, a) + bit + value.slice(b));
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(a + bit.length, a + bit.length); });
  };
  return (
    <div className="field formula-field">
      <label className="k" htmlFor={id}>Formula</label>
      <textarea ref={box} id={id} rows={3} value={value} spellCheck={false} maxLength={2000} onChange={(e) => onChange(e.target.value)}
        placeholder={'e.g. prop("Demand") + prop("Gap")'} {...mark(id)} />
      <Need need={need} at={id} />
      <p className="w">Press a column to add it.</p>
      <div className="formula-cols">{columns.map((p) => (
        <button type="button" key={p.key} className="chip" onClick={() => put(p.name)}>{p.name}</button>))}</div>
      <p className="w">Works with + − × ÷ (as * and /), mod, ==, &lt;, &gt;, and, or, and if(test, then, otherwise), ifs, round, floor,
        ceil, abs, min, max, sum, lower, upper, length, contains, replaceAll, test, empty, join and concat. Text goes in quotes.</p>
    </div>
  );
}
