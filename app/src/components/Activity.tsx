// 26 weeks of an area's activity, one square a day, Monday at the top (HORD-26, frame J). The squares stretch to fill
// their card (Keith, 9 Dec). The area's gem colour at four strengths
// (Keith, 19 Dec); no gold, which is spent elsewhere.
import { dayNum, londonToday, ymd } from "@/lib/dates";

const WEEKS = 26;
const level = (n: number) => (n <= 0 ? 0 : n <= 2 ? 1 : n <= 5 ? 2 : n <= 10 ? 3 : 4);
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function Activity({ days }: { days: Record<string, number> | null }) {
  const today = dayNum(londonToday());
  const monday = today - ((new Date(today * 864e5).getUTCDay() + 6) % 7);
  const start = monday - (WEEKS - 1) * 7;
  const cells = [], months = [];
  let total = 0, lastMonth = "";
  for (let w = 0; w < WEEKS; w++) {
    const first = ymd(start + w * 7);
    const m = new Date(`${first}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" });
    if (m !== lastMonth) { if (w > 0 || new Date(`${first}T12:00:00Z`).getUTCDate() <= 7) months.push(<span key={w} style={{ gridColumn: w + 1 }}>{m}</span>); lastMonth = m; }
    for (let d = 0; d < 7; d++) {
      const t = start + w * 7 + d, day = ymd(t);
      if (t > today) { cells.push(<span key={day} className="sq later" />); continue; }
      const n = days?.[day] ?? 0;
      total += n;
      cells.push(<span key={day} className={`sq l${level(n)}`} title={`${n ? `${n} ${n === 1 ? "change" : "changes"}` : "Nothing"} on ${short(day)}`} />);
    }
  }
  return (
    <div className="activity">
      <div className="sqs" role="img" aria-label={days ? `${total} ${total === 1 ? "change" : "changes"} in the last 26 weeks` : "Activity is loading"}>{cells}</div>
      <div className="months" aria-hidden="true">{months}</div>
    </div>
  );
}
