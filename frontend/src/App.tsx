import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ToastProvider } from "./components/Feedback";
import Shell from "./components/Shell";
import WakeBanner from "./components/WakeBanner";
import { AuthProvider, useAuth } from "./lib/auth";
import History from "./pages/History";
import Landing from "./pages/Landing";
import Login from "./pages/Login";

// pose runtime (MediaPipe) and charts (recharts) load only when their screens open
const Train = lazy(() => import("./pages/Train"));
const Upload = lazy(() => import("./pages/Upload"));
const TryIt = lazy(() => import("./pages/TryIt"));
const Routines = lazy(() => import("./pages/Routines"));
const Assistant = lazy(() => import("./pages/Assistant"));
const Progress = lazy(() => import("./pages/Progress"));
const SessionDetail = lazy(() => import("./pages/SessionDetail"));
const About = lazy(() => import("./pages/About"));
const Account = lazy(() => import("./pages/Account"));
const Privacy = lazy(() => import("./pages/Privacy"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const wrap = (el: React.ReactNode) => <Suspense fallback={<div className="page muted">Loading…</div>}>{el}</Suspense>;

function Protected() {
  const { user, loading } = useAuth();
  if (loading) return <div className="boot">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
      <WakeBanner />
      <BrowserRouter>
        <Routes>
          <Route index element={<Landing />} />
          <Route path="/try" element={wrap(<TryIt />)} />
          <Route path="/login" element={<Login />} />
          <Route path="/forgot-password" element={wrap(<ForgotPassword />)} />
          <Route path="/reset-password" element={wrap(<ResetPassword />)} />
          <Route path="/privacy" element={wrap(<Privacy />)} />
          <Route element={<Protected />}>
            <Route path="train" element={wrap(<Train />)} />
            <Route path="routines" element={wrap(<Routines />)} />
            <Route path="upload" element={wrap(<Upload />)} />
            <Route path="history" element={<History />} />
            <Route path="history/:id" element={wrap(<SessionDetail />)} />
            <Route path="progress" element={wrap(<Progress />)} />
            <Route path="ask" element={wrap(<Assistant />)} />
            <Route path="about" element={wrap(<About />)} />
            <Route path="account" element={wrap(<Account />)} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
