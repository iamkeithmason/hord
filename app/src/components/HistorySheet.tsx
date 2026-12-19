// HORD-113: a page's or row's earlier versions. Hord keeps the text as it stood before each spell of writing (the last
// 50); Keith reads one and puts it back. Restoring keeps the text it replaces as a version too, so Undo can bring it back.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { stamp } from "@/lib/dates";
import { Icon } from "./icons";
import { Md } from "./Md";
import { Button } from "./ui/button";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

type Version = { id: string; title: string; saved_at: string; chars: number };
type Full = Version & { body: string };

const size = (chars: number) => (chars === 0 ? "No text" : chars < 600 ? "A few lines" : `About ${Math.max(1, Math.round(chars / 6 / 50) * 50).toLocaleString("en-GB")} words`);

/** Puts a version back and offers Undo, which restores the text the restore replaced (now the newest version). */
export async function restore<T>(id: string, version: string, toast: ReturnType<typeof useApp>["toast"], done: (out: T) => void) {
  const out = await api<T>("restore_version", { id, version });
  done(out);
  toast("Put back the earlier version.", { undo: async () => {
    const { versions } = await api<{ versions: Version[] }>("versions", { id });
    if (versions[0]) done(await api<T>("restore_version", { id, version: versions[0].id }));
  } });
}

export function HistorySheet<T>({ id, open, onOpenChange, before, onRestored }: {
  id: string; open: boolean; onOpenChange: (o: boolean) => void; before: () => Promise<unknown>; onRestored: (out: T) => void;
}) {
  const { toast, fail } = useApp();
  const [list, setList] = useState<Version[] | null>(null);
  const [shown, setShown] = useState<Full | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) { setList(null); setShown(null); return; }
    (async () => {
      try { await before(); setList((await api<{ versions: Version[] }>("versions", { id })).versions); }
      catch (e) { fail(e); onOpenChange(false); }
    })();
  }, [open, id]);

  async function read(v: Version) {
    setBusy(true);
    try { setShown({ ...v, ...(await api<Full>("version", { id, version: v.id })) }); } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function put(v: Full) {
    setBusy(true);
    try { await before(); await restore<T>(id, v.id, toast, onRestored); onOpenChange(false); }
    catch (e) { fail(e, () => put(v)); } finally { setBusy(false); }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="history" aria-describedby={undefined}>
        <div className="sheet-bar">
          {shown
            ? <button type="button" className="icon-btn" id="history-back" aria-label="Back to the versions" onClick={() => setShown(null)}><Icon name="arrow-left" /></button>
            : <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>}
          <SheetTitle className="crumb">{shown ? stamp(shown.saved_at) : "Earlier versions"}</SheetTitle>
        </div>
        <div className="sheet-body col-form">
          {shown ? (
            <div className="history-read" id="history-read">
              <Button type="button" id="history-restore" disabled={busy} onClick={() => put(shown)}><Icon name="clock-counter-clockwise" />Put this version back</Button>
              <p className="w">Today's text is kept as a version too, so you can switch back.</p>
              <h2 className="history-title">{shown.title}</h2>
              <Md text={shown.body} className="reading" />
            </div>
          ) : list === null ? <p className="w">Looking…</p> : list.length === 0 ? (
            <p className="w" id="history-none">No earlier versions yet. Hord keeps one each time you start writing here again, from 19 Dec 2026.</p>
          ) : (
            <ul className="list" id="history-list" aria-label="Earlier versions">
              {list.map((v) => (
                <li key={v.id}><button type="button" className="hit" disabled={busy} onClick={() => read(v)}>
                  <Icon name="clock-counter-clockwise" /><span className="tx"><span className="t">{stamp(v.saved_at)}</span>
                    <span className="w">{v.title ? `${v.title} · ` : ""}{size(v.chars)}</span></span></button></li>
              ))}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
