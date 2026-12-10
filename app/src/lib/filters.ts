// Which tests each column type offers in a view's filter, in Keith's words, and a sensible first value for each.
// Shared by the filter chips (HORD-33). Hord checks every filter again on the server, as it checks Claude's queries.
import type { Clause, PropDef } from "./types";

export type Op = { op: string; label: string; value?: "option" | "text" | "number" | "date" | "group" };
const OPS: Record<string, Op[]> = {
  status: [{ op: "group_is_not", label: "is open", value: "group" }, { op: "group_is", label: "is closed", value: "group" },
    { op: "is", label: "is", value: "option" }, { op: "is_not", label: "is not", value: "option" }],
  select: [{ op: "is", label: "is", value: "option" }, { op: "is_not", label: "is not", value: "option" },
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
export const firstValue = (p: PropDef, o: Op): unknown =>
  o.value === "group" ? "complete" : o.value === "option" ? p.options?.[0]?.name ?? "" : o.value === "date" ? "today" : o.value === "number" ? 0 : o.value ? "" : undefined;

// A filter value that the server will take: date words and numbers are checked before saving, so half-typed ones wait.
export function ready(p: PropDef, c: Clause): boolean {
  const o = opsFor(p).find((x) => x.op === c.op);
  if (!o?.value || o.value === "group" || o.value === "option" || o.value === "text") return true;
  if (o.value === "number") return typeof c.value === "number" && Number.isFinite(c.value);
  return /^(today|[+-]\d{1,4}d|\d{4}-\d{2}-\d{2})$/i.test(String(c.value ?? "").trim());
}

// A chip's words: "Status is open", "Project is Hord", "Due is before today".
export function clauseText(p: PropDef | undefined, c: Clause): string {
  if (!p) return c.key;
  const o = opsFor(p).find((x) => x.op === c.op);
  const v = o?.value && o.value !== "group" && c.value !== undefined && c.value !== "" ? ` ${c.value}` : "";
  return `${p.name} ${o?.label ?? c.op}${v}`;
}
