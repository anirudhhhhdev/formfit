import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncPending, syncWorkout } from "../lib/workout-sync";
import { reopenWorkoutStore, workouts, type ApiRep, type StoredWorkout } from "../lib/workout-store";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const rep = (n: number) => ({ set: 1, score: 90, t: n * 3 }) as unknown as ApiRep;

/** A tiny in-memory copy of the server's idempotent endpoints. */
function fakeServer() {
  const state = { sessions: new Map<string, string>(), reps: new Map<number, unknown>(), finished: 0, down: false, calls: [] as string[] };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input), body = JSON.parse(String(init?.body));
    state.calls.push(path);
    if (state.down) return json({ detail: "db down" }, 503);
    if (path === "/api/sessions") {
      if (!state.sessions.has(body.client_id)) state.sessions.set(body.client_id, `s${state.sessions.size + 1}`);
      return json({ id: state.sessions.get(body.client_id) });
    }
    if (path.endsWith("/reps")) { for (const r of body.reps) state.reps.set(r.index, r); return json({ stored: state.reps.size }); }
    if (path.endsWith("/finish")) { state.finished += 1; return json({ id: "s1" }); }
    return json({}, 404);
  });
  return state;
}

async function stored(reps: number, extra: Partial<StoredWorkout> = {}) {
  const w = { ...workouts.create("u1", "squat"), reps: Array.from({ length: reps }, (_, i) => rep(i)), ...extra };
  await workouts.save(w);
  return w;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true }); });
afterEach(async () => {
  vi.restoreAllMocks(); vi.useRealTimers();
  await workouts.removeAllFor("u1"); await workouts.removeAllFor("u2");
});

describe("workout store", () => {
  it("keeps the reps across a page reload and offers them to the same user only", async () => {
    const w = await stored(3);
    reopenWorkoutStore();   // what a reload does to the module
    expect((await workouts.unfinished("u1"))?.localId).toBe(w.localId);
    expect((await workouts.unfinished("u1"))?.reps).toHaveLength(3);
    expect(await workouts.unfinished("u2")).toBeNull();
  });

  it("does not offer empty or finished workouts", async () => {
    await stored(0);
    await stored(4, { finishedAt: 1 });
    expect(await workouts.unfinished("u1")).toBeNull();
    expect(await workouts.pendingUploads("u1")).toHaveLength(1);
  });

  it("patches from the page and the sync do not undo each other", async () => {
    const w = await stored(1);
    await Promise.all([
      workouts.patch(w.localId, { serverId: "s9" }),
      workouts.patch(w.localId, { reps: [rep(0), rep(1)] }),
      workouts.patch(w.localId, { acked: 1 }),
    ]);
    expect(await workouts.get(w.localId)).toMatchObject({ serverId: "s9", acked: 1, reps: [rep(0), rep(1)] });
  });
});

describe("workout sync", () => {
  it("sends each rep once, in batches of at most 50", async () => {
    const server = fakeServer(), w = await stored(70);
    expect(await syncWorkout(w.localId)).toMatchObject({ state: "synced", serverId: "s1", finished: false });
    expect([...server.reps.keys()]).toEqual(Array.from({ length: 70 }, (_, i) => i));
    await workouts.patch(w.localId, (c) => ({ reps: [...c.reps, rep(70)] }));
    await syncWorkout(w.localId);
    expect(server.reps.size).toBe(71);
    expect(server.calls.filter((c) => c.endsWith("/reps"))).toHaveLength(3);
  });

  it("keeps the workout while the server is down and uploads it later by itself", async () => {
    const server = fakeServer(), w = await stored(2, { finishedAt: 1, durationS: 9 });
    server.down = true;
    expect(await syncWorkout(w.localId)).toMatchObject({ state: "waiting", finished: false });
    expect(await workouts.get(w.localId)).toBeDefined();
    server.down = false;
    await vi.advanceTimersByTimeAsync(2100);
    await vi.waitFor(async () => expect(await workouts.get(w.localId)).toBeUndefined());
    expect(server.reps.size).toBe(2);
    expect(server.finished).toBe(1);
    expect(server.sessions.size).toBe(1);
  });

  it("uploads finished workouts left over from an earlier visit", async () => {
    const server = fakeServer();
    await stored(2, { finishedAt: 1 });
    await syncPending("u1");
    await vi.waitFor(() => expect(server.finished).toBe(1));
  });

  it("stops on 401 but keeps the workout on the device", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => json({ detail: "expired" }, 401));
    const w = await stored(2);
    expect((await syncWorkout(w.localId)).state).toBe("stopped");
    expect((await workouts.get(w.localId))?.reps).toHaveLength(2);
  });
});
