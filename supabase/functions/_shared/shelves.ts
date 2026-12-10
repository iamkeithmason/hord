// Home's shelves, the pure part (HORD-26, frame I): plain excerpts for cards and the names that several pages share.
// No database here, so it can be tested on its own (shelves_test.ts). home.ts reads the records and calls these.

// The opening words of a body as plain text, for a card: headings are skipped, links keep their words, marks go.
export function excerpt(body: string, max = 140): string {
  const plain = String(body ?? "").replace(/^#{1,6}\s.*$/gm, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`~]+/g, "").replace(/^[#>\-+]+\s*/gm, "")
    .replace(/[|]+/g, " ").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.lastIndexOf(" ", max);
  return plain.slice(0, cut > max / 2 ? cut : max) + "…";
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
export function sharedNames(texts: { id: string; text: string }[], min = 3, skip: string[] = []): { name: string; ids: string[] }[] {
  const by = new Map<string, Set<string>>();
  const gone = new Set(skip.map((s) => s.toLowerCase()));
  for (const t of texts) for (const n of namesIn(t.text)) {
    if (gone.has(n.toLowerCase())) continue;
    if (!by.has(n)) by.set(n, new Set());
    by.get(n)!.add(t.id);
  }
  return [...by.entries()].filter(([, ids]) => ids.size >= min)
    .map(([name, ids]) => ({ name, ids: [...ids] }))
    .sort((a, b) => b.ids.length - a.ids.length || a.name.localeCompare(b.name));
}

// A shelf's key: "pinned", "drafts", or "mentions:<name>".
export function parseShelf(key: string): { kind: "pinned" | "drafts" | "mentions"; name?: string } | null {
  const k = String(key ?? "");
  if (k === "pinned" || k === "drafts") return { kind: k };
  const m = k.match(/^mentions:(.{2,80})$/);
  return m ? { kind: "mentions", name: m[1].trim() } : null;
}
