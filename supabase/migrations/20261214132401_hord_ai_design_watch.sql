-- AI Design Watch (Keith, 14 Dec 2026, HORD-81): Notion's Essay Seeds and AI Design Watch – Signal Threads move into
-- their own tables in the AI Design Watch area, with the relation from a thread to its essay seeds rebuilt one way, as in
-- Notion. Rows are written through the MCP afterwards and carry source_ref notion:<page id>.
-- Notion's Status columns were selects; here they are status columns so open and closed can be asked for by group.
with c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'essay-seeds', 'Essay Seeds',
    'Fortnightly essay seed bank. A seed is a compressed claim or angle, not a topic. The discipline is to write the thesis in one sentence. Seeds that nag at you over weeks are the real ones. Moved from Notion''s Essay Seeds on 14 Dec 2026.',
    'lightbulb', a.id, $s$[
      {"key": "title", "name": "Title", "type": "title"},
      {"key": "thesis", "name": "Thesis", "type": "text", "description": "One sentence stating the actual claim. The discipline of writing this is what distinguishes a seed from a topic."},
      {"key": "angle", "name": "Angle", "type": "text", "description": "What makes this piece specifically yours rather than anyone's. Often harder than the thesis."},
      {"key": "status", "name": "Status", "type": "status", "options": [
        {"name": "Seed", "group": "todo"}, {"name": "Parked", "group": "todo"}, {"name": "Drafting", "group": "in_progress"},
        {"name": "Published", "group": "complete"}, {"name": "Killed", "group": "complete"}]},
      {"key": "strength", "name": "Strength", "type": "select", "description": "Your gut read on whether the thesis is sharp yet.",
        "options": [{"name": "Sharp"}, {"name": "Forming"}, {"name": "Vague"}]},
      {"key": "reach", "name": "Reach", "type": "select", "description": "Not a quality judgment, just how the piece would travel. Niche and personal pieces are often the best work.",
        "options": [{"name": "Resonant"}, {"name": "Niche"}, {"name": "Personal"}]},
      {"key": "vein", "name": "Vein", "type": "multi_select", "description": "Thematic strand. Useful for balancing the mix across a quarter.",
        "options": [{"name": "Craft"}, {"name": "Design"}, {"name": "Faith"}, {"name": "Place"}, {"name": "Worldbuilding"}, {"name": "Family"}, {"name": "In-between"}]},
      {"key": "lens", "name": "Lens", "type": "multi_select", "description": "Which reader the seed serves: designers and product peers, founders and owners, or both",
        "options": [{"name": "Design"}, {"name": "Founder"}]},
      {"key": "publish_by", "name": "Publish by", "type": "date", "description": "Target date for time-bound pieces, so they surface before they go stale"},
      {"key": "buyer_question", "name": "Buyer question", "type": "text", "description": "The question a founder or owner would actually ask that this post answers. Blank means peer content."},
      {"key": "notes", "name": "Notes", "type": "text", "description": "Freeform space for the seed-thought, fragments, sources, links."},
      {"key": "created_at", "name": "Created", "type": "created_time"},
      {"key": "updated_at", "name": "Last touched", "type": "last_edited_time"}
    ]$s$::jsonb
  from hord.areas a where a.slug = 'ai-design-watch'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('All', 'table', '{"columns": ["title", "thesis", "status", "strength", "reach", "vein", "lens", "publish_by"], "sort": [{"key": "updated_at", "dir": "desc"}]}', 0),
  ('By status', 'board', '{"group_by": "status", "sort": [{"key": "updated_at", "dir": "desc"}]}', 1)
) as v(name, kind, config, position);

with es as (select id from hord.collections where slug = 'essay-seeds'),
c as (
  insert into hord.collections (slug, name, description, icon, area_id, schema)
  select 'signal-threads', 'Signal Threads',
    'Running storylines tracked by the weekly AI-in-product-design watch. One row per thread, not per week. Each thread''s page body holds its dated log of what moved and when. Moved from Notion''s AI Design Watch – Signal Threads on 14 Dec 2026.',
    'chart-line', a.id, jsonb_build_array(
      '{"key": "title", "name": "Thread", "type": "title"}'::jsonb,
      '{"key": "status", "name": "Status", "type": "status", "description": "Live = moved in the last fortnight. Simmering = alive but quiet. Dormant = no movement in a month. Closed = resolved or died.", "options": [{"name": "Live", "group": "in_progress"}, {"name": "Simmering", "group": "in_progress"}, {"name": "Dormant", "group": "in_progress"}, {"name": "Closed", "group": "complete"}]}'::jsonb,
      '{"key": "strand", "name": "Strand", "type": "multi_select", "description": "Which part of the field this sits in.", "options": [{"name": "Tooling"}, {"name": "Practice & craft"}, {"name": "Discourse"}, {"name": "Research & data"}, {"name": "Org & hiring"}]}'::jsonb,
      '{"key": "first_seen", "name": "First seen", "type": "date", "description": "When the watch first opened this thread."}'::jsonb,
      '{"key": "last_moved", "name": "Last moved", "type": "date", "description": "Most recent week something genuinely new happened. Not the same as last checked."}'::jsonb,
      '{"key": "weeks_active", "name": "Weeks active", "type": "number", "description": "How many distinct weeks this thread has produced news. Duration is the signal a single week cannot give."}'::jsonb,
      '{"key": "current_read", "name": "Current read", "type": "text", "description": "One or two sentences: where this stands right now. Rewritten each time the thread moves, not appended."}'::jsonb,
      '{"key": "so_what", "name": "So what", "type": "text", "description": "Why this matters to Keith specifically: positioning, consultative work, or something worth a public response."}'::jsonb,
      jsonb_build_object('key', 'essay_seed', 'name', 'Essay seed', 'type', 'relation', 'to', es.id::text,
        'description', 'Linked when a thread has run long enough to be worth writing about.'),
      '{"key": "created_at", "name": "Added", "type": "created_time"}'::jsonb,
      '{"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}'::jsonb
    )
  from hord.areas a, es where a.slug = 'ai-design-watch'
  returning id
)
insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from c, (values
  ('Threads', 'table', '{"columns": ["title", "status", "strand", "weeks_active", "last_moved", "current_read", "essay_seed"], "sort": [{"key": "last_moved", "dir": "desc"}]}', 0),
  ('By status', 'board', '{"group_by": "status", "sort": [{"key": "last_moved", "dir": "desc"}]}', 1)
) as v(name, kind, config, position);
