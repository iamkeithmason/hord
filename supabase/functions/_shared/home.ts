// Home (HORD-26 step 3, frame I as Keith updated it on 10 Dec): the areas with their summaries and counts, then shelves
// (Pinned, Drafts left unfinished, names several pages share, kept or suggested), then everything by recent change.
// Read only, apart from Keep and Hide on a suggested shelf, an area's summary, a new area and a table's row template.
// Kept apart from store.ts, which hord-mcp shares, so the MCP server needn't change for it.
import { fold, HordError, newSlug } from "./model.ts";
import { Actor, getArea, getCollection, logEvent, sql } from "./store.ts";
import { cardImage, cardText, leadWithQuote, mentionTitle, parseShelf, pickShelves, sharedNames } from "./shelves.ts";

const HIDDEN_AREAS = ["scratch"];
// The Scratch table holds test rows and sits outside every area, so it is hidden by its own slug too (Keith, 10 Dec).
const HIDDEN_TABLES = ["scratch"];
const SHELF = 12; // cards on a shelf at home; See all shows up to 100

export interface Item {
  kind: "page" | "row" | "table"; id: string; title: string; excerpt: string; where: string | null; icon: string | null; updated_at: string;
  rows?: number; new_today?: number; row_titles?: string[];
  area?: string | null; change?: string; // Recent only: the area's slug, for its gem, and what the change was
  image?: string | null; // Keith (21 Dec): the card's picture, when it has one
}

const iso = (d: unknown) => new Date(d as string).toISOString();

function item(r: any): Item {
  return {
    kind: r.collection_id ? "row" : "page", id: r.id, ...cardText(r.title, r.body ?? ""),
    where: r.col_name ?? r.area_name ?? null, icon: r.collection_id ? r.col_icon ?? null : r.icon ?? null, updated_at: iso(r.updated_at),
    image: cardImage(r.body ?? "", r.props, r.col_schema),
  };
}

// Records as cards: a page or row with where it lives. Hidden areas and tables (Scratch) never show on home.
const cards = (where: any, limit: number) => sql`
  select r.id, r.title, r.body, r.icon, r.collection_id, r.updated_at, r.props, c.schema as col_schema, c.name as col_name, c.icon as col_icon, a.name as area_name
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
    row_titles: titles.filter((t: any) => t.collection_id === c.id).map((t: any) => leadWithQuote(t.title)),
  }));
}

type HomeShelf = { key: string; title: string; kind: "kept" | "suggested"; items: Item[]; total: number };

// quick leaves the suggested shelves out: working them out reads 1,500 texts, so the app asks for them on their own once
// home is showing (2 Jan 2027). Without it home answers whole, as before.
export async function home(args: { quick?: boolean } = {}) {
  const answers = stored();
  const [areas, kept, more, latest] = await Promise.all([homeAreas(), answers.then(keptShelves),
    args.quick === true ? [] : answers.then(suggested), recent()]);
  return { areas, shelves: [...kept, ...more], recent: latest };
}

const homeAreas = () => sql`
    select a.slug, a.summary,
      (select count(*)::int from hord.records r where r.area_id = a.id and r.collection_id is null) as pages,
      (select count(*)::int from hord.collections c where c.area_id = a.id) as tables
    from hord.areas a where a.slug <> all(${HIDDEN_AREAS}) order by a.position, a.name`;

async function keptShelves(answers: { rule: string; state: string }[]): Promise<HomeShelf[]> {
  const kept = answers.filter((x) => x.state === "kept").map((x) => x.rule);
  const keys = ["pinned", "drafts", ...kept].filter((key) => parseShelf(key));
  const read = await Promise.all(keys.map((key) => shelfItems(key, SHELF)));
  return keys.flatMap((key, i) => {
    const s = parseShelf(key)!, { items, total } = read[i];
    if (!items.length && key !== "pinned") return [];
    return [{ key, kind: "kept" as const, total, items,
      title: s.kind === "pinned" ? "Pinned" : s.kind === "drafts" ? "Drafts left unfinished" : `Pages that mention ${s.name}` }];
  });
}

export async function suggested(known?: { rule: string; state: string }[]): Promise<HomeShelf[]> {
  const answers = known ?? await stored();
  // Suggested: names shared by three or more recent pages and rows, not already kept or hidden. At most two at a time.
  const texts = await sql`select r.id, r.title, r.body, r.collection_id from hord.records r left join hord.collections c on c.id = r.collection_id
    left join hord.areas a on a.id = coalesce(r.area_id, c.area_id)
    where coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and coalesce(c.slug, '') <> all(${HIDDEN_TABLES}) order by r.updated_at desc limit 1500`;
  const skip = answers.map((x) => x.rule.replace(/^mentions:/, ""));
  // HORD-74: a name must reach more than one table (pages count as one), and near-twin shelves merge.
  const named = sharedNames(texts.map((t: any) => ({ id: t.id, text: `${leadWithQuote(t.title)}\n${leadWithQuote(t.body ?? "")}`, group: t.collection_id })), 3, skip, 2);
  return await Promise.all(pickShelves(named, 2).map(async (s) => {
    const key = `mentions:${s.name}`;
    const { items, total } = await shelfItems(key, SHELF);
    return { key, kind: "suggested" as const, title: mentionTitle(s.names), items, total };
  }));
}

// What a change was, in a word or two, from the event log's action.
function verb(action: string, n = 1): string {
  if (action === "create") return n > 1 ? `${n} rows added` : "added";
  if (action === "update") return n > 1 ? `${n} rows edited` : "edited";
  if (action === "create_page") return "written";
  if (action === "move" || action === "row_move") return "moved";
  if (action === "import") return "imported";
  if (action === "icon") return "new icon";
  if (action === "pin") return "pinned";
  if (action === "collection_create") return "made";
  if (action === "collection_template") return "template changed";
  if (action.startsWith("column_")) return "columns changed";
  if (action.startsWith("view_")) return "view changed";
  if (action.startsWith("option_")) return "options changed";
  return "changed";
}

const WRITES = ["create", "update", "create_page", "move", "row_move", "import", "icon", "pin", "collection_create", "collection_template"];

// Recent across the Hord (Keith, 10 Dec, 22:43): what was last touched, newest first, from the event log. A page or a
// row shows itself; a table shows itself when its columns or views changed. Three or more rows of one table touched back
// to back fold into that table's card, so a bulk edit or import doesn't fill the page. Each carries its area, for its gem.
async function recent(): Promise<Item[]> {
  const ev = await sql`
    with e as (
      select record_id, collection_id, action, at from hord.events
      where (record_id is not null or collection_id is not null)
        and (action = any(${WRITES}) or action like 'column_%' or action like 'view_%' or action like 'option_%')
      order by at desc limit 3000),
    last as (
      select distinct on (coalesce(record_id, collection_id)) record_id, collection_id, action, at
      from e order by coalesce(record_id, collection_id), at desc)
    select l.action, l.at, l.record_id, r.title as r_title, r.body, r.props as r_props, c.schema as c_schema, r.collection_id as r_col, r.icon as r_icon,
      c.slug as c_slug, c.name as c_name, c.icon as c_icon, a.slug as area, a.name as area_name
    from last l
      left join hord.records r on r.id = l.record_id
      left join hord.collections c on c.id = coalesce(r.collection_id, case when l.record_id is null then l.collection_id end)
      left join hord.areas a on a.id = coalesce(r.area_id, c.area_id)
    where (l.record_id is null or r.id is not null) and (l.record_id is not null or c.id is not null)
      and coalesce(a.slug, '') <> all(${HIDDEN_AREAS}) and coalesce(c.slug, '') <> all(${HIDDEN_TABLES})
    order by l.at desc limit 200`;
  // Runs of rows from one table, back to back in time, fold into that table's card when there are three or more.
  const runs: any[][] = [];
  for (const e of ev) {
    const last = runs[runs.length - 1];
    if (e.record_id && e.r_col && last?.[0].record_id && last[0].r_col && last[0].c_slug === e.c_slug) last.push(e);
    else runs.push([e]);
  }
  const out: Item[] = [];
  for (const run of runs) {
    const e = run[0];
    if (run.length >= 3) {
      const acts = new Set(run.map((x) => x.action));
      out.push({ kind: "table", id: e.c_slug, title: e.c_name, excerpt: "", where: e.area_name ?? null, icon: e.c_icon ?? null, updated_at: iso(e.at),
        area: e.area ?? null, change: acts.size === 1 ? verb(e.action, run.length) : `${run.length} rows changed`,
        row_titles: run.slice(0, 4).map((x) => leadWithQuote(x.r_title)) });
    } else for (const x of run) {
      out.push(x.record_id
        ? { kind: x.r_col ? "row" : "page", id: x.record_id, ...cardText(x.r_title, x.body ?? "", 160),
          where: x.r_col ? x.c_name : x.area_name ?? null, icon: x.r_col ? x.c_icon ?? null : x.r_icon ?? null, updated_at: iso(x.at),
          area: x.area ?? null, change: verb(x.action), image: cardImage(x.body ?? "", x.r_props, x.c_schema) }
        : { kind: "table", id: x.c_slug, title: x.c_name, excerpt: "", where: x.area_name ?? null, icon: x.c_icon ?? null, updated_at: iso(x.at),
          area: x.area ?? null, change: verb(x.action) });
    }
    if (out.length >= 24) break;
  }
  return out;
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
