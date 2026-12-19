// HORD-105: formula columns that stay live. A small language, scoped by the five formulas Keith's Notion uses (Lurûn's
// Timeline year, Start Moon and Tide; the Lexicon's letter check; Stromata's prospect score): numbers and text, the
// row's own columns by prop("Name"), arithmetic, comparison, if, and a few text and number functions. Worked out each
// time a row is read, so a value is never stale. Pure: no database, tested in formula_test.ts.
import { HordError } from "./model.ts";

export type Value = number | string | boolean | null | Value[];
type Node =
  | { k: "num"; v: number } | { k: "str"; v: string } | { k: "bool"; v: boolean }
  | { k: "prop"; name: string } | { k: "un"; op: string; a: Node } | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };

const FNS: Record<string, [number, number]> = {
  if: [3, 3], ifs: [3, 99], mod: [2, 2], floor: [1, 1], ceil: [1, 1], round: [1, 2], abs: [1, 1], min: [1, 99], max: [1, 99],
  lower: [1, 1], upper: [1, 1], length: [1, 1], replaceAll: [3, 3], replace: [3, 3], contains: [2, 2], test: [2, 2],
  empty: [1, 1], format: [1, 1], toNumber: [1, 1], concat: [1, 99], and: [2, 99], or: [2, 99], not: [1, 1],
  sum: [1, 99], join: [2, 2],
};
export const FORMULA_FUNCTIONS = Object.keys(FNS);

// ---------- Reading the text ----------
type Tok = { t: "num" | "str" | "id" | "op"; v: string; at: number };
function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = src.slice(i).match(/^(\d+\.?\d*|\.\d+)/);
      if (!m) throw new HordError(`The formula has a stray "." at ${i + 1}.`);
      out.push({ t: "num", v: m[0], at: i }); i += m[0].length; continue;
    }
    if (c === '"' || c === "'" || c === "“" || c === "‘") {
      const close = c === "“" ? "”" : c === "‘" ? "’" : c;
      let s = "", j = i + 1;
      while (j < src.length && src[j] !== close) { if (src[j] === "\\" && j + 1 < src.length) j++; s += src[j++]; }
      if (j >= src.length) throw new HordError("The formula has text that's opened with a quote and never closed.");
      out.push({ t: "str", v: s, at: i }); i = j + 1; continue;
    }
    if (/[\p{L}_]/u.test(c)) {
      const m = src.slice(i).match(/^[\p{L}_][\p{L}\p{N}_]*/u)!;
      out.push({ t: "id", v: m[0], at: i }); i += m[0].length; continue;
    }
    const two = src.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) { out.push({ t: "op", v: two, at: i }); i += 2; continue; }
    if ("+-*/%()<>,!^".includes(c)) { out.push({ t: "op", v: c, at: i }); i++; continue; }
    throw new HordError(`The formula can't use "${c}" (at ${i + 1}).`);
  }
  return out;
}

const PREC: Record<string, number> = { "||": 1, or: 1, "&&": 2, and: 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6, "^": 7 };

/** Parses a formula, or throws a HordError saying what's wrong in plain words. */
export function parseFormula(src: string): Node {
  const text = String(src ?? "").trim();
  if (!text) throw new HordError("A formula column needs a formula.");
  if (text.length > 2000) throw new HordError("A formula is 2,000 characters at most.");
  const ts = tokens(text);
  let i = 0;
  const peek = () => ts[i], next = () => ts[i++];
  const expect = (v: string) => {
    const t = next();
    if (!t || t.v !== v) throw new HordError(t ? `The formula expected "${v}" at ${t.at + 1}, not "${t.v}".` : `The formula ends where it expected "${v}".`);
  };
  function primary(): Node {
    const t = next();
    if (!t) throw new HordError("The formula ends too soon.");
    if (t.t === "num") return { k: "num", v: Number(t.v) };
    if (t.t === "str") return { k: "str", v: t.v };
    if (t.t === "op" && t.v === "(") { const e = expr(0); expect(")"); return e; }
    if (t.t === "op" && (t.v === "-" || t.v === "!")) return { k: "un", op: t.v, a: unary() };
    if (t.t === "id") {
      if (t.v === "true" || t.v === "false") return { k: "bool", v: t.v === "true" };
      if (t.v === "not") return { k: "un", op: "!", a: unary() };
      if (peek()?.v !== "(") throw new HordError(`The formula names "${t.v}" without brackets. Write a column as prop("${t.v}").`);
      next();
      const args: Node[] = [];
      if (peek()?.v !== ")") { args.push(expr(0)); while (peek()?.v === ",") { next(); args.push(expr(0)); } }
      expect(")");
      if (t.v === "prop") {
        if (args.length !== 1 || args[0].k !== "str") throw new HordError('prop takes one column name in quotes, such as prop("Year").');
        return { k: "prop", name: args[0].v };
      }
      const fn = Object.keys(FNS).find((f) => f.toLowerCase() === t.v.toLowerCase());
      if (!fn) throw new HordError(`The formula doesn't know "${t.v}". It knows: prop, ${FORMULA_FUNCTIONS.join(", ")}.`);
      const [lo, hi] = FNS[fn];
      if (args.length < lo || args.length > hi) throw new HordError(`${fn} takes ${lo === hi ? lo : `${lo} or more`} ${lo === 1 && hi === 1 ? "value" : "values"}.`);
      if (fn === "ifs" && args.length % 2 === 0) throw new HordError("ifs takes pairs of test and value, then a value for when none holds.");
      return { k: "call", fn, args };
    }
    throw new HordError(`The formula has "${t.v}" where a value should be (at ${t.at + 1}).`);
  }
  function unary(): Node { return primary(); }
  function expr(min: number): Node {
    let a = primary();
    for (;;) {
      const t = peek();
      const op = t && (t.t === "op" || (t.t === "id" && (t.v === "and" || t.v === "or"))) ? t.v : null;
      const p = op ? PREC[op] : undefined;
      if (!op || p === undefined || p < min) return a;
      next();
      const b = expr(op === "^" ? p : p + 1);
      a = { k: "bin", op: op === "and" ? "&&" : op === "or" ? "||" : op, a, b };
    }
  }
  const tree = expr(0);
  if (i < ts.length) throw new HordError(`The formula has more after a complete value: "${ts[i].v}" at ${ts[i].at + 1}.`);
  return tree;
}

/** The column names a formula reads, as written. */
export function formulaProps(src: string): string[] {
  const out = new Set<string>();
  const walk = (n: Node) => {
    if (n.k === "prop") out.add(n.name);
    else if (n.k === "un") walk(n.a);
    else if (n.k === "bin") { walk(n.a); walk(n.b); }
    else if (n.k === "call") n.args.forEach(walk);
  };
  walk(parseFormula(src));
  return [...out];
}

/** The formula with one column's name changed, for when the column is renamed. */
export function renameInFormula(src: string, from: string, to: string): string {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return src.replace(new RegExp(`prop\\(\\s*(["'“‘])${esc}(["'”’])\\s*\\)`, "gi"), `prop("${to.replace(/"/g, '\\"')}")`);
}

// ---------- Working it out ----------
const num = (v: Value): number | null => {
  if (v === null || v === "") return null;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (Array.isArray(v)) return v.length === 1 ? num(v[0]) : null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
const str = (v: Value): string => (v === null ? "" : Array.isArray(v) ? v.map(str).join(", ") : typeof v === "number" ? String(Math.round(v * 1e10) / 1e10) : String(v));
const truthy = (v: Value) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== "" && v !== false && v !== 0);
const flat = (vs: Value[]): Value[] => vs.flatMap((v) => (Array.isArray(v) ? flat(v) : [v]));
const MAX_TEXT = 10000;
function regex(p: Value): RegExp {
  const s = str(p);
  if (s.length > 200) throw new Error("pattern too long");
  return new RegExp(s, "gu");
}

/** A formula's value for one row. `get` gives a column's value by name (any case); an error in the row gives null. */
export function evalFormula(tree: Node, get: (name: string) => Value): Value {
  const ev = (n: Node): Value => {
    switch (n.k) {
      case "num": return n.v;
      case "str": return n.v;
      case "bool": return n.v;
      case "prop": return get(n.name);
      case "un": { const a = ev(n.a); if (n.op === "!") return !truthy(a); const x = num(a); return x === null ? null : -x; }
      case "bin": {
        if (n.op === "&&") return truthy(ev(n.a)) && truthy(ev(n.b));
        if (n.op === "||") return truthy(ev(n.a)) || truthy(ev(n.b));
        const a = ev(n.a), b = ev(n.b);
        if (n.op === "+") {
          if (typeof a === "string" || typeof b === "string" || Array.isArray(a) || Array.isArray(b)) return (str(a) + str(b)).slice(0, MAX_TEXT);
          const x = num(a), y = num(b); return x === null || y === null ? null : x + y;
        }
        if (n.op === "==" || n.op === "!=") {
          const same = typeof a === "number" || typeof b === "number" ? num(a) === num(b) : str(a).toLowerCase() === str(b).toLowerCase();
          return n.op === "==" ? same : !same;
        }
        if (["<", "<=", ">", ">="].includes(n.op)) {
          const x = num(a), y = num(b);
          const [l, r]: [number | string, number | string] = x !== null && y !== null ? [x, y] : [str(a), str(b)];
          return n.op === "<" ? l < r : n.op === "<=" ? l <= r : n.op === ">" ? l > r : l >= r;
        }
        const x = num(a), y = num(b);
        if (x === null || y === null) return null;
        if (n.op === "-") return x - y;
        if (n.op === "*") return x * y;
        if (n.op === "/") return y === 0 ? null : x / y;
        if (n.op === "%") return y === 0 ? null : ((x % y) + y) % y;
        if (n.op === "^") return x ** y;
        return null;
      }
      case "call": {
        const A = n.args;
        switch (n.fn) {
          case "if": return truthy(ev(A[0])) ? ev(A[1]) : ev(A[2]);
          case "ifs": { for (let j = 0; j + 1 < A.length; j += 2) if (truthy(ev(A[j]))) return ev(A[j + 1]); return ev(A[A.length - 1]); }
        }
        const v = A.map(ev);
        const n0 = num(v[0]);
        switch (n.fn) {
          case "mod": { const y = num(v[1]); return n0 === null || !y ? null : ((n0 % y) + y) % y; }
          case "floor": return n0 === null ? null : Math.floor(n0);
          case "ceil": return n0 === null ? null : Math.ceil(n0);
          case "round": { const d = num(v[1] ?? 0) ?? 0, f = 10 ** Math.max(0, Math.min(10, d)); return n0 === null ? null : Math.round(n0 * f) / f; }
          case "abs": return n0 === null ? null : Math.abs(n0);
          case "min": case "max": case "sum": {
            const ns = flat(v).map(num).filter((x): x is number => x !== null);
            if (!ns.length) return null;
            return n.fn === "sum" ? ns.reduce((s, x) => s + x, 0) : (n.fn === "min" ? Math.min : Math.max)(...ns);
          }
          case "lower": return str(v[0]).toLowerCase();
          case "upper": return str(v[0]).toUpperCase();
          case "length": return Array.isArray(v[0]) ? v[0].length : str(v[0]).length;
          case "replaceAll": return str(v[0]).slice(0, MAX_TEXT).replace(regex(v[1]), str(v[2]));
          case "replace": return str(v[0]).slice(0, MAX_TEXT).replace(new RegExp(regex(v[1]).source, "u"), str(v[2]));
          case "contains": return Array.isArray(v[0]) ? flat(v[0]).some((x) => str(x).toLowerCase() === str(v[1]).toLowerCase()) : str(v[0]).toLowerCase().includes(str(v[1]).toLowerCase());
          case "test": return new RegExp(regex(v[1]).source, "u").test(str(v[0]).slice(0, MAX_TEXT));
          case "empty": return !truthy(v[0]) && v[0] !== 0 && v[0] !== false;
          case "format": return str(v[0]);
          case "toNumber": return n0;
          case "concat": return v.map(str).join("").slice(0, MAX_TEXT);
          case "join": return Array.isArray(v[0]) ? flat(v[0]).map(str).join(str(v[1])) : str(v[0]);
          case "and": return v.every(truthy);
          case "or": return v.some(truthy);
          case "not": return !truthy(v[0]);
        }
        return null;
      }
    }
  };
  try {
    const out = ev(tree);
    if (typeof out === "number" && !Number.isFinite(out)) return null;
    return Array.isArray(out) ? str(out) : out;
  } catch { return null; }
}
