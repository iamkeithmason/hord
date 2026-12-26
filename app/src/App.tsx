// Hord app, v2 (Pages and design session, 9 Dec 2026): React, Vite and shadcn/ui in Hord's own theme.
// One full-width header; beneath it, off home, a rail of areas with the area's tree (HORD-26). On a phone, a bottom
// bar (Home, Areas, Search, New) and the areas in a drawer. Home is search first; pages read in Newsreader.
import { PanelEdge } from "./components/PanelEdge";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, local, noteRecent, NotOwner, Offline, sendUsage, SignedOut, supabase, TEST } from "@/lib/api";
import { startUsage, track } from "@/lib/usage";
import { AppContext, areaOf, collectionOf } from "@/lib/app";
import { NavContext, type Go } from "@/lib/nav";
import { HeadContext, type Head } from "@/lib/head";
import type { Collection, Outline, Rec } from "@/lib/types";
import { Nav } from "@/components/Nav";
import { Header, Rail, TabBar, Tree, type Here } from "@/components/Shell";
import { Sheet, SheetContent, SheetTitle, SIDE_SLOT } from "@/components/ui/sheet";
import { AreaScreen } from "@/screens/AreaScreen";
import { CollectionScreen } from "@/screens/CollectionScreen";
import { Home } from "@/screens/Home";
import { PageScreen } from "@/screens/PageScreen";
import { RecordSheet, rowMode } from "@/screens/RecordSheet";
import { useWide } from "@/lib/wide";
import { SignIn } from "@/screens/SignIn";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Icon } from "@/components/icons";
import { isMissing, Missing } from "@/screens/Missing";
import { ShelfScreen } from "@/screens/ShelfScreen";
import { BinScreen } from "@/screens/BinScreen";
import { ShareScreen } from "@/screens/ShareScreen";
import { ClipScreen } from "@/screens/ClipScreen";
import { KindleScreen } from "@/screens/KindleScreen";
import { Bones, type BonesKind } from "@/components/Bones";
import { loadEditor } from "@/lib/editor";
import { clippedText, prefill, sharedFill } from "@/lib/clipper";
import { htmlToMarkdown } from "@/lib/paste";
import { takeDraft } from "@/lib/drafts";
import { Palette, Shortcuts } from "@/components/Palette";

type Base =
  | { kind: "home" }
  | { kind: "collection"; slug: string }
  | { kind: "area"; slug: string }
  | { kind: "page"; page: Rec; isNew?: boolean; key: string }
  | { kind: "missing"; what?: string }
  | { kind: "shelf"; key: string }
  | { kind: "bin" }
  | { kind: "clip" }
  | { kind: "kindle" }
  | { kind: "share"; search: string };

const here = () => location.pathname + location.search;

export default function App() {
  const [auth, setAuth] = useState<"checking" | "in" | "out">(TEST ? "in" : "checking");
  const [signinMsg, setSigninMsg] = useState("");
  const [path, setPath] = useState(here());
  const [base, setBase] = useState<Base | null>(null);
  const [sheet, setSheet] = useState<{ rec: Rec; col: Collection } | null>(null);
  const [version, setVersion] = useState(0);
  const [outline, setOutline] = useState<Outline | null>(null);
  const [drawer, setDrawer] = useState(false);
  const wide = useWide();
  // The screen's trail, title and add action. The add action itself sits in a ref, so a new closure each render
  // doesn't re-render the shell; only a change in what the header shows does.
  const [head, setHeadState] = useState<Head>({ trail: [] });
  const addRun = useRef<(() => void) | undefined>(undefined);
  const moreRuns = useRef<Record<string, () => void>>({});
  const setHead = useCallback((h: Head) => {
    addRun.current = h.add?.run;
    moreRuns.current = Object.fromEntries((h.more ?? []).map((m) => [m.id, m.run]));
    const moreKey = (m?: Head["more"]) => (m ?? []).map((x) => x.id + x.label).join("|");
    setHeadState((prev) => {
      const same = prev.title === h.title && !!prev.inline === !!h.inline && prev.add?.label === h.add?.label && moreKey(prev.more) === moreKey(h.more)
        && JSON.stringify(prev.trail) === JSON.stringify(h.trail);
      return same ? prev : { trail: h.trail, title: h.title, inline: h.inline, add: h.add ? { label: h.add.label, icon: h.add.icon, run: () => addRun.current?.() } : undefined,
        more: h.more?.map((m) => ({ ...m, run: () => moreRuns.current[m.id]?.() })) };
    });
  }, []);
  // The tree beside the content: open until Keith folds it, then remembered (decided 9 Dec).
  const [treeOpen, setTreeOpen] = useState(() => local.get("tree") !== "closed");
  const toggleTree = () => setTreeOpen((o) => { local.set("tree", o ? "closed" : "open"); return !o; });
  type Note = { text: string; undo?: () => Promise<unknown>; error?: boolean; retry?: () => unknown };
  const [note, setNote] = useState<Note | null>(null);
  const toastTimer = useRef(0);
  const cols = useRef(new Map<string, Collection>());

  const show = useCallback((n: Note | null, ms = 0) => {
    setNote(n); clearTimeout(toastTimer.current);
    if (n && ms) toastTimer.current = window.setTimeout(() => setNote(null), ms);
  }, []);
  const toast = useCallback((text: string, opts?: { undo?: () => Promise<unknown> }) => {
    show({ text, undo: opts?.undo }, opts?.undo ? 8000 : 2600);
  }, [show]);

  const signedOut = useCallback((msg = "") => { setSheet(null); setSigninMsg(msg); setAuth("out"); }, []);

  // Errors stay until dismissed. The server's refusals are already plain sentences; anything else gets a plain cause.
  const fail = useCallback((e: unknown, retry?: () => unknown) => {
    if (e instanceof SignedOut) return signedOut("Signed out. Sign in again.");
    if (e instanceof NotOwner) return signedOut("That account isn't Hord's owner. Sign in with the owner's email.");
    console.error(e);
    track("error", { kind: e instanceof Offline ? "offline" : !navigator.onLine ? "no_signal" : (e as Error)?.name === "Error" ? "refused" : "unreached" });
    const msg = (e as Error)?.message ?? "";
    const plain = e instanceof Offline || /[.?!]$/.test(msg) && !/^(TypeError|Failed to fetch|NetworkError)/.test(msg) && !msg.startsWith("Hord error:")
      ? msg : !navigator.onLine ? "You're offline, so that wasn't kept." : "Hord couldn't reach its store, so that wasn't kept.";
    show({ text: plain, error: true, retry });
  }, [show]);

  const undo = async () => {
    const u = note?.undo;
    if (!u) return;
    show(null);
    try { await u(); setVersion((v) => v + 1); await refreshOutline(); show({ text: "Undone." }, 2600); } catch (e) { fail(e); }
  };
  const retry = () => { const r = note?.retry; show(null); r?.(); };
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // Keys (HORD-34): Cmd/Ctrl+K opens the command menu anywhere; /, N and ? work when nothing is being typed.
  const [palette, setPalette] = useState(false);
  const [keysOpen, setKeysOpen] = useState(false);
  const addRef = useRef<() => void>(() => {});
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((o) => !o); return; }
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, select, [contenteditable=true], [role=dialog], [role=menu]")) return;
      if (e.key === "/") {
        const box = document.getElementById("head-q") as HTMLInputElement | null;
        e.preventDefault();
        if (box) box.focus(); else go("/?find=1");
      } else if (e.key === "?") { e.preventDefault(); setKeysOpen(true); }
      else if (e.key === "n" || e.key === "N") { e.preventDefault(); addRef.current(); }
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  }, []);

  const go: Go = useCallback((to, opts) => {
    // The same address again (a second, impatient tap) adds no step to go back through.
    if (opts?.replace || to === here()) history.replaceState({}, "", to); else history.pushState({}, "", to);
    setPath(here());
    if (!opts?.keep) window.scrollTo(0, 0);
  }, []);

  const refreshOutline = useCallback(async () => { setOutline(await api<Outline>("outline")); }, []);

  async function collection(slug: string) {
    const hit = cols.current.get(slug);
    if (hit) return hit;
    const c = await api<Collection>("collection", { collection: slug });
    cols.current.set(slug, c);
    return c;
  }

  // Boot: check the session (the tests skip Supabase entirely), then load the outline.
  useEffect(() => {
    if (TEST) return;
    // Offline with a session kept on the device: go in and read the kept copies rather than ask for a sign-in
    // that can't arrive. The next call with a signal checks the session properly.
    const keptSession = () => { try { return !!localStorage.getItem("hord-auth"); } catch { return false; } };
    if (navigator.onLine === false && keptSession()) { setAuth("in"); return; }
    (async () => {
      const { data: { session } } = await (await supabase()).auth.getSession();
      setAuth(session ? "in" : "out");
    })().catch(() => setAuth(keptSession() ? "in" : "out"));
  }, []);
  useEffect(() => { if (auth === "in") refreshOutline().catch(fail); }, [auth]);

  // HORD-122: log use (names and ids only) once signed in; each screen and open row is one line.
  useEffect(() => { if (auth === "in") startUsage(sendUsage); }, [auth]);
  const seen = !base ? "" : base.kind === "collection" || base.kind === "area" ? `${base.kind}:${base.slug}`
    : base.kind === "page" ? `page:${base.page.id ?? base.key}` : base.kind === "shelf" ? `shelf:${base.key}` : base.kind;
  useEffect(() => {
    if (!base) return;
    track("screen", { screen: base.kind === "page" && base.isNew ? "new_page" : base.kind,
      ...(base.kind === "collection" ? { table: base.slug } : base.kind === "area" ? { area: base.slug } : {}) },
      base.kind === "page" ? { record_id: base.page.id } : undefined);
  }, [seen]);
  useEffect(() => {
    if (sheet) track("screen", { screen: sheet.rec.id ? "row" : "new_row", table: sheet.col.slug }, { collection_id: sheet.col.id, record_id: sheet.rec.id });
  }, [sheet?.rec.id ?? (sheet ? "new" : null)]);
  useEffect(() => {
    const pop = () => setPath(here());
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);

  // The editor's code comes ahead of the first row or page, once the first screen has had the connection to itself.
  useEffect(() => {
    if (!outline || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const t = setTimeout(() => loadEditor().catch(() => { /* the row or page that needs it asks again */ }), 1500);
    return () => clearTimeout(t);
  }, [!outline]);

  // A row or page that takes more than a moment shows its shape while it's fetched (Keith, 26 Dec: a tap with no answer
  // got a second tap).
  const [opening, setOpening] = useState(false);
  // A row changed since its table last read its rows: read them once no row is open.
  const changed = useRef(false);
  const rowLeft = (c: boolean) => {
    changed.current ||= c;
    if (changed.current && !location.pathname.startsWith("/r/")) { changed.current = false; refresh(); }
  };

  // Each address decides what sits behind (home, a table, an area, a page) and whether a row's sheet is open.
  useEffect(() => {
    if (auth !== "in") return;
    const url = new URL(path, location.origin);
    const p = url.pathname;
    let m: RegExpMatchArray | null;
    // An answer that arrives after another address was asked for is dropped: it would open its row over the wrong screen.
    let live = true;
    const slow = setTimeout(() => setOpening(true), 150);
    const settled = () => { if (live) { clearTimeout(slow); setOpening(false); } };
    (async () => {
      if (p === "/") { setSheet(null); setBase({ kind: "home" }); return; }
      if ((m = p.match(/^\/c\/([a-z0-9-]+)$/))) { setSheet(null); setBase({ kind: "collection", slug: m[1] }); return; }
      if ((m = p.match(/^\/a\/([a-z0-9-]+)$/))) { setSheet(null); setBase({ kind: "area", slug: m[1] }); return; }
      if (p === "/bin") { setSheet(null); setBase({ kind: "bin" }); return; }
      if (p === "/clip") { setSheet(null); setBase({ kind: "clip" }); return; }
      if (p === "/kindle") { setSheet(null); setBase({ kind: "kindle" }); return; }
      if (p === "/share") { setSheet(null); setBase({ kind: "share", search: url.search }); return; }
      if ((m = p.match(/^\/s\/(.+)$/))) { setSheet(null); setBase({ kind: "shelf", key: decodeURIComponent(m[1]) }); return; }
      if (p === "/new-page") {
        const parent = url.searchParams.get("parent");
        setSheet(null);
        setBase({ kind: "page", isNew: true, key: `new-${Date.now()}`, page: {
          id: null as unknown as string, collection: null, title: "", body: "", properties: {},
          area: url.searchParams.get("area"), parent: parent ? { id: parent, title: "" } : null,
        } });
        return;
      }
      if (p === "/r/new") {
        // ?in=<table> and values (HORD-70): the clipper opens a New row already filled in from a shop page.
        const into = url.searchParams.get("in");
        const slug = into && /^[a-z0-9-]+$/.test(into) ? into : base?.kind === "collection" ? base.slug : local.get("collection") ?? "parked-actions";
        const col = await collection(slug);
        if (!live) return;
        const sp = col.schema.find((x) => x.type === "status");
        const first = sp?.options?.find((o) => o.group === "todo") ?? sp?.options?.[0];
        const draft = into && url.searchParams.get("draft") ? takeDraft(slug) : null; // HORD-86: a row read from a PDF
        const shared = into && url.searchParams.get("shared") ? sharedFill(col, url.searchParams) : null; // HORD-135
        const given = draft ?? shared ?? (into ? prefill(col, url.searchParams) : null);
        // HORD-108: the article clipper sends the text in the #fragment; read once, then dropped from the address.
        const article = (into && !draft ? clippedText(location.hash, htmlToMarkdown) : null)
          ?.replace(/^#\s+(.+)\n+/, (all, h: string) => (h.trim() === given?.title ? "" : all)) || null; // the title heads the row already
        if (location.hash.startsWith("#clip=")) history.replaceState(history.state, "", location.pathname + location.search);
        const from = (() => { try { return new URL(url.searchParams.get("source") ?? "").hostname.replace(/^www\./, ""); } catch { return ""; } })();
        const articleNote = article && `Read from ${from || "the page you were on"}: about ${article.split(/\s+/).length.toLocaleString("en-GB")} words. Check it, then keep it.`;
        if (base?.kind !== "collection" || base.slug !== slug) setBase({ kind: "collection", slug });
        setSheet({ col, rec: { id: null as unknown as string, collection: slug, title: given?.title ?? "",
          properties: { ...(first && sp ? { [sp.name]: first.name } : {}), ...(given?.properties ?? {}) }, body: draft?.body ?? article ?? (shared?.body ? shared.body + (col.template ? `\n${col.template}` : "") : col.template) ?? "",
          ...(draft ? { clipped: draft.note } : articleNote ? { clipped: articleNote } : given ? { clipped: true } : {}) } });
        return;
      }
      if ((m = p.match(/^\/r\/([0-9a-f-]{36})$/i))) {
        if (base?.kind === "collection") collection(base.slug).catch(() => { /* asked again below, where it can say so */ }); // most likely its table: both reads at once
        const rec = await api<Rec>("fetch", { id: m[1] });
        if (!live) return;
        if (rec.collection) {
          const col = await collection(rec.collection);
          if (!live) return;
          if (base?.kind !== "collection" || base.slug !== rec.collection) setBase({ kind: "collection", slug: rec.collection });
          noteRecent({ id: rec.id, title: rec.title, where: col.name, icon: col.icon });
          setSheet({ rec, col });
        } else {
          setSheet(null);
          setBase({ kind: "page", page: rec, key: rec.id });
        }
        return;
      }
      setSheet(null); setBase({ kind: "missing" });
    })().then(settled, (e) => {
      if (!live) return;
      settled();
      if (isMissing(e)) { setSheet(null); setBase({ kind: "missing", what: "There's no page or row at this address." }); return; }
      fail(e); if (!base) setBase({ kind: "home" });
    });
    return () => { live = false; clearTimeout(slow); setOpening(false); };
  }, [path, auth]);

  async function signOut() {
    setDrawer(false);
    if (!TEST) await (await supabase()).auth.signOut({ scope: "local" });
    signedOut("Signed out on this device.");
  }

  // What this address will draw, for the moments before anything is known about it.
  const shape: BonesKind = path === "/" || path.startsWith("/?") ? "home" : path.startsWith("/c/") ? "table" : path.startsWith("/a/") ? "area" : "page";
  if (auth === "checking") return <main id="main"><Bones kind={shape} /></main>;
  if (auth === "out") return <SignIn message={signinMsg} onIn={() => { setSigninMsg(""); setAuth("in"); }} />;

  const current: Here = base?.kind === "collection" ? { collection: base.slug, area: collectionOf(outline, base.slug)?.area ?? null }
    : base?.kind === "area" ? { area: base.slug }
      : base?.kind === "page" ? { area: base.page.area ?? null, id: base.page.id } : !base && shape !== "home" ? {} : { home: true };
  // A screen knows its own area best (a page just moved keeps its old one in the route until the next visit).
  const trailArea = head.trail.find((c) => c.href.startsWith("/a/"))?.href.slice(3);
  if (trailArea && !current.home) current.area = trailArea;
  const onAdd = () => addRun.current?.();
  addRef.current = () => { if (head.add) onAdd(); };

  // A row opens beside its table on a computer (HORD-46), so the table stays live; otherwise over it.
  const panel = !!sheet && rowMode(sheet.col, wide) === "panel";
  const rowSheet = sheet && (
    <RecordSheet key={sheet.rec.id ?? "new"} rec={sheet.rec} col={sheet.col}
      onSignedOut={() => signedOut("Signed out. Sign in again; your last change wasn't kept.")}
      onCol={(c) => { cols.current.set(c.slug, c); setSheet((s) => s && { ...s, col: c }); }}
      onLeft={rowLeft}
      onClose={(slug) => { setSheet(null); go(`/c/${slug}`, { keep: true }); }} />
  );

  let screen = <main id="main"><Bones kind={shape} /></main>;
  if (base?.kind === "home") screen = <Home key={path} />;
  else if (base?.kind === "collection") screen = <CollectionScreen key={base.slug} slug={base.slug} version={version} onNew={() => go("/r/new")} />;
  else if (base?.kind === "area") screen = <AreaScreen key={base.slug} slug={base.slug} />;
  else if (base?.kind === "shelf") screen = <ShelfScreen key={base.key} shelfKey={base.key} />;
  else if (base?.kind === "bin") screen = <BinScreen key={path} />;
  else if (base?.kind === "clip") screen = <ClipScreen />;
  else if (base?.kind === "kindle") screen = <KindleScreen />;
  else if (base?.kind === "share") screen = <ShareScreen search={base.search} />;
  else if (base?.kind === "missing") screen = <Missing key={path} what={base.what} />;
  else if (base?.kind === "page") screen = <PageScreen key={base.key} page={base.page} isNew={base.isNew} onSignedOut={() => signedOut("Signed out. Sign in again; your last change wasn't kept.")} />;

  const beside = base?.kind === "collection" && !sheet && wide && (() => { const c = cols.current.get(base.slug); return !c || rowMode(c, wide) === "panel"; })();
  const openingBar = <div className="sheet-bar"><button type="button" className="icon-btn" id="opening-back" aria-label="Back" onClick={() => history.back()}><Icon name="arrow-left" /></button></div>;

  return (
    <NavContext.Provider value={{ path, go }}>
      <AppContext.Provider value={{ outline, refreshOutline, toast, fail, refresh }}>
      <HeadContext.Provider value={{ setHead }}>
      <TooltipProvider delayDuration={400}>
        <a className="skip" href="#main">Skip to content</a>
        <Header head={head} here={current} onAdd={onAdd} onSignOut={signOut} onShortcuts={() => setKeysOpen(true)} onPalette={() => setPalette(true)} />
        <div className={`shell${current.home ? " is-home" : ""}${treeOpen ? " tree-open" : ""}${(sheet && panel) || (opening && beside) ? " panel-open" : ""}`} id="home">
          {!current.home && <Rail here={current} treeOpen={treeOpen} onToggle={toggleTree} />}
          {!current.home && treeOpen && <Tree here={current} onFold={toggleTree} />}
          <div className="page-col">{screen}</div>
          {/* The side column (HORD-46, 72): an open row, and the sheets that open beside the page on a computer. */}
          {!current.home && <div className="side-col" id={SIDE_SLOT}>{sheet && panel ? <><PanelEdge />{rowSheet}</> : opening && beside && <aside className="row-panel opening" id="opening">{openingBar}<Bones kind="page" /></aside>}</div>}
        </div>
        <TabBar head={head} onAreas={() => setDrawer(true)} onAdd={onAdd} />
        <Palette open={palette} onOpenChange={setPalette} addLabel={head.add?.label} onAdd={onAdd} onShortcuts={() => setKeysOpen(true)} />
        <Shortcuts open={keysOpen} onOpenChange={setKeysOpen} />
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" id="drawer" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
            <SheetTitle className="sr-only">Areas</SheetTitle>
            <Nav current={current} onPick={() => setDrawer(false)} onSignOut={signOut} />
          </SheetContent>
        </Sheet>
        {sheet && !panel && rowSheet}
        {opening && !wide && base && !sheet && <div className="sheet-panel opening" id="opening">{openingBar}<Bones kind="page" /></div>}
        <div id="toast" className={note?.error ? "toast err-toast" : "toast"} role={note?.error ? "alert" : "status"} hidden={!note}
          onMouseDown={(e) => e.preventDefault()}>
          {note?.error && <Icon name="warning-circle" />}
          <span className="msg">{note?.text}</span>
          {note?.undo && <button type="button" id="toast-undo" onClick={undo}>Undo</button>}
          {note?.error && note.retry && <button type="button" id="toast-retry" onClick={retry}>Retry</button>}
          {note?.error && <button type="button" id="toast-close" aria-label="Dismiss" onClick={() => show(null)}><Icon name="x" /></button>}
        </div>
      </TooltipProvider>
      </HeadContext.Provider>
      </AppContext.Provider>
    </NavContext.Provider>
  );
}
