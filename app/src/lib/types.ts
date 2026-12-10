export type Group = "todo" | "in_progress" | "complete";
export interface Option { name: string; group?: Group; mark?: string }
export interface PropDef { key: string; name: string; type: string; options?: Option[]; of?: string[]; prefix?: string }
export interface View { id: string; name: string; kind: "table" | "board"; position?: number; config: ViewConfig }
export interface ViewConfig {
  columns?: string[]; filter?: Clause[]; sort?: { key: string; dir?: string }[];
  group_by?: string; group_order?: string[]; rank?: string;
  // How a row opens on a computer: a dialog in the centre (the default, as Keith sets Notion) or a panel at the side.
  open_as?: "centre" | "side";
  // Column widths in pixels for this view, dragged from a header's edge (HORD-40); a column not listed keeps the usual width.
  widths?: Record<string, number>;
}
export interface Clause { key: string; op: string; value?: unknown }
export interface CollectionSummary { slug: string; name: string; description?: string; icon?: string; records: number; area?: string | null; pinned?: boolean; schema?: PropDef[]; views?: { id: string; name: string; kind: string }[] }
export interface Collection extends CollectionSummary { schema: PropDef[]; views: View[] }
export interface Rec {
  id: string; collection: string | null; title: string; properties: Record<string, any>; body?: string; link?: string;
  created_at?: string; updated_at?: string;
  // Pages only
  area?: string | null; parent?: { id: string; title: string } | null; children?: PageRef[]; linked_from?: LinkRef[]; pinned?: boolean; icon?: string | null;
}
export interface LinkRef { id: string; title: string; icon?: string | null; kind: "page" | "row"; where?: string | null }
export interface PageRef { id: string; title: string; icon?: string | null; children?: number; updated_at?: string }
export interface Area { slug: string; name: string; icon: string; collections: CollectionSummary[]; pages: PageRef[] }
export interface Pin { kind: "collection" | "page" | "record"; id: string; title: string; icon?: string | null; where?: string }
export interface Outline { areas: Area[]; loose: CollectionSummary[]; pinned: Pin[] }
export interface Hit { id: string; title: string; collection: string | null; area?: string | null; where?: string; icon?: string; snippet?: string }
