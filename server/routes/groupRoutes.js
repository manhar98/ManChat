
const express = require("express");
const router = express.Router();

const {
  rejectLegacyWrite,
} = require("../middleware/legacyReadOnly");

const protect = require("../middleware/authMiddleware");

const mediaUpload = require("../middleware/mediaUpload");
const { limiter } = require("../middleware/apiSecurity");
const { createNormalGroupGuard } = require("../middleware/normalGroupGuard");
const Group = require("../models/Group");
const { createGroupMediaAccess, createGroupMediaGuard } = require("../middleware/normalGroupMediaGuard");
const normalGroupMediaLimit = limiter({limit:10,windowMs:60000,key:req=>String(req.user._id)});
const groupMediaAccess = createGroupMediaAccess(Group);
const groupMediaGuard = createGroupMediaGuard(false);
const groupVoiceGuard = createGroupMediaGuard(true);
const normalGroupLimit = limiter({limit:60,windowMs:60000,key:req=>String(req.user._id)});
const groupCreateLimit = limiter({limit:10,windowMs:60000,key:req=>String(req.user._id)});
const groupAdminLimit = limiter({limit:20,windowMs:60000,key:req=>String(req.user._id)});
const normalGroupSendGuard = createNormalGroupGuard("send");
const normalGroupEditGuard = createNormalGroupGuard("edit");
const normalGroupReactionGuard = createNormalGroupGuard("reaction");

const {
  createGroup,
  getMyGroups,
  getGroupInfo,
  addGroupMembers,
  removeGroupMember,
  updateMemberRole,
  updateGroupSettings,
  updateGroupInfo,
  uploadGroupPhoto,
  getGroupPhoto,
  deleteGroupPhoto,
  sendGroupMessage,
  sendGroupMedia,
  editGroupMessage,
  reactToGroupMessage,
  getGroupMessages,
  getGroupMedia,
  deleteGroupMessageForMe,
  deleteGroupMessageForEveryone,
  deleteGroup,
  leaveGroup,
} = require("../controllers/groupController");

// CREATE GROUP
router.post("/create", protect, groupCreateLimit, createGroup);

// GET MY GROUPS
router.get("/", protect, getMyGroups);

// ADD GROUP MEMBERS
router.post("/:groupId/members", protect, groupAdminLimit);
router.post("/:groupId/members", protect, addGroupMembers);

// REMOVE GROUP MEMBER
router.delete(
  "/:groupId/members/:userId",
  protect,
  removeGroupMember
);

// UPDATE MEMBER ROLE
router.patch(
  "/:groupId/members/:userId/role",
  protect,
  updateMemberRole
);

// UPDATE GROUP SETTINGS
router.patch(
  "/:groupId/settings",
  protect,
  updateGroupSettings
);

// UPDATE GROUP INFO
router.patch(
  "/:groupId/info",
  protect,
  updateGroupInfo
);

// UPLOAD GROUP PHOTO
router.post(
  "/:groupId/photo",
  protect,
  groupAdminLimit,
  mediaUpload,
  uploadGroupPhoto
);

// GET GROUP PHOTO
router.get("/:groupId/photo", protect, getGroupPhoto);

// DELETE GROUP PHOTO
router.delete("/:groupId/photo", protect, deleteGroupPhoto);

// Explicit normal (non-E2EE) group writes; existing controllers enforce membership.
router.post("/:groupId/normal/messages", protect, normalGroupLimit, normalGroupSendGuard, sendGroupMessage);
router.patch("/:groupId/normal/messages/:messageId/edit", protect, normalGroupLimit, normalGroupEditGuard, editGroupMessage);
router.patch("/:groupId/normal/messages/:messageId/reaction", protect, normalGroupLimit, normalGroupReactionGuard, reactToGroupMessage);

// LEGACY GROUP MESSAGE SENDING - BLOCKED
router.post("/:groupId/messages", protect, rejectLegacyWrite);

// GET LEGACY GROUP MESSAGE HISTORY
router.get("/:groupId/messages", protect, getGroupMessages);

// Explicit normal uploads; check permissions before buffering and recheck in controller.
router.post("/:groupId/normal/send-media", protect, normalGroupMediaLimit, groupMediaAccess, mediaUpload, groupMediaGuard, sendGroupMedia);
router.post("/:groupId/normal/send-voice", protect, normalGroupMediaLimit, groupMediaAccess, mediaUpload, groupVoiceGuard, sendGroupMedia);

// LEGACY GROUP MEDIA SENDING - BLOCKED
router.post("/:groupId/send-media", protect, rejectLegacyWrite);

// GET LEGACY GROUP MEDIA
router.get("/:groupId/media/:messageId", protect, getGroupMedia);

// LEGACY GROUP REACTION - BLOCKED
router.patch("/:groupId/messages/:messageId/reaction", protect, rejectLegacyWrite);

// LEGACY GROUP MESSAGE EDIT - BLOCKED
router.patch("/:groupId/messages/:messageId/edit", protect, rejectLegacyWrite);

// DELETE GROUP MESSAGE FOR ME
router.patch(
  "/:groupId/messages/:messageId/delete-for-me",
  protect,
  deleteGroupMessageForMe
);

// DELETE GROUP MESSAGE FOR EVERYONE
router.patch(
  "/:groupId/messages/:messageId/delete-for-everyone",
  protect,
  deleteGroupMessageForEveryone
);

// LEAVE GROUP
router.post("/:groupId/leave", protect, leaveGroup);

// DELETE GROUP
router.delete("/:groupId", protect, deleteGroup);

// GET GROUP INFO
router.get("/:groupId", protect, getGroupInfo);

module.exports = router;
