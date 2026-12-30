// MediaPipe PoseLandmarker loader + skeleton drawing. Video frames stay in the browser.
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import { EDGES, type Point } from "../pose/angles";
import { downloadAll, versioned } from "./download";
import { LANDMARKER_OPTIONS, type Delegate, type PoseFiles } from "./pose-options";

export type { Delegate } from "./pose-options";
type Loaded = { landmarker: PoseLandmarker; delegate: Delegate };

let loading: Promise<Loaded> | null = null;
let lastTs = 0;

const WASM_BASE = `${import.meta.env.BASE_URL}mediapipe/wasm`;
const MODEL_URL = `${import.meta.env.BASE_URL}models/pose_landmarker_lite.task`;

export function preferredDelegate(): Delegate {
  const q = new URLSearchParams(window.location.search).get("delegate");
  if (q?.toUpperCase() === "CPU") return "CPU";
  return "GPU";
}

const files = new Map<boolean, Promise<PoseFiles>>();

/** Downloads the runtime and the model once (with progress, see download.ts); every landmarker uses them.
 *  asModule: the variant for module workers, only needed by the development server. */
export function loadFiles(asModule = false): Promise<PoseFiles> {
  const known = files.get(asModule);
  if (known) return known;
  const loading = (async () => {
    const paths = await FilesetResolver.forVisionTasks(WASM_BASE, asModule);   // picks the variant this browser supports
    const [wasm, model] = await downloadAll([String(paths.wasmBinaryPath), MODEL_URL]);
    const wasmBinaryPath = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
    const wasmLoaderPath = new URL(versioned(String(paths.wasmLoaderPath)), window.location.href).href;   // a worker needs the full address
    return { fileset: { wasmBinaryPath, wasmLoaderPath }, model };
  })();
  files.set(asModule, loading);
  loading.catch(() => files.delete(asModule));
  return loading;
}

async function create(delegate: Delegate): Promise<PoseLandmarker> {
  const { fileset, model } = await loadFiles();
  return PoseLandmarker.createFromOptions(fileset, {
    ...LANDMARKER_OPTIONS, baseOptions: { modelAssetBuffer: model, delegate },
  });
}

/** Loads the model once. Tries the GPU delegate first and falls back to CPU. */
export function getLandmarker(): Promise<Loaded> {
  if (!loading) {
    loading = (async () => {
      const want = preferredDelegate();
      if (want === "GPU") {
        try {
          const lm = await create("GPU");
          // a GPU context can be created yet fail on first use (e.g. blocklisted drivers)
          const probe = document.createElement("canvas");
          probe.width = probe.height = 64;
          lm.detectForVideo(probe, nextTimestamp(0));
          return { landmarker: lm, delegate: "GPU" as Delegate };
        } catch (e) {
          console.warn("[pose] GPU delegate failed, using CPU", e);
        }
      }
      return { landmarker: await create("CPU"), delegate: "CPU" as Delegate };
    })();
    loading.catch(() => { loading = null; });
  }
  return loading;
}

/** A separate landmarker for one file analysis. VIDEO mode keeps tracking state and needs increasing
 *  timestamps, so sharing the live-camera instance would make upload results depend on what ran
 *  before (and would squeeze the video timeline into 1 ms steps after a live session). A fresh
 *  instance per analysis, with timestamps = video time, gives the same result every run. Uses the
 *  delegate that worked for the shared instance. Call `close()` when done. */
export async function createFileLandmarker(): Promise<{ landmarker: PoseLandmarker; delegate: Delegate }> {
  const { delegate } = await getLandmarker();
  return { landmarker: await create(delegate), delegate };
}

/** Detection for a file: timestamps are the video time in ms (must increase within one landmarker). */
export function detectAt(lm: PoseLandmarker, source: HTMLVideoElement, ms: number): Point[] | null {
  const res = lm.detectForVideo(source, Math.floor(ms));
  return (res.landmarks?.[0] as Point[] | undefined) ?? null;
}

/** VIDEO mode needs strictly increasing timestamps across every caller. */
export function nextTimestamp(ms: number): number {
  lastTs = Math.max(lastTs + 1, Math.floor(ms));
  return lastTs;
}

export function detect(lm: PoseLandmarker, source: HTMLVideoElement | HTMLCanvasElement, ms: number): Point[] | null {
  const res = lm.detectForVideo(source, nextTimestamp(ms));
  return (res.landmarks?.[0] as Point[] | undefined) ?? null;
}

/** Mirror only a selfie preview: people expect a mirror there. Rear cameras and the fake camera used
 *  by the automated tests play normal video, where mirrored text would look wrong (B6). */
export function isSelfie(track: MediaStreamTrack): boolean {
  const facing = track.getSettings?.().facingMode;
  return facing !== "environment" && !/^fake_device|\.(y4m|mjpeg)$/i.test(track.label);
}

const COLOR_OK = "rgba(236, 240, 243, 0.9)";
const COLOR_JOINT = "#ff5a1f";
const COLOR_BAD = "#ff3040";

export function drawSkeleton(ctx: CanvasRenderingContext2D, lms: Point[] | null, bad: Set<number>) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (!lms) return;
  const scale = Math.max(1.5, w / 480);
  const visible = (i: number) => (lms[i]?.visibility ?? 0) > 0.35;
  ctx.lineCap = "round";
  for (const [a, b] of EDGES) {
    if (!visible(a) || !visible(b)) continue;
    const isBad = bad.has(a) || bad.has(b);
    ctx.strokeStyle = isBad ? COLOR_BAD : COLOR_OK;
    ctx.lineWidth = (isBad ? 3.2 : 2.2) * scale;
    ctx.beginPath();
    ctx.moveTo(lms[a].x * w, lms[a].y * h);
    ctx.lineTo(lms[b].x * w, lms[b].y * h);
    ctx.stroke();
  }
  for (let i = 11; i < 33; i++) {
    if (!visible(i)) continue;
    const isBad = bad.has(i);
    ctx.fillStyle = isBad ? COLOR_BAD : COLOR_JOINT;
    ctx.beginPath();
    ctx.arc(lms[i].x * w, lms[i].y * h, (isBad ? 6 : 4) * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}
