import { describe, expect, it } from "vitest";
import type { Point } from "../angles";
import { PoseSession } from "../engine";
import { EXERCISES, type ExerciseId } from "../rules";
import { checkSetup } from "../setup";
import { lying } from "./floorPoses";
import { FPS, repSeries } from "./synthetic";

const R = Math.PI / 180;
const reps = (n: number, one: number[]) => Array.from({ length: n }, () => one).flat();

/** Somebody standing. `left`/`right`: angle between each upper arm and the body, `elbow`: elbow angle.
 *  front = both shoulders apart; from the side they lie on top of each other. */
function standing(left: number, right: number, elbow: number, o: { side?: boolean; hideRight?: boolean; lean?: number } = {}): Point[] {
  const half = o.side ? 0.005 : 0.08, lean = (o.lean ?? 0) * R, torso = 0.25;
  const lms: Point[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.15, visibility: 0.95 }));
  const put = (i: number, x: number, y: number, visibility = 0.95) => { lms[i] = { x, y, visibility }; };
  for (const [s, arm, sh, el, wr, hip, kn, an] of [[1, left, 11, 13, 15, 23, 25, 27], [-1, right, 12, 14, 16, 24, 26, 28]]) {
    const v = s < 0 && o.hideRight ? 0.2 : 0.95;
    const hx = 0.5 + s * half, hy = 0.55, sx = hx + torso * Math.sin(lean), sy = hy - torso * Math.cos(lean);
    const out = o.side ? 1 : s;   // from the side both arms point forward, from the front outwards
    const a = arm * R - out * lean, ex = sx + out * 0.13 * Math.sin(a), ey = sy + 0.13 * Math.cos(a);
    const b = a + (180 - elbow) * R;
    put(sh, sx, sy); put(el, ex, ey, v); put(wr, ex + out * 0.12 * Math.sin(b), ey + 0.12 * Math.cos(b), v);
    put(hip, hx, hy); put(kn, hx, 0.72); put(an, hx, 0.9);
  }
  return lms;
}
function play(ex: ExerciseId, frames: Point[][]) {
  const s = new PoseSession(ex);
  const outs = frames.map((f, i) => s.process(f, i / FPS));
  return { s, outs };
}
const faults = (s: PoseSession) => s.reps.map((r) => r.faults);

describe("lateral raise", () => {
  const raise = (n: number, top: number, o = {}) => reps(n, repSeries(15, top, 0.9, 1)).map((a) => standing(a, a, 170, o));
  it("counts raises to shoulder height as clean", () => {
    expect(faults(play("lateral", raise(5, 98)).s)).toEqual([[], [], [], [], []]);
  });
  it("marks raises that stop low or go far above the shoulder", () => {
    expect(faults(play("lateral", raise(2, 62)).s)).toEqual([["low_raise"], ["low_raise"]]);
    expect(faults(play("lateral", raise(2, 145)).s)).toEqual([["raise_too_high"], ["raise_too_high"]]);
  });
  it("ignores small arm movements", () => expect(play("lateral", raise(6, 38)).s.reps).toHaveLength(0));
  it("still counts when one arm is hidden", () => {
    const frames = reps(3, repSeries(15, 98, 0.9, 1)).map((a) => standing(a, 10, 170, { hideRight: true }));
    expect(play("lateral", frames).s.reps).toHaveLength(3);
  });
  it("marks swinging the weight up with the body", () => {
    const frames = reps(3, repSeries(15, 98, 0.9, 1)).map((a) => standing(a, a, 170, { lean: ((a - 15) / 83) * 20 }));
    expect(faults(play("lateral", frames).s).every((f) => f.includes("torso_swing"))).toBe(true);
  });
  it("does not measure somebody who is lying down", () => {
    const { s, outs } = play("lateral", Array.from({ length: 60 }, () => lying(0)));
    expect(s.reps).toHaveLength(0);
    expect(outs.at(-1)!.message).toBe("Stand or sit upright");
  });
});

describe("triceps pushdown", () => {
  const push = (n: number, straight: number, arm = 10, o = {}) =>
    reps(n, repSeries(70, straight, 0.7, 0.9)).map((e) => standing(arm, arm, e, { side: true, ...o }));
  it("counts pushdowns with straight arms as clean", () => {
    expect(faults(play("pushdown", push(4, 168)).s)).toEqual([[], [], [], []]);
  });
  it("marks arms that don't get straight", () => {
    expect(faults(play("pushdown", push(2, 135)).s)).toEqual([["partial_extension"], ["partial_extension"]]);
  });
  it("marks elbows that leave the body", () => {
    expect(faults(play("pushdown", push(2, 168, 45)).s)).toEqual([["elbow_drift"], ["elbow_drift"]]);
  });
  it("counts a rep when the arms are back up, not before", () => {
    const one = repSeries(70, 168, 0.7, 0.9), frames = one.map((e) => standing(10, 10, e, { side: true }));
    expect(play("pushdown", frames.slice(0, Math.round(one.length * 0.55))).s.reps).toHaveLength(0);
    expect(play("pushdown", frames).s.reps).toHaveLength(1);
  });
});

describe("filmed from the waist up", () => {
  const noHips = (p: Point[]) => p.map((q, i) => (i >= 23 ? { ...q, y: q.y + 0.6 } : q));
  it.each<[ExerciseId, Point[][]]>([
    ["press", reps(4, repSeries(60, 168, 0.9, 0.9)).map((e) => noHips(standing(95, 95, e)))],
    ["curl", reps(4, repSeries(165, 50, 0.9, 0.9)).map((e) => noHips(standing(10, 10, e, { side: true })))],
  ])("%s: counts the reps but does not judge the form", (ex, frames) => {
    const { s } = play(ex, frames);   // regression: real presses filmed this way were not counted at all
    expect(s.reps).toHaveLength(4);
    expect(s.reps.every((r) => !r.scored && r.score === null)).toBe(true);
    expect(s.reps[1].abstainReason).toMatch(/hips/);
  });
  it("still needs the hips where the movement is measured from them", () => {
    const frames = reps(3, repSeries(15, 98, 0.9, 1)).map((a) => noHips(standing(a, a, 170)));
    expect(play("lateral", frames).s.reps).toHaveLength(0);
  });
});

it("asks for the right camera position", () => {
  const front = standing(15, 15, 170), side = standing(10, 10, 80, { side: true });
  const angle = (ex: ExerciseId, p: Point[]) => checkSetup(ex, p, 1).items.find((i) => i.id === "angle")!;
  expect(angle("lateral", front).ok).toBe(true);
  expect(angle("lateral", side).text).toBe("Turn to face the camera");
  expect(angle("pushdown", side).ok).toBe(true);
  expect(angle("pushdown", front).ok).toBe(false);
  expect(EXERCISES.lateral.setup).toMatch(/Facing the camera/);
});
