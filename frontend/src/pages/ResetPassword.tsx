import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import AuthPage from "../components/AuthPage";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { passwordProblem } from "../lib/password";

/** Step 2 of a password reset: the page the emailed link opens. The token stands behind the "#" of the address. */
export default function ResetPassword() {
  const { logout } = useAuth();
  const [token] = useState(() => {
    const t = window.location.hash.slice(1);
    // take it out of the address bar, so it isn't left in the browser history or in a screenshot
    if (t) window.history.replaceState(window.history.state, "", window.location.pathname);
    return t;
  });
  const [password, setPassword] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      await api("/api/auth/reset-password", { method: "POST", json: { token, new_password: password } });
      logout();   // the server has just signed out every device, this one too
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage>
      <form className="auth-form" onSubmit={submit}>
        <h2>Choose a new password</h2>
        {done && <p role="status">Your password is changed. All devices were signed out, so please sign in again.</p>}
        {!token && <p className="alert" role="alert">This link is incomplete. Open it straight from the email, or ask for a new one.</p>}
        {token && !done && (
          <>
            <label className="field">
              <span>New password</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
                autoComplete="new-password" aria-describedby="pw-hint" />
            </label>
            <small id="pw-hint" className="muted field-hint">At least 8 characters.</small>
            {error && <p className="alert" role="alert">{error}</p>}
            <button className="btn primary wide" disabled={busy} type="submit">{busy ? "Please wait…" : "Save new password"}</button>
          </>
        )}
        <div className="auth-links">
          <Link className="link" to="/login">Sign in</Link>
          {!done && <Link className="link muted" to="/forgot-password">Ask for a new link</Link>}
        </div>
      </form>
    </AuthPage>
  );
}
