// App icons are plain Phosphor lines, as in Hopper (public/icons/ph, MIT). Identity lives in collection and area
// icons: the same Phosphor duotone drawing set like a stone, its light shape in garnet inside a gold wire.
import { cn } from "@/lib/utils";

// solid: the drawing's filled shape, for small marks such as the tree's carets.
export function Icon({ name, className, solid }: { name: string; className?: string; solid?: boolean }) {
  return (
    <svg viewBox="0 0 256 256" className={cn("ic", className)} aria-hidden="true">
      <use href={`/icons/ph/${name}.svg#${solid ? "f" : "l"}`} />
    </svg>
  );
}

export function Stone({ name, className }: { name?: string; className?: string }) {
  const n = name || "stack";
  return (
    <svg viewBox="0 0 256 256" className={cn("stone", className)} aria-hidden="true">
      <use href={`/icons/ph/${n}.svg#f`} className="sf" />
      <use href={`/icons/ph/${n}.svg#l`} className="sl" />
    </svg>
  );
}

// A page: its own stone once it has one, otherwise the plain page drawing.
export const PageMark = ({ icon }: { icon?: string | null }) => (icon ? <Stone name={icon} /> : <Icon name="file-text" />);

// The lozenge: a record's state, set in a gold wire.
export const Gem = ({ mark }: { mark: string }) => <span className={cn("gem", mark)} aria-hidden="true" />;

// Pinned: the pin drawn with its light shape filled in, so the button shows its state.
export const PinnedIcon = () => (
  <svg viewBox="0 0 256 256" className="ic" aria-hidden="true"><use href="/icons/ph/push-pin.svg#f" className="pf" /><use href="/icons/ph/push-pin.svg#l" /></svg>
);
