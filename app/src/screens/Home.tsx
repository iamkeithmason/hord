// Home (HORD-26 step 3, frame I as Keith updated it on 10 Dec): search across everything, then the areas as cards with
// their gems, then what was touched last, then shelves (Pinned, Drafts left unfinished, names several pages share).
// The search box shows at once; the rest waits for its reads and arrives in one piece, so nothing shifts as it loads.
import { wordSize } from "@/lib/words";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { Picture } from "@/components/GalleryView";
import { api } from "@/lib/api";
import { areaOf, collectionOf, HIDDEN, useApp, useScreenReads } from "@/lib/app";
import { age, duePhrase } from "@/lib/dates";
import { A, useNav } from "@/lib/nav";
import type { Hit, HomeData, Item, Rec, Shelf } from "@/lib/types";
import { mentionsToPlain } from "@/lib/mentions";
import { Icon, Stone } from "@/components/icons";
import { Need, refusal, useNeed } from "@/components/Need";

// Each area's gem on its own earth tint, in the order areas were made, is the area's mark (Keith, 10 Dec). On a phone
// the areas stack as a compact list, each row led by its gem, with its table and page counts (Keith, 10 Dec, 19:51).
// Recent across the Hord follows the areas as typographic cards in their area's colour; then the shelves, Pinned only
// when something is pinned. On a phone search floats at the foot of the screen, as in Hopper (Keith, 10 Dec, 22:43).
import { CutMark, Gem, GEM_TINTS, tintOf } from "@/components/Cuts";
import { Bones } from "@/components/Bones";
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

  // Nothing under the search box draws until the outline, home's read and the open parked actions have all come
  // back (or failed), so the screen arrives once and nothing moves under a finger already on its way (Keith, 19 Dec:
  // cards drawn early were pushed down by the ones that came later, and a tap landed on the wrong one).
  const [parked, setParked] = useState<ParkedRows | null>(null);
  // Suggested shelves are worked out from every recent text, so they come on their own once the rest is in. They sit last on
  // the page, so nothing moves when they arrive.
  const [suggested, setSuggested] = useState<Shelf[]>([]);
  const load = async () => {
    await api<HomeData>("home", { quick: true }).then(setData).catch(() => { /* the outline still draws areas and Pinned */ });
    void api<{ shelves: Shelf[] }>("suggested").then((r) => setSuggested(r.shelves)).catch(() => { /* home is whole without them */ });
  };
  const parkedTable = outline?.loose.find((c) => c.slug === PARKED);
  const ready = useScreenReads("home", (current) => Promise.all([load(), !outline || parkedTable ? api<ParkedRows>("query", {
    collection: PARKED, filter: [{ key: "status", op: "group_is_not", value: "complete" }],
    sort: [{ key: "updated_at", dir: "desc" }], limit: 100,
  }).then((r) => { if (current()) setParked(r); }).catch(() => { /* home still draws without it */ }) : null]));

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

  // HORD-128: each result wears its area's colour; a row's area is its table's.
  const areaOfTable = (slug: string) => outline?.areas.find((a) => a.collections.some((c) => c.slug === slug))?.slug ?? null;
  const placeOf = (h: Hit) => {
    if (h.collection) { const c = collectionOf(outline, h.collection); return { icon: c?.icon, where: c?.name ?? h.collection, area: areaOfTable(h.collection) }; }
    const a = areaOf(outline, h.area); return { icon: a?.icon, where: a?.name ?? "Page", area: h.area ?? null };
  };

  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  // If home's read fails (no signal), Pinned comes from the outline, without excerpts.
  const early: Shelf[] = outline?.pinned.length ? [{
    key: "pinned", title: "Pinned", kind: "kept", total: outline.pinned.length,
    items: outline.pinned.map((p) => ({ kind: p.kind === "collection" ? "table" : p.kind === "record" ? "row" : "page", id: p.id, title: p.title,
      excerpt: "", where: p.where ?? null, icon: p.icon ?? null, updated_at: "" })),
  }] : [];
  const main = data?.shelves ?? early;
  const shelves = [...main, ...suggested.filter((s) => main.every((m) => m.key !== s.key))].filter((s) => s.items.length > 0);
  const slugs = areas.map((a) => a.slug);
  // HORD-128: areas whose name or summary starts a word with what's typed come first, as their gems.
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const startsWord = (text: string) => words.every((w) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((t) => t.startsWith(w)));
  const areaHits = hits === null || !words.length ? [] : areas.filter((a) => startsWord(`${a.name} ${data?.areas.find((x) => x.slug === a.slug)?.summary ?? ""}`));

  return (
    <>
      <TopBar />
      <main id="main" className="home" data-finding={hits !== null ? "" : undefined}>
        {/* Keith's Figma home (19 Dec): the search and the areas make one column, on the left on a computer. */}
        <div className="home-side">
          <form role="search" className="searchbox" onSubmit={(e) => e.preventDefault()}>
            <Icon name="magnifying-glass" />
            <input ref={input} id="search" type="search" className="field" placeholder="Search every area, page and table" aria-label="Search everything"
              autoComplete="off" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} />
          </form>
          {!ready && <Bones kind="home" />}
          {ready && <section aria-label="Areas">
            <ul className="area-cards" id="home-areas">
              {areas.map((a, i) => {
                const info = data?.areas.find((x) => x.slug === a.slug);
                const pages = info?.pages ?? a.pages.length, tables = info?.tables ?? a.collections.length;
                return (
                  <li key={a.slug}><A className="area-card" href={`/a/${a.slug}`} data-tint={GEM_TINTS[i % GEM_TINTS.length]}>
                    <span className="ac-tx">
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
          </section>}
        </div>
        <div className="home-main">
          {hits !== null ? (
            <section aria-label="Found" className="found">
              {hits.length || areaHits.length ? <ul className="list" id="hits">{areaHits.map((a) => (
                <li key={`area-${a.slug}`}><A className="hit hit-area" href={`/a/${a.slug}`} data-tint={tintOf(slugs, a.slug)}><Gem slugs={slugs} slug={a.slug} />
                  <span className="tx"><span className="t">{a.name}</span><span className="w">Area</span></span></A></li>
              ))}{hits.map((h) => {
                const p = placeOf(h);
                return <li key={h.id}><A className="hit" href={`/r/${h.id}`} data-tint={tintOf(slugs, p.area)}><Stone name={p.icon} /><span className="tx"><span className="t">{h.title}</span>{h.snippet && <span className="w snip">{marked(h.snippet, q)}</span>}<span className="w">{p.where}</span></span></A></li>;
              })}</ul> : <p className="empty">Nothing kept matches that yet.</p>}
            </section>
          ) : (
            ready && <>
              {/* Keith (19 Dec): Pinned comes first, then Parked, then Recent; other shelves follow. */}
              {shelves.filter((s) => s.key === "pinned").map((s) => <ShelfRow key={s.key} shelf={s} onAnswered={load} />)}
              {parkedTable && parked && <Parked name={parkedTable.name} rows={parked.rows} total={parked.total} />}
              {data && data.recent.length > 0 && <Recent items={data.recent} slugs={slugs} names={Object.fromEntries(areas.map((a) => [a.slug, a.name]))} />}
              {shelves.filter((s) => s.key !== "pinned").map((s) => <ShelfRow key={s.key} shelf={s} onAnswered={load} />)}
            </>
          )}
        </div>
      </main>
    </>
  );
}

const count = (n: number, word: string) => `${n || "no"} ${word}${n === 1 ? "" : "s"}`;
const hrefOf = (it: Item) => (it.kind === "table" ? `/c/${it.id}` : `/r/${it.id}`);

// On a phone, home's cards sit in two columns, as in Keep (Keith, 19 Dec, option B): they fill across, the first card on the
// left, the second on the right, and so on, so an ordered shelf (Parked, by due date) still reads left to right. Each card
// goes to the next column in turn, not the shorter one, so nothing is measured and nothing moves as the screen draws.
const PHONE = "(max-width: 599px)";
const onPhone = (cb: () => void) => { const m = matchMedia(PHONE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };
function usePhone() { return useSyncExternalStore(onPhone, () => matchMedia(PHONE).matches, () => false); }
function TwoCols({ cards, id }: { cards: ReactNode[]; id?: string }) {
  return (
    <div className="cols2" id={id}>
      <ul>{cards.filter((_, i) => i % 2 === 0)}</ul>
      <ul>{cards.filter((_, i) => i % 2 === 1)}</ul>
    </div>
  );
}

// A row of cards that scrolls sideways. While more cards sit past the right edge, that edge fades, so a cut card
// reads as "more this way" (critic round 2, 19 Dec).
function ShelfList({ children }: { children: ReactNode[] }) {
  const phone = usePhone();
  if (phone) return <TwoCols cards={children} />;
  return <SideRow>{children}</SideRow>;
}
function SideRow({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const edge = () => { const u = ref.current; if (u) u.toggleAttribute("data-more", u.scrollLeft + u.clientWidth < u.scrollWidth - 2); };
  useEffect(() => {
    edge();
    const u = ref.current;
    if (!u || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(edge);
    ro.observe(u);
    return () => ro.disconnect();
  });
  return <ul className="shelf-row" ref={ref} onScroll={edge}>{children}</ul>;
}

// A shelf: a heading, what kind it is and how many, then a row of cards that swipes sideways on a phone.
function ShelfRow({ shelf: s, onAnswered }: { shelf: Shelf; onAnswered: () => void }) {
  const head = <ShelfHead shelf={s} onAnswered={onAnswered} more />;
  return (
    <section className={`shelf ${s.kind}`} aria-label={s.title} data-shelf={s.key}>
      {head}
      <ShelfList>{s.items.map((it) => <li key={it.kind + it.id}><ItemCard item={it} dashed={s.kind === "suggested"} /></li>)}</ShelfList>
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

// Keith (19 Dec): shelf cards dress as Recent's do: their area's wash, led by its gem and name, so home reads as one set of
// cards. The area comes from the outline: a table by its slug, a row by its table's name, a page by its area's name, a parked
// action by its Project when that names an area. Anything outside the areas takes the stone wash with no gem.
type Place = { slug: string | null; label: string };
function useArea() {
  const { outline } = useApp();
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const slugs = areas.map((a) => a.slug);
  const byName = (n?: string | null) => (n ? areas.find((a) => a.name.toLowerCase() === n.toLowerCase()) : undefined);
  const place = (it: Item): Place => {
    if (it.kind === "table") {
      const a = areas.find((x) => x.collections.some((c) => c.slug === it.id));
      return a ? { slug: a.slug, label: a.name } : { slug: null, label: "Outside the areas" };
    }
    if (it.kind === "row") {
      const a = areas.find((x) => x.collections.some((c) => c.name === it.where));
      return { slug: a?.slug ?? null, label: [a?.name, it.where ?? "a table"].filter(Boolean).join(" › ") };
    }
    const a = byName(it.where);
    return a ? { slug: a.slug, label: a.name } : { slug: null, label: it.where ?? "Outside the areas" };
  };
  const bySlug = (slug?: string) => (slug ? areas.find((a) => a.slug === slug) : undefined);
  return { slugs, place, byName, bySlug };
}

export function ItemCard({ item: it, dashed, at, meta }: { item: Item; dashed?: boolean; at?: Place; meta?: string | null }) {
  const { slugs, place } = useArea();
  const pl = at ?? place(it);
  const i = pl.slug ? slugs.indexOf(pl.slug) : -1;
  const m = meta !== undefined ? meta : it.kind === "table" && it.rows !== undefined ? count(it.rows, "row") : null;
  return (
    <A className={`item-card${dashed ? " dashed" : ""}`} href={hrefOf(it)} data-tint={i < 0 ? "stone" : GEM_TINTS[i % GEM_TINTS.length]}>
      {it.image && <Picture src={it.image} className="card-pic" />}
      <span className="rc-k"><Gem slugs={slugs} slug={pl.slug} />{pl.label}</span>
      <span className="t"><span className="tt">{it.title}</span></span>
      {it.excerpt ? <span className="x">{it.excerpt}</span> : null}
      <span className="grow" aria-hidden="true" />
      {m && <span className="m">{m}</span>}
    </A>
  );
}

// Recent across the Hord (Keith, 10 Dec, 22:43): what was last touched, as a grid of typographic cards. Each card is framed in
// its area's colour, with the area's gem and name, what changed and when. Keith (HORD-95, 14 Dec): one glance, no
// reading. A table shows once, at its latest change, with no list of its rows; a row touched on its own shows itself,
// under "Area › Table"; the line under it says what happened and when ("Added today").
const ago = (iso?: string) => { if (!iso) return ""; const a = age(iso); return a === "today" ? "today" : `${a} ago`; };
const said = (it: Item) => { const c = it.change ?? "changed"; return `${c.charAt(0).toUpperCase()}${c.slice(1)} ${ago(it.updated_at)}`.trim(); };
function Recent({ items: all, slugs, names }: { items: Item[]; slugs: string[]; names: Record<string, string> }) {
  const seen = new Set<string>();
  const items = all.filter((it) => it.kind !== "table" || (!seen.has(it.id) && (seen.add(it.id), true)));
  return (
    <section className="recent" aria-label="Recent across the Hord">
      <div className="shelf-h">
        <h2>Recent across the Hord</h2>
        <span className="shelf-k">what you touched last</span>
      </div>
      <RecentCards>{items.map((it) => {
        const i = it.area ? slugs.indexOf(it.area) : -1;
        const area = it.area ? names[it.area] ?? "" : "";
        const where = it.kind === "row" ? [area, it.where ?? "a table"].filter(Boolean).join(" › ") : area || "Outside the areas";
        return (
          <li key={it.kind + it.id}>
            <A className="rc" data-kind={it.kind} href={hrefOf(it)} data-tint={i < 0 ? "stone" : GEM_TINTS[i % GEM_TINTS.length]}>
              {it.image && <Picture src={it.image} className="card-pic" />}
              <span className="rc-k"><Gem slugs={slugs} slug={it.area} />{where}</span>
              <span className="rc-t words" {...wordSize(it.title, true)}>{it.title}</span>
              {it.kind === "page" && it.excerpt && <span className="rc-x">{it.excerpt}</span>}
              <span className="rc-m">{said(it)}</span>
            </A>
          </li>
        );
      })}</RecentCards>
    </section>
  );
}
function RecentCards({ children }: { children: ReactNode[] }) {
  return usePhone() ? <TwoCols cards={children} id="recent" /> : <ul className="masonry" id="recent">{children}</ul>;
}

// Parked actions (Keith, 10 Dec, 23:44): the table outside the areas that park-this fills and the Monday briefing reads
// lost its place when home went wide. Its open actions come back as a shelf under the areas: what is being done first,
// then what was touched last, with how many are open and waiting, and the way into the whole table. HORD-94 (Keith,
// 11 Dec): they come in order of due date, overdue first, so the shelf reads as what to do next; undated ones follow,
// what is being done first, then what was touched last.
export const PARKED = "parked-actions";
const PARKED_CARDS = 8;

type ParkedRows = { rows: Rec[]; total: number };

function Parked({ name, rows, total }: { name: string } & ParkedRows) {
  const st = (r: Rec) => String(r.properties.Status ?? "");
  const waiting = rows.filter((r) => st(r) === "Waiting").length;
  const doing = rows.filter((r) => st(r) === "Doing");
  const due = (r: Rec) => String(r.properties.Due ?? "").slice(0, 10);
  const dated = rows.filter(due).sort((a, b) => due(a).localeCompare(due(b)));
  const shown = [...dated, ...doing.filter((r) => !due(r)), ...rows.filter((r) => st(r) !== "Doing" && !due(r))].slice(0, PARKED_CARDS);
  const items: Item[] = shown.map((r) => {
    const touched = r.properties["Last touched"] ?? r.updated_at ?? "";
    return {
      kind: "row", id: r.id, title: r.title, icon: null, updated_at: touched,
      excerpt: mentionsToPlain(String(r.properties["Resume note"] ?? "")).split("\n").filter((l) => l && !l.startsWith("Find it:")).join(" "),
      where: [st(r) !== "Parked" && st(r), due(r) ? duePhrase(due(r)).text : touched && age(touched)].filter(Boolean).join(" · ") || null,
    };
  });
  const project = (id: string) => String(shown.find((r) => r.id === id)?.properties.Project ?? "");
  const meta = [`${total} open`, doing.length && `${doing.length} doing`, waiting && `${waiting} waiting`].filter(Boolean).join(" · ");
  return (
    <section className="shelf kept" aria-label={name} data-shelf={PARKED} id="parked">
      <div className="shelf-h">
        <h2>{name}</h2>
        <span className="shelf-k">{total ? meta : "nothing parked"}</span>
        <span className="grow" aria-hidden="true" />
        <A className="shelf-more" href={`/c/${PARKED}`} aria-label={`Open ${name}`}>Open the table<Icon name="arrow-right" /></A>
      </div>
      {items.length > 0 && <ShelfList>{items.map((it) => <li key={it.id}><ParkedCard item={it} project={project(it.id)} /></li>)}</ShelfList>}
    </section>
  );
}

// A parked action leads with its Project, in that area's colours when the Project names an area. Projects that aren't areas
// take the area they belong to (Keith, 19 Dec); Other has none and stays stone.
const PROJECT_AREA: Record<string, string> = {
  "Consultancy": "work", "Job Search": "work", "Portfolio": "work",
  "Personal domain": "personal", "Home & family": "personal", "Latin": "personal",
};
function ParkedCard({ item, project }: { item: Item; project: string }) {
  const { byName, bySlug } = useArea();
  const a = byName(project) ?? bySlug(PROJECT_AREA[project]);
  return <ItemCard item={item} at={{ slug: a?.slug ?? null, label: project || "Parked" }} meta={item.where} />;
}

// The skeleton card among the areas: the only thing home makes (Keith, 9 Dec). A name, then the new area opens.
function NewArea() {
  const { refreshOutline, fail, toast } = useApp();
  const { go } = useNav();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const { need, ask, clear, mark } = useNeed(); // HORD-140
  async function make(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return ask("new-area-name", "Give the area a name.");
    setBusy(true);
    try {
      const out = await api<{ slug: string }>("create_area", { name: n });
      await refreshOutline();
      toast(`Made ${n}.`);
      go(`/a/${out.slug}`);
    } catch (err) { fail(err); setBusy(false); const m = refusal(err); if (m) ask("new-area-name", m); }
  }
  if (!open) return <button type="button" className="area-card new-area" id="new-area" onClick={() => setOpen(true)}><Icon name="plus" />New area</button>;
  return (
    <form className="area-card new-area open" onSubmit={make}>
      <label className="sr-only" htmlFor="new-area-name">Name of the new area</label>
      <input id="new-area-name" className="field" autoFocus maxLength={60} placeholder="e.g. Garden" value={name} {...mark("new-area-name")}
        onChange={(e) => { setName(e.target.value); clear(); }} onKeyDown={(e) => { if (e.key === "Escape") { setOpen(false); setName(""); } }} />
      <span className="new-area-go">
        <button type="submit" className="primary" id="new-area-make" disabled={busy}>Make area</button>
        <button type="button" className="quiet" onClick={() => { setOpen(false); setName(""); clear(); }}>Cancel</button>
      </span>
      <Need need={need} at="new-area-name" />
    </form>
  );
}

// The words searched for, set in the ink colour inside a snippet. No highlight colour: gold is spent, not spread.
function marked(text: string, words: string): ReactNode[] {
  const ts = words.toLowerCase().replace(/"/g, "").split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!ts.length) return [text];
  return text.split(new RegExp(`(${ts.join("|")})`, "i")).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}
