// Hord's pure logic: property schemas, validation, date words, filters and sorts.
// No database here, so it can be tested on its own (model_test.ts). store.ts turns the results into SQL.

export type PropType =
  | "title" | "text" | "number" | "select" | "status" | "date" | "url" | "image" | "created_time" | "last_edited_time"
  | "product" | "unique_id" | "checkbox" | "multi_select" | "relation" | "rollup" | "formula";
export type Group = "todo" | "in_progress" | "complete";
// tint: the option's pill colour, one of TINTS (HORD-49); without one, the app colours options by their place.
export interface Option { name: string; group?: Group; tint?: string }
export const TINTS = ["rose", "amber", "moss", "clay", "plum", "ochre", "pine", "stone"];
// product: a number worked out as the product of other number properties (of), e.g. ICE = Impact x Confidence x Ease.
// unique_id: a short id per collection, shown as PREFIX-n, numbered in the order rows were kept.
// description: what the column means, shown on its header and in the open row (HORD-53).
// icon: a Phosphor name Keith picked for the column, in place of its type's icon (HORD-62).
// relation (HORD-61): links to rows of another table, or of this one; to is that table's id. back is the key of the
// matching column in that table when the relation shows both ways (Keith, 10 Dec: optional, as in Notion).
// formula (HORD-105): worked out from the row's other columns by a small formula (formula.ts), each time it is read.
// rollup: reads one column (prop) of the rows linked through a relation (via), shown as a list or worked out (calc).
// start (HORD-148): the status option a new row starts as; unset, the app uses the first still to do.
export interface PropDef {
  key: string; name: string; type: PropType; options?: Option[]; of?: string[]; prefix?: string; description?: string; icon?: string;
  to?: string; back?: string; via?: string; prop?: string; calc?: string; infobox?: boolean; formula?: string;
  start?: string;
}

export type Target = { kind: "prop"; key: string } | { kind: "column"; column: "title" | "created_at" | "updated_at" | "num" }
  | { kind: "product"; keys: string[] };
export const NUMERIC: PropType[] = ["number", "product", "unique_id"];
export type Op =
  | "is" | "is_not" | "in" | "not_in" | "is_empty" | "is_not_empty"
  | "before" | "after" | "on_or_before" | "on_or_after" | "between"
  | "contains" | "not_contains" | "starts_with" | "ends_with" | "has_any" | "has_all" | "has_none" | "any";
// op "any" (HORD-60): a group of clauses of which at least one must hold, kept in any; its own target and type are unused.
export interface Clause { target: Target; type: PropType; op: Op; values: (string | number)[]; any?: Clause[] }
export interface SortKey { target: Target; type: PropType; dir: "asc" | "desc" }

// A refusal with a plain reason, shown to the caller as it stands.
export class HordError extends Error {
  constructor(message: string, readonly code = "invalid") { super(message); }
}

export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
export const GROUPS: Group[] = ["todo", "in_progress", "complete"];
const AUTO: PropType[] = ["title", "created_time", "last_edited_time", "product", "unique_id", "rollup", "formula"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A property by key or by name, ignoring case and accents.
export function findProp(schema: PropDef[], ref: string): PropDef {
  const f = fold(String(ref));
  const hit = schema.find((p) => fold(p.key) === f) ?? schema.find((p) => fold(p.name) === f);
  if (!hit) throw new HordError(`Unknown property "${ref}". Valid: ${schema.map((p) => p.name).join(", ")}.`);
  return hit;
}

function option(def: PropDef, value: unknown): string {
  const opts = def.options ?? [];
  const hit = opts.find((o) => fold(o.name) === fold(String(value)));
  if (!hit) throw new HordError(`"${value}" isn't an option for ${def.name}. Options: ${opts.map((o) => o.name).join(", ")}.`);
  return hit.name;
}

export function groupOf(def: PropDef, name: string): Group | undefined {
  return def.options?.find((o) => o.name === name)?.group;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

// ISO dates as they stand, or today, +Nd and -Nd counted from today (London date of the caller's clock).
export function parseDateWord(input: unknown, today: Date): string {
  const s = String(input ?? "").trim().toLowerCase();
  if (s === "today") return iso(today);
  const rel = s.match(/^([+-])(\d{1,4})d$/);
  if (rel) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    d.setUTCDate(d.getUTCDate() + (rel[1] === "-" ? -1 : 1) * Number(rel[2]));
    return iso(d);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    if (!isNaN(d.getTime()) && iso(d) === s) return s;
  }
  throw new HordError(`"${input}" isn't a date. Use YYYY-MM-DD, today, +7d or -21d.`);
}

// HORD-150: a span of days counted from today, as its first and last day. "this" is the calendar day, week (from Monday),
// month or year; "past" and "next" are rolling and take in today, so the past week is today and the six days before it,
// and the next month runs from today to the day before this date next month. Past and next day are yesterday and tomorrow.
// The app says the same days under the filter: app/src/lib/dates.ts spanOf mirrors this.
export function spanOf(input: unknown, today: Date): [string, string] {
  const m = String(input ?? "").trim().toLowerCase().replace(/_/g, " ").match(/^(this|past|next) (day|week|month|year)$/);
  if (!m) throw new HordError(`"${input}" isn't a span of days. Use this, past or next with day, week, month or year, such as "this week".`);
  const [, which, unit] = m;
  const y = today.getUTCFullYear(), mo = today.getUTCMonth(), d = today.getUTCDate();
  const at = (yy: number, mm: number, dd: number) => iso(new Date(Date.UTC(yy, mm, dd)));
  if (unit === "day") { const n = which === "this" ? 0 : which === "past" ? -1 : 1; return [at(y, mo, d + n), at(y, mo, d + n)]; }
  if (which === "this") {
    if (unit === "week") { const mon = d - ((today.getUTCDay() + 6) % 7); return [at(y, mo, mon), at(y, mo, mon + 6)]; }
    return unit === "month" ? [at(y, mo, 1), at(y, mo + 1, 0)] : [at(y, 0, 1), at(y, 11, 31)];
  }
  const sign = which === "past" ? -1 : 1;
  if (unit === "week") return sign < 0 ? [at(y, mo, d - 6), at(y, mo, d)] : [at(y, mo, d), at(y, mo, d + 6)];
  // The same date some months away, or that month's last day when it is shorter (31 March back a month is 28 February).
  const far = mo + sign * (unit === "month" ? 1 : 12), last = new Date(Date.UTC(y, far + 1, 0)).getUTCDate();
  const day = Math.min(d, last);
  return sign < 0 ? [at(y, far, day + 1), at(y, mo, d)] : [at(y, mo, d), at(y, far, day - 1)];
}

function cleanValue(def: PropDef, value: unknown): unknown {
  if (value === null) return null;
  switch (def.type) {
    case "text": {
      if (typeof value !== "string") throw new HordError(`${def.name} takes text.`);
      if (value.length > 20000) throw new HordError(`${def.name} is too long (20,000 characters at most).`);
      return value;
    }
    case "number": {
      const n = typeof value === "number" ? value : NaN;
      if (!Number.isFinite(n)) throw new HordError(`${def.name} takes a number.`);
      return n;
    }
    case "select":
    case "status":
      return option(def, value);
    // A tickbox keeps only a tick: unticking clears it, so "empty" means unticked (HORD-47).
    case "checkbox": {
      if (typeof value !== "boolean") throw new HordError(`${def.name} takes true or false.`);
      return value ? true : null;
    }
    // Tags: several of the column's options, each once, in the order given (HORD-48). None clears it.
    case "multi_select": {
      const list = Array.isArray(value) ? value : [value];
      if (list.length > 50) throw new HordError(`${def.name} takes 50 tags at most.`);
      const names = [...new Set(list.map((v) => option(def, v)))];
      return names.length ? names : null;
    }
    case "date": {
      const s = String(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new HordError(`${def.name} takes a date as YYYY-MM-DD.`);
      return parseDateWord(s, new Date());
    }
    // Links to other rows, by id, each once, in the order given. None clears it. That the rows exist in the linked
    // table is checked against the database (store.checkLinks).
    case "relation": {
      const list = (Array.isArray(value) ? value : [value]).map((v) => (v && typeof v === "object" ? (v as any).id : v));
      if (list.length > 100) throw new HordError(`${def.name} links to 100 rows at most.`);
      for (const id of list) if (typeof id !== "string" || !UUID_RE.test(id)) throw new HordError(`${def.name} takes row ids.`);
      const ids = [...new Set(list.map((x) => String(x).toLowerCase()))];
      return ids.length ? ids : null;
    }
    // image (HORD-22): a picture's web address, kept as a link. Hord's copy of the file is apart (HORD-134, pictures.ts).
    case "url":
    case "image": {
      try {
        const u = new URL(String(value));
        if (!/^https?:$/.test(u.protocol)) throw new Error();
        return u.toString();
      } catch {
        throw new HordError(`${def.name} takes a web address starting https://.`);
      }
    }
    default:
      throw new HordError(`${def.name} can't be set as a property.`);
  }
}

// Checks property values against the schema and returns them under their canonical keys.
// partial: an update, where null clears a value. Title and the automatic times are set elsewhere.
export function validateProps(schema: PropDef[], input: Record<string, unknown>, _opts: { partial: boolean }) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw new HordError("properties must be an object.");
  const out: Record<string, unknown> = {};
  for (const [ref, value] of Object.entries(input)) {
    const def = findProp(schema, ref);
    if (AUTO.includes(def.type)) {
      throw new HordError(def.type === "title" ? `Set ${def.name} with title, not as a property.` : `${def.name} is set automatically.`);
    }
    out[def.key] = cleanValue(def, value);
  }
  return out;
}

function targetOf(def: PropDef): Target {
  if (def.type === "title") return { kind: "column", column: "title" };
  if (def.type === "created_time") return { kind: "column", column: "created_at" };
  if (def.type === "last_edited_time") return { kind: "column", column: "updated_at" };
  if (def.type === "unique_id") return { kind: "column", column: "num" };
  if (def.type === "product") return { kind: "product", keys: def.of ?? [] };
  return { kind: "prop", key: def.key };
}

const OPS: Record<string, PropType[]> = {
  is: ["title", "text", "number", "product", "unique_id", "select", "status", "date", "url", "image", "checkbox"],
  is_not: ["title", "text", "number", "product", "unique_id", "select", "status", "date", "url", "image", "checkbox"],
  in: ["select", "status", "number", "product", "unique_id", "text"],
  not_in: ["select", "status", "number", "product", "unique_id", "text"],
  is_empty: ["text", "number", "product", "select", "status", "date", "url", "image", "checkbox", "multi_select", "relation"],
  is_not_empty: ["text", "number", "product", "select", "status", "date", "url", "image", "checkbox", "multi_select", "relation"],
  before: ["date", "created_time", "last_edited_time", "number", "product", "unique_id"],
  after: ["date", "created_time", "last_edited_time", "number", "product", "unique_id"],
  on_or_before: ["date", "created_time", "last_edited_time", "number", "product", "unique_id"],
  on_or_after: ["date", "created_time", "last_edited_time", "number", "product", "unique_id"],
  // HORD-150: between holds its two ends, in either order; within takes a span such as "this week" (spanOf).
  between: ["date", "created_time", "last_edited_time", "number", "product", "unique_id"],
  within: ["date", "created_time", "last_edited_time"],
  contains: ["title", "text", "url", "image"],
  not_contains: ["title", "text", "url", "image"],
  starts_with: ["title", "text", "url", "image"],
  ends_with: ["title", "text", "url", "image"],
  has_any: ["multi_select"],
  has_all: ["multi_select"],
  has_none: ["multi_select"],
  group_is: ["status"],
  group_is_not: ["status"],
};

// A filter is a list of clauses that must all hold. An entry { any: [clauses] } holds when one of its clauses does
// (HORD-60), so a view can say "Name is not empty or Word is not empty". Groups don't nest.
export interface FilterInput { key?: string; op?: string; value?: unknown; any?: FilterInput[] }

export function normaliseFilter(schema: PropDef[], filters: FilterInput[] | undefined, today: Date): Clause[] {
  if (filters === undefined) return [];
  if (!Array.isArray(filters)) throw new HordError("filter must be a list.");
  return filters.map((f) => {
    if (f && Array.isArray(f.any)) {
      if (f.any.length < 1 || f.any.length > 10) throw new HordError("An or-group holds between 1 and 10 tests.");
      if (f.any.some((x) => x && Array.isArray(x.any))) throw new HordError("Or-groups don't go inside other or-groups.");
      return { target: { kind: "column", column: "title" }, type: "title", op: "any", values: [], any: normaliseFilter(schema, f.any, today) };
    }
    return oneClause(schema, f, today);
  });
}

function oneClause(schema: PropDef[], f: FilterInput, today: Date): Clause {
  const def = findProp(schema, f?.key ?? "");
  const allowed = OPS[f?.op ?? ""];
  if (!allowed) throw new HordError(`Unknown filter operator "${f?.op}". Valid: ${Object.keys(OPS).join(", ")}.`);
  if (!allowed.includes(def.type)) throw new HordError(`${def.name} can't be filtered with ${f.op}.`);
  const target = targetOf(def);
  if (f.op === "group_is" || f.op === "group_is_not") {
    const g = String(f.value) as Group;
    if (!GROUPS.includes(g)) throw new HordError(`"${f.value}" isn't a status group. Groups: ${GROUPS.join(", ")}.`);
    const names = (def.options ?? []).filter((o) => o.group === g).map((o) => o.name);
    return { target, type: def.type, op: f.op === "group_is" ? "in" : "not_in", values: names };
  }
  if (f.op === "is_empty" || f.op === "is_not_empty") return { target, type: def.type, op: f.op, values: [] };
  // A tickbox is ticked or not: "is true" reads as "is not empty", since an unticked box keeps nothing.
  if (def.type === "checkbox") {
    if (typeof f.value !== "boolean") throw new HordError(`${def.name} compares with true or false.`);
    return { target, type: def.type, op: (f.op === "is") === f.value ? "is_not_empty" : "is_empty", values: [] };
  }
  if (f.op === "within") return { target, type: def.type, op: "between", values: spanOf(f.value, today) };
  if (f.op === "between" && !(Array.isArray(f.value) && f.value.length === 2)) throw new HordError(`between takes two values for ${def.name}, such as [1, 10].`);
  const many = ["between", "in", "not_in", "has_any", "has_all", "has_none"].includes(f.op!);
  const raw = many ? (Array.isArray(f.value) ? f.value : [f.value]) : [f.value];
  const values = raw.map((v: any) => {
    if (def.type === "select" || def.type === "status" || def.type === "multi_select") return option(def, v);
    if (NUMERIC.includes(def.type)) {
      if (def.type === "unique_id" && typeof v === "string") v = Number(v.replace(/^[a-z]+-/i, ""));
      if (typeof v !== "number" || !Number.isFinite(v)) throw new HordError(`${def.name} compares with a number.`);
      return v;
    }
    if (["date", "created_time", "last_edited_time"].includes(def.type)) return parseDateWord(v, today);
    if (typeof v !== "string") throw new HordError(`${def.name} compares with text.`);
    return v;
  });
  if (f.op === "between" && values[0] > values[1]) values.reverse();
  return { target, type: def.type, op: f.op as Op, values };
}

export interface SortInput { key: string; dir?: string }

export function normaliseSort(schema: PropDef[], sort: SortInput[] | undefined): SortKey[] {
  if (sort === undefined) return [];
  if (!Array.isArray(sort)) throw new HordError("sort must be a list.");
  return sort.map((s) => {
    const def = findProp(schema, s?.key);
    if (def.type === "formula") throw new HordError(`${def.name} is worked out by a formula, so tables can't sort by it yet.`);
    const dir = (s.dir ?? "asc").toLowerCase();
    if (dir !== "asc" && dir !== "desc") throw new HordError(`Sort direction is asc or desc, not "${s.dir}".`);
    return { target: targetOf(def), type: def.type, dir };
  });
}

// Two property sets hold the same values, whatever order their keys came back in from Postgres.
export function sameProps(a: Record<string, unknown>, b: Record<string, unknown>) {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of keys) if (JSON.stringify(a?.[k]) !== JSON.stringify(b?.[k])) return false;
  return true;
}

// A short excerpt of the body around the first word searched for, when the title alone doesn't show why it matched.
export function snippet(body: string, ts: string[], title = ""): string | null {
  if (!body || ts.every((t) => title.toLowerCase().includes(t))) return null;
  const plain = body.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]+/g, "").replace(/[#>|]+/g, " ").replace(/\s+/g, " ").trim();
  const low = plain.toLowerCase();
  let at = -1;
  for (const t of ts) { const m = low.match(new RegExp("\\b" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))); if (m?.index !== undefined && (at < 0 || m.index < at)) at = m.index; }
  if (at < 0) return null;
  const start = at <= 50 ? 0 : plain.lastIndexOf(" ", at - 50) + 1;
  const endAt = plain.indexOf(" ", Math.min(plain.length, at + 90));
  const end = endAt < 0 ? plain.length : endAt;
  return (start > 0 ? "…" : "") + plain.slice(start, end) + (end < plain.length ? "…" : "");
}

// The snippet for a search hit: from the page text first, then from the row's longer text fields (Summary, notes),
// since most rows carry their words in fields, not a body. Short values such as a status explain nothing.
export function hitSnippet(body: string, props: Record<string, unknown>, ts: string[], title = ""): string | null {
  const fields = Object.values(props ?? {}).filter((v): v is string => typeof v === "string" && v.length > 30);
  for (const text of [body, ...fields]) { const s = snippet(text, ts, title); if (s) return s; }
  return null;
}

// A value carried into a column's new type, or undefined when it doesn't fit (it is then cleared, after Keith confirms).
export function convertValue(v: unknown, type: string): unknown {
  if (v === null || v === undefined || v === "") return undefined;
  if (Array.isArray(v)) {
    const list = v.map((x) => String(x).trim()).filter(Boolean);
    if (!list.length) return undefined;
    if (type === "multi_select") return list;
    if (type === "text") return list.join(", ");
    if (type === "checkbox") return true;
    return list.length === 1 ? convertValue(list[0], type) : undefined;
  }
  const s = typeof v === "string" ? v.trim() : String(v);
  switch (type) {
    case "text": return typeof v === "string" ? v : s;
    case "select": return s.length <= 60 ? s : undefined;
    case "multi_select": {
      const list = [...new Set(s.split(",").map((x) => x.trim()).filter(Boolean))];
      return list.length && list.every((x) => x.length <= 60) ? list : undefined;
    }
    case "checkbox":
      return v === true || /^(true|yes|y|1|x|✓|✔|done|ticked)$/i.test(s) ? true : undefined;
    case "number": {
      if (typeof v === "number") return v;
      const n = Number(s.replace(/,/g, ""));
      return s !== "" && Number.isFinite(n) ? n : undefined;
    }
    case "date": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
      const d = new Date(`${s}T00:00:00Z`);
      return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : undefined;
    }
    case "url":
    case "image": {
      try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.toString() : undefined; } catch { return undefined; }
    }
  }
  return undefined;
}

// A short, stable key from a column's name, unique in its table.
export function newKey(name: string, schema: { key: string }[]): string {
  const base = fold(name).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "column";
  const taken = new Set(schema.map((p) => p.key));
  let key = base, n = 2;
  while (taken.has(key)) key = `${base}_${n++}`;
  return key;
}

// A web-safe slug from a table's name, unique among tables.
export function newSlug(name: string, taken: string[]): string {
  const base = fold(name).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "table";
  let slug = base, n = 2;
  while (taken.includes(slug)) slug = `${base}-${n++}`;
  return slug;
}

// A column is between 80 and 640 pixels wide, in whole pixels.
export function columnWidth(w: unknown): number {
  const n = Number(w);
  if (!Number.isFinite(n)) throw new HordError("A column's width is a number of pixels.");
  return Math.min(640, Math.max(80, Math.round(n)));
}

// A view's settings with one option renamed (HORD-49): in its group order and in any filter on that column.
// Returns null when nothing in the view names the option.
export function renameInView(cfg: any, key: string, from: string, to: string): any | null {
  if (!cfg) return null;
  let changed = false;
  const swap = (v: unknown) => (v === from ? (changed = true, to) : v);
  const out = { ...cfg };
  if (cfg.group_by === key && Array.isArray(cfg.group_order)) out.group_order = cfg.group_order.map(swap);
  if (Array.isArray(cfg.filter)) {
    const one = (f: any): any => Array.isArray(f?.any) ? { ...f, any: f.any.map(one) } : f?.key !== key ? f
      : { ...f, ...(f.value !== undefined ? { value: Array.isArray(f.value) ? f.value.map(swap) : swap(f.value) } : {}) };
    out.filter = cfg.filter.map(one);
  }
  return changed ? out : null;
}

// A view's settings with one option taken away (HORD-148): out of its group order and out of any filter on that column; a
// test left with nothing to compare goes. A filter naming an option the column no longer has would stop the view loading.
// Returns null when nothing in the view names the option.
export function dropOptionFromView(cfg: any, key: string, name: string): any | null {
  if (!cfg) return null;
  let changed = false;
  const out = { ...cfg };
  if (cfg.group_by === key && Array.isArray(cfg.group_order) && cfg.group_order.includes(name)) {
    changed = true;
    out.group_order = cfg.group_order.filter((n: unknown) => n !== name);
  }
  if (Array.isArray(cfg.filter)) {
    const one = (f: any): any => {
      if (Array.isArray(f?.any)) { const any = f.any.map(one).filter(Boolean); return any.length ? { ...f, any } : null; }
      if (f?.key !== key) return f;
      if (Array.isArray(f.value) && f.value.includes(name)) {
        changed = true;
        const value = f.value.filter((v: unknown) => v !== name);
        return value.length ? { ...f, value } : null;
      }
      if (f.value === name) { changed = true; return null; }
      return f;
    };
    out.filter = cfg.filter.map(one).filter(Boolean);
  }
  return changed ? out : null;
}

// Where a deleted status's rows go (HORD-148): the first other option in its group, else the one new rows start as, else
// the first left. Undefined when it is the only option.
export function afterStatus(def: PropDef, name: string): string | undefined {
  const rest = (def.options ?? []).filter((o) => o.name !== name), group = groupOf(def, name);
  return (rest.find((o) => o.group === group) ?? rest.find((o) => o.name === def.start) ?? rest.find((o) => o.group === "todo") ?? rest[0])?.name;
}

// A column's footer calculation in one view (HORD-57, 64, 65). Counts suit every column; sums and averages suit numbers;
// earliest, latest and span suit dates.
export const COUNT_CALCS = ["count_all", "count_values", "count_unique", "count_empty", "count_not_empty", "percent_empty", "percent_not_empty"];
export const NUMBER_CALCS = ["sum", "average", "median", "min", "max", "range"];
export const DATE_CALCS = ["earliest", "latest", "date_range"];
export function calcsFor(type: PropType): string[] {
  if (type === "number" || type === "product") return [...COUNT_CALCS, ...NUMBER_CALCS];
  if (type === "date" || type === "created_time" || type === "last_edited_time") return [...COUNT_CALCS, ...DATE_CALCS];
  return COUNT_CALCS;
}

// A row moving to another table (HORD-54): which of its values fit the new table's columns, by name, and which are dropped.
const SETTABLE = ["text", "number", "select", "status", "date", "url", "image", "checkbox", "multi_select"];

export function planMove(from: PropDef[], to: PropDef[], props: Record<string, unknown>) {
  const keep: Record<string, unknown> = {};
  const drop: { name: string; value: unknown }[] = [];
  for (const p of from) {
    const v = props?.[p.key];
    if (v === undefined || v === null) continue;
    // Links don't travel with a moved row (HORD-61): they are named among what's dropped.
    if (p.type === "relation" && Array.isArray(v) && v.length) { drop.push({ name: p.name, value: v.length === 1 ? "1 linked row" : `${v.length} linked rows` }); continue; }
    if (!SETTABLE.includes(p.type)) continue;
    const d = to.find((x) => fold(x.name) === fold(p.name)) ?? to.find((x) => x.key === p.key);
    let out: unknown = undefined;
    if (d && SETTABLE.includes(d.type)) {
      if (d.type === "select" || d.type === "status" || d.type === "multi_select") {
        const list = (Array.isArray(v) ? v : [v]).map((x) => d.options?.find((o) => fold(o.name) === fold(String(x)))?.name);
        const whole = list.length > 0 && list.every((x) => x !== undefined);
        if (whole && (d.type === "multi_select" || list.length === 1)) out = d.type === "multi_select" ? [...new Set(list)] : list[0];
      } else {
        out = convertValue(v, d.type);
        if (out !== undefined) { try { out = validateProps([d], { [d.key]: out }, { partial: true })[d.key]; } catch { out = undefined; } }
      }
    }
    if (out === undefined || out === null) drop.push({ name: p.name, value: v });
    else keep[d!.key] = out;
  }
  return { keep, drop };
}

// ---------- Rollups (HORD-61) ----------
// What a rollup can do with a column of the linked rows: list its values ("show"), or any of the footer's calculations
// for that column's type (Keith, 10 Dec). A rollup reads plain columns only, not another relation or rollup.
export const ROLLUP_SOURCES: PropType[] = ["title", "text", "number", "select", "status", "date", "url", "checkbox", "multi_select",
  "product", "unique_id", "created_time", "last_edited_time"];
export function rollupCalcs(type: PropType): string[] { return ["show", ...calcsFor(type)]; }

const blankV = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
const dayOf = (v: unknown) => String(v).slice(0, 10);
const round = (n: number) => Math.round(n * 1000) / 1000;

// A rollup's value from the linked rows' values of its column. "show" lists them (tags flattened), counts and sums are
// numbers, percentages are 0 to 100, earliest and latest are days (YYYY-MM-DD) and a date range is a number of days.
// Null when there is nothing to work out.
export function rollupValue(calc: string, type: PropType, vals: unknown[]): unknown {
  const full = vals.filter((v) => !blankV(v));
  const n = vals.length;
  switch (calc) {
    case "show": { const out = full.flatMap((v) => (Array.isArray(v) ? v : [v])); return out.length ? out : null; }
    case "count_all": return n;
    case "count_values": return full.reduce((k: number, v) => k + (Array.isArray(v) ? v.length : 1), 0);
    case "count_unique": return new Set(full.flatMap((v) => (Array.isArray(v) ? v : [v])).map(String)).size;
    case "count_empty": return n - full.length;
    case "count_not_empty": return full.length;
    case "percent_empty": return n ? round(((n - full.length) / n) * 100) : 0;
    case "percent_not_empty": return n ? round((full.length / n) * 100) : 0;
  }
  if (NUMBER_CALCS.includes(calc)) {
    const ns = full.map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    if (!ns.length) return null;
    const sum = ns.reduce((a, b) => a + b, 0), mid = ns.length >> 1;
    const out: Record<string, number> = { sum, average: sum / ns.length, median: ns.length % 2 ? ns[mid] : (ns[mid - 1] + ns[mid]) / 2,
      min: ns[0], max: ns[ns.length - 1], range: ns[ns.length - 1] - ns[0] };
    return round(out[calc]);
  }
  if (DATE_CALCS.includes(calc)) {
    const ds = full.map(dayOf).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
    if (!ds.length) return null;
    if (calc === "earliest") return ds[0];
    if (calc === "latest") return ds[ds.length - 1];
    return Math.round((Date.parse(ds[ds.length - 1]) - Date.parse(ds[0])) / 86400000);
  }
  return null;
}

// Two rollup values in sort order: numbers as numbers, dates and text as text, lists by their first entries.
// A blank sorts last either way.
export function compareRollup(a: unknown, b: unknown, dir: "asc" | "desc"): number {
  const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
  if (blank(a) || blank(b)) return blank(a) === blank(b) ? 0 : blank(a) ? 1 : -1;
  const flat = (v: unknown) => (Array.isArray(v) ? v.map(String).join(", ") : v);
  const x = flat(a), y = flat(b);
  const d = typeof x === "number" && typeof y === "number"
    ? x - y
    : String(x).localeCompare(String(y), "en-GB", { numeric: true, sensitivity: "base" });
  return dir === "desc" ? -d : d;
}

// Changes inside a page's or row's text without sending it all again (21 Dec 2026, from the Notion comparison).
// Each edit finds its text exactly once (or every time, with all) and swaps it; an insert puts a new paragraph at the
// start or end, or just before or after the line holding some text. Nothing is saved unless every step matches, and a
// step that misses says why, so a caller never writes over text it hasn't seen.
export interface BodyEdit { find?: unknown; replace?: unknown; all?: unknown }
export interface BodyInsert { text?: unknown; at?: unknown; after?: unknown; before?: unknown }

const count = (hay: string, needle: string) => {
  let n = 0;
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
};
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);

export function applyBodyEdits(body: string, edits?: BodyEdit[], insert?: BodyInsert): string {
  let out = String(body ?? "");
  if (edits !== undefined) {
    if (!Array.isArray(edits) || edits.length > 50) throw new HordError("edits is a list of at most 50 {find, replace}.");
    edits.forEach((e, i) => {
      const find = typeof e?.find === "string" ? e.find : "";
      if (!find) throw new HordError(`Edit ${i + 1} needs text to find.`);
      if (typeof e?.replace !== "string") throw new HordError(`Edit ${i + 1} needs replace text (an empty string removes the match).`);
      const n = count(out, find);
      if (!n) throw new HordError(`Edit ${i + 1}: "${short(find)}" isn't in the text. Fetch it and copy the words exactly.`, "invalid");
      if (n > 1 && e.all !== true) throw new HordError(`Edit ${i + 1}: "${short(find)}" appears ${n} times. Give more of the text around it, or set all: true.`, "invalid");
      out = out.split(find).join(e.replace);
    });
  }
  if (insert !== undefined) {
    const text = typeof insert?.text === "string" ? insert.text.replace(/^\n+|\n+$/g, "") : "";
    if (!text) throw new HordError("insert needs text.");
    const anchor = typeof insert.after === "string" ? insert.after : typeof insert.before === "string" ? insert.before : null;
    if (anchor === null) {
      const at = insert.at ?? "end";
      if (at !== "start" && at !== "end") throw new HordError('insert goes at "start" or "end", or after or before some text.');
      out = !out ? text : at === "start" ? `${text}\n\n${out}` : `${out}\n\n${text}`;
    } else {
      if (!anchor) throw new HordError("Say which text to insert beside.");
      const n = count(out, anchor);
      if (n !== 1) throw new HordError(n ? `"${short(anchor)}" appears ${n} times; give more of it so it matches once.` : `"${short(anchor)}" isn't in the text. Fetch it and copy the words exactly.`, "invalid");
      const i = out.indexOf(anchor);
      if (insert.after !== undefined) {
        // After the whole line (and its paragraph's end), so a new block never splits a sentence.
        let end = out.indexOf("\n", i + anchor.length);
        if (end < 0) end = out.length;
        out = `${out.slice(0, end)}\n\n${text}${out.slice(end).replace(/^\n+/, "\n\n")}`.replace(/\n\n$/, "");
      } else {
        const start = out.lastIndexOf("\n", i) + 1;
        out = `${out.slice(0, start)}${text}\n\n${out.slice(start)}`;
      }
    }
  }
  return out;
}

// The body's words as the app shows them: Keith picks a note's passage from the shown text, so "long reading" in
// "**long reading**" or a link's words both count as being in the text. Each line loses its block markup, then
// links keep their words and emphasis, code marks and escapes go. Mirrors plainQuote in app/src/lib/notes.ts.
export function plainText(md: string): string {
  return String(md ?? "").split("\n").map((l) => l.trim()
    .replace(/^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|~])/g, "\uE000$1") // an escaped mark is a shown character: keep it aside
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(?<!\uE000)(\*\*|__|\*|_|`|~~)/g, "")
    .replaceAll("\uE000", "")).join("\n");
}

export const quoteIn = (body: string, quote: string) => body.includes(quote) || plainText(body).includes(quote);

// HORD-145: a column change saved over by another change made at the same moment (see writeSchema in columns.ts).
export class SchemaChanged extends Error {}

/** Runs an edit, and again on a fresh read when another change saved first; gives up after a few tries. */
export async function withSchemaRetry<T>(edit: () => Promise<T>, tries = 4): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await edit(); }
    catch (e) {
      if (!(e instanceof SchemaChanged) || i >= tries) throw e instanceof SchemaChanged ? new HordError("The table's columns were changing too fast to save this. Try again.") : e;
      await new Promise((r) => setTimeout(r, 30 * i + Math.random() * 40));
    }
  }
}

// HORD-141: a view's settings with one column taken out everywhere it is named: its place in the order, its width, wrap
// and footer sum, its sorts and filters (inside or-groups too), and the grouping, cover or calendar date it drives.
// Returns null when the view never named it.
export function dropFromView(cfg: any, key: string): any | null {
  if (!cfg || typeof cfg !== "object") return null;
  const out: any = { ...cfg };
  let changed = false;
  const strip = (name: string) => { if (name in out) { delete out[name]; changed = true; } };
  if (Array.isArray(cfg.columns) && cfg.columns.includes(key)) { out.columns = cfg.columns.filter((k: string) => k !== key); changed = true; }
  if (Array.isArray(cfg.wrap) && cfg.wrap.includes(key)) { out.wrap = cfg.wrap.filter((k: string) => k !== key); changed = true; }
  for (const map of ["widths", "calc"]) {
    if (cfg[map] && typeof cfg[map] === "object" && key in cfg[map]) { const m = { ...cfg[map] }; delete m[key]; out[map] = m; changed = true; }
  }
  if (Array.isArray(cfg.sort) && cfg.sort.some((s: any) => s?.key === key)) { out.sort = cfg.sort.filter((s: any) => s?.key !== key); changed = true; }
  if (Array.isArray(cfg.filter)) {
    const keep = (f: any): any => {
      if (Array.isArray(f?.any)) { const any = f.any.map(keep).filter(Boolean); return any.length ? { ...f, any } : null; }
      return f?.key === key ? null : f;
    };
    const next = cfg.filter.map(keep).filter(Boolean);
    if (JSON.stringify(next) !== JSON.stringify(cfg.filter)) { out.filter = next; changed = true; }
  }
  if (cfg.group_by === key) { strip("group_by"); strip("group_order"); strip("folded"); }
  if (cfg.cover === key) strip("cover");
  if (Array.isArray(cfg.card_show) && cfg.card_show.includes(key)) { out.card_show = cfg.card_show.filter((k: string) => k !== key); changed = true; }
  if (cfg.date_by === key) strip("date_by");
  return changed ? out : null;
}

// HORD-149: what a board's or gallery's cards show, kept in the view: a picture (an image or link column, none, or the
// first in the row's text), the values in order, and a size. Leaving one out, or null, keeps what Hord picks. ":none" and
// ":text" can't be a column's key, so a column called None or Text is never mistaken for them.
export const NO_PICTURE = ":none", TEXT_PICTURE = ":text";
export function cardShape(schema: PropDef[], args: { cover?: unknown; card_show?: unknown; card_size?: unknown }, cfg: any): void {
  if (args.cover !== undefined) {
    if (args.cover === null || args.cover === "") delete cfg.cover;
    else {
      const word = fold(String(args.cover)).replace(/^:/, "");
      const col = schema.find((p) => (p.type === "image" || p.type === "url") && (fold(p.key) === word || fold(p.name) === word));
      if (args.cover === NO_PICTURE || args.cover === TEXT_PICTURE) cfg.cover = args.cover;
      else if (col) cfg.cover = col.key;
      else if (word === "none" || word === "text") cfg.cover = `:${word}`;
      else throw new HordError(`Cards show a picture from an image or link column; ${findProp(schema, String(args.cover)).name} isn't one.`);
    }
  }
  if (args.card_show !== undefined) {
    if (args.card_show === null) delete cfg.card_show;
    else {
      if (!Array.isArray(args.card_show)) throw new HordError("card_show is a list of columns, in order, or null for the ones Hord picks.");
      const props = args.card_show.map((k) => findProp(schema, String(k))).filter((p) => p.type !== "title"); // always there
      const image = props.find((p) => p.type === "image");
      if (image) throw new HordError(`${image.name} is a picture: set it as the cards' cover instead.`);
      cfg.card_show = [...new Set(props.map((p) => p.key))];
    }
  }
  if (args.card_size !== undefined) {
    if (args.card_size === null || args.card_size === "medium") delete cfg.card_size;
    else if (args.card_size === "small" || args.card_size === "large") cfg.card_size = args.card_size;
    else throw new HordError("Cards are small, medium or large.");
  }
}

// HORD-104: one part of a row's summary, as plain text on one line. Empty comes back as null; too long is refused, since a
// summary that runs on is no summary.
export function summaryText(v: unknown, what: string, max: number): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "string") throw new HordError(`${what} is text.`);
  const s = v.replace(/\s+/g, " ").trim();
  if (s.length > max) throw new HordError(`${what} is ${max} characters at most; this is ${s.length}. Say it shorter.`);
  return s || null;
}
