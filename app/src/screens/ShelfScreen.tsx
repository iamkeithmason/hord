// A shelf in full (See all → from home): every card on it, up to a hundred, with Keep or Hide while it's a suggestion.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { Shelf } from "@/lib/types";
import { Bones } from "@/components/Bones";
import { TopBar } from "@/components/TopBar";
import { EmptyWords } from "@/components/EmptyWords";
import { ItemCard, ShelfHead } from "@/screens/Home";
import { isMissing, Missing } from "@/screens/Missing";

export function ShelfScreen({ shelfKey }: { shelfKey: string }) {
  const { fail } = useApp();
  const [shelf, setShelf] = useState<(Shelf & { state?: string | null }) | null>(null);
  const [missing, setMissing] = useState(false);
  const load = () => api<Shelf & { state: string | null }>("shelf", { shelf: shelfKey })
    .then((s) => { setShelf({ ...s, kind: s.key.startsWith("mentions:") && !s.state ? "suggested" : "kept" }); document.title = `${s.title} · Hord`; })
    .catch((e) => { if (isMissing(e)) setMissing(true); else fail(e); });
  useEffect(() => { load(); }, [shelfKey]);
  if (missing) return <Missing what="There's no shelf at this address." />;
  if (!shelf) return <><TopBar /><main id="main"><Bones kind="gallery" /></main></>;
  return (
    <>
      <TopBar title={shelf.title} trail={[{ href: "/", label: "Home" }]}><h1 className="title-h">{shelf.title}</h1></TopBar>
      <main id="main" className="home shelf-all">
        <ShelfHead shelf={shelf} onAnswered={load} titled={false} />
        {shelf.items.length ? <ul className="shelf-grid">{shelf.items.map((it) => <li key={it.kind + it.id}><ItemCard item={it} dashed={shelf.kind === "suggested"} /></li>)}</ul>
          : <EmptyWords say="Nothing on this shelf yet" />}
      </main>
    </>
  );
}
