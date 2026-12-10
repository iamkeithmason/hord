// The open table and its row panel talk through two small channels (HORD-46): the table says which rows it shows and
// in what order, so the panel can step up and down them; the panel says when a row changed, so the table shows it at once.
import type { Rec } from "@/lib/types";

let order: { slug: string; ids: string[] } = { slug: "", ids: [] };

export function setRowOrder(slug: string, ids: string[]) {
  if (order.slug === slug && order.ids.length === ids.length && order.ids.every((x, i) => x === ids[i])) return;
  order = { slug, ids };
  dispatchEvent(new CustomEvent("hord:rows"));
}
export const rowOrder = (slug: string) => (order.slug === slug ? order.ids : []);

// A select's options changed from the panel (HORD-49): the table loads its column and rows again.
export function optionsChanged(slug: string) {
  dispatchEvent(new CustomEvent("hord:options", { detail: { slug } }));
}

// A row kept from the panel: changed, or just made (made: the table loads its rows again to place it).
export function rowChanged(rec: Rec, made = false) {
  dispatchEvent(new CustomEvent("hord:row", { detail: { rec, made } }));
}
