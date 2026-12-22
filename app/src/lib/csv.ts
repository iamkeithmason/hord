// CSV in and out (HORD-56). Import reads a file (a Notion export, a spreadsheet), guesses each column's type and
// converts values to it; Keith checks the guesses in a preview before the table is made. Export writes a view as it reads.
import { parseDay } from "./dates";

export type ImportType = "text" | "number" | "date" | "select" | "multi_select" | "checkbox" | "url" | "skip";
export const IMPORT_TYPES: { type: ImportType; label: string }[] = [
  { type: "text", label: "Text" }, { type: "number", label: "Number" }, { type: "date", label: "Date" },
  { type: "select", label: "Select" }, { type: "multi_select", label: "Tags" }, { type: "checkbox", label: "Tickbox" },
  { type: "url", label: "Web link" }, { type: "skip", label: "Leave out" },
];
const MAX_OPTIONS = 50; // the server's limit for a select or tags column

// RFC 4180: commas or semicolons or tabs between fields, quotes around fields that hold them, "" for a quote.
export function parseCsv(input: string): string[][] {
  const s = input.replace(/^﻿/, "");
  const first = s.split(/\r?\n/, 1)[0] ?? "";
  const count = (ch: string) => first.split(ch).length;
  const sep = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

// Notion writes "December 10, 2026" and "December 10, 2026 3:00 PM"; spreadsheets write 2026-12-10 or 10/12/2026.
const LONG = /^([a-z]+) (\d{1,2}), (\d{4})(?: \d{1,2}:\d{2}(?: ?[ap]m)?)?(?: \([^)]*\))?$/i;
export function toDay(raw: string): string | null {
  const s = raw.trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}/);
  if (iso) return parseDay(iso[1]);
  const long = s.match(LONG);
  if (long) return parseDay(`${long[2]} ${long[1]} ${long[3]}`);
  const dayFirst = s.match(/^(\d{1,2} [a-z]+,? \d{4})(?: \d{1,2}:\d{2})?$/i);
  if (dayFirst) return parseDay(dayFirst[1]);
  // A bare "today" or "+7d" is text in a file, not a date.
  if (!/\d{4}/.test(s)) return null;
  return parseDay(s);
}
const YES = ["yes", "true", "ticked", "checked", "✓", "x", "1"];
const NO = ["no", "false", "unticked", "unchecked", "", "0"];
const NUM = /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/;
const tagsOf = (s: string) => s.split(",").map((t) => t.trim()).filter(Boolean);

// What a value becomes in a column of this type, or undefined when it doesn't fit (it is then left empty).
export function convert(type: ImportType, raw: string): unknown {
  const s = raw.trim();
  if (!s) return null;
  switch (type) {
    case "number": { const t = s.replace(/^£|^\$|^€/, ""); return NUM.test(t) ? Number(t.replace(/,/g, "")) : undefined; }
    case "date": return toDay(s) ?? undefined;
    case "checkbox": { const l = s.toLowerCase(); return YES.includes(l) ? true : NO.includes(l) ? false : undefined; }
    case "url": return /^https?:\/\/\S+$/i.test(s) ? s : undefined;
    case "multi_select": return tagsOf(s).map((t) => t.slice(0, 60));
    case "select": return s.slice(0, 60);
    default: return s.slice(0, 10000);
  }
}

export function optionsOf(type: ImportType, values: string[]): string[] {
  if (type !== "select" && type !== "multi_select") return [];
  const all = values.flatMap((v) => (type === "select" ? [v.trim().slice(0, 60)] : (convert(type, v) as string[] | null) ?? []));
  return [...new Set(all.filter(Boolean))];
}

// The first type every filled value fits, most particular first. Few distinct short values make a select; values
// split by commas into a small repeated set make tags. Anything else is text.
export function guessType(values: string[]): ImportType {
  const filled = values.map((v) => v.trim()).filter(Boolean);
  if (!filled.length) return "text";
  const all = (t: ImportType) => filled.every((v) => convert(t, v) !== undefined);
  if (filled.every((v) => YES.includes(v.toLowerCase()) || NO.includes(v.toLowerCase())) && filled.some((v) => !/^[01]$/.test(v))) return "checkbox";
  if (all("number")) return "number";
  if (all("date")) return "date";
  if (all("url")) return "url";
  const short = filled.every((v) => v.length <= 40);
  if (filled.some((v) => v.includes(",")) && filled.every((v) => tagsOf(v).every((t) => t.length <= 40))) {
    const tags = optionsOf("multi_select", filled);
    const uses = filled.reduce((n, v) => n + tagsOf(v).length, 0);
    if (tags.length <= MAX_OPTIONS && tags.length * 2 <= uses) return "multi_select";
  }
  const distinct = new Set(filled).size;
  if (short && distinct <= Math.min(MAX_OPTIONS, 20) && filled.length >= 3 && distinct < filled.length) return "select";
  return "text";
}

export interface ImportColumn { index: number; name: string; type: ImportType; guess: ImportType; options: string[]; misfits: number }

// Header names made usable: trimmed, at most 60 characters, unique ignoring case, never empty.
export function planColumns(header: string[], rows: string[][]): ImportColumn[] {
  const seen = new Set<string>();
  return header.map((h, index) => {
    let name = (h.trim() || `Column ${index + 1}`).slice(0, 60);
    for (let n = 2; seen.has(name.toLowerCase()); n++) name = `${(h.trim() || `Column ${index + 1}`).slice(0, 55)} ${n}`;
    seen.add(name.toLowerCase());
    const values = rows.map((r) => r[index] ?? "");
    const guess = guessType(values);
    return { index, name, type: guess, guess, options: optionsOf(guess, values), misfits: 0 };
  });
}

export function retype(col: ImportColumn, type: ImportType, rows: string[][]): ImportColumn {
  const values = rows.map((r) => r[col.index] ?? "");
  const misfits = type === "skip" ? 0 : values.filter((v) => convert(type, v) === undefined).length;
  return { ...col, type, options: optionsOf(type, values), misfits };
}

export const tooManyOptions = (c: ImportColumn) => c.options.length > MAX_OPTIONS;

// ---------- Export ----------
const cell = (s: string) => (/[",\n\r]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export function toCsv(header: string[], rows: string[][]): string {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
