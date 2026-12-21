// HORD-144: where a review note's passage sits in the text. A note quotes the stored markdown; the editor shows the text
// without its markup, so the quote is read as plain words first, then found inside one block of the editor.
import type { Node as PMNode } from "@tiptap/pm/model";

/** The words of a markdown passage as they show: links keep their words, emphasis and code marks go, and a quote across
 *  blocks keeps only its first line (a note sits beside where its passage starts). */
export function plainQuote(md: string): string {
  const first = String(md ?? "").split(/\n+/).map((l) => l.trim()).find(Boolean) ?? "";
  return first
    .replace(/^(?:#{1,6}\s+|>\s*|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`|~~)/g, "")
    .trim();
}

/** The first place each quote shows in the document, as editor positions. One character per position, as the @ list reads it. */
export function findQuotes(doc: PMNode, quotes: { id: string; quote: string }[]): Map<string, { from: number; to: number }> {
  const want = quotes.map((q) => ({ id: q.id, text: plainQuote(q.quote) })).filter((q) => q.text.length > 0);
  const out = new Map<string, { from: number; to: number }>();
  if (!want.length) return out;
  doc.descendants((node, pos) => {
    if (out.size === want.length) return false;
    if (!node.isTextblock) return true;
    const text = node.textBetween(0, node.content.size, undefined, "\ufffc");
    for (const q of want) {
      if (out.has(q.id)) continue;
      const i = text.indexOf(q.text);
      if (i >= 0) out.set(q.id, { from: pos + 1 + i, to: pos + 1 + i + q.text.length });
    }
    return false;
  });
  return out;
}
