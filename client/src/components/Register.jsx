
import { useState } from "react";
import "./Register.css";

const Register = ({ onRegisterSuccess, onLoginClick }) => {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // SEND REGISTRATION OTP
  const sendOTP = async () => {
    setError("");
    setMessage("");

    if (!/^\d{10}$/.test(phone.trim())) {
      setError("Enter a valid 10 digit mobile number.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "")}/api/otp/send-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: phone.trim(),
            purpose: "register",
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "OTP sending failed");
      }

      setOtpSent(true);
      setOtpVerified(false);
      setVerificationToken("");
      setMessage("OTP generated. Check your server terminal.");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // VERIFY REGISTRATION OTP
  const verifyOTP = async () => {
    setError("");
    setMessage("");

    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Enter a valid 6 digit OTP.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "")}/api/otp/verify-otp`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: phone.trim(),
            otp: otp.trim(),
            purpose: "register",
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "OTP verification failed");
      }

      if (typeof data.verificationToken !== "string" || !/^[a-f0-9]{64}$/.test(data.verificationToken)) throw new Error("Invalid verification response. Request a new OTP.");
      setVerificationToken(data.verificationToken);
      setOtpVerified(true);
      setMessage("Mobile number verified successfully!");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // REGISTER USER
  const handleRegister = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!otpVerified || !verificationToken) {
      setError("Please verify your mobile number first.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "")}/api/auth/register`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            phone: phone.trim(),
            password,
            verificationToken,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Registration failed");
      }

      if (!data.token || !data.user) {
        throw new Error("Invalid server response.");
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      onRegisterSuccess(data.user);
    } catch (err) {
      setOtpVerified(false);
      setVerificationToken("");
      setOtpSent(false);
      setOtp("");
      setError(err.message + " Request a new OTP to retry.");
    } finally {
      setLoading(false);
    }
  };

  // PHONE CHANGE
  const handlePhoneChange = (e) => {
    setPhone(e.target.value);
    setOtp("");
    setOtpSent(false);
    setOtpVerified(false);
      setVerificationToken("");
    setMessage("");
    setError("");
  };

  return (
    <div className="register-page">
      <form className="register-card" onSubmit={handleRegister}>
        <h1>Man Chat</h1>
        <p>Create your account</p>

        <label>Full Name</label>
        <input
          type="text"
          placeholder="Enter your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />

        <label>Mobile Number</label>
        <input
          type="tel"
          placeholder="Enter 10 digit mobile number"
          value={phone}
          onChange={handlePhoneChange}
          disabled={otpVerified}
          required
        />

        {!otpVerified && (
          <button
            type="button"
            onClick={sendOTP}
            disabled={loading}
          >
            {loading ? "Please wait..." : "Send OTP"}
          </button>
        )}

        {otpSent && !otpVerified && (
          <>
            <label>Enter OTP</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength="6"
              placeholder="Enter 6 digit OTP"
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value.replace(/\D/g, ""))
              }
            />

            <button
              type="button"
              onClick={verifyOTP}
              disabled={loading}
            >
              Verify OTP
            </button>
          </>
        )}

        {otpVerified && (
          <p className="verified-message">
            Mobile number verified
          </p>
        )}

        <label>Password</label>
        <input
          type="password"
          placeholder="Enter password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        <label>Confirm Password</label>
        <input
          type="password"
          placeholder="Confirm password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />

        {error && <div className="register-error">{error}</div>}
        {message && <div className="register-message">{message}</div>}

        <button
          type="submit"
          disabled={loading || !otpVerified}
        >
          {loading ? "Creating Account..." : "Create Account"}
        </button>

        <p className="login-link">
          Already have an account?{" "}
          <span onClick={onLoginClick}>Login</span>
        </p>
      </form>
    </div>
  );
};

export default Register;
