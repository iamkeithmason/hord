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
