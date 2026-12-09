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

export async function api<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  if (TEST) return TEST.api(action, structuredClone(body));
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
