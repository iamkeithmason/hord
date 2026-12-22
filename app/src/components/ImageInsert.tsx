// HORD-87 (Keith's call, 14 Dec): an Image button in the page editor. It takes a picture's address, shows it, and drops
// it into the text at the caret as markdown. The text keeps the link and Hord a copy of the file (HORD-134); there is no upload.
import { useEffect, useState, type MutableRefObject, type RefObject } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Picture } from "./GalleryView";
import { Icon } from "./icons";
import { Tip } from "./ui/tooltip";
import { insertAtCaret } from "@/lib/paste";

const isWeb = (v: string) => /^https?:\/\/\S+$/i.test(v.trim());

/** The markdown for a picture on a line of its own: brackets in the words and spaces in the address can't break it. */
export function imageMarkdown(url: string, alt: string) {
  const words = alt.trim().replace(/[[\]]/g, "");
  return `![${words}](${url.trim().replace(/ /g, "%20").replace(/\)/g, "%29")})`;
}

/** `fresh` says the text hasn't been touched yet, so the picture goes at the end rather than before everything.
 *  With `put`, the picture goes to the page written in place instead of a markdown box; `opener` lets / Picture open it. */
export function ImageInsert({ box, fresh, put, opener, compact }: { box?: RefObject<HTMLTextAreaElement | null>; fresh?: () => boolean;
  put?: (url: string, alt: string) => void; opener?: MutableRefObject<(() => void) | null>; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [alt, setAlt] = useState("");
  const ok = isWeb(url);
  useEffect(() => { if (opener) { opener.current = () => setOpen(true); return () => { opener.current = null; }; } }, [opener]);
  function insert() {
    if (put && ok) { setOpen(false); put(url.trim().replace(/ /g, "%20"), alt.trim()); setUrl(""); setAlt(""); return; }
    const t = box?.current;
    if (!t || !ok) return;
    if (fresh?.()) t.setSelectionRange(t.value.length, t.value.length);
    const before = t.value.slice(0, t.selectionStart);
    const after = t.value.slice(t.selectionEnd);
    // A picture sits in its own paragraph: a blank line before and after unless one is already there.
    const lead = !before ? "" : before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
    const tail = after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
    setOpen(false);
    insertAtCaret(t, lead + imageMarkdown(url, alt) + tail);
    setUrl(""); setAlt("");
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {compact
        ? <Tip label="Add a picture"><PopoverTrigger asChild>
          <button type="button" className="icon-btn" id="image-btn" aria-label="Add a picture"><Icon name="image" /></button>
        </PopoverTrigger></Tip>
        : <PopoverTrigger asChild><button type="button" className="word-btn tool-btn" id="image-btn"><Icon name="image" />Image</button></PopoverTrigger>}
      <PopoverContent className="img-pop" id="image-pop" aria-label="Add a picture" onCloseAutoFocus={(e) => e.preventDefault()}>
        <form className="img-form" onSubmit={(e) => { e.preventDefault(); insert(); }}>
          <label className="field"><span className="k">Picture address</span>
            <input id="image-url" type="url" inputMode="url" autoComplete="off" placeholder="https://…" value={url} autoFocus
              onChange={(e) => setUrl(e.target.value)} /></label>
          <label className="field"><span className="k">Describe it</span>
            <input id="image-alt" type="text" autoComplete="off" placeholder="For anyone who can't see it" value={alt}
              onChange={(e) => setAlt(e.target.value)} /></label>
          {ok && <Picture key={url} src={url.trim()} alt={alt} className="img-peek" />}
          <p className="w">Hord shows the picture from its own site, and keeps a copy in case that site takes it down.</p>
          <button type="submit" className="primary" id="image-add" disabled={!ok}>Add picture</button>
        </form>
      </PopoverContent>
    </Popover>
  );
}
