// A gallery view (HORD-22, Keith's call on 14 Dec): rows as cards in a masonry of columns, each led by the picture its
// image column links to. Hord keeps only the link, never the file, so a picture that won't load shows a quiet mark.
import { useState, type MouseEvent } from "react";
import { valueOf } from "@/lib/model";
import type { Collection, PropDef, Rec, View } from "@/lib/types";
import { Icon } from "./icons";

const isWeb = (v: unknown): v is string => typeof v === "string" && /^https?:\/\//i.test(v);

// The column a gallery takes its pictures from: the view's own, or the table's first image column.
export function coverProp(col: Collection, view: View): PropDef | undefined {
  return col.schema.find((p) => p.key === view.config?.cover && (p.type === "image" || p.type === "url"))
    ?? col.schema.find((p) => p.type === "image");
}

// A picture from a link. It asks without a referrer, as a reader's browser would from a bookmark, and lazily.
export function Picture({ src, alt = "", className }: { src: string; alt?: string; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className={`pic-broken ${className ?? ""}`} role="img" aria-label="The picture didn't load"><Icon name="image-broken" /></span>;
  return <img className={className} src={src} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}

export function GalleryView({ col, view, rows, openId, onOpen, meta }: {
  col: Collection; view: View; rows: Rec[]; openId: string | null;
  onOpen: (e: MouseEvent<HTMLAnchorElement>, id: string) => void;
  meta: (rec: Rec) => { text: string; over?: boolean }[];
}) {
  const cover = coverProp(col, view);
  if (!rows.length) return null; // the screen already says nothing is kept here
  return (
    <div className="gallery" id="gallery">
      {!cover && <p className="w gallery-note" id="gallery-no-cover">Add an image column to show a picture on each card.</p>}
      {rows.map((rec) => {
        const src = cover ? valueOf(rec, cover) : undefined;
        const parts = meta(rec);
        return (
          <a key={rec.id} className={`gcard${rec.id === openId ? " open" : ""}`} href={`/r/${rec.id}`}
            aria-current={rec.id === openId ? "true" : undefined} onClick={(e) => onOpen(e, rec.id)}>
            {isWeb(src) && <Picture src={src} className="gpic" />}
            <span className="t">{rec.title || "Untitled"}</span>
            {parts.length > 0 && <span className="m">{parts.map((x, i) => <span key={i}>{i ? " · " : ""}{x.over ? <span className="over">{x.text}</span> : x.text}</span>)}</span>}
          </a>
        );
      })}
    </div>
  );
}
