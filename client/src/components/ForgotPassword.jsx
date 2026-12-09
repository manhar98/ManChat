
import { useState } from "react";
import "./ForgotPassword.css";

const ForgotPassword = ({ onLoginClick }) => {
  const [matrixReset,setMatrixReset]=useState(false);
  const [matrixPassword,setMatrixPassword]=useState('');
  const [matrixConfirmed,setMatrixConfirmed]=useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [verificationToken, setVerificationToken] = useState("");
  const [loading, setLoading] = useState(false);

  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // SEND RESET PASSWORD OTP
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
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            phone: phone.trim(),
            purpose: "reset-password",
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

  // VERIFY RESET PASSWORD OTP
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
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            phone: phone.trim(),
            otp: otp.trim(),
            purpose: "reset-password",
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
      setMessage("OTP verified successfully!");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // RESET PASSWORD
  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError("");
    setMessage("");

    if (!otpVerified || !verificationToken) {
      setError("Please verify OTP first.");
      return;
    }

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    if(matrixReset&&(!matrixConfirmed||matrixPassword.length<12||new TextEncoder().encode(matrixPassword).length>72||matrixPassword===newPassword)){
      setError('Choose a separate Matrix password (12+ characters, max 72 UTF-8 bytes) and confirm recovery risk.');return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "")}/api/auth/reset-password`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            phone: phone.trim(),
            password: newPassword,
            verificationToken,
            ...(matrixReset?{matrixAction:'reset',matrixPassword,matrixConfirmation:'REVOKE_MATRIX_DEVICES'}:{}),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Password reset failed");
      }

      setMessage(data.matrixStatus==='completed'?'Both passwords reset; Matrix devices logged out. Recover encryption keys on next login.':data.matrixStatus==='unconfirmed'?'ManChat password reset; Matrix reset unconfirmed. Contact administrator.':data.matrixStatus==='not_linked'?'ManChat password reset; no Matrix account linked.':'ManChat password reset. Matrix password unchanged.');

      setOtpSent(false);
      setOtpVerified(false);
      setVerificationToken("");
      setOtp("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setOtpVerified(false);
      setVerificationToken("");
      setOtpSent(false);
      setOtp("");
      setError(err.message + " Request a new OTP to retry.");
    } finally {
      setMatrixPassword('');setMatrixReset(false);setMatrixConfirmed(false);
      setLoading(false);
    }
  };

  return (
    <div className="forgot-page">
      <form
        className="forgot-card"
        onSubmit={handleResetPassword}
      >
        <h1>Man Chat</h1>
        <p>Reset your password</p>

        <label>Mobile Number</label>
        <input
          type="tel"
          placeholder="Enter 10 digit mobile number"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setOtp("");
            setOtpSent(false);
            setOtpVerified(false);
      setVerificationToken("");
            setMessage("");
            setError("");
          }}
          disabled={otpVerified}
          required
        />

        {!otpSent && (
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
              required
            />

            <button
              type="button"
              onClick={verifyOTP}
              disabled={loading}
            >
              {loading ? "Please wait..." : "Verify OTP"}
            </button>
          </>
        )}

        {otpVerified && (
          <>
            <p className="forgot-verified">
              Mobile number verified
            </p>

            <label>New Password</label>
            <input
              type="password"
              placeholder="Enter new password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />

            <label>Confirm Password</label>
            <input
              type="password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />

            <label><input type="checkbox" checked={matrixReset} onChange={e=>{setMatrixReset(e.target.checked);setMatrixPassword('');setMatrixConfirmed(false);}}/>Also reset linked Matrix password (test accounts only)</label>
            {matrixReset&&<><p>All Matrix devices will be logged out. Unbacked encrypted history may become inaccessible.</p><input type="password" aria-label="New separate Matrix password" value={matrixPassword} onChange={e=>setMatrixPassword(e.target.value)} autoComplete="new-password" required/><label><input type="checkbox" checked={matrixConfirmed} onChange={e=>setMatrixConfirmed(e.target.checked)}/>I tested recovery and accept the risk</label></>}
            <button type="submit" disabled={loading}>
              {loading ? "Please wait..." : "Reset Password"}
            </button>
          </>
        )}

        {error && (
          <div className="forgot-error">{error}</div>
        )}

        {message && (
          <div className="forgot-message">{message}</div>
        )}

        <p className="forgot-login-link">
          Remember your password?{" "}
          <span onClick={onLoginClick}>Login</span>
        </p>
      </form>
    </div>
  );
};

export default ForgotPassword;
