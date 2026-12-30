// Timer for exercises that are held instead of repeated (the plank).
//
// The clock runs while the body is in position. Short losses of tracking or a quick shake don't end
// the hold: it ends when the position is lost for longer than GRACE_S, and then the lost time at the
// end is not counted. For every moment we also know whether the hips were in line, sagging or raised.

export const START_S = 1;      // in position this long before the hold counts (from its first moment)
export const GRACE_S = 1.5;    // out of position this long ends the hold
export const MIN_HOLD_S = 3;   // shorter holds are ignored
export const FAULT_SHARE = 0.2; // hips out of line for more than this share of the hold = a fault

export type HoldState = "good" | "sag" | "pike";
export type Hold = {
  start: number; end: number; holdS: number;
  goodS: number; sagS: number; pikeS: number;
  frames: number; confSum: number;
  minLine: number; maxLine: number;
};

export class HoldTracker {
  private cur: Hold | null = null;
  private lastIn = 0;          // last moment in position

  /** True once a hold is long enough to be shown. */
  get holding(): boolean { return this.cur !== null && this.lastIn - this.cur.start >= START_S; }
  /** Seconds of the running hold. */
  get seconds(): number { return this.holding ? this.lastIn - this.cur!.start : 0; }
  get goodSeconds(): number { return this.holding ? this.cur!.goodS : 0; }

  /** state = null when the person is not in position (or can't be seen). Returns a finished hold. */
  update(t: number, state: HoldState | null, line = 180, conf = 1): Hold | null {
    if (state !== null) {
      if (this.cur === null) {
        this.cur = { start: t, end: t, holdS: 0, goodS: 0, sagS: 0, pikeS: 0, frames: 0, confSum: 0, minLine: line, maxLine: line };
        this.lastIn = t;
      }
      const c = this.cur, dt = t - this.lastIn;
      if (state === "good") c.goodS += dt; else if (state === "sag") c.sagS += dt; else c.pikeS += dt;
      c.frames += 1;
      c.confSum += conf;
      c.minLine = Math.min(c.minLine, line);
      c.maxLine = Math.max(c.maxLine, line);
      this.lastIn = t;
      return null;
    }
    return this.cur !== null && t - this.lastIn > GRACE_S ? this.finish() : null;
  }

  /** End the running hold now (next set, pause, end of the workout). */
  finish(): Hold | null {
    const c = this.cur;
    this.cur = null;
    if (!c) return null;
    c.end = this.lastIn;
    c.holdS = c.end - c.start;
    return c.holdS >= MIN_HOLD_S ? c : null;
  }
}
