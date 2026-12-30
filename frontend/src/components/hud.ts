// What the workout display shows (components/Stage.tsx).
import type { FrameOutput, RepResult } from "../pose/engine";
import { FAULT_INFO } from "../pose/rules";

/** One glance at the movement: right, wrong, not finished, or not visible. */
export type Verdict = { kind: "good" | "fix" | "incomplete" | "unseen"; text: string };

export type HudState = {
  setReps: number;
  set: number;
  totalReps: number;
  last: RepResult | null;
  elapsed: number;
  cue: string | null;
  tracking: "idle" | "loading" | "tracking" | "lost";
  message: string | null;
  confidence: number | null;   // smoothed frame tracking confidence
  lowConfidence: boolean;      // form feedback currently suppressed
  seen?: { label: string; p: number } | null;  // temporal exercise classifier, last 2 s
  vetoed?: number;             // reps not counted because they looked like another movement
  goal?: { sets: number; target: number } | null;   // from the routine
  restLeft?: number | null;    // planned rest, counting down
  verdict?: Verdict | null;
  holdS?: number;              // seconds of the running hold (plank)
  restS?: number | null;       // seconds of rest since the last set, null while working
  dark?: boolean;              // scene too dark for reliable landmarks (lib/lighting.ts)
};

export const EMPTY_HUD: HudState = {
  setReps: 0, set: 1, totalReps: 0, last: null, elapsed: 0, cue: null, tracking: "idle", message: null,
  confidence: null, lowConfidence: false,
};

/** What to show after this frame. It stays until something new happens, so it can be read. */
export function nextVerdict(prev: Verdict | null | undefined, out: FrameOutput): Verdict | null {
  if (!out.visible || out.lowConfidence) return { kind: "unseen", text: "Can't judge your form right now" };
  if (out.rep) {
    if (!out.rep.scored) return { kind: "unseen", text: "Counted, form not judged" };
    return out.rep.faults.length ? { kind: "fix", text: FAULT_INFO[out.rep.faults[0]].label } : { kind: "good", text: "Correct" };
  }
  if (out.partial) return { kind: "incomplete", text: "Not a full rep" };
  if (out.badJoints.length) return { kind: "fix", text: "Check your form" };
  if (out.holdS > 0) return { kind: "good", text: "Hold it" };
  return prev?.kind === "unseen" ? null : prev ?? null;
}
