// A table row, opened in a sheet: full screen on a phone; from 900 px a dialog in the centre or a panel at the side,
// as the table's current view says (open_as, centre by default). Every change autosaves.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, local, SignedOut } from "@/lib/api";
import { useApp } from "@/lib/app";
import { longDate, stamp } from "@/lib/dates";
import { pillTone, valueOf } from "@/lib/model";
import { grow, Saver, type Patch } from "@/lib/saver";
import type { Collection, PropDef, Rec } from "@/lib/types";
import { Icon, Pill, Stone } from "@/components/icons";
import { DayPicker, OptionList } from "@/components/Pickers";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

export function RecordSheet({ rec: first, col, onClose, onSignedOut }: {
  rec: Rec; col: Collection; onClose: (kept: boolean, slug: string, id: string | null) => void; onSignedOut: () => void;
}) {
  const { toast } = useApp();
  const [rec, setRec] = useState(first);
  const [savedText, setSaved] = useState<{ text: string; err?: boolean }>({ text: "" });
  const [wide] = useState(() => matchMedia("(min-width: 900px)").matches);
  const side = openAs(col);
  const state = useRef({ id: first.id, rec: first });
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const saver = useMemo(() => new Saver(
    async (patch: Patch) => {
      const s = state.current;
      if (!s.id) {
        const props = { ...s.rec.properties, ...(patch.properties ?? {}) };
        const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && v !== ""));
        const [made] = await api<Rec[]>("create", { collection: col.slug, records: [{ title: patch.title ?? s.rec.title, properties: clean, body: patch.body ?? s.rec.body ?? "" }] });
        s.id = made.id; s.rec = made;
        history.replaceState({}, "", `/r/${made.id}`);
      } else {
        s.rec = await api<Rec>("update", { id: s.id, ...patch });
      }
      // Worked-out values (a product, a short id) change on the server: show the new ones.
      for (const p of col.schema) if (p.type === "product" || p.type === "unique_id") {
        const el = document.getElementById(`p-${p.key}`); if (el) el.textContent = String(s.rec.properties?.[p.name] ?? "–");
      }
    },
    (text, err) => setSaved({ text, err }),
    (patch) => !!state.current.id || !!(patch.title ?? state.current.rec.title).trim(), // a new record is kept once it has a name
    (e) => { if (e instanceof SignedOut) { onSignedOut(); return true; } return false; },
  ), []);

  useEffect(() => {
    for (const t of sheetRef.current?.querySelectorAll("textarea") ?? []) grow(t as HTMLTextAreaElement);
    if (!rec.id) titleRef.current?.focus();
    const away = () => { if (document.visibilityState === "hidden") saver.flush(); };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, [rec]);
  useEffect(() => () => { saver.flush(); }, []); // leaving by the back button still keeps the last change

  async function close() {
    if (!state.current.id && saver.patch && !(saver.patch.title ?? "").trim()) saver.drop(); // an unnamed new record is simply dropped
    await saver.flush();
    if (saver.patch && !confirm("This change hasn't been kept yet. Close anyway?")) return;
    onClose(saver.kept, col.slug, state.current.id);
  }

  async function setStatus(sp: PropDef, name: string, message: string, shut: boolean) {
    const was = state.current.rec.properties?.[sp.name] ?? null;
    saver.change(`p.${sp.key}`, name, 0);
    await saver.flush();
    if (saver.patch) return; // the save failed; the sheet shows why
    const id = state.current.id;
    // Closing a row can be taken back from the toast (HORD-36).
    toast(message, shut && id ? { undo: () => api("update", { id, properties: { [sp.name]: was } }) } : undefined);
    if (shut) onClose(true, col.slug, state.current.id);
    else setRec({ ...state.current.rec });
  }

  const props = col.schema.filter((p) => p.type !== "title");
  // A kept row folds the properties it leaves empty behind one line (HORD-37), so Notes sits higher. Decided when the
  // row opens, so a field never vanishes while it is being filled in.
  const [emptyKeys] = useState(() => new Set(first.id ? props.filter((p) => EDITABLE.includes(p.type) && isEmpty(valueOf(first, p))).map((p) => p.key) : []));
  const [showEmpty, setShowEmpty] = useState(false);
  const filled = props.filter((p) => !emptyKeys.has(p.key));
  const empty = props.filter((p) => emptyKeys.has(p.key));
  const sp = col.schema.find((p) => p.type === "status");
  const current = sp ? rec.properties?.[sp.name] : null;
  const isClosed = sp?.options?.find((o) => o.name === current)?.group === "complete";

  const propEl = (p: PropDef) => {
    const id = `p-${p.key}`;
    const v = valueOf(rec, p);
    const lab = <label htmlFor={id}>{p.name}</label>;
    if (p.type === "created_time" || p.type === "last_edited_time") {
      return <div key={p.key} className="prop"><span className="k">{p.name}</span><span className="v" id={id}>{v ? stamp(v) : "when kept"}</span></div>;
    }
    if (p.type === "product" || p.type === "unique_id") {
      return <div key={p.key} className="prop"><span className="k">{p.name}</span><span className="v" id={id}>{v ?? (p.type === "unique_id" ? "when kept" : "–")}</span></div>;
    }
    if (p.type === "select" || p.type === "status" || p.type === "date") {
      return <PickProp key={`${p.key}:${v ?? ""}`} p={p} col={col} v={v ?? ""} onPick={(x) => saver.change(`p.${p.key}`, x, 0)} />;
    }
    if (p.type === "number") {
      return <div key={p.key} className="prop">{lab}<input id={id} type="number" inputMode="decimal" step="any" defaultValue={v ?? ""} placeholder="Empty"
        onInput={(e) => { const t = e.currentTarget.value; saver.change(`p.${p.key}`, t === "" ? null : Number(t), 1200); }} onBlur={() => saver.flush()} /></div>;
    }
    if (p.type === "url") return <UrlProp key={p.key} p={p} v={v} saver={saver} />;
    return <div key={p.key} className="prop">{lab}<textarea id={id} rows={1} placeholder="Empty" defaultValue={v ?? ""}
      onInput={(e) => { grow(e.currentTarget); saver.change(`p.${p.key}`, e.currentTarget.value || null, 1200); }} onBlur={() => saver.flush()} /></div>;
  };

  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent side={side === "side" ? "right" : "centre"} id="sheet" overlayClassName="sheet-scrim" aria-describedby={undefined} ref={sheetRef}
        onOpenAutoFocus={(e) => { if (rec.id) e.preventDefault(); }}>
        <SheetTitle className="sr-only">{rec.title || "New record"}</SheetTitle>
        <div className="sheet-bar">
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}><Icon name={wide ? "x" : "arrow-left"} /></button>
          <span className="crumb"><Stone name={col.icon} />{col.name}</span>
          <span className={`saved${savedText.err ? " err" : ""}`} id="saved" role="status" onClick={() => { if (savedText.err) saver.flush(); }}>{savedText.text}</span>
        </div>
        <div className="sheet-body" key={rec.id ?? "new"}>
          <textarea ref={titleRef} className="title-in" id="sheet-title" rows={1} defaultValue={rec.title}
            aria-label={col.schema.find((p) => p.type === "title")?.name ?? "Title"} placeholder={rec.id ? undefined : "What's worth keeping?"}
            onInput={(e) => { grow(e.currentTarget); saver.change("title", e.currentTarget.value, 1200); }} onBlur={() => saver.flush()} />
          <Collapsible className="props" open={showEmpty} onOpenChange={setShowEmpty}>
            {filled.map(propEl)}
            {empty.length > 0 && <>
              <CollapsibleContent forceMount className="props-more">{empty.map(propEl)}</CollapsibleContent>
              <CollapsibleTrigger className="props-toggle" id="props-toggle">
                <Icon name={showEmpty ? "caret-up" : "caret-down"} />
                {showEmpty ? "Hide empty properties" : `${empty.length} empty ${empty.length === 1 ? "property" : "properties"}`}
              </CollapsibleTrigger>
            </>}
          </Collapsible>
          <label htmlFor="body">Notes</label>
          <textarea className="body-in" id="body" placeholder="Write in markdown" defaultValue={rec.body ?? ""}
            onInput={(e) => { grow(e.currentTarget); saver.change("body", e.currentTarget.value, 1500); }} onBlur={() => saver.flush()} />
          {sp && <div className="closers">
            {isClosed
              ? <Button variant="secondary" onClick={() => setStatus(sp, (sp.options!.find((o) => o.group === "todo") ?? sp.options![0]).name, "Reopened.", false)}>Reopen</Button>
              : sp.options!.filter((o) => o.group === "complete").map((o, i) => (
                <Button key={o.name} variant={i === 0 ? "default" : "secondary"} onClick={() => setStatus(sp, o.name, `Kept. Marked ${o.name}.`, true)}>{o.name}</Button>
              ))}
          </div>}
          {!rec.id && <p className="note">It's kept as soon as it has a name.</p>}
        </div>
      </SheetContent>
    </Sheet>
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
    <div className="prop"><label htmlFor={id}>{p.name}</label>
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
            : <OptionList p={p} col={col} value={value} onPick={pick} onCreate={p.type === "select" ? create : undefined} />}
        </PopoverContent>
      </Popover>
    </div>
  );
}

function UrlProp({ p, v, saver }: { p: PropDef; v: string | undefined; saver: Saver }) {
  const [url, setUrl] = useState(v ?? "");
  return (
    <div className="prop"><label htmlFor={`p-${p.key}`}>{p.name}</label>
      <div className="with">
        <input id={`p-${p.key}`} type="url" inputMode="url" defaultValue={v ?? ""} placeholder="Empty"
          onInput={(e) => { const val = e.currentTarget.value.trim(); setUrl(val); saver.change(`p.${p.key}`, val || null, 1200); }} onBlur={() => saver.flush()} />
        {url && <a className="icon-btn" href={url} target="_blank" rel="noopener" aria-label={`Open ${p.name}`}><Icon name="arrow-square-out" /></a>}
      </div>
    </div>
  );
}

const EDITABLE = ["text", "number", "select", "status", "date", "url"];
const isEmpty = (v: unknown) => v === undefined || v === null || v === "";

// The current view of the row's table (the one last picked there) decides how its rows open.
function openAs(col: Collection): "centre" | "side" {
  const saved = local.get(`view.${col.slug}`);
  const view = col.views.find((v) => v.id === saved) ?? col.views[0];
  return view?.config?.open_as === "side" ? "side" : "centre";
}
