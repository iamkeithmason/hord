// Dates in London. Tests pin "today" through window.__HORD_TEST__.today.
declare global { interface Window { __HORD_TEST__?: { today?: string; api: (action: string, body: any) => Promise<any> }; __HORD_CALLS__?: unknown[] } }

export function londonToday(): string {
  if (window.__HORD_TEST__?.today) return window.__HORD_TEST__.today;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}
export const dayNum = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / 864e5;
export const isoDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date(iso));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Spans of a week or more are counted in weeks (Keith, 9 Dec 2026), then months past twelve weeks.
export function span(days: number) {
  if (days < 7) return plural(days, "day");
  if (days < 84) return plural(Math.round(days / 7), "week");
  return plural(Math.round(days / 30.4), "month");
}
export function duePhrase(due: string): { text: string; over: boolean } {
  const d = dayNum(due) - dayNum(londonToday());
  if (d < 0) return { text: `${span(-d)} over`, over: true };
  if (d === 0) return { text: "due today", over: false };
  if (d === 1) return { text: "due tomorrow", over: false };
  const date = new Date(`${due}T12:00:00Z`);
  if (d <= 6) return { text: `due ${date.toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" })}`, over: false };
  const sameYear = due.slice(0, 4) === londonToday().slice(0, 4);
  return { text: `due ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" })}`, over: false };
}
export function age(iso: string) {
  const n = dayNum(londonToday()) - dayNum(isoDay(iso));
  return n <= 0 ? "today" : span(n);
}
export const longDate = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const stamp = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

// HORD-150: the days a span such as "this week" stands for, first and last. Mirrors spanOf in the server's model.ts,
// which does the filtering; here it only says the days under the filter.
export function spanOf(value: string, today = londonToday()): [string, string] | null {
  const [which, unit] = value.split(" "), now = dayNum(today);
  const y = +today.slice(0, 4), mo = +today.slice(5, 7) - 1, d = +today.slice(8, 10);
  const at = (yy: number, mm: number, dd: number) => ymd(Date.UTC(yy, mm, dd) / 864e5);
  if (unit === "day") { const t = ymd(now + (which === "this" ? 0 : which === "past" ? -1 : 1)); return [t, t]; }
  if (which === "this") {
    if (unit === "week") { const mon = now - ((new Date(now * 864e5).getUTCDay() + 6) % 7); return [ymd(mon), ymd(mon + 6)]; }
    return unit === "month" ? [at(y, mo, 1), at(y, mo + 1, 0)] : unit === "year" ? [at(y, 0, 1), at(y, 11, 31)] : null;
  }
  if (which !== "past" && which !== "next") return null;
  if (unit === "week") return which === "past" ? [ymd(now - 6), today] : [today, ymd(now + 6)];
  if (unit !== "month" && unit !== "year") return null;
  const far = mo + (which === "past" ? -1 : 1) * (unit === "month" ? 1 : 12);
  const day = Math.min(d, new Date(Date.UTC(y, far + 1, 0)).getUTCDate());
  return which === "past" ? [at(y, far, day + 1), today] : [today, at(y, far, day - 1)];
}

// A day typed in Keith's words (HORD-35): today, tomorrow, yesterday, +7d, -3d, +2w, 2026-12-31, 31/12/2026, 31/12,
// "31 Dec 2026" or "31 dec". Returns YYYY-MM-DD, or null when it isn't a day. Day before month, as in Britain.
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
export function ymd(t: number) { return new Date(t * 864e5).toISOString().slice(0, 10); }
export function parseDay(input: string, today = londonToday()): string | null {
  const s = input.trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return null;
  const now = dayNum(today);
  if (s === "today") return today;
  if (s === "tomorrow") return ymd(now + 1);
  if (s === "yesterday") return ymd(now - 1);
  const rel = s.match(/^([+-])\s?(\d{1,4})\s?([dw])$/);
  if (rel) return ymd(now + (rel[1] === "-" ? -1 : 1) * Number(rel[2]) * (rel[3] === "w" ? 7 : 1));
  const real = (y: number, m: number, d: number) => {
    const out = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return m >= 1 && m <= 12 && d >= 1 && ymd(dayNum(out)) === out ? out : null;
  };
  const year = +today.slice(0, 4);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return real(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/);
  if (m) return real(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : year, +m[2], +m[1]);
  m = s.match(/^(\d{1,2}) ([a-z]{3})[a-z]*,? ?(\d{4})?$/);
  if (m && MONTHS.includes(m[2])) return real(m[3] ? +m[3] : year, MONTHS.indexOf(m[2]) + 1, +m[1]);
  return null;
}
