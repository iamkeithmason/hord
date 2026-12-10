// Pick a table's, an area's or a page's icon: every Phosphor drawing Hord ships, set as a stone. Type to narrow the list.
// On a computer it opens as a popover beside the icon it changes (HORD-27), so the choice sits next to its target;
// on a phone, where a popover would be cramped, it stays a full-screen sheet.
import { cloneElement, useEffect, useMemo, useState, type ReactElement } from "react";
import { api, local } from "@/lib/api";
import { useApp } from "@/lib/app";
import { Icon, Stone } from "./icons";
import { useWide } from "@/lib/wide";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";


const SHOWN = 120;
// The tray Keith approved (HORD-31, 9 Dec): subject icons in six groups, no interface glyphs. Search reaches all of them.
const TRAY: [string, string[]][] = [
  ["Work", ["briefcase", "folder", "file-text", "calendar", "chart-line", "clipboard-text", "kanban", "lightbulb"]],
  ["Writing", ["book-open", "pen-nib", "notebook", "quotes", "bookmark-simple", "feather", "scroll", "article"]],
  ["Home", ["house", "cooking-pot", "plant", "bed", "armchair", "key", "coffee", "heart"]],
  ["Nature", ["leaf", "tree", "mountains", "flower", "sun", "moon", "drop", "bird"]],
  ["Places", ["map-trifold", "globe-hemisphere-west", "compass", "airplane", "car", "train", "tent", "buildings"]],
  ["Things", ["camera", "music-notes", "palette", "game-controller", "gift", "wrench", "flask", "star"]],
];
const RECENT = "icons.recent";
const recent = (): string[] => { try { return JSON.parse(local.get(RECENT) ?? "[]").slice(0, 8); } catch { return []; } };
let names: Promise<string[]> | null = null;
const allNames = () => (names ??= fetch("/icons/ph-index.json").then((r) => r.json()).catch(() => { names = null; return []; }));

// trigger: the icon button itself. It opens the picker; the screen no longer needs its own onClick.
export function IconSheet({ open, onOpenChange, target, current, onPicked, trigger, save, removeLabel }: {
  open: boolean; onOpenChange: (o: boolean) => void; target: { collection: string } | { area: string } | { id: string };
  current?: string | null; onPicked?: (icon: string | null) => void; trigger: ReactElement;
  // How the choice is kept, when it isn't set_icon (a column's icon, HORD-62); also used to undo it.
  save?: (icon: string | null) => Promise<unknown>; removeLabel?: string;
}) {
  const wide = useWide();
  const { refreshOutline, toast, fail } = useApp();
  const [all, setAll] = useState<string[]>([]);
  const [q, setQ] = useState("");
  useEffect(() => { if (open) { setQ(""); allNames().then(setAll); } }, [open]);

  const hits = useMemo(() => {
    const words = q.toLowerCase().trim().split(/[\s-]+/).filter(Boolean);
    return all.filter((n) => words.every((w) => n.includes(w)));
  }, [all, q]);

  async function pick(icon: string | null) {
    try {
      const keep = save ?? ((i: string | null) => api("set_icon", { ...target, icon: i }));
      await keep(icon);
      if (icon) local.set(RECENT, JSON.stringify([icon, ...recent().filter((x) => x !== icon)].slice(0, 8)));
      onOpenChange(false);
      onPicked?.(icon);
      await refreshOutline();
      const was = current ?? null;
      toast(icon ? "Icon changed." : "Icon removed.", was || "id" in target || save ? { undo: async () => { await keep(was); onPicked?.(was); } } : undefined);
    } catch (e) { fail(e); }
  }

  const tile = (n: string) => (
    <li key={n}><button type="button" className="icon-pick" aria-label={n.replace(/-/g, " ")} title={n.replace(/-/g, " ")}
      aria-pressed={n === current} onClick={() => pick(n)}><Stone name={n} /></button></li>
  );
  const body = (
    <>
      <input id="icon-q" type="search" className="field" placeholder="Find an icon, e.g. book or leaf" aria-label="Find an icon"
        value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {!q.trim() ? (
        <div className="icon-tray">
          {[...(recent().length ? [["Recent", recent()] as [string, string[]]] : []), ...TRAY].map(([group, list]) => (
            <section key={group} aria-label={group}>
              <h3 className="k">{group}</h3>
              <ul className="icon-grid">{list.map(tile)}</ul>
            </section>
          ))}
        </div>
      ) : hits.length ? (
        <ul className="icon-grid" aria-label="Icons">{hits.slice(0, SHOWN).map(tile)}</ul>
      ) : <p className="empty">{all.length ? `No icon matches "${q}".` : "Fetching…"}</p>}
      {("id" in target || save) && current && <button type="button" className="quiet" id="icon-remove" onClick={() => pick(null)}>{removeLabel ?? "Remove the icon"}</button>}
      {hits.length > SHOWN && <p className="empty">{hits.length - SHOWN} more: type to narrow them down.</p>}
    </>
  );

  if (wide) return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent id="icons" className="icon-pop" aria-label="Choose an icon">{body}</PopoverContent>
    </Popover>
  );

  return (
    <>
      {cloneElement(trigger as ReactElement<{ onClick?: () => void }>, { onClick: () => onOpenChange(true) })}
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="right" id="icons" aria-describedby={undefined}>
          <div className="sheet-bar">
            <SheetClose className="icon-btn" aria-label="Close"><Icon name="x" /></SheetClose>
            <SheetTitle className="crumb">Choose an icon</SheetTitle>
          </div>
          <div className="sheet-body">{body}</div>
        </SheetContent>
      </Sheet>
    </>
  );
}
