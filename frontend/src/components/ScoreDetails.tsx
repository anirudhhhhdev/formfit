import { Check, X } from "lucide-react";
import { explainRep, type Consistency } from "../pose/explain";
import type { ExerciseId, FaultCode, RepFeatures } from "../pose/rules";

/** Shows where the points of one rep went. */
export function ScoreDetails({ exercise, features, faults, score, hold }: {
  exercise: ExerciseId; features: RepFeatures; faults: FaultCode[]; score: number; hold?: { holdS: number; goodS: number };
}) {
  const e = explainRep(exercise, features, faults, hold);
  return (
    <div className="score-details" data-testid="score-details">
      <p className="score-sum">
        100{e.parts.filter((p) => p.lost > 0).map((p) => ` − ${p.lost} ${p.label.toLowerCase()}`)} = <b>{score}</b>
      </p>
      <ul>
        {e.lines.map((l) => (
          <li key={l.code} className={l.ok ? "ok" : "bad"}>
            {l.ok ? <Check size={14} aria-label="fine" /> : <X size={14} aria-label="needs work" />}
            <span>
              {l.what}: <b className="num">{l.value}</b> <span className="muted">({l.limit})</span>
              {!l.ok && <span className="advice">{l.advice}. −{l.points} points</span>}
            </span>
          </li>
        ))}
      </ul>
      {e.notMeasured.length > 0 && (
        <p className="tiny muted">Not visible from this camera angle: {e.notMeasured.join(", ").toLowerCase()}.</p>
      )}
    </div>
  );
}

export function ConsistencyNote({ value }: { value: Consistency | null }) {
  if (!value) return null;
  return (
    <p className="consistency" data-testid="consistency">
      Consistency: <b>{value.verdict}</b>{" "}
      <span className="muted">(rep time varies by {value.tempoPct}%, range of motion by {value.rangePct}%)</span>
    </p>
  );
}
