-- Parked actions views: show Doing, then Parked, then Waiting, and rank rows within each field
-- the way the Monday clerk's briefing does (overdue, due within 7 days, then oldest Last touched).
update hord.views
set config = config || '{"group_order": ["Doing", "Parked", "Waiting"], "rank": "clerk"}'::jsonb
where collection_id = (select id from hord.collections where slug = 'parked-actions')
  and name in ('Open', 'Board');
