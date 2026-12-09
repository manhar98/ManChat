const mongoose = require("mongoose");
const Group = require("../models/Group");
const User = require("../models/User");

const MAX_GROUP_MEMBERS = 256;

// ======================================
// ADD GROUP MEMBERS
// ======================================

const addGroupMembers = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { memberIds } = req.body || {};
    const currentUserId = req.user._id;

    // Validate Group ID
    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Validate Members
    if (
      !Array.isArray(memberIds) ||
      memberIds.length === 0 ||
      memberIds.length > MAX_GROUP_MEMBERS ||
      memberIds.some(
        (id) =>
          typeof id !== "string" ||
          !mongoose.isValidObjectId(id)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid group members",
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

    const currentMember = group.members.find(
      (member) =>
        String(member.user) === String(currentUserId)
    );

    // Check Admin Permission
    if (
      group.settings.onlyAdminsCanAddMembers &&
      currentMember.role !== "admin"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only admins can add members",
      });
    }

    // Existing Group Members
    const existingMembers = new Set(
      group.members.map(
        (member) => String(member.user)
      )
    );

    // Remove Duplicate Members
    const newMemberIds = [
      ...new Set(
        memberIds.map(
          (id) =>
            new mongoose.Types.ObjectId(id).toString()
        )
      ),
    ].filter((id) => !existingMembers.has(id));

    if (newMemberIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Users are already group members",
      });
    }

    // Maximum Members Validation
    if (
      group.members.length + newMemberIds.length >
      MAX_GROUP_MEMBERS
    ) {
      return res.status(400).json({
        success: false,
        message: "Maximum 256 members allowed",
      });
    }

    // Validate New Users
    const users = await User.find({
      _id: { $in: newMemberIds },
      isBlocked: { $ne: true },
      isPhoneVerified: true,
    })
      .select("_id")
      .lean();

    if (users.length !== newMemberIds.length) {
      return res.status(400).json({
        success: false,
        message: "One or more users are unavailable",
      });
    }

    // Check Blocked Contacts
    const blockedContact = await User.exists({
      $or: [
        {
          _id: currentUserId,
          "blockedUsers.user": {
            $in: newMemberIds,
          },
        },
        {
          _id: { $in: newMemberIds },
          "blockedUsers.user": currentUserId,
        },
      ],
    });

    if (blockedContact) {
      return res.status(403).json({
        success: false,
        message: "One or more contacts cannot be added",
      });
    }

    // Prepare New Members
    const newMembers = newMemberIds.map((id) => ({
      user: new mongoose.Types.ObjectId(id),
      role: "member",
      joinedAt: new Date(),
    }));

    // Update Group Atomically
    const updatedGroup = await Group.findOneAndUpdate(
      {
        _id: groupId,
        isActive: true,

        $and: [
          {
            "members.user": currentUserId,
          },
          {
            "members.user": {
              $nin: newMemberIds,
            },
          },
          {
            $or: [
              {
                "settings.onlyAdminsCanAddMembers": false,
              },
              {
                members: {
                  $elemMatch: {
                    user: currentUserId,
                    role: "admin",
                  },
                },
              },
            ],
          },
        ],

        $expr: {
          $lte: [
            {
              $add: [
                { $size: "$members" },
                newMembers.length,
              ],
            },
            MAX_GROUP_MEMBERS,
          ],
        },
      },
      {
        $push: {
          members: {
            $each: newMembers,
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedGroup) {
      return res.status(409).json({
        success: false,
        message: "Group changed. Please refresh and try again",
      });
    }

    // Real-time Update
    const io = req.app.get("io");

    if (io) {
      for (const member of updatedGroup.members) {
        io.to(String(member.user)).emit(
          "group_members_updated",
          {
            groupId: updatedGroup._id,
            action: "added",
            memberIds: newMemberIds,
          }
        );
      }

      for (const id of newMemberIds) {
        io.to(id).emit("group_created", {
          groupId: updatedGroup._id,
          name: updatedGroup.name,
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: "Members added successfully",
      data: updatedGroup,
    });

  } catch (error) {
    console.error("Add Group Members Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to add group members",
    });
  }
};

// ======================================
// REMOVE GROUP MEMBER
// ======================================

const removeGroupMember = async (req, res) => {
  try {
    const { groupId, userId } = req.params;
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

    // Prevent Removing Yourself
    if (String(currentUserId) === String(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: "Use leave group to remove yourself",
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

    // Check Admin
    const isAdmin = group.members.some(
      (member) =>
        String(member.user) === String(currentUserId) &&
        member.role === "admin"
    );

    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: "Only admins can remove members",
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
        message: "Member not found",
      });
    }

    // Protect Group Creator and Admins
    if (
      String(group.createdBy) === String(targetUserId) ||
      targetMember.role === "admin"
    ) {
      return res.status(403).json({
        success: false,
        message: "Group creator or admin cannot be removed",
      });
    }

    // Remove Member Atomically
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
            members: {
              $elemMatch: {
                user: targetUserId,
                role: "member",
              },
            },
          },
        ],
      },
      {
        $pull: {
          members: {
            user: targetUserId,
          },
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedGroup) {
      return res.status(409).json({
        success: false,
        message: "Group membership changed",
      });
    }

    // Real-time Update
    const io = req.app.get("io");

    if (io) {
      for (const member of updatedGroup.members) {
        io.to(String(member.user)).emit(
          "group_members_updated",
          {
            groupId: updatedGroup._id,
            action: "removed",
            userId: targetUserId,
          }
        );
      }

      // Notify Removed Member
      io.to(String(targetUserId)).emit(
        "group_removed",
        {
          groupId: updatedGroup._id,
          name: updatedGroup.name,
        }
      );
    }

    return res.status(200).json({
      success: true,
      message: "Member removed successfully",
      data: updatedGroup,
    });

  } catch (error) {
    console.error("Remove Group Member Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to remove group member",
    });
  }
};

// EXPORT CONTROLLERS
module.exports = {
  addGroupMembers,
  removeGroupMember,
};