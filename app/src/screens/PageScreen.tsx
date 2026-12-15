// A standalone page: read in Newsreader; Edit turns it into plain markdown that autosaves.
import { pasteRich } from "../lib/paste";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { caretAnchor, rehypeLines, restoreAnchor, type Anchor } from "@/lib/anchor";
import ReactMarkdown from "react-markdown";
import { mentionsToMarkdown } from "@/lib/mentions";
import remarkGfm from "remark-gfm";
import { api, noteRecent, SignedOut } from "@/lib/api";
import { areaOf, useApp } from "@/lib/app";
import { lazy, Suspense } from "react";

// HORD-24 trial: write where you read, on Scratch pages only.
const LiveEditor = lazy(() => import("@/components/LiveEditor"));
const TRIAL_AREAS = new Set(["scratch"]);
import { stamp } from "@/lib/dates";
import { A, internalPath, useNav } from "@/lib/nav";
import { TableEmbed } from "@/components/TableEmbed";
import { grow, Saver, type Patch } from "@/lib/saver";
import type { Rec } from "@/lib/types";
import { Icon, PageMark, PinnedIcon, Stone } from "@/components/icons";
import { IconSheet } from "@/components/IconSheet";
import { TopBar } from "@/components/TopBar";
import { Tip } from "@/components/ui/tooltip";
import { MoveSheet } from "@/components/MoveSheet";
import { ImageInsert } from "@/components/ImageInsert";
import { TextAssist } from "@/components/TextAssist";
import { mdImg } from "@/components/Md";

type PageRec = Rec & { area_name?: string; area_icon?: string; parents?: { id: string; title: string; icon?: string | null }[] };

// HORD-96: a page with text but no name is kept as "New page" rather than lost.
const named = (t: string | undefined) => (t ?? "").trim() ? t! : "New page";

export function PageScreen({ page: first, isNew, onSignedOut }: { page: PageRec; isNew?: boolean; onSignedOut: () => void }) {
  const { outline, refreshOutline, toast, fail } = useApp();
  const { go } = useNav();
  const [page, setPage] = useState<PageRec>(first);
  const [editing, setEditing] = useState(!!isNew);
  const [moving, setMoving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [savedText, setSaved] = useState<{ text: string; err?: boolean }>({ text: (first as any).offline ? "Offline copy" : "" });
  const state = useRef({ id: first.id as string | null, page: first });
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // HORD-112: where the caret was in the body, so the formatted text comes back at the same place.
  const touched = useRef(false), anchor = useRef<Anchor | null>(null);
  useLayoutEffect(() => {
    if (editing || !anchor.current) return;
    restoreAnchor(document.getElementById("reading"), anchor.current);
    anchor.current = null;
  }, [editing]);
  const area = areaOf(outline, page.area);
  const live = !!area && TRIAL_AREAS.has(area.slug);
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
      s.page = { ...s.page, ...out };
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
    if (!editing && !live) return;
    grow(titleRef.current); grow(bodyRef.current);
    if (!state.current.id) titleRef.current?.focus();
  }, [editing, live]);

  useEffect(() => {
    const away = () => { if (document.visibilityState === "hidden") saver.flush(); };
    document.addEventListener("visibilitychange", away);
    return () => { document.removeEventListener("visibilitychange", away); saver.flush(); };
  }, []);

  async function toggleEdit() {
    if (editing) {
      await saver.flush(); if (saver.patch) return;
      anchor.current = touched.current ? caretAnchor(bodyRef.current) : null;
      touched.current = false;
    }
    setEditing(!editing);
  }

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
      <TopBar trail={[
        ...(area ? [{ href: `/a/${area.slug}`, label: area.name, icon: area.icon }] : []),
        ...trail.map((t) => ({ href: `/r/${t.id}`, label: t.title, ...((t as any).icon ? { icon: (t as any).icon } : {}) })),
      ]} title={page.title || "New page"}
        add={page.id ? { label: "New page inside this one", icon: "file-plus", run: () => go(`/new-page?parent=${page.id}&area=${page.area}`) } : undefined}
        more={page.id && area ? [{ id: "add-page", label: `New page in ${area.name}`, icon: "file-text", run: () => go(`/new-page?area=${area.slug}`) },
          { id: "add-table", label: `New table in ${area.name}`, icon: "table", run: () => go(`/a/${area.slug}?new=table`) }] : undefined}>
        <span className="spacer" />
        <span className={`saved${savedText.err ? " err" : ""}`} id="saved" role="status" onClick={() => { if (savedText.err) saver.flush(); }}>{savedText.text}</span>
        {page.id && <button type="button" className="icon-btn" aria-label={page.pinned ? "Unpin" : "Pin to home"} aria-pressed={!!page.pinned} onClick={togglePin}>
          {page.pinned ? <PinnedIcon /> : <Icon name="push-pin" />}</button>}
        {page.id && <button type="button" className="icon-btn" id="move-btn" aria-label="Move" onClick={() => setMoving(true)}>
          <Icon name="arrows-out-cardinal" /></button>}
        {page.id && <Tip label="Move to bin"><button type="button" className="icon-btn" id="page-bin" aria-label="Move to bin" onClick={toBin}>
          <Icon name="trash" /></button></Tip>}
        {/* HORD-15: the toggle says what it does, in words: Edit while reading, Done while writing. */}
        {!live && <button type="button" className={`word-btn${editing ? " on" : ""}`} id="edit-btn" onClick={toggleEdit}>
          <Icon name={editing ? "check" : "pencil-simple"} />{editing ? "Done" : "Edit"}</button>}
      </TopBar>
      <main id="main" className="page">
        {page.id && <IconSheet open={picking} onOpenChange={setPicking} target={{ id: page.id }} current={page.icon}
          onPicked={(icon) => setPage((p) => ({ ...p, icon }))} trigger={page.icon
            ? <button type="button" id="page-icon" className="icon-btn page-stone" aria-label="Change icon"><Stone name={page.icon} /></button>
            : <button type="button" id="page-icon" className="add-icon"><Icon name="smiley" />Add icon</button>} />}
        {live ? (
          <div className="page-edit page-live">
            <textarea ref={titleRef} className="title-in" id="page-title" rows={1} aria-label="Title" placeholder="Name the page" defaultValue={unnamed ? "" : page.title}
              onInput={(e) => { grow(e.currentTarget); saver.change("title", e.currentTarget.value, 1200); }} onBlur={() => saver.flush()} />
            <Suspense fallback={<div className="reading"><p className="empty">Opening the page…</p></div>}>
              <LiveEditor body={page.body ?? ""} self={page.id} onChange={(md) => saver.change("body", md, 1500)} onBlur={() => saver.flush()} />
            </Suspense>
            <p className="long-hint">Type @ to link a page or row, or / at the start of a line for headings, lists, tables and more. Markdown shortcuts work too.</p>
          </div>
        ) : editing ? (
          <div className="page-edit">
            <textarea ref={titleRef} className="title-in" id="page-title" rows={1} aria-label="Title" placeholder="Name the page" defaultValue={unnamed ? "" : page.title}
              onInput={(e) => { grow(e.currentTarget); saver.change("title", e.currentTarget.value, 1200); }} onBlur={() => saver.flush()} />
            <div className="page-tools" role="toolbar" aria-label="Add to the page"><ImageInsert box={bodyRef} fresh={() => !touched.current} /></div>
            <textarea ref={bodyRef} className="body-in field" id="page-body" aria-label="Page text, in markdown" placeholder="Write in markdown" defaultValue={page.body ?? ""} onPaste={pasteRich} onFocus={() => { touched.current = true; }}
              onInput={(e) => { grow(e.currentTarget); saver.change("body", e.currentTarget.value, 1500); }} onBlur={() => saver.flush()} />
            <TextAssist box={bodyRef} self={page.id} embeds />
            <p className="long-hint">Type @ to link a page or row, or / at the start of a line for headings, lists and more.</p>
            {!page.id && <p className="note">It's kept as soon as you write anything. With no name it's called New page.</p>}
          </div>
        ) : (
          <article>
            <h1 className="page-title" id="page-title-read">{page.title}</h1>
            <div className="reading" id="reading">
              {page.body?.trim()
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
                }}>{mentionsToMarkdown(page.body)}</ReactMarkdown>
                : <p className="empty">Nothing written here yet.</p>}
            </div>
          </article>
        )}
        {page.id && !!page.children?.length && (
          <section className="inside" aria-label="Pages inside"><h2 className="list-h">Inside this page</h2><ul className="list">{page.children.map((k) => (
            <li key={k.id}><A className="hit" href={`/r/${k.id}`}><PageMark icon={k.icon} /><span className="tx"><span className="t">{k.title}</span>
              {!!k.children && <span className="w">{k.children} {k.children === 1 ? "page" : "pages"} inside</span>}</span></A></li>
          ))}</ul></section>
        )}
        {page.id && (live || !editing) && !!page.linked_from?.length && (
          <section className="inside" id="linked-from" aria-label="Linked from"><h2 className="list-h">Linked from</h2><ul className="list">{page.linked_from.map((k) => (
            <li key={k.id}><A className="hit" href={`/r/${k.id}`}>{k.kind === "page" ? <PageMark icon={k.icon} /> : <Stone name={k.icon ?? undefined} />}<span className="tx"><span className="t">{k.title}</span>
              {k.where && <span className="w">{k.where}</span>}</span></A></li>
          ))}</ul></section>
        )}
        {page.updated_at && (live || !editing) && <p className="meta">Last changed {stamp(page.updated_at)}</p>}
      </main>
      {page.id && <MoveSheet open={moving} onOpenChange={setMoving} target={{ kind: "page", id: page.id, area: page.area, parent: page.parent?.id ?? page.parents?.at(-1)?.id ?? null }}
        onMoved={(out) => { state.current.page = { ...state.current.page, ...out }; setPage(state.current.page); }} />}
    </>
  );
}
