-- Short ids and worked-out ICE scores (Hord backlog items "Short auto IDs for rows" and "Formula or computed number properties").
-- 1) Every row in a table gets a number, counted per table in the order rows were kept. Pages (no table) get none.
alter table hord.records add column num int;
update hord.records r set num = x.n
  from (select id, row_number() over (partition by collection_id order by created_at, id) as n
        from hord.records where collection_id is not null) x
  where r.id = x.id;
create unique index records_collection_num on hord.records (collection_id, num) where collection_id is not null;

-- New rows take the next number in their table; the lock keeps two at once from taking the same one.
create or replace function hord.number_record() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.collection_id is not null and new.num is null then
    perform pg_advisory_xact_lock(hashtext('hord.records.num:' || new.collection_id::text));
    select coalesce(max(num), 0) + 1 into new.num from hord.records where collection_id = new.collection_id;
  end if;
  return new;
end $$;
create trigger records_number before insert on hord.records for each row execute function hord.number_record();
revoke all on function hord.number_record() from public, anon, authenticated;

-- 2) The Hord backlog shows its ids as HORD-n, and ICE Score is worked out from Impact, Confidence and Ease.
update hord.collections set schema = (
  select jsonb_agg(case when p->>'key' = 'ice'
    then '{"key": "ice", "name": "ICE Score", "type": "product", "of": ["impact", "confidence", "ease"]}'::jsonb else p end order by i)
  from jsonb_array_elements(schema) with ordinality as e(p, i)
) || '[{"key": "id", "name": "ID", "type": "unique_id", "prefix": "HORD"}]'::jsonb, updated_at = now()
where slug = 'hord-backlog';
update hord.records set props = props - 'ice'
  where collection_id = (select id from hord.collections where slug = 'hord-backlog');
update hord.views set config = jsonb_set(config, '{columns}', '["id", "title", "status", "area", "ice", "hands_off", "updated_at"]')
  where name = 'Open' and collection_id = (select id from hord.collections where slug = 'hord-backlog');
