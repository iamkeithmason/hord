-- HORD-26 (frame I): Keith's answers to suggested shelves on home. A shelf is a rule ("mentions:Mil Beluir");
-- Keep puts it among the kept shelves, Hide stops it being suggested. Approved by Keith, 10 Dec 2026.
create table if not exists hord.shelves (
  rule text primary key,
  state text not null check (state in ('kept', 'hidden')),
  created_at timestamptz not null default now()
);
alter table hord.shelves enable row level security;
