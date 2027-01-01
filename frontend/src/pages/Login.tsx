import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import AuthPage from "../components/AuthPage";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { passwordProblem } from "../lib/password";

export default function Login() {
  const { user, login, register } = useAuth();
  const [mode, setMode] = useState<"login" | "register">(useLocation().search === "?new" ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [canReset, setCanReset] = useState(false);

  // the link only appears when the server can really send the email
  useEffect(() => {
    let shown = true;
    api<{ password_reset: boolean }>("/api/auth/options")
      .then((o) => { if (shown) setCanReset(o.password_reset === true); })
      .catch(() => { /* server asleep or offline: signing in reports that itself */ });
    return () => { shown = false; };
  }, []);

  if (user) return <Navigate to="/train" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const problem = mode === "register" ? passwordProblem(password) : null;
    if (problem) { setError(problem); return; }
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(name, email, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthPage>
      <form className="auth-form" onSubmit={submit}>
        <h2>{mode === "login" ? "Sign in" : "Create account"}</h2>
        {mode === "register" && (
          <label className="field">
            <span>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
            minLength={mode === "register" ? 8 : undefined}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            aria-describedby={mode === "register" ? "pw-hint" : undefined} />
        </label>
        {mode === "register" && <small id="pw-hint" className="muted field-hint">At least 8 characters.</small>}
        {error && <p className="alert" role="alert">{error}</p>}
        <button className="btn primary wide" disabled={busy} type="submit">
          {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
        <div className="auth-links">
          <button type="button" className="link" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(null); }}>
            {mode === "login" ? "New here? Create an account" : "Have an account? Sign in"}
          </button>
          {mode === "login" && (
            <button type="button" className="link muted" onClick={() => { setEmail("demo@formfit.app"); setPassword("demo1234"); }}>
              Use demo account
            </button>
          )}
          {mode === "login" && canReset && <Link className="link" to="/forgot-password">Forgot your password?</Link>}
        </div>
      </form>
    </AuthPage>
  );
}
