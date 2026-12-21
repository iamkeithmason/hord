// The shell around every screen (HORD-26): one full-width header, the same everywhere; beneath it, off the home
// screen, a rail of areas that opens to the area's tree. On a phone the header is ← and the step above, and the
// rail becomes a bottom bar: Home, Areas, Search, New.
import { cloneElement, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { api, local } from "@/lib/api";
import { areaOf, HIDDEN, useApp, useAreaSlugs } from "@/lib/app";
import { Gem, tintOf } from "./Cuts";
import type { Head } from "@/lib/head";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { A, useNav } from "@/lib/nav";
import type { CollectionSummary, PageRef } from "@/lib/types";
import { Icon, PageMark, Stone, viewIcon } from "./icons";
import { Tip } from "./ui/tooltip";

export interface Here { area?: string | null; collection?: string | null; id?: string | null; home?: boolean }


// The + (HORD-38): one action goes straight there; several open a small menu with the screen's own first,
// so Enter takes it. Shared by the header and the phone's bottom bar.
function AddButton({ head, onAdd, trigger, side = "bottom" }: { head: Head; onAdd: () => void; trigger: ReactElement<{ onClick?: () => void }>; side?: "top" | "bottom" }) {
  // HORD-102: once a choice is made, the menu doesn't hand focus back to the +, so a new row's title keeps it.
  const chose = useRef(false);
  if (!head.add) return trigger;
  if (!head.more?.length) return cloneElement(trigger, { onClick: onAdd });
  return (
    <DropdownMenu onOpenChange={(o) => { if (o) chose.current = false; }}>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent id="add-menu" side={side} align="end"
        onCloseAutoFocus={(e) => { if (chose.current) e.preventDefault(); }}>
        <DropdownMenuItem id="add-default" onSelect={() => { chose.current = true; onAdd(); }}><Icon name={head.add.icon ?? "plus"} />{head.add.label}</DropdownMenuItem>
        <DropdownMenuSeparator />
        {head.more.map((m) => <DropdownMenuItem key={m.id} id={m.id} onSelect={() => { chose.current = true; m.run(); }}><Icon name={m.icon} />{m.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Header({ head, here, onAdd, onSignOut, onShortcuts, onPalette }: { head: Head; here: Here; onAdd: () => void; onSignOut: () => void; onShortcuts: () => void; onPalette: () => void }) {
  const { outline } = useApp();
  const { go, path } = useNav();
  const area = areaOf(outline, here.area);
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const [q, setQ] = useState("");
  const slugs = useAreaSlugs();

  // The area sits in the switcher, so the trail shows only the steps below it.
  const steps = head.trail.filter((c) => !c.href.startsWith("/a/"));
  const up = head.trail[head.trail.length - 1];

  function search(e: FormEvent) {
    e.preventDefault();
    const words = q.trim();
    if (words) { setQ(""); go(`/?q=${encodeURIComponent(words)}`); }
  }

  return (
    <header className={`apphead${path.split("?")[0] === "/" ? " at-home" : /^\/a\/[^/]+$/.test(path.split("?")[0]) ? " at-area" : ""}`} id="top">
      {up
        ? <A href={up.href} className="up-link" id="up-link" aria-label={`Back to ${up.label}`}><Icon name="arrow-left" /><span className="lbl">{up.label}</span></A>
        : <A href="/" className="wordmark phone-only" aria-label="Hord, home"><img src="/icons/emblem.svg" alt="" />Hord</A>}
      <nav className="trail" id="trail" aria-label="Where you are">
        <A href="/" className="wordmark" aria-label="Hord, home"><img src="/icons/emblem.svg" alt="" />Hord</A>
        <span className="sep" aria-hidden="true">/</span>
        {/* HORD-88: a split button, as GitHub's and Supabase's are. The name goes to the area; the caret opens the switcher. */}
        <DropdownMenu>
          <span className="switch" id="area-switch">
            <A href={area ? `/a/${area.slug}` : "/"} className="switch-go" id="area-go" aria-current={here.home || (area && path === `/a/${area.slug}`) ? "page" : undefined}>
              {area ? <><Gem slugs={slugs} slug={area.slug} /><span className="lbl">{area.name}</span></> : <span className="lbl">{here.home ? "All areas" : "Across areas"}</span>}
            </A>
            <DropdownMenuTrigger asChild>
              <button type="button" className="switch-more" id="area-switch-btn" aria-label="Switch area"><Icon name="caret-down" className="caret" solid /></button>
            </DropdownMenuTrigger>
          </span>
          <DropdownMenuContent id="area-menu">
            <DropdownMenuItem asChild><A href="/" aria-current={here.home ? "true" : undefined}><Icon name="house" /><span className="lbl">All areas</span>{here.home && <Icon name="check" className="tick" />}</A></DropdownMenuItem>
            <DropdownMenuSeparator />
            {areas.map((a) => (
              <DropdownMenuItem key={a.slug} asChild>
                <A href={`/a/${a.slug}`} data-tint={tintOf(slugs, a.slug)} aria-current={a.slug === here.area ? "true" : undefined}><Gem slugs={slugs} slug={a.slug} /><span className="lbl">{a.name}</span>{a.slug === here.area && <Icon name="check" className="tick" />}</A>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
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
      {head.add && !head.inline && <AddButton head={head} onAdd={onAdd}
        trigger={<button type="button" className="head-add" id="add" aria-label={head.more?.length ? "New" : head.add.label} title={head.more?.length ? "New" : head.add.label}><Icon name="plus" /></button>} />}
      <DropdownMenu>
        <Tip label="More"><DropdownMenuTrigger asChild>
          <button type="button" className="icon-btn" id="more-btn" aria-label="More"><Icon name="dots-three-vertical" /></button>
        </DropdownMenuTrigger></Tip>
        <DropdownMenuContent align="end" id="more-menu">
          <DropdownMenuItem id="open-palette" onSelect={onPalette}><Icon name="command" /><span className="lbl">Go to or do…</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd></DropdownMenuItem>
          <DropdownMenuItem id="open-shortcuts" onSelect={onShortcuts}><Icon name="keyboard" /><span className="lbl">Keyboard shortcuts and writing</span><kbd>?</kbd></DropdownMenuItem>
          <DropdownMenuItem id="open-bin" onSelect={() => go("/bin")}><Icon name="trash" /><span className="lbl">Bin</span></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem id="sign-out" onSelect={onSignOut}><Icon name="sign-out" /><span className="lbl">Sign out on this device</span></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

export function Rail({ here, treeOpen, onToggle }: { here: Here; treeOpen: boolean; onToggle: () => void }) {
  const { outline } = useApp();
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const slugs = areas.map((a) => a.slug);
  const parked = outline?.loose.find((c) => c.slug === "parked-actions");
  return (
    <aside className="rail" id="rail" aria-label="Areas">
      <Tip label="Home" side="right"><A href="/" className="rail-btn" aria-label="Home"><Icon name="house" /></A></Tip>
      {/* Parked actions sits outside the areas, pinned to the top (Keith, 9 Dec): next to Home, above the gems. */}
      {parked && <Tip label={parked.name} side="right"><A href={`/c/${parked.slug}`} className="rail-btn" id="rail-parked" aria-label={parked.name} aria-current={here.collection === parked.slug ? "true" : undefined}><Icon name={parked.icon || "push-pin"} /></A></Tip>}
      <span className="rail-rule" />
      {areas.map((a) => (
        <Tip key={a.slug} label={a.name} side="right"><A href={`/a/${a.slug}`} className="rail-btn" data-tint={tintOf(slugs, a.slug)} aria-label={a.name} aria-current={a.slug === here.area ? "true" : undefined}><Gem slugs={slugs} slug={a.slug} /></A></Tip>
      ))}
      <span className="spacer" />
      {/* One fold control at a time (HORD-39): the tree folds from its own header; the rail opens it again. */}
      {!treeOpen && <Tip label="Open the tree" side="right"><button type="button" className="rail-btn" id="tree-btn" aria-label="Open the tree" aria-expanded={false} aria-controls="tree" onClick={onToggle}>
        <Icon name="caret-double-right" />
      </button></Tip>}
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
  const many = views.length > 1;
  // Views fold under their table like pages under a page, and stay as Keith leaves them.
  const [open, setOpen] = useState(local.get(`tree.views.${c.slug}`) !== "closed");
  const toggle = () => { local.set(`tree.views.${c.slug}`, open ? "closed" : "open"); setOpen(!open); };
  const on = here.collection === c.slug;
  // One active row: the open view when the views show, the table when they're folded away (Keith, 9 Dec).
  return (
    <li>
      <div className="tree-row">
        {many
          ? <button type="button" className="disc" aria-label={open ? `Hide ${c.name}'s views` : `Show ${c.name}'s views`} aria-expanded={open} onClick={toggle}><Icon name={open ? "caret-down" : "caret-right"} solid /></button>
          : <span className="disc" />}
        <A href={`/c/${c.slug}`} aria-current={on && !(many && open) ? "page" : undefined}><Stone name={c.icon} /><span className="lbl">{c.name}</span></A></div>
      {many && open && (
        <ul className="views-in">{views.map((v) => (
          <li key={v.id}><div className="tree-row"><span className="disc" />
            <button type="button" className="tree-view" aria-current={on && (saved ?? views[0].id) === v.id ? "true" : undefined}
              onClick={() => { local.set(`view.${c.slug}`, v.id); go(`/c/${c.slug}?view=${v.id}`); }}>
              <Icon name={viewIcon(v.kind)} /><span className="lbl">{v.name}</span></button></div></li>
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
        <Tip label="Fold the tree away"><button type="button" className="icon-btn" id="tree-fold" aria-label="Fold the tree away" onClick={onFold}><Icon name="caret-left" solid /></button></Tip>
      </div>
      {tables.length > 0 && <><h3>Tables</h3><ul>{tables.map((c) => <TreeTable key={c.slug} c={c} here={here} />)}</ul></>}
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
      {head.add
        ? <AddButton head={head} onAdd={onAdd} side="top" trigger={<button type="button" id="bar-add" aria-label={head.more?.length ? "New" : head.add.label}><Icon name="plus" /><span>New</span></button>} />
        : <button type="button" id="bar-add" disabled aria-label="New"><Icon name="plus" /><span>New</span></button>}
    </nav>
  );
}
