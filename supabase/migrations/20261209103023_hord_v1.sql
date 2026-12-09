-- Hord v1: collections with typed properties, records, saved views, an event log and settings.
-- Lives in the shared Supabase project (ref hhfjfbuiuhhdhwhfwlpv) beside Hopper, in its own schema.
-- No table is exposed to the browser: the app talks only to hord-api, Claude only to hord-mcp.
-- Decision: properties are JSON on each record, checked in code against the collection's schema (docs/adr/001).

create schema if not exists hord;
revoke all on schema hord from anon, authenticated;

-- One row per database. schema = list of property definitions:
--   {key, name, type, options?: [{name, group?}]}
-- types: title, text, number, select, status, date, url, created_time, last_edited_time.
-- A status option's group is one of: todo, in_progress, complete.
create table hord.collections (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  description text not null default '',
  schema jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table hord.records (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references hord.collections(id) on delete restrict,
  title text not null check (length(title) between 1 and 500),
  props jsonb not null default '{}'::jsonb,
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  source_ref text,
  search_text text generated always as (
    lower(title || ' ' || coalesce(jsonb_path_query_array(props, 'strict $.*')::text, '') || ' ' || body)
  ) stored,
  unique (collection_id, source_ref)
);
create index records_collection_updated_idx on hord.records (collection_id, updated_at);
create index records_props_idx on hord.records using gin (props jsonb_path_ops);

-- Saved views. config: {columns?: [key], sort?: [{key, dir}], filter?: [...], group_by?: key}
create table hord.views (
  id uuid primary key default gen_random_uuid(),
  collection_id uuid not null references hord.collections(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('table', 'board')),
  config jsonb not null default '{}'::jsonb,
  position int not null default 0
);

-- One line per write: who made it and how. Also used for the MCP write cap.
create table hord.events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null check (actor in ('claude', 'keith', 'import')),
  via text not null check (via in ('mcp', 'app', 'import')),
  action text not null,
  record_id uuid,
  collection_id uuid,
  detail jsonb
);
create index events_at_idx on hord.events (at desc);

-- Key/value settings: owner_email, mcp_token_sha256, invoke_token_sha256.
create table hord.settings (
  key text primary key,
  value text not null
);

alter table hord.collections enable row level security;
alter table hord.records enable row level security;
alter table hord.views enable row level security;
alter table hord.events enable row level security;
alter table hord.settings enable row level security;
revoke all on all tables in schema hord from anon, authenticated;

-- The owner is the same person as Hopper's owner.
insert into hord.settings (key, value)
  select 'owner_email', value from hopper.settings where key = 'owner_email';

-- Tokens are made here, inside the database: the plain value goes only to Vault, settings keep its sha256.
-- To rotate one, run its block again.
do $$
declare
  t text;
  existing uuid;
  pair record;
begin
  for pair in select * from (values
      ('hord_mcp_token', 'mcp_token_sha256', 'Bearer token for the Hord MCP server (hord-mcp), for Claude Code.'),
      ('hord_invoke_token', 'invoke_token_sha256', 'Invoke token for hord-api import and tests (x-hord-token).')
    ) as v(secret, setting, note)
  loop
    t := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    select id into existing from vault.secrets where name = pair.secret;
    if existing is null then
      perform vault.create_secret(t, pair.secret, pair.note);
    else
      perform vault.update_secret(existing, t);
    end if;
    insert into hord.settings (key, value) values (pair.setting, encode(sha256(t::bytea), 'hex'))
      on conflict (key) do update set value = excluded.value;
  end loop;
end $$;

-- Parked actions: Keith's cross-project follow-ups, moving from Notion.
with c as (
  insert into hord.collections (slug, name, description, schema) values (
    'parked-actions',
    'Parked actions',
    'One inbox for actions across every Claude project that need coming back to. Phrase each Action as the next physical step.',
    '[
      {"key": "title", "name": "Action", "type": "title"},
      {"key": "project", "name": "Project", "type": "select", "options": [
        {"name": "Consultancy"}, {"name": "Job Search"}, {"name": "Portfolio"}, {"name": "Paideia"},
        {"name": "Lurûn"}, {"name": "Stromata"}, {"name": "Pilgrimage"}, {"name": "Personal domain"},
        {"name": "Latin"}, {"name": "Home & family"}, {"name": "Coracle"}, {"name": "Hopper"},
        {"name": "Hord"}, {"name": "Other"}]},
      {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Parked", "group": "todo"}, {"name": "Doing", "group": "in_progress"},
        {"name": "Waiting", "group": "in_progress"}, {"name": "Done", "group": "complete"},
        {"name": "Dropped", "group": "complete"}]},
      {"key": "waiting_on", "name": "Waiting on", "type": "text"},
      {"key": "resume_note", "name": "Resume note", "type": "text"},
      {"key": "chat_link", "name": "Chat link", "type": "url"},
      {"key": "due", "name": "Due", "type": "date"},
      {"key": "pomodoros", "name": "Pomodoros", "type": "number"},
      {"key": "kickoff_prompt", "name": "Kick-off prompt", "type": "text"},
      {"key": "created_at", "name": "Parked on", "type": "created_time"},
      {"key": "updated_at", "name": "Last touched", "type": "last_edited_time"},
      {"key": "notion_link", "name": "Notion link", "type": "url"}
    ]'::jsonb)
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('Open', 'table', '{"columns": ["title", "project", "status", "due", "updated_at"], "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "due", "dir": "asc"}, {"key": "updated_at", "dir": "asc"}], "group_by": "status"}', 0),
  ('Board', 'board', '{"filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "updated_at", "dir": "asc"}], "group_by": "status"}', 1)
) as v(name, kind, config, position);

-- Scratch: a throwaway collection for tests, so they never touch real rows.
insert into hord.collections (slug, name, description, schema) values (
  'scratch',
  'Scratch',
  'Test rows only. Safe to empty at any time.',
  '[
    {"key": "title", "name": "Title", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [
      {"name": "Open", "group": "todo"}, {"name": "Doing", "group": "in_progress"}, {"name": "Done", "group": "complete"}]},
    {"key": "tag", "name": "Tag", "type": "select", "options": [{"name": "Alpha"}, {"name": "Beta"}]},
    {"key": "note", "name": "Note", "type": "text"},
    {"key": "link", "name": "Link", "type": "url"},
    {"key": "due", "name": "Due", "type": "date"},
    {"key": "n", "name": "Number", "type": "number"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Edited", "type": "last_edited_time"}
  ]'::jsonb);
