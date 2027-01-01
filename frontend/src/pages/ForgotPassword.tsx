import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import AuthPage from "../components/AuthPage";
import { api } from "../lib/api";

/** Step 1 of a password reset: ask for a link by email. */
export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api("/api/auth/forgot-password", { method: "POST", json: { email } });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage>
      <form className="auth-form" onSubmit={submit}>
        <h2>Forgot your password?</h2>
        {sent ? (
          <p role="status">
            If there is an account for <b>{email}</b>, a link to choose a new password is on its way. It works once and for
            30 minutes. Nothing there? Look in the spam folder.
          </p>
        ) : (
          <>
            <p className="muted">Enter your email address and we'll send you a link to choose a new one.</p>
            <label className="field">
              <span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
            </label>
            {error && <p className="alert" role="alert">{error}</p>}
            <button className="btn primary wide" disabled={busy} type="submit">{busy ? "Please wait…" : "Send the link"}</button>
          </>
        )}
        <div className="auth-links"><Link className="link" to="/login">Back to sign in</Link></div>
      </form>
    </AuthPage>
  );
}
