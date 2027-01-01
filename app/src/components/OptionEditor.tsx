// A select's, tags or status column's options, shaped in one place (HORD-49; from the column header and for a status since
// HORD-148). Each option shows as its pill. Pressed, it opens in place: name (Enter or leaving keeps it, Escape puts it
// back), colour, and delete; a status option also has its group and can be the one new rows start as. The handle drags it
// to a new place, or to another group, by mouse or finger; Alt with the arrows does the same. Every change is kept at once,
// and a rename reaches the rows and views that hold the option.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { GROUPS, pillTone, startOption, TINTS } from "@/lib/model";
import { optionsChanged } from "@/lib/rows";
import type { Collection, Group, Option, PropDef } from "@/lib/types";
import { Icon, Pill } from "./icons";

// An option renamed in the editor: rows and views holding it follow on the server; callers swap what they show.
// to null: the option was removed (HORD-141), or, for a status, its rows moved to another one.
export type Renamed = { from: string; to: string | null };
export type OnColumn = (def: PropDef, renamed?: Renamed) => void;
export const hasOptions = (p: PropDef) => ["select", "multi_select", "status"].includes(p.type);

const TINT_NAMES: Record<string, string> = { rose: "Rose", amber: "Amber", moss: "Moss", clay: "Clay", plum: "Plum", ochre: "Ochre", pine: "Pine", stone: "Stone" };
type Place = { group: Group | null; before: string | null };

// bare: the sheet around it already carries the title and the way back.
export function OptionEditor({ p, col, onColumn, onBack, bare }: { p: PropDef; col: Collection; onColumn: OnColumn; onBack?: () => void; bare?: boolean }) {
  const { fail, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<Group | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Place | null>(null);
  const root = useRef<HTMLDivElement>(null), back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus(); }, []);
  const status = p.type === "status";
  const opts = p.options ?? [];
  const start = status ? startOption(p)?.name : undefined;
  const sections: { group: Group | null; name: string; list: Option[] }[] = status
    ? GROUPS.map((g) => ({ group: g.id, name: g.name, list: opts.filter((o) => (o.group ?? "todo") === g.id) })) : [{ group: null, name: "", list: opts }];
  const at = (name: string) => `#opt-edit [data-opt="${CSS.escape(name)}"]`;
  const focus = (sel: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(sel)?.focus());

  async function call(body: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      const out = await api<{ column: PropDef; from?: string; to?: string; said?: string }>("column", { collection: col.slug, key: p.key, ...body });
      onColumn(out.column, out.from && out.to ? { from: out.from, to: out.to } : undefined);
      toast(out.said ?? done);
      return true;
    } catch (e) { fail(e); return false; } finally { setBusy(false); }
  }

  // Put an option before another in a group (or last in it).
  async function place(name: string, to: Place) {
    const lists = sections.map((s) => ({ group: s.group, names: s.list.map((o) => o.name).filter((n) => n !== name) }));
    const list = lists.find((l) => l.group === to.group)!;
    const i = to.before ? list.names.indexOf(to.before) : -1;
    list.names.splice(i < 0 ? list.names.length : i, 0, name);
    const names = lists.flatMap((l) => l.names), was = opts.find((o) => o.name === name)?.group ?? null;
    const moved = status && was !== to.group;
    if (!moved && names.join("\u0000") === sections.flatMap((s) => s.list.map((o) => o.name)).join("\u0000")) return false;
    return moved ? call({ op: "option_group", name, group: to.group, names }, `${name} is under ${GROUPS.find((g) => g.id === to.group)!.name} now.`)
      : call({ op: "option_order", names }, "Options reordered.");
  }
  // Where a dragged option would land: the section under the pointer, before the first option whose middle is below it.
  function placeAt(y: number, name: string): Place {
    const secs = [...root.current!.querySelectorAll<HTMLElement>(".opt-group")];
    const el = secs.find((s) => y < s.getBoundingClientRect().bottom) ?? secs[secs.length - 1];
    const next = [...el.querySelectorAll<HTMLElement>("li[data-opt]")].filter((li) => li.dataset.opt !== name)
      .find((li) => { const r = li.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { group: (el.dataset.group as Group) || null, before: next?.dataset.opt ?? null };
  }
  const grab = (e: PointerEvent<HTMLButtonElement>, name: string) => {
    if (busy || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setOpen(null); setDragging(name);
  };
  const letGo = (name: string, keep: boolean) => {
    const to = over;
    setDragging(null); setOver(null);
    if (keep && to) place(name, to);
  };
  async function step(e: KeyboardEvent, name: string) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const s = sections.findIndex((x) => x.list.some((o) => o.name === name)), list = sections[s].list.map((o) => o.name), i = list.indexOf(name);
    const up = e.key === "ArrowUp";
    const to: Place | null = up
      ? i > 0 ? { group: sections[s].group, before: list[i - 1] } : s > 0 ? { group: sections[s - 1].group, before: null } : null
      : i < list.length - 1 ? { group: sections[s].group, before: list[i + 2] ?? null }
        : s < sections.length - 1 ? { group: sections[s + 1].group, before: sections[s + 1].list[0]?.name ?? null } : null;
    if (to && await place(name, to)) focus(`${at(name)} .grip-btn`);
  }

  // HORD-141: delete an option. Rows that held it lose it (a status's rows move to another option, which Hord names);
  // Undo in the toast puts it and them back.
  async function remove(name: string) {
    setBusy(true);
    try {
      const out = await api<{ column: PropDef; removed: number; to?: string; undo: unknown }>("column", { collection: col.slug, key: p.key, op: "option_remove", name });
      setOpen(null);
      onColumn(out.column, { from: name, to: out.to ?? null });
      optionsChanged(col.slug);
      const n = `${out.removed} ${out.removed === 1 ? "row" : "rows"}`;
      toast(!out.removed ? `Deleted ${name} from ${p.name}.` : out.to ? `Deleted ${name}. ${n} moved to ${out.to}.` : `Deleted ${name} from ${p.name} and from ${n}.`, { undo: async () => {
        const back = await api<{ column: PropDef }>("column", { collection: col.slug, key: p.key, op: "option_restore", undo: out.undo });
        onColumn(back.column);
        optionsChanged(col.slug);
      } });
    } catch (e) { fail(e); } finally { setBusy(false); }
  }
  async function rename(from: string, to: string) {
    const t = to.trim().slice(0, 60);
    if (t && t !== from && await call({ op: "option_rename", name: from, to: t }, `Renamed ${from} to ${t}.`)) setOpen((o) => (o === from ? t : o));
  }
  async function add(input: HTMLInputElement, group: Group | null) {
    const name = input.value.trim().slice(0, 60);
    if (!name) { setAdding(null); return; }
    if (await call({ op: "option", name, ...(group ? { group } : {}) }, `Added ${name} to ${p.name}.`)) { input.value = ""; focus(`#opt-new${group ? `-${group}` : ""}`); }
  }

  const row = (o: Option) => {
    const tone = pillTone(col, p, o.name), shown = open === o.name;
    return (
      <li key={o.name} data-opt={o.name} className={[dragging === o.name && "dragging", over?.before === o.name && "over", shown && "open"].filter(Boolean).join(" ") || undefined}>
        <div className="opt-row">
          <button type="button" className="grip-btn" aria-label={`Move ${o.name}`} aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onKeyDown={(e) => step(e, o.name)} onPointerDown={(e) => grab(e, o.name)}
            onPointerMove={(e) => { if (dragging === o.name) setOver(placeAt(e.clientY, o.name)); }}
            onPointerUp={() => letGo(o.name, true)} onPointerCancel={() => letGo(o.name, false)}><Icon name="dots-six-vertical" /></button>
          <button type="button" className="opt-open" aria-expanded={shown} aria-label={`Edit ${o.name}`} onClick={() => { setOpen(shown ? null : o.name); setAdding(null); }}>
            <span className="lbl"><Pill tone={tone}>{o.name}</Pill></span>
            {o.name === start && <span>New rows start here</span>}
            <Icon name={shown ? "caret-up" : "caret-down"} />
          </button>
        </div>
        {shown && (
          <div className="opt-more">
            <input className="opt-name" defaultValue={o.name} maxLength={60} aria-label={`Name of ${o.name}`} disabled={busy}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
                else if (e.key === "Escape" && e.currentTarget.value !== o.name) { e.stopPropagation(); e.currentTarget.value = o.name; }
              }}
              onBlur={(e) => rename(o.name, e.currentTarget.value)} />
            <div className="swatches" role="radiogroup" aria-label={`Colour of ${o.name}`}>
              {TINTS.map((t) => (
                <button key={t} type="button" role="radio" aria-checked={tone === t} aria-label={TINT_NAMES[t]} className="swatch-btn" disabled={busy}
                  onClick={() => { if (tone !== t) call({ op: "option_tint", name: o.name, tint: t }, `${o.name} is ${TINT_NAMES[t].toLowerCase()} now.`); }}>
                  <span className={`swatch tint-${t}`} />
                </button>
              ))}
            </div>
            {status && (
              <div><span className="k">Group</span>
                <div className="opt-seg" role="radiogroup" aria-label={`Group of ${o.name}`}>
                  {GROUPS.map((g) => <button key={g.id} type="button" role="radio" aria-checked={o.group === g.id} disabled={busy}
                    onClick={() => { if (o.group !== g.id) place(o.name, { group: g.id, before: null }); }}>{g.name}</button>)}
                </div></div>
            )}
            <div className="opt-do">
              {status && o.name !== start && <button type="button" className="word-btn" disabled={busy}
                onClick={() => call({ op: "option_start", name: o.name }, `New rows start as ${o.name}.`)}>Start new rows here</button>}
              <button type="button" className="word-btn opt-remove" aria-label={`Delete ${o.name}`} disabled={busy || (status && opts.length < 2)}
                onClick={() => remove(o.name)}><Icon name="trash" />Delete</button>
            </div>
          </div>
        )}
      </li>
    );
  };
  const adder = (group: Group | null) => (
    <div className="opt-add">
      <input id={`opt-new${group ? `-${group}` : ""}`} className="opt-name" maxLength={60} autoFocus={!!group} placeholder="Add an option" disabled={busy || opts.length >= 50}
        aria-label={group ? `New option under ${GROUPS.find((g) => g.id === group)!.name}` : "New option"}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(e.currentTarget, group); } else if (e.key === "Escape" && group) { e.stopPropagation(); setAdding(null); } }}
        onBlur={(e) => { if (group && !e.currentTarget.value.trim()) setAdding(null); }} />
    </div>
  );

  return (
    <div className="opt-edit" id="opt-edit" ref={root} aria-busy={busy || undefined}>
      {!bare && (
        <div className="opt-edit-head">
          {onBack && <button ref={back} type="button" className="icon-btn" id="opt-back" aria-label="Back to the options" onClick={onBack}><Icon name="arrow-left" /></button>}
          <span className="k">{p.name} options</span>
        </div>
      )}
      <div className="opt-groups">
        {sections.map((s) => (
          <section key={s.group ?? "all"} className={`opt-group${over && !over.before && over.group === s.group ? " over-end" : ""}`} data-group={s.group ?? undefined} aria-label={s.name || undefined}>
            {s.group && (
              <div className="opt-group-head">
                <h3>{s.name}</h3>
                {s.group === "complete" && <span className="w">Counts as closed</span>}
                <button type="button" className="icon-btn" aria-label={`Add an option under ${s.name}`} disabled={opts.length >= 50} onClick={() => { setOpen(null); setAdding(s.group); }}><Icon name="plus" /></button>
              </div>
            )}
            <ul>{s.list.map(row)}</ul>
            {s.group && !s.list.length && adding !== s.group && <p className="w opt-none">No options here.</p>}
            {(!s.group || adding === s.group) && adder(s.group)}
          </section>
        ))}
      </div>
    </div>
  );
}
