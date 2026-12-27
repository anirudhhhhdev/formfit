// Automatic set detection (B2): people shouldn't have to walk back to the screen between sets.
//
// A set is over when the last rep is a while ago AND the user is resting: standing or sitting still,
// or out of the picture. Being slow in the middle of a rep, or holding the bottom, is not resting.
// While resting the app stays quiet; the first movement of the next rep ends the rest.

export type SetSample = {
  rep: boolean;             // a rep was counted on this frame
  visible: boolean;         // the needed joints can be measured
  primary: number | null;   // the exercise's main joint angle
  inRep: boolean;           // the counter is between "left the top" and "back at the top"
  setReps: number;
};

export const REST_AFTER_S = 8;      // no rep for this long ...
const STILL_WINDOW_S = 3;           // ... and hardly any movement in the last seconds
const STILL_DEG = 14;

export class SetWatcher {
  restingSince: number | null = null;
  private lastRep: number | null = null;
  private recent: { t: number; a: number }[] = [];
  readonly restAfterS: number;
  constructor(restAfterS = REST_AFTER_S) { this.restAfterS = restAfterS; }

  /** Returns "set_done" once when a set ends and "moving" once when the rest is over. */
  update(t: number, s: SetSample): "set_done" | "moving" | null {
    if (s.visible && s.primary !== null) this.recent.push({ t, a: s.primary });
    while (this.recent.length && t - this.recent[0].t > STILL_WINDOW_S) this.recent.shift();
    if (s.rep) this.lastRep = t;

    if (this.restingSince !== null) {
      if (!s.rep && !(s.visible && s.inRep)) return null;
      this.restingSince = null;
      return "moving";
    }
    if (s.setReps === 0 || s.inRep) return null;
    this.lastRep ??= t;   // resumed workout: the last rep was before this page was opened
    if (t - this.lastRep < this.restAfterS || !this.still()) return null;
    this.restingSince = t;
    this.lastRep = null;
    return "set_done";
  }

  private still(): boolean {
    const a = this.recent.map((r) => r.a);
    return a.length === 0 || Math.max(...a) - Math.min(...a) < STILL_DEG;
  }

  reset() {
    this.restingSince = null;
    this.lastRep = null;
    this.recent = [];
  }
}
