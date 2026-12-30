// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SetGuide, advance, loadRun, newRun, saveRun, sessionPlan, weekday, type Routine } from "../lib/plan";

const routine: Routine = {
  id: "a".repeat(24), name: "Legs", days: [0], created_at: "", last_run: null,
  items: [{ exercise: "squat", sets: 2, target: 3, rest_s: 30 }, { exercise: "plank", sets: 1, target: 20, rest_s: 0 }],
};

/** Feeds the guide once per second; `work` says which set and how many reps at each second. */
function play(guide: SetGuide, work: (t: number) => { set: number; amount: number }, seconds: number) {
  const said: [number, string][] = [];
  for (let t = 0; t <= seconds; t++) {
    const s = guide.update(t, work(t));
    if (s) said.push([t, s]);
  }
  return said;
}

describe("set guide", () => {
  it("announces the target, times the rest from the last rep and calls the next set", () => {
    const g = new SetGuide(routine.items[0]);
    // reps at 2, 4, 6 s; the app notices the end of the set at 14 s; second set from 40 s
    const said = play(g, (t) => t < 14 ? { set: 1, amount: Math.min(3, Math.floor(t / 2)) }
      : { set: 2, amount: t < 40 ? 0 : Math.min(3, t - 40) }, 50);
    expect(said).toEqual([[6, "Target reached"], [26, "10 seconds"], [36, "Set 2 of 2. Go"], [43, "Last set done"]]);
    expect(g.allDone).toBe(true);
    expect(g.restLeft(50)).toBeNull();
  });
  it("starting early ends the rest without a late call", () => {
    const g = new SetGuide(routine.items[0]);
    const said = play(g, (t) => (t < 10 ? { set: 1, amount: 3 } : { set: 2, amount: t >= 15 ? 1 : 0 }), 40);
    expect(said.map((x) => x[1])).toEqual(["Target reached"]);
  });
  it("ending a set below the target is allowed, and there is no rest after the last set", () => {
    const g = new SetGuide({ ...routine.items[0], sets: 1 });
    play(g, () => ({ set: 1, amount: 1 }), 3);
    expect(g.allDone).toBe(false);
    g.update(5, { set: 2, amount: 0 });
    expect(g.allDone).toBe(true);
    expect(g.restLeft(6)).toBeNull();
  });
  it("continues at the right set after a reload", () => {
    const g = new SetGuide(routine.items[0], 2);
    expect(g.update(0, { set: 2, amount: 1 })).toBeNull();
    expect(g.update(1, { set: 2, amount: 3 })).toBe("Last set done");
  });
});

describe("following a routine", () => {
  beforeEach(() => localStorage.clear());
  it("goes through the exercises once and tags each workout", () => {
    const run = newRun(routine);
    expect(sessionPlan(run)).toEqual({ routine_id: routine.id, run_id: run.runId, item: 0, sets: 2, target: 3 });
    const second = advance(run)!;
    expect(sessionPlan(second)).toMatchObject({ run_id: run.runId, item: 1, target: 20 });
    expect(advance(second)).toBeNull();
  });
  it("survives a reload, belongs to one user, and is forgotten after half a day", () => {
    saveRun("u1", newRun(routine));
    expect(loadRun("u1")!.name).toBe("Legs");
    expect(loadRun("u2")).toBeNull();
    vi.useFakeTimers({ now: Date.now() + 13 * 3600_000 });
    expect(loadRun("u1")).toBeNull();
    vi.useRealTimers();
    localStorage.setItem("formfit.plan.u1", "broken");
    expect(loadRun("u1")).toBeNull();
  });
  it("counts weekdays from Monday like the server", () => {
    expect(weekday(new Date(2026, 5, 15))).toBe(0);   // a Monday
    expect(weekday(new Date(2026, 5, 21))).toBe(6);
  });
});
