import { passHome } from "./region.ts";

const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} is not ${JSON.stringify(b)}`); };
const URL_ = "https://example.test/functions/v1/hord-mcp";
const call = (name: string, headers: Record<string, string> = {}) => new Request(URL_, {
  method: "POST", headers: { authorization: "Bearer t", "user-agent": "claude-ai/1", cookie: "no", ...headers },
  body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name } }),
});
const never = (() => { throw new Error("should not be asked"); }) as unknown as typeof fetch;
const answers = (status: number, text = "{}", headers = {}) => (() => Promise.resolve(new Response(text || null, { status, headers }))) as typeof fetch;
const fails = (() => Promise.reject(new TypeError("connection lost"))) as typeof fetch;

Deno.test("a call beside the database, already passed on, or with no region known stays put", async () => {
  eq(await passHome(call("fetch"), URL_, "eu-west-1", never), null);
  eq(await passHome(call("fetch", { "x-hord-passed-on": "us-east-1" }), URL_, "us-east-1", never), null);
  eq(await passHome(call("fetch"), URL_, undefined, never), null);
  eq(await passHome(new Request(URL_), URL_, "us-east-1", never), null);
});

Deno.test("a call from elsewhere goes whole to the home region, with its token and nothing it shouldn't carry", async () => {
  let sent: any;
  const ask = ((url: string, init: any) => { sent = { url, ...init }; return Promise.resolve(new Response('{"ok":1}', { headers: { "content-type": "application/json" } })); }) as unknown as typeof fetch;
  const req = call("update"), r = await passHome(req, URL_, "us-east-1", ask);
  eq(await r!.text(), '{"ok":1}');
  eq([sent.url, sent.headers.get("x-region"), sent.headers.get("x-hord-passed-on")], [URL_, "eu-west-1", "us-east-1"]);
  eq([sent.headers.get("authorization"), sent.headers.get("user-agent"), sent.headers.get("cookie")], ["Bearer t", "claude-ai/1", null]);
  eq(sent.body, await req.text()); // and the call itself can still be read here
});

Deno.test("a refusal and an empty answer come back as they were", async () => {
  const no = await passHome(call("fetch"), URL_, "us-east-1", answers(401, '{"error":"unauthorised"}', { "www-authenticate": "Bearer x" }));
  eq([no!.status, no!.headers.get("www-authenticate")], [401, "Bearer x"]);
  eq((await passHome(call("fetch"), URL_, "us-east-1", answers(202, "")))!.status, 202);
});

Deno.test("with no answer, a read is done here and a write is never repeated", async () => {
  for (const ask of [fails, answers(503)]) {
    eq(await passHome(call("fetch"), URL_, "us-east-1", ask), null);
    const r = await (await passHome(call("create"), URL_, "us-east-1", ask))!.json();
    eq([r.id, r.result.isError], [7, true]);
  }
});
