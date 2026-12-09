// An area: its tables (and a way to make one), then its pages. The add button starts a new page here.
import { useEffect, useState } from "react";
import { areaOf, HIDDEN, useApp } from "@/lib/app";
import { A, useNav } from "@/lib/nav";
import { Icon, PageMark, Stone } from "@/components/icons";
import { TopBar } from "@/components/TopBar";
import { IconSheet } from "@/components/IconSheet";
import { NewTableSheet } from "@/components/NewTableSheet";

export function AreaScreen({ slug }: { slug: string }) {
  const { outline } = useApp();
  const { go } = useNav();
  const area = areaOf(outline, slug);
  const [picking, setPicking] = useState(false);
  const [making, setMaking] = useState(false);
  useEffect(() => { if (area) document.title = `${area.name} · Hord`; }, [area?.name]);
  if (!outline) return <><TopBar /><main id="main"><p className="loading">Fetching…</p></main></>;
  if (!area) return <><TopBar /><main id="main" className="area"><p className="empty">There's no area called "{slug}".</p></main></>;
  const tables = area.collections.filter((c) => !HIDDEN.has(c.slug));
  return (
    <>
      <TopBar add={{ label: "New page here", run: () => go(`/new-page?area=${area.slug}`) }}><h1 className="title-h"><button type="button" id="area-icon" className="icon-btn stone-btn" aria-label="Change icon" onClick={() => setPicking(true)}><Stone name={area.icon} /></button>{area.name}</h1></TopBar>
      <IconSheet open={picking} onOpenChange={setPicking} target={{ area: area.slug }} current={area.icon} />
      <NewTableSheet open={making} onOpenChange={setMaking} area={area} />
      <main id="main" className="area">
        <section aria-label="Tables"><h2 className="list-h">Tables</h2><ul className="list">{tables.map((c) => (
          <li key={c.slug}><A className="hit" href={`/c/${c.slug}`}><Stone name={c.icon} /><span className="tx"><span className="t">{c.name}</span><span className="w">{c.records} kept</span></span></A></li>
        ))}
          <li><button type="button" className="hit quiet-hit" id="new-table-btn" onClick={() => setMaking(true)}><Icon name="plus" /><span className="tx"><span className="t">New table</span></span></button></li>
        </ul></section>
        <section aria-label="Pages"><h2 className="list-h">Pages</h2>
          {area.pages.length ? <ul className="list" id="area-pages">{area.pages.map((p) => (
            <li key={p.id}><A className="hit" href={`/r/${p.id}`}><PageMark icon={p.icon} /><span className="tx"><span className="t">{p.title}</span>
              {!!p.children && <span className="w">{p.children} {p.children === 1 ? "page" : "pages"} inside</span>}</span></A></li>
          ))}</ul> : <p className="empty">No pages here yet.{tables.length ? "" : " Nothing kept here yet."}</p>}
        </section>
      </main>
    </>
  );
}
