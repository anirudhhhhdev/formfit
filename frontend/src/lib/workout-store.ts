// Durable, on-device copy of a workout (B1). Every counted rep is written here immediately, so
// closing the tab, a reload, a crash or a dead network cannot lose a set. The server copy is filled
// in by lib/workout-sync.ts.
//
// IndexedDB is used because it survives reloads and holds structured data. When it is unavailable
// (some private-browsing modes) an in-memory map is used instead: the workout still works, it just
// doesn't survive a reload.

import type { PoseSession, RepResult } from "../pose/engine";
import type { ExerciseId } from "../pose/rules";
import type { SessionPlan } from "./plan";

export type ApiRep = ReturnType<PoseSession["toApiReps"]>[number];

export type StoredWorkout = {
  localId: string;          // random id, also sent to the server as client_id
  userId: string;           // whose workout it is (several people can use one browser)
  exercise: ExerciseId;
  source: "live" | "upload";
  startedAt: number;        // epoch ms
  updatedAt: number;
  serverId: string | null;  // set once POST /api/sessions succeeded
  set: number;              // current set number
  reps: ApiRep[];           // payload for the server, index = position
  results: RepResult[];     // full results, to restore the HUD on resume
  acked: number;            // reps[0..acked) are confirmed stored on the server
  finishedAt: number | null;
  durationS: number | null;
  plan?: SessionPlan;       // set when the workout is part of a routine
};

const DB = "formfit";
const STORE = "workouts";
const HOUR = 3600_000;

export function newLocalId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

interface Backend {
  put(w: StoredWorkout): Promise<void>;
  get(id: string): Promise<StoredWorkout | undefined>;
  all(): Promise<StoredWorkout[]>;
  delete(id: string): Promise<void>;
}

class MemoryBackend implements Backend {
  private m = new Map<string, StoredWorkout>();
  async put(w: StoredWorkout) { this.m.set(w.localId, structuredClone(w)); }
  async get(id: string) { const w = this.m.get(id); return w && structuredClone(w); }
  async all() { return [...this.m.values()].map((w) => structuredClone(w)); }
  async delete(id: string) { this.m.delete(id); }
}

class IdbBackend implements Backend {
  private db: Promise<IDBDatabase>;
  constructor(factory: IDBFactory) {
    this.db = new Promise((resolve, reject) => {
      const req = factory.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "localId" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    this.db.catch(() => { /* reported by the operations that use it */ });
  }
  private async tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.db;
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      // resolve when the transaction is committed, not merely when the request succeeded
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error ?? req.error);
    });
  }
  async put(w: StoredWorkout) { await this.tx("readwrite", (s) => s.put(w)); }
  async get(id: string) { return this.tx<StoredWorkout | undefined>("readonly", (s) => s.get(id)); }
  async all() { return this.tx<StoredWorkout[]>("readonly", (s) => s.getAll()); }
  async delete(id: string) { await this.tx("readwrite", (s) => s.delete(id)); }
}

let backend: Backend | null = null;
function store(): Backend {
  backend ??= globalThis.indexedDB ? new IdbBackend(globalThis.indexedDB) : new MemoryBackend();
  return backend;
}

/** Tests: forget the open connection, like a page reload does. */
export function reopenWorkoutStore() { backend = null; }

/** Runs `fn`; if IndexedDB turns out to be blocked, switches to memory and runs it there. */
async function withStore<T>(fn: (b: Backend) => Promise<T>): Promise<T> {
  try {
    return await fn(store());
  } catch {
    if (!(backend instanceof MemoryBackend)) backend = new MemoryBackend();
    return fn(backend);
  }
}

export const workouts = {
  create(userId: string, exercise: ExerciseId, source: "live" | "upload" = "live", plan?: SessionPlan): StoredWorkout {
    const now = Date.now();
    return {
      localId: newLocalId(), userId, exercise, source, startedAt: now, updatedAt: now, serverId: null, set: 1,
      reps: [], results: [], acked: 0, finishedAt: null, durationS: null, plan,
    };
  },
  save(w: StoredWorkout): Promise<void> {
    w.updatedAt = Date.now();
    return withStore((b) => b.put(w));
  },
  get: (id: string) => withStore((b) => b.get(id)),
  remove: (id: string) => withStore((b) => b.delete(id)),
  /** Changes only the given fields of the stored copy. The page (new reps) and the sync (server id,
   *  acknowledged count) both write to a workout; patching keeps one from undoing the other. */
  async patch(id: string, change: Partial<StoredWorkout> | ((w: StoredWorkout) => Partial<StoredWorkout>)) {
    return serial(id, async () => {
      const w = await workouts.get(id);
      if (!w) return undefined;
      const next = { ...w, ...(typeof change === "function" ? change(w) : change) };
      await workouts.save(next);
      return next;
    });
  },
  /** The newest workout this user never finished, if it has reps and is recent enough to resume. */
  async unfinished(userId: string, maxAgeMs = 24 * HOUR): Promise<StoredWorkout | null> {
    const all = await withStore((b) => b.all());
    return all
      .filter((w) => w.userId === userId && w.finishedAt === null && w.reps.length > 0 && Date.now() - w.updatedAt < maxAgeMs)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
  },
  /** Finished on this device but not yet confirmed by the server. */
  async pendingUploads(userId: string): Promise<StoredWorkout[]> {
    return (await withStore((b) => b.all())).filter((w) => w.userId === userId && w.finishedAt !== null);
  },
  /** Removes everything this user has on the device (used when the account is deleted). */
  async removeAllFor(userId: string) {
    for (const w of await withStore((b) => b.all())) if (w.userId === userId) await this.remove(w.localId);
  },
  /** Drops empty workouts older than an hour. Workouts with reps are never dropped automatically. */
  async prune() {
    for (const w of await withStore((b) => b.all())) {
      if (w.reps.length === 0 && Date.now() - w.updatedAt > HOUR) await this.remove(w.localId);
    }
  },
};

const chains = new Map<string, Promise<unknown>>();
/** Runs tasks for one workout strictly one after another (read-modify-write must not interleave). */
function serial<T>(id: string, task: () => Promise<T>): Promise<T> {
  const next = (chains.get(id) ?? Promise.resolve()).then(task, task);
  chains.set(id, next.catch(() => undefined));
  return next;
}
