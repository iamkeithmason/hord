-- HORD-104 (Keith, 22 Dec 2026): a short summary and a suggested next step above a row's text, on the tables Keith
-- turns it on for. Hord writes each one through the Claude API after the text is saved. One is kept per row, with a
-- fingerprint of the text it was written from, so it is written again only when that text changes. Like hord.notes there
-- is no link to hord.records, so a row sent to the bin and restored keeps its summary.
alter table hord.collections add column summaries boolean not null default false;
create table hord.summaries (
  record_id uuid primary key,
  gist text check (length(gist) between 1 and 700),          -- null: read, and nothing worth summarising
  next_step text check (length(next_step) between 1 and 400), -- null: nothing to act on
  source_hash text not null,                                 -- md5 of the text it was written from
  hidden boolean not null default false,                     -- Keith put it away; it is not written again
  written_at timestamptz not null default now()
);
alter table hord.summaries enable row level security;

-- One line per call to the API, never the text: it holds the daily limit, stops two calls for one text, and says what
-- the calls cost.
create table hord.summary_calls (
  id bigint generated always as identity primary key,
  record_id uuid not null,
  source_hash text not null,
  at timestamptz not null default now(),
  outcome text check (outcome in ('written', 'skipped', 'unusable', 'service')), -- null: still running, or cut off
  detail text,
  tokens_in int,
  tokens_out int
);
create index summary_calls_at on hord.summary_calls (at);
create index summary_calls_record on hord.summary_calls (record_id, source_hash);
alter table hord.summary_calls enable row level security;
