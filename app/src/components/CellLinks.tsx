// Links in a table's cells open from the table (Keith, 22 Dec): an address column's site, and any link written in a text
// cell (a bare address, [words](address), an @ link). The rest of the cell still edits it.
import { A, internalPath } from "@/lib/nav";
import { mentionsToMarkdown } from "@/lib/mentions";

type Part = { text: string; href?: string };
// [words](address), or a bare address up to a space or a bracket that closes something around it.
const LINK = /\[((?:\\.|[^\]\\])+)\]\(((?:https?:\/\/|\/(?!\/))[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)\)|https?:\/\/[^\s<>"()]+(?:\([^\s()]*\)[^\s<>"()]*)*/gi;

/** A text cell's words, its links apart; null when it holds none. */
export function linkParts(raw: string): Part[] | null {
  const text = mentionsToMarkdown(raw), out: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    if (text[m.index - 1] === "!") continue; // a picture, not a link
    const bare = m[1] === undefined;
    const whole = bare ? m[0].replace(/[.,;:!?'*_\]]+$/, "") : m[0]; // the sentence's own full stop isn't the address's
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push(bare ? { text: whole.replace(/^https?:\/\/(www\.)?/i, "") || whole, href: whole } // a narrow cell has no room for https://
      : { text: m[1].replace(/\\(.)/g, "$1"), href: m[2] });
    at = m.index + whole.length;
  }
  if (!out.length) return null;
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

export function CellLinks({ parts }: { parts: Part[] }) {
  return <>{parts.map((p, i) => {
    if (!p.href) return p.text;
    const inside = internalPath(p.href);
    return inside ? <A key={i} className="cell-link" href={inside}>{p.text}</A>
      : <a key={i} className="cell-link" href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>;
  })}</>;
}
