import { useEffect, useState } from "react";
import { onSync } from "./workout-sync";

/** Goes up by one whenever a workout has been saved on the server. Pages that show saved workouts put it in
 *  their effect's dependencies: on a slow server the user can open them before the last workout has arrived. */
export function useSavedWorkouts(): number {
  const [saved, setSaved] = useState(0);
  useEffect(() => onSync((_, r) => { if (r.finished) setSaved((n) => n + 1); }), []);
  return saved;
}
