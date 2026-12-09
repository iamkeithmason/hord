// Properties (HORD-32): every column of the table in one popover beside the views, each with an eye to show or hide
// it in this view and a handle to drag it into a new place (HORD-28). The title always shows and stays first.
import { useState, type DragEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { moveBefore, reorder } from "@/lib/order";
import type { Collection, PropDef, View } from "@/lib/types";
import { typeIcon } from "./ColumnMenu";
import { Icon } from "./icons";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Tip } from "./ui/tooltip";

export function PropertiesPopover({ col, view, shown, hidden, onChanged }: {
  col: Collection; view: View; shown: PropDef[]; hidden: PropDef[]; onChanged: () => Promise<void>;
}) {
  const { toast, fail } = useApp();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const keys = shown.map((p) => p.key);
  const full: string[] = view.config?.columns ?? col.schema.map((p) => p.key);

  // Every change here can be taken back from its toast (HORD-36): the view's columns go back as they were.
  const col0 = [...full];
  const call = (body: Record<string, unknown>) => api("column", { collection: col.slug, view: view.id, ...body });
  async function run(body: Record<string, unknown>, done: string, undo: () => Promise<unknown>) {
    setBusy(true);
    const go = async () => { await call(body); await onChanged(); toast(done, { undo }); };
    try { await go(); } catch (e) { fail(e, go); } finally { setBusy(false); }
  }
  const back = () => call({ op: "order", columns: col0 });
  const drop = (e: DragEvent, before: string | null) => {
    e.preventDefault();
    const key = dragging; setDragging(null); setOver(null);
    if (!key || key === before) return;
    const next = moveBefore(keys, key, before);
    if (next.join() !== keys.join()) run({ op: "order", columns: reorder(full, keys, next) }, "Columns reordered.", back);
  };

  return (
    <Popover>
      <Tip label="Properties"><PopoverTrigger asChild>
        <button type="button" className="view-tool" id="props-btn" aria-label="Properties: show, hide and order columns"><Icon name="list-checks" /></button>
      </PopoverTrigger></Tip>
      <PopoverContent id="props" className="props-pop" align="end" aria-label="Properties">
        <h3 className="k">Shown in {view.name}</h3>
        <ul className="props-list" onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, null)}>
          {shown.map((p) => (
            <li key={p.key} draggable={!busy} className={`${dragging === p.key ? "dragging" : ""}${over === p.key ? " over" : ""}`}
              onDragStart={(e) => { setDragging(p.key); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", p.key); }}
              onDragEnd={() => { setDragging(null); setOver(null); }}
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(p.key); }}
              onDrop={(e) => { e.stopPropagation(); drop(e, p.key); }}>
              <Icon name="dots-six-vertical" className="grip" /><Icon name={typeIcon(p)} /><span className="lbl">{p.name}</span>
              <button type="button" className="icon-btn" aria-label={`Hide ${p.name}`} disabled={busy}
                onClick={() => run({ op: "hide", key: p.key }, `${p.name} is hidden in this view.`, async () => { await call({ op: "show", key: p.key }); await back(); })}><Icon name="eye" /></button>
            </li>
          ))}
        </ul>
        {hidden.length > 0 && <>
          <h3 className="k">Hidden</h3>
          <ul className="props-list">
            {hidden.map((p) => (
              <li key={p.key} className="off"><span className="grip" /><Icon name={typeIcon(p)} /><span className="lbl">{p.name}</span>
                <button type="button" className="icon-btn" aria-label={`Show ${p.name}`} disabled={busy}
                  onClick={() => run({ op: "show", key: p.key }, `${p.name} is showing again.`, () => call({ op: "hide", key: p.key }))}><Icon name="eye-slash" /></button></li>
            ))}
          </ul>
        </>}
        <p className="w">Drag a column to move it; headers drag too.</p>
      </PopoverContent>
    </Popover>
  );
}
