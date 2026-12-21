// HORD-144 (Keith, 21 Dec 2026): review notes beside a page's or row's text. Claude leaves them through the connector;
// Keith reads them in the margin beside the passage they quote, replies, and resolves them. On a narrower screen, and
// in a row, the same threads list under the text. Nothing here deletes: resolving puts a thread away.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { age } from "@/lib/dates";
import { plainQuote } from "@/lib/notes";
import type { NoteReply, NoteThread } from "@/lib/types";
import { Icon } from "./icons";

/** The threads on one page or row, with replying and resolving. */
export function useNotes(recordId: string | null | undefined, first: NoteThread[] | undefined) {
  const { fail, toast } = useApp();
  const [threads, setThreads] = useState<NoteThread[]>(first ?? []);
  const [active, setActive] = useState<string | null>(null);
  // A fresh read brings the threads; a save's answer carries none, so it leaves them as they are.
  useEffect(() => { if (first) setThreads(first); }, [recordId, first]);

  const reply = useCallback(async (note: string, text: string) => {
    try {
      const r = await api<NoteReply & { note: string }>("reply_note", { note, text });
      setThreads((ts) => ts.map((t) => (t.id === note ? { ...t, replies: [...t.replies, r] } : t)));
      return true;
    } catch (e) { fail(e); return false; }
  }, []);

  const resolve = useCallback(async (note: string) => {
    const was = threads.find((t) => t.id === note);
    try {
      await api("resolve_note", { note });
      setThreads((ts) => ts.filter((t) => t.id !== note));
      setActive((a) => (a === note ? null : a));
      toast("Note resolved.", was ? {
        undo: async () => { await api("resolve_note", { note, reopen: true }); setThreads((ts) => [...ts, was].sort((a, b) => a.created_at.localeCompare(b.created_at))); },
      } : undefined);
    } catch (e) { fail(e); }
  }, [threads]);

  // A note Keith starts on words he picked: one at a time, shown where a thread would stand until it's kept.
  const [draft, setDraft] = useState<{ quote: string } | null>(null);
  const start = useCallback((quote: string) => { setDraft({ quote }); setActive(DRAFT); }, []);
  const cancel = useCallback(() => { setDraft(null); setActive((a) => (a === DRAFT ? null : a)); }, []);
  const add = useCallback(async (text: string) => {
    if (!draft || !recordId) return false;
    try {
      const t = await api<NoteThread>("add_note", { id: recordId, quote: draft.quote, text });
      setThreads((ts) => [...ts, { ...t, replies: t.replies ?? [] }]);
      setDraft(null);
      setActive(t.id);
      return true;
    } catch (e) { fail(e); return false; }
  }, [draft, recordId]);
  // What the editor shades: the open threads, and the words a new note is being written about.
  const marks = useMemo(() => (draft ? [...threads, { id: DRAFT, quote: draft.quote }] : threads), [threads, draft]);

  return { threads, active, setActive, reply, resolve, draft, start, cancel, add, marks };
}

const DRAFT = "draft";

type Notes = ReturnType<typeof useNotes>;
const who = (a: "claude" | "keith") => (a === "claude" ? "Claude" : "You");

/** One thread: the note, its replies, and Reply and Resolve. `quote` shows the passage where the thread isn't beside it. */
function Thread({ t, notes, quote, style, cardRef }: {
  t: NoteThread; notes: Notes; quote?: boolean; style?: React.CSSProperties; cardRef?: (el: HTMLElement | null) => void }) {
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const on = notes.active === t.id;
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    if (await notes.reply(t.id, text.trim())) { setText(""); setWriting(false); }
    setBusy(false);
  };
  const show = () => {
    notes.setActive(t.id);
    document.querySelector(`.noted[data-note="${t.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  return (
    <article className={`note-card${on ? " on" : ""}`} data-note={t.id} ref={cardRef} style={style} aria-label={`Note from ${who(t.author)}`}
      onFocusCapture={() => notes.setActive(t.id)} onPointerEnter={() => notes.setActive(t.id)}>
      {quote && <button type="button" className="note-quote" onClick={show}>{plainQuote(t.quote)}</button>}
      {t.detached && <p className="note-w">The passage it was beside has changed.</p>}
      {[t, ...t.replies].map((m) => (
        <div className="note-msg" key={m.id}>
          <p className="note-who"><span>{who(m.author)}</span><span className="note-w">{age(m.created_at)}</span></p>
          <p className="note-text">{m.text}</p>
        </div>
      ))}
      {writing ? (
        <div className="note-reply">
          <textarea aria-label="Reply" rows={2} value={text} autoFocus onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
              if (e.key === "Escape") { e.stopPropagation(); setWriting(false); }
            }} />
          <div className="note-acts">
            <button type="button" className="primary" disabled={!text.trim() || busy} onClick={send}>Reply</button>
            <button type="button" className="quiet" onClick={() => { setWriting(false); setText(""); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="note-acts">
          <button type="button" className="quiet" onClick={() => setWriting(true)}>Reply</button>
          <button type="button" className="quiet" onClick={() => notes.resolve(t.id)}><Icon name="check" />Resolve</button>
        </div>
      )}
    </article>
  );
}

/** A new note on words Keith picked: what he writes, then Add note or Cancel. */
function Draft({ notes, quote, style, cardRef }: { notes: Notes; quote?: boolean; style?: React.CSSProperties; cardRef?: (el: HTMLElement | null) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (!notes.draft) return null;
  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    if (await notes.add(text.trim())) setText("");
    setBusy(false);
  };
  return (
    <article className="note-card on" data-note={DRAFT} ref={cardRef} style={style} aria-label="New note">
      {quote && <p className="note-quote">{notes.draft.quote}</p>}
      <div className="note-reply">
        <textarea aria-label="Note" rows={2} value={text} autoFocus placeholder="Your note" onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); }
            if (e.key === "Escape") { e.stopPropagation(); notes.cancel(); }
          }} />
        <div className="note-acts">
          <button type="button" className="primary note-add" disabled={!text.trim() || busy} onClick={save}>Add note</button>
          <button type="button" className="quiet" onClick={notes.cancel}>Cancel</button>
        </div>
      </div>
    </article>
  );
}

/** Under the text: every open thread with the passage it quotes (a narrow screen's page, and every row). */
export function NotesList({ notes, className = "" }: { notes: Notes; className?: string }) {
  if (!notes.threads.length && !notes.draft) return null;
  return (
    <section className={`notes-list ${className}`} aria-label="Notes">
      <h2 className="list-h">Notes</h2>
      <Draft notes={notes} quote />
      {notes.threads.map((t) => <Thread key={t.id} t={t} notes={notes} quote />)}
    </section>
  );
}

/** Beside the text on a wide screen: each thread stands level with the start of its passage, pushed down where the one
 *  above runs long. It stays hidden until the editor has shaded the passages, so nothing jumps once it shows. */
export function NotesMargin({ notes, host }: { notes: Notes; host: RefObject<HTMLElement | null> }) {
  const cards = useRef(new Map<string, HTMLElement>());
  const [tops, setTops] = useState<Record<string, number> | null>(null);

  const place = useCallback(() => {
    const box = host.current;
    if (!box || !box.querySelector(".live-body")) return;
    const top0 = box.getBoundingClientRect().top;
    const ids = notes.marks.map((m) => m.id);
    const want = ids.map((id, i) => {
      const at = box.querySelector(`.noted[data-note="${id}"]`);
      return { id, y: at ? at.getBoundingClientRect().top - top0 : Number.MAX_SAFE_INTEGER - ids.length + i };
    }).sort((a, b) => a.y - b.y);
    const gap = parseFloat(getComputedStyle(box).getPropertyValue("--note-gap")) || 0;
    const next: Record<string, number> = {};
    let floor = 0;
    for (const w of want) {
      const y = Math.max(w.y >= Number.MAX_SAFE_INTEGER - 1000 ? floor : w.y, floor);
      next[w.id] = Math.round(y);
      floor = y + (cards.current.get(w.id)?.offsetHeight ?? 0) + gap;
    }
    setTops((old) => (old && Object.keys(next).every((k) => old[k] === next[k]) && Object.keys(old).length === Object.keys(next).length ? old : next));
  }, [notes.marks, host]);

  useLayoutEffect(() => { place(); });
  useEffect(() => {
    const box = host.current;
    if (!box) return;
    let raf = 0;
    const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(place); };
    const sizes = new ResizeObserver(soon);
    sizes.observe(box);
    for (const el of cards.current.values()) sizes.observe(el);
    const edits = new MutationObserver(soon);
    edits.observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    addEventListener("resize", soon);
    return () => { cancelAnimationFrame(raf); sizes.disconnect(); edits.disconnect(); removeEventListener("resize", soon); };
  }, [place, notes.marks.length]);

  if (!notes.marks.length) return null;
  return (
    <aside className="notes-margin" aria-label="Notes" data-ready={tops ? "" : undefined}>
      {notes.threads.map((t) => (
        <Thread key={t.id} t={t} notes={notes} quote={!!t.detached}
          cardRef={(el) => { if (el) cards.current.set(t.id, el); else cards.current.delete(t.id); }}
          style={{ top: tops?.[t.id] ?? 0 }} />
      ))}
      <Draft notes={notes} style={{ top: tops?.[DRAFT] ?? 0 }}
        cardRef={(el) => { if (el) cards.current.set(DRAFT, el); else cards.current.delete(DRAFT); }} />
    </aside>
  );
}
