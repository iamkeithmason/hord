// A view's tab (HORD-52). A press on another tab opens that view; a press on the open tab, or a right-click on any,
// opens its menu, as in Notion: rename on top, then settings, duplicate, copy link and remove. Removing can be taken
// back from its toast, which puts the view back as it was, under the same id, so links to it still work.
import { useRef, useState, type KeyboardEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { columns, groupable, groupProp } from "@/lib/model";
import type { Collection, View } from "@/lib/types";
import { Icon, viewIcon } from "./icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "./ui/dropdown-menu";

export function ViewTab({ col, view, current, onPick, onChanged, onSettings, onExport }: {
  col: Collection; view: View; current: boolean;
  onPick: () => void; onChanged: (viewId?: string) => Promise<void>; onSettings: () => void; onExport?: () => void;
}) {
  const { toast, fail, refreshOutline } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(view.name);
  const skip = useRef(false);
  const real = view.id !== "all";
  const at = col.views.findIndex((v) => v.id === view.id);

  async function run(body: Record<string, unknown>, then: (out: View) => [string, string | undefined, (() => Promise<unknown>) | undefined]) {
    setOpen(false);
    const go = async () => {
      const out = await api<View>("view", { collection: col.slug, ...body });
      const [done, next, undo] = then(out);
      await onChanged(next);
      refreshOutline().catch(() => {});
      toast((out as View & { said?: string })?.said ?? done, undo ? { undo: async () => { await undo(); await onChanged(view.id); refreshOutline().catch(() => {}); } } : undefined);
    };
    try { await go(); } catch (e) { fail(e, go); }
  }

  function rename() {
    if (skip.current) { skip.current = false; return; }
    const n = name.trim();
    if (!n || n === view.name) { setName(view.name); return; }
    run({ op: "update", view: view.id, name: n }, () => [`Renamed to ${n}.`, view.id,
      () => api("view", { collection: col.slug, op: "update", view: view.id, name: view.name })]);
  }
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation(); // the menu's typeahead would take the letters
    if (e.key === "Enter") { e.preventDefault(); rename(); }
  };
  // Radix hears Escape first: a changed name goes back and the menu stays; otherwise it closes unchanged.
  const escape = (e: globalThis.KeyboardEvent) => {
    const input = document.getElementById("view-menu-name") as HTMLInputElement | null;
    if (input && document.activeElement === input && input.value !== view.name) { e.preventDefault(); setName(view.name); input.select(); }
    else skip.current = true;
  };

  const duplicate = () => run({ op: "duplicate", view: view.id }, (out) => [`Added ${out.name}.`, out.id, undefined]);
  const remove = () => {
    const next = col.views[at + 1] ?? col.views[at - 1];
    run({ op: "remove", view: view.id }, () => [`Removed ${view.name}.`, current ? next?.id : undefined,
      () => api("view", { collection: col.slug, op: "restore", view: view.id, name: view.name, kind: view.kind, config: view.config ?? {}, position: at })]);
  };
  async function copyLink() {
    setOpen(false);
    const link = `${location.origin}/c/${col.slug}?view=${view.id}`;
    try { await navigator.clipboard.writeText(link); toast(`Copied a link to ${view.name}.`); }
    catch { toast("This browser wouldn't copy. The link is in the address bar once the view is open."); }
  }

  // Wrap every column of a table view at once, or put them all back to one line (HORD-99), one column at a time
  // through the column op the column menu uses. Undo restores the list as it was.
  const keys0: string[] = view.config?.wrap ?? [];
  const cols = columns(col, view).map((p) => p.key);
  const allWrap = cols.length > 0 && cols.every((k) => keys0.includes(k));
  const setWraps = async (want: (k: string) => boolean) => {
    for (const k of cols) {
      const on = want(k);
      if (on !== keys0.includes(k)) await api("column", { collection: col.slug, op: "wrap", key: k, view: view.id, on });
    }
  };
  async function wrapAll() {
    setOpen(false);
    const go = async () => {
      await setWraps(() => !allWrap);
      await onChanged(view.id);
      toast(allWrap ? `Every column keeps to one line in ${view.name}.` : `Every column wraps in ${view.name}.`, { undo: async () => {
        for (const k of cols) await api("column", { collection: col.slug, op: "wrap", key: k, view: view.id, on: keys0.includes(k) });
        await onChanged(view.id);
      } });
    };
    try { await go(); } catch (e) { fail(e, go); }
  }

  // Group by, straight from the tab (Keith, 16 Dec): any table, board or gallery gathers its rows by a column, or not
  // at all (a board always groups). Undo puts back what the view grouped by before, its status fallback included.
  const canGroupHere = view.kind !== "calendar";
  const groupNow = groupProp(col, view)?.key ?? "";
  const groupChoices = canGroupHere ? groupable(col, view.kind) : [];
  function groupBy(key: string) {
    if (key === groupNow) { setOpen(false); return; }
    const was = view.config?.group_by === undefined ? groupNow || null : view.config.group_by;
    const p = groupChoices.find((x) => x.key === key);
    run({ op: "update", view: view.id, group_by: key || null }, () => [p ? `${view.name} is grouped by ${p.name}.` : `${view.name} isn't grouped.`, view.id,
      () => api("view", { collection: col.slug, op: "update", view: view.id, group_by: was })]);
  }

  const show = (o: boolean) => { if (o) { setName(view.name); skip.current = false; } setOpen(o); };
  const label = viewIcon(view.kind);

  return (
    <span className="view-tab-at"><DropdownMenu open={open} onOpenChange={show}>
      <button type="button" className="view-tab" aria-current={current ? "true" : "false"}
        aria-haspopup={current && real ? "menu" : undefined} aria-expanded={current && real ? open : undefined}
        onClick={() => (current ? real && show(true) : onPick())}
        onContextMenu={(e) => { if (!real) return; e.preventDefault(); if (!current) onPick(); show(true); }}>
        <Icon name={label} />{view.name}{current && real && <Icon name="caret-down" className="caret" />}
      </button>
      <DropdownMenuTrigger asChild><span className="menu-anchor" aria-hidden="true" tabIndex={-1} /></DropdownMenuTrigger>
      <DropdownMenuContent className="col-menu" id="view-menu" align="start" onCloseAutoFocus={(e) => e.preventDefault()} onEscapeKeyDown={escape}>
        <div className="menu-field">
          <input id="view-menu-name" aria-label="View name" value={name} maxLength={40} autoFocus
            onChange={(e) => setName(e.target.value)} onKeyDown={keys} onBlur={rename} />
        </div>
        <DropdownMenuItem id="view-menu-edit" onSelect={() => onSettings()}><Icon name="sliders-horizontal" />View settings</DropdownMenuItem>
        {canGroupHere && groupChoices.length > 0 && <DropdownMenuSub>
          <DropdownMenuSubTrigger id="view-menu-group"><Icon name="rows" />Group by</DropdownMenuSubTrigger>
          <DropdownMenuSubContent id="view-group-menu">
            <DropdownMenuRadioGroup value={groupNow} onValueChange={groupBy}>
              {view.kind !== "board" && <DropdownMenuRadioItem value="">None</DropdownMenuRadioItem>}
              {groupChoices.map((p) => <DropdownMenuRadioItem key={p.key} value={p.key}>{p.name}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>}
        {view.kind === "table" && cols.length > 0 && <DropdownMenuItem id="view-menu-wrap" onSelect={() => wrapAll()}>
          <Icon name={allWrap ? "text-align-justify" : "arrows-in-line-horizontal"} />{allWrap ? "Keep all to one line" : "Wrap all text"}</DropdownMenuItem>}
        <DropdownMenuItem id="view-menu-copy" onSelect={() => duplicate()}><Icon name="copy" />Duplicate</DropdownMenuItem>
        <DropdownMenuItem id="view-menu-link" onSelect={() => copyLink()}><Icon name="link" />Copy link</DropdownMenuItem>
        {onExport && <DropdownMenuItem id="view-menu-csv" onSelect={() => onExport()}><Icon name="download-simple" />Download as CSV</DropdownMenuItem>}
        <DropdownMenuSeparator />
        <DropdownMenuItem id="view-menu-remove" disabled={col.views.length < 2} onSelect={() => remove()}>
          <Icon name="trash" />{col.views.length < 2 ? "Remove (the only view)" : "Remove"}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu></span>
  );
}
