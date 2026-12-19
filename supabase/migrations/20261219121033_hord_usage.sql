-- HORD-122 (Keith, 19 Dec 2026, "All of Hord"): log how Keith and Claude use Hord, to inform what to build next.
-- Names and ids only: which screen, which button or menu (its element id), which MCP tool, how long it took and
-- whether it worked. Never titles, bodies, search words or values. hord.events still logs every write and MCP read;
-- this adds what the screens are used for and how Claude's tool calls go.
create table hord.usage (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  via text not null check (via in ('app', 'mcp')),
  device text check (device in ('computer', 'phone')),
  session text check (session ~ '^[A-Za-z0-9._ -]{1,40}$'), -- a random id per app tab, or the MCP client's name
  event text not null check (event ~ '^[a-z_]{1,40}$'),     -- screen, click, search, error, or a tool name
  collection_id uuid,
  record_id uuid,
  detail jsonb check (detail is null or pg_column_size(detail) < 600)
);
create index usage_at on hord.usage (at desc);
alter table hord.usage enable row level security;

-- A weekly page in the Hord area, "Hord usage", written by the database itself (no model calls): this week against
-- the week before. It also drops usage lines older than 400 days.
create or replace function hord.write_usage_page() returns void
language plpgsql security definer set search_path = hord, pg_temp as $$
declare md text; pid uuid;
  now7 timestamptz := now() - interval '7 days'; now14 timestamptz := now() - interval '14 days';
begin
  delete from hord.usage where at < now() - interval '400 days';

  md := '_Written each Monday morning by the database, from what Hord logs: names and counts only, never what was written or searched for. '
     || 'Last 7 days, with the 7 days before beside them._' || E'\n\n';

  md := md || E'## At a glance\n\n| | Last 7 days | 7 days before |\n|:-|-:|-:|\n' || (
    select string_agg(format('| %s | %s | %s |', label, a, b), E'\n' order by ord) from (
      select 1 ord, 'Times you opened Hord' label,
        count(distinct session) filter (where at >= now7) a, count(distinct session) filter (where at < now7) b
        from hord.usage where via = 'app' and at >= now14
      union all select 2, 'On a phone', count(distinct session) filter (where at >= now7 and device = 'phone'),
        count(distinct session) filter (where at < now7 and device = 'phone') from hord.usage where via = 'app' and at >= now14
      union all select 3, 'Screens opened', count(*) filter (where at >= now7), count(*) filter (where at < now7)
        from hord.usage where via = 'app' and event = 'screen' and at >= now14
      union all select 4, 'Your edits', count(*) filter (where at >= now7), count(*) filter (where at < now7)
        from hord.events where via = 'app' and at >= now14
      union all select 5, 'Claude''s tool calls', count(*) filter (where at >= now7), count(*) filter (where at < now7)
        from hord.usage where via = 'mcp' and at >= now14
      union all select 6, 'Claude''s edits', count(*) filter (where at >= now7), count(*) filter (where at < now7)
        from hord.events where via = 'mcp' and action not in ('list_areas', 'list_collections', 'fetch', 'query', 'search') and at >= now14
      union all select 7, 'Errors you saw', count(*) filter (where at >= now7), count(*) filter (where at < now7)
        from hord.usage where via = 'app' and event = 'error' and at >= now14
    ) t);

  md := md || E'\n\n## Screens you opened\n\n| Screen | Last 7 days | 7 days before |\n|:-|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s |', k, a, b), E'\n' order by a desc, k) from (
      select detail->>'screen' k, count(*) filter (where at >= now7) a, count(*) filter (where at < now7) b
      from hord.usage where via = 'app' and event = 'screen' and at >= now14 group by 1) t), '| Nothing yet | | |');

  md := md || E'\n\n## Buttons and menus you used\n\nBy the control''s name in the app, most used first (top 30).\n\n| Control | Last 7 days | 7 days before |\n|:-|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s |', k, a, b), E'\n' order by a desc, k) from (
      select detail->>'id' k, count(*) filter (where at >= now7) a, count(*) filter (where at < now7) b
      from hord.usage where via = 'app' and event = 'click' and at >= now14 group by 1 order by 2 desc limit 30) t), '| Nothing yet | | |');

  md := md || E'\n\n## Your edits, by kind\n\n| Edit | Last 7 days | 7 days before |\n|:-|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s |', k, a, b), E'\n' order by a desc, k) from (
      select action k, count(*) filter (where at >= now7) a, count(*) filter (where at < now7) b
      from hord.events where via = 'app' and at >= now14 group by 1) t), '| Nothing yet | | |');

  md := md || E'\n\n## Claude''s tools\n\n| Tool | Calls | Failed | Typical time | 7 days before |\n|:-|-:|-:|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s | %s ms | %s |', k, a, f, ms, b), E'\n' order by a desc, k) from (
      select event k, count(*) filter (where at >= now7) a,
        count(*) filter (where at >= now7 and detail->>'ok' = 'false') f,
        coalesce(round(percentile_cont(0.5) within group (order by (detail->>'ms')::numeric) filter (where at >= now7)), 0) ms,
        count(*) filter (where at < now7) b
      from hord.usage where via = 'mcp' and at >= now14 group by 1) t), '| Nothing yet | | | | |');

  md := md || E'\n\n## Where Claude''s calls came from\n\n| Client | Last 7 days | 7 days before |\n|:-|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s |', k, a, b), E'\n' order by a desc, k) from (
      select coalesce(session, 'unknown') k, count(*) filter (where at >= now7) a, count(*) filter (where at < now7) b
      from hord.usage where via = 'mcp' and at >= now14 group by 1) t), '| Nothing yet | | |');

  md := md || E'\n\n## Tables touched most\n\nBy you and Claude together, reads and edits (top 15).\n\n| Table | You | Claude |\n|:-|-:|-:|\n' || coalesce((
    select string_agg(format('| %s | %s | %s |', c.name, t.you, t.claude), E'\n' order by t.you + t.claude desc, c.name) from (
      select collection_id, count(*) filter (where via = 'app') you, count(*) filter (where via = 'mcp') claude from (
        select coalesce(x.collection_id, c2.id) collection_id, x.via from hord.usage x left join hord.collections c2 on c2.slug = x.detail->>'table'
          where x.at >= now7 and coalesce(x.collection_id, c2.id) is not null
        union all select collection_id, via from hord.events where at >= now7 and collection_id is not null) u
      group by 1 order by count(*) desc limit 15) t join hord.collections c on c.id = t.collection_id), '| Nothing yet | | |');

  select id into pid from hord.records where source_ref = 'hord:usage-summary' and collection_id is null;
  if pid is null then
    insert into hord.records (collection_id, title, body, area_id, source_ref)
      values (null, 'Hord usage', md, (select id from hord.areas where slug = 'hord'), 'hord:usage-summary');
  else
    update hord.records set body = md, updated_at = now() where id = pid;
  end if;
end $$;
revoke all on function hord.write_usage_page() from public, anon, authenticated;

-- Mondays at 06:00 UTC, before the Monday clerk's briefing. (pg_cron's job list sits outside the hord schema;
-- this one job is Hord's own.)
select cron.schedule('hord-usage-page', '0 6 * * 1', 'select hord.write_usage_page()');
