// Photo covers (HORD-131; Keith, 22 Dec 2026): a page can wear a picture from Hopper, in the picture's own colours. With
// none it wears its area's foil. Hopper is only read. The chosen file is copied into Hord's bucket, so the cover stays if
// the note goes. The page keeps {from, image, note, y}; an address to show it is signed on each read, never stored.
import { colourOf, paletteScore } from "./colours.ts";
import { HordError } from "./model.ts";
import { ALL_PICTURES_BYTES, coverY, hopperFile, keepFile, pictureId, searchWords, signedFile, signedHopper } from "./pictures.ts";
import { type Actor, fetchRecord, logEvent, sql } from "./store.ts";

export type Cover = { from: "hopper"; image: string; note: string; y: number };

const PAGE = 24; // small versions are about 40 KB each, so a screenful is about 1 MB
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fileOf = (c: { image: string }) => pictureId(`hopper:${c.image}`);

/** Pictures to choose from. notes_for_ai leaves out locked and deleted notes; whole-page captures and examples of what
 *  not to do are left out here. Saved pictures come before pictures cut from web pages, newest first. A colour in the
 *  search finds pictures that hold it, the most of it first, then those whose words mention it. */
export async function coverPictures(args: { q?: unknown; offset?: unknown }) {
  const offset = Math.max(0, Math.floor(Number(args.offset ?? 0)) || 0);
  const typed = String(args.q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const colours = [...new Set(typed.map(colourOf).filter((c): c is string => !!c))];
  const every = (words: string[]) => { const w = searchWords(words.join(" ")); return w.length ? w : ["%"]; };
  const words = every(typed), rest = every(typed.filter((w) => !colourOf(w)));
  const from = sql`from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
    where a.mime in ('image/jpeg', 'image/png', 'image/webp') and a.thumbnail_path is not null and a.width >= 500
      and coalesce(a.image_role, 'figure') in ('figure', 'inline')
      and not coalesce(n.anti_reference, false) and not coalesce(n.archived, false)`;
  const text = sql`concat_ws(' ', n.title, n.summary, n.why_saved, array_to_string(n.aesthetics, ' '), a.caption)`;
  const order = sql`order by (n.medium = 'image') desc nulls last, n.created_at desc, a.id`;
  let rows: any[];
  if (!colours.length) {
    rows = await sql`select a.id, a.thumbnail_path, a.caption, n.title, n.summary ${from} and ${text} ilike all (${words}::text[])
      ${order} limit ${PAGE + 1} offset ${offset}`;
  } else {
    const all = await sql`select a.id, a.thumbnail_path, left(a.caption, 140) as caption, n.title, left(n.summary, 140) as summary,
        ${text} ilike all (${words}::text[]) as said, coalesce(n.medium = 'image', false) as saved,
        coalesce(nullif(a.design_read->'measured'->'palette', '[]'::jsonb), a.design_read->'palette') as palette
      ${from} and ${text} ilike all (${rest}::text[]) ${order}`;
    rows = all.map((r: any) => ({ ...r, score: paletteScore(colours, r.palette) })).filter((r: any) => r.score || r.said)
      .sort((a: any, b: any) => Number(b.score > 0) - Number(a.score > 0) || Number(b.saved) - Number(a.saved) || b.score - a.score)
      .slice(offset, offset + PAGE + 1);
  }
  const page = rows.slice(0, PAGE);
  const at = await signedHopper(page.map((r: any) => r.thumbnail_path));
  return {
    pictures: page.filter((r: any) => at.has(r.thumbnail_path)).map((r: any) => ({
      id: r.id, thumb: at.get(r.thumbnail_path)!, label: String(r.caption || r.title || r.summary || "A picture").slice(0, 140),
    })),
    ...(rows.length > PAGE ? { next_offset: offset + PAGE } : {}),
  };
}

/** A page as the app reads it: its cover with an address that works for a day. No address, and the app shows the foil. */
export async function withCoverUrl<T extends { cover?: any }>(page: T): Promise<T> {
  if (!page.cover) return page;
  const url = await fileOf(page.cover).then(signedFile).catch(() => null);
  return { ...page, cover: { ...page.cover, url } };
}

async function keepCopy(image: string, path: string) {
  const id = await fileOf({ image });
  const [had] = await sql`select 1 from hord.pictures where id = ${id} and bytes is not null`;
  if (had) return;
  const f = await hopperFile(path);
  if ("reason" in f) throw new HordError(`That picture can't be a cover: ${f.reason}.`);
  const [{ used }] = await sql`select coalesce(sum(bytes), 0)::bigint as used from hord.pictures`;
  if (Number(used) + f.bytes.byteLength > ALL_PICTURES_BYTES) throw new HordError("Hord's 100 MB for pictures is full, so it can't keep this one.");
  await keepFile(id, f);
  await sql`insert into hord.pictures (id, src, type, bytes) values (${id}, ${`hopper:${image}`}, ${f.type}, ${f.bytes.byteLength})
    on conflict (id) do update set type = excluded.type, bytes = excluded.bytes, reason = null, tried_at = now()`;
}

/** Sets a page's cover, moves it (the same picture with another y), or takes it off (image null). */
export async function setCover(args: { id?: unknown; image?: unknown; y?: unknown }, who: Actor) {
  const { record } = await fetchRecord(String(args.id ?? ""));
  if (record.collection_id) throw new HordError("Only pages have a cover.");
  let cover: Cover | null = null;
  if (args.image !== null) {
    const image = String(args.image ?? "");
    if (!UUID.test(image)) throw new HordError("Say which of Hopper's pictures to use.", "invalid");
    const now = record.cover as Cover | null;
    if (now?.image === image) cover = { ...now, y: coverY(args.y) }; // kept already, even if Hopper has since let it go
    else {
      const [a] = await sql`select a.id, a.note_id, a.storage_path from hopper.attachments a join hopper.notes_for_ai n on n.id = a.note_id
        where a.id = ${image}`;
      if (!a) throw new HordError("That picture isn't in Hopper any more.", "not_found");
      await keepCopy(a.id, a.storage_path);
      cover = { from: "hopper", image: a.id, note: a.note_id, y: coverY(args.y) };
    }
  }
  await sql`update hord.records set cover = ${cover ? sql.json(cover) : null} where id = ${record.id}`;
  await logEvent(who, "cover", record.id, null, { image: cover?.image ?? null });
  return withCoverUrl({ id: record.id as string, cover });
}
