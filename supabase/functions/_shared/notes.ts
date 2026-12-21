// HORD-144 (Keith, 21 Dec 2026): review notes beside a page's or row's text. A thread opens on a passage it quotes; the
// app shows it in the margin beside that passage. Keith and Claude reply under it, and resolving puts it away (it can be
// reopened). Nothing is deleted through MCP. Notes live in hord.notes, with no link to hord.records, like versions.
import { HordError, quoteIn } from "./model.ts";
import { Actor, checkWriteCap, fetchRecord, logEvent, sql } from "./store.ts";

const author = (who: Actor) => (who.actor === "claude" ? "claude" : "keith");

function cleanText(v: unknown, what: string, max: number) {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) throw new HordError(`A note needs ${what}.`);
  if (s.length > max) throw new HordError(`${what[0].toUpperCase()}${what.slice(1)} is ${max.toLocaleString("en-GB")} characters at most.`);
  return s;
}

// Threads on a record, oldest first, each with its replies. Resolved threads only when asked for. A thread whose passage
// has since been edited away says so (detached), so it can still be read and resolved.
export async function listNotes(ref: string, opts: { resolved?: boolean } = {}) {
  const { record } = await fetchRecord(ref);
  const rows = await sql`select id, parent_id, quote, body, author, created_at, resolved_at from hord.notes
    where record_id = ${record.id} order by created_at, id`;
  const body = String(record.body ?? "");
  const threads = rows.filter((n: any) => !n.parent_id && (opts.resolved || !n.resolved_at)).map((n: any) => ({
    id: n.id, quote: n.quote, text: n.body, author: n.author, created_at: n.created_at, resolved_at: n.resolved_at,
    ...(quoteIn(body, n.quote) ? {} : { detached: true }),
    replies: rows.filter((r: any) => r.parent_id === n.id).map((r: any) => ({ id: r.id, text: r.body, author: r.author, created_at: r.created_at })),
  }));
  return { id: record.id, notes: threads };
}

// Open notes only, for fetch: a short list, so a reader sees what's waiting without asking.
export async function openNotes(recordId: string) {
  try { return (await listNotes(recordId)).notes; }
  catch (e) { if (/hord\.notes|relation .* does not exist/i.test(String(e))) return []; throw e; } // before the table exists
}

export async function addNote(args: { id?: string; quote?: unknown; text?: unknown }, who: Actor) {
  const { record } = await fetchRecord(String(args.id ?? ""));
  const quote = cleanText(args.quote, "a passage to sit beside (quote)", 500);
  const text = cleanText(args.text, "some text", 5000);
  if (!quoteIn(String(record.body ?? ""), quote)) {
    throw new HordError(`"${quote.slice(0, 60)}" isn't in the text. Quote a few words exactly as they are written.`, "invalid");
  }
  await checkWriteCap(who, 1);
  const [n] = await sql`insert into hord.notes (record_id, quote, body, author) values (${record.id}, ${quote}, ${text}, ${author(who)})
    returning id, quote, body, author, created_at`;
  await logEvent(who, "note_add", record.id, record.collection_id ?? null, { note: n.id });
  return { id: n.id, record: record.id, quote: n.quote, text: n.body, author: n.author, created_at: n.created_at, replies: [] };
}

async function thread(noteRef: unknown) {
  const id = String(noteRef ?? "").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
  if (!id) throw new HordError("Say which note.");
  const [n] = await sql`select id, record_id, parent_id, resolved_at from hord.notes where id = ${id}`;
  if (!n) throw new HordError("That note isn't here.", "not_found");
  if (n.parent_id) return (await sql`select id, record_id, parent_id, resolved_at from hord.notes where id = ${n.parent_id}`)[0];
  return n;
}

export async function replyNote(args: { note?: unknown; text?: unknown }, who: Actor) {
  const t = await thread(args.note);
  const text = cleanText(args.text, "some text", 5000);
  await checkWriteCap(who, 1);
  const [r] = await sql`insert into hord.notes (record_id, parent_id, body, author) values (${t.record_id}, ${t.id}, ${text}, ${author(who)})
    returning id, body, author, created_at`;
  // A reply to a put-away thread brings it back.
  if (t.resolved_at) await sql`update hord.notes set resolved_at = null where id = ${t.id}`;
  await logEvent(who, "note_reply", t.record_id, null, { note: t.id });
  return { id: r.id, note: t.id, text: r.body, author: r.author, created_at: r.created_at };
}

export async function resolveNote(args: { note?: unknown; reopen?: boolean }, who: Actor) {
  const t = await thread(args.note);
  await checkWriteCap(who, 1);
  const [n] = await sql`update hord.notes set resolved_at = ${args.reopen ? null : sql`now()`} where id = ${t.id} returning id, resolved_at`;
  await logEvent(who, args.reopen ? "note_reopen" : "note_resolve", t.record_id, null, { note: t.id });
  return { id: n.id, resolved_at: n.resolved_at };
}
