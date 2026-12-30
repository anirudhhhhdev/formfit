// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Msg = { init?: unknown; delegate?: string; frame?: unknown };
const h = vi.hoisted(() => ({ reply: (_m: unknown): unknown => ({ ready: true }), pageDelegate: "CPU", pageDetect: vi.fn(() => null), terminated: 0 }));
vi.mock("../lib/pose-worker?worker", () => ({ default: class {
  onmessage: ((e: unknown) => void) | null = null;
  postMessage(m: Msg) { const data = h.reply(m); if (data) queueMicrotask(() => this.onmessage?.({ data })); }
  terminate() { h.terminated += 1; }
} }));
vi.mock("../lib/pose-runtime", () => ({
  loadFiles: async () => ({ fileset: {}, model: new Uint8Array() }), preferredDelegate: () => "GPU",
  getLandmarker: async () => ({ landmarker: {}, delegate: h.pageDelegate }), detect: h.pageDetect,
}));

const video = { videoWidth: 640, videoHeight: 480 } as HTMLVideoElement;
const load = async () => (await import("../lib/live-detector")).getLiveDetector();

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("Worker", class {});
  vi.stubGlobal("OffscreenCanvas", class {});
  vi.stubGlobal("createImageBitmap", vi.fn(async () => ({})));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  Object.assign(h, { pageDelegate: "CPU", terminated: 0 });
  h.pageDetect.mockClear();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("uses the worker, and makes the picture smaller when asked", async () => {
  h.reply = (m) => ((m as Msg).init ? { ready: true } : { landmarks: [{ x: 0.5, y: 0.5, z: 0, visibility: 1 }], ms: 1 });
  const d = await load();
  expect([d.where, d.delegate]).toEqual(["worker", "GPU"]);
  expect(await d.detect(video, 256, 10)).toHaveLength(1);
  expect(createImageBitmap).toHaveBeenLastCalledWith(video, { resizeWidth: 256, resizeHeight: 192 });
});

it("falls back to the page when only the page can use the graphics chip", async () => {
  h.reply = () => ({ failed: "no WebGL" });
  h.pageDelegate = "GPU";
  expect(await load()).toMatchObject({ where: "page", delegate: "GPU" });
});

it("without a graphics chip it still prefers the worker", async () => {
  h.reply = (m) => ((m as Msg).delegate === "CPU" ? { ready: true } : { failed: "no WebGL" });
  expect(await load()).toMatchObject({ where: "worker", delegate: "CPU" });
});

it("goes on without the worker when it breaks in the middle of a set", async () => {
  h.reply = (m) => ((m as Msg).init ? { ready: true } : { failed: "crashed" });
  const d = await load();
  await expect(d.detect(video, null, 1)).rejects.toThrow("crashed");
  await expect(d.detect(video, null, 2)).rejects.toThrow("crashed");
  expect(await d.detect(video, null, 3)).toBeNull();
  await d.detect(video, null, 4);
  expect(h.terminated).toBe(1);
  expect(h.pageDetect).toHaveBeenCalledTimes(1);
});

it("works in browsers without workers", async () => {
  vi.stubGlobal("OffscreenCanvas", undefined);
  expect((await load()).where).toBe("page");
});
