
const express = require("express");
const router = express.Router();

const protect = require("../middleware/authMiddleware");
const { searchUsers } = require("../controllers/userController");

// Search Registered Users
router.get("/search", protect, searchUsers);

module.exports = router;
