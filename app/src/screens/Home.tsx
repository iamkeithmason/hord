// Home: search first. One box across every area, titles first; pinned and recent below it.
import { useEffect, useRef, useState } from "react";
import { api, recents } from "@/lib/api";
import { areaOf, collectionOf, HIDDEN, useApp } from "@/lib/app";
import { A } from "@/lib/nav";
import type { Hit } from "@/lib/types";
import { Icon, Stone } from "@/components/icons";
import { TopBar } from "@/components/TopBar";

export function Home() {
  const { outline, fail } = useApp();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Hord";
    if (matchMedia("(min-width: 900px)").matches) input.current?.focus();
  }, []);

  useEffect(() => {
    const words = q.trim();
    if (!words) { setHits(null); return; }
    const n = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const r = await api<{ rows: Hit[] }>("search", { query: words, limit: 30 });
        if (n === seq.current) setHits(r.rows.filter((h) => !HIDDEN.has(h.collection ?? "") && !HIDDEN.has(h.area ?? "")));
      } catch (e) { fail(e); }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  const placeOf = (h: Hit) => {
    if (h.collection) { const c = collectionOf(outline, h.collection); return { icon: c?.icon, where: c?.name ?? h.collection }; }
    const a = areaOf(outline, h.area); return { icon: a?.icon, where: a?.name ?? "Page" };
  };

  const recent = recents();
  const pinned = outline?.pinned ?? [];

  return (
    <>
      <TopBar><h1 className="title-h home-title">Hord</h1></TopBar>
      <main id="main" className="home">
        <form role="search" className="searchbox" onSubmit={(e) => e.preventDefault()}>
          <Icon name="magnifying-glass" />
          <input ref={input} id="search" type="search" className="field" placeholder="Find anything kept" aria-label="Search everything"
            autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        {hits !== null ? (
          <section aria-label="Found">
            {hits.length ? <ul className="list" id="hits">{hits.map((h) => {
              const p = placeOf(h);
              return <li key={h.id}><A className="hit" href={`/r/${h.id}`}><Stone name={p.icon} /><span className="tx"><span className="t">{h.title}</span><span className="w">{p.where}</span></span></A></li>;
            })}</ul> : <p className="empty">Nothing kept matches that yet.</p>}
          </section>
        ) : (
          <>
            {pinned.length > 0 && <section aria-label="Pinned"><h2 className="list-h">Pinned</h2><ul className="list">{pinned.map((p) => (
              <li key={p.kind + p.id}><A className="hit" href={p.kind === "collection" ? `/c/${p.id}` : `/r/${p.id}`}><Stone name={p.icon} />
                <span className="tx"><span className="t">{p.title}</span>{p.where && <span className="w">{p.where}</span>}</span></A></li>
            ))}</ul></section>}
            {recent.length > 0 && <section aria-label="Recent"><h2 className="list-h">Recent</h2><ul className="list">{recent.map((r) => (
              <li key={r.id}><A className="hit" href={`/r/${r.id}`}><Stone name={r.icon} /><span className="tx"><span className="t">{r.title}</span>{r.where && <span className="w">{r.where}</span>}</span></A></li>
            ))}</ul></section>}
          </>
        )}
      </main>
    </>
  );
}
