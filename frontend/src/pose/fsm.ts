// Rep counter: a finite-state machine over a smoothed 1-D "rep signal".
//
// The signal is a joint angle arranged so that the rest position is HIGH (e.g. knee angle for a
// squat: ~175 standing, ~70 at the bottom). A rep is:  top -> down -> bottom -> back to top.
//
//   idle ──(s ≥ top)──> top ──(s < top - hyst)──> down ──(s ≤ bottom)──> bottom
//                        ^                          │                      │
//                        ├── shallow rep / partial ─┘                      │
//                        └──────────────── rep (s ≥ top, long enough) ─────┘
//
// Two thresholds with a gap (hysteresis) stop noise around a single threshold from producing
// double counts, and a minimum rep duration rejects fast jitter.
//
// Calibration (B4). Fixed angles don't fit everybody: some people never reach 150° standing, and a
// "drop squat" stops at 130°. So the machine learns the user's own range from their last few reps:
//   * `top` comes down to a little below the height the user actually returns to;
//   * a dip that stops above `bottom` still counts, as a SHALLOW rep, if it is big enough. "Big
//     enough" is `shallowDrop` degrees at first, and later also 40% of the user's own usual range,
//     so somebody with a 100° range doesn't collect reps by fidgeting.

export type FsmState = "idle" | "top" | "down" | "bottom";

export type FsmConfig = {
  top: number;          // signal at/above this = at the top (rest) position
  bottom: number;       // signal at/below this = full-depth rep
  hysteresis: number;   // must drop below top - hysteresis to leave the top
  minRepS: number;      // reps faster than this are treated as jitter
  maxRepS: number;      // a rep that takes longer than this is abandoned
  partialMinDrop: number; // a return to top after dropping at least this much = partial rep (cue only)
  shallowDrop: number;  // a dip of at least this many degrees counts as a (shallow) rep; 0 = never
  topMargin: number;    // the learned top threshold sits this far below the user's usual top
};

/** The user's own range for one exercise, learned from counted reps. */
export type UserRange = { top: number; rom: number; reps: number };

export type RepTiming = {
  start: number;     // last time the signal was at the top before the rep (s)
  turn: number;      // time of the minimum (s)
  end: number;       // time the signal came back to the top (s)
  downS: number;     // start -> turn
  upS: number;       // turn -> end
  minSignal: number;
  maxSignal: number;
};

export type FsmEvent =
  | { type: "rep"; timing: RepTiming; shallow: boolean; startSeen: boolean }
  | { type: "partial"; minSignal: number }
  | { type: "rejected"; reason: "too_fast" | "too_slow" }
  | { type: "started" };

export const DEFAULT_FSM: FsmConfig = {
  top: 155, bottom: 110, hysteresis: 8, minRepS: 0.6, maxRepS: 12, partialMinDrop: 20, shallowDrop: 0,
  topMargin: 12,
};

const TOP_MAX_SHIFT = 25;  // ... but never more than this below the default threshold
const RANGE_SHARE = 0.4;   // a shallow rep must cover this share of the user's usual range
const SHALLOW_TIME = 0.6;  // a shallow rep travels less, so it may be this much shorter than minRepS
const MEMORY = 5;          // reps remembered for the calibration
const MIN_REPS = 2;        // reps needed before the learned range is used
const STILL_S = 1.0;       // standing still this long just below `top` also counts as the top

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export class RepFsm {
  state: FsmState = "idle";
  count = 0;
  private cfg: FsmConfig;
  private lastTopT = 0;
  private minS = Infinity;
  private minT = 0;
  private maxS = -Infinity;
  private startSeen = true;
  private highT = 0;   // last time the signal was still near its highest value, i.e. when the dip began
  private tops: number[] = [];
  private roms: number[] = [];
  private learnedReps = 0;
  private idleHigh = -Infinity;
  private idleSince = 0;

  constructor(cfg: Partial<FsmConfig> = {}, known: UserRange | null = null) {
    this.cfg = { ...DEFAULT_FSM, ...cfg };
    if (this.cfg.bottom >= this.cfg.top - this.cfg.hysteresis) {
      throw new Error("bottom threshold must be below top - hysteresis");
    }
    if (known && known.reps >= MIN_REPS && Number.isFinite(known.top) && Number.isFinite(known.rom)) {
      this.tops = Array(MIN_REPS).fill(known.top);
      this.roms = Array(MIN_REPS).fill(known.rom);
      this.learnedReps = known.reps;
    }
  }

  get config(): FsmConfig { return this.cfg; }

  /** What has been learned about this user, or null before the second rep. */
  get range(): UserRange | null {
    return this.tops.length >= MIN_REPS ? { top: median(this.tops), rom: median(this.roms), reps: this.learnedReps } : null;
  }

  /** The top threshold in use: the default, or lower for users who don't extend that far. */
  get topAt(): number {
    const r = this.range;
    const { top, topMargin } = this.cfg;
    return r ? Math.min(top, Math.max(top - TOP_MAX_SHIFT, r.top - topMargin)) : top;
  }

  /** The smallest dip that counts as a rep right now (Infinity when shallow reps are off). */
  get minDrop(): number {
    if (this.cfg.shallowDrop <= 0) return Infinity;
    const r = this.range;
    return r ? Math.max(this.cfg.shallowDrop, RANGE_SHARE * r.rom) : this.cfg.shallowDrop;
  }

  reset() {
    this.state = "idle";
    this.count = 0;
    this.minS = Infinity;
    this.maxS = -Infinity;
    this.idleHigh = -Infinity;
  }

  /** Lose track of the current rep (long dropout, new set); what was learned is kept. */
  interrupt() {
    this.state = "idle";
    this.idleHigh = -Infinity;
  }

  /** The user was in view but not measurable, and the first usable frame is already below the top:
   *  they are in the middle of a rep whose start we could not see. */
  startMidRep(t: number, s: number) {
    if (this.state !== "idle" || s > this.cfg.bottom) return;
    this.state = "bottom";
    this.startSeen = false;
    this.lastTopT = t;
    this.maxS = s;
    this.minS = s;
    this.minT = t;
  }

  private enterTop(t: number, s: number) {
    this.state = "top";
    this.lastTopT = t;
    this.highT = t;
    this.maxS = s;
    this.minS = Infinity;
    this.startSeen = true;
  }

  private learn(top: number, rom: number) {
    this.tops = [...this.tops, top].slice(-MEMORY);
    this.roms = [...this.roms, rom].slice(-MEMORY);
    this.learnedReps += 1;
  }

  /** Feed one smoothed sample. t in seconds. Returns an event when something happened. */
  update(t: number, s: number): FsmEvent | null {
    if (!Number.isFinite(s)) return null;
    const c = this.cfg, top = this.topAt;
    switch (this.state) {
      case "idle": {
        // the top is either the usual angle, or wherever the user stands still close below it
        if (Math.abs(s - this.idleHigh) > c.hysteresis / 2) { this.idleHigh = s; this.idleSince = t; }
        const still = c.shallowDrop > 0 && s >= c.top - TOP_MAX_SHIFT && t - this.idleSince >= STILL_S;
        if (s < top && !still) return null;
        if (s < top) {  // remember this lower top, so the threshold sits below it from the first rep on
          this.tops = Array(MIN_REPS).fill(s);
          if (!this.roms.length) this.roms = Array(MIN_REPS).fill(0);
        }
        this.enterTop(t, s);
        return { type: "started" };
      }

      case "top":
        if (s >= top - c.hysteresis) {
          if (s >= top) this.lastTopT = t;
          this.maxS = Math.max(this.maxS, s);
          if (s >= this.maxS - c.hysteresis / 2) this.highT = t;
          return null;
        }
        this.state = "down";
        this.minS = s;
        this.minT = t;
        return null;

      case "down":
      case "bottom": {
        if (s < this.minS) { this.minS = s; this.minT = t; }
        if (t - this.lastTopT > c.maxRepS) {
          this.interrupt();
          return { type: "rejected", reason: "too_slow" };
        }
        if (this.state === "down" && s <= c.bottom) this.state = "bottom";
        if (s < top) return null;

        // back at the top
        const full = this.state === "bottom", { startSeen, highT } = this;
        const timing: RepTiming = {
          start: this.lastTopT, turn: this.minT, end: t,
          downS: this.minT - this.lastTopT, upS: t - this.minT,
          minSignal: this.minS, maxSignal: Math.max(this.maxS, s),
        };
        const drop = timing.maxSignal - timing.minSignal;
        this.enterTop(t, s);
        if (!full && drop < this.minDrop) {
          return drop >= c.partialMinDrop ? { type: "partial", minSignal: timing.minSignal } : null;
        }
        // a rep whose start was out of view has no known duration
        // (time below the threshold alone would make every shallow rep look too fast)
        if (startSeen && t - highT < c.minRepS * (full ? 1 : SHALLOW_TIME)) return { type: "rejected", reason: "too_fast" };
        this.count += 1;
        if (startSeen) this.learn(timing.maxSignal, drop);
        return { type: "rep", timing, shallow: !full, startSeen };
      }
    }
  }
}
