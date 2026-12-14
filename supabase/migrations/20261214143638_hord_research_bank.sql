-- Research Bank (Keith, 14 Dec 2026, HORD-80): Notion's Research Bank moves into the Research Bank area as five tables,
-- Findings, Conventions, Trials, Dispatches and One-to-ones, with their relations rebuilt as in Notion: a convention's
-- evidence and counter-evidence show both ways on Findings, Supersedes and Superseded by pair up within Conventions,
-- Dispatches read pairs with Read in, and a trial's findings link one way. Rows are written afterwards and carry
-- source_ref notion:<page id>. Notion's Status columns were selects; here they are status columns so open and closed can
-- be asked for by group. The tables are made first and their columns set after, because they point at each other.
insert into hord.collections (slug, name, description, icon, area_id, schema)
select v.slug, v.name, v.description, v.icon, a.id, '[]'::jsonb
from hord.areas a, (values
  ('findings', 'Findings', 'Atomic, dated, sourced lessons about working with AI, extracted from project write-ups. One finding per row, filed at the level it was stated. Moved from Notion''s Research Bank on 14 Dec 2026.', 'lightbulb'),
  ('conventions', 'Conventions', 'Living rules for working with AI, each justified by findings. Candidate until verified against the projects it claims to apply to; Enforced as records whether it lives as prose, a skill, or a machine check. Moved from Notion''s Research Bank on 14 Dec 2026.', 'scroll'),
  ('trials', 'Trials', 'Intake queue for ideas to try in how I work with AI, mostly from "This week in Claude Code" emails. A trial that teaches something becomes a Finding. Moved from Notion''s Research Bank on 14 Dec 2026.', 'flask'),
  ('dispatches', 'Dispatches', 'Three-line notes a project writes at the end of a session that went somewhere: what it learned, where it''s stuck, what it would ask a colleague. Read by the fortnightly Project one-to-ones. Moved from Notion''s Research Bank on 14 Dec 2026.', 'feather'),
  ('one-to-ones', 'One-to-ones', 'Fortnightly memos from two projects "meeting": what each could borrow from the other, one question each would ask, one small experiment. Written by the scheduled task "Project one-to-ones". Moved from Notion''s Research Bank on 14 Dec 2026.', 'quotes')
) as v(slug, name, description, icon)
where a.slug = 'research-bank';

with ids as (
  select (select id::text from hord.collections where slug = 'findings') as f,
         (select id::text from hord.collections where slug = 'conventions') as c,
         (select id::text from hord.collections where slug = 'dispatches') as d,
         (select id::text from hord.collections where slug = 'one-to-ones') as o
)
update hord.collections t set schema = replace(replace(replace(replace(v.schema, '@findings', ids.f), '@conventions', ids.c),
  '@dispatches', ids.d), '@one-to-ones', ids.o)::jsonb
from ids, (values
  ('findings', $s$[
    {"key": "title", "name": "Finding", "type": "title"},
    {"key": "kind", "name": "Kind", "type": "select", "options": [{"name": "Constraint"}, {"name": "Mechanism"}, {"name": "Practice"}, {"name": "Correction"}, {"name": "Principle"}]},
    {"key": "generalises", "name": "Generalises", "type": "select", "description": "Set at capture time: does this hold beyond the project it came from?", "options": [{"name": "Yes"}, {"name": "Partly"}, {"name": "No"}]},
    {"key": "project", "name": "Project", "type": "multi_select", "options": [{"name": "Stromata"}, {"name": "Paideia"}, {"name": "Pilgrimage"}, {"name": "Lurûn"}, {"name": "Portfolio"}]},
    {"key": "surface", "name": "Surface", "type": "multi_select", "description": "Set at capture time for any claim about the environment: the surface it was observed on. Generalises is per project; this is per surface.", "options": [{"name": "Claude Code (remote)"}, {"name": "Claude Code (local)"}, {"name": "Cowork"}, {"name": "claude.ai"}, {"name": "Codex"}, {"name": "All surfaces"}]},
    {"key": "date", "name": "Date", "type": "date", "description": "When it was learned"},
    {"key": "note", "name": "Note", "type": "text"},
    {"key": "source", "name": "Source", "type": "url", "description": "The write-up it was extracted from"},
    {"key": "conventions", "name": "Conventions", "type": "relation", "to": "@conventions", "back": "evidence"},
    {"key": "contradicts", "name": "Contradicts", "type": "relation", "to": "@conventions", "back": "counter_evidence"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('conventions', $s$[
    {"key": "title", "name": "Convention", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "description": "A convention with counter-evidence is Contested until Keith re-rules: narrow it, split it, or retire it with a successor.", "options": [{"name": "Candidate", "group": "todo"}, {"name": "Contested", "group": "in_progress"}, {"name": "Adopted", "group": "complete"}, {"name": "Retired", "group": "complete"}]},
    {"key": "applies_to", "name": "Applies to", "type": "multi_select", "options": [{"name": "Stromata"}, {"name": "Paideia"}, {"name": "Pilgrimage"}, {"name": "Lurûn"}, {"name": "All projects"}, {"name": "Portfolio"}, {"name": "Consultancy"}]},
    {"key": "enforced_as", "name": "Enforced as", "type": "select", "description": "Prose is a probability; a check is a contract. Move invariants rightwards.", "options": [{"name": "Prose"}, {"name": "Skill"}, {"name": "Check"}]},
    {"key": "operationalised_in", "name": "Operationalised in", "type": "text", "description": "Where the rule actually lives: CLAUDE.md section, skill file, CI check, memory"},
    {"key": "verified_against_corpus", "name": "Verified against corpus", "type": "checkbox", "description": "A synthesised convention is a hypothesis until checked where the work actually lives"},
    {"key": "surface", "name": "Surface", "type": "multi_select", "description": "Which surfaces a factual claim was observed on. Applies to is per project; this is per surface.", "options": [{"name": "Claude Code (remote)"}, {"name": "Claude Code (local)"}, {"name": "Cowork"}, {"name": "claude.ai"}, {"name": "Codex"}, {"name": "All surfaces"}]},
    {"key": "evidence", "name": "Evidence", "type": "relation", "to": "@findings", "back": "conventions"},
    {"key": "counter_evidence", "name": "Counter-evidence", "type": "relation", "to": "@findings", "back": "contradicts", "description": "Findings that contest this convention. A convention with counter-evidence is Contested until Keith re-rules: narrow it, split it, or retire it with a successor."},
    {"key": "supersedes", "name": "Supersedes", "type": "relation", "to": "@conventions", "back": "superseded_by", "description": "A retired convention points forward to its successor."},
    {"key": "superseded_by", "name": "Superseded by", "type": "relation", "to": "@conventions", "back": "supersedes"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('trials', $s$[
    {"key": "title", "name": "Idea", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "description": "Dropped needs a reason in Result", "options": [{"name": "To try", "group": "todo"}, {"name": "Parked", "group": "todo"}, {"name": "Trying", "group": "in_progress"}, {"name": "Adopted", "group": "complete"}, {"name": "Dropped", "group": "complete"}]},
    {"key": "effort", "name": "Effort", "type": "select", "options": [{"name": "5 minutes"}, {"name": "An hour"}, {"name": "A session"}]},
    {"key": "fits", "name": "Fits", "type": "multi_select", "description": "Where it would earn its keep", "options": [{"name": "All projects"}, {"name": "Stromata"}, {"name": "Paideia"}, {"name": "Pilgrimage"}, {"name": "Lurûn"}, {"name": "Portfolio"}]},
    {"key": "why_here", "name": "Why here", "type": "text", "description": "What it would replace or fix in that project, written at capture"},
    {"key": "seen", "name": "Seen", "type": "date"},
    {"key": "expires", "name": "Expires", "type": "date", "description": "For time-limited offers"},
    {"key": "source", "name": "Source", "type": "url", "description": "The email or post it came from"},
    {"key": "result", "name": "Result", "type": "text", "description": "One line when closed, even Dropped: no difference"},
    {"key": "findings", "name": "Findings", "type": "relation", "to": "@findings", "description": "Findings this trial produced"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('dispatches', $s$[
    {"key": "title", "name": "Dispatch", "type": "title", "description": "The headline lesson in one line"},
    {"key": "project", "name": "Project", "type": "select", "options": [{"name": "Consultancy"}, {"name": "Job Search"}, {"name": "Portfolio"}, {"name": "Paideia"}, {"name": "Lurûn"}, {"name": "Stromata"}, {"name": "Pilgrimage"}, {"name": "Personal domain"}, {"name": "Latin"}, {"name": "Home & family"}, {"name": "Coracle"}, {"name": "Hopper"}, {"name": "Other"}]},
    {"key": "date", "name": "Date", "type": "date"},
    {"key": "learned", "name": "Learned", "type": "text"},
    {"key": "stuck_on", "name": "Stuck on", "type": "text"},
    {"key": "ask_a_colleague", "name": "Ask a colleague", "type": "text", "description": "The question this project would put to another project"},
    {"key": "find_it", "name": "Find it", "type": "text", "description": "3-5 distinctive keywords for past-chat search"},
    {"key": "read_in", "name": "Read in", "type": "relation", "to": "@one-to-ones", "back": "dispatches_read"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('one-to-ones', $s$[
    {"key": "title", "name": "Memo", "type": "title"},
    {"key": "date", "name": "Date", "type": "date"},
    {"key": "projects", "name": "Projects", "type": "multi_select", "options": [{"name": "Consultancy"}, {"name": "Job Search"}, {"name": "Portfolio"}, {"name": "Paideia"}, {"name": "Lurûn"}, {"name": "Stromata"}, {"name": "Pilgrimage"}, {"name": "Personal domain"}, {"name": "Latin"}, {"name": "Home & family"}, {"name": "Coracle"}, {"name": "Hopper"}, {"name": "Other"}]},
    {"key": "pairing", "name": "Pairing", "type": "select", "options": [{"name": "Close"}, {"name": "Distant"}]},
    {"key": "ideas_offered", "name": "Ideas offered", "type": "number", "description": "Ideas and experiments the memo proposed"},
    {"key": "ideas_taken_up", "name": "Ideas taken up", "type": "number", "description": "Filled by the next run: Parked actions rows whose Resume note ends Find it: one-to-one <date>"},
    {"key": "note", "name": "Note", "type": "text"},
    {"key": "dispatches_read", "name": "Dispatches read", "type": "relation", "to": "@dispatches", "back": "read_in"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$)
) as v(slug, schema)
where t.slug = v.slug;

insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from hord.collections c join (values
  ('findings', 'All', 'table', '{"columns": ["title", "kind", "generalises", "project", "surface", "date", "conventions"], "sort": [{"key": "date", "dir": "desc"}]}', 0),
  ('findings', 'By kind', 'board', '{"group_by": "kind", "sort": [{"key": "date", "dir": "desc"}]}', 1),
  ('conventions', 'All', 'table', '{"columns": ["title", "status", "applies_to", "enforced_as", "verified_against_corpus", "evidence"], "sort": [{"key": "updated_at", "dir": "desc"}]}', 0),
  ('conventions', 'By status', 'board', '{"group_by": "status", "sort": [{"key": "updated_at", "dir": "desc"}]}', 1),
  ('trials', 'All', 'table', '{"columns": ["title", "status", "effort", "fits", "seen", "expires", "result"], "sort": [{"key": "seen", "dir": "desc"}]}', 0),
  ('trials', 'Next up', 'table', '{"columns": ["title", "effort", "fits", "expires", "why_here"], "filter": [{"key": "status", "op": "is", "value": "To try"}], "sort": [{"key": "expires", "dir": "asc"}, {"key": "effort", "dir": "asc"}]}', 1),
  ('trials', 'By status', 'board', '{"group_by": "status", "sort": [{"key": "seen", "dir": "desc"}]}', 2),
  ('dispatches', 'All', 'table', '{"columns": ["title", "project", "date", "learned", "stuck_on", "read_in"], "sort": [{"key": "date", "dir": "desc"}]}', 0),
  ('one-to-ones', 'All', 'table', '{"columns": ["title", "date", "projects", "pairing", "ideas_offered", "ideas_taken_up", "dispatches_read"], "sort": [{"key": "date", "dir": "desc"}]}', 0)
) as v(slug, name, kind, config, position) on c.slug = v.slug;
