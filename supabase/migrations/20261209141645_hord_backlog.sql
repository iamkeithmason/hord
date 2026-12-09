-- Hord backlog: a table in the Hord area, patterned on the Hopper and Paideia feature backlogs.
-- ICE Score is a plain number (Impact x Confidence x Ease), set by whoever writes the row: Hord has no formulas yet.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'hord-backlog', 'Hord backlog',
    'Everything planned for Hord, ICE-scored. ICE Score = Impact x Confidence x Ease, set when a row is written.',
    'list-checks', a.id, '[
      {"key": "title", "name": "Feature", "type": "title"},
      {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Idea", "group": "todo"}, {"name": "Under Consideration", "group": "todo"}, {"name": "Planned", "group": "todo"},
        {"name": "Building", "group": "in_progress"}, {"name": "Awaiting Testing", "group": "in_progress"},
        {"name": "Built", "group": "complete"}, {"name": "Rejected", "group": "complete"}]},
      {"key": "area", "name": "Area", "type": "select", "options": [
        {"name": "App"}, {"name": "Pages and areas"}, {"name": "Connector"}, {"name": "Data and import"},
        {"name": "Design"}, {"name": "Infrastructure"}]},
      {"key": "hands_off", "name": "Hands-off", "type": "select", "options": [
        {"name": "Runs unattended"}, {"name": "Needs a pop-up"}, {"name": "Needs Keith"}]},
      {"key": "ice", "name": "ICE Score", "type": "number"},
      {"key": "impact", "name": "Impact", "type": "number"},
      {"key": "confidence", "name": "Confidence", "type": "number"},
      {"key": "ease", "name": "Ease", "type": "number"},
      {"key": "summary", "name": "Summary", "type": "text"},
      {"key": "implementation", "name": "Implementation Suggestion", "type": "text"},
      {"key": "notes", "name": "Notes", "type": "text"},
      {"key": "created_at", "name": "Logged", "type": "created_time"},
      {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
    ]'::jsonb
  from hord.areas a where a.slug = 'hord'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('Open', 'table', '{"columns": ["title", "status", "area", "ice", "hands_off", "updated_at"], "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": "status"}', 0),
  ('Board', 'board', '{"filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": "status"}', 1)
) as v(name, kind, config, position);
