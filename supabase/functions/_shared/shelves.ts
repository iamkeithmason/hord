// Home's shelves, the pure part (HORD-26, frame I): plain excerpts for cards and the names that several pages share.
// No database here, so it can be tested on its own (shelves_test.ts). home.ts reads the records and calls these.

// The opening words of a body as plain text, for a card: headings are skipped, links keep their words, marks go.
// List items are kept apart with " · " (critic round 2, Keith 19 Dec: "One point Another point" read as one sentence),
// and a cut ends on a whole word with "…".
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
export function excerpt(body: string, max = 140): string {
  let plain = "", prevItem = false;
  for (const raw of String(body ?? "").replace(/^#{1,6}\s.*$/gm, "").split("\n")) {
    const item = ITEM.test(raw);
    const line = raw.replace(ITEM, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]+/g, "")
      .replace(/^[#>\-+]+\s*/, "").replace(/[|]+/g, " ").replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (plain) plain += (item || prevItem) && !(item && plain.endsWith(":")) ? " · " : " ";
    plain += line;
    prevItem = item;
  }
  if (plain.length <= max) return plain;
  const cut = plain.lastIndexOf(" ", max);
  return plain.slice(0, cut > max / 2 ? cut : max).replace(/[\s·,;:–-]+$/, "") + "…";
}

// HORD-74: Kindle's share line ("I thought of you when I read this quote from "Book" by Author - ") goes, so a quote card
// leads with the quote. Display only: the stored text keeps it.
const SHARE = /^\s*I thought of you when I read this quote from\s+"[^"\n]*"(?:\s+by\s+[^\n]*?)?\s+[-–—]\s*/i;
export function leadWithQuote(text: string): string {
  const s = String(text ?? "");
  const t = s.replace(SHARE, "");
  return t === s ? s : t.replace(/^"\s*/, "").replace(/\s*"$/, "").trim();
}

const flat = (s: string) => s.toLowerCase().replace(/…$/, "").replace(/[^\p{L}\p{N}]+/gu, "");

// A card's title and excerpt: the quote first, and no excerpt that only repeats the title's opening words.
export function cardText(title: string, body: string, max = 140): { title: string; excerpt: string } {
  const t = leadWithQuote(title), ex = excerpt(leadWithQuote(body), max);
  const a = flat(t.replace(/…\s*$/, "")), b = flat(ex.replace(/…\s*$/, "")), n = Math.min(a.length, b.length, 40);
  return { title: t, excerpt: n >= 8 && a.slice(0, n) === b.slice(0, n) ? "" : ex };
}

// Words that start sentences or headings often enough to look like names, but aren't.
const COMMON = new Set([
  "The", "A", "An", "And", "But", "Or", "If", "In", "On", "At", "To", "Of", "For", "With", "From", "By", "As", "It", "Its", "This", "That",
  "These", "Those", "We", "I", "You", "He", "She", "They", "My", "Our", "Your", "Their", "What", "When", "Where", "Why", "How", "Who",
  "Next", "Notes", "Note", "Done", "Doing", "Parked", "Waiting", "Today", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
  "Saturday", "Sunday", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
  "December", "Step", "Part", "Lesson", "Chapter", "See", "Read", "Open", "New", "One", "Two", "Three",
]);

// Names in a text: two to four capitalised words in a row ("Mil Beluir", "Council of Ash" is not caught: only runs of
// capitals), not starting with a common word. Each name once per text.
export function namesIn(text: string): string[] {
  const out = new Set<string>();
  const re = /\b(\p{Lu}[\p{Ll}\p{M}'’-]+(?:\s+\p{Lu}[\p{Ll}\p{M}'’-]+){1,3})\b/gu;
  for (const m of String(text ?? "").matchAll(re)) {
    const words = m[1].split(/\s+/);
    while (words.length && COMMON.has(words[0])) words.shift();
    if (words.length >= 2) out.add(words.join(" "));
  }
  return [...out];
}

// The names shared by at least `min` texts, most shared first, leaving out names already kept or hidden.
// With `span`, a name must also reach that many groups (tables, with pages as one group): HORD-74, so nine quotes
// from one book don't make a shelf.
export function sharedNames(texts: { id: string; text: string; group?: string | null }[], min = 3, skip: string[] = [], span = 1): { name: string; ids: string[] }[] {
  const by = new Map<string, Set<string>>(), groups = new Map<string, Set<string>>();
  const gone = new Set(skip.map((s) => s.toLowerCase()));
  for (const t of texts) for (const n of namesIn(t.text)) {
    if (gone.has(n.toLowerCase())) continue;
    if (!by.has(n)) { by.set(n, new Set()); groups.set(n, new Set()); }
    by.get(n)!.add(t.id); groups.get(n)!.add(t.group ?? "page");
  }
  return [...by.entries()].filter(([n, ids]) => ids.size >= min && groups.get(n)!.size >= span)
    .map(([name, ids]) => ({ name, ids: [...ids] }))
    .sort((a, b) => b.ids.length - a.ids.length || a.name.localeCompare(b.name));
}

// HORD-74: shelves that share more than half their rows become one, named for up to three names.
export function pickShelves(cands: { name: string; ids: string[] }[], max = 2): { name: string; names: string[]; ids: string[] }[] {
  const out: { name: string; names: string[]; ids: string[] }[] = [];
  for (const c of cands) {
    const same = out.find((o) => { const s = new Set(o.ids); return c.ids.filter((i) => s.has(i)).length > Math.min(o.ids.length, c.ids.length) / 2; });
    if (same) { if (same.names.length < 3) same.names.push(c.name); continue; }
    if (out.length < max) out.push({ name: c.name, names: [c.name], ids: c.ids });
  }
  return out;
}

export const mentionTitle = (names: string[]) =>
  `Pages that mention ${names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`}`;

// A shelf's key: "pinned", "drafts", or "mentions:<name>".
export function parseShelf(key: string): { kind: "pinned" | "drafts" | "mentions"; name?: string } | null {
  const k = String(key ?? "");
  if (k === "pinned" || k === "drafts") return { kind: k };
  const m = k.match(/^mentions:(.{2,80})$/);
  return m ? { kind: "mentions", name: m[1].trim() } : null;
}

// Keith (21 Dec): a card on home shows its picture when it has one. A row's comes from its table's first picture column,
// then, for a row or a page, from the first picture in its text. Only web addresses: Hord's copy stands in when one fails (pictures.ts).
export function cardImage(body: string, props?: Record<string, unknown> | null, schema?: { key: string; type: string }[] | null): string | null {
  const web = (v: unknown) => (typeof v === "string" && /^https:\/\//i.test(v.trim()) ? v.trim() : null);
  for (const p of schema ?? []) if (p.type === "image") { const v = web(props?.[p.key]); if (v) return v; }
  return web(body.match(/!\[[^\]]*\]\((https:\/\/[^)\s]+)/)?.[1]) ?? web(body.match(/<img[^>]+src="(https:\/\/[^"]+)"/i)?.[1]);
}
