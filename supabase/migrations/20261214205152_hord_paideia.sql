-- Paideia (Keith, 14 Dec 2026, HORD-84): Notion's Paideia Feature Backlog, its Epics and the Research Sources evidence
-- bank move into the Paideia area as three tables. Rows are written afterwards and carry source_ref notion:<page id>;
-- the Notion copies stay, marked as moved once the backlog batches finish. Home Ed Notes, the term checkpoints and
-- pages about named households stay in Notion, as do the ten Research Sources rows that name participants: a backlog
-- card's Evidence link to one of those keeps its Notion address in Evidence (still in Notion).
-- Formulas and rollups: ICE Score becomes a product column (Impact x Confidence x Ease, as in Notion). Open flag,
-- Blocked?, Blocker status, Open blockers and Sequence (sort) are worked out from other columns, so they are dropped:
-- Hord sorts empty values last, which is all Sequence (sort) did. Epic is a two-way relation with the Epics table's
-- Backlog items, Evidence a two-way relation with Research Sources' Evidence for, and Blocked by / Blocks a two-way
-- relation of the backlog with itself. Cards keep their Notion ID numbers as PAI-n.
-- Option colours are left to the app, as in every other Hord table.
insert into hord.collections (slug, name, description, icon, area_id, schema)
select v.slug, v.name, v.description, v.icon, a.id, v.schema::jsonb
from hord.areas a, (values
  ('paideia-epics', 'Epics',
   'Epics for the Paideia feature backlog. Each epic states the outcome it exists to achieve, so backlog items can be reviewed as a group rather than scanned one by one. Moved from Notion''s Paideia — Epics (under Build & Operations) on 14 Dec 2026.',
   'flag', $s$[
    {"key": "title", "name": "Epic", "type": "title"},
    {"key": "code", "name": "Code", "type": "text", "description": "Short stable handle, e.g. E1"},
    {"key": "status", "name": "Epic Status", "type": "status", "options": [{"name": "Not started", "group": "todo"}, {"name": "Paused", "group": "todo"}, {"name": "Active", "group": "in_progress"}, {"name": "Done", "group": "complete"}]},
    {"key": "horizon", "name": "Horizon", "type": "select", "options": [{"name": "Now — Test 4"}, {"name": "Next"}, {"name": "Later"}, {"name": "Parallel / no code"}]},
    {"key": "outcome", "name": "Outcome", "type": "text", "description": "The one-sentence statement of what this epic exists to achieve"},
    {"key": "backlog_items", "name": "Backlog items", "type": "relation", "to": "@paideia-backlog", "back": "epic"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('research-sources', 'Research sources',
   'Atomic evidence bank. Each row is a primary research source (usability session, review, competitor analysis, interview). Related to the Feature Backlog so any card can trace to the evidence behind it, and any source can show every card it backs. Moved from Notion''s Paideia — Research Sources on 14 Dec 2026; the rows that name research participants stayed in Notion.',
   'flask', $s$[
    {"key": "title", "name": "Source", "type": "title"},
    {"key": "date", "name": "Date", "type": "date"},
    {"key": "type", "name": "Type", "type": "select", "options": [{"name": "Usability session"}, {"name": "Personal review"}, {"name": "Competitive analysis"}, {"name": "Interview"}, {"name": "Notion write-up"}, {"name": "Email"}]},
    {"key": "source_system", "name": "Source system", "type": "select", "options": [{"name": "Dovetail"}, {"name": "Notion"}, {"name": "Wispr Flow"}, {"name": "Gmail"}]},
    {"key": "link", "name": "Link", "type": "url"},
    {"key": "notes", "name": "Notes", "type": "text"},
    {"key": "evidence_for", "name": "Evidence for", "type": "relation", "to": "@paideia-backlog", "back": "evidence"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('paideia-backlog', 'Feature backlog',
   'Feature backlog for Paideia, ICE-scored (ICE Score = Impact x Confidence x Ease, max 1000; for triage, not gospel). Queue answers what is next off the shelf; GSG Step answers where something belongs in the product life; Sequence is the linear working order (lower runs first, blank = not sequenced yet); Focus order is the place in the current focus queue (clear it when the focus ends). Impact (North Star) and Evidence confidence are the 4 Nov 2026 rescore against ideas tried per active household per month, explained in Rescore note. Evidence links the research sources behind a card; links to sources that stayed in Notion are kept in Evidence (still in Notion). Moved from Notion''s Paideia — Feature Backlog on 14 Dec 2026; cards keep their Notion ID numbers as PAI-n.',
   'list-checks', $s$[
    {"key": "title", "name": "Feature", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "Idea", "group": "todo"}, {"name": "Under Consideration", "group": "todo"}, {"name": "Planned", "group": "todo"}, {"name": "Awaiting Testing", "group": "in_progress"}, {"name": "Built", "group": "complete"}, {"name": "Rejected", "group": "complete"}]},
    {"key": "epic", "name": "Epic", "type": "relation", "to": "@paideia-epics", "back": "backlog_items"},
    {"key": "queue", "name": "Queue", "type": "select", "description": "Working order, set 3 Aug 2026. Answers what is next off the shelf. GSG Step answers where something belongs in the product life. Untagged means not queued: deliberate, not an oversight.", "options": [{"name": "Q0 — Before Test 4"}, {"name": "Q1 — Trust debt"}, {"name": "Q2 — Output spine"}, {"name": "Q3 — Coaching layer"}, {"name": "Q4 — Parallel / no code"}, {"name": "Q5 — Widening"}, {"name": "Standing — Capture Correctness"}]},
    {"key": "sequence", "name": "Sequence", "type": "number", "description": "Linear working order, set 8 Aug 2026. Lower runs first. Blank means not sequenced yet, not the same as unimportant. Re-sequence after Test 4 resolves; this is a hypothesis about order, not a commitment."},
    {"key": "focus_order", "name": "Focus order", "type": "number", "description": "Position in the current focus queue (from 2 Nov 2026: wins and the record). Empty = not in focus. Clear all values when the focus ends."},
    {"key": "ice", "name": "ICE Score", "type": "product", "of": ["impact", "confidence", "ease"], "description": "Impact x Confidence x Ease. Max 1000. Use for triage, not gospel."},
    {"key": "impact", "name": "Impact", "type": "number", "description": "1–10. How much this moves the North Star / unblocks the roadmap. Anchors: 10 = Test-4-critical (#189, #190); 4 = internal doc hygiene (#212). ICE Score = Impact x Confidence x Ease."},
    {"key": "confidence", "name": "Confidence", "type": "number", "description": "1–10. How sure we are it works as scoped / how well understood the fix is. 9 = trivial, a pattern already exists (#212); 5 = novel or gated on an open question (#218, #201)."},
    {"key": "ease", "name": "Ease", "type": "number", "description": "1–10, higher = easier/less effort. 9 = config or doc, hours (#212); 3–4 = multi-stage build (#202). ICE multiplies the three, so low Ease sharply lowers the score."},
    {"key": "impact_north_star", "name": "Impact (North Star)", "type": "number", "description": "1-10: moves ideas tried per active household per month. 10 whether ideas get tried; 8 return visits, sharing, data-loss defects; 6 record trust or completeness; 4 research, outsiders, measurement; 2 hygiene; 1 no path. Set 4 Nov 2026."},
    {"key": "evidence_confidence", "name": "Evidence confidence", "type": "number", "description": "1-10: how sure we are it changes things for the tutor, judged by evidence, not ease. 9-10 her behaviour; 7-8 the pilot tutor said it, or 2 households; 5-6 one household or close analogue; 3-4 contrast cases, peers, reasoning; 1-2 hunch. Set 4 Nov 2026."},
    {"key": "rescore_note", "name": "Rescore note", "type": "text", "description": "Why the 4 Nov 2026 rescore gave these scores, naming the evidence. Proposed by Claude; edit freely."},
    {"key": "test4_critical", "name": "Test 4 critical path", "type": "checkbox", "description": "On the path to validly running Test 4. Curated membership, not auto-derived: tick to add or remove. Set 3 Sep 2026."},
    {"key": "blocked_by", "name": "Blocked by", "type": "relation", "to": "@paideia-backlog", "back": "blocks"},
    {"key": "blocks", "name": "Blocks", "type": "relation", "to": "@paideia-backlog", "back": "blocked_by"},
    {"key": "validation_sprint", "name": "Validation sprint", "type": "select", "options": [{"name": "Core loop"}, {"name": "Measurement"}, {"name": "Phase 2 readiness"}]},
    {"key": "gsg_step", "name": "GSG Step", "type": "select", "options": [{"name": "Phase 1 (complete)"}, {"name": "Step 4"}, {"name": "Capture Correctness"}, {"name": "Step 5"}, {"name": "Phase 2"}, {"name": "Phase 3"}, {"name": "Defer"}]},
    {"key": "recommended_phase", "name": "Recommended Phase", "type": "select", "options": [{"name": "Phase 1"}, {"name": "Phase 2"}, {"name": "Phase 3"}, {"name": "Defer"}]},
    {"key": "growth_driver", "name": "Growth Driver", "type": "select", "options": [{"name": "Tutors"}, {"name": "Sessions"}, {"name": "Recommendations"}, {"name": "None"}]},
    {"key": "growth_lever", "name": "Growth Lever", "type": "text"},
    {"key": "evidence", "name": "Evidence", "type": "relation", "to": "@research-sources", "back": "evidence_for"},
    {"key": "evidence_in_notion", "name": "Evidence (still in Notion)", "type": "text", "description": "Notion addresses of research sources behind this card that stayed in Notion because they name research participants, one per line"},
    {"key": "summary", "name": "Summary", "type": "text"},
    {"key": "implementation", "name": "Implementation Suggestion", "type": "text"},
    {"key": "stack_context", "name": "Stack Context", "type": "text"},
    {"key": "mvp_validation", "name": "MVP Validation", "type": "text"},
    {"key": "notes", "name": "Notes", "type": "text"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Logged", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"},
    {"key": "id", "name": "ID", "type": "unique_id", "prefix": "PAI"}
  ]$s$)
) as v(slug, name, description, icon, schema)
where a.slug = 'paideia';

-- The relation columns point at their tables by id.
update hord.collections c
set schema = replace(replace(replace(c.schema::text,
  '"@paideia-epics"', to_jsonb((select id::text from hord.collections where slug = 'paideia-epics'))::text),
  '"@paideia-backlog"', to_jsonb((select id::text from hord.collections where slug = 'paideia-backlog'))::text),
  '"@research-sources"', to_jsonb((select id::text from hord.collections where slug = 'research-sources'))::text)::jsonb
where c.slug in ('paideia-epics', 'paideia-backlog', 'research-sources');

insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from hord.collections c join (values
  ('paideia-backlog', 'Open', 'table', '{"columns": ["focus_order", "id", "title", "status", "ice", "confidence", "ease", "impact", "queue", "epic", "growth_driver", "blocked_by"], "filter": [{"key": "status", "op": "not_in", "value": ["Built", "Rejected"]}], "sort": [{"key": "focus_order", "dir": "asc"}, {"key": "ice", "dir": "desc"}], "group_by": null}', 0),
  ('paideia-backlog', 'Hit list: Monday queue', 'table', '{"columns": ["id", "sequence", "title", "status", "impact", "ease", "confidence", "ice"], "filter": [{"key": "status", "op": "not_in", "value": ["Built", "Rejected", "Awaiting Testing"]}], "sort": [{"key": "sequence", "dir": "asc"}, {"key": "impact", "dir": "desc"}], "group_by": "queue"}', 1),
  ('paideia-backlog', 'Focus: wins and the record', 'table', '{"columns": ["focus_order", "title", "id", "status", "queue", "blocked_by"], "filter": [{"key": "focus_order", "op": "is_not_empty"}], "sort": [{"key": "focus_order", "dir": "asc"}], "group_by": null}', 2),
  ('paideia-backlog', 'Test 4 critical path', 'table', '{"columns": ["id", "title", "ice", "status", "blocked_by", "queue"], "filter": [{"key": "test4_critical", "op": "is_not_empty"}, {"key": "status", "op": "in", "value": ["Idea", "Under Consideration", "Planned", "Awaiting Testing"]}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": null}', 3),
  ('paideia-backlog', 'Validation sprint', 'table', '{"columns": ["id", "title", "status", "validation_sprint", "ice", "queue"], "filter": [{"key": "validation_sprint", "op": "is_not_empty"}, {"key": "status", "op": "in", "value": ["Planned", "Under Consideration", "Idea"]}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": "validation_sprint"}', 4),
  ('paideia-backlog', 'By epic', 'table', '{"columns": ["id", "title", "status", "queue", "ice", "summary"], "filter": [{"key": "status", "op": "is_not", "value": "Rejected"}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": "epic"}', 5),
  ('paideia-backlog', 'Board', 'board', '{"group_by": "status", "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "ice", "dir": "desc"}]}', 6),
  ('paideia-backlog', 'Chronological', 'table', '{"columns": ["id", "title", "status", "ice", "confidence", "ease", "impact", "growth_driver", "created_at"], "filter": [{"key": "status", "op": "in", "value": ["Idea", "Under Consideration", "Planned", "Awaiting Testing"]}], "sort": [{"key": "created_at", "dir": "desc"}], "group_by": null}', 7),
  ('paideia-backlog', 'All cards (routines)', 'table', '{"columns": ["id", "title", "status", "epic", "queue", "sequence", "focus_order", "ice", "impact", "confidence", "ease", "impact_north_star", "evidence_confidence", "rescore_note", "test4_critical", "blocked_by", "blocks", "validation_sprint", "gsg_step", "recommended_phase", "growth_driver", "growth_lever", "evidence", "evidence_in_notion", "summary", "implementation", "stack_context", "mvp_validation", "notes", "created_at", "updated_at"], "sort": [{"key": "created_at", "dir": "desc"}], "group_by": null}', 8),
  ('paideia-epics', 'All', 'table', '{"columns": ["code", "title", "status", "horizon", "outcome", "backlog_items"], "sort": [{"key": "code", "dir": "asc"}], "group_by": null}', 0),
  ('paideia-epics', 'By horizon', 'board', '{"group_by": "horizon", "group_order": ["Now — Test 4", "Next", "Later", "Parallel / no code"], "sort": [{"key": "code", "dir": "asc"}]}', 1),
  ('research-sources', 'All', 'table', '{"columns": ["title", "date", "type", "source_system", "evidence_for", "link", "notes"], "sort": [{"key": "date", "dir": "desc"}], "group_by": null}', 0),
  ('research-sources', 'By type', 'table', '{"columns": ["title", "date", "source_system", "evidence_for", "link"], "sort": [{"key": "date", "dir": "desc"}], "group_by": "type"}', 1)
) as v(slug, name, kind, config, position) on c.slug = v.slug;
