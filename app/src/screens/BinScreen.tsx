// The bin (HORD-68, Keith 14 Dec 2026): what was deleted, newest first, each with Restore. Reached from the More
// menu and the phone drawer, not from Home: it stays out of the way until wanted. A table comes back with its
// views and rows; a page with the pages inside it.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { Bones } from "@/components/Bones";
import { TopBar } from "@/components/TopBar";
import { EmptyWords } from "@/components/EmptyWords";

interface BinItem { id: string; kind: "row" | "page" | "table"; title: string; deleted_at: string; area?: string | null; area_name?: string | null; table_name?: string | null; count: number }

const KIND = { row: "Row", page: "Page", table: "Table" } as const;
const ICON = { row: "rows", page: "file-text", table: "table" } as const;

export function whenAgo(iso: string) {
  const d = new Date(iso), mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function BinScreen() {
  const { toast, fail, refreshOutline } = useApp();
  const { go } = useNav();
  const [items, setItems] = useState<BinItem[] | null>(null);
  const load = () => api<BinItem[]>("bin", {}).then(setItems);
  useEffect(() => { load().catch((e) => fail(e)); }, []);

  async function restore(b: BinItem) {
    const run = async () => {
      const out: any = await api("restore", { bin: b.id });
      setItems((xs) => xs?.filter((x) => x.id !== b.id) ?? null);
      refreshOutline().catch(() => {});
      const href = out.restored === "table" ? `/c/${out.collection}` : `/r/${out.id}`;
      toast(`Restored ${b.title || "the untitled " + KIND[b.kind].toLowerCase()}.`);
      if (b.kind !== "row") go(href);
    };
    try { await run(); } catch (e) { fail(e, run); }
  }

  const where = (b: BinItem) => b.kind === "row" ? b.table_name : b.area_name;
  return (
    <>
      <TopBar title="Bin"><h1 className="title-h"><Icon name="trash" />Bin</h1></TopBar>
      <main id="main" className="bin">
        <p className="bin-note">Deleted rows, pages and tables wait here until you restore them.</p>
        {items === null ? <Bones kind="list" />
          : !items.length ? <EmptyWords id="bin-empty" say="The bin is empty" />
            : <ul className="bin-list" id="bin-list">{items.map((b) => (
              <li key={b.id} className="bin-item">
                <Icon name={ICON[b.kind]} />
                <span className="bin-what"><span className="bin-title">{b.title || "Untitled"}</span>
                  <span className="bin-meta">{KIND[b.kind]}{where(b) ? ` in ${where(b)}` : ""}{b.kind === "table" ? `, ${b.count} ${b.count === 1 ? "row" : "rows"}` : b.count > 1 ? `, with ${b.count - 1} inside` : ""} · {whenAgo(b.deleted_at)}</span></span>
                <button type="button" className="bin-restore" onClick={() => restore(b)}><Icon name="arrow-counter-clockwise" />Restore</button>
              </li>))}</ul>}
      </main>
    </>
  );
}
