-- HORD-22: a view can be a gallery (rows as picture cards). Pictures are links in an image column; nothing is stored.
alter table hord.views drop constraint views_kind_check,
  add constraint views_kind_check check (kind in ('table', 'board', 'calendar', 'gallery'));
