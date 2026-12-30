// Settings shared by the page and the worker (pose-runtime.ts, pose-worker.ts).
export type Delegate = "GPU" | "CPU";
export type PoseFiles = { fileset: { wasmLoaderPath: string; wasmBinaryPath: string }; model: Uint8Array };
export const LANDMARKER_OPTIONS = {
  runningMode: "VIDEO" as const,
  numPoses: 1,
  minPoseDetectionConfidence: 0.5,
  minPosePresenceConfidence: 0.5,
  minTrackingConfidence: 0.5,
};
