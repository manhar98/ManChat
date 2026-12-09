const mongoose = require("mongoose");
const User = require("../models/User");

// CHECK BLOCK STATUS BETWEEN TWO USERS
const isEitherBlocked = async (senderId, receiverId) => {
  const blocked = await User.exists({
    $or: [
      {
        _id: senderId,
        "blockedUsers.user": receiverId,
      },
      {
        _id: receiverId,
        "blockedUsers.user": senderId,
      },
    ],
  });

  return Boolean(blocked);
};

// BLOCK MESSAGE SENDING
const checkBlocked = async (req, res, next) => {
  try {
    const senderId = req.user._id;
    const { receiverId } = req.body || {};

    // Validate Receiver ID
    if (
      typeof receiverId !== "string" ||
      !mongoose.isValidObjectId(receiverId)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid receiver ID",
      });
    }

    const targetUserId =
      new mongoose.Types.ObjectId(receiverId);

    // Prevent Sending Message To Yourself
    if (
      senderId.toString() === targetUserId.toString()
    ) {
      return res.status(400).json({
        success: false,
        message: "You cannot message yourself",
      });
    }

    // Check Block Status From Both Sides
    const blocked = await isEitherBlocked(
      senderId,
      targetUserId
    );

    if (blocked) {
      return res.status(403).json({
        success: false,
        code: "CHAT_BLOCKED",
        message:
          "You cannot send messages to this contact",
      });
    }

    next();

  } catch (error) {
    console.error("Block Security Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify contact status",
    });
  }
};

module.exports = {
  checkBlocked,
  isEitherBlocked,
};