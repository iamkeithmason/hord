// Words as pictures (HORD-131, Keith 22 Dec: "I'd go with large words"): a title set as large as its card can hold. The size
// comes from the words alone, never from measuring, so a card draws once and nothing moves. Two sizes are worked out: one
// for a wide card and one for a phone's narrow column; the CSS picks.
export type WordSize = "l" | "m" | "s" | "xs";

// The longest word and the most letters each size takes before it would break a word or run past about five lines.
const WIDE: [WordSize, number, number][] = [["l", 9, 30], ["m", 12, 60], ["s", 16, 110]];
const NARROW: [WordSize, number, number][] = [["l", 5, 12], ["m", 7, 28], ["s", 9, 45]];

const pick = (list: [WordSize, number, number][], longest: number, all: number): WordSize =>
  list.find(([, word, total]) => longest <= word && all <= total)?.[0] ?? "xs";

/** The attributes that size a title: spread them on an element with the class "words". Two gives a phone's half-width
    column its own size; a card that keeps the full width there needs only the one. */
export function wordSize(text: string, two = false): { "data-wide": WordSize; "data-narrow"?: WordSize } {
  const longest = Math.max(0, ...text.split(/[\s–-]+/).map((w) => w.length));
  return { "data-wide": pick(WIDE, longest, text.length), ...(two ? { "data-narrow": pick(NARROW, longest, text.length) } : {}) };
}
