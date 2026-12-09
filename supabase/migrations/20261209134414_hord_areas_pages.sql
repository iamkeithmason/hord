-- Hord: areas and standalone pages (Pages and design session, 9 Dec 2026). Applied 9 Dec 2026.
-- Areas are Keith's domains (the drawer and sidebar). A table (collection) may sit in an area.
-- A standalone page is a record with no collection: it sits in an area, optionally inside another page.
-- So search, fetch, update and /r/<id> links work the same for rows and pages. Nothing existing changes meaning.

create table hord.areas (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name text not null,
  icon text not null default 'stack' check (icon ~ '^[a-z0-9-]{1,40}$'),
  position int not null default 0,
  created_at timestamptz not null default now()
);
alter table hord.areas enable row level security;
revoke all on hord.areas from anon, authenticated;

alter table hord.collections
  add column area_id uuid references hord.areas(id) on delete set null,
  add column pinned boolean not null default false;

alter table hord.records
  alter column collection_id drop not null,
  add column area_id uuid references hord.areas(id) on delete restrict,
  add column parent_id uuid references hord.records(id) on delete restrict,
  add column pinned boolean not null default false,
  add constraint records_has_a_home check (collection_id is not null or area_id is not null),
  add constraint records_not_own_parent check (parent_id is distinct from id);
create index records_page_area_idx on hord.records (area_id) where collection_id is null;
create index records_parent_idx on hord.records (parent_id) where parent_id is not null;

insert into hord.areas (slug, name, icon, position) values
  ('work', 'Work', 'briefcase', 0),
  ('lurun', 'Lurûn', 'mountains', 1),
  ('paideia', 'Paideia', 'graduation-cap', 2),
  ('stromata', 'Stromata', 'books', 3),
  ('hopper', 'Hopper', 'bookmark-simple', 4),
  ('hord', 'Hord', 'diamond', 5),
  ('gift-product-wishlist', 'Gift & Product Wishlist', 'gift', 6),
  ('ai-design-watch', 'AI Design Watch', 'eye', 7),
  ('research-bank', 'Research Bank', 'archive', 8),
  ('coracle', 'Coracle', 'boat', 9);

-- Parked actions spans every project, so it sits outside the areas, pinned to the top.
update hord.collections set pinned = true where slug = 'parked-actions';
