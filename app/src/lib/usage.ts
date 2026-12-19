// HORD-122 (Keith, 19 Dec 2026): how Hord is used, to inform what to build next. Names and ids only: which screen,
// which control (its id or class in the code), how many search results and how long the query was, which kind of
// error. Never a title, a body, a search's words or a value. Lines wait on the device and go in batches.
const KEY = "hord-usage-q", MAX = 300, EVERY_MS = 20000;
export type UsageLine = { event: string; at: string; collection_id?: string; record_id?: string; detail?: Record<string, string | number | boolean> };

let send: ((b: { device: string; session: string; events: UsageLine[] }) => Promise<unknown>) | null = null;
let sending = false;
const isTest = typeof window !== "undefined" && !!window.__HORD_TEST__;

const session = (() => {
  try {
    let s = sessionStorage.getItem("hord-session");
    if (!s) { s = Math.random().toString(36).slice(2, 12); sessionStorage.setItem("hord-session", s); }
    return s;
  } catch { return "nostore"; }
})();
const device = () => (matchMedia("(max-width: 700px)").matches ? "phone" : "computer");

function queue(): UsageLine[] { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } }
function save(q: UsageLine[]) { try { localStorage.setItem(KEY, JSON.stringify(q.slice(-MAX))); } catch { /* full: drop */ } }

export function track(event: string, detail?: UsageLine["detail"], ids?: { collection_id?: string | null; record_id?: string | null }) {
  const line: UsageLine = { event, at: new Date().toISOString(), ...(detail ? { detail } : {}) };
  if (ids?.collection_id) line.collection_id = ids.collection_id;
  if (ids?.record_id) line.record_id = ids.record_id;
  if (isTest) { ((window as any).__HORD_USAGE__ ??= []).push(line); return; } // tests read it; nothing is sent
  const q = queue(); q.push(line); save(q);
}

export async function flush() {
  if (isTest || sending || !send || navigator.onLine === false) return;
  const q = queue();
  if (!q.length) return;
  const batch = q.slice(0, 100);
  sending = true;
  try {
    await send({ device: device(), session, events: batch });
    save(queue().slice(batch.length));
  } catch { /* kept for the next try */ }
  finally { sending = false; }
}

// The api module hands over its sender, so this file needs no import of it (api tracks searches through track()).
export function startUsage(sender: typeof send) {
  if (send) { send = sender; return; }
  send = sender;
  if (!isTest) {
    setInterval(flush, EVERY_MS);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  }
  // A press on any control names it by its id, or else by its first class: both are names from the code.
  document.addEventListener("click", (e) => {
    const el = (e.target as Element)?.closest?.("button, a, [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=tab], [role=option], label, input[type=checkbox], summary");
    if (!el) return;
    track("click", { id: controlName(el) });
  }, { capture: true });
}

const UUIDISH = /[0-9a-f]{8}-|[0-9]{3,}/i;
export function controlName(el: Element): string {
  const id = el.id;
  if (id && /^[a-z][a-z0-9_-]{0,38}$/i.test(id) && !UUIDISH.test(id)) return id;
  const cls = [...el.classList].find((c) => /^[a-z][a-z0-9-]{1,30}$/.test(c)) ?? "";
  const role = el.getAttribute("role");
  return `${el.tagName.toLowerCase()}${cls ? "." + cls : ""}${role ? `[${role}]` : ""}`.slice(0, 40);
}
