// Home (HORD-26 step 3, frame I as Keith updated it on 10 Dec): the areas with their summaries and counts, then shelves
// (Pinned, Drafts left unfinished, names several pages share, kept or suggested), then everything by recent change.
// Read only, apart from Keep and Hide on a suggested shelf, an area's summary, a new area and a table's row template.
// Kept apart from store.ts, which hord-mcp shares, so the MCP server needn't change for it.
import { fold, HordError, newSlug } from "./model.ts";
import { Actor, getArea, getCollection, logEvent, sql } from "./store.ts";
import { excerpt, parseShelf, sharedNames } from "./shelves.ts";

const HIDDEN_AREAS = ["scratch"];
// The Scratch table holds test rows and sits outside every area, so it is hidden by its own slug too (Keith, 10 Dec).
const HIDDEN_TABLES = ["scratch"];
const SHELF = 12; // cards on a shelf at home; See all shows up to 100

export interface Item {
  kind: "page" | "row" | "table"; id: string; title: string; excerpt: string; where: string | null; icon: string | null; updated_at: string;
  rows?: number; new_today?: number; row_titles?: string[];
}

const iso = (d: unknown) => new Date(d as string).toISOString();

function item(r: any): Item {
  return {
    kind: r.collection_id ? "row" : "page", id: r.id, title: r.title, excerpt: excerpt(r.body ?? ""),
    where: r.col_name ?? r.area_name ?? null, icon: r.collection_id ? r.col_icon ?? null : r.icon ?? null, updated_at: iso(r.updated_at),
  };
}

// Records as cards: a page or row with where it lives. Hidden areas and tables (Scratch) never show on home.
const cards = (where: any, limit: number) => sql`
  select r.id, r.title, r.body, r.icon, r.collection_id, r.updated_at, c.name as col_name, c.icon as col_icon, a.name as area_name
  from hord.records r left join hord.collections c on c.id = r.collection_id
    left join hord.areas a on a.id = coalesce(r.area_id, c.area_id)
  where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and coalesce(c.slug, '') <> all(${HIDDEN_TABLES}) and ${where}
  order by r.updated_at desc limit ${limit}`;

async function stored(): Promise<{ rule: string; state: string }[]> {
  try { return await sql`select rule, state from hord.shelves order by created_at`; } catch { return []; } // before the migration
}

async function shelfItems(key: string, limit: number): Promise<{ items: Item[]; total: number }> {
  const s = parseShelf(key);
  if (!s) throw new HordError(`Unknown shelf "${key}".`, "not_found");
  if (s.kind === "pinned") {
    const recs = (await cards(sql`r.pinned`, limit)).map(item);
    const tables = await tablesWhere(sql`c.pinned`);
    const items = [...tables, ...recs];
    return { items: items.slice(0, limit), total: items.length };
  }
  if (s.kind === "drafts") {
    // A page left short and untouched for a week: under 400 characters, not edited in seven days.
    const where = sql`r.collection_id is null and length(coalesce(r.body, '')) < 400 and r.updated_at < now() - interval '7 days'`;
    const [{ n }] = await sql`select count(*)::int as n from hord.records r left join hord.areas a on a.id = r.area_id
      where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and ${where}`;
    return { items: (await cards(where, limit)).map(item), total: n };
  }
  const pat = `%${s.name!.replace(/[%_\\]/g, "\\$&")}%`;
  const where = sql`(r.title ilike ${pat} or r.body ilike ${pat})`;
  const [{ n }] = await sql`select count(*)::int as n from hord.records r left join hord.collections c on c.id = r.collection_id
    left join hord.areas a on a.id = coalesce(r.area_id, c.area_id)
    where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and coalesce(c.slug, '') <> all(${HIDDEN_TABLES}) and ${where}`;
  return { items: (await cards(where, limit)).map(item), total: n };
}

// Tables as cards: their row count, rows added today and the latest few row titles.
async function tablesWhere(where: any): Promise<Item[]> {
  const cols = await sql`
    select c.id, c.slug, c.name, c.icon, a.name as area_name, count(r.id)::int as rows,
      count(r.id) filter (where r.created_at > date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London')::int as new_today,
      greatest(c.updated_at, max(r.updated_at)) as updated_at
    from hord.collections c left join hord.records r on r.collection_id = c.id left join hord.areas a on a.id = c.area_id
    where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and c.slug <> all(${HIDDEN_TABLES}) and ${where}
    group by c.id, a.name order by updated_at desc nulls last limit 40`;
  const titles = cols.length ? await sql`
    select collection_id, title from (
      select collection_id, title, row_number() over (partition by collection_id order by updated_at desc) as n
      from hord.records where collection_id = any(${cols.map((c: any) => c.id)})) t where n <= 4` : [];
  return cols.map((c: any) => ({
    kind: "table", id: c.slug, title: c.name, excerpt: "", where: c.area_name ?? null, icon: c.icon ?? null,
    updated_at: iso(c.updated_at), rows: c.rows, new_today: c.new_today,
    row_titles: titles.filter((t: any) => t.collection_id === c.id).map((t: any) => t.title),
  }));
}

export async function home() {
  const areas = await sql`
    select a.slug, a.summary,
      (select count(*)::int from hord.records r where r.area_id = a.id and r.collection_id is null) as pages,
      (select count(*)::int from hord.collections c where c.area_id = a.id) as tables
    from hord.areas a where a.slug <> all(${HIDDEN_AREAS}) order by a.position, a.name`;

  const answers = await stored();
  const kept = answers.filter((x) => x.state === "kept").map((x) => x.rule);
  const shelves: { key: string; title: string; kind: "kept" | "suggested"; items: Item[]; total: number }[] = [];
  for (const key of ["pinned", "drafts", ...kept]) {
    const s = parseShelf(key);
    if (!s) continue;
    const { items, total } = await shelfItems(key, SHELF);
    if (!items.length && key !== "pinned") continue;
    shelves.push({ key, kind: "kept", total, items,
      title: s.kind === "pinned" ? "Pinned" : s.kind === "drafts" ? "Drafts left unfinished" : `Pages that mention ${s.name}` });
  }

  // Suggested: names shared by three or more recent pages and rows, not already kept or hidden. At most two at a time.
  const texts = await sql`select r.id, r.title, r.body from hord.records r left join hord.collections c on c.id = r.collection_id
    left join hord.areas a on a.id = coalesce(r.area_id, c.area_id)
    where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and coalesce(c.slug, '') <> all(${HIDDEN_TABLES}) order by r.updated_at desc limit 1500`;
  const skip = answers.map((x) => x.rule.replace(/^mentions:/, ""));
  for (const s of sharedNames(texts.map((t: any) => ({ id: t.id, text: `${t.title}\n${t.body ?? ""}` })), 3, skip).slice(0, 2)) {
    const key = `mentions:${s.name}`;
    const { items, total } = await shelfItems(key, SHELF);
    shelves.push({ key, kind: "suggested", title: `Pages that mention ${s.name}`, items, total });
  }

  // Recent across Hord: pages and tables, newest change first.
  const pages = (await cards(sql`r.collection_id is null`, 24)).map(item);
  const tables = await tablesWhere(sql`true`);
  const recent = [...pages, ...tables].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 24);

  return { areas, shelves, recent };
}

export async function shelf(args: { shelf?: string }) {
  const key = String(args.shelf ?? "");
  const s = parseShelf(key)!;
  const { items, total } = await shelfItems(key, 100);
  const title = s.kind === "pinned" ? "Pinned" : s.kind === "drafts" ? "Drafts left unfinished" : `Pages that mention ${s.name}`;
  const state = (await stored()).find((x) => x.rule === key)?.state ?? null;
  return { key, title, items, total, state };
}

// Keep or hide a suggested shelf; "clear" forgets the answer, so it may be suggested again.
export async function answerShelf(args: { shelf?: string; state?: string }, who: Actor) {
  const key = String(args.shelf ?? "");
  const s = parseShelf(key);
  if (!s || s.kind !== "mentions") throw new HordError("Only a suggested shelf can be kept or hidden.");
  if (args.state === "clear") await sql`delete from hord.shelves where rule = ${key}`;
  else if (args.state === "kept" || args.state === "hidden") {
    await sql`insert into hord.shelves (rule, state) values (${key}, ${args.state}) on conflict (rule) do update set state = excluded.state`;
  } else throw new HordError("A shelf is kept, hidden or clear.");
  await logEvent(who, `shelf_${args.state}`, null, null, { shelf: key });
  return { shelf: key, state: args.state === "clear" ? null : args.state };
}

// An area's one line, shown on its home card and index card.
export async function setSummary(args: { area?: string; summary?: string }, who: Actor) {
  const a = await getArea(String(args.area ?? ""));
  const summary = String(args.summary ?? "").trim();
  if (summary.length > 160) throw new HordError("An area's summary is 160 characters at most.");
  await sql`update hord.areas set summary = ${summary} where id = ${a.id}`;
  await logEvent(who, "area_summary", null, null, { area: a.slug });
  return { area: a.slug, summary };
}

// A new area, from home's skeleton card: a name, then it takes the next cut and a plain icon until Keith picks one.
export async function createArea(args: { name?: string; icon?: string }, who: Actor) {
  const name = String(args.name ?? "").trim();
  if (!name) throw new HordError("An area needs a name.");
  if (name.length > 60) throw new HordError("Area names are 60 characters at most.");
  const all = await sql`select slug, name, position from hord.areas`;
  if (all.some((a: any) => fold(a.name) === fold(name))) throw new HordError(`There's already an area called ${name}.`);
  const icon = String(args.icon ?? "stack");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(icon) || icon.length > 60) throw new HordError(`"${icon}" isn't an icon name.`);
  const slug = newSlug(name, all.map((a: any) => a.slug));
  const position = all.reduce((m: number, a: any) => Math.max(m, a.position ?? 0), 0) + 1;
  await sql`insert into hord.areas (slug, name, icon, position) values (${slug}, ${name}, ${icon}, ${position})`;
  await logEvent(who, "area_create", null, null, { area: slug });
  return { slug, name, icon };
}

// HORD-25: the body a new row in this table starts with. Empty means none.
export async function setTemplate(args: { collection?: string; template?: string }, who: Actor) {
  const c = await getCollection(String(args.collection ?? ""));
  const template = String(args.template ?? "");
  if (template.length > 20000) throw new HordError("A template is 20,000 characters at most.");
  await sql`update hord.collections set template = ${template}, updated_at = now() where id = ${c.id}`;
  await logEvent(who, "collection_template", null, c.id);
  return { collection: c.slug, template };
}
