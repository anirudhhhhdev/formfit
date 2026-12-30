// Pose detection in a separate thread, so buttons, video and drawing never wait for it.
// Gets one small picture at a time from the page and returns the 33 landmarks. Nothing leaves the browser.
import { PoseLandmarker } from "@mediapipe/tasks-vision";
import { LANDMARKER_OPTIONS, type Delegate, type PoseFiles } from "./pose-options";

export type ToWorker = { init: PoseFiles; delegate: Delegate } | { frame: ImageBitmap; ts: number };
export type FromWorker = { ready: true } | { failed: string } | { landmarks: { x: number; y: number; z: number; visibility: number }[] | null; ms: number };

const scope = self as unknown as { onmessage: (e: MessageEvent<ToWorker>) => void; postMessage: (m: FromWorker) => void };
let landmarker: PoseLandmarker | null = null;

scope.onmessage = async ({ data }) => {
  try {
    if ("init" in data) {
      landmarker?.close();
      landmarker = await PoseLandmarker.createFromOptions(data.init.fileset, {
        ...LANDMARKER_OPTIONS, baseOptions: { modelAssetBuffer: data.init.model, delegate: data.delegate },
      });
      // a GPU context can be created yet fail on first use: try it before saying "ready"
      landmarker.detectForVideo(new ImageData(64, 64), 0);
      scope.postMessage({ ready: true });
      return;
    }
    const t0 = performance.now();
    const lms = landmarker!.detectForVideo(data.frame, data.ts).landmarks?.[0];
    data.frame.close();
    scope.postMessage({
      landmarks: lms?.map(({ x, y, z, visibility }) => ({ x, y, z, visibility: visibility ?? 0 })) ?? null, ms: performance.now() - t0,
    });
  } catch (e) {
    scope.postMessage({ failed: (e as Error).message || String(e) });
  }
};
