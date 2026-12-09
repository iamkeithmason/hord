// A column's menu under its header on a computer (HORD-29), as in Notion and shadcn's data table: rename on top,
// change type, sort, move, insert and hide, without covering the column. A phone keeps the column sheet.
// A type change that would clear values hands over to the sheet, which shows the count and waits for a yes.
import { useState, type KeyboardEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { Collection, PropDef, View } from "@/lib/types";
import { TYPES, type ColumnTarget } from "./ColumnSheet";
import { Icon } from "./icons";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export const typeIcon = (p: PropDef) =>
  TYPES.find((t) => t.type === p.type)?.icon ?? ({ title: "text-aa", status: "circle-half", created_time: "clock", last_edited_time: "clock-clockwise", product: "function", unique_id: "hash" } as Record<string, string>)[p.type] ?? "text-t";

export function ColumnMenu({ col, view, prop, order, onChanged, openSheet, onDropOn, extra = "" }: {
  col: Collection; view: View; prop: PropDef; order: string[]; extra?: string;
  onChanged: () => Promise<void>; openSheet: (t: ColumnTarget) => void; onDropOn?: (from: string, before: string) => void;
}) {
  const [over, setOver] = useState(false);
  const movable = !!onDropOn && prop.type !== "title" && view.id !== "all";
  const { toast, fail } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(prop.name);
  const saved = view.id !== "all";
  const at = order.indexOf(prop.key);
  const sorted = view.config?.sort?.[0]?.key === prop.key ? (view.config.sort[0].dir ?? "asc") : null;
  const canRetype = TYPES.some((t) => t.type === prop.type);

  async function run(body: Record<string, unknown>, done: string, action = "column") {
    setOpen(false);
    try {
      await api(action, { collection: col.slug, ...body });
      await onChanged();
      toast(done);
    } catch (e) { fail(e); }
  }

  function rename() {
    const n = name.trim();
    if (!n || n === prop.name) { setName(prop.name); return; }
    run({ op: "rename", key: prop.key, name: n }, `Renamed to ${n}.`);
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation(); // the menu's typeahead would take the letters
    if (e.key === "Enter") { e.preventDefault(); rename(); }
    if (e.key === "Escape") { setName(prop.name); setOpen(false); }
  };

  async function retype(t: string) {
    if (t === prop.type) return;
    setOpen(false);
    try {
      const out: any = await api("column", { collection: col.slug, op: "retype", key: prop.key, type: t });
      // Nothing would be lost: change it now. Something would: the sheet shows how much and asks first.
      if (out.lose === 0) await run({ op: "retype", key: prop.key, type: t, confirm: true }, `${prop.name} is now ${TYPES.find((x) => x.type === t)?.label.toLowerCase()}.`);
      else openSheet({ kind: "edit", prop, retype: { type: t, keep: out.keep, lose: out.lose } });
    } catch (e) { fail(e); }
  }

  return (
    // HORD-28: drag a header onto another to put it there (the title stays first).
    <span className={`td colh${extra}${over ? " over" : ""}`} role="columnheader" aria-sort={sorted === "desc" ? "descending" : sorted ? "ascending" : undefined}
      draggable={movable} onDragStart={(e) => { e.dataTransfer.setData("text/hord-column", prop.key); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { if (movable && e.dataTransfer.types.includes("text/hord-column")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const from = e.dataTransfer.getData("text/hord-column"); if (from && from !== prop.key) onDropOn?.(from, prop.key); }}>
      {/* The header is a plain button that can also be dragged (HORD-28); the menu hangs from a quiet anchor inside it,
          since Radix's own trigger takes the press and so would stop a drag. A click or Enter opens it. */}
      <DropdownMenu open={open} onOpenChange={(o) => { setOpen(o); if (o) setName(prop.name); }}>
        <button type="button" aria-label={`${prop.name}, column options`} aria-haspopup="menu" aria-expanded={open}
          onClick={() => { setName(prop.name); setOpen(true); }}>
          <Icon name={typeIcon(prop)} className="ty" /><span className="lbl">{prop.name}</span>
          {sorted && <Icon name={sorted === "desc" ? "arrow-down" : "arrow-up"} className="ty" />}
          <Icon name="caret-down" className="caret" />
        </button>
        <DropdownMenuTrigger asChild><span className="menu-anchor" aria-hidden="true" tabIndex={-1} /></DropdownMenuTrigger>
        <DropdownMenuContent className="col-menu" id="col-menu" onCloseAutoFocus={(e) => e.preventDefault()}>
          <div className="menu-field">
            <input id="col-menu-name" aria-label="Column name" value={name} maxLength={60} autoFocus
              onChange={(e) => setName(e.target.value)} onKeyDown={keys} onBlur={rename} />
          </div>
          {canRetype && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger id="col-menu-type"><Icon name={typeIcon(prop)} />Type</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={prop.type} onValueChange={retype}>
                  {TYPES.map((t) => <DropdownMenuRadioItem key={t.type} value={t.type}><Icon name={t.icon} />{t.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {saved && <>
            <DropdownMenuItem id="col-sort-asc" onSelect={() => run({ op: "update", view: view.id, sort: [{ key: prop.key, dir: "asc" }] }, `Sorted by ${prop.name}, first to last.`, "view")}>
              <Icon name="sort-ascending" />Sort first to last</DropdownMenuItem>
            <DropdownMenuItem id="col-sort-desc" onSelect={() => run({ op: "update", view: view.id, sort: [{ key: prop.key, dir: "desc" }] }, `Sorted by ${prop.name}, last to first.`, "view")}>
              <Icon name="sort-descending" />Sort last to first</DropdownMenuItem>
          </>}
          <DropdownMenuSeparator />
          {saved && prop.type !== "title" && <>
            <DropdownMenuItem id="col-move-left" disabled={at <= 0} onSelect={() => run({ op: "move", key: prop.key, view: view.id, side: "left" }, `Moved ${prop.name} left.`)}>
              <Icon name="arrow-left" />Move left</DropdownMenuItem>
            <DropdownMenuItem id="col-move-right" disabled={at < 0 || at >= order.length - 1} onSelect={() => run({ op: "move", key: prop.key, view: view.id, side: "right" }, `Moved ${prop.name} right.`)}>
              <Icon name="arrow-right" />Move right</DropdownMenuItem>
          </>}
          <DropdownMenuItem id="col-menu-left" onSelect={() => openSheet({ kind: "add", beside: prop.key, side: "left" })}><Icon name="arrow-line-left" />Insert left</DropdownMenuItem>
          <DropdownMenuItem id="col-menu-right" onSelect={() => openSheet({ kind: "add", beside: prop.key, side: "right" })}><Icon name="arrow-line-right" />Insert right</DropdownMenuItem>
          {saved && prop.type !== "title" && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem id="col-menu-hide" onSelect={() => run({ op: "hide", key: prop.key, view: view.id }, `${prop.name} is hidden in this view. Show it again from Properties.`)}>
              <Icon name="eye-slash" />Hide in this view</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
