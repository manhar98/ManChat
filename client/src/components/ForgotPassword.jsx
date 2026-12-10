import { useState, useRef, useCallback } from "react";
import OTPVerification from "./OTPVerification.jsx";
import "./ForgotPassword.css";
import { safeAuthError } from "../utils/authPrivacy.mjs";
import { matrixRecoveryAllowed, matrixRecoveryRequest, matrixRecoveryMessage } from "../utils/matrixRecovery.mjs";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export default function ForgotPassword({ onLoginClick }) {
  const [phone, setPhone] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [grant, setGrant] = useState(null);
  const [otpVersion, setOtpVersion] = useState(0);
  const [matrixReset, setMatrixReset] = useState(false);
  const [matrixPassword, setMatrixPassword] = useState("");
  const [matrixConfirmed, setMatrixConfirmed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const recoveryEnvironment = { dev: import.meta.env.DEV, hostname: window.location.hostname };
  const allowMatrixRecovery = matrixRecoveryAllowed(recoveryEnvironment);

  const handleGrantChange = useCallback(nextGrant => {
    setGrant(nextGrant);
    if (!nextGrant) {
      setNewPassword("");
      setConfirmPassword("");
      setMatrixReset(false);
      setMatrixPassword("");
      setMatrixConfirmed(false);
    }
  }, []);
  function resetVerification() {
    handleGrantChange(null);
    setOtpVersion(v => v + 1);
  }
  function handlePhoneChange(value) {
    if (busy.current) return;
    setPhone(value);
    handleGrantChange(null);
    setError("");
    setMessage("");
  }
  async function handleResetPassword(event) {
    event.preventDefault();
    if (busy.current || completed) return;
    setError("");
    setMessage("");
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter a valid 10 digit Indian mobile number.");
    if (!grant || grant.phone !== phone || grant.purpose !== "reset-password" ||
        typeof grant.verificationToken !== "string" || !/^[a-f0-9]{64}$/.test(grant.verificationToken)) {
      return setError("Please verify your mobile number first.");
    }
    if (!Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now()) {
      resetVerification();
      return setError("Verification expired. Request a new OTP.");
    }
    if (newPassword.length < 10 || new TextEncoder().encode(newPassword).length > 72) {
      return setError("Password must be at least 10 characters and at most 72 UTF-8 bytes.");
    }
    if (newPassword !== confirmPassword) return setError("Passwords do not match.");
    let recovery;
    try {
      recovery = matrixRecoveryRequest(recoveryEnvironment, { enabled: matrixReset, confirmed: matrixConfirmed, matrixPassword, password: newPassword });
    } catch (err) {
      return setError(err.message);
    }
    busy.current = true;
    setLoading(true);
    try {
      const body = { phone, password: newPassword, verificationToken: grant.verificationToken,
        ...recovery.fields };
      const response = await fetch(`${API_URL}/api/auth/reset-password`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store", redirect: "error",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) throw safeAuthError("reset-password", response.status, data);
      setMessage(matrixRecoveryMessage(data.matrixStatus, recovery.requested));
      handleGrantChange(null);
      setCompleted(true);
    } catch (err) {
      resetVerification();
      setError((err?.safeAuthMessage || "Password reset could not be confirmed.") + " Try logging in with your new password before requesting another OTP.");
    } finally {
      setMatrixReset(false);
      setMatrixPassword("");
      setMatrixConfirmed(false);
      busy.current = false;
      setLoading(false);
    }
  }
  function backToLogin() {
    if (busy.current) return;
    handleGrantChange(null);
    onLoginClick();
  }
  return (
    <div className="forgot-page">
      <form className="forgot-card" onSubmit={handleResetPassword}>
        <h1>Man Chat</h1>
        <p>Reset your password</p>
        {!completed && <OTPVerification key={otpVersion} phone={phone} purpose="reset-password" onPhoneChange={handlePhoneChange} onGrantChange={handleGrantChange} disabled={loading} />}
        {grant && !completed && <>
          <label htmlFor="forgot-password">New Password</label>
          <input id="forgot-password" type="password" placeholder="Minimum 10 characters" autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} minLength={10} disabled={loading} required />
          <label htmlFor="forgot-confirm">Confirm Password</label>
          <input id="forgot-confirm" type="password" placeholder="Confirm new password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} minLength={10} disabled={loading} required />
          {allowMatrixRecovery && <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={matrixReset} disabled={loading} style={{ width: "auto" }} onChange={e => { setMatrixReset(e.target.checked); setMatrixPassword(""); setMatrixConfirmed(false); }} />
            Also reset linked Matrix password (local test accounts only)
          </label>}
          {!allowMatrixRecovery && <p>Only your ManChat password will change. Your Matrix password and encryption keys are unchanged by this reset.</p>}
          {allowMatrixRecovery && matrixReset && <>
            <div className="forgot-error" role="alert">All Matrix devices will be logged out. Unbacked encrypted history may become inaccessible. Test encryption key recovery before continuing.</div>
            <label htmlFor="forgot-matrix">New separate Matrix password</label>
            <input id="forgot-matrix" type="password" placeholder="Separate password, 12+ characters" autoComplete="new-password" value={matrixPassword} onChange={e => setMatrixPassword(e.target.value)} minLength={12} disabled={loading} required />
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" checked={matrixConfirmed} disabled={loading} style={{ width: "auto" }} onChange={e => setMatrixConfirmed(e.target.checked)} required />
              I tested recovery and accept the risk
            </label>
          </>}
          <button type="submit" disabled={loading || (allowMatrixRecovery && matrixReset && !matrixConfirmed)}>{loading ? "Resetting Password..." : "Reset Password"}</button>
        </>}
        {error && <div className="forgot-error" role="alert">{error}</div>}
        {message && <div className="forgot-message" role="status">{message}</div>}
        {completed ? <button type="button" onClick={backToLogin}>Back to Login</button> : <p className="forgot-login-link">Remember your password?{" "}<span role="button" tabIndex={loading ? -1 : 0} aria-disabled={loading} onClick={backToLogin} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); backToLogin(); } }}>Login</span></p>}
      </form>
    </div>
  );
}
