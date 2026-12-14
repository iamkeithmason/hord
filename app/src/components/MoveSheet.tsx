// Move a page to another area or inside another page, or a table into an area. Pages inside a moved page go with it.
import { api } from "@/lib/api";
import { HIDDEN, useApp } from "@/lib/app";
import { Icon, PageMark, Stone } from "./icons";
import { Gem } from "./Cuts";
import { SideSheet as Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

type Target = { kind: "page"; id: string; area?: string | null; parent?: string | null } | { kind: "collection"; slug: string; area?: string | null };

export function MoveSheet({ open, onOpenChange, target, onMoved }: {
  open: boolean; onOpenChange: (o: boolean) => void; target: Target; onMoved: (out: any) => void;
}) {
  const { outline, refreshOutline, toast, fail } = useApp();
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const self = target.kind === "page" ? target.id : null;

  async function to(dest: { area?: string | null; parent?: string | null }, label: string) {
    try {
      const out = await api("move", { id: target.kind === "page" ? target.id : target.slug, ...dest });
      onOpenChange(false);
      await refreshOutline();
      onMoved(out);
      // Back where it was: inside its old page, or in its old area (or outside every area).
      const back = target.kind === "page" ? (target.parent ? { parent: target.parent } : target.area !== undefined ? { area: target.area, parent: null } : null)
        : target.area !== undefined ? { area: target.area ?? null } : null;
      toast(`Moved to ${label}.`, back ? { undo: async () => { onMoved(await api("move", { id: target.kind === "page" ? target.id : target.slug, ...back })); } } : undefined);
    } catch (e) { fail(e, () => to(dest, label)); }
  }

  const here = (area: string | null, parent: string | null) =>
    (target.area ?? null) === area && (target.kind === "page" ? (target.parent ?? null) === parent : true);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" id="move" aria-describedby={undefined}>
        <div className="sheet-bar">
          <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
          <SheetTitle className="crumb">Move to</SheetTitle>
        </div>
        <div className="sheet-body">
          {target.kind === "collection" && (
            <ul className="list"><li><button type="button" className="hit" disabled={here(null, null)} aria-current={here(null, null)}
              onClick={() => to({ area: null }, "outside the areas")}><Icon name="tray" /><span className="tx"><span className="t">Outside the areas</span></span></button></li></ul>
          )}
          {areas.map((a) => (
            <section key={a.slug} aria-label={a.name}>
              <ul className="list">
                <li><button type="button" className="hit" disabled={here(a.slug, null)} aria-current={here(a.slug, null)}
                  onClick={() => to(target.kind === "page" ? { area: a.slug, parent: null } : { area: a.slug }, a.name)}>
                  <Gem slugs={areas.map((x) => x.slug)} slug={a.slug} /><span className="tx"><span className="t">{a.name}</span>{here(a.slug, null) && <span className="w">Here now</span>}</span></button></li>
                {target.kind === "page" && a.pages.filter((p) => p.id !== self).map((p) => (
                  <li key={p.id}><button type="button" className="hit sub" disabled={here(a.slug, p.id)} aria-current={here(a.slug, p.id)}
                    onClick={() => to({ parent: p.id }, p.title)}>
                    <PageMark icon={p.icon} /><span className="tx"><span className="t">{p.title}</span><span className="w">Inside this page</span></span></button></li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
