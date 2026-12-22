// HORD-70 and HORD-108: where Keith picks up the clippers, once per browser. On a computer he drags each to the
// bookmarks bar; on an iPad he copies its code and pastes it as a bookmark's address.
import { useEffect, useRef } from "react";
import { articleCode, clipperCode } from "@/lib/clipper";
import { useApp } from "@/lib/app";
import { A } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { TopBar } from "@/components/TopBar";

export function Clipper({ id, name, code, where }: { id: string; name: string; code: string; where: string }) {
  const { toast } = useApp();
  const link = useRef<HTMLAnchorElement>(null);
  // React won't write a javascript: address itself, so the link gets it here.
  useEffect(() => { link.current?.setAttribute("href", code); }, [code]);
  async function copy() {
    try { await navigator.clipboard.writeText(code); toast("Copied. Paste it as a bookmark's address."); }
    catch { toast("Couldn't copy here. Press and hold the button above and copy the link instead."); }
  }
  return (
    <>
      <h3 className="clip-h">On a computer</h3>
      <p>Show the bookmarks bar, then drag this button onto it.</p>
      <a ref={link} className="clip-btn" id={id} onClick={(e) => { e.preventDefault(); toast(`Drag it to the bookmarks bar, then use it on ${where}.`); }}
        draggable><Icon name="bookmark-simple" />{name}</a>
      <h3 className="clip-h">On an iPad or phone</h3>
      <ol className="clip-steps">
        <li><button type="button" className="word-btn" id={`${id}-copy`} onClick={copy}><Icon name="copy" />Copy the clipper</button></li>
        <li>Bookmark this page: Share, then Add Bookmark.</li>
        <li>Open Bookmarks, press Edit, pick the new bookmark, name it {name}, and paste over its address.</li>
        <li>On {where}, open Bookmarks and press {name}.</li>
      </ol>
    </>
  );
}

export function ClipScreen() {
  useEffect(() => { document.title = "Clippers · Hord"; }, []);
  return (
    <>
      <TopBar title="Clippers"><h1 className="title-h">Clippers</h1></TopBar>
      <main id="main" className="clip">
        <p>Each clipper reads the page you're on, in your browser, and opens a new row in Hord filled in. Check it and
          keep it; closing without keeping drops it. Nothing is sent anywhere else.</p>
        <h2 className="list-h" id="clip-articles">Articles</h2>
        <p>On an article or essay, it takes the title, author, link and the article's text, with its headings, links
          and pictures, into the <A href="/c/reading-library">Reading library</A>.</p>
        <Clipper id="article-clipper" name="Keep in Hord" code={articleCode(location.origin, "reading-library")} where="an article" />
        <p className="w">Pages behind a paywall give only what you can see. If the text comes out thin, paste the article
          into the row instead: pasting keeps its formatting too.</p>
        <h2 className="list-h" id="clip-shops">Shops</h2>
        <p>On a shop's page, it reads the item's name, price, picture and link into the{" "}
          <A href="/c/gift-wishlist">Gift wishlist</A>. Add who it's for, then keep it.</p>
        <Clipper id="clipper" name="Clip to Hord" code={clipperCode(location.origin, "gift-wishlist")} where="a shop's page" />
        <p className="w">Some shops hide their price from the page. Then the row comes without one: type it in before you keep it.</p>
        <h2 className="list-h" id="clip-kindle">Kindle</h2>
        <p>Highlights from every Kindle book come in together: <A href="/kindle">Kindle highlights</A>.</p>
      </main>
    </>
  );
}
