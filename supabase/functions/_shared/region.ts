// Supabase runs a function near whoever calls it. Claude calls from America and the database is in Ireland, so each of
// a tool call's queries crossed the Atlantic (2 Jan 2027: a fetch took about a second for 40 ms of database work).
// A call that lands elsewhere is passed on once, whole, to the same function beside the database, which checks the
// token and does the work; only the question and the answer make the crossing.
export const HOME_REGION = "eu-west-1";
const PASSED = "x-hord-passed-on"; // set on the way, so a call is never passed on twice
const LIMIT_MS = 120_000;

const SENT = ["authorization", "x-hord-token", "content-type", "accept", "user-agent", "mcp-protocol-version"];
const RETURNED = ["content-type", "www-authenticate"];
const READS = ["list_areas", "list_collections", "fetch", "query", "search", "history"];

/** Whether a call only reads, so running it a second time does no harm. */
export function onlyReads(body: unknown): boolean {
  const messages = Array.isArray(body) ? body : [body];
  return messages.every((m: any) => m?.method !== "tools/call" || READS.includes(m?.params?.name));
}

const mayHaveSaved = (body: any) => {
  const one = (m: any) => ({ jsonrpc: "2.0", id: m?.id ?? null, result: {
    content: [{ type: "text", text: "Hord lost the connection before it heard back, so this may or may not have been saved. Fetch the record to check before trying again." }], isError: true } });
  return Array.isArray(body) ? body.filter((m) => m?.id !== undefined).map(one) : one(body);
};

/** The answer from beside the database, or null when this copy should do the work itself. */
export async function passHome(req: Request, url: string, region = Deno.env.get("SB_REGION"), ask: typeof fetch = fetch): Promise<Response | null> {
  if (req.method !== "POST" || !region || region === HOME_REGION || req.headers.has(PASSED)) return null;
  const text = await req.clone().text();
  let body: unknown;
  try { body = JSON.parse(text); } catch { return null; }
  const headers = new Headers({ "x-region": HOME_REGION, [PASSED]: region });
  for (const h of SENT) if (req.headers.has(h)) headers.set(h, req.headers.get(h)!);
  try {
    const r = await ask(url, { method: "POST", headers, body: text, signal: AbortSignal.timeout(LIMIT_MS) });
    if (r.status < 500) {
      const back = new Headers();
      for (const h of RETURNED) if (r.headers.has(h)) back.set(h, r.headers.get(h)!);
      const answer = await r.text();
      return new Response(answer || null, { status: r.status, headers: back });
    }
  } catch (_) { /* no answer: decided below */ }
  // A read is simply done here instead. A write may already have happened there, so it is never repeated.
  return onlyReads(body) ? null : new Response(JSON.stringify(mayHaveSaved(body)), { headers: { "content-type": "application/json" } });
}
