// HORD-70 (Keith's call, 14 Dec): a bookmarklet, not an extension. On a shop page it reads the item's name, price,
// picture and link in the browser, from the page's own product data first (schema.org JSON-LD, then the og: and
// product: tags, then itemprop), and opens Hord's New row for the Gift wishlist filled in, for Keith to check and keep.
// Nothing leaves the page but those four values, in the address of the new tab. No token, no server call.
import type { Collection, Rec } from "./types";

/** The bookmarklet's code, as plain JavaScript (not compiled), so what Keith drags is exactly what runs. */
export function clipperCode(origin: string, slug: string) {
  const js = `(()=>{const d=document,q=s=>d.querySelector(s),m=n=>q('meta[property="'+n+'"],meta[name="'+n+'"]')?.content;
let name,price,img;
for(const s of d.querySelectorAll('script[type="application/ld+json"]')){try{const j=JSON.parse(s.textContent);
for(const x of [].concat(j,j&&j['@graph']||[]).flat()){if(!x||![].concat(x['@type']).includes('Product'))continue;
name=name||x.name;const o=[].concat(x.offers||[])[0]||{};const p=o.price??o.lowPrice??(o.priceSpecification||{}).price;if(price==null&&p!=null)price=p;
let i=[].concat(x.image||[])[0];if(i&&typeof i==='object')i=i.url||i.contentUrl;img=img||i;}}catch(e){}}
name=name||m('og:title')||m('twitter:title')||d.title;
const ip=q('[itemprop=price]');if(price==null)price=m('product:price:amount')||m('og:price:amount')||(ip&&(ip.getAttribute('content')||ip.textContent));
img=img||m('og:image')||m('og:image:secure_url')||m('twitter:image');
let n=String(price??'').replace(/[^0-9.,]/g,'');if(/,\\d{2}$/.test(n))n=n.replace(/\\./g,'').replace(',','.');else n=n.replace(/,/g,'');
const link=q('link[rel=canonical]')?.href||location.href;
const u=new URL(${JSON.stringify(origin + "/r/new")});const a=u.searchParams;a.set('in',${JSON.stringify(slug)});
if(name)a.set('title',String(name).trim().slice(0,300));if(n&&isFinite(+n))a.set('price',String(+n));a.set('link',link);
if(img)try{a.set('image',new URL(img,location.href).href)}catch(e){}
const t=new Date();a.set('added',t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0'));
if(!window.open(u.href,'_blank'))location.href=u.href;})()`;
  return "javascript:" + encodeURIComponent(js.replace(/\n/g, ""));
}

/** A new row's values from the address the bookmarklet opens: each one matched to a property by key or name. */
export function prefill(col: Collection, params: URLSearchParams): Pick<Rec, "title" | "properties"> | null {
  let title = "", any = false;
  const properties: Record<string, unknown> = {};
  for (const [k, raw] of params) {
    if (k === "in") continue;
    const want = k.toLowerCase(), v = raw.trim();
    const p = col.schema.find((x) => x.key.toLowerCase() === want || x.name.toLowerCase() === want);
    if (!p || !v) continue;
    if (p.type === "title") { title = v; any = true; continue; }
    let out: unknown;
    if (p.type === "number") { const n = Number(v); if (Number.isFinite(n)) out = n; }
    else if (p.type === "url" || p.type === "image") { if (/^https?:\/\//i.test(v)) out = v; }
    else if (p.type === "text") out = v;
    else if (p.type === "date") { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) out = v; }
    else if (p.type === "select" || p.type === "status") out = p.options?.find((o) => o.name.toLowerCase() === v.toLowerCase())?.name;
    if (out !== undefined) { properties[p.name] = out; any = true; }
  }
  return any ? { title, properties } : null;
}
