-- HORD-59: a view may be a calendar, placing rows by one date column (config.date_by).
alter table hord.views drop constraint views_kind_check,
  add constraint views_kind_check check (kind = any (array['table', 'board', 'calendar']));
