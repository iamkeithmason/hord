-- Search text from property values as plain text, not as JSON.
-- The v1 column cast a JSON array to text, so a line break became the two characters \n and glued itself to the
-- next word: "\nFind it:" read as "nfind", and whole-word search missed every "Find it:" line. Derived data only.

create or replace function hord.props_text(p jsonb) returns text
language sql immutable parallel safe
as $$ select coalesce(string_agg(value, ' '), '') from jsonb_each_text(p) $$;

alter table hord.records drop column search_text;
alter table hord.records add column search_text text generated always as (
  lower(title || ' ' || hord.props_text(props) || ' ' || body)
) stored;
