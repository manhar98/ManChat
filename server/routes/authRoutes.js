
const express = require("express");
const router = express.Router();

const {
  logoutAll,
  registerUser,
  loginUser,
  resetPassword,
} = require("../controllers/authController");

router.post("/logout-all", require("../middleware/authMiddleware"), logoutAll);
router.post("/register", registerUser);
router.post("/login", loginUser);
router.post("/reset-password", resetPassword);

module.exports = router;
