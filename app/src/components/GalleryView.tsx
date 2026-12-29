// A gallery view (HORD-22, Keith's call on 14 Dec): rows as cards in a masonry of columns, each led by the picture its
// image column links to. A picture that won't load is shown from Hord's copy, or as a quiet mark when there is none.
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { dropPicture, isHopper, pictureCopy } from "@/lib/api";
import { valueOf, type RowGroup } from "@/lib/model";
import type { Collection, PropDef, Rec, View } from "@/lib/types";
import { Icon } from "./icons";
import { CardMenu } from "./RowMenu";
import { wordSize } from "@/lib/words";

const isWeb = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v);

// The column a gallery takes its pictures from: the view's own, or the table's first image column.
export function coverProp(col: Collection, view: View): PropDef | undefined {
  return col.schema.find((p) => p.key === view.config?.cover && (p.type === "image" || p.type === "url"))
    ?? col.schema.find((p) => p.type === "image");
}

// A picture from a link. It asks without a referrer, as a reader's browser would from a bookmark, and lazily. When the
// link has stopped working, Hord's own copy takes its place (HORD-134). One kept in Hopper is asked for from Hord at once.
export function Picture({ src, alt = "", className }: { src: string; alt?: string; className?: string }) {
  const [instead, setInstead] = useState<{ src: string; url: string | null } | null>(null);
  const copy = instead?.src === src ? instead : null;
  const hopper = isHopper(src);
  useEffect(() => {
    if (!hopper) return;
    let on = true;
    void pictureCopy(src).then((url) => { if (on) setInstead({ src, url }); });
    return () => { on = false; };
  }, [src, hopper]);
  if (hopper && !copy) return <span className={className} role="img" aria-label={alt} />; // on its way
  if (copy && !copy.url) return <span className={`pic-broken ${className ?? ""}`} role="img" aria-label="The picture didn't load"><Icon name="image-broken" /></span>;
  return <img className={className} src={copy?.url ?? src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
    onError={() => { if (copy) { dropPicture(src); setInstead({ src, url: null }); } else void pictureCopy(src).then((url) => setInstead({ src, url })); }} />;
}

// Grouped (Keith, 16 Dec: "the gift wishlist gallery by people"), each group gets its heading, count and fold, then its
// own masonry of cards.
export function GalleryView({ col, view, rows, groups, head, folded = [], openId, onOpen, meta, tint = "stone" }: {
  col: Collection; view: View; rows: Rec[]; openId: string | null; tint?: string;
  groups?: RowGroup[]; head?: (g: RowGroup) => ReactNode; folded?: string[];
  onOpen: (e: MouseEvent<HTMLAnchorElement>, id: string) => void;
  meta: (rec: Rec) => { text: string; over?: boolean }[];
}) {
  const cover = coverProp(col, view);
  if (!rows.length && !groups?.some((g) => g.rows.length)) return null; // the screen already says nothing is kept here
  // HORD-124 (Keith, 21 Dec): a table with no picture column draws text cards, the title at a reading size, rather than a
  // card view of its own. Quotes is the first. HORD-131 (Keith, 22 Dec): the words are the picture, sized to fill their
  // card on the area's colour.
  const kind = cover ? "gallery" : "gallery text-cards";
  const card = (rec: Rec) => {
    const src = cover ? valueOf(rec, cover) : undefined;
    const parts = meta(rec);
    return (<CardMenu key={rec.id} rec={rec} col={col}>
      <a className={`gcard${rec.id === openId ? " open" : ""}`} href={`/r/${rec.id}`} data-tint={cover ? undefined : tint}
        aria-current={rec.id === openId ? "true" : undefined} onClick={(e) => onOpen(e, rec.id)}>
        {isWeb(src) && <Picture src={src} className="gpic" />}
        <span className={cover ? "t" : "t words"} {...(cover ? {} : wordSize(rec.title || "Untitled"))}>{rec.title || "Untitled"}</span>
        {parts.length > 0 && <span className="m">{parts.map((x, i) => <span key={i}>{i ? " · " : ""}{x.over ? <span className="over">{x.text}</span> : x.text}</span>)}</span>}
      </a>
    </CardMenu>);
  };
  if (groups && head) return (
    <div className="gallery-groups" id="gallery">
      {groups.map((g) => (
        <section key={g.name} className="ggrp" aria-label={g.name}>
          {head(g)}
          {folded.includes(g.name) ? null : g.rows.length ? <div className={kind}>{g.rows.map(card)}</div> : <p className="empty">Nothing here.</p>}
        </section>
      ))}
    </div>
  );
  return (
    <div className={kind} id="gallery">
      {rows.map(card)}
    </div>
  );
}
