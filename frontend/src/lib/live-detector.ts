// Pose detection for the live camera. Preferred: a web worker (pose-worker.ts). The page's own thread is
// the fallback for browsers where the worker can't use the graphics chip but the page can, or where
// workers can't handle pictures at all.
import type { Point } from "../pose/angles";
import { shrink } from "./fps";
import { detect, getLandmarker, loadFiles, preferredDelegate, type Delegate } from "./pose-runtime";
import type { FromWorker, ToWorker } from "./pose-worker";
import PoseWorker from "./pose-worker?worker";

export type LiveDetector = {
  delegate: Delegate;
  where: "worker" | "page";
  /** One picture at a time. `width`: make the picture this wide first (null = as it is). */
  detect(video: HTMLVideoElement, width: number | null, ms: number): Promise<Point[] | null>;
};

const INIT_TIMEOUT_MS = 30_000;
const MAX_FAILURES = 3;

/** Sends one message and waits for the one answer that belongs to it. */
function call(w: Worker, msg: ToWorker, transfer: Transferable[] = [], timeoutMs = 10_000): Promise<FromWorker> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The pose worker does not answer")), timeoutMs);
    w.onmessage = (e: MessageEvent<FromWorker>) => {
      clearTimeout(timer);
      if ("failed" in e.data) reject(new Error(e.data.failed)); else resolve(e.data);
    };
    w.onerror = (e) => { clearTimeout(timer); reject(new Error(e.message || "The pose worker could not start")); };
    w.postMessage(msg, transfer);
  });
}

async function inWorker(delegate: Delegate): Promise<LiveDetector> {
  const files = await loadFiles(import.meta.env.DEV);   // the development server only knows module workers
  const w = new PoseWorker();
  try {
    await call(w, { init: files, delegate }, [], INIT_TIMEOUT_MS);
  } catch (e) {
    w.terminate();
    throw e;
  }
  let last = 0, failures = 0, page: LiveDetector | null = null;
  return {
    delegate, where: "worker",
    async detect(video, width, ms) {
      if (page) return page.detect(video, width, ms);
      const small = width !== null && video.videoWidth > width;
      const frame = await createImageBitmap(video, small ? { resizeWidth: width, resizeHeight: Math.round((width * video.videoHeight) / video.videoWidth) } : {});
      last = Math.max(last + 1, Math.floor(ms));   // the model needs growing timestamps
      try {
        const r = await call(w, { frame, ts: last }, [frame]);
        failures = 0;
        return "landmarks" in r ? r.landmarks : null;
      } catch (e) {
        if (++failures < MAX_FAILURES) throw e;
        console.warn("[pose] worker stopped working, going on without it", e);
        w.terminate();
        page = await onPage();
        return null;
      }
    },
  };
}

async function onPage(): Promise<LiveDetector> {
  const { landmarker, delegate } = await getLandmarker();
  return { delegate, where: "page", detect: async (video, width, ms) => detect(landmarker, shrink(video, width), ms) };
}

async function choose(): Promise<LiveDetector> {
  const possible = typeof Worker !== "undefined" && typeof createImageBitmap === "function" && typeof OffscreenCanvas !== "undefined"
    && new URLSearchParams(window.location.search).get("worker") !== "off";
  if (!possible) return onPage();
  try {
    return await inWorker(preferredDelegate());
  } catch (e) {
    console.warn("[pose] worker failed, using the page", e);
  }
  const page = await onPage();
  if (page.delegate === "GPU") return page;
  return inWorker("CPU").catch(() => page);   // no graphics chip either way: then at least don't block the page
}

let loading: Promise<LiveDetector> | null = null;
/** Loads the model once; later calls get the same detector. */
export function getLiveDetector(): Promise<LiveDetector> {
  loading ??= choose();
  loading.catch(() => { loading = null; });
  return loading;
}
