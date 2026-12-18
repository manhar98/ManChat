
const express = require("express");
const router = express.Router();

const {
  rejectLegacyWrite,
} = require("../middleware/legacyReadOnly");

const {
  sendMessage,
  forwardMessage,
  getMessages,
  markDelivered,
  markSeen,
  getRecentChats,
  deleteForMe,
  deleteForEveryone,
} = require("../controllers/messageController");

const {
  sendMediaMessage,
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
const User = require("../models/User");
const { isEitherBlocked } = require("../middleware/checkBlocked");
const { limiter } = require("../middleware/apiSecurity");
const { createNormalTextGuard } = require("../middleware/normalTextGuard");
const normalTextGuard = createNormalTextGuard({
  activeReceiver: id => User.exists({ _id: id, isBlocked: { $ne: true }, isPhoneVerified: true }),
  isEitherBlocked,
});
const { editMessage } = require("../controllers/editMessageController");
const Message = require("../models/Message");
const { createNormalActionGuard } = require("../middleware/normalActionGuard");
const actionDeps = {
  findVisible: (id, self) => Message.findOne({ _id: id, deletedFor: { $ne: self },
    isDeletedForEveryone: { $ne: true }, $or: [{ sender: self }, { receiver: self }] }).lean(),
  activeReceiver: id => User.exists({ _id: id, isBlocked: { $ne: true }, isPhoneVerified: true }),
  isEitherBlocked,
};
const normalEditGuard = createNormalActionGuard({ ...actionDeps, action: "edit" });
const normalForwardGuard = createNormalActionGuard({ ...actionDeps, action: "forward" });
const { reactToMessage } = require("../controllers/reactionController");
const { createNormalReactionGuard } = require("../middleware/normalReactionGuard");
const normalReactionGuard = createNormalReactionGuard(actionDeps);
const normalTextLimit = limiter({ limit: 60, windowMs: 60000, key: req => String(req.user._id) });

const mediaUpload = require("../middleware/mediaUpload");
const { createNormalMediaGuard } = require("../middleware/normalMediaGuard");
const normalMediaGuard = createNormalMediaGuard({
  activeReceiver: id => User.exists({ _id: id, isBlocked: { $ne: true }, isPhoneVerified: true }),
  isEitherBlocked,
});
const normalVoiceGuard = createNormalMediaGuard({
  activeReceiver: id => User.exists({ _id: id, isBlocked: { $ne: true }, isPhoneVerified: true }),
  isEitherBlocked, voice: true,
});
const normalMediaLimit = limiter({ limit: 10, windowMs: 60000, key: req => String(req.user._id) });
const messageSearchLimit = limiter({ limit: 30, windowMs: 60000, key: req => String(req.user._id) });
// Rate limit before parsing the upload; validate contact and mode before Cloudinary.
router.post("/normal/send-media", protect, normalMediaLimit, mediaUpload, normalMediaGuard, sendMediaMessage);
router.post("/normal/send-voice", protect, normalMediaLimit, mediaUpload, normalVoiceGuard, sendMediaMessage);

// Explicit non-E2EE mode. The old encrypted-only routes remain blocked.
router.post("/normal/send", protect, normalTextLimit, normalTextGuard, sendMessage);
const poll5Handler = require("../services/poll5").handlers({Message:require("../models/Message"),User,isEitherBlocked});
const poll5Read = limiter({limit:120,windowMs:60000,key:req=>String(req.user._id)});
const poll5Vote = limiter({limit:30,windowMs:60000,key:req=>String(req.user._id)});
router.get("/poll5/:id",protect,poll5Read,poll5Handler);
router.post("/poll5/:id",protect,poll5Vote,poll5Handler);
router.patch("/normal/edit/:messageId", protect, normalTextLimit, normalEditGuard, editMessage);
router.post("/normal/forward", protect, normalTextLimit, normalForwardGuard, forwardMessage);
router.patch("/normal/reaction/:messageId", protect, normalTextLimit, normalReactionGuard, reactToMessage);

// LEGACY MESSAGE SENDING - BLOCKED
router.post("/send", protect, rejectLegacyWrite);

// LEGACY MEDIA SENDING - BLOCKED
router.post("/send-media", protect, rejectLegacyWrite);

// GET LEGACY MEDIA
router.get("/media/:messageId", protect, getMedia);

// LEGACY FORWARD - BLOCKED
router.post("/forward", protect, rejectLegacyWrite);

// RECENT CHATS
require("../services/personalChatActions").mount(router,protect,limiter,Message,User);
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
  messageSearchLimit,
  getSearchContext
);

router.get("/search/:userId", protect, messageSearchLimit, searchMessages);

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
