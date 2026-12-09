// Talks only to the hord-api edge function. Owner-only sign-in by emailed code (Supabase Auth, shared with Hopper).
// Tests swap the API for a fake through window.__HORD_TEST__ (tests/ui_check.py), which also skips Supabase entirely.
import type { SupabaseClient } from "@supabase/supabase-js";

export const SUPABASE_URL = "https://hhfjfbuiuhhdhwhfwlpv.supabase.co";
export const PUBLISHABLE_KEY = "sb_publishable_GU1FVCM8tIsiGP8Zy_wZOQ_qac1hgnt"; // public by design
const API = `${SUPABASE_URL}/functions/v1/hord-api`;
export const TEST = window.__HORD_TEST__ ?? null;

export class SignedOut extends Error {}
export class NotOwner extends Error {}

let client: SupabaseClient | null = null;
export async function supabase(): Promise<SupabaseClient> {
  if (client) return client;
  const { createClient } = await import("@supabase/supabase-js");
  client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "hord-auth" },
  });
  return client;
}

// Pages read recently, and the outline, are kept on the device so they open without a signal.
const KEEP = "hord-offline", KEEP_PAGES = 40;
function kept(): Record<string, { at: number; v: any }> { try { return JSON.parse(localStorage.getItem(KEEP) ?? "{}"); } catch { return {}; } }
function keep(key: string, v: any) {
  const all = kept(); all[key] = { at: Date.now(), v };
  const old = Object.entries(all).filter(([k]) => k.startsWith("page:")).sort((a, b) => b[1].at - a[1].at).slice(KEEP_PAGES);
  for (const [k] of old) delete all[k];
  try { localStorage.setItem(KEEP, JSON.stringify(all)); } catch { /* full: skip */ }
}
const keyFor = (action: string, body: Record<string, unknown>) =>
  action === "outline" ? "outline" : action === "fetch" ? `page:${body.id}` : null;

export async function api<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  if (TEST) return TEST.api(action, structuredClone(body));
  const key = keyFor(action, body);
  try {
    const out = await online<T>(action, body);
    if (key && (action === "outline" || (out as any)?.collection === null)) keep(key, out);
    return out;
  } catch (e) {
    // Only a lost connection falls back to the kept copy; a refusal from Hord still shows.
    const copy = key && e instanceof TypeError ? kept()[key] : null;
    if (copy) return { ...copy.v, offline: true } as T;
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
