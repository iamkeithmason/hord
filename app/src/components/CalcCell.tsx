// A column's footer cell (HORD-57, 64, 65): pick a calculation for this view, as in Notion's Calculate. Shown under the
// table; the value is worked out from the rows the view shows.
import { useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { calcChoice, calcGroups, calcValue } from "@/lib/calc";
import type { Collection, PropDef, Rec, View } from "@/lib/types";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export function CalcCell({ col, view, prop, rows, extra = "", onSaved }: {
  col: Collection; view: View; prop: PropDef; rows: Rec[]; extra?: string; onSaved: (calc: Record<string, string>) => void;
}) {
  const { fail } = useApp();
  const [open, setOpen] = useState(false);
  const fn = view.config?.calc?.[prop.key];
  const choice = calcChoice(fn);
  const value = choice ? calcValue(choice.id, prop, rows) : "";
  async function pick(id: string) {
    const calc = id === "none" ? null : id;
    try {
      const out = await api<{ calc: Record<string, string> }>("column", { collection: col.slug, op: "calc", view: view.id, key: prop.key, calc });
      onSaved(out.calc);
    } catch (e) { fail(e, () => pick(id)); }
  }
  return (
    <span className={`td calc${extra}${choice ? " set" : ""}`} role="cell">
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button type="button" className="calc-btn" id={`calc-${prop.key}`} aria-label={choice ? `${prop.name}: ${choice.label}, ${value || "nothing to work out"}. Change the calculation` : `Calculate ${prop.name}`}>
            {choice ? <><span className="calc-k">{choice.short}</span><span className="calc-v">{value || "–"}</span></> : <span className="calc-k">Calculate</span>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="calc-menu" id="calc-menu" align={extra.includes(" t") ? "start" : "end"}>
          <DropdownMenuRadioGroup value={fn ?? "none"} onValueChange={pick}>
            <DropdownMenuRadioItem value="none">None</DropdownMenuRadioItem>
            {calcGroups(prop).map((g, i) => [
              <DropdownMenuSeparator key={`s${i}`} />,
              ...g.map((c) => <DropdownMenuRadioItem key={c.id} value={c.id} id={`calc-opt-${c.id}`}>{c.label}</DropdownMenuRadioItem>),
            ])}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
