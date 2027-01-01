// Setup check before a set (B8): is the needed part of the body in the picture, is the person a good
// size, and does the camera look from a useful direction? Front and rear views count reps 2-3x worse
// than side views for most exercises (docs/COMPUTER_VISION.md), so it is worth a few seconds.

import { LM, bestSide, dist, mid, type Point } from "./angles";
import { EXERCISES, requiredJoints, type ExerciseId } from "./rules";

export type View = "side" | "oblique" | "front";
export type SetupItem = { id: "person" | "frame" | "size" | "angle"; ok: boolean; text: string };
export type SetupResult = { ok: boolean; items: SetupItem[]; view: View | null };

const GOOD_VIEWS: Record<ExerciseId, View[]> = {
  squat: ["side", "oblique"], pushup: ["side", "oblique"], curl: ["side", "oblique"],
  lunge: ["side", "oblique"], press: ["front", "oblique"],
  bridge: ["side"], crunch: ["side"], situp: ["side"], plank: ["side", "oblique"],
  lateral: ["front", "oblique"], pushdown: ["side", "oblique"],
};
const PARTS: [string, number[]][] = [
  ["head and shoulders", [LM.nose, LM.lEar, LM.rEar, LM.lShoulder, LM.rShoulder]], ["elbows", [LM.lElbow, LM.rElbow]],
  ["hands", [LM.lWrist, LM.rWrist]], ["hips", [LM.lHip, LM.rHip]], ["knees", [LM.lKnee, LM.rKnee]],
  ["feet", [LM.lAnkle, LM.rAnkle]],
];
const MIN_SIZE = 0.35;   // shoulder-to-ankle length as a share of the picture height

/** Same rule as pose/rules.ts: shoulder width relative to the torso (aspect-corrected points). */
export function cameraView(p: Point[]): View {
  const torso = dist(mid(p[LM.lShoulder], p[LM.rShoulder]), mid(p[LM.lHip], p[LM.rHip])) || 1e-6;
  const ratio = dist(p[LM.lShoulder], p[LM.rShoulder]) / torso;
  return ratio < 0.35 ? "side" : ratio > 0.45 ? "front" : "oblique";
}

export function checkSetup(exercise: ExerciseId, lms: Point[] | null | undefined, aspect: number): SetupResult {
  if (!lms || lms.length < 33) {
    return { ok: false, view: null, items: [{ id: "person", ok: false, text: "Step into the picture, 2–3 m from the camera" }] };
  }
  const p = lms.map((q) => ({ ...q, x: q.x * aspect }));
  const def = EXERCISES[exercise];
  const need = requiredJoints(exercise, bestSide(lms, def.left, def.right));
  const part = (i: number) => PARTS.find(([, idx]) => idx.includes(i))?.[0] ?? "body";
  const out = need.filter((i) => lms[i].x < 0 || lms[i].x > 1 || lms[i].y < 0 || lms[i].y > 1);
  const hidden = need.filter((i) => (lms[i].visibility ?? 0) < 0.5);

  const items: SetupItem[] = [];
  if (out.length) {
    const low = out.some((i) => lms[i].y > 1);
    items.push({ id: "frame", ok: false,
      text: `Your ${part(low ? Math.max(...out) : out[0])} are out of the picture: step back${low ? " or tilt the camera down" : ""}` });
  } else if (hidden.length) {
    items.push({ id: "frame", ok: false, text: `Your ${part(hidden[0])} are hidden: move so the camera can see them` });
  } else {
    items.push({ id: "frame", ok: true, text: "Everything needed is in the picture" });
  }

  const size = Math.max(dist(p[LM.lShoulder], p[LM.lAnkle]), dist(p[LM.rShoulder], p[LM.rAnkle]));
  if (!out.length && size < MIN_SIZE) items.push({ id: "size", ok: false, text: "You are far away: come a little closer" });

  const view = cameraView(p), good = GOOD_VIEWS[exercise].includes(view);
  items.push({ id: "angle", ok: good, text: good ? "Good camera angle"
    : GOOD_VIEWS[exercise].includes("front") ? "Turn to face the camera" : "Turn sideways, or at least 45° away from the camera" });
  return { ok: items.every((i) => i.ok), items, view };
}
