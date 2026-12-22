// HORD-67: Kindle highlights, many books in one go. The reader button on Amazon's notebook page hands Hord every book and
// its highlights; each highlight becomes a row of Quotes linked to its row in Books. A highlight is known by its book,
// its location and how it opens (kept as source_ref), so a second run adds what's new and fills blanks, and never
// duplicates a row or writes over one. Pure functions here; kindle_import.ts reads and writes.
import { fold, HordError, PropDef, validateProps } from "./model.ts";

export interface Mark { loc?: number | null; page?: string; colour?: string; text?: string; note?: string }
export interface KindleBook { asin: string; title: string; author?: string; cover?: string; marks: Mark[] }
export interface Shelved { id: string; title: string; author?: string | null; source?: string | null }

export const MAX_BOOKS = 50, MAX_MARKS = 400;

const words = (s: string) => fold(s).replace(/&/g, " and ").replace(/['’`.]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const whole = (t: string) => words(t).replace(/^(the|a|an) /, "");
// The title without its subtitle, series or edition: what comes before the first colon, bracket or spaced dash.
const short = (t: string) => whole(t.split(/[:(\[]| [-–—] /)[0]);
const numbers = (t: string) => (words(t).match(/\b\d+\b/g) ?? []).sort().join(" ");
const names = (a: string | null | undefined) => new Set(words(a ?? "").split(" ").filter((w) => w.length > 2 && w !== "and" && w !== "the"));

function sameAuthor(a?: string | null, b?: string | null) {
  const x = names(a), y = names(b);
  return !x.size || !y.size || [...x].some((w) => y.has(w));
}

/** The row in Books that a Kindle book already has. The whole title wins; else the title before its subtitle, by a shared
 * author. Two volumes of one work never match each other: where both titles carry numbers, the numbers must agree. */
export function matchBook(k: { title: string; author?: string }, books: Shelved[]): Shelved | null {
  const fits = books.filter((b) => sameAuthor(k.author, b.author));
  const kindleFirst = (list: Shelved[]) => list.find((b) => /^kindle/i.test(b.source ?? "")) ?? list[0] ?? null;
  const exact = fits.filter((b) => whole(b.title) === whole(k.title));
  if (exact.length) return kindleFirst(exact);
  const s = short(k.title), n = numbers(k.title);
  if (!s) return null;
  return kindleFirst(fits.filter((b) => short(b.title) === s && (!n || !numbers(b.title) || numbers(b.title) === n)));
}

function hash(s: string) { // FNV-1a: short and steady, only to tell apart highlights that share a location
  let h = 0x811c9dc5;
  for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(36);
}
export function markRef(asin: string, m: Mark) {
  const text = words(m.text ?? "");
  return `kindle:${asin}:${m.loc ?? `p${words(m.page ?? "")}`}:${text ? hash(text.slice(0, 24)) : `n${hash(words(m.note ?? ""))}`}`;
}

/** A row's title: the highlight itself, cut on a word when it runs long. The whole text is the row's body. */
export function markTitle(m: Mark) {
  const s = (m.text || m.note || "").replace(/\s+/g, " ").trim();
  return s.length <= 200 ? s : s.slice(0, 199).replace(/\s+\S*$/, "") + "…";
}

const clean = (s: unknown, max: number) => String(s ?? "").trim().slice(0, max);
export function cleanBooks(input: unknown): KindleBook[] {
  if (!Array.isArray(input) || !input.length) throw new HordError("books must be a list of at least one book.");
  if (input.length > MAX_BOOKS) throw new HordError(`Send at most ${MAX_BOOKS} books a call.`);
  const out = input.map((b: any) => {
    const asin = clean(b?.asin, 40), title = clean(b?.title, 500);
    if (!/^[A-Za-z0-9_-]+$/.test(asin) || !title) throw new HordError("Every book needs its Amazon id and a title.");
    const marks: Mark[] = (Array.isArray(b.marks) ? b.marks : []).map((m: any) => ({
      loc: Number.isSafeInteger(m?.loc) && m.loc >= 0 ? m.loc : null, page: clean(m?.page, 20), colour: clean(m?.colour, 20),
      text: clean(m?.text, 20000), note: clean(m?.note, 10000),
    })).filter((m: Mark) => m.text || m.note);
    const cover = clean(b.cover, 1000);
    return { asin, title, author: clean(b.author, 300), cover: /^https:\/\//i.test(cover) ? cover : "", marks };
  });
  if (out.reduce((n, b) => n + b.marks.length, 0) > MAX_MARKS) throw new HordError(`Send at most ${MAX_MARKS} highlights a call.`);
  return out;
}

// Only what the table has a column for, and only options it already has, so a renamed or removed column costs nothing else.
export function fitted(schema: PropDef[], want: Record<string, unknown>) {
  const input: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(want)) {
    const p = schema.find((x) => fold(x.name) === fold(name));
    if (!p || v === null || v === undefined || v === "") continue;
    if ((p.type === "select" || p.type === "status") && !p.options?.some((o) => fold(o.name) === fold(String(v)))) continue;
    input[p.name] = v;
  }
  return validateProps(schema, input, { partial: false });
}

export function markRow(schema: PropDef[], b: KindleBook, m: Mark, bookId: string | null) {
  return {
    ref: markRef(b.asin, m), title: markTitle(m), body: m.text ?? "",
    props: fitted(schema, { Author: b.author, Source: b.title, Origin: "Kindle", Note: m.note, Book: bookId ? [bookId] : null,
      Location: m.loc, Page: m.page, Colour: m.colour }),
  };
}
