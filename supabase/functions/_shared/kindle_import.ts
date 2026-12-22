// HORD-67: writes Kindle highlights into Quotes and Books. kindle.ts holds the matching and the row shapes. One event is
// logged a call, not one a row, so a big import is a single card in Recent and leaves the rest of home alone.
import { fold } from "./model.ts";
import { cleanBooks, fitted, KindleBook, markRef, markRow, matchBook, Shelved } from "./kindle.ts";
import { Actor, Collection, getCollection, logEvent, sql } from "./store.ts";

async function shelfRow(c: Collection, b: KindleBook, shelf: Shelved[], q: Collection): Promise<Shelved | null> {
  const [kept] = await sql`select id, title from hord.records where collection_id = ${c.id} and source_ref = ${"kindle:" + b.asin}`;
  if (kept) return kept as unknown as Shelved;
  // A book Keith linked by hand, or that an earlier run matched, stays the book for its new highlights.
  const link = q.schema.find((p) => p.type === "relation" && p.to === c.id);
  if (link) {
    const [used] = await sql`select t.id, t.title from hord.records r join hord.records t on t.id::text = r.props->${link.key}->>0
      where r.collection_id = ${q.id} and starts_with(r.source_ref, ${`kindle:${b.asin}:`}) and t.collection_id = ${c.id} limit 1`;
    if (used) return used as unknown as Shelved;
  }
  return matchBook(b, shelf);
}

/** dry: says what would happen and writes nothing. */
export async function importKindle(args: { books?: unknown; dry?: boolean }, who: Actor) {
  const books = cleanBooks(args.books);
  const q = await getCollection("quotes"), c = await getCollection("books");
  const col = (name: string) => c.schema.find((p) => fold(p.name) === name)?.key ?? name;
  const shelf = (await sql`select id, title, props->>${col("author")} as author, props->>${col("source")} as source
    from hord.records where collection_id = ${c.id} order by created_at, id`) as unknown as Shelved[];
  const binned = new Set((await sql`select r->>'source_ref' as ref from hord.bin b, jsonb_array_elements(b.payload->'records') r
    where b.collection_id = ${q.id} and r->>'source_ref' like 'kindle:%'`).map((r: any) => r.ref));
  const out: { asin: string; title: string; book: { id: string; title: string } | null; made: boolean; added: number; had: number }[] = [];
  let made = 0;
  for (const b of books) {
    // One row a highlight, even if Amazon lists it twice; what Keith put in the bin stays there.
    const marks = [...new Map(b.marks.map((m) => [markRef(b.asin, m), m])).entries()].filter(([ref]) => !binned.has(ref)).map(([, m]) => m);
    let book = await shelfRow(c, b, shelf, q), isNew = false;
    if (!book && marks.length) {
      isNew = true;
      if (!args.dry) {
        const props = fitted(c.schema, { Author: b.author, Status: "Unsorted", Source: "Kindle (owned)", Cover: b.cover });
        const [r] = await sql`insert into hord.records (collection_id, title, props, body, source_ref)
          values (${c.id}, ${b.title}, ${sql.json(props as any)}, '', ${"kindle:" + b.asin})
          on conflict (collection_id, source_ref) do update set title = hord.records.title returning id, title`;
        book = { id: r.id, title: r.title };
        made++;
      }
    }
    const rows = marks.map((m) => markRow(q.schema, b, m, book?.id ?? null));
    let added = 0;
    if (args.dry) {
      const [{ n }] = await sql`select count(*)::int as n from hord.records where collection_id = ${q.id} and source_ref = any(${rows.map((r) => r.ref)}::text[])`;
      added = rows.length - n;
    } else if (rows.length) {
      const done = await sql`insert into hord.records (collection_id, title, props, body, source_ref)
        select ${q.id}::uuid, x.title, x.props, x.body, x.ref from jsonb_to_recordset(${sql.json(rows as any)}) as x(title text, props jsonb, body text, ref text)
        on conflict (collection_id, source_ref) do update set props = excluded.props || hord.records.props, updated_at = now()
          where (excluded.props || hord.records.props) is distinct from hord.records.props
        returning (xmax = 0) as fresh`;
      added = done.filter((r: any) => r.fresh).length;
    }
    out.push({ asin: b.asin, title: b.title, book: book ? { id: book.id, title: book.title } : null, made: isNew, added, had: b.marks.length - added });
  }
  if (!args.dry) {
    const added = out.reduce((n, b) => n + b.added, 0);
    if (added) await logEvent(who, "import", null, q.id, { from: "kindle", added, books: books.length });
    if (made) await logEvent(who, "import", null, c.id, { from: "kindle", added: made });
  }
  return { books: out };
}
