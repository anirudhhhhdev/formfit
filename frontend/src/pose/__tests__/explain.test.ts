import { describe, expect, it } from "vitest";
import { nextVerdict } from "../../components/hud";
import type { FrameOutput, RepResult } from "../engine";
import { consistency, explainRep } from "../explain";
import { EXERCISES, evaluateRep, fromApiFeatures, toApiFeatures, type ExerciseId, type RepFeatures } from "../rules";
import { rng } from "./synthetic";

const base: RepFeatures = {
  minAngle: 70, maxAngle: 172, rom: 102, eccS: 1.4, conS: 0.9, torsoLeanMax: 30, torsoSway: 25, hipLineMin: 175,
  valgusMin: 1.0, elbowDriftMax: 10, depth: 0.05, heelRise: 0, hipOffsetAtWorst: 0, trunkWobble: 1, shinMax: 20, ankleMin: 80,
};

describe("why this score", () => {
  it("the points always add up to the score, for random reps of every exercise", () => {
    const r = rng(7);
    for (let i = 0; i < 400; i++) {
      const f: RepFeatures = {
        minAngle: r() * 150, maxAngle: 100 + r() * 80, rom: r() * 120, eccS: r() * 2, conS: r() * 2, torsoLeanMax: r() * 90,
        torsoSway: r() * 40, hipLineMin: 130 + r() * 50, valgusMin: r() < 0.5 ? 1 : 0.5 + r() * 0.8, elbowDriftMax: r() * 60,
        depth: r() - 0.6, heelRise: r() * 0.4, hipOffsetAtWorst: r() - 0.5, trunkWobble: r() * 30, shinMax: r() < 0.5 ? null : r() * 80,
      };
      for (const ex of Object.keys(EXERCISES) as ExerciseId[]) {
        if (EXERCISES[ex].kind === "hold") continue;
        const { score, faults } = evaluateRep(ex, f, r() < 0.3);
        const e = explainRep(ex, f, faults);
        const lost = e.lines.reduce((a, l) => a + l.points, 0);
        expect(Math.max(0, 100 - lost)).toBe(score);
        expect(e.parts.reduce((a, p) => a + p.lost, 0)).toBe(lost);
        expect(e.lines.filter((l) => !l.ok).map((l) => l.code).sort()).toEqual([...faults].sort());
        // a rep read back from the server is explained the same way
        const saved = explainRep(ex, fromApiFeatures(toApiFeatures(f), faults), faults);
        expect(saved.lines).toEqual(e.lines);
      }
    }
  });
  it("shows the measured value and the limit in plain words", () => {
    const f = { ...base, minAngle: 104 };
    const e = explainRep("pushup", f, evaluateRep("pushup", f).faults);
    expect(e.lines.find((l) => l.code === "shallow_pushup")).toMatchObject({
      value: "104°", limit: "at most 95°", ok: false, points: 30, advice: "Chest to the floor" });
    expect(e.lines.filter((l) => l.what.startsWith("Straight line"))).toHaveLength(1);
  });
  it("says what the camera angle could not show", () => {
    expect(explainRep("squat", base, []).notMeasured).toEqual(["Knee distance compared with foot distance"]);
  });
  it("explains a hold by its share of good seconds", () => {
    const e = explainRep("plank", base, ["hip_sag"], { holdS: 30, goodS: 12 });
    expect(e.lines[0]).toMatchObject({ value: "12 of 30 s", limit: "at least 80% of the time", ok: false, points: 30 });
  });
});

describe("consistency", () => {
  const rep = (s: number, rom = 100) => ({ eccS: s, conS: s, rom });
  it("needs four reps", () => expect(consistency([rep(1), rep(1), rep(1)])).toBeNull());
  it("tells steady from uneven sets", () => {
    expect(consistency([rep(1), rep(1.05), rep(1), rep(0.95)])).toMatchObject({ verdict: "steady", rangePct: 0 });
    expect(consistency([rep(0.5), rep(2), rep(1), rep(1.8)])).toMatchObject({ verdict: "uneven" });
  });
});

describe("one-glance verdict", () => {
  const out = (o: Partial<FrameOutput>): FrameOutput => ({ visible: true, message: null, badJoints: [], primary: 100, state: "top",
    setReps: 0, totalReps: 0, rep: null, cue: null, confidence: 1, weakest: null, lowConfidence: false, recognized: null, holdS: 0,
    vetoed: false, partial: false, ...o });
  const rep = (o: Partial<RepResult>) => ({ scored: true, faults: [], ...o }) as RepResult;
  it("covers right, wrong, unfinished and not visible", () => {
    expect(nextVerdict(null, out({ rep: rep({}) }))!.kind).toBe("good");
    expect(nextVerdict(null, out({ rep: rep({ faults: ["shallow_depth"] }) }))).toEqual({ kind: "fix", text: "Not deep enough" });
    expect(nextVerdict(null, out({ partial: true }))!.kind).toBe("incomplete");
    expect(nextVerdict(null, out({ visible: false }))!.kind).toBe("unseen");
    expect(nextVerdict(null, out({ rep: rep({ scored: false }) }))!.kind).toBe("unseen");
  });
  it("keeps the last verdict on quiet frames but forgets 'not visible' once the person is back", () => {
    const good = { kind: "good", text: "Correct" } as const;
    expect(nextVerdict(good, out({}))).toBe(good);
    expect(nextVerdict({ kind: "unseen", text: "" }, out({}))).toBeNull();
  });
});
