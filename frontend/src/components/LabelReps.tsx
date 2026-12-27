import { useState } from "react";
import { api } from "../lib/api";
import type { Rep, RepLabels } from "../lib/types";
import { EXERCISE_FAULTS, FAULT_INFO, type ExerciseId, type FaultCode } from "../pose/rules";
import { useToast } from "./Feedback";

type Answer = "" | "clean" | FaultCode;

/** Opt-in (B3): the user says which reps were clean, so the rules can be tested on real people. */
export default function LabelReps({ sessionId, exercise, reps, saved }: {
  sessionId: string; exercise: ExerciseId; reps: Rep[]; saved?: RepLabels;
}) {
  const toast = useToast();
  const [labels, setLabels] = useState(saved);
  const [answers, setAnswers] = useState<Record<number, Answer>>(() =>
    Object.fromEntries(Object.entries(saved?.reps ?? {}).map(([i, f]) => [i, f[0] ?? "clean"])));
  const [consent, setConsent] = useState(!!saved);
  const [view, setView] = useState(saved?.view ?? "side");
  const [person, setPerson] = useState(saved?.person ?? 1);
  const [busy, setBusy] = useState(false);
  const given = Object.entries(answers).filter(([, a]) => a !== "");

  async function send(list: { i: number; faults: string[] }[]) {
    setBusy(true);
    try {
      const r = await api<{ labels: RepLabels | null }>(`/api/sessions/${sessionId}/labels`, {
        method: "PUT", json: { labels: list, consent, view, person },
      });
      setLabels(r.labels ?? undefined);
      if (!r.labels) { setAnswers({}); setConsent(false); }
      toast(r.labels ? "Thank you, your answers are saved" : "Your answers were removed");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel label-reps" data-testid="label-reps">
      <summary>Help improve FormFit: were these reps clean?{labels && <span className="tag">answered</span>}</summary>
      <p className="muted">
        FormFit's scoring has only been tested on simulated reps. Your own judgement on real ones shows where it is wrong.
        Skip any rep you are not sure about.
      </p>
      <div className="label-grid">
        {reps.map((r) => (
          <label key={r.i} className="field">
            <span>Rep {r.i}</span>
            <select aria-label={`Rep ${r.i}`} value={answers[r.i] ?? ""} onChange={(e) => setAnswers({ ...answers, [r.i]: e.target.value as Answer })}>
              <option value="">Not sure</option>
              <option value="clean">Clean</option>
              {EXERCISE_FAULTS[exercise].map((f) => <option key={f} value={f}>{FAULT_INFO[f].label}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="label-meta">
        <label className="field"><span>Camera was</span>
          <select value={view} onChange={(e) => setView(e.target.value as RepLabels["view"])}>
            <option value="side">at the side</option><option value="diagonal">diagonal (45°)</option><option value="front">in front</option>
          </select>
        </label>
        <label className="field"><span>Who was filmed</span>
          <select value={person} onChange={(e) => setPerson(Number(e.target.value))}>
            <option value={1}>Me</option>
            {[2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>Someone else (person {n})</option>)}
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        These reps' numbers (joint angles and times, never video) and my answers may be used to test and improve FormFit.
        My name and email are not included, and I can remove my answers here at any time.
      </label>
      <div className="row-actions">
        <button className="btn primary" disabled={busy || !consent || !given.length} data-testid="save-labels"
          onClick={() => void send(given.map(([i, a]) => ({ i: Number(i), faults: a === "clean" ? [] : [a] })))}>
          Save my answers
        </button>
        {labels && <button className="btn ghost" disabled={busy} onClick={() => void send([])}>Remove my answers</button>}
      </div>
    </details>
  );
}
