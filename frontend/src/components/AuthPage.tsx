import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { EXERCISE_LIST, FORM_CHECKS } from "../pose/rules";
import { DISCLAIMER } from "./Feedback";
import { Logo } from "./Shell";

/** The frame around every form for people who aren't signed in: what FormFit is on the left, the form on the right. */
export default function AuthPage({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-side">
        <Link to="/" aria-label="FormFit home"><Logo /></Link>
        <div className="auth-copy">
          <h1>Count every rep.<br />Fix the ones that don't count.</h1>
          <p>FormFit watches your workout through the webcam, counts reps and calls out form faults as they happen. Video never leaves your computer.</p>
        </div>
        <ul className="auth-facts">
          <li><b>{EXERCISE_LIST.length}</b><span>exercises</span></li>
          <li><b>{FORM_CHECKS}</b><span>form checks</span></li>
          <li><b>0</b><span>frames uploaded</span></li>
        </ul>
        <p className="auth-disclaimer">{DISCLAIMER}</p>
      </section>
      <section className="auth-form-wrap">{children}</section>
    </div>
  );
}
