// A gallery view (HORD-22, Keith's call on 14 Dec): rows as cards in a masonry of columns, each led by the picture its
// image column links to. A picture that won't load is shown from Hord's copy, or as a quiet mark when there is none.
import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { dropPicture, isHopper, pictureCopy } from "@/lib/api";
import { cardPicture, hasPictures, type RowGroup } from "@/lib/model";
import type { Collection, Rec, View } from "@/lib/types";
import { Icon } from "./icons";
import { CardMenu } from "./RowMenu";
import { wordSize } from "@/lib/words";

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
export function GalleryView({ col, view, rows, groups, head, folded = [], openId, onOpen, values, tint = "stone", id = "gallery" }: {
  col: Collection; view: View; rows: Rec[]; openId: string | null; tint?: string; id?: string;
  groups?: RowGroup[]; head?: (g: RowGroup) => ReactNode; folded?: string[];
  onOpen: (e: MouseEvent<HTMLAnchorElement>, id: string) => void;
  values: (rec: Rec, quiet?: boolean) => ReactNode;
}) {
  const cover = hasPictures(col, view);
  if (!rows.length && !groups?.some((g) => g.rows.length)) return null; // the screen already says nothing is kept here
  // HORD-124 (Keith, 21 Dec): a table with no picture column draws text cards, the title at a reading size, rather than a
  // card view of its own. Quotes is the first. HORD-131 (Keith, 22 Dec): the words are the picture, sized to fill their
  // card on the area's colour.
  const kind = cover ? "gallery" : "gallery text-cards";
  const card = (rec: Rec) => {
    const src = cardPicture(col, view, rec);
    return (<CardMenu key={rec.id} rec={rec} col={col}>
      <a className={`gcard${rec.id === openId ? " open" : ""}`} href={`/r/${rec.id}`} data-tint={cover ? undefined : tint}
        aria-current={rec.id === openId ? "true" : undefined} onClick={(e) => onOpen(e, rec.id)}>
        {src && <Picture src={src} className="gpic" />}
        <span className={cover ? "t" : "t words"} {...(cover ? {} : wordSize(rec.title || "Untitled"))}>{rec.title || "Untitled"}</span>
        {values(rec, !cover)}
      </a>
    </CardMenu>);
  };
  if (groups && head) return (
    <div className="gallery-groups" id={id}>
      {groups.map((g) => (
        <section key={g.name} className="ggrp" aria-label={g.name}>
          {head(g)}
          {folded.includes(g.name) ? null : g.rows.length ? <div className={kind} data-size={view.config?.card_size}>{g.rows.map(card)}</div> : <p className="empty">Nothing here.</p>}
        </section>
      ))}
    </div>
  );
  return (
    <div className={kind} id={id} data-size={view.config?.card_size}>
      {rows.map(card)}
    </div>
  );
}
