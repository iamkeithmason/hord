// A page's photo cover (HORD-131). Each read signs a new address for the file, and a new address is a new download, so
// this device keeps using the one it has for most of the day it works: the browser then shows the picture it already holds.
import { local } from "./api";
import type { Cover } from "./types";

const KEY = "covers", KEEP = 40, FRESH_MS = 20 * 3600 * 1000; // an address works for 24 hours
type Kept = Record<string, { url: string; at: number }>;
let kept: Kept | null = null;
const all = (): Kept => { if (!kept) { try { kept = JSON.parse(local.get(KEY) ?? "{}") as Kept; } catch { kept = {}; } } return kept!; };
function save(k: Kept) {
  kept = Object.fromEntries(Object.entries(k).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
  local.set(KEY, JSON.stringify(kept));
}

export function coverAddress(cover: Cover | null | undefined): string | null {
  if (!cover) return null;
  const had = all()[cover.image];
  if (had && Date.now() - had.at < FRESH_MS) return had.url;
  if (!cover.url) return null;
  save({ ...all(), [cover.image]: { url: cover.url, at: Date.now() } });
  return cover.url;
}

/** An address that failed is dropped, so the next read's is used. */
export function dropCover(image: string) { const { [image]: _gone, ...rest } = all(); save(rest); }
