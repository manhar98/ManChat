const express = require("express");
const router = express.Router();

// AUTH MIDDLEWARE
const protect = require("../middleware/authMiddleware");

// CALL CONTROLLERS
const {
  getCallHistory,
  getCallDetails,
  deleteCallHistory,
} = require("../controllers/callController");

// GET CALL HISTORY
router.get(
  "/history",
  protect,
  getCallHistory
);

// GET CALL DETAILS
router.get(
  "/:callId",
  protect,
  getCallDetails
);

// DELETE CALL HISTORY FOR ME
router.delete(
  "/:callId",
  protect,
  deleteCallHistory
);

module.exports = router;