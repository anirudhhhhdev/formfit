// Uploads workouts from the on-device store (lib/workout-store.ts) to the API, with retries (B1).
//
// Every step is idempotent on the server, so it can safely be repeated after a timeout:
//   1. POST /api/sessions with client_id = localId (a retry returns the same session)
//   2. POST /api/sessions/{id}/reps in batches of up to 50, each rep stored under its index
//   3. POST /api/sessions/{id}/finish once the user ends the workout (a retry returns the result)
// Failures are retried with growing delays (2 s ... 60 s) and at once when the browser comes back
// online. Answers that a retry cannot fix (401 signed out, 4xx) stop the retries; the workout stays
// on the device and is tried again on the next app start.

import { ApiError, api } from "./api";
import type { Session } from "./types";
import { workouts, type StoredWorkout } from "./workout-store";

const BATCH = 50;
const MAX_DELAY_MS = 60_000;

export type SyncState = "synced" | "waiting" | "stopped";
export type SyncResult = { state: SyncState; serverId: string | null; finished: boolean; error?: string };
type Listener = (localId: string, r: SyncResult) => void;

const running = new Map<string, Promise<SyncResult>>();
const again = new Set<string>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const failures = new Map<string, number>();
const listeners = new Set<Listener>();

export function onSync(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** One pass: bring the server up to date with what is stored now. */
async function push(localId: string): Promise<SyncResult> {
  const stored = await workouts.get(localId);
  if (!stored) return { state: "synced", serverId: null, finished: false };
  let w: StoredWorkout = stored;
  let serverId = w.serverId;
  if (!serverId) {
    serverId = (await api<Session>("/api/sessions", {
      method: "POST", json: { exercise: w.exercise, source: w.source, client_id: localId, plan: w.plan },
    })).id;
    w = (await workouts.patch(localId, { serverId })) ?? w;
  }
  while (w.acked < w.reps.length) {
    const from: number = w.acked;
    const reps = w.reps.slice(from, from + BATCH).map((r, k) => ({ ...r, index: from + k }));
    await api(`/api/sessions/${serverId}/reps`, { method: "POST", json: { reps } });
    const to = from + reps.length;
    // if the page reset `acked` meanwhile (restored reps changed the order), keep its value
    w = (await workouts.patch(localId, (cur) => (cur.acked === from ? { acked: to } : {}))) ?? { ...w, acked: to };
  }
  if (w.finishedAt === null) return { state: "synced", serverId, finished: false };
  await api(`/api/sessions/${serverId}/finish`, { method: "POST", json: { duration_s: w.durationS ?? 0 } });
  await workouts.remove(localId);
  return { state: "synced", serverId, finished: true };
}

const retryable = (e: unknown) =>
  !(e instanceof ApiError) || e.status >= 500 || e.status === 429 || e.status === 408;

/** Sync now. Calls that arrive during a pass share it, and one more pass runs afterwards so the
 *  newest rep is never left behind. */
export function syncWorkout(localId: string): Promise<SyncResult> {
  clearTimeout(timers.get(localId));
  timers.delete(localId);
  const current = running.get(localId);
  if (current) { again.add(localId); return current; }
  const run = (async (): Promise<SyncResult> => {
    let result: SyncResult;
    try {
      do {
        again.delete(localId);
        result = await push(localId);
      } while (again.has(localId) && !result.finished);
      failures.delete(localId);
    } catch (e) {
      const w = await workouts.get(localId);
      result = { state: retryable(e) ? "waiting" : "stopped", serverId: w?.serverId ?? null, finished: false,
        error: (e as Error).message };
      if (result.state === "waiting") {
        const n = (failures.get(localId) ?? 0) + 1;
        failures.set(localId, n);
        const wait = Math.min(MAX_DELAY_MS, Math.max(2000 * 2 ** (n - 1), (e instanceof ApiError ? e.retryAfterS ?? 0 : 0) * 1000));
        timers.set(localId, setTimeout(() => { void syncWorkout(localId); }, wait));
      }
    }
    return result;
  })().finally(() => { running.delete(localId); again.delete(localId); });
  running.set(localId, run);
  void run.then((r) => { for (const fn of listeners) fn(localId, r); });
  return run;
}

/** Forget a workout: stop its retries and delete it from the device. */
export async function discardWorkout(localId: string) {
  clearTimeout(timers.get(localId));
  timers.delete(localId);
  failures.delete(localId);
  await workouts.remove(localId);
}

/** Upload everything this user finished earlier but that never reached the server. */
export async function syncPending(userId: string): Promise<void> {
  await workouts.prune();
  for (const w of await workouts.pendingUploads(userId)) void syncWorkout(w.localId);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => { for (const id of [...timers.keys()]) void syncWorkout(id); });
}
