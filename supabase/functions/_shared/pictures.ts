// Copies of saved pictures (HORD-134, 22 Dec 2026). A record keeps a picture's web address; Hord keeps a copy of the
// file in the private bucket hord-pictures, and the app shows it only when the address stops working. That keeps
// Supabase egress near nothing while the sites are up. This file finds, fetches and stores; the table is in store.ts.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const TIMEOUT_MS = 15_000;
const BUCKET = "hord-pictures";
export const PICTURE_BYTES = 5 * 1024 * 1024; // the bucket's own limit too
// Hopper shares the free plan's 1 GB of files (about 530 MB used on 22 Dec 2026), so Hord keeps to a small part of it.
export const ALL_PICTURES_BYTES = 100 * 1024 * 1024;

// A picture kept in Hopper is written hopper:<its attachment's id>, in text or as a page's cover. Nothing on the web
// answers to that, so the file stays private: it shows only through Hord's own copy, to whoever is signed in.
const HOPPER_PICTURE = /^hopper:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
export const hopperPicture = (address: string): string | null => address.match(HOPPER_PICTURE)?.[1].toLowerCase() ?? null;

// One spelling per address, so the app's request finds the copy made from the record's text.
export function pictureAddress(v: unknown): string | null {
  const kept = typeof v === "string" ? hopperPicture(v.trim()) : null;
  if (kept) return `hopper:${kept}`;
  if (typeof v !== "string" || !/^https?:\/\//i.test(v.trim())) return null;
  try { return new URL(v.trim().replace(/&amp;/g, "&")).toString(); } catch { return null; }
}

// Every picture a record shows: its image columns, then the pictures in its text.
export function picturesIn(body: string, props?: Record<string, unknown> | null, schema?: { key: string; type: string }[] | null): string[] {
  const found: unknown[] = (schema ?? []).filter((p) => p.type === "image").map((p) => props?.[p.key]);
  for (const m of body.matchAll(/!\[[^\]]*\]\(\s*<?((?:https?:\/\/|hopper:)(?:[^\s()<>]|\([^\s()<>]*\))+)/gi)) found.push(m[1]);
  for (const m of body.matchAll(/<img\b[^>]*?\ssrc\s*=\s*["'](https?:\/\/[^"']+)["']/gi)) found.push(m[1]);
  return [...new Set(found.map(pictureAddress).filter((x): x is string => !!x))];
}

export async function pictureId(address: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What a file is, from its first bytes: shops mislabel pictures, and a missing one often answers with a web page.
export function pictureType(b: Uint8Array): string | null {
  const text = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && text(1, 4) === "PNG") return "image/png";
  if (text(0, 4) === "GIF8") return "image/gif";
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "image/webp";
  if (text(4, 8) === "ftyp" && /avi[fs]/.test(text(8, 32))) return "image/avif";
  return null;
}

export type Fetched = { bytes: Uint8Array; type: string } | { reason: string };

export async function fetchPicture(address: string): Promise<Fetched> {
  try {
    const r = await fetch(address.replace(/^http:/, "https:"), {
      headers: { "user-agent": UA, accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8" }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok || !r.body) { await r.body?.cancel(); return { reason: `the site refused it (${r.status})` }; }
    const parts: Uint8Array[] = [];
    let n = 0;
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > PICTURE_BYTES) { await reader.cancel(); return { reason: "it is over 5 MB" }; }
      parts.push(value);
    }
    const bytes = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { bytes.set(p, at); at += p.byteLength; }
    const type = pictureType(bytes);
    if (!type) return { reason: "the address doesn't give a picture" };
    if (n < 200) return { reason: "the site gave a blank picture" }; // Amazon's "no image" is a 43-byte gif
    return { bytes, type };
  } catch (e) {
    return { reason: e instanceof DOMException && e.name === "TimeoutError" ? "the site took too long" : "the site couldn't be reached" };
  }
}

// ---------- The bucket ----------
// Supabase's newer secret key goes in apikey alone; the older service_role key, a JWT, goes in both.
function keyHeaders(): Record<string, string> {
  try {
    const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default;
    if (k) return { apikey: k };
  } catch { /* not set: the older key */ }
  const old = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return { apikey: old, authorization: `Bearer ${old}` };
}
const storage = (path: string) => `${Deno.env.get("SUPABASE_URL")}/storage/v1${path}`;

export async function keepFile(id: string, f: { bytes: Uint8Array; type: string }) {
  const r = await fetch(storage(`/object/${BUCKET}/${id}`), {
    method: "POST", headers: { ...keyHeaders(), "content-type": f.type, "cache-control": "max-age=31536000", "x-upsert": "true" },
    body: f.bytes as unknown as BodyInit,
  });
  const said = await r.text();
  if (!r.ok) throw new Error(`Storage answered ${r.status}: ${said.slice(0, 200)}`);
}

// An address for one kept file that works for a day.
export async function signedFile(id: string): Promise<string | null> {
  const r = await fetch(storage(`/object/sign/${BUCKET}/${id}`), {
    method: "POST", headers: { ...keyHeaders(), "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 86400 }),
  });
  const out = await r.json().catch(() => null);
  return r.ok && out?.signedURL ? storage(out.signedURL) : null;
}

// ---------- Hopper's pictures (HORD-131) ----------
// Hopper keeps its files in its own private bucket. Hord only reads there: small versions to choose from, and the one
// file chosen as a page's cover, which is then kept in Hord's bucket.
const HOPPER = "hopper-images";

// Addresses for many of Hopper's files at once, each working for an hour. A file that has gone is left out.
export async function signedHopper(paths: string[]): Promise<Map<string, string>> {
  if (!paths.length) return new Map();
  const r = await fetch(storage(`/object/sign/${HOPPER}`), {
    method: "POST", headers: { ...keyHeaders(), "content-type": "application/json" }, body: JSON.stringify({ expiresIn: 3600, paths }),
  });
  const out = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(out)) throw new Error(`Storage answered ${r.status} for Hopper's pictures.`);
  return new Map(out.filter((x: any) => x.path && x.signedURL).map((x: any) => [x.path, storage(x.signedURL)]));
}

export async function hopperFile(path: string): Promise<Fetched> {
  const r = await fetch(storage(`/object/${HOPPER}/${path.split("/").map(encodeURIComponent).join("/")}`), {
    headers: keyHeaders(), signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) { await r.body?.cancel(); return { reason: "its file isn't in Hopper any more" }; }
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength > PICTURE_BYTES) return { reason: "it is over 5 MB" };
  const type = pictureType(bytes);
  return type ? { bytes, type } : { reason: "its file isn't a picture Hord can show" };
}

/** How far down the picture the cover sits, 0 (its top) to 100 (its foot). Anything else means the middle. */
export function coverY(v: unknown): number {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n))) : 50;
}

/** The words of a search, as patterns that match them literally. */
export function searchWords(q: unknown): string[] {
  return String(q ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 6).map((w) => `%${w.slice(0, 40).replace(/[\\%_]/g, "\\$&")}%`);
}
