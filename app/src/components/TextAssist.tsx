// HORD-85 (Keith's call, 14 Dec): @ and / while writing in a page or a row's text.
// @ finds a page or row and drops in an ordinary markdown link to it, [Title](/r/<id>), so MCP, search and CSV still
// see plain text, and the linked record lists it under Linked from. / at the start of a line offers headings, lists,
// a quote, a divider, a table, a picture and (in pages) a table shown in place.
// The list never takes the focus from the text: the keys work in the box, and a press on an item keeps the caret.
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { floatHost, onMoved, viewBottom } from "@/lib/float";
import { insertAtCaret } from "@/lib/paste";
import type { Hit } from "@/lib/types";
import { Icon, PageMark, Stone } from "./icons";

type Item = { id: string; label: string; hint?: string; icon: React.ReactNode; run: () => void };
type Ask = { kind: "@" | "/"; from: number; query: string };

// What the text just before the caret asks for: "@words" after a space or the start, or "/words" opening a line.
export function asking(text: string, caret: number): Ask | null {
  const line = text.slice(text.lastIndexOf("\n", caret - 1) + 1, caret);
  const at = line.match(/(?:^|[\s(])@([^\s@\]\[()][^@\]\[()\n]{0,40})?$/);
  if (at) return { kind: "@", from: caret - (at[1]?.length ?? 0) - 1, query: at[1] ?? "" };
  const slash = line.match(/^\s*\/([a-z0-9 ]{0,20})$/i);
  if (slash) return { kind: "/", from: caret - slash[1].length - 1, query: slash[1] };
  return null;
}

// Where the caret sits on screen, measured on a copy of the box laid out the same way.
function caretXY(t: HTMLTextAreaElement, at: number) {
  const s = getComputedStyle(t), m = document.createElement("div");
  for (const k of ["font", "letterSpacing", "lineHeight", "padding", "border", "boxSizing", "textTransform", "tabSize"] as const) (m.style as any)[k] = (s as any)[k];
  Object.assign(m.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: `${t.clientWidth + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth)}px`, top: "0", left: "-9999px" });
  m.textContent = t.value.slice(0, at);
  const mark = document.createElement("span"); mark.textContent = "​"; m.appendChild(mark);
  document.body.appendChild(m);
  const r = t.getBoundingClientRect();
  const x = r.left + mark.offsetLeft - t.scrollLeft, top = r.top + mark.offsetTop - t.scrollTop;
  m.remove();
  return { x, y: top + mark.offsetHeight, top };
}

/** Replaces the asked-for text (from the trigger to the caret) with what was picked, on the undo stack. */
function put(t: HTMLTextAreaElement, from: number, text: string, select?: [number, number]) {
  t.focus();
  t.setSelectionRange(from, t.selectionEnd);
  insertAtCaret(t, text);
  if (select) t.setSelectionRange(from + select[0], from + select[1]);
}

/** What the list works on: a plain markdown box, or the page you write in place (HORD-24). */
export type Target = {
  ask(): Ask | null;
  xy(from: number): { x: number; y: number; top: number };
  host(): HTMLElement; // where the list is drawn
  listen(h: { look: () => void; keys: (e: KeyboardEvent) => void; away: () => void }): () => void;
  link(a: Ask, title: string, href: string): void;
  block(a: Ask, id: string): void;
  embedStep(a: Ask): void;
  embed(a: Ask, name: string, slug: string): void;
};

function boxTarget(t: HTMLTextAreaElement): Target {
  return {
    ask: () => (t.selectionStart === t.selectionEnd ? asking(t.value, t.selectionStart) : null),
    xy: (from) => caretXY(t, from),
    host: () => floatHost(t),
    listen({ look, keys, away }) {
      t.addEventListener("input", look); t.addEventListener("click", look); t.addEventListener("keyup", look);
      t.addEventListener("keydown", keys); t.addEventListener("blur", away);
      return () => {
        t.removeEventListener("input", look); t.removeEventListener("click", look); t.removeEventListener("keyup", look);
        t.removeEventListener("keydown", keys); t.removeEventListener("blur", away);
      };
    },
    link: (a, title, href) => put(t, a.from, `[${title}](${href})`),
    block: (a, id) => { const b = BLOCKS.find((x) => x.id === id)!; put(t, a.from, b.text, b.select); },
    embedStep: (a) => put(t, a.from, "/show "),
    embed: (a, name, slug) => put(t, a.from, `[${name}](/c/${slug})\n`),
  };
}

const BLOCKS: { id: string; label: string; words: string; icon: string; text: string; select?: [number, number] }[] = [
  { id: "h1", label: "Heading", words: "heading title h1", icon: "text-h-one", text: "# " },
  { id: "h2", label: "Subheading", words: "subheading heading h2", icon: "text-h-two", text: "## " },
  { id: "h3", label: "Small heading", words: "small heading h3", icon: "text-h-three", text: "### " },
  { id: "ul", label: "Bulleted list", words: "bulleted list bullets", icon: "list-bullets", text: "- " },
  { id: "ol", label: "Numbered list", words: "numbered list numbers", icon: "list-numbers", text: "1. " },
  { id: "todo", label: "To-do", words: "todo to-do checkbox tick task", icon: "check-square", text: "- [ ] " },
  { id: "quote", label: "Quote", words: "quote blockquote", icon: "quotes", text: "> " },
  { id: "hr", label: "Divider", words: "divider rule line", icon: "minus", text: "---\n" },
  { id: "table", label: "Table of text", words: "table grid columns", icon: "table", text: "| Column | Column |\n| --- | --- |\n|  |  |\n", select: [2, 8] },
  { id: "image", label: "Picture", words: "picture image photo", icon: "image", text: "![Describe it](https://)", select: [15, 23] },
];

export function TextAssist({ box, self, embeds }: { box: RefObject<HTMLTextAreaElement | null>; self?: string | null; embeds?: boolean }) {
  const [target, setTarget] = useState<Target | null>(null);
  useEffect(() => { setTarget(box.current ? boxTarget(box.current) : null); }, [box]);
  return <Assist target={target} self={self} embeds={embeds} />;
}

const LIST_MAX = 320; // the list's full height, as .assist sets it

export function Assist({ target, self, embeds }: { target: Target | null; self?: string | null; embeds?: boolean }) {
  const { outline } = useApp();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [at, setAt] = useState({ x: 0, y: 0, top: 0 });
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [embedding, setEmbedding] = useState(false); // the / list's second step: which table to show
  const [on, setOn] = useState(0);
  const items = useRef<Item[]>([]);
  const dismissed = useRef("");

  const shown = useRef(false);
  // Watch the text: every change of words or caret says whether @ or / is being asked.
  useEffect(() => {
    const t = target;
    if (!t) return;
    // HORD-133: a tap on the list blurs the text first on a phone (the editor then reads no caret), so a list that
    // loses its question closes a moment later, and a blur gives the tap's click time to land on the item.
    let hide = 0, blurred = false;
    const close = (ms: number) => { clearTimeout(hide); hide = window.setTimeout(() => { hide = 0; blurred = false; setAsk(null); }, ms); };
    const look = () => {
      let a = t.ask();
      if (!a && shown.current) { if (!blurred) close(0); return; }
      clearTimeout(hide); hide = 0; blurred = false;
      // Esc sets this @ or / aside: it stays closed until a new one is typed.
      if (a && dismissed.current === `${a.kind}${a.from}`) a = null;
      else if (!a) dismissed.current = "";
      setAsk((was) => (a && was && a.kind === was.kind && a.from === was.from && a.query === was.query ? was : a));
      if (!a || a.kind !== "/") setEmbedding(false);
      if (a) setAt(t.xy(a.from));
    };
    const keys = (e: KeyboardEvent) => {
      const list = items.current;
      if (!shown.current) return;
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        const a = t.ask(); if (a) dismissed.current = `${a.kind}${a.from}`;
        setAsk(null); return;
      }
      if (!list.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setOn((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length); }
      else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); list[Math.min(onRef.current, list.length - 1)]?.run(); }
    };
    const away = () => { blurred = true; close(300); };
    const off = t.listen({ look, keys, away });
    // The list goes with its words when they scroll or the keyboard opens, but holds still once a tap has blurred the text.
    const still = onMoved(() => { const a = shown.current && !blurred ? t.ask() : null; if (a) setAt(t.xy(a.from)); });
    return () => { clearTimeout(hide); off(); still(); };
  }, [target]);
  const onRef = useRef(0); onRef.current = on;
  useEffect(() => setOn(0), [ask?.kind, ask?.query, embedding]);

  // @: the server finds pages and rows by the start of their words.
  const q = ask?.kind === "@" ? ask.query.trim() : "";
  useEffect(() => {
    if (!q) { setHits(null); return; }
    let live = true;
    const timer = setTimeout(() => api<{ rows: Hit[] }>("search", { query: q, limit: 8 })
      .then((out) => { if (live) setHits(out.rows.filter((h) => h.id !== self)); }).catch(() => { if (live) setHits([]); }), 150);
    return () => { live = false; clearTimeout(timer); };
  }, [q, self]);

  const t = target;
  let list: Item[] = [];
  let note = "";
  if (ask && t) {
    if (ask.kind === "@") {
      if (!q) note = "Type to find a page or row to link";
      else if (hits && !hits.length) note = "Nothing matches";
      else if (!hits) note = "Looking…";
      list = (hits ?? []).map((h) => ({
        id: h.id, label: h.title || "Untitled", hint: h.where,
        icon: h.collection ? <Stone name={h.icon} /> : <PageMark icon={h.icon} />,
        run: () => { t.link(ask, (h.title || "Untitled").replace(/[[\]]/g, ""), `/r/${h.id}`); setAsk(null); },
      }));
    } else if (embedding) {
      const want = ask.query.replace(/^(show|embed)\s*/i, "").trim().toLowerCase();
      const tables = (outline?.areas ?? []).flatMap((a) => a.collections.map((c) => ({ ...c, where: a.name })))
        .concat((outline?.loose ?? []).map((c) => ({ ...c, where: "Outside the areas" })));
      list = tables.filter((c) => !want || c.name.toLowerCase().includes(want)).slice(0, 8).map((c) => ({
        id: c.slug, label: c.name, hint: c.where, icon: <Stone name={c.icon} />,
        run: () => { t.embed(ask, c.name, c.slug); setAsk(null); setEmbedding(false); },
      }));
      if (!list.length) note = "No table matches";
    } else {
      const want = ask.query.trim().toLowerCase();
      list = BLOCKS.filter((b) => !want || b.words.split(" ").some((w) => w.startsWith(want)) || b.label.toLowerCase().startsWith(want)).map((b) => ({
        id: b.id, label: b.label, icon: <Icon name={b.icon} />,
        run: () => { t.block(ask, b.id); setAsk(null); },
      }));
      if (embeds && (!want || "table show embed".split(" ").some((w) => w.startsWith(want)))) list.push({
        id: "embed", label: "Show a table", hint: "Its rows, here in the page", icon: <Icon name="table" />,
        run: () => { t.embedStep(ask); setEmbedding(true); },
      });
      if (!list.length) note = "No block matches";
    }
  }
  items.current = list;
  const open = !!ask && !!t && (list.length > 0 || !!note);
  shown.current = open;
  if (!open) return null;
  // Below the caret's line, or above it when the screen runs out (a phone's keyboard, the foot of a long page).
  const foot = viewBottom();
  const below = foot - at.y - 16, over = at.top - 16;
  const room = below > LIST_MAX || over < below;
  const place = { ...(room ? { top: at.y + 8 } : { bottom: innerHeight - at.top + 8 }), maxHeight: Math.min(LIST_MAX, Math.max(room ? below : over, 0)),
    visibility: at.y < 0 || at.top > foot ? "hidden" as const : undefined };
  return createPortal(
    <div className="assist" id="assist" role="listbox" aria-label={ask!.kind === "@" ? "Link a page or row" : "Add a block"}
      style={{ left: Math.max(8, Math.min(at.x, innerWidth - 288)), ...place }} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()}>
      {list.map((it, i) => (
        <button key={it.id} type="button" role="option" aria-selected={i === on} id={`assist-${it.id}`} className="assist-item"
          onMouseEnter={() => setOn(i)} onClick={() => it.run()}>
          {it.icon}<span className="lbl">{it.label}</span>{it.hint && <span className="w">{it.hint}</span>}
        </button>
      ))}
      {note && <p className="assist-note">{note}</p>}
    </div>, t!.host());
}
