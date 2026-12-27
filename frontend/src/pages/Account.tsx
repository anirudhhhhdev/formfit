import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, tokenStore } from "../lib/api";
import { useAuth } from "../lib/auth";
import { workouts } from "../lib/workout-store";

const DELETE_WORD = "DELETE";

/** Downloads GET /api/auth/export as a file (fetch, because the request needs the auth header). */
async function download(format: "json" | "csv") {
  const res = await fetch(`/api/auth/export?format=${format}`, {
    headers: { Authorization: `Bearer ${tokenStore.get() ?? ""}` },
  });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? `formfit.${format}`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Account() {
  const { user, logout, replaceToken } = useAuth();
  const demo = !!user?.is_demo;
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState("");
  const [delPw, setDelPw] = useState("");
  const [delErr, setDelErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    if (new TextEncoder().encode(next).length > 72) {
      setPwMsg({ ok: false, text: "New password is too long: at most 72 bytes." });
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ token: string }>("/api/auth/change-password", {
        method: "POST", json: { current_password: cur, new_password: next },
      });
      replaceToken(r.token);
      setCur(""); setNext("");
      setPwMsg({ ok: true, text: "Password changed. Other devices have been signed out." });
    } catch (err) {
      setPwMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function logoutEverywhere() {
    setBusy(true);
    try {
      await api("/api/auth/logout-all", { method: "POST" });
      logout();
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setDelErr(null);
    setBusy(true);
    try {
      await api("/api/auth/me", { method: "DELETE", json: { password: delPw } });
      if (user) await workouts.removeAllFor(user.id);
      logout();
    } catch (err) {
      setDelErr((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="page account">
      <header className="page-head">
        <div>
          <h1>Account</h1>
          <p className="sub">{user?.name} · {user?.email}</p>
        </div>
      </header>

      {demo && (
        <p className="demo-banner" role="note">
          This is the shared demo account. Its password, sign-in and data can't be changed here, and it resets
          automatically. <Link to="/login">Create your own account</Link> to keep your workouts.
        </p>
      )}

      <section className="panel stack" aria-labelledby="export-h">
        <h2 id="export-h">Your data</h2>
        <p className="muted">
          FormFit stores per-rep numbers only (scores, faults, timing, angles), never video. Download everything we hold about you.{" "}
          <Link to="/privacy">Privacy</Link>
        </p>
        <div className="row-actions">
          <button className="btn" onClick={() => download("json").catch((e) => setExportErr(e.message))}>Download JSON</button>
          <button className="btn" onClick={() => download("csv").catch((e) => setExportErr(e.message))}>Download CSV (one row per rep)</button>
        </div>
        {exportErr && <p className="alert" role="alert">{exportErr}</p>}
      </section>

      <section className="panel stack" aria-labelledby="pw-h">
        <h2 id="pw-h">Change password</h2>
        <form className="stack" onSubmit={changePassword}>
          <label className="field"><span>Current password</span>
            <input type="password" value={cur} onChange={(e) => setCur(e.target.value)} required autoComplete="current-password" disabled={demo} />
          </label>
          <label className="field"><span>New password</span>
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={8}
              autoComplete="new-password" disabled={demo} />
          </label>
          <small className="muted field-hint">At least 8 characters. Changing it signs out your other devices.</small>
          {pwMsg && <p className={pwMsg.ok ? "ok-line" : "alert"} role={pwMsg.ok ? "status" : "alert"}>{pwMsg.text}</p>}
          <button className="btn primary" type="submit" disabled={busy || demo}>Change password</button>
        </form>
      </section>

      <section className="panel stack" aria-labelledby="sess-h">
        <h2 id="sess-h">Sign out everywhere</h2>
        <p className="muted">Signs out every browser and device, including this one.</p>
        <button className="btn" onClick={logoutEverywhere} disabled={busy || demo}>Sign out everywhere</button>
      </section>

      <section className="panel stack danger-zone" aria-labelledby="del-h">
        <h2 id="del-h">Delete account</h2>
        <p className="muted">Deletes your account and every session permanently. This cannot be undone. Download your data first if you want a copy.</p>
        <form className="stack" onSubmit={deleteAccount}>
          <label className="field"><span>Type {DELETE_WORD} to confirm</span>
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" disabled={demo} />
          </label>
          <label className="field"><span>Password</span>
            <input type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} required autoComplete="current-password" disabled={demo} />
          </label>
          {delErr && <p className="alert" role="alert">{delErr}</p>}
          <button className="btn danger-solid" type="submit" disabled={busy || demo || confirm !== DELETE_WORD}>
            Delete my account
          </button>
        </form>
      </section>
    </div>
  );
}
