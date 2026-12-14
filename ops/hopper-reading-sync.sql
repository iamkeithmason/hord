-- HORD-69: copy readable text from Hopper into Hord's Reading library.
-- Re-runnable: a Hopper note already copied (source_ref 'hopper:<note id>') is skipped.
-- Reads the hopper schema only; writes only hord.records in the reading-library table.
-- Run on request (Supabase SQL editor or execute_sql). Holds no rows or secrets.

with lib as (
  select id from hord.collections where slug = 'reading-library'
),
-- Videos: one row per live note, from its longest transcript.
videos as (
  select distinct on (n.id)
    n.id as note_id,
    coalesce(nullif(l.page_title, ''), nullif(n.title, ''), 'Untitled video') as title,
    jsonb_strip_nulls(jsonb_build_object(
      'kind', 'Video transcript',
      'status', 'Unread',
      'author', nullif(l.creator, ''),
      'source_url', l.url,
      'hopper', 'https://hopper-keith.vercel.app/n/' || n.id,
      'saved', to_char(n.created_at, 'YYYY-MM-DD')
    )) as props,
    concat_ws(E'\n\n',
      case when coalesce(l.transcript_summary, '') <> '' then '## Summary' end,
      nullif(l.transcript_summary, ''),
      '## Transcript',
      l.transcript) as body,
    n.created_at
  from hopper.notes n
  join hopper.note_links l on l.note_id = n.id
  where n.deleted_at is null
    and length(coalesce(l.transcript, '')) > 200
  order by n.id, length(l.transcript) desc
),
-- Books: notes Hopper identified as a book, with their photographed text pages in page order.
books as (
  select
    n.id as note_id,
    coalesce(nullif(n.book_read #>> '{book,title}', ''), nullif(n.title, ''), 'Untitled book') as title,
    jsonb_strip_nulls(jsonb_build_object(
      'kind', 'Book pages',
      'status', 'Unread',
      'author', nullif(n.book_read #>> '{book,author}', ''),
      'hopper', 'https://hopper-keith.vercel.app/n/' || n.id,
      'saved', to_char(n.created_at, 'YYYY-MM-DD')
    )) as props,
    string_agg(
      concat_ws(E'\n\n',
        case when coalesce(a.book_read ->> 'page_label', '') <> '' then '## Page ' || (a.book_read ->> 'page_label') end,
        a.text_in_image),
      E'\n\n'
      order by nullif(regexp_replace(coalesce(a.book_read ->> 'page_label', ''), '\D', '', 'g'), '')::int nulls last, a.id
    ) as body,
    n.created_at
  from hopper.notes n
  join hopper.attachments a on a.note_id = n.id
  where n.deleted_at is null
    and n.book_read ->> 'status' = 'identified'
    and (a.book_read ->> 'is_text_page')::boolean is true
    and length(coalesce(a.text_in_image, '')) > 0
  group by n.id
),
src as (
  select * from videos
  union all
  select * from books where note_id not in (select note_id from videos)
)
insert into hord.records (collection_id, title, props, body, source_ref, created_at, updated_at)
select lib.id, s.title, s.props, s.body, 'hopper:' || s.note_id, now(), now()
from src s cross join lib
where not exists (
  select 1 from hord.records r
  where r.collection_id = lib.id and r.source_ref = 'hopper:' || s.note_id
)
returning title, props ->> 'kind' as kind, length(body) as chars;
