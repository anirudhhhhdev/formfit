import { CalendarDays, History, Info, LineChart, LogOut, MessageCircleQuestion, ScanLine, Upload, UserRound } from "lucide-react";
import { useEffect } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { syncPending } from "../lib/workout-sync";

const NAV: { to: string; label: string; icon: typeof Info; wide?: boolean }[] = [
  { to: "/train", label: "Train", icon: ScanLine },
  { to: "/routines", label: "Routines", icon: CalendarDays },
  { to: "/upload", label: "Upload", icon: Upload },
  { to: "/history", label: "History", icon: History },
  { to: "/progress", label: "Progress", icon: LineChart },
  { to: "/ask", label: "Ask", icon: MessageCircleQuestion },
  { to: "/about", label: "About", icon: Info, wide: true },   // on phones the footer links to it
  { to: "/account", label: "Account", icon: UserRound },
];

export function Logo() {
  return (
    <span className="logo" aria-label="FormFit">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="1" y="1" width="22" height="22" rx="3" fill="var(--accent)" />
        <path d="M7 18V6h10M7 12h7" stroke="#0f1012" strokeWidth="2.6" fill="none" strokeLinecap="square" />
      </svg>
      <span>FORMFIT</span>
    </span>
  );
}

export default function Shell() {
  const { user, logout } = useAuth();
  const userId = user?.id;
  // workouts that ended while the server was unreachable are uploaded the next time the app opens
  useEffect(() => { if (userId) void syncPending(userId); }, [userId]);
  return (
    <div className="shell">
      <aside className="side">
        <Logo />
        <nav className="nav" aria-label="Main">
          {NAV.map(({ to, label, icon: Icon, wide }) => (
            <NavLink key={to} to={to} aria-label={label} className={({ isActive }) => "nav-link" + (isActive ? " active" : "") + (wide ? " wide-only" : "")}>
              <Icon size={18} strokeWidth={2} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="who" title={user?.email}>
            <span className="who-name">{user?.name}</span>
            <span className="who-mail">{user?.email}</span>
          </div>
          <button className="icon-btn" onClick={logout} aria-label="Sign out" title="Sign out">
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="main">
        {user?.is_demo && (
          <p className="demo-strip" role="note" data-testid="demo-strip">
            Demo account: shared with everyone, simulated data, resets automatically.
          </p>
        )}
        <Outlet />
        <footer className="app-foot">
          Not medical advice. FormFit gives general technique feedback and cannot assess injury risk.{" "}
          <NavLink to="/about">How it works</NavLink> · <NavLink to="/privacy">Privacy</NavLink>
        </footer>
      </main>
    </div>
  );
}
