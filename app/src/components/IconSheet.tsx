// Pick a table's, an area's or a page's icon: every Phosphor drawing Hord ships, set as a stone. Type to narrow the list.
// On a computer it opens as a popover beside the icon it changes (HORD-27), so the choice sits next to its target;
// on a phone, where a popover would be cramped, it stays a full-screen sheet.
import { cloneElement, useEffect, useMemo, useState, type ReactElement } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { Icon, Stone } from "./icons";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Sheet, SheetClose, SheetContent, SheetTitle } from "./ui/sheet";

const WIDE = "(min-width: 900px)";
function useWide() {
  const [wide, setWide] = useState(() => typeof matchMedia !== "undefined" && matchMedia(WIDE).matches);
  useEffect(() => {
    const m = matchMedia(WIDE), on = () => setWide(m.matches);
    m.addEventListener("change", on); return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

const SHOWN = 120;
let names: Promise<string[]> | null = null;
const allNames = () => (names ??= fetch("/icons/ph-index.json").then((r) => r.json()).catch(() => { names = null; return []; }));

// trigger: the icon button itself. It opens the picker; the screen no longer needs its own onClick.
export function IconSheet({ open, onOpenChange, target, current, onPicked, trigger }: {
  open: boolean; onOpenChange: (o: boolean) => void; target: { collection: string } | { area: string } | { id: string };
  current?: string | null; onPicked?: (icon: string | null) => void; trigger: ReactElement;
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
      await api("set_icon", { ...target, icon });
      onOpenChange(false);
      onPicked?.(icon);
      await refreshOutline();
      toast(icon ? "Icon changed." : "Icon removed.");
    } catch (e) { fail(e); }
  }

  const body = (
    <>
      <input id="icon-q" type="search" className="field" placeholder="Find an icon, e.g. book or leaf" aria-label="Find an icon"
        value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {hits.length ? (
        <ul className="icon-grid" aria-label="Icons">
          {hits.slice(0, SHOWN).map((n) => (
            <li key={n}><button type="button" className="icon-pick" aria-label={n.replace(/-/g, " ")} title={n.replace(/-/g, " ")}
              aria-pressed={n === current} onClick={() => pick(n)}><Stone name={n} /></button></li>
          ))}
        </ul>
      ) : <p className="empty">{all.length ? `No icon matches "${q}".` : "Fetching…"}</p>}
      {"id" in target && current && <button type="button" className="quiet" id="icon-remove" onClick={() => pick(null)}>Remove the icon</button>}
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
