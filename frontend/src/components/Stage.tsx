import type { ReactNode, RefObject } from "react";
import { EXERCISES, FAULT_INFO, type ExerciseId } from "../pose/rules";
import type { HudState } from "./hud";
import { useLoadProgress } from "../lib/download";
import { clock, scoreClass } from "../lib/format";
import { ConfidenceMeter } from "./Feedback";
import { ScoreDetails } from "./ScoreDetails";

const movementLabel = (c: string) => (c in EXERCISES ? EXERCISES[c as ExerciseId].label : "No exercise");

export function Stage({ videoRef, canvasRef, mirrored, hud, placeholder, children, exercise, onAcceptVetoed, paused = false }: {
  paused?: boolean;
  exercise?: ExerciseId;
  /** "Count them anyway": the user says the reps the gate rejected were real (an exercise variant) */
  onAcceptVetoed?: () => void;
  videoRef: RefObject<HTMLVideoElement | null>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  mirrored: boolean;
  hud: HudState;
  placeholder?: ReactNode;
  children?: ReactNode;
}) {
  const statusText = {
    idle: "Camera off", loading: "Loading pose model…",
    tracking: hud.lowConfidence ? (hud.message ?? "Tracking is weak") : "Tracking",
    lost: hud.message ?? "Looking for you",
  }[hud.tracking];
  const last = hud.last;
  const hold = !!exercise && EXERCISES[exercise].kind === "hold";
  const download = useLoadProgress();
  return (
    <div className="stage-wrap">
      <div className={"stage" + (mirrored ? " mirrored" : "")}>
        <video ref={videoRef} playsInline muted />
        <canvas ref={canvasRef} data-testid="overlay" />
        {placeholder && <div className="stage-empty">{placeholder}</div>}
        <div className={"track-pill t-" + (hud.tracking === "tracking" && hud.lowConfidence ? "weak" : hud.tracking)} data-testid="tracking">
          <i aria-hidden="true" />{statusText}
        </div>
        {hud.tracking === "loading" && download && download.total > 0 && (
          <div className="load-bar" data-testid="load-progress">
            <progress max={download.total} value={download.loaded} aria-label="Downloading the pose model" />
            <span>Downloading the pose model: {(download.loaded / 1e6).toFixed(0)} of {(download.total / 1e6).toFixed(0)} MB. Only needed the first time.</span>
          </div>
        )}
        {(paused || hud.restS != null || hud.restLeft != null) && (
          <div className="rest-badge" role="status" data-testid="rest-badge">
            {paused ? "Paused" : hud.restLeft != null ? <>Rest <b>{clock(Math.ceil(hud.restLeft))}</b> · then set {hud.set} of {hud.goal?.sets}</> : <>Resting <b>{clock(hud.restS ?? 0)}</b> · set {hud.set} starts when you do</>}
          </div>
        )}
        {hud.verdict && !paused && hud.restS == null && hud.restLeft == null && (
          <div className={"verdict v-" + hud.verdict.kind} data-testid="verdict">{hud.verdict.text}</div>
        )}
        {hud.dark && <div className="dark-hint" role="status">Room is dark: add light in front of you</div>}
        {hud.cue && <div className="cue" role="status" aria-live="polite" key={hud.cue}>{hud.cue}</div>}
      </div>
      <aside className="hud" aria-label="Session stats">
        <div className="hud-reps">
          <span className="hud-label">{exercise && <>{EXERCISES[exercise].label} · </>}{hold ? "seconds" : "reps"} · set {hud.set}{hud.goal && hud.set <= hud.goal.sets && ` of ${hud.goal.sets}`}</span>
          {hold
            ? <span className="hud-big" data-testid="hold-seconds">{Math.floor(hud.holdS || last?.holdS || 0)}</span>
            : <span className="hud-big" data-testid="rep-count">{hud.setReps}</span>}
          {hud.goal && <span className="hud-goal" data-testid="goal">goal {hud.goal.target}{hold ? " s" : ""}</span>}
        </div>
        <dl className="hud-grid">
          <div><dt>{hold ? "Holds" : "Total"}</dt><dd data-testid="total-reps">{hud.totalReps}</dd></div>
          <div><dt>Time</dt><dd>{clock(hud.elapsed)}</dd></div>
          <div>
            <dt>{hold ? "Last hold" : "Last rep"}</dt>
            <dd className={scoreClass(last?.score)} data-testid="last-score">{last?.score ?? "—"}</dd>
          </div>
          <div>
            <dt>{hold ? "In line" : "Tempo"}</dt>
            <dd className="hud-tempo">{hold ? (last?.holdS ? `${Math.round((100 * (last.goodS ?? 0)) / last.holdS)}%` : "—") : last ? `${last.eccS.toFixed(1)}↓ ${last.conS.toFixed(1)}↑` : "—"}</dd>
          </div>
        </dl>
        <div className="hud-conf">
          <ConfidenceMeter value={hud.tracking === "idle" || hud.tracking === "loading" ? null : hud.confidence} />
        </div>
        {hud.seen && (
          <p className={"hud-seen" + (exercise && hud.seen.label !== exercise && hud.seen.p >= 0.6 ? " mismatch" : "")}
            data-testid="movement">
            Movement: <b>{movementLabel(hud.seen.label)}</b> {Math.round(hud.seen.p * 100)}%
            {!!hud.vetoed && <span> · {hud.vetoed} not counted</span>}
          </p>
        )}
        {!!hud.vetoed && onAcceptVetoed && (
          <button type="button" className="btn vetoed-btn" onClick={onAcceptVetoed} data-testid="accept-vetoed">
            Count {hud.vetoed === 1 ? "it" : `all ${hud.vetoed}`} anyway (this is a {exercise ? EXERCISES[exercise].label.toLowerCase() : "variant"})
          </button>
        )}
        <div className="hud-faults" data-testid="last-rep-feedback">
          {last && !last.scored && (
            <span className="abstain-line">Rep counted, form not scored: {last.abstainReason ?? "tracking too weak"}</span>
          )}
          {last && last.scored && last.faults.length === 0 && <span className="ok-line">{hold ? "Good hold" : "Clean rep"}</span>}
          {last?.scored && last.faults.map((f) => <span key={f} className="fault-chip">{FAULT_INFO[f].label}</span>)}
          {exercise && last?.scored && last.score !== null && (
            <details className="why"><summary>Why {last.score}?</summary>
              <ScoreDetails exercise={exercise} features={last.features} faults={last.faults} score={last.score}
                hold={last.holdS === undefined ? undefined : { holdS: last.holdS, goodS: last.goodS ?? 0 }} />
            </details>
          )}
        </div>
        {children}
      </aside>
    </div>
  );
}
