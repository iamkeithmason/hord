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

/** HORD-108: the article clipper. On any article it takes the article's own HTML (the <article>, the schema.org
 * articleBody, or <main>), drops scripts, menus, forms and asides, makes its links and pictures full addresses, and
 * opens a New row in the Reading library. The text travels in the address's #fragment, which browsers never send to
 * a server: Hord turns it into markdown in the page, and nothing is kept until Keith presses Keep. */
export function articleCode(origin: string, slug: string) {
  const js = `(()=>{const d=document,q=s=>d.querySelector(s),m=n=>q('meta[property="'+n+'"],meta[name="'+n+'"]')?.content;
let title,author;
for(const s of d.querySelectorAll('script[type="application/ld+json"]')){try{const j=JSON.parse(s.textContent);
for(const x of [].concat(j,j&&j['@graph']||[]).flat()){if(!x||!/Article|Posting|Blog/.test([].concat(x['@type']).join()))continue;
title=title||x.headline||x.name;const a=[].concat(x.author||[])[0];author=author||(a&&(typeof a==='string'?a:a.name));}}catch(e){}}
title=title||m('og:title')||q('h1')?.textContent||d.title;author=author||m('author')||m('article:author')||m('parsely-author');
if(author&&/^https?:/.test(author))author='';
const len=e=>(e.innerText||'').length;const cands=[...d.querySelectorAll('[itemprop=articleBody],article,main,[role=main]')];
let root=cands.sort((a,b)=>len(b)-len(a))[0]||d.body;root=root.cloneNode(true);
root.querySelectorAll('script,style,noscript,template,nav,aside,form,button,iframe,svg,dialog,[hidden],[aria-hidden=true]').forEach(e=>e.remove());
root.querySelectorAll('img').forEach(i=>{const s=i.getAttribute('data-src')||i.getAttribute('src');if(s)try{i.setAttribute('src',new URL(s,location.href).href)}catch(e){}});
root.querySelectorAll('a[href]').forEach(a=>{try{a.setAttribute('href',new URL(a.getAttribute('href'),location.href).href)}catch(e){}});
let h=root.innerHTML;if(h.length>400000)h=h.slice(0,400000);
const link=q('link[rel=canonical]')?.href||location.href;
const u=new URL(${JSON.stringify(origin + "/r/new")});const a=u.searchParams;a.set('in',${JSON.stringify(slug)});
if(title)a.set('title',String(title).trim().slice(0,300));if(author)a.set('author',String(author).trim().slice(0,200));
a.set('kind','Article');a.set('source',link);
const t=new Date();a.set('saved',t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0'));
u.hash='clip='+encodeURIComponent(h);
if(!window.open(u.href,'_blank'))location.href=u.href;})()`;
  return "javascript:" + encodeURIComponent(js.replace(/\n/g, ""));
}

/** The article text the clipper put in the address's #fragment, as markdown, or null. */
export function clippedText(hash: string, toMarkdown: (html: string) => string): string | null {
  if (!hash.startsWith("#clip=")) return null;
  try { return toMarkdown(decodeURIComponent(hash.slice(6))) || null; } catch { return null; }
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

// HORD-135: a link shared from the phone's share sheet. The title fills the row's title; the link fills the table's
// first link column, or opens the row's text when the table has none, so nothing shared is lost.
export function sharedFill(col: Collection, params: URLSearchParams): (Pick<Rec, "title" | "properties"> & { body: string }) | null {
  const title = (params.get("title") ?? "").trim(), link = (params.get("link") ?? "").trim();
  if (!title && !link) return null;
  const urlCol = /^https?:\/\//i.test(link) ? col.schema.find((x) => x.type === "url") : undefined;
  const properties: Record<string, unknown> = urlCol ? { [urlCol.name]: link } : {};
  // The picture and price Hord read from the page, into the first picture column and a number column called Price.
  const image = (params.get("image") ?? "").trim(), price = Number(params.get("price"));
  const imgCol = /^https?:\/\//i.test(image) ? col.schema.find((x) => x.type === "image") : undefined;
  if (imgCol) properties[imgCol.name] = image;
  const priceCol = params.get("price") && Number.isFinite(price) ? col.schema.find((x) => x.type === "number" && /^price$/i.test(x.key) || x.type === "number" && /^price$/i.test(x.name)) : undefined;
  if (priceCol) properties[priceCol.name] = price;
  return { title, properties, body: link && !urlCol ? `${link}\n` : "" };
}
