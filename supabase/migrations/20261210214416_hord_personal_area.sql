-- A Personal area (Keith, 10 Dec 2026): the empty seeded "Gift & Product Wishlist" area becomes Personal,
-- and gains three tables: Reading library, Gift wishlist and Gift profiles. Quotes moves in separately (MCP move).
update hord.areas set slug = 'personal', name = 'Personal', icon = 'house'
where slug = 'gift-product-wishlist';

-- Reading library: articles, essays, video transcripts and book pages. The text sits in each row's page.
-- Rows that come from Hopper carry source_ref hopper:<note id>, so a re-sync skips what is already in.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'reading-library', 'Reading library',
    'Articles, essays, video transcripts and book pages worth keeping. The full text sits in each row''s page; Hopper note links back to where it was captured.',
    'book-open', a.id, '[
      {"key": "title", "name": "Title", "type": "title"},
      {"key": "author", "name": "Author", "type": "text"},
      {"key": "kind", "name": "Kind", "type": "select", "options": [
        {"name": "Article"}, {"name": "Essay"}, {"name": "Video transcript"}, {"name": "Book pages"}, {"name": "Book"}, {"name": "Podcast"}]},
      {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Unread", "group": "todo"}, {"name": "Reading", "group": "in_progress"},
        {"name": "Read", "group": "complete"}, {"name": "Reread regularly", "group": "complete"}]},
      {"key": "topics", "name": "Topics", "type": "multi_select", "options": []},
      {"key": "source_url", "name": "Source", "type": "url"},
      {"key": "hopper", "name": "Hopper note", "type": "url"},
      {"key": "takeaway", "name": "Key takeaway", "type": "text"},
      {"key": "saved", "name": "Saved", "type": "date"},
      {"key": "created_at", "name": "Added", "type": "created_time"},
      {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
    ]'::jsonb
  from hord.areas a where a.slug = 'personal'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('All', 'table', '{"columns": ["title", "author", "kind", "status", "saved"], "sort": [{"key": "saved", "dir": "desc"}]}', 0),
  ('By kind', 'table', '{"columns": ["title", "author", "status", "saved"], "sort": [{"key": "saved", "dir": "desc"}], "group_by": "kind"}', 1),
  ('Reading', 'board', '{"group_by": "status", "sort": [{"key": "saved", "dir": "desc"}]}', 2)
) as v(name, kind, config, position);

-- Gift wishlist: shaped on the Notion "Gift & Product Wishlist" database it replaces.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'gift-wishlist', 'Gift wishlist',
    'Gifts to give and things Keith wants. For says who it is for; Recipient names them. Copied from the Notion Gift & Product Wishlist.',
    'gift', a.id, '[
      {"key": "title", "name": "Item", "type": "title"},
      {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Idea", "group": "todo"}, {"name": "Want", "group": "todo"}, {"name": "Considering", "group": "todo"},
        {"name": "Ordered", "group": "in_progress"},
        {"name": "Received", "group": "complete"}, {"name": "Gifted", "group": "complete"}]},
      {"key": "for", "name": "For", "type": "select", "options": [{"name": "Me"}, {"name": "Someone else"}]},
      {"key": "recipient", "name": "Recipient", "type": "text"},
      {"key": "occasion", "name": "Occasion", "type": "select", "options": [
        {"name": "Birthday"}, {"name": "Christmas"}, {"name": "Anniversary"}, {"name": "Just because"}, {"name": "Other"}]},
      {"key": "priority", "name": "Priority", "type": "select", "options": [{"name": "High"}, {"name": "Medium"}, {"name": "Low"}]},
      {"key": "price", "name": "Price", "type": "number"},
      {"key": "price_range", "name": "Price range", "type": "select", "options": [
        {"name": "Under £15"}, {"name": "£15–40"}, {"name": "£40+"}]},
      {"key": "category", "name": "Category", "type": "multi_select", "options": [
        {"name": "Art"}, {"name": "Books"}, {"name": "Wellbeing"}, {"name": "Stationery"}, {"name": "Clothing"},
        {"name": "Kitchen"}, {"name": "Photography"}, {"name": "Jewellery"}, {"name": "Other"}]},
      {"key": "needed_by", "name": "Needed by", "type": "date"},
      {"key": "purchased", "name": "Purchased", "type": "checkbox"},
      {"key": "link", "name": "Link", "type": "url"},
      {"key": "notes", "name": "Notes", "type": "text"},
      {"key": "added", "name": "Added", "type": "date"},
      {"key": "created_at", "name": "Logged", "type": "created_time"},
      {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
    ]'::jsonb
  from hord.areas a where a.slug = 'personal'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('Open', 'table', '{"columns": ["title", "for", "recipient", "occasion", "status", "priority", "price", "needed_by", "link"], "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "added", "dir": "desc"}]}', 0),
  ('By status', 'board', '{"group_by": "status", "sort": [{"key": "added", "dir": "desc"}]}', 1),
  ('Christmas', 'table', '{"columns": ["title", "for", "recipient", "price", "status", "link"], "filter": [{"key": "occasion", "op": "is", "value": "Christmas"}, {"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "price", "dir": "asc"}]}', 2),
  ('Given', 'table', '{"columns": ["title", "recipient", "occasion", "price", "added"], "filter": [{"key": "status", "op": "is", "value": "Gifted"}], "sort": [{"key": "added", "dir": "desc"}]}', 3)
) as v(name, kind, config, position);

-- Gift profiles: one row per person; the profile itself is the row's page.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'gift-profiles', 'Gift profiles',
    'One row per person Keith buys for. The profile (taste, sizes, what works, gift history, observations) is the row''s page.',
    'heart', a.id, '[
      {"key": "title", "name": "Person", "type": "title"},
      {"key": "relationship", "name": "Relationship", "type": "text"},
      {"key": "birthday", "name": "Birthday", "type": "text"},
      {"key": "reviewed", "name": "Last reviewed", "type": "date"},
      {"key": "created_at", "name": "Added", "type": "created_time"},
      {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
    ]'::jsonb
  from hord.areas a where a.slug = 'personal'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, 'All', 'table', '{"columns": ["title", "relationship", "birthday", "reviewed"]}'::jsonb, 0 from c;
