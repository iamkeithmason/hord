// Searching pictures by colour (HORD-131; Keith, 23 Dec 2026, expected "Yellow" to find yellow pictures). Hopper measures
// each picture's main colours, with how much of the picture each one covers. Here a colour word becomes a region of OKLCH
// (lightness, strength, hue), which follows the eye better than RGB does, and a picture scores the share inside it.

export type Swatch = { hex: string; share: number };
type Lch = { l: number; c: number; h: number };

export function lch(hex: string): Lch | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  const [r, g, b] = m.slice(1).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const x = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const y = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const z = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * x - 2.428592205 * y + 0.4505937099 * z, B = 0.0259040371 * x + 0.7827717662 * y - 0.808675766 * z;
  return { l: 0.2104542553 * x + 0.793617785 * y - 0.0040720468 * z, c: Math.hypot(A, B), h: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360 };
}

const hue = (h: number, from: number, to: number) => from <= to ? h >= from && h < to : h >= from || h < to;
const IS: Record<string, (x: Lch) => boolean> = {
  red: ({ l, c, h }) => hue(h, 8, 42) && c >= 0.1 && l < 0.7,
  orange: ({ l, c, h }) => hue(h, 42, 80) && c >= 0.11 && l >= 0.55,
  yellow: ({ l, c, h }) => hue(h, 80, 118) && c >= 0.09 && l >= 0.65,
  gold: ({ l, c, h }) => hue(h, 68, 100) && c >= 0.08 && l >= 0.55 && l < 0.9,
  green: ({ c, h, l }) => hue(h, 118, 170) && c >= 0.04 && l >= 0.15,
  teal: ({ c, h, l }) => hue(h, 170, 225) && c >= 0.035 && l >= 0.2,
  blue: ({ c, h, l }) => hue(h, 220, 285) && c >= 0.045 && l >= 0.2,
  navy: ({ c, h, l }) => hue(h, 235, 290) && c >= 0.03 && l < 0.38,
  purple: ({ c, h, l }) => hue(h, 285, 335) && c >= 0.045 && l >= 0.15,
  pink: ({ l, c, h }) => (hue(h, 335, 30) && c >= 0.045 && l >= 0.7) || (hue(h, 335, 8) && c >= 0.1 && l >= 0.5),
  brown: ({ l, c, h }) => hue(h, 30, 95) && c >= 0.03 && c < 0.12 && l >= 0.22 && l < 0.6,
  cream: ({ l, c, h }) => hue(h, 55, 115) && c >= 0.012 && c < 0.075 && l >= 0.84,
  black: ({ l, c }) => l < 0.24 && c < 0.04,
  white: ({ l, c }) => l >= 0.95 && c < 0.02,
  grey: ({ l, c }) => c < 0.02 && l >= 0.3 && l < 0.92,
};
const ALSO: Record<string, string> = {
  gray: "grey", violet: "purple", lilac: "purple", lavender: "purple", turquoise: "teal", cyan: "teal", golden: "gold",
  beige: "cream", ivory: "cream", crimson: "red", scarlet: "red", amber: "orange",
};

/** The colour a word names, or null. "Yellow", "yellows" and "gray" all count. */
export function colourOf(word: string): string | null {
  const w = word.toLowerCase();
  for (const x of [w, w.replace(/s$/, "")]) { const c = ALSO[x] ?? x; if (Object.hasOwn(IS, c)) return c; }
  return null;
}

/** Of 100, how much of the picture the colour covers. */
export function colourShare(colour: string, palette: unknown): number {
  if (!Array.isArray(palette)) return 0;
  return palette.reduce((n: number, s: Partial<Swatch>) => {
    const x = typeof s?.hex === "string" ? lch(s.hex) : null;
    return x && IS[colour](x) ? n + (Number(s.share) || 0) : n;
  }, 0);
}

const LEAST = 4; // less than this of a picture is a speck, not its colour

/** How well a picture's palette holds every colour asked for: the smallest share among them, or 0 when one is missing. */
export function paletteScore(colours: string[], palette: unknown): number {
  const least = Math.min(...colours.map((c) => colourShare(c, palette)));
  return least >= LEAST ? least : 0;
}
