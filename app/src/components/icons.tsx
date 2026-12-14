// App icons are plain Phosphor lines, as in Hopper (public/icons/ph, MIT): #l regular for the interface, #t Light for
// the icons Keith gives his tables, areas and pages, #f the filled shape for small marks.
import { cn } from "@/lib/utils";

// solid: the drawing's filled shape, for small marks such as the tree's carets.
export function Icon({ name, className, solid }: { name: string; className?: string; solid?: boolean }) {
  return (
    <svg viewBox="0 0 256 256" className={cn("ic", className)} aria-hidden="true">
      <use href={`/icons/ph/${name}.svg#${solid ? "f" : "l"}`} />
    </svg>
  );
}

// A table's, an area's or a page's own icon: the Phosphor Light drawing in ink (Keith, 9 Dec, UI review), lighter than
// the interface's glyphs so it reads as the thing's mark, not a button. (It was a filled garnet stone in a gold wire.)
export function Stone({ name, className }: { name?: string; className?: string }) {
  const n = name || "stack";
  return (
    <svg viewBox="0 0 256 256" className={cn("stone", className)} aria-hidden="true">
      <use href={`/icons/ph/${n}.svg#t`} className="st" />
    </svg>
  );
}

// A page: its own stone once it has one, otherwise the plain page drawing.
export const PageMark = ({ icon }: { icon?: string | null }) => (icon ? <Stone name={icon} /> : <Icon name="file-text" />);

// The lozenge: a record's state, set in a gold wire.
export const Pill = ({ tone, children }: { tone: string; children: React.ReactNode }) => <span className={cn("pill", `tint-${tone}`)}><span className="pill-t">{children}</span></span>;

// Pinned: the pin drawn with its light shape filled in, so the button shows its state.
export const PinnedIcon = () => (
  <svg viewBox="0 0 256 256" className="ic" aria-hidden="true"><use href="/icons/ph/push-pin.svg#f" className="pf" /><use href="/icons/ph/push-pin.svg#l" /></svg>
);

// A view's mark: a table, a board, a calendar (HORD-59) or a gallery (HORD-22).
export const viewIcon = (kind: string) => (kind === "board" ? "kanban" : kind === "calendar" ? "calendar-blank" : kind === "gallery" ? "squares-four" : "table");
