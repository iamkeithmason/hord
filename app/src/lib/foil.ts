// The foil behind a page's cover and an area's band (HORD-131, Keith 22 Dec: "I like the background panelling"): thin gold
// walls holding coloured glass over waffle-pattern foil, as in Anglo-Saxon garnet work. Every area has its own cell shape
// and colour; the light falls from a different place on each page. Drawn by hand here, one pixel at a time, so there is no
// picture to fetch and it is sharp at any size. The gold is the wall between cells: this and the active view are where it is spent.

/** A pattern maps a point, in cells, to [cell's key, its centre x, centre y, half its size]. */
type Cell = [number, number, number, number];
type Pattern = (x: number, y: number) => Cell;

// Stepped lozenges that tile the plane (each a diamond of whole squares, r squares from its centre).
const stepped = (r: number): Pattern => (x, y) => {
  const n = 2 * r * r + 2 * r + 1, a = Math.floor(x), b = Math.floor(y);
  const p = Math.floor((a * (r + 1) + b * r) / n), q = Math.floor((-a * r + b * (r + 1)) / n);
  for (let i = p - 1; i <= p + 2; i++) for (let j = q - 1; j <= q + 2; j++) {
    const cx = i * (r + 1) - j * r, cy = i * r + j * (r + 1);
    if (Math.abs(a - cx) + Math.abs(b - cy) <= r) return [i * 999 + j, cx + 0.5, cy + 0.5, r + 0.5];
  }
  return [0, 0, 0, 1];
};
const lozenge = stepped(2), small = stepped(1);
const cross: Pattern = (x, y) => { const [k, cx, cy, h] = small(x / 1.5, y / 1.5); return [k, cx * 1.5, cy * 1.5, h * 1.5]; };
const brick: Pattern = (x, y) => {
  const w = 5, h = 2.6, r = Math.floor(y / h), off = r & 1 ? w / 2 : 0, c = Math.floor((x + off) / w);
  return [r * 999 + c, (c + 0.5) * w - off, (r + 0.5) * h, 2];
};
const hexagon: Pattern = (x, y) => {
  const s = 2.5, q = (x * 0.57735 - y / 3) / s, r = (y * 2) / 3 / s;
  let a = Math.round(q), b = Math.round(r); const c = Math.round(-q - r);
  const da = Math.abs(a - q), db = Math.abs(b - r), dc = Math.abs(c + q + r);
  if (da > db && da > dc) a = -b - c; else if (db > dc) b = -a - c;
  return [a * 999 + b, s * 1.732 * (a + b / 2), s * 1.5 * b, 2.5];
};
const herringbone: Pattern = (x, y) => {
  const w = 2, X = Math.floor(x / w), Y = Math.floor(y / w), k = (((X - Y) % 4) + 4) % 4;
  if (k < 2) { const a = k ? X - 1 : X; return [a * 999 + Y, (a + 1) * w, (Y + 0.5) * w, 2]; }
  const b = k === 2 ? Y - 1 : Y;
  return [X * 999 + b + 0.5, (X + 0.5) * w, (b + 1) * w, 2];
};
const octagon: Pattern = (x, y) => {
  const s = 5, a = Math.round(x / s), b = Math.round(y / s);
  if (Math.abs(x - a * s) + Math.abs(y - b * s) < 3.5) return [a * 999 + b, a * s, b * s, 2.5];
  const c = Math.floor(x / s), d = Math.floor(y / s);
  return [c * 999 + d + 0.5, (c + 0.5) * s, (d + 0.5) * s, 1.2];
};
const scales: Pattern = (x, y) => {
  const r = 2.6, k0 = Math.floor(y / r);
  for (let k = k0 - 1; k <= k0 + 2; k++) {
    const off = k & 1 ? r : 0, c = Math.round((x - off) / (2 * r)), cx = c * 2 * r + off, cy = k * r;
    if (y < cy + 0.001 && Math.hypot(x - cx, y - cy) <= r) return [k * 999 + c, cx, cy - r * 0.45, 2.2];
  }
  return [k0 * 999 + Math.floor(x / 2 / r) + 0.25, x, y, 2];
};
const square: Pattern = (x, y) => { const s = 4, a = Math.floor(x / s), b = Math.floor(y / s); return [a * 999 + b, (a + 0.5) * s, (b + 0.5) * s, 2]; };

type Glass = { pattern: Pattern; rgb: [number, number, number] };
/** Each area tint's glass (the same earth hues as its gem, lit) and the shape of its cells. */
export const GLASS: Record<string, Glass> = {
  rose: { pattern: brick, rgb: [142, 12, 32] },
  amber: { pattern: hexagon, rgb: [196, 124, 18] },
  moss: { pattern: herringbone, rgb: [74, 112, 44] },
  clay: { pattern: octagon, rgb: [172, 74, 36] },
  plum: { pattern: cross, rgb: [112, 42, 110] },
  ochre: { pattern: scales, rgb: [158, 132, 22] },
  pine: { pattern: lozenge, rgb: [24, 104, 84] },
  stone: { pattern: square, rgb: [112, 98, 82] },
};
const GOLD = [200, 158, 76], WARM = [150, 96, 52];

/** A steady number from 0 to 1 for any key, so a page keeps its own light and a cell its own depth of colour. */
export function steady(key: string | number, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (const c of String(key)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export interface Panel { tint: string; seed: string; width: number; height: number; scale: number; unit: number }

/** Draws the panel in slices of a few milliseconds, so a tap or a scroll is never held up. Calls done unless stopped. */
export function drawFoil(p: Panel, done: (made: HTMLCanvasElement) => void): () => void {
  const { pattern, rgb } = GLASS[p.tint] ?? GLASS.stone;
  const W = Math.round(p.width * p.scale), H = Math.round(p.height * p.scale), u = p.unit * p.scale;
  const made = document.createElement("canvas"); made.width = W; made.height = H;
  const g = made.getContext("2d");
  if (!g || !W || !H) return () => {};
  const im = g.createImageData(W, H), D = im.data;
  const lightX = 0.2 + steady(p.seed, 1) * 0.5, lightY = 0.12 + steady(p.seed, 2) * 0.3;
  const offX = Math.floor(steady(p.seed, 3) * 60), offY = Math.floor(steady(p.seed, 4) * 60);
  const tones = new Map<number, number>();
  const tone = (k: number) => { let t = tones.get(k); if (t === undefined) tones.set(k, t = 0.72 + steady(k, 5) * 0.5); return t; };
  const waffle = 3.1 * p.scale;
  // One row of cells at a time, keeping the row before, to find the walls: where a pixel's cell differs from its neighbour's.
  let above = new Float64Array(W), row = new Float64Array(W);
  let y = 0, stopped = false, timer = 0;
  const line = () => {
    const ly = y / H - lightY;
    for (let x = 0; x < W; x++) {
      const c = pattern(x / u + offX, y / u + offY), k = c[0], e = (y * W + x) * 4;
      row[x] = k; D[e + 3] = 255;
      const lx = x / W - lightX, glow = Math.exp(-(lx * lx * 2.2 + ly * ly * 3) * 2.2);
      if ((x && row[x - 1] !== k) || (y && above[x] !== k)) {
        const s = 0.95 * (0.74 + glow * 0.5);
        D[e] = GOLD[0] * s; D[e + 1] = GOLD[1] * s; D[e + 2] = GOLD[2] * s;
        continue;
      }
      const dx = (x / u + offX - c[1]) / c[3], dy = (y / u + offY - c[2]) / c[3];
      const P = ((x + y) * 0.7071) / waffle, Q = ((x - y) * 0.7071) / waffle, a = P - Math.floor(P) - 0.5, b = Q - Math.floor(Q) - 0.5;
      const A = Math.abs(a), B = Math.abs(b), face = A > B ? (a > 0 ? 0.42 : 1.15) : b > 0 ? 0.66 : 0.95, rib = Math.max(A, B) > 0.44 ? 1.5 : 1;
      const L = tone(k) * (1 - 0.34 * Math.min(1, dx * dx + dy * dy)) * (0.44 + glow * 0.8) * (0.5 + face * rib * 0.62);
      const shine = Math.max(0, 1 - Math.hypot(dx + 0.35, dy + 0.45) * 1.7) * 18, hot = Math.max(0, L - 0.8) * 0.45;
      for (let i = 0; i < 3; i++) D[e + i] = rgb[i] * L * 1.12 + WARM[i] * hot + shine;
    }
    [above, row] = [row, above];
  };
  const slice = () => {
    if (stopped) return;
    const until = performance.now() + 6;
    while (y < H && performance.now() < until) { line(); y++; }
    if (y < H) { timer = window.setTimeout(slice); return; }
    g.putImageData(im, 0, 0);
    done(made);
  };
  timer = window.setTimeout(slice);
  return () => { stopped = true; clearTimeout(timer); };
}
