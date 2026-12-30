// "Why did this rep get this score?" Every rule that applied is listed with the measured value, the
// limit and the points it cost. The points add up to exactly 100 minus the score.
import { FAULT_SHARE } from "./hold";
import {
  EXERCISES, FAULT_INFO, PART_LABEL, PENALTY, SHALLOW_FAULT, broken,
  type Check, type ExerciseId, type FaultCode, type RepFeatures, type ScorePart,
} from "./rules";

export type ScoreLine = {
  code: FaultCode; part: ScorePart; what: string; value: string; limit: string; ok: boolean; points: number; advice: string | null;
};
export type Explanation = {
  lines: ScoreLine[];
  parts: { part: ScorePart; label: string; lost: number }[];
  /** what this camera angle could not show */
  notMeasured: string[];
};

const show = (v: number, unit: Check["unit"]) =>
  !Number.isFinite(v) ? "–" : unit === "s" ? `${v.toFixed(1)} s` : unit === "×" ? v.toFixed(2) : `${Math.round(v)}${unit}`;

export function explainRep(
  ex: ExerciseId, f: RepFeatures, faults: FaultCode[], hold?: { holdS: number; goodS: number },
): Explanation {
  if (EXERCISES[ex].kind === "hold") return explainHold(faults, hold);
  const lines: ScoreLine[] = [], notMeasured: string[] = [];
  for (const c of EXERCISES[ex].checks) {
    const lost = faults.includes(c.code);
    if (!lost && c.when && !c.when(f)) {
      if (c.code !== "hip_sag" && c.code !== "hip_pike") notMeasured.push(c.what);
      continue;
    }
    const early = lost && c.code === SHALLOW_FAULT[ex] && !broken(c, f);   // counted as a short rep by the counter itself
    lines.push({
      code: !lost && c.code === "hip_pike" ? "hip_sag" : c.code, part: c.part, what: c.what, value: early ? "stopped early" : show(c.of(f), c.unit),
      limit: c.min !== undefined ? `at least ${show(c.min, c.unit)}` : `at most ${show(c.max!, c.unit)}`,
      ok: !lost, points: lost ? PENALTY[c.code] : 0, advice: lost ? FAULT_INFO[c.code].cue : null,
    });
  }
  return { lines, parts: partsOf(lines), notMeasured };
}

function explainHold(faults: FaultCode[], hold = { holdS: 0, goodS: 0 }): Explanation {
  const share = hold.holdS > 0 ? hold.goodS / hold.holdS : 0;
  const code = faults[0] ?? "hip_sag";
  const lines: ScoreLine[] = [{
    code, part: "alignment", what: "Hips in line with shoulders and ankles",
    value: `${Math.round(hold.goodS)} of ${Math.round(hold.holdS)} s`,
    limit: `at least ${Math.round((1 - FAULT_SHARE) * 100)}% of the time`,
    ok: faults.length === 0 && share > 0, points: faults.reduce((a, x) => a + PENALTY[x], 0),
    advice: faults.length ? faults.map((x) => FAULT_INFO[x].cue).join(". ") : null,
  }];
  return { lines, parts: partsOf(lines), notMeasured: [] };
}

function partsOf(lines: ScoreLine[]) {
  return (Object.keys(PART_LABEL) as ScorePart[])
    .filter((p) => lines.some((l) => l.part === p))
    .map((p) => ({ part: p, label: PART_LABEL[p], lost: lines.filter((l) => l.part === p).reduce((a, l) => a + l.points, 0) }));
}

/** How alike the reps are: how much their duration and range vary around the average (standard
 *  deviation / mean, in percent). Not part of the score. Needs at least 4 reps. */
export type Consistency = { tempoPct: number; rangePct: number; verdict: "steady" | "fairly steady" | "uneven" };
export const MIN_REPS_CONSISTENCY = 4;

export function consistency(reps: { eccS: number; conS: number; rom: number }[]): Consistency | null {
  if (reps.length < MIN_REPS_CONSISTENCY) return null;
  const spread = (xs: number[]) => {
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    return m > 0 ? Math.round((100 * Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1))) / m) : 0;
  };
  const tempoPct = spread(reps.map((r) => r.eccS + r.conS)), rangePct = spread(reps.map((r) => r.rom));
  const verdict = tempoPct <= 15 && rangePct <= 8 ? "steady" : tempoPct <= 30 && rangePct <= 15 ? "fairly steady" : "uneven";
  return { tempoPct, rangePct, verdict };
}
