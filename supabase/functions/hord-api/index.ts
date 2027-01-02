import "jsr:@supabase/functions-js/edge-runtime.d.ts";
// Hord API, version 3 (10 Dec 2026: home shelves, area summaries, new areas, row templates; v2 9 Dec: areas, pages and pins): everything the app calls, plus the Notion import.
// POST {action, ...}. The app signs in as the owner (Supabase Auth); the import uses the invoke token (x-hord-token).
// Shares validation, the event log and the store with hord-mcp (_shared/), so both behave the same way.
import { caller } from "../_shared/auth.ts";
import { linkFacts } from "../_shared/linkimage.ts";
import { HordError } from "../_shared/model.ts";
import {
  Actor, binCollection, fillImages, binRecord, createPage, createRecords, deleteRecord, listBin, restoreBin, fetchRecord, linkedFrom, mentionedIn, listVersions, getVersion, restoreVersion, logUsage, getCollection, getViews, importRecords, listCollections, copyAllPictures, pictureCopy,
  move, outline, pageOut, queryRecords, recordOut, searchRecords, setIcon, setPinned, sql, updateRecord, withLinks,
} from "../_shared/store.ts";
import { createCollection, editColumn, editView, moveRow } from "../_shared/columns.ts";
import { addNote, listNotes, openNotes, replyNote, resolveNote } from "../_shared/notes.ts";
import { catchUp, hideSummary, setSummaries, summaryOf } from "../_shared/summaries.ts";
import { importKindle } from "../_shared/kindle_import.ts";
import { coverPictures, setCover, withCoverUrl } from "../_shared/covers.ts";
import { areaIndex } from "../_shared/areas.ts";
import { answerShelf, createArea, home, setSummary, setTemplate, shelf, suggested } from "../_shared/home.ts";

const ALLOWED_ORIGINS = (Deno.env.get("HORD_APP_ORIGINS") ?? "https://hord-keith.vercel.app,http://localhost:4173").split(",");
const APP: Actor = { actor: "keith", via: "app" };

function cors(req: Request) {
  const origin = req.headers.get("origin") ?? "";
  return {
    "access-control-allow-origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "access-control-allow-headers": "authorization, content-type, x-hord-token, apikey",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "7200", // the browser asks before its first call, not every few seconds
    vary: "origin",
  };
}

const ACTIONS: Record<string, (b: any, who: string) => Promise<unknown>> = {
  collections: async () => listCollections(),
  collection: async (b) => {
    const c = await getCollection(b.collection);
    const [[t], views] = await Promise.all([sql`select * from hord.collections where id = ${c.id}`, getViews(c.id)]);
    if (t?.summaries) catchUp(c.id); // HORD-104: any long row still waiting for its summary
    return { ...c, template: t?.template ?? "", summaries: !!t?.summaries, views };
  },
  query: async (b) => queryRecords(await getCollection(b.collection), b, 300), // the app reads whole views
  search: async (b) => searchRecords(b.query, b.collection, b.limit ?? 30),
  fetch: async (b) => {
    const { record, collection } = await fetchRecord(b.id);
    if (!collection) { // HORD-144: notes come with the read
      const [page, notes] = await Promise.all([pageOut(record).then(withCoverUrl), openNotes(record.id)]);
      return { ...page, notes };
    }
    const [[linked], linked_from, notes, summary] = await Promise.all([withLinks([record], collection), linkedFrom(record.id), openNotes(record.id), summaryOf(record.id)]);
    return { ...recordOut(linked, collection), pinned: !!record.pinned, created_at: record.created_at, updated_at: record.updated_at,
      linked_from, notes, summary }; // HORD-85: rows list what links to them too
  },
  // HORD-115: what names a page or row without linking it, asked for once the page is showing.
  mentions: async (b) => { const { record } = await fetchRecord(b.id); return { rows: await mentionedIn(record.id, record.title) }; },
  // HORD-113: page history. versions lists, version reads one whole, restore_version puts it back.
  versions: async (b) => listVersions(b.id),
  version: async (b) => getVersion(b.id, b.version),
  restore_version: async (b) => {
    const out: any = await restoreVersion(b.id, b.version, APP);
    return out.collection ? out : pageOut((await fetchRecord(b.id)).record);
  },
  // HORD-144: review notes beside a page's or row's text, from Keith in the app or Claude through MCP.
  notes: async (b) => listNotes(b.id, { resolved: !!b.resolved }),
  add_note: async (b) => addNote(b, APP),
  reply_note: async (b) => replyNote(b, APP),
  resolve_note: async (b) => resolveNote(b, APP),
  // HORD-104: which tables have summaries, and putting one row's away.
  summaries: async (b) => setSummaries(b, APP),
  hide_summary: async (b) => hideSummary(b, APP),
  outline: async () => outline(),
  area: async (b) => areaIndex(b),
  home: async (b) => home(b),
  suggested: async () => ({ shelves: await suggested() }),
  shelf: async (b) => shelf(b),
  shelf_answer: async (b) => answerShelf(b, APP),
  area_summary: async (b) => setSummary(b, APP),
  create_area: async (b) => createArea(b, APP),
  template: async (b) => setTemplate(b, APP),
  create_page: async (b) => createPage(b, APP),
  move: async (b) => move(b, APP),
  pin: async (b) => setPinned(b, APP),
  set_icon: async (b) => setIcon(b, APP),
  // HORD-131: a page's cover, chosen from the pictures in Hopper.
  cover_pictures: async (b) => coverPictures(b),
  set_cover: async (b) => setCover(b, APP),
  column: async (b) => editColumn(b, APP),
  create_collection: async (b) => createCollection(b, APP),
  view: async (b) => editView(b, APP),
  move_row: async (b) => moveRow(b, APP),
  create: async (b) => createRecords(await getCollection(b.collection), b.records, APP),
  update: async (b) => {
    const out: any = await updateRecord(b.id, b, APP);
    return out.collection ? out : pageOut((await fetchRecord(b.id)).record);
  },
  // HORD-68: delete moves to the bin; discard removes for good, only to undo something just made (a duplicate).
  delete: async (b) => b.collection && !b.id ? binCollection(b.collection, APP) : binRecord(b.id, APP),
  discard: async (b) => deleteRecord(b.id, APP),
  bin: async () => listBin(),
  // 16 Dec 2026: pictures for rows from their links (the shop page's own product picture, kept as an address).
  fill_images: async (b) => fillImages(await getCollection(b.collection), b, APP),
  // HORD-135: a link shared from the phone, read for its picture and price before the row is kept.
  link_facts: async (b) => {
    const link = String(b.link ?? "");
    if (!/^https?:\/\//i.test(link)) throw new HordError("link_facts needs a web address.");
    return linkFacts(link);
  },
  // HORD-67: Kindle highlights into Quotes, linked to Books; dry says what would come in.
  kindle: async (b) => importKindle(b, APP),
  // HORD-134: Hord's copy of a picture whose own address has stopped working, and the run that copies what has none yet.
  picture_copy: async (b) => pictureCopy(b.src),
  copy_pictures: async (b) => copyAllPictures(b),
  restore: async (b) => restoreBin(b.bin, APP),
  // HORD-122: the app's usage lines, in batches (names and ids only; cleaned in the store).
  usage: async (b) => logUsage("app", b.device, b.session, b.events),
  import: async (b, who) => {
    if (who !== "invoke") throw new HordError("The import needs the invoke token.", "forbidden");
    return importRecords(await getCollection(b.collection), b.records);
  },
};

Deno.serve(async (req: Request) => {
  const headers = { "content-type": "application/json", ...cors(req) };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    if (req.method !== "POST") return new Response(JSON.stringify({ error: "POST only" }), { status: 405, headers });
    const who = await caller(req, { staticToken: false });
    if (who === "forbidden") return new Response(JSON.stringify({ error: "This account isn't Hord's owner." }), { status: 403, headers });
    if (!who) return new Response(JSON.stringify({ error: "Sign in first." }), { status: 401, headers });
    const body = await req.json().catch(() => null);
    const fn = ACTIONS[body?.action];
    if (!fn) return new Response(JSON.stringify({ error: `Unknown action. Actions: ${Object.keys(ACTIONS).join(", ")}.` }), { status: 400, headers });
    return new Response(JSON.stringify(await fn(body, who)), { headers });
  } catch (e) {
    if (e instanceof HordError) {
      const status = e.code === "not_found" ? 404 : e.code === "forbidden" ? 403 : e.code === "rate_limited" ? 429 : 400;
      return new Response(JSON.stringify({ error: e.message }), { status, headers });
    }
    return new Response(JSON.stringify({ error: `Hord error: ${String(e).slice(0, 300)}` }), { status: 500, headers });
  }
});
