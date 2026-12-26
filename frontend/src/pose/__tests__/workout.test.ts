import { describe, expect, it } from "vitest";
import { FpsGovernor } from "../../lib/fps";
import { parseCommand } from "../../hooks/useVoiceCommands";
import { LM } from "../angles";
import { SetWatcher, type SetSample } from "../sets";
import { cameraView, checkSetup } from "../setup";
import { squatSkeleton } from "./synthetic";

const base: SetSample = { rep: false, visible: true, primary: 172, inRep: false, setReps: 5 };

/** Feeds `s` seconds at 10 fps and returns the events with their times. */
function feed(w: SetWatcher, from: number, seconds: number, sample: (t: number) => Partial<SetSample>) {
  const out: [string, number][] = [];
  for (let i = 0; i < seconds * 10; i++) {
    const t = from + i / 10, e = w.update(t, { ...base, ...sample(t) });
    if (e) out.push([e, Math.round(t * 10) / 10]);
  }
  return out;
}

describe("SetWatcher", () => {
  it("ends the set after resting, once, and notices the next set", () => {
    const w = new SetWatcher(8);
    w.update(0, { ...base, rep: true });
    expect(feed(w, 0.1, 20, () => ({}))).toEqual([["set_done", 8]]);
    expect(w.restingSince).toBe(8);
    expect(feed(w, 21, 1, (t) => ({ setReps: 0, inRep: t > 21.5 }))).toEqual([["moving", 21.6]]);
  });
  it("does not end the set while the user is moving, slow or holding a rep", () => {
    const w = new SetWatcher(8);
    w.update(0, { ...base, rep: true });
    expect(feed(w, 0.1, 15, (t) => ({ primary: 150 + 20 * Math.sin(t * 2) }))).toEqual([]);
    expect(feed(w, 16, 15, () => ({ primary: 80, inRep: true }))).toEqual([]);
  });
  it("ends the set when the user walks out of the picture", () => {
    const w = new SetWatcher(8);
    w.update(0, { ...base, rep: true });
    expect(feed(w, 0.1, 12, () => ({ visible: false, primary: null }))[0][0]).toBe("set_done");
  });
  it("does nothing before the first rep of a set", () => {
    expect(feed(new SetWatcher(8), 0, 60, () => ({ setReps: 0 }))).toEqual([]);
  });
});

describe("checkSetup", () => {
  const skeleton = () => squatSkeleton(172, { visibility: 0.95 });
  it("accepts a whole body from the side", () => {
    const r = checkSetup("squat", skeleton(), 1);
    expect(r.view).toBe("side");
    expect(r.ok).toBe(true);
  });
  it("says which part is out of the picture", () => {
    const p = skeleton();
    for (const i of [LM.lKnee, LM.rKnee]) p[i] = { ...p[i], y: 1.05 };
    for (const i of [LM.lAnkle, LM.rAnkle]) p[i] = { ...p[i], y: 1.3 };
    expect(checkSetup("squat", p, 1).items[0].text).toBe("Your feet are out of the picture: step back or tilt the camera down");
  });
  it("asks for a turn when a squat is filmed from the front, but not for a press", () => {
    const p = skeleton();
    p[LM.lShoulder] = { ...p[LM.lShoulder], x: 0.65 };
    p[LM.rShoulder] = { ...p[LM.rShoulder], x: 0.45 };
    expect(cameraView(p)).toBe("front");
    expect(checkSetup("squat", p, 1).items.find((i) => i.id === "angle")).toMatchObject({ ok: false });
    expect(checkSetup("press", p, 1).items.find((i) => i.id === "angle")).toMatchObject({ ok: true });
  });
  it("asks someone who isn't there to step in", () => {
    expect(checkSetup("squat", null, 1)).toMatchObject({ ok: false, view: null });
  });
});

describe("FpsGovernor", () => {
  const run = (g: FpsGovernor, fps: number, seconds: number, from = 0) => {
    for (let i = 0; i <= fps * seconds; i++) g.frame(from + i / fps);
  };
  it("leaves a fast device alone", () => {
    const g = new FpsGovernor();
    run(g, 30, 10);
    expect([g.level, g.tooSlow, Math.round(g.fps!)]).toEqual([0, false, 30]);
  });
  it("shrinks the picture step by step, then reports that the device is too slow", () => {
    const g = new FpsGovernor();
    run(g, 6, 3.5);
    expect([g.level, g.tooSlow]).toEqual([1, false]);
    run(g, 6, 12, 4);
    expect([g.level, g.tooSlow]).toEqual([2, true]);
  });
});

describe("voice commands", () => {
  it.each([["okay next set please", "next"], ["pause", "pause"], ["continue", "resume"], ["End the workout", "finish"],
    ["set one done", null], ["stop swinging", null]])("%s -> %s", (text, cmd) => expect(parseCommand(text)).toBe(cmd));
});
