const mongoose = require("mongoose");
const Group = require("../models/Group");

// ======================================
// MAKE ADMIN OR REMOVE ADMIN
// ======================================

const updateMemberRole = async (req, res) => {
  try {
    const { groupId, userId } = req.params;
    const { role } = req.body || {};

    const currentUserId = req.user._id;

    // Validate IDs
    if (
      !mongoose.isValidObjectId(groupId) ||
      !mongoose.isValidObjectId(userId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid group or user ID",
      });
    }

    const targetUserId =
      new mongoose.Types.ObjectId(userId);

    // Validate Role
    if (!["admin", "member"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid member role",
      });
    }

    // Prevent Changing Own Role
    if (
      String(currentUserId) === String(targetUserId)
    ) {
      return res.status(400).json({
        success: false,
        message: "You cannot change your own role",
      });
    }

    // Find Group
    const group = await Group.findOne({
      _id: groupId,
      isActive: true,
      "members.user": currentUserId,
    });

    if (!group) {
      return res.status(404).json({
        success: false,
        message: "Group not found or access denied",
      });
    }

    // Check Admin Permission
    const isAdmin = group.members.some(
      (member) =>
        String(member.user) ===
          String(currentUserId) &&
        member.role === "admin"
    );

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only admins can change member roles",
      });
    }

    // Protect Group Creator
    if (
      String(group.createdBy) ===
      String(targetUserId)
    ) {
      return res.status(403).json({
        success: false,
        message: "Group creator role cannot be changed",
      });
    }

    // Find Target Member
    const targetMember = group.members.find(
      (member) =>
        String(member.user) === String(targetUserId)
    );

    if (!targetMember) {
      return res.status(404).json({
        success: false,
        message: "Group member not found",
      });
    }

    // Check Existing Role
    if (targetMember.role === role) {
      return res.status(200).json({
        success: true,
        message: "Member already has this role",
        data: group,
      });
    }

    // UPDATE MEMBER ROLE ATOMICALLY
    const updatedGroup = await Group.findOneAndUpdate(
      {
        _id: groupId,

        isActive: true,

        createdBy: { $ne: targetUserId },

        $and: [
          {
            members: {
              $elemMatch: {
                user: currentUserId,
                role: "admin",
              },
            },
          },
          {
            "members.user": targetUserId,
          },
        ],
      },
      {
        $set: {
          "members.$[target].role": role,
        },
      },
      {
        arrayFilters: [
          {
            "target.user": targetUserId,
          },
        ],

        new: true,

        runValidators: true,
      }
    );

    if (!updatedGroup) {
      return res.status(409).json({
        success: false,
        message: "Group changed. Please try again",
      });
    }

    // REAL-TIME SOCKET.IO UPDATE
    const io = req.app.get("io");

    if (io) {
      for (const member of updatedGroup.members) {
        io.to(String(member.user)).emit(
          "group_role_updated",
          {
            groupId: updatedGroup._id,
            userId: targetUserId,
            role,
          }
        );
      }
    }

    return res.status(200).json({
      success: true,

      message:
        role === "admin"
          ? "Member is now a group admin"
          : "Admin role removed successfully",

      data: updatedGroup,
    });

  } catch (error) {
    console.error("Group Role Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update member role",
    });
  }
};

// ======================================
// UPDATE GROUP PERMISSIONS
// ======================================

const updateGroupSettings = async (req, res) => {
  try {
    const { groupId } = req.params;

    const currentUserId = req.user._id;

    // Validate Group ID
    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Allowed Settings
    const allowedSettings = [
      "onlyAdminsCanSend",
      "onlyAdminsCanEdit",
      "onlyAdminsCanAddMembers",
    ];

    const body = req.body || {};
    const updates = {};

    // Validate Settings
    for (const key of Object.keys(body)) {
      if (
        !allowedSettings.includes(key) ||
        typeof body[key] !== "boolean"
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid group settings",
        });
      }

      updates[`settings.${key}`] = body[key];
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No settings provided",
      });
    }

    // ONLY ADMINS CAN UPDATE SETTINGS
    const updatedGroup = await Group.findOneAndUpdate(
      {
        _id: groupId,

        isActive: true,

        members: {
          $elemMatch: {
            user: currentUserId,
            role: "admin",
          },
        },
      },
      {
        $set: updates,
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedGroup) {
      return res.status(403).json({
        success: false,
        message: "Group not found or admin access denied",
      });
    }

    // REAL-TIME SETTINGS UPDATE
    const io = req.app.get("io");

    if (io) {
      for (const member of updatedGroup.members) {
        io.to(String(member.user)).emit(
          "group_settings_updated",
          {
            groupId: updatedGroup._id,
            settings: updatedGroup.settings,
          }
        );
      }
    }

    return res.status(200).json({
      success: true,
      message: "Group settings updated successfully",
      data: updatedGroup,
    });

  } catch (error) {
    console.error("Group Settings Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update group settings",
    });
  }
};

// EXPORT CONTROLLERS
module.exports = {
  updateMemberRole,
  updateGroupSettings,
};