// Downloads the two big files of the pose model with a progress bar (B10): the WASM runtime (12 MB
// unpacked) and the model itself (5.8 MB). Sizes and versions come from the build (vite.config.ts), because
// compressed responses don't tell the browser their unpacked size. The service worker keeps both files, so
// the wait happens only once per version.
import { useSyncExternalStore } from "react";

export type LoadProgress = { loaded: number; total: number } | null;   // null: nothing is downloading

let progress: LoadProgress = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
function publish(p: LoadProgress) {
  progress = p;
  listeners.forEach((fn) => fn());
}
export const useLoadProgress = () => useSyncExternalStore(subscribe, () => progress);

const fileName = (url: string) => url.slice(url.lastIndexOf("/") + 1);

/** The same file with its content hash, so caches can keep it forever and never serve an old one. */
export function versioned(url: string): string {
  const v = __HEAVY_FILES__[fileName(url)]?.v;
  return v ? `${url}?v=${v}` : url;
}

async function read(url: string, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(versioned(url));
  if (!res.ok || !res.body) throw new Error("The pose model could not be downloaded. Check your connection and try again.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    onBytes(size);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}

/** Downloads several files at once and publishes their common progress. */
export async function downloadAll(urls: string[]): Promise<Uint8Array<ArrayBuffer>[]> {
  const total = urls.reduce((sum, u) => sum + (__HEAVY_FILES__[fileName(u)]?.bytes ?? 0), 0);
  const got = urls.map(() => 0);
  publish({ loaded: 0, total });
  try {
    return await Promise.all(urls.map((u, i) => read(u, (n) => {
      got[i] = n;
      publish({ loaded: Math.min(total, got.reduce((a, b) => a + b, 0)), total });
    })));
  } finally {
    publish(null);
  }
}
