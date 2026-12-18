// The command menu (HORD-34): Cmd/Ctrl+K from anywhere. Type to go to a table, an area, a pinned or recent page,
// to start something new, or to search everything. Built on shadcn's Command (cmdk); the arrows and Enter pick.
// HORD-118: each line says what it is (table, area, page) and its key if it has one; a footer names the keys; and
// "New page or table…" asks its questions inside the palette (what, then which area), with a way back.
import { useState } from "react";
import { recents } from "@/lib/api";
import { allCollections, HIDDEN, useApp } from "@/lib/app";
import { useNav } from "@/lib/nav";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";
import { Icon, PageMark, Stone } from "./icons";
import { Gem, tintOf } from "./Cuts";

// Words, not scattered letters: each word typed must start a word in the name (best) or sit inside it.
function match(value: string, search: string) {
  const v = value.toLowerCase(), ws = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!ws.length) return 1;
  if (ws.every((w) => new RegExp(`(^|[\\s/-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(v))) return 1;
  return ws.every((w) => v.includes(w)) ? 0.5 : 0;
}

export function Palette({ open, onOpenChange, addLabel, onAdd, onShortcuts }: {
  open: boolean; onOpenChange: (o: boolean) => void; addLabel?: string; onAdd: () => void; onShortcuts: () => void;
}) {
  const { outline } = useApp();
  const { go } = useNav();
  const [q, setQ] = useState("");
  const [step, setStep] = useState<null | "new" | "page" | "table">(null);
  const close = () => { setQ(""); setStep(null); };
  const run = (f: () => void) => { onOpenChange(false); close(); f(); };
  const next = (to: typeof step) => { setStep(to); setQ(""); };
  const back = () => next(step === "new" ? null : step ? "new" : null);
  const areas = (outline?.areas ?? []).filter((a) => !HIDDEN.has(a.slug));
  const tables = allCollections(outline).filter((c) => !HIDDEN.has(c.slug));
  const recent = recents();
  const words = q.trim();

  return (
    <Sheet open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) close(); }}>
      <SheetContent side="centre" className="palette" id="palette" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Go to or do</SheetTitle>
        <Command loop filter={match} onKeyDown={(e) => { if (step && e.key === "Backspace" && !q) { e.preventDefault(); back(); } }}>
          <div className="pal-head">
            {step && <button type="button" className="icon-btn pal-back" id="palette-back" aria-label="Back" onClick={back}><Icon name="arrow-left" /></button>}
            <CommandInput placeholder={step === "new" ? "Make a page or a table…" : step ? "In which area?" : "Go to, make or search…"} value={q} onValueChange={setQ} autoFocus />
          </div>
          {step ? (
            <CommandList>
              <CommandEmpty>Nothing by that name.</CommandEmpty>
              {step === "new" ? (
                <CommandGroup heading="New">
                  <CommandItem value="page" onSelect={() => next("page")}><Icon name="file-text" /><span className="lbl">Page</span><span className="where">Then pick its area</span></CommandItem>
                  <CommandItem value="table" onSelect={() => next("table")}><Icon name="table" /><span className="lbl">Table</span><span className="where">Then pick its area</span></CommandItem>
                </CommandGroup>
              ) : (
                <CommandGroup heading={step === "page" ? "New page in" : "New table in"}>
                  {areas.map((a) => (
                    <CommandItem key={a.slug} data-tint={tintOf(areas.map((x) => x.slug), a.slug)} value={`in ${a.name}`}
                      onSelect={() => run(() => go(step === "page" ? `/new-page?area=${a.slug}` : `/a/${a.slug}?new=table`))}>
                      <Gem slugs={areas.map((x) => x.slug)} slug={a.slug} /><span className="lbl">{a.name}</span></CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          ) : (
          <CommandList>
            <CommandEmpty>Nothing by that name.</CommandEmpty>
            {/* Searching comes last, so a name that matches is picked first. */}
            {addLabel && (
              <CommandGroup heading="Make">
                <CommandItem value={addLabel} onSelect={() => run(onAdd)}><Icon name="plus" /><span className="lbl">{addLabel}</span><span className="where">Here</span><kbd>N</kbd></CommandItem>
                <CommandItem value="new page or table make create" onSelect={() => next("new")}><Icon name="plus-circle" /><span className="lbl">New page or table…</span><span className="where">Any area</span></CommandItem>
              </CommandGroup>
            )}
            {!addLabel && (
              <CommandGroup heading="Make">
                <CommandItem value="new page or table make create" onSelect={() => next("new")}><Icon name="plus-circle" /><span className="lbl">New page or table…</span><span className="where">Any area</span></CommandItem>
              </CommandGroup>
            )}
            {recent.length > 0 && (
              <CommandGroup heading="Recent">
                {recent.map((r) => (
                  <CommandItem key={r.id} value={`recent ${r.title} ${r.id}`} onSelect={() => run(() => go(`/r/${r.id}`))}>
                    <PageMark icon={r.icon} /><span className="lbl">{r.title}</span>{r.where && <span className="where">{r.where}</span>}</CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading="Tables">
              {tables.map((c) => (
                <CommandItem key={c.slug} value={`table ${c.name}`} onSelect={() => run(() => go(`/c/${c.slug}`))}>
                  <Stone name={c.icon} /><span className="lbl">{c.name}</span><span className="where">Table</span></CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Areas">
              <CommandItem value="area home all areas" onSelect={() => run(() => go("/"))}><Icon name="house" /><span className="lbl">Home</span><span className="where">All areas</span></CommandItem>
              {areas.map((a) => (
                <CommandItem key={a.slug} data-tint={tintOf(areas.map((x) => x.slug), a.slug)} value={`area ${a.name}`} onSelect={() => run(() => go(`/a/${a.slug}`))}>
                  <Gem slugs={areas.map((x) => x.slug)} slug={a.slug} /><span className="lbl">{a.name}</span><span className="where">Area</span></CommandItem>
              ))}
            </CommandGroup>
            {words && (
              <CommandGroup heading="Search" forceMount>
                <CommandItem value={`search ${words}`} forceMount onSelect={() => run(() => go(`/?q=${encodeURIComponent(words)}`))}>
                  <Icon name="magnifying-glass" /><span className="lbl">Search everything for “{words}”</span></CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading="Help">
              <CommandItem value="keyboard shortcuts writing markdown help" onSelect={() => run(onShortcuts)}>
                <Icon name="keyboard" /><span className="lbl">Keyboard shortcuts and writing</span><kbd>?</kbd></CommandItem>
              <CommandItem value="bin deleted restore" onSelect={() => run(() => go("/bin"))}>
                <Icon name="trash" /><span className="lbl">Bin</span><span className="where">Restore what you removed</span></CommandItem>
            </CommandGroup>
          </CommandList>
          )}
          <p className="pal-keys" aria-hidden="true"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> pick</span>
            {step && <span><kbd>⌫</kbd> back</span>}<span><kbd>Esc</kbd> close</span></p>
        </Command>
      </SheetContent>
    </Sheet>
  );
}

// What the keys do, and how to write a page (markdown), in one place: the More menu and the command menu open it.
export function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
  const keys: [string, string][] = [
    [`${mod} K`, "Go to, make or search"],
    ["/", "Search"],
    ["N", "New row or page here"],
    ["?", "This list"],
    ["Arrows", "Move between cells in a table"],
    ["Home, End", "First or last cell in a row"],
    ["Enter", "Open the row or edit the cell"],
    ["Escape", "Leave a cell's editor, close a menu or the open row"],
    ["J, K", "Next or previous row, with a row open"],
    ["Alt ↓, Alt ↑", "Next or previous row, even while writing in it"],
  ];
  const writing: [string, string][] = [
    ["# Heading", "A heading (## and ### for smaller ones)"],
    ["**bold**  _italic_", "Bold and italic"],
    ["- item", "A list (1. for a numbered one)"],
    ["[words](https://…)", "A link"],
    ["> words", "A quotation"],
    ["[Name](/c/table)", "On a line of its own, the table itself, with its views"],
  ];
  const table = (rows: [string, string][]) => (
    <dl className="keys">{rows.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
  );
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="centre" className="palette shortcuts" id="shortcuts" aria-describedby={undefined}>
        <SheetTitle className="k">Keyboard shortcuts</SheetTitle>
        {table(keys)}
        <h3 className="k">Writing a page</h3>
        {table(writing)}
      </SheetContent>
    </Sheet>
  );
}
