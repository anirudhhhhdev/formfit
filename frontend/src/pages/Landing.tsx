import { Play, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { DISCLAIMER } from "../components/Feedback";
import { Logo } from "../components/Shell";
import { useAuth } from "../lib/auth";

const STEPS = [
  ["Prop up your phone or laptop", "Side-on, whole body in the picture. A checklist tells you when the camera is placed well."],
  ["Move", "Google's MediaPipe model finds 33 body points in every picture, on your own device."],
  ["Hear your reps", "FormFit turns the points into joint angles, counts reps and calls out faults such as a shallow squat."],
  ["Look back", "Every rep gets a score. Follow your sets, common faults and progress over the weeks."],
];

/** Public front page (A4). Signed-in users go straight to Train. */
export default function Landing() {
  const { user, loading, login } = useAuth();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (loading) return <div className="boot">Loading…</div>;
  if (user && !busy) return <Navigate to="/train" replace />;

  async function openDemo() {
    setBusy(true);
    setError(null);
    try {
      // the demo account is public on purpose: simulated data that resets itself (backend/app/services/demo.py)
      await login("demo@formfit.app", "demo1234");
      nav("/progress", { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="landing">
      <header className="landing-top">
        <Logo />
        <nav aria-label="Account">
          <Link to="/login">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1>Count every rep.<br />Fix the ones that don't count.</h1>
            <p>FormFit watches your squats, push-ups, lunges, curls and presses through the camera, counts the reps out loud and tells you what to fix.</p>
            <div className="hero-actions">
              <button className="btn primary big" onClick={openDemo} disabled={busy} data-testid="try-demo">
                <Play size={18} /> {busy ? "Opening the demo…" : "Try the demo"}
              </button>
              <Link className="btn big" to="/login?new" data-testid="sign-up">Sign up</Link>
            </div>
            {error && <p className="alert" role="alert">{error}</p>}
            <p className="muted">Or <Link to="/try" data-testid="try-sample">watch it analyse a sample clip</Link>, no account needed.</p>
            <p className="on-device"><ShieldCheck size={18} aria-hidden="true" /> <span><b>Video never leaves your device.</b> Only rep numbers are saved.</span></p>
          </div>
          <figure className="hero-shot">
            <picture>
              <source media="(prefers-reduced-motion: reduce)" srcSet="/media/demo-still.jpg" />
              <img src="/media/demo.gif" width={640} height={242} alt="FormFit counting barbell squats: a skeleton is drawn over the lifter and the rep counter goes up" />
            </picture>
            <figcaption className="tiny muted">
              FormFit running on a <a href="https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm">clip by FitnessScape</a> (CC BY 3.0)
            </figcaption>
          </figure>
        </section>

        <section aria-labelledby="how">
          <h2 id="how">How it works</h2>
          <ol className="steps">
            {STEPS.map(([title, text], i) => (
              <li key={title}><b className="num" aria-hidden="true">{i + 1}</b><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="app-foot">{DISCLAIMER} <Link to="/privacy">Privacy</Link></footer>
    </div>
  );
}
