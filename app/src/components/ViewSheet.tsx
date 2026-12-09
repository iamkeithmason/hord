// Name a view, show it as a table or a board, and group it (HORD-18). A new view starts here too. Filters and sorts
// live in the chips under the views (HORD-33), which apply at once.
import { useEffect, useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { canGroup } from "@/lib/model";
import type { Collection, View } from "@/lib/types";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

export function ViewSheet({ open, onOpenChange, col, view, onSaved }: {
  open: boolean; onOpenChange: (o: boolean) => void; col: Collection; view: View | null; onSaved: (viewId: string) => Promise<void>;
}) {
  const { toast, fail } = useApp();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"table" | "board">("table");
  const [groupBy, setGroupBy] = useState("");
  const [busy, setBusy] = useState(false);
  const groupable = col.schema.filter((p) => canGroup(p, kind));
  const group = groupable.some((p) => p.key === groupBy) ? groupBy : "";

  useEffect(() => {
    if (!open) return;
    const cfg = view?.config ?? {};
    setName(view?.name ?? (col.views.some((v) => v.name === "Table") ? `View ${col.views.length + 1}` : "Table"));
    setKind(view?.kind ?? "table");
    setGroupBy(cfg.group_by ?? "");
    setBusy(false);
  }, [open, view]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (kind === "board" && !groupable.length) { toast("A board needs a status or select column. Add one first."); return; }
    setBusy(true);
    try {
      const body = { collection: col.slug, name: name.trim(), kind, group_by: group || (kind === "board" ? groupable[0]?.key : null) };
      const out = await api<View>("view", view ? { op: "update", view: view.id, ...body } : { op: "create", ...body });
      await onSaved(out.id);
      onOpenChange(false);
      toast(view ? `Saved ${out.name}.` : `Added ${out.name}.`);
    } catch (err) { fail(err); setBusy(false); }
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
            <input id="view-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <fieldset className="field"><legend className="k">Show as</legend>
            <div className="type-pick" role="radiogroup" aria-label="Show as">
              {(["table", "board"] as const).map((k) => (
                <label key={k} className="type-opt"><input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  <Icon name={k === "board" ? "kanban" : "table"} /><span>{k === "board" ? "Board" : "Table"}</span></label>
              ))}
            </div>
          </fieldset>

          <label className="field"><span className="k">Group by</span>
            <select id="view-group" value={group} onChange={(e) => setGroupBy(e.target.value)}>
              {kind === "table" && <option value="">No grouping</option>}
              {groupable.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
            </select></label>

          <div className="actions"><Button type="submit" id="view-save" disabled={busy || !name.trim()}>{view ? "Save view" : "Add view"}</Button></div>
          {view && <p className="w">Filter and order rows from the chips under the views; show or hide columns from Properties.</p>}
        </form>
      </SheetContent>
    </Sheet>
  );
}
