// A row's menu (HORD-54): from the ⋯ at the row's end, or a right-click anywhere on the row, as in Notion. Open, open
// in a new tab, select (to edit several rows at once, HORD-58), copy link, duplicate, pin and move to another table. No delete: a row is closed by its status. A duplicate can be taken back.
import { useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { rowChanged } from "@/lib/rows";
import type { Collection, Rec } from "@/lib/types";
import { Icon, PinnedIcon } from "./icons";
import { MoveRowSheet } from "./MoveRowSheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";

// Values a copy can carry: everything Keith sets by hand. Times, short ids and worked-out numbers come anew.
const CARRIED = ["text", "number", "select", "status", "date", "url", "checkbox", "multi_select"];

export function RowMenu({ rec, col, open, onOpenChange, onSelect }: {
  rec: Rec; col: Collection; open: boolean; onOpenChange: (o: boolean) => void; onSelect?: () => void;
}) {
  const { toast, fail, refreshOutline } = useApp();
  const { go } = useNav();
  const [pinned, setPinned] = useState<boolean | null>(null);
  const [moving, setMoving] = useState(false);
  const link = `${location.origin}/r/${rec.id}`;

  const show = (o: boolean) => {
    onOpenChange(o);
    if (o && pinned === null) api<{ pinned?: boolean }>("fetch", { id: rec.id }).then((r) => setPinned(!!r.pinned)).catch(() => {});
  };

  async function copyLink() {
    try { await navigator.clipboard.writeText(link); toast(`Copied a link to ${rec.title}.`); }
    catch { toast("This browser wouldn't copy. Open the row and copy its address."); }
  }

  async function duplicate() {
    const go1 = async () => {
      const full: any = await api("fetch", { id: rec.id });
      const properties: Record<string, unknown> = {};
      for (const p of col.schema) {
        const v = full.properties?.[p.name];
        if (CARRIED.includes(p.type) && v !== undefined && v !== null) properties[p.name] = v;
      }
      const [made]: any = await api("create", { collection: col.slug, records: [{ title: rec.title, properties, body: full.body ?? "" }] });
      rowChanged({ ...made, collection: col.slug }, true);
      toast(`Duplicated ${rec.title}.`, { undo: async () => { await api("delete", { id: made.id }); rowChanged({ ...made, collection: col.slug }, true); } });
    };
    try { await go1(); } catch (e) { fail(e, go1); }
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

  return (<>
    <DropdownMenu open={open} onOpenChange={show}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="row-more" aria-label={`${rec.title}: row actions`}><Icon name="dots-three" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="col-menu" id="row-menu" align="end" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuItem id="row-menu-open" onSelect={() => go(`/r/${rec.id}`, { keep: true })}><Icon name="arrow-square-in" />Open</DropdownMenuItem>
        <DropdownMenuItem id="row-menu-tab" onSelect={() => window.open(`/r/${rec.id}`, "_blank", "noopener")}><Icon name="arrow-square-out" />Open in a new tab</DropdownMenuItem>
        {onSelect && <DropdownMenuItem id="row-menu-select" onSelect={() => onSelect()}><Icon name="check-square" />Select</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem id="row-menu-link" onSelect={copyLink}><Icon name="link" />Copy link</DropdownMenuItem>
        <DropdownMenuItem id="row-menu-copy" onSelect={duplicate}><Icon name="copy" />Duplicate</DropdownMenuItem>
        <DropdownMenuItem id="row-menu-pin" onSelect={pin}>
          {pinned ? <PinnedIcon /> : <Icon name="push-pin" />}{pinned ? "Unpin from home" : "Pin to home"}</DropdownMenuItem>
        <DropdownMenuItem id="row-menu-move" onSelect={() => setMoving(true)}><Icon name="arrow-bend-up-right" />Move to another table</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    {moving && <MoveRowSheet rows={[rec]} col={col} open={moving} onOpenChange={setMoving} />}
  </>);
}
