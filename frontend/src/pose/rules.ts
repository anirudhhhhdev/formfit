// Per-exercise definitions: which joint angle drives the rep counter, per-frame metrics,
// live (per-frame) form checks and the per-rep form score.
// Rep thresholds are mirrored in backend/ml/rules.py (a backend test checks they stay in sync).

import {
  LM, angleDeg, angleFromVertical, bestSide, elevationDeg, dist, lineOffset, mid, type Point,
} from "./angles";
import type { FsmConfig } from "./fsm";

export type ExerciseId = "squat" | "pushup" | "curl" | "press" | "lunge" | "bridge" | "crunch" | "situp" | "plank"
  | "lateral" | "pushdown";

export type FrameMetrics = {
  primary: number;          // driving joint angle (deg)
  torsoLean: number;        // hip->shoulder from vertical (deg)
  hipLine: number;          // shoulder-hip-ankle angle (deg)
  hipOffset: number;        // + hips below shoulder-ankle line (sag), - above (pike)
  valgus: number | null;    // knee width / ankle width (frontal view only)
  elbowDrift: number;       // upper arm vs torso (deg)
  depth: number;            // (hip.y - knee.y) / thigh length; > 0 = hip below knee
  heelRise: number;         // heel lift / foot length
  frontal: boolean;
  // floor exercises
  trunkElev: number;        // hip->shoulder above the horizontal (deg): 0 = lying, 90 = upright
  kneeDrop: number;         // (knee.y - hip.y) / thigh: about 1 when standing, 0 or less when lying on the back,
                            // a little above 0 in a push-up
  kneeAngle: number;        // hip-knee-ankle on the measured side (deg)
  trunkSigned: number;      // hip->shoulder from vertical with its direction: + = towards the right of the picture (deg)
  shin: number | null;      // front leg, side view only: how far the knee is ahead of the ankle (deg from vertical)
  ankle: number | null;     // knee-ankle-toe angle, side view only (deg)
  propped: number;          // height of the shoulder above the lowest of hand and elbow / torso length
};

export type RepFeatures = {
  minAngle: number; maxAngle: number; rom: number; eccS: number; conS: number;
  torsoLeanMax: number; torsoSway: number; hipLineMin: number; valgusMin: number;
  elbowDriftMax: number; depth: number; heelRise: number;
  hipOffsetAtWorst: number;
  // measured but not used by the classifier; null = could not be measured from this camera angle
  trunkWobble?: number;       // extra back-and-forth of the torso beyond going down and coming up (deg)
  shinMax?: number | null;    // front shin from vertical at its worst (deg)
  ankleMin?: number | null;   // smallest knee-ankle-toe angle = deepest ankle bend (deg)
};

/** The things a score is made of. */
export type ScorePart = "range" | "alignment" | "control" | "completion";
export const PART_LABEL: Record<ScorePart, string> = {
  range: "Range of motion", alignment: "Body alignment", control: "Control", completion: "Finishing the rep",
};

/** One rule: the measured value must lie between min and max. The score, the live feedback and the
 *  "why this score" view all come from the same list, so they can't disagree. */
export type Check = {
  code: FaultCode;
  part: ScorePart;
  what: string;                              // what is measured, in plain words
  of: (f: RepFeatures) => number;
  min?: number;                              // fault below this
  max?: number;                              // fault above this
  unit: "°" | "s" | "%" | "×";
  /** the check only applies when this is true (camera angle, direction of the fault) */
  when?: (f: RepFeatures) => boolean;
};

export type FaultCode =
  | "shallow_depth" | "forward_lean" | "knee_valgus" | "heel_lift" | "rushed_descent" | "no_lockout"
  | "hip_sag" | "hip_pike" | "shallow_pushup" | "elbow_drift" | "torso_swing" | "partial_extension"
  | "partial_curl" | "back_arch" | "short_press" | "torso_lean_lunge" | "shallow_lunge"
  | "unsteady" | "knee_forward" | "low_bridge" | "low_crunch" | "crunch_too_high" | "short_situp" | "incomplete_lowering"
  | "low_raise" | "raise_too_high";

// Points off 100 for each fault (mirrored in backend/ml/features.py).
export const PENALTY: Record<FaultCode, number> = {
  shallow_depth: 30,
  forward_lean: 20,
  knee_valgus: 25,
  heel_lift: 15,
  rushed_descent: 10,
  no_lockout: 15,
  hip_sag: 30,
  hip_pike: 20,
  shallow_pushup: 30,
  elbow_drift: 25,
  torso_swing: 25,
  partial_extension: 20,
  partial_curl: 20,
  back_arch: 30,
  short_press: 20,
  torso_lean_lunge: 20,
  shallow_lunge: 30,
  unsteady: 15,
  knee_forward: 15,
  low_bridge: 30,
  low_crunch: 25,
  crunch_too_high: 15,
  short_situp: 30,
  incomplete_lowering: 15,
  low_raise: 25,
  raise_too_high: 10,
};

export const FAULT_INFO: Record<FaultCode, { label: string; cue: string }> = {
  shallow_depth: { label: "Not deep enough", cue: "Go lower" },
  forward_lean: { label: "Chest dropping", cue: "Chest up" },
  knee_valgus: { label: "Knees caving", cue: "Push your knees out" },
  heel_lift: { label: "Heels lifting", cue: "Keep your heels down" },
  rushed_descent: { label: "Rushed descent", cue: "Slow down on the way down" },
  no_lockout: { label: "No lockout", cue: "Finish tall at the top" },
  hip_sag: { label: "Hips sagging", cue: "Squeeze your glutes, lift the hips" },
  hip_pike: { label: "Hips piking", cue: "Lower your hips" },
  shallow_pushup: { label: "Shallow push-up", cue: "Chest to the floor" },
  elbow_drift: { label: "Elbows drifting", cue: "Pin your elbows" },
  torso_swing: { label: "Swinging torso", cue: "Stop swinging" },
  partial_extension: { label: "Partial extension", cue: "Straighten the arm fully" },
  partial_curl: { label: "Partial curl", cue: "Squeeze all the way up" },
  back_arch: { label: "Lower back arching", cue: "Ribs down, brace" },
  short_press: { label: "Press not locked out", cue: "Lock it out overhead" },
  torso_lean_lunge: { label: "Leaning forward", cue: "Stay tall" },
  shallow_lunge: { label: "Lunge too shallow", cue: "Drop the back knee" },
  unsteady: { label: "Wobbling", cue: "Keep your torso steady" },
  knee_forward: { label: "Front knee far forward", cue: "Keep your front knee over your foot" },
  low_bridge: { label: "Hips not high enough", cue: "Lift your hips higher" },
  low_crunch: { label: "Shoulders barely lifted", cue: "Lift your shoulders higher" },
  crunch_too_high: { label: "Came up too far", cue: "Keep your lower back on the floor" },
  short_situp: { label: "Not all the way up", cue: "Come all the way up" },
  incomplete_lowering: { label: "Not all the way down", cue: "Lower all the way down" },
  low_raise: { label: "Arms not high enough", cue: "Raise your arms to shoulder height" },
  raise_too_high: { label: "Arms above shoulder height", cue: "Stop at shoulder height" },
};

export type LiveFault = { code: FaultCode; joints: number[] };

export type ExerciseDef = {
  id: ExerciseId;
  label: string;
  /** joints that must be visible (both sides listed; the best side is used when `oneSide`) */
  left: number[];
  right: number[];
  oneSide: boolean;
  /** joints that only the form checks need: when they are out of the picture, reps are counted but not scored */
  formOnly?: number[];
  /** transforms the primary angle into the FSM signal (rest position = high) */
  signal: (primary: number) => number;
  fsm: Partial<FsmConfig>;
  /** the first half of the FSM rep (signal going down) is the concentric phase */
  concentricFirst: boolean;
  /** "reps" are counted, a "hold" is timed */
  kind: "reps" | "hold";
  /** returns what to do when the body is not in the starting area of the movement
   *  (standing up during a floor exercise, lying down during a standing one), so that is never measured as a rep */
  posture?: (m: FrameMetrics) => string | null;
  /** the range is small and depends on the camera's tilt: judge it from the user's own resting position,
   *  not from the fixed `bottom` angle */
  relativeRange?: boolean;
  /** spoken after a movement that was too small to count */
  partialCue: string;
  setup: string;
  liveChecks: (m: FrameMetrics) => LiveFault[];
  checks: Check[];
};

const LEG_L = [LM.lShoulder, LM.lHip, LM.lKnee, LM.lAnkle];
const LEG_R = [LM.rShoulder, LM.rHip, LM.rKnee, LM.rAnkle];
const ARM_L = [LM.lShoulder, LM.lElbow, LM.lWrist, LM.lHip];
const ARM_R = [LM.rShoulder, LM.rElbow, LM.rWrist, LM.rHip];
const RAISE_L = [LM.lShoulder, LM.lElbow, LM.lHip];   // the hands often leave the picture at the top
const RAISE_R = [LM.rShoulder, LM.rElbow, LM.rHip];
const PLANK_L = [LM.lShoulder, LM.lElbow, LM.lWrist, LM.lHip, LM.lAnkle];
const PLANK_R = [LM.rShoulder, LM.rElbow, LM.rWrist, LM.rHip, LM.rAnkle];
const FLOOR_L = [LM.lShoulder, LM.lHip, LM.lKnee];
const FLOOR_R = [LM.rShoulder, LM.rHip, LM.rKnee];
const HEAD_L = [LM.lEar, ...FLOOR_L];
const HEAD_R = [LM.rEar, ...FLOOR_R];
const HOLD_L = [LM.lShoulder, LM.lElbow, LM.lHip, LM.lKnee, LM.lAnkle];
const HOLD_R = [LM.rShoulder, LM.rElbow, LM.rHip, LM.rKnee, LM.rAnkle];
const TORSO = [LM.lShoulder, LM.rShoulder, LM.lHip, LM.rHip];
const HIPS = [LM.lHip, LM.rHip];
const KNEES = [LM.lKnee, LM.rKnee];
const HEELS = [LM.lHeel, LM.rHeel];
const ELBOWS = [LM.lElbow, LM.rElbow];

/** Standing and sitting both count as upright. */
const upright = (m: FrameMetrics) => (m.trunkElev < 45 ? "Stand or sit upright" : null);

/** Knee width is only measured from the front; the neutral value means "not seen". */
const seenFromFront = (f: RepFeatures) => f.valgusMin !== NEUTRAL.valgusMin;

// Neutral values for features that cannot be measured (mirrors backend/ml/features.py NEUTRAL)
export const NEUTRAL = { valgusMin: 1.0, depth: 0.0, heelRise: 0.0 };

export const EXERCISES: Record<ExerciseId, ExerciseDef> = {
  squat: {
    id: "squat", label: "Squat", left: LEG_L, right: LEG_R, oneSide: true,
    signal: (a) => a,
    fsm: { top: 150, bottom: 115, hysteresis: 8, minRepS: 0.7, partialMinDrop: 18, shallowDrop: 28 },
    concentricFirst: false,
    kind: "reps", partialCue: "Go lower",
    setup: "Side-on or 45°, whole body in frame, feet shoulder-width.",
    liveChecks: (m) => {
      const out: LiveFault[] = [];
      if (m.primary < 140 && m.torsoLean > 45) out.push({ code: "forward_lean", joints: TORSO });
      if (m.primary < 140 && m.valgus !== null && m.valgus < 0.8) out.push({ code: "knee_valgus", joints: KNEES });
      if (m.heelRise > 0.2) out.push({ code: "heel_lift", joints: HEELS });
      return out;
    },
    checks: [
      { code: "shallow_depth", part: "range", what: "Depth: hips compared with knees", of: (f) => 100 * f.depth, min: -15, unit: "%" },
      { code: "forward_lean", part: "alignment", what: "Forward lean of the torso", of: (f) => f.torsoLeanMax, max: 45, unit: "°" },
      { code: "knee_valgus", part: "alignment", what: "Knee distance compared with foot distance", of: (f) => f.valgusMin, min: 0.8, unit: "×", when: seenFromFront },
      { code: "heel_lift", part: "alignment", what: "Heel lift, share of the foot length", of: (f) => 100 * f.heelRise, max: 20, unit: "%" },
      { code: "rushed_descent", part: "control", what: "Time on the way down", of: (f) => f.eccS, min: 0.5, unit: "s" },
      { code: "no_lockout", part: "completion", what: "Knee angle when standing", of: (f) => f.maxAngle, min: 160, unit: "°" },
    ],
  },
  pushup: {
    id: "pushup", label: "Push-up", left: PLANK_L, right: PLANK_R, oneSide: true,
    signal: (a) => a,
    fsm: { top: 145, bottom: 110, hysteresis: 8, minRepS: 0.6, partialMinDrop: 15, shallowDrop: 30 },
    concentricFirst: false,
    kind: "reps", partialCue: "Chest to the floor",
    setup: "Side-on to the camera, head to heels in frame.",
    liveChecks: (m) => {
      const out: LiveFault[] = [];
      if (m.hipLine < 160 && m.hipOffset > 0) out.push({ code: "hip_sag", joints: [LM.lHip, LM.rHip] });
      else if (m.hipLine < 160) out.push({ code: "hip_pike", joints: [LM.lHip, LM.rHip] });
      return out;
    },
    checks: [
      { code: "hip_sag", part: "alignment", what: "Straight line from shoulder to ankle", of: (f) => f.hipLineMin, min: 160, unit: "°", when: (f) => f.hipOffsetAtWorst >= 0 },
      { code: "hip_pike", part: "alignment", what: "Straight line from shoulder to ankle", of: (f) => f.hipLineMin, min: 160, unit: "°", when: (f) => f.hipOffsetAtWorst < 0 },
      { code: "shallow_pushup", part: "range", what: "Elbow angle at the bottom", of: (f) => f.minAngle, max: 95, unit: "°" },
      { code: "no_lockout", part: "completion", what: "Elbow angle at the top", of: (f) => f.maxAngle, min: 155, unit: "°" },
    ],
  },
  curl: {
    id: "curl", label: "Bicep curl", left: ARM_L, right: ARM_R, oneSide: true, formOnly: HIPS,
    signal: (a) => a,
    fsm: { top: 140, bottom: 80, hysteresis: 10, minRepS: 0.6, partialMinDrop: 25, shallowDrop: 45 },
    concentricFirst: true,
    kind: "reps", partialCue: "Full range, all the way up",
    setup: "Side-on, standing tall, working arm closest to the camera.",
    liveChecks: (m) => {
      const out: LiveFault[] = [];
      if (m.elbowDrift > 28) out.push({ code: "elbow_drift", joints: ELBOWS });
      if (m.torsoLean > 12) out.push({ code: "torso_swing", joints: TORSO });
      return out;
    },
    checks: [
      { code: "elbow_drift", part: "alignment", what: "Upper arm moving away from the body", of: (f) => f.elbowDriftMax, max: 28, unit: "°" },
      { code: "torso_swing", part: "control", what: "Torso swing", of: (f) => f.torsoSway, max: 11, unit: "°" },
      { code: "partial_extension", part: "completion", what: "Elbow angle at the bottom", of: (f) => f.maxAngle, min: 150, unit: "°" },
      { code: "partial_curl", part: "range", what: "Elbow angle at the top", of: (f) => f.minAngle, max: 70, unit: "°" },
    ],
  },
  press: {
    id: "press", label: "Shoulder press", left: ARM_L, right: ARM_R, oneSide: false, formOnly: HIPS,
    // rest position is the rack (small elbow angle) -> invert so rest is high
    signal: (a) => 180 - a,
    fsm: { top: 80, bottom: 35, hysteresis: 8, minRepS: 0.6, partialMinDrop: 20, shallowDrop: 35 },
    concentricFirst: true,
    kind: "reps", partialCue: "Press all the way up",
    setup: "Facing the camera or 45°, hips to hands in frame.",
    liveChecks: (m) => (m.torsoLean > 13 ? [{ code: "back_arch", joints: TORSO }] : []),
    checks: [
      { code: "short_press", part: "range", what: "Elbow angle overhead", of: (f) => f.maxAngle, min: 158, unit: "°" },
      { code: "back_arch", part: "alignment", what: "Leaning back", of: (f) => f.torsoLeanMax, max: 13, unit: "°" },
    ],
  },
  lunge: {
    id: "lunge", label: "Lunge", left: LEG_L, right: LEG_R, oneSide: false,
    signal: (a) => a,
    fsm: { top: 150, bottom: 120, hysteresis: 8, minRepS: 0.8, partialMinDrop: 15, shallowDrop: 30 },
    concentricFirst: false,
    kind: "reps", partialCue: "Drop the back knee",
    setup: "Side-on, both legs visible through the whole step.",
    liveChecks: (m) => {
      const out: LiveFault[] = [];
      if (m.torsoLean > 22) out.push({ code: "torso_lean_lunge", joints: TORSO });
      if (m.primary < 140 && m.valgus !== null && m.valgus < 0.8) out.push({ code: "knee_valgus", joints: KNEES });
      return out;
    },
    checks: [
      { code: "shallow_lunge", part: "range", what: "Knee angle at the bottom", of: (f) => f.minAngle, max: 108, unit: "°" },
      { code: "torso_lean_lunge", part: "alignment", what: "Forward lean of the torso", of: (f) => f.torsoLeanMax, max: 22, unit: "°" },
      { code: "knee_valgus", part: "alignment", what: "Knee distance compared with foot distance", of: (f) => f.valgusMin, min: 0.8, unit: "×", when: seenFromFront },
      { code: "knee_forward", part: "alignment", what: "Front shin leaning forward", of: (f) => f.shinMax ?? 0, max: 45, unit: "°", when: (f) => typeof f.shinMax === "number" },
      { code: "unsteady", part: "control", what: "Extra back-and-forth of the torso", of: (f) => f.trunkWobble ?? 0, max: 12, unit: "°", when: (f) => f.trunkWobble !== undefined },
    ],
  },
  bridge: {
    id: "bridge", label: "Glute bridge", left: FLOOR_L, right: FLOOR_R, oneSide: true,
    // the hip angle is small while lying and close to 180 at the top -> invert so rest is high
    signal: (a) => 180 - a,
    fsm: { top: 42, bottom: 20, hysteresis: 6, minRepS: 0.7, partialMinDrop: 12, shallowDrop: 22, topMargin: 8 },
    concentricFirst: true,
    kind: "reps", partialCue: "Lift your hips higher",
    posture: (m) => (m.trunkElev > 35 || m.kneeDrop > 0.25 ? "Lie on your back, side-on to the camera" : null),
    setup: "Lie on your back, side-on, knees bent, feet on the floor.",
    liveChecks: () => [],
    checks: [
      { code: "low_bridge", part: "range", what: "Hip angle at the top (180 = straight)", of: (f) => f.maxAngle, min: 160, unit: "°" },
      { code: "rushed_descent", part: "control", what: "Time on the way down", of: (f) => f.eccS, min: 0.4, unit: "s" },
    ],
  },
  crunch: {
    id: "crunch", label: "Crunch", left: HEAD_L, right: HEAD_R, oneSide: true,
    // primary = how far the head is lifted above the hips, seen from the hip (deg)
    signal: (a) => 90 - a,
    fsm: { top: 80, bottom: 72, hysteresis: 4, minRepS: 0.5, partialMinDrop: 6, shallowDrop: 10, topMargin: 5 },
    concentricFirst: true,
    kind: "reps", partialCue: "Lift your shoulders higher", relativeRange: true,
    posture: (m) => (m.kneeDrop > 0.15 ? "Lie on your back, side-on to the camera" : null),
    setup: "Lie on your back, side-on, knees bent.",
    liveChecks: (m) => (m.trunkElev > 45 ? [{ code: "crunch_too_high", joints: TORSO }] : []),
    checks: [
      { code: "low_crunch", part: "range", what: "Lift of head and shoulders", of: (f) => f.rom, min: 14, unit: "°" },
      { code: "crunch_too_high", part: "alignment", what: "Upper body above the floor", of: (f) => 90 - (f.torsoLeanMax - f.torsoSway), max: 45, unit: "°" },
    ],
  },
  situp: {
    id: "situp", label: "Sit-up", left: FLOOR_L, right: FLOOR_R, oneSide: true,
    // primary = angle of the upper body above the floor (deg)
    signal: (a) => 90 - a,
    fsm: { top: 65, bottom: 35, hysteresis: 8, minRepS: 0.8, partialMinDrop: 12, shallowDrop: 30, topMargin: 12 },
    concentricFirst: true,
    kind: "reps", partialCue: "Come all the way up",
    posture: (m) => (m.kneeDrop > 0.6 ? "Lie on your back, side-on to the camera" : null),
    setup: "Lie on your back, side-on, whole body in frame.",
    liveChecks: () => [],
    checks: [
      { code: "short_situp", part: "range", what: "Upper body above the floor at the top", of: (f) => f.maxAngle, min: 65, unit: "°" },
      { code: "incomplete_lowering", part: "completion", what: "Upper body above the floor at the bottom", of: (f) => f.minAngle, max: 20, unit: "°" },
      { code: "rushed_descent", part: "control", what: "Time on the way down", of: (f) => f.eccS, min: 0.6, unit: "s" },
    ],
  },
  plank: {
    id: "plank", label: "Plank", left: HOLD_L, right: HOLD_R, oneSide: true,
    signal: (a) => a, fsm: {}, concentricFirst: false,   // no rep counter: see pose/hold.ts
    kind: "hold", partialCue: "",
    posture: (m) => {
      if (Math.abs(m.trunkElev) > 40) return "Get into the plank, side-on to the camera";
      if (m.propped < 0.3) return "Push up onto your hands or forearms";
      if (m.kneeAngle < 135) return "Straighten your legs";
      return m.hipLine < 115 ? "Bring your body into one line" : null;
    },
    setup: "Side-on, on your hands or forearms, head to heels in frame.",
    liveChecks: (m) => (m.hipLine >= 160 ? []
      : [{ code: m.hipOffset > 0 ? "hip_sag" : "hip_pike", joints: [LM.lHip, LM.rHip] }]),
    checks: [],   // judged by the share of the hold, see addHold() in pose/engine.ts
  },
  lateral: {
    id: "lateral", label: "Lateral raise", left: RAISE_L, right: RAISE_R, oneSide: true,
    // primary = angle between upper arm and body: small while the arms hang -> invert so rest is high
    signal: (a) => 180 - a,
    fsm: { top: 135, bottom: 105, hysteresis: 8, minRepS: 0.7, partialMinDrop: 20, shallowDrop: 35 },
    concentricFirst: true,
    kind: "reps", partialCue: "Raise your arms to shoulder height", posture: upright,
    setup: "Facing the camera, hips and both elbows in frame, with room at the sides.",
    liveChecks: (m) => (m.primary > 125 ? [{ code: "raise_too_high", joints: ELBOWS }] : []),
    checks: [
      { code: "low_raise", part: "range", what: "Angle between upper arm and body at the top", of: (f) => f.maxAngle, min: 80, unit: "°" },
      { code: "raise_too_high", part: "alignment", what: "Angle between upper arm and body at the top", of: (f) => f.maxAngle, max: 125, unit: "°" },
      { code: "torso_swing", part: "control", what: "Torso swing", of: (f) => f.torsoSway, max: 11, unit: "°" },
      // a low raise is above the counting threshold so briefly that its lowering time says nothing
      { code: "rushed_descent", part: "control", what: "Time on the way down", of: (f) => f.eccS, min: 0.5, unit: "s", when: (f) => f.maxAngle >= 80 },
    ],
  },
  pushdown: {
    id: "pushdown", label: "Triceps pushdown", left: ARM_L, right: ARM_R, oneSide: true,
    // rest position is with bent elbows -> invert so rest is high
    signal: (a) => 180 - a,
    fsm: { top: 80, bottom: 40, hysteresis: 8, minRepS: 0.6, partialMinDrop: 20, shallowDrop: 35 },
    concentricFirst: true,
    kind: "reps", partialCue: "Push down until your arms are straight", posture: upright,
    setup: "Side-on, head to hips in frame, working arm closest to the camera.",
    liveChecks: (m) => (m.elbowDrift > 35 ? [{ code: "elbow_drift", joints: ELBOWS }] : []),
    checks: [
      { code: "partial_extension", part: "range", what: "Elbow angle at the bottom", of: (f) => f.maxAngle, min: 150, unit: "°" },
      { code: "elbow_drift", part: "alignment", what: "Upper arm moving away from the body", of: (f) => f.elbowDriftMax, max: 35, unit: "°" },
      { code: "torso_swing", part: "control", what: "Torso swing", of: (f) => f.torsoSway, max: 15, unit: "°" },
    ],
  },
};

/** The fault that says "you did not go far enough" (every shallow rep gets it). */
export const SHALLOW_FAULT: Record<ExerciseId, FaultCode> = {
  squat: "shallow_depth", pushup: "shallow_pushup", curl: "partial_curl", press: "short_press", lunge: "shallow_lunge",
  bridge: "low_bridge", crunch: "low_crunch", situp: "short_situp", plank: "hip_sag",
  lateral: "low_raise", pushdown: "partial_extension",
};

export const EXERCISE_LIST: ExerciseDef[] = Object.values(EXERCISES);

/** Number of form rules, counted per exercise (the plank's two are in hold.ts). */
export const FORM_CHECKS = EXERCISE_LIST.reduce((n, d) => n + (d.kind === "hold" ? 2 : d.checks.length), 0);

/** Every fault the rules know per exercise (same as LABEL_FAULTS in backend/app/schemas.py). */
export const EXERCISE_FAULTS: Record<ExerciseId, FaultCode[]> = {
  squat: ["shallow_depth", "forward_lean", "knee_valgus", "heel_lift", "rushed_descent", "no_lockout"],
  pushup: ["hip_sag", "hip_pike", "shallow_pushup", "no_lockout"],
  curl: ["elbow_drift", "torso_swing", "partial_extension", "partial_curl"],
  press: ["short_press", "back_arch"],
  lunge: ["shallow_lunge", "torso_lean_lunge", "knee_valgus", "knee_forward", "unsteady"],
  bridge: ["low_bridge", "rushed_descent"],
  crunch: ["low_crunch", "crunch_too_high"],
  situp: ["short_situp", "incomplete_lowering", "rushed_descent"],
  plank: ["hip_sag", "hip_pike"],
  lateral: ["low_raise", "raise_too_high", "torso_swing", "rushed_descent"],
  pushdown: ["partial_extension", "elbow_drift", "torso_swing"],
};

export function scoreFaults(faults: FaultCode[]): number {
  return Math.max(0, 100 - faults.reduce((s, f) => s + PENALTY[f], 0));
}

/** Does this value break the rule? */
export const broken = (c: Check, f: RepFeatures): boolean => {
  const v = c.of(f);
  return (c.min !== undefined && v < c.min) || (c.max !== undefined && v > c.max);
};

export function evaluateRep(ex: ExerciseId, f: RepFeatures, shallow = false): { score: number; faults: FaultCode[] } {
  const faults = EXERCISES[ex].checks.filter((c) => (c.when?.(f) ?? true) && broken(c, f)).map((c) => c.code);
  if (shallow && !EXERCISES[ex].relativeRange && !faults.includes(SHALLOW_FAULT[ex])) faults.unshift(SHALLOW_FAULT[ex]);
  return { score: scoreFaults(faults), faults };
}

/** Joints the exercise needs on the chosen side (or both sides). */
export function requiredJoints(ex: ExerciseId, side: "left" | "right"): number[] {
  const d = EXERCISES[ex];
  return d.oneSide ? (side === "left" ? d.left : d.right) : [...d.left, ...d.right];
}

const inFrame = (p: Point | undefined) => !!p && p.x > -0.02 && p.x < 1.02 && p.y > -0.02 && p.y < 1.02;

export type VisibilityResult = { ok: true; side: "left" | "right" } | { ok: false; reason: string };

/** Visible and inside the picture? */
export const canSee = (p: Point | undefined, minVis = 0.5) => inFrame(p) && (p!.visibility ?? 0) >= minVis;

/** Are the joints needed for counting visible and inside the frame? */
export function checkVisibility(ex: ExerciseId, lms: Point[] | null | undefined, minVis = 0.5): VisibilityResult {
  if (!lms || lms.length < 33) return { ok: false, reason: "No one in view" };
  const d = EXERCISES[ex];
  const side = bestSide(lms, d.left, d.right);
  const need = requiredJoints(ex, side).filter((i) => !d.formOnly?.includes(i));
  if (need.some((i) => !canSee(lms[i], minVis))) return { ok: false, reason: "Step back so your whole body is visible" };
  return { ok: true, side };
}

/** Raw (unsmoothed) per-frame metrics from 33 landmarks in aspect-corrected image units
 *  (x multiplied by width/height, see PoseSession.process). */
export function frameMetrics(ex: ExerciseId, lms: Point[], side: "left" | "right"): FrameMetrics {
  const L = side === "left";
  const sh = lms[L ? LM.lShoulder : LM.rShoulder];
  const el = lms[L ? LM.lElbow : LM.rElbow];
  const wr = lms[L ? LM.lWrist : LM.rWrist];
  const hip = lms[L ? LM.lHip : LM.rHip];
  const kn = lms[L ? LM.lKnee : LM.rKnee];
  const an = lms[L ? LM.lAnkle : LM.rAnkle];
  const heel = lms[L ? LM.lHeel : LM.rHeel];
  const toe = lms[L ? LM.lFoot : LM.rFoot];

  const shoulderW = dist(lms[LM.lShoulder], lms[LM.rShoulder]);
  const torsoLen = dist(mid(lms[LM.lShoulder], lms[LM.rShoulder]), mid(lms[LM.lHip], lms[LM.rHip])) || 1e-6;
  // shoulder width / torso length: ~0.1-0.3 side-on, ~0.5-0.9 facing (or back to) the camera
  const ratio = shoulderW / torsoLen;
  const frontal = ratio > 0.45;
  const sideOn = ratio < 0.35;

  const kneeL = angleDeg(lms[LM.lHip], lms[LM.lKnee], lms[LM.lAnkle]);
  const kneeR = angleDeg(lms[LM.rHip], lms[LM.rKnee], lms[LM.rAnkle]);
  const elbowL = angleDeg(lms[LM.lShoulder], lms[LM.lElbow], lms[LM.lWrist]);
  const elbowR = angleDeg(lms[LM.rShoulder], lms[LM.rElbow], lms[LM.rWrist]);

  let primary: number;
  switch (ex) {
    case "squat": primary = frontal ? (kneeL + kneeR) / 2 : angleDeg(hip, kn, an); break;
    case "lunge": primary = Math.min(kneeL, kneeR); break;
    case "press": primary = (elbowL + elbowR) / 2; break;
    case "bridge": primary = angleDeg(sh, hip, kn); break;
    case "crunch": primary = elevationDeg(hip, lms[L ? LM.lEar : LM.rEar]); break;
    case "situp": primary = elevationDeg(hip, sh); break;
    case "plank": primary = angleDeg(sh, hip, an); break;
    case "lateral":   // the arm that is raised higher: seen from an angle, the other one is often hidden
      primary = Math.max(angleDeg(lms[LM.lElbow], lms[LM.lShoulder], lms[LM.lHip]), angleDeg(lms[LM.rElbow], lms[LM.rShoulder], lms[LM.rHip]));
      break;
    default: primary = angleDeg(sh, el, wr);
  }

  const torso = frontal
    ? angleFromVertical(mid(lms[LM.lHip], lms[LM.rHip]), mid(lms[LM.lShoulder], lms[LM.rShoulder]))
    : angleFromVertical(hip, sh);

  let valgus: number | null = null;
  const ankleW = Math.abs(lms[LM.lAnkle].x - lms[LM.rAnkle].x);
  if (frontal && ankleW > 0.03) valgus = Math.abs(lms[LM.lKnee].x - lms[LM.rKnee].x) / ankleW;

  const footLen = dist(heel, toe);
  // heel lift is only readable side-on with the whole foot inside the frame
  const footOk = sideOn && footLen > 0.02 && heel.y < 1 && toe.y < 1 && (heel.visibility ?? 0) > 0.5 && (toe.visibility ?? 0) > 0.5;
  const heelRise = footOk ? Math.max(0, (toe.y - heel.y) / footLen) : 0;
  const thigh = dist(hip, kn) || 1e-6;
  // which way the feet point, and which leg is in front (only meaningful side-on)
  const facing = Math.sign(lms[LM.lFoot].x - lms[LM.lHeel].x + lms[LM.rFoot].x - lms[LM.rHeel].x) || 1;
  const leftInFront = (lms[LM.lAnkle].x - lms[LM.rAnkle].x) * facing > 0;
  // the leg far from the camera is hidden behind the near one too often to judge its knee
  const shin = footOk && leftInFront === L ? Math.atan2((kn.x - an.x) * facing, an.y - kn.y) * (180 / Math.PI) : null;

  return {
    primary,
    torsoLean: torso,
    hipLine: angleDeg(sh, hip, an),
    hipOffset: lineOffset(sh, an, hip),
    valgus,
    elbowDrift: angleDeg(el, sh, hip),
    depth: (hip.y - kn.y) / thigh,
    heelRise,
    frontal,
    trunkElev: elevationDeg(hip, sh),
    kneeDrop: (kn.y - hip.y) / thigh,
    kneeAngle: L ? kneeL : kneeR,
    trunkSigned: Math.atan2(sh.x - hip.x, hip.y - sh.y) * (180 / Math.PI),
    shin,
    ankle: footOk ? angleDeg(kn, an, toe) : null,
    propped: (Math.max(wr.y, el.y) - sh.y) / torsoLen,
  };
}

/** The stored numbers of a saved rep, back in the shape the rules use. */
export function fromApiFeatures(a: Record<string, number>, faults: FaultCode[] = []): RepFeatures {
  return {
    minAngle: a.min_angle ?? NaN, maxAngle: a.max_angle ?? NaN, rom: a.rom ?? NaN, eccS: a.ecc_s ?? NaN, conS: a.con_s ?? NaN,
    torsoLeanMax: a.torso_lean_max ?? NaN, torsoSway: a.torso_sway ?? NaN, hipLineMin: a.hip_line_min ?? NaN,
    valgusMin: a.valgus_min ?? NEUTRAL.valgusMin, elbowDriftMax: a.elbow_drift_max ?? NaN,
    depth: a.depth ?? NaN, heelRise: a.heel_rise ?? NaN,
    hipOffsetAtWorst: faults.includes("hip_pike") ? -1 : 0,   // the direction itself is not stored
    trunkWobble: a.trunk_wobble, shinMax: a.shin_max ?? null, ankleMin: a.ankle_min ?? null,
  };
}

export function toApiFeatures(f: RepFeatures): Record<string, number> {
  return {
    min_angle: f.minAngle, max_angle: f.maxAngle, rom: f.rom, ecc_s: f.eccS, con_s: f.conS,
    torso_lean_max: f.torsoLeanMax, torso_sway: f.torsoSway, hip_line_min: f.hipLineMin,
    valgus_min: f.valgusMin, elbow_drift_max: f.elbowDriftMax, depth: f.depth, heel_rise: f.heelRise,
    ...(f.trunkWobble === undefined ? {} : { trunk_wobble: f.trunkWobble }),
    ...(typeof f.shinMax === "number" ? { shin_max: f.shinMax } : {}),
    ...(typeof f.ankleMin === "number" ? { ankle_min: f.ankleMin } : {}),
  };
}
