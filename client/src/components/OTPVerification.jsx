import { useState, useEffect, useRef, useId } from "react";
import { sendOTP, verifyOTP } from "../utils/otpApi.js";
import {
  RESEND_SECONDS, GRANT_SECONDS, remainingSeconds,
  formatCountdown, getRetrySeconds, otpCooldowns,
} from "../utils/otpTimer.js";
import "./OTPVerification.css";

const OTPVerification = ({ phone, purpose, onPhoneChange, onGrantChange, disabled = false }) => {
  const fieldId = useId();
  const [otp, setOtp] = useState("");
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [otpUntil, setOtpUntil] = useState(0);
  const [resendUntil, setResendUntil] = useState(() => otpCooldowns.get(phone, purpose, "send"));
  const [grantUntil, setGrantUntil] = useState(0);
  const [verifyAfter, setVerifyAfter] = useState(() => otpCooldowns.get(phone, purpose, "verify"));
  const [now, setNow] = useState(() => Date.now());
  const busyRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    function tick() {
      const current = Date.now();
      setNow(current);
      setResendUntil(otpCooldowns.get(phone, purpose, "send", current));
      setVerifyAfter(otpCooldowns.get(phone, purpose, "verify", current));
      if (grantUntil && current >= grantUntil) {
        setGrantUntil(0);
        setOtpUntil(0);
        setOtp("");
        setMessage("");
        setError("Verification expired. Request a new OTP.");
        onGrantChange(null);
      } else if (otpUntil && current >= otpUntil && !grantUntil) {
        setOtpUntil(0);
        setOtp("");
        setMessage("");
        setError("OTP expired. Request a new OTP.");
      }
    }
    const timer = window.setInterval(tick, 1000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [phone, purpose, otpUntil, grantUntil, onGrantChange]);

  const resendSeconds = remainingSeconds(resendUntil, now);
  const otpSeconds = remainingSeconds(otpUntil, now);
  const grantSeconds = remainingSeconds(grantUntil, now);
  const verifyWait = remainingSeconds(verifyAfter, now);
  const verified = grantSeconds > 0;
  const otpActive = otpSeconds > 0 && !verified;
  const busy = Boolean(loading);
  const validPhone = /^[6-9]\d{9}$/.test(phone);

  function handlePhoneChange(event) {
    if (busyRef.current || disabled) return;
    const value = event.target.value.replace(/\D/g, "").slice(0, 10);
    if (value === phone) return;
    const current = Date.now();
    onPhoneChange(value);
    onGrantChange(null);
    setOtp("");
    setOtpUntil(0);
    setGrantUntil(0);
    setResendUntil(otpCooldowns.get(value, purpose, "send", current));
    setVerifyAfter(otpCooldowns.get(value, purpose, "verify", current));
    setNow(current);
    setError("");
    setMessage("");
  }

  async function handleSendOTP() {
    const startedAt = Date.now();
    if (busyRef.current || disabled || remainingSeconds(grantUntil, startedAt) ||
        remainingSeconds(otpCooldowns.get(phone, purpose, "send", startedAt), startedAt)) return;
    setError("");
    setMessage("");
    if (!validPhone) {
      setError("Enter a valid 10 digit mobile number.");
      return;
    }
    busyRef.current = true;
    setLoading("send");
    setNow(startedAt);
    setOtp("");
    setOtpUntil(0);
    setGrantUntil(0);
    onGrantChange(null);
    setResendUntil(otpCooldowns.extend(phone, purpose, "send", RESEND_SECONDS, startedAt));
    try {
      const data = await sendOTP(phone, purpose);
      const current = Date.now();
      const until = otpCooldowns.extend(phone, purpose, "send", data.resendAfter, current);
      if (!mountedRef.current) return;
      setResendUntil(until);
      setNow(current);
      const expiry = startedAt + data.expiresIn * 1000;
      if (expiry <= current) {
        setError("OTP expired. Request a new OTP.");
      } else {
        setOtpUntil(expiry);
        setMessage("OTP sent. Check your mobile SMS.");
      }
    } catch (err) {
      // Even when a network request fails, the server may have sent an SMS.
      const until = otpCooldowns.extend(phone, purpose, "send", getRetrySeconds(err));
      if (!mountedRef.current) return;
      setResendUntil(until);
      setError(err.message || "Unable to send OTP.");
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setLoading("");
        setNow(Date.now());
      }
    }
  }

  async function handleVerifyOTP() {
    const startedAt = Date.now();
    if (busyRef.current || disabled || remainingSeconds(grantUntil, startedAt) ||
        remainingSeconds(otpCooldowns.get(phone, purpose, "verify", startedAt), startedAt)) return;
    setError("");
    setMessage("");
    if (!remainingSeconds(otpUntil, startedAt)) {
      setError("OTP expired. Request a new OTP.");
      return;
    }
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter a valid 6 digit OTP.");
      return;
    }
    busyRef.current = true;
    setLoading("verify");
    try {
      const data = await verifyOTP(phone, otp, purpose);
      if (!mountedRef.current) return;
      const expiresAt = startedAt + GRANT_SECONDS * 1000;
      if (expiresAt <= Date.now()) throw new Error("Verification expired. Request a new OTP.");
      onGrantChange({ phone, purpose, verificationToken: data.verificationToken, expiresAt });
      setGrantUntil(expiresAt);
      setOtpUntil(0);
      setOtp("");
      setNow(Date.now());
      setMessage("");
      setError("");
    } catch (err) {
      const until = err.status === 429 || err.code === "OTP_TIMEOUT" || !err.status
        ? otpCooldowns.extend(phone, purpose, "verify", getRetrySeconds(err)) : 0;
      if (!mountedRef.current) return;
      onGrantChange(null);
      if (until) setVerifyAfter(until);
      setError(err.message || "OTP verification failed.");
    } finally {
      busyRef.current = false;
      if (mountedRef.current) {
        setLoading("");
        setNow(Date.now());
      }
    }
  }

  function changeNumber() {
    if (disabled || busyRef.current) return;
    onGrantChange(null);
    setGrantUntil(0);
    setOtpUntil(0);
    setOtp("");
    setMessage("");
    setError("");
  }

  return (
    <div className="manchat-otp">
      <label htmlFor={`${fieldId}-phone`}>Mobile Number</label>
      <input id={`${fieldId}-phone`} type="tel" inputMode="numeric"
        autoComplete="tel-national" maxLength={10}
        placeholder="Enter 10 digit mobile number" value={phone}
        onChange={handlePhoneChange} disabled={disabled || busy || verified} required />
      {!verified && (
        <button type="button" onClick={handleSendOTP}
          disabled={disabled || busy || !validPhone || resendSeconds > 0}>
          {loading === "send" ? "Sending OTP..." : resendSeconds > 0
            ? `Resend OTP in ${formatCountdown(resendSeconds)}` : otpUntil ? "Resend OTP" : "Send OTP"}
        </button>
      )}
      {otpActive && (
        <>
          <label htmlFor={`${fieldId}-otp`}>Enter OTP</label>
          <input id={`${fieldId}-otp`} className="manchat-otp-input" type="text"
            inputMode="numeric" autoComplete="one-time-code" maxLength={6}
            placeholder="000000" value={otp} disabled={disabled || busy}
            onChange={event => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); handleVerifyOTP(); }
            }} />
          <div className="manchat-otp-timer">OTP expires in <strong>{formatCountdown(otpSeconds)}</strong></div>
          <button type="button" onClick={handleVerifyOTP}
            disabled={disabled || busy || otp.length !== 6 || verifyWait > 0}>
            {loading === "verify" ? "Verifying OTP..." : verifyWait > 0
              ? `Try again in ${formatCountdown(verifyWait)}` : "Verify OTP"}
          </button>
        </>
      )}
      {verified && (
        <div className="manchat-otp-verified">
          <strong>✓ Mobile Number Verified</strong>
          <small>Complete your request within {formatCountdown(grantSeconds)}</small>
          <button type="button" className="manchat-otp-change" onClick={changeNumber}
            disabled={disabled || busy}>Change Mobile Number</button>
        </div>
      )}
      {message && !verified && <div className="manchat-otp-message" role="status">{message}</div>}
      {error && <div className="manchat-otp-error" role="alert">{error}</div>}
    </div>
  );
};
export default OTPVerification;
