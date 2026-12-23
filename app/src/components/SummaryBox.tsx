// HORD-104 (Keith, 22 Dec 2026): what a row's text says and what to do with it, above the text. Hord has Claude write it, on the
// tables Keith turns it on for, so it is marked as Claude's and kept apart from his own words. Hiding it folds it to one
// line and stops it being written again; the text below never depends on it.
import { useState } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app";
import { longDate } from "@/lib/dates";
import type { RowSummary } from "@/lib/types";

export function SummaryBox({ id, first }: { id: string; first: RowSummary }) {
  const { fail } = useApp();
  const [hidden, setHidden] = useState(!!first.hidden);
  const put = async (to: boolean) => {
    setHidden(to);
    try { await api("hide_summary", { id, hidden: to }); } catch (e) { setHidden(!to); fail(e); }
  };
  if (hidden) return <button type="button" className="quiet sum-show" id="summary-show" onClick={() => put(false)}>Show Claude's summary</button>;
  return (
    <section className="sum-box" id="summary" aria-label="Claude's summary">
      <p className="sum-text">{first.gist}</p>
      {first.next_step && <p className="sum-text"><span className="sum-k">Worth doing</span>{first.next_step}</p>}
      <div className="sum-foot">
        <span>Claude, {longDate(first.written_at.slice(0, 10))}{first.stale ? ". The text has changed since." : ""}</span>
        <button type="button" className="quiet" id="summary-hide" onClick={() => put(true)}>Hide</button>
      </div>
    </section>
  );
}
