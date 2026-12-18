// HORD-115 (Keith, 18 Dec): pages and rows that name this one in their text without linking it. Asked for after the
// page is showing, since finding them reads every page's text. The text itself is never changed.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { A } from "@/lib/nav";
import type { LinkRef } from "@/lib/types";
import { PageMark, Stone } from "./icons";

export function MentionedIn({ id, title }: { id: string; title?: string }) {
  const [rows, setRows] = useState<LinkRef[]>([]);
  useEffect(() => {
    let live = true;
    setRows([]);
    const t = setTimeout(() => api<{ rows: LinkRef[] }>("mentions", { id }).then((out) => live && setRows(out.rows ?? [])).catch(() => {}), 300);
    return () => { live = false; clearTimeout(t); };
  }, [id, title]);
  if (!rows.length) return null;
  return (
    <section className="inside" id="mentioned-in" aria-label="Mentioned in"><h2 className="list-h">Mentioned in</h2><ul className="list">{rows.map((k) => (
      <li key={k.id}><A className="hit" href={`/r/${k.id}`}>{k.kind === "page" ? <PageMark icon={k.icon} /> : <Stone name={k.icon ?? undefined} />}<span className="tx"><span className="t">{k.title}</span>
        {k.where && <span className="w">{k.where}</span>}</span></A></li>
    ))}</ul></section>
  );
}
