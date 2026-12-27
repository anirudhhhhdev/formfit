// Cold starts (A3). The free API server sleeps after ~15 idle minutes and needs 30-60 s to wake.
// This module knows whether a request has been waiting suspiciously long, so the UI can explain it.
import { useSyncExternalStore } from "react";

export const SLOW_MS = 3000;

let slow = 0;
const subs = new Set<() => void>();
const notify = () => { for (const f of subs) f(); };

/** Call when a request starts; call the returned function when the API has answered (or we gave up). */
export function trackRequest(): () => void {
  let counted = false, ended = false;
  const timer = setTimeout(() => { counted = true; slow += 1; notify(); }, SLOW_MS);
  return () => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    if (counted) { slow -= 1; notify(); }
  };
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useServerWaking = () => useSyncExternalStore(subscribe, () => slow > 0, () => false);

/** Fired once when the app loads, so the server starts waking before the user needs it. */
export function wakeServer() {
  const done = trackRequest();
  fetch("/api/health").catch(() => undefined).finally(done);
}
