-- HORD-68 (Keith, 14 Dec 2026): delete moves things to a bin you can restore from.
-- A deleted row, page (with the pages inside it) or table (with its views and rows) is copied here whole,
-- then removed from its own table, so every existing read stays as it is. Restoring puts the copy back
-- with its old ids and numbers. Nothing here is reachable through MCP, which keeps no delete.
create table hord.bin (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('row', 'page', 'table')),
  title text not null default '',
  area_id uuid references hord.areas(id) on delete set null,
  collection_id uuid,
  payload jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by text not null default 'keith'
);
create index bin_deleted_at on hord.bin (deleted_at desc);
alter table hord.bin enable row level security;
