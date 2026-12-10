// Shape a table's columns from its header (HORD-4): add one (at the end or beside another), rename, change its type,
// hide it from this view or show a hidden one again. A type change first shows how many values carry over and how many
// won't fit; those are cleared only once Keith confirms.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { Collection, PropDef, View } from "@/lib/types";
import { Icon } from "./icons";
import { IconSheet } from "./IconSheet";
import { typeIcon } from "./ColumnMenu";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export const TYPES: { type: string; label: string; icon: string }[] = [
  { type: "text", label: "Text", icon: "text-t" },
  { type: "number", label: "Number", icon: "hash" },
  { type: "select", label: "Select", icon: "caret-circle-down" },
  { type: "multi_select", label: "Tags", icon: "tag" },
  { type: "checkbox", label: "Tickbox", icon: "check-square" },
  { type: "date", label: "Date", icon: "calendar-blank" },
  { type: "url", label: "Link", icon: "link" },
];
const WITH_OPTIONS = ["select", "multi_select"];
const AUTO: Record<string, string> = {
  title: "The row's title", status: "Status", created_time: "Set when kept", last_edited_time: "Set when changed",
  product: "Worked out from other columns", unique_id: "Numbered automatically",
};

export type ColumnTarget = { kind: "edit"; prop: PropDef; retype?: { type: string; keep: number; lose: number } } | { kind: "add"; beside?: string; side?: "left" | "right" };

export function ColumnSheet({ open, onOpenChange, col, view, target, hidden, order, onChanged }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View; target: ColumnTarget | null;
  hidden: PropDef[]; order: string[]; onChanged: () => Promise<void>;
}) {
  const moveAt = (k: string) => { const i = order.indexOf(k); return i < 0 ? -1 : i; };
  const { toast, fail } = useApp();
  const [mode, setMode] = useState<ColumnTarget | null>(target);
  const [name, setName] = useState("");
  const [type, setType] = useState("text");
  const [options, setOptions] = useState("");
  const [about, setAbout] = useState("");
  const [check, setCheck] = useState<{ type: string; keep: number; lose: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false); // HORD-62

  useEffect(() => {
    if (!open) return;
    setMode(target);
    setName(target?.kind === "edit" ? target.prop.name : "");
    setType(target?.kind === "edit" ? target.prop.type : "text");
    setAbout(target?.kind === "edit" ? target.prop.description ?? "" : "");
    setOptions(""); setCheck(target?.kind === "edit" ? target.retype ?? null : null); setBusy(false);
  }, [open, target]);

  const prop = mode?.kind === "edit" ? mode.prop : null;
  const insert = (side: "left" | "right") => { if (prop) { setMode({ kind: "add", beside: prop.key, side }); setName(""); setType("text"); setCheck(null); } };
  const canRetype = !!prop && TYPES.some((t) => t.type === prop.type);
  const optionList = () => options.split(/\n|,/).map((o) => o.trim()).filter(Boolean);

  async function run(body: Record<string, unknown>, done?: string) {
    setBusy(true);
    try {
      const out = await api("column", { collection: col.slug, ...body });
      if (out?.dry_run) { setBusy(false); return out; }
      await onChanged();
      onOpenChange(false);
      if (done) toast(done);
      return out;
    } catch (e) { fail(e); setBusy(false); }
  }

  function add(e: FormEvent) {
    e.preventDefault();
    if (mode?.kind !== "add") return;
    const n = name.trim();
    if (!n) return;
    run({ op: "add", name: n, type, ...(WITH_OPTIONS.includes(type) ? { options: optionList() } : {}),
      ...(mode.beside ? { beside: mode.beside, side: mode.side } : {}), view: view.id }, `Added ${n}.`);
  }

  function rename(e?: FormEvent) {
    e?.preventDefault();
    if (!prop) return;
    const n = name.trim();
    if (!n || n === prop.name) return;
    run({ op: "rename", key: prop.key, name: n }, `Renamed to ${n}.`);
  }

  async function retype(t: string) {
    if (!prop || t === prop.type) { setCheck(null); return; }
    setType(t);
    const out = await run({ op: "retype", key: prop.key, type: t });
    if (out) setCheck({ type: t, keep: out.keep, lose: out.lose });
  }

  const typeLabel = (t: string) => TYPES.find((x) => x.type === t)?.label ?? t;
  const typePicker = (current: string, pick: (t: string) => void, name: string) => (
    <div className="type-pick" role="radiogroup" aria-label="Type">
      {TYPES.map((t) => (
        <label key={t.type} className="type-opt">
          <input type="radio" name={name} value={t.type} checked={current === t.type} disabled={busy} onChange={() => pick(t.type)} />
          <Icon name={t.icon} /><span>{t.label}</span>
        </label>
      ))}
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="column" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">{mode?.kind === "add" ? "New column" : "Column"}</SheetTitle>
        </div>
        {mode?.kind === "add" && (
          <form className="sheet-body col-form" onSubmit={add}>
            <label className="field"><span className="k">Name</span>
              <input id="col-new-name" value={name} autoFocus maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Due date" /></label>
            <fieldset className="field"><legend className="k">Type</legend>{typePicker(type, setType, "new-type")}</fieldset>
            {WITH_OPTIONS.includes(type) && (
              <label className="field"><span className="k">Options, one a line</span>
                <textarea id="col-options" rows={4} value={options} onChange={(e) => setOptions(e.target.value)} placeholder={"Small\nMedium\nLarge"} /></label>
            )}
            <div className="actions"><Button type="submit" id="col-add" disabled={busy || !name.trim() || (WITH_OPTIONS.includes(type) && !optionList().length)}>Add column</Button></div>
            {!mode.beside && hidden.length > 0 && (
              <section aria-label="Hidden in this view">
                <h2 className="k">Hidden in this view</h2>
                <ul className="list">
                  {hidden.map((p) => (
                    <li key={p.key}><button type="button" className="hit" disabled={busy}
                      onClick={() => run({ op: "show", key: p.key, view: view.id }, `${p.name} is showing again.`)}>
                      <Icon name="eye" /><span className="tx"><span className="t">{p.name}</span><span className="w">Show</span></span></button></li>
                  ))}
                </ul>
              </section>
            )}
          </form>
        )}
        {prop && (
          <div className="sheet-body col-form">
            <form onSubmit={rename}>
              <label className="field"><span className="k">Name</span>
                <input id="col-name-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={() => rename()} /></label>
            </form>
            {/* HORD-53: what the column means, kept on leaving the field. */}
            <label className="field"><span className="k">Description</span>
              <textarea id="col-about-input" rows={2} value={about} maxLength={280} placeholder="What this column means"
                onChange={(e) => setAbout(e.target.value)}
                onBlur={() => { const t = about.trim(); if (t !== (prop.description ?? "")) run({ op: "describe", key: prop.key, description: t }, t ? `Described ${prop.name}.` : `Cleared ${prop.name}'s description.`); }} /></label>
            <fieldset className="field"><legend className="k">Type</legend>
              {canRetype ? typePicker(check?.type ?? prop.type, retype, "edit-type") : <p className="w" id="col-auto">{AUTO[prop.type] ?? typeLabel(prop.type)}</p>}
            </fieldset>
            {check && (
              <div className="col-check" id="col-check" role="alert">
                <p>{check.keep === 1 ? "1 value carries over" : `${check.keep} values carry over`} as {typeLabel(check.type).toLowerCase()}.
                  {check.lose > 0 && <> <strong>{check.lose === 1 ? "1 value won't fit" : `${check.lose} values won't fit`}</strong> and will be cleared.</>}</p>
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
              {prop.type !== "title" && view.id !== "all" && (() => {
                const wrap = !!view.config?.wrap?.includes(prop.key); // HORD-55
                return <li><button type="button" className="hit" id="col-wrap" disabled={busy}
                  onClick={() => run({ op: "wrap", key: prop.key, view: view.id, on: !wrap }, wrap ? `${prop.name} keeps to one line.` : `${prop.name} wraps in this view.`)}>
                  <Icon name={wrap ? "text-align-justify" : "arrows-in-line-horizontal"} /><span className="tx"><span className="t">{wrap ? "Keep to one line" : "Wrap text"}</span></span></button></li>;
              })()}
              {prop.type !== "title" && (
                <li><button type="button" className="hit" id="col-hide" disabled={busy}
                  onClick={() => run({ op: "hide", key: prop.key, view: view.id }, `${prop.name} is hidden in this view. Show it again from Properties.`)}>
                  <Icon name="eye-slash" /><span className="tx"><span className="t">Hide in this view</span></span></button></li>
              )}
            </ul>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
