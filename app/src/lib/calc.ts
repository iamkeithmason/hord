// A column's footer calculation (HORD-57, 64, 65): worked out in the app from the rows the view shows, since a view
// loads all its open rows. The choices match the server's calcsFor in _shared/model.ts.
import type { PropDef, Rec } from "./types";
import { dayNum, isoDay, longDate, span } from "./dates";
import { valueOf } from "./model";

export interface CalcChoice { id: string; label: string; short: string }
const COUNTS: CalcChoice[] = [
  { id: "count_all", label: "Count all", short: "Count" },
  { id: "count_values", label: "Count values", short: "Values" },
  { id: "count_unique", label: "Count unique values", short: "Unique" },
  { id: "count_empty", label: "Count empty", short: "Empty" },
  { id: "count_not_empty", label: "Count not empty", short: "Not empty" },
  { id: "percent_empty", label: "Percent empty", short: "Empty" },
  { id: "percent_not_empty", label: "Percent not empty", short: "Not empty" },
];
const NUMBERS: CalcChoice[] = [
  { id: "sum", label: "Sum", short: "Sum" },
  { id: "average", label: "Average", short: "Average" },
  { id: "median", label: "Median", short: "Median" },
  { id: "min", label: "Min", short: "Min" },
  { id: "max", label: "Max", short: "Max" },
  { id: "range", label: "Range", short: "Range" },
];
const DATES: CalcChoice[] = [
  { id: "earliest", label: "Earliest date", short: "Earliest" },
  { id: "latest", label: "Latest date", short: "Latest" },
  { id: "date_range", label: "Date range", short: "Range" },
];
const isNumber = (p: PropDef) => p.type === "number" || p.type === "product";
const isDate = (p: PropDef) => ["date", "created_time", "last_edited_time"].includes(p.type);

// The choices for a column, in groups for the menu.
export function calcGroups(p: PropDef): CalcChoice[][] {
  return [COUNTS, ...(isNumber(p) ? [NUMBERS] : []), ...(isDate(p) ? [DATES] : [])];
}
export const calcChoice = (id?: string) => [...COUNTS, ...NUMBERS, ...DATES].find((c) => c.id === id);

const blank = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const num = (n: number) => n.toLocaleString("en-GB", { maximumFractionDigits: 2 });
const pct = (a: number, b: number) => `${b ? num(Math.round((a / b) * 1000) / 10) : 0}%`;
const day = (p: PropDef, v: string) => (p.type === "date" ? v.slice(0, 10) : isoDay(v));

// The footer's value for a column, as text; empty when there is nothing to work out.
export function calcValue(fn: string, p: PropDef, rows: Rec[]): string {
  const vals = rows.map((r) => valueOf(r, p));
  const full = vals.filter((v) => !blank(v));
  switch (fn) {
    case "count_all": return num(rows.length);
    case "count_values": return num(full.reduce((n, v) => n + (Array.isArray(v) ? v.length : 1), 0));
    case "count_unique": return num(new Set(full.flatMap((v) => (Array.isArray(v) ? v : [v])).map((x) => (x && typeof x === "object" ? x.id : String(x)))).size);
    case "count_empty": return num(rows.length - full.length);
    case "count_not_empty": return num(full.length);
    case "percent_empty": return pct(rows.length - full.length, rows.length);
    case "percent_not_empty": return pct(full.length, rows.length);
  }
  if (NUMBERS.some((c) => c.id === fn)) {
    const ns = full.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (!ns.length) return "";
    const sum = ns.reduce((a, b) => a + b, 0);
    const mid = ns.length >> 1;
    return num({
      sum, average: sum / ns.length, median: ns.length % 2 ? ns[mid] : (ns[mid - 1] + ns[mid]) / 2,
      min: ns[0], max: ns[ns.length - 1], range: ns[ns.length - 1] - ns[0],
    }[fn as "sum"] ?? 0);
  }
  if (DATES.some((c) => c.id === fn)) {
    const ds = full.map((v) => day(p, String(v))).sort();
    if (!ds.length) return "";
    if (fn === "earliest") return longDate(ds[0]);
    if (fn === "latest") return longDate(ds[ds.length - 1]);
    return span(dayNum(ds[ds.length - 1]) - dayNum(ds[0]));
  }
  return "";
}

// A rollup's value as text (HORD-61): the server lists or works it out; percentages, days and spans are dressed here.
export function rollupText(p: PropDef, v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (Array.isArray(v)) return v.map((x) => (typeof x === "number" ? num(x) : String(x))).join(", ");
  const c = p.calc ?? "show";
  if (c === "percent_empty" || c === "percent_not_empty") return `${num(Number(v))}%`;
  if (c === "earliest" || c === "latest") return longDate(String(v));
  if (c === "date_range") return span(Number(v));
  return typeof v === "number" ? num(v) : String(v);
}
export const ROLLUP_SHOW: CalcChoice = { id: "show", label: "Show values", short: "Values" };

// A formula's value as text (HORD-105): numbers to at most four places, yes or no for a test, a list joined.
export function formulaText(v: unknown): string {
  if (v === undefined || v === null || v === "") return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return Number.isFinite(v) ? String(Math.round(v * 10000) / 10000) : "";
  if (Array.isArray(v)) return v.map(formulaText).filter(Boolean).join(", ");
  return String(v);
}
