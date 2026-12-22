// HORD-67: every Kindle highlight in one go. Amazon has no export for the whole library, only its notebook page, which
// shows one book at a time. The reader is a bookmarklet that runs on that page, signed in as Keith: it asks Amazon for
// each book's highlights in turn, then hands the lot to Hord's Kindle page in the browser, or saves them as a file.
// It sends nothing anywhere else, and Hord writes nothing until Keith presses Bring in.

export interface Mark { loc: number | null; page?: string; colour?: string; text?: string; note?: string }
export interface KindleBook { asin: string; title: string; author?: string; cover?: string; marks: Mark[] }
export interface KindleRead { hord: "kindle"; v: 1; books: KindleBook[]; failed: string[]; held: number; partial?: boolean }

/** The reader's code, as plain JavaScript (not compiled), so what Keith keeps as a bookmark is exactly what runs.
 * wait is the pause between requests to Amazon, in milliseconds. */
export function readerCode(origin: string, wait = 250) {
  const js = `(async()=>{const O=${JSON.stringify(origin)},W=${wait},d=document;
if(!/^read\\.amazon\\./.test(location.hostname)||!/notebook/.test(location.pathname)){alert('Open your Kindle notebook first (read.amazon.co.uk/notebook), then press this again.');return;}
if(d.getElementById('hord-reader'))return;
const el=(t,s,x)=>{const e=d.createElement(t);e.style.cssText=s;if(x)e.textContent=x;return e;};
const box=el('div','position:fixed;z-index:2147483647;left:16px;right:16px;bottom:16px;max-width:420px;margin:0 auto;padding:20px;border-radius:12px;background:#fbfaf6;color:#2b2420;font:16px/1.45 system-ui,sans-serif;box-shadow:0 8px 40px rgba(0,0,0,.35)');box.id='hord-reader';
const msg=el('div','margin:0 0 4px','Finding your books…');msg.id='hord-reader-msg';msg.setAttribute('role','status');const row=el('div','display:flex;flex-wrap:wrap;gap:8px;margin-top:12px');box.append(msg,row);d.body.append(box);
const btn=(id,x,main,f)=>{const b=el('button','min-height:44px;padding:0 16px;border-radius:8px;border:0;cursor:pointer;font:600 16px system-ui,sans-serif;'+(main?'background:#7a1f2b;color:#fff':'background:#ece7db;color:#2b2420'),x);b.id=id;b.type='button';b.onclick=f;row.append(b);return b;};
const nap=t=>new Promise(r=>setTimeout(r,t));
let stop=false;btn('hord-reader-stop','Stop',false,()=>{stop=true;});
const get=async u=>{for(let i=0;;i++){try{const r=await fetch(u,{credentials:'include'});if(/\\/ap\\/signin/.test(r.url))throw Object.assign(new Error('signin'),{signin:true});if(!r.ok)throw new Error(r.status);return new DOMParser().parseFromString(await r.text(),'text/html');}catch(e){if(e.signin||i>2)throw e;await nap(W*4*(i+1));}}};
const val=(r,s)=>{const e=r.querySelector(s);return e?(e.value||e.getAttribute('value')||e.textContent||'').trim():'';};
const enc=t=>{try{t=decodeURIComponent(t);}catch(e){}return encodeURIComponent(t);};
const words=e=>{if(!e)return '';const c=e.cloneNode(true);c.querySelectorAll('br').forEach(b=>b.replaceWith('\\n'));return c.textContent.trim();};
const out={hord:'kindle',v:1,books:[],failed:[],held:0};
try{
const books=new Map(),shelf=r=>{let n=0;r.querySelectorAll('.kp-notebook-library-each-book').forEach(b=>{if(!b.id||books.has(b.id))return;n++;
books.set(b.id,{asin:b.id,title:words(b.querySelector('h2')),author:words(b.querySelector('p')).replace(/^[^:]{1,12}:\\s*/,''),cover:(b.querySelector('img')||{}).src||'',marks:[]});});return n;};
shelf(d);let p=await get('/notebook'),t='';shelf(p);
for(let k=0;k<200&&!stop;k++){const next=val(p,'.kp-notebook-library-next-page-start');if(!next||next===t)break;t=next;p=await get('/notebook?library=list&token='+enc(next));if(!shelf(p)){out.partial=true;break;}msg.textContent='Finding your books… '+books.size;await nap(W);}
if(!books.size){msg.textContent='No books with highlights here. If you are signed in, try read.amazon.com/notebook instead: Amazon keeps highlights with the shop you buy from.';row.textContent='';btn('hord-reader-close','Close',false,()=>box.remove());return;}
let i=0,total=0;
for(const b of books.values()){if(stop){out.partial=true;break;}i++;msg.textContent='Reading book '+i+' of '+books.size+': '+b.title.slice(0,60)+' ('+total+' highlights so far)';
try{let tok='',lim='';const seen=new Set();
for(let k=0;k<500;k++){const r=await get('/notebook?asin='+encodeURIComponent(b.asin)+(tok?'&token='+enc(tok):'')+'&contentLimitState='+(lim?enc(lim):'')+'&');
const rows=new Set([...r.querySelectorAll('[id="highlight"],[id="note"]')].map(e=>e.closest('.a-row.a-spacing-base')||e.parentElement));
for(const x of rows){const text=words(x.querySelector('[id="highlight"]')),note=words(x.querySelector('[id="note"]')),head=words(x.querySelector('[id="annotationHighlightHeader"]'))||words(x.querySelector('[id="annotationNoteHeader"]'));
if(!text&&!note){if(x.querySelector('[id="highlight"]')&&head)out.held++;continue;}
const loc=parseInt(val(x,'[id="kp-annotation-location"]').replace(/[^0-9]/g,''),10),pg=/page\\s*:?\\s*([\\divxlc,]+)/i.exec(head),col=/^(\\w+) highlight/i.exec(head);
b.marks.push({loc:isNaN(loc)?null:loc,page:pg?pg[1].replace(/,/g,''):'',colour:col?col[1]:'',text:text,note:note});total++;}
const next=val(r,'.kp-notebook-annotations-next-page-start');lim=val(r,'.kp-notebook-content-limit-state');if(!next||seen.has(next))break;seen.add(next);tok=next;await nap(W);}
}catch(e){if(e.signin)throw e;total-=b.marks.length;b.marks=[];out.failed.push(b.title);}
if(b.marks.length)out.books.push(b);await nap(W);}
const N=(n,w)=>n.toLocaleString()+' '+w+(n===1?'':'s');const say=N(total,'highlight')+' from '+N(out.books.length,'book')+'.'+(out.failed.length?' '+N(out.failed.length,'book')+' would not open.':'');
msg.textContent='Read '+say+' Hand them to Hord to check before anything is kept.';row.textContent='';
let win=null;addEventListener('message',e=>{if(e.origin===O&&e.data==='hord-kindle-ready'&&win&&e.source===win){win.postMessage(out,O);msg.textContent='Handed over. Finish in the Hord tab.';}});
btn('hord-reader-send','Send to Hord',true,()=>{win=open(O+'/kindle','_blank');setTimeout(()=>{if(!/^Handed/.test(msg.textContent))msg.textContent='If the Hord tab still shows its first page, save a file here and choose it there.';},8000);});
btn('hord-reader-file','Save a file',false,()=>{const a=el('a','');a.href=URL.createObjectURL(new Blob([JSON.stringify(out)],{type:'application/json'}));a.download='kindle-highlights.json';d.body.append(a);a.click();a.remove();});
btn('hord-reader-close','Close',false,()=>box.remove());
}catch(e){msg.textContent=e.signin?'Amazon wants you to sign in again. Reload this page, sign in, then press the bookmark once more.':'Amazon stopped answering, so nothing was read. Wait a few minutes, reload the page and try again.';row.textContent='';btn('hord-reader-close','Close',false,()=>box.remove());}
})()`;
  return "javascript:" + encodeURIComponent(js.replace(/\n/g, ""));
}

/** Only Amazon's own reading site may hand highlights over. */
export const fromAmazon = (origin: string) => /^https:\/\/read\.amazon\.(com|ca|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(origin);

/** What the reader sent or saved, or null when it's something else. */
export function readKindle(data: any): KindleRead | null {
  if (!data || data.hord !== "kindle" || !Array.isArray(data.books)) return null;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const books = data.books.map((b: any): KindleBook => ({ asin: s(b?.asin), title: s(b?.title), author: s(b?.author), cover: s(b?.cover),
    marks: (Array.isArray(b?.marks) ? b.marks : []).map((m: any): Mark => ({ loc: Number.isSafeInteger(m?.loc) ? m.loc : null, page: s(m?.page), colour: s(m?.colour), text: s(m?.text), note: s(m?.note) })) }))
    .filter((b: KindleBook) => b.asin && b.title && b.marks.length);
  return { hord: "kindle", v: 1, books, failed: Array.isArray(data.failed) ? data.failed.map(s).filter(Boolean) : [], held: Number(data.held) || 0, partial: !!data.partial };
}

/** The server takes 50 books and 400 highlights a call. A book with more goes over several calls. */
export function batches(books: KindleBook[], maxBooks = 50, maxMarks = 200): KindleBook[][] {
  const out: KindleBook[][] = [];
  let now: KindleBook[] = [], n = 0;
  const cut = () => { if (now.length) out.push(now); now = []; n = 0; };
  for (const b of books) for (let i = 0; i < b.marks.length; i += maxMarks) {
    const marks = b.marks.slice(i, i + maxMarks);
    if (now.length >= maxBooks || n + marks.length > maxMarks) cut();
    now.push({ ...b, marks }); n += marks.length;
  }
  cut();
  return out;
}
