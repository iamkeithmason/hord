// Hord app, v1 (session 3, 9 Dec 2026). Plain JS, no build step. Talks only to the hord-api edge function.
// Owner-only sign-in by emailed code (Supabase Auth, shared with Hopper). Tests swap the API for a fake
// through window.__HORD_TEST__ (tests/ui_check.py), which also skips Supabase entirely.

const SUPABASE_URL = "https://hhfjfbuiuhhdhwhfwlpv.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_GU1FVCM8tIsiGP8Zy_wZOQ_qac1hgnt"; // public by design
const API = `${SUPABASE_URL}/functions/v1/hord-api`;
const TEST = window.__HORD_TEST__ ?? null;
const HIDDEN_COLLECTIONS = new Set(["scratch"]); // test rows only
const PAGE = 100;

let sb = null;
const $ = (id) => document.getElementById(id);

// Element builder. Null, false and undefined children are dropped, so they never appear as text.
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
// App icons are plain Phosphor lines, as in Hopper (app/icons/ph, MIT). Identity lives in collection icons:
// the same Phosphor duotone drawing set like a stone, its light shape in garnet inside a gold wire.
const NS = "http://www.w3.org/2000/svg";
function icon(name) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("class", "ic"); s.setAttribute("aria-hidden", "true");
  const u = document.createElementNS(NS, "use"); u.setAttribute("href", `/icons/ph/${name}.svg#l`); s.append(u);
  return s;
}
function stone(name, cls = "") {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", "0 0 256 256"); s.setAttribute("class", `stone ${cls}`.trim()); s.setAttribute("aria-hidden", "true");
  for (const [layer, c] of [["f", "sf"], ["l", "sl"]]) {
    const u = document.createElementNS(NS, "use"); u.setAttribute("href", `/icons/ph/${name || "stack"}.svg#${layer}`); u.setAttribute("class", c); s.append(u);
  }
  return s;
}

const store = {
  get: (k) => { try { return localStorage.getItem(`hord.${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`hord.${k}`, v); } catch { /* private mode */ } },
};

let toastTimer = 0;
function toast(text) {
  const t = $("toast"); t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------- API ----------

class SignedOut extends Error {}

async function api(action, body = {}) {
  if (TEST) return TEST.api(action, structuredClone(body));
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new SignedOut();
  const r = await fetch(API, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}`, apikey: PUBLISHABLE_KEY },
    body: JSON.stringify({ action, ...body }),
  });
  const out = await r.json().catch(() => ({ error: `Hord answered ${r.status}.` }));
  if (r.status === 401) throw new SignedOut();
  if (r.status === 403) { await sb.auth.signOut({ scope: "local" }); showSignin("That account isn't Hord's owner. Sign in with the owner's email."); throw new Error(out.error); }
  if (!r.ok) throw new Error(out.error ?? `Hord answered ${r.status}.`);
  return out;
}

// ---------- Dates, in London ----------

function londonToday() {
  if (TEST?.today) return TEST.today;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}
const dayNum = (ymd) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5;
const isoDay = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(iso));
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Spans of a week or more are counted in weeks (Keith, 9 Dec 2026), then months past twelve weeks.
function span(days) {
  if (days < 7) return plural(days, "day");
  if (days < 84) return plural(Math.round(days / 7), "week");
  return plural(Math.round(days / 30.4), "month");
}
function duePhrase(due) {
  const d = dayNum(due) - dayNum(londonToday());
  if (d < 0) return { text: `${span(-d)} over`, over: true };
  if (d === 0) return { text: "due today", over: false };
  if (d === 1) return { text: "due tomorrow", over: false };
  const date = new Date(`${due}T12:00:00Z`);
  if (d <= 6) return { text: `due ${date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}`, over: false };
  const sameYear = due.slice(0, 4) === londonToday().slice(0, 4);
  return { text: `due ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" })}`, over: false };
}
function age(iso) {
  const n = dayNum(londonToday()) - dayNum(isoDay(iso));
  return n <= 0 ? "today" : span(n);
}
const longDate = (ymd) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const stamp = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

// ---------- State ----------

const S = {
  collections: [], col: null, views: [], view: null,
  rows: [], closed: null, closedTotal: 0, closedNext: null, showClosed: false,
};
const schema = () => S.col?.schema ?? [];
const propByKey = (k) => schema().find((p) => p.key === k);
const groupProp = () => propByKey(S.view?.config?.group_by) ?? schema().find((p) => p.type === "status");
const statusProp = () => schema().find((p) => p.type === "status");
const valueOf = (rec, p) => (p.type === "title" ? rec.title
  : p.type === "created_time" ? rec.created_at ?? rec.properties?.[p.name]
    : p.type === "last_edited_time" ? rec.updated_at ?? rec.properties?.[p.name] : rec.properties?.[p.name]);

// The stone's fill: solid in progress, pale to do, hollow waiting, a bare wire when closed.
function markOf(rec) {
  const sp = statusProp();
  if (!sp) return "";
  const name = rec.properties?.[sp.name];
  const opt = sp.options?.find((o) => o.name === name);
  if (!opt) return "todo";
  if (opt.mark) return opt.mark;
  if (opt.group === "complete") return "done";
  if (/^wait/i.test(opt.name)) return "hollow";
  return opt.group === "todo" ? "todo" : "";
}

// Monday clerk's ranking: rows due within 7 days (or overdue) first, soonest first; then oldest Last touched.
function rank(rows) {
  if (S.view?.config?.rank !== "clerk") return rows;
  const dueP = schema().find((p) => p.type === "date" && /^due/i.test(p.name));
  const soon = dayNum(londonToday()) + 7;
  const key = (r) => {
    const due = dueP ? r.properties?.[dueP.name] : null;
    return due && dayNum(due) <= soon ? [0, dayNum(due), r.updated_at] : [1, 0, r.updated_at];
  };
  return [...rows].sort((a, b) => {
    const x = key(a), y = key(b);
    return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
  });
}

function groups(rows) {
  const gp = groupProp();
  if (!gp) return [{ name: "All", rows }];
  const order = [...(S.view?.config?.group_order ?? [])];
  for (const o of gp.options ?? []) if (!order.includes(o.name)) order.push(o.name);
  const by = new Map(order.map((n) => [n, []]));
  const none = [];
  for (const r of rows) {
    const v = r.properties?.[gp.name];
    (by.get(v) ?? none).push(r);
  }
  const pinned = new Set(S.view?.config?.group_order ?? []);
  const out = order.filter((n) => by.get(n).length || pinned.has(n)).map((n) => ({ name: n, rows: rank(by.get(n)), wait: /^wait/i.test(n) }));
  if (none.length) out.push({ name: `No ${gp.name.toLowerCase()}`, rows: rank(none) });
  return out;
}

// ---------- Loading ----------

async function queryAll(filter, sort) {
  const rows = [];
  let offset = 0;
  for (let i = 0; i < 20; i++) {
    const r = await api("query", { collection: S.col.slug, ...(filter ? { filter } : {}), ...(sort ? { sort } : {}), limit: PAGE, offset });
    rows.push(...r.rows.map(withTimes));
    if (r.next_offset === undefined) break;
    offset = r.next_offset;
  }
  return rows;
}
// Query rows carry Parked on and Last touched under their display names; keep raw copies for sorting.
function withTimes(r) {
  const c = schema().find((p) => p.type === "created_time");
  const u = schema().find((p) => p.type === "last_edited_time");
  return { ...r, created_at: c ? r.properties[c.name] : r.created_at, updated_at: u ? r.properties[u.name] : r.updated_at };
}

const completeFilter = (inOrOut) => {
  const sp = statusProp();
  return sp ? [{ key: sp.key, op: inOrOut, value: "complete" }] : null;
};

async function loadCollection(slug) {
  const c = await api("collection", { collection: slug });
  S.col = c; S.views = c.views ?? [];
  const saved = store.get(`view.${c.slug}`);
  S.view = S.views.find((v) => v.id === saved) ?? S.views[0] ?? { name: "All", kind: "table", config: {} };
  S.closed = null; S.showClosed = false;
  store.set("collection", c.slug);
  renderHeader();
  await loadRows();
}

async function loadRows() {
  const main = $("main");
  if (!S.rows.length) main.replaceChildren(h("p", { class: "loading", text: "Fetching…" }));
  const cfg = S.view.config ?? {};
  S.rows = await queryAll(cfg.filter ?? null, cfg.sort ?? null);
  const hidesClosed = (cfg.filter ?? []).some((f) => f.op === "group_is_not" && f.value === "complete");
  if (hidesClosed) {
    const t = await api("query", { collection: S.col.slug, filter: completeFilter("group_is"), limit: 1 });
    S.closedTotal = t.total;
    if (S.showClosed) await loadClosed(true);
  } else S.closedTotal = 0;
  render();
}

async function loadClosed(fresh) {
  const updated = schema().find((p) => p.type === "last_edited_time");
  const offset = fresh || !S.closed ? 0 : S.closed.length;
  const r = await api("query", {
    collection: S.col.slug, filter: completeFilter("group_is"),
    ...(updated ? { sort: [{ key: updated.key, dir: "desc" }] } : {}), limit: PAGE, offset,
  });
  S.closed = [...(fresh || !S.closed ? [] : S.closed), ...r.rows.map(withTimes)];
  S.closedNext = r.next_offset ?? null;
}

// ---------- Rendering: header ----------

function renderHeader() {
  $("col-name").textContent = S.col.name;
  $("col-icon").replaceChildren(stone(S.col.icon));
  document.title = `${S.col.name} · Hord`;
  $("views").replaceChildren(...S.views.map((v) => h("button", {
    "aria-current": v === S.view ? "true" : "false",
    onclick: async () => { if (v === S.view) return; S.view = v; store.set(`view.${S.col.slug}`, v.id); renderHeader(); render(); await loadRows(); },
  }, icon(v.kind === "board" ? "kanban" : "table"), v.kind === "board" ? "Board" : "Table")));
  $("col-menu").replaceChildren(...S.collections.filter((c) => !HIDDEN_COLLECTIONS.has(c.slug)).map((c) => h("button", {
    role: "menuitem", onclick: () => { closeMenus(); if (c.slug !== S.col.slug) { S.rows = []; loadCollection(c.slug).catch(fail); } },
  }, h("span", { class: "mi" }, stone(c.icon), c.name), h("span", { class: "n", text: String(c.records) }))));
}

// ---------- Rendering: table and board ----------

// The table shows the view's columns, title first. Status stays in, even when grouped by it: its cell carries the stone.
const columns = () => (S.view.config?.columns ?? schema().map((p) => p.key)).map(propByKey)
  .filter((p) => p && p.type !== "title");

function cellText(rec, p) {
  const v = valueOf(rec, p);
  if (v === undefined || v === null || v === "") return { text: "" };
  if (p.type === "date") return duePhrase(v);
  if (p.type === "last_edited_time" || p.type === "created_time") return { text: age(v) };
  if (p.type === "number") return { text: String(v) };
  if (p.type === "url") { try { return { text: new URL(v).hostname }; } catch { return { text: v }; } }
  return { text: String(v) };
}

const gem = (mark) => h("span", { class: `gem ${mark}`, "aria-hidden": "true" });

function cellEl(rec, p) {
  if (p.type === "date") {
    const v = valueOf(rec, p);
    const c = v ? duePhrase(v) : { text: "" };
    return h("span", { class: `td${c.over ? " over" : ""}`, title: v ? longDate(v) : null, text: c.text.replace(/^due /, "") }); // the column head already says Due
  }
  if (p.type === "status") {
    const v = valueOf(rec, p);
    return h("span", { class: "td st" }, v ? gem(markOf(rec)) : null, v ?? "");
  }
  const c = cellText(rec, p);
  return h("span", { class: `td${c.over ? " over" : ""}`, title: p.type === "last_edited_time" ? (valueOf(rec, p) ? stamp(valueOf(rec, p)) : null) : null, text: c.text });
}

function rowEl(rec) {
  return h("a", { class: "tr", href: `/r/${rec.id}`, onclick: (e) => openFromList(e, rec.id) },
    h("span", { class: "td t" }, h("span", { class: "clamp", text: rec.title })),
    columns().map((p) => cellEl(rec, p)));
}

// A card: the title, then one quiet line of the selects, dates and age. The column already says the status.
function cardEl(rec) {
  const gp = groupProp();
  const parts = [];
  for (const p of schema()) {
    if (p === gp || p.type === "title" || !["select", "status", "date", "last_edited_time"].includes(p.type)) continue;
    if (S.view.config?.columns && !S.view.config.columns.includes(p.key) && p.type !== "last_edited_time") continue;
    const c = cellText(rec, p);
    if (c.text) parts.push(c.over ? h("span", { class: "over", text: c.text }) : c.text);
  }
  return h("a", { class: "card", href: `/r/${rec.id}`, onclick: (e) => openFromList(e, rec.id) },
    h("span", { class: "t", text: rec.title }),
    parts.length ? h("span", { class: "m" }, parts.flatMap((x, i) => (i ? [" · ", x] : [x]))) : null);
}

function openFromList(e, id) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
  e.preventDefault();
  openRecord(id, { push: true });
}

const groupHead = (g, tag = "div") => h(tag, { class: "gh" },
  g.mark !== undefined ? gem(g.mark) : null, h("h2", { text: g.name }), h("span", { class: "n", text: String(g.rows.length) }));

function markOfGroup(name) {
  const sp = statusProp(), gp = groupProp();
  if (!sp || gp !== sp) return undefined;
  return markOf({ properties: { [sp.name]: name } });
}

function table(gs) {
  const cols = columns();
  return h("div", { class: "grid-wrap" },
    h("div", { class: "grid", role: "table", "aria-label": S.col.name, style: `--nc:${cols.length}` },
      h("div", { class: "tr th", role: "row" }, h("span", { class: "td t", text: propByKey("title")?.name ?? "Title" }), cols.map((p) => h("span", { class: "td", text: p.name }))),
      gs.map((g) => h("section", { class: "grp", "aria-label": g.name },
        groupHead({ ...g, mark: markOfGroup(g.name) }),
        g.rows.length ? g.rows.map(rowEl) : h("p", { class: "empty", text: "Nothing here." })))));
}

function board(gs) {
  return h("div", { class: "board" },
    gs.map((g) => h("section", { class: "col", "aria-label": g.name },
      groupHead({ ...g, mark: markOfGroup(g.name) }),
      g.rows.length ? g.rows.map(cardEl) : h("p", { class: "empty", text: "Nothing here." }))));
}

function render() {
  if (!S.col) return;
  const isBoard = S.view.kind === "board";
  const gs = [...groups(S.rows), ...(S.showClosed && S.closed ? groupClosed() : [])];
  $("main").replaceChildren(...[
    !S.rows.length && !S.closedTotal ? h("p", { class: "empty", text: "Nothing kept here yet." }) : null,
    isBoard ? board(gs) : table(gs),
    S.closedTotal ? h("button", {
      class: "quiet closed-link",
      onclick: async () => { S.showClosed = !S.showClosed; if (S.showClosed && !S.closed) await loadClosed(true).catch(fail); render(); },
    }, S.showClosed ? "Hide closed" : `Closed (${S.closedTotal})`) : null,
    S.showClosed && S.closedNext ? h("button", { class: "quiet more", onclick: async () => { await loadClosed(false).catch(fail); render(); } }, "Show more closed") : null,
  ].filter(Boolean));
}
function groupClosed() {
  const sp = statusProp();
  const names = (sp?.options ?? []).filter((o) => o.group === "complete").map((o) => o.name);
  return names.map((n) => ({ name: n, rows: S.closed.filter((r) => r.properties?.[sp.name] === n) })).filter((g) => g.rows.length);
}

// ---------- Record sheet (autosave) ----------

const R = { id: null, rec: null, col: null, patch: null, timer: 0, saving: null, kept: false };

function grow(t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight + 2}px`; }

async function openRecord(id, { push } = {}) {
  if (push) history.pushState({ r: id }, "", `/r/${id}`);
  showSheet(h("p", { class: "loading", style: "padding:24px 16px", text: "Fetching…" }));
  try {
    const rec = await api("fetch", { id });
    let col = S.col;
    if (!col || col.slug !== rec.collection) {
      col = S.collections.find((c) => c.slug === rec.collection) ? await api("collection", { collection: rec.collection }) : null;
      if (!col) throw new Error("That record's collection isn't here.");
    }
    renderSheet(rec, col);
  } catch (e) {
    if (e instanceof SignedOut) return showSignin();
    showSheet(h("div", { class: "sheet-body" }, h("p", { class: "err", text: `Couldn't open that record: ${e.message}` })));
  }
}

function newRecord() {
  if (!S.col) return;
  history.pushState({ r: "new" }, "", "/r/new");
  const sp = statusProp();
  const first = sp?.options?.find((o) => o.group === "todo") ?? sp?.options?.[0];
  renderSheet({ id: null, collection: S.col.slug, title: "", properties: first ? { [sp.name]: first.name } : {}, body: "" }, S.col);
}

function showSheet(content) {
  const sh = $("sheet");
  sh.replaceChildren(h("div", { class: "sheet-bar" },
    h("button", { class: "icon-btn", "aria-label": "Close", onclick: () => closeSheet() }, icon(matchMedia("(min-width: 900px)").matches ? "x" : "arrow-left")),
    h("span", { class: "crumb" }, S.col ? stone(S.col.icon) : null, S.col?.name ?? ""),
    h("span", { class: "saved", id: "saved", role: "status" })), content);
  sh.hidden = false; $("scrim").hidden = false;
  document.body.style.overflow = "hidden";
}

function renderSheet(rec, col) {
  Object.assign(R, { id: rec.id, rec, col, patch: null });
  const props = col.schema.filter((p) => p.type !== "title");
  const title = h("textarea", {
    class: "title-in", id: "sheet-title", rows: "1", "aria-label": col.schema.find((p) => p.type === "title")?.name ?? "Title",
    placeholder: rec.id ? null : "What's worth keeping?",
    oninput: (e) => { grow(e.target); change("title", e.target.value, 1200); },
    onblur: () => flush(),
  });
  title.value = rec.title;
  const body = h("textarea", {
    class: "body-in", id: "body", placeholder: "Write in markdown",
    oninput: (e) => { grow(e.target); change("body", e.target.value, 1500); }, onblur: () => flush(),
  });
  body.value = rec.body ?? "";
  const sp = col.schema.find((p) => p.type === "status");
  const current = sp ? rec.properties?.[sp.name] : null;
  const isClosed = sp?.options?.find((o) => o.name === current)?.group === "complete";
  const closers = sp ? h("div", { class: "closers" },
    isClosed
      ? h("button", { onclick: () => setStatus(sp, (sp.options.find((o) => o.group === "todo") ?? sp.options[0]).name, "Reopened.") }, "Reopen")
      : sp.options.filter((o) => o.group === "complete").map((o, i) => h("button", {
        class: i === 0 ? "primary" : null, onclick: () => setStatus(sp, o.name, `Kept. Marked ${o.name}.`, true),
      }, o.name)),
  ) : null;
  showSheet(h("div", { class: "sheet-body" },
    title,
    h("div", { class: "props" }, props.map((p) => propEl(p, rec))),
    h("label", { for: "body" }, "Notes"),
    body,
    closers,
    rec.id ? null : h("p", { class: "note", text: "It's kept as soon as it has a name." }),
  ));
  for (const t of $("sheet").querySelectorAll("textarea")) grow(t);
  if (!rec.id) title.focus();
}

function propEl(p, rec) {
  const id = `p-${p.key}`;
  const v = valueOf(rec, p);
  const lab = h("label", { for: id, text: p.name });
  if (p.type === "created_time" || p.type === "last_edited_time") {
    return h("div", { class: "prop" }, h("span", { class: "k", text: p.name }), h("span", { class: "v", id, text: v ? stamp(v) : "when kept" }));
  }
  if (p.type === "select" || p.type === "status") {
    const sel = h("select", { id, onchange: (e) => change(`p.${p.key}`, e.target.value || null, 0) },
      p.type === "select" ? h("option", { value: "", text: "–" }) : null,
      (p.options ?? []).map((o) => h("option", { value: o.name, text: o.name })));
    sel.value = v ?? "";
    return h("div", { class: "prop" }, lab, sel);
  }
  if (p.type === "date") {
    const inp = h("input", { id, type: "date", value: v ?? "", onchange: (e) => change(`p.${p.key}`, e.target.value || null, 0) });
    return h("div", { class: "prop" }, lab, inp);
  }
  if (p.type === "number") {
    const inp = h("input", { id, type: "number", inputmode: "decimal", step: "any", value: v ?? "", placeholder: "Empty",
      oninput: (e) => change(`p.${p.key}`, e.target.value === "" ? null : Number(e.target.value), 1200), onblur: () => flush() });
    return h("div", { class: "prop" }, lab, inp);
  }
  if (p.type === "url") {
    const go = h("a", { class: "icon-btn", href: v || null, target: "_blank", rel: "noopener", "aria-label": `Open ${p.name}`, hidden: !v }, icon("arrow-square-out"));
    const inp = h("input", { id, type: "url", inputmode: "url", value: v ?? "", placeholder: "Empty",
      oninput: (e) => { const val = e.target.value.trim(); go.hidden = !val; if (val) go.href = val; change(`p.${p.key}`, val || null, 1200); }, onblur: () => flush() });
    return h("div", { class: "prop" }, lab, h("div", { class: "with" }, inp, go));
  }
  const t = h("textarea", { id, rows: "1", placeholder: "Empty", oninput: (e) => { grow(e.target); change(`p.${p.key}`, e.target.value || null, 1200); }, onblur: () => flush() });
  t.value = v ?? "";
  return h("div", { class: "prop" }, lab, t);
}

function change(what, value, wait) {
  R.patch ??= {};
  if (what === "title") R.patch.title = value;
  else if (what === "body") R.patch.body = value;
  else (R.patch.properties ??= {})[what.slice(2)] = value;
  clearTimeout(R.timer);
  R.timer = setTimeout(flush, wait);
}

function saved(text, err) {
  const s = $("saved"); if (!s) return;
  s.textContent = text; s.className = err ? "saved err" : "saved";
}

// One save at a time; edits made while a save is in flight go in the next one.
async function flush() {
  clearTimeout(R.timer);
  if (R.saving) { await R.saving; if (R.patch) return flush(); return; }
  if (!R.patch) return;
  if (!R.id && !(R.patch.title ?? R.rec.title).trim()) return; // a new record is kept once it has a name
  const patch = R.patch; R.patch = null;
  saved("Keeping…");
  R.saving = (async () => {
    try {
      if (!R.id) {
        const props = { ...R.rec.properties, ...(patch.properties ?? {}) };
        const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v !== null && v !== ""));
        const [made] = await api("create", { collection: R.col.slug, records: [{ title: patch.title ?? R.rec.title, properties: clean, body: patch.body ?? R.rec.body ?? "" }] });
        R.id = made.id; R.rec = made;
        history.replaceState({ r: made.id }, "", `/r/${made.id}`);
      } else {
        R.rec = await api("update", { id: R.id, ...patch });
      }
      R.kept = true;
      saved("Kept.");
    } catch (e) {
      if (e instanceof SignedOut) { showSignin("Signed out. Sign in again; your last change wasn't kept."); return; }
      // Put the failed change back so the next edit or a tap retries it.
      R.patch = { ...patch, ...(R.patch ?? {}), properties: { ...(patch.properties ?? {}), ...(R.patch?.properties ?? {}) } };
      saved(`Not kept: ${e.message}`, true);
      $("saved")?.addEventListener("click", () => flush(), { once: true });
    }
  })();
  await R.saving; R.saving = null;
}

async function setStatus(sp, name, message, close) {
  const sel = $(`p-${sp.key}`); if (sel) sel.value = name;
  change(`p.${sp.key}`, name, 0);
  await flush();
  if (R.patch) return; // the save failed; the sheet shows why
  if (close) { toast(message); closeSheet(); } else { toast(message); renderSheet(R.rec, R.col); }
}

async function closeSheet({ fromPop } = {}) {
  if (!R.id && R.patch && !(R.patch.title ?? "").trim()) R.patch = null; // an unnamed new record is simply dropped
  await flush();
  if (R.patch && !confirm("This change hasn't been kept yet. Close anyway?")) return;
  const reload = R.kept;
  $("sheet").hidden = true; $("scrim").hidden = true; document.body.style.overflow = "";
  $("sheet").replaceChildren();
  Object.assign(R, { id: null, rec: null, col: null, patch: null, kept: false });
  if (!fromPop) history.pushState({}, "", "/");
  if (reload && S.col) await loadRows().catch(fail);
}

// ---------- Menus, routing, boot ----------

function closeMenus() {
  for (const [m, b] of [["col-menu", "col-btn"], ["menu", "menu-btn"]]) { $(m).hidden = true; $(b).setAttribute("aria-expanded", "false"); }
}
function toggle(menu, btn) {
  const open = $(menu).hidden; closeMenus();
  if (open) { $(menu).hidden = false; $(btn).setAttribute("aria-expanded", "true"); $(menu).querySelector("button")?.focus(); }
}

function fail(e) {
  if (e instanceof SignedOut) return showSignin();
  console.error(e);
  toast(`Something went wrong: ${e.message}`);
}

function show(screen) { for (const s of ["signin", "home"]) $(s).hidden = s !== screen; }
function showSignin(msg = "") {
  show("signin"); $("sheet").hidden = true; $("scrim").hidden = true;
  $("signin-msg").textContent = msg;
}

async function route() {
  const m = location.pathname.match(/^\/r\/([0-9a-f-]{36})$/i);
  if (m) await openRecord(m[1]);
  else if (!$("sheet").hidden) await closeSheet({ fromPop: true });
}

async function startApp() {
  show("home");
  S.collections = await api("collections");
  const visible = S.collections.filter((c) => !HIDDEN_COLLECTIONS.has(c.slug));
  const pick = store.get("collection");
  const slug = visible.find((c) => c.slug === pick)?.slug ?? visible.find((c) => c.slug === "parked-actions")?.slug ?? visible[0]?.slug;
  if (!slug) { $("main").replaceChildren(h("p", { class: "empty", text: "No collections yet." })); return; }
  const direct = location.pathname.startsWith("/r/") && location.pathname !== "/r/new";
  if (location.pathname === "/r/new") history.replaceState({}, "", "/");
  await Promise.all([loadCollection(slug), direct ? route() : null]);
}

function wire() {
  $("col-btn").onclick = () => toggle("col-menu", "col-btn");
  $("menu-btn").onclick = () => toggle("menu", "menu-btn");
  $("signout").onclick = async () => { closeMenus(); if (sb) await sb.auth.signOut({ scope: "local" }); showSignin("Signed out on this device."); };
  $("add").onclick = () => newRecord();
  $("scrim").onclick = () => closeSheet();
  document.addEventListener("click", (e) => { if (!e.target.closest(".menu, #col-btn, #menu-btn")) closeMenus(); });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("col-menu").hidden || !$("menu").hidden) closeMenus();
    else if (!$("sheet").hidden) closeSheet();
  });
  addEventListener("popstate", () => route().catch(fail));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });

  let email = "";
  $("email-form").onsubmit = async (e) => {
    e.preventDefault();
    email = $("email").value.trim();
    $("signin-msg").textContent = "Sending…";
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) { $("signin-msg").textContent = `Couldn't send a code: ${error.message}`; return; }
    $("email-form").hidden = true; $("code-form").hidden = false; $("code").focus();
    $("signin-msg").textContent = "A code is on its way. Type it here; the link in that email opens Hopper, not Hord.";
  };
  $("code-back").onclick = () => { $("code-form").hidden = true; $("email-form").hidden = false; $("signin-msg").textContent = ""; };
  $("code-form").onsubmit = async (e) => {
    e.preventDefault();
    $("signin-msg").textContent = "Checking…";
    const { error } = await sb.auth.verifyOtp({ email, token: $("code").value.trim(), type: "email" });
    if (error) { $("signin-msg").textContent = /expired|invalid/i.test(error.message) ? "That code didn't work. Each new code cancels the ones before it, so use the newest." : error.message; return; }
    $("code-form").hidden = true; $("email-form").hidden = false; $("code").value = "";
    startApp().catch(fail);
  };
}

async function boot() {
  wire();
  if (!TEST) {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2.49.4");
    sb = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "hord-auth" } });
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return showSignin();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
  await startApp();
}

boot().catch(fail);
