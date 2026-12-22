// Name a view, show it as a table, a board, a calendar or a gallery (HORD-22), and group it (HORD-18; a gallery too) or place it by a date (HORD-59). A new view starts here too. Filters and sorts
// live in the chips under the views (HORD-33), which apply at once.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { canGroup, groupProp } from "@/lib/model";
import type { Collection, View } from "@/lib/types";
import { Icon, viewIcon } from "./icons";
import { Need, refusal, useNeed } from "./Need";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export function ViewSheet({ open, onOpenChange, col, view, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View | null; onSaved: (viewId: string) => Promise<void>;
}) {
  const { toast, fail } = useApp();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<View["kind"]>("table");
  const [dateBy, setDateBy] = useState("");
  const [coverBy, setCoverBy] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [freeze, setFreeze] = useState(false);
  const [busy, setBusy] = useState(false);
  const { need, ask, clear, mark } = useNeed(); // HORD-140
  const groupable = col.schema.filter((p) => canGroup(p, kind));
  const dated = col.schema.filter((p) => p.type === "date");
  const date = dated.some((p) => p.key === dateBy) ? dateBy : dated[0]?.key ?? "";
  const pictured = col.schema.filter((p) => p.type === "image" || p.type === "url");
  const cover = pictured.some((p) => p.key === coverBy) ? coverBy : (pictured.find((p) => p.type === "image") ?? pictured[0])?.key ?? "";
  const group = groupable.some((p) => p.key === groupBy) ? groupBy : "";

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
    setBusy(false); clear();
  }, [open, view]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return ask("view-name", "Give the view a name.");
    setBusy(true);
    try {
      const body = kind === "calendar"
        ? { collection: col.slug, name: name.trim(), kind, date_by: date }
        : kind === "gallery"
        ? { collection: col.slug, name: name.trim(), kind, cover: cover || null, group_by: group || null }
        : { collection: col.slug, name: name.trim(), kind, group_by: group || (kind === "board" ? groupable[0]?.key : null), ...(kind === "table" ? { freeze_title: freeze } : {}) };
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

          {kind === "gallery" && <label className="field"><span className="k">Pictures from</span>
            {pictured.length
              ? <select id="view-cover" value={cover} onChange={(e) => setCoverBy(e.target.value)}>
                  {pictured.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
                </select>
              : <p className="w" id="view-cover-none">Add an image column, then each card shows the picture its link points at.</p>}</label>}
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
          {kind === "table" && <label className="check-field"><input type="checkbox" id="view-freeze" checked={freeze} onChange={(e) => setFreeze(e.target.checked)} />
            Keep the title column in place when the table swipes sideways</label>}

          <div className="actions"><Button type="submit" id="view-save" disabled={busy}>{view ? "Save view" : "Add view"}</Button></div>
          {view && <p className="w">Filter and order rows from the chips under the views; show or hide columns from Properties.</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
