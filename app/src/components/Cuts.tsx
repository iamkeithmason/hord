// The ten cuts (HORD-26, frame L): one engraved mark per area, drawn from rules in fine grey lines, assigned in order
// of creation. An eleventh area takes the first cut again with more facets. On home each cut sits on an earth tint (tint).
import { useId } from "react";

export const CUTS = ["step", "rose", "baguette", "brilliant", "cushion", "fan", "pear", "trillion", "oval", "marquise"] as const;
export type Cut = (typeof CUTS)[number];

type Pt = [number, number];
const f = (n: number) => Math.round(n * 100) / 100;
const poly = (ps: Pt[]) => "M" + ps.map(([x, y]) => `${f(x)} ${f(y)}`).join("L") + "Z";
const line = (a: Pt, b: Pt) => `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
const around = (cx: number, cy: number, r: number, n: number, start: number): Pt[] =>
  Array.from({ length: n }, (_, i) => { const t = ((start + (360 * i) / n) * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; });
const radials = (cx: number, cy: number, r: number, n: number, from = 0, span = 360) =>
  Array.from({ length: n }, (_, i) => { const t = ((from + (span * i) / n) * Math.PI) / 180; return line([cx, cy], [cx + r * Math.cos(t), cy + r * Math.sin(t)]); });
// A shape scaled towards a point, for nested outlines.
const scaled = (d: string, cx: number, cy: number, s: number) => d.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (_, x, y) => `${f(cx + (+x - cx) * s)} ${f(cy + (+y - cy) * s)}`);

function chamfer(x0: number, y0: number, x1: number, y1: number, c: number): Pt[] {
  return [[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]];
}

// Each cut: the lines to draw and, where facets run to a curved edge, the outline that clips them.
function draw(cut: Cut, more: number): { lines: string[]; clip?: string } {
  const R = 4 + more;
  switch (cut) {
    case "step": {
      const out: string[] = [], rings: Pt[][] = [];
      for (let k = 0; k < R + 1; k++) { const tx = k * (18 / R), ty = k * (26 / R); rings.push(chamfer(22 + tx, 10 + ty, 78 - tx, 90 - ty, 10 - k * (6 / R))); }
      rings.forEach((p) => out.push(poly(p)));
      // The corner facets run from the outer chamfers to the inner ones.
      const mid = (p: Pt[], i: number, j: number): Pt => [(p[i][0] + p[j][0]) / 2, (p[i][1] + p[j][1]) / 2];
      const a = rings[0], z = rings[rings.length - 1];
      for (const [i, j] of [[7, 0], [1, 2], [3, 4], [5, 6]]) out.push(line(mid(a, i, j), mid(z, i, j)));
      return { lines: out };
    }
    case "rose": {
      const v = around(50, 50, 44, 6, -90), out = [poly(v), poly([v[0], v[2], v[4]]), poly([v[1], v[3], v[5]])];
      for (let i = 0; i < 3; i++) out.push(line(v[i], v[i + 3]));
      for (let k = 1; k <= more; k++) out.push(poly(around(50, 50, 44 * (1 - k / (more + 2)), 6, -90)));
      return { lines: out };
    }
    case "baguette": {
      const out: string[] = [], rings: Pt[][] = [];
      for (let k = 0; k < 3 + more; k++) { const t = k * 3; rings.push([[38 + t, 6 + t], [62 - t, 6 + t], [62 - t, 94 - t], [38 + t, 94 - t]]); }
      rings.forEach((p) => out.push(poly(p)));
      for (let i = 0; i < 4; i++) out.push(line(rings[0][i], rings[rings.length - 1][i]));
      return { lines: out };
    }
    case "brilliant": {
      // The table, a star of facets around it, and the girdle: each star point runs out to a corner of the outline,
      // each table corner to the middle of an outer edge.
      const n = 8 + more * 4, o = around(50, 50, 44, n, -90 + 180 / n), t = around(50, 50, 20, n, -90);
      const st = around(50, 50, 32, n, -90 + 180 / n), g = around(50, 50, 44 * Math.cos(Math.PI / n), n, -90);
      const out = [poly(o), poly(t), poly(t.flatMap((p, i) => [p, st[i]]))];
      for (let i = 0; i < n; i++) out.push(line(st[i], o[i]), line(t[i], g[i]));
      return { lines: out };
    }
    case "cushion": {
      const out: string[] = [];
      for (let k = 0; k < R; k++) {
        const h = 40 * (1 - k / R), r = h * 0.38;
        out.push(`M${f(50 - h + r)} ${f(50 - h)}H${f(50 + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(50 + h)} ${f(50 - h + r)}V${f(50 + h - r)}A${f(r)} ${f(r)} 0 0 1 ${f(50 + h - r)} ${f(50 + h)}H${f(50 - h + r)}A${f(r)} ${f(r)} 0 0 1 ${f(50 - h)} ${f(50 + h - r)}V${f(50 - h + r)}A${f(r)} ${f(r)} 0 0 1 ${f(50 - h + r)} ${f(50 - h)}Z`);
      }
      out.push(line([50, 6], [50, 94]), line([6, 50], [94, 50]), line([8, 8], [92, 92]), line([92, 8], [8, 92]));
      return { lines: out };
    }
    case "fan": {
      const out: string[] = [];
      for (let k = 1; k <= R + 1; k++) { const r = (46 * k) / (R + 1); out.push(`M${f(50 - r)} 92A${f(r)} ${f(r)} 0 0 1 ${f(50 + r)} 92`); }
      out.push(...radials(50, 92, 46, 12 + more * 4, 180, 180), line([4, 92], [96, 92]));
      return { lines: out };
    }
    case "pear": {
      const pear = (s: number) => {
        const P = (x: number, y: number) => `${f(50 + (x - 50) * s)} ${f(76 + (y - 76) * s)}`, r = f(26 * s);
        return `M${P(50, 8)}C${P(62, 28)} ${P(76, 44)} ${P(76, 66)}A${r} ${r} 0 0 1 ${P(24, 66)}C${P(24, 44)} ${P(38, 28)} ${P(50, 8)}Z`;
      };
      const out: string[] = [];
      for (let k = 0; k < R; k++) out.push(pear(1 - k / R));
      out.push(...radials(50, 76, 70, 14 + more * 4, 180, 180), ...radials(50, 76, 30, 8 + more * 2, 0, 180));
      return { lines: out, clip: pear(1) };
    }
    case "trillion": {
      const v: Pt[] = [[50, 10], [90, 82], [10, 82]], c: Pt = [50, 58];
      const inner = v.map(([x, y]) => [c[0] + (x - c[0]) * 0.45, c[1] + (y - c[1]) * 0.45] as Pt);
      const out = [poly(v), poly(inner)];
      for (let i = 0; i < 3; i++) { out.push(line(v[i], inner[i])); const m: Pt = [(v[i][0] + v[(i + 1) % 3][0]) / 2, (v[i][1] + v[(i + 1) % 3][1]) / 2]; out.push(line(inner[i], m), line(inner[(i + 1) % 3], m)); }
      return { lines: out };
    }
    case "oval": {
      const ring = (s: number) => `M${f(50 - 34 * s)} 50A${f(34 * s)} ${f(44 * s)} 0 1 1 ${f(50 + 34 * s)} 50A${f(34 * s)} ${f(44 * s)} 0 1 1 ${f(50 - 34 * s)} 50Z`;
      const out: string[] = [];
      for (let k = 0; k < R; k++) out.push(ring(1 - k / R));
      out.push(...radials(50, 50, 60, 16 + more * 4));
      return { lines: out, clip: ring(1) };
    }
    case "marquise": {
      const shape = "M50 6Q92 50 50 94Q8 50 50 6Z", out: string[] = [];
      for (let k = 0; k < R; k++) out.push(scaled(shape, 50, 50, 1 - k / R));
      out.push(...radials(50, 50, 60, 12 + more * 4));
      return { lines: out, clip: shape };
    }
  }
}

export function CutMark({ index, className, tint }: { index: number; className?: string; tint?: string }) {
  const id = useId().replace(/:/g, "");
  const cut = CUTS[((index % CUTS.length) + CUTS.length) % CUTS.length];
  const { lines, clip } = draw(cut, Math.floor(index / CUTS.length));
  return (
    <svg viewBox="0 0 100 100" className={`cut ${className ?? ""}`} aria-hidden="true" data-cut={cut} data-tint={tint}>
      {clip && <defs><clipPath id={`c${id}`}><path d={clip} /></clipPath></defs>}
      <g clipPath={clip ? `url(#c${id})` : undefined}>{lines.map((d, i) => <path key={i} d={d} />)}</g>
      {clip && <path d={clip} />}
    </svg>
  );
}
