// A table row, opened (HORD-46, 10 Dec). On a computer it opens as a panel beside the table, in the page's flow: the
// table narrows and stays live, and another row, or up and down in the panel's bar, swaps the row without closing it.
// A view may ask for the centre instead (a dialog). On a phone it fills the screen. Every change autosaves.
// Inside: the title wraps in full; short properties sit as rows, ICE on one line; long text reads as markdown in a
// full-width block and turns into a growing box while edited; the body sits under a hairline in the reading face,
// written where it's read with the pages' editor (Keith, 16 Dec): / blocks, @ links, pictures, tables, to-dos.
import { pasteRich } from "../lib/paste";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { caretAnchor, restoreAnchor, type Anchor } from "@/lib/anchor";
import { api, local, SignedOut } from "@/lib/api";
import { useApp } from "@/lib/app";
import { longDate, stamp } from "@/lib/dates";
import { pillTone, valueOf } from "@/lib/model";
import { A, useNav } from "@/lib/nav";
import { optionsChanged, rowChanged, rowOrder } from "@/lib/rows";
import { grow, sameBody, Saver, type Patch } from "@/lib/saver";
import type { Collection, Link, PropDef, Rec } from "@/lib/types";
import { formulaText, rollupText } from "@/lib/calc";
import { links, RelationList, toggled } from "@/components/RelationPicker";
import { useWide } from "@/lib/wide";
import { Icon, PageMark, Pill, Stone } from "@/components/icons";
import { OpenRowMenu } from "@/components/RowMenu";
import { MentionedIn } from "@/components/MentionedIn";
import { TextAssist } from "@/components/TextAssist";
import { Md } from "@/components/Md";
import { ImageInsert } from "@/components/ImageInsert";
import { HistorySheet } from "@/components/HistorySheet";
import { NotesList, useNotes } from "@/components/Notes";
import { SummaryBox } from "@/components/SummaryBox";
import { Tip } from "@/components/ui/tooltip";

import { Editor } from "@/components/Editor";
import { DayPicker, OptionList } from "@/components/Pickers";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Picture } from "@/components/GalleryView";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// HORD-96 (Keith, 11 Dec): a row half written and then left was lost, because it was only kept once it had a name.
// Now anything written keeps it, and a row with no name is called "New row" until it gets one.
export const NEW_ROW = "New row";
const named = (t: string | undefined) => (t ?? "").trim() ? t! : NEW_ROW;
const hasValue = (v: unknown) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length);
export const wrote = (p: Patch) => !!(p.title ?? "").trim() || !!(p.body ?? "").trim() || Object.values(p.properties ?? {}).some(hasValue);

export type RowMode = "panel" | "centre" | "phone";

// How this table's rows open here: its current view decides on a computer (side unless it asks for the centre).
export function rowMode(col: Collection, wide: boolean): RowMode {
  return !wide ? "phone" : currentView(col)?.config?.open_as === "centre" ? "centre" : "panel";
}
function currentView(col: Collection) {
  const saved = local.get(`view.${col.slug}`);
  return col.views.find((v) => v.id === saved) ?? col.views[0];
}

export function RecordSheet({ rec: first, col, onClose, onLeft, onSignedOut, onCol }: {
  rec: Rec; col: Collection; onClose: (slug: string) => void; onSignedOut: () => void;
  onCol: (c: Collection) => void;
  onLeft: (changed: boolean) => void; // gone from the screen, however it went; changed: the table's rows need another read
}) {
  const { toast, fail, refresh } = useApp();
  const { go } = useNav();
  const wide = useWide();
  const mode = rowMode(col, wide);
  // A change can take the row out of its view's filter, or to another place in it (Keith, 26 Dec: after a swipe back the
  // list still showed it). Over the table, the rows are read again as soon as the change is kept, so the list is already
  // right when the row goes. Beside it, they wait until the row closes, so nothing jumps under the pointer.
  const over = useRef(false); over.current = mode !== "panel";
  const changed = useRef(false);
  const [rec, setRec] = useState(first);
  const notes = useNotes(rec.id, rec.notes); // HORD-144: review notes under the text
  const [savedText, setSaved] = useState<{ text: string; err?: boolean }>({ text: "" });
  const state = useRef({ id: first.id, rec: first });
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [showHistory, setHistory] = useState(false); // HORD-113
  const [gen, setGen] = useState(0); // a restored version remounts the row's fields
  const [clipKept, setClipKept] = useState(false); // HORD-70: the clipped row has been kept (by its button or an edit)
  const editing = useRef(0); // long fields open for editing: Esc then cancels the edit, not the row
  const inText = useRef(false); // the caret is in the row's text: Esc then leaves the text, not the row
  const picture = useRef<(() => void) | null>(null), insert = useRef<((src: string, alt: string) => void) | null>(null);

  const saver = useMemo(() => new Saver(
    async (patch: Patch) => {
      const s = state.current;
      if (s.id && !saver.unsure && sameBody(patch, s.rec.body)) return;
      if (!s.id) {
        const props = { ...s.rec.properties, ...(patch.properties ?? {}) };
        const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && v !== ""));
        const [made] = await api<Rec[]>("create", { collection: col.slug, records: [{ title: named(patch.title ?? s.rec.title), properties: clean, body: patch.body ?? s.rec.body ?? "" }] });
        s.id = made.id; s.rec = made; setClipKept(true);
        history.replaceState({}, "", `/r/${made.id}`);
        rowChanged(made, true);
      } else {
        s.rec = await api<Rec>("update", { id: s.id, ...patch, ...(patch.title !== undefined ? { title: named(patch.title) } : {}) });
        rowChanged(s.rec);
        changed.current = true;
        if (over.current && (patch.properties || patch.title !== undefined)) { changed.current = false; refresh(); }
      }
      // Worked-out values (a product, a short id) change on the server: show the new ones.
      for (const p of col.schema) if (p.type === "product" || p.type === "unique_id") {
        const el = document.getElementById(`p-${p.key}`); if (el) el.textContent = String(s.rec.properties?.[p.name] ?? "–");
      }
    },
    (text, err) => setSaved({ text, err }),
    (patch) => !!state.current.id || wrote(patch), // a new record is kept as soon as anything is written in it (HORD-96)
    (e) => { if (e instanceof SignedOut) { onSignedOut(); return true; } return false; },
  ), []);

  // Boxes grow to their text, again whenever the panel's width changes.
  useEffect(() => {
    const all = () => { for (const t of boxRef.current?.querySelectorAll("textarea") ?? []) grow(t as HTMLTextAreaElement); };
    all();
    document.fonts?.ready.then(all); // the title face can arrive after the first measure, changing its lines
    if (!rec.id) titleRef.current?.focus();
    const ro = new ResizeObserver(all);
    if (boxRef.current) ro.observe(boxRef.current);
    const away = () => { if (document.visibilityState === "hidden") saver.flush(); };
    document.addEventListener("visibilitychange", away);
    return () => { ro.disconnect(); document.removeEventListener("visibilitychange", away); };
  }, [rec, mode]);
  // Leaving by the back button, or for the next row, still keeps the last change, and tells the table.
  const left = useRef(onLeft); left.current = onLeft;
  useEffect(() => () => { saver.flush().then(() => left.current(changed.current)); }, []);

  // Up and down the table's rows, in the order it shows them.
  const [ids, setIds] = useState(() => rowOrder(col.slug));
  useEffect(() => {
    // A row its own change took out of the view keeps its place here, so the arrows still lead on from it.
    const on = () => { const now = rowOrder(col.slug); setIds((was) => (rec.id && was.includes(rec.id) && !now.includes(rec.id) ? was : now)); };
    addEventListener("hord:rows", on); return () => removeEventListener("hord:rows", on);
  }, [col.slug]);
  const at = rec.id ? ids.indexOf(rec.id) : -1;
  const step = async (by: number) => {
    const next = ids[at + by];
    if (!next) return;
    await saver.flush();
    go(`/r/${next}`, { keep: true });
  };

  // From the keyboard (teardown note, 10 Dec): J and K, or Alt with the arrows (which also works while writing).
  useEffect(() => {
    const down = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      const t = e.target as HTMLElement;
      const typing = !!t.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox], [role=dialog]:not(#sheet)");
      const by = e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp") ? (e.key === "ArrowDown" ? 1 : -1)
        : !e.altKey && !typing && (e.key === "j" || e.key === "k") ? (e.key === "j" ? 1 : -1) : 0;
      if (!by) return;
      e.preventDefault();
      step(by);
    };
    document.addEventListener("keydown", down);
    return () => document.removeEventListener("keydown", down);
  });

  // HORD-70: a row filled in by the clipper is kept by a press, not by arriving: the name goes in, the rest with it.
  async function keepClip() {
    saver.change("title", titleRef.current?.value.trim() || NEW_ROW, 0);
    await saver.flush();
    if (state.current.id) { setClipKept(true); toast(`Kept in ${col.name}.`); }
  }

  async function close() {
    if (!state.current.id && saver.patch && !wrote(saver.patch)) saver.drop(); // a new record with nothing in it is simply dropped
    await saver.flush();
    if (saver.patch && !confirm("This change hasn't been kept yet. Close anyway?")) return;
    onClose(col.slug);
  }

  // HORD-68 from the open row (Keith, 16 Dec): the row goes to the bin at once and closes; Undo or the bin brings it back.
  async function toBin() {
    const id = state.current.id;
    if (!id) return;
    const run = async () => {
      await saver.flush(); if (saver.patch) return; // the save failed; the bar says why
      const was = { ...state.current.rec, collection: col.slug };
      const out: any = await api("delete", { id });
      rowChanged(was, true);
      onClose(col.slug);
      toast(`Moved ${was.title || "the row"} to the bin.`, { undo: async () => { await api("restore", { bin: out.binned }); rowChanged(was, true); } });
    };
    try { await run(); } catch (e) { fail(e, run); }
  }

  async function setStatus(sp: PropDef, name: string, message: string, shut: boolean) {
    const was = state.current.rec.properties?.[sp.name] ?? null;
    saver.change(`p.${sp.key}`, name, 0);
    await saver.flush();
    if (saver.patch) return; // the save failed; the sheet shows why
    const id = state.current.id;
    // Closing a row can be taken back from the toast (HORD-36).
    toast(message, shut && id ? { undo: () => api("update", { id, properties: { [sp.name]: was } }) } : undefined);
    if (shut) onClose(col.slug);
    else setRec({ ...state.current.rec });
  }

  // Side or centre, for this view (Keith, 10 Dec: a per-view choice, side by default).
  const view = currentView(col);
  async function openAs(where: string) {
    if (!view || view.id === "all" || where === (mode === "centre" ? "centre" : "side")) return;
    try {
      const v = await api<typeof view>("view", { collection: col.slug, op: "update", view: view.id, open_as: where });
      onCol({ ...col, views: col.views.map((x) => (x.id === v.id ? v : x)) });
    } catch (e) { fail(e); }
  }

  const props = col.schema.filter((p) => p.type !== "title");
  const product = props.find((p) => p.type === "product");
  const factors = (product?.of ?? []).map((k) => props.find((p) => p.key === k)).filter((p): p is PropDef => !!p && p.type === "number");
  const shortId = props.find((p) => p.type === "unique_id");
  const created = props.find((p) => p.type === "created_time");
  const edited = props.find((p) => p.type === "last_edited_time");
  // HORD-117: columns Keith marks for the infobox leave the property list and sit in a box beside the text.
  const boxed = props.filter((p) => p.infobox && p !== product && p !== shortId && p !== created && p !== edited && !factors.includes(p));
  const listed = props.filter((p) => !factors.includes(p) && p !== shortId && p !== created && p !== edited && !boxed.includes(p));
  // A kept row folds the properties it leaves empty behind one line (HORD-37). Decided when the row opens, so a field
  // never vanishes while it is being filled in.
  const [emptyKeys] = useState(() => new Set(first.id ? listed.filter((p) => EDITABLE.includes(p.type) && isEmpty(valueOf(first, p))).map((p) => p.key) : []));
  const [showEmpty, setShowEmpty] = useState(false);
  const short = (p: PropDef) => p.type !== "text";
  const filled = listed.filter((p) => !emptyKeys.has(p.key));
  const empty = listed.filter((p) => emptyKeys.has(p.key));
  const sp = col.schema.find((p) => p.type === "status");
  const current = sp ? rec.properties?.[sp.name] : null;
  const isClosed = sp?.options?.find((o) => o.name === current)?.group === "complete";

  const propEl = (p: PropDef): ReactNode => {
    const id = `p-${p.key}`;
    const v = valueOf(rec, p);
    const lab = <label htmlFor={id}><PropName p={p} /></label>;
    if (p === product) {
      return (
        <div key={p.key} className="prop ice"><span className="k"><PropName p={p} /></span>
          <span className="ice-v"><span className="ice-n" id={id}>{v ?? "–"}</span>
            {factors.length > 0 && <span className="ice-f"><span aria-hidden="true">=</span>{factors.map((f, i) => (
              <span key={f.key} className="ice-x">{i > 0 && <span aria-hidden="true">×</span>}
                <Factor p={f} v={valueOf(rec, f)} onChange={(n) => saver.change(`p.${f.key}`, n, 1200)} onLeave={() => saver.flush()} />
              </span>))}</span>}
          </span>
        </div>
      );
    }
    if (p.type === "product" || p.type === "unique_id" || p.type === "created_time" || p.type === "last_edited_time") {
      const text = p.type === "created_time" || p.type === "last_edited_time" ? (v ? stamp(v) : "when kept") : v ?? (p.type === "unique_id" ? "when kept" : "–");
      return <div key={p.key} className="prop"><span className="k"><PropName p={p} /></span><span className="v" id={id}>{text}</span></div>;
    }
    if (p.type === "select" || p.type === "status" || p.type === "date") {
      return <PickProp key={`${p.key}:${v ?? ""}`} p={p} col={col} v={v ?? ""} onPick={(x) => saver.change(`p.${p.key}`, x, 0)} />;
    }
    if (p.type === "checkbox") return <TickProp key={p.key} p={p} v={v === true} onTick={(x) => saver.change(`p.${p.key}`, x, 0)} />;
    if (p.type === "relation") return <RelProp key={p.key} p={p} self={rec.id} v={links(v)} onPick={(x) => saver.change(`p.${p.key}`, x.length ? x : null, 0)} />;
    if (p.type === "rollup") return <div key={p.key} className="prop"><span className="k"><PropName p={p} /></span><span className="v" id={id}>{rollupText(p, v) || "–"}</span></div>;
    if (p.type === "formula") return <div key={p.key} className="prop"><span className="k"><PropName p={p} /></span><span className="v" id={id} title={p.formula}>{formulaText(v) || "–"}</span></div>;
    if (p.type === "multi_select") return <TagsProp key={p.key} p={p} col={col} v={Array.isArray(v) ? v : []} onPick={(x) => saver.change(`p.${p.key}`, x.length ? x : null, 0)} />;
    if (p.type === "number") {
      return <div key={p.key} className="prop">{lab}<input id={id} type="number" inputMode="decimal" step="any" defaultValue={v ?? ""} placeholder="Empty"
        onInput={(e) => { const t = e.currentTarget.value; saver.change(`p.${p.key}`, t === "" ? null : Number(t), 1200); }} onBlur={() => saver.flush()} /></div>;
    }
    if (p.type === "url" || p.type === "image") return <UrlProp key={p.key} p={p} v={v} saver={saver} />;
    return <LongText key={p.key} id={id} label={p.name} icon={p.icon} value={v ?? ""} editing={editing} self={rec.id}
      onChange={(t) => saver.change(`p.${p.key}`, t || null, 1200)} onLeave={() => saver.flush()} />;
  };
  // Short properties sit together as rows; each long one takes the full width below them.
  const lay = (list: PropDef[]) => {
    const rows = list.filter(short), longs = list.filter((p) => !short(p));
    // HORD-53: a described column says what it means under its value.
    const withAbout = (p: PropDef) => p.description
      ? <div key={p.key} className="prop-about">{propEl(p)}<p className="prop-d" id={`p-${p.key}-d`}>{p.description}</p></div>
      : propEl(p);
    return <>{rows.length > 0 && <div className="props">{rows.map(withAbout)}</div>}{longs.map(withAbout)}</>;
  };
  const madeAt = created && valueOf(rec, created), editedAt = edited && valueOf(rec, edited);
  const times = [created && `${created.name} ${madeAt ? stamp(madeAt) : "when kept"}`,
    edited && rec.id && editedAt && `${edited.name.toLowerCase()} ${stamp(editedAt)}`].filter(Boolean);

  const bar = (
    <div className="sheet-bar">
      <button type="button" className="icon-btn" id="sheet-close" aria-label="Close" onClick={close}>
        <Icon name={mode === "panel" ? "caret-double-right" : mode === "centre" ? "x" : "arrow-left"} /></button>
      {rec.id && at >= 0 && <span className="row-step">
        <button type="button" className="icon-btn" id="row-prev" aria-label="Previous row" disabled={at <= 0} onClick={() => step(-1)}><Icon name="arrow-up" /></button>
        <button type="button" className="icon-btn" id="row-next" aria-label="Next row" disabled={at >= ids.length - 1} onClick={() => step(1)}><Icon name="arrow-down" /></button>
        <span className="row-at" id="row-at">{at + 1} of {ids.length}</span>
      </span>}
      <span className={`saved${savedText.err ? " err" : ""}`} id="saved" role="status" onClick={() => { if (savedText.err) saver.flush(); }}>{savedText.text}</span>
      <ImageInsert compact opener={picture} put={(src, alt) => insert.current?.(src, alt)} />
      {rec.id && <HistorySheet<Rec> id={rec.id} open={showHistory} onOpenChange={setHistory} before={() => saver.flush()}
        onRestored={(out) => { state.current.rec = out; setRec(out); setGen((g) => g + 1); rowChanged(out); changed.current = true; }} />}
      {rec.id && <Tip label="Move to bin"><button type="button" className="icon-btn" id="row-bin" aria-label="Move to bin" onClick={toBin}>
        <Icon name="trash" /></button></Tip>}
      {rec.id && <OpenRowMenu latest={() => state.current.rec} col={col} onHistory={() => setHistory(true)}
        before={async () => { await saver.flush(); return !saver.patch; }} onMoved={() => onClose(col.slug)} />}
      {mode !== "phone" && view && view.id !== "all" && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="word-btn" id="open-as" aria-label={`Rows open ${mode === "centre" ? "in the centre" : "at the side"}; change`}>
              {mode === "centre" ? "Centre" : "Side"}<Icon name="caret-down" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" id="open-as-menu">
            <DropdownMenuRadioGroup value={mode === "centre" ? "centre" : "side"} onValueChange={openAs}>
              <DropdownMenuRadioItem value="side" id="open-side">Open rows at the side</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="centre" id="open-centre">Open rows in the centre</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );

  const body = (
    <div className="sheet-body" key={`${rec.id ?? "new"}-${gen}`} ref={boxRef}>
      <p className="row-crumb"><Stone name={col.icon} /><span>{col.name}</span>
        {shortId && rec.properties?.[shortId.name] && <><span aria-hidden="true">·</span><span id={`p-${shortId.key}`}>{rec.properties[shortId.name]}</span></>}</p>
      <textarea ref={titleRef} className="title-in" id="sheet-title" rows={1} defaultValue={!first.id && rec.title === NEW_ROW ? "" : rec.title}
        aria-label={col.schema.find((p) => p.type === "title")?.name ?? "Title"} placeholder={rec.id ? undefined : "What's worth keeping?"}
        onInput={(e) => { grow(e.currentTarget); saver.change("title", e.currentTarget.value, 1200); }} onBlur={() => saver.flush()} />
      {/* HORD-70: up top, so the check and the keep are one glance. */}
      {!rec.id && first.clipped && !clipKept && <div className="clip-keep" id="clip-keep">
        <p className="note">{typeof first.clipped === "string" ? first.clipped : "Filled in from the page you were on. Check it, then keep it."} Closing without keeping drops it.</p>
        <button type="button" className="primary" id="clip-keep-btn" onClick={keepClip}><Icon name="check" />Keep in {col.name}</button>
      </div>}
      {lay(filled)}
      {empty.length > 0 && (
        <Collapsible open={showEmpty} onOpenChange={setShowEmpty} className="props-fold">
          <CollapsibleContent forceMount className="props-more">{lay(empty)}</CollapsibleContent>
          <CollapsibleTrigger className="props-toggle" id="props-toggle">
            <Icon name={showEmpty ? "caret-up" : "caret-down"} />
            {showEmpty ? "Hide empty properties" : `${empty.length} empty ${empty.length === 1 ? "property" : "properties"}`}
          </CollapsibleTrigger>
        </Collapsible>
      )}
      {times.length > 0 && <p className="row-times" id="row-times">{times.join(" · ")}</p>}
      <hr className="row-rule" />
      {rec.id && first.summary && <SummaryBox id={rec.id} first={first.summary} />}
      <div className="row-split">
      {boxed.length > 0 && <aside className="infobox" id="infobox" aria-label="Key facts">
        {boxed.filter((p) => p.type === "image" || p.type === "url").map((p) => {
          const src = valueOf(rec, p);
          return p.type === "image" && typeof src === "string" && /^https?:\/\//.test(src)
            ? <Picture key={p.key} className="infobox-pic" src={src} /> : null;
        }).filter(Boolean)}
        <div className="props">{boxed.map(propEl)}</div>
      </aside>}
      <div className="row-live">
        <Editor reading={<div className="long-v reading"><Md text={rec.body ?? ""} /></div>} id="body" label="Text" body={rec.body ?? ""} self={rec.id} picture={picture} insert={insert}
            notes={notes.marks} activeNote={notes.active} onNote={rec.id ? notes.start : undefined}
            onChange={(md) => saver.change("body", md, 1500)}
            onFocus={() => { inText.current = true; }} onBlur={() => { inText.current = false; saver.flush(); }}
            onEscape={() => { inText.current = false; document.getElementById("sheet")?.focus({ preventScroll: true }); }} />
        <NotesList notes={notes} />
      </div>
      </div>
      {sp && <div className="closers">
        {isClosed
          ? <Button variant="secondary" onClick={() => setStatus(sp, (sp.options!.find((o) => o.group === "todo") ?? sp.options![0]).name, "Reopened.", false)}>Reopen</Button>
          : sp.options!.filter((o) => o.group === "complete").map((o, i) => (
            <Button key={o.name} variant={i === 0 ? "default" : "secondary"} onClick={() => setStatus(sp, o.name, `Kept. Marked ${o.name}.`, true)}>{o.name}</Button>
          ))}
      </div>}
      {/* HORD-85: pages and rows whose text links here (an @-mention or any /r/ link). */}
      {rec.id && !!rec.linked_from?.length && (
        <section className="inside" id="row-linked-from" aria-label="Linked from"><h2 className="list-h">Linked from</h2><ul className="list">{rec.linked_from.map((k) => (
          <li key={k.id}><A className="hit" href={`/r/${k.id}`}>{k.kind === "page" ? <PageMark icon={k.icon} /> : <Stone name={k.icon ?? undefined} />}<span className="tx"><span className="t">{k.title}</span>
            {k.where && <span className="w">{k.where}</span>}</span></A></li>
        ))}</ul></section>
      )}
      {rec.id && <MentionedIn id={rec.id} title={rec.title} />}
      {!rec.id && !first.clipped && <p className="note">It's kept as soon as you write anything. With no name it's called {NEW_ROW}.</p>}
    </div>
  );

  if (mode === "panel") {
    // Not a dialog: the table beside it stays live. Esc closes it, unless a long field is being edited.
    const keys = (e: KeyboardEvent) => { if (e.key === "Escape" && !editing.current && !inText.current && !e.defaultPrevented) { e.preventDefault(); close(); } };
    return (
      <aside className="row-panel" id="sheet" tabIndex={-1} aria-label={rec.title || "New row"} onKeyDown={keys}>
        {bar}{body}
      </aside>
    );
  }
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent side={mode === "centre" ? "centre" : "right"} id="sheet" overlayClassName="sheet-scrim" aria-describedby={undefined}
        onOpenAutoFocus={(e) => { e.preventDefault(); if (!rec.id) titleRef.current?.focus(); }} /* a new row starts in its title (HORD-102) */
        onEscapeKeyDown={(e) => {
          if (editing.current) { e.preventDefault(); return; }
          // The dialog hears Esc before the text does, so it leaves the text here; a second Esc closes the row.
          if (inText.current) { e.preventDefault(); inText.current = false; (document.activeElement as HTMLElement | null)?.blur(); document.getElementById("sheet")?.focus({ preventScroll: true }); }
        }}>
        <SheetTitle className="sr-only">{rec.title || "New record"}</SheetTitle>
        {bar}{body}
      </SheetContent>
    </Sheet>
  );
}

// A long text: read as markdown in a full-width block; a press on it (or its name) opens a box that grows with the
// text. Leaving the box keeps it and shows it formatted again; Esc puts back what was there and closes the box.
// A property's name, with the icon Keith picked for its column (HORD-62).
function PropName({ p }: { p: PropDef }) {
  return <>{p.icon && <Icon name={p.icon} className="pk-ic" />}{p.name}</>;
}

function LongText({ id, label, icon, value, onChange, onLeave, editing, self }: {
  id: string; label: string; icon?: string; value: string; onChange: (t: string) => void; onLeave: () => void;
  editing: { current: number }; self?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  const before = useRef(value);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!open) return;
    editing.current++;
    const t = box.current;
    if (t) { grow(t); t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
    return () => { editing.current--; };
  }, [open]);
  // HORD-112: the formatted text comes back with the caret's paragraph where the caret was.
  const anchor = useRef<Anchor | null>(null);
  useLayoutEffect(() => {
    if (open || !anchor.current) return;
    restoreAnchor(document.getElementById(`${id}-read`), anchor.current);
    anchor.current = null;
  }, [open]);
  const start = () => { before.current = text; setOpen(true); };
  const leave = () => { anchor.current = caretAnchor(box.current); onLeave(); setOpen(false); };
  return (
    <div className="long">
      <button type="button" className="long-k" id={`${id}-edit`} aria-label={`Edit ${label}`} aria-expanded={open} onClick={() => (open ? box.current?.focus() : start())}>
        {icon && <Icon name={icon} className="pk-ic" />}{label}<Icon name="pencil-simple" /></button>
      {open ? <>
        <textarea ref={box} id={id} className="long-in" aria-label={label} defaultValue={text}
          placeholder="Empty" onPaste={pasteRich}
          onInput={(e) => { grow(e.currentTarget); setText(e.currentTarget.value); onChange(e.currentTarget.value); }}
          onBlur={leave}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            e.preventDefault(); e.stopPropagation();
            if (text !== before.current) { setText(before.current); onChange(before.current); }
            leave();
          }} />
        <TextAssist box={box} self={self} />
        <span className="long-hint" aria-hidden="true">Markdown. @ links a page or row; / at a line's start adds a heading or list. Shows formatted when you leave the box. Esc to cancel.</span>
      </> : text.trim()
        ? <div className="long-v" id={`${id}-read`}
          onClick={(e) => { if (!(e.target as HTMLElement).closest("a") && !getSelection()?.toString()) start(); }}>
          <Md text={text} />
        </div>
        : <button type="button" className="long-empty" id={`${id}-read`} onClick={start}>Empty</button>}
    </div>
  );
}

// One factor of a worked-out number (ICE = Impact × Confidence × Ease), editable where it sits in the line.
function Factor({ p, v, onChange, onLeave }: { p: PropDef; v: unknown; onChange: (n: number | null) => void; onLeave: () => void }) {
  const [w, setW] = useState(String(v ?? "").length || 1);
  return (
    <label className="ice-fac">
      <input id={`p-${p.key}`} type="number" inputMode="decimal" step="any" defaultValue={v === undefined || v === null ? "" : String(v)} placeholder="–"
        style={{ width: `${w + 1}ch` }}
        onInput={(e) => { const t = e.currentTarget.value; setW(t.length || 1); onChange(t === "" ? null : Number(t)); }} onBlur={onLeave} />
      <span>{p.name.toLowerCase()}</span>
    </label>
  );
}

// A select, a status or a date (HORD-35): the value as a button that opens its picker beside it.
function PickProp({ p: first, col, v, onPick }: { p: PropDef; col: Collection; v: string; onPick: (v: string | null) => void }) {
  const { fail, toast } = useApp();
  const [p, setP] = useState(first);
  const [value, setValue] = useState(v);
  const [open, setOpen] = useState(false);
  const id = `p-${p.key}`;
  const pick = (x: string | null) => { setOpen(false); if ((x ?? "") === value) return; setValue(x ?? ""); onPick(x); };
  const create = async (name: string) => {
    try {
      const out = await api<{ column: PropDef; option: string }>("column", { collection: col.slug, op: "option", key: p.key, name });
      setP(out.column); pick(out.option); toast(`Added ${out.option} to ${p.name}.`);
    } catch (e) { fail(e); }
  };
  return (
    <div className="prop"><label htmlFor={id}><PropName p={p} /></label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" id={id} className="pick-btn" data-value={value} aria-haspopup="dialog">
            <span className={value ? "lbl" : "lbl empty"}>{value ? (p.type === "date" ? longDate(value) : <Pill tone={pillTone(col, p, value)}>{value}</Pill>) : "Empty"}</span>
            <Icon name="caret-down" className="caret" />
          </button>
        </PopoverTrigger>
        <PopoverContent className={p.type === "date" ? "day-pop" : "opt-pop"} id={`${id}-pick`}>
          {p.type === "date"
            ? <DayPicker value={value} label={p.name} onPick={pick} onCancel={() => setOpen(false)} />
            : <OptionList p={p} col={col} value={value} onPick={pick} onCreate={p.type === "select" ? create : undefined}
                onColumn={p.type === "select" ? (def, r) => { setP(def); if (r && value === r.from) setValue(r.to ?? ""); optionsChanged(col.slug); } : undefined} />}
        </PopoverContent>
      </Popover>
    </div>
  );
}

// A tickbox (HORD-47): one press ticks it and keeps it.
function TickProp({ p, v, onTick }: { p: PropDef; v: boolean; onTick: (v: boolean) => void }) {
  const [on, setOn] = useState(v);
  const id = `p-${p.key}`;
  return (
    <div className="prop"><span className="k" id={`${id}-k`}><PropName p={p} /></span>
      <button type="button" id={id} className="tick-btn" role="checkbox" aria-checked={on} aria-labelledby={`${id}-k`}
        onClick={() => { setOn(!on); onTick(!on); }}><Icon name={on ? "check-square" : "square"} solid={on} className={on ? "on" : ""} /></button>
    </div>
  );
}

// Tags (HORD-48): the picked options as pills; each option in the list toggles and is kept at once.
function TagsProp({ p: first, col, v, onPick }: { p: PropDef; col: Collection; v: string[]; onPick: (v: string[]) => void }) {
  const { fail, toast } = useApp();
  const [p, setP] = useState(first);
  const [tags, setTags] = useState<string[]>(v);
  const [open, setOpen] = useState(false);
  const id = `p-${p.key}`;
  const toggle = (name: string | null) => {
    if (!name) return;
    const next = tags.includes(name) ? tags.filter((x) => x !== name) : [...tags, name];
    setTags(next); onPick(next);
  };
  const create = async (name: string) => {
    try {
      const out = await api<{ column: PropDef; option: string }>("column", { collection: col.slug, op: "option", key: p.key, name });
      setP(out.column); toggle(out.option); toast(`Added ${out.option} to ${p.name}.`);
    } catch (e) { fail(e); }
  };
  return (
    <div className="prop"><label htmlFor={id}><PropName p={p} /></label>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button type="button" id={id} className="pick-btn" data-value={tags.join(", ")} aria-haspopup="dialog">
            <span className={tags.length ? "lbl tags" : "lbl empty"}>{tags.length ? tags.map((t) => <Pill key={t} tone={pillTone(col, p, t)}>{t}</Pill>) : "Empty"}</span>
            <Icon name="caret-down" className="caret" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="opt-pop" id={`${id}-pick`}>
          <OptionList p={p} col={col} value="" picked={tags} onPick={toggle} onCreate={create}
            onColumn={(def, r) => { setP(def); if (r) setTags((x) => x.flatMap((n) => (n === r.from ? (r.to ? [r.to] : []) : [n]))); optionsChanged(col.slug); }} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

// A relation in the open row (HORD-61): each linked row opens from its chip; Link… picks rows to link or unlink.
function RelProp({ p, self, v, onPick }: { p: PropDef; self?: string; v: Link[]; onPick: (v: Link[]) => void }) {
  const [list, setList] = useState<Link[]>(v);
  const [open, setOpen] = useState(false);
  const id = `p-${p.key}`;
  return (
    <div className="prop"><label htmlFor={id}><PropName p={p} /></label>
      <div className="rel-v" data-value={list.map((l) => l.title).join(", ")}>
        {list.map((l) => <A key={l.id} className="rel-chip" href={`/r/${l.id}`}><Icon name="arrow-up-right" /><span className="rel-t">{l.title}</span></A>)}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" id={id} className="word-btn rel-add" aria-haspopup="dialog">{list.length ? "Change" : "Link a row"}</button>
          </PopoverTrigger>
          <PopoverContent className="opt-pop" id={`${id}-pick`}>
            <RelationList p={p} picked={list} self={self} onToggle={(l) => { const next = toggled(list, l); setList(next); onPick(next); }} />
          </PopoverContent>
        </Popover>
      </div>
    </div>
  );
}

function UrlProp({ p, v, saver }: { p: PropDef; v: string | undefined; saver: Saver }) {
  const [url, setUrl] = useState(v ?? "");
  return (
    <div className="prop"><label htmlFor={`p-${p.key}`}><PropName p={p} /></label>
      <div className="with">
        <input id={`p-${p.key}`} type="url" inputMode="url" defaultValue={v ?? ""} placeholder="Empty"
          onInput={(e) => { const val = e.currentTarget.value.trim(); setUrl(val); saver.change(`p.${p.key}`, val || null, 1200); }} onBlur={() => saver.flush()} />
        {url && <a className="icon-btn" href={url} target="_blank" rel="noopener" aria-label={`Open ${p.name}`}><Icon name="arrow-square-out" /></a>}
      </div>
      {p.type === "image" && /^https?:\/\//i.test(url) && <Picture src={url} className="prop-img" />}
    </div>
  );
}

const EDITABLE = ["text", "number", "select", "multi_select", "checkbox", "status", "date", "url", "image", "relation"];
const isEmpty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
