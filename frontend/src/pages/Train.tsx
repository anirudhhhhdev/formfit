import { Camera, CameraOff, Flag, Mic, MicOff, Pause, Play, Plus, Square, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ExercisePicker from "../components/ExercisePicker";
import SafetyNotes from "../components/SafetyNotes";
import SetupCheck from "../components/SetupCheck";
import { EMPTY_HUD, nextVerdict, type HudState } from "../components/hud";
import { Stage } from "../components/Stage";
import { useSpeech } from "../hooks/useSpeech";
import { useVoiceCommands, type VoiceCommand } from "../hooks/useVoiceCommands";
import { useAuth } from "../lib/auth";
import { clock } from "../lib/format";
import { FpsGovernor } from "../lib/fps";
import { DARK_LUMA, meanLuminance } from "../lib/lighting";
import { getLiveDetector } from "../lib/live-detector";
import { drawSkeleton, isSelfie, type Delegate } from "../lib/pose-runtime";
import type { Point } from "../pose/angles";
import { SetGuide, advance, itemText, loadRun, saveRun, sessionPlan, type PlanRun } from "../lib/plan";
import { loadPrefs, loadRange, savePrefs, saveRange } from "../lib/prefs";
import { discardWorkout, onSync, syncWorkout } from "../lib/workout-sync";
import { workouts, type StoredWorkout } from "../lib/workout-store";
import { PoseSession } from "../pose/engine";
import { DEFAULT_GATE_TAU, ExerciseRecognizer, loadExerciseModel } from "../pose/exercise";
import { EXERCISES, type ExerciseId } from "../pose/rules";
import { SetWatcher } from "../pose/sets";
import { checkSetup, type SetupResult } from "../pose/setup";

type Phase = "off" | "starting" | "ready" | "active" | "saving" | "queued";

declare global {
  interface Window {
    __formfitTrace?: boolean;
    __formfit?: {
      frames: number; poseFrames: number; reps: number; delegate?: string; fps?: number | null; level?: number; where?: string; latencyMs?: number;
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
  const fpsRef = useRef(new FpsGovernor());
  const setsRef = useRef(new SetWatcher());
  const pausedAt = useRef<number | null>(null);   // performance.now() when the user paused
  const setupAt = useRef(0);
  const verdictRef = useRef<HudState["verdict"]>(null);
  const guideRef = useRef<SetGuide | null>(null);

  const [run, setRun] = useState<PlanRun | null>(() => loadRun(userId));   // the routine being followed
  const [exercise, setExercise] = useState<ExerciseId>(() => run?.items[run.index].exercise ?? "squat");
  const exerciseRef = useRef<ExerciseId>(exercise);
  const [phase, setPhase] = useState<Phase>("off");
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState(loadPrefs);
  const autoSets = useRef(prefs.autoSets);
  const [mirrored, setMirrored] = useState(true);
  const [paused, setPaused] = useState(false);
  const [setup, setSetup] = useState<SetupResult | null>(null);
  const [tooSlow, setTooSlow] = useState<number | null>(null);   // measured fps when it is a problem
  const [voiceCommands, setVoiceCommands] = useState(false);
  const [unfinished, setUnfinished] = useState<StoredWorkout | null>(null);
  const [savedLater, setSavedLater] = useState<{ localId: string; serverId: string | null } | null>(null);
  const [delegate, setDelegate] = useState<Delegate | null>(null);
  const speech = useSpeech();
  const sayRef = useRef(speech.say);
  useEffect(() => { sayRef.current = speech.say; }, [speech.say]);
  useEffect(() => { exerciseRef.current = exercise; }, [exercise]);
  useEffect(() => { autoSets.current = prefs.autoSets; }, [prefs.autoSets]);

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
    const detector = await getLiveDetector();
    let busy = false;   // one picture at a time: pictures that arrive while the model is working are skipped
    /** Everything that happens with one analysed picture. `now` is when the picture was taken. */
    const onPose = (lms: Point[] | null, now: number) => {
      const video = videoRef.current, canvas = canvasRef.current;
      if (!video || !canvas || !streamRef.current) return;   // the camera was stopped meanwhile
      const speed = fpsRef.current;
      const stats = (window.__formfit ??= { frames: 0, poseFrames: 0, reps: 0 });
      stats.frames += 1;
      if (lms) stats.poseFrames += 1;
      speed.frame(now / 1000);
      stats.fps = speed.fps;
      stats.level = speed.level;
      stats.where = detector.where;
      stats.latencyMs = performance.now() - now;

      if (now - lumaAt.current > 1000) {  // brightness check once a second
        lumaAt.current = now;
        const l = meanLuminance(video);
        if (l !== null) dark.current = l < DARK_LUMA;
        setTooSlow(speed.tooSlow ? Math.round(speed.fps!) : null);
      }
      const eng = engineRef.current;
      const aspect = video.videoWidth / Math.max(1, video.videoHeight);
      if (!eng && now - setupAt.current > 300) {  // before the set: is the camera set up well?
        setupAt.current = now;
        setSetup(checkSetup(exerciseRef.current, lms, aspect));
      }
      const out = eng && pausedAt.current === null ? eng.process(lms, now / 1000, aspect) : null;
      drawSkeleton(canvas.getContext("2d")!, lms, new Set(out?.badJoints ?? []));
      let cue = out?.cue ?? null;
      verdictRef.current = out ? nextVerdict(verdictRef.current, out) : null;
      if (eng && out) {
        const doneSet = eng.set, doneReps = eng.setReps;
        const change = setsRef.current.update(now / 1000, {
          rep: !!out.rep, visible: out.visible, primary: out.primary, setReps: eng.setReps,
          inRep: out.state === "down" || out.state === "bottom",
        });
        if (change === "set_done" && autoSets.current) {
          eng.nextSet();
          persist();
          cue = `Set ${doneSet} done, ${eng.reps.at(-1)?.holdS ? `${Math.round(eng.reps.at(-1)!.holdS!)} seconds` : `${doneReps} ${doneReps === 1 ? "rep" : "reps"}`}. Rest.`;
        } else if (autoSets.current && setsRef.current.restingSince !== null && !out.rep) {
          cue = null;   // no "step back" or form cues while resting
        }
      }
      const guide = guideRef.current;
      if (eng && out && guide) {
        const inSet = eng.reps.filter((r) => r.set === eng.set);
        const said = guide.update(now / 1000, {
          set: eng.set, amount: EXERCISES[eng.exercise].kind === "hold" ? inSet.reduce((a, r) => a + (r.holdS ?? 0), out.holdS) : inSet.length,
        });
        cue = said ?? cue;
      }
      if (cue) { sayRef.current(cue); cueAt.current = now; }
      if (eng) stats.reps = eng.reps.length;
      if (out?.rep) persist();

      // re-render the HUD at most ~8x per second, or immediately on a new rep / cue
      if (out?.rep || cue || now - hudTick.current > 120) {
        hudTick.current = now;
        setHud((h) => ({
          ...h,
          setReps: eng?.setReps ?? 0,
          set: eng?.set ?? h.set,
          totalReps: eng?.reps.length ?? 0,
          last: out?.rep ?? h.last,
          elapsed: eng ? (pausedAt.current === null ? eng.elapsed(now / 1000) : h.elapsed) : 0,
          cue: cue ?? (now - cueAt.current < 2500 ? h.cue : null),
          tracking: lms && (out ? out.visible : true) ? "tracking" : "lost",
          message: out?.message ?? (lms ? null : "Looking for you"),
          confidence: out ? out.confidence : lms ? h.confidence : 0,
          lowConfidence: out ? out.lowConfidence : false,
          seen: out?.recognized ?? h.seen,
          goal: guide ? guide.item : null,
          restLeft: guide?.restLeft(now / 1000) ?? null,
          restS: autoSets.current && setsRef.current.restingSince !== null ? now / 1000 - setsRef.current.restingSince : null,
          dark: dark.current,
          holdS: out?.holdS ?? 0,
          verdict: verdictRef.current,
          vetoed: eng?.vetoedReps ?? 0,
        }));
      }
    };
    /** Hands the newest picture to the model, unless it is still busy or has seen this one. */
    const analyse = () => {
      const video = videoRef.current, canvas = canvasRef.current;
      if (!video || !canvas || !streamRef.current || busy) return;
      if (video.readyState < 2 || video.currentTime === lastVideoTime.current) return;
      lastVideoTime.current = video.currentTime;
      if (canvas.width !== video.videoWidth) { canvas.width = video.videoWidth; canvas.height = video.videoHeight; }
      const now = performance.now();
      busy = true;
      detector.detect(video, fpsRef.current.width, now)
        .catch((e) => { console.error(e); return null; })
        .then((lms) => onPose(lms, now))
        .finally(() => { busy = false; if (detector.where === "worker") analyse(); });   // don't wait for the next redraw
    };
    const tick = () => {
      if (!videoRef.current || !streamRef.current) return;
      analyse();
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
        getLiveDetector(),
      ]);
      streamRef.current = stream;
      setMirrored(isSelfie(stream.getVideoTracks()[0]));
      fpsRef.current = new FpsGovernor(new URLSearchParams(window.location.search).get("quality") === "full");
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
    const plan = !resume && run?.items[run.index].exercise === ex ? sessionPlan(run) : undefined;
    const w = resume ?? workouts.create(userId, ex, "live", plan);
    if (resume) eng.restore(resume.results, resume.set, resume.durationS ?? 0);
    else await workouts.save(w);
    workoutRef.current = w;
    engineRef.current = eng;
    guideRef.current = run && w.plan?.run_id === run.runId && w.plan.item === run.index
      ? new SetGuide(run.items[run.index], eng.set) : null;
    setsRef.current.reset();
    pausedAt.current = null;
    setPaused(false);
    setSetup(null);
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
    eng.endHold();
    if (eng.setReps === 0) return;   // already on a fresh set (it was detected automatically)
    eng.nextSet();
    setsRef.current.reset();
    persist();
    cueAt.current = performance.now();
    sayRef.current(`Set ${eng.set}`);
    setHud((h) => ({ ...h, set: eng.set, setReps: 0, cue: `Set ${eng.set}` }));
  }

  const setPause = useCallback((on: boolean) => {
    const eng = engineRef.current;
    if (!eng || on === (pausedAt.current !== null)) return;
    const now = performance.now();
    if (on) {
      pausedAt.current = now;
      if (eng.endHold()) persist();   // a pause ends a running plank
    }
    else {
      eng.resumeAfterPause((now - pausedAt.current!) / 1000);
      pausedAt.current = null;
      setsRef.current.reset();
    }
    setPaused(on);
    sayRef.current(on ? "Paused" : "Go");
  }, [persist]);

  /** Ends the workout on this device first, then uploads it. Works offline. */
  async function finishWorkout(localId: string) {
    setPhase("saving");
    await workouts.patch(localId, { finishedAt: Date.now() });
    const step = guideRef.current ? run : null;
    guideRef.current = null;
    if (step) {
      const next = advance(step);
      changeRun(next);
      if (next) {   // on to the next exercise: the camera stays on and the upload runs in the background
        void syncWorkout(localId);
        engineRef.current = null;
        workoutRef.current = null;
        pausedAt.current = null;
        setPaused(false);
        setHud({ ...EMPTY_HUD, tracking: "lost" });
        setPhase("ready");
        sayRef.current(`Next: ${EXERCISES[next.items[next.index].exercise].label}`);
        return;
      }
    }
    const r = await syncWorkout(localId);
    // a pass that was already running may have started before the workout was marked finished
    const last = r.finished || r.state !== "synced" ? r : await syncWorkout(localId);
    stopCamera();
    engineRef.current = null;
    workoutRef.current = null;
    pausedAt.current = null;
    setPaused(false);
    setUnfinished(null);
    if (last.finished) { nav(`/history/${last.serverId}`); return; }
    setHud(EMPTY_HUD);
    setSavedLater({ localId, serverId: null });
    setPhase("queued");
  }

  function changeRun(next: PlanRun | null) {
    saveRun(userId, next);
    setRun(next);
    if (next) setExercise(next.items[next.index].exercise);
  }

  async function finish() {
    const w = workoutRef.current, eng = engineRef.current;
    if (!w || !eng || phase !== "active") return;
    eng.endHold();   // a plank that is still running counts up to now
    saveRange(userId, eng.exercise, eng.userRange);
    await workouts.patch(w.localId, {
      set: eng.set, reps: eng.toApiReps(), results: eng.reps, durationS: eng.elapsed((pausedAt.current ?? performance.now()) / 1000),
    });
    await finishWorkout(w.localId);
  }

  // ---- hands-free control: keyboard, voice, and nothing at all (automatic sets) ----
  const actions = useRef<Record<VoiceCommand, () => void>>(null!);
  useEffect(() => {
    actions.current = { next: nextSet, pause: () => setPause(true), resume: () => setPause(false), finish: () => void finish() };
  });
  const active = phase === "active";
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.code === "Space") actions.current.next();
      else if (e.code === "Escape") actions.current.finish();
      else if (e.code === "KeyP") setPause(pausedAt.current === null);
      else return;
      e.preventDefault();   // also stops Space from pressing the button that has the focus
    };
    // a hidden tab or locked phone stops the camera loop: pause, so the gap isn't counted as workout time
    const onHide = () => { if (document.hidden) setPause(true); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    // keep the phone's screen on during a workout, where the browser supports it
    let lock: WakeLockSentinel | null = null, over = false;
    navigator.wakeLock?.request("screen").then((l) => { if (over) void l.release(); else lock = l; }).catch(() => undefined);
    return () => {
      over = true;
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
      void lock?.release();
    };
  }, [active, setPause]);
  const voice = useVoiceCommands(active && voiceCommands, useCallback((c: VoiceCommand) => actions.current[c](), []));

  const def = EXERCISES[exercise];
  const cameraOn = phase !== "off" && phase !== "starting" && phase !== "queued";

  return (
    <div className="page train">
      <header className="page-head">
        <div>
          <h1>Train</h1>
          <p className="sub">{def.setup} Video is processed on this device and never uploaded.</p>
        </div>
        <div className="row-actions">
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
        {voice.supported && (
          <button className="btn ghost" onClick={() => setVoiceCommands((v) => !v)} aria-pressed={voiceCommands}
            title="Control the workout by speaking. Your browser may send what the microphone hears to its own speech service (Google or Apple).">
            {voiceCommands ? <Mic size={16} /> : <MicOff size={16} />}
            Voice commands {voiceCommands ? "on" : "off"}
          </button>
        )}
        </div>
      </header>

      <div className="toolbar">
        <ExercisePicker value={exercise} onChange={setExercise} disabled={phase === "active" || phase === "saving"} />
        <div className={"actions" + (active || phase === "saving" ? " live" : "")}>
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
          {phase === "ready" && (
            <button className="btn" onClick={() => { stopCamera(); setPhase("off"); setHud(EMPTY_HUD); setSetup(null); }} data-testid="stop-camera">
              <CameraOff size={16} /> Stop camera
            </button>
          )}
          {(phase === "active" || phase === "saving") && (
            <>
              <button className="btn" onClick={() => setPause(!paused)} disabled={phase === "saving"} aria-keyshortcuts="P" data-testid="pause">
                {paused ? <><Play size={16} /> Resume</> : <><Pause size={16} /> Pause</>}
              </button>
              <button className="btn" onClick={nextSet} disabled={phase === "saving" || (hud.setReps === 0 && !hud.holdS)} aria-keyshortcuts="Space" data-testid="next-set">
                <Plus size={16} /> Next set
              </button>
              <button className="btn primary" onClick={finish} disabled={phase === "saving"} aria-keyshortcuts="Escape" data-testid="finish">
                <Square size={14} /> {phase === "saving" ? "Saving…" : hud.goal && run && run.index + 1 < run.items.length ? "Next exercise" : "End session"}
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      {phase !== "active" && phase !== "saving" && <SafetyNotes exercise={exercise} />}
      {voiceCommands && !active && (
        <p className="notice">Voice commands use your browser's speech recognition, which may send what the microphone hears to Google or Apple. Video still never leaves this device.</p>
      )}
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
      {run && phase !== "queued" && (
        <section className="plan-strip" aria-label={`Routine: ${run.name}`} data-testid="plan-strip">
          <ol>
            {run.items.map((i, k) => (
              <li key={k} className={k < run.index ? "done" : k === run.index ? "now" : ""} aria-current={k === run.index ? "step" : undefined}>
                {EXERCISES[i.exercise].label} <b className="num">{itemText(i)}</b>
              </li>
            ))}
          </ol>
          {!active && phase !== "saving" && (
            <span className="row-actions">
              {exercise !== run.items[run.index].exercise && <button className="btn" onClick={() => changeRun(run)}>Back to the plan</button>}
              <button className="btn" onClick={() => changeRun(advance(run))} data-testid="skip-exercise">Skip exercise</button>
              <button className="btn ghost" onClick={() => changeRun(null)}>Stop routine</button>
            </span>
          )}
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
        mirrored={mirrored}
        hud={hud}
        paused={paused}

        placeholder={!cameraOn ? (
          <div>
            <p className="big-hint">Set the camera about 2–3 m away</p>
            <p className="muted">{def.setup}</p>
          </div>
        ) : undefined}
      >
        <div className="hud-meta">
          {phase === "ready" && setup && <SetupCheck result={setup} />}
          {tooSlow !== null && (
            <p className="slow-note" role="status" data-testid="slow-note">
              This device manages {tooSlow} pictures a second. Reps are counted, but below 8 their form isn't scored.
              Close other tabs and apps, plug in the charger, or record a video and use <Link to="/upload">Upload</Link>.
            </p>
          )}
          {phase === "ready" && <p className="muted">Press <b>Start session</b>, walk to your place and begin. There is no rush.</p>}
          {active && hud.totalReps === 0 && <p className="muted">{def.kind === "hold" ? "Get into position. The clock starts by itself." : def.posture ? "Lie down to start. Reps count when you are back on the floor." : "Stand tall to start. Reps count when you return to the top."}</p>}
          {active && (
            <p className="tiny muted">
              {prefs.autoSets ? "A new set starts by itself after you rest. " : ""}
              <span className="keys">Keys: <kbd>Space</kbd> next set, <kbd>P</kbd> pause, <kbd>Esc</kbd> end.</span>
            </p>
          )}
          {active && voiceCommands && voice.supported && (
            <p className="tiny muted">{voice.error ?? <>Say “next set”, “pause”, “continue” or “finish workout”.</>}</p>
          )}
          {phase !== "active" && phase !== "saving" && (
            <label className="check">
              <input type="checkbox" checked={prefs.countShallow}
                onChange={(e) => { const p = { ...prefs, countShallow: e.target.checked }; setPrefs(p); savePrefs(p); }} />
              Count shallow reps (marked “not deep enough”)
            </label>
          )}
          {phase !== "active" && phase !== "saving" && (
            <label className="check">
              <input type="checkbox" checked={prefs.autoSets}
                onChange={(e) => { const p = { ...prefs, autoSets: e.target.checked }; setPrefs(p); savePrefs(p); }} />
              Start a new set by itself after a rest
            </label>
          )}
          {delegate && <p className="tiny muted">Pose model: lite · {delegate}</p>}
        </div>
      </Stage>
    </div>
  );
}
