import { SAFETY, SAFETY_ALWAYS } from "../lib/safety";
import { EXERCISES, type ExerciseId } from "../pose/rules";

export default function SafetyNotes({ exercise }: { exercise: ExerciseId }) {
  return (
    <details className="safety" data-testid="safety">
      <summary>Before you start: stay safe</summary>
      <ul>
        <li><b>{EXERCISES[exercise].label}:</b> {SAFETY[exercise]}</li>
        {SAFETY_ALWAYS.map((s) => <li key={s}>{s}</li>)}
        <li>FormFit is not medical advice. If you have an injury or a health condition, ask a doctor first.</li>
      </ul>
    </details>
  );
}
