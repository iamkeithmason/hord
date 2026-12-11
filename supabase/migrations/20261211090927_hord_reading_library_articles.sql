-- Reading library takes the Notion "Articles" database (Keith, 11 Dec 2026): two columns carried over from Notion
-- (Commonplace tickbox, Notion link) before the time columns, a Poem kind for the verse he saved, and a first set of topics.
update hord.collections c set schema = (
  select coalesce(jsonb_agg(p order by ord) filter (where p->>'type' not in ('created_time', 'last_edited_time')), '[]'::jsonb)
    || '[{"key": "commonplace", "name": "Commonplace", "type": "checkbox"},
         {"key": "notion_link", "name": "Notion link", "type": "url"}]'::jsonb
    || coalesce(jsonb_agg(p order by ord) filter (where p->>'type' in ('created_time', 'last_edited_time')), '[]'::jsonb)
  from (
    select case
      when p->>'key' = 'kind' then jsonb_set(p, '{options}', (p->'options') || '[{"name": "Poem"}]'::jsonb)
      when p->>'key' = 'topics' then jsonb_set(p, '{options}', '[
        {"name": "AI and design"}, {"name": "AI prompting"}, {"name": "Education"}, {"name": "Civilisation"},
        {"name": "Myth and fantasy"}, {"name": "Faith"}, {"name": "Poetry and classics"}, {"name": "Family"},
        {"name": "Life and habits"}]'::jsonb)
      else p end as p, ord
    from jsonb_array_elements(c.schema) with ordinality as e(p, ord)
  ) s
)
where c.slug = 'reading-library' and not c.schema @> '[{"key": "commonplace"}]';

update hord.views set config = jsonb_set(config, '{columns}', '["title", "author", "kind", "topics", "commonplace", "saved"]'::jsonb)
where name = 'All' and collection_id = (select id from hord.collections where slug = 'reading-library');
