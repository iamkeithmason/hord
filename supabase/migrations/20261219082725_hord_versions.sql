-- HORD-113 (Keith, 18 Dec 2026): a page or row keeps its earlier versions, so an overwrite (by Keith, or a Claude
-- session through MCP) can be undone from a History menu. When a record's title or body changes, the text it had
-- is kept here, at most once every 10 minutes while writing, and only the last 50 per record. No link to
-- hord.records, so a record sent to the bin and restored keeps its history.
create table hord.versions (
  id bigint generated always as identity primary key,
  record_id uuid not null,
  title text not null default '',
  body text,
  saved_at timestamptz not null default now()
);
create index versions_record on hord.versions (record_id, saved_at desc);
alter table hord.versions enable row level security;

create or replace function hord.keep_version() returns trigger
language plpgsql security definer set search_path = hord, pg_temp as $$
begin
  if new.title is not distinct from old.title and new.body is not distinct from old.body then return new; end if;
  -- One version per stretch of writing: the text as it stood before the first save in a 10 minute spell.
  if exists (select 1 from hord.versions v where v.record_id = old.id and v.saved_at > now() - interval '10 minutes') then return new; end if;
  insert into hord.versions (record_id, title, body) values (old.id, coalesce(old.title, ''), old.body);
  delete from hord.versions v where v.record_id = old.id and v.id not in
    (select id from hord.versions w where w.record_id = old.id order by w.saved_at desc, w.id desc limit 50);
  return new;
end $$;

create trigger records_keep_version before update of title, body on hord.records
  for each row execute function hord.keep_version();
