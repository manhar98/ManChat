
const express = require("express");
const router = express.Router();

const {
  rejectLegacyWrite,
} = require("../middleware/legacyReadOnly");

const protect = require("../middleware/authMiddleware");

const mediaUpload = require("../middleware/mediaUpload");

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
  getGroupMessages,
  getGroupMedia,
  deleteGroupMessageForMe,
  deleteGroupMessageForEveryone,
  deleteGroup,
  leaveGroup,
} = require("../controllers/groupController");

// CREATE GROUP
router.post("/create", protect, createGroup);

// GET MY GROUPS
router.get("/", protect, getMyGroups);

// ADD GROUP MEMBERS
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
  mediaUpload,
  uploadGroupPhoto
);

// GET GROUP PHOTO
router.get("/:groupId/photo", protect, getGroupPhoto);

// DELETE GROUP PHOTO
router.delete("/:groupId/photo", protect, deleteGroupPhoto);

// LEGACY GROUP MESSAGE SENDING - BLOCKED
router.post("/:groupId/messages", protect, rejectLegacyWrite);

// GET LEGACY GROUP MESSAGE HISTORY
router.get("/:groupId/messages", protect, getGroupMessages);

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
