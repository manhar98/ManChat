import { useCallback, useEffect, useRef, useState } from "react";
import PushNotificationSettings from "./components/PushNotificationSettings.jsx";
import { disablePush } from "./utils/pushPermission.js";
import { closeMatrixSession } from "./matrix/cryptoClient.js";
import { checkSession, clearMatchingSession, readStoredSession } from "./utils/authSession.mjs";
import Login from "./components/Login";
import Register from "./components/Register";
import Profile from "./components/Profile";
import ForgotPassword from "./components/ForgotPassword";

const POLL_MS = 30000;
const noticeStyle = { padding: "12px", textAlign: "center", background: "var(--mc-panel, #f0f2f5)", color: "var(--mc-text, #111b21)", overflowWrap: "anywhere" };

function App() {
  const [session, setSession] = useState(() => readStoredSession(localStorage));
  const active = useRef(session);
  const [verifiedToken, setVerifiedToken] = useState(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState("");
  const [showRegister, setShowRegister] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  const endSession = useCallback(async (expected, reason) => {
    if (!expected || active.current !== expected) return;
    active.current = null; // Ignore stale async checks and duplicate logout requests.
    setSession(null); // Unmount Profile immediately.
    setVerifiedToken(null);
    setClosing(true);
    setPushBusy(false);
    setShowRegister(false);
    setShowForgotPassword(false);
    setNotice(reason === "manual" ? "Signing out..." : reason === "changed" ? "Session changed in another tab. Please log in again or reload." : "Session expired or revoked. Please log in again.");
    let cleanupFailed = false;
    try {
      try {
        const matrixCleanup = closeMatrixSession();
        if (reason !== "manual" && reason !== "changed") clearMatchingSession(localStorage, expected.token);
        await matrixCleanup;
      } catch { cleanupFailed = true; }
      // A revoked token cannot authorize push deletion. Do not delete another tab's subscription.
      if (reason === "manual" && localStorage.getItem("token") === expected.token) {
        try { await disablePush(expected.token); } catch { cleanupFailed = true; }
      }
    } catch { cleanupFailed = true; }
    finally {
      // Never erase a newer login from a different tab.
      try {
        if (reason !== "changed" && localStorage.getItem("token") === expected.token) {
          if (!clearMatchingSession(localStorage, expected.token)) cleanupFailed = true;
        }
      } catch { cleanupFailed = true; }
      setClosing(false);
      setNotice(cleanupFailed ? "Signed out locally. Matrix or notification cleanup could not be confirmed. Check linked sessions and notification settings before using a shared device." : reason === "manual" ? "" : reason === "changed" ? "Session changed in another tab. Please log in again or reload." : "Session expired or revoked. Please log in again.");
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    let busy = false;
    let expiryTimer;
    const check = async () => {
      if (controller.signal.aborted || active.current !== session) return;
      if (localStorage.getItem("token") !== session.token) {
        void endSession(session, "changed"); return;
      }
      if (Date.now() >= session.expiresAt) { void endSession(session, "expired"); return; }
      if (busy) return;
      busy = true;
      try {
        const result = await checkSession(session.token, { signal: controller.signal });
        if (controller.signal.aborted || active.current !== session) return;
        if (localStorage.getItem("token") !== session.token) { void endSession(session, "changed"); return; }
        if (result === "invalid") { void endSession(session, "revoked"); return; }
        if (result === "valid") { setVerifiedToken(session.token); setNotice(""); }
        else setNotice("Unable to verify the session. Retrying when the server is available.");
      } finally { busy = false; }
    };
    const scheduleExpiry = () => {
      expiryTimer = setTimeout(() => {
        if (controller.signal.aborted || active.current !== session) return;
        if (localStorage.getItem("token") !== session.token) { void endSession(session, "changed"); return; }
        if (Date.now() >= session.expiresAt) void endSession(session, "expired");
        else scheduleExpiry();
      }, Math.max(0, Math.min(session.expiresAt - Date.now(), 2147483647)));
    };
    const onStorage = (event) => {
      if ((event.key === "token" || event.key === null) && localStorage.getItem("token") !== session.token) void endSession(session, "changed");
    };
    const onVisible = () => { if (document.visibilityState === "visible") void check(); };
    // Defer initial check so React effect setup stays free of synchronous state updates.
    const initial = setTimeout(() => { void check(); }, 0);
    const interval = setInterval(() => { void check(); }, POLL_MS);
    scheduleExpiry();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort(); clearTimeout(initial); clearTimeout(expiryTimer); clearInterval(interval);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, endSession]);

  const handleAuthSuccess = () => {
    const next = readStoredSession(localStorage);
    if (!next) { setNotice("Invalid stored session. Please log in again."); return; }
    active.current = next;
    setSession(next);
    setVerifiedToken(null);
    setNotice("");
    setShowRegister(false);
    setShowForgotPassword(false);
  };
  const handleLogout = () => { if (!pushBusy) void endSession(active.current, "manual"); };
  const handleLoginClick = () => { setShowRegister(false); setShowForgotPassword(false); };
  return (
    <div>
      {notice && <div role="status" style={noticeStyle}>{notice}</div>}
      {closing ? <p role="status" style={noticeStyle}>Closing local session...</p> : session ? (
        verifiedToken === session.token ? (
          <Profile key={session.user.id || session.user._id}
            notificationControl={<PushNotificationSettings busy={pushBusy} onBusy={setPushBusy} accountId={session.user.id || session.user._id} />}
            user={session.user} onLogout={handleLogout} />
        ) : <div style={noticeStyle}><p role="status">Checking your ManChat session...</p><button type="button" onClick={handleLogout}>Return to Login</button></div>
      ) : showRegister ? <Register onRegisterSuccess={handleAuthSuccess} onLoginClick={handleLoginClick} />
        : showForgotPassword ? <ForgotPassword onLoginClick={handleLoginClick} />
        : <Login onLoginSuccess={handleAuthSuccess} onRegisterClick={() => { setShowRegister(true); setShowForgotPassword(false); }} onForgotPasswordClick={() => { setShowForgotPassword(true); setShowRegister(false); }} />}
    </div>
  );
}
export default App;
