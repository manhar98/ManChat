import { useState } from "react";

import PushNotificationSettings from "./components/PushNotificationSettings.jsx";
import { disablePush } from "./utils/pushPermission.js";
import { closeMatrixSession } from "./matrix/cryptoClient.js";

import Login from "./components/Login";
import Register from "./components/Register";
import Profile from "./components/Profile";
import ForgotPassword from "./components/ForgotPassword";

function App() {
  const [user, setUser] = useState(() => {
    const savedUser = localStorage.getItem("user");
    const token = localStorage.getItem("token");

    if (savedUser && token) {
      try {
        return JSON.parse(savedUser);
      } catch {
        localStorage.removeItem("user");
        localStorage.removeItem("token");
      }
    }

    return null;
  });

  const [pushBusy, setPushBusy] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);

  // LOGIN SUCCESS
  const handleLoginSuccess = (loggedInUser) => {
    setUser(loggedInUser);
    setShowRegister(false);
    setShowForgotPassword(false);
  };

  // REGISTER SUCCESS
  const handleRegisterSuccess = (registeredUser) => {
    localStorage.setItem("user", JSON.stringify(registeredUser));
    setUser(registeredUser);
    setShowRegister(false);
    setShowForgotPassword(false);
  };

  // LOGOUT
  const handleLogout = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    try {
      await closeMatrixSession();
      await disablePush(localStorage.getItem("token"));
    } catch (error) {
      window.alert(error.message);
      return;
    } finally {
      setPushBusy(false);
    }
    localStorage.removeItem("token");
    localStorage.removeItem("user");

    setUser(null);
    setShowRegister(false);
    setShowForgotPassword(false);
  };

  // BACK TO LOGIN
  const handleLoginClick = () => {
    setShowRegister(false);
    setShowForgotPassword(false);
  };

  return (
    <div>
      {user ? (
        <Profile
          notificationControl={<PushNotificationSettings busy={pushBusy} onBusy={setPushBusy} accountId={user.id || user._id} />}
          user={user}
          onLogout={handleLogout}
        />
      ) : showRegister ? (
        <Register
          onRegisterSuccess={handleRegisterSuccess}
          onLoginClick={handleLoginClick}
        />
      ) : showForgotPassword ? (
        <ForgotPassword
          onLoginClick={handleLoginClick}
        />
      ) : (
        <Login
          onLoginSuccess={handleLoginSuccess}
          onRegisterClick={() => {
            setShowRegister(true);
            setShowForgotPassword(false);
          }}
          onForgotPasswordClick={() => {
            setShowForgotPassword(true);
            setShowRegister(false);
          }}
        />
      )}
    </div>
  );
}

export default App;
