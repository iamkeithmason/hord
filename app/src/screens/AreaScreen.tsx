// An area's index card (HORD-26, frame J): its tables (each with its views) and its pages first, then its activity over
// 26 weeks and what changed lately. The add button starts a new page here; New table sits on the Tables card.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { areaOf, HIDDEN, HOLD_MS, useApp, useAreaSlugs } from "@/lib/app";
import { age } from "@/lib/dates";
import { A, useNav } from "@/lib/nav";
import { Icon, PageMark, Stone, viewIcon } from "@/components/icons";
import { Bones } from "@/components/Bones";
import { TopBar } from "@/components/TopBar";
import { CutMark, gemOf } from "@/components/Cuts";
import { NewTableSheet } from "@/components/NewTableSheet";
import { Activity } from "@/components/Activity";
import { Foil } from "@/components/Foil";
import { EmptyWords } from "@/components/EmptyWords";
import { Missing } from "@/screens/Missing";

interface AreaIndex {
  area: string; summary?: string; activity: Record<string, number>;
  recent: { id: string; title: string; kind: "page" | "record"; icon: string | null; where: string | null; updated_at: string }[];
}

export function AreaScreen({ slug }: { slug: string }) {
  const { outline } = useApp();
  const { go, path } = useNav();
  const area = areaOf(outline, slug);
  const slugs = useAreaSlugs();
  const [making, setMaking] = useState(false);
  const [index, setIndex] = useState<AreaIndex | null>(null);
  useEffect(() => { if (area) document.title = `${area.name} · Hord`; }, [area?.name]);
  // "New table" from the + elsewhere in this area arrives as ?new=table.
  useEffect(() => { if (new URLSearchParams(path.split("?")[1] ?? "").get("new") === "table") setMaking(true); }, [path]);
  // The activity and recent changes come with the area's own read; the rest is in the outline already.
  // The card waits for that read (or its failure) and draws once: drawn early, the summary and Recent arrived later and
  // pushed Tables and Pages down under a finger (Keith, 19 Dec). A later read, after the outline changes, swaps in place.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    api<AreaIndex>("area", { area: slug }).then((x) => { if (live) setIndex(x); }).catch(() => { /* the card shows what the outline has */ })
      .finally(() => { if (live) setReady(true); });
    const cap = setTimeout(() => setReady(true), HOLD_MS); // a dying connection doesn't keep the card blank
    return () => { live = false; clearTimeout(cap); };
  }, [slug, outline]);
  if (!outline) return <><TopBar /><main id="main" className="area idx"><Bones kind="area" /></main></>;
  if (!area) return <Missing what={`There's no area called "${slug}".`} />;
  const tables = area.collections.filter((c) => !HIDDEN.has(c.slug));
  const recent = (index?.recent ?? []).filter((r) => !(r.kind === "record" && tables.every((c) => c.name !== r.where)));
  const gem = gemOf(slugs, area.slug); // the same engraved tile as the area's row on Home (Keith, 15 Dec)
  return (
    <>
      <Foil kind="band" tint={gem?.tint} seed={area.slug} />
      <TopBar add={{ label: "New page", icon: "file-plus", run: () => go(`/new-page?area=${area.slug}`) }}
        more={[{ id: "add-table", label: "New table", icon: "table", run: () => setMaking(true) }]}><h1 className="title-h">{gem && <CutMark index={gem.index} tint={gem.tint} className="title-tile" />}{area.name}</h1></TopBar>
      <NewTableSheet open={making} onOpenChange={setMaking} area={area} />
      {!ready ? <main id="main" className="area idx" aria-busy="true"><Bones kind="area" /></main> : <main id="main" className="area idx is-ready">
        <Summary slug={area.slug} value={index?.summary} ready={index !== null} />
        {!tables.length && !area.pages.length && <EmptyWords id="area-empty" say="Room to begin" note={`Nothing is kept in ${area.name} yet. Start with a table or a page.`} tint={gem?.tint} />}
        {/* HORD-129 (Keith, 19 and 21 Dec): tables and pages lead, and on a computer stay in view as the page scrolls;
            on a phone they simply come first. Activity and Recent follow. */}
        <nav className="idx-col idx-nav" aria-label={`${area.name}: tables and pages`}>
          <section className="panel" aria-label="Tables">
            <div className="panel-h"><h2>Tables</h2><button type="button" className="panel-add" id="new-table-btn" onClick={() => setMaking(true)}><Icon name="plus" />New table</button></div>
            {tables.length ? <ul className="list">{tables.map((c) => (
              <li key={c.slug}><A className="hit" href={`/c/${c.slug}`}><Stone name={c.icon} /><span className="tx"><span className="t">{c.name}</span><span className="w">{c.records} kept</span></span></A>
                {(c.views?.length ?? 0) > 1 && <div className="view-pills">{c.views!.map((v) => (
                  <A key={v.id} className="view-pill" href={`/c/${c.slug}?view=${v.id}`}><Icon name={viewIcon(v.kind)} />{v.name}</A>
                ))}</div>}</li>
            ))}</ul> : <p className="empty">No tables here yet.</p>}
          </section>
          <section className="panel" aria-label="Pages">
            <div className="panel-h"><h2>Pages</h2><A className="panel-add" href={`/new-page?area=${area.slug}`}><Icon name="plus" />New page</A></div>
            {area.pages.length ? <ul className="list" id="area-pages">{area.pages.map((p) => (
              <li key={p.id}><A className="hit" href={`/r/${p.id}`}><PageMark icon={p.icon} /><span className="tx"><span className="t">{p.title}</span>
                {!!p.children && <span className="w">{p.children} {p.children === 1 ? "page" : "pages"} inside</span>}</span></A></li>
            ))}</ul> : <p className="empty">No pages here yet.</p>}
          </section>
        </nav>
        <div className="idx-col">
          <section className="panel" aria-label="Activity" data-tint={gem?.tint}>
            <div className="panel-h"><h2>Activity</h2><span className="w">26 weeks, one square a day</span></div>
            <Activity days={index?.activity ?? null} />
          </section>
          <section className="panel" aria-label="Recent">
            <div className="panel-h"><h2>Recent</h2></div>
            {recent.length ? <ul className="list" id="area-recent">{recent.map((r) => (
              <li key={r.id}><A className="hit" href={`/r/${r.id}`}>{r.kind === "page" ? <PageMark icon={r.icon} /> : <Stone name={r.icon ?? undefined} />}
                <span className="tx"><span className="t">{r.title}</span><span className="w">{r.where ?? "Page"}, {age(r.updated_at) === "today" ? "today" : `${age(r.updated_at)} ago`}</span></span></A></li>
            ))}</ul> : <p className="empty">{index ? "Nothing changed here yet." : "Couldn't fetch what changed here."}</p>}
          </section>
        </div>
      </main>}
    </>
  );
}

// The area's one line, written here and shown on its card at home (HORD-26). Click to write it; Enter or leaving keeps it.
function Summary({ slug, value, ready }: { slug: string; value?: string; ready: boolean }) {
  const { fail } = useApp();
  const [text, setText] = useState(value ?? "");
  const [editing, setEditing] = useState(false);
  useEffect(() => { setText(value ?? ""); }, [value]);
  if (!ready) return null;
  const keep = async (v: string) => {
    setEditing(false);
    if (v.trim() === (value ?? "")) return;
    try { const out = await api<{ summary: string }>("area_summary", { area: slug, summary: v }); setText(out.summary); } catch (e) { fail(e); setText(value ?? ""); }
  };
  if (editing) return <input id="area-summary" className="field area-sum-in" autoFocus maxLength={160} defaultValue={text} aria-label="What this area holds"
    placeholder="What this area holds, in a line" onBlur={(e) => keep(e.target.value)}
    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setEditing(false); }} />;
  return <button type="button" id="area-summary-btn" className={`area-sum${text ? "" : " empty"}`} onClick={() => setEditing(true)}>
    {text || "Add a line about what this area holds"}</button>;
}
