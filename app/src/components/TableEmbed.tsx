// A table inside a page (HORD-26 step 4, frame M): a line in the page that is only a link to a table shows that
// table, with its own view tabs, its first rows and Open in full. A view is never embedded on its own (Keith, 9 Dec).
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { duePhrase } from "@/lib/dates";
import { columns, pillTone, valueOf, withTimes } from "@/lib/model";
import { A } from "@/lib/nav";
import type { Collection, Rec, View } from "@/lib/types";
import { Icon, Pill, Stone } from "./icons";

const SHOW = 8;

export function TableEmbed({ slug, view: wanted }: { slug: string; view?: string | null }) {
  const [col, setCol] = useState<Collection | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [rows, setRows] = useState<{ list: Rec[]; total: number } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let live = true;
    api<Collection>("collection", { collection: slug }).then((c) => {
      if (!live) return;
      setCol(c); setView(c.views.find((v) => v.id === wanted) ?? c.views[0] ?? { id: "all", name: "All", kind: "table", config: {} });
    }).catch(() => live && setMissing(true));
    return () => { live = false; };
  }, [slug, wanted]);

  useEffect(() => {
    if (!col || !view) return;
    let live = true;
    const cfg = view.config ?? {};
    setRows(null);
    api<{ rows: Rec[]; total: number }>("query", { collection: col.slug, ...(cfg.filter ? { filter: cfg.filter } : {}), ...(cfg.sort ? { sort: cfg.sort } : {}), limit: SHOW })
      .then((r) => live && setRows({ list: r.rows.map((x) => withTimes(col, x)), total: r.total }))
      .catch(() => live && setRows({ list: [], total: 0 }));
    return () => { live = false; };
  }, [col, view]);

  if (missing) return <p className="embed-gone">There's no table at /c/{slug} any more.</p>;
  if (!col || !view) return <div className="embed" aria-busy="true"><p className="loading">Fetching…</p></div>;
  // A few columns that read at a glance: options as pills, dates in words.
  const shown = columns(col, view).filter((p) => ["status", "select", "date"].includes(p.type)).slice(0, 3);
  return (
    <section className="embed" aria-label={`${col.name}, a table`}>
      <div className="embed-h">
        <A className="embed-name" href={`/c/${col.slug}`}><Stone name={col.icon} />{col.name}</A>
        <A className="embed-open" href={`/c/${col.slug}?view=${view.id}`}>Open in full<Icon name="arrow-up-right" /></A>
      </div>
      {col.views.length > 1 && <div className="embed-tabs" role="group" aria-label="Views">{col.views.map((v) => (
        <button key={v.id} type="button" aria-pressed={v.id === view.id} onClick={() => setView(v)}>
          <Icon name={v.kind === "board" ? "kanban" : "table"} />{v.name}</button>
      ))}</div>}
      {!rows ? <p className="loading">Fetching…</p> : rows.list.length ? <ul className="embed-rows">{rows.list.map((r) => (
        <li key={r.id}><A href={`/r/${r.id}`}><span className="t">{r.title}</span>
          {shown.map((p) => {
            const v = valueOf(r, p) as string | undefined;
            if (!v) return <span key={p.key} className="c" />;
            if (p.type === "date") { const d = duePhrase(v); return <span key={p.key} className={`c${d.over ? " over" : ""}`}>{d.text.replace(/^due /, "")}</span>; }
            return <span key={p.key} className="c"><Pill tone={pillTone(col, p, v)}>{v}</Pill></span>;
          })}</A></li>
      ))}</ul> : <p className="empty">Nothing in this view.</p>}
      {rows && rows.total > rows.list.length && <p className="embed-more">{rows.list.length} of {rows.total} shown. <A href={`/c/${col.slug}?view=${view.id}`}>See them all</A></p>}
    </section>
  );
}
