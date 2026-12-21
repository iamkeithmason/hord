// Which tests each column type offers in a view's filter, in Keith's words, and a sensible first value for each.
// Shared by the filter chips (HORD-33). Hord checks every filter again on the server, as it checks Claude's queries.
import type { Clause, FilterItem, PropDef } from "./types";

// "options" is a ticked list: a status or a select is any of the ticked options, or none of them.
export type Op = { op: string; label: string; value?: "option" | "options" | "text" | "number" | "date" | "group" };
const OPS: Record<string, Op[]> = {
  status: [{ op: "group_is_not", label: "is open", value: "group" }, { op: "group_is", label: "is closed", value: "group" },
    { op: "in", label: "is", value: "options" }, { op: "not_in", label: "is not", value: "options" }],
  select: [{ op: "in", label: "is", value: "options" }, { op: "not_in", label: "is not", value: "options" },
    { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  // Tags (HORD-48): has one, or hasn't; a tickbox (HORD-47) is ticked or not.
  multi_select: [{ op: "has_any", label: "has", value: "option" }, { op: "has_none", label: "doesn't have", value: "option" },
    { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  checkbox: [{ op: "is_not_empty", label: "is ticked" }, { op: "is_empty", label: "isn't ticked" }],
  text: [{ op: "contains", label: "contains", value: "text" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  title: [{ op: "contains", label: "contains", value: "text" }],
  // A relation (HORD-61) links to rows or doesn't.
  relation: [{ op: "is_not_empty", label: "links to a row" }, { op: "is_empty", label: "links to nothing" }],
  url: [{ op: "contains", label: "contains", value: "text" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  number: [{ op: "is", label: "is", value: "number" }, { op: "after", label: "is more than", value: "number" },
    { op: "before", label: "is less than", value: "number" }, { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
  date: [{ op: "before", label: "is before", value: "date" }, { op: "after", label: "is after", value: "date" },
    { op: "on_or_before", label: "is on or before", value: "date" }, { op: "on_or_after", label: "is on or after", value: "date" },
    { op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }],
};
OPS.product = OPS.number.filter((o) => o.op !== "is_not_empty");
OPS.created_time = OPS.last_edited_time = OPS.date.filter((o) => o.value);
OPS.unique_id = [{ op: "is", label: "is", value: "number" }, { op: "after", label: "is after", value: "number" }, { op: "before", label: "is before", value: "number" }];

export const opsFor = (p?: PropDef) => (p ? OPS[p.type] ?? [] : []);

// Views saved before the ticked lists hold "is X" or "is not X" on a status or select: read them as a list of one.
export function canon(p: PropDef | undefined, c: Clause): Clause {
  if (!p || (p.type !== "status" && p.type !== "select")) return c;
  if (c.op === "is" || c.op === "is_not") return { key: c.key, op: c.op === "is" ? "in" : "not_in", value: [c.value] };
  if ((c.op === "in" || c.op === "not_in") && !Array.isArray(c.value)) return { ...c, value: c.value == null ? [] : [c.value] };
  return c;
}

// The statuses a group holds, in the column's order: what "is open" and "is closed" stand for in this table.
export const groupNames = (p: PropDef, closed: boolean) =>
  (p.options ?? []).filter((o) => (o.group === "complete") === closed).map((o) => o.name);

// "Idea", "Idea or Built", "Idea, Built or Rejected".
export const orList = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`);

// A test that a column can hold once: picking the column again opens it instead of adding a second.
// Numbers and dates can hold two, so a view can keep a range ("after today" and "before +30d").
export const once = (p: PropDef) => !["number", "product", "unique_id", "date", "created_time", "last_edited_time"].includes(p.type);

export const firstValue = (p: PropDef, o: Op): unknown =>
  o.value === "group" ? "complete" : o.value === "options" ? [] : o.value === "option" ? p.options?.[0]?.name ?? "" : o.value === "date" ? "today" : o.value === "number" ? 0 : o.value ? "" : undefined;

// A filter value that the server will take: date words and numbers are checked before saving, so half-typed ones wait.
export function ready(p: PropDef, c: Clause): boolean {
  const o = opsFor(p).find((x) => x.op === c.op);
  if (o?.value === "options") return Array.isArray(c.value) && c.value.length > 0;
  if (!o?.value || o.value === "group" || o.value === "option" || o.value === "text") return true;
  if (o.value === "number") return typeof c.value === "number" && Number.isFinite(c.value);
  return /^(today|[+-]\d{1,4}d|\d{4}-\d{2}-\d{2})$/i.test(String(c.value ?? "").trim());
}

// A chip's words: "Status is open", "Project is Hord", "Due is before today".
export function clauseText(p: PropDef | undefined, c: Clause): string {
  if (!p) return c.key;
  c = canon(p, c);
  const o = opsFor(p).find((x) => x.op === c.op);
  if (o?.value === "options") return `${p.name} ${o.label} ${orList((c.value as string[]) ?? []) || "…"}`;
  const v = o?.value && o.value !== "group" && c.value !== undefined && c.value !== "" ? ` ${c.value}` : "";
  return `${p.name} ${o?.label ?? c.op}${v}`;
}

// How many chips a view's filters make: an "is open, except …" pair (HORD-136) is one chip.
export function chipCount(f: FilterItem[]): number {
  return f.filter((x, i) => {
    const before = f[i - 1];
    return !(i > 0 && !("any" in x) && x.op === "not_in" && before && !("any" in before) && before.key === x.key
      && (before.op === "group_is_not" || before.op === "group_is"));
  }).length;
}
