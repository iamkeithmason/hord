// HORD-135 (Keith, 19 Dec): Hord in the phone's share sheet. Android hands over a link (and often a title); Keith picks
// the table it goes to, his last choice first, and a New row opens filled in, as the clippers do. Hord reads the shop's
// page for its picture and price (Keith, 21 Dec) while he picks, so the row opens with them. iPhones have no share target for web apps, so there this page is only reachable
// by address.
import { useEffect, useMemo, useState } from "react";
import { api, local } from "@/lib/api";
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
  const given = (params.get("title") ?? "").trim()
    .replace(/^Amazon\.[a-z.]+\s*:\s*/i, "").replace(/\s*:\s*Amazon\.[a-z.]+\s*:.*$/i, "").replace(/\s*:\s*Amazon\.[a-z.]+\s*$/i, ""); // Amazon's page titles trail the shop and cast
  const title = given || rest || (() => { try { return new URL(link).hostname.replace(/^www\./, ""); } catch { return ""; } })();
  return { link, title };
}

export function ShareScreen({ search }: { search: string }) {
  const { outline } = useApp();
  const { go } = useNav();
  const { link, title } = sharedOf(new URLSearchParams(search));
  useEffect(() => { document.title = "Save to Hord"; }, []);
  // The page's picture and price, read by Hord's server (shops refuse the browser), at most a few seconds.
  type Facts = { image: string | null; price: number | null };
  const [facts, setFacts] = useState<Facts | null | "reading">(link ? "reading" : null);
  const reading = useMemo(() => !link ? Promise.resolve(null) : Promise.race([
    api<Facts>("link_facts", { link }).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]), [link]);
  useEffect(() => { let live = true; reading.then((f) => { if (live) setFacts(f); }); return () => { live = false; }; }, [reading]);
  const tables: (CollectionSummary & { where: string })[] = [
    ...(outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug)).flatMap((a) => a.collections.filter((c) => !HIDDEN.has(c.slug)).map((c) => ({ ...c, where: a.name }))),
    ...(outline?.loose ?? []).filter((c) => !HIDDEN.has(c.slug)).map((c) => ({ ...c, where: "Outside the areas" })),
  ];
  const last = local.get("share.last");
  const ordered = [...tables.filter((t) => t.slug === last), ...tables.filter((t) => t.slug !== last && t.pinned), ...tables.filter((t) => t.slug !== last && !t.pinned)];
  const [going, setGoing] = useState(false);
  async function pick(slug: string) {
    local.set("share.last", slug);
    setGoing(true);
    const f = await reading;
    const q = new URLSearchParams({ in: slug, shared: "1", title, link });
    if (f?.image) q.set("image", f.image);
    if (f?.price != null) q.set("price", String(f.price));
    go(`/r/new?${q}`, { replace: true });
  }
  return (
    <>
      <TopBar title="Save to Hord"><h1 className="title-h">Save to Hord</h1></TopBar>
      <main id="main" className="clip share">
        {link || title ? <p className="share-what" id="share-what"><span className="t">{title || link}</span>{link && title ? <span className="w">{link}</span> : null}
          {facts === "reading" ? <span className="w" id="share-reading">{going ? "Reading the page, a moment…" : "Reading the page for its picture and price…"}</span>
            : facts && (facts.image || facts.price != null) ? <span className="w" id="share-found">Found {[facts.image && "a picture", facts.price != null && `a price, £${facts.price.toLocaleString("en-GB", { minimumFractionDigits: facts.price % 1 ? 2 : 0 })}`].filter(Boolean).join(" and ")}.</span> : null}</p>
          : <p className="w" id="share-empty">Nothing came with the share. Share a page or link to Hord from another app.</p>}
        <h2 className="list-h">Save it to</h2>
        <ul className="list" id="share-tables">
          {ordered.map((t) => (
            <li key={t.slug}><button type="button" className="hit" onClick={() => pick(t.slug)} disabled={(!link && !title) || going}>
              <Stone name={t.icon} /><span className="tx"><span className="t">{t.name}</span>
              <span className="w">{t.slug === last ? `Last time · ${t.where}` : t.where}</span></span>
            </button></li>
          ))}
        </ul>
      </main>
    </>
  );
}
