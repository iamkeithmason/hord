// Hord app, v2 (Pages and design session, 9 Dec 2026): React, Vite and shadcn/ui in Hord's own theme.
// Areas sit in a sidebar from 900 px and in a drawer on the phone; home is search first; pages read in Newsreader.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, local, noteRecent, NotOwner, Offline, SignedOut, supabase, TEST } from "@/lib/api";
import { AppContext, areaOf, collectionOf } from "@/lib/app";
import { NavContext, type Go } from "@/lib/nav";
import type { Collection, Outline, Rec } from "@/lib/types";
import { Nav } from "@/components/Nav";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { AreaScreen } from "@/screens/AreaScreen";
import { CollectionScreen } from "@/screens/CollectionScreen";
import { Home } from "@/screens/Home";
import { PageScreen } from "@/screens/PageScreen";
import { RecordSheet } from "@/screens/RecordSheet";
import { SignIn } from "@/screens/SignIn";

type Base =
  | { kind: "home" }
  | { kind: "collection"; slug: string }
  | { kind: "area"; slug: string }
  | { kind: "page"; page: Rec; isNew?: boolean; key: string };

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
  const [toastText, setToast] = useState("");
  const toastTimer = useRef(0);
  const cols = useRef(new Map<string, Collection>());

  const toast = useCallback((text: string) => {
    setToast(text); clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  const signedOut = useCallback((msg = "") => { setSheet(null); setSigninMsg(msg); setAuth("out"); }, []);

  const fail = useCallback((e: unknown) => {
    if (e instanceof SignedOut) return signedOut("Signed out. Sign in again.");
    if (e instanceof NotOwner) return signedOut("That account isn't Hord's owner. Sign in with the owner's email.");
    if (e instanceof Offline) return toast(e.message);
    console.error(e);
    toast(`Something went wrong: ${(e as Error).message}`);
  }, []);

  const go: Go = useCallback((to, opts) => {
    if (opts?.replace) history.replaceState({}, "", to); else history.pushState({}, "", to);
    setPath(here());
    window.scrollTo(0, 0);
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
  useEffect(() => {
    const pop = () => setPath(here());
    addEventListener("popstate", pop);
    return () => removeEventListener("popstate", pop);
  }, []);

  // Each address decides what sits behind (home, a table, an area, a page) and whether a row's sheet is open.
  useEffect(() => {
    if (auth !== "in") return;
    const url = new URL(path, location.origin);
    const p = url.pathname;
    let m: RegExpMatchArray | null;
    (async () => {
      if (p === "/") { setSheet(null); setBase({ kind: "home" }); return; }
      if ((m = p.match(/^\/c\/([a-z0-9-]+)$/))) { setSheet(null); setBase({ kind: "collection", slug: m[1] }); return; }
      if ((m = p.match(/^\/a\/([a-z0-9-]+)$/))) { setSheet(null); setBase({ kind: "area", slug: m[1] }); return; }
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
        const slug = base?.kind === "collection" ? base.slug : local.get("collection") ?? "parked-actions";
        const col = await collection(slug);
        const sp = col.schema.find((x) => x.type === "status");
        const first = sp?.options?.find((o) => o.group === "todo") ?? sp?.options?.[0];
        if (base?.kind !== "collection" || base.slug !== slug) setBase({ kind: "collection", slug });
        setSheet({ col, rec: { id: null as unknown as string, collection: slug, title: "", properties: first && sp ? { [sp.name]: first.name } : {}, body: "" } });
        return;
      }
      if ((m = p.match(/^\/r\/([0-9a-f-]{36})$/i))) {
        const rec = await api<Rec>("fetch", { id: m[1] });
        if (rec.collection) {
          const col = await collection(rec.collection);
          if (base?.kind !== "collection" || base.slug !== rec.collection) setBase({ kind: "collection", slug: rec.collection });
          noteRecent({ id: rec.id, title: rec.title, where: col.name, icon: col.icon });
          setSheet({ rec, col });
        } else {
          setSheet(null);
          setBase({ kind: "page", page: rec, key: rec.id });
        }
        return;
      }
      go("/", { replace: true });
    })().catch((e) => { fail(e); if (!base) setBase({ kind: "home" }); });
  }, [path, auth]);

  async function signOut() {
    setDrawer(false);
    if (!TEST) await (await supabase()).auth.signOut({ scope: "local" });
    signedOut("Signed out on this device.");
  }

  if (auth === "checking") return null;
  if (auth === "out") return <SignIn message={signinMsg} onIn={() => { setSigninMsg(""); setAuth("in"); }} />;

  const current = base?.kind === "collection" ? { collection: base.slug, area: collectionOf(outline, base.slug)?.area ?? null }
    : base?.kind === "area" ? { area: base.slug }
      : base?.kind === "page" ? { area: base.page.area ?? null, id: base.page.id } : {};

  let screen = null;
  if (base?.kind === "home") screen = <Home />;
  else if (base?.kind === "collection") screen = <CollectionScreen key={base.slug} slug={base.slug} version={version} onNew={() => go("/r/new")} />;
  else if (base?.kind === "area") screen = <AreaScreen key={base.slug} slug={base.slug} />;
  else if (base?.kind === "page") screen = <PageScreen key={base.key} page={base.page} isNew={base.isNew} onSignedOut={() => signedOut("Signed out. Sign in again; your last change wasn't kept.")} />;

  return (
    <NavContext.Provider value={{ path, go }}>
      <AppContext.Provider value={{ outline, refreshOutline, toast, fail, openDrawer: () => setDrawer(true) }}>
        <div className="shell" id="home">
          <aside className="side"><Nav current={current} onSignOut={signOut} /></aside>
          <div className="page-col">{screen}</div>
        </div>
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" id="drawer" aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()}>
            <SheetTitle className="sr-only">Areas</SheetTitle>
            <Nav current={current} onPick={() => setDrawer(false)} onSignOut={signOut} />
          </SheetContent>
        </Sheet>
        {sheet && (
          <RecordSheet key={sheet.rec.id ?? "new"} rec={sheet.rec} col={sheet.col}
            onSignedOut={() => signedOut("Signed out. Sign in again; your last change wasn't kept.")}
            onClose={(kept, slug) => { setSheet(null); if (kept) setVersion((v) => v + 1); go(`/c/${slug}`); }} />
        )}
        <div id="toast" className="toast" role="status" hidden={!toastText}>{toastText}</div>
      </AppContext.Provider>
    </NavContext.Provider>
  );
}
