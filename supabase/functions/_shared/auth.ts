// Who may call Hord. Three ways in, each checked against hord.settings:
//   - x-hord-token: the invoke token, for the import and tests. Its plain value is in Vault ('hord_invoke_token').
//   - Authorization: Bearer <static token>: Claude Code's MCP token (Vault 'hord_mcp_token'). hord-mcp only.
//   - Authorization: Bearer <Supabase Auth access token>: the app's session or an OAuth token issued through
//     Hopper's consent page. Valid only when it belongs to the owner's email.
import { publishableKey } from "./keys.ts";
import { sql } from "./store.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const KEY = publishableKey(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"));

export type Caller = "invoke" | "token" | "owner";

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function setting(key: string): Promise<string | undefined> {
  const [row] = await sql`select value from hord.settings where key = ${key}`;
  return row?.value;
}

// Owner tokens already checked, by hash, for a few minutes, so each call doesn't ask Supabase Auth again.
const checked = new Map<string, number>();
// A screen's first reads arrive together; they share one check rather than each making its own.
const checking = new Map<string, Promise<"owner" | "forbidden" | null>>();

export async function caller(req: Request, opts: { staticToken: boolean }): Promise<Caller | "forbidden" | null> {
  const invoke = req.headers.get("x-hord-token");
  if (invoke) return (await sha256(invoke)) === (await setting("invoke_token_sha256")) ? "invoke" : null;
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return null;
  const token = auth.slice(7).trim();
  const hash = await sha256(token);
  if (opts.staticToken && hash === (await setting("mcp_token_sha256"))) return "token";
  if ((checked.get(hash) ?? 0) > Date.now()) return "owner";
  let check = checking.get(hash);
  if (!check) {
    check = askOwner(token, hash).finally(() => checking.delete(hash));
    checking.set(hash, check);
  }
  return check;
}

async function askOwner(token: string, hash: string): Promise<"owner" | "forbidden" | null> {
  const [r, owner] = await Promise.all([
    fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${token}`, apikey: KEY } }), setting("owner_email")]);
  if (!r.ok) return null;
  const user = await r.json();
  if (!owner || !user?.email || String(user.email).toLowerCase() !== owner.toLowerCase()) return "forbidden";
  checked.set(hash, Date.now() + 5 * 60_000);
  if (checked.size > 50) for (const [k, t] of checked) if (t < Date.now()) checked.delete(k);
  return "owner";
}
