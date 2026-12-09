
import { useState } from "react";
import "./Login.css";

const Login = ({ onLoginSuccess, onRegisterClick, onForgotPasswordClick }) => {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    if (!phone.trim() || !password) {
      setError("Mobile number and password are required.");
      return;
    }

    try {
      setLoading(true);

      const response = await fetch(
        `${(import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/$/, "")}/api/auth/login`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            phone: phone.trim(),
            password,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Login failed");
      }

      if (!data.token || !data.user) {
        throw new Error("Invalid response from server.");
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      onLoginSuccess(data.user);

    } catch (error) {
      setError(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleLogin}>
        <h1>Man Chat</h1>
        <p>Login to your account</p>

        <label>Mobile Number</label>
        <input
          type="tel"
          placeholder="Enter mobile number"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          required
        />

        <label>Password</label>
        <input
          type="password"
          placeholder="Enter password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />

        {error && (
          <div className="login-error">{error}</div>
        )}

        <button type="submit" disabled={loading}>
          {loading ? "Logging in..." : "Login"}
        </button>

        <div className="login-links">
          <p>
            <span onClick={onForgotPasswordClick}>
              Forgot Password?
            </span>
          </p>

          <p>
            Don't have an account?{" "}
            <span onClick={onRegisterClick}>
              Create New Account
            </span>
          </p>
        </div>
      </form>
    </div>
  );
};

export default Login;
