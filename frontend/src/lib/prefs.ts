// Small per-user settings kept in this browser. Nothing here is needed on the server.
import type { UserRange } from "../pose/fsm";
import type { ExerciseId } from "../pose/rules";

const read = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch { return fallback; }
};
const write = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode or full: keep the default */ }
};

/** The movement range learned for one user and exercise (pose/fsm.ts), so calibration carries over. */
export const loadRange = (userId: string, ex: ExerciseId) => read<UserRange | null>(`formfit.range.${userId}.${ex}`, null);
export const saveRange = (userId: string, ex: ExerciseId, r: UserRange | null) => { if (r) write(`formfit.range.${userId}.${ex}`, r); };

export type TrainPrefs = {
  countShallow: boolean;   // count dips that aren't deep enough, with a "go deeper" fault
  autoSets: boolean;       // detect the end of a set by itself
};
const DEFAULTS: TrainPrefs = { countShallow: true, autoSets: true };
export const loadPrefs = (): TrainPrefs => ({ ...DEFAULTS, ...read<Partial<TrainPrefs>>("formfit.train", {}) });
export const savePrefs = (p: TrainPrefs) => write("formfit.train", p);
