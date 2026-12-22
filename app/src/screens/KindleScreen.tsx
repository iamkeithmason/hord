// HORD-67: Kindle highlights, every book at once. The reader (lib/kindle.ts) is picked up here and used on Amazon's
// notebook page; it hands what it read back to this page, in the browser or as a file. Hord then says which books it
// knows and how many highlights are new, and nothing is kept until Keith presses Bring in.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { batches, fromAmazon, readerCode, readKindle, type KindleRead } from "@/lib/kindle";
import { A } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { TopBar } from "@/components/TopBar";
import { Button } from "@/components/ui/button";
import { Clipper } from "@/screens/ClipScreen";

interface BookOut { asin: string; title: string; book: { id: string; title: string } | null; made: boolean; added: number; had: number }
type Plan = BookOut & { total: number };
const count = (n: number, w: string) => `${n.toLocaleString("en-GB")} ${w}${n === 1 ? "" : "s"}`;

export function KindleScreen() {
  const { fail, refreshOutline } = useApp();
  const [read, setRead] = useState<KindleRead | null>(null);
  const [plan, setPlan] = useState<Plan[] | null>(null);
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<{ added: number; made: number } | null>(null);
  const [problem, setProblem] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const taken = useRef(false);
  useEffect(() => { document.title = "Kindle highlights · Hord"; }, []);

  // Asks Hord about every batch; a book sent in parts comes back as one line.
  async function send(r: KindleRead, dry: boolean, say: (done: number) => string) {
    const all = new Map<string, Plan>();
    let at = 0;
    for (const books of batches(r.books)) {
      setBusy(say(at));
      const out = await api<{ books: BookOut[] }>("kindle", { books, dry });
      out.books.forEach((b, i) => {
        const was = all.get(b.asin), total = books[i].marks.length;
        all.set(b.asin, was ? { ...was, added: was.added + b.added, had: was.had + b.had, total: was.total + total } : { ...b, total });
        at += total;
      });
    }
    return [...all.values()];
  }

  async function check(r: KindleRead) {
    setProblem(""); setDone(null); setPlan(null); setRead(r);
    try { setPlan(await send(r, true, () => "Checking them against your books…")); }
    catch (e) { fail(e, () => check(r)); }
    finally { setBusy(""); }
  }

  async function bringIn() {
    if (!read) return;
    const total = read.books.reduce((n, b) => n + b.marks.length, 0);
    try {
      const out = await send(read, false, (n) => `Bringing in ${n.toLocaleString("en-GB")} of ${total.toLocaleString("en-GB")}…`);
      setDone({ added: out.reduce((n, b) => n + b.added, 0), made: out.filter((b) => b.made).length });
      setPlan(null); setRead(null);
      refreshOutline().catch(() => {});
    } catch (e) { fail(e, bringIn); } // what came in stays, and trying again only adds the rest
    finally { setBusy(""); }
  }

  // The reader opened this tab from Amazon's page: say we're ready, and take one answer, from Amazon's site only.
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (!fromAmazon(e.origin) || taken.current) return;
      const r = readKindle(e.data);
      if (r) { taken.current = true; check(r); }
    };
    addEventListener("message", hear);
    window.opener?.postMessage("hord-kindle-ready", "*");
    return () => removeEventListener("message", hear);
  }, []);

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    let r: KindleRead | null = null;
    try { r = readKindle(JSON.parse(await f.text())); } catch { /* not the reader's file */ }
    if (r) check(r); else setProblem("That isn't a file from the Kindle reader. Look for kindle-highlights.json in your downloads.");
  }

  const fresh = plan?.reduce((n, b) => n + b.added, 0) ?? 0;
  const had = plan?.reduce((n, b) => n + b.had, 0) ?? 0;
  const unknown = plan?.filter((b) => b.made).length ?? 0;
  const listed = [...(plan ?? [])].sort((a, b) => Number(b.made) - Number(a.made) || a.title.localeCompare(b.title));

  return (
    <>
      <TopBar title="Kindle highlights"><h1 className="title-h">Kindle highlights</h1></TopBar>
      <main id="main" className="clip">
        {done ? <section id="kindle-done" role="status">
          <p>{done.added ? `${count(done.added, "highlight")} came in.` : "Nothing new came in: Hord already had them all."}
            {done.made ? ` ${count(done.made, "book")} joined your Books table.` : ""}</p>
          <p><A href="/c/quotes">Open Quotes</A></p>
        </section> : read ? <section id="kindle-check">
          {busy && <p role="status" id="kindle-busy">{busy}</p>}
          {plan && <>
            <p id="kindle-sum">{count(fresh, "new highlight")} from {count(plan.length, "book")}.
              {had ? ` Hord already has ${had.toLocaleString("en-GB")}.` : ""}
              {unknown ? ` ${count(unknown, "book")} will join your Books table; the rest are there already.` : " Every book is in your Books table already."}</p>
            {read.partial && <p className="w">The reader stopped before the end, so some books may be missing. Run it again later: only what's new comes in.</p>}
            {!!read.failed.length && <p className="w">These wouldn't open on Amazon: {read.failed.join("; ")}. Run the reader again to try them once more.</p>}
            {read.held > 0 && <p className="w">Amazon held back the words of {count(read.held, "highlight")}, past the share of a book its publisher lets out.</p>}
            <div className="actions"><Button type="button" id="kindle-go" disabled={!!busy || !fresh} aria-busy={!!busy || undefined} onClick={bringIn}>
              {fresh ? `Bring in ${count(fresh, "highlight")}` : "Nothing new to bring in"}</Button></div>
            <ul className="csv-cols" id="kindle-books">{listed.map((b) => (
              <li key={b.asin} className="csv-col"><span className="tx"><span className="t">{b.title}</span>
                <span className="w">{count(b.total, "highlight")}{b.added < b.total ? `, ${b.added.toLocaleString("en-GB")} new` : ""} · {b.made ? "joins Books"
                  : b.book && b.book.title !== b.title ? `goes with ${b.book.title}` : "in Books"}</span></span></li>
            ))}</ul>
          </>}
        </section> : <>
          <p>Bring in the highlights and notes from every Kindle book at once. Each becomes a row in <A href="/c/quotes">Quotes</A>,
            linked to its book. Run it again whenever you like: only what's new comes in.</p>
          <h2 className="list-h">1. Keep the reader as a bookmark, once</h2>
          <Clipper id="kindle-reader" name="Read my Kindle" code={readerCode(location.origin)} where="your Kindle notebook" />
          <h2 className="list-h">2. Use it on your Kindle notebook</h2>
          <p>Open <a href="https://read.amazon.co.uk/notebook" target="_blank" rel="noopener">your Kindle notebook</a>, sign in to Amazon,
            then press Read my Kindle. It goes through your books by itself, so leave that tab open and in front. When it
            finishes, press Send to Hord.</p>
          <p className="w">It reads books bought from Amazon. Documents you sent to your Kindle yourself aren't in the notebook.</p>
          <h2 className="list-h">If you saved a file instead</h2>
          <Button type="button" variant="secondary" id="kindle-pick" onClick={() => file.current?.click()}>Choose the file</Button>
          {problem && <p className="w" role="status" id="kindle-problem">{problem}</p>}
        </>}
        <input ref={file} id="kindle-file" type="file" accept=".json,application/json" hidden onChange={pick} />
      </main>
    </>
  );
}
