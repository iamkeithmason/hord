-- Stromata (Keith, 14 Dec 2026, HORD-83): Notion's Stromata Feature Backlog with its Epics, the Amazon Rank Log, the
-- Content Prospect List and the Growth Digest move into the Stromata area as five tables. Rows are written afterwards
-- and carry source_ref notion:<page id>; the Notion copies stay, marked as moved. Print Prospects stays in Notion (its
-- Score is a formula, HORD-105), so the Rank Log's Prospect is text holding the prospect's name, beside a link to its
-- Notion row. The backlog's ICE Score becomes a product column; Epic is a two-way relation with the Epics table's
-- Features. The Content Prospect List's Score (Value / (Complexity + Effort)) has no Hord type, so it is a plain number
-- frozen at the move. The backlog had no Notion ID; it gains one here (STR-n, numbered in the order cards were logged).
-- Option colours are left to the app, as in every other Hord table.
insert into hord.collections (slug, name, description, icon, area_id, schema)
select v.slug, v.name, v.description, v.icon, a.id, v.schema::jsonb
from hord.areas a, (values
  ('stromata-epics', 'Epics',
   'The durable strategic why behind the Stromata backlog. Each epic states its thesis, the outcome it aims for, the signal that says it worked, and its boundary (which work is agent-capable and which stays human-directed). Features lists the backlog cards that serve it. Moved from Notion''s Stromata Product page on 14 Dec 2026.',
   'flag', $s$[
    {"key": "title", "name": "Epic", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "Exploring", "group": "todo"}, {"name": "Parked", "group": "todo"}, {"name": "Active", "group": "in_progress"}, {"name": "Established", "group": "complete"}, {"name": "Closed", "group": "complete"}]},
    {"key": "thesis", "name": "Thesis", "type": "text"},
    {"key": "outcome", "name": "Outcome", "type": "text"},
    {"key": "success_signal", "name": "Success Signal", "type": "text"},
    {"key": "boundary", "name": "Boundary", "type": "text", "description": "Which work is agent-capable and which stays human-directed"},
    {"key": "features", "name": "Features", "type": "relation", "to": "@stromata-backlog", "back": "epic"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('stromata-backlog', 'Feature backlog',
   'Feature backlog for Stromata, ICE-scored (ICE Score = Impact x Confidence x Ease, max 1000; for triage, not gospel; scales on the Growth Model page). ZERO-CONTEXT STANDARD: a competent collaborator should be able to take a card, inspect the current live product and/or current code/data model, and determine the intended delta without needing the originating conversation. Epic = durable strategic why. Live product/code/data = baseline/current state. Feature card = intended change and boundaries. For frontend or mixed tickets, write Outcome / Done when as: Current (what exists today) → Change (intended delta) → Preserve (adjacent behaviour/design that should not change) → Done when (observable end-state). Do not redescribe the whole current UI when it can be inspected. For backend tickets, describe the intended data/API/pipeline delta and observable end-state. Summary explains why/what; Implementation Suggestion gives likely approach; Stack Context/Notes define boundaries; MVP Validation explains how to test value. Context Health is an audit signal, not delivery status. AGENT CONVENTION: Pending approval = candidate backend/data/API/pipeline/automation/analytics/tests/backfills/internal-admin task awaiting Keith review; Agent-ready = Keith explicitly approved that non-public scope. Public reader-facing UI/UX is excluded unless Keith explicitly directs it; mixed cards may only expose their backend slice to agents. Dated analytics signals and build notes go in the card''s body. Moved from Notion''s Stromata - Feature Backlog on 14 Dec 2026; cards are numbered STR-n in the order they were logged.',
   'list-checks', $s$[
    {"key": "title", "name": "Feature", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "Idea", "group": "todo"}, {"name": "Under Consideration", "group": "todo"}, {"name": "Planned", "group": "todo"}, {"name": "Built", "group": "complete"}, {"name": "Rejected", "group": "complete"}, {"name": "Archived", "group": "complete"}]},
    {"key": "epic", "name": "Epic", "type": "relation", "to": "@stromata-epics", "back": "features"},
    {"key": "agent", "name": "Agent", "type": "select", "description": "Agent-lane gate. Pending approval = a candidate agent task (identified by analytics/audit) NOT on the pipeline until Keith reviews and promotes it. Agent-ready = Keith-approved; /next-agent-card builds these. Blank = not an agent task.", "options": [{"name": "Pending approval"}, {"name": "Agent-ready"}]},
    {"key": "ice", "name": "ICE Score", "type": "product", "of": ["impact", "confidence", "ease"], "description": "Impact x Confidence x Ease. Max 1000. Use for triage, not gospel."},
    {"key": "impact", "name": "Impact", "type": "number", "description": "Moves returning readers, if it works. Bottleneck: retention (Nov 2026). 9 return channel for the whole library; 8 return for a segment or outage risk; 7 other driver at scale; 5 secondary surface or pilot; 4 enabling; 3 hygiene. Doubt goes in Confidence. Full scale: Growth Model."},
    {"key": "confidence", "name": "Confidence", "type": "number", "description": "Evidence the payoff is real (build risk goes in Ease). 9-10 our own data or a test shows it; 7-8 our data shows the problem and the fix is standard; 5-6 proven elsewhere; 3-4 plausible, untested; 1-2 speculative or needs unbuilt work. Full scale: Growth Model."},
    {"key": "ease", "name": "Ease", "type": "number", "description": "Inverse of build effort and build risk in the current stack. 1 = months of work or many unknowns, 10 = an hour. Claude Code estimate."},
    {"key": "growth_driver", "name": "Growth Driver", "type": "select", "options": [{"name": "Discovery"}, {"name": "Content Quality"}, {"name": "Content Breadth"}, {"name": "Return pull"}, {"name": "None"}]},
    {"key": "growth_lever", "name": "Growth Lever", "type": "text", "description": "Specific observable behaviour it moves"},
    {"key": "context_health", "name": "Context Health", "type": "select", "description": "An audit signal, not delivery status", "options": [{"name": "Self-contained"}, {"name": "Underspecified"}, {"name": "Context-dependent"}, {"name": "Review needed"}]},
    {"key": "summary", "name": "Summary", "type": "text", "description": "One-paragraph description of the idea"},
    {"key": "outcome", "name": "Outcome / Done when", "type": "text"},
    {"key": "implementation", "name": "Implementation Suggestion", "type": "text", "description": "How this might be built: technical approach or UX pattern"},
    {"key": "stack_context", "name": "Stack Context", "type": "text", "description": "Which layers are touched. Format: Frontend: [components] | DB: [tables] | Admin: [forms] | API: [routes]."},
    {"key": "mvp_validation", "name": "MVP Validation", "type": "text", "description": "Potential test or experiment to validate before full implementation"},
    {"key": "notes", "name": "Notes", "type": "text", "description": "Any caveats, collisions with other features, or open questions"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Logged", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"},
    {"key": "id", "name": "ID", "type": "unique_id", "prefix": "STR"}
  ]$s$),
  ('amazon-rank-log', 'Amazon rank log',
   'One row per weekly reading of an Amazon Best Sellers Rank for a Print Prospects title (a competing edition, or our own book). Written by the weekly rank check scheduled task. Print Prospects stays in Notion, so Prospect holds the prospect''s name and Prospect link its Notion row. Moved from Notion''s The Stromata page on 14 Dec 2026.',
   'chart-line', $s$[
    {"key": "title", "name": "Reading", "type": "title"},
    {"key": "date", "name": "Date", "type": "date"},
    {"key": "store", "name": "Store", "type": "select", "options": [{"name": "amazon.co.uk"}, {"name": "amazon.com"}]},
    {"key": "prospect", "name": "Prospect", "type": "text", "description": "The Print Prospects title (that table stays in Notion)"},
    {"key": "bsr", "name": "BSR", "type": "number", "description": "Overall Books rank; lower is better"},
    {"key": "edition", "name": "Edition", "type": "text"},
    {"key": "listing", "name": "Listing", "type": "url"},
    {"key": "note", "name": "Note", "type": "text"},
    {"key": "prospect_link", "name": "Prospect link", "type": "url", "description": "The prospect's row in Notion's Print Prospects"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('content-prospects', 'Content prospect list',
   'Scored backlog of candidate texts for acquisition. Score = Value / (Complexity + Effort). Review quarterly. The Scout proposes rows as Proposed — agent; an editor verifies rights, pins the edition (Cleared edition URL, Additional edition URLs), fills Translation notes, ticks Rights cleared and moves the row to Text available, the gate the Sourcer keys on. Score was a Notion formula: here it is a number frozen at the move on 14 Dec 2026, so set it by hand (Value / (Complexity + Effort), two decimals) when those change. Moved from Notion''s Library & Editorial page on 14 Dec 2026; rows keep their Notion ID numbers as CP-n.',
   'book-open', $s$[
    {"key": "title", "name": "Title", "type": "title"},
    {"key": "status", "name": "Status", "type": "select", "options": [{"name": "Unplanned"}, {"name": "Needs investigation"}, {"name": "Rights unclear"}, {"name": "Text available"}, {"name": "In progress"}, {"name": "Live"}, {"name": "Proposed — agent"}]},
    {"key": "score", "name": "Score", "type": "number", "description": "Value / (Complexity + Effort). Frozen from Notion's formula on 14 Dec 2026; set by hand when Value, Complexity or Effort change."},
    {"key": "value", "name": "Value", "type": "number", "description": "Value (1–3): editorial priority × estimated search gravity. High = searched-for text with a clear gap in available quality versions. Low = worthwhile but niche."},
    {"key": "complexity", "name": "Complexity", "type": "number", "description": "Complexity (1–3): copyright and source availability. 1 = clean public domain translation easily sourced. 3 = translation copyright unclear, or only poor OCR scans exist."},
    {"key": "effort", "name": "Effort", "type": "number", "description": "Effort (1–3): length and processing work. 1 = short self-contained text. 3 = long work requiring significant editorial judgement about what to excerpt."},
    {"key": "author", "name": "Author", "type": "text"},
    {"key": "era", "name": "Era", "type": "select", "options": [{"name": "Second Temple"}, {"name": "Apostolic"}, {"name": "Ante-Nicene"}, {"name": "Nicene & Post-Nicene"}, {"name": "Early Medieval"}, {"name": "High Medieval"}, {"name": "Late Medieval"}, {"name": "Reformation"}, {"name": "Post-Reformation"}, {"name": "Modern"}]},
    {"key": "tradition", "name": "Tradition", "type": "select", "options": [{"name": "Early Church"}, {"name": "Patristic"}, {"name": "Greek East"}, {"name": "Latin West"}, {"name": "Oriental Orthodox"}, {"name": "Church of the East"}, {"name": "Eastern Orthodox"}, {"name": "Roman Catholic"}, {"name": "Anglican"}, {"name": "Reformed"}, {"name": "Lutheran"}, {"name": "Ecumenical"}, {"name": "Witness"}]},
    {"key": "genre", "name": "Genre", "type": "select", "options": [{"name": "Homily"}, {"name": "Sermon"}, {"name": "Letter"}, {"name": "Treatise"}, {"name": "Essay"}, {"name": "Meditation"}, {"name": "Rule"}, {"name": "Prayer"}, {"name": "Catechesis"}, {"name": "Commentary"}, {"name": "Dialogue"}, {"name": "Hymn"}, {"name": "Confession"}, {"name": "Hagiography"}, {"name": "Apology"}, {"name": "Exegesis"}, {"name": "Poem"}, {"name": "Chronicle"}, {"name": "Apocrypha"}, {"name": "Apocalypse"}]},
    {"key": "rights_cleared", "name": "Rights cleared", "type": "checkbox", "description": "Human-only: set once author copyright and translation provenance are both verified"},
    {"key": "reference_url", "name": "Reference URL", "type": "url"},
    {"key": "cleared_edition_url", "name": "Cleared edition URL", "type": "url", "description": "The exact edition pinned for the Sourcer (part 1); must be on the allowlist"},
    {"key": "additional_edition_urls", "name": "Additional edition URLs", "type": "text", "description": "Further ordered parts of the same edition, one URL per line"},
    {"key": "translation_notes", "name": "Translation notes", "type": "text"},
    {"key": "editorial_notes", "name": "Editorial notes", "type": "text"},
    {"key": "stromata_link", "name": "Stromata link", "type": "url"},
    {"key": "accession_number", "name": "Accession number", "type": "number"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"},
    {"key": "id", "name": "ID", "type": "unique_id", "prefix": "CP"}
  ]$s$),
  ('growth-digest', 'Growth digest',
   'Weekly analytics digest log for The Stromata, written by the weekly analytics digest scheduled task. One dated row per week; each run reads prior rows for week-over-week comparison. Narrative lives in the row''s body. Moved from Notion''s Growth & Health page on 14 Dec 2026.',
   'newspaper', $s$[
    {"key": "title", "name": "Week", "type": "title"},
    {"key": "date", "name": "Date", "type": "date"},
    {"key": "returning_readers", "name": "Returning readers", "type": "number", "description": "North Star: returning visitors this week (Umami)"},
    {"key": "second_text_rate", "name": "Second-text rate %", "type": "number", "description": "Return pull leading indicator: sessions reaching a 2nd distinct text ÷ sessions reaching a 1st (text-session-depth, depth 2 ÷ depth 1), as a percent to one decimal (7.5 = 7.5%). From digest.mjs readingDepth.secondTextRate.percent."},
    {"key": "avg_texts_session", "name": "Avg texts/session", "type": "number", "description": "Check metric: pages/texts per session (Umami)"},
    {"key": "organic_search", "name": "Organic search %", "type": "number", "description": "Driver 1 Discovery: share of sessions from organic search (Umami Sources)"},
    {"key": "text_opens", "name": "Text opens", "type": "number", "description": "Total text-open events this week"},
    {"key": "texts_added", "name": "Texts added", "type": "number", "description": "Driver 3: published texts added since last week"},
    {"key": "total_texts", "name": "Total texts", "type": "number", "description": "Driver 3: published text count (Supabase)"},
    {"key": "bottleneck", "name": "Bottleneck (RLS)", "type": "text", "description": "Rate-limiting step: which driver is the bottleneck this week, with a one-line why"},
    {"key": "highlights", "name": "Highlights", "type": "text", "description": "One-line narrative summary"},
    {"key": "wow_change", "name": "WoW change", "type": "text", "description": "Short delta vs prior week"},
    {"key": "top_referrer", "name": "Top referrer", "type": "text", "description": "Lever event: top external referrer domain this week (Umami)"},
    {"key": "top_text", "name": "Top text", "type": "text", "description": "slug"},
    {"key": "top_author", "name": "Top author", "type": "text"},
    {"key": "top_theme", "name": "Top theme", "type": "text", "description": "slug"},
    {"key": "top_entry_surface", "name": "Top entry surface", "type": "text", "description": "The from property value"},
    {"key": "backlog_actions", "name": "Backlog actions", "type": "text", "description": "Cards created / annotated / rescored this week"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$)
) as v(slug, name, description, icon, schema)
where a.slug = 'stromata';

-- The two relation columns point at each other's tables by id.
update hord.collections c
set schema = replace(replace(c.schema::text,
  '"@stromata-epics"', to_jsonb((select id::text from hord.collections where slug = 'stromata-epics'))::text),
  '"@stromata-backlog"', to_jsonb((select id::text from hord.collections where slug = 'stromata-backlog'))::text)::jsonb
where c.slug in ('stromata-epics', 'stromata-backlog');

insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from hord.collections c join (values
  ('stromata-backlog', 'Open', 'table', '{"columns": ["title", "status", "epic", "ice", "impact", "confidence", "ease", "growth_driver", "agent", "id"], "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": null}', 0),
  ('stromata-backlog', 'Board', 'board', '{"group_by": "status", "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "ice", "dir": "desc"}]}', 1),
  ('stromata-backlog', 'Agent queue (approved)', 'table', '{"columns": ["title", "epic", "ice", "confidence", "ease", "status", "stack_context", "id"], "filter": [{"key": "agent", "op": "is", "value": "Agent-ready"}, {"key": "status", "op": "not_in", "value": ["Built", "Rejected"]}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": null}', 2),
  ('stromata-backlog', 'Pending approval', 'table', '{"columns": ["title", "epic", "agent", "ice", "impact", "confidence", "ease", "growth_driver", "status", "id"], "filter": [{"key": "status", "op": "in", "value": ["Idea", "Under Consideration", "Planned"]}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": null}', 3),
  ('stromata-backlog', 'By epic', 'table', '{"columns": ["title", "status", "ice", "growth_driver", "agent", "id"], "filter": [{"key": "status", "op": "is_not", "value": "Rejected"}], "sort": [{"key": "ice", "dir": "desc"}], "group_by": "epic"}', 4),
  ('stromata-backlog', 'Built', 'table', '{"columns": ["title", "epic", "growth_driver", "created_at", "id"], "filter": [{"key": "status", "op": "is", "value": "Built"}], "sort": [{"key": "created_at", "dir": "desc"}], "group_by": null}', 5),
  ('stromata-backlog', 'Routine sweep: Planned or agent lane', 'table', '{"columns": ["title", "status", "agent", "impact", "confidence", "ease", "stack_context", "id"], "filter": [{"any": [{"key": "status", "op": "is", "value": "Planned"}, {"key": "agent", "op": "is_not_empty"}]}, {"key": "status", "op": "not_in", "value": ["Archived", "Rejected"]}], "sort": [{"key": "status", "dir": "asc"}, {"key": "agent", "dir": "asc"}], "group_by": null}', 6),
  ('stromata-backlog', 'All cards (routines)', 'table', '{"columns": ["title", "status", "agent", "epic", "ice", "impact", "confidence", "ease", "growth_driver", "growth_lever", "context_health", "summary", "outcome", "implementation", "stack_context", "mvp_validation", "notes", "created_at", "id"], "sort": [{"key": "created_at", "dir": "desc"}], "group_by": null}', 7),
  ('stromata-epics', 'All', 'table', '{"columns": ["title", "status", "thesis", "outcome", "success_signal", "features"], "sort": [{"key": "title", "dir": "asc"}], "group_by": null}', 0),
  ('stromata-epics', 'By status', 'board', '{"group_by": "status", "sort": [{"key": "title", "dir": "asc"}]}', 1),
  ('amazon-rank-log', 'Latest', 'table', '{"columns": ["title", "date", "store", "bsr", "prospect", "edition", "note", "listing"], "sort": [{"key": "date", "dir": "desc"}, {"key": "title", "dir": "asc"}], "group_by": null}', 0),
  ('amazon-rank-log', 'By prospect', 'table', '{"columns": ["title", "date", "store", "bsr", "edition", "note"], "sort": [{"key": "date", "dir": "desc"}], "group_by": "prospect"}', 1),
  ('content-prospects', 'Not live', 'table', '{"columns": ["id", "title", "status", "score", "value", "complexity", "effort", "author", "editorial_notes", "era", "genre", "reference_url", "stromata_link", "tradition", "translation_notes"], "filter": [{"key": "status", "op": "is_not", "value": "Live"}], "sort": [{"key": "score", "dir": "desc"}], "group_by": null}', 0),
  ('content-prospects', 'By score', 'table', '{"columns": ["title", "status", "tradition", "era", "score", "value", "complexity", "effort", "reference_url"], "sort": [{"key": "score", "dir": "desc"}], "group_by": null}', 1),
  ('content-prospects', 'Pipeline', 'board', '{"group_by": "status", "group_order": ["Needs investigation", "Proposed — agent", "Text available", "In progress", "Rights unclear", "Live"], "filter": [{"key": "status", "op": "is_not", "value": "Unplanned"}], "sort": [{"key": "score", "dir": "desc"}]}', 2),
  ('growth-digest', 'All', 'table', '{"columns": ["title", "date", "returning_readers", "second_text_rate", "avg_texts_session", "organic_search", "texts_added", "total_texts", "bottleneck", "highlights"], "sort": [{"key": "date", "dir": "desc"}], "group_by": null}', 0)
) as v(slug, name, kind, config, position) on c.slug = v.slug;
