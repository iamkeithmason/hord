export type Group = "todo" | "in_progress" | "complete";
export interface Option { name: string; group?: Group; mark?: string; tint?: string }
// relation (HORD-61): to is the linked table's id, back the matching column there when it shows both ways.
// rollup: reads column prop of the rows linked through relation via, as a list ("show") or a calculation (calc).
export interface PropDef {
  key: string; name: string; type: string; options?: Option[]; of?: string[]; prefix?: string; description?: string; icon?: string;
  to?: string; back?: string; via?: string; prop?: string; calc?: string; infobox?: boolean; formula?: string;
  start?: string; // HORD-148: the status a new row starts as; unset, the first still to do
}
// A linked row as a relation cell shows it.
export interface Link { id: string; title: string }
export interface View { id: string; name: string; kind: "table" | "board" | "calendar" | "gallery"; position?: number; config: ViewConfig }
export interface ViewConfig {
  columns?: string[]; filter?: FilterItem[]; sort?: { key: string; dir?: string }[];
  group_by?: string | null; freeze_title?: boolean; title_line?: boolean; group_order?: string[]; rank?: string;
  // A calendar view's date column (HORD-59): rows sit on the day it holds.
  date_by?: string;
  // A gallery view's picture column (HORD-22): each card leads with the image its link points at.
  // HORD-149: a board's too; ":none" for no picture, ":text" for the first picture in the row's text.
  cover?: string;
  // HORD-149: the values a board's or gallery's cards show, in order; unset, the ones Hord picks. And how big cards are.
  card_show?: string[];
  card_size?: "small" | "large";
  // How a row opens on a computer: a panel beside the table (the default since HORD-46, 10 Dec) or a dialog in the centre.
  open_as?: "centre" | "side";
  // Column widths in pixels for this view, dragged from a header's edge (HORD-40); a column not listed keeps the usual width.
  widths?: Record<string, number>;
  // Columns whose text wraps in this view (HORD-55).
  wrap?: string[];
  // A footer calculation per column in this view (HORD-57, 64, 65), e.g. { ice: "sum" }.
  calc?: Record<string, string>;
}
export interface Clause { key: string; op: string; value?: unknown }
// A filter's entry: a test, or a group of tests of which one must hold (HORD-60).
export type FilterItem = Clause | { any: Clause[] };
export interface CollectionSummary { slug: string; name: string; description?: string; icon?: string; records: number; area?: string | null; pinned?: boolean; schema?: PropDef[]; views?: { id: string; name: string; kind: string }[] }
export interface Collection extends CollectionSummary { id?: string; schema: PropDef[]; views: View[]; template?: string; summaries?: boolean }
export interface Rec {
  id: string; collection: string | null; title: string; properties: Record<string, any>; body?: string; link?: string;
  created_at?: string; updated_at?: string;
  picture?: string; // HORD-149: the first picture in its text, on a view whose cards lead with it
  clipped?: boolean | string; // a new row filled in elsewhere (HORD-70 shop page, HORD-86 PDF; a string is its note): kept only when Keith says so
  // Pages only
  area?: string | null; parent?: { id: string; title: string } | null; children?: PageRef[]; linked_from?: LinkRef[]; pinned?: boolean; icon?: string | null;
  cover?: Cover | null; // HORD-131: a picture from Hopper; without one the page wears its area's foil
  summary?: RowSummary | null; // HORD-104: Claude's summary, on tables that have them on
  notes?: NoteThread[]; // HORD-144: open review notes, from the same read
}
// y: how far down the picture the cover sits, 0 to 100. url works for a day and comes only with a read or a change of cover.
export interface Cover { from: "hopper"; image: string; note: string; y: number; url?: string | null }
/** HORD-104: what a row's text says and what to do with it, written by Claude. stale: the text has changed since. */
export interface RowSummary { gist: string; next_step?: string | null; hidden?: boolean; written_at: string; stale?: boolean }
export interface LinkRef { id: string; title: string; icon?: string | null; kind: "page" | "row"; where?: string | null }
export interface PageRef { id: string; title: string; icon?: string | null; children?: number; updated_at?: string }
export interface Area { slug: string; name: string; icon: string; collections: CollectionSummary[]; pages: PageRef[] }
export interface Pin { kind: "collection" | "page" | "record"; id: string; title: string; icon?: string | null; where?: string }
export interface Outline { areas: Area[]; loose: CollectionSummary[]; pinned: Pin[] }
export interface Hit { id: string; title: string; collection: string | null; area?: string | null; where?: string; icon?: string; snippet?: string }

// Home (HORD-26 step 3): area counts and summaries, shelves, and everything by recent change.
export interface Item {
  kind: "page" | "row" | "table"; id: string; title: string; excerpt: string; where: string | null; icon: string | null; updated_at: string;
  image?: string | null; // Keith (21 Dec): its picture on home's cards
  rows?: number; new_today?: number; row_titles?: string[];
  area?: string | null; change?: string; // Recent only: the area's slug, for its gem, and what changed
}
export interface Shelf { key: string; title: string; kind: "kept" | "suggested"; items: Item[]; total: number; state?: string | null }
export interface HomeData { areas: { slug: string; summary: string; pages: number; tables: number }[]; shelves: Shelf[]; recent: Item[] }

/** HORD-144: a review note beside a passage of a page's or row's text, with the replies under it. */
export interface NoteReply { id: string; text: string; author: "claude" | "keith"; created_at: string }
export interface NoteThread extends NoteReply { quote: string; resolved_at?: string | null; detached?: boolean; replies: NoteReply[] }
