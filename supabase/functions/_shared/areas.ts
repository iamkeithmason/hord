// An area's index card (HORD-26, step 2): 26 weeks of activity, one count a day, and what changed most recently.
// Read only. Kept apart from store.ts, which hord-mcp shares, so the MCP server needn't change for it.
import { getArea, sql } from "./store.ts";

export async function areaIndex(args: { area?: string }) {
  const a = await getArea(String(args.area ?? ""));
  // A record belongs to the area when it is a page there or a row of one of its tables.
  const days = await sql`
    with cols as (select id from hord.collections where area_id = ${a.id}),
    mine as (select id from hord.records where area_id = ${a.id} or collection_id in (select id from cols))
    select to_char((e.at at time zone 'Europe/London')::date, 'YYYY-MM-DD') as day, count(*)::int as n
    from hord.events e
    where e.at > now() - interval '183 days'
      and (e.record_id in (select id from mine) or e.collection_id in (select id from cols))
      and e.action <> 'summary_write' -- Claude's summaries aren't Keith's activity (HORD-104)
    group by 1 order by 1`;
  const recent = await sql`
    select r.id, r.title, r.icon, r.collection_id, c.name as col_name, c.icon as col_icon, r.updated_at
    from hord.records r left join hord.collections c on c.id = r.collection_id
    where r.area_id = ${a.id} or c.area_id = ${a.id}
    order by r.updated_at desc limit 6`;
  const [{ summary }] = await sql`select summary from hord.areas where id = ${a.id}`;
  return {
    area: a.slug,
    summary,
    activity: Object.fromEntries(days.map((d: any) => [d.day, d.n])),
    recent: recent.map((r: any) => ({
      id: r.id, title: r.title, kind: r.collection_id ? "record" : "page", icon: r.collection_id ? r.col_icon : r.icon ?? null,
      where: r.col_name ?? null, updated_at: new Date(r.updated_at).toISOString(),
    })),
  };
}
