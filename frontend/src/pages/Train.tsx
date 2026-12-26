import { Camera, Flag, Plus, Square, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ExercisePicker from "../components/ExercisePicker";
import { EMPTY_HUD, Stage, type HudState } from "../components/Stage";
import { useSpeech } from "../hooks/useSpeech";
import { useAuth } from "../lib/auth";
import { clock } from "../lib/format";
import { DARK_LUMA, meanLuminance } from "../lib/lighting";
import { detect, drawSkeleton, getLandmarker, type Delegate } from "../lib/pose-runtime";
import { loadPrefs, loadRange, savePrefs, saveRange } from "../lib/prefs";
import { discardWorkout, onSync, syncWorkout } from "../lib/workout-sync";
import { workouts, type StoredWorkout } from "../lib/workout-store";
import { PoseSession } from "../pose/engine";
import { DEFAULT_GATE_TAU, ExerciseRecognizer, loadExerciseModel } from "../pose/exercise";
import { EXERCISES, type ExerciseId } from "../pose/rules";

type Phase = "off" | "starting" | "ready" | "active" | "saving" | "queued";

declare global {
  interface Window {
    __formfitTrace?: boolean;
    __formfit?: {
      frames: number; poseFrames: number; reps: number; delegate?: string;
      repDetail?: { t: number; score: number | null; confidence: number; min: number; max: number }[];
      trace?: { t: number; lm: number[][] | null }[];
    };
  }
}

export default function Train() {
  const nav = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number>(0);
  const engineRef = useRef<PoseSession | null>(null);
  const { user } = useAuth();
  const userId = user!.id;
  const workoutRef = useRef<StoredWorkout | null>(null);   // the workout being recorded on this device
  const hudTick = useRef(0);
  const lastVideoTime = useRef(-1);
  const cueAt = useRef(0);
  const lumaAt = useRef(0);
  const dark = useRef(false);

  const [exercise, setExercise] = useState<ExerciseId>("squat");
  const [phase, setPhase] = useState<Phase>("off");
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(loadPrefs);
  const [unfinished, setUnfinished] = useState<StoredWorkout | null>(null);
  const [savedLater, setSavedLater] = useState<{ localId: string; serverId: string | null } | null>(null);
  const [delegate, setDelegate] = useState<Delegate | null>(null);
  const speech = useSpeech();
  const sayRef = useRef(speech.say);
  useEffect(() => { sayRef.current = speech.say; }, [speech.say]);

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  useEffect(() => {
    let live = true;
    workouts.unfinished(userId).then((w) => { if (live && w && !workoutRef.current) setUnfinished(w); });
    return () => { live = false; };
  }, [userId]);

  // a workout that ended while the server was unreachable: tell the user once it has been uploaded
  useEffect(() => onSync((localId, r) => {
    if (r.finished) setSavedLater((s) => (s?.localId === localId ? { localId, serverId: r.serverId } : s));
  }), []);

  /** Write the current reps to this device at once, then upload them in the background. */
  const persist = useCallback((resendAll = false) => {
    const w = workoutRef.current, eng = engineRef.current;
    if (!w || !eng) return;
    void workouts.patch(w.localId, {
      set: eng.set, reps: eng.toApiReps(), results: eng.reps, durationS: eng.elapsed(performance.now() / 1000),
      ...(resendAll ? { acked: 0 } : {}),
    }).then(() => syncWorkout(w.localId));
  }, []);

  const loop = useCallback(async () => {
    const { landmarker } = await getLandmarker();
    const tick = () => {
      const video = videoRef.current, canvas = canvasRef.current;
      if (!video || !canvas || !streamRef.current) return;
      if (video.readyState >= 2 && video.currentTime !== lastVideoTime.current) {
        lastVideoTime.current = video.currentTime;
        if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
        const now = performance.now();
        let lms = null;
        try { lms = detect(landmarker, video, now); } catch (e) { console.error(e); }
        const stats = (window.__formfit ??= { frames: 0, poseFrames: 0, reps: 0 });
        stats.frames += 1;
        if (lms) stats.poseFrames += 1;

        if (now - lumaAt.current > 1000) {  // brightness check once a second
          lumaAt.current = now;
          const l = meanLuminance(video);
          if (l !== null) dark.current = l < DARK_LUMA;
        }
        const eng = engineRef.current;
        const out = eng ? eng.process(lms, now / 1000, video.videoWidth / Math.max(1, video.videoHeight)) : null;
        drawSkeleton(canvas.getContext("2d")!, lms, new Set(out?.badJoints ?? []));
        if (out?.cue) { sayRef.current(out.cue); cueAt.current = now; }
        if (eng) stats.reps = eng.reps.length;
        if (out?.rep) persist();

        // re-render the HUD at most ~8x per second, or immediately on a new rep / cue
        if (out?.rep || out?.cue || now - hudTick.current > 120) {
          hudTick.current = now;
          setHud((h) => ({
            ...h,
            setReps: eng?.setReps ?? 0,
            set: eng?.set ?? h.set,
            totalReps: eng?.reps.length ?? 0,
            last: out?.rep ?? h.last,
            elapsed: eng ? eng.elapsed(now / 1000) : 0,
            cue: out?.cue ?? (now - cueAt.current < 2500 ? h.cue : null),
            tracking: lms && (out ? out.visible : true) ? "tracking" : "lost",
            message: out?.message ?? (lms ? null : "Looking for you"),
            confidence: out ? out.confidence : lms ? h.confidence : 0,
            lowConfidence: out ? out.lowConfidence : false,
            seen: out?.recognized ?? h.seen,
            dark: dark.current,
            vetoed: eng?.vetoedReps ?? 0,
          }));
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [persist]);

  async function startCamera(): Promise<boolean> {
    setError(null);
    setPhase("starting");
    setHud({ ...EMPTY_HUD, tracking: "loading" });
    try {
      const [stream, loaded] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" }, audio: false }),
        getLandmarker(),
      ]);
      streamRef.current = stream;
      setDelegate(loaded.delegate);
      (window.__formfit ??= { frames: 0, poseFrames: 0, reps: 0 }).delegate = loaded.delegate;
      const v = videoRef.current!;
      v.srcObject = stream;
      await v.play();
      setPhase("ready");
      setHud((h) => ({ ...h, tracking: "lost" }));
      loop();
      return true;
    } catch (e) {
      stopCamera();
      setPhase("off");
      setHud(EMPTY_HUD);
      const name = (e as Error).name;
      setError(
        name === "NotAllowedError" ? "Camera permission was blocked. Allow it in the address bar, or use Upload instead."
          : name === "NotFoundError" ? "No camera found. You can analyse a recorded video in Upload."
          : `Could not start: ${(e as Error).message}`,
      );
      return false;
    }
  }

  /** Starts right away on this device. The server copy is created in the background, so a sleeping
   *  server never delays a workout. Pass a saved workout to continue it. */
  async function startSession(resume: StoredWorkout | null = null) {
    setError(null);
    setSavedLater(null);
    const ex = resume?.exercise ?? exercise;
    const tcn = await loadExerciseModel();
    const eng = new PoseSession(ex, {
      guard: true, recognizer: tcn ? new ExerciseRecognizer(tcn) : null, gateTau: DEFAULT_GATE_TAU,
      countShallow: prefs.countShallow, range: loadRange(userId, ex),
    });
    const w = resume ?? workouts.create(userId, ex);
    if (resume) eng.restore(resume.results, resume.set, resume.durationS ?? 0);
    else await workouts.save(w);
    workoutRef.current = w;
    engineRef.current = eng;
    setUnfinished(null);
    void syncWorkout(w.localId);
    cueAt.current = performance.now();
    setHud((h) => ({
      ...h, setReps: eng.setReps, set: eng.set, totalReps: eng.reps.length, last: eng.reps.at(-1) ?? null,
      cue: resume ? "Welcome back, carry on" : "Get in position",
    }));
    setPhase("active");
  }

  async function resumeWorkout(w: StoredWorkout) {
    setExercise(w.exercise);
    if (await startCamera()) await startSession(w);
  }

  function nextSet() {
    const eng = engineRef.current;
    if (!eng) return;
    eng.nextSet();
    persist();
    cueAt.current = performance.now();
    setHud((h) => ({ ...h, set: eng.set, setReps: 0, cue: `Set ${eng.set}` }));
  }

  /** Ends the workout on this device first, then uploads it. Works offline. */
  async function finishWorkout(localId: string) {
    setPhase("saving");
    await workouts.patch(localId, { finishedAt: Date.now() });
    const r = await syncWorkout(localId);
    // a pass that was already running may have started before the workout was marked finished
    const last = r.finished || r.state !== "synced" ? r : await syncWorkout(localId);
    stopCamera();
    engineRef.current = null;
    workoutRef.current = null;
    setUnfinished(null);
    if (last.finished) { nav(`/history/${last.serverId}`); return; }
    setHud(EMPTY_HUD);
    setSavedLater({ localId, serverId: null });
    setPhase("queued");
  }

  async function finish() {
    const w = workoutRef.current, eng = engineRef.current;
    if (!w || !eng) return;
    saveRange(userId, eng.exercise, eng.userRange);
    await workouts.patch(w.localId, {
      set: eng.set, reps: eng.toApiReps(), results: eng.reps, durationS: eng.elapsed(performance.now() / 1000),
    });
    await finishWorkout(w.localId);
  }

  const def = EXERCISES[exercise];
  const cameraOn = phase !== "off" && phase !== "starting" && phase !== "queued";

  return (
    <div className="page train">
      <header className="page-head">
        <div>
          <h1>Train</h1>
          <p className="sub">{def.setup} Video is processed on this device and never uploaded.</p>
        </div>
        <button
          className="btn ghost"
          onClick={() => speech.setEnabled(!speech.enabled)}
          disabled={!speech.supported}
          aria-pressed={speech.enabled}
          title="Spoken cues"
        >
          {speech.enabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          Voice {speech.enabled ? "on" : "off"}
        </button>
      </header>

      <div className="toolbar">
        <ExercisePicker value={exercise} onChange={setExercise} disabled={phase === "active" || phase === "saving"} />
        <div className="actions">
          {!cameraOn && (
            <button className="btn primary" onClick={() => { setSavedLater(null); void startCamera(); }} disabled={phase === "starting"} data-testid="start-camera">
              <Camera size={16} /> {phase === "starting" ? "Starting…" : "Start camera"}
            </button>
          )}
          {phase === "ready" && (
            <button className="btn primary" onClick={() => void startSession()} data-testid="start-session">
              <Flag size={16} /> Start session
            </button>
          )}
          {(phase === "active" || phase === "saving") && (
            <>
              <button className="btn" onClick={nextSet} disabled={phase === "saving" || hud.setReps === 0} data-testid="next-set">
                <Plus size={16} /> Next set
              </button>
              <button className="btn primary" onClick={finish} disabled={phase === "saving"} data-testid="finish">
                <Square size={14} /> {phase === "saving" ? "Saving…" : "End session"}
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {unfinished && phase === "off" && (
        <section className="resume-card" aria-labelledby="resume-h" data-testid="resume-card">
          <div>
            <h2 id="resume-h">Resume your unfinished session?</h2>
            <p>
              {EXERCISES[unfinished.exercise].label}: <b data-testid="resume-reps">{unfinished.reps.length}</b>{" "}
              {unfinished.reps.length === 1 ? "rep" : "reps"} saved, set {unfinished.set}, {clock(unfinished.durationS ?? 0)}.
            </p>
          </div>
          <div className="row-actions">
            <button className="btn primary" onClick={() => void resumeWorkout(unfinished)} data-testid="resume">Resume</button>
            <button className="btn" onClick={() => void finishWorkout(unfinished.localId)} data-testid="resume-finish">Save and finish</button>
            <button className="btn danger" onClick={() => { void discardWorkout(unfinished.localId); setUnfinished(null); }}>Discard</button>
          </div>
        </section>
      )}
      {savedLater && (
        <p className="notice" role="status" data-testid="saved-later">
          {savedLater.serverId
            ? <>Your workout has been uploaded. <Link to={`/history/${savedLater.serverId}`}>See the results</Link></>
            : "Your workout is saved on this device. It will upload by itself as soon as the server answers."}
        </p>
      )}

      <Stage exercise={exercise}
        onAcceptVetoed={() => {
          const eng = engineRef.current;
          if (!eng) return;
          eng.acceptVetoed();
          persist(true);   // the restored reps change the order, so send every rep again
          setHud((h) => ({ ...h, setReps: eng.setReps, totalReps: eng.reps.length, vetoed: 0 }));
        }}
        videoRef={videoRef}
        canvasRef={canvasRef}
        mirrored
        hud={hud}
        placeholder={!cameraOn ? (
          <div>
            <p className="big-hint">Set the camera about 2–3 m away</p>
            <p className="muted">{def.setup}</p>
          </div>
        ) : undefined}
      >
        <div className="hud-meta">
          {phase === "ready" && <p className="muted">Skeleton showing? Press <b>Start session</b> and begin your first set.</p>}
          {phase === "active" && hud.totalReps === 0 && <p className="muted">Stand tall to start. Reps count when you return to the top.</p>}
          {phase !== "active" && phase !== "saving" && (
            <label className="check">
              <input type="checkbox" checked={prefs.countShallow}
                onChange={(e) => { const p = { ...prefs, countShallow: e.target.checked }; setPrefs(p); savePrefs(p); }} />
              Count shallow reps (marked "not deep enough")
            </label>
          )}
          {delegate && <p className="tiny muted">Pose model: lite · {delegate}</p>}
        </div>
      </Stage>
    </div>
  );
}
