// Rich paste (HORD-107): HTML copied from a web page or a document arrives as markdown,
// keeping headings, links, lists, emphasis, quotes, code, tables and images (as links to
// where they already live; nothing is uploaded). Cmd/Ctrl+Shift+V still pastes plain text,
// because the browser then sends no HTML.
import type { ClipboardEvent } from "react";

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "META", "LINK", "HEAD", "TITLE", "SVG", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "IFRAME", "FORM", "NAV"]);
const BLOCK = new Set(["P", "DIV", "SECTION", "ARTICLE", "MAIN", "HEADER", "FOOTER", "ASIDE", "FIGURE", "FIGCAPTION", "DL", "DT", "DD", "ADDRESS", "CENTER", "BODY", "HTML", "PICTURE"]);

const esc = (s: string) => s.replace(/([\\`*_[\]])/g, "\\$1");
const squash = (s: string) => s.replace(/[ \t\r\n\f ]+/g, " ");

function safeUrl(u: string | null): string | null {
  if (!u) return null;
  const t = u.trim();
  if (!t || /^(javascript|data|blob|vbscript):/i.test(t)) return null;
  return t.replace(/ /g, "%20").replace(/\)/g, "%29").replace(/\(/g, "%28");
}

function bold(el: HTMLElement) {
  const w = el.style?.fontWeight;
  return w === "bold" || (!!w && Number(w) >= 600);
}
function italic(el: HTMLElement) { return el.style?.fontStyle === "italic"; }

/** Inline content of a node, as markdown on one logical line (hard breaks kept). */
function inline(n: Node, pre = false): string {
  if (n.nodeType === Node.TEXT_NODE) return pre ? n.textContent ?? "" : esc(squash(n.textContent ?? ""));
  if (n.nodeType !== Node.ELEMENT_NODE) return "";
  const el = n as HTMLElement;
  if (SKIP.has(el.tagName)) return "";
  const kids = () => Array.from(el.childNodes).map((c) => inline(c, pre)).join("");
  const wrap = (mark: string) => {
    const s = kids();
    const m = s.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    return m[2] ? `${m[1]}${mark}${m[2]}${mark}${m[3]}` : s;
  };
  switch (el.tagName) {
    case "BR": return BR;
    case "STRONG": case "B": return wrap("**");
    case "EM": case "I": case "CITE": return wrap("*");
    case "S": case "DEL": case "STRIKE": return wrap("~~");
    case "CODE": case "KBD": case "SAMP": {
      const t = (el.textContent ?? "").replace(/\s+/g, " ");
      if (!t.trim()) return t;
      const tick = t.includes("`") ? "``" : "`";
      return `${tick}${t}${tick}`;
    }
    case "A": {
      const s = kids().trim();
      const href = safeUrl(el.getAttribute("href"));
      if (!href || href.startsWith("#") || !s) return s;
      return `[${s}](${href})`;
    }
    case "IMG": {
      const src = safeUrl(el.getAttribute("src") ?? el.getAttribute("data-src"));
      return src ? `![${esc(squash(el.getAttribute("alt") ?? "")).trim()}](${src})` : "";
    }
    case "SPAN": {
      // Google Docs and Word mark emphasis with styles, not tags.
      if (bold(el) && italic(el)) return wrap("***");
      if (bold(el)) return wrap("**");
      if (italic(el)) return wrap("*");
      return kids();
    }
    default: return kids();
  }
}

function hasBlock(el: Element): boolean {
  for (const c of Array.from(el.children)) {
    if (BLOCK.has(c.tagName) || /^(H[1-6]|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|HR|P)$/.test(c.tagName)) return true;
  }
  return false;
}

// A <br> is held as a sentinel until the line is finished, then becomes a markdown hard break.
const BR = "\u2028";
const tidy = (s: string) => s.replace(/ *\u2028 */g, BR).replace(/^\u2028+|\u2028+$/g, "").replace(/\u2028/g, "  \n").replace(/^ +| +$/g, "");

function list(el: HTMLElement, depth: number): string {
  const ordered = el.tagName === "OL";
  let n = Number(el.getAttribute("start") ?? 1) || 1;
  const out: string[] = [];
  for (const li of Array.from(el.children)) {
    if (li.tagName !== "LI") continue;
    const marker = ordered ? `${n++}. ` : "- ";
    const pad = " ".repeat(marker.length);
    const head: Node[] = [];
    const tail: string[] = [];
    for (const c of Array.from(li.childNodes)) {
      if (c.nodeType === Node.ELEMENT_NODE && /^(UL|OL)$/.test((c as Element).tagName)) tail.push(list(c as HTMLElement, depth + 1));
      else if (c.nodeType === Node.ELEMENT_NODE && /^(P|DIV)$/.test((c as Element).tagName) && hasBlock(c as Element)) tail.push(blocks(c).trim());
      else head.push(c);
    }
    const text = tidy(head.map((c) => (c.nodeType === Node.ELEMENT_NODE && (c as Element).tagName === "P" ? inline(c) + BR : inline(c))).join("")).trim();
    const lines = [marker + text, ...tail.flatMap((t) => t.split("\n").map((l) => (l ? pad + l : l)))];
    out.push(lines.join("\n"));
  }
  return out.join("\n");
}

function table(el: HTMLElement): string {
  const rows = Array.from(el.querySelectorAll("tr")).map((tr) =>
    Array.from(tr.children).filter((c) => /^T[HD]$/.test(c.tagName)).map((c) => tidy(inline(c)).replace(/\s*\n\s*/g, " ").replace(/\|/g, "\\|").trim()));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const [head, ...body] = rows;
  return [pad(head), Array(width).fill("---"), ...body.map(pad)].map((r) => `| ${r.join(" | ")} |`).join("\n");
}

/** Block content of a node: paragraphs separated by blank lines. */
function blocks(n: Node): string {
  const parts: string[] = [];
  let run: Node[] = [];
  const flush = () => {
    const s = tidy(run.map((c) => inline(c)).join("")).trim();
    if (s) parts.push(s);
    run = [];
  };
  for (const c of Array.from(n.childNodes)) {
    if (c.nodeType !== Node.ELEMENT_NODE) { run.push(c); continue; }
    const el = c as HTMLElement;
    const tag = el.tagName;
    if (SKIP.has(tag)) continue;
    const h = tag.match(/^H([1-6])$/);
    if (h) { flush(); const t = tidy(inline(el)).replace(/\s*\n\s*/g, " ").trim(); if (t) parts.push(`${"#".repeat(Number(h[1]))} ${t}`); continue; }
    if (tag === "P") { flush(); const t = tidy(inline(el)).trim(); if (t) parts.push(t); continue; }
    if (tag === "UL" || tag === "OL") { flush(); const t = list(el, 0); if (t.trim()) parts.push(t); continue; }
    if (tag === "BLOCKQUOTE") { flush(); const t = blocks(el).trim(); if (t) parts.push(t.split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n")); continue; }
    if (tag === "PRE") { flush(); const t = (el.textContent ?? "").replace(/\n$/, ""); parts.push("```\n" + t + "\n```"); continue; }
    if (tag === "HR") { flush(); parts.push("---"); continue; }
    if (tag === "TABLE") { flush(); const t = table(el); if (t) parts.push(t); continue; }
    if (BLOCK.has(tag) || tag === "LI") {
      // A div that only holds text is a paragraph; one that holds blocks is a container.
      flush();
      const t = (hasBlock(el) ? blocks(el) : tidy(inline(el))).trim();
      if (t) parts.push(t);
      continue;
    }
    run.push(c);
  }
  flush();
  return parts.join("\n\n");
}

/** Markdown for an HTML fragment, such as the text/html a browser puts on the clipboard. */
export function htmlToMarkdown(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return blocks(doc.body).replace(/\n{3,}/g, "\n\n").trim();
}

/** Whether the HTML carries anything plain text would lose. */
function rich(html: string) {
  return /<(h[1-6]|a\s|ul|ol|li|strong|b>|b\s|em|i>|i\s|blockquote|pre|code|img|table|hr|p[\s>])/i.test(html)
    || /font-weight:\s*(bold|[6-9]00)|font-style:\s*italic/i.test(html);
}

/** onPaste for a markdown textarea: converts rich HTML, leaves everything else to the browser. */
export function pasteRich(e: ClipboardEvent<HTMLTextAreaElement>) {
  const html = e.clipboardData.getData("text/html");
  if (!html || !rich(html)) return;
  const md = htmlToMarkdown(html);
  const plain = e.clipboardData.getData("text/plain");
  if (!md || md === plain.trim()) return;
  e.preventDefault();
  insertAtCaret(e.currentTarget, md);
}

/** Puts text where the caret is in a textarea, on the undo stack, firing input so autosave and growing see it. */
export function insertAtCaret(t: HTMLTextAreaElement, text: string) {
  t.focus();
  if (!document.execCommand("insertText", false, text)) {
    t.setRangeText(text, t.selectionStart, t.selectionEnd, "end");
    t.dispatchEvent(new Event("input", { bubbles: true }));
  }
}
