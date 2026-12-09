// Hord's database layer, shared by hord-mcp and hord-api. Every read and write goes through here,
// so validation, the event log and the write cap apply the same way to Claude and to the app.
import postgres from "npm:postgres@3.4.4";
import {
  Clause, convertValue, fold, newKey, groupOf, HordError, hitSnippet, NUMERIC, normaliseFilter, normaliseSort, PropDef, sameProps, SortKey, Target, validateProps,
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
    select c.slug, c.name, c.description, c.icon, c.schema, a.slug as area, c.pinned, count(r.id)::int as records
    from hord.collections c left join hord.records r on r.collection_id = c.id left join hord.areas a on a.id = c.area_id
    group by c.id, a.slug order by c.name`;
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
  for (const p of c?.schema ?? []) {
    if (fields && !fields.includes(p.key) && p.type !== "title") continue;
    if (p.type === "title") continue;
    if (p.type === "created_time") props[p.name] = new Date(r.created_at).toISOString();
    else if (p.type === "last_edited_time") props[p.name] = new Date(r.updated_at).toISOString();
    else if (p.type === "unique_id") { if (r.num) props[p.name] = `${p.prefix ?? "ID"}-${r.num}`; }
    else if (p.type === "product") { const v = productOf(r.props, p.of ?? []); if (v !== null) props[p.name] = v; }
    else if (r.props?.[p.key] !== undefined && r.props?.[p.key] !== null) props[p.name] = r.props[p.key];
  }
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

function clauseSql(c: Clause) {
  const isTime = c.type === "created_time" || c.type === "last_edited_time";
  const e = isTime ? sql`(${expr(c.target, c.type)} at time zone 'Europe/London')::date` : expr(c.target, c.type);
  const v = c.values[0];
  const num = NUMERIC.includes(c.type);
  const val = num ? sql`${v}::numeric` : (c.type === "date" || isTime) ? sql`${v}::date` : sql`${v}::text`;
  const arr = num ? sql`${sql.array(c.values as number[])}::numeric[]` : sql`${sql.array(c.values.map(String))}::text[]`;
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
    select r.id, r.title, r.props, r.num, r.created_at, r.updated_at, count(*) over () as total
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

async function checkWriteCap(who: Actor, n: number) {
  if (who.via !== "mcp") return;
  const [{ count }] = await sql`select count(*)::int as count from hord.events
    where via = 'mcp' and action in ('create', 'update', 'create_page', 'move') and at > now() - interval '1 hour'`;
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
  if (!c && patch?.properties && Object.keys(patch.properties).length) {
    throw new HordError("A standalone page has no properties; change its title or body.");
  }
  const props = c && patch?.properties !== undefined ? validateProps(c.schema, patch.properties, { partial: true }) : {};
  const title = patch?.title !== undefined ? cleanTitle(patch.title) : record.title;
  const mode = patch?.body_mode ?? "replace";
  if (mode !== "replace" && mode !== "append") throw new HordError("body_mode is replace or append.");
  let body = record.body as string;
  if (patch?.body !== undefined) body = mode === "append" && body ? `${body}\n\n${String(patch.body)}` : String(patch.body);
  await checkWriteCap(who, 1);
  const [r] = await sql`update hord.records
    set title = ${title}, props = jsonb_strip_nulls(props || ${sql.json(props as any)}), body = ${body}, updated_at = now()
    where id = ${record.id} returning *, ${record.area_slug ?? null}::text as area_slug`;
  await logEvent(who, "update", r.id, c?.id ?? null, { fields: [...Object.keys(props), ...(patch?.title !== undefined ? ["title"] : []), ...(patch?.body !== undefined ? ["body"] : [])] });
  return recordOut(r, c);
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
  const areas = await sql<Area[]>`select id, slug, name, icon, position from hord.areas order by position, name`;
  const cols = await listCollections();
  const pages = await sql`select p.id, p.title, p.icon, a.slug as area, p.updated_at,
      (select count(*)::int from hord.records k where k.parent_id = p.id) as children
    from hord.records p join hord.areas a on a.id = p.area_id
    where p.collection_id is null and p.parent_id is null order by lower(p.title)`;
  const pinnedRecs = await sql`select r.id, r.title, r.icon, r.collection_id, c.slug as collection, c.icon as col_icon, c.name as col_name,
      a.slug as area, a.icon as area_icon, a.name as area_name
    from hord.records r left join hord.collections c on c.id = r.collection_id left join hord.areas a on a.id = r.area_id
    where r.pinned order by lower(r.title)`;
  const views = await sql`select c.slug, v.id, v.name, v.kind from hord.views v join hord.collections c on c.id = v.collection_id order by v.position`;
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
        : { kind: "page", id: r.id, title: r.title, icon: r.icon ?? r.area_icon, where: r.area_name }),
    ],
  };
}

// A page as callers see it: its area, the pages above it (nearest last) and the pages inside it.
export async function pageOut(r: any) {
  const trail = await sql`with recursive up as (
      select id, title, icon, parent_id, 0 as depth from hord.records where id = ${r.parent_id ?? null}
      union all select p.id, p.title, p.icon, p.parent_id, up.depth + 1 from hord.records p join up on p.id = up.parent_id where up.depth < 20
    ) select id, title, icon from up order by depth desc`;
  const children = await sql`select k.id, k.title, k.icon, k.updated_at, (select count(*)::int from hord.records g where g.parent_id = k.id) as children
    from hord.records k where k.parent_id = ${r.id} order by lower(k.title)`;
  const [a] = await sql`select slug, name, icon from hord.areas where id = ${r.area_id}`;
  return {
    ...recordOut({ ...r, area_slug: a?.slug }, null),
    icon: r.icon ?? null,
    area_name: a?.name ?? null, area_icon: a?.icon ?? null,
    parents: trail.map((t: any) => ({ id: t.id, title: t.title, icon: t.icon ?? null })),
    children: children.map((k: any) => ({ id: k.id, title: k.title, icon: k.icon ?? null, children: k.children, updated_at: k.updated_at })),
    pinned: !!r.pinned,
    created_at: new Date(r.created_at).toISOString(),
    updated_at: new Date(r.updated_at).toISOString(),
  };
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
  return pageOut(r);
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
  if (record.collection_id) throw new HordError("Table rows stay in their table; only pages and tables move.");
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

// ---------- Columns (HORD-4) ----------
// Keith shapes a table's columns from its header: add (optionally beside another), rename, hide and show again.
// Hiding belongs to one view, as in Notion; the column and its values stay. A new column joins every view that lists its columns.

export const NEW_COLUMN_TYPES = ["text", "number", "select", "date", "url"];

export async function editColumn(args: {
  collection?: string; op?: string; key?: string; name?: string; type?: string; options?: string[];
  beside?: string; side?: "left" | "right"; view?: string; confirm?: boolean;
}, who: Actor) {
  const c = await getCollection(String(args.collection ?? ""));
  const schema: PropDef[] = [...c.schema];
  const cleanName = (n: unknown) => {
    const s = String(n ?? "").trim();
    if (!s) throw new HordError("A column needs a name.");
    if (s.length > 60) throw new HordError("Column names are 60 characters at most.");
    return s;
  };
  const find = (k: unknown) => {
    const p = schema.find((x) => x.key === k);
    if (!p) throw new HordError(`Unknown column "${k}".`, "not_found");
    return p;
  };
  const views = await getViews(c.id);

  if (args.op === "add") {
    const name = cleanName(args.name);
    if (schema.some((p) => fold(p.name) === fold(name))) throw new HordError(`There's already a column called ${name}.`);
    const type = String(args.type ?? "text");
    if (!NEW_COLUMN_TYPES.includes(type)) throw new HordError(`A new column is one of: ${NEW_COLUMN_TYPES.join(", ")}.`);
    const def: PropDef = { key: newKey(name, schema), name, type: type as PropDef["type"] };
    if (type === "select") {
      const names = [...new Set((args.options ?? []).map((o) => String(o).trim()).filter(Boolean))];
      if (!names.length) throw new HordError("A select column needs at least one option.");
      if (names.length > 50) throw new HordError("A select column takes 50 options at most.");
      def.options = names.map((n) => ({ name: n.slice(0, 60) }));
    }
    const at = args.beside ? schema.findIndex((p) => p.key === args.beside) : -1;
    if (args.beside && at < 0) throw new HordError(`Unknown column "${args.beside}".`, "not_found");
    schema.splice(at < 0 ? schema.length : args.side === "left" ? at : at + 1, 0, def);
    await saveSchema(c, schema);
    for (const v of views) {
      const cols: string[] | undefined = v.config?.columns;
      if (!cols) continue;
      const i = args.beside ? cols.indexOf(args.beside) : -1;
      const next = [...cols];
      next.splice(i < 0 ? next.length : args.side === "left" ? i : i + 1, 0, def.key);
      await saveViewColumns(v.id, next);
    }
    await logEvent(who, "column_add", null, c.id, { key: def.key, type });
    return { collection: c.slug, column: def };
  }

  if (args.op === "rename") {
    const p = find(args.key);
    const name = cleanName(args.name);
    if (schema.some((x) => x !== p && fold(x.name) === fold(name))) throw new HordError(`There's already a column called ${name}.`);
    const i = schema.indexOf(p);
    schema[i] = { ...p, name };
    await saveSchema(c, schema);
    await logEvent(who, "column_rename", null, c.id, { key: p.key, from: p.name, to: name });
    return { collection: c.slug, column: schema[i] };
  }

  if (args.op === "hide" || args.op === "show") {
    const p = find(args.key);
    if (p.type === "title") throw new HordError("The title column always shows.");
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const cols: string[] = v.config?.columns ?? schema.map((x) => x.key);
    let next = cols.filter((k) => k !== p.key);
    if (args.op === "show") {
      // Back where it sits among the table's columns.
      const order = schema.map((x) => x.key);
      next = [...next, p.key].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    await saveViewColumns(v.id, next);
    await logEvent(who, `column_${args.op}`, null, c.id, { key: p.key, view: v.id });
    return { collection: c.slug, view: v.id, columns: next };
  }

  if (args.op === "retype") {
    const p = find(args.key);
    const type = String(args.type ?? "");
    if (!NEW_COLUMN_TYPES.includes(p.type)) throw new HordError(`${p.name} can't change type.`);
    if (!NEW_COLUMN_TYPES.includes(type)) throw new HordError(`A column can become one of: ${NEW_COLUMN_TYPES.join(", ")}.`);
    if (type === p.type) throw new HordError(`${p.name} is already that type.`);
    const used = views.find((v: any) => v.config?.group_by === p.key || (v.config?.filter ?? []).some((f: any) => f?.key === p.key));
    if (used) throw new HordError(`The ${used.name} view groups or filters by ${p.name}, so it keeps its type.`);
    const recs = await sql`select id, props->${p.key} as v from hord.records where collection_id = ${c.id} and props ? ${p.key}`;
    const plan = recs.map((r: any) => ({ id: r.id, v: convertValue(r.v, type) }));
    const lost = plan.filter((x) => x.v === undefined).length;
    const def: PropDef = { key: p.key, name: p.name, type: type as PropDef["type"] };
    if (type === "select") {
      const names = [...new Set([...(args.options ?? []), ...plan.map((x) => x.v)].filter((x) => x !== undefined).map((x) => String(x).trim()).filter(Boolean))];
      if (names.length > 50) throw new HordError(`${p.name} holds ${names.length} different values; a select takes 50 options at most.`);
      if (!names.length) throw new HordError("A select column needs at least one option.");
      def.options = names.map((n) => ({ name: n.slice(0, 60) }));
    }
    // A dry run first: the app shows how many values won't fit before anything is cleared.
    if (!args.confirm) return { collection: c.slug, key: p.key, type, keep: plan.length - lost, lose: lost, dry_run: true };
    await sql.begin(async (tx: any) => {
      for (const x of plan) {
        if (x.v === undefined) await tx`update hord.records set props = props - ${p.key} where id = ${x.id}`;
        else await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, ${sql.json(x.v as any)}) where id = ${x.id}`;
      }
      const next = schema.map((x) => (x.key === p.key ? def : x));
      await tx`update hord.collections set schema = ${sql.json(next as any)}, updated_at = now() where id = ${c.id}`;
    });
    await logEvent(who, "column_retype", null, c.id, { key: p.key, from: p.type, to: type, kept: plan.length - lost, cleared: lost });
    return { collection: c.slug, column: def, keep: plan.length - lost, lose: lost };
  }

  throw new HordError("op is add, rename, retype, hide or show.");
}

async function saveSchema(c: Collection, schema: PropDef[]) {
  await sql`update hord.collections set schema = ${sql.json(schema as any)}, updated_at = now() where id = ${c.id}`;
}

async function saveViewColumns(viewId: string, columns: string[]) {
  await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{columns}', ${sql.json(columns as any)}) where id = ${viewId}`;
}
