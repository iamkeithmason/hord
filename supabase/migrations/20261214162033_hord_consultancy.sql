-- Consultancy (Keith, 14 Dec 2026, HORD-82): Notion's Leads, Growth principles, Practice principles and Startup Core
-- Strengths move into the Work area as four tables, beside a Consultancy page that holds the space's pages. Rows are
-- written afterwards and carry source_ref notion:<page id>. Growth principles' "Heard from" pointed at contacts in
-- Notion's Network & Opportunities, which stays in Notion, so here it is text holding the contacts' names. Startup Core
-- Strengths' Status was a select; here it is a status column so open and done can be asked for by group. Email becomes
-- text, since Hord has no email type.
insert into hord.collections (slug, name, description, icon, area_id, schema)
select v.slug, v.name, v.description, v.icon, a.id, v.schema::jsonb
from hord.areas a, (values
  ('leads', 'Leads',
   'Leads and clients from every channel, from first spot to closed work. Status runs New, Approach, Approached, Replied, Call booked, Proposed, Active, Playback done, Closed (or Passed). The weekday funding digest adds UK funded companies as New and skips companies already logged. Moved from Notion''s Consultancy space on 14 Dec 2026.',
   'handshake', $s$[
    {"key": "title", "name": "Company", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "New", "group": "todo"}, {"name": "Approach", "group": "todo"}, {"name": "Approached", "group": "in_progress"}, {"name": "Replied", "group": "in_progress"}, {"name": "Call booked", "group": "in_progress"}, {"name": "Proposed", "group": "in_progress"}, {"name": "Active", "group": "in_progress"}, {"name": "Playback done", "group": "in_progress"}, {"name": "Closed", "group": "complete"}, {"name": "Passed", "group": "complete"}]},
    {"key": "channel", "name": "Channel", "type": "select", "description": "Where the lead came from", "options": [{"name": "Funded digest"}, {"name": "LinkedIn"}, {"name": "Referral"}, {"name": "Other"}]},
    {"key": "buyer", "name": "Buyer", "type": "text"},
    {"key": "email", "name": "Email", "type": "text", "description": "Best known address for the Buyer, verified where possible"},
    {"key": "what_they_do", "name": "What they do", "type": "text"},
    {"key": "why_it_fits", "name": "Why it fits", "type": "text"},
    {"key": "opener", "name": "Opener", "type": "text"},
    {"key": "next_action", "name": "Next action", "type": "text"},
    {"key": "key_date", "name": "Key date", "type": "date", "description": "Next date that matters: call, playback, follow-up"},
    {"key": "in_house_product_lead", "name": "In-house product lead?", "type": "select", "options": [{"name": "Not checked"}, {"name": "None found"}, {"name": "Has one"}]},
    {"key": "round", "name": "Round", "type": "select", "options": [{"name": "Pre-seed"}, {"name": "Seed"}, {"name": "Series A"}, {"name": "Series B"}, {"name": "Other"}]},
    {"key": "amount", "name": "Amount", "type": "text"},
    {"key": "lead_investors", "name": "Lead investors", "type": "text"},
    {"key": "announced", "name": "Announced", "type": "date"},
    {"key": "location", "name": "Location", "type": "text"},
    {"key": "logged", "name": "Logged", "type": "date"},
    {"key": "resurfaced", "name": "Resurfaced", "type": "checkbox"},
    {"key": "hours", "name": "Hours", "type": "number", "description": "Approximate hours logged, for retros"},
    {"key": "source", "name": "Source", "type": "url"},
    {"key": "client_page", "name": "Client page", "type": "url"},
    {"key": "notes", "name": "Notes", "type": "text"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('growth-principles', 'Growth principles',
   'Principles from growth newsletters, practitioner conversations and client work, each rewritten as a question to ask in a diagnostic. Claude files new ones as To review; Keith marks them Kept or Dropped. Raise Confidence when an independent source repeats a principle. No client, customer or former-employer names in a principle: those stay on private call notes. Before a kickoff, pull Kept principles for that client type into a watch-outs list on the lead''s page. Playbooks are filtered views (e.g. Journey stage = Coming back); once a topic has about five Kept entries, write a synthesis page. Moved from Notion''s Consultancy space on 14 Dec 2026.',
   'trend-up', $s$[
    {"key": "title", "name": "Principle", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "To review", "group": "todo"}, {"name": "Kept", "group": "complete"}, {"name": "Dropped", "group": "complete"}]},
    {"key": "diagnostic_check", "name": "Diagnostic check", "type": "text", "description": "The question to put to a client"},
    {"key": "source", "name": "Source", "type": "select", "options": [{"name": "Matt Lerner"}, {"name": "Growth.Design"}, {"name": "Lenny Rachitsky"}, {"name": "Kyle Poyar"}, {"name": "Elena Verna"}, {"name": "April Dunford"}, {"name": "Susan Su"}, {"name": "Donella Meadows"}]},
    {"key": "source_type", "name": "Source type", "type": "select", "description": "Where the principle came from", "options": [{"name": "Newsletter"}, {"name": "Conversation"}, {"name": "Client work"}, {"name": "Course"}, {"name": "Book"}]},
    {"key": "heard_from", "name": "Heard from", "type": "text", "description": "Contact who said it (their row stays in Notion's Network & Opportunities)"},
    {"key": "confidence", "name": "Confidence", "type": "select", "description": "Raise as independent sources repeat it", "options": [{"name": "Heard once"}, {"name": "Heard from 2+"}, {"name": "Seen in client work"}]},
    {"key": "fits", "name": "Fits", "type": "select", "options": [{"name": "Both"}, {"name": "Local business"}, {"name": "Funded tech"}]},
    {"key": "lens", "name": "Lens", "type": "multi_select", "description": "Which diagnostic lens the principle suits", "options": [{"name": "Growth"}, {"name": "Workflow"}, {"name": "Concept"}]},
    {"key": "method_step", "name": "Method step", "type": "multi_select", "description": "Upstream Signals method step", "options": [{"name": "North Star"}, {"name": "Upstream signals"}, {"name": "Growth levers"}, {"name": "Top three"}, {"name": "Playback"}]},
    {"key": "journey_stage", "name": "Journey stage", "type": "multi_select", "options": [{"name": "Finding"}, {"name": "Visiting"}, {"name": "Buying"}, {"name": "Using"}, {"name": "Coming back"}]},
    {"key": "email", "name": "Email", "type": "text", "description": "Newsletter subject line"},
    {"key": "email_date", "name": "Email date", "type": "date"},
    {"key": "link", "name": "Link", "type": "url"},
    {"key": "notes", "name": "Notes", "type": "text", "description": "Example from the source, or how it applied to a client"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('practice-principles', 'Practice principles',
   'Lessons for Keith''s own practice (positioning, pricing, finding clients, portfolio, job search) from career and freelancing newsletters. Sibling to Growth principles. Claude files new ones as To review; Keith marks them Kept or Dropped. Moved from Notion''s Consultancy space on 14 Dec 2026.',
   'briefcase', $s$[
    {"key": "title", "name": "Principle", "type": "title"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "To review", "group": "todo"}, {"name": "Kept", "group": "complete"}, {"name": "Dropped", "group": "complete"}]},
    {"key": "check_for_me", "name": "Check for me", "type": "text", "description": "The question Keith asks himself"},
    {"key": "applies_to", "name": "Applies to", "type": "select", "options": [{"name": "Consultancy"}, {"name": "Job search"}, {"name": "Both"}]},
    {"key": "area", "name": "Area", "type": "multi_select", "options": [{"name": "Positioning"}, {"name": "Pricing"}, {"name": "Finding clients"}, {"name": "Portfolio"}, {"name": "Job search"}, {"name": "Delivery"}]},
    {"key": "source", "name": "Source", "type": "select", "options": [{"name": "Sarah Doody"}, {"name": "Jamie Brindle"}, {"name": "Rob Fitzpatrick"}, {"name": "Erika Hall"}, {"name": "Donella Meadows"}, {"name": "Lenny Rachitsky"}, {"name": "Elena Verna"}, {"name": "Kyle Poyar"}]},
    {"key": "email", "name": "Email", "type": "text", "description": "Newsletter subject line"},
    {"key": "email_date", "name": "Email date", "type": "date"},
    {"key": "link", "name": "Link", "type": "url"},
    {"key": "notes", "name": "Notes", "type": "text"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$),
  ('startup-core-strengths', 'Startup Core Strengths',
   'Matt Lerner''s Startup Core Strengths growth programme (Feb to Apr 2021 cohort). One row per module; originals stay in Drive. Fill Where I''ve used this and Post angle yourself. Course material is Lerner''s: restate and credit in public work. Moved from Notion''s Consultancy space (Startup Core Strengths – reference index) on 14 Dec 2026.',
   'graduation-cap', $s$[
    {"key": "title", "name": "Module", "type": "title"},
    {"key": "week", "name": "Week", "type": "number"},
    {"key": "status", "name": "Status", "type": "status", "options": [{"name": "To annotate", "group": "todo"}, {"name": "Annotated", "group": "complete"}]},
    {"key": "use_in_diagnostic", "name": "Use in diagnostic", "type": "select", "options": [{"name": "Core"}, {"name": "Supporting"}, {"name": "Reference only"}]},
    {"key": "what_it_teaches", "name": "What it teaches", "type": "text"},
    {"key": "frameworks_worth_keeping", "name": "Frameworks worth keeping", "type": "text"},
    {"key": "where_ive_used_this", "name": "Where I've used this", "type": "text", "description": "Your context: Newsflare, Intruder, Hobby Hive"},
    {"key": "post_angle", "name": "Post angle", "type": "text", "description": "Possible Upstream Signals post"},
    {"key": "drive", "name": "Drive", "type": "url"},
    {"key": "notion_link", "name": "Notion link", "type": "url"},
    {"key": "created_at", "name": "Created", "type": "created_time"},
    {"key": "updated_at", "name": "Last edited", "type": "last_edited_time"}
  ]$s$)
) as v(slug, name, description, icon, schema)
where a.slug = 'work';

insert into hord.views (collection_id, name, kind, config, position)
select c.id, v.name, v.kind, v.config::jsonb, v.position from hord.collections c join (values
  ('leads', 'Pipeline', 'board', '{"group_by": "status", "sort": [{"key": "logged", "dir": "desc"}]}', 0),
  ('leads', 'Open', 'table', '{"columns": ["title", "status", "channel", "buyer", "next_action", "key_date", "round", "logged"], "filter": [{"key": "status", "op": "group_is_not", "value": "complete"}], "sort": [{"key": "key_date", "dir": "asc"}, {"key": "logged", "dir": "desc"}]}', 1),
  ('leads', 'All', 'table', '{"columns": ["title", "status", "channel", "buyer", "what_they_do", "round", "amount", "location", "logged"], "sort": [{"key": "logged", "dir": "desc"}]}', 2),
  ('growth-principles', 'All', 'table', '{"columns": ["title", "status", "diagnostic_check", "source", "confidence", "fits", "lens", "method_step", "email_date"], "sort": [{"key": "email_date", "dir": "desc"}]}', 0),
  ('growth-principles', 'Kept', 'table', '{"columns": ["title", "diagnostic_check", "fits", "lens", "method_step", "journey_stage", "confidence"], "filter": [{"key": "status", "op": "is", "value": "Kept"}], "sort": [{"key": "email_date", "dir": "desc"}]}', 1),
  ('growth-principles', 'By status', 'board', '{"group_by": "status", "sort": [{"key": "email_date", "dir": "desc"}]}', 2),
  ('practice-principles', 'All', 'table', '{"columns": ["title", "status", "check_for_me", "applies_to", "area", "source", "email_date"], "sort": [{"key": "email_date", "dir": "desc"}]}', 0),
  ('practice-principles', 'By status', 'board', '{"group_by": "status", "sort": [{"key": "email_date", "dir": "desc"}]}', 1),
  ('startup-core-strengths', 'All', 'table', '{"columns": ["title", "week", "use_in_diagnostic", "status", "what_it_teaches", "drive"], "sort": [{"key": "week", "dir": "asc"}]}', 0)
) as v(slug, name, kind, config, position) on c.slug = v.slug;
