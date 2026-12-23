-- HORD-131 (Keith, 22 Dec 2026): a page can wear a picture from Hopper as its cover, in the picture's own colours.
-- Null means the area's foil. Pages only. cover = {from: 'hopper', image: the attachment's id, note: its note's id, y: 0 to 100}.
alter table hord.records add column cover jsonb;
alter table hord.records add constraint records_cover_check
  check (cover is null or (collection_id is null and cover->>'from' = 'hopper' and cover ? 'image'));
