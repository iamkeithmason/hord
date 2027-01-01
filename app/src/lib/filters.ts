// Which tests each column type offers in a view's filter, in Keith's words, and a sensible first value for each.
// Shared by the filter chips (HORD-33). Hord checks every filter again on the server, as it checks Claude's queries.
import type { Clause, FilterItem, PropDef } from "./types";

// "options" is a ticked list: a status or a select is any of the ticked options, or none of them. "numbers" and "dates"
// are the two ends of a range, and "span" is a stretch of days counted from today (HORD-150).
export type Op = { op: string; label: string; value?: "options" | "text" | "number" | "numbers" | "date" | "dates" | "span" | "group" };
const EMPTY: Op[] = [{ op: "is_empty", label: "is empty" }, { op: "is_not_empty", label: "is not empty" }];
const WORDS: Op[] = [{ op: "contains", label: "contains", value: "text" }, { op: "not_contains", label: "doesn't contain", value: "text" },
  { op: "is", label: "is", value: "text" }, { op: "is_not", label: "is not", value: "text" },
  { op: "starts_with", label: "starts with", value: "text" }, { op: "ends_with", label: "ends with", value: "text" }];
const OPS: Record<string, Op[]> = {
  status: [{ op: "group_is_not", label: "is open", value: "group" }, { op: "group_is", label: "is closed", value: "group" },
    { op: "in", label: "is", value: "options" }, { op: "not_in", label: "is not", value: "options" }],
  select: [{ op: "in", label: "is", value: "options" }, { op: "not_in", label: "is not", value: "options" }, ...EMPTY],
  // Tags (HORD-48): has one or more of the ticked tags, all of them, or none; a tickbox (HORD-47) is ticked or not.
  multi_select: [{ op: "has_any", label: "has any of", value: "options" }, { op: "has_all", label: "has all of", value: "options" },
    { op: "has_none", label: "has none of", value: "options" }, ...EMPTY],
  checkbox: [{ op: "is_not_empty", label: "is ticked" }, { op: "is_empty", label: "isn't ticked" }],
  text: [...WORDS, ...EMPTY],
  title: WORDS,
  // A relation (HORD-61) links to rows or doesn't.
  relation: [{ op: "is_not_empty", label: "links to a row" }, { op: "is_empty", label: "links to nothing" }],
  url: [...WORDS, ...EMPTY],
  number: [{ op: "is", label: "is", value: "number" }, { op: "is_not", label: "is not", value: "number" },
    { op: "after", label: "is more than", value: "number" }, { op: "before", label: "is less than", value: "number" },
    { op: "on_or_after", label: "is at least", value: "number" }, { op: "on_or_before", label: "is at most", value: "number" },
    { op: "between", label: "is between", value: "numbers" }, ...EMPTY],
  date: [{ op: "before", label: "is before", value: "date" }, { op: "after", label: "is after", value: "date" },
    { op: "is", label: "is", value: "date" },
    { op: "on_or_before", label: "is on or before", value: "date" }, { op: "on_or_after", label: "is on or after", value: "date" },
    { op: "between", label: "is between", value: "dates" }, { op: "within", label: "is during", value: "span" }, ...EMPTY],
};
OPS.product = OPS.number.filter((o) => o.op !== "is_not_empty");
OPS.created_time = OPS.last_edited_time = OPS.date.filter((o) => o.value);
OPS.unique_id = [{ op: "is", label: "is", value: "number" }, { op: "after", label: "is after", value: "number" }, { op: "before", label: "is before", value: "number" },
  { op: "between", label: "is between", value: "numbers" }];

// The spans "is during" offers, in Keith's words. The view keeps the key ("past week"), which the connector takes too.
export const SPANS: [string, string][] = [["this day", "today"], ["past day", "yesterday"], ["next day", "tomorrow"],
  ...["week", "month", "year"].flatMap((u): [string, string][] => [[`this ${u}`, `this ${u}`], [`past ${u}`, `the past ${u}`], [`next ${u}`, `the next ${u}`]])];
const spanKey = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/_/g, " ");

export const opsFor = (p?: PropDef) => (p ? OPS[p.type] ?? [] : []);

// Views saved before the ticked lists hold "is X" or "is not X" on a status or select: read them as a list of one.
export function canon(p: PropDef | undefined, c: Clause): Clause {
  if (c.op === "within") return { ...c, value: spanKey(c.value) };
  if (p?.type === "multi_select" && c.op.startsWith("has_") && !Array.isArray(c.value)) return { ...c, value: c.value ? [c.value] : [] };
  if (!p || (p.type !== "status" && p.type !== "select")) return c;
  if (c.op === "is" || c.op === "is_not") return { key: c.key, op: c.op === "is" ? "in" : "not_in", value: [c.value] };
  if ((c.op === "in" || c.op === "not_in") && !Array.isArray(c.value)) return { ...c, value: c.value == null ? [] : [c.value] };
  return c;
}

// The statuses a group holds, in the column's order: what "is open" and "is closed" stand for in this table.
export const groupNames = (p: PropDef, closed: boolean) =>
  (p.options ?? []).filter((o) => (o.group === "complete") === closed).map((o) => o.name);

// "Idea", "Idea or Built", "Idea, Built or Rejected".
export const orList = (names: string[], or = "or") => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${or} ${names[names.length - 1]}`);

// A column whose one filter says it all: picking it again opens that filter instead of adding a second (Keith, 18 Dec).
// Words, tags, numbers and dates can hold several (HORD-150): "contains lamp" and "doesn't contain oil".
export const once = (p: PropDef) => ["status", "select", "checkbox", "relation"].includes(p.type);

export const firstValue = (o: Op): unknown => {
  switch (o.value) {
    case "group": return "complete";
    case "options": return [];
    case "date": return "today";
    case "dates": return ["today", "+7d"];
    case "span": return "this week";
    case "number": return 0;
    case "numbers": return ["", ""];
    case "text": return "";
  }
  return undefined;
};

// How far along a filter's value is. "blank" has nothing to test yet, so the view goes without that filter until it has;
// "wrong" is half-typed or a slip, so nothing is saved until it reads as a number or a day.
const DAY = /^(today|[+-]\d{1,4}d|\d{4}-\d{2}-\d{2})$/i;
export function valueState(p: PropDef, c0: Clause): "ok" | "blank" | "wrong" {
  const c = canon(p, c0), o = opsFor(p).find((x) => x.op === c.op);
  const one = (v: unknown, kind: "number" | "date") => String(v ?? "").trim() === "" ? "blank"
    : (kind === "number" ? typeof v === "number" && Number.isFinite(v) : DAY.test(String(v).trim())) ? "ok" : "wrong";
  switch (o?.value) {
    case "options": return Array.isArray(c.value) && c.value.length ? "ok" : "blank";
    case "text": return String(c.value ?? "").trim() ? "ok" : "blank";
    case "number": case "date": return one(c.value, o.value);
    case "numbers": case "dates": {
      const ends = [0, 1].map((i) => one((c.value as unknown[] | undefined)?.[i], o.value === "numbers" ? "number" : "date"));
      return ends.includes("wrong") ? "wrong" : ends.includes("blank") ? "blank" : "ok";
    }
  }
  return "ok";
}

// A chip's words: "Status is open", "Project is Hord", "Due is before today".
export function clauseText(p: PropDef | undefined, c: Clause): string {
  if (!p) return c.key;
  c = canon(p, c);
  const o = opsFor(p).find((x) => x.op === c.op);
  if (o?.value === "options") {
    const label = ({ has_any: "has", has_all: "has", has_none: "doesn't have" } as Record<string, string>)[c.op] ?? o.label;
    return `${p.name} ${label} ${orList((c.value as string[]) ?? [], c.op === "has_all" ? "and" : "or") || "…"}`;
  }
  if (o?.value === "numbers" || o?.value === "dates") {
    const [a, b] = ((c.value as unknown[]) ?? []).map((v) => String(v ?? "").trim() || "…");
    return `${p.name} ${o.label} ${a ?? "…"} and ${b ?? "…"}`;
  }
  if (o?.value === "span") {
    const said = SPANS.find(([k]) => k === c.value)?.[1] ?? String(c.value);
    return `${p.name} is ${said.startsWith("the ") ? `in ${said}` : said}`;
  }
  if (o?.value === "text" && !String(c.value ?? "").trim()) return `${p.name} ${o.label} …`;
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
