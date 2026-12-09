const mongoose = require("mongoose");
const Group = require("../models/Group");
const GroupMessage = require("../models/GroupMessage");

// ======================================
// SEND GROUP TEXT MESSAGE
// ======================================

const sendGroupMessage = async (req, res) => {
  try {
    const { groupId } = req.params;
    const { text } = req.body || {};

    const currentUserId = req.user._id;

    // Validate Group ID
    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Validate Message
    if (
      typeof text !== "string" ||
      !text.trim() ||
      text.trim().length > 5000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid message text",
      });
    }

    // Check Group Membership
    const group = await Group.findOne({
      _id: groupId,
      isActive: true,
      "members.user": currentUserId,
    }).lean();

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

    // Admin Only Message Permission
    if (
      group.settings?.onlyAdminsCanSend &&
      currentMember.role !== "admin"
    ) {
      return res.status(403).json({
        success: false,
        message: "Only admins can send messages",
      });
    }

    // Save Group Message
    const newMessage = await GroupMessage.create({
      group: groupId,

      sender: currentUserId,

      text: text.trim(),

      messageType: "text",

      isForwarded: false,

      isEdited: false,

      deliveredTo: [],

      seenBy: [],
    });

    // Get Sender Information
    await newMessage.populate(
      "sender",
      "_id name"
    );

    // Prepare Safe Message Data
    const messageData = newMessage.toObject();

    delete messageData.starredBy;
    delete messageData.deletedFor;

    // Update Group Activity
    const latestGroup = await Group.findOneAndUpdate(
      {
        _id: groupId,
        isActive: true,
      },
      {
        $set: {
          updatedAt: new Date(),
        },
      },
      {
        new: true,
      }
    ).lean();

    // REAL-TIME SOCKET.IO MESSAGE
    const io = req.app.get("io");

    if (io && latestGroup) {
      for (const member of latestGroup.members) {
        if (
          new Date(member.joinedAt) <=
          new Date(newMessage.createdAt)
        ) {
          io.to(String(member.user)).emit(
            "new_group_message",
            messageData
          );
        }
      }
    }

    return res.status(201).json({
      success: true,

      message: "Group message sent successfully",

      data: messageData,
    });

  } catch (error) {
    console.error("Send Group Message Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to send group message",
    });
  }
};

// ======================================
// GET GROUP MESSAGES
// ======================================

const getGroupMessages = async (req, res) => {
  try {
    const { groupId } = req.params;

    const currentUserId = req.user._id;

    const page = Number(req.query.page || 1);
    const limit = 50;

    // Validate Group ID
    if (!mongoose.isValidObjectId(groupId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid group ID",
      });
    }

    // Validate Page
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid page number",
      });
    }

    // Check Group Membership
    const group = await Group.findOne({
      _id: groupId,
      isActive: true,
      "members.user": currentUserId,
    }).lean();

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

    // Only Messages After Joining Group
    const filter = {
      group: groupId,

      deletedFor: {
        $ne: currentUserId,
      },

      createdAt: {
        $gte: currentMember.joinedAt,
      },
    };

    // Get Messages
    const [messages, total] = await Promise.all([
      GroupMessage.find(filter)
        .select("-starredBy -deletedFor")
        .populate("sender", "_id name")
        .sort({
          createdAt: -1,
          _id: -1,
        })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      GroupMessage.countDocuments(filter),
    ]);

    // Hide Deleted Message Content
    const safeMessages = messages.map((message) => {
      if (message.isDeletedForEveryone) {
        return {
          ...message,
          text: "This message was deleted",
          attachment: null,
          reactions: [],
          replyTo: null,
        };
      }

      return message;
    });

    return res.status(200).json({
      success: true,

      count: safeMessages.length,

      total,

      page,

      totalPages: Math.ceil(total / limit),

      hasMore: page * limit < total,

      data: safeMessages.reverse(),
    });

  } catch (error) {
    console.error("Get Group Messages Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load group messages",
    });
  }
};

// EXPORT CONTROLLERS
module.exports = {
  sendGroupMessage,
  getGroupMessages,
};