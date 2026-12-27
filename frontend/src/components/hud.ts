// What the workout display shows (components/Stage.tsx).
import type { RepResult } from "../pose/engine";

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
  restS?: number | null;       // seconds of rest since the last set, null while working
  dark?: boolean;              // scene too dark for reliable landmarks (lib/lighting.ts)
};

export const EMPTY_HUD: HudState = {
  setReps: 0, set: 1, totalReps: 0, last: null, elapsed: 0, cue: null, tracking: "idle", message: null,
  confidence: null, lowConfidence: false,
};
