
const express = require("express");
const router = express.Router();

const {
  rejectLegacyWrite,
} = require("../middleware/legacyReadOnly");

const {
  getMessages,
  markDelivered,
  markSeen,
  getRecentChats,
  deleteForMe,
  deleteForEveryone,
} = require("../controllers/messageController");

const {
  getMedia,
} = require("../controllers/mediaController");

const {
  toggleStarMessage,
  getStarredMessages,
} = require("../controllers/starredMessageController");

const {
  togglePinChat,
  getPinnedChats,
} = require("../controllers/pinChatController");

const {
  toggleArchiveChat,
  getArchivedChats,
} = require("../controllers/archiveChatController");

const {
  toggleMuteChat,
  getMutedChats,
} = require("../controllers/muteChatController");

const {
  toggleBlockUser,
  getBlockedUsers,
} = require("../controllers/blockUserController");

const {
  searchMessages,
} = require("../controllers/searchMessageController");

const {
  getSearchContext,
} = require("../controllers/searchContextController");

const protect = require("../middleware/authMiddleware");

// LEGACY MESSAGE SENDING - BLOCKED
router.post("/send", protect, rejectLegacyWrite);

// LEGACY MEDIA SENDING - BLOCKED
router.post("/send-media", protect, rejectLegacyWrite);

// GET LEGACY MEDIA
router.get("/media/:messageId", protect, getMedia);

// LEGACY FORWARD - BLOCKED
router.post("/forward", protect, rejectLegacyWrite);

// RECENT CHATS
router.get("/recent", protect, getRecentChats);

// STARRED MESSAGES
router.get("/starred", protect, getStarredMessages);
router.patch("/star/:messageId", protect, toggleStarMessage);

// PINNED CHATS
router.get("/pinned", protect, getPinnedChats);
router.patch("/pin/:userId", protect, togglePinChat);

// ARCHIVED CHATS
router.get("/archived", protect, getArchivedChats);
router.patch("/archive/:userId", protect, toggleArchiveChat);

// MUTED CHATS
router.get("/muted", protect, getMutedChats);
router.patch("/mute/:userId", protect, toggleMuteChat);

// BLOCKED USERS
router.get("/blocked", protect, getBlockedUsers);
router.patch("/block/:userId", protect, toggleBlockUser);

// SEARCH MESSAGES
router.get(
  "/search/:userId/context/:messageId",
  protect,
  getSearchContext
);

router.get("/search/:userId", protect, searchMessages);

// MESSAGE STATUS
router.patch("/delivered", protect, markDelivered);
router.patch("/seen/:userId", protect, markSeen);

// LEGACY REACTION - BLOCKED
router.patch("/reaction/:messageId", protect, rejectLegacyWrite);

// LEGACY EDIT - BLOCKED
router.patch("/edit/:messageId", protect, rejectLegacyWrite);

// DELETE MESSAGES
router.patch(
  "/delete-for-me/:messageId",
  protect,
  deleteForMe
);

router.patch(
  "/delete-for-everyone/:messageId",
  protect,
  deleteForEveryone
);

// GET LEGACY MESSAGE HISTORY
router.get("/:userId", protect, getMessages);

module.exports = router;
