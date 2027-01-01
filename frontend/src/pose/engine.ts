// Landmarks in, reps out. Shared by live camera mode, upload mode and the unit tests.

import { OneEuro, type Point } from "./angles";
import { FRAME_MIN, REP_MIN, JitterMeter, jitterScore, repQuality, visibilityScore, weakestPart } from "./confidence";
import { CueThrottle } from "./cues";
import { RepFsm, type FsmState, type RepTiming, type UserRange } from "./fsm";
import { LandmarkGuard, type GuardOptions } from "./guard";
import { FAULT_SHARE, HoldTracker, type Hold } from "./hold";
import type { ExerciseRecognizer, Recognition } from "./exercise";
import {
  EXERCISES, FAULT_INFO, NEUTRAL, canSee, checkVisibility, evaluateRep, frameMetrics, requiredJoints, scoreFaults, toApiFeatures,
  type ExerciseId, type FaultCode, type FrameMetrics, type RepFeatures,
} from "./rules";

export type RepResult = {
  n: number;              // rep number within the session (1-based)
  set: number;
  score: number | null;   // null = rep counted but form not scored (low tracking confidence)
  confidence: number;     // rep tracking confidence 0..1
  scored: boolean;
  abstainReason: string | null;
  faults: FaultCode[];
  eccS: number;
  conS: number;
  rom: number;
  t: number;              // seconds since session start (rep end)
  features: RepFeatures;
  holdS?: number;         // held exercises only: seconds in position ...
  goodS?: number;         // ... and how many of them with the hips in line
};

export type FrameOutput = {
  visible: boolean;
  message: string | null;
  badJoints: number[];
  primary: number | null;
  state: FsmState;
  setReps: number;
  totalReps: number;
  rep: RepResult | null;
  cue: string | null;
  confidence: number;        // smoothed frame tracking confidence 0..1 (0 when nobody is visible)
  weakest: string | null;    // least visible required body part
  lowConfidence: boolean;    // form feedback suppressed on this frame
  recognized: Recognition | null; // what the temporal classifier thinks the last 2 s were (if enabled)
  holdS: number;             // seconds of the running hold (held exercises)
  partial: boolean;          // a movement ended on this frame that was too small to count
  vetoed: boolean;           // a rep was closed on this frame but not counted (it looked like another movement)
};

export type SessionOptions = {
  guard?: Partial<GuardOptions> | boolean;
  /** temporal exercise classifier (pose/exercise.ts); enables recognition and the false-rep gate */
  recognizer?: ExerciseRecognizer | null;
  /** veto a rep when the classifier gives another class at least this probability (0 = never veto) */
  gateTau?: number;
  /** count dips that don't reach full depth as reps with a "go deeper" fault (default true) */
  countShallow?: boolean;
  /** this user's range for this exercise, learned in earlier workouts */
  range?: UserRange | null;
};

type Sample = { t: number; conf: number } & FrameMetrics;

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Aggregate the per-frame samples of one rep into the rep feature vector.
 *  The rep window runs from the last top-threshold frame to the return to the top, which never
 *  contains the full lockout itself, so the joint-angle range uses a window that reaches back to
 *  `angleFrom` (the lockout before the rep, but not before the previous rep ended). */
export function aggregateRep(samples: Sample[], timing: RepTiming, concentricFirst: boolean, angleFrom = timing.start): RepFeatures {
  const w = samples.filter((s) => s.t >= timing.start - 1e-6 && s.t <= timing.end + 1e-6);
  const src = w.length ? w : samples;
  let minA = Infinity, maxA = -Infinity, leanMax = -Infinity, leanMin = Infinity;
  let hipMin = Infinity, hipOff = 0, valMin = Infinity, driftMax = -Infinity, depth = -Infinity, heel = 0;
  for (const s of samples) {
    if (s.t < Math.min(angleFrom, timing.start) - 1e-6 || s.t > timing.end + 1e-6) continue;
    minA = Math.min(minA, s.primary);
    maxA = Math.max(maxA, s.primary);
  }
  let path = 0, trunkMin = Infinity, trunkMax = -Infinity, shinMax = -Infinity, ankleMin = Infinity;
  let prev: number | null = null;
  for (const s of src) {
    if (prev !== null) path += Math.abs(s.trunkSigned - prev);
    prev = s.trunkSigned;
    trunkMin = Math.min(trunkMin, s.trunkSigned);
    trunkMax = Math.max(trunkMax, s.trunkSigned);
    if (s.shin !== null) shinMax = Math.max(shinMax, s.shin);
    if (s.ankle !== null) ankleMin = Math.min(ankleMin, s.ankle);
    leanMax = Math.max(leanMax, s.torsoLean);
    leanMin = Math.min(leanMin, s.torsoLean);
    if (s.hipLine < hipMin) { hipMin = s.hipLine; hipOff = s.hipOffset; }
    if (s.valgus !== null) valMin = Math.min(valMin, s.valgus);
    driftMax = Math.max(driftMax, s.elbowDrift);
    depth = Math.max(depth, s.depth);
    heel = Math.max(heel, s.heelRise);
  }
  const eccS = concentricFirst ? timing.upS : timing.downS;
  const conS = concentricFirst ? timing.downS : timing.upS;
  return {
    minAngle: r2(minA), maxAngle: r2(maxA), rom: r2(maxA - minA),
    eccS: r2(eccS), conS: r2(conS),
    torsoLeanMax: r2(leanMax), torsoSway: r2(leanMax - leanMin),
    hipLineMin: r2(hipMin), hipOffsetAtWorst: r2(hipOff),
    valgusMin: Number.isFinite(valMin) ? r2(valMin) : NEUTRAL.valgusMin,
    elbowDriftMax: r2(driftMax),
    depth: r2(Math.max(-1.5, Math.min(1.5, depth))),
    heelRise: r2(heel),
    // leaning forward and coming back once is part of the movement; anything beyond that is wobbling
    trunkWobble: r2(Math.max(0, path - 2 * (trunkMax - trunkMin))),
    shinMax: Number.isFinite(shinMax) ? r2(shinMax) : null,
    ankleMin: Number.isFinite(ankleMin) ? r2(ankleMin) : null,
  };
}

const EMPTY_FEATURES: RepFeatures = {
  minAngle: 0, maxAngle: 0, rom: 0, eccS: 0, conS: 0, torsoLeanMax: 0, torsoSway: 0, hipLineMin: 180, hipOffsetAtWorst: 0,
  valgusMin: NEUTRAL.valgusMin, elbowDriftMax: 0, depth: NEUTRAL.depth, heelRise: NEUTRAL.heelRise,
};

export class PoseSession {
  readonly exercise: ExerciseId;
  set = 1;
  setReps = 0;
  reps: RepResult[] = [];
  framesSeen = 0;
  framesWithPose = 0;

  private fsm: RepFsm;
  private hold: HoldTracker | null;
  private cues = new CueThrottle();
  private filters: Record<string, OneEuro> = {};
  private buf: Sample[] = [];
  /** The range learned so far, to start the next workout with. */
  get userRange(): UserRange | null { return this.fsm.range; }
  private unusableSince: number | null = null;   // in view, but the needed joints can't be measured
  private t0: number | null = null;
  private offset = 0;   // workout seconds before this engine started (resumed workouts)
  private lastSeen = -Infinity;
  private side: "left" | "right" | null = null;
  private otherSide = 0;
  private lastRepEnd = -Infinity;
  private jitter = new JitterMeter();
  private frameTimes: number[] = [];   // every processed frame (for dropout / fps per rep)
  private confEma = 0;
  private weakest = "body";

  /** Optional landmark guard (swap repair, implausible-joint rejection, short-gap filling), see guard.ts. */
  readonly guard: LandmarkGuard | null;
  readonly recognizer: ExerciseRecognizer | null;
  gateTau: number;
  vetoedReps = 0;
  /** reps the gate did not count (they looked like a different movement) */
  vetoed: RepResult[] = [];
  private recognized: Recognition | null = null;
  private recogFrame = 0;

  constructor(exercise: ExerciseId, opts: SessionOptions = {}) {
    this.exercise = exercise;
    const { fsm } = EXERCISES[exercise];
    this.fsm = new RepFsm(opts.countShallow === false ? { ...fsm, shallowDrop: 0 } : fsm, opts.range);
    this.guard = opts.guard === false || opts.guard === undefined ? null
      : new LandmarkGuard(opts.guard === true ? {} : opts.guard);
    this.hold = EXERCISES[exercise].kind === "hold" ? new HoldTracker() : null;
    // the recogniser knows five exercises: it would reject every rep of one it was never trained on
    this.recognizer = opts.recognizer?.model.classes.includes(exercise) ? opts.recognizer : null;
    this.gateTau = opts.gateTau ?? 0;
  }

  /** The user says the vetoed reps were real (an unusual variant): count them and stop gating this session. */
  acceptVetoed(): number {
    const n = this.vetoed.length;
    this.gateTau = 0;
    this.reps = [...this.reps, ...this.vetoed].sort((a, b) => a.t - b.t).map((r, i) => ({ ...r, n: i + 1 }));
    this.setReps = this.reps.filter((r) => r.set === this.set).length;
    this.vetoed = [];
    this.vetoedReps = 0;
    return n;
  }

  /** Continue a workout that was interrupted (B1): put back the saved reps and carry on counting.
   *  `elapsedS` is the workout time already used, so the times of new reps come after the old ones. */
  restore(reps: RepResult[], set: number, elapsedS: number) {
    this.reps = reps.map((r) => ({ ...r }));
    this.set = set;
    this.setReps = this.reps.filter((r) => r.set === set).length;
    this.offset = Math.max(elapsedS, ...reps.map((r) => r.t), 0);
  }

  /** After a pause of `pausedS` seconds: drop the half-seen rep and don't count the pause as workout time. */
  resumeAfterPause(pausedS: number) {
    this.endHold();
    this.offset -= pausedS;
    this.fsm.interrupt();
    this.unusableSince = null;
  }

  private recognize(force = false): Recognition | null {
    if (!this.recognizer) return null;
    if (force || this.recogFrame++ % 5 === 0) this.recognized = this.recognizer.recognize() ?? this.recognized;
    return this.recognized;
  }

  private smooth(key: string, v: number, t: number): number {
    // angles move fast during a rep: a little speed adaptation (beta) keeps lag low
    const f = (this.filters[key] ??= new OneEuro(1.2, 0.015, 1.0));
    return f.next(v, t);
  }

  nextSet() {
    this.endHold();
    this.set += 1;
    this.setReps = 0;
    this.fsm.interrupt();
    this.cues.reset();
  }

  /** Close the running hold, if there is one (next set, pause, end of the workout). */
  endHold(): RepResult | null {
    const h = this.hold?.finish();
    return h ? this.addHold(h) : null;
  }

  private addHold(h: Hold): RepResult {
    const share = (s: number) => s / h.holdS;
    const conf = r2(h.frames ? h.confSum / h.frames : 0);
    const scored = conf >= REP_MIN;
    const faults: FaultCode[] = [];
    if (scored && share(h.sagS) > FAULT_SHARE) faults.push("hip_sag");
    if (scored && share(h.pikeS) > FAULT_SHARE) faults.push("hip_pike");
    const rep: RepResult = {
      n: this.reps.length + 1, set: this.set, score: scored ? scoreFaults(faults) : null, faults,
      confidence: conf, scored, abstainReason: scored ? null : `Can't see your ${this.weakest} clearly`,
      eccS: 0, conS: 0, rom: 0, t: r2(this.elapsed(h.end)), holdS: r2(h.holdS), goodS: r2(h.goodS),
      features: { ...EMPTY_FEATURES, minAngle: r2(h.minLine), maxAngle: r2(h.maxLine), hipLineMin: r2(h.minLine) },
    };
    this.setReps += 1;
    this.reps.push(rep);
    return rep;
  }

  elapsed(t: number) {
    return this.offset + (this.t0 === null ? 0 : t - this.t0);
  }

  /** lms: MediaPipe normalised landmarks; aspect = video width / height. x and y are normalised
   *  by different lengths, so x is rescaled by the aspect ratio before measuring any angle. */
  process(lms: Point[] | null | undefined, t: number, aspect = 1): FrameOutput {
    this.recognizer?.push(lms, aspect, t);  // the classifier was trained on unguarded landmarks
    if (this.guard) lms = this.guard.process(lms, t, aspect);
    this.framesSeen += 1;
    if (this.t0 === null) this.t0 = t;
    const def = EXERCISES[this.exercise];
    const base: FrameOutput = {
      visible: false, message: null, badJoints: [], primary: null, state: this.fsm.state,
      setReps: this.setReps, totalReps: this.reps.length, rep: null, cue: null,
      confidence: 0, weakest: null, lowConfidence: true, recognized: this.recognize(), vetoed: false, partial: false, holdS: 0,
    };
    if (lms && lms.length >= 33) this.framesWithPose += 1;
    this.frameTimes.push(t);

    const v = checkVisibility(this.exercise, lms);
    if (!v.ok) {
      this.confEma = 0.7 * this.confEma;
      base.confidence = r2(this.confEma);
      if (lms && lms.length >= 33) {
        this.weakest = weakestPart(lms, [...EXERCISES[this.exercise].left, ...EXERCISES[this.exercise].right]);
        base.weakest = this.weakest;
      }
      // a short dropout keeps the rep going; a long one resets the state machine
      if (t - this.lastSeen > 1.5 && this.fsm.state !== "idle") this.fsm.interrupt();
      this.unusableSince = lms && lms.length >= 33 ? this.unusableSince ?? t : null;
      base.message = v.reason;
      base.cue = this.cues.offer(v.reason, t, 4)?.text ?? null;
      this.outOfPosition(base, t);
      return base;
    }
    // hysteresis on side choice so the skeleton does not flip every frame
    this.otherSide = v.side !== this.side ? this.otherSide + 1 : 0;
    if (this.side === null || this.otherSide >= 10) { this.side = v.side; this.otherSide = 0; }

    const scaled = aspect === 1 ? lms! : lms!.map((p) => ({ ...p, x: p.x * aspect }));
    const raw = frameMetrics(this.exercise, scaled, this.side);
    // floor exercises: standing, walking to the mat or sitting beside it is not part of the movement
    const wrongPosture = def.posture?.(raw) ?? null;
    if (wrongPosture) {
      if (t - this.lastSeen > 1.5 && this.fsm.state !== "idle") this.fsm.interrupt();
      base.message = wrongPosture;
      base.cue = this.hold?.holding ? null : this.cues.offer(wrongPosture, t, 4)?.text ?? null;
      base.confidence = r2(this.confEma);
      this.outOfPosition(base, t);
      return base;
    }
    this.lastSeen = t;
    const m: FrameMetrics = {
      primary: this.smooth("primary", raw.primary, t),
      torsoLean: this.smooth("torso", raw.torsoLean, t),
      hipLine: this.smooth("hipLine", raw.hipLine, t),
      hipOffset: this.smooth("hipOff", raw.hipOffset, t),
      valgus: raw.valgus === null ? null : this.smooth("valgus", raw.valgus, t),
      elbowDrift: this.smooth("drift", raw.elbowDrift, t),
      depth: this.smooth("depth", raw.depth, t),
      heelRise: this.smooth("heel", raw.heelRise, t),
      frontal: raw.frontal,
      trunkSigned: this.smooth("trunk", raw.trunkSigned, t), shin: raw.shin === null ? null : this.smooth("shin", raw.shin, t),
      ankle: raw.ankle === null ? null : this.smooth("ankle", raw.ankle, t),
      trunkElev: raw.trunkElev, kneeDrop: raw.kneeDrop, kneeAngle: raw.kneeAngle, propped: raw.propped,
    };
    this.buf.push({ t, conf: 0, ...m });
    const keepFrom = t - (this.fsm.config.maxRepS + 2);
    while (this.buf.length && this.buf[0].t < keepFrom) this.buf.shift();

    // ---- tracking confidence for this frame ----
    const need = requiredJoints(this.exercise, this.side);
    const noise = this.jitter.update(raw.primary, t);
    const seen = visibilityScore(need.map((i) => lms![i].visibility ?? 0)) * (noise === null ? 1 : jitterScore(noise));
    // a joint the form checks need is out of the picture: still good enough to count, never to judge the form
    const conf = need.every((i) => canSee(lms![i])) ? seen : Math.min(seen, FRAME_MIN - 0.01);
    this.confEma = 0.3 * conf + 0.7 * this.confEma;
    this.weakest = weakestPart(lms, need);
    this.buf[this.buf.length - 1].conf = conf;
    while (this.frameTimes.length && this.frameTimes[0] < keepFrom) this.frameTimes.shift();

    const low = conf < FRAME_MIN;
    const out: FrameOutput = {
      ...base, visible: true, primary: m.primary, confidence: r2(this.confEma), weakest: this.weakest, lowConfidence: low,
    };
    if (low) out.message = `Can't see your ${this.weakest} clearly`;
    if (this.hold) return this.processHold(out, m, t, conf, low);
    // no form feedback from frames we don't trust
    const live = this.fsm.state === "idle" || low ? [] : def.liveChecks(m);
    out.badJoints = live.flatMap((f) => f.joints);
    let cue = live.length ? this.cues.offer(FAULT_INFO[live[0].code].cue, t, 2) : null;

    // someone we could see but not measure, already at the bottom: they are in the middle of a rep
    if (!def.posture && this.unusableSince !== null && t - this.unusableSince >= 1) this.fsm.startMidRep(t, def.signal(m.primary));
    this.unusableSince = null;
    const ev = this.fsm.update(t, def.signal(m.primary));
    let veto = false;
    if (ev?.type === "rep" && this.gateTau > 0) {
      const r = this.recognize(true);
      out.recognized = r;
      // the counter saw a rep, but the last 2 s look like a different movement: probably a false rep
      veto = !!r && r.label !== this.exercise && r.p >= this.gateTau;
    }
    if (ev?.type === "rep") {
      const angleFrom = Math.max(this.lastRepEnd, ev.timing.start - 1.5);
      const features = aggregateRep(this.buf, ev.timing, def.concentricFirst, angleFrom);
      this.lastRepEnd = ev.timing.end;
      const { start, end } = ev.timing;
      const inWin = (x: number) => x >= start - 1e-6 && x <= end + 1e-6;
      const q = repQuality(
        this.buf.filter((b) => inWin(b.t)).map((b) => b.conf),
        this.frameTimes.filter(inWin).length,
        end - start,
        this.weakest,
      );
      if (!ev.startSeen) { q.scored = false; q.reason = "The start of this rep was out of view"; }
      const verdict = q.scored ? evaluateRep(this.exercise, features, ev.shallow) : { score: null, faults: [] as FaultCode[] };
      const rep: RepResult = {
        n: this.reps.length + 1, set: this.set, score: verdict.score, faults: verdict.faults,
        confidence: q.confidence, scored: q.scored, abstainReason: q.reason,
        eccS: features.eccS, conS: features.conS, rom: features.rom,
        t: r2(this.elapsed(t)), features,
      };
      if (veto) {
        // kept aside, not lost: acceptVetoed() counts them if the user says this IS the exercise (a variant)
        this.vetoed.push(rep);
        this.vetoedReps += 1;
        out.vetoed = true;
        cue = this.cues.offer(`That didn't look like a ${def.label.toLowerCase()}, not counted`, t, 3) ?? cue;
      } else {
        this.setReps += 1;
        this.reps.push(rep);
        out.rep = rep;
      }
      if (!veto) {  // no form cue for a rep that was not counted
        if (!q.scored) cue = this.cues.offer("Rep counted, form not scored", t, 2) ?? cue;
        else cue = verdict.faults.length
          ? this.cues.offer(FAULT_INFO[verdict.faults[0]].cue, t, 3) ?? cue
          : (this.setReps % 3 === 0 ? this.cues.offer("Good reps, keep going", t, 1) : null) ?? cue;
      }
    } else if (ev?.type === "partial" && !low) {
      out.partial = true;
      cue = this.cues.offer(def.partialCue, t, 3) ?? cue;
    }
    out.cue = cue?.text ?? null;
    out.state = this.fsm.state;
    out.setReps = this.setReps;
    out.totalReps = this.reps.length;
    return out;
  }

  /** The person is not in position: a running hold ends after a short grace time. */
  private outOfPosition(out: FrameOutput, t: number) {
    const h = this.hold?.update(t, null);
    if (h) out.rep = this.addHold(h);
    out.state = this.hold?.holding ? "bottom" : out.state;
    out.holdS = this.hold?.seconds ?? 0;
    out.setReps = this.setReps;
    out.totalReps = this.reps.length;
  }

  private processHold(out: FrameOutput, m: FrameMetrics, t: number, conf: number, low: boolean): FrameOutput {
    const hold = this.hold!;
    const faults = EXERCISES[this.exercise].liveChecks(m);
    hold.update(t, faults.length === 0 ? "good" : faults[0].code === "hip_sag" ? "sag" : "pike", m.primary, conf);
    out.holdS = hold.seconds;
    out.state = hold.holding ? "bottom" : "idle";
    if (!low && hold.holding) {
      out.badJoints = faults.flatMap((f) => f.joints);
      const tens = Math.floor(hold.seconds / 10) * 10;
      out.cue = (faults.length ? this.cues.offer(FAULT_INFO[faults[0].code].cue, t, 2)
        : tens > 0 && hold.seconds - tens < 1 ? this.cues.offer(`${tens} seconds`, t, 1) : null)?.text ?? null;
    }
    return out;
  }

  /** Payload for POST /api/sessions/{id}/finish */
  toApiReps() {
    return this.reps.map((r) => ({
      set: r.set, score: r.score, faults: r.faults, ecc_s: r.eccS, con_s: r.conS,
      rom: r.rom, t: r.t, features: toApiFeatures(r.features),
      confidence: r.confidence, scored: r.scored, abstain_reason: r.abstainReason,
      ...(r.holdS === undefined ? {} : { hold_s: r.holdS, good_s: r.goodS }),
    }));
  }
}
