// HORD-70: where Keith picks up the Gift wishlist clipper, once per browser. On a computer he drags it to the
// bookmarks bar; on an iPad he copies its code and pastes it as a bookmark's address.
import { useEffect, useRef } from "react";
import { clipperCode } from "@/lib/clipper";
import { useApp } from "@/lib/app";
import { A } from "@/lib/nav";
import { Icon } from "@/components/icons";
import { TopBar } from "@/components/TopBar";

export function ClipScreen() {
  const { toast } = useApp();
  const link = useRef<HTMLAnchorElement>(null);
  const code = clipperCode(location.origin, "gift-wishlist");
  // React won't write a javascript: address itself, so the link gets it here.
  useEffect(() => { link.current?.setAttribute("href", code); }, [code]);
  useEffect(() => { document.title = "Clip from shops · Hord"; }, []);
  async function copy() {
    try { await navigator.clipboard.writeText(code); toast("Copied. Paste it as a bookmark's address."); }
    catch { toast("Couldn't copy here. Press and hold the button above and copy the link instead."); }
  }
  return (
    <>
      <TopBar title="Clip from shops"><h1 className="title-h">Clip from shops</h1></TopBar>
      <main id="main" className="clip">
        <p>On a shop's page, the clipper reads the item's name, price, picture and link, then opens a new row in
          the <A href="/c/gift-wishlist">Gift wishlist</A> filled in. Check it, add who it's for, and keep it.
          It reads only that page, in your browser, and sends nothing anywhere else.</p>
        <h2 className="list-h">On a computer</h2>
        <p>Show the bookmarks bar, then drag this button onto it.</p>
        <a ref={link} className="clip-btn" id="clipper" onClick={(e) => { e.preventDefault(); toast("Drag it to the bookmarks bar, then use it on a shop's page."); }}
          draggable><Icon name="bookmark-simple" />Clip to Hord</a>
        <h2 className="list-h">On an iPad or phone</h2>
        <ol className="clip-steps">
          <li><button type="button" className="word-btn" id="clipper-copy" onClick={copy}><Icon name="copy" />Copy the clipper</button></li>
          <li>Bookmark this page: Share, then Add Bookmark.</li>
          <li>Open Bookmarks, press Edit, pick the new bookmark, name it Clip to Hord, and paste over its address.</li>
          <li>On a shop's page, open Bookmarks and press Clip to Hord.</li>
        </ol>
        <p className="w">Some shops hide their price from the page. Then the row comes without one: type it in before you keep it.</p>
      </main>
    </>
  );
}
