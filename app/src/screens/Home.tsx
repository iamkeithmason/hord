// Home (HORD-26 step 3, frame I as Keith updated it on 10 Dec): search across everything at the top, then the areas as
// cards with their cut marks, then shelves (Pinned, Drafts left unfinished, names several pages share), then
// everything by recent change, as masonry or a list. While home's own read is on its way, the outline draws the areas
// and Pinned, so the screen is never empty.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, local } from "@/lib/api";
import { areaOf, collectionOf, HIDDEN, useApp } from "@/lib/app";
import { age } from "@/lib/dates";
import { A, useNav } from "@/lib/nav";
import type { Hit, HomeData, Item, Shelf } from "@/lib/types";
import { Icon, PageMark, Stone } from "@/components/icons";
import { CutMark } from "@/components/Cuts";

// Each area's gem on its own earth tint, in the order areas were made (Keith, 10 Dec). On a phone the areas stack as a
// compact list, each row led by its gem as the area's mark, with its table and page counts (Keith, 10 Dec, 19:51).
const GEM_TINTS = ["rose", "amber", "moss", "clay", "plum", "ochre", "pine", "stone"];
import { TopBar } from "@/components/TopBar";

export function Home() {
  const { outline, fail } = useApp();
  const params = new URLSearchParams(location.search);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [data, setData] = useState<HomeData | null>(null);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = "Hord";
    if (matchMedia("(min-width: 900px)").matches || params.has("find")) input.current?.focus();
  }, []);

  const load = () => api<HomeData>("home", {}).then(setData).catch(() => { /* the outline still draws areas and Pinned */ });
  useEffect(() => { load(); }, [outline]);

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

  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  // Before home's read arrives, Pinned comes from the outline, without excerpts.
  const early: Shelf[] = outline?.pinned.length ? [{
    key: "pinned", title: "Pinned", kind: "kept", total: outline.pinned.length,
    items: outline.pinned.map((p) => ({ kind: p.kind === "collection" ? "table" : p.kind === "record" ? "row" : "page", id: p.id, title: p.title,
      excerpt: "", where: p.where ?? null, icon: p.icon ?? null, updated_at: "" })),
  }] : [];
  const shelves = data?.shelves ?? early;

  return (
    <>
      <TopBar />
      <main id="main" className="home">
        <form role="search" className="searchbox" onSubmit={(e) => e.preventDefault()}>
          <Icon name="magnifying-glass" />
          <input ref={input} id="search" type="search" className="field" placeholder="Search every area, page and table" aria-label="Search everything"
            autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
        {hits !== null ? (
          <section aria-label="Found" className="found">
            {hits.length ? <ul className="list" id="hits">{hits.map((h) => {
              const p = placeOf(h);
              return <li key={h.id}><A className="hit" href={`/r/${h.id}`}><Stone name={p.icon} /><span className="tx"><span className="t">{h.title}</span>{h.snippet && <span className="w snip">{marked(h.snippet, q)}</span>}<span className="w">{p.where}</span></span></A></li>;
            })}</ul> : <p className="empty">Nothing kept matches that yet.</p>}
          </section>
        ) : (
          <>
            <section aria-label="Areas">
              <ul className="area-cards" id="home-areas">
                {areas.map((a, i) => {
                  const info = data?.areas.find((x) => x.slug === a.slug);
                  const pages = info?.pages ?? a.pages.length, tables = info?.tables ?? a.collections.length;
                  return (
                    <li key={a.slug}><A className="area-card" href={`/a/${a.slug}`}>
                      <span className="ac-tx">
                        <Stone name={a.icon} />
                        <span className="ac-name">{a.name}</span>
                        {info?.summary ? <span className="ac-sum">{info.summary}</span> : null}
                        <span className="grow" aria-hidden="true" />
                        <span className="ac-meta"><span className="ac-no">{String(i + 1).padStart(2, "0")} · </span>{count(tables, "table")} · {count(pages, "page")}</span>
                      </span>
                      <CutMark index={i} className="ac-cut" tint={GEM_TINTS[i % GEM_TINTS.length]} />
                    </A></li>
                  );
                })}
                <li><NewArea /></li>
              </ul>
            </section>
            {shelves.map((s) => <ShelfRow key={s.key} shelf={s} onAnswered={load} />)}
            {data && data.recent.length > 0 && <Recent items={data.recent} />}
          </>
        )}
      </main>
    </>
  );
}

const count = (n: number, word: string) => `${n || "no"} ${word}${n === 1 ? "" : "s"}`;
const hrefOf = (it: Item) => (it.kind === "table" ? `/c/${it.id}` : `/r/${it.id}`);

// A shelf: a heading, what kind it is and how many, then a row of cards that swipes sideways on a phone.
function ShelfRow({ shelf: s, onAnswered }: { shelf: Shelf; onAnswered: () => void }) {
  const head = <ShelfHead shelf={s} onAnswered={onAnswered} more />;
  return (
    <section className={`shelf ${s.kind}`} aria-label={s.title} data-shelf={s.key}>
      {head}
      <ul className="shelf-row">{s.items.map((it) => <li key={it.kind + it.id}><ItemCard item={it} dashed={s.kind === "suggested"} /></li>)}</ul>
    </section>
  );
}

export function ShelfHead({ shelf: s, onAnswered, more, titled = true }: { shelf: Shelf; onAnswered: () => void; more?: boolean; titled?: boolean }) {
  const { fail, toast } = useApp();
  const answer = async (state: "kept" | "hidden" | "clear") => {
    try {
      await api("shelf_answer", { shelf: s.key, state });
      toast(state === "kept" ? `Kept ${s.title} on home.` : state === "hidden" ? `${s.title} won't be suggested again.` : `${s.title} is no longer kept.`,
        state === "clear" ? undefined : { undo: async () => { await api("shelf_answer", { shelf: s.key, state: "clear" }); onAnswered(); } });
      onAnswered();
    } catch (e) { fail(e); }
  };
  return (
    <div className="shelf-h">
      {titled && <h2>{s.title}</h2>}
      <span className="shelf-k">{s.kind === "suggested" ? "suggested · shares a name" : "kept shelf"} · {s.total}</span>
      {s.kind === "suggested" && <>
        <button type="button" className="shelf-keep" onClick={() => answer("kept")}>Keep</button>
        <button type="button" className="shelf-hide" onClick={() => answer("hidden")}>Hide</button>
      </>}
      <span className="grow" aria-hidden="true" />
      {more && s.total > 0 && <A className="shelf-more" href={`/s/${encodeURIComponent(s.key)}`} aria-label={`See all of ${s.title}`}>See all<Icon name="arrow-right" /></A>}
    </div>
  );
}

export function ItemCard({ item: it, dashed }: { item: Item; dashed?: boolean }) {
  return (
    <A className={`item-card${dashed ? " dashed" : ""}`} href={hrefOf(it)}>
      <span className="t">{it.kind === "table" ? <Stone name={it.icon ?? "table"} /> : null}{it.title}</span>
      {it.excerpt ? <span className="x">{it.excerpt}</span> : it.kind === "table" && it.rows !== undefined ? <span className="x">{count(it.rows, "row")}</span> : null}
      <span className="grow" aria-hidden="true" />
      {it.where && <span className="m">{it.where}</span>}
    </A>
  );
}

// Recent across Hord: pages and tables, newest change first. Masonry or a list, remembered on this device.
function Recent({ items }: { items: Item[] }) {
  const [as, setAs] = useState<"masonry" | "list">(local.get("home.recent") === "list" ? "list" : "masonry");
  const pick = (v: "masonry" | "list") => { setAs(v); local.set("home.recent", v); };
  return (
    <section className="recent" aria-label="Recent across Hord">
      <div className="shelf-h">
        <h2>Recent across Hord</h2>
        <span className="shelf-k">pages and tables, newest first</span>
        <span className="grow" aria-hidden="true" />
        <span className="seg" role="group" aria-label="Show as">
          <button type="button" aria-pressed={as === "masonry"} onClick={() => pick("masonry")}>Masonry</button>
          <button type="button" aria-pressed={as === "list"} onClick={() => pick("list")}>List</button>
        </span>
      </div>
      {as === "list" ? (
        <ul className="list" id="recent">{items.map((it) => (
          <li key={it.kind + it.id}><A className="hit" href={hrefOf(it)}>{it.kind === "page" ? <PageMark icon={it.icon} /> : <Stone name={it.icon ?? undefined} />}
            <span className="tx"><span className="t">{it.title}</span><span className="w">{[it.where, it.updated_at && age(it.updated_at)].filter(Boolean).join(" · ")}</span></span></A></li>
        ))}</ul>
      ) : (
        <ul className="masonry" id="recent">{items.map((it) => (
          <li key={it.kind + it.id}>
            {it.kind === "table" ? (
              <A className="rc tbl" href={hrefOf(it)}>
                <span className="rc-t"><Stone name={it.icon ?? "table"} />{it.title}</span>
                {it.row_titles?.length ? <span className="rc-rows">{it.row_titles.map((t, i) => <span key={i}>{t}</span>)}</span> : null}
                <span className="rc-m">{[it.where, count(it.rows ?? 0, "row"), it.new_today ? `${it.new_today} new today` : ""].filter(Boolean).join(" · ")}</span>
              </A>
            ) : (
              <A className="rc" href={hrefOf(it)}>
                <span className="rc-t">{it.title}</span>
                {it.excerpt && <span className="rc-x">{it.excerpt}</span>}
                <span className="rc-m">{[it.where, `edited ${age(it.updated_at)}`].filter(Boolean).join(" · ")}</span>
              </A>
            )}
          </li>
        ))}</ul>
      )}
    </section>
  );
}

// The skeleton card among the areas: the only thing home makes (Keith, 9 Dec). A name, then the new area opens.
function NewArea() {
  const { refreshOutline, fail, toast } = useApp();
  const { go } = useNav();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function make(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    setBusy(true);
    try {
      const out = await api<{ slug: string }>("create_area", { name: n });
      await refreshOutline();
      toast(`Made ${n}.`);
      go(`/a/${out.slug}`);
    } catch (err) { fail(err); setBusy(false); }
  }
  if (!open) return <button type="button" className="area-card new-area" id="new-area" onClick={() => setOpen(true)}><Icon name="plus" />New area</button>;
  return (
    <form className="area-card new-area open" onSubmit={make}>
      <label className="sr-only" htmlFor="new-area-name">Name of the new area</label>
      <input id="new-area-name" className="field" autoFocus maxLength={60} placeholder="Name it" value={name}
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); setName(""); } }} />
      <span className="new-area-go">
        <button type="submit" className="primary" id="new-area-make" disabled={busy || !name.trim()}>Make area</button>
        <button type="button" className="quiet" onClick={() => { setOpen(false); setName(""); }}>Cancel</button>
      </span>
    </form>
  );
}

// The words searched for, set in the ink colour inside a snippet. No highlight colour: gold is spent, not spread.
function marked(text: string, words: string): ReactNode[] {
  const ts = words.toLowerCase().replace(/"/g, "").split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!ts.length) return [text];
  return text.split(new RegExp(`(${ts.join("|")})`, "i")).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
