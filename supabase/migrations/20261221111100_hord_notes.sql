-- HORD-144 (Keith, 21 Dec 2026): review notes beside a page's or row's text. Claude (through MCP) or Keith (in the app)
-- leaves a note on a passage; it shows in the margin beside that passage. Keith and Claude can reply in a thread under
-- it. Resolving hides a thread; nothing is deleted through MCP. Like hord.versions there is no link to hord.records,
-- so a record sent to the bin and restored keeps its notes.
create table hord.notes (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null,
  parent_id uuid references hord.notes (id) on delete cascade, -- a reply sits under the note that opens its thread
  quote text check (quote is null or length(quote) between 1 and 500), -- the passage a thread opens on; null on replies
  body text not null check (length(body) between 1 and 5000),
  author text not null check (author in ('claude', 'keith')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((parent_id is null) = (quote is not null))
);
create index notes_record on hord.notes (record_id, created_at);
alter table hord.notes enable row level security;
