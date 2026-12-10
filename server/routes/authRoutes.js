const express = require("express");
const router = express.Router();
const protect = require("../middleware/authMiddleware");
const { logoutAll, registerUser, loginUser, resetPassword } = require("../controllers/authController");

router.get("/session", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, protect, (req, res) => {
  return res.json({ success: true, userId: String(req.user._id) });
});
router.post("/logout-all", protect, logoutAll);
router.post("/register", registerUser);
router.post("/login", loginUser);
router.post("/reset-password", resetPassword);
module.exports = router;
