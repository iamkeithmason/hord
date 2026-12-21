// HORD-135 (Keith, 19 Dec): Hord in the phone's share sheet. Android hands over a link (and often a title); Keith picks
// the table it goes to, his last choice first, and a New row opens filled in, as the clippers do. The picture fills itself
// once the row is kept with its link. iPhones have no share target for web apps, so there this page is only reachable
// by address.
import { useEffect } from "react";
import { local } from "@/lib/api";
import { useApp, HIDDEN } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { Stone } from "@/components/icons";
import { TopBar } from "@/components/TopBar";
import type { CollectionSummary } from "@/lib/types";

/** The link and title from what a share sheet sends: Android often puts the link in text, not url. */
export function sharedOf(params: URLSearchParams): { link: string; title: string } {
  const text = (params.get("text") ?? "").trim();
  const link = (params.get("url") ?? "").trim() || (text.match(/https?:\/\/\S+/)?.[0] ?? "");
  const rest = text.replace(link, "").replace(/\s+/g, " ").trim();
  const title = (params.get("title") ?? "").trim() || rest || (() => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  return { link, title };
}

export function ShareScreen({ search }: { search: string }) {
  const { outline } = useApp();
  const { go } = useNav();
  const { link, title } = sharedOf(new URLSearchParams(search));
  useEffect(() => { document.title = "Save to Hord"; }, []);
  const tables: (CollectionSummary & { where: string })[] = [
    ...(outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug)).flatMap((a) => a.collections.filter((c) => !HIDDEN.has(c.slug)).map((c) => ({ ...c, where: a.name }))),
    ...(outline?.loose ?? []).filter((c) => !HIDDEN.has(c.slug)).map((c) => ({ ...c, where: "Outside the areas" })),
  ];
  const last = local.get("share.last");
  const ordered = [...tables.filter((t) => t.slug === last), ...tables.filter((t) => t.slug !== last && t.pinned), ...tables.filter((t) => t.slug !== last && !t.pinned)];
  function pick(slug: string) {
    local.set("share.last", slug);
    const q = new URLSearchParams({ in: slug, shared: "1", title, link });
    go(`/r/new?${q}`, { replace: true });
  }
  return (
    <>
      <TopBar title="Save to Hord"><h1 className="title-h">Save to Hord</h1></TopBar>
      <main id="main" className="clip share">
        {link || title ? <p className="share-what" id="share-what"><span className="t">{title || link}</span>{link && title ? <span className="w">{link}</span> : null}</p>
          : <p className="w" id="share-empty">Nothing came with the share. Share a page or link to Hord from another app.</p>}
        <h2 className="list-h">Save it to</h2>
        <ul className="list" id="share-tables">
          {ordered.map((t) => (
            <li key={t.slug}><button type="button" className="hit" onClick={() => pick(t.slug)} disabled={!link && !title}>
              <Stone name={t.icon} /><span className="tx"><span className="t">{t.name}</span>
              <span className="w">{t.slug === last ? `Last time · ${t.where}` : t.where}</span></span>
            </button></li>
          ))}
        </ul>
      </main>
    </>
  );
}
