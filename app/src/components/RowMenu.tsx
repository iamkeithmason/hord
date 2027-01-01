// A row's menu (HORD-54): from the ⋯ at the row's end, or a right-click anywhere on the row, as in Notion. Open, open
// in a new tab, select (to edit several rows at once, HORD-58), copy link, duplicate, pin, move to another table and
// move to the bin (HORD-68: at once, with Undo, and restorable from the bin). A duplicate can be taken back.
// Cards in boards, galleries and calendars carry the same menu (Keith, 16 Dec: "the option isn't there on the gallery
// view"): a ⋯ in the card's corner on hover, or a right-click on the card. An open row has the same actions in the ⋯ of
// its own bar (HORD-155), so a phone reaches them without going back to the table.
import { useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { rowChanged } from "@/lib/rows";
import { fileName, saveFile, toMarkdown } from "@/lib/export";
import type { Collection, Rec } from "@/lib/types";
import { Icon, PinnedIcon } from "./icons";
import { MoveRowSheet } from "./MoveRowSheet";
import { Tip } from "./ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "./ui/dropdown-menu";

// Values a copy can carry: everything Keith sets by hand. Times, short ids and worked-out numbers come anew.
const CARRIED = ["text", "number", "select", "status", "date", "url", "image", "checkbox", "multi_select", "relation"];

// A board card can also move to another column from its menu (HORD-137), the way to do it without dragging.
export interface MoveTo { label: string; columns: string[]; current: string; run: (column: string) => void }

// What the table's menu and the open row's share. rec: the row as it stands now. before: keeps anything still being
// written, and says whether it could; an open row's copy then carries its last words.
function useRowActions(rec: Rec, col: Collection, before: () => Promise<boolean> = async () => true) {
  const { toast, fail, refreshOutline } = useApp();
  const [pinned, setPinned] = useState<boolean | null>(null);
  const readPin = () => {
    if (pinned === null) api<{ pinned?: boolean }>("fetch", { id: rec.id }).then((r) => setPinned(!!r.pinned)).catch(() => {});
  };

  async function copyLink() {
    try { await navigator.clipboard.writeText(`${location.origin}/r/${rec.id}`); toast(`Copied a link to ${rec.title}.`); }
    catch { toast("This browser wouldn't copy. Open the row and copy its address."); }
  }

  async function duplicate() {
    const go1 = async () => {
      if (!(await before())) return;
      const full: any = await api("fetch", { id: rec.id });
      const properties: Record<string, unknown> = {};
      for (const p of col.schema) {
        const v = full.properties?.[p.name];
        if (CARRIED.includes(p.type) && v !== undefined && v !== null) properties[p.name] = v;
      }
      const [made]: any = await api("create", { collection: col.slug, records: [{ title: full.title ?? rec.title, properties, body: full.body ?? "" }] });
      rowChanged({ ...made, collection: col.slug }, true);
      toast(`Duplicated ${full.title ?? rec.title}.`, { undo: async () => { await api("discard", { id: made.id }); rowChanged({ ...made, collection: col.slug }, true); } });
    };
    try { await go1(); } catch (e) { fail(e, go1); }
  }

  // HORD-114: the row as a Markdown file, its properties as front matter.
  async function exportMd() {
    try {
      if (!(await before())) return;
      const full: any = await api("fetch", { id: rec.id });
      saveFile(fileName(full.title ?? rec.title, "md"), toMarkdown(full.title ?? rec.title, full.body, location.origin, full.properties));
    } catch (e) { fail(e); }
  }

  async function pin() {
    const on = !pinned;
    const run = async () => {
      await api("pin", { id: rec.id, pinned: on });
      setPinned(on);
      refreshOutline().catch(() => {});
      toast(on ? `Pinned ${rec.title} to home.` : `Unpinned ${rec.title}.`);
    };
    try { await run(); } catch (e) { fail(e, run); }
  }

  return { pinned, readPin, copyLink, duplicate, exportMd, pin };
}

function SharedItems({ acts, onMove }: { acts: ReturnType<typeof useRowActions>; onMove: () => void }) {
  return (<>
    <DropdownMenuItem id="row-menu-link" onSelect={acts.copyLink}><Icon name="link" />Copy link</DropdownMenuItem>
    <DropdownMenuItem id="row-menu-copy" onSelect={acts.duplicate}><Icon name="copy" />Duplicate</DropdownMenuItem>
    <DropdownMenuItem id="row-menu-pin" onSelect={acts.pin}>
      {acts.pinned ? <PinnedIcon /> : <Icon name="push-pin" />}{acts.pinned ? "Unpin from home" : "Pin to home"}</DropdownMenuItem>
    <DropdownMenuItem id="row-menu-move" onSelect={onMove}><Icon name="arrow-bend-up-right" />Move to another table</DropdownMenuItem>
    <DropdownMenuItem id="row-menu-md" onSelect={acts.exportMd}><Icon name="download-simple" />Download as Markdown</DropdownMenuItem>
  </>);
}

export function RowMenu({ rec, col, open, onOpenChange, onSelect, card, moveTo }: {
  rec: Rec; col: Collection; open: boolean; onOpenChange: (o: boolean) => void; onSelect?: () => void; card?: boolean; moveTo?: MoveTo;
}) {
  const { toast, fail } = useApp();
  const { go } = useNav();
  const acts = useRowActions(rec, col);
  const [moving, setMoving] = useState(false);

  const show = (o: boolean) => { onOpenChange(o); if (o) acts.readPin(); };

  async function toBin() {
    const run = async () => {
      const out: any = await api("delete", { id: rec.id });
      rowChanged({ ...rec, collection: col.slug }, true);
      toast(`Moved ${rec.title || "the row"} to the bin.`, { undo: async () => { await api("restore", { bin: out.binned }); rowChanged({ ...rec, collection: col.slug }, true); } });
    };
    try { await run(); } catch (e) { fail(e, run); }
  }

  return (<>
    <DropdownMenu open={open} onOpenChange={show}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={`row-more${card ? " card-more" : ""}`} aria-label={`${rec.title}: row actions`}><Icon name="dots-three" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="col-menu" id="row-menu" align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuItem id="row-menu-open" onSelect={() => go(`/r/${rec.id}`, { keep: true })}><Icon name="arrow-square-in" />Open</DropdownMenuItem>
        <DropdownMenuItem id="row-menu-tab" onSelect={() => window.open(`/r/${rec.id}`, "_blank", "noopener")}><Icon name="arrow-square-out" />Open in a new tab</DropdownMenuItem>
        {onSelect && <DropdownMenuItem id="row-menu-select" onSelect={() => onSelect()}><Icon name="check-square" />Select</DropdownMenuItem>}
        {moveTo && <DropdownMenuSub>
          <DropdownMenuSubTrigger id="row-menu-column"><Icon name="kanban" />{moveTo.label}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="col-menu" id="row-menu-columns">
            {moveTo.columns.map((c) => <DropdownMenuItem key={c} disabled={c === moveTo.current} onSelect={() => moveTo.run(c)}>{c}</DropdownMenuItem>)}
          </DropdownMenuSubContent>
        </DropdownMenuSub>}
        <DropdownMenuSeparator />
        <SharedItems acts={acts} onMove={() => setMoving(true)} />
        <DropdownMenuSeparator />
        <DropdownMenuItem id="row-menu-bin" onSelect={toBin}><Icon name="trash" />Move to bin</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {moving && <MoveRowSheet rows={[rec]} col={col} open={moving} onOpenChange={setMoving} />}
  </>);
}

// The open row's ⋯ (HORD-155). The bin keeps its own button in the bar, so it isn't repeated here. latest: the row as last
// kept, whose name may have changed since it opened. onMoved: the row has left this table.
export function OpenRowMenu({ latest, col, before, onHistory, onMoved }: {
  latest: () => Rec; col: Collection; before: () => Promise<boolean>; onHistory: () => void; onMoved: () => void;
}) {
  const [moving, setMoving] = useState(false);
  const rec = latest();
  const acts = useRowActions(rec, col, before);
  return (<>
    <DropdownMenu onOpenChange={(o) => { if (o) acts.readPin(); }}>
      <Tip label="More"><DropdownMenuTrigger asChild>
        <button type="button" className="icon-btn" id="open-row-more" aria-label="More for this row"><Icon name="dots-three" /></button>
      </DropdownMenuTrigger></Tip>
      <DropdownMenuContent className="col-menu" id="row-menu" align="end">
        <SharedItems acts={acts} onMove={() => { setMoving(true); before(); }} />
        <DropdownMenuItem id="row-history" onSelect={onHistory}><Icon name="clock-counter-clockwise" />Earlier versions</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {/* It opens in the press itself, not once a save is done: until a sheet is up, an Esc would close the row under it. */}
    {moving && <MoveRowSheet rows={[rec]} col={col} open={moving} onOpenChange={setMoving} before={before} onMoved={onMoved} />}
  </>);
}

// A card with the row's menu beside it: the link stays a plain link, the ⋯ sits over its corner.
export function CardMenu({ rec, col, children, moveTo }: { rec: Rec; col: Collection; children: ReactNode; moveTo?: MoveTo }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`card-wrap${open ? " menu-open" : ""}`} onContextMenu={(e) => {
      if (!matchMedia("(hover: hover)").matches) return; // a long press on a phone keeps the browser's own menu
      e.preventDefault(); setTimeout(() => setOpen(true)); // after the press ends, or the menu takes it as a click outside
    }}>
      {children}
      <RowMenu rec={rec} col={col} open={open} onOpenChange={setOpen} card moveTo={moveTo} />
    </div>
  );
}
