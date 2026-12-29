// Talks only to the hord-api edge function. Owner-only sign-in by emailed code (Supabase Auth, shared with Hopper).
// Tests swap the API for a fake through window.__HORD_TEST__ (tests/ui_check.py), which also skips Supabase entirely.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "./usage";

export const SUPABASE_URL = "https://hhfjfbuiuhhdhwhfwlpv.supabase.co";
export const PUBLISHABLE_KEY = "sb_publishable_GU1FVCM8tIsiGP8Zy_wZOQ_qac1hgnt"; // public by design
const API = `${SUPABASE_URL}/functions/v1/hord-api`;
export const TEST = window.__HORD_TEST__ ?? null;

export class SignedOut extends Error {}
export class NotOwner extends Error {}
export class Offline extends Error {
  constructor() { super("You're offline, and this hasn't been opened on this device yet."); }
}

let client: SupabaseClient | null = null;
export async function supabase(): Promise<SupabaseClient> {
  if (client) return client;
  const { createClient } = await import("@supabase/supabase-js");
  client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "hord-auth" },
  });
  return client;
}

// The outline, tables and the pages and table views opened recently are kept on the device, so they open
// without a signal (airplane mode, the Tube). Reads only: nothing is written while offline.
const KEEP = "hord-offline", KEEP_EACH = 40;
function kept(): Record<string, { at: number; v: any }> { try { return JSON.parse(localStorage.getItem(KEEP) ?? "{}"); } catch { return {}; } }
function keep(key: string, v: any) {
  const all = kept(); all[key] = { at: Date.now(), v };
  for (const kind of ["page:", "col:", "query:"]) {
    const old = Object.entries(all).filter(([k]) => k.startsWith(kind)).sort((a, b) => b[1].at - a[1].at).slice(KEEP_EACH);
    for (const [k] of old) delete all[k];
  }
  try { localStorage.setItem(KEEP, JSON.stringify(all)); } catch { /* full: skip */ }
}
const keyFor = (action: string, body: Record<string, unknown>) =>
  action === "outline" ? "outline"
  : action === "fetch" ? `page:${body.id}`
  : action === "collection" ? `col:${body.collection}`
  : action === "query" ? `query:${JSON.stringify(body)}`
  : null;

// No signal: the fetch fails at once (a TypeError), Supabase's token refresh fails with its own error, or the
// request hangs on a captive or dying connection. All three count as offline.
const LOST = (e: unknown) => e instanceof TypeError || /fetch|network/i.test(String((e as Error)?.name ?? "") + String((e as Error)?.message ?? ""));
const WAIT_MS = 10000;
const timeout = () => new Promise<never>((_, no) => setTimeout(() => no(new TypeError("timed out")), WAIT_MS));

export async function api<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  if (TEST) return TEST.api(action, structuredClone(body));
  const key = keyFor(action, body);
  const copy = () => { const c = key ? kept()[key] : null; if (c) return { ...c.v, offline: true } as T; throw new Offline(); };
  if (navigator.onLine === false) return copy();
  try {
    const out = await Promise.race([online<T>(action, body), timeout()]);
    if (key && (action !== "fetch" || (out as any)?.collection === null)) keep(key, out);
    if (action === "search") track("search", { n: (out as any)?.rows?.length ?? 0, len: String(body.query ?? "").length,
      ...(typeof body.collection === "string" ? { table: body.collection } : {}) }); // HORD-122: never the words
    return out;
  } catch (e) {
    // Only a lost connection falls back to the kept copy; a refusal from Hord still shows.
    if (LOST(e)) return copy();
    throw e;
  }
}

async function online<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const sb = await supabase();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new SignedOut();
  const r = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY },
    body: JSON.stringify({ action, ...body }),
  });
  const out = await r.json().catch(() => ({ error: `Hord answered ${r.status}.` }));
  if (r.status === 401) throw new SignedOut();
  if (r.status === 403) { await sb.auth.signOut({ scope: "local" }); throw new NotOwner(out.error); }
  if (!r.ok) throw new Error(out.error ?? `Hord answered ${r.status}.`);
  return out as T;
}

// HORD-122: usage lines go straight to Hord, never from the kept copy.
export const sendUsage = (b: Record<string, unknown>) => online("usage", b);

// HORD-134: the address of Hord's copy of a picture whose own address failed, or null. Asked once a visit per picture.
const copies = new Map<string, Promise<string | null>>();
export function pictureCopy(src: string): Promise<string | null> {
  const hopper = isHopper(src);
  const had = hopper ? signed()[src] : undefined;
  if (had && Date.now() - had.at < SIGNED_MS) return Promise.resolve(had.url);
  if (!(hopper || /^https?:/i.test(src)) || navigator.onLine === false) return Promise.resolve(null);
  if (!copies.has(src)) copies.set(src, api<{ url: string | null }>("picture_copy", { src }).then((r) => {
    const url = r?.url ?? null;
    if (hopper && url) keepSigned({ ...signed(), [src]: { url, at: Date.now() } });
    return url;
  }).catch(() => { copies.delete(src); return null; }));
  return copies.get(src)!;
}

// A picture kept in Hopper, written hopper:<id> in the text: it has no address of its own, so Hord's copy is always the one
// shown. Each signing is a new address and so a new download; like a cover's, this device keeps one for most of its day.
export const isHopper = (src: string) => /^hopper:[0-9a-f-]{36}$/i.test(src);
const SIGNED = "pictures", SIGNED_KEEP = 120, SIGNED_MS = 20 * 3600 * 1000; // an address works for 24 hours
type Signed = Record<string, { url: string; at: number }>;
const signed = (): Signed => { try { return JSON.parse(local.get(SIGNED) ?? "{}") as Signed; } catch { return {}; } };
const keepSigned = (k: Signed) => local.set(SIGNED, JSON.stringify(Object.fromEntries(Object.entries(k).sort((a, b) => b[1].at - a[1].at).slice(0, SIGNED_KEEP))));
/** An address that failed is dropped, so the next ask signs a new one. */
export function dropPicture(src: string) { if (!isHopper(src)) return; copies.delete(src); const { [src]: _gone, ...rest } = signed(); keepSigned(rest); }

export const local = {
  get: (k: string) => { try { return localStorage.getItem(`hord.${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`hord.${k}`, v); } catch { /* private mode */ } },
};

// Recently opened pages and rows, per device.
export interface Recent { id: string; title: string; where?: string; icon?: string }
export function recents(): Recent[] {
  try { return JSON.parse(local.get("recent") ?? "[]"); } catch { return []; }
}
export function noteRecent(r: Recent) {
  local.set("recent", JSON.stringify([r, ...recents().filter((x) => x.id !== r.id)].slice(0, 8)));
}
