// Relations (HORD-61): the rows a relation cell or property links to, and the list that picks them. The list shows the
// linked table's rows, linked ones first; type to narrow, press a row to link or unlink it. A table of more than 100 rows
// is searched on the server as you type.
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import type { Link, PropDef, Rec } from "@/lib/types";
import { Icon } from "./icons";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./ui/command";

export const links = (v: unknown): Link[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && x.id) : []);

// The linked rows as quiet chips, for a cell or a property.
export function LinkChips({ list }: { list: Link[] }) {
  return <span className="rel">{list.map((l) => <span key={l.id} className="rel-chip"><Icon name="arrow-up-right" /><span className="rel-t">{l.title}</span></span>)}</span>;
}

// self: the open row's own id. A row never links to itself, so it is left out of the list.
export function RelationList({ p, picked, onToggle, self }: { p: PropDef; picked: Link[]; onToggle: (l: Link) => void; self?: string }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Link[] | null>(null);
  const [total, setTotal] = useState(0);
  const [found, setFound] = useState<Link[] | null>(null);

  useEffect(() => {
    let live = true;
    api<{ rows: Rec[]; total: number }>("query", { collection: p.to, limit: 100 })
      .then((out) => { if (live) { setRows(out.rows.map((r) => ({ id: r.id, title: r.title }))); setTotal(out.total); } })
      .catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [p.to]);

  // Past the first 100 rows, the server finds the rest by whole words.
  const typed = q.trim();
  useEffect(() => {
    if (!typed || total <= 100) { setFound(null); return; }
    let live = true;
    const t = setTimeout(() => api<{ rows: Rec[] }>("search", { query: typed, collection: p.to, limit: 30 })
      .then((out) => { if (live) setFound(out.rows.map((r) => ({ id: r.id, title: r.title }))); }).catch(() => {}), 250);
    return () => { live = false; clearTimeout(t); };
  }, [typed, total, p.to]);

  const on = new Set(picked.map((l) => l.id));
  const others = useMemo(() => {
    const seen = new Set<string>();
    return [...(found ?? []), ...(rows ?? [])].filter((l) => l.id !== self && !on.has(l.id) && !seen.has(l.id) && (seen.add(l.id), true));
  }, [rows, found, picked, self]);

  const item = (l: Link, linked: boolean) => (
    <CommandItem key={l.id} value={`${l.title} ${l.id}`} onSelect={() => onToggle(l)} data-current={linked || undefined} className="rel-item">
      <span className="lbl">{l.title}{linked && <span className="sr-only">, linked</span>}</span>
      {linked && <Icon name="check" className="tick-on" />}
    </CommandItem>
  );
  return (
    <Command className="opt-cmd" label={`Link ${p.name}`}>
      <CommandInput value={q} onValueChange={setQ} placeholder="Find a row" aria-label={`Find a row to link in ${p.name}`} />
      <CommandList aria-multiselectable>
        <CommandEmpty>{rows ? "No row matches." : "Loading rows…"}</CommandEmpty>
        {picked.length > 0 && <CommandGroup heading="Linked">{picked.map((l) => item(l, true))}</CommandGroup>}
        {others.length > 0 && <CommandGroup heading={picked.length ? "Link another" : undefined}>{others.map((l) => item(l, false))}</CommandGroup>}
      </CommandList>
    </Command>
  );
}

// Toggling one row in or out of a list.
export const toggled = (list: Link[], l: Link) => (list.some((x) => x.id === l.id) ? list.filter((x) => x.id !== l.id) : [...list, l]);
