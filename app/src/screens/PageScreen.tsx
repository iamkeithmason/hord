// A standalone page, written where it's read (HORD-24, Keith's call 15 Dec): the text in Newsreader is the editor,
// kept as markdown and autosaved. No Edit button. An offline copy reads only.
import { useEffect, useMemo, useRef, useState } from "react";
import { rehypeLines } from "@/lib/anchor";
import ReactMarkdown from "react-markdown";
import { mentionsToMarkdown } from "@/lib/mentions";
import remarkGfm from "remark-gfm";
import { api, noteRecent, SignedOut } from "@/lib/api";
import { areaOf, useApp, useAreaSlugs } from "@/lib/app";
import { lazy, Suspense } from "react";

// The editor loads with the first page opened; until it's in, the page shows as it reads.
const LiveEditor = lazy(() => import("@/components/LiveEditor"));
import { stamp } from "@/lib/dates";
import { A, internalPath, useNav } from "@/lib/nav";
import { TableEmbed } from "@/components/TableEmbed";
import { grow, Saver, type Patch } from "@/lib/saver";
import type { Rec } from "@/lib/types";
import { Icon, PageMark, PinnedIcon, Stone } from "@/components/icons";
import { IconSheet } from "@/components/IconSheet";
import { TopBar } from "@/components/TopBar";
import { PageCover } from "@/components/PageCover";
import { CoverSheet } from "@/components/CoverSheet";
import { tintOf } from "@/components/Cuts";
import { Tip } from "@/components/ui/tooltip";
import { MoveSheet } from "@/components/MoveSheet";
import { mdImg } from "@/components/Md";
import { MentionedIn } from "@/components/MentionedIn";
import { ImageInsert } from "@/components/ImageInsert";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { fileName, saveFile, toMarkdown } from "@/lib/export";
import { HistorySheet } from "@/components/HistorySheet";
import { NotesList, NotesMargin, useNotes } from "@/components/Notes";

type PageRec = Rec & { area_name?: string; area_icon?: string; parents?: { id: string; title: string; icon?: string | null }[] };

// HORD-96: a page with text but no name is kept as "New page" rather than lost.
const named = (t: string | undefined) => (t ?? "").trim() ? t! : "New page";

const POS = "hord-pos";
const readPos = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(POS) || "{}"); } catch { return {}; } };

/** The page as it reads: shown while the editor loads, and for an offline copy, which can't be written to. */
function Reading({ body, id }: { body?: string | null; id?: string }) {
  return (
    <div className="reading" id={id}>
      {body?.trim()
        ? <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeLines]} components={{
          // A line that is only a link to a table shows the table itself (HORD-26 step 4).
          p: ({ node, children }) => {
            const kids = (node?.children ?? []).filter((k: any) => !(k.type === "text" && !String(k.value).trim()));
            const only: any = kids.length === 1 ? kids[0] : null;
            if (only?.type === "element" && only.tagName === "a") {
              const m = internalPath(String(only.properties?.href ?? ""))?.match(/^\/c\/([a-z0-9-]+)\/?(?:\?view=([^&]+))?$/);
              if (m) return <TableEmbed slug={m[1]} view={m[2] ?? null} />;
            }
            return <p>{children}</p>;
          },
          img: mdImg,
          a: ({ href, children }) => {
            const inside = href ? internalPath(href) : null;
            return inside ? <A href={inside}>{children}</A> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
          },
        }}>{mentionsToMarkdown(body)}</ReactMarkdown>
        : <p className="empty">Nothing written here yet.</p>}
    </div>
  );
}

export function PageScreen({ page: first, isNew, onSignedOut }: { page: PageRec; isNew?: boolean; onSignedOut: () => void }) {
  const { outline, refreshOutline, toast, fail } = useApp();
  const { go } = useNav();
  const [page, setPage] = useState<PageRec>(first);
  const [moving, setMoving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [covering, setCovering] = useState(false); // HORD-131
  const [showHistory, setHistory] = useState(false); // HORD-113
  const [gen, setGen] = useState(0); // a restored version remounts the title and the text
  const [savedText, setSaved] = useState<{ text: string; err?: boolean }>({ text: (first as any).offline ? "Offline copy" : "" });
  const state = useRef({ id: first.id as string | null, page: first });
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const notes = useNotes(page.id, page.notes); // HORD-144
  const picture = useRef<(() => void) | null>(null), insert = useRef<((src: string, alt: string) => void) | null>(null);
  const area = areaOf(outline, page.area);
  const tint = tintOf(useAreaSlugs(), area?.slug);
  const [light] = useState(first.id ?? "new page"); // where the foil's light falls: kept while a new page gets its id
  const offline = !!(first as any).offline;
  // A page begun here and kept as "New page" (HORD-96) still shows an empty name box, so typing names it.
  const unnamed = !first.id && page.title === "New page";

  const saver = useMemo(() => new Saver(
    async (patch: Patch) => {
      const s = state.current;
      let out: PageRec;
      if (!s.id) {
        out = await api<PageRec>("create_page", { area: s.page.area, parent: s.page.parent?.id ?? undefined, title: named(patch.title ?? s.page.title), body: patch.body ?? s.page.body ?? "" });
        s.id = out.id;
        history.replaceState({}, "", `/r/${out.id}`);
      } else {
        out = await api<PageRec>("update", { id: s.id, ...patch, ...(patch.title !== undefined ? { title: named(patch.title) } : {}) });
      }
      s.page = { ...s.page, ...out, cover: s.page.cover }; // writing never changes the cover, and one may just have been chosen
      setPage(s.page);
      if (patch.title !== undefined || !first.id) refreshOutline().catch(() => {});
    },
    (text, err) => setSaved({ text, err }),
    (patch) => !!state.current.id || !!(patch.title ?? "").trim() || !!(patch.body ?? "").trim(), // kept as soon as anything is written (HORD-96)
    (e) => { if (e instanceof SignedOut) { onSignedOut(); return true; } return false; },
  ), []);

  useEffect(() => {
    document.title = `${page.title || "New page"} · Hord`;
    if (page.id) noteRecent({ id: page.id, title: page.title, where: page.area_name ?? area?.name, icon: page.area_icon ?? area?.icon });
  }, [page.id, page.title]);

  useEffect(() => {
    grow(titleRef.current);
    if (!state.current.id || isNew) titleRef.current?.focus();
  }, []);
  // Opening a sheet beside the page narrows it, and a longer title then needs another line.
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    let wide = el.clientWidth;
    const ro = new ResizeObserver(() => { if (el.clientWidth !== wide) { wide = el.clientWidth; grow(el); } });
    ro.observe(el);
    return () => ro.disconnect();
  }, [gen]);
  useEffect(() => { if (gen) grow(titleRef.current); }, [gen]); // a restored title sizes its box again

  // HORD-116: a long page reopens where it was left, on this device. A link to a heading wins; the caret isn't put back,
  // because focusing the text would bring a phone's keyboard up on every visit.
  useEffect(() => {
    const id = page.id;
    if (!id) return;
    const want = location.hash ? 0 : readPos()[id] ?? 0;
    let tries = 0, raf = 0, wait = 0;
    const restore = () => {
      // The text may still be coming in (the editor loads on the first page): wait, up to a second, for the page to be long enough.
      if (document.documentElement.scrollHeight - innerHeight >= want - 4 || tries++ > 60) { window.scrollTo(0, want); return; }
      raf = requestAnimationFrame(restore);
    };
    if (want) restore();
    const keep = () => {
      clearTimeout(wait);
      wait = window.setTimeout(() => {
        const all = readPos(); delete all[id]; all[id] = Math.round(scrollY);
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - 100))) delete all[k];
        try { localStorage.setItem(POS, JSON.stringify(all)); } catch { /* full or private: forget it */ }
      }, 200);
    };
    addEventListener("scroll", keep, { passive: true });
    return () => { cancelAnimationFrame(raf); clearTimeout(wait); removeEventListener("scroll", keep); };
  }, [page.id]);

  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") saver.flush(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); saver.flush(); };
  }, []);

  // HORD-68: a page goes to the bin at once, with the pages inside it; Undo or the bin brings it back.
  async function toBin() {
    if (!page.id) return;
    try {
      await saver.flush(); if (saver.patch) return;
      const out: any = await api("delete", { id: page.id });
      const id = page.id, name = page.title || "the page";
      await refreshOutline().catch(() => {});
      go(page.parent ? `/r/${page.parent.id}` : area ? `/a/${area.slug}` : "/");
      toast(`Moved ${name}${out.inside ? ` and ${out.inside} ${out.inside === 1 ? "page" : "pages"} inside it` : ""} to the bin.`,
        { undo: async () => { await api("restore", { bin: out.binned }); await refreshOutline().catch(() => {}); go(`/r/${id}`); } });
    } catch (e) { fail(e); }
  }

  async function togglePin() {
    if (!page.id) return;
    try {
      await api("pin", { id: page.id, pinned: !page.pinned });
      setPage({ ...page, pinned: !page.pinned });
      toast(page.pinned ? "Unpinned." : "Pinned. It's on the home screen now.");
      await refreshOutline();
    } catch (e) { fail(e); }
  }

  const trail = page.parents ?? (page.parent ? [page.parent] : []);

  return (
    <>
      <PageCover cover={page.cover} tint={tint} seed={light} />
      <TopBar trail={[
        ...(area ? [{ href: `/a/${area.slug}`, label: area.name, icon: area.icon }] : []),
        ...trail.map((t) => ({ href: `/r/${t.id}`, label: t.title, ...((t as any).icon ? { icon: (t as any).icon } : {}) })),
      ]} title={page.title || "New page"}
        add={page.id ? { label: "New page inside this one", icon: "file-plus", run: () => go(`/new-page?parent=${page.id}&area=${page.area}`) } : undefined}
        more={page.id && area ? [{ id: "add-page", label: `New page in ${area.name}`, icon: "file-text", run: () => go(`/new-page?area=${area.slug}`) },
          { id: "add-table", label: `New table in ${area.name}`, icon: "table", run: () => go(`/a/${area.slug}?new=table`) }] : undefined}>
        <span className="spacer" />
        <span className={`saved${savedText.err ? " err" : ""}`} id="saved" role="status" onClick={() => { if (savedText.err) saver.flush(); }}>{savedText.text}</span>
        {!offline && <ImageInsert compact opener={picture} put={(src, alt) => insert.current?.(src, alt)} />}
        {page.id && <button type="button" className="icon-btn" aria-label={page.pinned ? "Unpin" : "Pin to home"} aria-pressed={!!page.pinned} onClick={togglePin}>
          {page.pinned ? <PinnedIcon /> : <Icon name="push-pin" />}</button>}
        {/* Critic loop round 1 (19 Dec): Image and pin stay in the bar; downloading, history, moving and the bin share
            one menu (HORD-114's Markdown and print included), so the bar reads as a few tools, not a row of glyphs. */}
        {page.id && <DropdownMenu>
          <Tip label="More"><DropdownMenuTrigger asChild>
            <button type="button" className="icon-btn" id="bar-more" aria-label="More for this page"><Icon name="dots-three" /></button>
          </DropdownMenuTrigger></Tip>
          <DropdownMenuContent align="end" id="bar-more-menu">
            {!offline && <><DropdownMenuItem id="cover-btn" onSelect={() => setCovering(true)}><Icon name="image-square" />Choose a cover</DropdownMenuItem>
              <DropdownMenuSeparator /></>}
            <DropdownMenuItem id="export-md" onSelect={async () => { await saver.flush(); const p = state.current.page; saveFile(fileName(p.title, "md"), toMarkdown(p.title, p.body, location.origin)); }}>
              <Icon name="file-text" />Download as Markdown</DropdownMenuItem>
            <DropdownMenuItem id="export-pdf" onSelect={async () => { await saver.flush(); setTimeout(() => window.print(), 50); }}>
              <Icon name="printer" />Print or save as PDF</DropdownMenuItem>
            <DropdownMenuItem id="history-btn" onSelect={() => setHistory(true)}><Icon name="clock-counter-clockwise" />Earlier versions</DropdownMenuItem>
            <DropdownMenuItem id="move-btn" onSelect={() => setMoving(true)}><Icon name="arrows-out-cardinal" />Move</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem id="page-bin" onSelect={toBin}><Icon name="trash" />Move to bin</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </TopBar>
      <main id="main" className="page">
        {page.id && <HistorySheet<PageRec> id={page.id} open={showHistory} onOpenChange={setHistory} before={() => saver.flush()}
          onRestored={(out) => { state.current.page = { ...state.current.page, ...out }; setPage(state.current.page); setGen((g) => g + 1); refreshOutline().catch(() => {}); }} />}
        {page.id && <CoverSheet id={page.id} open={covering} onOpenChange={setCovering} cover={page.cover}
          onChange={(cover) => { state.current.page = { ...state.current.page, cover }; setPage((p) => ({ ...p, cover })); }} />}
        {page.id && <IconSheet open={picking} onOpenChange={setPicking} target={{ id: page.id }} current={page.icon}
          onPicked={(icon) => setPage((p) => ({ ...p, icon }))} trigger={page.icon
            ? <button type="button" id="page-icon" className="icon-btn page-stone" aria-label="Change icon"><Stone name={page.icon} /></button>
            : <button type="button" id="page-icon" className="add-icon"><Icon name="smiley" />Add icon</button>} />}
        {offline ? (
          <article>
            <h1 className="page-title" id="page-title-read">{page.title}</h1>
            <Reading body={page.body} id="reading" />
          </article>
        ) : (
          <div className="page-edit page-live" ref={live}>
            <textarea key={`t${gen}`} ref={titleRef} className="title-in" id="page-title" rows={1} aria-label="Title" placeholder="Name the page" defaultValue={unnamed ? "" : page.title}
              onInput={(e) => { grow(e.currentTarget); saver.change("title", e.currentTarget.value, 1200); }} onBlur={() => saver.flush()} />
            <Suspense fallback={<Reading body={page.body} />}>
              <LiveEditor key={`b${gen}`} body={page.body ?? ""} self={page.id} picture={picture} insert={insert} onChange={(md) => saver.change("body", md, 1500)} onBlur={() => saver.flush()}
                notes={notes.marks} activeNote={notes.active} onNote={page.id && !offline ? notes.start : undefined} />
            </Suspense>
            <NotesMargin notes={notes} host={live} />
            {!page.id && <p className="note">It's kept as soon as you write anything. With no name it's called New page.</p>}
          </div>
        )}
        {!offline && <NotesList notes={notes} className="narrow-only" />}
        {page.id && !!page.children?.length && (
          <section className="inside" aria-label="Pages inside"><h2 className="list-h">Inside this page</h2><ul className="list">{page.children.map((k) => (
            <li key={k.id}><A className="hit" href={`/r/${k.id}`}><PageMark icon={k.icon} /><span className="tx"><span className="t">{k.title}</span>
              {!!k.children && <span className="w">{k.children} {k.children === 1 ? "page" : "pages"} inside</span>}</span></A></li>
          ))}</ul></section>
        )}
        {page.id && !!page.linked_from?.length && (
          <section className="inside" id="linked-from" aria-label="Linked from"><h2 className="list-h">Linked from</h2><ul className="list">{page.linked_from.map((k) => (
            <li key={k.id}><A className="hit" href={`/r/${k.id}`}>{k.kind === "page" ? <PageMark icon={k.icon} /> : <Stone name={k.icon ?? undefined} />}<span className="tx"><span className="t">{k.title}</span>
              {k.where && <span className="w">{k.where}</span>}</span></A></li>
          ))}</ul></section>
        )}
        {page.id && <MentionedIn id={page.id} title={page.title} />}
        {page.updated_at && <p className="meta">Last changed {stamp(page.updated_at)}</p>}
      </main>
      {page.id && <MoveSheet open={moving} onOpenChange={setMoving} target={{ kind: "page", id: page.id, area: page.area, parent: page.parent?.id ?? page.parents?.at(-1)?.id ?? null }}
        onMoved={(out) => { state.current.page = { ...state.current.page, ...out }; setPage(state.current.page); }} />}
    </>
  );
}
