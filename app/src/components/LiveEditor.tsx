// HORD-24: write where you read. The page is shown as it reads, and typing changes it in place; markdown stays the
// stored form (MCP, search and CSV see the same text), turned into the editor's blocks on the way in and back on save.
// Loaded only when a page opens for writing, so tables and lists pay nothing for it.
// The tools of the markdown box come with it: @ links a page or row, / adds a block, Image takes a picture's address,
// a line that is only a link to a table shows the table under it, and a link opens from the chip beside the caret.
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import { Extension, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import Image from "@tiptap/extension-image";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { internalPath, useNav } from "@/lib/nav";
import { mentionsToMarkdown } from "@/lib/mentions";
import { Assist, asking, type Target } from "./TextAssist";
import { TableEmbed } from "./TableEmbed";
import { Icon } from "./icons";
import { findQuotes } from "@/lib/notes";
import { dropPicture, isHopper, pictureCopy } from "@/lib/api";
import { floatHost, onMoved, viewBottom } from "@/lib/float";

type Shown = { slug: string; view: string | null };
const TABLE_LINK = /^\/c\/([a-z0-9-]+)\/?(?:\?view=([^&]+))?$/;

/** A paragraph that is only a link to a table, as reading shows it (HORD-26 step 4). */
function tableLink(node: PMNode): Shown | null {
  if (node.type.name !== "paragraph" || node.childCount !== 1) return null;
  const k = node.firstChild!;
  const link = k.isText ? k.marks.find((m) => m.type.name === "link") : null;
  const m = link ? internalPath(String(link.attrs.href ?? ""))?.match(TABLE_LINK) : null;
  return m ? { slug: m[1], view: m[2] ?? null } : null;
}

/** Puts a box after each such paragraph; React fills the box with the table (portals keep the app's context). */
const Embeds = Extension.create<{ mount: (el: HTMLElement, shown: Shown | null) => void }>({
  name: "tableEmbeds",
  addOptions() { return { mount: () => {} }; },
  addProseMirrorPlugins() {
    const mount = this.options.mount;
    return [new Plugin({
      key: new PluginKey("tableEmbeds"),
      props: {
        decorations(state) {
          const out: Decoration[] = [];
          const seen = new Map<string, number>();
          state.doc.descendants((node, pos) => {
            if (!node.isTextblock) return true;
            const s = tableLink(node);
            if (s) {
              const id = `${s.slug}?${s.view ?? ""}`, n = (seen.get(id) ?? 0) + 1;
              seen.set(id, n);
              out.push(Decoration.widget(pos + node.nodeSize, () => {
                const el = document.createElement("div");
                el.className = "live-embed"; el.contentEditable = "false";
                mount(el, s);
                return el;
              }, { key: `embed:${id}:${n}`, side: -1, ignoreSelection: true, stopEvent: () => true, destroy: (el) => mount(el as HTMLElement, null) }));
            }
            return false;
          });
          return DecorationSet.create(state.doc, out);
        },
      },
    })];
  },
});

// On a touch screen the drag handles of a selection, and of the caret, hang below the words; Note and Open sit clear of them.
const HANDLE_CLEAR = 40;
const coarse = () => matchMedia("(pointer: coarse)").matches;
const CHIP = 44; // the chips' height, --tap
// A phone's tap can blur the text, or drop the selection, before the tap lands: the chips linger this long after.
const LINGER = 600;

// While reading on a touch screen, one tap on a link follows it; once writing, a tap puts the caret there and Open follows
// it. false goes back to a caret and Open every time.
const TAP_OPENS = true;

/** Where a chip stands: under the words. With no room there (the foot of the screen, a phone's keyboard) Open goes above
 *  them; Note stays at the foot, as the phone's own Copy and Paste bar sits above a selection. Out of sight with its words. */
type Spot = { x: number; top: number; bottom: number };
function chipAt({ x, top, bottom }: Spot, above: boolean): React.CSSProperties {
  const foot = viewBottom(), last = foot - CHIP - 8;
  let y = bottom + (coarse() ? HANDLE_CLEAR : 6);
  if (y > last) y = above && top - CHIP - 6 >= 0 ? top - CHIP - 6 : last;
  return { left: Math.max(8, Math.min(x, innerWidth - 160)), top: y, visibility: bottom < 0 || top > foot ? "hidden" : undefined };
}

/** HORD-144: the passages review notes sit beside, shaded in the text; the open note's passage a shade deeper. Each
 *  shaded run carries its note's id, so the margin can find where to stand. */
type Marked = { notes: { id: string; quote: string }[]; active: string | null };
const NoteMarks = Extension.create<{ get: () => Marked }>({
  name: "noteMarks",
  addOptions() { return { get: () => ({ notes: [], active: null }) }; },
  addProseMirrorPlugins() {
    const get = this.options.get;
    return [new Plugin({
      key: new PluginKey("noteMarks"),
      props: {
        decorations(state) {
          const { notes, active } = get();
          if (!notes.length) return null;
          const out: Decoration[] = [];
          for (const [id, at] of findQuotes(state.doc, notes)) {
            out.push(Decoration.inline(at.from, at.to, { class: id === active ? "noted on" : "noted", "data-note": id }));
          }
          return DecorationSet.create(state.doc, out);
        },
      },
    })];
  },
});

/** The @ and / list working on the editor: the same list as the markdown box, with the editor's own blocks. */
function editorTarget(editor: Editor, keyHook: { current: ((e: KeyboardEvent) => boolean) | null }, picture: () => void): Target {
  const caret = () => editor.state.selection.from;
  const range = (a: { from: number }) => ({ from: a.from, to: caret() });
  return {
    ask() {
      const sel = editor.state.selection;
      if (!sel.empty || !editor.isFocused) return null;
      const $f = sel.$from;
      if (!$f.parent.isTextblock || $f.parent.type.spec.code) return null;
      // One character per position, so offsets in the text are offsets in the document.
      const text = $f.parent.textBetween(0, $f.parentOffset, undefined, (n) => (n.type.name === "hardBreak" ? "\n" : "￼"));
      const a = asking(text, $f.parentOffset);
      return a ? { ...a, from: $f.start() + a.from } : null;
    },
    xy(from) {
      const r = editor.view.coordsAtPos(from);
      return { x: r.left, y: r.bottom, top: r.top };
    },
    host: () => floatHost(editor.view.dom),
    listen({ look, keys, away }) {
      editor.on("transaction", look); editor.on("focus", look); editor.on("blur", away);
      keyHook.current = (e) => { keys(e); return e.defaultPrevented; };
      return () => { editor.off("transaction", look); editor.off("focus", look); editor.off("blur", away); keyHook.current = null; };
    },
    link(a, title, href) {
      editor.chain().focus().deleteRange(range(a))
        .insertContent({ type: "text", text: title, marks: [{ type: "link", attrs: { href } }] })
        // Links grow as you type at their end, so the space after it, and what follows, is written without the link.
        .unsetMark("link").command(({ tr }) => { tr.insertText(" "); return true; }).run();
    },
    block(a, id) {
      const c = editor.chain().focus().deleteRange(range(a));
      if (id === "h1" || id === "h2" || id === "h3") c.setHeading({ level: Number(id[1]) as 1 | 2 | 3 });
      else if (id === "ul") c.toggleBulletList();
      else if (id === "ol") c.toggleOrderedList();
      else if (id === "todo") c.toggleTaskList();
      else if (id === "quote") c.toggleBlockquote();
      else if (id === "hr") c.setHorizontalRule();
      else if (id === "table") c.insertTable({ rows: 3, cols: 3, withHeaderRow: true });
      c.run();
      if (id === "image") picture();
    },
    embedStep(a) { editor.chain().focus().deleteRange(range(a)).insertContent("/show ").run(); },
    embed(a, name, slug) {
      editor.chain().focus().deleteRange(range(a))
        .insertContent({ type: "text", text: name, marks: [{ type: "link", attrs: { href: `/c/${slug}` } }] })
        .splitBlock().unsetMark("link").run();
    },
  };
}

/** A picture whose own address fails, or one kept in Hopper, is drawn from Hord's copy (HORD-134). Only the drawing changes: the text keeps the
 *  picture's address, so the copy's short-lived one is never saved. */
const KeptImage = Image.extend({
  addNodeView() {
    return ({ node, HTMLAttributes }) => {
      const dom = document.createElement("img");
      for (const [k, v] of Object.entries(mergeAttributes(this.options.HTMLAttributes, HTMLAttributes))) if (v != null && !(k === "src" && isHopper(String(v)))) dom.setAttribute(k, String(v));
      const src = String(node.attrs.src ?? "");
      const copy = () => { void pictureCopy(src).then((url) => { if (url) dom.src = url; }); };
      if (isHopper(src)) { copy(); dom.addEventListener("error", () => { dropPicture(src); copy(); }, { once: true }); }
      else dom.addEventListener("error", copy, { once: true });
      return { dom, ignoreMutation: () => true };
    };
  },
});

type Hook<T> = { current: T | null };

/** `picture` opens the page's Image button (for / Picture); `insert` is how that button puts a picture in.
 *  A table row's text uses it too (Keith, 16 Dec): it names itself with `id` and `label`, and `onEscape` lets Esc leave
 *  the text first, so a second Esc closes the row. */
export default function LiveEditor({ body, self, onChange, onBlur, onFocus, onEscape, picture, insert, id = "reading", label = "Page text", notes, activeNote, onNote }: {
  body: string; self?: string | null; onChange: (md: string) => void; onBlur: () => void; onFocus?: () => void; onEscape?: () => void;
  picture: Hook<() => void>; insert: Hook<(src: string, alt: string) => void>; id?: string; label?: string;
  notes?: { id: string; quote: string }[]; activeNote?: string | null; onNote?: (quote: string) => void }) {
  const marked = useRef<Marked>({ notes: notes ?? [], active: activeNote ?? null });
  marked.current = { notes: notes ?? [], active: activeNote ?? null };
  const { go } = useNav();
  const keyHook = useRef<((e: KeyboardEvent) => boolean) | null>(null);
  const touched = useRef(false);
  const opened = useRef<{ md: string; body: string } | null>(null); // the text as it opened: as the editor writes it, and as it came
  const told = useRef(""); // the text as last handed on
  const readingTap = useRef(false); // the press now under way is a finger on a link, in text not being written in
  // Tables shown in place: which box holds which table.
  const [shown, setShown] = useState<{ el: HTMLElement; key: number; s: Shown }[]>([]);
  const nextKey = useRef(0);
  const mount = useRef((el: HTMLElement, s: Shown | null) => queueMicrotask(() => setShown((list) =>
    s ? (list.some((x) => x.el === el) ? list : [...list, { el, key: ++nextKey.current, s }]) : list.filter((x) => x.el !== el))));

  const open = (href: string, e?: { preventDefault(): void }) => {
    e?.preventDefault();
    const inside = internalPath(href);
    if (inside) go(inside); else window.open(href, "_blank", "noopener");
  };

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: true } }),
      // Pictures are asked for without saying where from, as in reading (HORD-22).
      KeptImage.configure({ HTMLAttributes: { class: "md-img", referrerpolicy: "no-referrer", loading: "lazy" } }), TableKit, TaskList, TaskItem.configure({ nested: true }), Markdown,
      Embeds.configure({ mount: (el, s) => mount.current(el, s) }),
      NoteMarks.configure({ get: () => marked.current }),
      Placeholder.configure({ placeholder: "Write here. Type / for headings, lists and tables, or @ to link a page" }),
    ],
    // Notion's imported mentions read as ordinary links, and are saved as such once the page is written in.
    content: mentionsToMarkdown(body), contentType: "markdown", injectCSS: false,
    editorProps: {
      attributes: { id, class: "reading live-body", "aria-label": label, role: "textbox", "aria-multiline": "true" },
      // A pasted address with spaces in it would break the markdown link it's kept as.
      transformPastedHTML: (html) => {
        if (!/(href|src)="[^"]* /.test(html)) return html;
        const doc = new DOMParser().parseFromString(html, "text/html");
        for (const el of doc.querySelectorAll("[href], [src]")) for (const k of ["href", "src"]) {
          const v = el.getAttribute(k);
          if (v && v.includes(" ")) el.setAttribute(k, v.trim().replace(/ /g, "%20"));
        }
        return doc.body.innerHTML;
      },
      // The @ and / list gets the keys first, so Enter picks from it rather than breaking the line.
      handleKeyDown: (view, e) => {
        if (keyHook.current?.(e)) return true;
        if (e.key === "Escape" && onEscape) { (view.dom as HTMLElement).blur(); onEscape(); return true; }
        return false;
      },
      handleDOMEvents: {
        pointerdown: (view, e) => {
          readingTap.current = TAP_OPENS && e.pointerType === "touch" && !view.hasFocus() && !!(e.target as HTMLElement).closest("a");
          return false;
        },
        // Such a tap leaves the text unfocused, so the keyboard stays down.
        mousedown: (_view, e) => { if (readingTap.current) e.preventDefault(); return readingTap.current; },
        // Cmd or Ctrl and click follows a link; a plain click puts the caret there.
        click: (_view, e) => {
          const tapped = readingTap.current;
          readingTap.current = false;
          const a = (e.target as HTMLElement).closest("a");
          if (!a || !(tapped || e.metaKey || e.ctrlKey)) return false;
          open(a.getAttribute("href") ?? "", e);
          return true;
        },
        focus: () => { touched.current = true; return false; },
      },
    },
    onUpdate: ({ editor }) => {
      const md = editor.getMarkdown().trimEnd();
      if (md === told.current) return;
      told.current = md;
      onChange(md === opened.current?.md ? opened.current.body : md); // everything undone: the text exactly as it came
    },
    onBlur: () => onBlur(),
    onFocus: () => onFocus?.(),
    immediatelyRender: true,
  });
  // The editor puts an empty line after a list, heading, table or picture that ends the text, as a place to write on,
  // and may write markdown its own way. Neither is a change, so the text is compared with how it stood when it opened.
  if (editor && !opened.current) opened.current = { md: (told.current = editor.getMarkdown().trimEnd()), body };

  // New notes, or another one opened: shade the text again (a step that changes nothing but the shading).
  const noteKey = `${(notes ?? []).map((n) => n.id).join(",")}|${activeNote ?? ""}`;
  useEffect(() => { if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta("noteMarks", noteKey)); }, [editor, noteKey]);

  // A picture goes in at the caret, or at the end of a page not yet written in.
  useEffect(() => {
    insert.current = (src, alt) => { editor?.chain().focus(touched.current ? undefined : "end").setImage({ src, alt }).run(); };
    return () => { insert.current = null; };
  }, [editor]);

  const target = useMemo(() => (editor ? editorTarget(editor, keyHook, () => picture.current?.()) : null), [editor]);

  // The chip beside the caret when it sits in a link: the way to follow a link on a phone, where there's no Cmd.
  const [chip, setChip] = useState<(Spot & { href: string }) | null>(null);
  useEffect(() => {
    if (!editor) return;
    let hide = 0;
    const look = () => {
      const href = editor.isFocused && editor.state.selection.empty ? editor.getAttributes("link").href : null;
      if (!href) { setChip(null); return; }
      const r = editor.view.coordsAtPos(editor.state.selection.from);
      setChip({ href, x: r.left, top: r.top, bottom: r.bottom });
    };
    // A press on the chip blurs the text on some phones before the click lands, so it lingers a moment, where it was.
    const away = () => { clearTimeout(hide); hide = window.setTimeout(() => setChip(null), LINGER); };
    const back = () => { clearTimeout(hide); look(); };
    // The keyboard opens after the tap and the text scrolls to clear it: what floats beside the caret goes with it.
    const still = onMoved(() => { if (editor.isFocused) look(); });
    editor.on("selectionUpdate", look); editor.on("blur", away); editor.on("focus", back);
    return () => { clearTimeout(hide); still(); editor.off("selectionUpdate", look); editor.off("blur", away); editor.off("focus", back); };
  }, [editor]);

  // HORD-144 (Keith, 21 Dec): words picked inside one paragraph offer a note beside them, under the selection.
  const [pick, setPick] = useState<(Spot & { quote: string; used?: boolean }) | null>(null);
  const noteHook = useRef(onNote);
  noteHook.current = onNote;
  useEffect(() => {
    if (!editor) return;
    // On a phone a tap on the button can blur the text or drop the selection before the tap lands, so the button
    // lingers a moment after the words are let go, and it acts on the press itself (Keith, 21 Dec, Android).
    let hide = 0;
    const drop = () => { clearTimeout(hide); hide = window.setTimeout(() => setPick(null), LINGER); };
    const look = () => {
      const { selection } = editor.state;
      const { $from, $to } = selection;
      if (!noteHook.current || !editor.isFocused || selection.empty || $from.parent !== $to.parent || !$from.parent.isTextblock) { drop(); return; }
      const quote = editor.state.doc.textBetween(selection.from, selection.to, undefined, "\ufffc").trim();
      if (!quote || quote.length > 500 || quote.includes("\ufffc")) { drop(); return; }
      clearTimeout(hide);
      const r = editor.view.coordsAtPos(selection.to);
      setPick({ quote, x: r.left, top: r.top, bottom: r.bottom });
    };
    const away = drop;
    const back = () => { clearTimeout(hide); look(); };
    const still = onMoved(() => { if (editor.isFocused) look(); });
    editor.on("selectionUpdate", look); editor.on("blur", away); editor.on("focus", back);
    return () => { clearTimeout(hide); still(); editor.off("selectionUpdate", look); editor.off("blur", away); editor.off("focus", back); };
  }, [editor]);

  // Inside the open row's dialog when there is one, where a tap reaches it (Keith, 22 Dec, Android: Note ignored every tap in a row).
  const host = (() => { try { return floatHost(editor?.view.dom); } catch { return document.body; } })();

  // The button stays in place, unseen, until the tap is over, so the tap's own click doesn't land on what lies beneath.
  const startNote = () => {
    if (!pick || pick.used) return;
    noteHook.current?.(pick.quote);
    setPick({ ...pick, used: true });
    window.setTimeout(() => setPick((p) => (p?.used ? null : p)), 400);
  };

  return (
    <>
      <EditorContent editor={editor} className="live" />
      <Assist target={target} self={self} embeds />
      {shown.map(({ el, key, s }) => createPortal(<TableEmbed slug={s.slug} view={s.view} />, el, String(key)))}
      {chip && createPortal(
        <a className="link-chip" id="link-open" href={chip.href} style={chipAt(chip, true)}
          onMouseDown={(e) => e.preventDefault()} onClick={(e) => open(chip.href, e)}>
          <Icon name="arrow-up-right" />Open</a>, host)}
      {pick && !chip && createPortal(
        <button type="button" className="link-chip" id="note-start"
          style={{ ...chipAt(pick, false), ...(pick.used && { visibility: "hidden" }) }}
          onPointerDown={(e) => { e.preventDefault(); startNote(); }} onMouseDown={(e) => e.preventDefault()} onTouchEnd={(e) => e.preventDefault()}
          onClick={(e) => { if (e.detail === 0) startNote(); }}>
          <Icon name="chat-circle" />Note</button>, host)}
    </>
  );
}
