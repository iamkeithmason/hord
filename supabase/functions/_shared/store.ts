// Hord's database layer, shared by hord-mcp and hord-api. Every read and write goes through here,
// so validation, the event log and the write cap apply the same way to Claude and to the app.
import postgres from "npm:postgres@3.4.4";
import {
  Clause, fold, groupOf, HordError, normaliseFilter, normaliseSort, PropDef, sameProps, SortKey, Target, validateProps,
} from "./model.ts";

export const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3 });
export const APP_URL = Deno.env.get("HORD_APP_URL") ?? "https://hord-keith.vercel.app";
export const MCP_WRITES_PER_HOUR = 120;

export type Actor = { actor: "claude" | "keith" | "import"; via: "mcp" | "app" | "import" };
export interface Collection { id: string; slug: string; name: string; description: string; icon?: string; schema: PropDef[] }

// Today's date in London, as a UTC midnight, for date words such as +7d.
export function londonToday(): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
  return new Date(`${s}T00:00:00Z`);
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export async function listCollections() {
  return await sql`
    select c.slug, c.name, c.description, c.icon, c.schema, count(r.id)::int as records
    from hord.collections c left join hord.records r on r.collection_id = c.id
    group by c.id order by c.name`;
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
export function recordOut(r: any, c: Collection, fields?: string[]) {
  const props: Record<string, unknown> = {};
  for (const p of c.schema) {
    if (fields && !fields.includes(p.key) && p.type !== "title") continue;
    if (p.type === "title") continue;
    if (p.type === "created_time") props[p.name] = new Date(r.created_at).toISOString();
    else if (p.type === "last_edited_time") props[p.name] = new Date(r.updated_at).toISOString();
    else if (r.props?.[p.key] !== undefined && r.props?.[p.key] !== null) props[p.name] = r.props[p.key];
  }
  return {
    id: r.id,
    collection: c.slug,
    title: r.title,
    properties: props,
    ...(r.body !== undefined ? { body: r.body } : {}),
    link: `${APP_URL}/r/${r.id}`,
  };
}

function expr(t: Target, type: string) {
  if (t.kind === "column") return sql`r.${sql(t.column)}`;
  if (type === "number") return sql`(r.props->>${t.key})::numeric`;
  if (type === "date") return sql`(r.props->>${t.key})::date`;
  return sql`(r.props->>${t.key})`;
}

function clauseSql(c: Clause) {
  const isTime = c.type === "created_time" || c.type === "last_edited_time";
  const e = isTime ? sql`(${expr(c.target, c.type)} at time zone 'Europe/London')::date` : expr(c.target, c.type);
  const v = c.values[0];
  const val = c.type === "number" ? sql`${v}::numeric` : (c.type === "date" || isTime) ? sql`${v}::date` : sql`${v}::text`;
  const arr = c.type === "number" ? sql`${sql.array(c.values as number[])}::numeric[]` : sql`${sql.array(c.values.map(String))}::text[]`;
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
    case "contains": return sql`${e} ilike ${"%" + String(v).replace(/[%_\\]/g, "\\$&") + "%"}`;
  }
}

function orderSql(sorts: SortKey[]) {
  const parts = sorts.map((s) => s.dir === "desc"
    ? sql`${expr(s.target, s.type)} desc nulls last`
    : sql`${expr(s.target, s.type)} asc nulls last`);
  parts.push(sql`r.updated_at asc`, sql`r.id asc`);
  return parts.reduce((acc, p, i) => (i === 0 ? p : sql`${acc}, ${p}`));
}

export async function queryRecords(c: Collection, args: { filter?: any; sort?: any; limit?: number; offset?: number; fields?: string[] }) {
  const clauses = normaliseFilter(c.schema, args.filter, londonToday());
  const sorts = normaliseSort(c.schema, args.sort);
  const limit = Math.min(Math.max(Number(args.limit ?? 50) | 0, 1), 100);
  const offset = Math.max(Number(args.offset ?? 0) | 0, 0);
  const where = clauses.map(clauseSql).reduce((acc, w) => sql`${acc} and ${w}`, sql`r.collection_id = ${c.id}`);
  const rows = await sql`
    select r.id, r.title, r.props, r.created_at, r.updated_at, count(*) over () as total
    from hord.records r where ${where} order by ${orderSql(sorts)} limit ${limit} offset ${offset}`;
  const total = rows.length ? Number(rows[0].total) : 0;
  const fields = args.fields?.map((f) => c.schema.find((p) => fold(p.key) === fold(f) || fold(p.name) === fold(f))?.key ?? f);
  return {
    total,
    rows: rows.map((r) => recordOut(r, c, fields)),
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

export async function searchRecords(q: string, collectionRef?: string, limit = 20) {
  const ts = terms(q);
  if (!ts.length) throw new HordError("Give some words to search for.");
  const c = collectionRef ? await getCollection(collectionRef) : null;
  const all = await sql<Collection[]>`select id, slug, name, description, icon, schema from hord.collections`;
  const byId = new Map(all.map((x) => [x.id, x]));
  const where = ts.reduce(
    (acc, t) => sql`${acc} and r.search_text ~ ${"\\m" + reEscape(t) + "\\M"}`,
    c ? sql`r.collection_id = ${c.id}` : sql`true`,
  );
  const rows = await sql`select r.id, r.collection_id, r.title, r.props, r.created_at, r.updated_at
    from hord.records r where ${where} order by r.updated_at desc limit 300`;
  const score = (r: any) => {
    const title = r.title.toLowerCase(), props = JSON.stringify(r.props).toLowerCase();
    return ts.reduce((s, t) => s + (title.includes(t) ? 3 : 0) + (props.includes(t) ? 2 : 0) + 1, 0);
  };
  const ranked = rows.map((r) => ({ r, s: score(r) })).sort((a, b) => b.s - a.s).slice(0, Math.min(Math.max(limit, 1), 100));
  return { total: rows.length, rows: ranked.map(({ r }) => recordOut(r, byId.get(r.collection_id)!)) };
}

export async function fetchRecord(ref: string) {
  const id = String(ref ?? "").match(UUID)?.[0];
  if (!id) throw new HordError(`"${ref}" isn't a record id or link.`);
  const [r] = await sql`select * from hord.records where id = ${id}`;
  if (!r) throw new HordError(`Record ${id} not found.`, "not_found");
  const [c] = await sql<Collection[]>`select id, slug, name, description, icon, schema from hord.collections where id = ${r.collection_id}`;
  return { record: r, collection: c };
}

async function checkWriteCap(who: Actor, n: number) {
  if (who.via !== "mcp") return;
  const [{ count }] = await sql`select count(*)::int as count from hord.events
    where via = 'mcp' and action in ('create', 'update') and at > now() - interval '1 hour'`;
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

function cleanTitle(t: unknown) {
  const s = String(t ?? "").trim();
  if (!s) throw new HordError("Every record needs a title.");
  if (s.length > 500) throw new HordError("Titles are 500 characters at most.");
  return s;
}

export async function createRecords(c: Collection, items: any[], who: Actor) {
  if (!Array.isArray(items) || !items.length) throw new HordError("records must be a list of at least one record.");
  if (items.length > 20) throw new HordError("Create at most 20 records a call.");
  const clean = items.map((it) => ({
    title: cleanTitle(it?.title),
    props: validateProps(c.schema, it?.properties ?? {}, { partial: false }),
    body: String(it?.body ?? ""),
  }));
  for (const x of clean) for (const k of Object.keys(x.props)) if (x.props[k] === null) delete x.props[k];
  await checkWriteCap(who, clean.length);
  const out = [];
  for (const x of clean) {
    const [r] = await sql`insert into hord.records (collection_id, title, props, body)
      values (${c.id}, ${x.title}, ${sql.json(x.props as any)}, ${x.body}) returning *`;
    await logEvent(who, "create", r.id, c.id);
    out.push(recordOut(r, c));
  }
  return out;
}

export async function updateRecord(ref: string, patch: any, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  const props = patch?.properties !== undefined ? validateProps(c.schema, patch.properties, { partial: true }) : {};
  const title = patch?.title !== undefined ? cleanTitle(patch.title) : record.title;
  const mode = patch?.body_mode ?? "replace";
  if (mode !== "replace" && mode !== "append") throw new HordError("body_mode is replace or append.");
  let body = record.body as string;
  if (patch?.body !== undefined) body = mode === "append" && body ? `${body}\n\n${String(patch.body)}` : String(patch.body);
  await checkWriteCap(who, 1);
  const [r] = await sql`update hord.records
    set title = ${title}, props = jsonb_strip_nulls(props || ${sql.json(props as any)}), body = ${body}, updated_at = now()
    where id = ${record.id} returning *`;
  await logEvent(who, "update", r.id, c.id, { fields: [...Object.keys(props), ...(patch?.title !== undefined ? ["title"] : []), ...(patch?.body !== undefined ? ["body"] : [])] });
  return recordOut(r, c);
}

export async function deleteRecord(ref: string, who: Actor) {
  const { record, collection: c } = await fetchRecord(ref);
  await sql`delete from hord.records where id = ${record.id}`;
  await logEvent(who, "delete", null, c.id, { id: record.id, title: record.title });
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

export { groupOf };
