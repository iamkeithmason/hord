// Name a view, show it as a table, a board, a calendar or a gallery (HORD-22), and group it (HORD-18; a gallery too) or place it by a date (HORD-59). A new view starts here too. Filters and sorts
// live in the chips under the views (HORD-33), which apply at once.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { canGroup, cardProps, coverProp, groupProp } from "@/lib/model";
import { moveBefore } from "@/lib/order";
import type { Collection, View } from "@/lib/types";
import { typeIcon } from "./ColumnMenu";
import { Icon, viewIcon } from "./icons";
import { Need, refusal, useNeed } from "./Need";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

const SIZES = [["small", "Small"], ["medium", "Medium"], ["large", "Large"]] as const;

export function ViewSheet({ open, onOpenChange, col, view, onSaved, sample }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View | null; onSaved: (viewId: string) => Promise<void>; sample?: (v: View) => ReactNode;
}) {
  const { toast, fail } = useApp();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<View["kind"]>("table");
  const [dateBy, setDateBy] = useState("");
  const [coverBy, setCoverBy] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [freeze, setFreeze] = useState(false);
  const [show, setShow] = useState<string[] | null>(null); // null: the values Hord picks
  const [size, setSize] = useState<"small" | "medium" | "large">("medium");
  const [busy, setBusy] = useState(false);
  const { need, ask, clear, mark } = useNeed(); // HORD-140
  const groupable = col.schema.filter((p) => canGroup(p, kind));
  const dated = col.schema.filter((p) => p.type === "date");
  const date = dated.some((p) => p.key === dateBy) ? dateBy : dated[0]?.key ?? "";
  const pictured = col.schema.filter((p) => p.type === "image" || p.type === "url");
  const group0 = groupable.some((p) => p.key === groupBy) ? groupBy : "";
  const group = kind === "board" ? group0 || (groupable[0]?.key ?? "") : group0;
  // Cards (HORD-149): the picture, size and values a board's or a gallery's cards take.
  const carded = kind === "board" || kind === "gallery";
  const cover = pictured.some((p) => p.key === coverBy) || coverBy === ":none" || coverBy === ":text" ? coverBy
    : (kind === "gallery" && coverProp(col, { id: "", name: "", kind, config: {} })?.key) || ":none";
  const draft = { id: view?.id ?? "new", name, kind, config: { ...(view?.config ?? {}), group_by: group || null, cover, card_show: show ?? undefined, card_size: size === "medium" ? undefined : size } } as View;
  const on = cardProps(col, draft);
  const off = col.schema.filter((p) => p.type !== "title" && p.type !== "image" && !on.includes(p));
  const keys = on.map((p) => p.key);
  const sized = kind === "board" || cover !== ":none"; // text cards size their words instead

  useEffect(() => {
    if (!open) return;
    const cfg = view?.config ?? {};
    setName(view?.name ?? (col.views.some((v) => v.name === "Table") ? `View ${col.views.length + 1}` : "Table"));
    setKind(view?.kind ?? "table");
    // What the view groups by now, which may be its status without a group_by set (HORD-92: it showed "No grouping").
    setGroupBy(view ? groupProp(col, view)?.key ?? "" : "");
    setFreeze(!!cfg.freeze_title);
    setDateBy(cfg.date_by ?? "");
    setCoverBy(cfg.cover ?? "");
    setSize(cfg.card_size ?? "medium");
    setShow(cfg.card_show ?? null);
    setBusy(false); clear();
  }, [open, view]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return ask("view-name", "Give the view a name.");
    setBusy(true);
    try {
      // A picture nobody chose stays unsaid, so an image column added later is picked up.
      const cards = { cover: cover === ":none" && coverBy !== ":none" ? null : cover, card_show: show, card_size: size };
      const body = kind === "calendar"
        ? { collection: col.slug, name: name.trim(), kind, date_by: date }
        : kind === "gallery"
        ? { collection: col.slug, name: name.trim(), kind, group_by: group || null, ...cards }
        : { collection: col.slug, name: name.trim(), kind, group_by: group || (kind === "board" ? undefined : null), ...(kind === "table" ? { freeze_title: freeze } : cards) };
      const out = await api<View>("view", view ? { op: "update", view: view.id, ...body } : { op: "create", ...body });
      await onSaved(out.id);
      onOpenChange(false);
      toast((out as View & { said?: string }).said ?? (view ? `Saved ${out.name}.` : `Added ${out.name}.`)); // HORD-146
    } catch (err) { fail(err); setBusy(false); const m = refusal(err); if (m) ask("view-name", m); }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="view-sheet" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">{view ? "View" : "New view"}</SheetTitle>
        </div>
        <form className="sheet-body col-form" onSubmit={save}>
          <label className="field"><span className="k">Name</span>
            <input id="view-name" value={name} maxLength={40} onChange={(e) => { setName(e.target.value); clear(); }} placeholder="e.g. This week" {...mark("view-name")} /></label>
          <Need need={need} at="view-name" />
          <fieldset className="field"><legend className="k">Show as</legend>
            <div className="type-pick" role="radiogroup" aria-label="Show as">
              {(["table", "board", "calendar", "gallery"] as const).map((k) => (
                <label key={k} className="type-opt"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  <Icon name={viewIcon(k)} /><span>{k === "board" ? "Board" : k === "calendar" ? "Calendar" : k === "gallery" ? "Gallery" : "Table"}</span></label>
              ))}
            </div>
          </fieldset>

          {kind === "calendar"
            ? <label className="field"><span className="k">Place rows by</span>
                {dated.length
                  ? <select id="view-date" value={date} onChange={(e) => setDateBy(e.target.value)}>
                      {dated.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                    </select>
                  : <p className="w" id="view-date-none">This table has no date column yet, so Hord will add one called Date.</p>}</label>
            : kind === "board" && !groupable.length
            ? <p className="w" id="view-group-none">This table has no status or select column yet, so Hord will add Status (To do, Doing, Done) to sort cards by.</p>
            : <label className="field"><span className="k">Group by</span>
                <select id="view-group" value={group} onChange={(e) => setGroupBy(e.target.value)}>
                  {kind !== "board" && <option value="">No grouping</option>}
                  {groupable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                </select></label>}
          {carded && <section className="card-set" aria-labelledby="card-set-h">
            <h3 id="card-set-h">Cards</h3>
            <label className="field"><span className="k">Picture</span>
              <select id="view-cover" value={cover} onChange={(e) => setCoverBy(e.target.value)}>
                <option value=":none">No picture</option>
                {pictured.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                <option value=":text">First picture in the row's text</option>
              </select></label>
            {cover === ":text" && view?.config?.cover !== ":text" && <p className="w">Pictures from the text show once you save.</p>}
            {sized && <fieldset className="field"><legend className="k">Size</legend>
              <div className="type-pick" role="radiogroup" aria-label="Card size">
                {SIZES.map(([k, label]) => <label key={k} className="type-opt"><input type="radio" name="card-size" value={k} checked={size === k} onChange={() => setSize(k)} /><span>{label}</span></label>)}
              </div></fieldset>}
            {sample?.(draft)}
            <div className="field"><span className="k" id="card-on">On each card</span>
              <ul className="props-list card-props" aria-labelledby="card-on">
                <li><Icon name="text-aa" /><span className="lbl">{col.schema.find((p) => p.type === "title")?.name}</span><span className="always">Always</span></li>
                {on.map((p, i) => <li key={p.key} data-key={p.key}><Icon name={typeIcon(p)} /><span className="lbl">{p.name}</span>
                  {i > 0 && <button type="button" className="icon-btn" aria-label={`Move ${p.name} up`} onClick={() => setShow(moveBefore(keys, p.key, keys[i - 1]))}><Icon name="arrow-up" /></button>}
                  <button type="button" className="icon-btn" aria-label={`Hide ${p.name}`} onClick={() => setShow(keys.filter((k) => k !== p.key))}><Icon name="eye" /></button></li>)}
              </ul></div>
            {off.length > 0 && <div className="field"><span className="k" id="card-off">Hidden</span>
              <ul className="props-list card-props" aria-labelledby="card-off">
                {off.map((p) => <li key={p.key} data-key={p.key} className="off"><Icon name={typeIcon(p)} /><span className="lbl">{p.name}</span>
                  <button type="button" className="icon-btn" aria-label={`Show ${p.name}`} onClick={() => setShow([...keys, p.key])}><Icon name="eye-slash" /></button></li>)}
              </ul></div>}
          </section>}
          {kind === "table" && <label className="check-field"><input type="checkbox" id="view-freeze" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
            Keep the title column in place when the table swipes sideways</label>}

          <div className="actions"><Button type="submit" id="view-save" disabled={busy}>{view ? "Save view" : "Add view"}</Button></div>
          {view && <p className="w">Filter and order rows from the chips under the views{carded ? "." : "; show or hide columns from Properties."}</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
