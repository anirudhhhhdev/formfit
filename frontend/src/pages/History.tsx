import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Skeleton } from "../components/Feedback";
import { api } from "../lib/api";
import { clock, duration, exLabel, fmtDate, fmtTime, scoreClass } from "../lib/format";
import type { Page, Session } from "../lib/types";
import { useSavedWorkouts } from "../lib/use-saved-workouts";
import { EXERCISE_LIST, type ExerciseId } from "../pose/rules";

function fetchPage(filter: ExerciseId | "", cursor: string | null) {
  const q = new URLSearchParams({ limit: "15" });
  if (filter) q.set("exercise", filter);
  if (cursor) q.set("cursor", cursor);
  return api<Page<Session>>(`/api/sessions?${q}`);
}

export default function History() {
  const saved = useSavedWorkouts();
  const [filter, setFilter] = useState<ExerciseId | "">("");
  const [items, setItems] = useState<Session[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // each filter change or newly saved workout starts a new list; answers for an older filter are ignored
  useEffect(() => {
    let current = true;
    fetchPage(filter, null)
      .then((page) => { if (current) { setItems(page.items); setCursor(page.next_cursor); } })
      .catch((e) => { if (current) setError((e as Error).message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [filter, saved]);

  function changeFilter(next: ExerciseId | "") {
    setFilter(next);
    setItems([]);
    setCursor(null);
    setError(null);
    setLoading(true);
  }

  async function loadMore() {
    setLoading(true);
    try {
      const page = await fetchPage(filter, cursor);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.next_cursor);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>History</h1>
          <p className="sub">Every saved session, newest first. Open one for the rep-by-rep breakdown.</p>
        </div>
        <label className="select">
          <span className="sr-only">Exercise</span>
          <select value={filter} onChange={(e) => changeFilter(e.target.value as ExerciseId | "")}>
            <option value="">All exercises</option>
            {EXERCISE_LIST.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>
      </header>
      {error && <p className="alert" role="alert">{error}</p>}

      <div className="table-wrap">
        <table className="table sessions">
          <thead>
            <tr>
              <th>Date</th><th>Exercise</th><th className="r" title="For planks: time held">Reps</th><th className="r">Sets</th>
              <th className="r">Form</th><th className="r hide-sm" title="Average probability of a clean rep from a classifier trained on synthetic reps">Model %</th><th className="hide-sm" title="Experimental: tested only on simulated sets">Fatigue <small>(exp.)</small></th><th className="hide-sm">Length</th><th aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <td>
                  <Link to={`/history/${s.id}`} className="row-link">{fmtDate(s.started_at)}</Link>
                  <span className="muted tiny block">{fmtTime(s.started_at)}{s.source === "upload" ? " · video" : ""}
                    {s.demo && <span className="tag demo">demo</span>}</span>
                </td>
                <td>{exLabel(s.exercise)}</td>
                <td className="r num">{s.summary?.hold_s ? clock(s.summary.hold_s) : s.summary?.total_reps ?? 0}</td>
                <td className="r num">{s.summary?.sets ?? 0}</td>
                <td className={"r num " + scoreClass(s.summary?.avg_score)}>{s.summary?.avg_score ?? "—"}</td>
                <td className="r num hide-sm">{s.summary?.avg_model_score ?? "—"}</td>
                <td className="hide-sm">{s.fatigue?.detected ? <span className="tag warn">from rep {s.fatigue.onset_rep}</span> : <span className="muted">—</span>}</td>
                <td className="hide-sm muted">{duration(s.duration_s)}</td>
                <td className="r"><Link to={`/history/${s.id}`} aria-label="Open session" className="chev"><ChevronRight size={16} /></Link></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && items.length === 0 && (
          <div className="empty">
            <p>No sessions {filter ? `for ${exLabel(filter)} ` : ""}yet.</p>
            <p className="muted">Finish a set on <Link to="/train">Train</Link> or <Link to="/upload">upload a video</Link> and it shows up here.</p>
          </div>
        )}
        {loading && <div className="pad"><Skeleton rows={4} /></div>}
      </div>
      {cursor && !loading && <button className="btn more" onClick={() => void loadMore()}>Load older sessions</button>}
    </div>
  );
}
