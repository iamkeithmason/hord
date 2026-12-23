// HORD-104 (Keith, 22 Dec 2026): a short summary and a suggested next step above a row's text, on the tables Keith turns
// it on for. Hord writes each one itself, seconds after the text is saved (summarise.ts calls the model). A summary is
// kept with a fingerprint of the text it was written from, so nothing is written twice until that text changes. It never
// touches the row itself: not its text, its columns or its last edited time.
import { HordError } from "./model.ts";
import { Actor, type Collection, fetchRecord, getCollection, logEvent, onText, sql } from "./store.ts";
import { apiKey, summarise } from "./summarise.ts";

// About a page of text. Shorter rows are quicker to read than to summarise; past the upper limit one call would cost
// more than ten ordinary ones.
export const SUMMARY_MIN_CHARS = 1500, SUMMARY_MAX_CHARS = 200_000;
// The most calls in any 24 hours, whatever happens, so a loop or a big import can't run up a bill.
export const SUMMARIES_PER_DAY = 100;
const TRIES_PER_TEXT = 3;
// The app saves every second or so while Keith types: wait for a pause before the first summary, and longer before a rewrite.
const SETTLE_MS = 12_000, REWRITE_MS = 60_000;
// A function has about 150 seconds to live. No call starts after the first 60, so the last can finish.
const SWEEP_MS = 60_000, AT_ONCE = 3;

const WHO: Actor = { actor: "claude", via: "app" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Work that goes on after the answer has gone. It never fails the save that started it.
function later(job: Promise<unknown>) {
  const safe = job.catch((e) => console.error("summaries:", e instanceof Error ? e.message : e));
  (globalThis as any).EdgeRuntime?.waitUntil?.(safe);
}

// Turn summaries on or off for a table (the app only: which tables have them is Keith's choice). Off hides them and
// keeps them, so turning it back on costs nothing.
export async function setSummaries(args: { collection?: string; on?: unknown }, who: Actor) {
  if (typeof args.on !== "boolean") throw new HordError("Say whether summaries are on: true or false.");
  const c = await getCollection(String(args.collection ?? ""));
  await sql`update hord.collections set summaries = ${args.on} where id = ${c.id}`;
  await logEvent(who, args.on ? "summaries_on" : "summaries_off", null, c.id);
  const [{ n }] = await sql`select count(*)::int as n from hord.records where collection_id = ${c.id}
    and length(body) between ${SUMMARY_MIN_CHARS} and ${SUMMARY_MAX_CHARS}`;
  if (args.on) catchUp(c.id);
  return { collection: c.slug, summaries: args.on, long_rows: n, ready: !!apiKey() };
}

// A row's summary for fetch: null where the table has none or none is written. stale: the text has changed since.
export async function summaryOf(recordId: string) {
  try {
    const [s] = await sql`select s.gist, s.next_step, s.hidden, s.written_at, s.source_hash <> md5(r.body) as stale
      from hord.summaries s join hord.records r on r.id = s.record_id join hord.collections c on c.id = r.collection_id
      where s.record_id = ${recordId} and c.summaries and s.gist is not null`;
    return s ? { gist: s.gist, next_step: s.next_step, hidden: s.hidden, written_at: s.written_at, stale: s.stale } : null;
  } catch (e) { if (/hord\.summaries|summaries does not exist/i.test(String(e))) return null; throw e; } // before the table exists
}

export async function hideSummary(args: { id?: string; hidden?: unknown }, who: Actor) {
  const { record } = await fetchRecord(String(args.id ?? ""));
  const hidden = args.hidden !== false;
  await sql`update hord.summaries set hidden = ${hidden} where record_id = ${record.id}`;
  await logEvent(who, hidden ? "summary_hide" : "summary_show", record.id, record.collection_id ?? null);
  return { id: record.id, summary: await summaryOf(record.id) };
}

// Take a row to summarise, or null when it shouldn't be: its table is off, it is short, it already has a summary of this
// text, Keith hid it, another call has it, it has had its tries, the API was failing minutes ago, or the day's limit is
// spent. The lock makes the count and the claim one step, so calls arriving together can't both pass.
async function claim(id: string): Promise<{ call: string; collection_id: string; title: string | null; body: string; version: string } | null> {
  return await sql.begin(async (tx: any) => {
    await tx`select pg_advisory_xact_lock(hashtext('hord.summary_calls'))`;
    const [row] = await tx`select r.collection_id, r.title, r.body, md5(r.body) as version
      from hord.records r join hord.collections c on c.id = r.collection_id left join hord.summaries s on s.record_id = r.id
      where r.id = ${id} and c.summaries and length(r.body) between ${SUMMARY_MIN_CHARS} and ${SUMMARY_MAX_CHARS}
        and (s.record_id is null or (not s.hidden and s.source_hash <> md5(r.body)))
        and (select count(*) from hord.summary_calls k where k.at > now() - interval '24 hours' and k.outcome is distinct from 'service') < ${SUMMARIES_PER_DAY}
        and not exists (select 1 from hord.summary_calls k where k.outcome = 'service' and k.at > now() - interval '10 minutes')
        and not exists (select 1 from hord.summary_calls k where k.record_id = r.id and k.source_hash = md5(r.body) and k.at > now() - interval '10 minutes')
        and (select count(*) from hord.summary_calls k where k.record_id = r.id and k.source_hash = md5(r.body) and k.outcome is distinct from 'service') < ${TRIES_PER_TEXT}`;
    if (!row) return null;
    const [k] = await tx`insert into hord.summary_calls (record_id, source_hash) values (${id}, ${row.version}) returning id`;
    return { ...row, call: k.id };
  });
}

// One summary, start to finish. False when the API isn't answering, so a sweep knows to stop.
async function writeOne(id: string, key: string): Promise<boolean> {
  const row = await claim(id);
  if (!row) return true;
  const out = await summarise(row, key);
  await sql`update hord.summary_calls set outcome = ${out.outcome}, detail = ${"detail" in out ? out.detail : null},
    tokens_in = ${"tokens_in" in out ? out.tokens_in : null}, tokens_out = ${"tokens_out" in out ? out.tokens_out : null} where id = ${row.call}`;
  if (out.outcome === "service") return false;
  if (out.outcome === "unusable") return true;
  const gist = out.outcome === "written" ? out.gist : null, next = out.outcome === "written" ? out.next_step : null;
  await sql`insert into hord.summaries (record_id, gist, next_step, source_hash) values (${id}, ${gist}, ${next}, ${row.version})
    on conflict (record_id) do update set gist = excluded.gist, next_step = excluded.next_step, source_hash = excluded.source_hash, written_at = now()
    where not hord.summaries.hidden`;
  await logEvent(WHO, "summary_write", id, row.collection_id);
  return true;
}

// Every long row in a table still without a summary of its present text, newest first, a few at a time: the rows there
// when it is turned on, and any an import, a move or a failed call left behind. What one sweep can't finish, the next does.
async function sweep(collectionId: string, key: string) {
  const end = Date.now() + SWEEP_MS;
  const ids = (await sql`select r.id from hord.records r join hord.collections c on c.id = r.collection_id left join hord.summaries s on s.record_id = r.id
    where c.id = ${collectionId} and c.summaries and length(r.body) between ${SUMMARY_MIN_CHARS} and ${SUMMARY_MAX_CHARS}
      and r.updated_at < now() - interval '1 minute'
      and (s.record_id is null or (not s.hidden and s.source_hash <> md5(r.body)))
    order by r.created_at desc, r.id limit ${SUMMARIES_PER_DAY}`).map((r: any) => r.id as string);
  let going = true;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (going && ids.length && Date.now() < end) if (!(await writeOne(ids.shift()!, key))) going = false;
  }));
}

// Called when a table is turned on, and each time it is opened while it is on.
export function catchUp(collectionId: string) {
  const key = apiKey();
  if (key) later(sweep(collectionId, key));
}

// After a save that changed a row's text: wait for the typing to stop, then write it. If the text has moved on by then,
// the save that moved it has its own wait, so a spell of typing makes one call, not one a second.
async function afterSave(c: Collection, id: string, body: string, made: boolean, key: string) {
  const [t] = await sql`select c.summaries, exists (select 1 from hord.summaries s where s.record_id = ${id}) as had from hord.collections c where c.id = ${c.id}`;
  if (!t?.summaries) return;
  if (!made) {
    await sleep(t.had ? REWRITE_MS : SETTLE_MS);
    const [now] = await sql`select body from hord.records where id = ${id}`;
    if (now?.body !== body) return;
  }
  await writeOne(id, key);
}

onText((c, id, body, made) => {
  const key = apiKey();
  if (key && body.length >= SUMMARY_MIN_CHARS && body.length <= SUMMARY_MAX_CHARS) later(afterSave(c, id, body, made, key));
});
