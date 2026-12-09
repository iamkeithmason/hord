// The shell around every screen (HORD-26): one full-width header, the same everywhere; beneath it, off the home
// screen, a rail of areas that opens to the area's tree. On a phone the header is ← and the step above, and the
// rail becomes a bottom bar: Home, Areas, Search, New.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, local } from "@/lib/api";
import { areaOf, HIDDEN, useApp } from "@/lib/app";
import type { Head } from "@/lib/head";
import { A, useNav } from "@/lib/nav";
import type { CollectionSummary, PageRef } from "@/lib/types";
import { Icon, PageMark, Stone } from "./icons";

export interface Here { area?: string | null; collection?: string | null; id?: string | null; home?: boolean }

// A small menu that closes on a click outside it or on Escape.
function useMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", esc);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", esc); };
  }, [open]);
  return { open, setOpen, ref };
}

export function Header({ head, here, onAdd, onSignOut }: { head: Head; here: Here; onAdd: () => void; onSignOut: () => void }) {
  const { outline } = useApp();
  const { go, path } = useNav();
  const area = areaOf(outline, here.area);
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const switcher = useMenu();
  const more = useMenu();
  const [q, setQ] = useState("");
  useEffect(() => { switcher.setOpen(false); more.setOpen(false); }, [path]);

  // The area sits in the switcher, so the trail shows only the steps below it.
  const steps = head.trail.filter((c) => !c.href.startsWith("/a/"));
  const up = head.trail[head.trail.length - 1];

  function search(e: FormEvent) {
    e.preventDefault();
    const words = q.trim();
    if (words) { setQ(""); go(`/?q=${encodeURIComponent(words)}`); }
  }

  return (
    <header className="apphead" id="top">
      {up
        ? <A href={up.href} className="up-link" id="up-link" aria-label={`Back to ${up.label}`}><Icon name="arrow-left" /><span className="lbl">{up.label}</span></A>
        : <A href="/" className="wordmark phone-only" aria-label="Hord, home"><img src="/icons/emblem.svg" alt="" />Hord</A>}
      <nav className="trail" id="trail" aria-label="Where you are">
        <A href="/" className="wordmark" aria-label="Hord, home"><img src="/icons/emblem.svg" alt="" />Hord</A>
        <span className="sep" aria-hidden="true">/</span>
        <div className="menu-wrap" ref={switcher.ref}>
          <button type="button" className="switch" id="area-switch" aria-haspopup="menu" aria-expanded={switcher.open} onClick={() => switcher.setOpen(!switcher.open)}>
            {area ? <><Stone name={area.icon} /><span className="lbl">{area.name}</span></> : <span className="lbl">{here.home ? "All areas" : "Across areas"}</span>}
            <Icon name="caret-down" className="caret" solid />
          </button>
          {switcher.open && (
            <div className="menu" role="menu" id="area-menu">
              {areas.map((a) => (
                <A key={a.slug} role="menuitem" href={`/a/${a.slug}`} aria-current={a.slug === here.area ? "true" : undefined}><Stone name={a.icon} /><span className="lbl">{a.name}</span></A>
              ))}
            </div>
          )}
        </div>
        {steps.map((c) => (
          <span key={c.href} className="step"><span className="sep" aria-hidden="true">/</span><A href={c.href}>{c.icon && <Stone name={c.icon} />}<span className="lbl">{c.label}</span></A></span>
        ))}
        {head.title && <span className="step"><span className="sep" aria-hidden="true">/</span><span className="now" id="trail-now">{head.title}</span></span>}
      </nav>
      <span className="spacer" />
      {!here.home && (
        <form role="search" className="head-search" onSubmit={search}>
          <Icon name="magnifying-glass" />
          <input id="head-q" type="search" placeholder={`Search ${area ? area.name : "Hord"}…`} aria-label="Search" autoComplete="off"
            value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
      )}
      {head.add && <button type="button" className="head-add" id="add" aria-label={head.add.label} title={head.add.label} onClick={onAdd}><Icon name="plus" /></button>}
      <div className="menu-wrap" ref={more.ref}>
        <button type="button" className="icon-btn" id="more-btn" aria-label="More" aria-haspopup="menu" aria-expanded={more.open} onClick={() => more.setOpen(!more.open)}><Icon name="dots-three-vertical" /></button>
        {more.open && (
          <div className="menu end" role="menu">
            <button type="button" role="menuitem" id="sign-out" onClick={onSignOut}><Icon name="sign-out" /><span className="lbl">Sign out on this device</span></button>
          </div>
        )}
      </div>
    </header>
  );
}

export function Rail({ here, treeOpen, onToggle }: { here: Here; treeOpen: boolean; onToggle: () => void }) {
  const { outline } = useApp();
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  return (
    <aside className="rail" id="rail" aria-label="Areas">
      <A href="/" className="rail-btn" aria-label="Home" title="Home"><Icon name="house" /></A>
      <span className="rail-rule" />
      {areas.map((a) => (
        <A key={a.slug} href={`/a/${a.slug}`} className="rail-btn" aria-label={a.name} title={a.name} aria-current={a.slug === here.area ? "true" : undefined}><Stone name={a.icon} /></A>
      ))}
      <span className="spacer" />
      <button type="button" className="rail-btn" id="tree-btn" aria-label={treeOpen ? "Fold the tree away" : "Open the tree"} aria-expanded={treeOpen} aria-controls="tree" onClick={onToggle}>
        <Icon name={treeOpen ? "caret-double-left" : "caret-double-right"} />
      </button>
    </aside>
  );
}

// A page in the tree; the pages inside it are fetched when it opens.
function TreePage({ p, here }: { p: PageRef; here: Here }) {
  const { fail } = useApp();
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState<PageRef[] | null>(null);
  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !kids) try { setKids((await api<{ children?: PageRef[] }>("fetch", { id: p.id })).children ?? []); } catch (e) { fail(e); }
  }
  return (
    <li>
      <div className="tree-row">
        {p.children
          ? <button type="button" className="disc" aria-label={open ? `Close ${p.title}` : `Open ${p.title}`} aria-expanded={open} onClick={toggle}><Icon name={open ? "caret-down" : "caret-right"} solid /></button>
          : <span className="disc" />}
        <A href={`/r/${p.id}`} aria-current={here.id === p.id ? "page" : undefined}><PageMark icon={p.icon} /><span className="lbl">{p.title}</span></A>
      </div>
      {open && kids && kids.length > 0 && <ul>{kids.map((k) => <TreePage key={k.id} p={k} here={here} />)}</ul>}
    </li>
  );
}

function TreeTable({ c, here }: { c: CollectionSummary; here: Here }) {
  const { go } = useNav();
  const saved = local.get(`view.${c.slug}`);
  const views = c.views ?? [];
  return (
    <li>
      <div className="tree-row"><span className="disc" />
        <A href={`/c/${c.slug}`} aria-current={here.collection === c.slug ? "page" : undefined}><Stone name={c.icon} /><span className="lbl">{c.name}</span></A></div>
      {views.length > 1 && (
        <ul className="views-in">{views.map((v) => (
          <li key={v.id}><button type="button" className="tree-view" aria-current={here.collection === c.slug && (saved ?? views[0].id) === v.id ? "true" : undefined}
            onClick={() => { local.set(`view.${c.slug}`, v.id); go(`/c/${c.slug}?view=${v.id}`); }}>
            <Icon name={v.kind === "board" ? "kanban" : "table"} /><span className="lbl">{v.name}</span></button></li>
        ))}</ul>
      )}
    </li>
  );
}

export function Tree({ here, onFold }: { here: Here; onFold: () => void }) {
  const { outline } = useApp();
  const area = areaOf(outline, here.area);
  const tables = area ? area.collections.filter((c) => !HIDDEN.has(c.slug)) : (outline?.loose ?? []).filter((c) => !HIDDEN.has(c.slug));
  return (
    <nav className="tree" id="tree" aria-label={area ? `In ${area.name}` : "Across areas"}>
      <div className="tree-head">
        {area ? <A href={`/a/${area.slug}`} className="tree-title">{area.name}</A> : <span className="tree-title">Across areas</span>}
        <button type="button" className="icon-btn" aria-label="Fold the tree away" onClick={onFold}><Icon name="caret-left" solid /></button>
      </div>
      {tables.length > 0 && <><h3>Databases</h3><ul>{tables.map((c) => <TreeTable key={c.slug} c={c} here={here} />)}</ul></>}
      {area && <><h3>Pages</h3>
        {area.pages.length ? <ul>{area.pages.map((p) => <TreePage key={p.id} p={p} here={here} />)}</ul> : <p className="empty">No pages yet.</p>}</>}
    </nav>
  );
}

export function TabBar({ head, onAreas, onAdd }: { head: Head; onAreas: () => void; onAdd: () => void }) {
  const { go, path } = useNav();
  return (
    <nav className="tabbar" id="tabbar" aria-label="Hord">
      <A href="/" aria-current={path === "/" ? "page" : undefined}><Icon name="house" /><span>Home</span></A>
      <button type="button" id="areas-btn" onClick={onAreas}><Icon name="diamond" /><span>Areas</span></button>
      <button type="button" id="search-btn" onClick={() => go("/?find=1")}><Icon name="magnifying-glass" /><span>Search</span></button>
      <button type="button" id="bar-add" disabled={!head.add} aria-label={head.add?.label ?? "New"} onClick={onAdd}><Icon name="plus" /><span>New</span></button>
    </nav>
  );
}
