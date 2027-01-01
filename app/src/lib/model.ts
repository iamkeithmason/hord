// How a collection's rows are grouped, ranked and marked. Pure functions of the collection and its view.
import type { Collection, Group, PropDef, Rec, View } from "./types";
import { dayNum, londonToday } from "./dates";

export const propByKey = (c: Collection, k?: string) => c.schema.find((p) => p.key === k);
export const statusProp = (c: Collection) => c.schema.find((p) => p.type === "status");
// A view groups by its group_by. With none set a table or board falls back to the status, as they always have; a null
// means the grouping was taken away (HORD-92), which a board can't do. A gallery groups only when asked to.
export const groupProp = (c: Collection, v: View) =>
  v.kind === "gallery" ? propByKey(c, v.config?.group_by ?? undefined)
    : v.config?.group_by === null && v.kind !== "board" ? undefined : propByKey(c, v.config?.group_by ?? undefined) ?? statusProp(c);

export const valueOf = (rec: Rec, p: PropDef): any => (p.type === "title" ? rec.title
  : p.type === "created_time" ? rec.created_at ?? rec.properties?.[p.name]
    : p.type === "last_edited_time" ? rec.updated_at ?? rec.properties?.[p.name] : rec.properties?.[p.name]);

// Query rows carry created and edited times under their display names; keep raw copies for sorting.
export function withTimes(c: Collection, r: Rec): Rec {
  const ct = c.schema.find((p) => p.type === "created_time");
  const ut = c.schema.find((p) => p.type === "last_edited_time");
  return { ...r, created_at: ct ? r.properties[ct.name] : r.created_at, updated_at: ut ? r.properties[ut.name] : r.updated_at };
}

// The stone's fill: solid in progress, pale to do, hollow waiting, a bare wire when closed.
export function markOf(c: Collection, status: string | undefined): string {
  const sp = statusProp(c);
  if (!sp) return "";
  const opt = sp.options?.find((o) => o.name === status);
  if (!opt) return "todo";
  if (opt.mark) return opt.mark;
  if (opt.group === "complete") return "done";
  if (/^wait/i.test(opt.name)) return "hollow";
  return opt.group === "todo" ? "todo" : "";
}

// Monday clerk's ranking: rows due within 7 days (or overdue) first, soonest first; then oldest Last touched.
export function rank(c: Collection, v: View, rows: Rec[]): Rec[] {
  if (v.config?.rank !== "clerk") return rows;
  const dueP = c.schema.find((p) => p.type === "date" && /^due/i.test(p.name));
  const soon = dayNum(londonToday()) + 7;
  const key = (r: Rec): [number, number, string] => {
    const due = dueP ? r.properties?.[dueP.name] : null;
    return due && dayNum(due) <= soon ? [0, dayNum(due), r.updated_at ?? ""] : [1, 0, r.updated_at ?? ""];
  };
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
  });
}

export interface RowGroup { name: string; rows: Rec[]; mark?: string }

// What a view can group by (HORD-43). A board moves cards between groups by writing the value, so it takes only
// columns with options; a table or a gallery can group by any column with values worth gathering (not the title or the
// short id). A calendar places rows by a date instead.
export const canGroup = (p: PropDef, kind: string) => kind === "calendar" ? false : kind === "board" ? p.type === "status" || p.type === "select"
  : !["title", "unique_id", "multi_select", "checkbox"].includes(p.type); // several tags would put a row in several groups
export const groupable = (c: Collection, kind: string) => c.schema.filter((p) => canGroup(p, kind));

// Dates gather into days relative to today, in time order.
const DAY_BUCKETS = ["Earlier", "Last 7 days", "Yesterday", "Today", "Tomorrow", "Next 7 days", "Later"];
export function dayBucket(value: string, today = londonToday()): string {
  const d = dayNum(String(value).slice(0, 10)) - dayNum(today);
  return d < -7 ? "Earlier" : d < -1 ? "Last 7 days" : d === -1 ? "Yesterday" : d === 0 ? "Today" : d === 1 ? "Tomorrow" : d <= 7 ? "Next 7 days" : "Later";
}

export function groups(c: Collection, v: View, rows: Rec[]): RowGroup[] {
  const gp = groupProp(c, v);
  if (!gp) return [{ name: "All", rows }];
  const none: Rec[] = [];
  const none_ = () => (none.length ? [{ name: `No ${gp.name.toLowerCase()}`, rows: rank(c, v, none) }] : []);
  if (gp.type !== "status" && gp.type !== "select") {
    const dated = ["date", "created_time", "last_edited_time"].includes(gp.type);
    const numeric = ["number", "product"].includes(gp.type);
    const by = new Map<string, Rec[]>();
    for (const r of rows) {
      let raw = valueOf(r, gp);
      // A relation groups by the linked rows' names (HORD-119), not the raw links.
      if (gp.type === "relation") raw = Array.isArray(raw) ? raw.map((l: any) => (l && typeof l === "object" ? l.title : "")).filter(Boolean).join(", ") : "";
      if (raw === null || raw === undefined || raw === "") { none.push(r); continue; }
      const k = dated ? dayBucket(raw) : String(raw);
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    const keys = [...by.keys()].sort(dated ? (a, b) => DAY_BUCKETS.indexOf(a) - DAY_BUCKETS.indexOf(b)
      : numeric ? (a, b) => Number(a) - Number(b) : (a, b) => a.localeCompare(b, "en-GB", { sensitivity: "base" }));
    return [...keys.map((k) => ({ name: k, rows: rank(c, v, by.get(k)!) })), ...none_()];
  }
  const order = [...(v.config?.group_order ?? [])];
  for (const o of gp.options ?? []) if (!order.includes(o.name)) order.push(o.name);
  const by = new Map<string, Rec[]>(order.map((n) => [n, []]));
  for (const r of rows) (by.get(r.properties?.[gp.name]) ?? none).push(r);
  const pinned = new Set(v.config?.group_order ?? []);
  const isStatus = gp === statusProp(c);
  const out: RowGroup[] = order.filter((n) => by.get(n)!.length || pinned.has(n))
    .map((n) => ({ name: n, rows: rank(c, v, by.get(n)!), mark: isStatus ? markOf(c, n) : undefined }));
  return [...out, ...none_()];
}

export function closedGroups(c: Collection, closed: Rec[]): RowGroup[] {
  const sp = statusProp(c);
  if (!sp) return [];
  return (sp.options ?? []).filter((o) => o.group === "complete")
    .map((o) => ({ name: o.name, rows: closed.filter((r) => r.properties?.[sp.name] === o.name), mark: markOf(c, o.name) }))
    .filter((g) => g.rows.length);
}

// The table shows the view's columns, title first. Status stays in, even when grouped by it: its cell carries the stone.
export const columns = (c: Collection, v: View) => (v.config?.columns ?? c.schema.map((p) => p.key))
  .map((k) => propByKey(c, k)).filter((p): p is PropDef => !!p && p.type !== "title");

// An option's pill tint (HORD-45). A status takes its tint from what it means (to do, under way, waiting, done);
// a select's options take the earth tints in turn, so the same option always wears the same tint.
export const TINTS = ["rose", "amber", "moss", "clay", "plum", "ochre", "pine", "stone"];
export function pillTone(c: Collection, p: PropDef, value: string | undefined | null): string {
  if (!value) return "";
  const own = p.options?.find((o) => o.name === value)?.tint; // chosen in the option editor (HORD-49; a status too, HORD-148)
  if (own && TINTS.includes(own)) return own;
  if (p.type === "status") {
    const mark = markOf(c, value);
    return mark === "done" ? "moss" : mark === "hollow" ? "amber" : mark === "todo" ? "stone" : "rose";
  }
  const i = (p.options ?? []).findIndex((o) => o.name === value);
  return TINTS[(i < 0 ? 7 : i) % TINTS.length]; // otherwise by place
}

// A status's three groups, and the option a new row starts as: the one chosen (HORD-148), or the first still to do.
export const GROUPS: { id: Group; name: string }[] = [{ id: "todo", name: "To do" }, { id: "in_progress", name: "In progress" }, { id: "complete", name: "Complete" }];
export const startOption = (p?: PropDef) => (p?.options ?? []).find((o) => o.name === p?.start) ?? p?.options?.find((o) => o.group === "todo") ?? p?.options?.[0];

// HORD-149: what a board's or gallery's card shows under its title, in order: the columns its view chose, or else the ones
// Hord picks. A board's are its selects, statuses, dates and when it was edited; a gallery's add numbers (a price) and tags.
// The column a board sorts by is left out of its own pick, since the heading says it.
export function cardProps(col: Collection, view: View): PropDef[] {
  const cfg = view.config ?? {};
  if (cfg.card_show) return cfg.card_show.map((k) => propByKey(col, k)).filter((p): p is PropDef => !!p && p.type !== "title" && p.type !== "image");
  const board = view.kind === "board", by = board ? groupProp(col, view)?.key : undefined;
  const types = board ? ["select", "status", "date", "last_edited_time"] : ["select", "status", "number", "date", "multi_select"];
  return col.schema.filter((p) => types.includes(p.type) && p.key !== by && (!cfg.columns || cfg.columns.includes(p.key) || p.type === "last_edited_time"));
}
// The column cards take their picture from: the view's own or, in a gallery, the table's first image column.
export function coverProp(col: Collection, view: View): PropDef | undefined {
  const cover = view.config?.cover;
  if (cover === ":none" || cover === ":text") return undefined;
  return col.schema.find((p) => p.key === cover && (p.type === "image" || p.type === "url"))
    ?? (view.kind === "gallery" ? col.schema.find((p) => p.type === "image") : undefined);
}
export const hasPictures = (col: Collection, view: View) => view.config?.cover === ":text" || !!coverProp(col, view);
export function cardPicture(col: Collection, view: View, rec: Rec): string | null {
  const p = coverProp(col, view);
  const src = view.config?.cover === ":text" ? rec.picture : p && valueOf(rec, p);
  return typeof src === "string" && /^(https?:\/\/|hopper:)/i.test(src) ? src : null;
}
