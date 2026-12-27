// Slow devices (B5). Reps analysed at fewer than 8 frames per second are counted but not scored, so
// when pose detection can't keep up, the picture it gets is made smaller, step by step.

export const TARGET_FPS = 12;          // aim: comfortably above the 8 fps needed for scoring
const WINDOW_S = 3;
/** Width of the picture handed to the pose model (null = the camera's own size). */
export const LEVELS: (number | null)[] = [null, 480, 256];

export class FpsGovernor {
  level = 0;
  fps: number | null = null;
  private start: number | null = null;
  private frames = 0;
  private readonly fixed: boolean;
  constructor(fixed = false) { this.fixed = fixed; }

  get width(): number | null { return LEVELS[this.level]; }
  /** Nothing left to reduce and still too slow: time to tell the user. */
  get tooSlow(): boolean { return this.fps !== null && this.fps < TARGET_FPS && (this.fixed || this.level === LEVELS.length - 1); }

  /** Call once per analysed frame; t in seconds. Returns true when the level changed. */
  frame(t: number): boolean {
    if (this.start === null) { this.start = t; this.frames = 0; return false; }
    this.frames += 1;
    const span = t - this.start;
    if (span < WINDOW_S) return false;
    this.fps = this.frames / span;
    this.start = t;
    this.frames = 0;
    if (this.fixed || this.fps >= TARGET_FPS || this.level === LEVELS.length - 1) return false;
    this.level += 1;
    return true;
  }
}

let canvas: HTMLCanvasElement | null = null;
/** The video itself, or a smaller copy of the current frame. */
export function shrink(video: HTMLVideoElement, width: number | null): HTMLVideoElement | HTMLCanvasElement {
  if (width === null || video.videoWidth <= width) return video;
  canvas ??= document.createElement("canvas");
  const h = Math.round((width * video.videoHeight) / video.videoWidth);
  if (canvas.width !== width || canvas.height !== h) { canvas.width = width; canvas.height = h; }
  canvas.getContext("2d")!.drawImage(video, 0, 0, width, h);
  return canvas;
}
