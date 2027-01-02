// Hord's database layer, shared by hord-mcp and hord-api. Every read and write goes through here,
// so validation, the event log and the write cap apply the same way to Claude and to the app.
import postgres from "npm:postgres@3.4.4";
import {
  applyBodyEdits, Clause, compareRollup, fold, groupOf, HordError, hitSnippet, NUMERIC, normaliseFilter, normaliseSort, PropDef, parseDateWord, rollupValue, sameProps, SortKey, Target,
  validateProps,
} from "./model.ts";
import { evalFormula, parseFormula, type Value } from "./formula.ts";
import { imageForLink, linkAndImageKeys } from "./linkimage.ts";
import { ALL_PICTURES_BYTES, type Fetched, fetchPicture, hopperFile, hopperPicture, keepFile, pictureAddress, pictureId, picturesIn, signedFile } from "./pictures.ts";

export const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
export const APP_URL = Deno.env.get("HORD_APP_URL") ?? "https://hord-keith.vercel.app";
// 120 until 21 Dec 2026; Keith raised it to 300 once a bad write could be put back (versions keep bodies and titles,
// and each MCP update logs the property values it replaced).
export const MCP_WRITES_PER_HOUR = 300;

export type Actor = { actor: "claude" | "keith" | "import"; via: "mcp" | "app" | "import" };
export interface Collection { id: string; slug: string; name: string; description: string; icon?: string; schema: PropDef[] }

// Today's date in London, as a UTC midnight, for date words such as +7d.
export function londonToday(): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  return new Date(`${s}T00:00:00Z`);
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Rows are counted from an index before the tables are joined, so the count never reads the rows themselves (2 Jan 2027).
export async function listCollections() {
  return await sql`
    select c.slug, c.name, c.description, c.icon, c.schema, a.slug as area, c.pinned, coalesce(n.records, 0) as records
    from hord.collections c left join hord.areas a on a.id = c.area_id
      left join (select collection_id, count(*)::int as records from hord.records where collection_id is not null group by collection_id) n on n.collection_id = c.id
    order by c.name`;
}

export async function getCollection(ref: string): Promise<Collection> {
  const all = await sql<Collection[]>`select id, slug, name, description, icon, schema from hord.collections`;
  const f = fold(String(ref ?? ""));
  const hit = all.find((c) => c.slug === f || fold(c.name) === f || c.id === ref);
  if (!hit) throw new HordError(`Unknown collection "${ref}". Collections: ${all.map((c) => c.slug).join(", ")}.`, "not_found");
  return hit;
}

export async function getViews(collectionId: string) {
  return await sql`select id, name, kind, config, position from hord.views where collection_id = ${collectionId} order by position`;
}

// A record as callers see it: properties under their display names, times as ISO strings, and an app link.
// A standalone page has no collection: it carries its area instead, and no properties.
export function recordOut(r: any, c: Collection | null, fields?: string[]) {
  const props: Record<string, unknown> = {};
  // A formula asked for needs the columns it reads, asked for or not: work them all out, then keep what was asked.
  const want = fields;
  if (fields && c?.schema.some((p) => p.type === "formula" && want!.includes(p.key))) fields = undefined;
  for (const p of c?.schema ?? []) {
    if (fields && !fields.includes(p.key) && p.type !== "title") continue;
    if (p.type === "title") continue;
    if (p.type === "created_time") props[p.name] = new Date(r.created_at).toISOString();
    else if (p.type === "last_edited_time") props[p.name] = new Date(r.updated_at).toISOString();
    else if (p.type === "unique_id") { if (r.num) props[p.name] = `${p.prefix ?? "ID"}-${r.num}`; }
    else if (p.type === "product") { const v = productOf(r.props, p.of ?? []); if (v !== null) props[p.name] = v; }
    // HORD-61: linked rows as { id, title } once withLinks has looked them up; a rollup as withLinks worked it out.
    else if (p.type === "relation") { const v = r._links?.[p.key] ?? r.props?.[p.key]; if (Array.isArray(v) && v.length) props[p.name] = v; }
    else if (p.type === "rollup") { const v = r._rollups?.[p.key]; if (v !== undefined && v !== null) props[p.name] = v; }
    else if (p.type === "formula") continue;
    else if (r.props?.[p.key] !== undefined && r.props?.[p.key] !== null) props[p.name] = r.props[p.key];
  }
  if (c) workFormulas(c.schema, props, r.title, want);
  if (want && !fields) for (const p of c?.schema ?? []) if (!want.includes(p.key)) delete props[p.name];
  return {
    id: r.id,
    collection: c?.slug ?? null,
    ...(c ? {} : { area: r.area_slug ?? null }),
    title: r.title,
    properties: props,
    ...(r.body !== undefined ? { body: r.body } : {}),
    link: `${APP_URL}/r/${r.id}`,
  };
}

// HORD-105: formula columns, worked out from the row's values as callers see them (a relation as its titles). A formula
// may read another; one that reads itself, round about, gives nothing.
const trees = new Map<string, ReturnType<typeof parseFormula> | null>();
function treeOf(src: string) {
  if (!trees.has(src)) { try { trees.set(src, parseFormula(src)); } catch { trees.set(src, null); } }
  return trees.get(src) ?? null;
}
function workFormulas(schema: PropDef[], props: Record<string, unknown>, title: string, fields?: string[]) {
  const fs = schema.filter((p) => p.type === "formula" && p.formula);
  if (!fs.length) return;
  const done = new Map<string, Value>(), busy = new Set<string>();
  const plain = (v: unknown): Value => Array.isArray(v) ? v.map((x: any) => (x && typeof x === "object" && "title" in x ? x.title : x)) as Value
    : (v === undefined ? null : v as Value);
  const get = (name: string): Value => {
    const want = fold(name);
    const p = schema.find((x) => fold(x.name) === want);
    if (!p) return null;
    if (p.type === "title") return title;
    if (p.type !== "formula") return plain(props[p.name]);
    if (done.has(p.key)) return done.get(p.key)!;
    if (busy.has(p.key)) return null;
    busy.add(p.key);
    const t = treeOf(p.formula ?? "");
    const v = t ? evalFormula(t, get) : null;
    busy.delete(p.key); done.set(p.key, v);
    return v;
  };
  for (const p of fs) {
    if (fields && !fields.includes(p.key)) continue;
    const v = get(p.name);
    if (v !== null && v !== "") props[p.name] = v;
  }
}

// ---------- Relations and rollups (HORD-61) ----------
// Rows keep a relation as a list of row ids. Reading rows looks the linked rows up once for the whole batch, so a cell
// shows their titles, and works out each rollup from them. A link to a row that has gone or moved to another table drops
// out here, so nothing needs tidying when a row moves.
export async function withLinks(rows: any[], c: Collection): Promise<any[]> {
  const rels = c.schema.filter((p) => p.type === "relation");
  if (!rels.length || !rows.length) return rows;
  const ids = [...new Set(rows.flatMap((r) => rels.flatMap((p) => (Array.isArray(r.props?.[p.key]) ? r.props[p.key] : []))))];
  const linked = ids.length ? await sql`select id, title, props, num, created_at, updated_at, collection_id from hord.records where id = any(${ids}::uuid[])` : [];
  const byId = new Map(linked.map((t: any) => [t.id, t]));
  const rolls = c.schema.filter((p) => p.type === "rollup");
  const schemas = new Map<string, PropDef[]>();
  if (rolls.length) for (const x of await sql`select id, schema from hord.collections where id = any(${[...new Set(rels.map((p) => p.to!))]}::uuid[])`) schemas.set(x.id, x.schema);
  return rows.map((r) => {
    const _links: Record<string, { id: string; title: string }[]> = {}, found: Record<string, any[]> = {};
    for (const p of rels) {
      const list = (Array.isArray(r.props?.[p.key]) ? r.props[p.key] : []).map((id: string) => byId.get(id)).filter((t: any) => t && t.collection_id === p.to);
      found[p.key] = list;
      _links[p.key] = list.map((t: any) => ({ id: t.id, title: t.title }));
    }
    const _rollups: Record<string, unknown> = {};
    for (const q of rolls) {
      const rel = rels.find((p) => p.key === q.via);
      const tp = rel && schemas.get(rel.to!)?.find((p) => p.key === q.prop);
      if (!rel || !tp) continue;
      const calc = q.calc ?? "show";
      _rollups[q.key] = rollupValue(calc, tp.type, found[rel.key].map((t: any) => sourceValue(t, tp, calc)));
    }
    return { ...r, _links, _rollups };
  });
}

// A linked row's value of the column a rollup reads.
function sourceValue(t: any, p: PropDef, calc: string): unknown {
  if (p.type === "title") return t.title;
  if (p.type === "created_time") return new Date(t.created_at).toISOString();
  if (p.type === "last_edited_time") return new Date(t.updated_at).toISOString();
  if (p.type === "unique_id") return t.num ? (calc === "show" ? `${p.prefix ?? "ID"}-${t.num}` : t.num) : null;
  if (p.type === "product") return productOf(t.props, p.of ?? []);
  return t.props?.[p.key] ?? null;
}

// Every linked row must be a row of the linked table, and a row never links to itself (self: its own id).
async function checkLinks(c: Collection, props: Record<string, unknown>, self?: string) {
  for (const p of c.schema) {
    const ids = props[p.key];
    if (p.type !== "relation" || !Array.isArray(ids) || !ids.length) continue;
    if (self && ids.includes(self)) throw new HordError(`A row can't link to itself in ${p.name}.`);
    const [{ n }] = await sql`select count(*)::int as n from hord.records where collection_id = ${p.to!} and id = any(${ids as string[]}::uuid[])`;
    if (n !== ids.length) throw new HordError(`${p.name} links only to rows of its table, and one of those isn't there.`);
  }
}

// A relation that shows both ways keeps the other side in step: a row newly linked lists this row in its matching
// column, and a row unlinked drops it.
async function syncBack(c: Collection, id: string, before: Record<string, unknown>, after: Record<string, unknown>) {
  for (const p of c.schema) {
    if (p.type !== "relation" || !p.back || !(p.key in after)) continue;
    const was = new Set((Array.isArray(before?.[p.key]) ? before[p.key] : []) as string[]);
    const now = new Set((Array.isArray(after[p.key]) ? after[p.key] : []) as string[]);
    const added = [...now].filter((x) => !was.has(x)), removed = [...was].filter((x) => !now.has(x));
    if (added.length) await sql`update hord.records set props = jsonb_set(props, ${[p.back]}, coalesce(props->${p.back}, '[]'::jsonb) || to_jsonb(${id}::text))
      where id = any(${added}::uuid[]) and collection_id = ${p.to!} and not coalesce(props->${p.back}, '[]'::jsonb) ? ${id}`;
    if (removed.length) await sql`update hord.records set props = case
        when (select count(*) from jsonb_array_elements_text(props->${p.back}) e where e <> ${id}) = 0 then props - ${p.back}
        else jsonb_set(props, ${[p.back]}, (select jsonb_agg(e) from jsonb_array_elements_text(props->${p.back}) e where e <> ${id})) end
      where id = any(${removed}::uuid[]) and collection_id = ${p.to!} and jsonb_typeof(props->${p.back}) = 'array'`;
  }
}

// The product of number properties; empty when any of them is.
export function productOf(props: Record<string, unknown> | null, keys: string[]): number | null {
  if (!keys.length) return null;
  let v = 1;
  for (const k of keys) { const n = props?.[k]; if (typeof n !== "number") return null; v *= n; }
  return Math.round(v * 1000) / 1000;
}

function expr(t: Target, type: string) {
  if (t.kind === "column") return sql`r.${sql(t.column)}`;
  if (t.kind === "product") return t.keys.map((k) => sql`(r.props->>${k})::numeric`).reduce((a, b) => sql`${a} * ${b}`);
  if (type === "number") return sql`(r.props->>${t.key})::numeric`;
  if (type === "date") return sql`(r.props->>${t.key})::date`;
  return sql`(r.props->>${t.key})`;
}

const likeText = (v: unknown) => String(v).replace(/[%_\\]/g, "\\$&");

function clauseSql(c: Clause): any {
  if (c.op === "any") return (c.any ?? []).map(clauseSql).reduce((a: any, b: any) => sql`${a} or ${b}`, sql`false`);
  const isTime = c.type === "created_time" || c.type === "last_edited_time";
  const e = isTime ? sql`(${expr(c.target, c.type)} at time zone 'Europe/London')::date` : expr(c.target, c.type);
  const v = c.values[0];
  const num = NUMERIC.includes(c.type);
  const val = num ? sql`${v}::numeric` : (c.type === "date" || isTime) ? sql`${v}::date` : sql`${v}::text`;
  const arr = num ? sql`${sql.array(c.values as number[])}::numeric[]` : sql`${sql.array(c.values.map(String))}::text[]`;
  if (c.type === "multi_select" && c.target.kind === "prop") {
    const j = sql`(r.props->${c.target.key})`, tags = sql`${sql.array(c.values.map(String))}::text[]`;
    if (c.op === "has_any") return sql`coalesce(${j} ?| ${tags}, false)`;
    if (c.op === "has_all") return sql`coalesce(${j} ?& ${tags}, false)`;
    if (c.op === "has_none") return sql`not coalesce(${j} ?| ${tags}, false)`;
  }
  // Words match whatever their capitals, as "contains" does (HORD-150); web addresses keep theirs.
  if (c.type === "title" || c.type === "text") {
    if (c.op === "is") return sql`lower(${e}) = lower(${val})`;
    if (c.op === "is_not") return sql`lower(${e}) is distinct from lower(${val})`;
  }
  switch (c.op) {
    case "is": return sql`${e} = ${val}`;
    case "is_not": return sql`${e} is distinct from ${val}`;
    case "in": return sql`${e} = any(${arr})`;
    case "not_in": return sql`coalesce(${e} <> all(${arr}), true)`;
    case "is_empty": return sql`coalesce(${e}::text, '') = ''`;
    case "is_not_empty": return sql`coalesce(${e}::text, '') <> ''`;
    case "before": return sql`${e} < ${val}`;
    case "after": return sql`${e} > ${val}`;
    case "on_or_before": return sql`${e} <= ${val}`;
    case "on_or_after": return sql`${e} >= ${val}`;
    case "between": return sql`${e} between ${val} and ${num ? sql`${c.values[1]}::numeric` : sql`${c.values[1]}::date`}`;
    case "contains": return sql`${e} ilike ${"%" + likeText(v) + "%"}`;
    case "not_contains": return sql`coalesce(${e} not ilike ${"%" + likeText(v) + "%"}, true)`;
    case "starts_with": return sql`${e} ilike ${likeText(v) + "%"}`;
    case "ends_with": return sql`${e} ilike ${"%" + likeText(v)}`;
  }
  throw new HordError(`Can't filter with ${c.op} here.`);
}

function orderSql(sorts: SortKey[]) {
  const parts = sorts.map((s) => s.dir === "desc"
    ? sql`${expr(s.target, s.type)} desc nulls last`
    : sql`${expr(s.target, s.type)} asc nulls last`);
  parts.push(sql`r.updated_at asc`, sql`r.id asc`);
  return parts.reduce((acc, p, i) => (i === 0 ? p : sql`${acc}, ${p}`));
}

// A rollup is worked out from linked rows when rows are read, so Postgres can't order by it. A sort that takes in a
// rollup reads every matching row, ranks the other sort columns in SQL, works the rollups out and sorts here.
const ROLLUP_SORT_CAP = 5000;

async function queryByRollup(c: Collection, where: any, sorts: SortKey[], limit: number, offset: number) {
  const ranks = sorts.map((s, i) => s.type === "rollup"
    ? sql`null::int as ${sql("k" + i)}`
    : s.dir === "desc"
      ? sql`dense_rank() over (order by ${expr(s.target, s.type)} desc nulls last)::int as ${sql("k" + i)}`
      : sql`dense_rank() over (order by ${expr(s.target, s.type)} asc nulls last)::int as ${sql("k" + i)}`);
  const cols = ranks.reduce((acc, k) => sql`${acc}, ${k}`, sql`r.id, r.title, r.props, r.num, r.created_at, r.updated_at`);
  const rows = await sql`select ${cols} from hord.records r where ${where} order by r.updated_at asc, r.id asc limit ${ROLLUP_SORT_CAP}`;
  const all = await withLinks([...rows], c);
  const keyed = all.map((r: any, at: number) => ({ r, at, ks: sorts.map((s, i) => s.type === "rollup" ? r._rollups?.[(s.target as any).key] : r["k" + i]) }));
  keyed.sort((a, b) => {
    for (let i = 0; i < sorts.length; i++) {
      const d = sorts[i].type === "rollup" ? compareRollup(a.ks[i], b.ks[i], sorts[i].dir) : a.ks[i] - b.ks[i];
      if (d) return d;
    }
    return a.at - b.at;
  });
  return { total: keyed.length, rows: keyed.slice(offset, offset + limit).map((k) => k.r) };
}

// HORD-149: cards that lead with the first picture in a row's text. Bodies are read only when a view asks, and stay here.
async function pictured<T extends { id: string }>(rows: T[], asked?: boolean): Promise<(T & { picture?: string })[]> {
  if (asked !== true || !rows.length) return rows;
  const texts = await sql`select id, body from hord.records where id = any(${rows.map((r) => r.id)}::uuid[]) and (body like '%![%' or body ilike '%<img%')`;
  const first = new Map(texts.map((t: any) => [t.id, picturesIn(String(t.body ?? ""))[0]]));
  return rows.map((r) => (first.get(r.id) ? { ...r, picture: first.get(r.id) } : r));
}

export async function queryRecords(c: Collection, args: { filter?: any; sort?: any; limit?: number; offset?: number; fields?: string[]; text_picture?: boolean }, most = 100) {
  const clauses = normaliseFilter(c.schema, args.filter, londonToday());
  const sorts = normaliseSort(c.schema, args.sort);
  const limit = Math.min(Math.max(Number(args.limit ?? 50) | 0, 1), most);
  const offset = Math.max(Number(args.offset ?? 0) | 0, 0);
  const where = clauses.map(clauseSql).reduce((acc, w) => sql`${acc} and (${w})`, sql`r.collection_id = ${c.id}`);
  const fieldKeys = args.fields?.map((f) => c.schema.find((p) => fold(p.key) === fold(f) || fold(p.name) === fold(f))?.key ?? f);
  if (sorts.some((s) => s.type === "rollup")) {
    const { total, rows } = await queryByRollup(c, where, sorts, limit, offset);
    return {
      total,
      rows: await pictured(rows.map((r: any) => recordOut(r, c, fieldKeys)), args.text_picture),
      ...(offset + rows.length < total ? { next_offset: offset + rows.length } : {}),
    };
  }
  const rows = await sql`
    select r.id, r.title, r.props, r.num, r.created_at, r.updated_at, count(*) over () as total
    from hord.records r where ${where} order by ${orderSql(sorts)} limit ${limit} offset ${offset}`;
  const total = rows.length ? Number(rows[0].total) : 0;
  return {
    total,
    rows: await pictured((await withLinks(rows, c)).map((r) => recordOut(r, c, fieldKeys)), args.text_picture),
    ...(offset + rows.length < total ? { next_offset: offset + rows.length } : {}),
  };
}

// Split words, keeping "quoted phrases" whole.
export function terms(q: string): string[] {
  const out: string[] = [];
  for (const m of String(q ?? "").matchAll(/"([^"]+)"|(\S+)/g)) out.push((m[1] ?? m[2]).toLowerCase());
  return out.filter((t) => t.length > 0).slice(0, 12);
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Scope (21 Dec 2026): area keeps pages in that area and rows of its tables; within keeps a page and every page inside
// it; edited_after keeps what changed on or after a date (YYYY-MM-DD or -7d).
export interface SearchScope { area?: string; within?: string; edited_after?: string }
export async function searchRecords(q: string, collectionRef?: string, limit = 20, scope: SearchScope = {}) {
  const ts = terms(q);
  if (!ts.length) throw new HordError("Give some words to search for.");
  const c = collectionRef ? await getCollection(collectionRef) : null;
  const all = await sql<Collection[]>`select id, slug, name, description, icon, schema from hord.collections`;
  const byId = new Map(all.map((x) => [x.id, x]));
  let base = c ? sql`r.collection_id = ${c.id}` : sql`true`;
  if (scope.area) {
    const a = await getArea(scope.area);
    base = sql`${base} and (r.area_id = ${a.id} or r.collection_id in (select id from hord.collections where area_id = ${a.id}))`;
  }
  if (scope.within) {
    const { record: top } = await fetchRecord(scope.within);
    base = sql`${base} and r.id in (with recursive down as (select id from hord.records where id = ${top.id}
      union all select k.id from hord.records k join down on k.parent_id = down.id) select id from down)`;
  }
  if (scope.edited_after) base = sql`${base} and r.updated_at >= ${parseDateWord(scope.edited_after, londonToday())}::date`;
  const where = ts.reduce(
    (acc, t) => sql`${acc} and r.search_text ~ ${"\\m" + reEscape(t)}`,
    base,
  );
  const rows = await sql`select r.id, r.collection_id, r.title, r.props, r.num, r.body as text, r.created_at, r.updated_at, a.slug as area_slug
    from hord.records r left join hord.areas a on a.id = r.area_id
    where ${where} order by r.updated_at desc limit 300`;
  const score = (r: any) => {
    const title = r.title.toLowerCase(), props = JSON.stringify(r.props).toLowerCase();
    return ts.reduce((s, t) => s + (title.includes(t) ? 3 : 0) + (props.includes(t) ? 2 : 0) + 1, 0);
  };
  const ranked = rows.map((r) => ({ r, s: score(r) })).sort((a, b) => b.s - a.s).slice(0, Math.min(Math.max(limit, 1), 100));
  return { total: rows.length, rows: ranked.map(({ r }) => {
    const out: any = recordOut(r, r.collection_id ? byId.get(r.collection_id)! : null);
    const snip = hitSnippet(String(r.text ?? ""), r.props, ts, r.title);
    return snip ? { ...out, snippet: snip } : out;
  }) };
}


export async function fetchRecord(ref: string) {
  const short = String(ref ?? "").trim().match(/^([a-z]+)-(\d+)$/i);
  if (short) {
    const [hit] = await sql`select r.id from hord.records r join hord.collections c on c.id = r.collection_id
      where r.num = ${Number(short[2])} and exists (select 1 from jsonb_array_elements(c.schema) p
        where p->>'type' = 'unique_id' and upper(p->>'prefix') = upper(${short[1]}))`;
    if (!hit) throw new HordError(`Record ${ref} not found.`, "not_found");
    ref = hit.id;
  }
  const id = String(ref ?? "").match(UUID)?.[0];
  if (!id) throw new HordError(`"${ref}" isn't a record id or link.`);
  const [r] = await sql`select r.*, a.slug as area_slug from hord.records r left join hord.areas a on a.id = r.area_id where r.id = ${id}`;
  if (!r) throw new HordError(`Record ${id} not found.`, "not_found");
  if (!r.collection_id) return { record: r, collection: null };
  const [c] = await sql<Collection[]>`select id, slug, name, description, icon, schema from hord.collections where id = ${r.collection_id}`;
  return { record: r, collection: c as Collection | null };
}

export async function checkWriteCap(who: Actor, n: number) {
  if (who.via !== "mcp") return;
  const [{ count }] = await sql`select count(*)::int as count from hord.events
    where via = 'mcp' and at > now() - interval '1 hour'`; // every write the connector logs counts (HORD-143)
  if (count + n > MCP_WRITES_PER_HOUR) {
    throw new HordError(`Write limit reached: ${MCP_WRITES_PER_HOUR} writes an hour through MCP. Try again later.`, "rate_limited");
  }
}

export async function logEvent(who: Actor, action: string, recordId: string | null, collectionId: string | null, detail?: unknown) {
  try {
    await sql`insert into hord.events (actor, via, action, record_id, collection_id, detail)
      values (${who.actor}, ${who.via}, ${action}, ${recordId}, ${collectionId}, ${detail ? sql.json(detail as any) : null})`;
  } catch (_) { /* never fail a call over a log line */ }
}

// HORD-122: how Hord is used, names and ids only. Each line is cleaned here whatever the caller sent: an event name,
// ids that are ids, and a detail of at most 8 short names or numbers. Logging never fails a call.
const NAME = /^[a-z_]{1,40}$/, ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT = /^[A-Za-z0-9 ._:\[\]=#-]{0,60}$/;
export interface UsageLine { event: string; at?: string; collection_id?: string; record_id?: string; detail?: Record<string, unknown> }
export function cleanUsage(l: UsageLine) {
  if (!l || typeof l.event !== "string" || !NAME.test(l.event)) return null;
  const detail: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(l.detail ?? {}).slice(0, 8)) {
    if (!NAME.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) detail[k] = Math.round(v * 100) / 100;
    else if (typeof v === "boolean") detail[k] = v;
    else if (typeof v === "string" && SHORT.test(v)) detail[k] = v;
    else if (Array.isArray(v)) { const names = v.filter((x) => typeof x === "string" && NAME.test(x)).slice(0, 10); if (names.length) detail[k] = names.join(","); }
  }
  const t = Date.parse(l.at ?? ""), now = Date.now();
  return {
    at: Number.isFinite(t) && t <= now + 60_000 && t > now - 7 * 86400_000 ? new Date(t).toISOString() : new Date(now).toISOString(),
    event: l.event,
    collection_id: typeof l.collection_id === "string" && ID.test(l.collection_id) ? l.collection_id : null,
    record_id: typeof l.record_id === "string" && ID.test(l.record_id) ? l.record_id : null,
    detail: Object.keys(detail).length ? detail : null,
  };
}
export async function logUsage(via: "app" | "mcp", device: unknown, session: unknown, lines: UsageLine[]) {
  try {
    const dev = device === "phone" || device === "computer" ? device : null;
    const ses = typeof session === "string" ? session.replace(/[^A-Za-z0-9._ -]/g, "").slice(0, 40) || null : null;
    const rows = (Array.isArray(lines) ? lines : []).slice(0, 100).map(cleanUsage).filter(Boolean)
      .map((r) => ({ ...r!, via, device: dev, session: ses }));
    if (!rows.length) return { kept: 0 };
    await sql`insert into hord.usage ${sql(rows as any, "at", "via", "device", "session", "event", "collection_id", "record_id", "detail")}`;
    return { kept: rows.length };
  } catch (_) { return { kept: 0 }; }
}

function cleanTitle(t: unknown) {
  const s = String(t ?? "").trim();
  if (!s) throw new HordError("Every record needs a title.");
  if (s.length > 500) throw new HordError("Titles are 500 characters at most.");
  return s;
}

// What to do once a row's text is saved (summaries.ts listens), so the store needn't know about it. It runs after the
// answer has gone and never fails the save.
type TextSaved = (c: Collection, id: string, body: string, made: boolean) => void;
let textSaved: TextSaved = () => {};
export function onText(fn: TextSaved) { textSaved = fn; }

export async function createRecords(c: Collection, items: any[], who: Actor) {
  if (!Array.isArray(items) || !items.length) throw new HordError("records must be a list of at least one record.");
  if (items.length > 20) throw new HordError("Create at most 20 records a call.");
  const clean = items.map((it) => ({
    title: cleanTitle(it?.title),
    props: validateProps(c.schema, it?.properties ?? {}, { partial: false }),
    body: String(it?.body ?? ""),
  }));
  // HORD-148: a row that says nothing of its status takes the one chosen for new rows; an explicit null leaves it empty.
  for (const p of c.schema) if (p.type === "status" && p.start) for (const x of clean) if (!(p.key in x.props)) x.props[p.key] = p.start;
  for (const x of clean) for (const k of Object.keys(x.props)) if (x.props[k] === null) delete x.props[k];
  for (const x of clean) await checkLinks(c, x.props);
  await checkWriteCap(who, clean.length);
  const out = [];
  for (const x of clean) {
    const [r] = await sql`insert into hord.records (collection_id, title, props, body)
      values (${c.id}, ${x.title}, ${sql.json(x.props as any)}, ${x.body}) returning *`;
    await logEvent(who, "create", r.id, c.id);
    await syncBack(c, r.id, {}, x.props);
    fillImageLater(c, r.id, x.props, who);
    textSaved(c, r.id, r.body ?? "", true);
    copyPicturesLater(x.body, x.props, c.schema);
    out.push(recordOut((await withLinks([r], c))[0], c));
  }
  return out;
}

export async function updateRecord(ref: string, patch: any, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  if (!c && patch?.properties && Object.keys(patch.properties).length) {
    throw new HordError("A standalone page has no properties; change its title or body.");
  }
  const props = c && patch?.properties !== undefined ? validateProps(c.schema, patch.properties, { partial: true }) : {};
  const title = patch?.title !== undefined ? cleanTitle(patch.title) : record.title;
  const mode = patch?.body_mode ?? "replace";
  if (mode !== "replace" && mode !== "append") throw new HordError("body_mode is replace or append.");
  const editing = patch?.edits !== undefined || patch?.insert !== undefined;
  if (editing && patch?.body !== undefined) throw new HordError("Send body, or edits and insert, not both.");
  let body = record.body as string;
  if (patch?.body !== undefined) body = mode === "append" && body ? `${body}\n\n${String(patch.body)}` : String(patch.body);
  if (editing) body = applyBodyEdits(body ?? "", patch.edits, patch.insert);
  if (c) await checkLinks(c, props, record.id);
  await checkWriteCap(who, 1);
  const [r] = await sql`update hord.records
    set title = ${title}, props = jsonb_strip_nulls(props || ${sql.json(props as any)}), body = ${body}, updated_at = now()
    where id = ${record.id} returning *, ${record.area_slug ?? null}::text as area_slug`;
  // The values a change replaced are kept in the event, so a wrong property write can be put back (the body and title
  // are kept as versions already).
  const before: Record<string, unknown> = {};
  for (const k of Object.keys(props)) if (!sameProps({ v: record.props?.[k] ?? null }, { v: props[k] })) before[k] = record.props?.[k] ?? null;
  await logEvent(who, "update", r.id, c?.id ?? null, {
    fields: [...Object.keys(props), ...(patch?.title !== undefined ? ["title"] : []), ...(patch?.body !== undefined || editing ? ["body"] : [])],
    ...(Object.keys(before).length ? { before } : {}),
  });
  // Pictures are looked at again only when the text or an image column changed.
  const newText = body !== record.body;
  if (newText || c?.schema.some((p) => p.type === "image" && props[p.key])) copyPicturesLater(newText ? body : "", props, c?.schema);
  if (!c) return recordOut(r, c);
  await syncBack(c, r.id, record.props ?? {}, props);
  const lk = linkAndImageKeys(c.schema)?.link; // only a new or changed link sends for a picture, not every edit
  if (lk && props[lk] !== undefined && props[lk] !== record.props?.[lk]) fillImageLater(c, r.id, r.props ?? {}, who);
  if (r.body !== record.body) textSaved(c, r.id, r.body ?? "", false);
  return recordOut((await withLinks([r], c))[0], c);
}

// A row given a link and no picture gets the shop page's picture (16 Dec 2026), after the answer has gone, so
// adding a row stays quick and a bookmarklet or clipper only needs to send the link. The row keeps the image's
// address, and Hord a copy of the file (HORD-134). A picture someone set is never replaced. Logged as image_fill, outside the MCP write cap and Recent.
async function fillOne(c: Collection, id: string, who: Actor, overwrite = false) {
  const keys = linkAndImageKeys(c.schema);
  if (!keys) return null;
  const [row] = await sql`select title, props from hord.records where id = ${id} and collection_id = ${c.id}`;
  const link = row?.props?.[keys.link];
  if (!row || !link || (row.props?.[keys.image] && !overwrite)) return null;
  const found = await imageForLink(String(link));
  if (found.image) {
    const done = await sql`update hord.records set props = props || ${sql.json({ [keys.image]: found.image })}
      where id = ${id} and (props->>${keys.image} is null or ${overwrite}) and props->>${keys.link} = ${String(link)} returning id`;
    if (done.length) await logEvent(who, "image_fill", id, c.id, { link, image: found.image });
    if (done.length) await copyPictures([found.image]).catch(() => null); // the picture is filled whether or not a copy is kept
  }
  return { id, title: row.title as string, link: String(link), ...found };
}

function fillImageLater(c: Collection, id: string, props: Record<string, unknown>, who: Actor) {
  const keys = linkAndImageKeys(c.schema);
  if (!keys || !props[keys.link] || props[keys.image]) return;
  later(fillOne(c, id, who));
}

// Work that carries on after the answer has gone.
function later(job: Promise<unknown>) {
  const quiet = job.catch((e) => { console.error(String(e).slice(0, 300)); return null; });
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(quiet);
}

// ---------- Copies of pictures (HORD-134) ----------
// hord.pictures has a line per address: a copy kept, or why not. An address that failed is tried again after a week, when
// a record holding it is next written, or by copy_pictures with retry.
async function copyPictures(addresses: string[], retry = false) {
  const wanted = await Promise.all([...new Set(addresses)].map(async (src) => ({ src, id: await pictureId(src) })));
  if (!wanted.length) return [];
  const settled = new Set((await sql`select id from hord.pictures where id = any(${wanted.map((w) => w.id)}::text[])
    and (bytes is not null or (${!retry} and tried_at > now() - interval '7 days'))`).map((r: any) => r.id));
  const todo = wanted.filter((w) => !settled.has(w.id));
  const out: { src: string; bytes: number | null; reason: string | null }[] = [];
  for (let i = 0; i < todo.length; i += 4) {
    const [{ used }] = await sql`select coalesce(sum(bytes), 0)::bigint as used from hord.pictures`;
    if (Number(used) >= ALL_PICTURES_BYTES) { // not written down, so they're tried again once there's room
      out.push(...todo.slice(i).map((w) => ({ src: w.src, bytes: null, reason: "Hord's 100 MB for pictures is full" })));
      break;
    }
    out.push(...await Promise.all(todo.slice(i, i + 4).map(async ({ src, id }) => {
      const kept = hopperPicture(src);
      const f = kept ? await fromHopper(kept) : await fetchPicture(src);
      if ("bytes" in f) await keepFile(id, f);
      const line = "bytes" in f ? { bytes: f.bytes.byteLength, type: f.type, reason: null } : { bytes: null, type: null, reason: f.reason };
      await sql`insert into hord.pictures (id, src, type, bytes, reason) values (${id}, ${src}, ${line.type}, ${line.bytes}, ${line.reason})
        on conflict (id) do update set type = excluded.type, bytes = excluded.bytes, reason = excluded.reason, tried_at = now()
        where hord.pictures.bytes is null`;
      return { src, bytes: line.bytes, reason: line.reason };
    })));
  }
  return out;
}

// A picture written as hopper:<id>. notes_for_ai leaves out locked and deleted notes, as for covers.
async function fromHopper(image: string): Promise<Fetched> {
  const [a] = await sql`select a.storage_path from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id where a.id = ${image}`;
  return a ? await hopperFile(a.storage_path) : { reason: "it isn't in Hopper" };
}

function copyPicturesLater(body: string, props?: Record<string, unknown> | null, schema?: PropDef[] | null) {
  const found = picturesIn(body, props, schema);
  if (found.length) later(copyPictures(found));
}

// Every picture in Hord without a copy yet, some at a time: the one-off run over what was saved before, and imports.
export async function copyAllPictures(args: { limit?: number; retry?: boolean }) {
  const limit = Math.min(Math.max(Number(args.limit ?? 30) || 30, 1), 60);
  const rows = await sql`select r.props, r.body, c.schema from hord.records r left join hord.collections c on c.id = r.collection_id
    where r.body ~* '!\\[|<img' or c.schema @> '[{"type": "image"}]'`;
  const all = [...new Set(rows.flatMap((r: any) => picturesIn(r.body ?? "", r.props, r.schema)))];
  const known = new Set((await sql`select src from hord.pictures where bytes is not null or ${!args.retry}`).map((r: any) => r.src));
  const todo = all.filter((src) => !known.has(src));
  const done = await copyPictures(todo.slice(0, limit), !!args.retry);
  const [{ kept, bytes }] = await sql`select count(bytes)::int as kept, coalesce(sum(bytes), 0)::bigint as bytes from hord.pictures`;
  return { copied: done.filter((d) => d.bytes).length, missed: done.filter((d) => !d.bytes), left: Math.max(todo.length - limit, 0),
    pictures: all.length, kept, bytes: Number(bytes) };
}

// The app asks for this when a picture's own address fails, and for every picture from Hopper, which has no address of
// its own. One of those not copied yet (the page opened straight after the save) is copied first.
export async function pictureCopy(src: unknown): Promise<{ url: string | null }> {
  const address = pictureAddress(src);
  if (!address) return { url: null };
  const id = await pictureId(address);
  if (hopperPicture(address)) await copyPictures([address]);
  const [row] = await sql`select id from hord.pictures where id = ${id} and bytes is not null`;
  return { url: row ? await signedFile(id) : null };
}

// The one-off fill for a whole table, and the app's "fill pictures" later: every row with a link and no picture,
// a few at a time. Returns what it filled and, for each miss, why.
export async function fillImages(c: Collection, args: { ids?: string[]; limit?: number; overwrite?: boolean }, who: Actor) {
  const keys = linkAndImageKeys(c.schema);
  if (!keys) throw new HordError(`${c.name} needs a link column and an image column to fill pictures from links.`);
  const limit = Math.min(Math.max(Number(args.limit ?? 25), 1), 60);
  const ids: string[] = Array.isArray(args.ids) && args.ids.length
    ? args.ids.map(String)
    : (await sql`select id from hord.records where collection_id = ${c.id} and props->>${keys.link} is not null
        and (props->>${keys.image} is null or ${!!args.overwrite})
        and not exists (select 1 from hord.events e where e.record_id = hord.records.id and e.action = 'image_miss'
          and e.detail->>'link' = hord.records.props->>${keys.link})
        order by title limit ${limit}`).map((r: any) => r.id);
  const results: any[] = [];
  for (let i = 0; i < ids.length; i += 6) {
    results.push(...(await Promise.all(ids.slice(i, i + 6).map((id) => fillOne(c, id, who, !!args.overwrite).catch((e) => ({ id, image: null, reason: String(e).slice(0, 120) }))))));
  }
  const done = results.filter(Boolean);
  for (const m of done.filter((x) => !x.image)) await logEvent(who, "image_miss", m.id, c.id, { link: m.link, reason: m.reason });
  const [{ left }] = await sql`select count(*)::int as left from hord.records r where collection_id = ${c.id}
    and props->>${keys.link} is not null and props->>${keys.image} is null
    and not exists (select 1 from hord.events e where e.record_id = r.id and e.action = 'image_miss' and e.detail->>'link' = r.props->>${keys.link})`;
  return {
    filled: done.filter((x) => x.image).map((x) => ({ id: x.id, title: x.title, image: x.image })),
    missed: done.filter((x) => !x.image).map((x) => ({ id: x.id, title: x.title, link: x.link, reason: x.reason })),
    left,
  };
}

export async function deleteRecord(ref: string, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  const [{ n }] = await sql`select count(*)::int as n from hord.records where parent_id = ${record.id}`;
  if (n) throw new HordError("This page has pages inside it. Move or remove those first.");
  await sql`delete from hord.records where id = ${record.id}`;
  await logEvent(who, "delete", null, c?.id ?? null, { id: record.id, title: record.title });
  return { deleted: record.id };
}

// The one-off Notion import: matched on source_ref, so a second run updates rather than duplicates.
// Only the import may set created_at and updated_at, from the source's Parked on and Last touched.
export async function importRecords(c: Collection, items: any[]) {
  if (!Array.isArray(items)) throw new HordError("records must be a list.");
  let inserted = 0, updated = 0, unchanged = 0;
  const problems: string[] = [];
  for (const it of items) {
    try {
      const ref = String(it?.source_ref ?? "");
      if (!ref) throw new HordError("source_ref is required for an import.");
      const props = validateProps(c.schema, it.properties ?? {}, { partial: false });
      for (const k of Object.keys(props)) if (props[k] === null) delete props[k];
      const created = new Date(it.created_at), edited = new Date(it.updated_at);
      if (isNaN(created.getTime()) || isNaN(edited.getTime())) throw new HordError("created_at and updated_at must be dates.");
      const title = cleanTitle(it.title), body = String(it.body ?? "");
      const [old] = await sql`select title, props, body, updated_at from hord.records where collection_id = ${c.id} and source_ref = ${ref}`;
      if (old && old.title === title && old.body === body && sameProps(old.props, props)
        && new Date(old.updated_at).getTime() === edited.getTime()) { unchanged++; continue; }
      await sql`insert into hord.records (collection_id, title, props, body, created_at, updated_at, source_ref)
        values (${c.id}, ${title}, ${sql.json(props as any)}, ${body}, ${created}, ${edited}, ${ref})
        on conflict (collection_id, source_ref) do update
        set title = excluded.title, props = excluded.props, body = excluded.body,
            created_at = excluded.created_at, updated_at = excluded.updated_at`;
      if (old) updated++; else inserted++;
    } catch (e) {
      problems.push(`${it?.source_ref ?? "?"}: ${(e as Error).message}`);
    }
  }
  await logEvent({ actor: "import", via: "import" }, "import", null, c.id, { inserted, updated, unchanged, problems: problems.length });
  const counts = await sql`select coalesce(props->>'status', '(none)') as status, count(*)::int as n
    from hord.records where collection_id = ${c.id} group by 1 order by 1`;
  return { inserted, updated, unchanged, problems, counts_by_status: Object.fromEntries(counts.map((x) => [x.status, x.n])) };
}

// ---------- Areas and standalone pages ----------
// Areas are Keith's domains. A collection may sit in one; a standalone page is a record with no collection that
// sits in an area, optionally inside another page (docs/adr/002).

export interface Area { id: string; slug: string; name: string; icon: string; position: number }

export async function getArea(ref: string): Promise<Area> {
  const all = await sql<Area[]>`select id, slug, name, icon, position from hord.areas order by position`;
  const f = fold(String(ref ?? ""));
  const hit = all.find((a) => a.slug === f || fold(a.name) === f || a.id === ref);
  if (!hit) throw new HordError(`Unknown area "${ref}". Areas: ${all.map((a) => a.slug).join(", ")}.`, "not_found");
  return hit;
}

// Everything the drawer and sidebar need in one read: areas with their tables and top-level pages,
// the tables outside any area, and what Keith has pinned.
export async function outline() {
  const [areas, cols, pages, pinnedRecs, views] = await Promise.all([ // side by side: every screen waits for this read
    sql<Area[]>`select id, slug, name, icon, position from hord.areas order by position, name`,
    listCollections(),
    sql`select p.id, p.title, p.icon, a.slug as area, p.updated_at,
        (select count(*)::int from hord.records k where k.parent_id = p.id) as children
      from hord.records p join hord.areas a on a.id = p.area_id
      where p.collection_id is null and p.parent_id is null order by lower(p.title)`,
    sql`select r.id, r.title, r.icon, r.collection_id, c.slug as collection, c.icon as col_icon, c.name as col_name,
        a.slug as area, a.icon as area_icon, a.name as area_name
      from hord.records r left join hord.collections c on c.id = r.collection_id left join hord.areas a on a.id = r.area_id
      where r.pinned order by lower(r.title)`,
    sql`select c.slug, v.id, v.name, v.kind from hord.views v join hord.collections c on c.id = v.collection_id order by v.position`,
  ]);
  const strip = (c: any) => ({ slug: c.slug, name: c.name, description: c.description, icon: c.icon, records: c.records, area: c.area, pinned: c.pinned,
    views: views.filter((v: any) => v.slug === c.slug).map((v: any) => ({ id: v.id, name: v.name, kind: v.kind })) });
  return {
    areas: areas.map((a) => ({
      slug: a.slug, name: a.name, icon: a.icon,
      collections: cols.filter((c: any) => c.area === a.slug).map(strip),
      pages: pages.filter((p: any) => p.area === a.slug).map((p: any) => ({ id: p.id, title: p.title, icon: p.icon, children: p.children, updated_at: p.updated_at })),
    })),
    loose: cols.filter((c: any) => !c.area).map(strip),
    pinned: [
      ...cols.filter((c: any) => c.pinned).map((c: any) => ({ kind: "collection", id: c.slug, title: c.name, icon: c.icon })),
      ...pinnedRecs.map((r: any) => r.collection_id
        ? { kind: "record", id: r.id, title: r.title, icon: r.col_icon, where: r.col_name }
        : { kind: "page", id: r.id, title: r.title, icon: r.icon ?? null, where: r.area_name }), // no icon: the app draws the page mark (HORD-39)
    ],
  };
}

// A page as callers see it: its area, the pages above it (nearest last) and the pages inside it.
export async function pageOut(r: any) {
  const [trail, children, [a], linked] = await Promise.all([
    sql`with recursive up as (
        select id, title, icon, parent_id, 0 as depth from hord.records where id = ${r.parent_id ?? null}
        union all select p.id, p.title, p.icon, p.parent_id, up.depth + 1 from hord.records p join up on p.id = up.parent_id where up.depth < 20
      ) select id, title, icon from up order by depth desc`,
    sql`select k.id, k.title, k.icon, k.updated_at, (select count(*)::int from hord.records g where g.parent_id = k.id) as children
      from hord.records k where k.parent_id = ${r.id} order by lower(k.title)`,
    sql`select slug, name, icon from hord.areas where id = ${r.area_id}`,
    linkedFrom(r.id),
  ]);
  return {
    ...recordOut({ ...r, area_slug: a?.slug }, null),
    icon: r.icon ?? null,
    cover: r.cover ?? null, // HORD-131: a picture from Hopper, or null for the area's foil
    area_name: a?.name ?? null, area_icon: a?.icon ?? null,
    parents: trail.map((t: any) => ({ id: t.id, title: t.title, icon: t.icon ?? null })),
    children: children.map((k: any) => ({ id: k.id, title: k.title, icon: k.icon ?? null, children: k.children, updated_at: k.updated_at })),
    pinned: !!r.pinned,
    linked_from: linked,
    created_at: new Date(r.created_at).toISOString(),
    updated_at: new Date(r.updated_at).toISOString(),
  };
}

// HORD-12: pages and rows whose text links here (/r/<id>), newest first. Worked out on read, so
// nothing is stored and a removed link drops out at once.
// Pages and rows whose text links here: an @-mention (HORD-85) or any /r/ link, in the body or a long text property.
// search_text already holds the title, every property and the body in lower case. Reading it takes about a tenth of the
// time of turning each row's properties into text, which had grown to most of a page's wait (2 Jan 2027).
export async function linkedFrom(id: string) {
  const rows = await sql`select r.id, r.title, r.icon, r.collection_id, c.name as collection_name, a.name as area_name
    from hord.records r left join hord.collections c on c.id = r.collection_id left join hord.areas a on a.id = r.area_id
    where r.id <> ${id} and r.search_text like ${"%/r/" + id.toLowerCase() + "%"}
    order by r.updated_at desc limit 20`;
  return rows.map((x: any) => ({
    id: x.id, title: x.title, icon: x.icon ?? null,
    kind: x.collection_id ? "row" : "page",
    where: x.collection_id ? x.collection_name : (x.area_name ?? null),
  }));
}

// HORD-115 (Keith, 18 Dec): pages and rows whose text names this one without linking to it, by its exact title as
// whole words (case aside). Worked out on read; nothing in the text changes. Short or stock titles are left out,
// since they'd match everywhere. It reads every body (about half a second), so the app asks for it after the page is up.
const STOCK = new Set(["new page", "untitled", "notes", "todo", "ideas", "me"]);
export async function mentionedIn(id: string, title: string | null | undefined) {
  const t = String(title ?? "").trim();
  if (t.length < 4 || t.length > 120 || STOCK.has(t.toLowerCase())) return [];
  const words = `\\m${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\M`;
  const like = `%${t.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await sql`select r.id, r.title, r.icon, r.collection_id, c.name as collection_name, a.name as area_name
    from hord.records r left join hord.collections c on c.id = r.collection_id left join hord.areas a on a.id = r.area_id
    where r.id <> ${id} and r.body ilike ${like} and r.body ~* ${words}
      and r.body not like ${"%/r/" + id + "%"} and r.props::text not like ${"%/r/" + id + "%"}
    order by r.updated_at desc limit 20`;
  return rows.map((x: any) => ({
    id: x.id, title: x.title, icon: x.icon ?? null,
    kind: x.collection_id ? "row" : "page",
    where: x.collection_id ? x.collection_name : (x.area_name ?? null),
  }));
}

// HORD-113: a page's or row's earlier versions, kept by the hord.keep_version trigger (the text as it stood before each
// spell of writing, the last 50). The list leaves the text out; one version is fetched whole to read before restoring.
export async function listVersions(ref: string) {
  const { record } = await fetchRecord(ref);
  const rows = await sql`select id, title, saved_at, length(coalesce(body, '')) as chars from hord.versions
    where record_id = ${record.id} order by saved_at desc, id desc limit 50`;
  return { id: record.id, versions: rows.map((v: any) => ({ id: String(v.id), title: v.title, saved_at: v.saved_at, chars: Number(v.chars) })) };
}

export async function getVersion(ref: string, version: unknown) {
  const { record } = await fetchRecord(ref);
  const [v] = await sql`select id, title, body, saved_at from hord.versions where id = ${Number(version)} and record_id = ${record.id}`;
  if (!v) throw new HordError("That version isn't kept any more.", "not_found");
  return { id: String(v.id), title: v.title, body: v.body ?? "", saved_at: v.saved_at };
}

// Restoring puts the old title and text back. The text it replaces is kept first as a version of its own, even inside
// the trigger's 10 minute spell, so a restore can itself be undone from the same menu.
export async function restoreVersion(ref: string, version: unknown, who: Actor) {
  const { record } = await fetchRecord(ref);
  const v = await getVersion(record.id, version);
  await sql`insert into hord.versions (record_id, title, body) values (${record.id}, ${record.title ?? ""}, ${record.body ?? null})`;
  return updateRecord(record.id, { title: v.title || record.title, body: v.body }, who);
}

async function pageParent(ref: string) {
  const { record } = await fetchRecord(ref);
  if (record.collection_id) throw new HordError("Pages sit inside other pages, not inside table rows.");
  return record;
}

export async function createPage(args: { area?: string; parent?: string; title?: string; body?: string }, who: Actor) {
  const title = cleanTitle(args.title);
  const parent = args.parent ? await pageParent(args.parent) : null;
  const area = parent ? { id: parent.area_id } : args.area ? await getArea(args.area) : null;
  if (!area) throw new HordError("Say which area the page goes in (or which page it goes inside).");
  await checkWriteCap(who, 1);
  const [r] = await sql`insert into hord.records (collection_id, area_id, parent_id, title, body)
    values (null, ${area.id}, ${parent?.id ?? null}, ${title}, ${String(args.body ?? "")}) returning *`;
  await logEvent(who, "create_page", r.id, null, { area: area.id, parent: parent?.id ?? null });
  copyPicturesLater(r.body);
  return pageOut(r);
}

// A copy of a row (same table, values and text) or of a page (beside it, with its text, icon and cover; the pages inside it
// stay where they are). The copy keeps the title unless a new one is given, as the app's Duplicate does.
export async function duplicateRecord(ref: string, title: string | undefined, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  const name = title !== undefined ? title : record.title;
  if (c) {
    const blank = Object.fromEntries(c.schema.filter((p) => p.type === "status").map((p) => [p.key, null])); // a copy without a status stays so
    const [made] = await createRecords(c, [{ title: name, properties: { ...blank, ...(record.props ?? {}) }, body: record.body ?? "" }], who);
    return made;
  }
  const made: any = await createPage({ title: name, body: record.body ?? "", ...(record.parent_id ? { parent: record.parent_id } : { area: record.area_id }) }, who);
  if (record.icon || record.cover) await sql`update hord.records set icon = ${record.icon ?? null}, cover = ${record.cover ? sql.json(record.cover) : null} where id = ${made.id}`;
  return { ...made, icon: record.icon ?? null, cover: record.cover ?? null };
}

// Move a page to another area or inside another page, or a collection into an area (area null: outside every area).
export async function move(args: { id?: string; area?: string | null; parent?: string | null }, who: Actor) {
  const ref = String(args.id ?? "");
  await checkWriteCap(who, 1);
  if (!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref)) {
    const c = await getCollection(ref);
    const area = args.area ? await getArea(args.area) : null;
    await sql`update hord.collections set area_id = ${area?.id ?? null}, updated_at = now() where id = ${c.id}`;
    await logEvent(who, "move", null, c.id, { area: area?.slug ?? null });
    return { collection: c.slug, area: area?.slug ?? null };
  }
  const { record } = await fetchRecord(ref);
  if (record.collection_id) throw new HordError("A table row doesn't go into an area or a page; to move it to another table, give table.");
  let parentId: string | null = record.parent_id, areaId: string = record.area_id;
  if (args.parent) {
    const p = await pageParent(args.parent);
    for (let at: any = p, i = 0; at && i < 50; i++) {
      if (at.id === record.id) throw new HordError("A page can't go inside itself or inside one of its own pages.");
      [at] = at.parent_id ? await sql`select id, parent_id from hord.records where id = ${at.parent_id}` : [null];
    }
    parentId = p.id; areaId = p.area_id;
  } else if (args.parent === null || args.area) {
    parentId = null;
  }
  if (args.area && !args.parent) areaId = (await getArea(args.area)).id;
  // Pages inside this one follow it to its new area.
  const [r] = await sql`update hord.records set parent_id = ${parentId}, area_id = ${areaId}, updated_at = now()
    where id = ${record.id} returning *`;
  await sql`with recursive down as (select id from hord.records where parent_id = ${record.id}
      union all select k.id from hord.records k join down on k.parent_id = down.id)
    update hord.records set area_id = ${areaId} where id in (select id from down)`;
  await logEvent(who, "move", r.id, null, { area: areaId, parent: parentId });
  return pageOut(r);
}

export async function setPinned(args: { id?: string; pinned?: boolean }, who: Actor) {
  const ref = String(args.id ?? ""), on = !!args.pinned;
  if (/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(ref)) {
    const { record } = await fetchRecord(ref);
    await sql`update hord.records set pinned = ${on} where id = ${record.id}`;
    await logEvent(who, on ? "pin" : "unpin", record.id, record.collection_id ?? null);
  } else {
    const c = await getCollection(ref);
    await sql`update hord.collections set pinned = ${on} where id = ${c.id}`;
    await logEvent(who, on ? "pin" : "unpin", null, c.id);
  }
  return { id: ref, pinned: on };
}

// A table's, an area's or a page's icon: a Phosphor name, drawn as a stone. The app offers only names it ships.
// A page may also lose its icon (icon null), and then shows the plain page drawing.
export async function setIcon(args: { collection?: string; area?: string; id?: string; icon?: string | null }, who: Actor) {
  if (args.id && args.icon === null) {
    const { record } = await fetchRecord(String(args.id));
    if (record.collection_id) throw new HordError("Only pages, tables and areas carry an icon.");
    await sql`update hord.records set icon = null where id = ${record.id}`;
    await logEvent(who, "icon", record.id, null, { icon: null });
    return { id: record.id, icon: null };
  }
  const icon = String(args.icon ?? "");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(icon) || icon.length > 60) throw new HordError(`"${icon}" isn't an icon name.`, "invalid");
  if (args.id) {
    const { record } = await fetchRecord(String(args.id));
    if (record.collection_id) throw new HordError("Only pages, tables and areas carry an icon.");
    await sql`update hord.records set icon = ${icon} where id = ${record.id}`;
    await logEvent(who, "icon", record.id, null, { icon });
    return { id: record.id, icon };
  }
  if (args.area) {
    const a = await getArea(String(args.area));
    await sql`update hord.areas set icon = ${icon} where id = ${a.id}`;
    await logEvent(who, "icon", null, null, { area: a.slug, icon });
    return { area: a.slug, icon };
  }
  const c = await getCollection(String(args.collection ?? ""));
  await sql`update hord.collections set icon = ${icon} where id = ${c.id}`;
  await logEvent(who, "icon", null, c.id, { icon });
  return { collection: c.slug, icon };
}

export { groupOf };

// HORD-68 (Keith, 14 Dec 2026): delete moves things to a bin you can restore from. A row, a page with the pages
// inside it, or a table with its views and rows (and any pages inside those rows) is copied whole into hord.bin,
// then removed, so every read elsewhere stays as it is. Restore puts the copy back with its old ids.
// hord-mcp never calls these: Claude keeps no delete.
const REC_COLS = ["id", "collection_id", "title", "props", "body", "created_at", "updated_at", "source_ref", "area_id", "parent_id", "pinned", "num", "icon", "cover"];

async function withDescendants(tx: any, roots: string[]) {
  return await tx`with recursive t as (
      select r.*, 0 as depth from hord.records r where r.id = any(${roots}::uuid[])
      union all select r.*, t.depth + 1 from hord.records r join t on r.parent_id = t.id)
    select ${tx(REC_COLS)}, depth from t order by depth`;
}

function recJson(rows: any[]) {
  return rows.map(({ depth: _d, ...r }) => r);
}

export async function binRecord(ref: string, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  const kind = c ? "row" : "page";
  const out = await sql.begin(async (tx: any) => {
    const rows = await withDescendants(tx, [record.id]);
    const [b] = await tx`insert into hord.bin (kind, title, area_id, collection_id, payload, deleted_by)
      values (${kind}, ${record.title ?? ""}, ${record.area_id ?? null}, ${c?.id ?? null}, ${tx.json({ records: recJson(rows) })}, ${who.actor})
      returning id, kind, title, deleted_at`;
    // Children first, so the parent_id restriction holds.
    for (const r of [...rows].reverse()) await tx`delete from hord.records where id = ${r.id}`;
    return { ...b, inside: rows.length - 1 };
  });
  await logEvent(who, "bin", null, c?.id ?? null, { id: record.id, title: record.title, bin: out.id, kind });
  return { binned: out.id, kind, title: out.title, inside: out.inside };
}

export async function binCollection(ref: string, who: Actor) {
  const c = await getCollection(ref);
  const [link] = await sql`select c.name, p->>'name' as col from hord.collections c, jsonb_array_elements(c.schema) p
    where c.id <> ${c.id} and p->>'type' = 'relation' and p->>'to' = ${c.id} limit 1`;
  if (link) throw new HordError(`${link.name} links to this table through its "${link.col}" column. Remove that column first.`);
  const out = await sql.begin(async (tx: any) => {
    const [col] = await tx`select id, slug, name, description, schema, created_at, updated_at, icon, area_id, pinned, template, summaries from hord.collections where id = ${c.id}`;
    const views = await tx`select id, collection_id, name, kind, config, position from hord.views where collection_id = ${c.id}`;
    const roots = (await tx`select id from hord.records where collection_id = ${c.id}`).map((r: any) => r.id);
    const rows = roots.length ? await withDescendants(tx, roots) : [];
    const [b] = await tx`insert into hord.bin (kind, title, area_id, collection_id, payload, deleted_by)
      values ('table', ${col.name}, ${col.area_id ?? null}, ${c.id}, ${tx.json({ collection: col, views, records: recJson(rows) })}, ${who.actor})
      returning id`;
    for (const r of [...rows].reverse()) await tx`delete from hord.records where id = ${r.id}`;
    await tx`delete from hord.collections where id = ${c.id}`;
    return { id: b.id, rows: roots.length };
  });
  await logEvent(who, "bin", null, null, { collection: c.id, name: c.name, bin: out.id, kind: "table", rows: out.rows });
  return { binned: out.id, kind: "table", title: c.name, rows: out.rows };
}

export async function listBin() {
  return await sql`select b.id, b.kind, b.title, b.deleted_at, a.slug as area, a.name as area_name,
      coalesce(c.name, b.payload->'collection'->>'name') as table_name,
      jsonb_array_length(coalesce(b.payload->'records', '[]'::jsonb)) as count
    from hord.bin b left join hord.areas a on a.id = b.area_id left join hord.collections c on c.id = b.collection_id
    order by b.deleted_at desc limit 200`;
}

export async function restoreBin(id: string, who: Actor) {
  if (!UUID_RE_BIN.test(String(id ?? ""))) throw new HordError("restore takes a bin id.");
  const out = await sql.begin(async (tx: any) => {
    const [b] = await tx`select * from hord.bin where id = ${id} for update`;
    if (!b) throw new HordError("That's no longer in the bin.", "not_found");
    const p = b.payload;
    if (b.kind === "table") {
      const col = p.collection;
      const [clash] = await tx`select 1 from hord.collections where slug = ${col.slug}`;
      const slug = clash ? `${col.slug}-${String(Date.now()).slice(-4)}` : col.slug;
      await tx`insert into hord.collections (id, slug, name, description, schema, created_at, updated_at, icon, area_id, pinned, template, summaries)
        select x.id, ${slug}, x.name, x.description, x.schema, x.created_at, x.updated_at, x.icon,
          (select id from hord.areas where id = x.area_id), x.pinned, x.template, coalesce(x.summaries, false)
        from jsonb_populate_record(null::hord.collections, ${tx.json(col)}) x`;
      if (p.views?.length) await tx`insert into hord.views (id, collection_id, name, kind, config, position)
        select x.id, x.collection_id, x.name, x.kind, x.config, x.position from jsonb_populate_recordset(null::hord.views, ${tx.json(p.views)}) x`;
    } else if (b.collection_id) {
      const [here] = await tx`select 1 from hord.collections where id = ${b.collection_id}`;
      if (!here) throw new HordError("Its table is in the bin too. Restore the table first.");
    }
    // Rows come back in order, parents first; a page whose parent has gone lands at the top of its area,
    // and a number taken since goes to the next free one.
    for (const r of p.records ?? []) {
      await tx`insert into hord.records (${tx(REC_COLS)})
        select x.id, x.collection_id, x.title, x.props, x.body, x.created_at, x.updated_at, x.source_ref,
          (select id from hord.areas where id = x.area_id),
          (select id from hord.records where id = x.parent_id), x.pinned,
          case when exists (select 1 from hord.records o where o.collection_id = x.collection_id and o.num = x.num) then null else x.num end,
          x.icon, x.cover
        from jsonb_populate_record(null::hord.records, ${tx.json(r)}) x`;
    }
    await tx`delete from hord.bin where id = ${id}`;
    return b;
  });
  const first = out.payload.records?.[0];
  await logEvent(who, "restore", out.kind === "table" ? null : first?.id ?? null, out.collection_id ?? null, { bin: id, kind: out.kind, title: out.title });
  return out.kind === "table"
    ? { restored: "table", collection: (await getCollection(out.collection_id)).slug }
    : { restored: out.kind, id: first?.id, collection: out.collection_id ? (await getCollection(out.collection_id)).slug : null };
}
const UUID_RE_BIN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
