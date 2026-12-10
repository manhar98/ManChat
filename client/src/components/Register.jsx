import { useState, useRef } from "react";
import OTPVerification from "./OTPVerification.jsx";
import "./Register.css";
import { safeAuthError } from "../utils/authPrivacy.mjs";

const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");

export default function Register({ onRegisterSuccess, onLoginClick }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [grant, setGrant] = useState(null);
  const [otpVersion, setOtpVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);

  function resetVerification() {
    setGrant(null);
    setOtpVersion(v => v + 1);
  }
  function handlePhoneChange(value) {
    if (busy.current) return;
    setPhone(value);
    setGrant(null);
    setError("");
  }
  async function handleRegister(event) {
    event.preventDefault();
    if (busy.current) return;
    setError("");
    if (!name.trim()) return setError("Please enter your full name.");
    if (!/^[6-9]\d{9}$/.test(phone)) return setError("Enter a valid 10 digit Indian mobile number.");
    if (!grant || grant.phone !== phone || grant.purpose !== "register" ||
        typeof grant.verificationToken !== "string" || !/^[a-f0-9]{64}$/.test(grant.verificationToken)) {
      return setError("Please verify your mobile number first.");
    }
    if (!Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now()) {
      resetVerification();
      return setError("Verification expired. Request a new OTP.");
    }
    if (password.length < 10 || new TextEncoder().encode(password).length > 72) {
      return setError("Password must be at least 10 characters and at most 72 UTF-8 bytes.");
    }
    if (password !== confirmPassword) return setError("Passwords do not match.");
    busy.current = true;
    setLoading(true);
    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), phone, password, verificationToken: grant.verificationToken }),
        cache: "no-store", redirect: "error",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || data?.success !== true) {
        throw safeAuthError("register", response.status, data);
      }
      if (typeof data.token !== "string" || !data.token || !data.user ||
          data.user.phone !== phone || data.user.isPhoneVerified !== true) throw new Error("Invalid registration response.");
      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));
      setGrant(null);
      setPassword("");
      setConfirmPassword("");
      onRegisterSuccess(data.user);
    } catch (err) {
      resetVerification();
      setError((err?.safeAuthMessage || "Registration could not be confirmed.") + " If your account was created, try Login. Otherwise request a new OTP.");
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }
  function backToLogin() {
    if (busy.current) return;
    setGrant(null);
    setPassword("");
    setConfirmPassword("");
    onLoginClick();
  }
  return (
    <div className="register-page">
      <form className="register-card" onSubmit={handleRegister}>
        <h1>Man Chat</h1>
        <p>Create your account</p>
        <label htmlFor="register-name">Full Name</label>
        <input id="register-name" type="text" placeholder="Enter your name" autoComplete="name" value={name} onChange={e => setName(e.target.value)} disabled={loading} required />
        <OTPVerification key={otpVersion} phone={phone} purpose="register" onPhoneChange={handlePhoneChange} onGrantChange={setGrant} disabled={loading} />
        <label htmlFor="register-password">Password</label>
        <input id="register-password" type="password" placeholder="Minimum 10 characters" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} minLength={10} disabled={loading} required />
        <label htmlFor="register-confirm">Confirm Password</label>
        <input id="register-confirm" type="password" placeholder="Confirm password" autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} minLength={10} disabled={loading} required />
        {error && <div className="register-error" role="alert">{error}</div>}
        <button type="submit" disabled={loading || !grant}>{loading ? "Creating Account..." : "Create Account"}</button>
        <p className="login-link">Already have an account?{" "}<span role="button" tabIndex={loading ? -1 : 0} aria-disabled={loading} onClick={backToLogin} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); backToLogin(); } }}>Login</span></p>
      </form>
    </div>
  );
}
