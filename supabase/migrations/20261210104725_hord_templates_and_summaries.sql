-- HORD-25 and HORD-26: a table's default body for new rows, and an area's one-line summary for its home card.
-- Both start empty; nothing existing changes. Approved by Keith, 10 Dec 2026.
alter table hord.collections add column if not exists template text not null default '';
alter table hord.areas add column if not exists summary text not null default '';
