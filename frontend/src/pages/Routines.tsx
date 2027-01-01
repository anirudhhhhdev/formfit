import { CalendarDays, Pencil, Play, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Skeleton } from "../components/Feedback";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { exLabel, fmtDate } from "../lib/format";
import { DAYS, itemText, newRun, saveRun, unit, weekday, type Routine, type RoutineInput, type RoutineItem } from "../lib/plan";
import { useSavedWorkouts } from "../lib/use-saved-workouts";
import { EXERCISES, EXERCISE_LIST, type ExerciseId } from "../pose/rules";

const NEW_ITEM: RoutineItem = { exercise: "squat", sets: 3, target: 10, rest_s: 60 };
const EXAMPLE: RoutineInput = {
  name: "Full body", days: [0, 3],
  items: [NEW_ITEM, { exercise: "pushup", sets: 3, target: 8, rest_s: 60 }, { exercise: "plank", sets: 2, target: 30, rest_s: 45 }],
};

export default function Routines() {
  const nav = useNavigate();
  const { user } = useAuth();
  const saved = useSavedWorkouts();
  const [items, setItems] = useState<Routine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; value: RoutineInput } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);   // the routine whose deletion must be confirmed

  useEffect(() => {
    let live = true;
    api<{ items: Routine[] }>("/api/routines")
      .then((r) => { if (live) setItems(r.items); })
      .catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, [saved]);

  function start(r: Routine) {
    saveRun(user!.id, newRun(r));
    nav("/train");
  }

  async function save(value: RoutineInput) {
    const id = editing?.id;
    const saved = await api<Routine>(id ? `/api/routines/${id}` : "/api/routines", { method: id ? "PUT" : "POST", json: value });
    setItems((prev) => (id ? (prev ?? []).map((r) => (r.id === id ? saved : r)) : [...(prev ?? []), saved]));
    setEditing(null);
  }

  async function remove(id: string) {
    setAsking(null);
    try {
      await api(`/api/routines/${id}`, { method: "DELETE" });
      setItems((prev) => (prev ?? []).filter((r) => r.id !== id));
    } catch (e) { setError((e as Error).message); }
  }

  const today = weekday();
  // planned for today first, the rest in the order they were made
  const sorted = [...(items ?? [])].sort((a, b) => Number(b.days.includes(today)) - Number(a.days.includes(today)));

  return (
    <div className="page routines">
      <header className="page-head">
        <div>
          <h1>Routines</h1>
          <p className="sub">Plan exercises, sets and rest once. During the workout FormFit counts, times your rest and moves on.</p>
        </div>
        {!editing && !user?.is_demo && (
          <button className="btn primary" onClick={() => setEditing({ id: null, value: { name: "", days: [], items: [NEW_ITEM] } })} data-testid="new-routine">
            <Plus size={16} /> New routine
          </button>
        )}
      </header>
      {user?.is_demo && <p className="notice">These are example routines. Create a free account to make your own.</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {editing && <RoutineForm key={editing.id ?? "new"} value={editing.value} onSave={save} onCancel={() => setEditing(null)} />}
      {!items && !error && <div className="panel"><Skeleton rows={4} /></div>}
      {items?.length === 0 && !editing && (
        <div className="empty panel">
          <p>No routines yet.</p>
          <button className="btn" onClick={() => setEditing({ id: null, value: EXAMPLE })}>Start from an example</button>
        </div>
      )}

      <div className="routine-list">
        {sorted.map((r) => (
          <article key={r.id} className="panel routine" data-testid="routine" aria-label={r.name}>
            <div className="panel-head">
              <h2>{r.name}</h2>
              {r.days.includes(today) && <span className="tag warn" data-testid="today">Planned today</span>}
            </div>
            <p className="muted days-line"><CalendarDays size={14} aria-hidden="true" /> {r.days.length ? r.days.map((d) => DAYS[d]).join(", ") : "Any day"}</p>
            <ol className="routine-items">
              {r.items.map((i, k) => (
                <li key={k}><span>{exLabel(i.exercise)}</span><b className="num">{itemText(i)}</b><span className="muted">{i.rest_s} s rest</span></li>
              ))}
            </ol>
            <p className="tiny muted" data-testid="last-run">
              {r.last_run ? `Last done ${fmtDate(r.last_run.at)}: ${r.last_run.items_done} of ${r.items.length} exercises. Done ${r.last_run.runs} ${r.last_run.runs === 1 ? "time" : "times"}.` : "Not done yet."}
            </p>
            {asking === r.id ? (
              <div className="row-actions" role="alert">
                <span>Delete this routine? Your workouts stay.</span>
                <button className="btn danger" onClick={() => void remove(r.id)}>Delete</button>
                <button className="btn" onClick={() => setAsking(null)}>Keep</button>
              </div>
            ) : (
              <div className="row-actions">
                <button className="btn primary" onClick={() => start(r)} data-testid="start-routine"><Play size={16} /> Start</button>
                {!user?.is_demo && (
                  <>
                    <button className="btn" onClick={() => setEditing({ id: r.id, value: { name: r.name, days: r.days, items: r.items } })}><Pencil size={14} /> Edit</button>
                    <button className="btn ghost" aria-label={`Delete ${r.name}`} onClick={() => setAsking(r.id)}><Trash2 size={16} /></button>
                  </>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

function RoutineForm({ value, onSave, onCancel }: { value: RoutineInput; onSave: (v: RoutineInput) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(value.name);
  const [days, setDays] = useState(value.days);
  const [rows, setRows] = useState(() => value.items.map((i, key) => ({ ...i, key })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const change = (key: number, patch: Partial<RoutineItem>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSave({ name, days, items: rows.map(({ exercise, sets, target, rest_s }) => ({ exercise, sets, target, rest_s })) });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  /** Switching between counted and timed exercises: 10 reps and 10 seconds are very different targets. */
  function pick(key: number, exercise: ExerciseId) {
    const old = rows.find((r) => r.key === key)!;
    const hold = EXERCISES[exercise].kind === "hold";
    change(key, { exercise, ...(hold !== (EXERCISES[old.exercise].kind === "hold") ? { target: hold ? 30 : 10 } : {}) });
  }

  return (
    <form className="panel routine-form" onSubmit={submit} data-testid="routine-form">
      <label className="field">Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder="Leg day" />
      </label>
      <fieldset className="days">
        <legend>Planned on (optional)</legend>
        <div className="seg small">
          {DAYS.map((d, i) => (
            <button key={d} type="button" className={"seg-btn" + (days.includes(i) ? " on" : "")} aria-pressed={days.includes(i)}
              onClick={() => setDays((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort()))}>{d}</button>
          ))}
        </div>
      </fieldset>
      <ol className="form-items">
        {rows.map((r, n) => (
          <li key={r.key}>
            <label>Exercise
              <select value={r.exercise} onChange={(e) => pick(r.key, e.target.value as ExerciseId)}>
                {EXERCISE_LIST.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
            <Num label="Sets" value={r.sets} min={1} max={10} onChange={(sets) => change(r.key, { sets })} />
            <Num label={unit(r.exercise) === "s" ? "Seconds" : "Reps"} value={r.target} min={1} max={unit(r.exercise) === "s" ? 300 : 100}
              onChange={(target) => change(r.key, { target })} />
            <Num label="Rest (s)" value={r.rest_s} min={0} max={600} onChange={(rest_s) => change(r.key, { rest_s })} />
            <button type="button" className="icon-btn" disabled={rows.length === 1} aria-label={`Remove exercise ${n + 1}`}
              onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><X size={16} /></button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn" disabled={rows.length >= 12}
        onClick={() => setRows((rs) => [...rs, { ...NEW_ITEM, key: Math.max(...rs.map((r) => r.key)) + 1 }])}><Plus size={14} /> Add exercise</button>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="row-actions">
        <button className="btn primary" disabled={busy}>{busy ? "Saving…" : "Save routine"}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function Num({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label>{label}
      <input type="number" inputMode="numeric" min={min} max={max} required value={Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.valueAsNumber)} />
    </label>
  );
}
