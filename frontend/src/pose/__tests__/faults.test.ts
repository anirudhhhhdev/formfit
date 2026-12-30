import { expect, test } from "vitest";
import { EXERCISE_FAULTS, EXERCISES, FAULT_INFO, SHALLOW_FAULT, evaluateRep, type ExerciseId, type RepFeatures } from "../rules";

test("every fault a rule can raise is in the list offered for labelling", () => {
  // extreme values in both directions trigger every rule
  const low: RepFeatures = { minAngle: 0, maxAngle: 0, rom: 0, eccS: 0, conS: 0, torsoLeanMax: 90, torsoSway: 90, hipLineMin: 0,
    valgusMin: 0, elbowDriftMax: 90, depth: -1, heelRise: 1, hipOffsetAtWorst: 1,
    shinMax: 90, trunkWobble: 90 };
  const high: RepFeatures = { ...low, torsoSway: 180, minAngle: 170, maxAngle: 175, hipOffsetAtWorst: -1 };
  for (const ex of Object.keys(EXERCISES) as ExerciseId[]) {
    if (EXERCISES[ex].kind === "hold") continue;   // tested in floor.test.ts
    const raised = new Set([...evaluateRep(ex, low).faults, ...evaluateRep(ex, high).faults, SHALLOW_FAULT[ex]]);
    expect([...raised].sort(), ex).toEqual([...EXERCISE_FAULTS[ex]].sort());
    for (const f of EXERCISE_FAULTS[ex]) expect(FAULT_INFO[f]).toBeDefined();
  }
});
