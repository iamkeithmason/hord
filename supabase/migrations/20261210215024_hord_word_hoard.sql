-- The Word-Hoard (Keith, 10 Dec 2026): the Lurûn reading plan moves from Notion into its own table in the Lurûn area,
-- with its Notion columns kept. Rows carry source_ref notion:<page id>.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'word-hoard', 'The Word-Hoard',
    'Reading plan and reference library of texts that model the writing style, worldbuilding and mythic imagination of the Lurûn Chronicle. Copied from the Notion Word-Hoard, 10 Dec 2026.',
    'scroll', a.id, $s$[
      {"key": "title", "name": "Title", "type": "title"},
      {"key": "author", "name": "Author / Tradition", "type": "text"},
      {"key": "type", "name": "Type", "type": "select", "options": [
        {"name": "Primary Myth & Saga"}, {"name": "Epic Poetry"}, {"name": "Elegy & Lyric"}, {"name": "Chronicle & Annal"},
        {"name": "Scripture & Liturgy"}, {"name": "Modern Fiction"}, {"name": "Scholarship & Criticism"},
        {"name": "Reference — Language"}, {"name": "Reference — Material Culture"}, {"name": "Reference — Landscape & Ecology"}]},
      {"key": "priority", "name": "Priority", "type": "select", "options": [{"name": "1 - Now"}, {"name": "2 - Next"}, {"name": "3 - Later"}]},
      {"key": "status", "name": "Reading status", "type": "status", "options": [
        {"name": "Unread", "group": "todo"}, {"name": "Reading", "group": "in_progress"},
        {"name": "Read", "group": "complete"}, {"name": "Reread Regularly", "group": "complete"}]},
      {"key": "mode", "name": "Reading mode", "type": "select", "options": [
        {"name": "Cover-to-cover"}, {"name": "Dip / Anthology"}, {"name": "Reference-only"}, {"name": "Read Aloud"}]},
      {"key": "owned", "name": "Owned?", "type": "select", "options": [{"name": "Owned"}, {"name": "To Acquire"}, {"name": "Free Online"}]},
      {"key": "edition", "name": "Edition / Source", "type": "text"},
      {"key": "craft_lore", "name": "Craft Lore", "type": "multi_select", "options": [
        {"name": "Chronicle Voice"}, {"name": "Kenning & Compound"}, {"name": "Elegiac Register"}, {"name": "Dóm & Fame-Speech"},
        {"name": "Sacred Speech & Liturgy"}, {"name": "Genealogy & Lineage"}, {"name": "Battle Record"}, {"name": "Mythic Cosmology"},
        {"name": "Material Culture"}, {"name": "Landscape & Ecology"}, {"name": "Narrative Theology"}, {"name": "Oral-Formulaic Craft"},
        {"name": "Exteriority (saga-stance)"}, {"name": "Summary-to-Scene Balance"}]},
      {"key": "ages", "name": "Age Resonance", "type": "multi_select", "options": [
        {"name": "First Age"}, {"name": "Second Age"}, {"name": "Third Age"}, {"name": "Fourth Age"},
        {"name": "Fifth Age"}, {"name": "Sixth Age"}, {"name": "Seventh Age"}]},
      {"key": "application", "name": "Chronicle Application", "type": "multi_select", "options": [
        {"name": "Chronicler's Voice"}, {"name": "Oath-Songs / Dath Ken"}, {"name": "Conlang"}, {"name": "Ritual Design"},
        {"name": "Age Structure"}, {"name": "Miralath & Bestiary"}, {"name": "World Bible"}, {"name": "First Age Rewrite"},
        {"name": "Second Age Rewrite"}]},
      {"key": "rhythm", "name": "Rhythm marker", "type": "checkbox"},
      {"key": "takeaway", "name": "Key Takeaway", "type": "text"},
      {"key": "note", "name": "Note", "type": "text"},
      {"key": "created_at", "name": "Added", "type": "created_time"},
      {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
    ]$s$::jsonb
  from hord.areas a where a.slug = 'lurun'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('All', 'table', '{"columns": ["title", "author", "type", "priority", "status", "owned"], "sort": [{"key": "priority", "dir": "asc"}]}', 0),
  ('The Whetstone (Now)', 'table', '{"columns": ["title", "craft_lore", "status", "mode", "owned", "edition"], "filter": [{"key": "priority", "op": "is", "value": "1 - Now"}], "sort": [{"key": "status", "dir": "asc"}]}', 1),
  ('Reading', 'board', '{"group_by": "status", "sort": [{"key": "priority", "dir": "asc"}]}', 2),
  ('To acquire', 'table', '{"columns": ["title", "priority", "edition"], "filter": [{"key": "owned", "op": "is", "value": "To Acquire"}], "sort": [{"key": "priority", "dir": "asc"}]}', 3),
  ('Rhythm markers', 'table', '{"columns": ["title", "author", "edition"], "filter": [{"key": "rhythm", "op": "is", "value": true}]}', 4)
) as v(name, kind, config, position);
