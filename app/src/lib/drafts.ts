// A new row begun elsewhere and handed to the New row sheet (HORD-86): too long for an address, so it waits in this
// tab's session storage until the sheet opens, and is read once.
import type { Collection, Rec } from "./types";
import { readPdf } from "./pdftext";

type Draft = { slug: string; title: string; properties: Record<string, unknown>; body: string; note: string };
const KEY = "hord-draft";

const find = (col: Collection, names: string[], types: string[]) =>
  col.schema.find((p) => types.includes(p.type) && names.includes(p.key.toLowerCase()));
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };

/** Reads the PDF and keeps a draft row for `col`: its title, Author, Kind (Paper) and Saved where the table has them. */
export async function pdfDraft(file: File, col: Collection): Promise<boolean> {
  const pdf = await readPdf(file);
  if (!pdf.text.trim()) return false;
  const properties: Record<string, unknown> = {};
  const author = find(col, ["author", "authors", "by"], ["text"]);
  if (author && pdf.author) properties[author.name] = pdf.author;
  const kind = find(col, ["kind", "type"], ["select"]);
  const paper = kind?.options?.find((o) => o.name.toLowerCase() === "paper");
  if (kind && paper) properties[kind.name] = paper.name;
  const saved = find(col, ["saved", "added", "logged"], ["date"]);
  if (saved) properties[saved.name] = today();
  const words = pdf.text.split(/\s+/).length;
  const draft: Draft = { slug: col.slug, title: pdf.title, properties, body: pdf.text,
    note: `Read from ${file.name}: ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}, about ${words.toLocaleString("en-GB")} words. Only the text is kept, not the file. Check it, then keep it.` };
  sessionStorage.setItem(KEY, JSON.stringify(draft));
  return true;
}

/** The waiting draft for this table, if there is one; it is taken, so a reload starts clean. */
export function takeDraft(slug: string): (Pick<Rec, "title" | "properties" | "body"> & { note: string }) | null {
  const raw = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  if (!raw) return null;
  try { const d = JSON.parse(raw) as Draft; return d.slug === slug ? d : null; } catch { return null; }
}
