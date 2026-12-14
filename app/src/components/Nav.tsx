// The areas: a sidebar from 900 px, the same list in a slide-out drawer on the phone (as in Notion's phone app).
import { A, useNav } from "@/lib/nav";
import { HIDDEN, useApp } from "@/lib/app";
import { Icon, PageMark, Stone } from "./icons";
import { Gem, tintOf } from "./Cuts";

export function Nav({ current, onPick, onSignOut }: { current: { area?: string | null; collection?: string | null; id?: string | null }; onPick?: () => void; onSignOut: () => void }) {
  const { outline } = useApp();
  const { path } = useNav();
  const here = (href: string) => (path === href ? "page" : undefined);
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const pinned = outline?.pinned ?? [];
  const loose = (outline?.loose ?? []).filter((c) => !HIDDEN.has(c.slug) && !c.pinned && c.slug !== "parked-actions");
  // Parked actions sits outside the areas, pinned to the top (Keith, 9 Dec): straight under Home.
  const parked = (outline?.loose ?? []).find((c) => c.slug === "parked-actions" && !c.pinned);
  return (
    <nav className="nav" aria-label="Areas" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) onPick?.(); }}>
      <A href="/" className="brand"><img src="/icons/emblem.svg" alt="" />Hord</A>
      <A href="/" aria-current={here("/")}><Icon name="house" /><span className="lbl">Home</span></A>
      {parked && <A href={`/c/${parked.slug}`} id="nav-parked" aria-current={here(`/c/${parked.slug}`)}><Stone name={parked.icon} /><span className="lbl">{parked.name}</span></A>}
      {pinned.length > 0 && <h3>Pinned</h3>}
      {pinned.map((p) => {
        const href = p.kind === "collection" ? `/c/${p.id}` : `/r/${p.id}`;
        return <A key={p.kind + p.id} href={href} aria-current={here(href)}>{p.kind === "page" ? <PageMark icon={p.icon} /> : <Stone name={p.icon ?? undefined} />}<span className="lbl">{p.title}</span></A>;
      })}
      {areas.length > 0 && <h3>Areas</h3>}
      {areas.map((a) => (
        <div key={a.slug}>
          <A href={`/a/${a.slug}`} data-tint={tintOf(areas.map((x) => x.slug), a.slug)} aria-current={here(`/a/${a.slug}`)}><Gem slugs={areas.map((x) => x.slug)} slug={a.slug} /><span className="lbl">{a.name}</span></A>
          {current.area === a.slug && [
            ...a.collections.filter((c) => !HIDDEN.has(c.slug)).map((c) => (
              <A key={c.slug} className="sub" href={`/c/${c.slug}`} aria-current={here(`/c/${c.slug}`)}><span className="lbl">{c.name}</span></A>
            )),
            ...a.pages.map((p) => (
              <A key={p.id} className="sub" href={`/r/${p.id}`} aria-current={here(`/r/${p.id}`)}><span className="lbl">{p.title}</span></A>
            )),
          ]}
        </div>
      ))}
      {loose.length > 0 && <h3>Across areas</h3>}
      {loose.map((c) => <A key={c.slug} href={`/c/${c.slug}`} aria-current={here(`/c/${c.slug}`)}><Stone name={c.icon} /><span className="lbl">{c.name}</span></A>)}
      <div className="foot">
        <A href="/bin" className="nav-link" id="drawer-bin" aria-current={here("/bin")}><Icon name="trash" /><span className="lbl">Bin</span></A>
        <button type="button" className="nav-link" onClick={onSignOut}><Icon name="sign-out" /><span className="lbl">Sign out on this device</span></button>
      </div>
    </nav>
  );
}
