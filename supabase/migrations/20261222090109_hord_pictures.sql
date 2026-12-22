-- HORD-134 (Keith, 22 Dec 2026): copies of saved pictures, so one isn't lost when its site goes. A record keeps the
-- picture's web address as before; the app shows Hord's copy only when that address fails, so Supabase egress stays low.
-- One line per address tried: bytes set means a copy is kept, reason says why there isn't one.
create table hord.pictures (
  id text primary key check (id ~ '^[0-9a-f]{64}$'), -- sha256 of the address, and the file's name in the bucket
  src text not null,
  type text,
  bytes integer check (bytes > 0),
  reason text,
  tried_at timestamptz not null default now(),
  check ((bytes is null) = (reason is not null))
);
alter table hord.pictures enable row level security;

-- The files. This bucket is the one thing Hord keeps outside its own schema. Private, with no policies: only the edge
-- functions read or write it, and the app gets a signed address for one file at a time.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hord-pictures', 'hord-pictures', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])
on conflict (id) do nothing;
