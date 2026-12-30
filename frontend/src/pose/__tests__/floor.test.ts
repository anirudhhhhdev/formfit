import { describe, expect, it } from "vitest";
import type { Point } from "../angles";
import { PoseSession } from "../engine";
import { ExerciseRecognizer, type TcnModel } from "../exercise";
import { HoldTracker } from "../hold";
import { EXERCISES, type ExerciseId } from "../rules";
import { bridge, lying, plank } from "./floorPoses";
import { FPS, repSeries, squatSkeleton } from "./synthetic";

function play(ex: ExerciseId, frames: (Point[] | null)[], s = new PoseSession(ex), t0 = 0) {
  const outs = frames.map((f, i) => s.process(f, t0 + i / FPS));
  return { s, outs };
}
const reps = (n: number, one: number[]) => Array.from({ length: n }, () => one).flat();
const still = (p: Point[], seconds: number) => Array.from({ length: Math.round(seconds * FPS) }, () => p);

describe("glute bridge", () => {
  it("counts full bridges as clean", () => {
    const { s } = play("bridge", reps(5, repSeries(125, 176, 1, 1.2)).map(bridge));
    expect(s.reps.map((r) => r.score)).toEqual([100, 100, 100, 100, 100]);
  });
  it("counts a low bridge with the fault, and ignores a twitch", () => {
    expect(play("bridge", reps(3, repSeries(125, 152, 1, 1)).map(bridge)).s.reps.map((r) => r.faults))
      .toEqual([["low_bridge"], ["low_bridge"], ["low_bridge"]]);
    expect(play("bridge", reps(5, repSeries(125, 133, 0.5, 0.5)).map(bridge)).s.reps).toHaveLength(0);
  });
  it("does not measure somebody who is standing", () => {
    const { s, outs } = play("bridge", reps(4, repSeries(175, 70, 1, 1)).map((a) => squatSkeleton(a)));
    expect(s.reps).toHaveLength(0);
    expect(outs.at(-1)!.message).toMatch(/Lie on your back/);
  });
});

describe("crunch and sit-up", () => {
  const crunch = (n: number, up: number) => reps(n, repSeries(0, up, 0.8, 0.8)).map((a) => lying(a, a * 0.6));
  it("counts crunches", () => {
    const { s } = play("crunch", crunch(6, 24));
    expect(s.reps).toHaveLength(6);
    expect(new Set(s.reps.flatMap((r) => r.faults)).size).toBe(0);
  });
  it("tells a crunch that became a sit-up", () => {
    const { s } = play("crunch", crunch(3, 65));
    expect(s.reps).toHaveLength(3);
    expect(s.reps[0].faults).toEqual(["crunch_too_high"]);
  });
  it("counts sit-ups and marks the ones that stop half way", () => {
    expect(play("situp", reps(4, repSeries(3, 85, 1.2, 1.2)).map((a) => lying(a))).s.reps.map((r) => r.score)).toEqual([100, 100, 100, 100]);
    expect(play("situp", reps(3, repSeries(3, 48, 1.2, 1.2)).map((a) => lying(a))).s.reps.map((r) => r.faults[0]))
      .toEqual(["short_situp", "short_situp", "short_situp"]);
  });
  it("does not take crunches for sit-ups", () => {
    expect(play("situp", crunch(6, 22)).s.reps).toHaveLength(0);
  });
  it("lying down from sitting is not a rep", () => {
    const down = Array.from({ length: 60 }, (_, i) => lying(85 - (85 * i) / 59));
    expect(play("situp", [...still(lying(85), 2), ...down, ...still(lying(0), 2)]).s.reps).toHaveLength(0);
  });
});

describe("plank", () => {
  it("times a straight plank and scores it 100", () => {
    const { s, outs } = play("plank", still(plank(0), 20));
    expect(outs.at(-1)!.holdS).toBeCloseTo(20, 0);
    expect(s.reps).toHaveLength(0);            // still running
    const r = s.endHold()!;
    expect(r.holdS).toBeCloseTo(20, 0);
    expect(r).toMatchObject({ score: 100, faults: [], scored: true });
    expect(s.toApiReps()[0]).toMatchObject({ hold_s: r.holdS, good_s: r.goodS });
  });
  it("ends by itself when the person lies down, without the time on the floor", () => {
    const { s } = play("plank", [...still(plank(0), 10), ...still(plank(0, { lyingDown: true }), 4)]);
    expect(s.reps).toHaveLength(1);
    expect(s.reps[0].holdS).toBeCloseTo(10, 0);
  });
  it("names sagging and raised hips when they last more than a fifth of the hold", () => {
    const sag = play("plank", [...still(plank(0), 6), ...still(plank(-0.09), 5)]).s;
    expect(sag.endHold()!.faults).toEqual(["hip_sag"]);
    const pike = play("plank", still(plank(0.12), 8)).s;
    expect(pike.endHold()!.faults).toEqual(["hip_pike"]);
    const brief = play("plank", [...still(plank(0), 18), ...still(plank(-0.09), 1.5)]).s;
    expect(brief.endHold()!.faults).toEqual([]);
  });
  it("needs straight legs, and says so", () => {
    const { s, outs } = play("plank", still(plank(0, { kneeling: true }), 6));
    expect(s.endHold()).toBeNull();
    expect(outs.at(-1)!.message).toBe("Straighten your legs");
  });
  it("survives a short loss of tracking, not a long one", () => {
    const short = play("plank", [...still(plank(0), 6), ...Array(30).fill(null), ...still(plank(0), 6)]).s;
    expect(short.reps).toHaveLength(0);
    expect(short.endHold()!.holdS).toBeCloseTo(13, 0);
    const long = play("plank", [...still(plank(0), 6), ...Array(90).fill(null), ...still(plank(0), 6)]).s;
    long.endHold();
    expect(long.reps.map((r) => Math.round(r.holdS!))).toEqual([6, 6]);
  });
  it("a pause closes the hold", () => {
    const { s } = play("plank", still(plank(0), 8));
    s.resumeAfterPause(30);
    expect(s.reps).toHaveLength(1);
  });
  it("ignores holds under three seconds", () => {
    const h = new HoldTracker();
    for (let i = 0; i < 40; i++) h.update(i / 20, "good");
    expect(h.finish()).toBeNull();
  });
});

it("the recogniser is not used for exercises it was never trained on", () => {
  const model = { classes: ["squat", "pushup", "curl", "press", "lunge", "none"] } as TcnModel;
  const opts = { recognizer: new ExerciseRecognizer(model), gateTau: 0.8 };
  for (const ex of Object.keys(EXERCISES) as ExerciseId[]) {
    expect(new PoseSession(ex, opts).recognizer !== null, ex).toBe(model.classes.includes(ex));
  }
});
