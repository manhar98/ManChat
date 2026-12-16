const express = require("express");

const router = express.Router();

const protect = require(
  "../middleware/authMiddleware"
);

const mediaUpload = require(
  "../middleware/mediaUpload"
);

const { limiter } = require(
  "../middleware/apiSecurity"
);

// STEP 2 — WRITE CONTROLLERS
const {
  saveNote,
  saveMedia,
  getSavedStorage,
} = require(
  "../controllers/savedMessageController"
);

// STEP 3 — READ CONTROLLERS
const {
  getSavedMessages,
  viewSavedMedia,
  downloadSavedMedia,
} = require(
  "../controllers/savedMessageReadController"
);

// STEP 4 — ACTION CONTROLLERS
const {
  editSavedMessage,
  pinSavedMessage,
  deleteSavedMessage,
} = require(
  "../controllers/savedMessageActionController"
);

// PRIVATE RESPONSE SECURITY
router.use((req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

// RATE LIMITS
const noteLimit = limiter({
  limit: 30,
  windowMs: 60000,
  key: req => String(req.user._id),
});

const uploadLimit = limiter({
  limit: 10,
  windowMs: 60000,
  key: req => String(req.user._id),
});

const listLimit = limiter({
  limit: 60,
  windowMs: 60000,
  key: req => String(req.user._id),
});

const downloadLimit = limiter({
  limit: 20,
  windowMs: 60000,
  key: req => String(req.user._id),
});

const actionLimit = limiter({
  limit: 30,
  windowMs: 60000,
  key: req => String(req.user._id),
});

// GET SAVED MESSAGES
router.get(
  "/",
  protect,
  listLimit,
  getSavedMessages
);

// GET PRIVATE STORAGE USAGE
router.get(
  "/storage",
  protect,
  listLimit,
  getSavedStorage
);

// SAVE NOTE
router.post(
  "/note",
  protect,
  noteLimit,
  saveNote
);

// SAVE MEDIA
router.post(
  "/upload",
  protect,
  uploadLimit,
  mediaUpload,
  saveMedia
);

// VIEW MEDIA
router.get(
  "/media/:savedId",
  protect,
  downloadLimit,
  viewSavedMedia
);

// DOWNLOAD MEDIA
router.get(
  "/download/:savedId",
  protect,
  downloadLimit,
  downloadSavedMedia
);

// EDIT SAVED MESSAGE
router.patch(
  "/edit/:savedId",
  protect,
  actionLimit,
  editSavedMessage
);

// PIN OR UNPIN SAVED MESSAGE
router.patch(
  "/pin/:savedId",
  protect,
  actionLimit,
  pinSavedMessage
);

// DELETE SAVED MESSAGE
router.delete(
  "/:savedId",
  protect,
  actionLimit,
  deleteSavedMessage
);

module.exports = router;