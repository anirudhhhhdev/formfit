// Following a routine: which exercise is next (kept in this browser, so a reload doesn't lose it) and,
// inside one exercise, when a set is done, how long the rest still is and what to say.
import { EXERCISES, type ExerciseId } from "../pose/rules";
import { newLocalId } from "./workout-store";

export type RoutineItem = { exercise: ExerciseId; sets: number; target: number; rest_s: number };
export type Routine = {
  id: string; name: string; days: number[]; items: RoutineItem[]; created_at: string;
  last_run: { at: string; items_done: number; runs: number } | null;
};
export type RoutineInput = Pick<Routine, "name" | "days" | "items">;

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** 0 = Monday, as stored by the server. */
export const weekday = (d = new Date()) => (d.getDay() + 6) % 7;
export const unit = (e: ExerciseId) => (EXERCISES[e].kind === "hold" ? "s" : "reps");
export const itemText = (i: RoutineItem) => `${i.sets} × ${i.target}${unit(i.exercise) === "s" ? " s" : ""}`;

/** One time through a routine. The items are copied, so editing the routine meanwhile changes nothing. */
export type PlanRun = { routineId: string; name: string; runId: string; items: RoutineItem[]; index: number; updatedAt: number };
/** Saved with each workout, see SessionPlan in backend/app/schemas.py. */
export type SessionPlan = { routine_id: string; run_id: string; item: number; sets: number; target: number };

const KEEP_MS = 12 * 3600_000;   // a run left open yesterday is over
const key = (userId: string) => `formfit.plan.${userId}`;

export function loadRun(userId: string): PlanRun | null {
  try {
    const r = JSON.parse(localStorage.getItem(key(userId)) ?? "null") as PlanRun | null;
    return r && Date.now() - r.updatedAt < KEEP_MS && r.items[r.index] ? r : null;
  } catch { return null; }
}
export function saveRun(userId: string, run: PlanRun | null) {
  try {
    if (run) localStorage.setItem(key(userId), JSON.stringify({ ...run, updatedAt: Date.now() }));
    else localStorage.removeItem(key(userId));
  } catch { /* private mode: the run lasts until the page is closed */ }
}
export const newRun = (r: Routine): PlanRun =>
  ({ routineId: r.id, name: r.name, runId: newLocalId(), items: r.items, index: 0, updatedAt: Date.now() });
/** The run moved on by one exercise, or null when that was the last one. */
export const advance = (run: PlanRun): PlanRun | null =>
  run.index + 1 < run.items.length ? { ...run, index: run.index + 1, updatedAt: Date.now() } : null;
export const sessionPlan = (run: PlanRun): SessionPlan => {
  const { sets, target } = run.items[run.index];
  return { routine_id: run.routineId, run_id: run.runId, item: run.index, sets, target };
};

export type GuideSample = {
  set: number;      // number of the set that is running or comes next, from 1
  amount: number;   // reps, or seconds held, in that set so far
};

/** Speaks once per event. The rest starts at the last rep, not when the app notices that the set is over. */
export class SetGuide {
  readonly item: RoutineItem;
  private set = 1;
  private amount = 0;
  private lastWork: number | null = null;
  private reached = false;
  private restEnds: number | null = null;
  private warned = false;

  constructor(item: RoutineItem, startSet = 1) { this.item = item; this.set = startSet; }

  /** Seconds of rest left, or null when not resting. */
  restLeft(t: number): number | null { return this.restEnds === null ? null : Math.max(0, this.restEnds - t); }
  get allDone(): boolean { return this.set > this.item.sets || (this.set === this.item.sets && this.reached); }

  update(t: number, s: GuideSample): string | null {
    if (s.set !== this.set) {
      const from = this.lastWork ?? t;
      this.set = s.set;
      this.amount = 0;
      this.reached = this.warned = false;
      this.restEnds = s.set <= this.item.sets ? from + this.item.rest_s : null;
    }
    if (s.amount > this.amount) {
      this.amount = s.amount;
      this.lastWork = t;
      this.restEnds = null;   // started again before the rest was over: that's fine
    }
    if (!this.reached && this.amount >= this.item.target) {
      this.reached = true;
      return this.set >= this.item.sets ? "Last set done" : "Target reached";
    }
    if (this.restEnds !== null) {
      const left = this.restEnds - t;
      if (left <= 0) {
        this.restEnds = null;
        return `Set ${this.set} of ${this.item.sets}. Go`;
      }
      if (!this.warned && left <= 10 && this.item.rest_s >= 20) {
        this.warned = true;
        return "10 seconds";
      }
    }
    return null;
  }
}
