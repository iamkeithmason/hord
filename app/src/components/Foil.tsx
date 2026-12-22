// The foil panel at the head of a page or an area (HORD-131). Its height is fixed in the CSS, so nothing below it moves
// while it is drawn; until then it shows the area's quiet tint. It says nothing a reader needs, so it is hidden from them.
import { useEffect, useRef } from "react";
import { drawFoil } from "@/lib/foil";

const kept = new Map<string, HTMLCanvasElement>(); // the last few drawn, so going back shows them at once
const KEEP = 6;
const MOST = 700_000; // pixels: a wide panel on a sharp screen is drawn a little softer, not slower

export function Foil({ tint = "stone", seed, kind }: { tint?: string; seed: string; kind: "cover" | "band" }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = box.current, cv = canvas.current;
    if (!el || !cv) return;
    let stop = () => {}, drawn = 0;
    const show = (from: HTMLCanvasElement) => { cv.width = from.width; cv.height = from.height; cv.getContext("2d")?.drawImage(from, 0, 0); cv.classList.add("lit"); };
    const draw = () => {
      const width = el.clientWidth, height = el.clientHeight;
      if (!width || !height || width <= drawn) return; // narrower: the panel is cropped, not redrawn
      drawn = width;
      const scale = Math.max(1, Math.min(devicePixelRatio || 1, 2, Math.sqrt(MOST / (width * height))));
      const key = [tint, seed, width, height, scale].join();
      stop();
      const had = kept.get(key);
      if (had) return show(had);
      stop = drawFoil({ tint, seed, width, height, scale, unit: width < 600 ? 9 : 11 }, (made) => {
        kept.set(key, made);
        if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
        show(made);
      });
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => { stop(); ro.disconnect(); };
  }, [tint, seed]);
  return <div ref={box} className={`foil ${kind}`} data-tint={tint} aria-hidden="true"><canvas ref={canvas} /></div>;
}
