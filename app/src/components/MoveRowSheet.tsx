// Move a row, or several ticked rows (HORD-58), to another table (HORD-54). Values go to the column of the same name
// when they fit; Keith sees first which won't, and they are dropped only after his yes (his rule: only lossy steps ask
// first). Undo puts each row back as it was.
import { useState } from "react";
import { api } from "@/lib/api";
import { HIDDEN, useApp } from "@/lib/app";
import { rowChanged } from "@/lib/rows";
import type { Collection, Rec } from "@/lib/types";
import { Icon, Stone } from "./icons";
import { Button } from "./ui/button";
import { eachRow } from "./BulkSetSheet";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

type Drop = { name: string; value: unknown; row?: string };
const shown = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v === true ? "ticked" : String(v));

export function MoveRowSheet({ rows, col, open, onOpenChange, before, onMoved }: {
  rows: Rec[]; col: Collection; open: boolean; onOpenChange: (o: boolean) => void; before?: () => Promise<boolean>; onMoved?: () => void;
}) {
  const one = rows.length === 1 ? rows[0] : null;
  const what = one ? one.title : `${rows.length} rows`;
  const { outline, toast, fail } = useApp();
  const [check, setCheck] = useState<{ to: string; name: string; drop: Drop[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = [
    ...(outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug)).map((a) => ({ key: a.slug, name: a.name, tables: a.collections })),
    { key: "", name: "Outside the areas", tables: outline?.loose ?? [] },
  ].map((g) => ({ ...g, tables: g.tables.filter((t) => t.slug !== col.slug) })).filter((g) => g.tables.length);

  const close = (o: boolean) => { onOpenChange(o); if (!o) setCheck(null); };

  async function move(to: string, name: string) {
    setBusy(true);
    const back: { rec: Rec; from: any }[] = [];
    try {
      await eachRow(rows, async (rec) => {
        const out: any = await api("move_row", { id: rec.id, to, confirm: true });
        back.push({ rec, from: out.from });
      });
      close(false);
      onMoved?.();
      rowChanged({ ...rows[0], collection: col.slug }, true);
      toast(`Moved ${what} to ${name}.`, { undo: async () => {
        await eachRow(back, (b) => api("move_row", { id: b.rec.id, to: b.from.collection, props: b.from.props, num: b.from.num, confirm: true }));
        rowChanged({ ...rows[0], collection: col.slug }, true);
      } });
    } catch (e) {
      if (back.length) rowChanged({ ...rows[0], collection: col.slug }, true);
      fail(e, () => move(to, name));
    } finally { setBusy(false); }
  }

  // A dry run for each row first: what won't fit, counted by column.
  async function pick(to: string, name: string) {
    setBusy(true);
    try {
      // An open row keeps its last words first. If it can't, the sheet closes, so its bar can say why.
      if (before && !(await before())) { setBusy(false); close(false); return; }
      const drop: Drop[] = [];
      await eachRow(rows, async (rec) => {
        const out: any = await api("move_row", { id: rec.id, to });
        drop.push(...out.drop.map((d: Drop) => (one ? d : { ...d, row: rec.title })));
      });
      setBusy(false);
      if (!drop.length) await move(to, name);
      else setCheck({ to, name, drop });
    } catch (e) { setBusy(false); fail(e, () => pick(to, name)); }
  }

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent side="right" id="move-row" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">Move {what} to</SheetTitle>
        </div>
        <div className="sheet-body col-form">
          {check ? (
            <div className="col-check" id="move-check" role="alert">
              <p>{check.drop.length === 1 ? "1 value won't fit" : `${check.drop.length} values won't fit`} in {check.name} and will be dropped:</p>
              <ul className="drop-list">{check.drop.map((d, i) => <li key={i}>{d.row && <>{d.row}, </>}<strong>{d.name}</strong>: {shown(d.value)}</li>)}</ul>
              <div className="actions">
                <Button type="button" id="move-row-go" disabled={busy} onClick={() => move(check.to, check.name)}>
                  Move and drop {check.drop.length}</Button>
                <Button type="button" variant="secondary" disabled={busy} onClick={() => setCheck(null)}>Pick another table</Button>
              </div>
            </div>
          ) : groups.length ? groups.map((g) => (
            <section key={g.key} aria-label={g.name}>
              <h3 className="k">{g.name}</h3>
              <ul className="list">
                {g.tables.map((t) => (
                  <li key={t.slug}><button type="button" className="hit" id={`move-to-${t.slug}`} disabled={busy} onClick={() => pick(t.slug, t.name)}>
                    <Stone name={t.icon} /><span className="tx"><span className="t">{t.name}</span></span></button></li>
                ))}
              </ul>
            </section>
          )) : <p className="w">There's no other table to move it to yet.</p>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
