// The head of a page (HORD-131): the picture chosen from Hopper, in its own colours, or the area's foil. The space is the
// same either way and fixed, so nothing below moves. Until a picture arrives the area's quiet tint shows; if it can't be
// shown (offline, or its address has lapsed) the page wears its foil.
import { useEffect, useState } from "react";
import { coverAddress, dropCover } from "@/lib/cover";
import type { Cover } from "@/lib/types";
import { Foil } from "./Foil";

export function PageCover({ cover, tint = "stone", seed }: { cover?: Cover | null; tint?: string; seed: string }) {
  const [lost, setLost] = useState<string[]>([]); // addresses that failed here
  const kept = coverAddress(cover);
  const src = kept && !lost.includes(kept) ? kept : cover?.url && !lost.includes(cover.url) ? cover.url : null;
  if (!cover || !src) return <Foil kind="cover" tint={tint} seed={seed} />;
  return (
    <div className="foil cover photo" data-tint={tint} aria-hidden="true">
      <Photo key={src} src={src} y={cover.y} onError={() => { dropCover(cover.image); setLost((l) => [...l, src]); }} />
    </div>
  );
}

export function Photo({ src, y, onError }: { src: string; y: number; onError?: () => void }) {
  const [lit, setLit] = useState(false);
  useEffect(() => setLit(false), [src]);
  return <img src={src} alt="" decoding="async" className={lit ? "lit" : undefined} style={{ objectPosition: `50% ${y}%` }}
    ref={(el) => { if (el?.complete && el.naturalWidth) setLit(true); }} onLoad={() => setLit(true)} onError={onError} />;
}
