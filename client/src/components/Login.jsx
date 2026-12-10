import { useEffect, useRef, useState } from "react";
import {
  login,
  loginCooldown,
  formatCountdown,
  validateLogin,
  saveLogin,
} from "../utils/loginApi.mjs";
import "./Login.css";
import "./LoginSecurity.css";

export default function Login({
  onLoginSuccess,
  onRegisterClick,
  onForgotPasswordClick,
}) {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(() => loginCooldown.remaining());
  const pending = useRef(null);
  useEffect(() => {
    const tick = () => setRemaining(loginCooldown.remaining());
    const timer = setInterval(tick, 500);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
      pending.current?.abort();
      pending.current = null;
    };
  }, []);
  async function handleLogin(event) {
    event.preventDefault();
    if (pending.current) return;
    const wait = loginCooldown.remaining();
    if (wait > 0) {
      setRemaining(wait);
      return;
    }
    setError("");
    const invalid = validateLogin(phone, password);
    if (invalid) {
      setError(invalid);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    try {
      const result = await login(phone, password, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || pending.current !== controller) return;
      saveLogin(localStorage, result);
      setPassword("");
      onLoginSuccess(result.user);
    } catch (err) {
      if (controller.signal.aborted || pending.current !== controller) return;
      if (err.retryAfter > 0) {
        loginCooldown.extend(err.retryAfter);
        setRemaining(loginCooldown.remaining());
      }
      if ([401, 403, 429].includes(err.status)) setPassword("");
      setError(err.message || "Login failed. Please try again.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  }
  return (
    <div className="login-page">
      <form className="login-card manchat-login-secure" onSubmit={handleLogin}>
        <h1>Man Chat</h1>
        <p>Login to your account</p>
        <label htmlFor="login-phone">Mobile Number</label>
        <input
          id="login-phone"
          type="tel"
          inputMode="numeric"
          autoComplete="username"
          placeholder="Enter mobile number"
          value={phone}
          disabled={loading}
          onChange={(e) => {
            setPhone(e.target.value.trim());
            setError("");
          }}
          required
        />
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          type="password"
          autoComplete="current-password"
          placeholder="Enter password"
          value={password}
          disabled={loading}
          onChange={(e) => {
            setPassword(e.target.value);
            setError("");
          }}
          required
        />
        {error && (
          <div className="login-error" role="alert">
            {error}
          </div>
        )}
        {remaining > 0 && (
          <div className="login-cooldown">
            <span role="status">
              Login temporarily restricted. Please try again after the
              countdown.
            </span>
            <strong aria-label="Time remaining">
              {formatCountdown(remaining)}
            </strong>
          </div>
        )}
        <button type="submit" disabled={loading || remaining > 0}>
          {loading ? "Logging in..." : remaining > 0 ? "Please wait" : "Login"}
        </button>
        <div className="login-links">
          <p>
            <button
              type="button"
              className="login-text-button"
              disabled={loading}
              onClick={onForgotPasswordClick}
            >
              Forgot Password?
            </button>
          </p>
          <p>
            Don&apos;t have an account?{" "}
            <button
              type="button"
              className="login-text-button"
              disabled={loading}
              onClick={onRegisterClick}
            >
              Create New Account
            </button>
          </p>
        </div>
      </form>
    </div>
  );
}
