// HORD-114: a page or a row goes out as a Markdown file, so nothing Keith writes is locked in Hord.
// Links inside Hord become full addresses so they still work from the file; Notion's imported mentions become links.
import { mentionsToMarkdown } from "./mentions";

/** A file name the common systems accept: no slashes, colons or the like. */
export const fileName = (title: string, ext: string) => `${(title || "Untitled").replace(/[\\/:*?"<>|\n\r]+/g, "-").trim().slice(0, 120)}.${ext}`;

export function saveFile(name: string, text: string, type = "text/markdown;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Hord's own links (/r/…, /c/…) as full addresses. */
export const absolute = (md: string, origin: string) => md.replace(/\]\((\/[rca]\/[^)\s]*)\)/g, (_, p: string) => `](${origin}${p})`);

const yamlValue = (v: unknown): string => {
  if (Array.isArray(v)) return `[${v.map(yamlValue).join(", ")}]`;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v && typeof v === "object" && "title" in (v as any)) return yamlValue((v as any).title ?? "");
  const s = typeof v === "string" ? v : JSON.stringify(v);
  return /^[\w .,'()&-]+$/.test(s) && !/^(true|false|null|yes|no|-?\d)/i.test(s) && s.trim() === s ? s : JSON.stringify(s);
};

/** The page as one Markdown file: its name as the heading, then its text. A row's properties go first, as front matter. */
export function toMarkdown(title: string, body: string | null | undefined, origin: string, props?: Record<string, unknown>) {
  const front = props ? Object.entries(props).filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length)) : [];
  const head = front.length ? `---\n${front.map(([k, v]) => `${/^[\w -]+$/.test(k) ? k : JSON.stringify(k)}: ${yamlValue(v)}`).join("\n")}\n---\n\n` : "";
  const text = absolute(mentionsToMarkdown(body ?? ""), origin).trim();
  return `${head}# ${title || "Untitled"}\n${text ? `\n${text}\n` : ""}`;
}
