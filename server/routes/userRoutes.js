
const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const { limiter } = require("../middleware/apiSecurity");
const { searchUsers } = require("../controllers/userController");

const searchLimit = limiter({
  limit: 20,
  windowMs: 60000,
  key: (req) => String(req.user._id),
});

// Search Registered Users
router.get("/search", protect, searchLimit, searchUsers);

module.exports = router;
