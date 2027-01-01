// A column's menu under its header on a computer (HORD-29), as in Notion and shadcn's data table: rename on top,
// change type, sort, move, insert and hide, without covering the column. A phone keeps the column sheet.
// A type change that would clear values hands over to the sheet, which shows the count and waits for a yes.
import { useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import type { Collection, PropDef, View } from "@/lib/types";
import { TYPES, type ColumnTarget } from "./ColumnSheet";
import { Icon } from "./icons";
import { Tip } from "./ui/tooltip";
import { IconSheet } from "./IconSheet";
import { hasOptions, OptionEditor } from "./OptionEditor";
import { Popover, PopoverAnchor, PopoverContent } from "./ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "./ui/dropdown-menu";

// The icon for a column's type; typeIcon prefers the column's own icon, when Keith has picked one (HORD-62).
export const kindIcon = (p: PropDef) =>
  TYPES.find((t) => t.type === p.type)?.icon ?? ({ title: "text-aa", status: "circle-half", created_time: "clock", last_edited_time: "clock-clockwise", product: "function", unique_id: "hash", relation: "arrow-up-right", rollup: "sigma", formula: "function" } as Record<string, string>)[p.type] ?? "text-t";
export const typeIcon = (p: PropDef) => p.icon || kindIcon(p);

// HORD-141 (Keith, 21 Dec): delete a column at once, with Undo in the toast (no bin for columns). The toast says how
// many values went; Undo puts the column, its values and its place in every view back.
export async function deleteColumn(col: Collection, prop: PropDef, onChanged: () => Promise<void>,
  toast: (t: string, o?: { undo?: () => Promise<unknown> }) => void) {
  const out = await api<{ removed: number; undo: unknown }>("column", { collection: col.slug, op: "delete", key: prop.key });
  await onChanged();
  toast(out.removed ? `Deleted ${prop.name} and its ${out.removed === 1 ? "value" : `${out.removed.toLocaleString("en-GB")} values`}.` : `Deleted ${prop.name}.`, { undo: async () => {
    await api("column", { collection: col.slug, op: "restore", undo: out.undo });
    await onChanged();
  } });
}

export function ColumnMenu({ col, view, prop, order, onChanged, openSheet, onDropOn, extra = "", handle }: {
  col: Collection; view: View; prop: PropDef; order: string[]; extra?: string; handle?: ReactNode;
  onChanged: () => Promise<void>; openSheet: (t: ColumnTarget) => void; onDropOn?: (from: string, before: string) => void;
}) {
  const [over, setOver] = useState(false);
  const movable = !!onDropOn && prop.type !== "title" && view.id !== "all";
  const { toast, fail } = useApp();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false); // the icon picker, opened from the menu (HORD-62)
  const [shaping, setShaping] = useState(false); // the option editor, opened from the menu (HORD-148)
  const [name, setName] = useState(prop.name);
  const [about, setAbout] = useState(prop.description ?? "");
  const saved = view.id !== "all";
  const at = order.indexOf(prop.key);
  const sorted = view.config?.sort?.[0]?.key === prop.key ? (view.config.sort[0].dir ?? "asc") : null;
  const width: number | undefined = view.config?.widths?.[prop.key];
  // A title wraps unless its view keeps it to one line (Keith, 19 Dec); other columns keep to one line unless set to wrap.
  const wrap = prop.type === "title" ? !view.config?.title_line : !!view.config?.wrap?.includes(prop.key);
  const canRetype = TYPES.some((t) => t.type === prop.type);

  // Each change can be taken back from its toast (HORD-36): undo is the call that puts things as they were.
  const order0 = [...order];
  const sort0 = view.config?.sort ?? null;
  async function run(body: Record<string, unknown>, done: string, action = "column", undo?: Record<string, unknown> | (() => Promise<unknown>)) {
    setOpen(false);
    const go = async () => {
      const out = await api(action, { collection: col.slug, ...body });
      await onChanged();
      toast(out?.said ?? done, undo ? { undo: typeof undo === "function" ? undo : () => api(action, { collection: col.slug, ...undo }) } : undefined);
    };
    try { await go(); } catch (e) { fail(e, go); }
  }
  const backOrder = { op: "order", view: view.id, columns: order0 };
  const backSort = { op: "update", view: view.id, sort: sort0 };

  // Enter keeps a new name and so does any other way out, except Escape, which first puts the old name back where it
  // can be seen; a second Escape closes the menu.
  const skip = useRef(false);
  function rename() {
    if (skip.current) { skip.current = false; return; }
    const n = name.trim();
    if (!n || n === prop.name) { setName(prop.name); return; }
    run({ op: "rename", key: prop.key, name: n }, `Renamed to ${n}.`, "column", { op: "rename", key: prop.key, name: prop.name });
  }
  function describe() {
    const t = about.trim();
    if (t === (prop.description ?? "")) return;
    run({ op: "describe", key: prop.key, description: t }, t ? `Described ${prop.name}.` : `Cleared ${prop.name}'s description.`, "column",
      { op: "describe", key: prop.key, description: prop.description ?? "" });
  }
  const aboutKeys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); describe(); }
  };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation(); // the menu's typeahead would take the letters
    if (e.key === "Enter") { e.preventDefault(); rename(); }
  };
  // Radix hears Escape first, on the document: a changed name goes back and the menu stays; otherwise it closes unchanged.
  const escape = (e: globalThis.KeyboardEvent) => {
    const input = document.getElementById("col-menu-name") as HTMLInputElement | null;
    const area = document.getElementById("col-menu-about") as HTMLTextAreaElement | null;
    if (area && document.activeElement === area && area.value !== (prop.description ?? "")) { e.preventDefault(); setAbout(prop.description ?? ""); return; }
    if (input && document.activeElement === input && input.value !== prop.name) { e.preventDefault(); setName(prop.name); input.select(); }
    else skip.current = true;
  };

  async function retype(t: string) {
    if (t === prop.type) return;
    setOpen(false);
    try {
      const out: any = await api("column", { collection: col.slug, op: "retype", key: prop.key, type: t });
      // Nothing would be lost: change it now. Something would: the sheet shows how much and asks first.
      if (out.lose === 0) await run({ op: "retype", key: prop.key, type: t, confirm: true }, `${prop.name} is now ${TYPES.find((x) => x.type === t)?.label.toLowerCase()}.`);
      else openSheet({ kind: "edit", prop, retype: { type: t, keep: out.keep, lose: out.lose, views: out.views } });
    } catch (e) { fail(e); }
  }

  // A described column shows what it means on hover or focus, as Notion's headers do (HORD-53).
  const withAbout = (b: ReactElement) => (prop.description && !open ? <Tip label={prop.description}>{b}</Tip> : b);

  return (
    // HORD-28: drag a header onto another to put it there (the title stays first).
    <span className={`td colh${extra}${over ? " over" : ""}`} role="columnheader" aria-sort={sorted === "desc" ? "descending" : sorted ? "ascending" : undefined}
      draggable={movable} onDragStart={(e) => { if ((e.target as Element).closest?.(".col-resize")) { e.preventDefault(); return; } e.dataTransfer.setData("text/hord-column", prop.key); e.dataTransfer.effectAllowed = "move"; }}
      onDragOver={(e) => { if (movable && e.dataTransfer.types.includes("text/hord-column")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const from = e.dataTransfer.getData("text/hord-column"); if (from && from !== prop.key) onDropOn?.(from, prop.key); }}>
      {/* The header is a plain button that can also be dragged (HORD-28); the menu hangs from a quiet anchor inside it,
          since Radix's own trigger takes the press and so would stop a drag. A click or Enter opens it. */}
      <DropdownMenu open={open} onOpenChange={(o) => { setOpen(o); if (o) { setName(prop.name); setAbout(prop.description ?? ""); skip.current = false; } }}>
        {withAbout(<button type="button" aria-label={`${prop.name}, column options`} aria-haspopup="menu" aria-expanded={open}
          onClick={() => { setName(prop.name); setAbout(prop.description ?? ""); skip.current = false; setOpen(true); }}>
          <Icon name={typeIcon(prop)} className="ty" /><span className="lbl">{prop.name}</span>
          {prop.description && <Icon name="info" className="ty about" />}
          {sorted && <Icon name={sorted === "desc" ? "arrow-down" : "arrow-up"} className="ty" />}
          <Icon name="caret-down" className="caret" />
        </button>)}
        <DropdownMenuTrigger asChild><span className="menu-anchor" aria-hidden="true" tabIndex={-1} /></DropdownMenuTrigger>
        <DropdownMenuContent className="col-menu" id="col-menu" onCloseAutoFocus={(e) => e.preventDefault()} onEscapeKeyDown={escape}>
          <div className="menu-field">
            <input id="col-menu-name" aria-label="Column name" value={name} maxLength={60} autoFocus
              onChange={(e) => setName(e.target.value)} onKeyDown={keys} onBlur={rename} />
            {/* HORD-53: what the column means. Enter or leaving keeps it; Shift+Enter starts a new line. */}
            <textarea id="col-menu-about" aria-label="Column description" rows={1} value={about} maxLength={280} placeholder="Add a description"
              onChange={(e) => setAbout(e.target.value)} onKeyDown={aboutKeys} onBlur={describe} />
          </div>
          <DropdownMenuItem id="col-menu-icon" onSelect={() => { setOpen(false); setTimeout(() => setPicking(true), 0); }}>
            <Icon name={typeIcon(prop)} />{prop.icon ? "Change icon" : "Choose an icon"}</DropdownMenuItem>
          {hasOptions(prop) && (
            <DropdownMenuItem id="col-menu-options" onSelect={() => { setOpen(false); setTimeout(() => setShaping(true), 0); }}>
              <Icon name="list-bullets" />Edit options</DropdownMenuItem>
          )}
          {canRetype && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger id="col-menu-type"><Icon name={kindIcon(prop)} />Type</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={prop.type} onValueChange={retype}>
                  {TYPES.map((t) => <DropdownMenuRadioItem key={t.type} value={t.type}><Icon name={t.icon} />{t.label}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {saved && prop.type !== "formula" && <>
            <DropdownMenuItem id="col-sort-asc" onSelect={() => run({ op: "update", view: view.id, sort: [{ key: prop.key, dir: "asc" }] }, `Sorted by ${prop.name}, first to last.`, "view", backSort)}>
              <Icon name="sort-ascending" />Sort first to last</DropdownMenuItem>
            <DropdownMenuItem id="col-sort-desc" onSelect={() => run({ op: "update", view: view.id, sort: [{ key: prop.key, dir: "desc" }] }, `Sorted by ${prop.name}, last to first.`, "view", backSort)}>
              <Icon name="sort-descending" />Sort last to first</DropdownMenuItem>
          </>}
          <DropdownMenuSeparator />
          {saved && prop.type !== "title" && <>
            <DropdownMenuItem id="col-move-left" disabled={at <= 0} onSelect={() => run({ op: "move", key: prop.key, view: view.id, side: "left" }, `Moved ${prop.name} left.`, "column", backOrder)}>
              <Icon name="arrow-left" />Move left</DropdownMenuItem>
            <DropdownMenuItem id="col-move-right" disabled={at < 0 || at >= order.length - 1} onSelect={() => run({ op: "move", key: prop.key, view: view.id, side: "right" }, `Moved ${prop.name} right.`, "column", backOrder)}>
              <Icon name="arrow-right" />Move right</DropdownMenuItem>
          </>}
          <DropdownMenuItem id="col-menu-left" onSelect={() => openSheet({ kind: "add", beside: prop.key, side: "left" })}><Icon name="arrow-line-left" />Insert left</DropdownMenuItem>
          <DropdownMenuItem id="col-menu-right" onSelect={() => openSheet({ kind: "add", beside: prop.key, side: "right" })}><Icon name="arrow-line-right" />Insert right</DropdownMenuItem>
          {saved && (
            <DropdownMenuItem id="col-menu-wrap" onSelect={() => run({ op: "wrap", key: prop.key, view: view.id, on: !wrap }, wrap ? `${prop.name} keeps to one line.` : `${prop.name} wraps in this view.`, "column",
              { op: "wrap", key: prop.key, view: view.id, on: wrap })}>
              <Icon name={wrap ? "text-align-justify" : "arrows-in-line-horizontal"} />{wrap ? "Keep to one line" : "Wrap text"}</DropdownMenuItem>
          )}
          {prop.type !== "title" && (
            <DropdownMenuItem id="col-menu-infobox" onSelect={() => run({ op: "infobox", key: prop.key, on: !prop.infobox }, prop.infobox ? `${prop.name} is back with the other properties.` : `${prop.name} shows in each row's infobox.`, "column",
              { op: "infobox", key: prop.key, on: !!prop.infobox })}>
              <Icon name="identification-card" />{prop.infobox ? "Take out of the infobox" : "Show in the infobox"}</DropdownMenuItem>
          )}
          {saved && width !== undefined && (
            <DropdownMenuItem id="col-menu-width" onSelect={() => run({ op: "width", key: prop.key, view: view.id, width: null }, `${prop.name} is back to its usual width.`, "column", { op: "width", key: prop.key, view: view.id, width })}>
              <Icon name="arrows-out-line-horizontal" />Reset width</DropdownMenuItem>
          )}
          {saved && prop.type !== "title" && <>
            <DropdownMenuSeparator />
            <DropdownMenuItem id="col-menu-hide" onSelect={() => run({ op: "hide", key: prop.key, view: view.id }, `${prop.name} is hidden in this view.`, "column", async () => {
              await api("column", { collection: col.slug, op: "show", key: prop.key, view: view.id });
              await api("column", { collection: col.slug, ...backOrder });
            })}>
              <Icon name="eye-slash" />Hide in this view</DropdownMenuItem>
          </>}
          {prop.type !== "title" && <>
            {!saved && <DropdownMenuSeparator />}
            <DropdownMenuItem id="col-menu-delete" onSelect={async () => { setOpen(false); try { await deleteColumn(col, prop, onChanged, toast); } catch (e) { fail(e); } }}>
              <Icon name="trash" />Delete column</DropdownMenuItem>
          </>}
        </DropdownMenuContent>
      </DropdownMenu>
      <IconSheet open={picking} onOpenChange={setPicking} target={{ collection: col.slug }} current={prop.icon ?? null} removeLabel="Use the type's icon"
        save={(icon) => api("column", { collection: col.slug, op: "icon", key: prop.key, icon })} onPicked={() => { onChanged(); }}
        trigger={<span className="menu-anchor icon-anchor" aria-hidden="true" tabIndex={-1} />} />
      {hasOptions(prop) && (
        <Popover open={shaping} onOpenChange={setShaping}>
          <PopoverAnchor asChild><span className="menu-anchor" aria-hidden="true" /></PopoverAnchor>
          <PopoverContent className="opt-pop wide" id="col-options" aria-label={`${prop.name} options`} onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => { const t = e.target as Element | null; if (t && (!t.isConnected || t.closest("#toast"))) e.preventDefault(); /* Undo leaves it open */ }}>
            <OptionEditor p={prop} col={col} onColumn={() => { onChanged().catch(fail); }} />
          </PopoverContent>
        </Popover>
      )}
      {handle}
    </span>
  );
}
