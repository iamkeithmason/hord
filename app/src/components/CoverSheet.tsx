// Choose a page's cover from the pictures in Hopper (HORD-131; Keith, 22 Dec 2026: "images from hopper", in their own
// colours). On a computer it opens in the side column, so the page itself shows each choice; on a phone, where the sheet
// covers the page, a strip at the top shows it. Each choice is saved as it's
// made and the sheet stays open to try another, so it says so and has a Done button (Keith, 23 Dec: "not sure how to submit"). The foil is always one press away.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { coverAddress } from "@/lib/cover";
import type { Cover } from "@/lib/types";
import { Icon } from "./icons";
import { Photo } from "./PageCover";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

type Choice = { id: string; thumb: string; label: string };
type Found = { q: string; pictures: Choice[]; next: number | null };
const SEARCH_MS = 350, MOVE_MS = 500;

export function CoverSheet({ id, open, onOpenChange, cover, onChange }: {
  id: string; open: boolean; onOpenChange: (o: boolean) => void; cover?: Cover | null; onChange: (cover: Cover | null) => void;
}) {
  const { toast, fail } = useApp();
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const asked = useRef(0), moving = useRef<{ t: number; go: () => Promise<unknown> } | null>(null);

  async function look(words: string, from?: Found) {
    const n = ++asked.current;
    setLost(false);
    try {
      const out = await api<{ pictures: Choice[]; next_offset?: number }>("cover_pictures", { q: words, offset: from?.next ?? 0 });
      if (n !== asked.current) return; // a later search has begun
      const had = new Set(from?.pictures.map((p) => p.id));
      setFound({ q: words, pictures: [...(from?.pictures ?? []), ...out.pictures.filter((p) => !had.has(p.id))], next: out.next_offset ?? null });
    } catch (e) { if (n === asked.current) { setLost(true); fail(e); } }
  }
  useEffect(() => {
    if (!open) return;
    const words = q.trim();
    if (found?.q === words) return;
    const t = setTimeout(() => look(words), found ? SEARCH_MS : 0);
    return () => clearTimeout(t);
  }, [open, q]);

  // Moving the picture shows at once and is kept when the hand rests, or when the sheet closes.
  const saving = useRef<Promise<unknown>>(Promise.resolve()); // one move is kept before the next change goes
  const rest = () => {
    const m = moving.current;
    if (m) { clearTimeout(m.t); moving.current = null; saving.current = saving.current.then(m.go); }
    return saving.current;
  };
  useEffect(() => { if (!open) rest(); }, [open]);
  useEffect(() => () => { rest(); }, []);
  function slide(y: number) {
    if (!cover) return;
    onChange({ ...cover, y });
    if (moving.current) clearTimeout(moving.current.t);
    const go = () => api("set_cover", { id, image: cover.image, y }).catch((e) => fail(e));
    moving.current = { go, t: window.setTimeout(rest, MOVE_MS) };
  }

  async function choose(image: string | null) {
    if (busy) return;
    const was = cover ?? null;
    if (image === (was?.image ?? null)) return;
    setBusy(image ?? "foil");
    const put = async (c: { image: string; y?: number } | null) =>
      onChange((await api<{ cover: Cover | null }>("set_cover", { id, image: c?.image ?? null, ...(c?.y !== undefined ? { y: c.y } : {}) })).cover);
    try {
      await rest();
      await put(image ? { image } : null);
      toast(image ? "Cover changed." : "Back to the foil.", { undo: async () => { await rest(); await put(was); } });
    } catch (e) { fail(e); } finally { setBusy(null); }
  }

  const src = coverAddress(cover);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="cover-sheet" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">Choose a cover</SheetTitle>
          <SheetClose className="primary" id="cover-done">Done</SheetClose>
        </div>
        <div className="sheet-body col-form">
          {cover && (
            <div className="cover-now">
              <div className="cover-peek" aria-hidden="true">{src && <Photo src={src} y={cover.y} />}</div>
              <label className="field"><span className="k">Move the picture up or down</span>
                <input type="range" id="cover-y" min={0} max={100} step={1} disabled={!!busy} value={cover.y} onChange={(e) => slide(Number(e.target.value))} /></label>
              <button type="button" className="word-btn" id="cover-foil" disabled={!!busy} onClick={() => choose(null)}>Use the foil instead</button>
            </div>
          )}
          <p className="w" id="cover-how">Choose a picture and it's saved straight away.</p>
          <input id="cover-q" type="search" placeholder="Search by word or colour, e.g. yellow" aria-label="Search Hopper's pictures"
            value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          {found && !found.pictures.length ? <p className="empty" role="status">{found.q ? `No picture in Hopper matches "${found.q}".` : "No pictures in Hopper yet."}</p>
            : !found && lost ? <p className="empty">Hopper's pictures didn't load. <button type="button" className="quiet" onClick={() => look(q.trim())}>Try again</button></p>
            : <ul className="cover-grid" id="cover-grid" aria-label="Pictures from Hopper" aria-busy={!found}>
              {found ? found.pictures.map((p) => (
                <li key={p.id}><button type="button" className="cover-pick" aria-label={p.label} title={p.label} aria-pressed={p.id === cover?.image}
                  aria-busy={busy === p.id} onClick={() => choose(p.id)}><img src={p.thumb} alt="" loading="lazy" decoding="async" /></button></li>
              )) : Array.from({ length: 12 }, (_, i) => <li key={i}><span className="cover-pick" /></li>)}
            </ul>}
          {found?.next != null && <button type="button" className="word-btn" id="cover-more" onClick={() => look(found.q, found)}>Show more</button>}
        </div>
      </SheetContent>
    </Sheet>
  );
}
