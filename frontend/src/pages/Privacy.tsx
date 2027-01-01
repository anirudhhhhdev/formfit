import { Link } from "react-router-dom";
import { Logo } from "../components/Shell";

export default function Privacy() {
  return (
    <div className="public-page">
      <header className="public-head">
        <Link to="/" aria-label="FormFit home"><Logo /></Link>
      </header>
      <main className="public-main prose">
        <h1>Privacy</h1>
        <p className="muted">Short version: your camera video never leaves your device.</p>

        <h2>What happens to your video</h2>
        <p>
          Pose detection (Google's MediaPipe PoseLandmarker) runs inside your browser. Video frames from your camera
          or from a file you pick are processed on your device and are never uploaded, stored or sent anywhere.
        </p>

        <h2>What is stored</h2>
        <ul>
          <li><b>Your account:</b> name, email address and a bcrypt hash of your password (never the password itself).</li>
          <li>
            <b>Your workouts:</b> for each rep, numbers only: the exercise, set, score, form faults, tempo, range of motion,
            tracking confidence and about a dozen measured angles and ratios. No images, no video, no landmarks per frame.
          </li>
          <li>
            <b>Temporarily, in memory only:</b> your IP address together with the email for failed sign-ins and sign-up
            limits, to slow down password guessing. These entries expire after at most an hour and are not written to the database.
          </li>
          <li>
            If you choose to label your reps: your answers, the camera position and which person was filmed (a number, not
            a name). They are used, without your name or email, to test and improve the scoring. You can remove them on the session's page.
          </li>
        </ul>
        <p>There are no ads, no analytics or tracking scripts, and nothing is sold.</p>
        <p>
          If you ask for a new password, your email address and the email with the link go through Brevo, the service that
          delivers it. Nothing else is shared. The link works once, for 30 minutes.
        </p>

        <h2>Where and how long</h2>
        <p>
          Data is kept in a MongoDB Atlas database for as long as you keep your account. The browser keeps your sign-in
          token in local storage until you sign out, and keeps the numbers of a workout on your device until they have
          been uploaded, so a closed tab or a lost connection doesn't lose it.
        </p>

        <h2>Your choices</h2>
        <ul>
          <li>Delete a single session from its page.</li>
          <li>Download everything as JSON or CSV from <Link to="/account">Account</Link>.</li>
          <li>Delete your account and all sessions from <Link to="/account">Account</Link>. It is permanent.</li>
        </ul>

        <h2>Demo account</h2>
        <p>The shared demo account holds simulated data only and resets automatically, so anything added to it is removed.</p>

        <p className="muted">FormFit is a student project and gives general technique feedback. It is not medical advice.</p>
      </main>
    </div>
  );
}
