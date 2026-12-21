// A picture for a row from its link (16 Dec 2026): read the shop page's own product picture (og:image and friends)
// and keep only its web address. Hord never copies the file, so Supabase egress stays as it was: the app hotlinks
// the shop's image. No model calls; plain HTML reading.

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const PAGE_BYTES = 1_500_000; // enough for the <head> and the product's JSON-LD on every shop tried
const TIMEOUT_MS = 10_000;

export type ImageFind = { image: string } | { image: null; reason: string };

function decode(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/").replace(/&#47;/g, "/").replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

function absolute(src: string, base: string): string | null {
  try {
    const u = new URL(decode(src), base);
    return /^https?:$/.test(u.protocol) ? u.toString().replace(/^http:/, "https:") : null;
  } catch { return null; }
}

// Every attribute of each <meta>/<link> tag, so attribute order doesn't matter.
function tags(html: string, name: "meta" | "link") {
  const out: Record<string, string>[] = [];
  const re = new RegExp(`<${name}\\b([^>]*)>`, "gi");
  for (const m of html.matchAll(re)) {
    const attrs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([a-zA-Z:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs[a[1].toLowerCase()] = a[3] ?? a[4] ?? a[5] ?? "";
    }
    out.push(attrs);
  }
  return out;
}

function jsonLdImage(html: string): string | null {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack: unknown[] = [data];
    while (stack.length) {
      const n = stack.pop();
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (!n || typeof n !== "object") continue;
      const o = n as Record<string, unknown>;
      const type = String(o["@type"] ?? "");
      if (/Product|Book|ProductGroup/i.test(type) && o.image) {
        const img = Array.isArray(o.image) ? o.image[0] : o.image;
        const url = typeof img === "string" ? img : (img as any)?.url ?? (img as any)?.contentUrl;
        if (typeof url === "string" && url) return url;
      }
      if (o["@graph"]) stack.push(o["@graph"]);
    }
  }
  return null;
}

// The page's own choice of picture, best first: the product in JSON-LD, og:image, twitter:image, image_src,
// then Amazon's main product image.
export function imageFromHtml(html: string, pageUrl: string): string | null {
  const metas = tags(html, "meta");
  const meta = (...keys: string[]) => {
    for (const k of keys) {
      const t = metas.find((m) => (m.property ?? m.name ?? m.itemprop ?? "").toLowerCase() === k && m.content);
      if (t) return t.content;
    }
    return null;
  };
  const amazonMain = html.match(/id="landingImage"[^>]*data-old-hires="([^"]+)"/)?.[1]
    ?? html.match(/id="(?:landingImage|imgBlkFront|ebooksImgBlkFront)"[^>]*src="(https:[^"]+)"/)?.[1]
    ?? html.match(/"hiRes":"(https:[^"]+)"/)?.[1];
  const link = tags(html, "link").find((l) => (l.rel ?? "").toLowerCase() === "image_src" && l.href)?.href;
  const candidates = [jsonLdImage(html), meta("og:image:secure_url", "og:image", "og:image:url"), meta("twitter:image", "twitter:image:src"),
    meta("image"), link, amazonMain];
  const page = absolute(pageUrl, pageUrl);
  for (const c of candidates) {
    if (!c) continue;
    const abs = absolute(c, pageUrl);
    if (!abs || abs === page) continue; // some shops name the page itself as its picture
    if (!/\.svg(\?|$)/i.test(abs) && !/logo|favicon|placeholder/i.test(abs)) return abs;
  }
  return null;
}

// A search, category or home page shows many things, so its picture is a banner or a logo, not the item.
export function notOneItem(link: string): string | null {
  let u: URL;
  try { u = new URL(link); } catch { return "the link isn't a web address"; }
  const p = u.pathname.replace(/\/+$/, "");
  if (!p) return "the link is a shop's home page, not one item";
  if (/\/(search|s)$/i.test(p) || u.searchParams.has("k") || u.searchParams.has("text") || u.searchParams.has("q")) return "the link is a search page, not one item";
  if (/\/collections\/[^/]+$/i.test(p) && !/\/products\//i.test(p)) return "the link is a category page, not one item";
  if (/(sketchbooks-pads|watercolour-pads-books)$/i.test(p)) return "the link is a category page, not one item";
  return null;
}

// Amazon's ASIN from a product link. Amazon usually refuses server requests, but its image server answers by ASIN.
export function amazonAsin(link: string): string | null {
  try {
    const u = new URL(link);
    if (!/(^|\.)amazon\.[a-z.]+$/i.test(u.hostname)) return null;
    return u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|d)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1]?.toUpperCase() ?? null;
  } catch { return null; }
}

async function realImage(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    const type = r.headers.get("content-type") ?? "";
    const buf = r.ok ? await r.arrayBuffer() : new ArrayBuffer(0);
    return r.ok && type.startsWith("image/") && buf.byteLength > 1000; // Amazon's "no image" answer is a 43-byte gif
  } catch { return false; }
}

// A book's ISBN-13 in its link (Wordery, World of Books, Osprey and others put it there).
export function isbnIn(link: string): string | null {
  return link.match(/(?:^|[^\d])(97[89]\d{10})(?:[^\d]|$)/)?.[1] ?? null;
}

async function amazonImage(asin: string): Promise<string | null> {
  const byAsin = `https://images-na.ssl-images-amazon.com/images/P/${asin}.01._SCLZZZZZZZ_.jpg`;
  if (await realImage(byAsin)) return byAsin;
  if (/^\d{9}[\dX]$/.test(asin)) { // a book: its ISBN-10 is its ASIN
    const cover = `https://covers.openlibrary.org/b/isbn/${asin}-L.jpg?default=false`;
    if (await realImage(cover)) return cover;
  }
  return null;
}

async function readPage(link: string): Promise<{ html: string; url: string; status: number }> {
  const r = await fetch(link, {
    headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml", "accept-language": "en-GB,en;q=0.9" },
    redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.body) return { html: "", url: r.url || link, status: r.status };
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let html = "", n = 0;
  while (n < PAGE_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    html += dec.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return { html, url: r.url || link, status: r.status };
}

// The picture for one link, or why there isn't one.
export async function imageForLink(link: string): Promise<ImageFind> {
  const listing = notOneItem(link);
  if (listing) return { image: null, reason: listing };
  let page: { html: string; url: string; status: number } | null = null;
  let failed = "";
  try { page = await readPage(link); } catch (e) { failed = e instanceof DOMException && e.name === "TimeoutError" ? "the shop took too long to answer" : "the shop's page couldn't be reached"; }
  if (page && page.status < 400) {
    const img = imageFromHtml(page.html, page.url);
    if (img) return { image: img };
  }
  const asin = amazonAsin(page?.url ?? link) ?? amazonAsin(link);
  if (asin) {
    const img = await amazonImage(asin);
    if (img) return { image: img };
  }
  const isbn = isbnIn(link);
  if (isbn) { // a bookshop that refused us: Open Library has most covers by ISBN
    const cover = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
    if (await realImage(cover)) return { image: cover };
  }
  if (failed) return { image: null, reason: failed };
  if (page && page.status >= 400) return { image: null, reason: `the shop refused the request (${page.status})` };
  return { image: null, reason: "the page names no product picture" };
}

// Which columns hold the link and the picture: the first link column and the first picture column.
export function linkAndImageKeys(schema: { key: string; type: string }[]): { link: string; image: string } | null {
  const link = schema.find((p) => p.type === "url")?.key;
  const image = schema.find((p) => p.type === "image")?.key;
  return link && image ? { link, image } : null;
}

// HORD-135 follow-up (Keith, 21 Dec): a link shared from the phone gets its price as well as its picture. The page's
// own figure, best first: the product's offer in JSON-LD, the price meta tags, an itemprop price, then Amazon's own
// price fields. Returns a plain number (pounds, as written), or null.
export function priceFromHtml(html: string): number | null {
  const num = (raw: unknown): number | null => {
    let n = String(raw ?? "").replace(/[^0-9.,]/g, "");
    if (!n) return null;
    n = /,\d{2}$/.test(n) ? n.replace(/\./g, "").replace(",", ".") : n.replace(/,/g, "");
    const v = Number(n);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const stack: unknown[] = [data];
    while (stack.length) {
      const n = stack.pop();
      if (Array.isArray(n)) { stack.push(...n); continue; }
      if (!n || typeof n !== "object") continue;
      const o = n as Record<string, any>;
      if (/Product|Book|ProductGroup/i.test(String(o["@type"] ?? "")) && o.offers) {
        const offer = [].concat(o.offers)[0] as any;
        const v = num(offer?.price ?? offer?.lowPrice ?? offer?.priceSpecification?.price);
        if (v != null) return v;
      }
      if (o["@graph"]) stack.push(o["@graph"]);
    }
  }
  const metas = tags(html, "meta");
  for (const k of ["product:price:amount", "og:price:amount"]) {
    const t = metas.find((m) => (m.property ?? m.name ?? "").toLowerCase() === k && m.content);
    const v = t && num(t.content);
    if (v != null) return v;
  }
  const ip = html.match(/itemprop=["']price["'][^>]*content=["']([^"']+)["']/i)?.[1];
  if (ip && num(ip) != null) return num(ip);
  // Amazon: the buy box's figures, in the order the page states them.
  const amazon = html.match(/"priceAmount"\s*:\s*([0-9.]+)/)?.[1]
    ?? html.match(/id="corePrice[^"]*"[\s\S]{0,2000}?class="a-offscreen">([^<]+)</)?.[1]
    ?? html.match(/class="a-price[^"]*"[^>]*>\s*<span class="a-offscreen">([^<]+)</)?.[1];
  return amazon ? num(amazon) : null;
}

// A shared link's picture and price, read once, for the New row before it is kept.
export async function linkFacts(link: string): Promise<{ image: string | null; price: number | null }> {
  if (notOneItem(link)) return { image: null, price: null };
  let page: { html: string; url: string; status: number } | null = null;
  try { page = await readPage(link); } catch { /* the shop didn't answer */ }
  const ok = page && page.status < 400;
  let image = ok ? imageFromHtml(page!.html, page!.url) : null;
  const price = ok ? priceFromHtml(page!.html) : null;
  if (!image) { const asin = amazonAsin(page?.url ?? link) ?? amazonAsin(link); if (asin) image = await amazonImage(asin); }
  return { image, price };
}
