const mongoose = require("mongoose");
const User = require("../models/User");

// MUTE DURATION
const MUTE_DURATIONS = {
  "8h": 8 * 60 * 60 * 1000,
  "1w": 7 * 24 * 60 * 60 * 1000,
};

// ======================================
// MUTE OR UNMUTE CHAT
// ======================================

const toggleMuteChat = async (req, res) => {
  try {
    const { userId } = req.params;
    const { duration } = req.body || {};

    const currentUserId = new mongoose.Types.ObjectId(
      req.user._id.toString()
    );

    // Validate User ID
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const targetUserId =
      new mongoose.Types.ObjectId(userId);

    // Prevent Muting Own Account
    if (currentUserId.equals(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: "You cannot mute yourself",
      });
    }

    // Validate Duration
    const allowedDurations = [
      "8h",
      "1w",
      "always",
      "unmute",
    ];

    if (!allowedDurations.includes(duration)) {
      return res.status(400).json({
        success: false,
        message: "Invalid mute duration",
      });
    }

    const targetUser = await User.exists({
      _id: targetUserId,
    });

    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const now = new Date();

    const isMuted = duration !== "unmute";

    const isPermanent = duration === "always";

    const mutedUntil =
      isMuted && !isPermanent
        ? new Date(
            now.getTime() + MUTE_DURATIONS[duration]
          )
        : null;

    // Remove Previous Mute Setting
    const filteredChats = {
      $filter: {
        input: {
          $ifNull: ["$mutedChats", []],
        },

        as: "chat",

        cond: {
          $ne: [
            "$$chat.user",
            targetUserId,
          ],
        },
      },
    };

    // New Mute Setting
    const newMuteSetting = {
      _id: new mongoose.Types.ObjectId(),

      user: targetUserId,

      mutedUntil,

      isPermanent,

      mutedAt: now,
    };

    // Update Mute Setting Atomically
    const user = await User.findOneAndUpdate(
      {
        _id: currentUserId,
      },
      [
        {
          $set: {
            mutedChats: isMuted
              ? {
                  $concatArrays: [
                    filteredChats,
                    [newMuteSetting],
                  ],
                }
              : filteredChats,
          },
        },
      ],
      {
        returnDocument: "after",
        updatePipeline: true,
      }
    ).select("_id +mutedChats");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Account not found",
      });
    }

    // Return Only Active Muted Chats
    const mutedChats = (
      user.mutedChats || []
    ).filter(
      (chat) =>
        chat.isPermanent ||
        (
          chat.mutedUntil &&
          new Date(chat.mutedUntil) > now
        )
    );

    const muteData = {
      userId: targetUserId,

      isMuted,

      mutedUntil,

      isPermanent,

      mutedChats,
    };

    // Private Real-time Socket.IO Update
    const io = req.app.get("io");

    if (io) {
      io.to(currentUserId.toString()).emit(
        "chat_muted",
        muteData
      );
    }

    return res.status(200).json({
      success: true,

      message: isMuted
        ? "Chat muted successfully"
        : "Chat unmuted successfully",

      data: muteData,
    });

  } catch (error) {
    console.error("Mute Chat Error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update muted chat",
    });
  }
};

// ======================================
// GET ALL ACTIVE MUTED CHATS
// ======================================

const getMutedChats = async (req, res) => {
  try {
    const user = await User.findById(
      req.user._id
    )
      .select("_id +mutedChats")
      .lean();

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    const now = new Date();

    // Ignore Expired Muted Chats
    const mutedChats = (
      user.mutedChats || []
    ).filter(
      (chat) =>
        chat.isPermanent ||
        (
          chat.mutedUntil &&
          new Date(chat.mutedUntil) > now
        )
    );

    return res.status(200).json({
      success: true,

      count: mutedChats.length,

      data: mutedChats,
    });

  } catch (error) {
    console.error(
      "Get Muted Chats Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Failed to load muted chats",
    });
  }
};

// ======================================
// EXPORT CONTROLLERS
// ======================================

module.exports = {
  toggleMuteChat,
  getMutedChats,
};