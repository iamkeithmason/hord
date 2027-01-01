// Columns (HORD-4): Keith shapes a table's columns from its header in the app. Kept apart from store.ts so the store
// stays as it was; this builds on its reads, its event log and the pure helpers in model.ts.
import {
  calcsFor, columnWidth, convertValue, findProp, fold, HordError, newKey, newSlug, normaliseFilter, normaliseSort, Option, PropDef, renameInView, TINTS,
  planMove, rollupCalcs, ROLLUP_SOURCES, validateProps,
  SchemaChanged, withSchemaRetry, dropFromView, dropOptionFromView, afterStatus, Group, GROUPS,
} from "./model.ts";
import { Actor, Collection, fetchRecord, getCollection, getViews, logEvent, recordOut, sql } from "./store.ts";
import { formulaProps, renameInFormula } from "./formula.ts";

// Keith shapes a table's columns from its header: add (optionally beside another), rename, hide and show again.
// Hiding belongs to one view, as in Notion; the column and its values stay. A new column joins every view that lists its columns.

export const NEW_COLUMN_TYPES = ["text", "number", "select", "multi_select", "checkbox", "date", "url", "image"];
const WITH_OPTIONS = ["select", "multi_select"];
const OPTIONED = [...WITH_OPTIONS, "status"]; // HORD-148: a status's options change too; each also has a group
const TYPE_WORDS: Record<string, string> = { text: "text", number: "a number", select: "a select", multi_select: "tags", checkbox: "a tickbox",
  date: "a date", url: "a web link", image: "an image" };

// A status option joins the end of its group, so the whole list still reads to do, under way, complete.
function intoGroup(opts: Option[], o: Option): Option[] {
  const last = opts.findLastIndex((x) => x.group === o.group);
  const at = last >= 0 ? last + 1 : opts.findIndex((x) => GROUPS.indexOf(x.group!) > GROUPS.indexOf(o.group!));
  return at < 0 ? [...opts, o] : [...opts.slice(0, at), o, ...opts.slice(at)];
}

export function editColumn(args: Parameters<typeof editColumnOnce>[0], who: Actor) {
  return withSchemaRetry(() => editColumnOnce(args, who));
}

async function editColumnOnce(args: {
  collection?: string; op?: string; key?: string; name?: string; type?: string; options?: string[];
  beside?: string; side?: "left" | "right"; view?: string; confirm?: boolean; columns?: string[]; width?: number | null;
  to?: string; tint?: string | null; names?: string[]; description?: string | null; on?: boolean; calc?: string | null; icon?: string | null;
  both?: boolean; back_name?: string; via?: string; prop?: string; formula?: string; undo?: any; group?: string;
}, who: Actor) {
  const c = await getCollection(String(args.collection ?? ""));
  const schema: PropDef[] = [...c.schema];
  const cleanName = (n: unknown) => {
    const s = String(n ?? "").trim();
    if (!s) throw new HordError("A column needs a name.");
    if (s.length > 60) throw new HordError("Column names are 60 characters at most.");
    return s;
  };
  const find = (k: unknown) => {
    const p = schema.find((x) => x.key === k);
    if (!p) throw new HordError(`Unknown column "${k}".`, "not_found");
    return p;
  };
  const views = await getViews(c.id);
  // HORD-146: a new column whose name is taken is numbered (Stage 2) rather than refused, and the reply says so.
  let said: string | undefined;
  const freeName = (n: unknown) => {
    const base = cleanName(n);
    let name = base;
    for (let i = 2; schema.some((p) => fold(p.name) === fold(name)); i++) name = `${base.slice(0, 56)} ${i}`;
    if (name !== base) said = `There was already a column called ${base}, so this one is ${name}.`;
    return name;
  };

  // Relations and rollups (HORD-61) are added with their own settings.
  if (args.op === "add" && (args.type === "relation" || args.type === "rollup")) {
    const name = freeName(args.name);
    const at = args.beside ? schema.findIndex((p) => p.key === args.beside) : -1;
    if (args.beside && at < 0) throw new HordError(`Unknown column "${args.beside}".`, "not_found");
    const place = (list: PropDef[], def: PropDef) => list.splice(at < 0 ? list.length : args.side === "left" ? at : at + 1, 0, def);
    const def: PropDef = { key: newKey(name, schema), name, type: args.type };
    if (args.type === "rollup") {
      const rel = schema.find((p) => p.key === args.via && p.type === "relation");
      if (!rel) throw new HordError("A rollup reads through one of this table's relations. Say which.");
      const [t] = await sql`select schema from hord.collections where id = ${rel.to!}`;
      const tp = (t?.schema as PropDef[] | undefined)?.find((p) => p.key === args.prop);
      if (!tp) throw new HordError("Say which column of the linked rows the rollup reads.");
      if (!ROLLUP_SOURCES.includes(tp.type)) throw new HordError(`A rollup can't read ${tp.name}, which is itself worked out from links.`);
      const calc = String(args.calc ?? "show");
      if (!rollupCalcs(tp.type).includes(calc)) throw new HordError(`A rollup of ${tp.name} can be: ${rollupCalcs(tp.type).join(", ")}.`);
      Object.assign(def, { via: rel.key, prop: tp.key, calc });
      place(schema, def);
      await saveSchema(c, schema);
      await addToViews(views, def.key, args);
      await logEvent(who, "column_add", null, c.id, { key: def.key, type: "rollup" });
      return { collection: c.slug, ...(said ? { said } : {}), column: def };
    }
    const target = await getCollection(String(args.to ?? ""));
    def.to = target.id;
    const self = target.id === c.id;
    if (!args.both) {
      place(schema, def);
      await saveSchema(c, schema);
      await addToViews(views, def.key, args);
      await logEvent(who, "column_add", null, c.id, { key: def.key, type: "relation", to: target.slug });
      return { collection: c.slug, ...(said ? { said } : {}), column: def };
    }
    // Both ways: the linked table gets the matching column, named for this table unless Keith names it.
    place(schema, def);
    const other: PropDef[] = self ? schema : [...target.schema];
    let backName = String(args.back_name ?? "").trim() || (self ? `${name} of` : c.name);
    backName = backName.slice(0, 60);
    for (let n = 2; other.some((p) => fold(p.name) === fold(backName)); n++) backName = `${backName.replace(/ \d+$/, "")} ${n}`;
    const back: PropDef = { key: newKey(backName, other), name: backName, type: "relation", to: c.id, back: def.key };
    def.back = back.key;
    other.push(back);
    await sql.begin(async (tx: any) => {
      await writeSchema(tx, c.id, c.schema, schema);
      if (!self) await writeSchema(tx, target.id, target.schema, other);
    });
    await addToViews(views, def.key, args);
    await addToViews(self ? views : await getViews(target.id), back.key, self ? { beside: def.key, side: "right" } : {});
    await logEvent(who, "column_add", null, c.id, { key: def.key, type: "relation", to: target.slug, back: back.key });
    return { collection: c.slug, ...(said ? { said } : {}), column: def, back: { collection: target.slug, column: back } };
  }

  // HORD-105: a formula column, worked out from the row's other columns each time it's read.
  if (args.op === "add" && args.type === "formula") {
    const name = freeName(args.name);
    const def: PropDef = { key: newKey(name, schema), name, type: "formula", formula: checkFormula(schema, args.formula, name) };
    const at = args.beside ? schema.findIndex((p) => p.key === args.beside) : -1;
    schema.splice(at < 0 ? schema.length : args.side === "left" ? at : at + 1, 0, def);
    await saveSchema(c, schema);
    await addToViews(views, def.key, args);
    await logEvent(who, "column_add", null, c.id, { key: def.key, type: "formula" });
    return { collection: c.slug, ...(said ? { said } : {}), column: def };
  }
  if (args.op === "formula") {
    const p = find(args.key);
    if (p.type !== "formula") throw new HordError(`${p.name} isn't a formula column.`);
    const def: PropDef = { ...p, formula: checkFormula(schema, args.formula, p.name) };
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_formula", null, c.id, { key: p.key });
    return { collection: c.slug, column: def };
  }

  // A rollup's calculation changed from its column menu.
  if (args.op === "rollup") {
    const p = find(args.key);
    if (p.type !== "rollup") throw new HordError(`${p.name} isn't a rollup.`);
    const rel = schema.find((x) => x.key === p.via);
    const [t] = rel ? await sql`select schema from hord.collections where id = ${rel.to!}` : [];
    const tp = (t?.schema as PropDef[] | undefined)?.find((x) => x.key === (args.prop ?? p.prop));
    if (!tp || !ROLLUP_SOURCES.includes(tp.type)) throw new HordError("Say which column of the linked rows the rollup reads.");
    const calc = String(args.calc ?? p.calc ?? "show");
    if (!rollupCalcs(tp.type).includes(calc)) throw new HordError(`A rollup of ${tp.name} can be: ${rollupCalcs(tp.type).join(", ")}.`);
    const def: PropDef = { ...p, prop: tp.key, calc };
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_rollup", null, c.id, { key: p.key, prop: tp.key, calc });
    return { collection: c.slug, column: def };
  }

  if (args.op === "add") {
    const name = freeName(args.name);
    const type = String(args.type ?? "text");
    if (!NEW_COLUMN_TYPES.includes(type)) throw new HordError(`A new column is one of: ${NEW_COLUMN_TYPES.join(", ")}.`);
    const def: PropDef = { key: newKey(name, schema), name, type: type as PropDef["type"] };
    if (WITH_OPTIONS.includes(type)) {
      const names = [...new Set((args.options ?? []).map((o) => String(o).trim()).filter(Boolean))];
      if (names.length > 50) throw new HordError("A select column takes 50 options at most.");
      def.options = names.map((n) => ({ name: n.slice(0, 60) }));
    }
    const at = args.beside ? schema.findIndex((p) => p.key === args.beside) : -1;
    if (args.beside && at < 0) throw new HordError(`Unknown column "${args.beside}".`, "not_found");
    schema.splice(at < 0 ? schema.length : args.side === "left" ? at : at + 1, 0, def);
    await saveSchema(c, schema);
    for (const v of views) {
      const cols: string[] | undefined = v.config?.columns;
      if (!cols) continue;
      const i = args.beside ? cols.indexOf(args.beside) : -1;
      const next = [...cols];
      next.splice(i < 0 ? next.length : args.side === "left" ? i : i + 1, 0, def.key);
      await saveViewColumns(v.id, next);
    }
    await logEvent(who, "column_add", null, c.id, { key: def.key, type });
    return { collection: c.slug, ...(said ? { said } : {}), column: def };
  }

  if (args.op === "rename") {
    const p = find(args.key);
    const name = cleanName(args.name);
    if (schema.some((x) => x !== p && fold(x.name) === fold(name))) throw new HordError(`There's already a column called ${name}.`);
    const i = schema.indexOf(p);
    schema[i] = { ...p, name };
    // Formulas name the columns they read, so they follow a rename (HORD-105).
    for (const [j, x] of schema.entries()) if (x.type === "formula" && x.formula) schema[j] = { ...x, formula: renameInFormula(x.formula, p.name, name) };
    await saveSchema(c, schema);
    await logEvent(who, "column_rename", null, c.id, { key: p.key, from: p.name, to: name });
    return { collection: c.slug, column: schema[i] };
  }

  // What a column means, in a sentence or two (HORD-53). Empty clears it.
  if (args.op === "describe") {
    const p = find(args.key);
    const text = String(args.description ?? "").trim();
    if (text.length > 280) throw new HordError("A column's description is 280 characters at most.");
    const def: PropDef = { ...p };
    if (text) def.description = text; else delete def.description;
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_describe", null, c.id, { key: p.key });
    return { collection: c.slug, column: def };
  }

  // A column's own icon (HORD-62), shown in its header and the open row; null puts back its type's icon.
  if (args.op === "icon") {
    const p = find(args.key);
    const def: PropDef = { ...p };
    if (args.icon === null || args.icon === undefined || args.icon === "") delete def.icon;
    else {
      const icon = String(args.icon);
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(icon) || icon.length > 60) throw new HordError(`"${icon}" isn't an icon name.`);
      def.icon = icon;
    }
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_icon", null, c.id, { key: p.key, icon: def.icon ?? null });
    return { collection: c.slug, column: def };
  }

  // HORD-117: a column shown in the row's infobox, a box of key facts (and its picture) beside the text. Per table.
  if (args.op === "infobox") {
    const p = find(args.key);
    if (p.type === "title") throw new HordError("The title heads the row already, so it stays out of the infobox.");
    const def: PropDef = { ...p };
    if (args.on === false) delete def.infobox; else def.infobox = true;
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_infobox", null, c.id, { key: p.key, on: args.on !== false });
    return { collection: c.slug, column: def };
  }

  if (args.op === "hide" || args.op === "show") {
    const p = find(args.key);
    if (p.type === "title") throw new HordError("The title column always shows.");
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const cols: string[] = v.config?.columns ?? schema.map((x) => x.key);
    let next = cols.filter((k) => k !== p.key);
    if (args.op === "show") {
      // Back where it sits among the table's columns.
      const order = schema.map((x) => x.key);
      next = [...next, p.key].sort((a, b) => order.indexOf(a) - order.indexOf(b));
    }
    await saveViewColumns(v.id, next);
    await logEvent(who, `column_${args.op}`, null, c.id, { key: p.key, view: v.id });
    return { collection: c.slug, view: v.id, columns: next };
  }

  // Move a column one step left or right in this view (HORD-28, HORD-29). Order belongs to the view, like hiding.
  if (args.op === "move") {
    const p = find(args.key);
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    if (args.side !== "left" && args.side !== "right") throw new HordError("A column moves left or right.");
    const cols: string[] = [...(v.config?.columns ?? schema.map((x) => x.key))];
    const i = cols.indexOf(p.key);
    if (i < 0) throw new HordError(`${p.name} is hidden in this view.`);
    const j = args.side === "left" ? i - 1 : i + 1;
    if (j < 0 || j >= cols.length || cols[j] === "title" || p.type === "title") throw new HordError(`${p.name} can't move further ${args.side}.`);
    [cols[i], cols[j]] = [cols[j], cols[i]];
    await saveViewColumns(v.id, cols);
    await logEvent(who, "column_move", null, c.id, { key: p.key, view: v.id, side: args.side });
    return { collection: c.slug, view: v.id, columns: cols };
  }

  // Set this view's whole column order at once (HORD-28 drag, HORD-32 Properties): the same columns, rearranged.
  if (args.op === "order") {
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const cols: string[] = v.config?.columns ?? schema.map((x) => x.key);
    const next = Array.isArray(args.columns) ? args.columns.map(String) : [];
    const same = next.length === cols.length && new Set(next).size === next.length && next.every((k) => cols.includes(k));
    if (!same) throw new HordError("A new order has the same columns as the view, each once.");
    await saveViewColumns(v.id, next);
    await logEvent(who, "column_order", null, c.id, { view: v.id });
    return { collection: c.slug, view: v.id, columns: next };
  }

  // Set how wide a column sits in one view (HORD-40), dragged from its header's edge; null puts it back to the default.
  if (args.op === "width") {
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const p = find(args.key);
    const widths: Record<string, number> = { ...(v.config?.widths ?? {}) };
    if (args.width === null || args.width === undefined) delete widths[p.key];
    else widths[p.key] = columnWidth(args.width);
    await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{widths}', ${sql.json(widths as any)}) where id = ${v.id}`;
    await logEvent(who, "column_width", null, c.id, { view: v.id, key: p.key });
    return { collection: c.slug, view: v.id, widths };
  }

  // Wrap a column's text in one view, so long text shows in full (HORD-55). on false sets it back to one line.
  if (args.op === "wrap") {
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const p = find(args.key);
    // A title wraps by default; on false keeps it to one line in this view (Keith, 19 Dec).
    if (p.type === "title") {
      const line = args.on === false;
      await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{title_line}', ${sql.json(line as any)}) where id = ${v.id}`;
      await logEvent(who, "column_wrap", null, c.id, { view: v.id, key: p.key, on: !line });
      return { collection: c.slug, view: v.id, title_line: line };
    }
    const now: string[] = (v.config?.wrap ?? []).filter((k: string) => k !== p.key && schema.some((x) => x.key === k));
    const next = args.on === false ? now : [...now, p.key];
    await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{wrap}', ${sql.json(next as any)}) where id = ${v.id}`;
    await logEvent(who, "column_wrap", null, c.id, { view: v.id, key: p.key, on: args.on !== false });
    return { collection: c.slug, view: v.id, wrap: next };
  }

  // A column's footer calculation in one view (HORD-57, 64, 65); null clears it.
  if (args.op === "calc") {
    const v = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const p = find(args.key);
    const calc: Record<string, string> = {};
    for (const [k, fn] of Object.entries(v.config?.calc ?? {})) if (k !== p.key && schema.some((x) => x.key === k)) calc[k] = String(fn);
    if (args.calc !== null && args.calc !== undefined) {
      const fits = calcsFor(p.type);
      if (!fits.includes(String(args.calc))) throw new HordError(`${p.name} can be calculated as: ${fits.join(", ")}.`);
      calc[p.key] = String(args.calc);
    }
    await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{calc}', ${sql.json(calc as any)}) where id = ${v.id}`;
    await logEvent(who, "column_calc", null, c.id, { view: v.id, key: p.key, calc: args.calc ?? null });
    return { collection: c.slug, view: v.id, calc };
  }

  // HORD-141 (Keith, 21 Dec): delete a column, in the app only (the connector never deletes). It goes at once, with its
  // values, out of every view; the answer carries everything needed to put it back, which the app's Undo sends to
  // "restore". No bin for columns: Undo in the toast is the way back (Keith's call).
  if (args.op === "delete") {
    const p = find(args.key);
    if (p.type === "title") throw new HordError("The title column stays: every row needs a name.");
    const users = schema.filter((x) => x.key !== p.key && (
      (x.type === "formula" && formulaProps(x.formula ?? "").some((n) => fold(n) === fold(p.name))) ||
      (x.type === "rollup" && x.via === p.key)));
    if (users.length) throw new HordError(`${users.map((x) => x.name).join(" and ")} ${users.length > 1 ? "read" : "reads"} ${p.name}. Change or delete ${users.length > 1 ? "them" : "it"} first.`);
    const index = schema.indexOf(p);
    const next = schema.filter((x) => x !== p);
    const values = (await sql`select id, props->${p.key} as v from hord.records where collection_id = ${c.id} and props ? ${p.key}`)
      .map((r: any) => [r.id, r.v]);
    const viewsBefore = views.map((v: any) => [v.id, v.config]).filter(([, cfg]: any) => dropFromView(cfg, p.key));
    // A relation's partner column on the other table stops pointing back; Undo points it back again.
    const other = p.type === "relation" && p.back && p.to && p.to !== c.id ? await getCollection(p.to) : null;
    const partner = other?.schema.find((x) => x.key === p.back && x.back === p.key);
    await sql.begin(async (tx: any) => {
      await writeSchema(tx, c.id, c.schema, p.type === "relation" && p.back && p.to === c.id
        ? next.map((x) => (x.key === p.back ? (({ back: _b, ...rest }) => rest)(x) as PropDef : x)) : next);
      if (other && partner) await writeSchema(tx, other.id, other.schema, other.schema.map((x) => (x === partner ? (({ back: _b, ...rest }) => rest)(x) as PropDef : x)));
      if (values.length) await tx`update hord.records set props = props - ${p.key} where collection_id = ${c.id} and props ? ${p.key}`;
      for (const [id, cfg] of viewsBefore) await tx`update hord.views set config = ${sql.json(dropFromView(cfg, p.key))} where id = ${id}`;
    });
    await logEvent(who, "column_delete", null, c.id, { key: p.key, name: p.name, type: p.type, values: values.length });
    return { collection: c.slug, deleted: p.key, name: p.name, removed: values.length,
      undo: { def: p, index, values, views: viewsBefore, partner: other && partner ? { collection: other.id, key: partner.key } : null } };
  }
  if (args.op === "restore") {
    const u = args.undo ?? {};
    const def = u.def as PropDef;
    if (!def?.key || !def?.name || !def?.type) throw new HordError("Nothing to put back.");
    if (schema.some((x) => x.key === def.key)) return { collection: c.slug, column: def, restored: 0 };
    if (schema.some((x) => fold(x.name) === fold(def.name))) throw new HordError(`There's a column called ${def.name} again, so the old one can't come back under that name.`);
    const next = [...schema];
    next.splice(Math.min(Math.max(Number(u.index) || 0, 0), next.length), 0, def);
    const values: [string, unknown][] = Array.isArray(u.values) ? u.values.filter((x: any) => Array.isArray(x) && typeof x[0] === "string") : [];
    const viewIds = new Set(views.map((v: any) => v.id));
    const partner = u.partner?.collection ? await getCollection(String(u.partner.collection)).catch(() => null) : null;
    await sql.begin(async (tx: any) => {
      await writeSchema(tx, c.id, c.schema, def.type === "relation" && def.back && def.to === c.id
        ? next.map((x) => (x.key === def.back ? { ...x, back: def.key } : x)) : next);
      if (partner && u.partner.key) await writeSchema(tx, partner.id, partner.schema, partner.schema.map((x) => (x.key === u.partner.key ? { ...x, back: def.key } : x)));
      for (const [id, v] of values) await tx`update hord.records set props = jsonb_set(props, ${[def.key]}, ${sql.json(v as any)}) where id = ${id} and collection_id = ${c.id}`;
      for (const [id, cfg] of (Array.isArray(u.views) ? u.views : [])) if (viewIds.has(id)) await tx`update hord.views set config = ${sql.json(cfg)} where id = ${id}`;
    });
    await logEvent(who, "column_restore", null, c.id, { key: def.key, values: values.length });
    return { collection: c.slug, column: def, restored: values.length };
  }

  const groupIn = (g: unknown): Group => {
    if (!GROUPS.includes(g as Group)) throw new HordError(`A status option goes in one of three groups: ${GROUPS.join(", ")}.`);
    return g as Group;
  };

  // HORD-141: take an option off a column. Rows that held it lose it, or, for a status, move to another option (HORD-148),
  // since a row without a status would drop out of its group. Views that name it stop naming it. Undo puts it all back.
  if (args.op === "option_remove" || args.op === "option_restore") {
    const p = find(args.key);
    if (!OPTIONED.includes(p.type)) throw new HordError(`Only a select, tags or status column has options; ${p.name} is a ${p.type}.`);
    const opts = p.options ?? [];
    if (args.op === "option_remove") {
      const o = opts.find((x) => x.name === args.name);
      if (!o) throw new HordError(`"${args.name}" isn't an option for ${p.name}.`, "not_found");
      if (p.type === "status" && opts.length < 2) throw new HordError(`${o.name} is ${p.name}'s only option. Add another before deleting it.`);
      const rows = p.type === "multi_select"
        ? (await sql`select id from hord.records where collection_id = ${c.id} and jsonb_typeof(props->${p.key}) = 'array' and props->${p.key} ? ${o.name}`).map((r: any) => r.id)
        : (await sql`select id from hord.records where collection_id = ${c.id} and props->>${p.key} = ${o.name}`).map((r: any) => r.id);
      const to = p.type === "status" && rows.length ? afterStatus(p, o.name) : undefined;
      const def: PropDef = { ...p, options: opts.filter((y) => y !== o) };
      if (def.start === o.name) delete def.start;
      const changed = views.map((v: any) => [v, dropOptionFromView(v.config, p.key, o.name)]).filter((x: any) => x[1]);
      await sql.begin(async (tx: any) => {
        await writeSchema(tx, c.id, c.schema, schema.map((x) => (x === p ? def : x)));
        if (rows.length && to) await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, to_jsonb(${to}::text)) where id = any(${rows})`;
        if (rows.length && p.type === "select") await tx`update hord.records set props = props - ${p.key} where id = any(${rows})`;
        if (rows.length && p.type === "multi_select") await tx`update hord.records set props = jsonb_set(props, ${[p.key]},
          coalesce((select jsonb_agg(e) from jsonb_array_elements(props->${p.key}) e where e <> to_jsonb(${o.name}::text)), '[]'::jsonb)) where id = any(${rows})`;
        for (const [v, cfg] of changed) await tx`update hord.views set config = ${sql.json(cfg)} where id = ${v.id}`;
      });
      await logEvent(who, "option_remove", null, c.id, { key: p.key, name: o.name, rows: rows.length, ...(to ? { to } : {}) });
      return { collection: c.slug, column: def, key: p.key, name: o.name, removed: rows.length, ...(to ? { to } : {}),
        undo: { option: o, index: opts.indexOf(o), rows, start: p.start === o.name, views: changed.map(([v]: any) => [v.id, v.config]) } };
    }
    const u = args.undo ?? {};
    const o = u.option;
    if (!o?.name) throw new HordError("Nothing to put back.");
    if (p.type === "status") groupIn(o.group);
    const rows: string[] = Array.isArray(u.rows) ? u.rows.map(String) : [];
    const has = opts.some((x) => x.name === o.name);
    const nextOpts = has ? opts : [...opts.slice(0, Number(u.index) || 0), o, ...opts.slice(Number(u.index) || 0)];
    const def: PropDef = { ...p, options: nextOpts, ...(u.start && p.type === "status" ? { start: o.name } : {}) };
    const viewIds = new Set(views.map((v: any) => v.id));
    await sql.begin(async (tx: any) => {
      if (!has) await writeSchema(tx, c.id, c.schema, schema.map((x) => (x === p ? def : x)));
      if (rows.length && p.type !== "multi_select") await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, to_jsonb(${o.name}::text)) where id = any(${rows}) and collection_id = ${c.id}`;
      if (rows.length && p.type === "multi_select") await tx`update hord.records set props = jsonb_set(props, ${[p.key]},
        case when jsonb_typeof(props->${p.key}) = 'array' then (props->${p.key}) || to_jsonb(${o.name}::text) else jsonb_build_array(${o.name}::text) end)
        where id = any(${rows}) and collection_id = ${c.id} and not coalesce(props->${p.key} ? ${o.name}, false)`;
      for (const [id, cfg] of (Array.isArray(u.views) ? u.views : [])) if (viewIds.has(id)) await tx`update hord.views set config = ${sql.json(cfg)} where id = ${id}`;
    });
    await logEvent(who, "option_restore", null, c.id, { key: p.key, name: o.name, rows: rows.length });
    return { collection: c.slug, column: has ? p : def, key: p.key, name: o.name, restored: rows.length };
  }

  // A select or tags column may start with no options (HORD-138): its cells create them as they're typed (HORD-35).
  // Add an option (HORD-35: "Create …" in the option picker; HORD-148: the option editor, where a status option says its
  // group and joins the end of it). An existing one is simply returned.
  if (args.op === "option") {
    const p = find(args.key);
    if (!OPTIONED.includes(p.type)) throw new HordError(`Only a select, tags or status column takes options; ${p.name} is a ${p.type}.`);
    const name = String(args.name ?? "").trim().slice(0, 60);
    if (!name) throw new HordError("An option needs a name.");
    const group = p.type === "status" ? groupIn(args.group) : undefined;
    const opts = p.options ?? [];
    const hit = opts.find((o) => fold(o.name) === fold(name));
    if (hit) return { collection: c.slug, column: p, option: hit.name, said: `${p.name} already has ${hit.name}.` };
    if (opts.length >= 50) throw new HordError(`${p.name} has 50 options, the most a column takes.`);
    const def: PropDef = { ...p, options: group ? intoGroup(opts, { name, group }) : [...opts, { name }] };
    schema[schema.indexOf(p)] = def;
    await saveSchema(c, schema);
    await logEvent(who, "column_option", null, c.id, { key: p.key, name, ...(group ? { group } : {}) });
    return { collection: c.slug, column: def, option: name };
  }

  // Shape a select's or tags column's options from its picker (HORD-49): rename (rows and views follow), recolour, reorder.
  // A status's options (HORD-148) also move between its three groups, and one of them is where new rows start.
  if (["option_rename", "option_tint", "option_order", "option_group", "option_start"].includes(args.op ?? "")) {
    const p = find(args.key);
    if (!OPTIONED.includes(p.type)) throw new HordError(`Only a select, tags or status column has options; ${p.name} is a ${p.type}.`);
    const opts = p.options ?? [];
    const save = async (def: PropDef, detail: unknown) => {
      schema[schema.indexOf(p)] = def;
      await saveSchema(c, schema);
      await logEvent(who, args.op!, null, c.id, detail);
      return { collection: c.slug, column: def };
    };
    const ordered = (list: Option[]) => {
      const names = Array.isArray(args.names) ? args.names.map(String) : [];
      const same = names.length === list.length && new Set(names).size === names.length && names.every((n) => list.some((o) => o.name === n));
      if (!same) throw new HordError("A new order has the same options, each once.");
      return names.map((n) => list.find((o) => o.name === n)!);
    };
    if (args.op === "option_order") return save({ ...p, options: ordered(opts) }, { key: p.key });
    const o = opts.find((x) => x.name === args.name);
    if (!o) throw new HordError(`"${args.name}" isn't an option for ${p.name}.`, "not_found");
    if (args.op === "option_group" || args.op === "option_start") {
      if (p.type !== "status") throw new HordError(`Only a status column has groups and a starting option; ${p.name} is a ${p.type}.`);
      if (args.op === "option_start") return save({ ...p, start: o.name }, { key: p.key, name: o.name });
      const moved = { ...o, group: groupIn(args.group) };
      return save({ ...p, options: args.names ? ordered(opts.map((x) => (x === o ? moved : x))) : intoGroup(opts.filter((x) => x !== o), moved) },
        { key: p.key, name: o.name, group: moved.group });
    }
    if (args.op === "option_tint") {
      if (args.tint !== null && !TINTS.includes(String(args.tint))) throw new HordError(`An option's colour is one of: ${TINTS.join(", ")}.`);
      const next = { ...o };
      if (args.tint === null) delete next.tint; else next.tint = String(args.tint);
      return save({ ...p, options: opts.map((x) => (x === o ? next : x)) }, { key: p.key, name: o.name, tint: args.tint });
    }
    const to = String(args.to ?? "").trim().slice(0, 60);
    if (!to) throw new HordError("An option needs a name.");
    if (to === o.name) return { collection: c.slug, column: p };
    if (opts.some((x) => x !== o && fold(x.name) === fold(to))) throw new HordError(`${p.name} already has an option called ${to}.`);
    const def: PropDef = { ...p, options: opts.map((x) => (x === o ? { ...x, name: to } : x)) };
    const from = o.name;
    if (def.start === from) def.start = to;
    // The option's new name reaches every row that holds it and every view that groups or filters by it, all at once.
    await sql.begin(async (tx: any) => {
      await writeSchema(tx, c.id, c.schema, schema.map((x) => (x === p ? def : x)));
      if (p.type !== "multi_select") {
        await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, to_jsonb(${to}::text))
          where collection_id = ${c.id} and props->>${p.key} = ${from}`;
      } else {
        await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, (select jsonb_agg(case when e = ${from} then ${to} else e end)
            from jsonb_array_elements_text(props->${p.key}) e))
          where collection_id = ${c.id} and jsonb_typeof(props->${p.key}) = 'array' and props->${p.key} ? ${from}`;
      }
      for (const v of views) {
        const cfg = renameInView(v.config, p.key, from, to);
        if (cfg) await tx`update hord.views set config = ${sql.json(cfg)} where id = ${v.id}`;
      }
    });
    schema[schema.indexOf(p)] = def;
    await logEvent(who, "option_rename", null, c.id, { key: p.key, from, to });
    return { collection: c.slug, column: def, from, to };
  }

  if (args.op === "retype") {
    const p = find(args.key);
    const type = String(args.type ?? "");
    if (!NEW_COLUMN_TYPES.includes(p.type)) throw new HordError(`${p.name} can't change type.`);
    if (!NEW_COLUMN_TYPES.includes(type)) throw new HordError(`A column can become one of: ${NEW_COLUMN_TYPES.join(", ")}.`);
    if (type === p.type) throw new HordError(`${p.name} is already that type.`);
    // HORD-146: views that group or filter by the column follow it rather than stop the change. A grouping stays if the new
    // type can group (a board's only if it's a select); otherwise a table view stops grouping, a board moves to another
    // status or select column, and filters on the column go. The reply says what changed in which view.
    const reads = (f: any): boolean => (Array.isArray(f?.any) ? f.any.some(reads) : f?.key === p.key);
    const canGroup = !UNGROUPABLE.includes(type) && !NOT_YET_GROUPABLE.includes(type);
    const viewPlan: { id: string; config: any; says: string[] }[] = [];
    for (const v of views as any[]) {
      const cfg = { ...(v.config ?? {}) }, says: string[] = [];
      if ((cfg.filter ?? []).some(reads)) {
        cfg.filter = (cfg.filter as any[]).map((f) => (Array.isArray(f?.any) ? { any: f.any.filter((x: any) => !reads(x)) } : f))
          .filter((f) => !reads(f) && !(Array.isArray(f?.any) && !f.any.length));
        if (!cfg.filter.length) delete cfg.filter;
        says.push(`stopped filtering by ${p.name}`);
      }
      if (cfg.group_by === p.key) {
        delete cfg.group_order; // the old groups' order no longer fits the new values
        if (v.kind === "board" && !BOARDABLE.includes(type)) {
          const g = schema.find((x) => x.key !== p.key && BOARDABLE.includes(x.type));
          if (!g) throw new HordError(`The ${v.name} board sorts its cards by ${p.name}, and this table has no other status or select column for it. Add one first, or keep ${p.name} a select.`);
          cfg.group_by = g.key; says.push(`now sorts its cards by ${g.name}`);
        } else if (!canGroup) { cfg.group_by = null; says.push(`stopped grouping by ${p.name}`); }
      }
      if (says.length) viewPlan.push({ id: v.id, config: cfg, says: says.map((x) => `${v.name} ${x}`) });
    }
    const viewsSaid = viewPlan.length ? ` ${viewPlan.flatMap((x) => x.says).join("; ").replace(/^./, (m) => m.toUpperCase())}.` : "";
    const recs = await sql`select id, props->${p.key} as v from hord.records where collection_id = ${c.id} and props ? ${p.key}`;
    const plan = recs.map((r: any) => ({ id: r.id, v: convertValue(r.v, type) }));
    const lost = plan.filter((x) => x.v === undefined).length;
    const def: PropDef = { key: p.key, name: p.name, type: type as PropDef["type"], ...(p.description ? { description: p.description } : {}), ...(p.icon ? { icon: p.icon } : {}) };
    if (WITH_OPTIONS.includes(type)) {
      const names = [...new Set([...(args.options ?? []), ...plan.flatMap((x) => (Array.isArray(x.v) ? x.v : [x.v]))].filter((x) => x !== undefined).map((x) => String(x).trim()).filter(Boolean))];
      if (names.length > 50) throw new HordError(`${p.name} holds ${names.length} different values; a select takes 50 options at most.`);
      def.options = names.map((n) => ({ name: n.slice(0, 60) }));
    }
    // A dry run first: the app shows how many values won't fit before anything is cleared.
    if (!args.confirm) return { collection: c.slug, key: p.key, type, keep: plan.length - lost, lose: lost, dry_run: true, ...(viewsSaid ? { views: viewsSaid.trim() } : {}) };
    await sql.begin(async (tx: any) => {
      for (const x of plan) {
        if (x.v === undefined) await tx`update hord.records set props = props - ${p.key} where id = ${x.id}`;
        else await tx`update hord.records set props = jsonb_set(props, ${[p.key]}, ${sql.json(x.v as any)}) where id = ${x.id}`;
      }
      const next = schema.map((x) => (x.key === p.key ? def : x));
      await writeSchema(tx, c.id, c.schema, next);
      for (const x of viewPlan) await tx`update hord.views set config = ${sql.json(x.config)} where id = ${x.id}`;
    });
    if (viewsSaid) said = `${p.name} is now ${TYPE_WORDS[type] ?? type}.${viewsSaid}`;
    await logEvent(who, "column_retype", null, c.id, { key: p.key, from: p.type, to: type, kept: plan.length - lost, cleared: lost });
    return { collection: c.slug, ...(said ? { said } : {}), column: def, keep: plan.length - lost, lose: lost };
  }

  throw new HordError("op is add, rename, describe, icon, formula, infobox, rollup, retype, move, order, width, wrap, calc, option, option_rename, option_tint, option_order, option_group, option_start, option_remove, option_restore, delete, restore, hide or show.");
}

// A new column joins every view that lists its columns, beside the column it was added from where there is one.
async function addToViews(views: any[], key: string, args: { beside?: string; side?: "left" | "right" }) {
  for (const v of views) {
    const cols: string[] | undefined = v.config?.columns;
    if (!cols) continue;
    const i = args.beside ? cols.indexOf(args.beside) : -1;
    const next = [...cols];
    next.splice(i < 0 ? next.length : args.side === "left" ? i : i + 1, 0, key);
    await saveViewColumns(v.id, next);
  }
}

// A formula that parses, names only columns this table has, and doesn't come back round to itself.
function checkFormula(schema: PropDef[], src: unknown, self: string): string {
  const text = String(src ?? "").trim();
  const names = formulaProps(text);
  for (const n of names) {
    if (fold(n) === fold(self)) throw new HordError("A formula can't read its own column.");
    if (!schema.some((p) => fold(p.name) === fold(n))) throw new HordError(`The formula reads "${n}", and this table has no column called that.`);
  }
  const reads = (name: string, seen: Set<string>): boolean => {
    const p = schema.find((x) => fold(x.name) === fold(name));
    if (!p || p.type !== "formula" || !p.formula) return false;
    if (fold(p.name) === fold(self)) return true;
    if (seen.has(p.key)) return false;
    seen.add(p.key);
    return formulaProps(p.formula).some((n) => reads(n, seen));
  };
  if (names.some((n) => reads(n, new Set()))) throw new HordError("The formula reads a formula that reads this one, so neither could be worked out.");
  return text;
}

async function saveSchema(c: Collection, schema: PropDef[]) {
  await writeSchema(sql, c.id, c.schema, schema);
}

// HORD-145 (21 Dec): every column change reads the table's whole column list, changes it and saves it back. The save only
// lands if the list is still the one that was read; otherwise another change got there first, and the whole edit runs
// again on the fresh list (editColumn below), so neither change is lost.
async function writeSchema(db: any, id: string, before: PropDef[], next: PropDef[]) {
  const done = await db`update hord.collections set schema = ${sql.json(next as any)}, updated_at = now()
    where id = ${id} and schema = ${sql.json(before as any)}::jsonb returning id`;
  if (!done.length) throw new SchemaChanged("The table's columns changed while this change was being made.");
}


async function saveViewColumns(viewId: string, columns: string[]) {
  await sql`update hord.views set config = jsonb_set(coalesce(config, '{}'::jsonb), '{columns}', ${sql.json(columns as any)}) where id = ${viewId}`;
}

// ---------- New tables (HORD-20) ----------
// Keith makes a table from an area: a name and a starting shape. Every table keeps when each row was kept and changed.
// "tasks" adds a status (To do, Doing, Done) and a due date, with an open table and a board.

export const TABLE_SHAPES = ["blank", "tasks"];

// An import (HORD-56) brings its own columns: the file's header names, with the types Keith checked in the preview.
function importedColumns(list: unknown, schema: PropDef[]): PropDef[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new HordError("columns must be a list.");
  if (list.length > 60) throw new HordError("A table takes 60 imported columns at most.");
  const out: PropDef[] = [];
  for (const raw of list) {
    const type = String(raw?.type ?? "text");
    if (!NEW_COLUMN_TYPES.includes(type)) throw new HordError(`An imported column is one of: ${NEW_COLUMN_TYPES.join(", ")}.`);
    const base = String(raw?.name ?? "").trim().slice(0, 56) || "Column";
    let name = base;
    for (let n = 2; [...schema, ...out].some((p) => fold(p.name) === fold(name)); n++) name = `${base} ${n}`;
    const def: PropDef = { key: newKey(name, [...schema, ...out, { key: "created_at" }, { key: "updated_at" }]), name, type: type as PropDef["type"] };
    if (WITH_OPTIONS.includes(type)) {
      const names = [...new Set((Array.isArray(raw?.options) ? raw.options : []).map((o: unknown) => String(o).trim().slice(0, 60)).filter(Boolean))] as string[];
      if (names.length > 50) throw new HordError(`${name} has more than 50 different values, too many for a select or tags column. Make it text.`);
      def.options = names.map((n) => ({ name: n }));
    }
    out.push(def);
  }
  return out;
}

export async function createCollection(args: { name?: string; area?: string | null; shape?: string; icon?: string; columns?: unknown; title_name?: string }, who: Actor) {
  const name = String(args.name ?? "").trim();
  if (!name) throw new HordError("A table needs a name.");
  if (name.length > 80) throw new HordError("Table names are 80 characters at most.");
  const shape = String(args.shape ?? "blank");
  if (!TABLE_SHAPES.includes(shape)) throw new HordError(`A table starts as one of: ${TABLE_SHAPES.join(", ")}.`);
  const icon = String(args.icon ?? (shape === "tasks" ? "check-square" : "table"));
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(icon) || icon.length > 40) throw new HordError(`"${icon}" isn't an icon name.`);
  const [area] = args.area ? await sql`select id, slug from hord.areas where slug = ${args.area}` : [null];
  if (args.area && !area) throw new HordError(`Unknown area "${args.area}".`, "not_found");
  const taken = await sql`select slug, name from hord.collections`;
  if (taken.some((c: any) => fold(c.name) === fold(name))) throw new HordError(`There's already a table called ${name}.`);
  const slug = newSlug(name, taken.map((c: any) => c.slug));
  const titleName = String(args.title_name ?? "").trim().slice(0, 60) || "Name";
  const schema: PropDef[] = [{ key: "title", name: titleName, type: "title" }];
  if (args.columns !== undefined && shape !== "blank") throw new HordError("An import starts from a blank table.");
  schema.push(...importedColumns(args.columns, schema));
  if (shape === "tasks") {
    schema.push({ key: "status", name: "Status", type: "status", options: [
      { name: "To do", group: "todo" }, { name: "Doing", group: "in_progress" }, { name: "Done", group: "complete" }] });
    schema.push({ key: "due", name: "Due", type: "date" });
  }
  const free = (n: string) => { let x = n; for (let i = 2; schema.some((p) => fold(p.name) === fold(x)); i++) x = `${n} ${i}`; return x; };
  schema.push({ key: "created_at", name: free("Created"), type: "created_time" }, { key: "updated_at", name: free("Last edited"), type: "last_edited_time" });
  const views = shape === "tasks"
    ? [
      { name: "Open", kind: "table", config: { filter: [{ key: "status", op: "group_is_not", value: "complete" }], sort: [{ key: "due", dir: "asc" }], group_by: "status", group_order: ["Doing", "To do"] } },
      { name: "Board", kind: "board", config: { filter: [{ key: "status", op: "group_is_not", value: "complete" }], sort: [{ key: "updated_at", dir: "asc" }], group_by: "status", group_order: ["To do", "Doing"] } },
    ]
    : [{ name: "All", kind: "table", config: { sort: [{ key: "updated_at", dir: "desc" }] } }];
  const id = await sql.begin(async (tx: any) => {
    const [c] = await tx`insert into hord.collections (slug, name, schema, icon, area_id)
      values (${slug}, ${name}, ${sql.json(schema as any)}, ${icon}, ${area?.id ?? null}) returning id`;
    for (const [i, v] of views.entries()) {
      await tx`insert into hord.views (collection_id, name, kind, config, position) values (${c.id}, ${v.name}, ${v.kind}, ${sql.json(v.config as any)}, ${i})`;
    }
    return c.id;
  });
  await logEvent(who, "collection_create", null, id, { slug, shape, area: area?.slug ?? null, ...(args.columns ? { imported: (args.columns as unknown[]).length } : {}) });
  return { slug, name, icon, area: area?.slug ?? null, schema };
}

// ---------- Views (HORD-18) ----------
// Keith adds a view and sets its name, table or board, filter, sort and grouping on screen. Filters and sorts are
// checked exactly as Claude's queries are, then kept with canonical keys. A board needs a status or select to group by.

// A table groups by any column but the title and short id (HORD-43); a board only by one with options, since moving a card writes it.
const UNGROUPABLE = ["title", "unique_id"];
const NOT_YET_GROUPABLE = ["multi_select", "checkbox"]; // a row with several tags would sit in several groups
const BOARDABLE = ["status", "select"];
const VIEW_KINDS = ["table", "board", "calendar", "gallery"];

function viewShape(schema: PropDef[], args: any, current: any) {
  const cfg: any = { ...(current ?? {}) };
  if (args.filter !== undefined) {
    if (args.filter === null || (Array.isArray(args.filter) && !args.filter.length)) delete cfg.filter;
    else {
      normaliseFilter(schema, args.filter, new Date()); // throws with a plain reason if anything is off
      const canon = (f: any): any => Array.isArray(f?.any) ? { any: f.any.map(canon) }
        : { key: findProp(schema, f.key).key, op: f.op, ...(f.value !== undefined ? { value: f.value } : {}) };
      cfg.filter = args.filter.map(canon);
    }
  }
  if (args.sort !== undefined) {
    if (args.sort === null || (Array.isArray(args.sort) && !args.sort.length)) delete cfg.sort;
    else {
      normaliseSort(schema, args.sort);
      cfg.sort = args.sort.map((x: any) => ({ key: findProp(schema, x.key).key, dir: x.dir === "desc" ? "desc" : "asc" }));
    }
  }
  if (args.group_by !== undefined) {
    // HORD-92: "no grouping" is kept as an explicit null. A table view with no group_by at all still groups by its
    // status, as it always has, so only a null says the grouping was taken away.
    if (args.group_by === null || args.group_by === "") { cfg.group_by = null; delete cfg.group_order; }
    else {
      const g = findProp(schema, args.group_by);
      if (UNGROUPABLE.includes(g.type)) throw new HordError(`Every row has its own ${g.name}, so it can't group them. Pick another column.`);
      if (NOT_YET_GROUPABLE.includes(g.type)) throw new HordError(`${g.name} can't group rows yet. Pick another column.`);
      if (cfg.group_by !== g.key) delete cfg.group_order;
      cfg.group_by = g.key;
    }
  }
  // A calendar places rows by one date column (HORD-59). Dragging a row to another day writes that column.
  if (args.date_by !== undefined) {
    if (args.date_by === null || args.date_by === "") delete cfg.date_by;
    else {
      const d = findProp(schema, args.date_by);
      if (d.type !== "date") throw new HordError(`A calendar places rows by a date column; ${d.name} isn't one.`);
      cfg.date_by = d.key;
    }
  }
  // HORD-22: a gallery shows each row as a card led by a picture from one image (or link) column.
  if (args.cover !== undefined) {
    if (args.cover === null || args.cover === "") delete cfg.cover;
    else {
      const c = findProp(schema, args.cover);
      if (c.type !== "image" && c.type !== "url") throw new HordError(`A gallery's cards show a picture from an image column; ${c.name} isn't one.`);
      cfg.cover = c.key;
    }
  }
  // HORD-101: a table view may keep its title column in place while the rest swipe sideways. Off unless asked.
  if (args.freeze_title !== undefined) {
    if (args.freeze_title === true) cfg.freeze_title = true; else delete cfg.freeze_title;
  }
  // How a row opens on a computer (HORD-46): beside the table by default; a view may ask for the centre instead.
  if (args.open_as !== undefined) {
    if (args.open_as === null || args.open_as === "side") delete cfg.open_as;
    else if (args.open_as === "centre") cfg.open_as = "centre";
    else throw new HordError("Rows open at the side or in the centre.");
  }
  return cfg;
}

function boardCheck(schema: PropDef[], kind: string, cfg: any) {
  if (kind === "calendar" && !schema.some((p) => p.key === cfg.date_by && p.type === "date")) {
    const d = schema.find((p) => p.type === "date");
    if (!d) throw new HordError("A calendar needs a date column to place rows by. Add one first.");
    cfg.date_by = d.key;
  }
  if (kind === "gallery" && !cfg.cover) {
    const img = schema.find((p) => p.type === "image");
    if (img) cfg.cover = img.key;
  }
  const g = cfg.group_by && schema.find((p) => p.key === cfg.group_by);
  if (kind === "board" && g && !BOARDABLE.includes(g.type)) throw new HordError(`A board sorts cards by a status or select column; ${g.name} is neither.`);
}

export async function editView(args: {
  collection?: string; op?: string; view?: string; name?: string; kind?: string;
  filter?: unknown; sort?: unknown; group_by?: string | null; freeze_title?: boolean | null; open_as?: string | null; date_by?: string | null; cover?: string | null; config?: unknown; position?: number;
}, who: Actor) {
  let c = await getCollection(String(args.collection ?? ""));
  const views = await getViews(c.id);
  // HORD-146: a board with no status or select column, or a calendar with no date column, gets one added for it rather
  // than a refusal, and the reply says what Hord added.
  let said: string | undefined;
  const fitFor = async (kind: string, cfg: any) => {
    if (kind === "board" && !cfg.group_by) {
      const g = c.schema.find((p) => p.type === "status") ?? c.schema.find((p) => p.type === "select");
      if (g) { cfg.group_by = g.key; return; }
      const out: any = await editColumn({ collection: c.slug, op: "add", name: "Status", type: "select", options: ["To do", "Doing", "Done"] }, who);
      cfg.group_by = out.column.key;
      said = `${c.name} had no status or select column to sort cards by, so Hord added ${out.column.name} (To do, Doing, Done).`;
    }
    if (kind === "calendar" && !cfg.date_by && !c.schema.some((p) => p.type === "date")) {
      const out: any = await editColumn({ collection: c.slug, op: "add", name: "Date", type: "date" }, who);
      cfg.date_by = out.column.key;
      said = `${c.name} had no date column to place rows by, so Hord added ${out.column.name}.`;
    }
    c = await getCollection(c.slug);
  };
  const kindOf = (k: unknown, fallback: string) => {
    const kind = String(k ?? fallback);
    if (!VIEW_KINDS.includes(kind)) throw new HordError("A view is a table, a board, a calendar or a gallery.");
    return kind;
  };
  const nameOf = (n: unknown) => {
    const s = String(n ?? "").trim();
    if (!s) throw new HordError("A view needs a name.");
    if (s.length > 40) throw new HordError("View names are 40 characters at most.");
    return s;
  };

  if (args.op === "create") {
    const name = nameOf(args.name);
    const kind = kindOf(args.kind, "table");
    const cfg = viewShape(c.schema, args, {});
    await fitFor(kind, cfg);
    boardCheck(c.schema, kind, cfg);
    const position = views.reduce((m: number, v: any) => Math.max(m, v.position ?? 0), -1) + 1;
    const [v] = await sql`insert into hord.views (collection_id, name, kind, config, position)
      values (${c.id}, ${name}, ${kind}, ${sql.json(cfg)}, ${position}) returning id, name, kind, config, position`;
    await logEvent(who, "view_create", null, c.id, { view: v.id, kind });
    return said ? { ...v, said } : v;
  }

  if (args.op === "update") {
    const v: any = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to change.", "not_found");
    const name = args.name !== undefined ? nameOf(args.name) : v.name;
    const kind = kindOf(args.kind, v.kind);
    const cfg = viewShape(c.schema, args, v.config);
    if (kind !== v.kind) await fitFor(kind, cfg);
    if (kind === "board" && !cfg.group_by) throw new HordError("A board needs something to group by.");
    boardCheck(c.schema, kind, cfg);
    const [out] = await sql`update hord.views set name = ${name}, kind = ${kind}, config = ${sql.json(cfg)}
      where id = ${v.id} returning id, name, kind, config, position`;
    await logEvent(who, "view_update", null, c.id, { view: v.id });
    return said ? { ...out, said } : out;
  }

  // HORD-52: a view's tab menu copies, removes and (from the toast) puts back a view. A copy sits just after its source.
  if (args.op === "duplicate") {
    const v: any = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to copy.", "not_found");
    const name = nameOf(args.name ?? `${v.name.slice(0, 35)} copy`);
    const out = await sql.begin(async (tx: any) => {
      await tx`update hord.views set position = position + 1 where collection_id = ${c.id} and position > ${v.position}`;
      const [n] = await tx`insert into hord.views (collection_id, name, kind, config, position)
        values (${c.id}, ${name}, ${v.kind}, ${sql.json(v.config ?? {})}, ${v.position + 1}) returning id, name, kind, config, position`;
      return n;
    });
    await logEvent(who, "view_create", null, c.id, { view: out.id, kind: out.kind, from: v.id });
    return out;
  }

  if (args.op === "remove") {
    const v: any = views.find((x: any) => x.id === args.view);
    if (!v) throw new HordError("Say which view to remove.", "not_found");
    if (views.length < 2) throw new HordError("A table keeps at least one view.");
    await sql`delete from hord.views where id = ${v.id}`;
    await logEvent(who, "view_remove", null, c.id, { view: v.id, name: v.name });
    return v;
  }

  if (args.op === "restore") {
    const id = String(args.view ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HordError("Say which view to put back.");
    if (views.some((x: any) => x.id === id)) throw new HordError("That view is already here.");
    const name = nameOf(args.name);
    const kind = kindOf(args.kind, "table");
    const cfg = args.config;
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg) || JSON.stringify(cfg).length > 20000) throw new HordError("A view's settings are an object.");
    const position = Number.isInteger(args.position) ? Number(args.position) : views.length;
    const out = await sql.begin(async (tx: any) => {
      await tx`update hord.views set position = position + 1 where collection_id = ${c.id} and position >= ${position}`;
      const [n] = await tx`insert into hord.views (id, collection_id, name, kind, config, position)
        values (${id}, ${c.id}, ${name}, ${kind}, ${sql.json(cfg as any)}, ${position}) returning id, name, kind, config, position`;
      return n;
    });
    await logEvent(who, "view_create", null, c.id, { view: out.id, kind, restored: true });
    return out;
  }

  throw new HordError("op is create, update, duplicate, remove or restore.");
}

// ---------- Moving a row to another table (HORD-54) ----------
// A value goes to the column of the same name in the new table when it fits there: converted as a retype would, and for a
// select, status or tags column only to options the new table already has. Values that don't fit are dropped, after Keith
// has seen which (a dry run first, as with a retype). The row keeps its id, title, body and links; it takes the new
// table's next short id. Undo moves it back with the values it had (props), and its old short id when that is still free.

export async function moveRow(args: { id?: string; to?: string; confirm?: boolean; props?: Record<string, unknown>; num?: number }, who: Actor) {
  const { record, collection: from } = await fetchRecord(String(args.id ?? ""));
  if (!from) throw new HordError("Only table rows move between tables; a page moves between areas and pages.");
  const to = await getCollection(String(args.to ?? ""));
  if (to.id === from.id) throw new HordError(`${record.title} is already in ${to.name}.`);
  // Undo hands back the row's own values, already in this table's keys.
  const plan = args.props
    ? { keep: validateProps(to.schema, args.props, { partial: false }), drop: [] as { name: string; value: unknown }[] }
    : planMove(from.schema, to.schema, record.props ?? {});
  for (const k of Object.keys(plan.keep)) if (plan.keep[k] === null) delete plan.keep[k];
  const kept = Object.keys(plan.keep).map((k) => to.schema.find((p) => p.key === k)!.name);
  if (!args.confirm) return { id: record.id, to: to.slug, keep: kept, drop: plan.drop, dry_run: true };
  const before = { collection: from.slug, props: record.props ?? {}, num: record.num ?? null };
  const [r] = await sql.begin(async (tx: any) => {
    await tx`select pg_advisory_xact_lock(hashtext(${"hord.records.num:" + to.id}))`;
    const [free] = args.num ? await tx`select not exists (select 1 from hord.records where collection_id = ${to.id} and num = ${args.num}) as ok` : [{ ok: false }];
    const [{ next }] = await tx`select coalesce(max(num), 0) + 1 as next from hord.records where collection_id = ${to.id}`;
    return await tx`update hord.records set collection_id = ${to.id}, props = ${sql.json(plan.keep as any)},
        num = ${free.ok ? args.num : next}, source_ref = null, updated_at = now()
      where id = ${record.id} returning *`;
  });
  await logEvent(who, "row_move", r.id, to.id, { from: from.slug, to: to.slug, dropped: plan.drop.map((d) => d.name) });
  return { ...recordOut(r, to), from: before, dropped: plan.drop };
}
