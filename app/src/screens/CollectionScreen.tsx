// A table (collection): its saved views as a database grid or a board, closed rows one tap away.
import { chipCount } from "@/lib/filters";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { api, local } from "@/lib/api";
import { areaOf, collectionOf, useApp, useAreaSlugs } from "@/lib/app";
import { age, duePhrase, longDate, stamp } from "@/lib/dates";
import { gridKeys, roveGrid } from "@/lib/grid";
import { cardPicture, cardProps, closedGroups, columns, groupProp, groups, markOf, pillTone, propByKey, startOption, statusProp, valueOf, withTimes, type RowGroup } from "@/lib/model";
import { useNav } from "@/lib/nav";
import type { Collection, PropDef, Rec, View } from "@/lib/types";
import { Icon, PinnedIcon, Pill, Stone } from "@/components/icons";
import { TopBar } from "@/components/TopBar";
import { Bones } from "@/components/Bones";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconSheet } from "@/components/IconSheet";
import { MoveSheet } from "@/components/MoveSheet";
import { ColumnSheet, type ColumnTarget } from "@/components/ColumnSheet";
import { CellLinks, linkParts } from "@/components/CellLinks";
import { EDITABLE, EditCell } from "@/components/EditCell";
import { isMissing, Missing } from "@/screens/Missing";
import { TemplateSheet } from "@/components/TemplateSheet";
import { ViewSheet } from "@/components/ViewSheet";
import { ViewTab } from "@/components/ViewTab";
import { CardMenu, RowMenu } from "@/components/RowMenu";
import { BulkSetSheet, eachRow } from "@/components/BulkSetSheet";
import { MoveRowSheet } from "@/components/MoveRowSheet";
import { CalcCell } from "@/components/CalcCell";
import { CalendarView } from "@/components/CalendarView";
import { GalleryView, Picture } from "@/components/GalleryView";
import { EmptyWords } from "@/components/EmptyWords";
import { tintOf } from "@/components/Cuts";
import { ColumnMenu } from "@/components/ColumnMenu";
import { hasOptions } from "@/components/OptionEditor";
import { PropertiesPopover } from "@/components/PropertiesPopover";
import { CellPeek } from "@/components/CellPeek";
import { ViewChips } from "@/components/ViewChips";
import { LinkChips, links } from "@/components/RelationPicker";
import { calcChoice, calcValue, formulaText, rollupText } from "@/lib/calc";
import { download, toCsv } from "@/lib/csv";
import { moveBefore, reorder } from "@/lib/order";
import { useWide } from "@/lib/wide";
import { setRowOrder } from "@/lib/rows";
import { Tip } from "@/components/ui/tooltip";
import { mentionsToPlain } from "@/lib/mentions";
import { pdfDraft } from "@/lib/drafts";

const PAGE = 100;
const READ = 300; // rows a view asks for at a time; Hord gives fewer if it likes, and the rest come together
const bonesOf = (kind?: string) => (kind === "gallery" || kind === "board" ? kind : "table");

// Find in this view (HORD-51): every word typed must appear in the row's title or one of its values, ignoring case and accents.
const foldText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
function matches(rec: Rec, words: string[]) {
  if (!words.length) return true;
  const hay = foldText([rec.title, ...Object.values(rec.properties ?? {}).flat().map((v) => String(v ?? ""))].join(" "));
  return words.every((w) => hay.includes(w));
}

function cellText(rec: Rec, p: PropDef): { text: string; over?: boolean } {
  const v = valueOf(rec, p);
  if (v === undefined || v === null || v === "") return { text: "" };
  if (p.type === "date") return duePhrase(v);
  if (p.type === "last_edited_time" || p.type === "created_time") return { text: age(v) };
  if (p.type === "number" || p.type === "product") return { text: String(v) };
  if (p.type === "url") { try { return { text: new URL(v).hostname }; } catch { return { text: v }; } }
  if (p.type === "relation") return { text: links(v).map((l) => l.title).join(", ") };
  if (p.type === "rollup") return { text: rollupText(p, v) };
  if (p.type === "formula") return { text: formulaText(v) };
  if (Array.isArray(v)) return { text: v.join(", ") };
  if (p.type === "checkbox") return { text: v === true ? "Ticked" : "" };
  return { text: mentionsToPlain(String(v)) };
}

// A value as a CSV cell (HORD-56): plain and complete, so the file can come back in, not dressed for the screen.
function exportText(rec: Rec, p: PropDef): string {
  const v = valueOf(rec, p);
  if (v === undefined || v === null) return "";
  if (p.type === "created_time" || p.type === "last_edited_time") return String(v).slice(0, 16).replace("T", " ");
  if (p.type === "checkbox") return v === true ? "Yes" : "No";
  if (p.type === "relation") return links(v).map((l) => l.title).join(", ");
  if (p.type === "rollup") return rollupText(p, v);
  if (p.type === "formula") return formulaText(v);
  if (Array.isArray(v)) return v.join(", ");
  return String(v);
}

// "New" at the foot of a table or group (HORD-50): a press turns it into a title field; Enter keeps the row and leaves
// the field open for the next, Escape or leaving it empty puts the line back.
function NewRow({ group, onAdd }: { group: string; onAdd: (title: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) field.current?.focus(); }, [open]);
  const working = useRef(false); // a second Enter while the first row is kept makes nothing
  const add = async (stay: boolean) => {
    if (working.current) return;
    const t = field.current?.value.trim() ?? "";
    if (!t) { setOpen(false); return; }
    working.current = true; setBusy(true);
    const ok = await onAdd(t.slice(0, 500));
    working.current = false; setBusy(false);
    if (!ok) return;
    if (field.current) field.current.value = "";
    if (stay) requestAnimationFrame(() => field.current?.focus()); else setOpen(false);
  };
  return (
    <div className="tr new-row" role="row">
      <span className="td t" role="cell">
        {open
          ? <input ref={field} className="new-row-in" aria-label={`Title of a new row in ${group}`} placeholder="Title, then Enter" readOnly={busy} aria-busy={busy || undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(true); }
                else if (e.key === "Escape") { e.preventDefault(); e.currentTarget.value = ""; setOpen(false); requestAnimationFrame(() => btn.current?.focus()); }
              }}
              onBlur={() => { if (!busy) add(false); }} />
          : <button ref={btn} type="button" className="new-row-btn" aria-label={`New row in ${group}`} onClick={() => setOpen(true)}><Icon name="plus" /><span>New</span></button>}
      </span>
    </div>
  );
}

export function CollectionScreen({ slug, version, onNew }: { slug: string; version: number; onNew: (c: Collection) => void }) {
  const { fail, outline, refreshOutline, toast } = useApp();
  const { go } = useNav();
  const [moving, setMoving] = useState(false);
  const [picking, setPicking] = useState(false);
  const [colTarget, setColTarget] = useState<ColumnTarget | null>(null);
  const [colOpen, setColOpen] = useState(false);
  const wide = useWide();
  const [viewOpen, setViewOpen] = useState<"edit" | "new" | null>(null);
  const editColumn = (t: ColumnTarget) => { setColTarget(t); setColOpen(true); };
  const summary = collectionOf(outline, slug);
  const home = summary?.area ? areaOf(outline, summary.area) : null;
  const tint = tintOf(useAreaSlugs(), home?.slug);
  const [binAsk, setBinAsk] = useState(false);
  const binNext = useRef(false);
  async function tableToBin() {
    if (!col) return;
    const name = col.name, slug = col.slug, back = home ? `/a/${home.slug}` : "/";
    try {
      const out: any = await api("delete", { collection: slug });
      setBinAsk(false);
      await refreshOutline().catch(() => {});
      go(back);
      toast(`Moved ${name} to the bin.`, { undo: async () => { const r: any = await api("restore", { bin: out.binned }); await refreshOutline().catch(() => {}); go(`/c/${r.collection}`); } });
    } catch (e) { fail(e); }
  }

  async function togglePin() {
    try {
      const on = !summary?.pinned;
      await api("pin", { id: slug, pinned: on });
      await refreshOutline();
      toast(on ? "Pinned. It's on the home screen now." : "Unpinned.", { undo: () => api("pin", { id: slug, pinned: !on }) });
    } catch (e) { fail(e, togglePin); }
  }
  const [col, setCol] = useState<Collection | null>(null);
  // HORD-104: Claude's summaries, on or off for this table. Off keeps the ones already written.
  async function toggleSummaries() {
    const on = !col?.summaries;
    const put = async (to: boolean) => {
      const out = await api<{ summaries: boolean; long_rows: number; ready: boolean }>("summaries", { collection: slug, on: to });
      setCol((c) => (c && c.slug === slug ? { ...c, summaries: out.summaries } : c));
      return out;
    };
    try {
      const { long_rows: n, ready } = await put(on);
      toast(!on ? "Summaries are off here. The ones already written are kept."
        : !ready ? "Summaries are on, but Hord has no Claude API key yet, so none will be written."
        : n ? `Hord is summarising the ${n === 1 ? "one row" : `${n} rows`} here with a page or more of text.`
        : "Summaries are on. Hord writes one when a row has a page or more of text.", { undo: () => put(!on) });
    } catch (e) { fail(e, toggleSummaries); }
  }
  const [missing, setMissing] = useState(false);
  const [templating, setTemplating] = useState(false);
  const pdfIn = useRef<HTMLInputElement>(null); // HORD-86: a row from a PDF's text
  const [view, setView] = useState<View | null>(null);
  const [rows, setRows] = useState<Rec[] | null>(null);
  const saving = useRef(new Map<string, number>()), saves = useRef(0); // cells whose save hasn't come back, by row and column
  const [closedTotal, setClosedTotal] = useState(0);
  const [closed, setClosed] = useState<Rec[] | null>(null);
  const [closedNext, setClosedNext] = useState<number | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [find, setFind] = useState<string | null>(null); // null: the find box is shut
  const [dragId, setDragId] = useState<string | null>(null); // a board card being dragged (HORD-137)
  const [dropOn, setDropOn] = useState<string | null>(null); // the board column under it
  const canDrag = useMemo(() => matchMedia("(hover: hover) and (pointer: fine)").matches, []);
  // HORD-91: the filter and sort chips show or hide from a toggle beside the view tools, remembered per table on this device.
  // HORD-123 (Keith, 21 Dec): hidden until he opens them; the funnel keeps its count either way.
  const [chipsOn, setChipsOn] = useState(() => local.get(`chips.${slug}`) === "1");
  useEffect(() => { setChipsOn(local.get(`chips.${slug}`) === "1"); }, [slug]);
  const toggleChips = () => { const on = !chipsOn; setChipsOn(on); local.set(`chips.${slug}`, on ? "1" : "0"); };
  const [rowMenu, setRowMenu] = useState<string | null>(null); // the row whose menu is open (HORD-54)
  // Ticked rows (HORD-58): while any are ticked, the bulk bar takes the view toolbar's place.
  const [picked, setPicked] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const [bulk, setBulk] = useState<"set" | "move" | null>(null);
  const findBtn = useRef<HTMLButtonElement>(null);
  const words = foldText(find ?? "").split(/\s+/).filter(Boolean);
  const seen = (list: Rec[] | null) => (list && words.length ? list.filter((r) => matches(r, words)) : list);
  const live = useRef({ showClosed, at: "" });
  live.current.showClosed = showClosed;
  live.current.at = `${col?.slug}|${view?.id}`;

  const completeFilter = (c: Collection, op: string) => {
    const sp = statusProp(c);
    return sp ? [{ key: sp.key, op, value: "complete" }] : null;
  };

  async function loadClosed(c: Collection, from: Rec[] | null) {
    const updated = c.schema.find((p) => p.type === "last_edited_time");
    const r = await api("query", {
      collection: c.slug, filter: completeFilter(c, "group_is"),
      ...(updated ? { sort: [{ key: updated.key, dir: "desc" }] } : {}), limit: PAGE, offset: from?.length ?? 0, ...(view?.config?.cover === ":text" ? { text_picture: true } : {}),
    });
    setClosed([...(from ?? []), ...r.rows.map((x: Rec) => withTimes(c, x))]);
    setClosedNext(r.next_offset ?? null);
  }

  // Reads can overlap (a row changed, then the next one opened): only the last one asked for draws. A read that fell back
  // to the copy kept on the device never replaces rows already here, which may hold newer changes.
  const keeping = useRef<Promise<unknown>>(Promise.resolve()); // the last filter or order being saved
  const asked = useRef(0), drawn = useRef("");
  async function loadRows(c: Collection, v: View) {
    const cfg = v.config ?? {};
    const turn = ++asked.current, which = `${c.slug}|${v.id}`;
    const read = (offset: number) => api("query", { collection: c.slug, ...(cfg.filter ? { filter: cfg.filter } : {}), ...(cfg.sort ? { sort: cfg.sort } : {}), limit: READ, offset, ...(cfg.cover === ":text" && v.kind !== "table" && v.kind !== "calendar" ? { text_picture: true } : {}) });
    const hidesClosed = (cfg.filter ?? []).some((f) => "op" in f && f.op === "group_is_not" && f.value === "complete");
    // What a view needs is asked for side by side, not one answer after another: the first rows with the closed count,
    // then every page left at once (Keith, 1 Jan 2027: filters were slow to show on his phone).
    const [first, shut] = await Promise.all([read(0),
      hidesClosed ? api("query", { collection: c.slug, filter: completeFilter(c, "group_is"), limit: 1 }) : null]);
    const pages = [first], step: number | undefined = first.next_offset;
    if (step && turn === asked.current) {
      const at: number[] = [];
      for (let o = step; o < first.total && at.length < 100; o += step) at.push(o);
      pages.push(...await Promise.all(at.map(read)));
    }
    const old = pages.some((r) => r.offline), total = shut?.total ?? 0;
    const out: Rec[] = pages.flatMap((r) => r.rows.map((x: Rec) => withTimes(c, x)));
    if (hidesClosed && live.current.showClosed && turn === asked.current) await loadClosed(c, null);
    if (turn !== asked.current || (old && drawn.current === which)) return out;
    drawn.current = which;
    setRows(out); setClosedTotal(total);
    return out;
  }

  // A new collection: fetch it, pick the saved view, load its rows.
  useEffect(() => {
    let gone = false;
    (async () => {
      const c: Collection = await api("collection", { collection: slug });
      if (gone) return;
      const saved = local.get(`view.${c.slug}`);
      const v = c.views.find((x) => x.id === saved) ?? c.views[0] ?? { id: "all", name: "All", kind: "table", config: {} };
      drawn.current = ""; setCol(c); setView(v); setRows(null); setClosed(null); setShowClosed(false);
      local.set("collection", c.slug);
      document.title = `${c.name} · Hord`;
      await loadRows(c, v);
    })().catch((e) => { if (isMissing(e) && !gone) setMissing(true); else fail(e); });
    return () => { gone = true; };
  }, [slug]);

  // A kept change in the sheet: reload the rows in place.
  useEffect(() => { if (version && col && view) loadRows(col, view).catch(fail); }, [version]);

  useEffect(() => { setPicked([]); anchor.current = null; }, [slug, view?.id]);
  const pickView = (v: View) => {
    if (!col || v === view) return;
    local.set(`view.${col.slug}`, v.id);
    setView(v);
    loadRows(col, v).catch(fail);
  };

  // A view picked in the tree arrives as ?view=<id>. It is picked once per address: a later change to the table (a
  // view grouped from its tab, say) must not snap back to the view the address named.
  const { path } = useNav();
  const pickedFor = useRef("");
  useEffect(() => {
    const want = new URLSearchParams(path.split("?")[1] ?? "").get("view");
    const v = col?.views.find((x) => x.id === want);
    if (!v || pickedFor.current === `${col!.slug}|${path}`) return;
    pickedFor.current = `${col!.slug}|${path}`;
    pickView(v);
  }, [path, col]);

  const open = (e: MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    go(`/r/${id}`, { keep: true });
  };
  // The row open beside or over the table is marked in it (HORD-46).
  const openId = path.match(/^\/r\/([0-9a-f-]{36})/i)?.[1] ?? null;

  // A row kept from its panel shows here at once; a new one makes the rows load again, to take its place.
  useEffect(() => {
    const on = (e: Event) => {
      const { rec, made } = (e as CustomEvent<{ rec: Rec; made: boolean }>).detail;
      if (!col || !view || rec.collection !== col.slug) return;
      if (made) { loadRows(col, view).catch(fail); return; }
      const r = withTimes(col, rec);
      const swap = (list: Rec[] | null) => list && list.map((x) => (x.id === r.id ? { ...x, ...r } : x));
      setRows(swap); setClosed(swap);
    };
    addEventListener("hord:row", on);
    // Options shaped from the panel (HORD-49): the column and its rows load again.
    const opts = (e: Event) => { if (col && (e as CustomEvent<{ slug: string }>).detail.slug === col.slug) columnsChanged().catch(fail); };
    addEventListener("hord:options", opts);
    return () => { removeEventListener("hord:row", on); removeEventListener("hord:options", opts); };
  }, [col, view]);

  // Keith folds a group away from its heading (9 Dec); each view remembers which groups are folded.
  const foldKey = `groups.${col?.slug}.${view?.id}`;
  const [folded, setFolded] = useState<string[]>([]);
  useEffect(() => { try { setFolded(JSON.parse(local.get(foldKey) ?? "[]")); } catch { setFolded([]); } }, [foldKey]);
  const fold = (name: string) => setFolded((f) => {
    const next = f.includes(name) ? f.filter((x) => x !== name) : [...f, name];
    local.set(foldKey, JSON.stringify(next));
    return next;
  });
  // The rows in the order shown, folded groups left out, so the row panel can step up and down them.
  useEffect(() => {
    if (!col || !view || !rows) return;
    const all = [...groups(col, view, seen(rows)!), ...(showClosed && closed ? closedGroups(col, seen(closed)!) : [])];
    setRowOrder(col.slug, all.filter((g) => !folded.includes(g.name)).flatMap((g) => g.rows.map((r) => r.id)));
  });

  // One Tab stop for the whole table; arrows move between cells (HORD-34).
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => { roveGrid(gridRef.current); });
  // A table wider than its screen fades at the right edge until the last column is in view (jury, 10 Dec).
  const wrapRef = useRef<HTMLDivElement>(null);
  // On a phone the view tabs keep one line that swipes (critic round 2, Keith 19 Dec): the far edge fades while tabs wait past
  // it, and the current tab is scrolled into sight.
  const viewListRef = useRef<HTMLSpanElement>(null);
  const viewEdge = () => { const u = viewListRef.current; if (u) u.toggleAttribute("data-more", u.scrollLeft + u.clientWidth < u.scrollWidth - 2); };
  useEffect(() => {
    const u = viewListRef.current;
    if (!u) return;
    const cur = u.querySelector<HTMLElement>("[aria-current=true]");
    if (cur && u.scrollWidth > u.clientWidth) u.scrollLeft = Math.max(0, cur.offsetLeft - u.offsetLeft - (u.clientWidth - cur.offsetWidth) / 2);
    viewEdge();
    const ro = new ResizeObserver(viewEdge);
    ro.observe(u);
    return () => ro.disconnect();
  });
  const edge = () => {
    const w = wrapRef.current;
    if (!w) return;
    w.toggleAttribute("data-more", w.scrollLeft + w.clientWidth < w.scrollWidth - 2);
  };
  useEffect(() => {
    edge();
    const w = wrapRef.current;
    if (!w) return;
    const ro = new ResizeObserver(edge);
    ro.observe(w);
    if (gridRef.current) ro.observe(gridRef.current);
    return () => ro.disconnect();
  });
  // A column being dragged wider or narrower (HORD-40): shown live, kept when the pointer lets go.
  const [sizing, setSizing] = useState<{ key: string; w: number } | null>(null);

  if (missing) return <Missing what={`There's no table called "${slug}".`} />;
  if (!col || !view) {
    // The outline already knows the table's name and its views, so the bones take the right shape under the real title.
    const want = new URLSearchParams(path.split("?")[1] ?? "").get("view") ?? local.get(`view.${slug}`);
    const kind = (summary?.views?.find((v) => v.id === want) ?? summary?.views?.[0])?.kind;
    return <><TopBar trail={home ? [{ href: `/a/${home.slug}`, label: home.name, icon: home.icon }] : []} title={summary?.name}>
      {summary && <h1 className="title-h"><span className="icon-btn stone-btn"><Stone name={summary.icon} /></span><span id="col-name">{summary.name}</span></h1>}</TopBar>
      <main id="main"><Bones kind={bonesOf(kind)} /></main></>;
  }

  const cols = columns(col, view);
  const titleProp = propByKey(col, "title");
  const hiddenCols = col.schema.filter((p) => p.type !== "title" && !cols.includes(p));

  // After a column change: fetch the table again, keep the same view, reload its rows.
  async function columnsChanged(viewId?: string) {
    if (!col || !view) return;
    await keeping.current;
    const c: Collection = await api("collection", { collection: col.slug });
    const v = c.views.find((x) => x.id === (viewId ?? view.id)) ?? c.views[0] ?? view;
    if (v.id !== view.id) local.set(`view.${c.slug}`, v.id);
    setCol(c); setView(v);
    await loadRows(c, v);
  }
  // A filter or an order changed from its chip: the rows are read for it at once, while Hord keeps it. Saves go one after
  // another, so the last change is the one kept. If a save fails, the table goes back to what Hord has.
  async function reshape(next: Pick<View["config"], "filter" | "sort">) {
    if (!col || !view) return;
    const v: View = { ...view, config: { ...view.config, ...next } }, c: Collection = { ...col, views: col.views.map((x) => (x.id === v.id ? v : x)) };
    const at = `${c.slug}|${v.id}`;
    setCol(c); setView(v);
    const rows = loadRows(c, v);
    rows.catch(() => {}); // said below, once, after the save
    const save = keeping.current.then(() => api("view", { op: "update", collection: c.slug, view: v.id, ...next }));
    const mine = keeping.current = save.catch(() => {});
    try { await save; }
    catch (e) { if (live.current.at === at && mine === keeping.current) await columnsChanged(v.id).catch(() => {}); throw e; }
    if (mine === keeping.current) void api("collection", { collection: c.slug }).catch(() => {}); // the copy kept for offline
    await rows;
  }
  const order = cols.map((p) => p.key);
  async function dropColumn(from: string, before: string) {
    if (!col || !view) return;
    const next = moveBefore(order, from, before);
    try {
      await api("column", { collection: col.slug, view: view.id, op: "order", columns: reorder(view.config?.columns ?? col.schema.map((p) => p.key), order, next) });
      await columnsChanged();
    } catch (e) { fail(e); }
  }
  // Column widths (HORD-40): a handle on each header's right edge, on a computer. Each view keeps its own; a double
  // click, or Reset width in the column's menu, puts one back.
  const widths: Record<string, number> = { ...(view.config?.widths ?? {}), ...(sizing ? { [sizing.key]: sizing.w } : {}) };
  const canSize = wide && view.id !== "all";
  const track = (k: string, usual: string) => widths[k] ? `${widths[k]}px` : usual;
  const sized = canSize && Object.keys(widths).length > 0;
  async function keepWidth(key: string, w: number | null) {
    if (!col || !view) return;
    const was = view.config?.widths?.[key] ?? null;
    if (w === was) { setSizing(null); return; }
    try {
      const out: { widths: Record<string, number> } = await api("column", { collection: col.slug, view: view.id, op: "width", key, width: w });
      const v = { ...view, config: { ...view.config, widths: out.widths } };
      setView(v); setCol({ ...col, views: col.views.map((x) => x.id === v.id ? v : x) });
    } catch (e) { fail(e, () => keepWidth(key, w)); }
    setSizing(null);
  }
  const clampW = (w: number) => Math.min(640, Math.max(80, Math.round(w)));
  const handle = (p: PropDef) => !canSize ? undefined : (
    <span className={`col-resize${sizing?.key === p.key ? " on" : ""}`} aria-hidden="true" title="Drag to resize; double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault(); e.stopPropagation();
        const el = e.currentTarget, head = el.parentElement!, x0 = e.clientX, w0 = head.getBoundingClientRect().width;
        let w = clampW(w0);
        el.setPointerCapture(e.pointerId);
        setSizing({ key: p.key, w });
        const move = (m: PointerEvent) => { w = clampW(w0 + m.clientX - x0); setSizing({ key: p.key, w }); };
        const up = () => {
          el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
          if (Math.abs(w - w0) < 2) setSizing(null); else keepWidth(p.key, w);
        };
        el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => { e.stopPropagation(); if (view.config?.widths?.[p.key]) keepWidth(p.key, null); }} />
  );
  // HORD-90: the header's tickbox ticks every row shown, or clears them once all are ticked.
  const tickAll = () => {
    const list = shownIds();
    const all = list.length > 0 && list.every((id) => picked.includes(id));
    return (
      <label className="row-tick"><input type="checkbox" id="tick-all" tabIndex={-1} checked={all} aria-label={all ? "Clear the ticks" : "Tick every row shown"}
        ref={(el) => { if (el) el.indeterminate = !all && picked.length > 0; }}
        onChange={() => { setPicked(all ? [] : list); anchor.current = null; }} /></label>
    );
  };
  const colHead = (p: PropDef, extra = "") => wide ? (
    <ColumnMenu key={p.key} col={col} view={view} prop={p} order={order} extra={extra} onChanged={columnsChanged} openSheet={editColumn} onDropOn={dropColumn}
      handle={p.type === "title" ? <>{handle(p)}{tickAll()}</> : handle(p)} />
  ) : (
    <span key={p.key} className={`td colh${extra}`} role="columnheader">
      <button type="button" aria-label={`${p.name}, column options`} onClick={() => editColumn({ kind: "edit", prop: p })}><span className="lbl">{p.name}</span></button>
    </span>
  );
  const gp = groupProp(col, view);
  const gs: RowGroup[] = rows ? [...groups(col, view, seen(rows)!), ...(showClosed && closed ? closedGroups(col, seen(closed)!) : [])]
    .filter((g) => !words.length || g.rows.length) : [];
  const heads = !!gp || gs.length > 1; // an ungrouped view (HORD-92) reads as one list, with no heading
  const found = words.length ? gs.reduce((n, g) => n + g.rows.length, 0) : null;
  // Tick a row; Shift ticks every row between it and the last one ticked, in the order shown (HORD-58).
  const shownIds = () => gs.filter((g) => !folded.includes(g.name)).flatMap((g) => g.rows.map((r) => r.id));
  function tickRow(id: string, range: boolean, on?: boolean) {
    const from = anchor.current; // read now: the updater below runs later, after the anchor has moved
    const list = shownIds();
    setPicked((p) => {
      if (range && from && list.includes(from)) {
        const [a, b] = [list.indexOf(from), list.indexOf(id)].sort((x, y) => x - y);
        return [...new Set([...p, ...list.slice(a, b + 1)])];
      }
      const next = on ?? !p.includes(id);
      return next ? [...p.filter((x) => x !== id), id] : p.filter((x) => x !== id);
    });
    anchor.current = id;
  }
  // X on a row's title ticks it, as the tickbox would (Shift for a range); Escape lets every row go.
  function tableKeys(e: React.KeyboardEvent<HTMLElement>) {
    const t = e.target as HTMLElement;
    if (t.matches(".tr.row a.tl") && (e.key === "x" || e.key === "X") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const id = t.getAttribute("href")?.slice(3);
      if (id) tickRow(id, e.shiftKey);
      return;
    }
    if (e.key === "Escape" && picked.length && !t.closest("input, textarea, [role=dialog], [role=menu]")) { e.preventDefault(); setPicked([]); return; }
    gridKeys(e);
  }
  const pickedRows = (rows ?? []).filter((r) => picked.includes(r.id)).concat((closed ?? []).filter((r) => picked.includes(r.id)));
  async function pinPicked() {
    const list = pickedRows;
    const run = async (on: boolean) => { await eachRow(list, (r) => api("pin", { id: r.id, pinned: on })); refreshOutline().catch(() => {}); };
    try {
      await run(true);
      toast(`Pinned ${list.length === 1 ? list[0].title : `${list.length} rows`} to home.`, { undo: () => run(false) });
    } catch (e) { fail(e, () => run(true)); }
  }
  const bulkDone = async () => { if (col && view) await loadRows(col, view); };

  // Download the view (HORD-56): its rows in the order shown, its columns as shown, title first.
  function exportView() {
    if (!col || !view || !rows) return;
    const tp = col.schema.find((p) => p.type === "title");
    const ps = [...(tp ? [tp] : []), ...cols];
    const list = groups(col, view, rows).flatMap((g) => g.rows);
    const day = new Date().toISOString().slice(0, 10);
    download(`${col.name} – ${view.name} ${day}.csv`.replace(/[\\/:*?"<>|]/g, "-"), toCsv(ps.map((p) => p.name), list.map((r) => ps.map((p) => exportText(r, p)))));
    toast(`Downloaded ${view.name}: ${list.length.toLocaleString("en-GB")} ${list.length === 1 ? "row" : "rows"}.`);
  }

  // A table's heading sits in its grid as a row; a gallery's folds too, outside any grid.
  const groupHead = (g: RowGroup, canFold = false, inGrid = canFold) => (
    <div className="gh" role={inGrid ? "row" : undefined}><span className="gh-c" role={inGrid ? "cell" : undefined}>{canFold && <button type="button" className="gh-fold" aria-expanded={!folded.includes(g.name)}
      aria-label={folded.includes(g.name) ? `Show ${g.name}` : `Fold ${g.name} away`} onClick={() => fold(g.name)}>
      <Icon name={folded.includes(g.name) ? "caret-right" : "caret-down"} solid /></button>}
<h2>{headPill(g) ? <Pill tone={pillTone(col, headPill(g)!, g.name)}>{g.name}</Pill> : g.name}</h2><span className="n">{g.rows.length}</span></span></div>
  );
  // A group of options wears the same pill as its cells, so the heading and the column read as one (Keith, 9 Dec).
  const headPill = (g: RowGroup): PropDef | null => g.mark !== undefined ? statusProp(col) ?? null
    : gp?.type === "select" && gp.options?.some((o) => o.name === g.name) ? gp : null;

  // What a cell shows; editable cells wrap it in a button that opens their editor.
  const shown = (rec: Rec, p: PropDef): { node: ReactNode; cls: string; title?: string } => {
    const v = valueOf(rec, p);
    if (p.type === "date") {
      const c = v ? duePhrase(v) : { text: "", over: false };
      return { node: c.text.replace(/^due /, ""), cls: c.over ? "over" : "", title: v ? longDate(v) : undefined };
    }
    if (p.type === "status" || p.type === "select") return { node: v ? <Pill tone={pillTone(col, p, v)}>{v}</Pill> : "", cls: p.type === "status" ? "st" : "sel", title: v || undefined };
    if (p.type === "multi_select") {
      const tags = (Array.isArray(v) ? v : []) as string[];
      return { node: tags.length ? <span className="tags">{tags.map((t) => <Pill key={t} tone={pillTone(col, p, t)}>{t}</Pill>)}</span> : "", cls: "sel", title: tags.join(", ") || undefined };
    }
    if (p.type === "checkbox") return { node: v === true ? <Icon name="check-square" solid className="on" /> : "", cls: "tick", title: v === true ? "Ticked" : undefined };
    if (p.type === "relation") { const l = links(v); return { node: l.length ? <LinkChips list={l} /> : "", cls: "sel", title: l.map((x) => x.title).join(", ") || undefined }; }
    if (p.type === "rollup") { const t = rollupText(p, v); return { node: t, cls: "", title: t || undefined }; }
    // A picture's link shows the picture, small, in its cell (HORD-22).
    if (p.type === "image") return { node: typeof v === "string" && /^https?:\/\//i.test(v) ? <Picture src={v} className="cell-img" /> : "", cls: "img", title: v || undefined };
    const c = cellText(rec, p);
    return { node: c.text, cls: c.over ? "over" : "", title: p.type === "last_edited_time" && v ? stamp(v) : c.text || undefined };
  };

  // Keep one cell's change: the row shows it at once, and goes back if Hord refuses it. A reply holds the whole row as it
  // was when that save landed, so a cell of the row still being saved keeps what it shows until its own reply.
  async function saveCell(rec: Rec, p: PropDef, value: unknown): Promise<boolean> {
    const swap = (f: (r: Rec) => Rec) => { const go = (list: Rec[] | null) => list && list.map((x) => (x.id === rec.id ? f(x) : x)); setRows(go); setClosed(go); };
    const put = (v: unknown) => swap((x) => ({ ...x, properties: { ...x.properties, [p.name]: v } }));
    const cell = (name: string) => `${rec.id} ${name}`, turn = ++saves.current, before = rec;
    const latest = () => saving.current.get(cell(p.name)) === turn;
    saving.current.set(cell(p.name), turn);
    put(value ?? undefined);
    try {
      const out = withTimes(col!, await api<Rec>("update", { id: rec.id, properties: { [p.key]: value } }));
      if (latest()) saving.current.delete(cell(p.name));
      const busy = col!.schema.map((q) => q.name).filter((name) => saving.current.has(cell(name)));
      swap((x) => ({ ...out, ...(x.picture ? { picture: x.picture } : {}), properties: { ...out.properties, ...Object.fromEntries(busy.map((name) => [name, x.properties[name]])) } }));
      // A relation that shows both ways within this table changes other rows too (HORD-61).
      if (p.type === "relation" && p.back && p.to === col!.id) await loadRows(col!, view!);
      // A status that closes the row can be taken back (HORD-36).
      const was = valueOf(before, p);
      const shut = (v: unknown) => p.options?.find((o) => o.name === v)?.group === "complete";
      if (p.type === "status" && shut(value) && !shut(was))
        toast(`Marked ${value}.`, { undo: () => api("update", { id: rec.id, properties: { [p.key]: was ?? null } }) });
      return true;
    } catch (e) {
      if (latest()) { saving.current.delete(cell(p.name)); put(before.properties[p.name]); }
      fail(e, () => saveCell(before, p, value));
      return false;
    }
  }

  // A calendar (HORD-59): a row dragged to another day takes that date, with undo; a row added on a day starts on it.
  async function moveDay(rec: Rec, p: PropDef, day: string) {
    const was = (valueOf(rec, p) as string | undefined) ?? null;
    if (!(await saveCell(rec, p, day))) return;
    toast(`Moved ${rec.title} to ${longDate(day)}.`, { undo: async () => {
      await api("update", { id: rec.id, properties: { [p.key]: was } });
      if (col && view) await loadRows(col, view);
    } });
  }
  async function addOnDay(p: PropDef, day: string, title: string): Promise<boolean> {
    if (!col || !view) return false;
    try {
      const [made] = await api<Rec[]>("create", { collection: col.slug, records: [{ title, properties: { [p.key]: day }, body: col.template ?? "" }] });
      const out = await loadRows(col, view);
      if (!out.some((r) => r.id === made.id)) toast(`Kept ${title}. This view's filter hides it.`);
      return true;
    } catch (e) { fail(e); return false; }
  }

  // "Create …" in a select's picker (HORD-35): the option joins the column, then the row takes it.
  async function createOption(rec: Rec, p: PropDef, name: string, picked?: string[]) {
    try {
      const out = await api<{ column: PropDef; option: string }>("column", { collection: col!.slug, op: "option", key: p.key, name });
      setCol((c) => c && { ...c, schema: c.schema.map((x) => (x.key === p.key ? out.column : x)) });
      await saveCell(rec, p, p.type === "multi_select" ? [...(picked ?? []).filter((x) => x !== out.option), out.option] : out.option);
      toast(`Added ${out.option} to ${p.name}.`);
    } catch (e) { fail(e); }
  }

  // An option renamed, recoloured or moved from a cell's picker (HORD-49): the column takes its new options and the
  // rows that held a renamed option show its new name (the server has changed them already).
  const optionsEdited = (p: PropDef) => (def: PropDef, r?: { from: string; to: string | null }) => {
    setCol((c) => c && { ...c, schema: c.schema.map((x) => (x.key === p.key ? def : x)) });
    if (!r) return;
    const swap = (list: Rec[] | null) => list && list.map((x) => {
      const v = x.properties[p.name];
      const next = v === r.from ? r.to : Array.isArray(v) && v.includes(r.from) ? v.flatMap((n: string) => (n === r.from ? (r.to ? [r.to] : []) : [n])) : undefined;
      if (next === undefined) return x;
      if (next === null) { const { [p.name]: _gone, ...rest } = x.properties; return { ...x, properties: rest }; }
      return { ...x, properties: { ...x.properties, [p.name]: next } };
    });
    setRows(swap); setClosed(swap);
  };

  // A row made from the grid (HORD-50) takes its group's value, where the group is one value, and the table's template.
  const groupValues = (g: RowGroup): Record<string, unknown> => {
    const sp = statusProp(col);
    if (sp && g.mark !== undefined) return { [sp.key]: g.name }; // a status group, open or closed
    if (!gp || g.name === "All") return {};
    if ((gp.type === "status" || gp.type === "select") && gp.options?.some((o) => o.name === g.name)) return { [gp.key]: g.name };
    if (gp.type === "text") return { [gp.key]: g.name };
    if (gp.type === "number" && Number.isFinite(Number(g.name))) return { [gp.key]: Number(g.name) };
    return {}; // "No …", a day bucket or a worked-out value: the row starts without it
  };
  async function addRow(g: RowGroup, title: string): Promise<boolean> {
    if (!col || !view) return false;
    // HORD-148: a new row starts as the status the table says; one typed under "No status" stays without.
    const sp = statusProp(col), first = startOption(sp);
    const starts = sp && first ? { [sp.key]: gp === sp && !sp.options!.some((o) => o.name === g.name) ? null : first.name } : {};
    try {
      const [made] = await api<Rec[]>("create", { collection: col.slug, records: [{ title, properties: { ...starts, ...groupValues(g) }, body: col.template ?? "" }] });
      const out = await loadRows(col, view);
      const shut = statusProp(col)?.options?.find((o) => o.name === g.name)?.group === "complete";
      if (!shut && !out.some((r) => r.id === made.id)) toast(`Kept ${title}. This view's filter hides it.`);
      return true;
    } catch (e) { fail(e); return false; }
  }

  const keepCalc = (calc: Record<string, string>) => {
    const v = { ...view, config: { ...view.config, calc } };
    setView(v); setCol({ ...col, views: col.views.map((x) => (x.id === v.id ? v : x)) });
  };
  const wrapped: string[] = view.config?.wrap ?? [];
  const cell = (rec: Rec, p: PropDef) => {
    const s0 = shown(rec, p);
    const s = wrapped.includes(p.key) ? { ...s0, cls: `${s0.cls} wrap` } : s0; // HORD-55
    if (EDITABLE.includes(p.type)) {
      const v = valueOf(rec, p);
      // Links open from their own words; the rest of the cell edits it. A picture's address opens from an icon (HORD-73).
      const parts = typeof v !== "string" ? null : p.type === "text" ? linkParts(v) : p.type === "url" && /^https?:\/\//i.test(v) ? [{ text: cellText(rec, p).text, href: v }] : null;
      const after = p.type === "image" && typeof v === "string" && /^https?:\/\//i.test(v)
        ? <a className="cell-open" href={v} target="_blank" rel="noopener noreferrer" aria-label={`Open ${p.name} for ${rec.title} in a new tab`}><Icon name="arrow-square-out" /></a>
        : undefined;
      return <EditCell key={p.key} p={p} col={col} value={v} after={after} linked={!!parts} label={`${p.name} for ${rec.title}`} className={s.cls} self={rec.id}
        onSave={async (v) => { await saveCell(rec, p, v); }} onCreate={(name, picked) => createOption(rec, p, name, picked)}
        onColumn={hasOptions(p) ? optionsEdited(p) : undefined}><span className="cv" title={s.title}>{parts ? <CellLinks parts={parts} /> : s.node}</span></EditCell>;
    }
    return <span key={p.key} role="cell" className={`td ${s.cls}`} title={s.title}>{s.node}</span>;
  };

  // Each group's own subtotals (HORD-71): the footer's calculations, worked out from that group's rows. They are read
  // only; the footer is where a calculation is chosen.
  const calcs = view.id !== "all" ? view.config?.calc ?? {} : {};
  const groupCalc = (g: RowGroup) => {
    if (!Object.keys(calcs).length) return null;
    const one = (p: PropDef, extra = "") => {
      const c = calcChoice(calcs[p.key]);
      const v = c ? calcValue(c.id, p, g.rows) : "";
      return <span key={p.key} className={`td calc set${extra}`} role="cell">{c && <span className="calc-btn" aria-label={`${p.name} in ${g.name}: ${c.label}, ${v || "nothing to work out"}`}>
        <span className="calc-k">{c.short}</span><span className="calc-v">{v || "–"}</span></span>}</span>;
    };
    return (
      <div className="tr calc-row grp-calc" role="row" aria-label={`Calculations for ${g.name}`}>
        {titleProp ? one(titleProp, " t") : <span className="td t" role="cell" />}
        {cols.map((p) => one(p))}
        <span className="td" role="cell" />
      </div>
    );
  };

  const table = (
    <div className="grid-wrap" ref={wrapRef} onScroll={edge}>
      <CellPeek root={wrapRef} />
      <div className="grid" role="table" aria-label={col.name} data-picking={picked.length ? "" : undefined} data-freeze={view.config?.freeze_title ? "" : undefined} data-title-line={view.config?.title_line ? "" : undefined} style={{ ["--nc" as string]: cols.length,
        ...(sized ? { ["--cols" as string]: [track(titleProp?.key ?? "title", "var(--tcol)"), ...cols.map((p) => track(p.key, "var(--ccol)")), "var(--tap)"].join(" ") } : {}) }} ref={gridRef} onKeyDown={tableKeys}>
        <div className="tr th" role="row">
          {titleProp ? colHead(titleProp, " t") : <span className="td t" role="columnheader">Title</span>}
          {cols.map((p) => colHead(p))}
          <span className="td plus" role="cell"><button type="button" id="col-plus" aria-label="Add a column" onClick={() => editColumn({ kind: "add" })}><Icon name="plus" /></button></span>
        </div>
        {gs.map((g) => (
          <section key={g.name} className="grp" role="rowgroup" aria-label={g.name}>
            {heads && groupHead(g, true)}
            {heads && folded.includes(g.name) ? null : g.rows.length ? g.rows.map((rec) => (
              <div key={rec.id} className={`tr row${rec.id === openId ? " open" : ""}${rowMenu === rec.id ? " menu-open" : ""}${picked.includes(rec.id) ? " picked" : ""}`} role="row"
                aria-selected={picked.length ? picked.includes(rec.id) : undefined}
                onContextMenu={(e) => { if ((e.target as Element).closest("input, textarea, [contenteditable]")) return; e.preventDefault(); setRowMenu(rec.id); }}>
                <span className="td t" role="rowheader"><label className="row-tick"><input type="checkbox" tabIndex={-1} checked={picked.includes(rec.id)}
                  aria-label={`Select ${rec.title}`} onChange={() => {}} onClick={(e) => tickRow(rec.id, e.shiftKey)} /></label><a className="tl" href={`/r/${rec.id}`} aria-current={rec.id === openId ? "true" : undefined} onClick={(e) => open(e, rec.id)}><span className="clamp">{rec.title}</span></a></span>
                {cols.map((p) => cell(rec, p))}
                <span className="td more" role="cell"><RowMenu rec={rec} col={col} open={rowMenu === rec.id} onOpenChange={(o) => setRowMenu(o ? rec.id : null)}
                  onSelect={view.kind === "board" ? undefined : () => tickRow(rec.id, false, true)} /></span>
              </div>
            )) : <p className="empty" role="row"><span role="cell">Nothing here.</span></p>}
            {heads && !folded.includes(g.name) && g.rows.length > 0 && groupCalc(g)}
            {!(heads && folded.includes(g.name)) && !words.length && <NewRow group={g.name} onAdd={(t) => addRow(g, t)} />}
          </section>
        ))}
        {/* HORD-57: a footer of calculations, one per column, worked out from the rows this view shows. */}
        {view.id !== "all" && rows && rows.length > 0 && (
          <div className="tr calc-row" role="row" aria-label="Calculations">
            {titleProp ? <CalcCell col={col} view={view} prop={titleProp} rows={seen(rows)!} extra=" t" onSaved={keepCalc} /> : <span className="td t" role="cell" />}
            {cols.map((p) => <CalcCell key={p.key} col={col} view={view} prop={p} rows={seen(rows)!} onSaved={keepCalc} />)}
            <span className="td" role="cell" />
          </div>
        )}
      </div>
    </div>
  );

  // A card's values (HORD-149; Keith, 1 Jan 2027: pills, not one grey line): options as pills, dates and numbers beside
  // them under their column's name, text on lines of its own. Text cards (Quotes) keep one quiet line under their words.
  // A gallery that never chose shows three at most.
  const NAMED = ["number", "product", "formula", "rollup", "date", "last_edited_time", "created_time"];
  const cardValues = (rec: Rec, v: View, quiet = false) => {
    const chose = !!v.config?.card_show;
    let list = cardProps(col, v).map((p) => ({ p, c: cellText(rec, p) })).filter((x) => x.c.text);
    if (!chose && v.kind === "gallery") list = list.slice(0, 3);
    if (!list.length) return null;
    if (quiet) return <span className="m">{list.map(({ p, c }, i) => <span key={p.key}>{i ? " · " : ""}{p.type === "checkbox" ? p.name
      : <>{chose && NAMED.includes(p.type) && p.type !== "date" ? `${p.name} ` : ""}{c.over ? <span className="over">{c.text}</span> : c.text.length > 160 ? `${c.text.slice(0, 160).trimEnd()}…` : c.text}</>}</span>)}</span>;
    return <span className="vals">{list.map(({ p, c }) => {
      const val = valueOf(rec, p);
      if (p.type === "select" || p.type === "status") return <Pill key={p.key} tone={pillTone(col, p, val)}>{val}</Pill>;
      if (p.type === "multi_select") return (val as string[]).map((t) => <Pill key={`${p.key} ${t}`} tone={pillTone(col, p, t)}>{t}</Pill>);
      if (p.type === "text") return <span key={p.key} className="val-text">{c.text}</span>;
      if (p.type === "checkbox") return <span key={p.key} className="val"><Icon name="check-square" solid />{p.name}</span>;
      return <span key={p.key} className="val">{NAMED.includes(p.type) && <span className="val-k">{p.name}</span>}
        <span className={c.over ? "over" : undefined}>{p.type === "date" ? c.text.replace(/^due /, "") : c.text}</span></span>;
    })}</span>;
  };
  const cardFace = (rec: Rec, v: View) => {
    const src = cardPicture(col, v, rec);
    return <>{src && <Picture src={src} className="cpic" />}<span className="t">{rec.title}</span>{cardValues(rec, v)}</>;
  };
  // The view sheet's sample: a real row, as its card would look with what the sheet holds now. It is only to look at.
  const sample = (v: View) => {
    const list = rows ?? [], rec = list.find((r) => cardPicture(col, v, r)) ?? list[0];
    if (!rec) return null;
    return <div className="card-sample" id="card-sample" data-size={v.config.card_size} aria-hidden="true" inert>
      {v.kind === "board" ? <div className="card">{cardFace(rec, v)}</div>
        : <GalleryView id="sample-gallery" tint={tint} col={col} view={v} rows={[rec]} openId={null} onOpen={() => {}} values={(r, quiet) => cardValues(r, v, quiet)} />}</div>;
  };
  // HORD-137: a card dragged to another column takes that column's value, with undo; "No status" clears it. Without a
  // mouse, the card's menu has the same move. On a phone, the open row sets the value.
  const noneName = gp ? `No ${gp.name.toLowerCase()}` : "";
  const columnValue = (name: string) => (name === noneName ? null : name);
  async function moveCard(rec: Rec, to: string) {
    if (!gp || !col || !view) return;
    const was = (valueOf(rec, gp) as string | undefined) ?? null;
    const value = columnValue(to);
    if (was === value) return;
    if (!(await saveCell(rec, gp, value))) return;
    toast(`Moved ${rec.title || "the row"} to ${to}.`, { undo: async () => {
      await api("update", { id: rec.id, properties: { [gp.key]: was } });
      await loadRows(col, view);
    } });
  }
  const columnNames = gp ? [...(gp.options ?? []).map((o) => o.name), noneName] : [];
  const card = (rec: Rec, g: RowGroup) => {
    const moveTo = gp ? { label: `Move to ${gp.name.toLowerCase()}`, columns: columnNames, current: g.name, run: (c: string) => moveCard(rec, c) } : undefined;
    return (<CardMenu key={rec.id} rec={rec} col={col} moveTo={moveTo}>
      <a className={`card${rec.id === openId ? " open" : ""}${dragId === rec.id ? " dragging" : ""}`} href={`/r/${rec.id}`} aria-current={rec.id === openId ? "true" : undefined} onClick={(e) => open(e, rec.id)}
        draggable={!!gp && canDrag}
        onDragStart={(e) => { e.dataTransfer.setData("text/hord-row", rec.id); e.dataTransfer.effectAllowed = "move"; setDragId(rec.id); }}
        onDragEnd={() => { setDragId(null); setDropOn(null); }}>
        {cardFace(rec, view)}
      </a>
    </CardMenu>);
  };

  const board = (
    <div className="board" data-size={view.config?.card_size}>
      {gs.map((g) => <section key={g.name} className={`col${dropOn === g.name ? " drop" : ""}`} aria-label={g.name} data-column={g.name}
        onDragOver={(e) => { if (gp && e.dataTransfer.types.includes("text/hord-row")) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (dropOn !== g.name) setDropOn(g.name); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn((o) => (o === g.name ? null : o)); }}
        onDrop={(e) => {
          e.preventDefault(); setDropOn(null); setDragId(null);
          const id = e.dataTransfer.getData("text/hord-row");
          const rec = gs.flatMap((x) => x.rows).find((r) => r.id === id);
          if (rec) moveCard(rec, g.name);
        }}>{groupHead(g)}{g.rows.length ? g.rows.map((r) => card(r, g)) : <p className="empty">Nothing here.</p>}</section>)}
    </div>
  );

  return (
    <>
      <TopBar trail={home ? [{ href: `/a/${home.slug}`, label: home.name, icon: home.icon }] : []} title={col.name}
        add={{ label: `New row in ${col.name}`, icon: "rows-plus-bottom", run: () => onNew(col) }}
        more={[...(home ? [{ id: "add-page", label: `New page in ${home.name}`, icon: "file-plus", run: () => go(`/new-page?area=${home.slug}`) },
          { id: "add-table", label: `New table in ${home.name}`, icon: "table", run: () => go(`/a/${home.slug}?new=table`) }] : []),
          { id: "row-template", label: col.template ? "Row template (set)" : "Row template", icon: "file-text", run: () => setTemplating(true) }]} inline after={
        picked.length && view.kind === "table" ? (
          <div id="bulk-bar" className="views bulk-bar" role="toolbar" aria-label="Ticked rows">
            <span className="bulk-n" role="status">{picked.length} selected</span>
            <button type="button" id="bulk-set-btn" onClick={() => setBulk("set")}><Icon name="pencil-simple" />Set…</button>
            <button type="button" id="bulk-move-btn" onClick={() => setBulk("move")}><Icon name="arrow-bend-up-right" />Move…</button>
            <button type="button" id="bulk-pin-btn" onClick={pinPicked}><Icon name="push-pin" />Pin</button>
            <span className="view-tools"><button type="button" id="bulk-clear" onClick={() => setPicked([])}><Icon name="x" />Clear</button></span>
          </div>
        ) :
        <><nav id="views" className="views" aria-label="Views">
          <span className="view-list" ref={viewListRef} onScroll={viewEdge}>
          {col.views.map((v) => (
            <ViewTab key={v.id} col={col} view={v} current={v.id === view.id} onPick={() => pickView(v)} onChanged={columnsChanged} onSettings={() => setViewOpen("edit")} onExport={exportView} />
          ))}
          <Tip label="Add a view"><button type="button" className="view-tool" id="view-add" aria-label="Add a view" onClick={() => setViewOpen("new")}><Icon name="plus" /></button></Tip>
          </span>
          <span className="view-tools">
          {view.id !== "all" && (() => {
            const n = chipCount(view.config?.filter ?? []) + (view.config?.sort?.length ?? 0);
            const what = `${n ? `${n} ${n === 1 ? "filter or sort" : "filters and sorts"}` : "Filters and sorts"}`;
            return <Tip label={chipsOn ? "Hide filters and sorts" : "Show filters and sorts"}><button type="button" className={`view-tool chips-tool${n ? " set" : ""}`} id="chips-toggle"
              aria-label={`${what}, ${chipsOn ? "shown" : "hidden"}`} aria-pressed={chipsOn} onClick={toggleChips}>
              <Icon name="funnel-simple" />{n > 0 && <span className="tool-n">{n}</span>}</button></Tip>;
          })()}
          {find === null
            ? <Tip label="Find in this view"><button ref={findBtn} type="button" className="view-tool" id="find-btn" aria-label={`Find in ${view.name}`} onClick={() => setFind("")}><Icon name="magnifying-glass" /></button></Tip>
            : <span className="find-box"><Icon name="magnifying-glass" />
                <input id="find-in" type="search" autoFocus value={find} placeholder="Find in this view" aria-label={`Find in ${view.name}`}
                  onChange={(e) => setFind(e.currentTarget.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setFind(null); requestAnimationFrame(() => findBtn.current?.focus()); } }}
                  onBlur={(e) => { if (!e.currentTarget.value.trim()) setFind(null); }} /></span>}
          {view.kind === "table" && view.id !== "all" && <PropertiesPopover col={col} view={view} shown={cols} hidden={hiddenCols} onChanged={columnsChanged} />}
          {view.id !== "all" && <Tip label="View settings"><button type="button" className="view-tool" id="view-edit" aria-label={`${view.name}: name, layout, grouping`} onClick={() => setViewOpen("edit")}><Icon name="sliders-horizontal" /></button></Tip>}
          <span className="table-new">
            <input ref={pdfIn} id="pdf-file" type="file" accept="application/pdf,.pdf" hidden onChange={async (e) => {
              const f = e.currentTarget.files?.[0]; e.currentTarget.value = "";
              if (!f) return;
              toast(`Reading ${f.name}…`);
              try {
                const out = await pdfDraft(f, col);
                if (!out) { toast("This PDF is pictures of pages, with no text in it to read. Scans wait for OCR."); return; }
                go(`/r/new?in=${col.slug}&draft=pdf`);
              } catch (err) { toast(`Couldn't read that PDF: ${(err as Error).message}`); }
            }} />
            <button type="button" className="primary" id="table-new" onClick={() => onNew(col)}><Icon name="plus" />New</button>
            <DropdownMenu>
              <Tip label="More ways to add"><DropdownMenuTrigger asChild><button type="button" className="primary" id="table-new-more" aria-label="More ways to add"><Icon name="caret-down" /></button></DropdownMenuTrigger></Tip>
              <DropdownMenuContent id="table-new-menu" align="end">
                <DropdownMenuItem id="new-row-item" onSelect={() => onNew(col)}><Icon name="rows-plus-bottom" />New row</DropdownMenuItem>
                <DropdownMenuItem id="new-pdf-item" onSelect={() => pdfIn.current?.click()}><Icon name="file-pdf" />Row from a PDF</DropdownMenuItem>
                <DropdownMenuItem id="new-template-item" onSelect={() => setTemplating(true)}><Icon name="file-text" />{col.template ? "Row template (set)" : "Row template"}</DropdownMenuItem>
                {home && <><DropdownMenuSeparator />
                  <DropdownMenuItem id="new-page-item" onSelect={() => go(`/new-page?area=${home.slug}`)}><Icon name="file-plus" />New page in {home.name}</DropdownMenuItem>
                  <DropdownMenuItem id="new-table-item" onSelect={() => go(`/a/${home.slug}?new=table`)}><Icon name="table" />New table in {home.name}</DropdownMenuItem></>}
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
          </span>
        </nav>
        {view.id !== "all" && chipsOn && <ViewChips col={col} view={view} onChange={reshape} />}</>
      }>
        <h1 className="title-h"><IconSheet open={picking} onOpenChange={setPicking} target={{ collection: col.slug }} current={col.icon}
          onPicked={(icon) => setCol((c) => (c && icon ? { ...c, icon } : c))}
          trigger={<button type="button" id="col-icon" className="icon-btn stone-btn" aria-label="Change icon"><Stone name={col.icon} /></button>} /><span id="col-name">{col.name}</span></h1>
        <span className="spacer" />
        <Tip label={summary?.pinned ? "Unpin" : "Pin to home"}><button type="button" className="icon-btn" id="pin-btn" aria-label={summary?.pinned ? "Unpin" : "Pin to home"} aria-pressed={!!summary?.pinned} onClick={togglePin}>
          {summary?.pinned ? <PinnedIcon /> : <Icon name="push-pin" />}</button></Tip>
        {/* Critic loop round 1 (19 Dec): the bar keeps pin; move and bin wait in one menu, so a phone's title has room
            and an open row's bin is the only bin in sight. A table still asks before the bin, beside this button. */}
        <Popover open={binAsk} onOpenChange={setBinAsk}>
          <DropdownMenu>
            <Tip label="More"><PopoverAnchor asChild><DropdownMenuTrigger asChild>
              <button type="button" className="icon-btn" id="bar-more" aria-label="More for this table"><Icon name="dots-three" /></button>
            </DropdownMenuTrigger></PopoverAnchor></Tip>
            {/* The bin's question opens once the menu has closed, in place of the focus going back to the button: focus
                landing there after the question opened would count as a click away, and close it. */}
            <DropdownMenuContent align="end" id="bar-more-menu" onCloseAutoFocus={(e) => {
              if (binNext.current) { binNext.current = false; e.preventDefault(); setBinAsk(true); }
            }}>
              <DropdownMenuItem id="move-btn" onSelect={() => setMoving(true)}><Icon name="arrows-out-cardinal" />Move to an area</DropdownMenuItem>
              <DropdownMenuItem id="summaries-btn" onSelect={toggleSummaries}><Icon name="text-align-left" />{col.summaries ? "Turn summaries off" : "Summarise long rows"}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem id="table-bin" onSelect={() => { binNext.current = true; }}><Icon name="trash" />Move to bin…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <PopoverContent align="end" className="bin-ask" id="table-bin-ask" aria-label="Move this table to the bin?">
            <p>Move <b>{col.name}</b> to the bin, with its {summary?.records ?? rows?.length ?? 0} {(summary?.records ?? rows?.length ?? 0) === 1 ? "row" : "rows"} and views? You can restore it from the bin.</p>
            <div className="bin-ask-do">
              <button type="button" id="table-bin-no" onClick={() => setBinAsk(false)}>Keep it</button>
              <button type="button" className="primary" id="table-bin-yes" onClick={tableToBin}>Move to bin</button>
            </div>
          </PopoverContent>
        </Popover>
      </TopBar>
      {view.kind === "table" && <ColumnSheet open={colOpen} onOpenChange={setColOpen} col={col} view={view} target={colTarget} hidden={hiddenCols} order={cols.map((p) => p.key)} onChanged={columnsChanged} />}
      <ViewSheet open={!!viewOpen} onOpenChange={(o) => !o && setViewOpen(null)} col={col} view={viewOpen === "edit" ? view : null} sample={sample} onSaved={columnsChanged} />
      <MoveSheet open={moving} onOpenChange={setMoving} target={{ kind: "collection", slug: col.slug, area: summary?.area ?? null }} onMoved={() => {}} />
      <main id="main" aria-live="polite">
        {rows === null ? <Bones kind={bonesOf(view.kind)} /> : <>
          {!rows.length && !closedTotal && view.kind !== "calendar" && <EmptyWords id="table-empty" say="Nothing kept here yet" tint={tint} />}
          {found !== null && <p className="find-n" role="status">{found ? `${found} ${found === 1 ? "row matches" : "rows match"} “${find!.trim()}”` : `Nothing here matches “${find!.trim()}”.`}</p>}
          {view.kind === "calendar"
            ? <CalendarView col={col} view={view} rows={seen(rows)!} wide={wide} openId={openId} onOpen={open} onMove={moveDay} onAdd={addOnDay} />
            : view.kind === "gallery"
              ? <GalleryView tint={tint} col={col} view={view} rows={seen(rows)!} openId={openId}
                groups={heads ? gs : undefined} head={(g) => groupHead(g, true, false)} folded={folded} onOpen={open} values={(r, quiet) => cardValues(r, view, quiet)} />
              : view.kind === "board" ? board : table}
          {closedTotal > 0 && view.kind !== "calendar" && (
            <button type="button" className="quiet closed-link" onClick={async () => {
              const next = !showClosed;
              if (next && !closed) await loadClosed(col, null).catch(fail);
              setShowClosed(next);
            }}>{showClosed ? "Hide closed" : `Closed (${closedTotal})`}</button>
          )}
          {showClosed && closedNext !== null && <button type="button" className="quiet more" onClick={() => loadClosed(col, closed).catch(fail)}>Show more closed</button>}
        </>}
      </main>
      <BulkSetSheet open={bulk === "set"} onOpenChange={(o) => !o && setBulk(null)} col={col} rows={pickedRows} onDone={bulkDone} />
      {bulk === "move" && <MoveRowSheet rows={pickedRows} col={col} open onOpenChange={(o) => !o && setBulk(null)} onMoved={() => setPicked([])} />}
      <TemplateSheet open={templating} onOpenChange={setTemplating} col={col} onSaved={(t) => setCol((c) => c && { ...c, template: t })} />
    </>
  );
}

